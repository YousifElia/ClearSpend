import { describe, expect, it } from 'vitest';
import { makeEntry, makeTx } from '../test/factories';
import { computeTrackedBalances, describeBalance } from './accounts';
import { netSavedInMonth } from './goals';
import { computeMonthTotals, groupByMonth, monthlySeries, UNCATEGORIZED } from './summary';
import type { Account } from './types';

const OCT = '2026-10';

describe('computeMonthTotals', () => {
  it('adds income and expenses separately and computes net cash flow', () => {
    const totals = computeMonthTotals(
      [
        makeTx({ type: 'income', amountMinor: 300000, date: '2026-10-01', categoryId: 'cat-employment' }),
        makeTx({ type: 'expense', amountMinor: 14500, date: '2026-10-05', categoryId: 'cat-dining' }),
        makeTx({ type: 'expense', amountMinor: 5500, date: '2026-10-09', categoryId: 'cat-dining' }),
        makeTx({ type: 'expense', amountMinor: 8000, date: '2026-10-09', categoryId: 'cat-groceries' }),
      ],
      OCT,
    );
    expect(totals.incomeMinor).toBe(300000);
    expect(totals.spendingMinor).toBe(28000);
    expect(totals.netMinor).toBe(272000);
    expect(totals.spendingByCategory.get('cat-dining')).toBe(20000);
    expect(totals.spendingByCategory.get('cat-groceries')).toBe(8000);
  });

  it('never counts transfers (including credit-card payments) as income or spending', () => {
    const totals = computeMonthTotals(
      [
        makeTx({ type: 'expense', amountMinor: 10000, date: '2026-10-03', accountId: 'visa', categoryId: 'cat-shopping' }),
        makeTx({ type: 'transfer', amountMinor: 10000, date: '2026-10-20', accountId: 'chequing', toAccountId: 'visa' }),
        makeTx({ type: 'transfer', amountMinor: 50000, date: '2026-10-21', accountId: 'chequing', toAccountId: 'savings' }),
      ],
      OCT,
    );
    expect(totals.spendingMinor).toBe(10000);
    expect(totals.incomeMinor).toBe(0);
    expect(totals.transfersMinor).toBe(60000);
  });

  it('ignores excluded transactions', () => {
    const totals = computeMonthTotals(
      [
        makeTx({ type: 'expense', amountMinor: 10000, date: '2026-10-03' }),
        makeTx({ type: 'expense', amountMinor: 99999, date: '2026-10-03', excluded: true }),
        makeTx({ type: 'income', amountMinor: 5000, date: '2026-10-04', excluded: true }),
      ],
      OCT,
    );
    expect(totals.spendingMinor).toBe(10000);
    expect(totals.incomeMinor).toBe(0);
  });

  it('respects month boundaries exactly (30 vs 31 days, February)', () => {
    const tx = [
      makeTx({ type: 'expense', amountMinor: 100, date: '2026-09-30' }),
      makeTx({ type: 'expense', amountMinor: 200, date: '2026-10-01' }),
      makeTx({ type: 'expense', amountMinor: 300, date: '2026-10-31' }),
      makeTx({ type: 'expense', amountMinor: 400, date: '2026-11-01' }),
      makeTx({ type: 'expense', amountMinor: 500, date: '2028-02-29' }),
      makeTx({ type: 'expense', amountMinor: 600, date: '2028-03-01' }),
    ];
    expect(computeMonthTotals(tx, '2026-09').spendingMinor).toBe(100);
    expect(computeMonthTotals(tx, '2026-10').spendingMinor).toBe(500);
    expect(computeMonthTotals(tx, '2026-11').spendingMinor).toBe(400);
    expect(computeMonthTotals(tx, '2028-02').spendingMinor).toBe(500);
  });

  it('groups missing categories as uncategorized', () => {
    const totals = computeMonthTotals([makeTx({ type: 'expense', amountMinor: 700, date: '2026-10-02', categoryId: null })], OCT);
    expect(totals.spendingByCategory.get(UNCATEGORIZED)).toBe(700);
  });

  it('reflects edits and deletions because totals are always recomputed from records', () => {
    const coffee = makeTx({ type: 'expense', amountMinor: 500, date: '2026-10-02', categoryId: 'cat-dining' });
    const lunch = makeTx({ type: 'expense', amountMinor: 1500, date: '2026-10-03', categoryId: 'cat-dining' });
    const before = computeMonthTotals([coffee, lunch], OCT);
    expect(before.spendingByCategory.get('cat-dining')).toBe(2000);

    // Edited to another category.
    const edited = { ...lunch, categoryId: 'cat-groceries' };
    const afterEdit = computeMonthTotals([coffee, edited], OCT);
    expect(afterEdit.spendingByCategory.get('cat-dining')).toBe(500);
    expect(afterEdit.spendingByCategory.get('cat-groceries')).toBe(1500);

    // Moved to a different month: the old month's history updates.
    const moved = { ...lunch, date: '2026-09-28' };
    expect(computeMonthTotals([coffee, moved], OCT).spendingMinor).toBe(500);
    expect(computeMonthTotals([coffee, moved], '2026-09').spendingMinor).toBe(1500);

    // Deleted after appearing in a historical summary.
    expect(computeMonthTotals([coffee], OCT).spendingMinor).toBe(500);
  });
});

describe('monthlySeries', () => {
  it('builds a trend with empty months as zero', () => {
    const tx = [
      makeTx({ type: 'expense', amountMinor: 1000, date: '2026-08-10' }),
      makeTx({ type: 'income', amountMinor: 5000, date: '2026-10-10' }),
    ];
    const series = monthlySeries(groupByMonth(tx), ['2026-08', '2026-09', '2026-10']);
    expect(series.map((p) => p.spendingMinor)).toEqual([1000, 0, 0]);
    expect(series.map((p) => p.netMinor)).toEqual([-1000, 0, 5000]);
  });
});

describe('savings contributions are not spending', () => {
  it('keeps goal entries out of spending, and linked transfers are excluded too', () => {
    const entry = makeEntry('goal-1', '2026-10-15', 25000);
    const linkedTransfer = makeTx({ type: 'transfer', amountMinor: 25000, date: '2026-10-15', accountId: 'chequing', toAccountId: 'savings', goalEntryId: entry.id });
    const totals = computeMonthTotals([linkedTransfer, makeTx({ type: 'expense', amountMinor: 4000, date: '2026-10-15' })], OCT);
    expect(totals.spendingMinor).toBe(4000);
    expect(netSavedInMonth([entry], OCT)).toBe(25000);
  });
});

describe('tracked balances', () => {
  const account = (id: string, type: Account['type'], openingBalanceMinor: number): Account => ({
    id, name: id, type, openingBalanceMinor, archived: false, isDemo: false, createdAt: '', updatedAt: '',
  });

  it('moves money between accounts without creating spending', () => {
    const accounts = [account('chequing', 'checking', 100000), account('visa', 'credit', 0)];
    const balances = computeTrackedBalances(accounts, [
      makeTx({ type: 'expense', amountMinor: 20000, date: '2026-10-02', accountId: 'visa' }),
      makeTx({ type: 'transfer', amountMinor: 20000, date: '2026-10-20', accountId: 'chequing', toAccountId: 'visa' }),
      makeTx({ type: 'income', amountMinor: 50000, date: '2026-10-25', accountId: 'chequing' }),
    ]);
    expect(balances.get('chequing')).toBe(130000);
    expect(balances.get('visa')).toBe(0);
    expect(describeBalance(accounts[1]!, -5000)).toEqual({ label: 'Owed', amountMinor: 5000 });
  });
});

describe('refunds', () => {
  it('reduce spending in their category instead of counting as income', () => {
    const totals = computeMonthTotals(
      [
        makeTx({ type: 'expense', amountMinor: 8900, date: '2026-10-03', categoryId: 'cat-shopping' }),
        makeTx({ type: 'refund', amountMinor: 4000, date: '2026-10-09', categoryId: 'cat-shopping' }),
        makeTx({ type: 'income', amountMinor: 100000, date: '2026-10-01', categoryId: 'cat-employment' }),
      ],
      OCT,
    );
    expect(totals.incomeMinor).toBe(100000);
    expect(totals.spendingMinor).toBe(4900);
    expect(totals.refundsMinor).toBe(4000);
    expect(totals.spendingByCategory.get('cat-shopping')).toBe(4900);
    expect(totals.netMinor).toBe(95100);
  });

  it('adds the money back to the account it was refunded to', () => {
    const accounts: Account[] = [{ id: 'card', name: 'Card', type: 'credit', openingBalanceMinor: 0, archived: false, isDemo: false, createdAt: '', updatedAt: '' }];
    const balances = computeTrackedBalances(accounts, [
      makeTx({ type: 'expense', amountMinor: 8900, date: '2026-10-03', accountId: 'card' }),
      makeTx({ type: 'refund', amountMinor: 4000, date: '2026-10-09', accountId: 'card' }),
    ]);
    expect(balances.get('card')).toBe(-4900);
  });
});
