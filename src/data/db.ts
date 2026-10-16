/**
 * IndexedDB storage via Dexie. This file is the only place that knows about table layout;
 * the rest of the app goes through the functions in `src/data/*`.
 *
 * Notable indexes:
 *  - `&[month+categoryId]` on budgets: at most one budget per category per month.
 *  - `&[recurringId+recurringDueDate]` on transactions: a bill occurrence can only be paid once.
 *    IndexedDB skips records whose key contains null, so ordinary transactions are unaffected.
 *
 * Version 2 adds the sync bookkeeping (`syncOutbox`, `syncMeta`) and the change-tracking
 * middleware from `src/sync/tracking.ts`. Neither table is part of `allTables`, so backups,
 * restores and "delete everything" never touch them directly.
 */
import Dexie, { type EntityTable, type Table } from 'dexie';
import { syncTrackingMiddleware } from '../sync/tracking';
import type { OutboxEntry, SyncedTable, SyncMeta } from '../sync/tables';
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
} from '../domain/types';

export const DB_NAME = 'clearspend';

export class ClearSpendDB extends Dexie {
  transactions!: EntityTable<Transaction, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  accounts!: EntityTable<Account, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  recurring!: EntityTable<RecurringBill, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  goalEntries!: EntityTable<GoalEntry, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  lessonProgress!: EntityTable<LessonProgress, 'lessonId'>;
  challenges!: EntityTable<ChallengeRecord, 'id'>;
  importBatches!: EntityTable<ImportBatch, 'id'>;
  checkIns!: EntityTable<CheckIn, 'weekStart'>;
  syncOutbox!: Table<OutboxEntry, [SyncedTable, string]>;
  syncMeta!: EntityTable<SyncMeta, 'id'>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(1).stores({
      transactions:
        'id, date, type, categoryId, accountId, toAccountId, recurringId, importBatchId, goalEntryId, &[recurringId+recurringDueDate]',
      categories: 'id, kind, name',
      accounts: 'id',
      budgets: 'id, month, categoryId, &[month+categoryId]',
      recurring: 'id, status, nextDueDate',
      goals: 'id',
      goalEntries: 'id, goalId, date, transactionId',
      settings: 'id',
      lessonProgress: 'lessonId',
      challenges: 'id, challengeId, &[challengeId+periodKey]',
      importBatches: 'id, fileHash, importedAt',
      checkIns: 'weekStart',
    });
    this.version(2).stores({
      syncOutbox: '[table+key], queuedAt',
      syncMeta: 'id',
    });
    this.use(syncTrackingMiddleware());
  }

  get allTables() {
    return [
      this.transactions,
      this.categories,
      this.accounts,
      this.budgets,
      this.recurring,
      this.goals,
      this.goalEntries,
      this.settings,
      this.lessonProgress,
      this.challenges,
      this.importBatches,
      this.checkIns,
    ];
  }
}

export const db = new ClearSpendDB();
