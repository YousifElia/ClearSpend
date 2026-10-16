import { describe, expect, it } from 'vitest';
import { fmtCAD, makeBill, makeBudget, makeTx } from '../test/factories';
import { buildWeeklyReview } from './checkin';
import { CHALLENGES, canComplete, challengeStatuses } from './challenges';

const names: Record<string, string> = { 'cat-groceries': 'Groceries', 'cat-entertainment': 'Entertainment', uncategorized: 'Uncategorized' };
const spend = (date: string, amountMinor: number, categoryId: string | null) => makeTx({ type: 'expense', amountMinor, date, categoryId });

describe('buildWeeklyReview', () => {
  // October 2026 has 31 days: $310 groceries → $70/week, $155 entertainment → $35/week.
  const budgets = [makeBudget('2026-10', 'cat-groceries', 31000), makeBudget('2026-10', 'cat-entertainment', 15500)];
  const transactions = [
    spend('2026-10-06', 6000, 'cat-groceries'), // previous week
    spend('2026-10-13', 4600, 'cat-groceries'),
    spend('2026-10-14', 7000, 'cat-entertainment'),
    makeTx({ type: 'transfer', amountMinor: 50000, date: '2026-10-15', accountId: 'a', toAccountId: 'b' }),
  ];

  const review = buildWeeklyReview({
    weekStart: '2026-10-12',
    today: '2026-10-19',
    transactions,
    budgets,
    recurring: [makeBill({ id: 'rent', name: 'Rent', nextDueDate: '2026-10-21', amountMinor: 145000 })],
    goals: [],
    goalEntries: [],
    fmt: fmtCAD,
    categoryName: (k) => names[k] ?? k,
    formatDate: (d) => d,
  });

  it('totals spending for the week and the previous week, excluding transfers', () => {
    expect(review.range).toEqual({ start: '2026-10-12', end: '2026-10-18' });
    expect(review.spentMinor).toBe(11600);
    expect(review.previousSpentMinor).toBe(6000);
    expect(review.inProgress).toBe(false);
  });

  it('compares against each budget’s prorated weekly share', () => {
    expect(review.budgetSentence).toBe('Your groceries spending was $24.00 below its weekly budget share, while entertainment spending was $35.00 higher than planned.');
  });

  it('keeps highlights short and gives exactly one next step', () => {
    expect(review.highlights.length).toBeLessThanOrEqual(2);
    expect(review.suggestedAction.text).toContain('Entertainment');
    expect(review.upcomingBills.map((b) => b.billId)).toEqual(['rent']);
  });
});

describe('challenges', () => {
  it('verifies automatic challenges from data and lets self-reported ones be completed', () => {
    const ctx = {
      today: '2026-10-14',
      weekStartsOn: 1 as const,
      transactions: [spend('2026-10-13', 1000, 'cat-groceries')],
      budgets: [makeBudget('2026-10', 'cat-groceries', 1000)],
      recurring: [],
      goals: [],
      goalEntries: [],
      checkIns: [],
    };
    const statuses = challengeStatuses([], ctx);
    const byId = Object.fromEntries(statuses.map((s) => [s.def.id, s]));
    expect(byId['categorize-week']!.check?.met).toBe(true);
    expect(byId['budget-key-category']!.check?.met).toBe(true);
    expect(byId['record-savings']!.check?.met).toBe(false);
    expect(canComplete(byId['compare-months']!)).toBe(true);
    expect(canComplete(byId['weekly-checkin']!)).toBe(false);
    expect(byId['categorize-week']!.periodKey).toBe('2026-10-12');
    expect(CHALLENGES.every((c) => !/spend less/i.test(c.title))).toBe(true);
  });
});

describe('weekly review fairness', () => {
  it('compares an in-progress week day-for-day and leaves recurring bills out of weekly shares', () => {
    const rent = makeBill({ id: 'rent', categoryId: 'cat-housing', nextDueDate: '2026-11-01', amountMinor: 145000 });
    const budgets = [makeBudget('2026-10', 'cat-housing', 145000), makeBudget('2026-10', 'cat-groceries', 31000)];
    const transactions = [
      spend('2026-10-05', 3000, 'cat-groceries'), // Monday last week
      spend('2026-10-08', 9000, 'cat-groceries'), // Thursday last week — after the compared days
      spend('2026-10-12', 2000, 'cat-groceries'), // Monday this week
      makeTx({ type: 'expense', amountMinor: 145000, date: '2026-10-01', categoryId: 'cat-housing', recurringId: 'rent', recurringDueDate: '2026-10-01' }),
    ];
    const review = buildWeeklyReview({
      weekStart: '2026-10-12',
      today: '2026-10-13',
      transactions,
      budgets,
      recurring: [rent],
      goals: [],
      goalEntries: [],
      fmt: fmtCAD,
      categoryName: (k) => names[k] ?? k,
      formatDate: (d) => d,
    });
    expect(review.inProgress).toBe(true);
    expect(review.comparedRange).toEqual({ start: '2026-10-12', end: '2026-10-13' });
    expect(review.previousRange).toEqual({ start: '2026-10-05', end: '2026-10-06' });
    expect(review.spentMinor).toBe(2000);
    expect(review.previousSpentMinor).toBe(3000);
    // Housing is entirely rent, so it has no weekly share; groceries gets 2 days of $10/day.
    expect(review.budgetLines.map((l) => [l.categoryId, l.weeklyShareMinor, l.spentMinor])).toEqual([['cat-groceries', 2000, 2000]]);
  });
});

describe('weekly review with nothing recorded', () => {
  it('suggests recording the week instead of drawing conclusions', () => {
    const review = buildWeeklyReview({
      weekStart: '2026-10-12', today: '2026-10-19', transactions: [spend('2026-09-01', 1000, 'cat-groceries')], budgets: [], recurring: [], goals: [], goalEntries: [],
      fmt: fmtCAD, categoryName: (k) => k, formatDate: (d) => d,
    });
    expect(review.spentMinor).toBe(0);
    expect(review.highlights).toEqual([]);
    expect(review.suggestedAction.text).toContain('Nothing is recorded for this week');
  });
});

describe('weekly budget sentence', () => {
  it('doesn’t praise a category for being under budget when nothing was spent in it', () => {
    const budgets = [makeBudget('2026-10', 'cat-groceries', 31000), makeBudget('2026-10', 'cat-entertainment', 31000)];
    const review = buildWeeklyReview({
      weekStart: '2026-10-12', today: '2026-10-19', transactions: [spend('2026-10-13', 9000, 'cat-groceries')], budgets, recurring: [], goals: [], goalEntries: [],
      fmt: fmtCAD, categoryName: (k) => names[k] ?? k, formatDate: (d) => d,
    });
    expect(review.budgetSentence).toBe('Your groceries spending was $20.00 higher than planned.');
  });
});
