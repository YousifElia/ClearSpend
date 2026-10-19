/**
 * Sync between two devices of one account against the HOSTED project, through the app's real sync
 * engine and Supabase adapter (src/sync/engine.ts, src/sync/remote.ts). Devices are separate
 * IndexedDB databases; "offline" fails requests on the client, the way a dropped connection does.
 * See src/hosted/hostedStack.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ClearSpendDB } from '../data/db';
import { makeTx } from '../test/factories';
import { bindToAccount, pendingCount, syncOnce, type SyncRemote } from '../sync/engine';
import { createSupabaseRemote } from '../sync/remote';
import { emptyTestAccount, runId, signedIn } from './hostedStack';

let client: SupabaseClient;
let userId = '';
const network = { up: true };
let n = 0;
const open: ClearSpendDB[] = [];

const id = (name: string) => `${runId}-${name}`;
const tx = (name: string, description: string) => makeTx({ id: id(name), type: 'expense', amountMinor: 1250, date: '2026-10-03', description });
const remote = (): SyncRemote => createSupabaseRemote(async () => client, userId);
const sync = (db: ClearSpendDB, via: SyncRemote = remote()) => syncOnce(db, via, userId);

async function device(): Promise<ClearSpendDB> {
  const db = new ClearSpendDB(`hosted-sync-${n++}`);
  await db.open();
  open.push(db);
  await bindToAccount(db, { id: userId, email: null });
  await sync(db);
  return db;
}

beforeAll(async () => {
  ({ client, id: userId } = await signedIn('a', network));
  await emptyTestAccount(client, 'A');
});

afterEach(async () => {
  network.up = true;
  for (const db of open.splice(0)) {
    db.close();
    await db.delete();
  }
});

afterAll(async () => {
  if (client) await emptyTestAccount(client, 'A');
});

describe('hosted project: sync between devices', () => {
  it('brings adds, edits and deletions from one device to the other', async () => {
    const phone = await device();
    const laptop = await device();
    await phone.transactions.bulkAdd([tx('t1', 'Coffee'), tx('t2', 'Bus fare')]);
    await sync(phone);
    await sync(laptop);
    expect((await laptop.transactions.get(id('t1')))?.description).toBe('Coffee');

    await laptop.transactions.update(id('t1'), { description: 'Coffee beans', updatedAt: new Date().toISOString() });
    await laptop.transactions.delete(id('t2'));
    await sync(laptop);
    await sync(phone);
    expect((await phone.transactions.get(id('t1')))?.description).toBe('Coffee beans');
    expect(await phone.transactions.get(id('t2'))).toBeUndefined();
  });

  it('keeps changes made while offline on the device and sends them when the connection returns', async () => {
    const phone = await device();
    const laptop = await device();
    network.up = false;
    await phone.transactions.add(tx('offline', 'Made offline'));
    await expect(sync(phone)).rejects.toThrow();
    expect(await pendingCount(phone)).toBe(1);
    network.up = true;
    await sync(phone);
    expect(await pendingCount(phone)).toBe(0);
    await sync(laptop);
    expect((await laptop.transactions.get(id('offline')))?.description).toBe('Made offline');
  });

  it('retries a send whose answer was lost, and repeated sends leave one record', async () => {
    const phone = await device();
    await phone.transactions.add(tx('retry', 'Saved once'));
    const base = remote();
    let lose = true;
    const flaky: SyncRemote = {
      pull: base.pull,
      push: async (rows) => {
        await base.push(rows);
        if (lose) {
          lose = false;
          throw new TypeError('Failed to fetch');
        }
      },
    };
    await expect(sync(phone, flaky)).rejects.toThrow('Failed to fetch');
    for (let i = 0; i < 3; i++) await sync(phone, flaky);
    await base.push([{ table_name: 'transactions', record_id: id('retry'), data: (await phone.transactions.get(id('retry'))) as unknown as Record<string, unknown>, deleted: false, edited_at: new Date().toISOString() }]);
    const stored = ((await client.from('records').select('record_id').eq('record_id', id('retry'))).data ?? []) as unknown[];
    expect(stored).toHaveLength(1);
    expect(await pendingCount(phone)).toBe(0);
  });

  it('sends the account’s version back to a device whose edit was refused as older', async () => {
    const phone = await device();
    const laptop = await device();
    await phone.transactions.add(tx('skew', 'Original'));
    await sync(phone);
    await sync(laptop);
    await phone.transactions.update(id('skew'), { description: 'Edited on the phone', updatedAt: new Date().toISOString() });
    await sync(phone);
    await sync(laptop);
    // Later changes move the laptop's pull position past the phone's edit.
    await phone.transactions.add(tx('later', 'Later change'));
    await sync(phone);
    await sync(laptop);
    // The laptop's clock runs behind: its edit carries an earlier time than the phone's and loses.
    const phoneEdit = ((await client.from('records').select('edited_at').eq('record_id', id('skew')).single()).data as { edited_at: string }).edited_at;
    await laptop.transactions.update(id('skew'), { description: 'Edited on a laptop with a slow clock', updatedAt: new Date().toISOString() });
    await laptop.syncOutbox.update(['transactions', id('skew')], { queuedAt: (Date.parse(phoneEdit) - 60_000) * 1000 });
    await sync(laptop);
    expect((await laptop.transactions.get(id('skew')))?.description).toBe('Edited on the phone');
    expect(await pendingCount(laptop)).toBe(0);
  });
});
