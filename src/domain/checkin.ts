/**
 * Weekly check-in. Summarizes one week against the previous week and against each budget's
 * weekly share (monthly limit ÷ days in that month × days of the week falling in that month).
 * The review stays short: at most two highlights and exactly one suggested action.
 */
import { proratedBudgetForDays } from './budgets';
import { addDays, daysBetween, monthKeyOf, weekRange, type DateRange } from './dates';
import { netSavedInRange } from './goals';
import { transactionsLink } from './links';
import { monthlyEquivalentMinor, upcomingOccurrences, type Occurrence } from './recurring';
import { computeTotals, countsInReports, rankCategories, UNCATEGORIZED, type CategoryKey } from './summary';
import type { Budget, Goal, GoalEntry, ID, ISODate, RecurringBill, Transaction } from './types';

export interface WeeklyReviewInput {
  weekStart: ISODate;
  today: ISODate;
  transactions: readonly Transaction[];
  budgets: readonly Budget[];
  recurring: readonly RecurringBill[];
  goals: readonly Goal[];
  goalEntries: readonly GoalEntry[];
  fmt: (minor: number) => string;
  categoryName: (key: CategoryKey) => string;
  formatDate: (date: ISODate) => string;
}

export interface WeeklyBudgetLine {
  categoryId: ID;
  spentMinor: number;
  weeklyShareMinor: number;
  /** Positive = under the weekly share, negative = over. */
  differenceMinor: number;
}

export interface WeeklyHighlight {
  tone: 'positive' | 'neutral' | 'attention';
  text: string;
}

export interface WeeklyReview {
  /** The full week. */
  range: DateRange;
  /** The days actually compared: the whole week, or the days so far when in progress. */
  comparedRange: DateRange;
  previousRange: DateRange;
  inProgress: boolean;
  spentMinor: number;
  previousSpentMinor: number;
  incomeMinor: number;
  transactionCount: number;
  uncategorizedCount: number;
  byCategory: Array<{ key: CategoryKey; amountMinor: number; previousMinor: number }>;
  significantChanges: Array<{ key: CategoryKey; currentMinor: number; previousMinor: number; diffMinor: number }>;
  budgetLines: WeeklyBudgetLine[];
  budgetSentence: string | null;
  savedMinor: number;
  upcomingBills: Occurrence[];
  highlights: WeeklyHighlight[];
  suggestedAction: { text: string; link: { label: string; to: string } };
}

function daysOf(range: DateRange): ISODate[] {
  const days: ISODate[] = [];
  for (let d = range.start; d <= range.end; d = addDays(d, 1)) days.push(d);
  return days;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function buildWeeklyReview(input: WeeklyReviewInput): WeeklyReview {
  const { fmt, categoryName } = input;
  const range = weekRange(input.weekStart);
  const inProgress = range.end >= input.today;
  // A week in progress is compared day-for-day: the days so far against the same days last week.
  const comparedRange = inProgress ? { start: range.start, end: input.today < range.start ? range.start : input.today } : range;
  const comparedDays = daysBetween(comparedRange.start, comparedRange.end) + 1;
  const previousStart = addDays(input.weekStart, -7);
  const previousRange = { start: previousStart, end: addDays(previousStart, comparedDays - 1) };
  const current = computeTotals(input.transactions, comparedRange);
  const previous = computeTotals(input.transactions, previousRange);

  const byCategory = rankCategories(current.spendingByCategory).map((entry) => ({
    key: entry.key,
    amountMinor: entry.amountMinor,
    previousMinor: previous.spendingByCategory.get(entry.key) ?? 0,
  }));

  const allKeys = new Set<CategoryKey>([...current.spendingByCategory.keys(), ...previous.spendingByCategory.keys()]);
  const significantChanges = [...allKeys]
    .map((key) => {
      const currentMinor = current.spendingByCategory.get(key) ?? 0;
      const previousMinor = previous.spendingByCategory.get(key) ?? 0;
      return { key, currentMinor, previousMinor, diffMinor: currentMinor - previousMinor };
    })
    .filter((c) => c.key !== UNCATEGORIZED && Math.abs(c.diffMinor) >= Math.max(1500, Math.round(c.previousMinor * 0.3)))
    .sort((a, b) => Math.abs(b.diffMinor) - Math.abs(a.diffMinor))
    .slice(0, 3);

  // Weekly budget share per budgeted category, for the days compared (a week may span two
  // months). Recurring bills are left out on both sides: rent paid on the 1st isn't "weekly"
  // spending, so it would make every week look either wildly over or under.
  const days = daysOf(comparedRange);
  const months = new Set(days.map(monthKeyOf));
  const billsMonthly = new Map<ID, number>();
  for (const bill of input.recurring) {
    if (bill.status !== 'active' || !bill.categoryId) continue;
    billsMonthly.set(bill.categoryId, (billsMonthly.get(bill.categoryId) ?? 0) + monthlyEquivalentMinor(bill));
  }
  const flexibleSpent = new Map<ID, number>();
  for (const t of input.transactions) {
    if ((t.type !== 'expense' && t.type !== 'refund') || t.excluded || t.recurringId || !t.categoryId || t.date < comparedRange.start || t.date > comparedRange.end) continue;
    const signed = t.type === 'refund' ? -t.amountMinor : t.amountMinor;
    flexibleSpent.set(t.categoryId, (flexibleSpent.get(t.categoryId) ?? 0) + signed);
  }
  const budgetCategories = new Set(input.budgets.filter((b) => months.has(b.month)).map((b) => b.categoryId));
  const budgetLines: WeeklyBudgetLine[] = [...budgetCategories]
    .map((categoryId) => {
      const committed = billsMonthly.get(categoryId) ?? 0;
      const limitFor = (month: string) => {
        const limit = input.budgets.find((b) => b.month === month && b.categoryId === categoryId)?.limitMinor ?? 0;
        const flexible = limit - committed;
        // Categories that are almost entirely fixed bills have no meaningful weekly share.
        return flexible > limit * 0.1 ? flexible : 0;
      };
      const weeklyShareMinor = proratedBudgetForDays(limitFor, days);
      const spentMinor = flexibleSpent.get(categoryId) ?? 0;
      return { categoryId, spentMinor, weeklyShareMinor, differenceMinor: weeklyShareMinor - spentMinor };
    })
    .filter((line) => line.weeklyShareMinor > 0)
    .sort((a, b) => a.differenceMinor - b.differenceMinor);

  // "Below budget" only means something for a category where money was actually spent.
  const under = [...budgetLines].filter((l) => l.spentMinor > 0 && l.differenceMinor >= 500).sort((a, b) => b.differenceMinor - a.differenceMinor)[0];
  const over = budgetLines.filter((l) => l.differenceMinor <= -500)[0];
  let budgetSentence: string | null = null;
  const underText = under ? `${categoryName(under.categoryId)} spending was ${fmt(under.differenceMinor)} below its weekly budget share` : null;
  const overText = over ? `${categoryName(over.categoryId)} spending was ${fmt(-over.differenceMinor)} higher than planned` : null;
  if (underText && overText) budgetSentence = `Your ${lowerFirst(underText)}, while ${lowerFirst(overText)}.`;
  else if (underText) budgetSentence = `Your ${lowerFirst(underText)}.`;
  else if (overText) budgetSentence = `Your ${lowerFirst(overText)}.`;
  else if (budgetLines.length > 0) budgetSentence = 'Every budgeted category stayed close to its weekly share.';

  const savedMinor = netSavedInRange(input.goalEntries, comparedRange);
  const upcomingFrom = input.today;
  const upcomingBills = upcomingOccurrences(input.recurring, upcomingFrom, addDays(upcomingFrom, 7)).slice(0, 5);
  const weekTransactions = input.transactions.filter((t) => t.date >= comparedRange.start && t.date <= comparedRange.end && countsInReports(t));
  const uncategorizedCount = weekTransactions.filter((t) => t.categoryId === null).length;

  // Highlights: only things that are genuinely notable.
  const highlights: WeeklyHighlight[] = [];
  const biggestChange = significantChanges[0];
  if (biggestChange) {
    const name = categoryName(biggestChange.key);
    highlights.push(
      biggestChange.diffMinor > 0
        ? {
            tone: 'attention',
            text: `${name} was ${fmt(biggestChange.diffMinor)} higher than ${inProgress ? 'the same days last week' : 'the week before'} (${fmt(biggestChange.currentMinor)} vs ${fmt(biggestChange.previousMinor)}). Worth a look if it wasn’t planned.`,
          }
        : {
            tone: 'positive',
            text: `${name} was ${fmt(-biggestChange.diffMinor)} lower than ${inProgress ? 'the same days last week' : 'the week before'} (${fmt(biggestChange.currentMinor)} vs ${fmt(biggestChange.previousMinor)}).`,
          },
    );
  }
  if (savedMinor > 0) {
    highlights.push({ tone: 'positive', text: `You put ${fmt(savedMinor)} toward your savings goals this week.` });
  } else if (over && highlights.length < 2 && biggestChange?.key !== over.categoryId) {
    highlights.push({
      tone: 'attention',
      text: `${categoryName(over.categoryId)} went ${fmt(-over.differenceMinor)} past its weekly share. One week over isn’t a problem on its own; a pattern might be.`,
    });
  }

  const range7 = { from: comparedRange.start, to: comparedRange.end };
  const dueSoon = upcomingBills.find((b) => b.daysUntil <= 3);
  const activeGoals = input.goals.filter((g) => !g.archived);
  const topCategory = byCategory[0];
  let suggestedAction: WeeklyReview['suggestedAction'];
  if (uncategorizedCount > 0) {
    suggestedAction = {
      text: `Categorize ${uncategorizedCount === 1 ? 'the 1 transaction' : `the ${uncategorizedCount} transactions`} from this week that ${uncategorizedCount === 1 ? 'has' : 'have'} no category, so next week’s comparison is accurate.`,
      link: { label: 'Categorize now', to: transactionsLink({ ...range7, category: 'uncategorized' }) },
    };
  } else if (weekTransactions.length === 0 && input.transactions.length > 0) {
    suggestedAction = {
      text: `Nothing is recorded for ${inProgress ? 'this week yet' : 'this week'}. If you spent or received money, add it or import your bank’s CSV so the review reflects what really happened.`,
      link: { label: 'Import a CSV', to: '/import' },
    };
  } else if (over && over.differenceMinor <= -1000) {
    const name = categoryName(over.categoryId);
    suggestedAction = {
      text: `Look through this week’s ${name} purchases and decide whether next week needs a lighter touch — or whether the budget should change.`,
      link: { label: `View ${name}`, to: transactionsLink({ ...range7, category: over.categoryId }) },
    };
  } else if (dueSoon) {
    const bill = input.recurring.find((b) => b.id === dueSoon.billId);
    suggestedAction = {
      text: `${bill?.name ?? 'A bill'} (${fmt(dueSoon.amountMinor)}) is ${dueSoon.overdue ? 'overdue' : `due ${input.formatDate(dueSoon.dueDate)}`}. Make sure the money is set aside, and mark it paid once it goes out.`,
      link: { label: 'Open bills', to: '/recurring' },
    };
  } else if (budgetLines.length === 0 && topCategory) {
    suggestedAction = {
      text: `Set a monthly budget for ${categoryName(topCategory.key)}, your largest category this week.`,
      link: { label: 'Create a budget', to: '/budgets' },
    };
  } else if (activeGoals.length > 0 && savedMinor <= 0) {
    suggestedAction = {
      text: 'Record a savings contribution — even a small one keeps the habit going.',
      link: { label: 'Open goals', to: '/goals' },
    };
  } else {
    suggestedAction = {
      text: 'Compare this month with last month to see which categories are moving.',
      link: { label: 'Open insights', to: '/insights' },
    };
  }

  return {
    range,
    comparedRange,
    previousRange,
    inProgress,
    spentMinor: current.spendingMinor,
    previousSpentMinor: previous.spendingMinor,
    incomeMinor: current.incomeMinor,
    transactionCount: weekTransactions.length,
    uncategorizedCount,
    byCategory,
    significantChanges,
    budgetLines,
    budgetSentence,
    savedMinor,
    upcomingBills,
    highlights: highlights.slice(0, 2),
    suggestedAction,
  };
}
