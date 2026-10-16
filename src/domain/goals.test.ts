import { describe, expect, it } from 'vitest';
import { fmtCAD, makeEntry, makeGoal } from '../test/factories';
import { goalProgress, projectGoal, savedAmount, validateGoalEntry } from './goals';

describe('goal progress', () => {
  it('sums contributions minus withdrawals', () => {
    const goal = makeGoal({ id: 'g', targetMinor: 100000 });
    const entries = [makeEntry('g', '2026-07-01', 30000), makeEntry('g', '2026-08-01', 20000), makeEntry('g', '2026-08-15', 5000, 'withdrawal')];
    expect(savedAmount(entries)).toBe(45000);
    const progress = goalProgress(goal, entries, '2026-10-12');
    expect(progress.remainingMinor).toBe(55000);
    expect(progress.percent).toBe(45);
    expect(progress.status).toBe('no-date');
  });

  it('computes the amount needed per month to hit a target date', () => {
    const goal = makeGoal({ id: 'g', targetMinor: 120000, targetDate: '2027-04-12' });
    const progress = goalProgress(goal, [makeEntry('g', '2026-10-01', 60000)], '2026-10-12');
    expect(progress.monthsLeft).toBe(6);
    expect(progress.requiredPerMonthMinor).toBe(10000);
  });

  it('marks completed goals', () => {
    const goal = makeGoal({ id: 'g', targetMinor: 1000 });
    expect(goalProgress(goal, [makeEntry('g', '2026-10-01', 1500)], '2026-10-12').status).toBe('complete');
  });

  it('prevents withdrawing more than is saved', () => {
    expect(validateGoalEntry('withdrawal', 5001, 5000).ok).toBe(false);
    expect(validateGoalEntry('withdrawal', 5000, 5000).ok).toBe(true);
    expect(validateGoalEntry('contribution', 0, 0).ok).toBe(false);
  });
});

describe('projections', () => {
  it('needs enough history before projecting', () => {
    const goal = makeGoal({ id: 'g', targetMinor: 100000, targetDate: '2027-01-01' });
    expect(projectGoal(goal, [makeEntry('g', '2026-10-01', 10000)], '2026-10-12')).toBeNull();
  });

  it('projects from the 90-day average and states the assumption', () => {
    const goal = makeGoal({ id: 'g', targetMinor: 100000, targetDate: '2027-01-12' });
    const entries = [makeEntry('g', '2026-07-20', 10000), makeEntry('g', '2026-08-20', 10000), makeEntry('g', '2026-09-20', 10000)];
    const projection = projectGoal(goal, entries, '2026-10-12', fmtCAD)!;
    expect(projection.monthlyPaceMinor).toBe(10146); // 30000 over ~2.96 months
    expect(projection.projectedDate).toBe('2027-05-12');
    expect(projection.monthsLate).toBe(4);
    expect(projection.assumptions[0]).toContain('$101.46 a month');
    const progress = goalProgress(goal, entries, '2026-10-12', fmtCAD);
    expect(progress.status).toBe('behind');
  });
});

describe('months until a target date', () => {
  it('counts whole calendar months, not 30-day blocks', async () => {
    const { monthsUntil } = await import('./goals');
    expect(monthsUntil('2026-10-15', '2027-01-15')).toBe(3); // 92 days, but 3 calendar months
    expect(monthsUntil('2026-10-15', '2027-01-14')).toBe(2);
    expect(monthsUntil('2026-01-31', '2026-02-28')).toBe(1);
    expect(monthsUntil('2026-10-15', '2026-10-30')).toBe(1);
    expect(monthsUntil('2026-10-15', '2026-10-15')).toBe(0);
  });
});
