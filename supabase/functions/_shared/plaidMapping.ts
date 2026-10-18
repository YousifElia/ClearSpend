/**
 * Turns Plaid data into ClearSpend records. Pure and dependency-free: the `plaid` Edge Function (Deno)
 * uses it on the server, and the app's test suite checks it against ClearSpend's own record schemas
 * (src/sync/plaidMapping.test.ts).
 *
 * Rules:
 *  - Plaid amounts are positive for money leaving the account. Outflows become expenses; inflows
 *    become income (paycheques, interest) or refunds (money back from a merchant).
 *  - Moves between the person's own accounts (transfers, credit-card payments, the payment side
 *    arriving on a loan account) and borrowed money (loan disbursements) can't be paired reliably,
 *    so they're kept with "excluded" set: they still count toward tracked balances but never as
 *    spending or income.
 *  - Pending transactions are skipped until they post (Plaid replaces them with a new id).
 *  - The bank owns the amount and date. Until the person edits a transaction, it follows the bank's
 *    latest view, including a changed category (Plaid sometimes re-categorizes a transaction after
 *    first sending it). Once they edit it, their choices (type, category, description, notes,
 *    excluded, links) are kept and the bank only updates the amount and date. A transaction the
 *    person deleted stays deleted. The server applies the same split when an edit and a bank refresh
 *    cross (supabase/migrations/20261018120000_bank_edit_merge.sql).
 *  - "Edited by the person" is recorded the way the app records any edit: `updatedAt` moves away
 *    from `createdAt`. Bank writes keep the two equal.
 *  - Bank accounts get an opening balance that makes ClearSpend's tracked balance equal the bank's
 *    reported balance at each refresh, until the person edits the account themselves.
 */

export interface PlaidTransaction {
  transaction_id: string;
  account_id: string;
  amount: number;
  iso_currency_code: string | null;
  unofficial_currency_code?: string | null;
  date: string;
  name: string;
  merchant_name?: string | null;
  pending: boolean;
  personal_finance_category?: { primary: string; detailed: string } | null;
}

export interface PlaidAccount {
  account_id: string;
  name: string;
  official_name?: string | null;
  mask?: string | null;
  type: string;
  subtype?: string | null;
  balances: { current: number | null; available?: number | null; iso_currency_code: string | null };
}

/** A stored record as the server sees it: its data, or a tombstone. */
export interface StoredRecord {
  data: Record<string, unknown> | null;
  deleted: boolean;
}

export interface RecordWrite {
  table_name: 'transactions' | 'accounts';
  record_id: string;
  data: Record<string, unknown> | null;
  deleted: boolean;
}

export const bankTransactionId = (transactionId: string) => `plaid-tx-${transactionId}`;
export const bankAccountId = (accountId: string) => `plaid-acct-${accountId}`;

const toMinor = (amount: number) => Math.round(Math.abs(amount) * 100);

type Kind = { type: 'expense' | 'income' | 'refund'; categoryId: string | null; excluded: boolean };

/** How a Plaid transaction counts in ClearSpend. */
export function classify(t: Pick<PlaidTransaction, 'amount' | 'personal_finance_category'>): Kind {
  const primary = t.personal_finance_category?.primary ?? '';
  const detailed = t.personal_finance_category?.detailed ?? '';
  const inflow = t.amount < 0;

  if (primary === 'TRANSFER_IN' || primary === 'TRANSFER_OUT' || detailed === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT') {
    return { type: inflow ? 'income' : 'expense', categoryId: null, excluded: true };
  }
  // Money arriving on a loan account is the payment made from another of your accounts, and a loan
  // disbursement is borrowed money: neither is income or a refund.
  if (inflow && (primary === 'LOAN_PAYMENTS' || primary === 'LOAN_DISBURSEMENTS')) {
    return { type: 'income', categoryId: null, excluded: true };
  }
  if (inflow && primary === 'INCOME') {
    if (detailed === 'INCOME_WAGES') return { type: 'income', categoryId: 'cat-employment', excluded: false };
    if (detailed === 'INCOME_DIVIDENDS' || detailed === 'INCOME_INTEREST_EARNED') return { type: 'income', categoryId: 'cat-investment', excluded: false };
    return { type: 'income', categoryId: 'cat-other-income', excluded: false };
  }
  return { type: inflow ? 'refund' : 'expense', categoryId: expenseCategory(primary, detailed), excluded: false };
}

function expenseCategory(primary: string, detailed: string): string {
  switch (primary) {
    case 'FOOD_AND_DRINK':
      return detailed === 'FOOD_AND_DRINK_GROCERIES' ? 'cat-groceries' : 'cat-dining';
    case 'RENT_AND_UTILITIES':
      return detailed === 'RENT_AND_UTILITIES_RENT' ? 'cat-housing' : 'cat-bills';
    case 'HOME_IMPROVEMENT':
      return 'cat-housing';
    case 'TRANSPORTATION':
      return 'cat-transportation';
    case 'TRAVEL':
      return 'cat-travel';
    case 'GENERAL_MERCHANDISE':
      return 'cat-shopping';
    case 'ENTERTAINMENT':
      return 'cat-entertainment';
    case 'MEDICAL':
    case 'PERSONAL_CARE':
      return 'cat-health';
    case 'LOAN_PAYMENTS':
      return 'cat-debt';
    case 'GENERAL_SERVICES':
      return detailed === 'GENERAL_SERVICES_EDUCATION' ? 'cat-education' : 'cat-other';
    default:
      return 'cat-other';
  }
}

/**
 * The record for a Plaid transaction, or null when it shouldn't be written (pending, or deleted by
 * the person). `existing` is what the account already holds under the same id.
 */
export function toTransactionRecord(t: PlaidTransaction, existing: StoredRecord | undefined, now: string, displayCurrency: string | null): Record<string, unknown> | null {
  if (t.pending) return null;
  if (existing?.deleted) return null;
  const kind = classify(t);
  const currency = t.iso_currency_code ?? t.unofficial_currency_code ?? null;
  const bankOwned = { amountMinor: toMinor(t.amount), date: t.date };
  const editedByPerson = existing?.data && existing.data.updatedAt !== existing.data.createdAt;
  if (existing?.data && editedByPerson) return { ...existing.data, ...bankOwned };
  const createdAt = (existing?.data?.createdAt as string | undefined) ?? now;
  const currencyNote = currency && displayCurrency && currency !== displayCurrency ? `Bank amount in ${currency}; ClearSpend doesn't convert currencies.` : '';
  return {
    id: bankTransactionId(t.transaction_id),
    type: kind.type,
    ...bankOwned,
    description: (t.merchant_name || t.name || 'Bank transaction').slice(0, 500),
    categoryId: kind.categoryId,
    accountId: bankAccountId(t.account_id),
    toAccountId: null,
    notes: kind.excluded ? `Moved between accounts at the bank; kept out of reports.${currencyNote ? ` ${currencyNote}` : ''}` : currencyNote,
    excluded: kind.excluded,
    isDemo: false,
    source: 'bank',
    importBatchId: null,
    importFingerprint: null,
    recurringId: null,
    recurringDueDate: null,
    goalEntryId: null,
    createdAt,
    // Kept equal to createdAt while the bank manages it, so a later edit by the person is detectable.
    updatedAt: createdAt,
  };
}

function accountType(a: PlaidAccount): 'checking' | 'savings' | 'credit' | 'other' {
  if (a.type === 'credit') return 'credit';
  if (a.type === 'depository') return a.subtype === 'savings' ? 'savings' : a.subtype === 'checking' ? 'checking' : 'other';
  return 'other';
}

/** The bank's balance in ClearSpend's terms: money owed (credit, loans) is negative. */
export function bankBalanceMinor(a: PlaidAccount): number | null {
  if (a.balances.current === null || a.balances.current === undefined) return null;
  const minor = Math.round(a.balances.current * 100);
  return a.type === 'credit' || a.type === 'loan' ? -minor : minor;
}

/** How a stored transaction moves its account's tracked balance (see src/domain/accounts.ts). */
function effect(tx: Record<string, unknown>): number {
  const amount = Number(tx.amountMinor) || 0;
  if (tx.type === 'income' || tx.type === 'refund') return amount;
  if (tx.type === 'expense') return -amount;
  return 0;
}

/**
 * The account record for a Plaid account. `transactions` are all of this account's live bank
 * transactions after this refresh; the opening balance makes the tracked balance match the bank.
 */
export function toAccountRecord(
  a: PlaidAccount,
  institutionName: string | null,
  existing: StoredRecord | undefined,
  transactions: Array<Record<string, unknown>>,
  now: string,
): Record<string, unknown> | null {
  if (existing?.deleted) return null;
  const editedByPerson = existing?.data && existing.data.updatedAt !== existing.data.createdAt;
  if (existing?.data && editedByPerson) return null;
  const balance = bankBalanceMinor(a);
  const net = transactions.reduce((sum, tx) => sum + effect(tx), 0);
  const opening = balance === null ? (existing?.data?.openingBalanceMinor as number | undefined) ?? 0 : balance - net;
  const name = [institutionName, a.name].filter(Boolean).join(' ') + (a.mask ? ` ••${a.mask}` : '');
  const createdAt = (existing?.data?.createdAt as string | undefined) ?? now;
  return {
    id: bankAccountId(a.account_id),
    name: name.slice(0, 60),
    type: accountType(a),
    openingBalanceMinor: opening,
    archived: false,
    isDemo: false,
    createdAt,
    // Kept equal to createdAt while ClearSpend manages it, so a later edit by the person is detectable.
    updatedAt: createdAt,
  };
}

/**
 * Everything one refresh writes: new and updated transactions, deletions the bank reported, and the
 * accounts with their opening balances. `stored` holds the account's existing bank records by id.
 */
export function planWrites(input: {
  added: PlaidTransaction[];
  modified: PlaidTransaction[];
  removed: Array<{ transaction_id: string }>;
  accounts: PlaidAccount[];
  institutionName: string | null;
  stored: Map<string, StoredRecord>;
  displayCurrency: string | null;
  now: string;
}): RecordWrite[] {
  const writes: RecordWrite[] = [];
  const live = new Map<string, Record<string, unknown>>();
  for (const [id, record] of input.stored) if (id.startsWith('plaid-tx-') && !record.deleted && record.data) live.set(id, record.data);

  for (const t of [...input.added, ...input.modified]) {
    const id = bankTransactionId(t.transaction_id);
    const data = toTransactionRecord(t, input.stored.get(id), input.now, input.displayCurrency);
    if (!data) continue;
    writes.push({ table_name: 'transactions', record_id: id, data, deleted: false });
    live.set(id, data);
  }
  for (const r of input.removed) {
    const id = bankTransactionId(r.transaction_id);
    const existing = input.stored.get(id);
    live.delete(id);
    if (existing && !existing.deleted) writes.push({ table_name: 'transactions', record_id: id, data: null, deleted: true });
  }
  for (const a of input.accounts) {
    const id = bankAccountId(a.account_id);
    const transactions = [...live.values()].filter((tx) => tx.accountId === id);
    const data = toAccountRecord(a, input.institutionName, input.stored.get(id), transactions, input.now);
    if (data) writes.push({ table_name: 'accounts', record_id: id, data, deleted: false });
  }
  return writes;
}
