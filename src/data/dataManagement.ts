import { createBackup, remapByName, repairReferences, type BackupData, type BackupFile } from '../domain/backup';
import { transactionsToCsv } from '../domain/csvExport';
import { nowISO } from '../domain/ids';
import type { Transaction } from '../domain/types';
import { db } from './db';
import { ensureDefaults } from './setup';

export async function readAllData(): Promise<BackupData> {
  const [transactions, categories, accounts, budgets, recurring, goals, goalEntries, settings, lessonProgress, challenges, importBatches, checkIns] =
    await Promise.all([
      db.transactions.toArray(),
      db.categories.toArray(),
      db.accounts.toArray(),
      db.budgets.toArray(),
      db.recurring.toArray(),
      db.goals.toArray(),
      db.goalEntries.toArray(),
      db.settings.get('settings'),
      db.lessonProgress.toArray(),
      db.challenges.toArray(),
      db.importBatches.toArray(),
      db.checkIns.toArray(),
    ]);
  return { transactions, categories, accounts, budgets, recurring, goals, goalEntries, settings: settings ?? null, lessonProgress, challenges, importBatches, checkIns };
}

export async function buildBackup(): Promise<BackupFile> {
  return createBackup(await readAllData());
}

export async function exportTransactionsCsv(transactions?: readonly Transaction[]): Promise<string> {
  const [all, categories, accounts, settings] = await Promise.all([
    transactions ? Promise.resolve(transactions) : db.transactions.toArray(),
    db.categories.toArray(),
    db.accounts.toArray(),
    db.settings.get('settings'),
  ]);
  return transactionsToCsv(all, categories, accounts, settings?.currency ?? 'CAD');
}

export type RestoreMode = 'replace' | 'merge';

export interface RestoreResult {
  mode: RestoreMode;
  added: Record<string, number>;
  skipped: Record<string, number>;
}

type TableKey = Exclude<keyof BackupData, 'settings'>;
const TABLE_KEYS: TableKey[] = [
  'transactions',
  'categories',
  'accounts',
  'budgets',
  'recurring',
  'goals',
  'goalEntries',
  'lessonProgress',
  'challenges',
  'importBatches',
  'checkIns',
];

function primaryKey(table: TableKey, record: Record<string, unknown>): string {
  if (table === 'lessonProgress') return String(record.lessonId);
  if (table === 'checkIns') return String(record.weekStart);
  return String(record.id);
}

/**
 * Restore a validated backup inside one database transaction, so a failure leaves the
 * existing data untouched.
 *  - replace: clear every table, then load the backup.
 *  - merge: add only records whose ids don't exist yet; existing records always win.
 *    Budgets that would clash with an existing budget for the same month and category,
 *    and bill payments that would duplicate an existing payment, are skipped.
 */
export async function restoreBackup(backup: BackupFile, mode: RestoreMode): Promise<RestoreResult> {
  const added: Record<string, number> = {};
  const skipped: Record<string, number> = {};
  await db.transaction('rw', db.allTables, async () => {
    if (mode === 'replace') {
      for (const table of db.allTables) await table.clear();
    }
    const current = mode === 'merge' ? await readAllData() : null;
    // Merging: reuse existing categories and accounts with the same name instead of duplicating them.
    const incoming = current ? remapByName(backup.data, current).data : backup.data;
    const available = {
      categoryIds: new Set([...incoming.categories, ...(current?.categories ?? [])].map((c) => c.id)),
      accountIds: new Set([...incoming.accounts, ...(current?.accounts ?? [])].map((a) => a.id)),
      goalIds: new Set([...incoming.goals, ...(current?.goals ?? [])].map((g) => g.id)),
    };
    const data = repairReferences(incoming, available);

    for (const key of TABLE_KEYS) {
      const table = db[key] as unknown as { bulkAdd(items: unknown[]): Promise<unknown> };
      const records = data[key] as unknown as Array<Record<string, unknown>>;
      let toAdd = records;
      if (current) {
        const existingIds = new Set((current[key] as unknown as Array<Record<string, unknown>>).map((r) => primaryKey(key, r)));
        toAdd = records.filter((r) => !existingIds.has(primaryKey(key, r)));
        if (key === 'budgets') {
          const taken = new Set(current.budgets.map((b) => `${b.month}|${b.categoryId}`));
          toAdd = toAdd.filter((r) => !taken.has(`${String(r.month)}|${String(r.categoryId)}`));
        }
        if (key === 'transactions') {
          const paid = new Set(current.transactions.filter((t) => t.recurringId).map((t) => `${t.recurringId}|${t.recurringDueDate}`));
          toAdd = toAdd.filter((r) => !r.recurringId || !paid.has(`${String(r.recurringId)}|${String(r.recurringDueDate)}`));
        }
        if (key === 'challenges') {
          const taken = new Set(current.challenges.map((c) => `${c.challengeId}|${c.periodKey}`));
          toAdd = toAdd.filter((r) => !taken.has(`${String(r.challengeId)}|${String(r.periodKey)}`));
        }
      }
      await table.bulkAdd(toAdd);
      added[key] = toAdd.length;
      skipped[key] = records.length - toAdd.length;
    }

    if (mode === 'replace' && data.settings) await db.settings.put({ ...data.settings, updatedAt: nowISO() });
  });
  await ensureDefaults();
  return { mode, added, skipped };
}

/** Permanently delete every record. Default categories and settings are recreated afterwards. */
export async function deleteAllData(): Promise<void> {
  await db.transaction('rw', db.allTables, async () => {
    for (const table of db.allTables) await table.clear();
  });
  await ensureDefaults();
}

export async function hasDemoData(): Promise<boolean> {
  return (await db.transactions.filter((t) => t.isDemo).count()) > 0 || (await db.accounts.filter((a) => a.isDemo).count()) > 0;
}

/**
 * Remove sample records only. The person's own records are kept; any of their records that
 * pointed at a sample account or goal are unlinked rather than deleted.
 */
export async function removeDemoData(): Promise<{ removed: number }> {
  let removed = 0;
  await db.transaction('rw', db.allTables, async () => {
    const demoAccounts = new Set((await db.accounts.filter((a) => a.isDemo).toArray()).map((a) => a.id));
    const demoGoals = new Set((await db.goals.filter((g) => g.isDemo).toArray()).map((g) => g.id));
    const demoBills = new Set((await db.recurring.filter((r) => r.isDemo).toArray()).map((r) => r.id));
    removed += await db.transactions.filter((t) => t.isDemo).delete();
    await db.transactions
      .filter((t) => (t.accountId !== null && demoAccounts.has(t.accountId)) || (t.toAccountId !== null && demoAccounts.has(t.toAccountId)) || (t.recurringId !== null && demoBills.has(t.recurringId)))
      .modify((t) => {
        if (t.accountId && demoAccounts.has(t.accountId)) t.accountId = null;
        if (t.toAccountId && demoAccounts.has(t.toAccountId)) t.toAccountId = null;
        if (t.recurringId && demoBills.has(t.recurringId)) {
          t.recurringId = null;
          t.recurringDueDate = null;
        }
      });
    // A user transfer that lost one side is no longer a valid transfer; keep it as a record of the amount.
    await db.transactions.filter((t) => t.type === 'transfer' && (!t.accountId || !t.toAccountId)).modify((t) => {
      t.excluded = true;
      t.notes = `${t.notes}${t.notes ? '\n' : ''}Sample account removed; kept for reference and excluded from reports.`.trim();
    });
    const removedEntries = (await db.goalEntries.filter((e) => e.isDemo || demoGoals.has(e.goalId)).toArray()).map((e) => e.id);
    const removedEntrySet = new Set(removedEntries);
    await db.transactions.filter((t) => t.goalEntryId !== null && removedEntrySet.has(t.goalEntryId)).modify({ goalEntryId: null });
    await db.goalEntries.bulkDelete(removedEntries);
    removed += removedEntries.length;
    removed += await db.goals.filter((g) => g.isDemo).delete();
    removed += await db.budgets.filter((b) => b.isDemo).delete();
    removed += await db.recurring.filter((r) => r.isDemo).delete();
    removed += await db.accounts.filter((a) => a.isDemo).delete();
  });
  return { removed };
}
