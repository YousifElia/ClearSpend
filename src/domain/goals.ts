/**
 * Savings goals (docs/FINANCIAL_RULES.md §5).
 *
 * - A goal's saved amount is the sum of its contributions minus withdrawals.
 * - Goal entries are allocations of money you already have. They are never income or
 *   spending, so recording a contribution cannot double-count anything. If the person also
 *   moves money between accounts, that is recorded as a transfer (also excluded).
 * - Projections are estimates and always state their assumption: the average net monthly
 *   contribution over the last 90 days.
 */
import { addDays, addMonthsClamped, daysBetween, inRange, monthRange, parseISODate, type DateRange } from './dates';
import { percentOf } from './money';
import type { Goal, GoalEntry, ID, ISODate, MonthKey } from './types';

export function savedAmount(entries: readonly GoalEntry[]): number {
  let total = 0;
  for (const e of entries) total += e.type === 'contribution' ? e.amountMinor : -e.amountMinor;
  return total;
}

export function entriesForGoal(goalId: ID, entries: readonly GoalEntry[]): GoalEntry[] {
  return entries.filter((e) => e.goalId === goalId);
}

/** Net goal contributions in a date range (contributions − withdrawals). */
export function netSavedInRange(entries: readonly GoalEntry[], range: DateRange): number {
  return savedAmount(entries.filter((e) => inRange(e.date, range)));
}

export function netSavedInMonth(entries: readonly GoalEntry[], month: MonthKey): number {
  return netSavedInRange(entries, monthRange(month));
}

export type GoalStatus = 'complete' | 'on-track' | 'behind' | 'no-date' | 'past-due' | 'no-history';

export interface GoalProjection {
  /** Average net monthly contribution over the lookback window. */
  monthlyPaceMinor: number;
  /** Estimated completion date at that pace, or null when the pace is zero or negative. */
  projectedDate: ISODate | null;
  /** Whole months the projection lands after the target date (negative = early). */
  monthsLate: number | null;
  assumptions: string[];
}

export interface GoalProgress {
  goal: Goal;
  savedMinor: number;
  remainingMinor: number;
  percent: number;
  monthsLeft: number | null;
  daysLeft: number | null;
  requiredPerMonthMinor: number | null;
  requiredPerWeekMinor: number | null;
  status: GoalStatus;
  projection: GoalProjection | null;
}

const LOOKBACK_DAYS = 90;

/** Months between two dates, counting partial months, minimum 1 when in the future. */
/**
 * Whole calendar months from `from` to `to` (Oct 15 → Jan 15 = 3), never fewer than 1 while
 * the date is in the future. A partial month isn't counted, so “needed per month” errs on the
 * side of saving slightly more rather than falling short.
 */
export function monthsUntil(from: ISODate, to: ISODate): number {
  if (daysBetween(from, to) <= 0) return 0;
  const a = parseISODate(from)!;
  const b = parseISODate(to)!;
  const months = (b.year - a.year) * 12 + (b.month - a.month) - (b.day < a.day ? 1 : 0);
  return Math.max(1, months);
}

export function projectGoal(goal: Goal, entries: readonly GoalEntry[], today: ISODate, fmt?: (minor: number) => string): GoalProjection | null {
  const goalEntries = entriesForGoal(goal.id, entries);
  const remaining = goal.targetMinor - savedAmount(goalEntries);
  if (remaining <= 0) return null;
  const windowStart = addDays(today, -LOOKBACK_DAYS + 1);
  const recent = goalEntries.filter((e) => e.date >= windowStart && e.date <= today);
  const contributions = recent.filter((e) => e.type === 'contribution');
  // Need at least two contributions spread over 30+ days to describe a "pace".
  if (contributions.length < 2) return null;
  const first = contributions.reduce((min, e) => (e.date < min ? e.date : min), contributions[0]!.date);
  if (daysBetween(first, today) < 30) return null;
  const net = savedAmount(recent);
  const monthlyPaceMinor = Math.round(net / (LOOKBACK_DAYS / 30.4375));
  const describe = fmt ?? ((m: number) => String(m));
  const assumptions = [
    `Assumes you keep saving about ${describe(monthlyPaceMinor)} a month — your average over the last 90 days.`,
    'Only contributions and withdrawals recorded in ClearSpend are counted.',
  ];
  if (monthlyPaceMinor <= 0) {
    return { monthlyPaceMinor, projectedDate: null, monthsLate: null, assumptions };
  }
  const monthsNeeded = Math.ceil(remaining / monthlyPaceMinor);
  const projectedDate = addMonthsClamped(today, monthsNeeded);
  let monthsLate: number | null = null;
  if (goal.targetDate) {
    const diffDays = daysBetween(goal.targetDate, projectedDate);
    monthsLate = Math.round(diffDays / 30.4375);
  }
  return { monthlyPaceMinor, projectedDate, monthsLate, assumptions };
}

export function goalProgress(goal: Goal, entries: readonly GoalEntry[], today: ISODate, fmt?: (minor: number) => string): GoalProgress {
  const goalEntries = entriesForGoal(goal.id, entries);
  const savedMinor = savedAmount(goalEntries);
  const remainingMinor = Math.max(goal.targetMinor - savedMinor, 0);
  const percent = Math.min(100, Math.max(0, percentOf(savedMinor, goal.targetMinor) ?? 0));
  const projection = projectGoal(goal, entries, today, fmt);

  let monthsLeft: number | null = null;
  let daysLeft: number | null = null;
  let requiredPerMonthMinor: number | null = null;
  let requiredPerWeekMinor: number | null = null;
  let status: GoalStatus;

  if (remainingMinor === 0) {
    status = 'complete';
  } else if (!goal.targetDate) {
    status = 'no-date';
  } else {
    daysLeft = daysBetween(today, goal.targetDate);
    if (daysLeft <= 0) {
      status = 'past-due';
      monthsLeft = 0;
    } else {
      monthsLeft = monthsUntil(today, goal.targetDate);
      requiredPerMonthMinor = Math.ceil(remainingMinor / monthsLeft);
      requiredPerWeekMinor = Math.ceil(remainingMinor / Math.max(1, Math.ceil(daysLeft / 7)));
      if (!projection) status = 'no-history';
      else status = projection.monthsLate !== null && projection.monthsLate > 0 ? 'behind' : 'on-track';
    }
  }

  return { goal, savedMinor, remainingMinor, percent, monthsLeft, daysLeft, requiredPerMonthMinor, requiredPerWeekMinor, status, projection };
}

export type EntryValidation = { ok: true } | { ok: false; error: string };

/** Withdrawals can't take a goal below zero. */
export function validateGoalEntry(type: GoalEntry['type'], amountMinor: number, currentSavedMinor: number): EntryValidation {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) return { ok: false, error: 'Enter an amount greater than zero.' };
  if (type === 'withdrawal' && amountMinor > currentSavedMinor) {
    return { ok: false, error: 'You can’t withdraw more than this goal currently holds.' };
  }
  return { ok: true };
}
