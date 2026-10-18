/**
 * Test-only access to Plaid's Sandbox and to the local database, for the bank-connection browser
 * tests. Runs in the Playwright (Node) process: the Plaid keys are read from supabase/functions/.env
 * here and never reach the browser. Reading a stored access token from Vault uses admin database
 * access inside the local container, the way an auditor would; the app has no such access.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import type { PlaidAccount, PlaidTransaction } from '../supabase/functions/_shared/plaidMapping';

function sandboxKeys(): { clientId: string; secret: string } | null {
  const file = 'supabase/functions/.env';
  if (!existsSync(file)) return null;
  const vars = Object.fromEntries(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
  );
  return vars.PLAID_CLIENT_ID && vars.PLAID_SECRET && (vars.PLAID_ENV || 'sandbox') === 'sandbox' ? { clientId: vars.PLAID_CLIENT_ID, secret: vars.PLAID_SECRET } : null;
}

/** Sandbox keys, or null (the tests that need them are then reported as skipped). */
export const plaidKeys = sandboxKeys();

export async function plaidApi<T>(path: string, body: Record<string, unknown>): Promise<T> {
  if (!plaidKeys) throw new Error('No Plaid Sandbox keys');
  const res = await fetch(`https://sandbox.plaid.com${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: plaidKeys.clientId, secret: plaidKeys.secret, ...body }),
  });
  const payload = (await res.json()) as T & { error_code?: string };
  if (!res.ok) throw Object.assign(new Error(`Plaid ${path}: ${payload.error_code}`), { code: payload.error_code });
  return payload;
}

/**
 * A public token for Plaid's test bank (First Platypus Bank, ins_109508): what Plaid Link hands the
 * app after the person signs in there with a Sandbox user (user_good / pass_good by default).
 */
export const sandboxPublicToken = async (username = 'user_good') =>
  (
    await plaidApi<{ public_token: string }>('/sandbox/public_token/create', {
      institution_id: 'ins_109508',
      initial_products: ['transactions'],
      options: { override_username: username, override_password: 'pass_good' },
    })
  ).public_token;

function psql(sql: string): string {
  return execFileSync('docker', ['exec', '-i', 'supabase_db_clearspend', 'psql', '-U', 'postgres', '-t', '-A', '-X', '-q'], { input: sql, encoding: 'utf8' }).trim();
}

const safeId = (id: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`unexpected id ${id}`);
  return id;
};

/** The user's stored connections: Plaid's item id and the Vault secret holding its token. */
export function connectionsOf(userId: string): Array<{ itemId: string; secretId: string }> {
  const out = psql(`select item_id || '|' || access_token_secret from private.plaid_items where user_id = '${safeId(userId)}' order by created_at;`);
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [itemId = '', secretId = ''] = line.split('|');
      return { itemId, secretId };
    });
}

export const vaultSecretExists = (secretId: string) => psql(`select count(*) from vault.secrets where id = '${safeId(secretId)}';`) !== '0';

/** The stored access token, read from Vault (auditor access, test-only). */
export const vaultToken = (itemId: string) =>
  psql(`select s.decrypted_secret from private.plaid_items i join vault.decrypted_secrets s on s.id = i.access_token_secret where i.item_id = '${safeId(itemId)}';`);

export interface PlaidView {
  transactions: PlaidTransaction[];
  accounts: PlaidAccount[];
  /** Plaid's preparation state: recent transactions first (INITIAL_…), older history later (HISTORICAL_…). */
  status: string;
}

/** Plaid's current view of an Item: every transaction and account, read from a fresh cursor. */
export async function plaidView(token: string): Promise<PlaidView> {
  const transactions: PlaidTransaction[] = [];
  let accounts: PlaidAccount[] = [];
  let status = '';
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const r = await plaidApi<{ added: PlaidTransaction[]; accounts: PlaidAccount[]; next_cursor: string; has_more: boolean; transactions_update_status?: string }>(
      '/transactions/sync',
      { access_token: token, cursor, count: 500 },
    );
    transactions.push(...r.added);
    if (r.accounts?.length) accounts = r.accounts;
    status = r.transactions_update_status ?? status;
    cursor = r.next_cursor;
    if (!r.has_more) break;
  }
  return { transactions, accounts, status };
}
