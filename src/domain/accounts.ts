/**
 * Tracked account balances (docs/FINANCIAL_RULES.md §3).
 *
 * These are estimates computed only from what has been recorded in ClearSpend:
 *   opening balance + income + refunds − expenses + transfers in − transfers out.
 * They are never presented as the real bank balance. Excluded transactions still move money
 * (exclusion only removes them from spending reports), so they do affect tracked balances.
 */
import type { Account, AccountType, ID, Transaction } from './types';

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Chequing',
  savings: 'Savings',
  credit: 'Credit card',
  cash: 'Cash',
  other: 'Other',
};

export function computeTrackedBalances(accounts: readonly Account[], transactions: readonly Transaction[]): Map<ID, number> {
  const balances = new Map<ID, number>();
  for (const account of accounts) balances.set(account.id, account.openingBalanceMinor);
  const add = (id: ID | null, delta: number) => {
    if (id && balances.has(id)) balances.set(id, (balances.get(id) ?? 0) + delta);
  };
  for (const t of transactions) {
    if (t.type === 'income' || t.type === 'refund') add(t.accountId, t.amountMinor);
    else if (t.type === 'expense') add(t.accountId, -t.amountMinor);
    else {
      add(t.accountId, -t.amountMinor);
      add(t.toAccountId, t.amountMinor);
    }
  }
  return balances;
}

/** Credit-card balances read better as "owed" amounts. */
export function describeBalance(account: Account, balanceMinor: number): { label: string; amountMinor: number } {
  if (account.type === 'credit') {
    if (balanceMinor < 0) return { label: 'Owed', amountMinor: -balanceMinor };
    return { label: balanceMinor === 0 ? 'Paid off' : 'Credit', amountMinor: balanceMinor };
  }
  return { label: 'Tracked balance', amountMinor: balanceMinor };
}
