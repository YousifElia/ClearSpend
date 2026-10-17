/**
 * The `plaid` Edge Function on the LOCAL Supabase stack.
 *
 * Without Plaid keys it must refuse signed-out callers and report "not configured". With Sandbox keys
 * in supabase/functions/.env, the second part links a Plaid Sandbox test bank (no Link UI: the test
 * asks Plaid's Sandbox for a public token directly), checks the bank transactions land in the right
 * account and on a signed-in device, that another user can't touch the connection, that refreshing
 * repeats safely, and that disconnecting removes the connection. Only Plaid's fake banks are used.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ClearSpendDB } from '../data/db';
import { transactionRecordSchema } from '../domain/schemas';
import { bindToAccount, syncOnce } from '../sync/engine';
import { createSupabaseRemote } from '../sync/remote';
import { adminClient, createConfirmedUser, deleteUsers, localStack, signedInClient, uniqueEmail } from './localStack';

function plaidKeys(): { clientId: string; secret: string } | null {
  const file = 'supabase/functions/.env';
  if (!existsSync(file)) return null;
  const vars = Object.fromEntries(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
  );
  return vars.PLAID_CLIENT_ID && vars.PLAID_SECRET && (vars.PLAID_ENV ?? 'sandbox') === 'sandbox' ? { clientId: vars.PLAID_CLIENT_ID, secret: vars.PLAID_SECRET } : null;
}

const keys = plaidKeys();
const PASSWORD = 'plaid integration 1';
const created: string[] = [];
let aId = '';
let bId = '';
let a: SupabaseClient;
let b: SupabaseClient;

const call = async (client: SupabaseClient, body: Record<string, unknown>) => {
  const { data, error } = await client.functions.invoke('plaid', { body });
  const status = (error as { context?: Response } | null)?.context?.status ?? 200;
  const errorBody = error ? await (error as { context: Response }).context.json().catch(() => null) : null;
  return { status, data: (data ?? errorBody) as Record<string, unknown> };
};

beforeAll(async () => {
  const emailA = uniqueEmail('plaid-a');
  const emailB = uniqueEmail('plaid-b');
  aId = await createConfirmedUser(emailA, PASSWORD);
  bId = await createConfirmedUser(emailB, PASSWORD);
  created.push(aId, bId);
  a = await signedInClient(emailA, PASSWORD);
  b = await signedInClient(emailB, PASSWORD);
});

afterAll(async () => {
  await deleteUsers(created);
});

describe('plaid function: access', () => {
  it('refuses callers who aren’t signed in', async () => {
    const { apiUrl, publishableKey } = localStack();
    const res = await fetch(`${apiUrl}/functions/v1/plaid`, { method: 'POST', headers: { apikey: publishableKey, 'Content-Type': 'application/json' }, body: '{"action":"status"}' });
    expect(res.status).toBe(401);
  });

  it.runIf(!keys)('reports “not configured” and refuses Plaid actions when no Plaid keys are set', async () => {
    expect((await call(a, { action: 'status' })).data).toEqual({ configured: false, environment: 'sandbox', items: [] });
    for (const action of ['link_token', 'sync', 'exchange', 'remove']) {
      const result = await call(a, { action, publicToken: 'x', itemId: 'x' });
      expect(result.status).toBe(503);
      expect(result.data).toEqual({ error: 'not_configured' });
    }
  });
});

describe.runIf(keys)('plaid function: Plaid Sandbox bank', () => {
  let itemId = '';

  async function sandboxPublicToken(): Promise<string> {
    const res = await fetch('https://sandbox.plaid.com/sandbox/public_token/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: keys!.clientId, secret: keys!.secret, institution_id: 'ins_109508', initial_products: ['transactions'] }),
    });
    const body = (await res.json()) as { public_token: string };
    return body.public_token;
  }

  const bankRows = async (userId: string) =>
    ((await adminClient().from('records').select('table_name, record_id, data, deleted').eq('user_id', userId).like('record_id', 'plaid-%')).data ?? []) as Array<{
      table_name: string;
      record_id: string;
      data: Record<string, unknown> | null;
      deleted: boolean;
    }>;

  it('links a test bank and brings its transactions into that account only', async () => {
    const linked = await call(a, { action: 'exchange', publicToken: await sandboxPublicToken() });
    expect(linked.status).toBe(200);
    itemId = String(linked.data.itemId);
    // Sandbox transactions can take a few seconds to be ready.
    for (let i = 0; i < 20 && (await bankRows(aId)).filter((r) => r.table_name === 'transactions').length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await call(a, { action: 'sync' });
    }
    const rows = await bankRows(aId);
    const transactions = rows.filter((r) => r.table_name === 'transactions' && !r.deleted);
    expect(transactions.length).toBeGreaterThan(0);
    for (const t of transactions) expect(transactionRecordSchema.safeParse(t.data).success).toBe(true);
    expect(rows.filter((r) => r.table_name === 'accounts').length).toBeGreaterThan(0);
    expect(await bankRows(bId)).toEqual([]);
    expect((await call(a, { action: 'status' })).data).toMatchObject({ configured: true, environment: 'sandbox', items: [{ itemId, status: 'ok' }] });
  }, 120_000);

  it('never lets another user see, refresh or disconnect the connection', async () => {
    expect((await call(b, { action: 'status' })).data).toMatchObject({ items: [] });
    expect((await call(b, { action: 'sync', itemId })).status).toBe(404);
    expect((await call(b, { action: 'remove', itemId })).status).toBe(404);
    expect((await call(b, { action: 'link_token', itemId })).status).toBe(404);
  });

  it('refreshes repeatedly without duplicating anything', async () => {
    const before = (await bankRows(aId)).map((r) => r.record_id).sort();
    await call(a, { action: 'sync' });
    await call(a, { action: 'sync', itemId });
    expect((await bankRows(aId)).map((r) => r.record_id).sort()).toEqual(before);
  });

  it('delivers bank transactions to a signed-in device through the normal sync', async () => {
    const device = new ClearSpendDB(`plaid-device-${Date.now()}`);
    await device.open();
    try {
      await bindToAccount(device, { id: aId, email: null });
      await syncOnce(device, createSupabaseRemote(async () => a, aId), aId);
      const local = await device.transactions.filter((t) => t.source === 'bank').count();
      expect(local).toBe((await bankRows(aId)).filter((r) => r.table_name === 'transactions' && !r.deleted).length);
    } finally {
      device.close();
      await device.delete();
    }
  });

  it('disconnects: the connection is gone and the imported records stay', async () => {
    const kept = (await bankRows(aId)).length;
    expect((await call(a, { action: 'remove', itemId })).data).toEqual({ removed: true });
    expect((await call(a, { action: 'status' })).data).toMatchObject({ items: [] });
    expect((await bankRows(aId)).length).toBe(kept);
  });
});
