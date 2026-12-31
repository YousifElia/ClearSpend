/**
 * The `plaid` Edge Function on the HOSTED project, with Plaid Sandbox keys (Plaid's made-up banks
 * only). Like Plaid Link after signing in with user_good / pass_good, the test asks Plaid's Sandbox
 * for a test bank's public token; that needs the same Sandbox keys locally in supabase/functions/.env.
 * Without them these tests are reported as skipped. Whether tokens left Vault on disconnect is checked
 * separately, on the database (no admin access from here). See src/hosted/hostedStack.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSupabaseRemote } from '../sync/remote';
import { emptyTestAccount, hostedStack, signedIn } from './hostedStack';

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

const keys = sandboxKeys();
const responses: string[] = [];
let a: { client: SupabaseClient; id: string };
let b: { client: SupabaseClient; id: string };
let itemId = '';

async function call(client: SupabaseClient, body: Record<string, unknown>) {
  const { data, error } = await client.functions.invoke('plaid', { body });
  const response = (error as { context?: Response } | null)?.context;
  const payload = (error ? await response?.json().catch(() => null) : data) as Record<string, unknown> | null;
  responses.push(JSON.stringify(payload));
  return { status: response?.status ?? 200, data: (payload ?? {}) as Record<string, unknown> };
}

async function sandboxPublicToken(): Promise<string> {
  const res = await fetch('https://sandbox.plaid.com/sandbox/public_token/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: keys!.clientId, secret: keys!.secret, institution_id: 'ins_109508', initial_products: ['transactions'] }),
  });
  if (!res.ok) throw new Error(`Plaid Sandbox refused the test token (${res.status})`);
  return ((await res.json()) as { public_token: string }).public_token;
}

const bankIds = async (client: SupabaseClient) =>
  (((await client.from('records').select('record_id').eq('table_name', 'transactions').like('record_id', 'plaid-%').eq('deleted', false)).data ?? []) as Array<{ record_id: string }>)
    .map((r) => r.record_id)
    .sort();

async function disconnectAll(client: SupabaseClient) {
  const items = ((await call(client, { action: 'status' })).data.items ?? []) as Array<{ itemId: string }>;
  for (const item of items) await call(client, { action: 'remove', itemId: item.itemId });
}

beforeAll(async () => {
  hostedStack();
  a = await signedIn('a');
  b = await signedIn('b');
  if (keys) {
    await disconnectAll(a.client);
    await disconnectAll(b.client);
    // A run that ended less than a minute ago used up B's refreshes: wait until B can ask again.
    const first = await call(b.client, { action: 'sync' });
    if (first.status === 429) await new Promise((resolve) => setTimeout(resolve, (Number(first.data.retryAfterSeconds) + 1) * 1000));
  }
  await emptyTestAccount(a.client, 'A');
  await emptyTestAccount(b.client, 'B');
});

afterAll(async () => {
  if (keys && a) await disconnectAll(a.client);
  if (a) await emptyTestAccount(a.client, 'A');
  if (b) await emptyTestAccount(b.client, 'B');
});

describe('hosted plaid function: who can call it', () => {
  it.runIf(Boolean(process.env.HOSTED_APP_URL))('answers browsers only from the app’s own address, naming it (never "*"), and still requires a session', async () => {
    const { url, publishableKey, appUrl } = hostedStack();
    const token = (await a.client.auth.getSession()).data.session!.access_token;
    const request = (method: 'OPTIONS' | 'POST', origin: string, withSession = true) =>
      fetch(`${url}/functions/v1/plaid`, {
        method,
        headers: {
          apikey: publishableKey,
          Origin: origin,
          ...(method === 'OPTIONS' ? { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, apikey, content-type' } : { 'Content-Type': 'application/json' }),
          ...(withSession ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: method === 'POST' ? '{"action":"status"}' : undefined,
      });
    const preflight = await request('OPTIONS', appUrl!);
    expect(preflight.ok).toBe(true);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(appUrl);
    const allowed = await request('POST', appUrl!);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(appUrl);
    expect((await request('POST', appUrl!, false)).status).toBe(401);
    for (const method of ['OPTIONS', 'POST'] as const) {
      const refused = await request(method, 'https://evil.example');
      expect(refused.status, method).toBe(403);
      expect(refused.headers.get('access-control-allow-origin'), method).toBeNull();
    }
  });
});

describe.runIf(keys)('hosted plaid function: Plaid Sandbox bank', () => {
  it('reports Sandbox mode and gives a Plaid Link token', async () => {
    expect((await call(a.client, { action: 'status' })).data).toMatchObject({ configured: true, environment: 'sandbox', items: [] });
    expect(String((await call(a.client, { action: 'link_token' })).data.linkToken)).toMatch(/^link-sandbox-/);
  });

  it('connects a test bank and brings in its transactions, once, however often it refreshes', async () => {
    const linked = await call(a.client, { action: 'exchange', publicToken: await sandboxPublicToken() });
    expect(linked.status).toBe(200);
    expect(linked.data.institutionName).toBe('First Platypus Bank');
    itemId = String(linked.data.itemId);
    // Plaid prepares recent transactions first and older history a little later: refresh until stable.
    let previous = '';
    let stable = 0;
    for (let i = 0; i < 30 && stable < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      expect((await call(a.client, { action: 'sync', itemId })).status).toBe(200);
      const ids = (await bankIds(a.client)).join();
      stable = ids && ids === previous ? stable + 1 : 0;
      previous = ids;
    }
    const ids = await bankIds(a.client);
    expect(ids.length).toBeGreaterThan(0);
    for (let i = 0; i < 2; i++) await call(a.client, { action: 'sync' });
    expect(await bankIds(a.client)).toEqual(ids);
  });

  it('keeps the person’s edit to a bank transaction when the bank refreshes', async () => {
    const [first] = await bankIds(a.client);
    const row = (await a.client.from('records').select('data').eq('record_id', first!).single()).data as { data: Record<string, unknown> };
    const edited = { ...row.data, categoryId: 'cat-dining', notes: 'Checked by hand', updatedAt: new Date().toISOString() };
    await createSupabaseRemote(async () => a.client, a.id).push([{ table_name: 'transactions', record_id: first!, data: edited, deleted: false, edited_at: new Date().toISOString() }]);
    expect((await call(a.client, { action: 'sync', itemId })).status).toBe(200);
    const after = (await a.client.from('records').select('data').eq('record_id', first!).single()).data as { data: Record<string, unknown> };
    expect(after.data).toMatchObject({ categoryId: 'cat-dining', notes: 'Checked by hand', amountMinor: row.data.amountMinor, date: row.data.date });
  });

  it('never lets another account see, refresh, reconnect or disconnect the connection', async () => {
    expect((await call(b.client, { action: 'status' })).data).toMatchObject({ items: [] });
    expect((await call(b.client, { action: 'sync', itemId })).status).toBe(404);
    expect((await call(b.client, { action: 'link_token', itemId })).status).toBe(404);
    expect((await call(b.client, { action: 'remove', itemId })).status).toBe(404);
    expect(await bankIds(b.client)).toEqual([]);
  });

  it('disconnects: the connection is gone and the imported records stay', async () => {
    const kept = await bankIds(a.client);
    expect((await call(a.client, { action: 'remove', itemId })).data).toEqual({ removed: true });
    expect((await call(a.client, { action: 'status' })).data).toMatchObject({ items: [] });
    expect(await bankIds(a.client)).toEqual(kept);
    expect((await call(a.client, { action: 'remove', itemId })).status).toBe(404);
  });

  it('limits how much Plaid work one account can ask for, without affecting another', async () => {
    // B may have used some of its 40 a minute already (the isolation test did), so count up to the
    // refusal. The exact number is checked on the local stack, with a new account.
    let allowed = 0;
    let limited = await call(b.client, { action: 'sync' });
    for (; limited.status === 200 && allowed < 50; allowed++) limited = await call(b.client, { action: 'sync' });
    expect(limited.status).toBe(429);
    expect(allowed).toBeLessThanOrEqual(40);
    expect(limited.data).toMatchObject({ error: 'rate_limited' });
    expect((await call(a.client, { action: 'sync' })).status).toBe(200);
  });

  it('never sent an access token or the Plaid secret to the app', () => {
    const seen = responses.join('\n');
    expect(seen.includes('access-sandbox-'), 'an access token reached the app').toBe(false);
    expect(seen.includes(keys!.secret), 'the Plaid secret reached the app').toBe(false);
  });
});
