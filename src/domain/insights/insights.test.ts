import { describe, expect, it } from 'vitest';
import { fmtCAD, makeBill, makeBudget, makeEntry, makeGoal, makeTx } from '../../test/factories';
import { groupByMonth } from '../summary';
import type { Budget, Goal, GoalEntry, RecurringBill, Transaction } from '../types';
import { dataCoverage, generateInsights } from './engine';
import { comparisonPeriods } from './compare';
import type { InsightContext } from './types';

const names: Record<string, string> = {
  'cat-dining': 'Dining Out',
  'cat-groceries': 'Groceries',
  'cat-transportation': 'Transportation',
  uncategorized: 'Uncategorized',
};

function context(
  transactions: Transaction[],
  overrides: Partial<{ month: string; today: string; budgets: Budget[]; recurring: RecurringBill[]; goals: Goal[]; goalEntries: GoalEntry[] }> = {},
): InsightContext {
  return {
    month: overrides.month ?? '2026-10',
    today: overrides.today ?? '2026-10-21',
    transactions,
    byMonth: groupByMonth(transactions),
    categories: [],
    budgets: overrides.budgets ?? [],
    recurring: overrides.recurring ?? [],
    goals: overrides.goals ?? [],
    goalEntries: overrides.goalEntries ?? [],
    settings: { budgetWarningThreshold: 80, pacingAlerts: true, locale: 'en-CA', dateFormat: 'iso' },
    fmt: fmtCAD,
    formatDate: (d) => d,
    categoryName: (k) => names[k] ?? k,
  };
}

const spend = (date: string, amountMinor: number, categoryId: string | null = 'cat-dining') => makeTx({ type: 'expense', amountMinor, date, categoryId });

describe('insight data sufficiency', () => {
  it('produces no comparisons or trends with only one month of data', () => {
    const tx = [spend('2026-10-02', 5000), spend('2026-10-05', 9000), spend('2026-10-09', 2000, 'cat-groceries')];
    const insights = generateInsights(context(tx));
    expect(insights.filter((i) => i.rule === 'category-change' || i.rule === 'consecutive-increase')).toEqual([]);
    expect(dataCoverage({ transactions: tx })).toMatchObject({ monthsWithData: 1, canCompare: false });
  });
});

describe('category change', () => {
  it('compares a month in progress against the same days of last month', () => {
    expect(comparisonPeriods('2026-10', '2026-10-21')).toMatchObject({
      current: { start: '2026-10-01', end: '2026-10-21' },
      previous: { start: '2026-09-01', end: '2026-09-21' },
      monthToDate: true,
    });
    const tx = [
      spend('2026-09-03', 4000),
      spend('2026-09-10', 3000),
      spend('2026-09-28', 30000), // after the 21st: must not count in the comparison
      spend('2026-10-03', 9000),
      spend('2026-10-15', 6500),
    ];
    const insight = generateInsights(context(tx)).find((i) => i.rule === 'category-change')!;
    expect(insight.title).toBe('You spent $85.00 more on Dining Out so far this month than at the same point last month.');
    expect(insight.tone).toBe('attention');
    expect(insight.link?.to).toContain('category=cat-dining');
    expect(insight.evidence.map((e) => e.value)).toEqual(['$155.00', '$70.00', '$85.00']);
  });

  it('compares whole months once a month is complete', () => {
    const tx = [spend('2026-08-03', 10000), spend('2026-08-20', 10000), spend('2026-08-25', 100), spend('2026-09-03', 5000)];
    const insight = generateInsights(context(tx, { month: '2026-09', today: '2026-10-21' })).find((i) => i.rule === 'category-change')!;
    expect(insight.title).toBe('You spent $151.00 less on Dining Out in September than in August.');
    expect(insight.tone).toBe('positive');
  });
});

describe('consecutive increases', () => {
  const base = (month: string, transport: number) => [
    spend(`${month}-05`, transport, 'cat-transportation'),
    spend(`${month}-06`, 1000, 'cat-groceries'),
    spend(`${month}-07`, 1000, 'cat-groceries'),
  ];

  it('reports three consecutive monthly increases when every month has data', () => {
    const tx = [...base('2026-06', 10000), ...base('2026-07', 12000), ...base('2026-08', 14000), ...base('2026-09', 16000)];
    const insight = generateInsights(context(tx)).find((i) => i.rule === 'consecutive-increase');
    expect(insight?.title).toBe('Transportation spending has increased for three consecutive months.');
    expect(insight?.evidence).toHaveLength(4);
  });

  it('stays silent when a month is missing or the trend breaks', () => {
    const missing = [...base('2026-07', 12000), ...base('2026-08', 14000), ...base('2026-09', 16000)];
    expect(generateInsights(context(missing)).some((i) => i.rule === 'consecutive-increase')).toBe(false);
    const broken = [...base('2026-06', 10000), ...base('2026-07', 15000), ...base('2026-08', 14000), ...base('2026-09', 16000)];
    expect(generateInsights(context(broken)).some((i) => i.rule === 'consecutive-increase')).toBe(false);
  });
});

describe('budget insights', () => {
  it('reports budget pacing with days remaining and separates the estimate', () => {
    const budgets = [makeBudget('2026-10', 'cat-groceries', 40000)];
    const tx = [spend('2026-10-03', 20000, 'cat-groceries'), spend('2026-10-12', 12000, 'cat-groceries')];
    const insight = generateInsights(context(tx, { budgets })).find((i) => i.rule === 'budget-pace')!;
    expect(insight.title).toBe('You’ve used 80% of your Groceries budget, with 10 days left in the month.');
    expect(insight.basis).toBe('mixed');
    expect(insight.why).toContain('an estimate, not a certainty');
  });

  it('recognizes staying within budget in a completed month', () => {
    const budgets = [makeBudget('2026-09', 'cat-groceries', 40000)];
    const insight = generateInsights(context([spend('2026-09-03', 30000, 'cat-groceries')], { month: '2026-09', budgets })).find(
      (i) => i.rule === 'within-budget',
    )!;
    expect(insight.title).toBe('You stayed within your Groceries budget in September.');
    expect(insight.tone).toBe('positive');
  });

  it('describes overspending without shaming', () => {
    const budgets = [makeBudget('2026-10', 'cat-dining', 10000)];
    const insight = generateInsights(context([spend('2026-10-03', 12400)], { budgets })).find((i) => i.rule === 'over-budget')!;
    expect(insight.title).toBe('Dining Out is $24.00 over budget for October 2026.');
    expect(insight.action).toContain('If it was worth it');
  });

  it('points budget insights at the transactions behind them, not only at the budget', () => {
    const budgets = [makeBudget('2026-10', 'cat-dining', 10000)];
    const insight = generateInsights(context([spend('2026-10-03', 12400)], { budgets })).find((i) => i.rule === 'over-budget')!;
    expect(insight.link?.to).toBe('/budgets?month=2026-10');
    expect(insight.records).toEqual({ label: 'View the Dining Out transactions', to: '/transactions?type=expense&category=cat-dining&from=2026-10-01&to=2026-10-31' });
  });
});

describe('subscriptions, savings and uncategorized', () => {
  it('totals only bills marked as subscriptions', () => {
    const recurring = [
      makeBill({ nextDueDate: '2026-10-25', amountMinor: 1699, isSubscription: true, name: 'Streaming' }),
      makeBill({ nextDueDate: '2026-10-25', amountMinor: 3101, isSubscription: true, name: 'Gym' }),
      makeBill({ nextDueDate: '2026-11-01', amountMinor: 150000, isSubscription: false, name: 'Rent' }),
      makeBill({ nextDueDate: '2026-11-01', amountMinor: 999, isSubscription: true, status: 'cancelled', name: 'Old app' }),
    ];
    const insight = generateInsights(context([], { recurring })).find((i) => i.rule === 'subscriptions')!;
    expect(insight.title).toBe('Your recorded recurring subscriptions total $48.00 per month.');
  });

  it('projects savings pace with stated assumptions', () => {
    const goal = makeGoal({ id: 'laptop', name: 'New laptop', targetMinor: 100000, targetDate: '2027-01-21' });
    const goalEntries = [makeEntry('laptop', '2026-07-30', 10000), makeEntry('laptop', '2026-08-30', 10000), makeEntry('laptop', '2026-09-30', 10000)];
    const insight = generateInsights(context([], { goals: [goal], goalEntries })).find((i) => i.rule === 'savings-pace')!;
    expect(insight.title).toMatch(/^At your current recorded savings pace, you may reach New laptop about \d+ months later than planned\.$/);
    expect(insight.basis).toBe('estimate');
    expect(insight.assumptions?.[0]).toContain('your average over the last 90 days');
  });

  it('flags uncategorized transactions with a link to fix them', () => {
    const insight = generateInsights(context([spend('2026-10-03', 1200, null), spend('2026-10-04', 800, null)])).find((i) => i.rule === 'uncategorized')!;
    expect(insight.title).toBe('2 transactions this month have no category.');
    expect(insight.link?.to).toContain('category=uncategorized');
  });

  it('does not judge a current month without recorded income', () => {
    expect(generateInsights(context([spend('2026-10-03', 1200)])).some((i) => i.rule === 'net-cash-flow')).toBe(false);
  });

  it('only reports net cash flow for completed months or the last days of the month', () => {
    const tx = [makeTx({ type: 'income', amountMinor: 185000, date: '2026-10-02' }), spend('2026-10-03', 250000, 'cat-groceries')];
    expect(generateInsights(context(tx, { today: '2026-10-12' })).some((i) => i.rule === 'net-cash-flow')).toBe(false);
    expect(generateInsights(context(tx, { today: '2026-10-29' })).find((i) => i.rule === 'net-cash-flow')?.title).toBe(
      'You spent $650.00 more than you earned so far this month.',
    );
    const september = [makeTx({ type: 'income', amountMinor: 300000, date: '2026-09-02' }), spend('2026-09-03', 100000, 'cat-groceries')];
    expect(generateInsights(context(september, { month: '2026-09' })).find((i) => i.rule === 'net-cash-flow')?.title).toBe(
      'You earned $2,000.00 more than you spent in September.',
    );
  });

  it('does not call a regular monthly purchase unusual, but flags a genuine one-off', () => {
    const history = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].flatMap((m) => [
      makeTx({ type: 'expense', amountMinor: 15600, date: `${m}-02`, categoryId: 'cat-transportation', description: 'PRESTO monthly pass' }),
      makeTx({ type: 'expense', amountMinor: 2500, date: `${m}-10`, categoryId: 'cat-transportation', description: 'Uber trip' }),
      makeTx({ type: 'expense', amountMinor: 2800, date: `${m}-20`, categoryId: 'cat-transportation', description: 'Uber trip' }),
    ]);
    const pass = makeTx({ type: 'expense', amountMinor: 15600, date: '2026-10-02', categoryId: 'cat-transportation', description: 'PRESTO monthly pass' });
    expect(generateInsights(context([...history, pass])).some((i) => i.rule === 'large-transaction')).toBe(false);
    const flight = makeTx({ type: 'expense', amountMinor: 42000, date: '2026-10-08', categoryId: 'cat-transportation', description: 'Flight to Halifax' });
    expect(generateInsights(context([...history, pass, flight])).find((i) => i.rule === 'large-transaction')?.evidence[2]?.value).toBe('Flight to Halifax');
  });

  it('tells one story per category when a budget insight already covers it', () => {
    const budgets = [makeBudget('2026-10', 'cat-dining', 10000)];
    const tx = [spend('2026-09-03', 4000), spend('2026-09-05', 1000), spend('2026-09-06', 1000), spend('2026-10-03', 12400)];
    const insights = generateInsights(context(tx, { budgets }));
    expect(insights.some((i) => i.rule === 'over-budget')).toBe(true);
    expect(insights.some((i) => i.rule === 'category-change' && i.id.includes('cat-dining'))).toBe(false);
  });
});

describe('future months', () => {
  it('never reports comparisons for a month that hasn’t happened yet', () => {
    const tx = [spend('2026-10-03', 9000), spend('2026-10-05', 9000), spend('2026-10-06', 9000)];
    const insights = generateInsights(context(tx, { month: '2026-11', today: '2026-10-21' }));
    expect(insights.filter((i) => i.rule === 'category-change')).toEqual([]);
  });
});
