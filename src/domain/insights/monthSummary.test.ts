import { describe, expect, it } from 'vitest';
import { fmtCAD, makeBudget, makeEntry, makeGoal, makeTx } from '../../test/factories';
import { groupByMonth } from '../summary';
import type { Budget, Goal, GoalEntry, Transaction } from '../types';
import { buildMonthSummary } from './monthSummary';
import type { InsightContext } from './types';

const names: Record<string, string> = { 'cat-dining': 'Dining Out', 'cat-groceries': 'Groceries', 'cat-shopping': 'Shopping', uncategorized: 'Uncategorized' };
const spend = (date: string, amountMinor: number, categoryId: string | null = 'cat-dining') => makeTx({ type: 'expense', amountMinor, date, categoryId });

function ctx(transactions: Transaction[], o: Partial<{ month: string; today: string; budgets: Budget[]; goals: Goal[]; goalEntries: GoalEntry[] }> = {}): InsightContext {
  return {
    month: o.month ?? '2026-10',
    today: o.today ?? '2026-10-15',
    transactions,
    byMonth: groupByMonth(transactions),
    categories: [],
    budgets: o.budgets ?? [],
    recurring: [],
    goals: o.goals ?? [],
    goalEntries: o.goalEntries ?? [],
    settings: { budgetWarningThreshold: 80, pacingAlerts: true, locale: 'en-CA', dateFormat: 'iso' },
    fmt: fmtCAD,
    formatDate: (d) => d,
    categoryName: (k) => names[k] ?? k,
  };
}

const text = (s: ReturnType<typeof buildMonthSummary>, topic: string) => s.lines.filter((l) => l.topic === topic).map((l) => l.text);

describe('month summary', () => {
  it('never compares a future month and suggests planning instead', () => {
    const summary = buildMonthSummary(ctx([spend('2026-10-02', 5000)], { month: '2026-11' }));
    expect(summary.lines).toHaveLength(1);
    expect(summary.lines[0]!.text).toContain('hasn’t started yet');
    expect(summary.nextStep?.link.to).toBe('/budgets?month=2026-11');
  });

  it('says when there isn’t enough history instead of comparing', () => {
    const summary = buildMonthSummary(ctx([spend('2026-10-02', 5000), spend('2026-09-03', 9000)]));
    expect(text(summary, 'spending')[0]).toBe('You’ve spent $50.00 so far this month. September has too few records to compare with yet.');
    expect(text(summary, 'categories')[0]).toContain('Increases and decreases appear once September has records');
  });

  it('compares a month in progress with the same days of last month', () => {
    const tx = [
      spend('2026-09-02', 3000), spend('2026-09-05', 2000, 'cat-groceries'), spend('2026-09-10', 4000, 'cat-groceries'),
      spend('2026-09-25', 50000, 'cat-shopping'), // after the 15th: not part of the comparison
      spend('2026-10-03', 9000), spend('2026-10-06', 1000, 'cat-groceries'),
    ];
    const summary = buildMonthSummary(ctx(tx));
    expect(text(summary, 'spending')[0]).toBe('You’ve spent $100.00 so far this month — $10.00 more than the same days last month ($90.00).');
    expect(text(summary, 'categories')[0]).toBe('Compared with the same days last month, the biggest increase: Dining Out (+$60.00); the biggest decrease: Groceries (−$50.00).');
  });

  it('summarizes budgets and points the next step at the category that is over', () => {
    const tx = [spend('2026-10-03', 12400), spend('2026-10-04', 5000, 'cat-groceries')];
    const budgets = [makeBudget('2026-10', 'cat-dining', 10000), makeBudget('2026-10', 'cat-groceries', 40000)];
    const summary = buildMonthSummary(ctx(tx, { budgets }));
    expect(text(summary, 'budgets')[0]).toBe('35% of your $500.00 in budgets is used, with 48% of the month gone. 1 of 2 within their limit; 1 category over (Dining Out).');
    expect(summary.nextStep?.text).toContain('Dining Out is $24.00 over its budget');
  });

  it('puts categorizing first, because it makes every other figure accurate', () => {
    const summary = buildMonthSummary(ctx([spend('2026-10-03', 1200, null)], { budgets: [makeBudget('2026-10', 'cat-dining', 100)] }));
    expect(summary.nextStep?.text).toBe('Categorize the 1 transaction without a category, so your budgets and comparisons count every dollar.');
  });

  it('reports savings progress against the goal and labels the pace as an estimate', () => {
    const goal = makeGoal({ id: 'laptop', name: 'New laptop', targetMinor: 100000, targetDate: '2027-01-15' });
    const goalEntries = [makeEntry('laptop', '2026-07-20', 10000), makeEntry('laptop', '2026-08-20', 10000), makeEntry('laptop', '2026-09-20', 10000)];
    const summary = buildMonthSummary(ctx([spend('2026-10-03', 1000)], { goals: [goal], goalEntries, budgets: [makeBudget('2026-10', 'cat-dining', 50000)] }));
    const line = summary.lines.find((l) => l.topic === 'savings')!;
    expect(line.text).toBe('New laptop: $300.00 of $1,000.00 saved (30%). Finishing by 2027-01-15 needs about $233.34 a month. Your recent pace is about $101.46 a month (average of the last 90 days).');
    expect(line.basis).toBe('estimate');
    expect(line.tone).toBe('attention');
    expect(summary.nextStep?.text).toContain('To finish New laptop by 2027-01-15, you’d need about $233.34 a month');
  });

  it('says plainly when nothing needs attention', () => {
    const goal = makeGoal({ id: 'g', targetMinor: 100000 });
    const summary = buildMonthSummary(ctx([spend('2026-10-03', 1000)], { goals: [goal], goalEntries: [makeEntry('g', '2026-10-01', 5000)], budgets: [makeBudget('2026-10', 'cat-dining', 50000)] }));
    expect(summary.nextStep?.text).toBe('Nothing needs attention right now. A quick weekly check-in keeps it that way.');
  });
});

describe('month summary details', () => {
  it('names every over-budget category or says how many more there are', () => {
    const budgets = ['cat-dining', 'cat-groceries', 'cat-shopping', 'cat-a'].map((c) => makeBudget('2026-09', c, 1000));
    const tx = ['cat-dining', 'cat-groceries', 'cat-shopping', 'cat-a'].map((c) => spend('2026-09-03', 2000, c));
    const line = buildMonthSummary(ctx(tx, { month: '2026-09', budgets })).lines.find((l) => l.topic === 'budgets')!;
    expect(line.text).toContain('4 categories over (Dining Out, Groceries and 2 more)');
  });

  it('labels goal progress as today’s when looking at a past month, and mentions further goals', () => {
    const goals = ['a', 'b', 'c'].map((id, i) => makeGoal({ id, name: `Goal ${id}`, targetMinor: 10000, targetDate: `2027-0${i + 1}-01` }));
    const summary = buildMonthSummary(ctx([spend('2026-09-03', 1000)], { month: '2026-09', goals }));
    const savings = summary.lines.filter((l) => l.topic === 'savings').map((l) => l.text);
    expect(savings[0]).toMatch(/^Today, Goal a:/);
    expect(savings[2]).toBe('1 more goal in progress.');
  });
});
