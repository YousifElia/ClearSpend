/**
 * Bank refreshes racing with edits on devices, against the real SQL (shared by every backend that
 * runs it):
 *  - src/sync/bankSync.test.ts: the migrations on PGlite;
 *  - src/integration/engine.integration.ts: the local Supabase stack.
 *
 * A bank refresh here is what the `plaid` Edge Function does with one /transactions/sync result
 * (supabase/functions/plaid/index.ts): read the context, plan the writes with the shared mapping,
 * apply them with plaid_apply_sync. Plaid itself isn't called; its data is synthetic.
 *
 * Who controls what (README, "Bank connections"): the bank controls a transaction's amount and date,
 * whether it exists, and, until the person edits it, everything else; once edited, the type,
 * category, description, notes and "excluded" are the person's. None of this may depend on whether
 * the device had synced before the bank refreshed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bankAccountId, bankTransactionId, planWrites, type PlaidAccount, type PlaidTransaction, type RecordWrite } from '../../supabase/functions/_shared/plaidMapping';
import { ClearSpendDB } from '../data/db';
import { computeTrackedBalances } from '../domain/accounts';
import type { Transaction } from '../domain/types';
import type { BankSyncContext } from '../test/pgliteSupabase';
import { bindToAccount, pendingCount, pull, syncOnce, type SyncRemote } from './engine';
import { ALICE, type SyncBackend } from './engineScenarios';

/** A server that can also act as the plaid function's database side. */
export interface BankBackend extends SyncBackend {
  /** A connection for the user, as stored after Plaid Link. */
  connectBank(userId: string): Promise<string>;
  bankContext(userId: string, itemId: string): Promise<BankSyncContext | null>;
  applyBank(userId: string, itemId: string, cursor: string | null, writes: RecordWrite[], versions: Record<string, string>): Promise<{ written: number; skipped: number }>;
}

interface Feed {
  added?: PlaidTransaction[];
  modified?: PlaidTransaction[];
  removed?: Array<{ transaction_id: string }>;
  accounts?: PlaidAccount[];
}

const chequing = (current = 1000): PlaidAccount => ({
  account_id: 'acc-chq',
  name: 'Chequing',
  mask: '0000',
  type: 'depository',
  subtype: 'checking',
  balances: { current, iso_currency_code: 'CAD' },
});

const plaidTx = (id: string, amount: number, extra: Partial<PlaidTransaction> = {}): PlaidTransaction => ({
  transaction_id: id,
  account_id: 'acc-chq',
  amount,
  iso_currency_code: 'CAD',
  date: '2026-09-28',
  name: `SYNTHETIC GROCER ${id}`,
  merchant_name: null,
  pending: false,
  personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_GROCERIES' },
  ...extra,
});

const TX = bankTransactionId;
const ACCOUNT = bankAccountId('acc-chq');

export function defineBankSyncScenarios(backends: Array<[string, () => Promise<BankBackend>]>): void {
  let n = 0;
  let cursors = 0;
  const open: ClearSpendDB[] = [];

  async function device(): Promise<ClearSpendDB> {
    const db = new ClearSpendDB(`bank-sync-test-${n++}`);
    await db.open();
    open.push(db);
    return db;
  }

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

  /** An edit the way the app makes one (src/data/transactions.ts): every edit moves updatedAt on. */
  const edit = (db: ClearSpendDB, id: string, changes: Partial<Transaction>) => db.transactions.update(id, { ...changes, updatedAt: new Date().toISOString() });

  describe.each(backends)('bank refreshes and unsynced edits against the %s', (_name, makeServer) => {
    let server: BankBackend;
    let item: string;
    beforeEach(async () => {
      server = await makeServer();
      item = await server.connectBank(ALICE.id);
    });

    const sync = (db: ClearSpendDB) => syncOnce(db, server.remoteFor(ALICE.id), ALICE.id);

    async function signedInDevice(): Promise<ClearSpendDB> {
      const db = await device();
      await bindToAccount(db, ALICE);
      await sync(db);
      return db;
    }

    /** Read what a refresh needs and plan it, as the plaid function does; the result applies it. */
    async function readBank(feed: Feed): Promise<() => Promise<{ written: number; skipped: number }>> {
      const context = await server.bankContext(ALICE.id, item);
      if (!context) throw new Error('No bank connection');
      const stored = new Map(context.records.map((r) => [r.record_id, { data: r.data, deleted: r.deleted }]));
      const versions = Object.fromEntries(context.records.map((r) => [r.record_id, r.updated_at]));
      const writes = planWrites({
        added: feed.added ?? [],
        modified: feed.modified ?? [],
        removed: feed.removed ?? [],
        accounts: feed.accounts ?? [],
        institutionName: context.institutionName,
        stored,
        displayCurrency: context.currency,
        now: new Date().toISOString(),
      });
      const cursor = `cursor-${++cursors}`;
      return () => server.applyBank(ALICE.id, item, cursor, writes, versions);
    }

    const refresh = async (feed: Feed) => (await readBank(feed))();

    /** The record is the same on the server and on every device. */
    async function expectEverywhere(devices: ClearSpendDB[], id: string, expected: Record<string, unknown>, table = 'transactions') {
      expect(await server.get(ALICE.id, table, id), `server: ${id}`).toMatchObject(expected);
      for (const [i, db] of devices.entries()) expect(await db.table(table).get(id), `device ${i + 1}: ${id}`).toMatchObject(expected);
    }

    async function expectGoneEverywhere(devices: ClearSpendDB[], id: string) {
      expect(await server.tombstoned(ALICE.id, 'transactions', id), `server: ${id}`).toBe(true);
      for (const [i, db] of devices.entries()) expect(await db.transactions.get(id), `device ${i + 1}: ${id}`).toBeUndefined();
    }

    it('keeps a category changed offline when the bank then updates the transaction', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing()] });
      const phone = await signedInDevice();
      const laptop = await signedInDevice();
      expect(await phone.transactions.get(TX('g1'))).toMatchObject({ categoryId: 'cat-groceries', amountMinor: 4211 });

      server.offline = true;
      at('2026-10-01T10:00:00.000Z');
      await edit(phone, TX('g1'), { categoryId: 'cat-dining' });
      await expect(sync(phone)).rejects.toThrow('Failed to fetch');

      at('2026-10-01T10:05:00.000Z');
      await refresh({ modified: [plaidTx('g1', 44)], accounts: [chequing()] });
      server.offline = false;

      at('2026-10-01T10:10:00.000Z');
      await sync(phone);
      await sync(laptop);
      await sync(phone);
      await expectEverywhere([phone, laptop], TX('g1'), { categoryId: 'cat-dining', amountMinor: 4400 });
    });

    it('keeps a description edited offline when a bank refresh arrives first, even if the device hears of it before sending the edit', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing()] });
      const phone = await signedInDevice();
      const laptop = await signedInDevice();

      at('2026-10-01T10:00:00.000Z');
      await edit(phone, TX('g1'), { description: 'Groceries for the party' });
      at('2026-10-01T10:05:00.000Z');
      await refresh({ modified: [plaidTx('g1', 42.5, { merchant_name: 'Synthetic Grocer' })], accounts: [chequing()] });

      // The phone pulls before it pushes (its edit was made while a sync was running).
      await pull(phone, server.remoteFor(ALICE.id));
      expect(await pendingCount(phone)).toBe(1);
      expect((await phone.transactions.get(TX('g1')))?.description).toBe('Groceries for the party');

      at('2026-10-01T10:10:00.000Z');
      await sync(phone);
      await sync(laptop);
      await sync(phone);
      await expectEverywhere([phone, laptop], TX('g1'), { description: 'Groceries for the party', amountMinor: 4250 });
    });

    it('brings a transaction in once when it posts, without touching an edit waiting on a device', async () => {
      await refresh({ added: [plaidTx('g1', 42.11), plaidTx('p1', 18.5, { pending: true })], accounts: [chequing()] });
      const phone = await signedInDevice();
      const laptop = await signedInDevice();
      expect(await phone.transactions.get(TX('p1'))).toBeUndefined();

      at('2026-10-01T10:00:00.000Z');
      await edit(phone, TX('g1'), { notes: 'Split with Sam' });
      // Plaid posts the pending transaction under a new id and removes the pending one; a retried
      // refresh can deliver the same changes again.
      const posted: Feed = { added: [plaidTx('p2', 18.75)], removed: [{ transaction_id: 'p1' }], accounts: [chequing()] };
      at('2026-10-01T10:05:00.000Z');
      await refresh(posted);
      await refresh(posted);

      at('2026-10-01T10:10:00.000Z');
      await sync(phone);
      await sync(laptop);
      await sync(phone);
      expect(await server.liveIds(ALICE.id, 'transactions')).toEqual([TX('g1'), TX('p2')]);
      expect(await server.tombstoned(ALICE.id, 'transactions', TX('p1'))).toBe(false);
      for (const db of [phone, laptop]) expect((await db.transactions.toArray()).map((t) => t.id).sort()).toEqual([TX('g1'), TX('p2')]);
      await expectEverywhere([phone, laptop], TX('p2'), { amountMinor: 1875 });
      await expectEverywhere([phone, laptop], TX('g1'), { notes: 'Split with Sam' });
    });

    it('keeps the type and category the person chose when the bank reclassifies a transaction they edited', async () => {
      const money = (amount: number, primary: string, detailed: string) => plaidTx('r1', amount, { personal_finance_category: { primary, detailed } });
      await refresh({ added: [money(-15, 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE')], accounts: [chequing()] });
      const phone = await signedInDevice();
      const laptop = await signedInDevice();
      expect(await phone.transactions.get(TX('r1'))).toMatchObject({ type: 'refund', categoryId: 'cat-shopping' });

      at('2026-10-01T10:00:00.000Z');
      await edit(phone, TX('r1'), { type: 'income', categoryId: 'cat-other-income', notes: 'Sam paid me back' });
      await sync(phone);

      at('2026-10-01T10:05:00.000Z');
      await refresh({ modified: [money(-15.5, 'GENERAL_SERVICES', 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES')], accounts: [chequing()] });
      await sync(phone);
      await sync(laptop);
      await expectEverywhere([phone, laptop], TX('r1'), { type: 'income', categoryId: 'cat-other-income', notes: 'Sam paid me back', excluded: false, amountMinor: 1550 });
    });

    it('lets a deletion made offline win over a bank update, and the bank never brings it back', async () => {
      await refresh({ added: [plaidTx('g1', 42.11), plaidTx('g2', 10)], accounts: [chequing()] });
      const phone = await signedInDevice();
      const laptop = await signedInDevice();

      at('2026-10-01T10:00:00.000Z');
      await phone.transactions.delete(TX('g1'));
      at('2026-10-01T10:05:00.000Z');
      await refresh({ modified: [plaidTx('g1', 44)], accounts: [chequing()] });

      at('2026-10-01T10:10:00.000Z');
      await sync(phone);
      await sync(laptop);
      await sync(phone);
      await expectGoneEverywhere([phone, laptop], TX('g1'));

      at('2026-10-01T10:15:00.000Z');
      await refresh({ modified: [plaidTx('g1', 45)], accounts: [chequing()] });
      await sync(phone);
      await sync(laptop);
      await expectGoneEverywhere([phone, laptop], TX('g1'));
      await expectEverywhere([phone, laptop], TX('g2'), { amountMinor: 1000 });
    });

    it('keeps a transaction the bank removed removed, even after an edit made offline', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing()] });
      const phone = await signedInDevice();

      at('2026-10-01T10:00:00.000Z');
      await refresh({ removed: [{ transaction_id: 'g1' }], accounts: [chequing()] });
      at('2026-10-01T10:05:00.000Z');
      await edit(phone, TX('g1'), { notes: 'Checked the receipt' });

      at('2026-10-01T10:10:00.000Z');
      await sync(phone);
      await sync(phone);
      const laptop = await signedInDevice();
      await expectGoneEverywhere([phone, laptop], TX('g1'));
      expect(await pendingCount(phone)).toBe(0);
    });

    it('retries a push whose reply was lost without undoing the bank’s update', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing()] });
      const phone = await signedInDevice();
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

      at('2026-10-01T10:00:00.000Z');
      await edit(phone, TX('g1'), { categoryId: 'cat-dining' });
      await expect(syncOnce(phone, flaky, ALICE.id)).rejects.toThrow('Failed to fetch');
      expect(await pendingCount(phone)).toBe(1);

      at('2026-10-01T10:05:00.000Z');
      await refresh({ modified: [plaidTx('g1', 44)], accounts: [chequing()] });
      at('2026-10-01T10:10:00.000Z');
      await syncOnce(phone, flaky, ALICE.id);
      await syncOnce(phone, flaky, ALICE.id);
      const laptop = await signedInDevice();
      await expectEverywhere([phone, laptop], TX('g1'), { categoryId: 'cat-dining', amountMinor: 4400 });
      expect(await pendingCount(phone)).toBe(0);
    });

    it('retries a bank refresh that collided with an edit, keeping both', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing()] });
      const phone = await signedInDevice();

      at('2026-10-01T10:00:00.000Z');
      const apply = await readBank({ modified: [plaidTx('g1', 44)] });
      at('2026-10-01T10:01:00.000Z');
      await edit(phone, TX('g1'), { description: 'Weekly shop' });
      await sync(phone);
      at('2026-10-01T10:02:00.000Z');
      expect((await apply()).skipped).toBe(1);
      expect(await server.get(ALICE.id, 'transactions', TX('g1'))).toMatchObject({ description: 'Weekly shop', amountMinor: 4211 });

      // The refresh didn't move its cursor, so Plaid sends the same change again.
      at('2026-10-01T10:03:00.000Z');
      await refresh({ modified: [plaidTx('g1', 44)] });
      await sync(phone);
      const laptop = await signedInDevice();
      await expectEverywhere([phone, laptop], TX('g1'), { description: 'Weekly shop', amountMinor: 4400 });
    });

    it('ends with the bank’s latest amount when an offline device missed several bank updates', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing()] });
      const phone = await signedInDevice();

      at('2026-10-01T10:00:00.000Z');
      await edit(phone, TX('g1'), { notes: 'Receipt in the drawer' });
      at('2026-10-01T10:05:00.000Z');
      await refresh({ modified: [plaidTx('g1', 43, { date: '2026-09-29' })], accounts: [chequing()] });
      at('2026-10-01T10:06:00.000Z');
      await refresh({ modified: [plaidTx('g1', 44.25, { date: '2026-09-30' })], accounts: [chequing()] });

      at('2026-10-01T10:10:00.000Z');
      await sync(phone);
      await sync(phone);
      const laptop = await signedInDevice();
      await expectEverywhere([phone, laptop], TX('g1'), { notes: 'Receipt in the drawer', amountMinor: 4425, date: '2026-09-30' });
    });

    it('keeps an amount the person changed after seeing the bank’s', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing()] });
      const phone = await signedInDevice();
      at('2026-10-01T10:00:00.000Z');
      await refresh({ modified: [plaidTx('g1', 44)], accounts: [chequing()] });
      await sync(phone);
      expect((await phone.transactions.get(TX('g1')))?.amountMinor).toBe(4400);

      at('2026-10-01T10:05:00.000Z');
      await edit(phone, TX('g1'), { amountMinor: 2200, notes: 'My half' });
      await sync(phone);
      const laptop = await signedInDevice();
      await expectEverywhere([phone, laptop], TX('g1'), { amountMinor: 2200, notes: 'My half' });
    });

    it('keeps a bank account renamed offline, with a tracked balance that still matches the bank', async () => {
      await refresh({ added: [plaidTx('g1', 42.11)], accounts: [chequing(1000)] });
      const phone = await signedInDevice();
      const laptop = await signedInDevice();

      at('2026-10-01T10:00:00.000Z');
      await phone.accounts.update(ACCOUNT, { name: 'Everyday account', updatedAt: new Date().toISOString() });
      at('2026-10-01T10:05:00.000Z');
      await refresh({ added: [plaidTx('g2', 10)], accounts: [chequing(985)] });

      at('2026-10-01T10:10:00.000Z');
      await sync(phone);
      await sync(laptop);
      await sync(phone);
      await expectEverywhere([phone, laptop], ACCOUNT, { name: 'Everyday account' }, 'accounts');
      for (const db of [phone, laptop]) {
        const balances = computeTrackedBalances(await db.accounts.toArray(), await db.transactions.toArray());
        expect(balances.get(ACCOUNT)).toBe(98500);
      }
    });
  });
}
