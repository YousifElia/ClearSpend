/**
 * The `plaid` Edge Function on the LOCAL Supabase stack, against Plaid's real Sandbox.
 *
 * Without Plaid keys only the access tests run (the Sandbox tests are reported as skipped). With
 * Sandbox keys in supabase/functions/.env, the Sandbox tests link Plaid's test bank ("First Platypus
 * Bank", ins_109508) without the Link UI: the test asks Plaid's Sandbox for a public token directly,
 * then calls the function the way the app does. As an auditor, the test also reads the stored token
 * from Vault (admin database access, test-only) to fetch Plaid's own view of the accounts and
 * transactions and compare ClearSpend's records against it. Only Plaid's fake banks are used.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bankAccountId, bankBalanceMinor, bankTransactionId, classify, type PlaidAccount, type PlaidTransaction } from '../../supabase/functions/_shared/plaidMapping';
import { ClearSpendDB } from '../data/db';
import { computeTrackedBalances } from '../domain/accounts';
import { accountRecordSchema, transactionRecordSchema } from '../domain/schemas';
import { computeMonthTotals } from '../domain/summary';
import type { Account, Transaction } from '../domain/types';
import { bindToAccount, syncOnce } from '../sync/engine';
import { createSupabaseRemote } from '../sync/remote';
import { adminClient, APP_URL, createConfirmedUser, deleteUsers, localStack, publicClient, signedInClient, uniqueEmail } from './localStack';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 120_000 });

function plaidKeys(): { clientId: string; secret: string } | null {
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

const keys = plaidKeys();
const PASSWORD = 'plaid integration 1';
const created: string[] = [];
const responses: string[] = [];
let aId = '';
let bId = '';
let cId = '';
let a: SupabaseClient;
let b: SupabaseClient;
let c: SupabaseClient;

/** Call the function as a signed-in user, keeping the raw response for the token-leak check. */
async function call(client: SupabaseClient, body: Record<string, unknown>) {
  const { data, error } = await client.functions.invoke('plaid', { body });
  const response = (error as { context?: Response } | null)?.context;
  const payload = (error ? await response?.json().catch(() => null) : data) as Record<string, unknown> | null;
  responses.push(JSON.stringify(payload));
  return { status: response?.status ?? 200, data: (payload ?? {}) as Record<string, unknown> };
}

/** Admin database access, test-only (as the `postgres` role inside the local container). */
function psql(sql: string): string {
  return execFileSync('docker', ['exec', '-i', 'supabase_db_clearspend', 'psql', '-U', 'postgres', '-t', '-A', '-X', '-q'], { input: sql, encoding: 'utf8' }).trim();
}

const safeId = (id: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`unexpected id ${id}`);
  return id;
};

/** The stored token, read from Vault the way an auditor would. */
const vaultToken = (itemId: string) =>
  psql(`select s.decrypted_secret from private.plaid_items i join vault.decrypted_secrets s on s.id = i.access_token_secret where i.item_id = '${safeId(itemId)}';`);

async function plaidApi<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://sandbox.plaid.com${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: keys!.clientId, secret: keys!.secret, ...body }),
  });
  const payload = (await res.json()) as T & { error_code?: string };
  if (!res.ok) throw Object.assign(new Error(`Plaid ${path}: ${payload.error_code}`), { code: payload.error_code });
  return payload;
}

const sandboxPublicToken = async (username?: string) =>
  (
    await plaidApi<{ public_token: string }>('/sandbox/public_token/create', {
      institution_id: 'ins_109508',
      initial_products: ['transactions'],
      options: username ? { override_username: username, override_password: 'pass_good' } : {},
    })
  ).public_token;

interface PlaidView {
  transactions: PlaidTransaction[];
  accounts: PlaidAccount[];
  /** Plaid's preparation state: recent transactions first (INITIAL_…), older history later (HISTORICAL_…). */
  status: string;
}

/** Plaid's current view of an Item: every transaction and account, from a fresh cursor. */
async function plaidView(token: string): Promise<PlaidView> {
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

type Row = { table_name: string; record_id: string; data: Record<string, unknown> | null; deleted: boolean };
const bankRows = async (userId: string): Promise<Row[]> => {
  const { data, error } = await adminClient().from('records').select('table_name, record_id, data, deleted').eq('user_id', userId).like('record_id', 'plaid-%');
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
};
const liveTransactions = (rows: Row[]) => rows.filter((r) => r.table_name === 'transactions' && !r.deleted).map((r) => r.data as unknown as Transaction);
const liveAccounts = (rows: Row[]) => rows.filter((r) => r.table_name === 'accounts' && !r.deleted).map((r) => r.data as unknown as Account);

/**
 * Refresh until Plaid has delivered the bank's full history and ClearSpend holds exactly the posted
 * transactions in it. Plaid sends recent transactions first and older history seconds later, and can
 * report the history complete a few seconds before the older transactions show up, so Plaid's view
 * must also stay the same for several checks in a row. (Sandbox data that never reports a complete
 * history is accepted once the view has been stable late in the wait.)
 */
async function refreshUntilComplete(client: SupabaseClient, userId: string, itemId: string): Promise<PlaidView> {
  let previous = '';
  let stable = 0;
  for (let attempt = 0; attempt < 30; attempt++) {
    const view = await plaidView(vaultToken(itemId));
    const posted = view.transactions
      .filter((t) => !t.pending)
      .map((t) => bankTransactionId(t.transaction_id))
      .sort();
    const stored = liveTransactions(await bankRows(userId))
      .map((t) => t.id)
      .sort();
    const signature = view.transactions
      .map((t) => `${t.transaction_id}:${t.pending}`)
      .sort()
      .join();
    stable = signature === previous ? stable + 1 : 0;
    previous = signature;
    const caughtUp = posted.length > 0 && posted.join() === stored.join();
    if (caughtUp && stable >= 3 && (view.status === 'HISTORICAL_UPDATE_COMPLETE' || attempt >= 12)) return view;
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await call(client, { action: 'sync', itemId });
  }
  throw new Error('ClearSpend never caught up with the Sandbox bank');
}

beforeAll(async () => {
  const [emailA, emailB, emailC] = [uniqueEmail('plaid-a'), uniqueEmail('plaid-b'), uniqueEmail('plaid-c')];
  aId = await createConfirmedUser(emailA, PASSWORD);
  bId = await createConfirmedUser(emailB, PASSWORD);
  cId = await createConfirmedUser(emailC, PASSWORD);
  created.push(aId, bId, cId);
  a = await signedInClient(emailA, PASSWORD);
  b = await signedInClient(emailB, PASSWORD);
  c = await signedInClient(emailC, PASSWORD);
});

afterAll(async () => {
  // Disconnect anything still connected (revokes Sandbox Items at Plaid), then delete the users.
  for (const client of [a, c]) {
    if (!keys || !client) continue;
    const items = ((await call(client, { action: 'status' })).data.items ?? []) as Array<{ itemId: string }>;
    for (const item of items) await call(client, { action: 'remove', itemId: item.itemId });
  }
  await deleteUsers(created);
});

describe('plaid function: who can call it', () => {
  it('refuses requests without a valid session', async () => {
    const { apiUrl, publishableKey } = localStack();
    const post = (headers: Record<string, string>) =>
      fetch(`${apiUrl}/functions/v1/plaid`, { method: 'POST', headers: { apikey: publishableKey, 'Content-Type': 'application/json', ...headers }, body: '{"action":"status"}' });
    expect((await post({})).status).toBe(401);
    expect((await post({ Authorization: `Bearer ${publishableKey}` })).status).toBe(401);
    expect((await post({ Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmb3JnZWQifQ.not-a-signature' })).status).toBe(401);
  });

  it('refuses browser requests from other sites before doing any work, and still requires a session from allowed ones', async () => {
    // The local stack's API gateway answers CORS preflights itself and adds its own
    // "Access-Control-Allow-Origin: *" to every function response (a Supabase CLI default), so the
    // function's own CORS headers can't be seen from here; they're checked in src/sync/plaidCors.test.ts.
    // What the function decides is visible: which requests it serves.
    const { apiUrl, publishableKey } = localStack();
    const token = (await a.auth.getSession()).data.session?.access_token ?? '';
    expect(token).not.toBe('');
    const post = (origin: string | null, withSession: boolean) =>
      fetch(`${apiUrl}/functions/v1/plaid`, {
        method: 'POST',
        headers: {
          apikey: publishableKey,
          'Content-Type': 'application/json',
          ...(origin ? { Origin: origin } : {}),
          ...(withSession ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: '{"action":"status"}',
      });

    // The local app (no ALLOWED_ORIGINS set, Sandbox keys) and non-browser callers: served.
    expect((await post(APP_URL, true)).status).toBe(200);
    expect((await post(null, true)).status).toBe(200);
    // Allowed site, no session: still refused. CORS isn't authentication.
    expect((await post(APP_URL, false)).status).toBe(401);
    // Another site, even with a valid session: refused before any work.
    for (const origin of ['https://evil.example', 'http://localhost.evil.example', 'null']) {
      const refused = await post(origin, true);
      expect(refused.status, origin).toBe(403);
      expect(await refused.json(), origin).toEqual({ error: 'origin_not_allowed' });
    }
  });

  it.runIf(keys)('limits how much Plaid work each user can ask for, without affecting anyone else', async () => {
    const email = uniqueEmail('plaid-limit');
    const userId = await createConfirmedUser(email, PASSWORD);
    created.push(userId);
    const d = await signedInClient(email, PASSWORD);
    // A refresh with no connections reaches no bank, so the limit can be reached quickly.
    for (let i = 0; i < 40; i++) expect((await call(d, { action: 'sync' })).status, `refresh ${i + 1}`).toBe(200);
    const limited = await call(d, { action: 'sync' });
    expect(limited.status).toBe(429);
    expect(limited.data).toMatchObject({ error: 'rate_limited' });
    expect(Number(limited.data.retryAfterSeconds)).toBeGreaterThan(0);
    expect(Number(limited.data.retryAfterSeconds)).toBeLessThanOrEqual(60);
    // Other kinds of request, and other people, aren't affected.
    expect((await call(d, { action: 'status' })).status).toBe(200);
    expect((await call(b, { action: 'sync' })).status).toBe(200);
  });

  it('keeps the server-only database functions, the private schema and Vault out of reach of signed-in users', async () => {
    const tryRpc = await b.rpc('plaid_access_token', { p_user: aId, p_item: 'any' });
    expect(tryRpc.error?.code).toBe('42501');
    for (const fn of ['plaid_connections', 'plaid_sync_context', 'plaid_apply_sync', 'plaid_save_connection', 'plaid_remove_connection', 'plaid_set_status']) {
      const result = await b.rpc(fn, { p_user: aId });
      expect(result.error, fn).not.toBeNull();
    }
    expect((await b.schema('private').from('plaid_items').select('*')).error).not.toBeNull();
    expect((await b.schema('vault').from('decrypted_secrets').select('*')).error).not.toBeNull();
    expect((await publicClient().rpc('plaid_access_token', { p_user: aId, p_item: 'any' })).error?.code).toBe('42501');
  });

  it.runIf(!keys)('reports “not configured” and refuses Plaid actions when no Plaid keys are set', async () => {
    expect((await call(a, { action: 'status' })).data).toEqual({ configured: false, environment: 'sandbox', items: [] });
    for (const action of ['link_token', 'sync', 'exchange', 'remove']) {
      expect(await call(a, { action, publicToken: 'x', itemId: 'x' })).toEqual({ status: 503, data: { error: 'not_configured' } });
    }
  });
});

describe.runIf(keys)('plaid function: Plaid Sandbox bank', () => {
  let itemA = '';
  let viewA: PlaidView = { transactions: [], accounts: [], status: '' };

  it('creates a Plaid Link token for the signed-in user', async () => {
    const result = await call(a, { action: 'link_token' });
    expect(result.status).toBe(200);
    expect(String(result.data.linkToken)).toMatch(/^link-sandbox-/);
  });

  it('connects a test bank: exchanges the public token and keeps the access token only in Vault', async () => {
    const result = await call(a, { action: 'exchange', publicToken: await sandboxPublicToken() });
    expect(result.status).toBe(200);
    expect(result.data.institutionName).toBe('First Platypus Bank');
    itemA = String(result.data.itemId);
    expect(itemA).not.toBe('');
    viewA = await refreshUntilComplete(a, aId, itemA);
    // Once Plaid has prepared the transactions, the function says so (the app stops waiting).
    expect((await call(a, { action: 'sync', itemId: itemA })).data).toMatchObject({ items: [{ itemId: itemA, status: 'ok', ready: true }] });

    expect(psql(`select user_id from private.plaid_items where item_id = '${safeId(itemA)}';`)).toBe(aId);
    expect(vaultToken(itemA)).toMatch(/^access-sandbox-/);
    expect(psql(`select count(*) from private.plaid_items where item_id = '${safeId(itemA)}' and access_token_secret::text like 'access-%';`)).toBe('0');
    expect(psql(`select count(*) from public.records where data::text like '%access-sandbox%';`)).toBe('0');
    expect((await call(a, { action: 'status' })).data).toMatchObject({ configured: true, environment: 'sandbox', items: [{ itemId: itemA, status: 'ok', institutionName: 'First Platypus Bank' }] });
  });

  it('brings in the test accounts with tracked balances that match the bank', async () => {
    expect(viewA.accounts.length).toBeGreaterThan(0);
    const rows = await bankRows(aId);
    const accounts = liveAccounts(rows);
    for (const record of accounts) expect(accountRecordSchema.safeParse(record).success).toBe(true);
    expect(accounts.map((x) => x.id).sort()).toEqual(viewA.accounts.map((x) => bankAccountId(x.account_id)).sort());
    const balances = computeTrackedBalances(accounts, liveTransactions(rows));
    for (const bank of viewA.accounts) expect(balances.get(bankAccountId(bank.account_id)), bank.name).toBe(bankBalanceMinor(bank));
    expect(accounts.find((x) => x.name.includes('Plaid Credit Card'))?.type).toBe('credit');
  });

  it('imports exactly the posted transactions, each classified by ClearSpend’s rules', async () => {
    const posted = viewA.transactions.filter((t) => !t.pending);
    expect(posted.length).toBeGreaterThan(0);
    const records = new Map(liveTransactions(await bankRows(aId)).map((t) => [t.id, t]));
    expect(records.size).toBe(posted.length);
    for (const t of posted) {
      const record = records.get(bankTransactionId(t.transaction_id));
      expect(record, t.name).toBeDefined();
      expect(transactionRecordSchema.safeParse(record).success).toBe(true);
      const kind = classify(t);
      expect(record).toMatchObject({ type: kind.type, categoryId: kind.categoryId, excluded: kind.excluded, amountMinor: Math.round(Math.abs(t.amount) * 100), date: t.date, source: 'bank' });
    }
    const kinds = [...records.values()];
    expect(kinds.some((t) => t.type === 'expense' && !t.excluded)).toBe(true);
    expect(kinds.some((t) => t.type === 'refund')).toBe(true); // e.g. the airline refund
    expect(kinds.some((t) => t.excluded)).toBe(true); // transfers and the card payment
  });

  it('keeps transfers and card payments out of spending and income, under the app’s own monthly totals', async () => {
    const transactions = liveTransactions(await bankRows(aId));
    const excluded = transactions.filter((t) => t.excluded);
    expect(excluded.length).toBeGreaterThan(0);
    for (const month of new Set(transactions.map((t) => t.date.slice(0, 7)))) {
      const withAll = computeMonthTotals(transactions, month);
      const withoutExcluded = computeMonthTotals(
        transactions.filter((t) => !t.excluded),
        month,
      );
      expect({ ...withAll, spendingByCategory: [...withAll.spendingByCategory], incomeByCategory: [...withAll.incomeByCategory] }).toEqual({
        ...withoutExcluded,
        spendingByCategory: [...withoutExcluded.spendingByCategory],
        incomeByCategory: [...withoutExcluded.incomeByCategory],
      });
    }
  });

  it('refreshes again and again without duplicating anything', async () => {
    const before = (await bankRows(aId)).map((r) => `${r.table_name}:${r.record_id}`).sort();
    expect(before.length).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) expect((await call(a, { action: 'sync' })).status).toBe(200);
    expect((await call(a, { action: 'sync', itemId: itemA })).status).toBe(200);
    expect((await bankRows(aId)).map((r) => `${r.table_name}:${r.record_id}`).sort()).toEqual(before);
    expect(psql(`select count(*) from private.plaid_items where user_id = '${aId}';`)).toBe('1');
  });

  it('delivers the bank transactions to a signed-in device through the normal sync', async () => {
    const expected = liveTransactions(await bankRows(aId)).length;
    expect(expected).toBeGreaterThan(0);
    const device = new ClearSpendDB(`plaid-device-${Date.now()}`);
    await device.open();
    try {
      await bindToAccount(device, { id: aId, email: null });
      await syncOnce(device, createSupabaseRemote(async () => a, aId), aId);
      expect(await device.transactions.filter((t) => t.source === 'bank').count()).toBe(expected);
    } finally {
      device.close();
      await device.delete();
    }
  });

  it('never lets another user see, refresh, reconnect or disconnect the connection', async () => {
    expect(itemA).not.toBe('');
    expect((await call(b, { action: 'status' })).data).toMatchObject({ items: [] });
    expect((await call(b, { action: 'sync', itemId: itemA })).status).toBe(404);
    expect((await call(b, { action: 'link_token', itemId: itemA })).status).toBe(404);
    expect((await call(b, { action: 'remove', itemId: itemA })).status).toBe(404);
    expect(await bankRows(bId)).toEqual([]);
    expect(psql(`select count(*) from private.plaid_items where item_id = '${safeId(itemA)}';`)).toBe('1');
  });

  describe('a bank whose data changes (Sandbox user_transactions_dynamic)', () => {
    let itemC = '';

    it('skips pending transactions, then brings them in once posted, keeping the person’s edits', async () => {
      const linked = await call(c, { action: 'exchange', publicToken: await sandboxPublicToken('user_transactions_dynamic') });
      expect(linked.status).toBe(200);
      itemC = String(linked.data.itemId);
      const first = await refreshUntilComplete(c, cId, itemC);
      const pendingBefore = first.transactions.filter((t) => t.pending);
      expect(pendingBefore.length).toBeGreaterThan(0);
      const ids = new Set(liveTransactions(await bankRows(cId)).map((t) => t.id));
      for (const t of pendingBefore) expect(ids.has(bankTransactionId(t.transaction_id)), `pending ${t.name}`).toBe(false);
      expect(ids.size).toBe(first.transactions.length - pendingBefore.length);
      expect(liveTransactions(await bankRows(cId)).some((t) => t.type === 'income' && !t.excluded)).toBe(true);

      // The person edits a bank transaction on their device; it syncs to the account.
      const device = new ClearSpendDB(`plaid-device-c-${Date.now()}`);
      await device.open();
      const editedId = [...ids][0]!;
      try {
        await bindToAccount(device, { id: cId, email: null });
        const remote = createSupabaseRemote(async () => c, cId);
        await syncOnce(device, remote, cId);
        // Like every edit in the app (src/data/transactions.ts), this moves updatedAt on.
        await device.transactions.update(editedId, { categoryId: 'cat-entertainment', notes: 'Edited on my phone', description: 'My own description', updatedAt: new Date().toISOString() });
        await syncOnce(device, remote, cId);
      } finally {
        device.close();
        await device.delete();
      }

      // The bank updates its data: Plaid's Sandbox marks transactions modified and posts pending ones.
      await plaidApi('/transactions/refresh', { access_token: vaultToken(itemC) });
      await new Promise((resolve) => setTimeout(resolve, 5000));
      const refreshed = await call(c, { action: 'sync', itemId: itemC });
      expect(refreshed.status).toBe(200);
      const after = await refreshUntilComplete(c, cId, itemC);

      const records = new Map(liveTransactions(await bankRows(cId)).map((t) => [t.id, t]));
      const posted = after.transactions.filter((t) => !t.pending);
      expect(records.size).toBe(posted.length); // no duplicates, nothing pending
      for (const t of posted) {
        const record = records.get(bankTransactionId(t.transaction_id))!;
        expect(record, t.name).toBeDefined();
        expect(record.amountMinor).toBe(Math.round(Math.abs(t.amount) * 100));
        expect(record.date).toBe(t.date);
        // Transactions the person hasn't edited follow the bank's latest classification.
        if (record.id !== editedId) expect(record, t.name).toMatchObject({ type: classify(t).type, categoryId: classify(t).categoryId, excluded: classify(t).excluded });
      }
      for (const t of after.transactions.filter((x) => x.pending)) expect(records.has(bankTransactionId(t.transaction_id))).toBe(false);
      const nowPosted = pendingBefore.filter((t) => posted.some((p) => p.transaction_id === t.transaction_id));
      for (const t of nowPosted) expect(records.has(bankTransactionId(t.transaction_id)), `posted ${t.name}`).toBe(true);
      expect(records.get(editedId)).toMatchObject({ categoryId: 'cat-entertainment', notes: 'Edited on my phone', description: 'My own description' });
    });

    it('stops refreshing without touching records when the bank sign-in expires, and offers a reconnect', async () => {
      expect(itemC).not.toBe('');
      const before = JSON.stringify((await bankRows(cId)).map((r) => [r.record_id, r.data]).sort());
      const cursorBefore = psql(`select sync_cursor from private.plaid_items where item_id = '${safeId(itemC)}';`);
      await plaidApi('/sandbox/item/reset_login', { access_token: vaultToken(itemC) });
      const result = await call(c, { action: 'sync', itemId: itemC });
      expect(result.data).toMatchObject({ items: [{ itemId: itemC, status: 'login_required' }] });
      expect((await call(c, { action: 'status' })).data).toMatchObject({ items: [{ itemId: itemC, status: 'login_required' }] });
      expect(JSON.stringify((await bankRows(cId)).map((r) => [r.record_id, r.data]).sort())).toBe(before);
      expect(psql(`select sync_cursor from private.plaid_items where item_id = '${safeId(itemC)}';`)).toBe(cursorBefore);
      const reconnect = await call(c, { action: 'link_token', itemId: itemC });
      expect(reconnect.status).toBe(200);
      expect(String(reconnect.data.linkToken)).toMatch(/^link-sandbox-/);
    });
  });

  it('disconnects: revokes the token at Plaid, deletes it from Vault, and keeps the imported records', async () => {
    expect(itemA).not.toBe('');
    const token = vaultToken(itemA);
    const secretId = psql(`select access_token_secret from private.plaid_items where item_id = '${safeId(itemA)}';`);
    const kept = (await bankRows(aId)).length;
    expect(kept).toBeGreaterThan(0);

    expect((await call(a, { action: 'remove', itemId: itemA })).data).toEqual({ removed: true });
    expect((await call(a, { action: 'status' })).data).toMatchObject({ items: [] });
    expect(psql(`select count(*) from private.plaid_items where item_id = '${safeId(itemA)}';`)).toBe('0');
    expect(psql(`select count(*) from vault.secrets where id = '${safeId(secretId)}';`)).toBe('0');
    await expect(plaidApi('/item/get', { access_token: token })).rejects.toMatchObject({ code: 'ITEM_NOT_FOUND' });
    expect((await bankRows(aId)).length).toBe(kept);
  });

  it('never returned an access token or the Plaid secret to the app', () => {
    expect(responses.length).toBeGreaterThan(10);
    for (const response of responses) {
      expect(response).not.toMatch(/access-(sandbox|production)-/);
      expect(response).not.toContain(keys!.secret);
    }
  });
});
