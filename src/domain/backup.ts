/**
 * JSON backup format (documented in docs/BACKUP_FORMAT.md).
 *
 * {
 *   "format": "clearspend-backup",
 *   "version": 1,
 *   "exportedAt": ISO timestamp,
 *   "app": "ClearSpend",
 *   "data": { transactions, categories, accounts, budgets, recurring, goals, goalEntries,
 *             settings, lessonProgress, challenges, importBatches, checkIns }
 * }
 *
 * Restoring always validates the whole file first. Nothing is written unless every record
 * passes validation. "Replace" swaps all data atomically; "merge" only adds records whose ids
 * don't already exist.
 */
import { z } from 'zod';
import {
  accountRecordSchema,
  budgetRecordSchema,
  categoryRecordSchema,
  challengeRecordSchema,
  checkInSchema,
  goalEntryRecordSchema,
  goalRecordSchema,
  importBatchSchema,
  lessonProgressSchema,
  recurringRecordSchema,
  settingsRecordSchema,
  transactionRecordSchema,
} from './schemas';
import type {
  Account,
  Budget,
  Category,
  ChallengeRecord,
  CheckIn,
  Goal,
  GoalEntry,
  ImportBatch,
  LessonProgress,
  RecurringBill,
  Settings,
  Transaction,
} from './types';

export const BACKUP_FORMAT = 'clearspend-backup';
export const BACKUP_VERSION = 1;

export interface BackupData {
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  budgets: Budget[];
  recurring: RecurringBill[];
  goals: Goal[];
  goalEntries: GoalEntry[];
  settings: Settings | null;
  lessonProgress: LessonProgress[];
  challenges: ChallengeRecord[];
  importBatches: ImportBatch[];
  checkIns: CheckIn[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  app: string;
  data: BackupData;
}

export const TABLE_LABELS: Record<Exclude<keyof BackupData, 'settings'>, string> = {
  transactions: 'Transactions',
  categories: 'Categories',
  accounts: 'Accounts',
  budgets: 'Budgets',
  recurring: 'Recurring bills',
  goals: 'Savings goals',
  goalEntries: 'Goal contributions',
  lessonProgress: 'Completed lessons',
  challenges: 'Challenges',
  importBatches: 'Import history',
  checkIns: 'Weekly check-ins',
};

const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number().int(),
  exportedAt: z.string(),
  app: z.string().optional().default('ClearSpend'),
  data: z.object({
    transactions: z.array(transactionRecordSchema).default([]),
    categories: z.array(categoryRecordSchema).default([]),
    accounts: z.array(accountRecordSchema).default([]),
    budgets: z.array(budgetRecordSchema).default([]),
    recurring: z.array(recurringRecordSchema).default([]),
    goals: z.array(goalRecordSchema).default([]),
    goalEntries: z.array(goalEntryRecordSchema).default([]),
    settings: settingsRecordSchema.nullable().default(null),
    lessonProgress: z.array(lessonProgressSchema).default([]),
    challenges: z.array(challengeRecordSchema).default([]),
    importBatches: z.array(importBatchSchema).default([]),
    checkIns: z.array(checkInSchema).default([]),
  }),
});

export function createBackup(data: BackupData, exportedAt: string = new Date().toISOString()): BackupFile {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt, app: 'ClearSpend', data };
}

export type ParseBackupResult = { ok: true; backup: BackupFile; warnings: string[] } | { ok: false; errors: string[] };

const MAX_REPORTED_ERRORS = 8;

function describePath(path: PropertyKey[]): string {
  const [, table, index, field] = path;
  if (typeof table === 'string' && typeof index === 'number') {
    return `${table} #${index + 1}${field !== undefined ? ` (${String(field)})` : ''}`;
  }
  return path.map(String).join('.') || 'file';
}

export function parseBackup(text: string): ParseBackupResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['This file isn’t valid JSON. Choose a backup exported from ClearSpend.'] };
  }
  if (typeof json !== 'object' || json === null || (json as { format?: unknown }).format !== BACKUP_FORMAT) {
    return { ok: false, errors: ['This file isn’t a ClearSpend backup.'] };
  }
  const version = (json as { version?: unknown }).version;
  if (typeof version !== 'number' || version > BACKUP_VERSION) {
    return { ok: false, errors: [`This backup uses format version ${String(version)}, which this version of ClearSpend can’t read.`] };
  }
  const parsed = backupSchema.safeParse(json);
  if (!parsed.success) {
    const errors = parsed.error.issues.slice(0, MAX_REPORTED_ERRORS).map((issue) => `${describePath(issue.path)}: ${issue.message}`);
    if (parsed.error.issues.length > MAX_REPORTED_ERRORS) errors.push(`…and ${parsed.error.issues.length - MAX_REPORTED_ERRORS} more problems.`);
    return { ok: false, errors };
  }
  const backup = parsed.data as BackupFile;
  const warnings = checkIntegrity(backup.data);
  return { ok: true, backup, warnings };
}

/** Repairable reference problems: reported as warnings and fixed by `repairReferences`. */
export function checkIntegrity(data: BackupData): string[] {
  const warnings: string[] = [];
  const categoryIds = new Set(data.categories.map((c) => c.id));
  const accountIds = new Set(data.accounts.map((a) => a.id));
  const goalIds = new Set(data.goals.map((g) => g.id));
  const danglingCategory = data.transactions.filter((t) => t.categoryId && !categoryIds.has(t.categoryId)).length;
  const danglingAccount = data.transactions.filter(
    (t) => (t.accountId && !accountIds.has(t.accountId)) || (t.toAccountId && !accountIds.has(t.toAccountId)),
  ).length;
  const orphanEntries = data.goalEntries.filter((e) => !goalIds.has(e.goalId)).length;
  const orphanBudgets = data.budgets.filter((b) => !categoryIds.has(b.categoryId)).length;
  if (danglingCategory) warnings.push(`${danglingCategory} transactions point to a missing category and will be restored as uncategorized.`);
  if (danglingAccount) warnings.push(`${danglingAccount} transactions point to a missing account. The link will be cleared; transfers are kept but excluded until you choose their accounts again.`);
  if (orphanEntries) warnings.push(`${orphanEntries} goal entries belong to a missing goal and will be skipped.`);
  if (orphanBudgets) warnings.push(`${orphanBudgets} budgets belong to a missing category and will be skipped.`);
  return warnings;
}

/**
 * Clear references to records that aren't present in `available` (the backup itself for a
 * replace, or backup ∪ existing for a merge).
 */
export function repairReferences(
  data: BackupData,
  available: { categoryIds: Set<string>; accountIds: Set<string>; goalIds: Set<string> },
): BackupData {
  return {
    ...data,
    transactions: data.transactions.map((t) => {
      const repaired = {
        ...t,
        categoryId: t.categoryId && available.categoryIds.has(t.categoryId) ? t.categoryId : null,
        accountId: t.accountId && available.accountIds.has(t.accountId) ? t.accountId : null,
        toAccountId: t.toAccountId && available.accountIds.has(t.toAccountId) ? t.toAccountId : null,
      };
      // A transfer that lost an account is kept (never silently dropped) but excluded and
      // labelled, so the person can see it and choose the accounts again.
      const lostAccount = t.accountId !== repaired.accountId || t.toAccountId !== repaired.toAccountId;
      if (t.type === 'transfer' && lostAccount) {
        repaired.excluded = true;
        repaired.notes = `${t.notes}${t.notes ? '\n' : ''}Restored without one of its accounts. Choose the accounts again to fix it.`;
      }
      return repaired;
    }),
    goalEntries: data.goalEntries.filter((e) => available.goalIds.has(e.goalId)),
    budgets: data.budgets.filter((b) => available.categoryIds.has(b.categoryId)),
    recurring: data.recurring.map((r) => ({
      ...r,
      categoryId: r.categoryId && available.categoryIds.has(r.categoryId) ? r.categoryId : null,
      accountId: r.accountId && available.accountIds.has(r.accountId) ? r.accountId : null,
    })),
  };
}

/**
 * For a merge: map backup categories (same kind and name) and accounts (same name) onto the
 * existing ones, so restoring a backup from another device doesn't create “Coffee” twice.
 */
export function remapByName(
  data: BackupData,
  current: Pick<BackupData, 'categories' | 'accounts'>,
): { data: BackupData; remappedCategories: number; remappedAccounts: number } {
  const currentCategoryIds = new Set(current.categories.map((c) => c.id));
  const currentAccountIds = new Set(current.accounts.map((a) => a.id));
  const categoryByName = new Map(current.categories.map((c) => [`${c.kind}|${c.name.trim().toLowerCase()}`, c.id]));
  const accountByName = new Map(current.accounts.map((a) => [a.name.trim().toLowerCase(), a.id]));
  const categoryMap = new Map<string, string>();
  const accountMap = new Map<string, string>();
  for (const c of data.categories) {
    if (currentCategoryIds.has(c.id)) continue;
    const match = categoryByName.get(`${c.kind}|${c.name.trim().toLowerCase()}`);
    if (match) categoryMap.set(c.id, match);
  }
  for (const a of data.accounts) {
    if (currentAccountIds.has(a.id)) continue;
    const match = accountByName.get(a.name.trim().toLowerCase());
    if (match) accountMap.set(a.id, match);
  }
  const cat = (id: string | null) => (id ? (categoryMap.get(id) ?? id) : id);
  const acc = (id: string | null) => (id ? (accountMap.get(id) ?? id) : id);
  return {
    remappedCategories: categoryMap.size,
    remappedAccounts: accountMap.size,
    data: {
      ...data,
      categories: data.categories.filter((c) => !categoryMap.has(c.id)),
      accounts: data.accounts.filter((a) => !accountMap.has(a.id)),
      transactions: data.transactions.map((t) => ({ ...t, categoryId: cat(t.categoryId), accountId: acc(t.accountId), toAccountId: acc(t.toAccountId) })),
      budgets: data.budgets.map((b) => ({ ...b, categoryId: categoryMap.get(b.categoryId) ?? b.categoryId })),
      recurring: data.recurring.map((r) => ({ ...r, categoryId: cat(r.categoryId), accountId: acc(r.accountId) })),
      importBatches: data.importBatches.map((b) => ({ ...b, accountId: acc(b.accountId) })),
    },
  };
}

export function countRecords(data: BackupData): Array<{ key: keyof typeof TABLE_LABELS; label: string; count: number }> {
  return (Object.keys(TABLE_LABELS) as Array<keyof typeof TABLE_LABELS>).map((key) => ({
    key,
    label: TABLE_LABELS[key],
    count: data[key].length,
  }));
}
