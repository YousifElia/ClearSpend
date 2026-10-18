/**
 * Offline-first sync between this device's IndexedDB copy and the account's records on the
 * server. The local copy is always the app's working store; this module only moves changes.
 *
 * - Push: every queued (table, key) is sent as the record's current state, or as a deletion
 *   ("tombstone") if the record is gone.
 * - Pull: changes newer than the last pull (minus a safety overlap) are applied without being
 *   re-queued.
 *
 * Conflict policy (two devices change the same record): the newer edit wins, judged by when each
 * change was made on its device (`edited_at`), not by when it reached the server. The server
 * skips an update older than the stored one (supabase/migrations), and a pull drops a change still
 * waiting here when the incoming one is newer. So a late-arriving offline edit never overwrites a
 * newer edit, and an edit made before a deletion never brings the record back; an edit made after
 * a deletion does. Ties go to the later write. Device clocks are trusted, capped at server time.
 * Whole records win or lose: changes to different fields of the same record are not combined.
 * - Bank records (ids starting "plaid-", written by the `plaid` function) are the exception: a bank
 *   write never counts as an edit, and the server keeps the bank's fields (amount, date, opening
 *   balance) apart from the person's (supabase/migrations/20261018120000_bank_edit_merge.sql). This
 *   module needs nothing extra for that: a waiting local change still wins here and is merged there.
 * - Records that must be unique (a budget per category per month, one payment per bill due date,
 *   one challenge per period) can be created twice on two offline devices. Every device keeps the
 *   one with the lower id and deletes the other, so all devices end up with the same record.
 * - Signing in on a device that already holds records asks first (see bindToAccount). If the
 *   person agrees, they're merged into the account: the account's version wins for records both
 *   have, and only records missing from the account are uploaded.
 */
import type { ClearSpendDB } from '../data/db';
import { ensureDefaults } from '../data/setup';
import { isSampleRecord, isSyncedTable, META_TABLE, OUTBOX_TABLE, SYNCED_TABLES, type SyncedTable, type SyncMeta } from './tables';
import { nextQueueStamp, withoutTracking } from './tracking';

export interface PushRow {
  table_name: SyncedTable;
  record_id: string;
  data: Record<string, unknown> | null;
  deleted: boolean;
  /** When the change was made on this device (ISO time). */
  edited_at: string;
}

export interface RemoteRow extends Omit<PushRow, 'table_name'> {
  table_name: string;
  /** Server time of the last write to this row. */
  updated_at: string;
}

/** What the engine needs from the server. The Supabase adapter and the test fake both implement it. */
export interface SyncRemote {
  push(rows: PushRow[]): Promise<void>;
  /** Every row changed after `since` (all rows when null), oldest first. */
  pull(since: string | null): Promise<RemoteRow[]>;
}

const PUSH_BATCH = 500;
const MAX_PUSH_ROUNDS = 50;
/** Re-read this much before the last pull, so a write that committed late is never skipped. */
const PULL_OVERLAP_MS = 60_000;
const ALL_SYNC_TABLES = [...SYNCED_TABLES, OUTBOX_TABLE, META_TABLE];

const EMPTY_META: SyncMeta = { id: 'state', ownerUserId: null, ownerEmail: null, lastPulledAt: null, lastSyncedAt: null, mergePending: false };

export async function getMeta(db: ClearSpendDB): Promise<SyncMeta> {
  return { ...EMPTY_META, ...(await db.syncMeta.get('state')) };
}

async function setMeta(db: ClearSpendDB, changes: Partial<SyncMeta>): Promise<void> {
  await db.syncMeta.put({ ...(await getMeta(db)), ...changes, id: 'state' });
}

export function pendingCount(db: ClearSpendDB): Promise<number> {
  return db.syncOutbox.count();
}

function keyOf(db: ClearSpendDB, table: SyncedTable, record: Record<string, unknown>): string {
  return String(record[db.table(table).schema.primKey.keyPath as string]);
}

async function queueChange(db: ClearSpendDB, table: SyncedTable, key: string): Promise<void> {
  await db.syncOutbox.put({ table, key, queuedAt: nextQueueStamp() });
}

/** An outbox stamp is recorded when the change is made, in microseconds; this is its time in ms. */
const editedAtMs = (queuedAt: number) => Math.floor(queuedAt / 1000);

/** JSON with object keys sorted, so a record and its server copy compare equal regardless of key order. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

// ---------------------------------------------------------------- push

export async function push(db: ClearSpendDB, remote: SyncRemote): Promise<number> {
  let pushed = 0;
  for (let round = 0; round < MAX_PUSH_ROUNDS; round++) {
    const entries = await db.syncOutbox.orderBy('queuedAt').limit(PUSH_BATCH).toArray();
    if (entries.length === 0) break;
    const rows: PushRow[] = await Promise.all(
      entries.map(async (e) => {
        const record = (await db.table(e.table).get(e.key)) as Record<string, unknown> | undefined;
        const edited_at = new Date(editedAtMs(e.queuedAt)).toISOString();
        return record && !isSampleRecord(record)
          ? { table_name: e.table, record_id: e.key, data: record, deleted: false, edited_at }
          : { table_name: e.table, record_id: e.key, data: null, deleted: true, edited_at };
      }),
    );
    await remote.push(rows);
    // Clear only entries that weren't queued again while the push was in flight.
    await db.transaction('rw', db.syncOutbox, async () => {
      for (const e of entries) {
        const current = await db.syncOutbox.get([e.table, e.key]);
        if (current?.queuedAt === e.queuedAt) await db.syncOutbox.delete([e.table, e.key]);
      }
    });
    pushed += entries.length;
    if (entries.length < PUSH_BATCH) break;
  }
  return pushed;
}

// ---------------------------------------------------------------- pull

type Unique = Record<string, unknown> & { id: string };

/** A different local record that the incoming one must not coexist with. */
async function findUniqueClash(db: ClearSpendDB, table: SyncedTable, data: Record<string, unknown>, id: string): Promise<Unique | undefined> {
  let clash: unknown;
  if (table === 'budgets') clash = await db.budgets.where('[month+categoryId]').equals([String(data.month), String(data.categoryId)]).first();
  else if (table === 'transactions' && data.recurringId && data.recurringDueDate)
    clash = await db.transactions.where('[recurringId+recurringDueDate]').equals([String(data.recurringId), String(data.recurringDueDate)]).first();
  else if (table === 'challenges') clash = await db.challenges.where('[challengeId+periodKey]').equals([String(data.challengeId), String(data.periodKey)]).first();
  const found = clash as Unique | undefined;
  return found && found.id !== id ? found : undefined;
}

type Outcome = 'applied' | 'unchanged' | 'deferred';

async function applyRow(db: ClearSpendDB, row: RemoteRow & { table_name: SyncedTable }, resolveClashes: boolean): Promise<Outcome> {
  // A change made here that hasn't been pushed yet: the newer of the two edits wins.
  const waiting = await db.syncOutbox.get([row.table_name, row.record_id]);
  if (waiting) {
    if (!(Date.parse(row.edited_at) > editedAtMs(waiting.queuedAt))) return 'unchanged';
    await db.syncOutbox.delete([row.table_name, row.record_id]);
  }
  const table = db.table(row.table_name);
  const current = (await table.get(row.record_id)) as Record<string, unknown> | undefined;

  if (row.deleted || !row.data) {
    if (current === undefined) return 'unchanged';
    await table.delete(row.record_id);
    return 'applied';
  }
  if (keyOf(db, row.table_name, row.data) !== row.record_id) return 'unchanged';
  if (current !== undefined && stable(current) === stable(row.data)) return 'unchanged';

  const clash = await findUniqueClash(db, row.table_name, row.data, row.record_id);
  if (clash && isSampleRecord(clash)) {
    // Sample records never leave the device, so they simply make way.
    await table.delete(clash.id);
  } else if (clash) {
    // The clash may disappear once the rest of this pull is applied (the other record was moved).
    if (!resolveClashes) return 'deferred';
    if (clash.id < row.record_id) {
      // Keep ours, and delete the incoming record everywhere.
      if (current !== undefined) await table.delete(row.record_id);
      await queueChange(db, row.table_name, row.record_id);
      return current !== undefined ? 'applied' : 'unchanged';
    }
    await table.delete(clash.id);
    await queueChange(db, row.table_name, clash.id);
  }
  await table.put(row.data);
  return 'applied';
}

export async function pull(db: ClearSpendDB, remote: SyncRemote): Promise<number> {
  const meta = await getMeta(db);
  const since = meta.mergePending || !meta.lastPulledAt ? null : new Date(Date.parse(meta.lastPulledAt) - PULL_OVERLAP_MS).toISOString();
  const received = await remote.pull(since);
  // Rows for tables this version doesn't know (written by a newer version) are left alone.
  const rows = received.filter((r): r is RemoteRow & { table_name: SyncedTable } => isSyncedTable(r.table_name));
  let applied = 0;
  await withoutTracking(db, ALL_SYNC_TABLES, async () => {
    const deferred: typeof rows = [];
    for (const row of rows) {
      const outcome = await applyRow(db, row, false);
      if (outcome === 'applied') applied++;
      else if (outcome === 'deferred') deferred.push(row);
    }
    for (const row of deferred) if ((await applyRow(db, row, true)) === 'applied') applied++;

    if (meta.mergePending) {
      // Upload what only this device has. Everything else now matches the account.
      const onServer = new Set(rows.map((r) => `${r.table_name}\u0000${r.record_id}`));
      for (const name of SYNCED_TABLES) {
        for (const record of (await db.table(name).toArray()) as Array<Record<string, unknown>>) {
          if (isSampleRecord(record)) continue;
          const key = keyOf(db, name, record);
          if (!onServer.has(`${name}\u0000${key}`)) await queueChange(db, name, key);
        }
      }
    }
    const newest = received.at(-1)?.updated_at ?? meta.lastPulledAt;
    await setMeta(db, { lastPulledAt: newest, mergePending: false });
  });
  return applied;
}

export class AccountMismatchError extends Error {
  constructor() {
    super('This device is linked to a different account.');
    this.name = 'AccountMismatchError';
  }
}

/**
 * One full round: push local changes, pull the account's changes, create the default categories
 * and settings if the account has none yet, then push anything the pull or the defaults queued.
 */
export async function syncOnce(db: ClearSpendDB, remote: SyncRemote, userId: string): Promise<{ pushed: number; pulled: number }> {
  if ((await getMeta(db)).ownerUserId !== userId) throw new AccountMismatchError();
  let pushed = await push(db, remote);
  const pulled = await pull(db, remote);
  // Only after a successful pull: creating defaults earlier would overwrite the account's own.
  await ensureDefaults(db);
  if ((await pendingCount(db)) > 0) pushed += await push(db, remote);
  await setMeta(db, { lastSyncedAt: new Date().toISOString() });
  return { pushed, pulled };
}

// ---------------------------------------------------------------- linking this device to an account

/** What a device holds that the person made themselves, as shown before uploading it. */
export interface LocalSummary {
  transactions: number;
  accounts: number;
  budgets: number;
  recurring: number;
  goals: number;
  /** Goal contributions and withdrawals. */
  goalEntries: number;
  /** Categories the person created or changed (untouched defaults aren't counted). */
  categories: number;
  /** Settings, lesson progress, challenges, check-ins and import history. */
  other: number;
  /** Sample records: never uploaded. */
  sample: number;
}

const isOwnCategory = (c: Record<string, unknown>) => !isSampleRecord(c) && (c.isDefault !== true || c.updatedAt !== c.createdAt);

export async function summarizeLocal(db: ClearSpendDB): Promise<LocalSummary> {
  const own = (name: string) => db.table(name).filter((r: unknown) => !isSampleRecord(r)).count();
  const sample = async () => {
    let total = 0;
    for (const name of SYNCED_TABLES) total += await db.table(name).filter((r: unknown) => isSampleRecord(r)).count();
    return total;
  };
  const onboarded = (await db.settings.get('settings'))?.onboarded ? 1 : 0;
  return {
    transactions: await own('transactions'),
    accounts: await own('accounts'),
    budgets: await own('budgets'),
    recurring: await own('recurring'),
    goals: await own('goals'),
    goalEntries: await own('goalEntries'),
    categories: await db.categories.filter((c) => isOwnCategory(c as unknown as Record<string, unknown>)).count(),
    other: onboarded + (await own('lessonProgress')) + (await own('challenges')) + (await own('checkIns')) + (await own('importBatches')),
    sample: await sample(),
  };
}

const ownTotal = (s: LocalSummary) => s.transactions + s.accounts + s.budgets + s.recurring + s.goals + s.goalEntries + s.categories + s.other;

/** True when this device holds records the person made (not just defaults or sample data). */
export async function hasOwnContent(db: ClearSpendDB): Promise<boolean> {
  return ownTotal(await summarizeLocal(db)) > 0;
}

/**
 * Remove this device's copy (records, queue and account link) without syncing the removal. With an
 * owner, the device is linked to that account in the same transaction, so it's never briefly unlinked.
 */
export async function clearLocalCopy(db: ClearSpendDB, owner?: { id: string; email: string | null }): Promise<void> {
  await withoutTracking(db, ALL_SYNC_TABLES, async () => {
    for (const name of [...SYNCED_TABLES, OUTBOX_TABLE]) await db.table(name).clear();
    await db.syncMeta.put({ ...EMPTY_META, ownerUserId: owner?.id ?? null, ownerEmail: owner?.email ?? null });
  });
}

/**
 * Changes on this device that the linked account doesn't have yet: queued changes, plus every own
 * record while an approved upload hasn't completed.
 */
export async function unsyncedCount(db: ClearSpendDB): Promise<number> {
  const meta = await getMeta(db);
  return (await pendingCount(db)) + (meta.mergePending ? ownTotal(await summarizeLocal(db)) : 0);
}

export type BindResult =
  /** Already linked to this account. */
  | { kind: 'same' }
  /** Nothing of the person's was on this device: it starts clean and fills from the account. */
  | { kind: 'fresh' }
  /** This device holds records made before signing in. Nothing happens until the person chooses. */
  | { kind: 'needs-consent'; summary: LocalSummary }
  /** Approved: those records are uploaded into the account on the first sync. */
  | { kind: 'merge' }
  /** The device holds another account's changes that haven't synced yet. Nothing was changed. */
  | { kind: 'other-account'; pending: number };

/**
 * Link this device's copy to the signed-in account.
 *  - Already linked to this account: nothing changes.
 *  - Linked to a different account: its copy is removed (never merged), but only once it has fully
 *    synced or the person explicitly discards the unsynced changes.
 *  - Never linked, holding only defaults or sample data: starts clean.
 *  - Never linked, holding the person's own records: asks first (`needs-consent`); with
 *    `uploadLocal` they're merged into the account on the first sync. Records both sides have keep
 *    the account's version; only records missing from the account are uploaded. Sample records stay
 *    on the device.
 */
export async function bindToAccount(
  db: ClearSpendDB,
  user: { id: string; email: string | null },
  options: { discardOtherAccount?: boolean; uploadLocal?: boolean } = {},
): Promise<BindResult> {
  const meta = await getMeta(db);
  if (meta.ownerUserId === user.id) {
    if (user.email && user.email !== meta.ownerEmail) await setMeta(db, { ownerEmail: user.email });
    return { kind: 'same' };
  }

  if (meta.ownerUserId) {
    const pending = await unsyncedCount(db);
    if (pending > 0 && !options.discardOtherAccount) return { kind: 'other-account', pending };
    await clearLocalCopy(db, user);
    return { kind: 'fresh' };
  }

  const summary = await summarizeLocal(db);
  if (ownTotal(summary) === 0) {
    // Only defaults or sample data: start clean, so the account's settings and categories arrive
    // intact on the first sync.
    await clearLocalCopy(db, user);
    return { kind: 'fresh' };
  }
  if (!options.uploadLocal) return { kind: 'needs-consent', summary };

  // Changes recorded before sign-in are replaced by the merge on the first sync.
  await withoutTracking(db, [OUTBOX_TABLE, META_TABLE], async () => {
    await db.syncOutbox.clear();
    await db.syncMeta.put({ ...EMPTY_META, ownerUserId: user.id, ownerEmail: user.email, mergePending: true });
  });
  return { kind: 'merge' };
}
