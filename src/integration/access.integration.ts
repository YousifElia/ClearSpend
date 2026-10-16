/**
 * Ownership and access rules through the LOCAL Supabase REST API (PostgREST), the way the app and
 * anyone holding the public key would call it: two disposable users and a signed-out visitor.
 * All records are synthetic.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminClient, createConfirmedUser, deleteUsers, publicClient, signedInClient, uniqueEmail } from './localStack';

const PASSWORD = 'access test password';
let aId = '';
let bId = '';
let a: SupabaseClient;
let b: SupabaseClient;

const row = (record_id: string, data: Record<string, unknown>, edited_at = '2026-10-01T10:00:00Z') => ({ table_name: 'transactions', record_id, data: { id: record_id, ...data }, deleted: false, edited_at });
const upsert = (client: SupabaseClient, rows: object[]) => client.from('records').upsert(rows, { onConflict: 'user_id,table_name,record_id', defaultToNull: false });
const stored = async (userId: string, recordId: string) =>
  (await adminClient().from('records').select('user_id, data, deleted, edited_at').eq('user_id', userId).eq('record_id', recordId).maybeSingle()).data;

beforeAll(async () => {
  const emailA = uniqueEmail('owner-a');
  const emailB = uniqueEmail('owner-b');
  aId = await createConfirmedUser(emailA, PASSWORD);
  bId = await createConfirmedUser(emailB, PASSWORD);
  a = await signedInClient(emailA, PASSWORD);
  b = await signedInClient(emailB, PASSWORD);
  const seeded = await upsert(a, [
    row('a-coffee', { description: 'Synthetic coffee', amountMinor: 450 }),
    { table_name: 'budgets', record_id: 'a-budget', data: { id: 'a-budget', month: '2026-10', limitMinor: 30000 }, deleted: false, edited_at: '2026-10-01T10:00:00Z' },
    { table_name: 'goals', record_id: 'a-goal', data: { id: 'a-goal', name: 'Synthetic goal', targetMinor: 100000 }, deleted: false, edited_at: '2026-10-01T10:00:00Z' },
  ]);
  expect(seeded.error).toBeNull();
});

afterAll(async () => {
  await deleteUsers([aId, bId]);
});

describe('records through the local REST API', () => {
  it('lets user A read exactly their own records', async () => {
    const { data, error } = await a.from('records').select('record_id, user_id').order('record_id');
    expect(error).toBeNull();
    expect(data!.map((r) => r.record_id)).toEqual(['a-budget', 'a-coffee', 'a-goal']);
    expect(new Set(data!.map((r) => r.user_id))).toEqual(new Set([aId]));
    const pulled = await a.rpc('pull_records', {});
    expect((pulled.data as Array<{ record_id: string }>).map((r) => r.record_id).sort()).toEqual(['a-budget', 'a-coffee', 'a-goal']);
  });

  it('shows user B none of A’s records, by query, by id or through pull_records', async () => {
    expect((await b.from('records').select('*')).data).toEqual([]);
    expect((await b.from('records').select('*').eq('user_id', aId)).data).toEqual([]);
    expect((await b.from('records').select('*').eq('record_id', 'a-coffee')).data).toEqual([]);
    expect((await b.rpc('pull_records', {})).data).toEqual([]);
  });

  it('stops user B from changing, deleting or claiming A’s records', async () => {
    const update = await b.from('records').update({ data: { id: 'a-coffee', description: 'changed by B' } }).eq('record_id', 'a-coffee').select();
    expect(update.data).toEqual([]);
    const move = await b.from('records').update({ user_id: bId }).eq('user_id', aId).select();
    expect(move.data).toEqual([]);
    const remove = await b.from('records').delete().eq('record_id', 'a-budget').select();
    expect(remove.data).toEqual([]);
    // An upsert naming A's record id, and an insert naming A as the owner, only ever touch B's own rows.
    expect((await upsert(b, [row('a-coffee', { description: 'B’s own record' }, '2026-10-05T10:00:00Z')])).error).toBeNull();
    const forged = await b.from('records').insert({ user_id: aId, ...row('forged-for-a', { description: 'planted' }) });
    expect(forged.error).toBeNull();

    expect((await stored(aId, 'a-coffee'))?.data).toMatchObject({ description: 'Synthetic coffee' });
    expect(await stored(aId, 'a-budget')).not.toBeNull();
    expect(await stored(aId, 'forged-for-a')).toBeNull();
    expect((await stored(bId, 'forged-for-a'))?.user_id).toBe(bId);
    expect((await stored(bId, 'a-coffee'))?.data).toMatchObject({ description: 'B’s own record' });
  });

  it('gives signed-out visitors no access at all', async () => {
    const anon = publicClient();
    const read = await anon.from('records').select('*');
    expect(read.error?.code).toBe('42501');
    const write = await anon.from('records').insert({ user_id: aId, ...row('anon-row', {}) });
    expect(write.error?.code).toBe('42501');
    const pull = await anon.rpc('pull_records', {});
    expect(pull.error?.code).toBe('42501');
    expect(await stored(aId, 'anon-row')).toBeNull();
  });

  it('applies the conflict rule on the server: older edits are skipped, deletions leave tombstones', async () => {
    await upsert(a, [row('a-conflict', { description: 'stored at 10:00' }, '2026-10-01T10:00:00Z')]);
    await upsert(a, [row('a-conflict', { description: 'older offline edit' }, '2026-10-01T09:00:00Z')]);
    expect((await stored(aId, 'a-conflict'))?.data).toMatchObject({ description: 'stored at 10:00' });
    await upsert(a, [{ table_name: 'transactions', record_id: 'a-conflict', data: null, deleted: true, edited_at: '2026-10-01T11:00:00Z' }]);
    await upsert(a, [row('a-conflict', { description: 'stale edit after deletion' }, '2026-10-01T10:30:00Z')]);
    const tomb = await stored(aId, 'a-conflict');
    expect(tomb).toMatchObject({ deleted: true, data: null });
  });

  it('keeps one row per record however often the same change is sent', async () => {
    for (let i = 0; i < 3; i++) await upsert(a, [row('a-retry', { description: 'sent three times' })]);
    const rows = await adminClient().from('records').select('record_id').eq('user_id', aId).eq('record_id', 'a-retry');
    expect(rows.data).toHaveLength(1);
  });
});
