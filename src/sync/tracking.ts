/**
 * Change tracking for sync, as a Dexie DBCore middleware (the same technique Dexie Cloud uses).
 *
 * Every read-write transaction that touches a synced table also gets the outbox table in its
 * scope, and each write records "(table, key) changed" in that same transaction, so a change and
 * its outbox entry are saved together or not at all. The push later reads the record's current
 * state: present means upsert, gone means delete.
 *
 * Nothing in `src/data/*` needs to know about sync: adds, puts, `.modify()`, deletes,
 * `filter().delete()`, `bulkDelete` and `table.clear()` all pass through here. Sample records are
 * skipped. Transactions started with `withoutTracking()` (applying pulled changes, wiping the
 * local copy) are not recorded.
 */
import Dexie, { type DBCore, type DBCoreMutateRequest, type DBCoreTable, type DBCoreTransaction, type Middleware } from 'dexie';
import { isSampleRecord, isSyncedTable, OUTBOX_TABLE, type OutboxEntry, type SyncedTable } from './tables';

const SKIP = '__clearspendSkipSyncTracking';

let lastStamp = 0;
/**
 * When a change was made, in microseconds: the clock in ms × 1000, bumped by one when several changes
 * share a millisecond (a bulk import records thousands at once), so stamps keep increasing and two
 * quick changes to one record never look identical. The stamp's ms is the edit time. If the clock is
 * set back by more than a second, stamps follow it.
 */
export function nextQueueStamp(): number {
  const now = Date.now() * 1000;
  lastStamp = now > lastStamp || lastStamp - now > 1_000_000 ? now : lastStamp + 1;
  return lastStamp;
}

function shouldSkip(trans: DBCoreTransaction): boolean {
  return (trans as unknown as Record<string, unknown>)[SKIP] === true;
}

async function recordChanges(outbox: DBCoreTable, trans: DBCoreTransaction, table: SyncedTable, keys: readonly unknown[]): Promise<void> {
  if (keys.length === 0) return;
  const values: OutboxEntry[] = keys.map((key) => ({ table, key: String(key), queuedAt: nextQueueStamp() }));
  await outbox.mutate({ type: 'put', trans, values });
}

export function syncTrackingMiddleware(): Middleware<DBCore> {
  return {
    stack: 'dbcore',
    name: 'clearspendSyncTracking',
    create(down) {
      return {
        ...down,
        transaction(stores, mode, options) {
          const scope = mode === 'readwrite' && stores.some(isSyncedTable) && !stores.includes(OUTBOX_TABLE) ? [...stores, OUTBOX_TABLE] : stores;
          return down.transaction(scope, mode, options);
        },
        table(name) {
          const table = down.table(name);
          if (!isSyncedTable(name)) return table;
          const outbox = down.table(OUTBOX_TABLE);
          const pk = table.schema.primaryKey;
          return {
            ...table,
            async mutate(req: DBCoreMutateRequest) {
              if (shouldSkip(req.trans)) return table.mutate(req);

              if (req.type === 'delete' || req.type === 'deleteRange') {
                // Look before deleting: afterwards there's nothing left to tell sample records apart.
                const existing =
                  req.type === 'delete'
                    ? (await table.getMany({ trans: req.trans, keys: req.keys })).filter((v) => v !== undefined)
                    : (await table.query({ trans: req.trans, values: true, query: { index: pk, range: req.range } })).result;
                const keys = existing.filter((v) => !isSampleRecord(v)).map((v) => pk.extractKey!(v));
                const response = await table.mutate(req);
                await recordChanges(outbox, req.trans, name, keys);
                return response;
              }

              // add / put (including modify() and partial updates): read what was actually stored.
              const response = await table.mutate(req);
              const written = (response.results ?? req.keys ?? req.values.map((v) => pk.extractKey!(v))).filter(
                (_key: unknown, i: number) => !(i in response.failures),
              );
              if (written.length > 0) {
                const stored = await table.getMany({ trans: req.trans, keys: written });
                const keys = stored.filter((v) => v !== undefined && !isSampleRecord(v)).map((v) => pk.extractKey!(v));
                await recordChanges(outbox, req.trans, name, keys);
              }
              return response;
            },
          };
        },
      };
    },
  };
}

/**
 * Run `fn` in a read-write transaction whose writes are not queued for sync: used when applying
 * changes that came from the server, and when clearing this device's copy.
 */
export function withoutTracking<T>(db: Dexie, tables: string[], fn: () => Promise<T>): Promise<T> {
  return db.transaction('rw', tables, async () => {
    const tx = Dexie.currentTransaction as unknown as { idbtrans: Record<string, unknown> };
    tx.idbtrans[SKIP] = true;
    return fn();
  });
}
