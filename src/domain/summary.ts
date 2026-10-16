/**
 * Period summaries. These functions are the single source of truth for income, spending and
 * net cash flow everywhere in the app. Rules (docs/FINANCIAL_RULES.md §1):
 *
 *  1. Only transactions dated inside the period (inclusive) count.
 *  2. Excluded transactions never count.
 *  3. `income` adds to income; `expense` adds to spending; `refund` (money back from a
 *     purchase) subtracts from spending in its category and is never income.
 *  4. `transfer` moves money between the user's own accounts and is neither income nor
 *     spending. Credit-card payments and moves into savings are transfers.
 *  5. Savings-goal entries are allocations, not transactions, so they never count as spending.
 *     If a goal contribution created a linked transfer, rule 4 already excludes it.
 *  6. Expected recurring bills are not spending until a real transaction is recorded.
 */
import { inRange, monthRange, type DateRange } from './dates';
import type { ID, MonthKey, Transaction } from './types';

export const UNCATEGORIZED = 'uncategorized';
export type CategoryKey = ID | typeof UNCATEGORIZED;

export interface PeriodTotals {
  incomeMinor: number;
  spendingMinor: number;
  /** Income minus spending. Positive means more came in than went out. */
  netMinor: number;
  /** Total moved between own accounts (informational only). */
  transfersMinor: number;
  /** Refunds already subtracted from spending (informational). */
  refundsMinor: number;
  transactionCount: number;
  spendingByCategory: Map<CategoryKey, number>;
  incomeByCategory: Map<CategoryKey, number>;
}

export function categoryKeyOf(transaction: Pick<Transaction, 'categoryId'>): CategoryKey {
  return transaction.categoryId ?? UNCATEGORIZED;
}

/** Whether a transaction participates in income/spending reports at all. */
export function countsInReports(transaction: Transaction): boolean {
  return !transaction.excluded && transaction.type !== 'transfer';
}

export function computeTotals(transactions: readonly Transaction[], range: DateRange): PeriodTotals {
  const totals: PeriodTotals = {
    incomeMinor: 0,
    spendingMinor: 0,
    netMinor: 0,
    transfersMinor: 0,
    refundsMinor: 0,
    transactionCount: 0,
    spendingByCategory: new Map(),
    incomeByCategory: new Map(),
  };
  for (const t of transactions) {
    if (t.excluded || !inRange(t.date, range)) continue;
    totals.transactionCount += 1;
    if (t.type === 'transfer') {
      totals.transfersMinor += t.amountMinor;
      continue;
    }
    const key = categoryKeyOf(t);
    if (t.type === 'income') {
      totals.incomeMinor += t.amountMinor;
      totals.incomeByCategory.set(key, (totals.incomeByCategory.get(key) ?? 0) + t.amountMinor);
    } else if (t.type === 'refund') {
      totals.refundsMinor += t.amountMinor;
      totals.spendingMinor -= t.amountMinor;
      totals.spendingByCategory.set(key, (totals.spendingByCategory.get(key) ?? 0) - t.amountMinor);
    } else {
      totals.spendingMinor += t.amountMinor;
      totals.spendingByCategory.set(key, (totals.spendingByCategory.get(key) ?? 0) + t.amountMinor);
    }
  }
  totals.netMinor = totals.incomeMinor - totals.spendingMinor;
  return totals;
}

export function computeMonthTotals(transactions: readonly Transaction[], month: MonthKey): PeriodTotals {
  return computeTotals(transactions, monthRange(month));
}

export interface MonthPoint {
  month: MonthKey;
  incomeMinor: number;
  spendingMinor: number;
  netMinor: number;
  transactionCount: number;
}

export function monthlySeries(transactionsByMonth: ReadonlyMap<MonthKey, readonly Transaction[]>, months: readonly MonthKey[]): MonthPoint[] {
  return months.map((month) => {
    const totals = computeMonthTotals(transactionsByMonth.get(month) ?? [], month);
    return {
      month,
      incomeMinor: totals.incomeMinor,
      spendingMinor: totals.spendingMinor,
      netMinor: totals.netMinor,
      transactionCount: totals.transactionCount,
    };
  });
}

/** Group transactions by `YYYY-MM`, preserving input order inside each month. */
export function groupByMonth(transactions: readonly Transaction[]): Map<MonthKey, Transaction[]> {
  const map = new Map<MonthKey, Transaction[]>();
  for (const t of transactions) {
    const key = t.date.slice(0, 7);
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(t);
  }
  return map;
}

/** Sorted category spending, largest first. */
export function rankCategories(byCategory: ReadonlyMap<CategoryKey, number>): Array<{ key: CategoryKey; amountMinor: number }> {
  return [...byCategory.entries()]
    .map(([key, amountMinor]) => ({ key, amountMinor }))
    .filter((entry) => entry.amountMinor > 0)
    .sort((a, b) => b.amountMinor - a.amountMinor);
}

/** Months (YYYY-MM) that contain at least one reportable transaction. */
export function monthsWithData(transactions: readonly Transaction[]): Set<MonthKey> {
  const months = new Set<MonthKey>();
  for (const t of transactions) {
    if (countsInReports(t)) months.add(t.date.slice(0, 7));
  }
  return months;
}
