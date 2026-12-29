/**
 * Reading a bank's changes from Plaid page by page (supabase/functions/_shared/plaidPages.ts). Plaid
 * lists with each page only the accounts that page's transactions belong to. All data is made up.
 */
import { describe, expect, it } from 'vitest';
import { planWrites, type PlaidAccount, type PlaidTransaction } from '../../supabase/functions/_shared/plaidMapping';
import { collectChanges, type ChangesPage } from '../../supabase/functions/_shared/plaidPages';

type Page = ChangesPage<PlaidTransaction, PlaidAccount>;

const account = (id: string): PlaidAccount => ({ account_id: id, name: id, mask: null, type: 'depository', subtype: 'checking', balances: { current: 100, iso_currency_code: 'CAD' } });
const tx = (id: string, accountId: string): PlaidTransaction => ({ transaction_id: id, account_id: accountId, amount: 5, iso_currency_code: 'CAD', date: '2026-10-10', name: `SYNTHETIC ${id}`, pending: false });

/** Plaid's answers in order: each page's transactions, with only those transactions' accounts. */
function bank(pages: PlaidTransaction[][], failures: Record<number, Error> = {}) {
  const asked: Array<string | undefined> = [];
  const fetchPage = async (cursor: string | undefined): Promise<Page> => {
    const failure = failures[asked.length];
    asked.push(cursor);
    if (failure) throw failure;
    const index = cursor === undefined || cursor === 'saved' ? 0 : Number(cursor.slice('page-'.length));
    const added = pages[index]!;
    return {
      added,
      modified: [],
      removed: [],
      accounts: [...new Set(added.map((t) => t.account_id))].map(account),
      next_cursor: `page-${index + 1}`,
      has_more: index + 1 < pages.length,
      transactions_update_status: 'HISTORICAL_UPDATE_COMPLETE',
    };
  };
  return { asked, fetchPage };
}

const plaidError = (code: string) => Object.assign(new Error(code), { code });
const history = [[tx('t1', 'chequing'), tx('t2', 'savings')], [tx('t3', 'card')], [tx('t4', 'chequing')]];

describe('reading a bank’s changes page by page', () => {
  it('keeps every page’s accounts, so a long history leaves no transaction without its account', async () => {
    const changes = await collectChanges(bank(history).fetchPage, undefined);
    expect(changes.accounts.map((a) => a.account_id).sort()).toEqual(['card', 'chequing', 'savings']);

    const writes = planWrites({ ...changes, institutionName: 'Synthetic Bank', stored: new Map(), displayCurrency: 'CAD', now: '2026-10-16T12:00:00.000Z' });
    const accounts = new Set(writes.filter((w) => w.table_name === 'accounts').map((w) => w.record_id));
    const transactions = writes.filter((w) => w.table_name === 'transactions');
    expect(transactions).toHaveLength(4);
    expect(transactions.filter((w) => !accounts.has(String(w.data?.accountId)))).toEqual([]);
  });

  it('follows the pages from the saved position and returns where the next refresh continues', async () => {
    const { asked, fetchPage } = bank(history);
    const changes = await collectChanges(fetchPage, 'saved');
    expect(asked).toEqual(['saved', 'page-1', 'page-2']);
    expect(changes.cursor).toBe('page-3');
    expect(changes.added.map((t) => t.transaction_id)).toEqual(['t1', 't2', 't3', 't4']);
    expect(changes.updateStatus).toBe('HISTORICAL_UPDATE_COMPLETE');
  });

  it('starts again when the bank changes data mid-way, without keeping anything twice', async () => {
    const { asked, fetchPage } = bank(history, { 2: plaidError('TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION') });
    const changes = await collectChanges(fetchPage, 'saved');
    expect(asked).toEqual(['saved', 'page-1', 'page-2', 'saved', 'page-1', 'page-2']);
    expect(changes.added.map((t) => t.transaction_id)).toEqual(['t1', 't2', 't3', 't4']);
    expect(changes.accounts).toHaveLength(3);
  });

  it('passes on any other failure', async () => {
    const { fetchPage } = bank(history, { 1: plaidError('ITEM_LOGIN_REQUIRED') });
    await expect(collectChanges(fetchPage, undefined)).rejects.toMatchObject({ code: 'ITEM_LOGIN_REQUIRED' });
  });
});
