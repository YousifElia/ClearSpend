/**
 * Reads everything a bank has changed since the last refresh from Plaid's /transactions/sync, which
 * answers in pages of up to 500 transactions. Pure and dependency-free, like plaidMapping.ts, so the
 * app's test suite checks it (src/sync/plaidPages.test.ts).
 *
 * Each page lists only the accounts its own transactions belong to, so the accounts of every page are
 * kept: with the last page's list alone, a long first import leaves transactions without an account.
 * Accounts that carry no transactions (investment and retirement accounts) are never listed.
 */

export interface ChangesPage<Transaction, Account extends { account_id: string }> {
  added: Transaction[];
  modified: Transaction[];
  removed: Array<{ transaction_id: string }>;
  accounts?: Account[];
  next_cursor: string;
  has_more: boolean;
  transactions_update_status?: string;
}

export interface Changes<Transaction, Account> {
  added: Transaction[];
  modified: Transaction[];
  removed: Array<{ transaction_id: string }>;
  accounts: Account[];
  /** Where the next refresh continues. */
  cursor: string | undefined;
  updateStatus: string;
}

/** A refresh stops after this many pages; the next one continues from the saved cursor. */
const MAX_PAGES = 100;

export async function collectChanges<Transaction, Account extends { account_id: string }>(
  fetchPage: (cursor: string | undefined) => Promise<ChangesPage<Transaction, Account>>,
  start: string | undefined,
): Promise<Changes<Transaction, Account>> {
  const nothingYet = (): Changes<Transaction, Account> => ({ added: [], modified: [], removed: [], accounts: [], cursor: start, updateStatus: '' });
  let changes = nothingYet();
  let accounts = new Map<string, Account>();

  for (let page = 0; page < MAX_PAGES; page++) {
    let answer: ChangesPage<Transaction, Account>;
    try {
      answer = await fetchPage(changes.cursor);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION') throw error;
      // The bank changed data mid-way: start this refresh again from where it began.
      changes = nothingYet();
      accounts = new Map();
      continue;
    }
    changes.added.push(...answer.added);
    changes.modified.push(...answer.modified);
    changes.removed.push(...answer.removed);
    for (const account of answer.accounts ?? []) accounts.set(account.account_id, account);
    changes.updateStatus = answer.transactions_update_status ?? changes.updateStatus;
    changes.cursor = answer.next_cursor;
    if (!answer.has_more) break;
  }
  return { ...changes, accounts: [...accounts.values()] };
}
