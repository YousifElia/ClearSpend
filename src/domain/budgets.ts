/**
 * Budget calculations (docs/FINANCIAL_RULES.md §2).
 *
 * - Budgets are per month and per expense category. Editing one month never changes another.
 * - "Spent" is the expense total for that category in that month, using the same rules as
 *   period summaries (transfers and excluded transactions never count).
 * - Spending in categories without a budget is "unbudgeted": it counts toward total spending
 *   but not toward budget utilization or remaining budget.
 * - Remaining = limit − spent and can be negative (over budget).
 * - Utilization = spent in budgeted categories ÷ total of budget limits.
 */
import { daysInMonthKey, daysRemainingInMonth, monthElapsedFraction, monthKeyOf } from './dates';
import { percentOf } from './money';
import { computeMonthTotals, UNCATEGORIZED, type CategoryKey } from './summary';
import type { Budget, ID, ISODate, MonthKey, Transaction } from './types';

export type BudgetStatus = 'on-track' | 'warning' | 'at-limit' | 'over';

export interface BudgetLine {
  budgetId: ID;
  categoryId: ID;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  usedPercent: number | null;
  status: BudgetStatus;
  /** Recorded recurring-bill payments in this category this month (fixed, not "pace"). */
  committedMinor: number;
  /**
   * What you'd expect to have spent by today: committed bill payments plus an even share of
   * the rest of the budget for the days elapsed.
   */
  expectedByNowMinor: number;
  /** True when flexible spending is running notably faster than the month (current month only). */
  aheadOfPace: boolean;
  /**
   * Estimated month-end total if flexible spending continues at its current daily rate.
   * Null when the month isn't in progress or too little of it has passed to say.
   */
  projectedMinor: number | null;
}

export interface BudgetReport {
  month: MonthKey;
  lines: BudgetLine[];
  totalLimitMinor: number;
  totalBudgetedSpentMinor: number;
  totalRemainingMinor: number;
  utilizationPercent: number | null;
  unbudgetedSpentMinor: number;
  unbudgetedByCategory: Array<{ key: CategoryKey; amountMinor: number }>;
  totalSpentMinor: number;
  /** Sum of each line's expected-by-today amount (bills already paid + even share of the rest). */
  totalExpectedByNowMinor: number;
  elapsedFraction: number;
  daysRemaining: number;
}

export interface BudgetOptions {
  /** Warning threshold in percent (e.g. 80). */
  warningThreshold: number;
  today: ISODate;
  pacingAlerts: boolean;
}

/** Spending must be this much faster than the calendar before we call it "ahead of pace". */
const PACE_TOLERANCE = 1.15;

export function budgetStatus(spentMinor: number, limitMinor: number, warningThreshold: number): BudgetStatus {
  if (spentMinor > limitMinor) return 'over';
  if (limitMinor > 0 && spentMinor === limitMinor) return 'at-limit';
  const used = percentOf(spentMinor, limitMinor);
  if (used !== null && used >= warningThreshold) return 'warning';
  return 'on-track';
}

export function computeBudgetReport(
  month: MonthKey,
  budgets: readonly Budget[],
  monthTransactions: readonly Transaction[],
  options: BudgetOptions,
): BudgetReport {
  const totals = computeMonthTotals(monthTransactions, month);
  const elapsedFraction = monthElapsedFraction(month, options.today);
  const daysRemaining = daysRemainingInMonth(month, options.today);
  const monthBudgets = budgets.filter((b) => b.month === month);
  const budgetedIds = new Set(monthBudgets.map((b) => b.categoryId));

  // Bill payments land on fixed days (rent on the 1st), so they say nothing about pace.
  const committedByCategory = new Map<ID, number>();
  for (const t of monthTransactions) {
    if (t.type !== 'expense' || t.excluded || !t.recurringId || !t.categoryId || t.date.slice(0, 7) !== month) continue;
    committedByCategory.set(t.categoryId, (committedByCategory.get(t.categoryId) ?? 0) + t.amountMinor);
  }
  const isInProgress = elapsedFraction > 0 && elapsedFraction < 1;

  const lines: BudgetLine[] = monthBudgets.map((budget) => {
    const spentMinor = totals.spendingByCategory.get(budget.categoryId) ?? 0;
    const committedMinor = Math.min(committedByCategory.get(budget.categoryId) ?? 0, spentMinor);
    const flexibleLimit = Math.max(budget.limitMinor - committedMinor, 0);
    const flexibleSpent = spentMinor - committedMinor;
    const expectedByNowMinor = committedMinor + Math.round(flexibleLimit * elapsedFraction);
    const aheadOfPace =
      options.pacingAlerts &&
      isInProgress &&
      flexibleLimit > 0 &&
      spentMinor <= budget.limitMinor &&
      flexibleSpent > flexibleLimit * elapsedFraction * PACE_TOLERANCE &&
      (percentOf(spentMinor, budget.limitMinor) ?? 0) >= 50;
    const projectedMinor = isInProgress && elapsedFraction >= 0.2 ? committedMinor + Math.round(flexibleSpent / elapsedFraction) : null;
    return {
      budgetId: budget.id,
      categoryId: budget.categoryId,
      limitMinor: budget.limitMinor,
      spentMinor,
      remainingMinor: budget.limitMinor - spentMinor,
      usedPercent: percentOf(spentMinor, budget.limitMinor),
      status: budgetStatus(spentMinor, budget.limitMinor, options.warningThreshold),
      committedMinor,
      expectedByNowMinor,
      aheadOfPace,
      projectedMinor,
    };
  });

  const unbudgetedByCategory = [...totals.spendingByCategory.entries()]
    .filter(([key]) => key === UNCATEGORIZED || !budgetedIds.has(key))
    .map(([key, amountMinor]) => ({ key, amountMinor }))
    .sort((a, b) => b.amountMinor - a.amountMinor);

  const totalLimitMinor = lines.reduce((sum, l) => sum + l.limitMinor, 0);
  const totalBudgetedSpentMinor = lines.reduce((sum, l) => sum + l.spentMinor, 0);

  return {
    month,
    lines,
    totalLimitMinor,
    totalBudgetedSpentMinor,
    totalRemainingMinor: totalLimitMinor - totalBudgetedSpentMinor,
    utilizationPercent: percentOf(totalBudgetedSpentMinor, totalLimitMinor),
    unbudgetedSpentMinor: unbudgetedByCategory.reduce((sum, entry) => sum + entry.amountMinor, 0),
    unbudgetedByCategory,
    totalSpentMinor: totals.spendingMinor,
    totalExpectedByNowMinor: lines.reduce((sum, l) => sum + l.expectedByNowMinor, 0),
    elapsedFraction,
    daysRemaining,
  };
}

export interface BudgetMessage {
  tone: 'positive' | 'neutral' | 'attention';
  text: string;
}

/**
 * Plain-language status for one budget line. Over-budget is described neutrally: it can be a
 * deliberate choice, so the message explains the trade-off instead of scolding.
 */
export function describeBudgetLine(
  line: BudgetLine,
  report: Pick<BudgetReport, 'elapsedFraction' | 'daysRemaining'>,
  fmt: (minor: number) => string,
): BudgetMessage {
  const monthPct = Math.round(report.elapsedFraction * 100);
  const used = line.usedPercent ?? 0;
  if (line.status === 'over') {
    return {
      tone: 'attention',
      text: `${fmt(-line.remainingMinor)} over the limit. If this was planned, consider moving budget from a category with room left.`,
    };
  }
  if (line.status === 'at-limit') {
    if (line.committedMinor >= line.limitMinor) return { tone: 'neutral', text: 'Covered by this month’s recorded bill payments, as planned.' };
    return { tone: 'attention', text: 'Fully used. Further spending here will go over the limit.' };
  }
  if (line.aheadOfPace) {
    return {
      tone: 'attention',
      text: `${Math.round(used)}% used with ${monthPct}% of the month gone. At this pace you'd reach the limit before month end.`,
    };
  }
  if (line.status === 'warning') {
    const days = report.daysRemaining;
    return {
      tone: 'attention',
      text:
        days > 0
          ? `${Math.round(used)}% used, ${fmt(line.remainingMinor)} left for the next ${days} ${days === 1 ? 'day' : 'days'}.`
          : `${Math.round(used)}% used.`,
    };
  }
  if (report.elapsedFraction >= 1) {
    return { tone: 'positive', text: `Finished the month with ${fmt(line.remainingMinor)} to spare.` };
  }
  return { tone: 'neutral', text: `${fmt(line.remainingMinor)} left.` };
}

/** Suggest a starting limit: the average of the last three months with spending, rounded up to $5. */
export function suggestBudget(spendingByMonth: readonly number[]): number | null {
  const withData = spendingByMonth.filter((v) => v > 0).slice(-3);
  if (withData.length === 0) return null;
  const average = withData.reduce((a, b) => a + b, 0) / withData.length;
  return Math.ceil(average / 500) * 500;
}

/**
 * Monthly budget share for a run of days, prorated by each day's own month length, rounded
 * once to the nearest minor unit. A week spanning two months uses each month's own limit.
 */
export function proratedBudgetForDays(limitForMonth: (month: MonthKey) => number, days: readonly ISODate[]): number {
  let total = 0;
  for (const day of days) {
    const month = monthKeyOf(day);
    const limit = limitForMonth(month);
    if (limit <= 0) continue;
    total += limit / daysInMonthKey(month);
  }
  return Math.round(total);
}

/** Copy budgets into another month, skipping categories that already have one there. */
export function planBudgetCopy(source: readonly Budget[], target: readonly Budget[]): Array<Pick<Budget, 'categoryId' | 'limitMinor'>> {
  const existing = new Set(target.map((b) => b.categoryId));
  return source.filter((b) => !existing.has(b.categoryId)).map((b) => ({ categoryId: b.categoryId, limitMinor: b.limitMinor }));
}

