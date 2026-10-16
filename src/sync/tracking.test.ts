import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ClearSpendDB } from '../data/db';
import type { Transaction } from '../domain/types';
import { makeTx } from '../test/factories';
import { withoutTracking } from './tracking';

let db: ClearSpendDB;
let n = 0;

beforeEach(async () => {
  db = new ClearSpendDB(`tracking-test-${n++}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const tx = (id: string, extra: Partial<Transaction> = {}) => makeTx({ id, type: 'expense', amountMinor: 1000, date: '2026-10-01', ...extra });

const queued = async () => (await db.syncOutbox.toArray()).map((e) => `${e.table}:${e.key}`).sort();

describe('sync change tracking', () => {
  it('queues adds, edits and deletes in the same transaction as the change', async () => {
    await db.transactions.add(tx('a'));
    await db.transactions.bulkAdd([tx('b'), tx('c')]);
    expect(await queued()).toEqual(['transactions:a', 'transactions:b', 'transactions:c']);

    await db.syncOutbox.clear();
    await db.transactions.update('a', { description: 'Edited' });
    await db.transactions.where('id').equals('b').modify({ notes: 'changed' });
    await db.transactions.delete('c');
    expect(await queued()).toEqual(['transactions:a', 'transactions:b', 'transactions:c']);
  });

  it('queues every record removed by clear(), filter().delete() and bulkDelete', async () => {
    await db.transactions.bulkAdd([tx('a'), tx('b'), tx('c')]);
    await db.syncOutbox.clear();
    await db.transactions.filter((t) => t.id === 'a').delete();
    await db.transactions.bulkDelete(['b']);
    await db.transactions.clear();
    expect(await queued()).toEqual(['transactions:a', 'transactions:b', 'transactions:c']);
  });

  it('never queues sample records, including when they are deleted', async () => {
    await db.transactions.bulkAdd([tx('sample', { isDemo: true }), tx('mine')]);
    expect(await queued()).toEqual(['transactions:mine']);
    await db.syncOutbox.clear();
    await db.transactions.clear();
    expect(await queued()).toEqual(['transactions:mine']);
  });

  it('rolls back the outbox entry when the change itself fails', async () => {
    await db.transactions.add(tx('a'));
    await db.syncOutbox.clear();
    await expect(
      db.transaction('rw', db.transactions, async () => {
        await db.transactions.put(tx('b'));
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await db.transactions.get('b')).toBeUndefined();
    expect(await queued()).toEqual([]);
  });

  it('records nothing for writes made through withoutTracking()', async () => {
    await withoutTracking(db, ['transactions'], async () => {
      await db.transactions.put(tx('from-server'));
    });
    expect(await db.transactions.get('from-server')).toBeDefined();
    expect(await queued()).toEqual([]);
    // Ordinary writes afterwards are tracked again.
    await db.transactions.put(tx('local'));
    expect(await queued()).toEqual(['transactions:local']);
  });

  it('tracks every synced table but not its own bookkeeping', async () => {
    await db.lessonProgress.put({ lessonId: 'emergency-fund', completedAt: '2026-10-01T00:00:00.000Z' });
    await db.checkIns.put({ weekStart: '2026-10-12', completedAt: '2026-10-13T00:00:00.000Z' });
    await db.syncMeta.put({ id: 'state', ownerUserId: null, ownerEmail: null, lastPulledAt: null, lastSyncedAt: null, mergePending: false });
    expect(await queued()).toEqual(['checkIns:2026-10-12', 'lessonProgress:emergency-fund']);
  });
});
