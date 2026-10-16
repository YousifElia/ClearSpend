/**
 * Optional challenges that build useful habits. They reward reviewing, planning and saving —
 * never just "spend less". Some are verified automatically from data; others are
 * self-reported because only the person knows whether they did them.
 */
import { addDays, localDateOf, monthKeyOf, startOfWeek, weekRange } from './dates';
import { countsInReports } from './summary';
import type { Budget, ChallengeRecord, CheckIn, Goal, GoalEntry, ISODate, RecurringBill, Transaction } from './types';

export interface ChallengeContext {
  today: ISODate;
  weekStartsOn: 0 | 1;
  transactions: readonly Transaction[];
  budgets: readonly Budget[];
  recurring: readonly RecurringBill[];
  goals: readonly Goal[];
  goalEntries: readonly GoalEntry[];
  checkIns: readonly CheckIn[];
}

export interface ChallengeCheck {
  met: boolean;
  detail: string;
}

export interface ChallengeDefinition {
  id: string;
  title: string;
  description: string;
  why: string;
  cadence: 'weekly' | 'once';
  verification: 'auto' | 'self';
  link: { label: string; to: string };
  check?: (ctx: ChallengeContext) => ChallengeCheck;
}

function currentWeek(ctx: ChallengeContext) {
  return weekRange(startOfWeek(ctx.today, ctx.weekStartsOn));
}

export const CHALLENGES: ChallengeDefinition[] = [
  {
    id: 'categorize-week',
    title: 'Review and categorize this week’s transactions',
    description: 'Go through every transaction recorded this week and make sure each one has the right category.',
    why: 'Accurate categories are what make budgets and insights trustworthy.',
    cadence: 'weekly',
    verification: 'auto',
    link: { label: 'Open transactions', to: '/transactions' },
    check: (ctx) => {
      const week = currentWeek(ctx);
      const tx = ctx.transactions.filter((t) => t.date >= week.start && t.date <= week.end && countsInReports(t));
      const uncategorized = tx.filter((t) => !t.categoryId).length;
      if (tx.length === 0) return { met: false, detail: 'No transactions recorded this week yet.' };
      return uncategorized === 0
        ? { met: true, detail: `All ${tx.length} transactions this week have a category.` }
        : { met: false, detail: `${uncategorized} of ${tx.length} transactions this week still need a category.` };
    },
  },
  {
    id: 'budget-key-category',
    title: 'Create a budget for an important spending category',
    description: 'Pick one category that matters to you — groceries, dining out, transportation — and set a realistic monthly limit.',
    why: 'One well-chosen budget teaches more than ten you ignore.',
    cadence: 'once',
    verification: 'auto',
    link: { label: 'Open budgets', to: '/budgets' },
    check: (ctx) => {
      const month = monthKeyOf(ctx.today);
      const count = ctx.budgets.filter((b) => b.month === month).length;
      return count > 0
        ? { met: true, detail: `You have ${count} budget${count === 1 ? '' : 's'} this month.` }
        : { met: false, detail: 'No budgets set for this month yet.' };
    },
  },
  {
    id: 'review-subscriptions',
    title: 'Review all recurring subscriptions',
    description: 'Look at every subscription you pay for and ask whether you still use and value each one.',
    why: 'Subscriptions are designed to be forgotten. A yearly review often pays for itself.',
    cadence: 'once',
    verification: 'self',
    link: { label: 'Open subscriptions', to: '/recurring?view=subscriptions' },
    check: (ctx) => {
      const subs = ctx.recurring.filter((b) => b.isSubscription && b.status === 'active').length;
      return { met: true, detail: subs > 0 ? `${subs} active subscription${subs === 1 ? '' : 's'} recorded.` : 'No subscriptions recorded yet — add the ones you pay for first.' };
    },
  },
  {
    id: 'understand-expense',
    title: 'Identify one expense you’d like to understand better',
    description: 'Choose a transaction that surprised you and add a note explaining what it was and whether it was worth it.',
    why: 'Reflecting on a single purchase builds the habit of spending on purpose.',
    cadence: 'once',
    verification: 'auto',
    link: { label: 'Open transactions', to: '/transactions' },
    check: (ctx) => {
      const cutoff = addDays(ctx.today, -14);
      const noted = ctx.transactions.find((t) => t.notes.trim() && t.updatedAt > t.createdAt && localDateOf(t.updatedAt) >= cutoff);
      return noted
        ? { met: true, detail: `You added a note to “${noted.description}”.` }
        : { met: false, detail: 'Edit a transaction and add a note to complete this.' };
    },
  },
  {
    id: 'record-savings',
    title: 'Record your savings progress',
    description: 'Log a contribution to one of your savings goals, however small.',
    why: 'Seeing progress is one of the strongest motivators for saving consistently.',
    cadence: 'weekly',
    verification: 'auto',
    link: { label: 'Open goals', to: '/goals' },
    check: (ctx) => {
      const week = currentWeek(ctx);
      const entry = ctx.goalEntries.find((e) => e.type === 'contribution' && e.date >= week.start && e.date <= week.end);
      if (ctx.goals.filter((g) => !g.archived).length === 0) return { met: false, detail: 'Create a savings goal first.' };
      return entry ? { met: true, detail: 'You recorded a contribution this week.' } : { met: false, detail: 'No contributions recorded this week yet.' };
    },
  },
  {
    id: 'compare-months',
    title: 'Compare this month’s spending against last month’s',
    description: 'Open the month comparison in Insights and note one category that changed and why.',
    why: 'Comparisons turn a list of numbers into a story about your habits.',
    cadence: 'once',
    verification: 'self',
    link: { label: 'Open comparison', to: '/insights#compare' },
  },
  {
    id: 'plan-irregular',
    title: 'Plan for an upcoming irregular expense',
    description: 'Think of a cost that doesn’t arrive monthly — insurance, tuition, gifts, car repairs — and create a goal with a target date or a yearly bill for it.',
    why: 'Irregular expenses are the most common reason budgets “fail”. Planning makes them ordinary.',
    cadence: 'once',
    verification: 'auto',
    link: { label: 'Create a goal', to: '/goals' },
    check: (ctx) => {
      const goal = ctx.goals.find((g) => !g.archived && g.targetDate);
      const bill = ctx.recurring.find((b) => b.status === 'active' && (b.interval === 'yearly' || b.interval === 'quarterly'));
      if (goal) return { met: true, detail: `“${goal.name}” has a target date.` };
      if (bill) return { met: true, detail: `“${bill.name}” is scheduled as a ${bill.interval} bill.` };
      return { met: false, detail: 'Add a goal with a target date, or a quarterly or yearly bill.' };
    },
  },
  {
    id: 'weekly-checkin',
    title: 'Complete a weekly check-in',
    description: 'Read through your weekly review and mark it complete.',
    why: 'Five minutes a week keeps small surprises from becoming big ones.',
    cadence: 'weekly',
    verification: 'auto',
    link: { label: 'Open check-in', to: '/insights/weekly' },
    check: (ctx) => {
      const weekStart = startOfWeek(ctx.today, ctx.weekStartsOn);
      return ctx.checkIns.some((c) => c.weekStart === weekStart)
        ? { met: true, detail: 'This week’s check-in is complete.' }
        : { met: false, detail: 'This week’s check-in isn’t complete yet.' };
    },
  },
];

export function periodKeyFor(def: ChallengeDefinition, today: ISODate, weekStartsOn: 0 | 1): string {
  return def.cadence === 'weekly' ? startOfWeek(today, weekStartsOn) : 'once';
}

export type ChallengeState = 'not-started' | 'in-progress' | 'completed';

export interface ChallengeStatus {
  def: ChallengeDefinition;
  state: ChallengeState;
  periodKey: string;
  record: ChallengeRecord | null;
  check: ChallengeCheck | null;
  /** Completed records across all periods (for weekly challenges, one per week). */
  timesCompleted: number;
}

export function challengeStatuses(records: readonly ChallengeRecord[], ctx: ChallengeContext): ChallengeStatus[] {
  return CHALLENGES.map((def) => {
    const periodKey = periodKeyFor(def, ctx.today, ctx.weekStartsOn);
    const record = records.find((r) => r.challengeId === def.id && r.periodKey === periodKey) ?? null;
    const state: ChallengeState = record?.completedAt ? 'completed' : record ? 'in-progress' : 'not-started';
    return {
      def,
      state,
      periodKey,
      record,
      check: def.check ? def.check(ctx) : null,
      timesCompleted: records.filter((r) => r.challengeId === def.id && r.completedAt).length,
    };
  });
}

/** Whether "Mark complete" should be offered: self-reported, or the automatic check passes. */
export function canComplete(status: ChallengeStatus): boolean {
  if (status.def.verification === 'self') return true;
  return status.check?.met ?? false;
}

/** Completions per month for the last `months` months, oldest first. */
export function completionsByMonth(records: readonly ChallengeRecord[], months: readonly string[]): Array<{ month: string; count: number }> {
  return months.map((month) => ({
    month,
    count: records.filter((r) => r.completedAt && monthKeyOf(localDateOf(r.completedAt)) === month).length,
  }));
}
