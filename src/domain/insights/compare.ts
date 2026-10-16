/**
 * Fair month-over-month comparison. For a month still in progress, comparing a partial month
 * with a full one would exaggerate every decrease, so we compare month-to-date against the same
 * days of the previous month.
 */
import { daysInMonthKey, isCurrentMonth, monthRange, parseISODate, shiftMonth, toISODate, parseMonthKey, type DateRange } from '../dates';
import { computeTotals, type CategoryKey } from '../summary';
import type { ISODate, MonthKey, Transaction } from '../types';

export interface ComparisonPeriods {
  current: DateRange;
  previous: DateRange;
  /** True when the current month is still in progress and both ranges are month-to-date. */
  monthToDate: boolean;
  previousMonth: MonthKey;
}

export function comparisonPeriods(month: MonthKey, today: ISODate): ComparisonPeriods {
  const previousMonth = shiftMonth(month, -1);
  if (!isCurrentMonth(month, today)) {
    return { current: monthRange(month), previous: monthRange(previousMonth), monthToDate: false, previousMonth };
  }
  const day = parseISODate(today)?.day ?? 1;
  const { year: py, month: pm } = parseMonthKey(previousMonth);
  const prevDay = Math.min(day, daysInMonthKey(previousMonth));
  return {
    current: { start: monthRange(month).start, end: today },
    previous: { start: monthRange(previousMonth).start, end: toISODate(py, pm, prevDay) },
    monthToDate: true,
    previousMonth,
  };
}

export interface CategoryComparison {
  key: CategoryKey;
  currentMinor: number;
  previousMinor: number;
  diffMinor: number;
}

export function compareCategorySpending(
  currentTransactions: readonly Transaction[],
  previousTransactions: readonly Transaction[],
  periods: ComparisonPeriods,
): { rows: CategoryComparison[]; currentTotal: number; previousTotal: number; previousCount: number } {
  const current = computeTotals(currentTransactions, periods.current);
  const previous = computeTotals(previousTransactions, periods.previous);
  const keys = new Set<CategoryKey>([...current.spendingByCategory.keys(), ...previous.spendingByCategory.keys()]);
  const rows = [...keys]
    .map((key) => {
      const currentMinor = current.spendingByCategory.get(key) ?? 0;
      const previousMinor = previous.spendingByCategory.get(key) ?? 0;
      return { key, currentMinor, previousMinor, diffMinor: currentMinor - previousMinor };
    })
    .sort((a, b) => Math.abs(b.diffMinor) - Math.abs(a.diffMinor));
  return { rows, currentTotal: current.spendingMinor, previousTotal: previous.spendingMinor, previousCount: previous.transactionCount };
}
