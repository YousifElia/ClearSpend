/**
 * Sync engine scenarios with two or more simulated devices (separate IndexedDB databases), shared by
 * every server backend:
 *  - src/sync/engine.test.ts: the in-memory fake server and the real migration on PGlite;
 *  - src/integration/engine.integration.ts: the real local Supabase stack (Auth, REST API, Postgres).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClearSpendDB } from '../data/db';
import { buildDefaultCategories, ensureDefaults } from '../data/setup';
import type { Budget, Transaction } from '../domain/types';
import type { FakeSyncServer } from '../test/fakeSyncServer';
import { makeBudget, makeTx } from '../test/factories';
import { AccountMismatchError, bindToAccount, getMeta, pendingCount, pull, syncOnce, type SyncRemote } from './engine';

export const ALICE = { id: 'user-alice', email: 'alice@example.test' };
export const BOB = { id: 'user-bob', email: 'bob@example.test' };

/** What a scenario needs from a server: a remote per test user, and a way to look at stored rows. */
export type SyncBackend = Pick<FakeSyncServer, 'remoteFor' | 'get' | 'tombstoned' | 'liveIds' | 'offline' | 'advance'>;

export function defineEngineScenarios(backends: Array<[string, () => Promise<SyncBackend>]>): void {
  let n = 0;
  const open: ClearSpendDB[] = [];

  async function device(): Promise<ClearSpendDB> {
    const db = new ClearSpendDB(`engine-test-${n++}`);
    await db.open();
    open.push(db);
    return db;
  }

  /** Clocks are faked so edit times are explicit. PGlite runs in this process, so its server clock follows too. */
  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at('2026-10-01T09:00:00.000Z');
  });

  afterEach(async () => {
    vi.useRealTimers();
    for (const db of open.splice(0)) {
      db.close();
      await db.delete();
    }
  });

  const tx = (id: string, extra: Partial<Transaction> = {}) => makeTx({ id, type: 'expense', amountMinor: 1250, date: '2026-10-03', ...extra });
  const budget = (id: string, extra: Partial<Budget> = {}): Budget => ({ ...makeBudget('2026-10', 'cat-dining', 30000), id, ...extra });

  describe.each(backends)('sync engine against the %s', (_name, makeServer) => {
    let server: SyncBackend;
    beforeEach(async () => {
      server = await makeServer();
    });

    const sync = (db: ClearSpendDB, user = ALICE) => syncOnce(db, server.remoteFor(user.id), user.id);

    /** A device that has signed in and finished its first sync. */
    async function signedInDevice(user = ALICE): Promise<ClearSpendDB> {
      const db = await device();
      await bindToAccount(db, user);
      await sync(db, user);
      return db;
    }

    describe('between two devices', () => {
      it('creates the defaults once for a new account and shares them', async () => {
        const phone = await signedInDevice();
        expect(await server.get(ALICE.id, 'settings', 'settings')).toMatchObject({ onboarded: false, currency: 'CAD' });
        expect(await server.liveIds(ALICE.id, 'categories')).toEqual(buildDefaultCategories().map((c) => c.id).sort());
        expect(await pendingCount(phone)).toBe(0);

        const laptop = await signedInDevice();
        expect((await laptop.categories.toArray()).map((c) => c.id).sort()).toEqual(await server.liveIds(ALICE.id, 'categories'));
      });

      it('propagates adds, edits and deletes, and a deleted record never comes back', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();

        await a.transactions.bulkAdd([tx('t1', { description: 'Coffee' }), tx('t2')]);
        await sync(a);
        await sync(b);
        expect((await b.transactions.get('t1'))?.description).toBe('Coffee');

        at('2026-10-01T10:00:00.000Z');
        await b.transactions.update('t1', { description: 'Coffee beans', amountMinor: 1899 });
        await b.transactions.delete('t2');
        await sync(b);
        await sync(a);
        expect(await a.transactions.get('t1')).toMatchObject({ description: 'Coffee beans', amountMinor: 1899 });
        expect(await a.transactions.get('t2')).toBeUndefined();
        expect(await server.tombstoned(ALICE.id, 'transactions', 't2')).toBe(true);
        expect(await server.get(ALICE.id, 'transactions', 't2')).toBeUndefined();

        for (let i = 0; i < 2; i++) {
          await sync(a);
          await sync(b);
        }
        const c = await signedInDevice();
        for (const db of [a, b, c]) expect(await db.transactions.get('t2')).toBeUndefined();
      });

      it('keeps working offline and lets the newer edit win when both devices changed a record', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await a.transactions.add(tx('t1', { description: 'Original' }));
        await sync(a);
        await sync(b);

        server.offline = true;
        at('2026-10-01T10:00:00.000Z');
        await a.transactions.update('t1', { description: 'Edited on A at 10:00' });
        at('2026-10-01T10:05:00.000Z');
        await b.transactions.update('t1', { description: 'Edited on B at 10:05' });
        await expect(sync(a)).rejects.toThrow('Failed to fetch');
        expect(await pendingCount(a)).toBe(1);
        expect((await a.transactions.get('t1'))?.description).toBe('Edited on A at 10:00');

        server.offline = false;
        await sync(a);
        await sync(b);
        await sync(a);
        for (const db of [a, b]) expect((await db.transactions.get('t1'))?.description).toBe('Edited on B at 10:05');
      });

      it('never lets an older offline edit overwrite a newer one that reached the account first', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await a.transactions.add(tx('t1', { description: 'Original' }));
        await sync(a);
        await sync(b);

        server.offline = true;
        at('2026-10-01T10:00:00.000Z');
        await b.transactions.update('t1', { description: 'Older edit on B' });
        at('2026-10-01T11:00:00.000Z');
        await a.transactions.update('t1', { description: 'Newer edit on A' });
        server.offline = false;

        await sync(a);
        await sync(b); // B's older edit arrives last: refused, and B takes A's newer one
        await sync(a);
        for (const db of [a, b]) expect((await db.transactions.get('t1'))?.description).toBe('Newer edit on A');
        expect(await server.get(ALICE.id, 'transactions', 't1')).toMatchObject({ description: 'Newer edit on A' });
        expect(await pendingCount(b)).toBe(0);
      });

      it('sends the account’s version back to a device whose edit was refused as older, so it never stays out of step', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await a.transactions.add(tx('t1', { description: 'Original' }));
        await sync(a);
        await sync(b);

        at('2026-10-01T10:00:00.000Z');
        await a.transactions.update('t1', { description: 'Edited on A' });
        await sync(a);
        await sync(b);
        expect((await b.transactions.get('t1'))?.description).toBe('Edited on A');
        // Later changes move B's pull position past A's edit.
        at('2026-10-01T10:03:00.000Z');
        await a.transactions.add(tx('t2'));
        await sync(a);
        await sync(b);

        // B's clock runs behind: its later edit carries an earlier time and loses.
        at('2026-10-01T10:05:00.000Z');
        await b.transactions.update('t1', { description: 'Edited on B, whose clock is slow' });
        await b.syncOutbox.update(['transactions', 't1'], { queuedAt: Date.parse('2026-10-01T10:00:00.000Z') * 1000 - 1 });
        await sync(b);
        for (const db of [a, b]) expect((await db.transactions.get('t1'))?.description).toBe('Edited on A');
        expect(await server.get(ALICE.id, 'transactions', 't1')).toMatchObject({ description: 'Edited on A' });
        expect(await pendingCount(b)).toBe(0);
      });

      it('does not bring back a record deleted after an offline edit, but an edit made after the deletion wins', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await a.transactions.bulkAdd([tx('t1'), tx('t2')]);
        await sync(a);
        await sync(b);

        server.offline = true;
        at('2026-10-01T10:00:00.000Z');
        await b.transactions.update('t1', { description: 'Edited before the deletion' });
        at('2026-10-01T11:00:00.000Z');
        await a.transactions.delete('t1');
        await a.transactions.delete('t2');
        at('2026-10-01T12:00:00.000Z');
        await b.transactions.update('t2', { description: 'Edited after the deletion' });
        server.offline = false;

        await sync(a);
        await sync(b);
        await sync(a);
        for (const db of [a, b]) {
          expect(await db.transactions.get('t1')).toBeUndefined();
          expect((await db.transactions.get('t2'))?.description).toBe('Edited after the deletion');
        }
      });

      it('drops a waiting local change when a newer one arrives, and keeps it when it is the newer one', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await a.transactions.bulkAdd([tx('t1'), tx('t2')]);
        await sync(a);
        await sync(b);

        at('2026-10-01T10:00:00.000Z');
        await b.transactions.update('t1', { description: 'Older, waiting on B' });
        at('2026-10-01T11:00:00.000Z');
        await a.transactions.update('t1', { description: 'Newer from A' });
        await a.transactions.update('t2', { description: 'Older from A' });
        await sync(a);
        at('2026-10-01T12:00:00.000Z');
        await b.transactions.update('t2', { description: 'Newer, typed on B' });

        await pull(b, server.remoteFor(ALICE.id));
        expect((await b.transactions.get('t1'))?.description).toBe('Newer from A');
        expect((await b.transactions.get('t2'))?.description).toBe('Newer, typed on B');
        expect((await b.syncOutbox.toArray()).map((e) => e.key)).toEqual(['t2']);
      });

      it('resolves a budget created for the same month and category on two offline devices', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await a.budgets.add(budget('budget-z', { limitMinor: 40000 }));
        await b.budgets.add(budget('budget-a', { limitMinor: 25000 }));

        await sync(a);
        await sync(b);
        await sync(a);

        for (const db of [a, b]) expect((await db.budgets.toArray()).map((x) => x.id)).toEqual(['budget-a']);
        expect(await server.liveIds(ALICE.id, 'budgets')).toEqual(['budget-a']);
        expect(await server.tombstoned(ALICE.id, 'budgets', 'budget-z')).toBe(true);
      });

      it('resolves a bill paid for the same due date on two devices', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        const paid = { recurringId: 'bill-rent', recurringDueDate: '2026-10-01' };
        await a.transactions.add(tx('pay-1', paid));
        await b.transactions.add(tx('pay-2', paid));
        await sync(b);
        await sync(a);
        await sync(b);
        for (const db of [a, b]) expect((await db.transactions.toArray()).map((t) => t.id)).toEqual(['pay-1']);
      });

      it('applies a move and a new record in either order without a false clash', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await a.budgets.add(budget('budget-1'));
        await sync(a);
        await sync(b);

        // On A the old budget moves to November and a new October budget takes its place. The old one
        // is then edited again (in a later push, so its server time is later), so the server holds the
        // new budget first: pulled in that order, it clashes with B's stale October copy until the
        // move is applied.
        await a.budgets.update('budget-1', { month: '2026-11' });
        await a.budgets.add(budget('budget-2'));
        await sync(a);
        at('2026-10-01T09:00:01.000Z');
        await a.budgets.update('budget-1', { limitMinor: 31000 });
        await sync(a);
        const order = (await server.remoteFor(ALICE.id).pull(null)).filter((r) => r.table_name === 'budgets').map((r) => r.record_id);
        expect(order).toEqual(['budget-2', 'budget-1']);
        await sync(b);
        expect((await b.budgets.orderBy('id').toArray()).map((x) => [x.id, x.month])).toEqual([
          ['budget-1', '2026-11'],
          ['budget-2', '2026-10'],
        ]);
      });

      it('never uploads sample records, and replaces a sample record that clashes with a real one', async () => {
        const a = await signedInDevice();
        const b = await signedInDevice();
        await b.transactions.add(tx('sample-1', { isDemo: true }));
        await b.budgets.add(budget('budget-a-sample', { isDemo: true }));
        await sync(b);
        expect(await server.get(ALICE.id, 'transactions', 'sample-1')).toBeUndefined();
        expect(await server.tombstoned(ALICE.id, 'transactions', 'sample-1')).toBe(false);
        expect(await server.get(ALICE.id, 'budgets', 'budget-a-sample')).toBeUndefined();

        await a.budgets.add(budget('budget-z-real'));
        await sync(a);
        await sync(b);
        expect((await b.budgets.toArray()).map((x) => x.id)).toEqual(['budget-z-real']);
        expect(await server.liveIds(ALICE.id, 'budgets')).toEqual(['budget-z-real']);
        expect(await b.transactions.get('sample-1')).toBeDefined();
      });

      it('keeps a change made while its push was in flight queued for the next push', async () => {
        const a = await signedInDevice();
        await a.transactions.add(tx('t1', { description: 'First' }));
        const base = server.remoteFor(ALICE.id);
        let edited = false;
        const racing: SyncRemote = {
          pull: base.pull,
          push: async (rows) => {
            await base.push(rows);
            if (!edited) {
              edited = true;
              at('2026-10-01T09:30:00.000Z');
              await a.transactions.update('t1', { description: 'Second' });
            }
          },
        };
        await syncOnce(a, racing, ALICE.id);
        expect(await server.get(ALICE.id, 'transactions', 't1')).toMatchObject({ description: 'Second' });
        expect(await pendingCount(a)).toBe(0);
      });

      it('retries safely when a push reached the server but the reply was lost', async () => {
        const a = await signedInDevice();
        await a.transactions.add(tx('t1', { description: 'Saved once' }));
        const base = server.remoteFor(ALICE.id);
        let lose = true;
        const flaky: SyncRemote = {
          pull: base.pull,
          push: async (rows) => {
            await base.push(rows);
            if (lose) {
              lose = false;
              throw new TypeError('Failed to fetch');
            }
          },
        };
        await expect(syncOnce(a, flaky, ALICE.id)).rejects.toThrow('Failed to fetch');
        expect(await pendingCount(a)).toBe(1);
        await syncOnce(a, flaky, ALICE.id);
        await syncOnce(a, flaky, ALICE.id);
        expect(await pendingCount(a)).toBe(0);
        expect(await server.liveIds(ALICE.id, 'transactions')).toEqual(['t1']);
        const b = await signedInDevice();
        expect(await b.transactions.count()).toBe(1);
      });

      it('does not re-apply rows it already has', async () => {
        const a = await signedInDevice();
        await a.transactions.add(tx('t1'));
        await sync(a);
        expect((await sync(a)).pulled).toBe(0);
        server.advance(120_000);
        expect((await sync(a)).pulled).toBe(0);
      });
    });

    describe('linking a device to an account', () => {
      it('asks before uploading records made before sign-in, and changes nothing until then', async () => {
        const laptop = await device();
        await ensureDefaults(laptop);
        await laptop.transactions.bulkAdd([tx('laptop-1'), tx('sample', { isDemo: true })]);
        await laptop.syncOutbox.clear();
        await laptop.transactions.update('laptop-1', { notes: 'queued before sign-in' });

        const result = await bindToAccount(laptop, ALICE);
        expect(result).toEqual({
          kind: 'needs-consent',
          summary: { transactions: 1, accounts: 0, budgets: 0, recurring: 0, goals: 0, goalEntries: 0, categories: 0, other: 0, sample: 1 },
        });
        expect((await getMeta(laptop)).ownerUserId).toBeNull();
        expect(await pendingCount(laptop)).toBe(1);
        expect(await server.liveIds(ALICE.id, 'transactions')).toEqual([]);
      });

      it('merges approved records, letting the account keep its own versions', async () => {
        // The account already exists, with a renamed default category and its own settings.
        const phone = await signedInDevice();
        at('2026-10-01T10:00:00.000Z');
        await phone.categories.update('cat-dining', { name: 'Eating out', updatedAt: '2026-10-01T10:00:00.000Z' });
        await phone.settings.update('settings', { onboarded: true, currency: 'EUR' });
        await phone.transactions.add(tx('phone-1'));
        await sync(phone);

        // The laptop was used without an account first, and edited later than the phone.
        at('2026-10-01T11:00:00.000Z');
        const laptop = await device();
        await ensureDefaults(laptop);
        await laptop.settings.update('settings', { onboarded: true });
        await laptop.transactions.bulkAdd([tx('laptop-1', { categoryId: 'cat-dining' }), tx('sample', { isDemo: true })]);

        expect(await bindToAccount(laptop, ALICE, { uploadLocal: true })).toEqual({ kind: 'merge' });
        await sync(laptop);

        expect((await laptop.transactions.orderBy('id').toArray()).map((t) => t.id)).toEqual(['laptop-1', 'phone-1', 'sample']);
        expect((await laptop.categories.get('cat-dining'))?.name).toBe('Eating out');
        expect((await laptop.settings.get('settings'))?.currency).toBe('EUR');
        expect(await server.get(ALICE.id, 'categories', 'cat-dining')).toMatchObject({ name: 'Eating out' });
        expect(await server.get(ALICE.id, 'transactions', 'sample')).toBeUndefined();

        await sync(phone);
        expect(await phone.transactions.get('laptop-1')).toBeDefined();
        // A second sign-in on the same device doesn't upload anything twice.
        expect(await bindToAccount(laptop, ALICE)).toEqual({ kind: 'same' });
        await sync(laptop);
        expect(await server.liveIds(ALICE.id, 'transactions')).toEqual(['laptop-1', 'phone-1']);
      });

      it('uploads everything, including defaults and settings, when merging into an empty account', async () => {
        const laptop = await device();
        await ensureDefaults(laptop);
        await laptop.settings.update('settings', { onboarded: true, currency: 'USD' });
        await laptop.transactions.add(tx('laptop-1'));
        await bindToAccount(laptop, ALICE, { uploadLocal: true });
        await sync(laptop);

        const phone = await signedInDevice();
        expect((await phone.settings.get('settings'))?.currency).toBe('USD');
        expect(await phone.categories.count()).toBe(buildDefaultCategories().length);
        expect(await phone.transactions.get('laptop-1')).toBeDefined();
      });

      it('starts a device with only defaults or sample data clean, so the account settings win', async () => {
        const first = await signedInDevice();
        await first.settings.update('settings', { onboarded: true, currency: 'GBP' });
        await sync(first);

        const second = await device();
        await ensureDefaults(second);
        await second.transactions.add(tx('sample', { isDemo: true }));
        expect(await bindToAccount(second, ALICE)).toEqual({ kind: 'fresh' });
        expect(await second.transactions.count()).toBe(0);
        await sync(second);
        expect(await second.settings.get('settings')).toMatchObject({ onboarded: true, currency: 'GBP' });
        expect(await server.get(ALICE.id, 'settings', 'settings')).toMatchObject({ currency: 'GBP' });
      });

      it('warns before replacing another account’s unsynced changes, and keeps each account separate', async () => {
        const shared = await signedInDevice(ALICE);
        await shared.transactions.add(tx('alice-1'));
        await sync(shared, ALICE);
        await shared.transactions.add(tx('alice-unsynced'));

        expect(await bindToAccount(shared, BOB)).toEqual({ kind: 'other-account', pending: 1 });
        expect(await shared.transactions.count()).toBe(2);
        expect((await getMeta(shared)).ownerUserId).toBe(ALICE.id);

        expect(await bindToAccount(shared, BOB, { discardOtherAccount: true })).toEqual({ kind: 'fresh' });
        expect(await shared.transactions.count()).toBe(0);
        await sync(shared, BOB);
        await shared.transactions.add(tx('bob-1'));
        await sync(shared, BOB);

        expect(await server.liveIds(ALICE.id, 'transactions')).toEqual(['alice-1']);
        expect(await server.liveIds(BOB.id, 'transactions')).toEqual(['bob-1']);
      });

      it('counts an approved upload that hasn’t finished as unsynced when another account signs in', async () => {
        const laptop = await device();
        await ensureDefaults(laptop);
        await laptop.transactions.bulkAdd([tx('mine-1'), tx('mine-2')]);
        await bindToAccount(laptop, ALICE, { uploadLocal: true });
        server.offline = true;
        await expect(sync(laptop)).rejects.toThrow();
        server.offline = false;

        const result = await bindToAccount(laptop, BOB);
        expect(result.kind).toBe('other-account');
        expect(await laptop.transactions.count()).toBe(2);
        expect(await server.liveIds(BOB.id, 'transactions')).toEqual([]);
      });

      it('switches accounts without a warning once everything has synced', async () => {
        const shared = await signedInDevice(ALICE);
        await shared.transactions.add(tx('alice-1'));
        await sync(shared, ALICE);
        expect(await bindToAccount(shared, BOB)).toEqual({ kind: 'fresh' });
        expect(await shared.transactions.count()).toBe(0);
      });

      it('refuses to sync a device linked to a different account', async () => {
        const db = await signedInDevice(ALICE);
        await expect(syncOnce(db, server.remoteFor(BOB.id), BOB.id)).rejects.toBeInstanceOf(AccountMismatchError);
      });

      it('keeps the link and the email when the same account signs in again', async () => {
        const db = await signedInDevice(ALICE);
        await db.transactions.add(tx('pending'));
        expect(await bindToAccount(db, { ...ALICE, email: 'alice@new.example.test' })).toEqual({ kind: 'same' });
        expect(await pendingCount(db)).toBe(1);
        expect((await getMeta(db)).ownerEmail).toBe('alice@new.example.test');
      });
    });
  });
}
