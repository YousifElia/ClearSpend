/**
 * Guards against accidentally quadratic code: the main calculations must stay fast with a
 * long history (25,000 transactions ≈ 10+ years of daily spending).
 */
import { describe, expect, it } from 'vitest';
import { fmtCAD, makeBudget, makeTx } from '../test/factories';
import { computeBudgetReport } from './budgets';
import { buildWeeklyReview } from './checkin';
import { buildImportRows, guessMapping, parseCsv } from './csvImport';
import { addDays, monthKeyOf, shiftMonth } from './dates';
import { generateInsights } from './insights/engine';
import { groupByMonth, monthlySeries } from './summary';
import type { Transaction } from './types';

const CATEGORIES = ['cat-groceries', 'cat-dining', 'cat-transportation', 'cat-shopping', 'cat-entertainment'];

function history(count: number): Transaction[] {
  const result: Transaction[] = [];
  let date = '2016-01-01';
  for (let i = 0; i < count; i++) {
    if (i % 6 === 0) date = addDays(date, 1);
    result.push(makeTx({ type: i % 40 === 0 ? 'income' : 'expense', amountMinor: 500 + ((i * 37) % 9000), date, description: `Merchant ${i % 300}`, categoryId: CATEGORIES[i % 5]! }));
  }
  return result;
}

function time(fn: () => void): number {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

describe('performance with a long history', () => {
  const transactions = history(25_000);
  const byMonth = groupByMonth(transactions);
  const month = monthKeyOf(transactions[transactions.length - 1]!.date);
  const today = transactions[transactions.length - 1]!.date;

  it('computes dashboard figures, insights and the weekly review quickly', () => {
    const budgets = CATEGORIES.map((c) => makeBudget(month, c, 50000));
    const elapsed = time(() => {
      monthlySeries(byMonth, [5, 4, 3, 2, 1, 0].map((n) => shiftMonth(month, -n)));
      computeBudgetReport(month, budgets, byMonth.get(month) ?? [], { today, warningThreshold: 80, pacingAlerts: true });
      generateInsights({
        month, today, transactions, byMonth, categories: [], budgets, recurring: [], goals: [], goalEntries: [],
        settings: { budgetWarningThreshold: 80, pacingAlerts: true, locale: 'en-CA', dateFormat: 'iso' },
        fmt: fmtCAD, formatDate: (d) => d, categoryName: (k) => k,
      });
      buildWeeklyReview({ weekStart: addDays(today, -6), today, transactions, budgets, recurring: [], goals: [], goalEntries: [], fmt: fmtCAD, categoryName: (k) => k, formatDate: (d) => d });
    });
    expect(elapsed).toBeLessThan(1500);
  });

  it('previews a 5,000-row import against the full history quickly', () => {
    const lines = ['Date,Description,Amount', ...Array.from({ length: 5000 }, (_, i) => `2026-09-${String((i % 28) + 1).padStart(2, '0')},Store ${i % 50},-${(i % 90) + 1}.25`)];
    const parsed = parseCsv(lines.join('\n'));
    const elapsed = time(() => {
      buildImportRows(
        parsed.rows,
        { hasHeader: true, mapping: guessMapping(parsed.rows[0]!), dateFormat: 'ymd', convention: 'negative-is-expense', decimalSeparator: '.', categoryMap: {}, useHistoryForCategories: true },
        { existing: transactions, categories: [] },
      );
    });
    expect(elapsed).toBeLessThan(2000);
  });
});
