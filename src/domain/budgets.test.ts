import { describe, expect, it } from 'vitest';
import { fmtCAD, makeBudget, makeTx } from '../test/factories';
import { budgetStatus, computeBudgetReport, describeBudgetLine, planBudgetCopy, proratedBudgetForDays, suggestBudget } from './budgets';

const options = { warningThreshold: 80, today: '2026-10-15', pacingAlerts: true };

describe('computeBudgetReport', () => {
  const budgets = [makeBudget('2026-10', 'cat-dining', 20000), makeBudget('2026-10', 'cat-groceries', 40000), makeBudget('2026-09', 'cat-dining', 99999)];
  const tx = [
    makeTx({ type: 'expense', amountMinor: 14500, date: '2026-10-04', categoryId: 'cat-dining' }),
    makeTx({ type: 'expense', amountMinor: 10000, date: '2026-10-06', categoryId: 'cat-groceries' }),
    makeTx({ type: 'expense', amountMinor: 6000, date: '2026-10-07', categoryId: 'cat-shopping' }),
    makeTx({ type: 'expense', amountMinor: 3000, date: '2026-10-07', categoryId: null }),
    makeTx({ type: 'transfer', amountMinor: 50000, date: '2026-10-08', accountId: 'a', toAccountId: 'b' }),
    makeTx({ type: 'expense', amountMinor: 70000, date: '2026-10-09', categoryId: 'cat-dining', excluded: true }),
  ];
  const report = computeBudgetReport('2026-10', budgets, tx, options);

  it('reports the example from the spec: $200 budget, $145 spent', () => {
    const dining = report.lines.find((l) => l.categoryId === 'cat-dining')!;
    expect(dining.limitMinor).toBe(20000);
    expect(dining.spentMinor).toBe(14500);
    expect(dining.remainingMinor).toBe(5500);
    expect(dining.usedPercent).toBe(72.5);
  });

  it('uses only the selected month’s budgets', () => {
    expect(report.lines).toHaveLength(2);
    expect(report.totalLimitMinor).toBe(60000);
  });

  it('computes utilization from budgeted categories only', () => {
    expect(report.totalBudgetedSpentMinor).toBe(24500);
    expect(report.totalRemainingMinor).toBe(35500);
    expect(report.utilizationPercent).toBe(40.8);
  });

  it('reports unbudgeted spending separately (including uncategorized)', () => {
    expect(report.unbudgetedSpentMinor).toBe(9000);
    expect(report.unbudgetedByCategory.map((e) => e.key)).toEqual(['cat-shopping', 'uncategorized']);
    expect(report.totalSpentMinor).toBe(33500);
  });

  it('flags spending running ahead of the calendar', () => {
    // Day 15 of 31: ~48% of the month gone, 72.5% of dining used.
    const dining = report.lines.find((l) => l.categoryId === 'cat-dining')!;
    expect(dining.aheadOfPace).toBe(true);
    const message = describeBudgetLine(dining, report, fmtCAD);
    expect(message.tone).toBe('attention');
    expect(message.text).toContain('73% used with 48% of the month gone');
  });

  it('updates immediately when a transaction moves category', () => {
    const moved = tx.map((t) => (t.categoryId === 'cat-groceries' ? { ...t, categoryId: 'cat-dining' } : t));
    const updated = computeBudgetReport('2026-10', budgets, moved, options);
    expect(updated.lines.find((l) => l.categoryId === 'cat-dining')!.spentMinor).toBe(24500);
    expect(updated.lines.find((l) => l.categoryId === 'cat-dining')!.status).toBe('over');
    expect(updated.lines.find((l) => l.categoryId === 'cat-groceries')!.spentMinor).toBe(0);
  });

  it('treats recorded bill payments as committed, not as spending pace', () => {
    // A $45 gym membership paid on the 5th is 56% of an $80 budget, but says nothing about pace.
    const health = [makeBudget('2026-10', 'cat-health', 8000)];
    const gym = makeTx({ type: 'expense', amountMinor: 4500, date: '2026-10-05', categoryId: 'cat-health', recurringId: 'gym', recurringDueDate: '2026-10-05' });
    const line = computeBudgetReport('2026-10', health, [gym], options).lines[0]!;
    expect(line.committedMinor).toBe(4500);
    expect(line.aheadOfPace).toBe(false);
    expect(line.expectedByNowMinor).toBe(4500 + Math.round(3500 * (15 / 31)));
    expect(line.projectedMinor).toBe(4500);

    // Flexible spending on top of the bill is still paced: $30 of a $35 flexible allowance by day 15.
    const pharmacy = makeTx({ type: 'expense', amountMinor: 3000, date: '2026-10-09', categoryId: 'cat-health' });
    const withFlexible = computeBudgetReport('2026-10', health, [gym, pharmacy], options).lines[0]!;
    expect(withFlexible.status).toBe('warning');
    expect(withFlexible.aheadOfPace).toBe(true);
    expect(withFlexible.projectedMinor).toBe(4500 + Math.round(3000 / (15 / 31)));
  });

  it('does not show pace warnings for completed months', () => {
    const past = computeBudgetReport('2026-10', budgets, tx, { ...options, today: '2026-11-03' });
    expect(past.lines.every((l) => !l.aheadOfPace)).toBe(true);
    expect(past.daysRemaining).toBe(0);
  });
});

describe('budgetStatus', () => {
  it('classifies thresholds', () => {
    expect(budgetStatus(7900, 10000, 80)).toBe('on-track');
    expect(budgetStatus(8000, 10000, 80)).toBe('warning');
    expect(budgetStatus(10000, 10000, 80)).toBe('at-limit');
    expect(budgetStatus(10001, 10000, 80)).toBe('over');
  });
  it('describes overspending without judgement', () => {
    const report = computeBudgetReport('2026-10', [makeBudget('2026-10', 'c', 10000)], [makeTx({ type: 'expense', amountMinor: 12500, date: '2026-10-01', categoryId: 'c' })], options);
    expect(describeBudgetLine(report.lines[0]!, report, fmtCAD).text).toBe(
      '$25.00 over the limit. If this was planned, consider moving budget from a category with room left.',
    );
  });
});

describe('budget helpers', () => {
  it('suggests a limit from recent months', () => {
    expect(suggestBudget([0, 18000, 21000, 24000])).toBe(21000);
    expect(suggestBudget([0, 0])).toBeNull();
    expect(suggestBudget([12345])).toBe(12500);
  });

  it('prorates weekly shares across a month boundary using each month’s length', () => {
    // Oct 29–Nov 4: 3 days of October ($310/31 = $10/day) + 4 days of November ($300/30 = $10/day).
    const limit = (m: string) => (m === '2026-10' ? 31000 : m === '2026-11' ? 30000 : 0);
    const days = ['2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'];
    expect(proratedBudgetForDays(limit, days)).toBe(7000);
  });

  it('copies budgets without overwriting existing ones', () => {
    const source = [makeBudget('2026-10', 'a', 100), makeBudget('2026-10', 'b', 200)];
    const target = [makeBudget('2026-11', 'b', 999)];
    expect(planBudgetCopy(source, target)).toEqual([{ categoryId: 'a', limitMinor: 100 }]);
  });
});
