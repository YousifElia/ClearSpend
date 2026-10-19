/**
 * Who can reach what on the HOSTED project, through its real REST API, with the app's publishable
 * key: signed-out visitors get nothing, and one account can never read, change, delete or take over
 * another account's records (transactions, budgets, accounts). See src/hosted/hostedStack.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptyTestAccount, hostedStack, publicClient, runId, signedIn } from './hostedStack';

let a: SupabaseClient;
let b: SupabaseClient;
let aId = '';
let bId = '';

const id = (name: string) => `${runId}-${name}`;
const rows = [
  { table_name: 'transactions', record_id: id('tx'), data: { id: id('tx'), description: 'Synthetic coffee', amountMinor: 450 }, deleted: false, edited_at: new Date().toISOString() },
  { table_name: 'budgets', record_id: id('budget'), data: { id: id('budget'), month: '2026-10', limitMinor: 30000 }, deleted: false, edited_at: new Date().toISOString() },
  { table_name: 'accounts', record_id: id('account'), data: { id: id('account'), name: 'Synthetic chequing' }, deleted: false, edited_at: new Date().toISOString() },
];

const upsert = (client: SupabaseClient, values: Array<Record<string, unknown>>) => client.from('records').upsert(values, { onConflict: 'user_id,table_name,record_id', defaultToNull: false });
const mine = async (client: SupabaseClient) => ((await client.from('records').select('user_id, table_name, record_id, data')).data ?? []) as Array<{ user_id: string; record_id: string; data: Record<string, unknown> | null }>;

beforeAll(async () => {
  hostedStack();
  ({ client: a, id: aId } = await signedIn('a'));
  ({ client: b, id: bId } = await signedIn('b'));
  await emptyTestAccount(a, 'A');
  await emptyTestAccount(b, 'B');
  const { error } = await upsert(a, rows);
  if (error) throw new Error(error.message);
});

afterAll(async () => {
  if (a) await emptyTestAccount(a, 'A');
  if (b) await emptyTestAccount(b, 'B');
});

describe('hosted project: access rules', () => {
  it('gives signed-out visitors nothing: no records, no sync, no bank functions', async () => {
    const visitor = publicClient();
    const read = await visitor.from('records').select('*');
    expect(read.error !== null || (read.data ?? []).length === 0).toBe(true);
    expect((await visitor.from('records').insert({ table_name: 'transactions', record_id: id('visitor'), data: { id: id('visitor') } })).error).not.toBeNull();
    expect((await visitor.rpc('pull_records', {})).error).not.toBeNull();
    for (const fn of ['plaid_access_token', 'plaid_connections', 'plaid_apply_sync', 'plaid_take_quota']) expect((await visitor.rpc(fn, { p_user: aId })).error, fn).not.toBeNull();
    const fnCall = await fetch(`${hostedStack().url}/functions/v1/plaid`, { method: 'POST', headers: { apikey: hostedStack().publishableKey, 'Content-Type': 'application/json' }, body: '{"action":"status"}' });
    expect(fnCall.status).toBe(401);
    expect((await visitor.auth.signInAnonymously()).error, 'anonymous sign-ins must be off').not.toBeNull();
  });

  it('lets each account read exactly its own records', async () => {
    expect((await mine(a)).map((r) => r.record_id).sort()).toEqual(rows.map((r) => r.record_id).sort());
    expect((await mine(a)).every((r) => r.user_id === aId)).toBe(true);
    expect(await mine(b)).toEqual([]);
  });

  it('shows another account none of them: by query, by id, or through the sync function', async () => {
    for (const row of rows) {
      expect((await b.from('records').select('*').eq('record_id', row.record_id)).data, row.table_name).toEqual([]);
      expect((await b.from('records').select('*').eq('user_id', aId)).data, row.table_name).toEqual([]);
    }
    const pulled = ((await b.rpc('pull_records', {})).data ?? []) as Array<{ record_id: string }>;
    expect(pulled.filter((r) => r.record_id.startsWith(runId))).toEqual([]);
  });

  it('stops another account from changing, deleting or taking over them', async () => {
    for (const row of rows) {
      await b.from('records').update({ data: { id: row.record_id, description: 'Changed by B' } }).eq('record_id', row.record_id);
      await b.from('records').delete().eq('record_id', row.record_id);
    }
    // Writing the same ids, even naming A as the owner, only ever creates B's own rows.
    await upsert(b, rows.map((r) => ({ ...r, user_id: aId, data: { ...r.data, description: 'Written by B' } })));
    const aRows = await mine(a);
    expect(aRows).toHaveLength(rows.length);
    for (const row of aRows) expect(String(row.data?.description ?? ''), row.record_id).not.toMatch(/by B/);
    expect((await mine(b)).every((r) => r.user_id === bId)).toBe(true);
  });
});
