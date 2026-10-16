/**
 * Connects lessons to the person's own records. Everything here is a fact computed from what
 * they've recorded; where a lesson needs an assumption (e.g. which categories count as
 * "essentials"), the assumption is stated in the text rather than presented as fact.
 */
import { computeTrackedBalances } from './accounts';
import { addDays, formatMonth, monthKeyOf, monthRange, shiftMonth } from './dates';
import { defaultCategoryId } from './defaults';
import { goalProgress } from './goals';
import { compareCategorySpending } from './insights/compare';
import { monthlyEquivalentMinor } from './recurring';
import { computeMonthTotals, countsInReports, rankCategories, type CategoryKey } from './summary';
import type { Account, Budget, Goal, GoalEntry, ISODate, MonthKey, RecurringBill, Transaction } from './types';

export interface LearningData {
  today: ISODate;
  transactions: readonly Transaction[];
  byMonth: ReadonlyMap<MonthKey, readonly Transaction[]>;
  budgets: readonly Budget[];
  recurring: readonly RecurringBill[];
  goals: readonly Goal[];
  goalEntries: readonly GoalEntry[];
  accounts: readonly Account[];
  locale: string;
  fmt: (minor: number) => string;
  formatDate: (date: ISODate) => string;
  categoryName: (key: CategoryKey) => string;
}

/**
 * Either facts from the person's records, or — when there isn't enough history yet — a plain
 * message saying exactly what's missing.
 */
export type LessonFacts = { facts: string[]; pending?: undefined } | { facts?: undefined; pending: string };

const NEEDS_A_MONTH: LessonFacts = { pending: 'Once a full month of transactions is recorded, this lesson will show the same idea using your own numbers.' };

/** Completed months (before the current one) that have recorded activity, newest first. */
function completeMonthsWithData(data: LearningData, limit: number): MonthKey[] {
  const current = monthKeyOf(data.today);
  const months: MonthKey[] = [];
  for (let i = 1; i <= 24 && months.length < limit; i++) {
    const month = shiftMonth(current, -i);
    if ((data.byMonth.get(month) ?? []).some(countsInReports)) months.push(month);
  }
  return months;
}

function averageByCategory(data: LearningData, months: readonly MonthKey[]): Map<CategoryKey, number> {
  const sums = new Map<CategoryKey, number>();
  for (const month of months) {
    for (const [key, amount] of computeMonthTotals(data.byMonth.get(month) ?? [], month).spendingByCategory) {
      sums.set(key, (sums.get(key) ?? 0) + amount);
    }
  }
  return new Map([...sums].map(([key, sum]) => [key, Math.round(sum / Math.max(1, months.length))]));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ESSENTIAL_KEYS = ['housing', 'groceries', 'bills', 'transportation', 'health', 'debt'];

export function lessonFacts(lessonId: string, data: LearningData): LessonFacts | null {
  const result = computeLessonFacts(lessonId, data);
  if (result === undefined) return null; // not a known lesson
  return result ?? NEEDS_A_MONTH;
}

/** undefined = unknown lesson; null = not enough history (generic message). */
function computeLessonFacts(lessonId: string, data: LearningData): LessonFacts | null | undefined {
  const { fmt } = data;
  const recent = completeMonthsWithData(data, 3);
  const span = (months: readonly MonthKey[]) => (months.length === 1 ? formatMonth(months[0]!, data.locale) : `the last ${months.length} complete months`);

  switch (lessonId) {
    case 'income-and-expenses': {
      const month = recent[0];
      if (!month) return null;
      const t = computeMonthTotals(data.byMonth.get(month) ?? [], month);
      const facts = [`In ${formatMonth(month, data.locale)} you recorded ${fmt(t.incomeMinor)} of income and ${fmt(t.spendingMinor)} of spending, so your net cash flow was ${fmt(t.netMinor)}.`];
      if (t.transfersMinor > 0) facts.push(`${fmt(t.transfersMinor)} moved between your own accounts that month and was correctly left out of both figures.`);
      if (t.refundsMinor > 0) facts.push(`Spending is after ${fmt(t.refundsMinor)} in refunds.`);
      return { facts };
    }
    case 'realistic-budget': {
      if (recent.length === 0) return null;
      const averages = rankCategories(averageByCategory(data, recent)).slice(0, 3);
      const current = monthKeyOf(data.today);
      const facts = averages.map(({ key, amountMinor }) => {
        const budget = data.budgets.find((b) => b.month === current && b.categoryId === key);
        return `${data.categoryName(key)}: about ${fmt(amountMinor)} a month on average over ${span(recent)}${budget ? `; your budget this month is ${fmt(budget.limitMinor)}` : '; no budget set this month'}.`;
      });
      return facts.length ? { facts } : null;
    }
    case 'needs-and-wants': {
      const month = recent[0];
      if (!month) return null;
      const top = rankCategories(computeMonthTotals(data.byMonth.get(month) ?? [], month).spendingByCategory).slice(0, 5);
      if (top.length === 0) return null;
      return {
        facts: [
          `Your largest categories in ${formatMonth(month, data.locale)}: ${top.map((c) => `${data.categoryName(c.key)} (${fmt(c.amountMinor)})`).join(', ')}.`,
          'Only you can say which parts of these are needs and which are wants — that’s the exercise.',
        ],
      };
    }
    case 'emergency-fund': {
      const facts: string[] = [];
      if (recent.length > 0) {
        const averages = averageByCategory(data, recent);
        const essentials = ESSENTIAL_KEYS.reduce((sum, key) => sum + Math.max(0, averages.get(defaultCategoryId(key)) ?? 0), 0);
        if (essentials > 0) {
          facts.push(
            `If you count Housing, Groceries, Bills and Utilities, Transportation, Health and Personal Care and Debt Payments as essentials, they averaged ${fmt(essentials)} a month over ${span(recent)}. On that basis, one month of essentials is about ${fmt(essentials)} and three months about ${fmt(essentials * 3)}.`,
          );
        }
      }
      // Prefer the person's own goal over a sample one with the same name.
      const fund = [...data.goals].sort((a, b) => Number(a.isDemo) - Number(b.isDemo)).find((g) => !g.archived && /emergency/i.test(g.name));
      if (fund) facts.push(`Your “${fund.name}” goal has ${fmt(goalProgress(fund, data.goalEntries, data.today).savedMinor)} saved of ${fmt(fund.targetMinor)}.`);
      else if (facts.length) facts.push('You don’t have a goal with “emergency” in its name yet.');
      return facts.length ? { facts } : null;
    }
    case 'lifestyle-inflation': {
      const six = completeMonthsWithData(data, 6);
      if (six.length < 6) return { pending: `This comparison needs six complete months of records; you have ${six.length} so far.` };
      const avg = (months: readonly MonthKey[], pick: 'incomeMinor' | 'spendingMinor') =>
        Math.round(months.reduce((sum, m) => sum + computeMonthTotals(data.byMonth.get(m) ?? [], m)[pick], 0) / months.length);
      const latest = six.slice(0, 3);
      const earlier = six.slice(3);
      return {
        facts: [
          `Average monthly spending: ${fmt(avg(earlier, 'spendingMinor'))} in ${formatMonth(earlier[2]!, data.locale)}–${formatMonth(earlier[0]!, data.locale)}, and ${fmt(avg(latest, 'spendingMinor'))} in ${formatMonth(latest[2]!, data.locale)}–${formatMonth(latest[0]!, data.locale)}.`,
          `Average monthly income over the same periods: ${fmt(avg(earlier, 'incomeMinor'))}, then ${fmt(avg(latest, 'incomeMinor'))}.`,
        ],
      };
    }
    case 'subscriptions': {
      const subs = data.recurring.filter((b) => b.status === 'active' && b.isSubscription);
      if (subs.length === 0) return { facts: ['You haven’t marked any recurring bills as subscriptions yet. Adding them is the first step of this lesson’s exercise.'] };
      const monthly = subs.reduce((sum, b) => sum + monthlyEquivalentMinor(b), 0);
      return {
        facts: [
          `You’ve recorded ${plural(subs.length, 'subscription')} totalling ${fmt(monthly)} a month — about ${fmt(monthly * 12)} a year.`,
          `Largest: ${[...subs].sort((a, b) => monthlyEquivalentMinor(b) - monthlyEquivalentMinor(a)).slice(0, 3).map((b) => `${b.name} (${fmt(monthlyEquivalentMinor(b))}/mo)`).join(', ')}.`,
        ],
      };
    }
    case 'irregular-expenses': {
      const bills = data.recurring.filter((b) => b.status === 'active' && (b.interval === 'yearly' || b.interval === 'quarterly'));
      const dated = data.goals.filter((g) => !g.archived && g.targetDate);
      const facts = [
        ...bills.map((b) => `${b.name}: ${fmt(b.amountMinor)} ${b.interval === 'yearly' ? 'a year' : 'every 3 months'}, next due ${data.formatDate(b.nextDueDate)} — about ${fmt(monthlyEquivalentMinor(b))} a month to set aside.`),
        ...dated.map((g) => `Goal “${g.name}” has a target date of ${data.formatDate(g.targetDate!)}.`),
      ];
      return { facts: facts.length ? facts.slice(0, 4) : ['You haven’t recorded any quarterly or yearly bills, or goals with a target date, yet.'] };
    }
    case 'savings-habits': {
      if (data.goals.length === 0) return { facts: ['You don’t have a savings goal yet, so there’s no saving history to look at.'] };
      const since = addDays(data.today, -89);
      const recentEntries = data.goalEntries.filter((e) => e.type === 'contribution' && e.date >= since && e.date <= data.today);
      const months = new Set(recentEntries.map((e) => e.date.slice(0, 7)));
      return {
        facts: [
          recentEntries.length > 0
            ? `In the last 90 days you recorded ${plural(recentEntries.length, 'contribution')} totalling ${fmt(recentEntries.reduce((s, e) => s + e.amountMinor, 0))}, in ${plural(months.size, 'different month')}.`
            : 'You haven’t recorded a savings contribution in the last 90 days.',
        ],
      };
    }
    case 'credit-card-payments': {
      const cards = data.accounts.filter((a) => a.type === 'credit' && !a.archived);
      if (cards.length === 0) return { facts: ['You don’t have a credit card account in ClearSpend. If you use one, adding it lets you record payments as transfers.'] };
      const balances = computeTrackedBalances(data.accounts, data.transactions);
      const since = addDays(data.today, -89);
      return {
        facts: cards.map((card) => {
          const owed = -(balances.get(card.id) ?? 0);
          const paid = data.transactions.filter((t) => t.type === 'transfer' && t.toAccountId === card.id && t.date >= since).reduce((s, t) => s + t.amountMinor, 0);
          return `${card.name}: tracked amount owed ${fmt(Math.max(0, owed))} (from your records, not the card issuer); ${fmt(paid)} recorded as payments to it in the last 90 days.`;
        }),
      };
    }
    case 'high-interest-debt': {
      if (recent.length === 0) return null;
      const debt = averageByCategory(data, recent).get(defaultCategoryId('debt')) ?? 0;
      return {
        facts: [
          debt > 0
            ? `Your Debt Payments category averaged ${fmt(debt)} a month over ${span(recent)}. ClearSpend doesn’t know your interest rates, so it can’t say how much of that was interest.`
            : `No spending was recorded in Debt Payments over ${span(recent)}.`,
        ],
      };
    }
    case 'achievable-goals': {
      const goals = data.goals.filter((g) => !g.archived);
      if (goals.length === 0) return { facts: ['You don’t have any savings goals yet.'] };
      return {
        facts: goals.slice(0, 4).map((g) => {
          const p = goalProgress(g, data.goalEntries, data.today);
          if (p.status === 'complete') return `${g.name}: reached.`;
          if (!g.targetDate) return `${g.name}: ${fmt(p.remainingMinor)} to go, with no target date yet.`;
          if (p.requiredPerMonthMinor === null) return `${g.name}: ${fmt(p.remainingMinor)} to go; its target date has passed.`;
          return `${g.name}: ${fmt(p.remainingMinor)} to go — about ${fmt(p.requiredPerMonthMinor)} a month to finish by ${data.formatDate(g.targetDate)}.`;
        }),
      };
    }
    case 'spending-patterns': {
      if (recent.length < 2) return { pending: `This needs two complete months of records to compare; you have ${recent.length} so far.` };
      const [latest, previous] = [recent[0]!, recent[1]!];
      const comparison = compareCategorySpending(data.byMonth.get(latest) ?? [], data.byMonth.get(previous) ?? [], {
        current: monthRange(latest),
        previous: monthRange(previous),
        monthToDate: false,
        previousMonth: previous,
      });
      const biggest = comparison.rows.find((r) => r.diffMinor !== 0);
      if (!biggest) return null;
      return {
        facts: [
          `Between ${formatMonth(previous, data.locale)} and ${formatMonth(latest, data.locale)}, ${data.categoryName(biggest.key)} changed the most: ${fmt(biggest.previousMinor)} → ${fmt(biggest.currentMinor)}.`,
          'Its transactions show whether that came from more purchases or larger ones — the question this lesson asks.',
        ],
      };
    }
    default:
      return undefined;
  }
}

export interface LessonSuggestion {
  lessonId: string;
  reason: string;
}

/** Up to two lessons that match the person's records, each with a factual reason. */
export function suggestLessons(data: LearningData, completed: ReadonlySet<string>): LessonSuggestion[] {
  const current = monthKeyOf(data.today);
  const candidates: LessonSuggestion[] = [];
  const subs = data.recurring.filter((b) => b.status === 'active' && b.isSubscription).length;
  const goals = data.goals.filter((g) => !g.archived);
  if (data.transactions.length === 0) candidates.push({ lessonId: 'income-and-expenses', reason: 'You haven’t recorded anything yet — this is the place to start.' });
  if (data.transactions.length > 0 && !data.budgets.some((b) => b.month === current)) candidates.push({ lessonId: 'realistic-budget', reason: 'You haven’t set a budget for this month.' });
  if (goals.length === 0) candidates.push({ lessonId: 'emergency-fund', reason: 'You don’t have a savings goal yet.' });
  if (subs > 0) candidates.push({ lessonId: 'subscriptions', reason: `You have ${plural(subs, 'subscription')} recorded.` });
  if (data.accounts.some((a) => a.type === 'credit' && !a.archived)) candidates.push({ lessonId: 'credit-card-payments', reason: 'You track a credit card account.' });
  const undated = goals.filter((g) => !g.targetDate).length;
  if (undated > 0) candidates.push({ lessonId: 'achievable-goals', reason: `${plural(undated, 'goal')} ${undated === 1 ? 'has' : 'have'} no target date.` });
  if (completeMonthsWithData(data, 2).length === 2) candidates.push({ lessonId: 'spending-patterns', reason: 'You have at least two complete months of records to compare.' });
  return candidates.filter((c) => !completed.has(c.lessonId)).slice(0, 2);
}
