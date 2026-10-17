/**
 * Core data model for ClearSpend.
 *
 * Conventions (see docs/FINANCIAL_RULES.md):
 * - All money is stored as integer minor units (cents). Amounts on records are always
 *   positive; the transaction `type` decides the direction.
 * - Calendar dates are plain `YYYY-MM-DD` strings (no time zone). Timestamps are ISO strings.
 * - `isDemo` marks sample records so they can be identified and removed without touching
 *   the user's own data.
 */

export type ID = string;
/** Calendar date, `YYYY-MM-DD`. */
export type ISODate = string;
/** Calendar month, `YYYY-MM`. */
export type MonthKey = string;

/**
 * `refund`: money back from a purchase. It reduces spending in its (expense) category rather
 * than counting as income.
 */
export type TransactionType = 'income' | 'expense' | 'transfer' | 'refund';
/** `bank`: imported from a connected bank through Plaid. */
export type TransactionSource = 'manual' | 'import' | 'recurring' | 'goal' | 'demo' | 'bank';

export interface Transaction {
  id: ID;
  type: TransactionType;
  /** Positive integer, minor units. */
  amountMinor: number;
  date: ISODate;
  description: string;
  /** Category: an income category for income, an expense category for expenses and refunds. Always null for transfers. Null = uncategorized. */
  categoryId: ID | null;
  /** Account the money came from (expense/transfer) or went into (income). Optional. */
  accountId: ID | null;
  /** Destination account. Only used by transfers. */
  toAccountId: ID | null;
  notes: string;
  /** Excluded transactions stay in history but never count in reports or budgets. */
  excluded: boolean;
  isDemo: boolean;
  source: TransactionSource;
  importBatchId: ID | null;
  importFingerprint: string | null;
  /** Set when this transaction records a payment of a recurring bill. */
  recurringId: ID | null;
  recurringDueDate: ISODate | null;
  /** Set when this transfer was created alongside a savings-goal entry. */
  goalEntryId: ID | null;
  createdAt: string;
  updatedAt: string;
}

export type CategoryKind = 'expense' | 'income';

/** Which kind of category a transaction type uses (null for transfers, which have none). */
export function categoryKindFor(type: TransactionType): CategoryKind | null {
  if (type === 'transfer') return null;
  return type === 'income' ? 'income' : 'expense';
}

export interface Category {
  id: ID;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  archived: boolean;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type AccountType = 'checking' | 'savings' | 'credit' | 'cash' | 'other';

export interface Account {
  id: ID;
  name: string;
  type: AccountType;
  /**
   * Signed starting balance entered by the user (minor units). For credit cards, a
   * negative number means money owed. Tracked balances are estimates from records only.
   */
  openingBalanceMinor: number;
  archived: boolean;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: ID;
  month: MonthKey;
  categoryId: ID;
  limitMinor: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export type RecurrenceInterval = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
export type RecurringStatus = 'active' | 'paused' | 'cancelled';

export interface RecurringBill {
  id: ID;
  name: string;
  amountMinor: number;
  categoryId: ID | null;
  accountId: ID | null;
  interval: RecurrenceInterval;
  /**
   * The first due date. Its day-of-month anchors monthly/quarterly/yearly schedules so a
   * bill due on the 31st falls on the last day of shorter months and returns to the 31st.
   */
  anchorDate: ISODate;
  /** The next occurrence that has not been paid or skipped yet. */
  nextDueDate: ISODate;
  status: RecurringStatus;
  isSubscription: boolean;
  notes: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Goal {
  id: ID;
  name: string;
  targetMinor: number;
  targetDate: ISODate | null;
  color: string;
  archived: boolean;
  notes: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export type GoalEntryType = 'contribution' | 'withdrawal';

export interface GoalEntry {
  id: ID;
  goalId: ID;
  date: ISODate;
  type: GoalEntryType;
  amountMinor: number;
  note: string;
  /** Optional transfer transaction created with this entry (never counted as spending). */
  transactionId: ID | null;
  isDemo: boolean;
  createdAt: string;
}

export type ThemePreference = 'system' | 'light' | 'dark';
export type DateFormatPreference = 'medium' | 'iso' | 'dmy' | 'mdy';

export interface Settings {
  id: 'settings';
  currency: string;
  locale: string;
  dateFormat: DateFormatPreference;
  theme: ThemePreference;
  /** 0 = Sunday, 1 = Monday. Used by the weekly check-in. */
  weekStartsOn: 0 | 1;
  /** Percent of a category budget at which ClearSpend shows a warning. */
  budgetWarningThreshold: number;
  /** Show "ahead of pace" warnings when spending runs faster than the month. */
  pacingAlerts: boolean;
  onboarded: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LessonProgress {
  lessonId: string;
  completedAt: string;
}

export interface ChallengeRecord {
  id: ID;
  challengeId: string;
  /** `once` for one-off challenges, or the week start date for weekly ones. */
  periodKey: string;
  startedAt: string;
  completedAt: string | null;
}

export interface ImportBatch {
  id: ID;
  fileName: string;
  fileHash: string;
  importedAt: string;
  accountId: ID | null;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  rejectedCount: number;
  undoneAt: string | null;
}

export interface CheckIn {
  /** Week start date. */
  weekStart: ISODate;
  completedAt: string;
}
