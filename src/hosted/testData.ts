/**
 * Which records in a hosted test account a test run could have made, so the account can be emptied
 * safely (src/hosted/hostedStack.ts and e2e-hosted/hostedApi.ts). Anything else means the account
 * isn't a dedicated test account, and the tests refuse to empty it. No dependencies: Playwright's
 * loader uses this too. Tested in testData.test.ts.
 */

/** The Plaid Sandbox test bank the hosted tests connect (one of Plaid's made-up banks). */
export const SANDBOX_BANK = 'First Platypus Bank';

export interface StoredRow {
  table_name: string;
  record_id: string;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

/**
 * The account "Start fresh" adds on the welcome screen (src/features/onboarding/Welcome.tsx), as long
 * as nobody has edited it. The browser tests start each new account that way.
 */
const isUntouchedStarterAccount = (r: StoredRow) =>
  r.table_name === 'accounts' && r.data?.name === 'Chequing' && r.data.openingBalanceMinor === 0 && r.data.updatedAt === r.data.createdAt;

/**
 * The rows a test run wouldn't have made. Allowed: deletion markers, the default categories and
 * settings, the untouched starter account, the tests' own "hosted-…" records and "E2E …"
 * transactions, and bank records only when they belong to an account of Plaid's Sandbox test bank. A
 * real bank's records never pass.
 */
export function foreignRows(rows: readonly StoredRow[]): StoredRow[] {
  const sandboxAccounts = new Set(
    rows
      .filter((r) => r.table_name === 'accounts' && r.record_id.startsWith('plaid-') && !r.deleted && String(r.data?.name ?? '').startsWith(SANDBOX_BANK))
      .map((r) => r.record_id),
  );
  const fromTests = (r: StoredRow) =>
    r.deleted ||
    r.table_name === 'categories' ||
    r.table_name === 'settings' ||
    isUntouchedStarterAccount(r) ||
    r.record_id.startsWith('hosted-') ||
    String(r.data?.description ?? '').startsWith('E2E ') ||
    (r.table_name === 'accounts' && sandboxAccounts.has(r.record_id)) ||
    (r.table_name === 'transactions' && r.record_id.startsWith('plaid-') && sandboxAccounts.has(String(r.data?.accountId ?? '')));
  return rows.filter((r) => !fromTests(r));
}

/** Why a test account isn't emptied. Names the records (table and id, never their contents). */
export function refusal(label: string, foreign: readonly StoredRow[]): string {
  const named = foreign.slice(0, 5).map((r) => `${r.table_name} ${r.record_id}`);
  if (foreign.length > named.length) named.push('…');
  return `Test account ${label} holds ${foreign.length} record(s) that don't look like test data (${named.join(', ')}). Use a dedicated test account.`;
}
