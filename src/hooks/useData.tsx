/**
 * Live view of everything in IndexedDB. Each table has its own live query, so a change to one
 * table only re-reads that table. Every screen derives its numbers from these records through
 * the pure functions in `src/domain` — nothing is cached or hardcoded in the UI.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { db } from '../data/db';
import { sortByDateDesc } from '../data/transactions';
import { buildDefaultSettings } from '../data/setup';
import { groupByMonth } from '../domain/summary';
import type {
  Account,
  Budget,
  Category,
  ChallengeRecord,
  CheckIn,
  Goal,
  GoalEntry,
  ID,
  ImportBatch,
  LessonProgress,
  MonthKey,
  RecurringBill,
  Settings,
  Transaction,
} from '../domain/types';

export interface AppData {
  ready: boolean;
  transactions: Transaction[];
  byMonth: Map<MonthKey, Transaction[]>;
  categories: Category[];
  categoriesById: Map<ID, Category>;
  accounts: Account[];
  accountsById: Map<ID, Account>;
  budgets: Budget[];
  recurring: RecurringBill[];
  recurringById: Map<ID, RecurringBill>;
  goals: Goal[];
  goalEntries: GoalEntry[];
  settings: Settings;
  lessonProgress: LessonProgress[];
  challenges: ChallengeRecord[];
  importBatches: ImportBatch[];
  checkIns: CheckIn[];
  hasDemo: boolean;
}

const DataContext = createContext<AppData | null>(null);
const FALLBACK_SETTINGS = buildDefaultSettings('1970-01-01T00:00:00.000Z');

export function DataProvider({ children }: { children: ReactNode }) {
  const transactions = useLiveQuery(() => db.transactions.toArray());
  const categories = useLiveQuery(() => db.categories.toArray());
  const accounts = useLiveQuery(() => db.accounts.toArray());
  const budgets = useLiveQuery(() => db.budgets.toArray());
  const recurring = useLiveQuery(() => db.recurring.toArray());
  const goals = useLiveQuery(() => db.goals.toArray());
  const goalEntries = useLiveQuery(() => db.goalEntries.toArray());
  const settings = useLiveQuery(() => db.settings.get('settings'));
  const lessonProgress = useLiveQuery(() => db.lessonProgress.toArray());
  const challenges = useLiveQuery(() => db.challenges.toArray());
  const importBatches = useLiveQuery(() => db.importBatches.toArray());
  const checkIns = useLiveQuery(() => db.checkIns.toArray());

  const sortedTransactions = useMemo(() => (transactions ? [...transactions].sort(sortByDateDesc) : []), [transactions]);
  const byMonth = useMemo(() => groupByMonth(sortedTransactions), [sortedTransactions]);
  const sortedCategories = useMemo(
    () => (categories ? [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)) : []),
    [categories],
  );
  const categoriesById = useMemo(() => new Map(sortedCategories.map((c) => [c.id, c])), [sortedCategories]);
  const sortedAccounts = useMemo(() => (accounts ? [...accounts].sort((a, b) => a.name.localeCompare(b.name)) : []), [accounts]);
  const accountsById = useMemo(() => new Map(sortedAccounts.map((a) => [a.id, a])), [sortedAccounts]);
  const recurringById = useMemo(() => new Map((recurring ?? []).map((r) => [r.id, r])), [recurring]);

  const ready = [transactions, categories, accounts, budgets, recurring, goals, goalEntries, lessonProgress, challenges, importBatches, checkIns].every(
    (v) => v !== undefined,
  ) && settings !== undefined;

  const value = useMemo<AppData>(
    () => ({
      ready,
      transactions: sortedTransactions,
      byMonth,
      categories: sortedCategories,
      categoriesById,
      accounts: sortedAccounts,
      accountsById,
      budgets: budgets ?? [],
      recurring: recurring ?? [],
      recurringById,
      goals: goals ?? [],
      goalEntries: goalEntries ?? [],
      settings: settings ?? FALLBACK_SETTINGS,
      lessonProgress: lessonProgress ?? [],
      challenges: challenges ?? [],
      importBatches: importBatches ?? [],
      checkIns: checkIns ?? [],
      hasDemo: (transactions ?? []).some((t) => t.isDemo) || (accounts ?? []).some((a) => a.isDemo),
    }),
    [ready, sortedTransactions, byMonth, sortedCategories, categoriesById, sortedAccounts, accountsById, budgets, recurring, recurringById, goals, goalEntries, settings, lessonProgress, challenges, importBatches, checkIns, transactions, accounts],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): AppData {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData must be used inside <DataProvider>');
  return value;
}
