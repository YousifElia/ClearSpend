import { describe, expect, it } from 'vitest';
import { LESSONS } from '../content/lessons';
import { fmtCAD, makeBill, makeBudget, makeEntry, makeGoal, makeTx } from '../test/factories';
import { lessonFacts, suggestLessons, type LearningData } from './learning';
import { groupByMonth } from './summary';
import type { Account, Transaction } from './types';

const names: Record<string, string> = { 'cat-housing': 'Housing', 'cat-groceries': 'Groceries', 'cat-dining': 'Dining Out', 'cat-debt': 'Debt Payments', 'cat-employment': 'Employment' };

function data(transactions: Transaction[], extra: Partial<LearningData> = {}): LearningData {
  return {
    today: '2026-10-15',
    transactions,
    byMonth: groupByMonth(transactions),
    budgets: [],
    recurring: [],
    goals: [],
    goalEntries: [],
    accounts: [],
    locale: 'en-CA',
    fmt: fmtCAD,
    formatDate: (d) => d,
    categoryName: (k) => names[k] ?? k,
    ...extra,
  };
}

const spend = (date: string, amountMinor: number, categoryId: string) => makeTx({ type: 'expense', amountMinor, date, categoryId });

describe('lesson facts from the person’s records', () => {
  it('says what history is missing instead of guessing', () => {
    expect(lessonFacts('income-and-expenses', data([spend('2026-10-02', 1000, 'cat-dining')]))?.pending).toContain('Once a full month');
    expect(lessonFacts('realistic-budget', data([]))?.pending).toContain('Once a full month');
    const fiveMonths = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].map((m) => spend(`${m}-03`, 1000, 'cat-dining'));
    expect(lessonFacts('lifestyle-inflation', data(fiveMonths))?.pending).toBe('This comparison needs six complete months of records; you have 5 so far.');
    expect(lessonFacts('not-a-lesson', data([]))).toBeNull();
  });

  it('prefers the person’s own emergency fund over a sample one', () => {
    const sample = makeGoal({ id: 's', name: 'Emergency fund', targetMinor: 600000, isDemo: true });
    const mine = makeGoal({ id: 'm', name: 'Emergency fund', targetMinor: 300000 });
    const facts = lessonFacts('emergency-fund', data([spend('2026-09-01', 145000, 'cat-housing')], { goals: [sample, mine], goalEntries: [makeEntry('m', '2026-10-01', 50000)] }))!.facts!;
    expect(facts[1]).toBe('Your “Emergency fund” goal has $500.00 saved of $3,000.00.');
  });

  it('describes the last complete month for income and expenses, transfers excluded', () => {
    const tx = [
      makeTx({ type: 'income', amountMinor: 300000, date: '2026-09-01', categoryId: 'cat-employment' }),
      spend('2026-09-03', 120000, 'cat-housing'),
      makeTx({ type: 'transfer', amountMinor: 50000, date: '2026-09-05', accountId: 'a', toAccountId: 'b' }),
    ];
    expect(lessonFacts('income-and-expenses', data(tx))?.facts).toEqual([
      'In September 2026 you recorded $3,000.00 of income and $1,200.00 of spending, so your net cash flow was $1,800.00.',
      '$500.00 moved between your own accounts that month and was correctly left out of both figures.',
    ]);
  });

  it('bases budget suggestions on real averages and shows whether a budget exists', () => {
    const tx = [spend('2026-08-03', 40000, 'cat-groceries'), spend('2026-09-03', 50000, 'cat-groceries'), spend('2026-09-04', 9000, 'cat-dining')];
    const facts = lessonFacts('realistic-budget', data(tx, { budgets: [makeBudget('2026-10', 'cat-groceries', 45000)] }))!.facts!;
    expect(facts[0]).toBe('Groceries: about $450.00 a month on average over the last 2 complete months; your budget this month is $450.00.');
    expect(facts[1]).toBe('Dining Out: about $45.00 a month on average over the last 2 complete months; no budget set this month.');
  });

  it('states its assumption about which categories are essentials', () => {
    const tx = [spend('2026-09-01', 145000, 'cat-housing'), spend('2026-09-04', 50000, 'cat-groceries'), spend('2026-09-05', 30000, 'cat-dining')];
    const facts = lessonFacts('emergency-fund', data(tx))!.facts!;
    expect(facts[0]).toContain('If you count Housing, Groceries');
    expect(facts[0]).toContain('averaged $1,950.00 a month over September 2026');
    expect(facts[0]).toContain('three months about $5,850.00');
  });

  it('reports subscriptions, debt and goals factually', () => {
    const recurring = [makeBill({ nextDueDate: '2026-10-20', amountMinor: 1699, isSubscription: true, name: 'Streaming' })];
    expect(lessonFacts('subscriptions', data([], { recurring }))?.facts?.[0]).toBe('You’ve recorded 1 subscription totalling $16.99 a month — about $203.88 a year.');
    expect(lessonFacts('high-interest-debt', data([spend('2026-09-10', 20000, 'cat-debt')]))?.facts?.[0]).toContain('doesn’t know your interest rates');
    const goal = makeGoal({ id: 'g', name: 'Laptop', targetMinor: 120000, targetDate: '2027-04-15' });
    expect(lessonFacts('achievable-goals', data([], { goals: [goal], goalEntries: [makeEntry('g', '2026-10-01', 60000)] }))?.facts?.[0]).toBe(
      'Laptop: $600.00 to go — about $100.00 a month to finish by 2027-04-15.',
    );
  });

  it('describes card balances as tracked, not the issuer’s figure', () => {
    const card: Account = { id: 'card', name: 'Visa', type: 'credit', openingBalanceMinor: -20000, archived: false, isDemo: false, createdAt: '', updatedAt: '' };
    const facts = lessonFacts('credit-card-payments', data([makeTx({ type: 'transfer', amountMinor: 5000, date: '2026-10-01', accountId: 'x', toAccountId: 'card' })], { accounts: [card] }))!.facts!;
    expect(facts[0]).toBe('Visa: tracked amount owed $150.00 (from your records, not the card issuer); $50.00 recorded as payments to it in the last 90 days.');
  });

  it('only produces facts for lessons that exist', () => {
    const tx = [spend('2026-08-03', 1000, 'cat-dining'), spend('2026-09-03', 3000, 'cat-dining')];
    for (const lesson of LESSONS) expect(() => lessonFacts(lesson.id, data(tx))).not.toThrow();
  });
});

describe('lesson suggestions', () => {
  it('gives at most two suggestions, each with a factual reason, skipping completed lessons', () => {
    const tx = [spend('2026-10-02', 1000, 'cat-dining')];
    const suggestions = suggestLessons(data(tx, { recurring: [makeBill({ nextDueDate: '2026-10-20', isSubscription: true })] }), new Set(['realistic-budget']));
    expect(suggestions).toEqual([
      { lessonId: 'emergency-fund', reason: 'You don’t have a savings goal yet.' },
      { lessonId: 'subscriptions', reason: 'You have 1 subscription recorded.' },
    ]);
    expect(suggestions.every((s) => LESSONS.some((l) => l.id === s.lessonId))).toBe(true);
  });
});
