/**
 * The complete MVP workflow, end to end, against the real data layer and the same calculation
 * functions the screens use. Every figure is checked to the cent after every step.
 *
 * Month under test: September 2026, viewed on 2026-09-20.
 */
import Papa from 'papaparse';
import { beforeAll, describe, expect, it } from 'vitest';
import { createAccount } from './data/accounts';
import { setBudget } from './data/budgets';
import { buildBackup, deleteAllData, exportTransactionsCsv, readAllData, removeDemoData, restoreBackup } from './data/dataManagement';
import { ClearSpendDB, db } from './data/db';
import { loadDemoData } from './data/demo';
import { addGoalEntry, createGoal } from './data/goals';
import { commitImport } from './data/imports';
import { createBill, markBillPaid } from './data/recurring';
import { updateSettings } from './data/settings';
import { ensureDefaults } from './data/setup';
import { createTransaction, deleteTransaction, updateTransaction } from './data/transactions';
import { computeTrackedBalances } from './domain/accounts';
import { parseBackup } from './domain/backup';
import { computeBudgetReport } from './domain/budgets';
import { buildImportRows, guessConvention, guessMapping, parseCsv } from './domain/csvImport';
import { defaultCategoryId as cat } from './domain/defaults';
import { goalProgress } from './domain/goals';
import type { TransactionInput } from './domain/schemas';
import { computeMonthTotals } from './domain/summary';
import type { Transaction } from './domain/types';

const MONTH = '2026-09';
const TODAY = '2026-09-20';
const ids: Record<string, string> = {};

const input = (partial: Partial<TransactionInput> & Pick<TransactionInput, 'type' | 'amountMinor' | 'date' | 'description'>): TransactionInput => ({
  categoryId: null,
  accountId: ids.chequing ?? null,
  toAccountId: null,
  notes: '',
  excluded: false,
  ...partial,
});

async function september() {
  const all = await db.transactions.toArray();
  return computeMonthTotals(all, MONTH);
}

async function budget() {
  const [budgets, all] = await Promise.all([db.budgets.toArray(), db.transactions.toArray()]);
  return computeBudgetReport(MONTH, budgets, all.filter((t) => t.date.startsWith(MONTH)), { today: TODAY, warningThreshold: 80, pacingAlerts: true });
}

async function balances() {
  const [accounts, all] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);
  return computeTrackedBalances(accounts, all);
}

describe('MVP workflow', () => {
  beforeAll(async () => {
    db.close();
    await db.delete();
    await db.open();
  });

  it('1. starts from a fresh, empty store with defaults', async () => {
    await ensureDefaults();
    expect(await db.transactions.count()).toBe(0);
    expect(await db.categories.count()).toBe(19);
    expect((await db.settings.get('settings'))?.onboarded).toBe(false);
  });

  it('2. completes onboarding (currency + first account)', async () => {
    ids.chequing = (await createAccount({ name: 'Chequing', type: 'checking', openingBalanceMinor: 100000 })).id;
    ids.savings = (await createAccount({ name: 'Savings', type: 'savings', openingBalanceMinor: 0 })).id;
    await updateSettings({ currency: 'CAD', onboarded: true });
    expect((await db.settings.get('settings'))?.onboarded).toBe(true);
  });

  it('3–4. records income and expenses; totals and categories add up', async () => {
    await createTransaction(input({ type: 'income', amountMinor: 300000, date: '2026-09-01', description: 'Payroll', categoryId: cat('employment') }));
    ids.groceries = (await createTransaction(input({ type: 'expense', amountMinor: 12050, date: '2026-09-05', description: 'FreshCo', categoryId: cat('groceries') }))).id;
    ids.dining = (await createTransaction(input({ type: 'expense', amountMinor: 4525, date: '2026-09-06', description: 'Pho Linh', categoryId: cat('dining') }))).id;
    ids.shopping = (await createTransaction(input({ type: 'expense', amountMinor: 8900, date: '2026-09-07', description: 'Uniqlo', categoryId: cat('shopping') }))).id;
    ids.transport = (await createTransaction(input({ type: 'expense', amountMinor: 3000, date: '2026-09-08', description: 'Uber', categoryId: cat('transportation') }))).id;
    const t = await september();
    expect(t.incomeMinor).toBe(300000);
    expect(t.spendingMinor).toBe(28475);
    expect(t.netMinor).toBe(271525);
    expect(Object.fromEntries(t.spendingByCategory)).toEqual({
      [cat('groceries')]: 12050,
      [cat('dining')]: 4525,
      [cat('shopping')]: 8900,
      [cat('transportation')]: 3000,
    });
  });

  it('5. creates a budget and reports the remaining amount', async () => {
    await setBudget(MONTH, cat('dining'), 20000);
    const line = (await budget()).lines[0]!;
    expect(line).toMatchObject({ limitMinor: 20000, spentMinor: 4525, remainingMinor: 15475, usedPercent: 22.6 });
  });

  it('6. editing a transaction updates every affected figure', async () => {
    await updateTransaction(ids.dining!, input({ type: 'expense', amountMinor: 6000, date: '2026-09-06', description: 'Pho Linh', categoryId: cat('dining') }));
    // Move the Uber ride to August: September and August both change.
    await updateTransaction(ids.transport!, input({ type: 'expense', amountMinor: 3000, date: '2026-08-28', description: 'Uber', categoryId: cat('transportation') }));
    const t = await september();
    expect(t.spendingMinor).toBe(26950);
    expect(t.spendingByCategory.get(cat('transportation'))).toBeUndefined();
    expect(computeMonthTotals(await db.transactions.toArray(), '2026-08').spendingMinor).toBe(3000);
    expect((await budget()).lines[0]).toMatchObject({ spentMinor: 6000, remainingMinor: 14000, usedPercent: 30 });
  });

  it('7. deleting a transaction removes it from every total', async () => {
    await deleteTransaction(ids.shopping!);
    const t = await september();
    expect(t.spendingMinor).toBe(18050);
    expect(t.spendingByCategory.get(cat('shopping'))).toBeUndefined();
  });

  it('8. a refund lowers spending in its category and is not income', async () => {
    await createTransaction(input({ type: 'refund', amountMinor: 2050, date: '2026-09-09', description: 'FreshCo refund', categoryId: cat('groceries') }));
    const t = await september();
    expect(t.incomeMinor).toBe(300000);
    expect(t.spendingMinor).toBe(16000);
    expect(t.refundsMinor).toBe(2050);
    expect(t.spendingByCategory.get(cat('groceries'))).toBe(10000);
  });

  it('9. a savings contribution with a transfer is not counted as spending', async () => {
    const goal = await createGoal({ name: 'Emergency fund', targetMinor: 300000, targetDate: null, color: '#2F7A55', notes: '' });
    ids.goal = goal.id;
    await addGoalEntry(goal.id, { type: 'contribution', amountMinor: 50000, date: '2026-09-10', note: '', transfer: { fromAccountId: ids.chequing!, toAccountId: ids.savings! } });
    const t = await september();
    expect(t.spendingMinor).toBe(16000);
    expect(t.incomeMinor).toBe(300000);
    expect(t.transfersMinor).toBe(50000);
    const progress = goalProgress(goal, await db.goalEntries.toArray(), TODAY);
    expect(progress.savedMinor).toBe(50000);
    expect(progress.remainingMinor).toBe(250000);
  });

  it('10. a recurring bill marked paid creates exactly one expense', async () => {
    const bill = await createBill({ name: 'Phone plan', amountMinor: 6500, categoryId: cat('bills'), accountId: ids.chequing!, interval: 'monthly', nextDueDate: '2026-09-15', isSubscription: false, notes: '' });
    ids.bill = bill.id;
    const { transaction } = await markBillPaid(bill.id, { paidDate: '2026-09-15', amountMinor: 6500, accountId: ids.chequing! });
    expect(transaction).toMatchObject({ type: 'expense', recurringId: bill.id, recurringDueDate: '2026-09-15', categoryId: cat('bills') });
    expect((await db.recurring.get(bill.id))!.nextDueDate).toBe('2026-10-15');
    // The same occurrence can't be paid twice.
    await expect(db.transactions.add({ ...transaction, id: 'duplicate-payment' })).rejects.toThrow();
    const t = await september();
    expect(t.spendingMinor).toBe(22500);
    expect(t.netMinor).toBe(277500);
    const b = await balances();
    expect(b.get(ids.chequing!)).toBe(324500);
    expect(b.get(ids.savings!)).toBe(50000);
  });

  it('11. everything persists after the app restarts', async () => {
    const before = await readAllData();
    db.close();
    const reopened = new ClearSpendDB();
    await reopened.open();
    const after = await reopened.transactions.toArray();
    expect(after).toHaveLength(before.transactions.length);
    expect(computeMonthTotals(after, MONTH).spendingMinor).toBe(22500);
    expect(await reopened.budgets.count()).toBe(1);
    expect(await reopened.goalEntries.count()).toBe(1);
    expect((await reopened.recurring.get(ids.bill!))?.nextDueDate).toBe('2026-10-15');
    reopened.close();
    await db.open();
  });

  it('12. exports a CSV with every transaction and correct signs', async () => {
    const csv = await exportTransactionsCsv();
    const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    expect(parsed.data).toHaveLength(7);
    const byDescription = Object.fromEntries(parsed.data.map((r) => [r.Description, r]));
    expect(byDescription['Payroll']).toMatchObject({ Type: 'income', Amount: '3000.00', 'Signed Amount': '3000.00', Category: 'Employment', Currency: 'CAD' });
    expect(byDescription['Pho Linh']).toMatchObject({ Type: 'expense', 'Signed Amount': '-60.00', Category: 'Dining Out', Account: 'Chequing' });
    expect(byDescription['FreshCo refund']).toMatchObject({ Type: 'refund', 'Signed Amount': '20.50', Category: 'Groceries' });
    expect(byDescription['Saving for Emergency fund']).toMatchObject({ Type: 'transfer', 'Signed Amount': '', Account: 'Chequing', 'To Account': 'Savings' });
    expect(parsed.data.map((r) => r.Date)).toEqual([...parsed.data.map((r) => r.Date)].sort());
  });

  it('13. imports a bank CSV, detects duplicates, and skips everything on re-import', async () => {
    const file = [
      'Date,Description,Amount',
      '2026-09-21,Bakery,-8.40',
      '2026-09-21,Bakery,-8.40',
      '2026-09-05,FreshCo,-120.50',
      '2026-09-22,Book,abc',
    ].join('\n');
    const preview = async () => {
      const parsed = parseCsv(file);
      const mapping = guessMapping(parsed.rows[0]!);
      return buildImportRows(
        parsed.rows,
        { hasHeader: true, mapping, dateFormat: 'ymd', convention: guessConvention(mapping), decimalSeparator: '.', categoryMap: {}, useHistoryForCategories: true, accountId: ids.chequing!, accountType: 'checking' },
        { existing: await db.transactions.toArray(), categories: await db.categories.toArray() },
      );
    };
    const rows = await preview();
    expect(rows.map((r) => r.status)).toEqual(['ready', 'ready', 'duplicate', 'error']);
    expect(rows[2]!.categoryId).toBe(cat('groceries')); // suggested from history
    const first = await commitImport({ fileName: 'september.csv', fileHash: 'sep', accountId: ids.chequing!, rows });
    expect(first).toMatchObject({ imported: 2, skipped: 1, rejected: 1 });
    expect((await september()).spendingMinor).toBe(24180);
    const second = await commitImport({ fileName: 'september.csv', fileHash: 'sep', accountId: ids.chequing!, rows: await preview() });
    expect(second.imported).toBe(0);
    expect((await september()).spendingMinor).toBe(24180);
  });

  it('14. backs up, survives a wipe, and restores exactly; a second merge adds nothing', async () => {
    const backupText = JSON.stringify(await buildBackup());
    const before = await readAllData();
    await deleteAllData();
    expect(await db.transactions.count()).toBe(0);
    const parsed = parseBackup(backupText);
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    await restoreBackup(parsed.backup, 'replace');
    const after = await readAllData();
    for (const key of ['transactions', 'accounts', 'budgets', 'recurring', 'goals', 'goalEntries', 'importBatches'] as const) {
      expect(after[key]).toHaveLength(before[key].length);
    }
    expect(after.settings?.onboarded).toBe(true);
    expect((await september()).spendingMinor).toBe(24180);
    const merged = await restoreBackup(parsed.backup, 'merge');
    expect(Object.values(merged.added).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('15. sample data can be added and removed without touching the person’s records', async () => {
    const before = await readAllData();
    const userIds = (list: Transaction[]) => list.filter((t) => !t.isDemo).map((t) => t.id).sort();
    await loadDemoData();
    expect((await db.transactions.count()) > before.transactions.length).toBe(true);
    // The person's own September budget wasn't overwritten by a sample budget.
    expect((await db.budgets.where('[month+categoryId]').equals([MONTH, cat('dining')]).first())?.limitMinor).toBe(20000);
    await removeDemoData();
    const after = await readAllData();
    expect(userIds(after.transactions)).toEqual(userIds(before.transactions));
    expect(after.accounts.map((a) => a.id).sort()).toEqual(before.accounts.map((a) => a.id).sort());
    expect(after.goals.map((g) => g.id)).toEqual([ids.goal]);
    expect(after.recurring.map((r) => r.id)).toEqual([ids.bill]);
    expect(after.budgets).toHaveLength(1);
    expect((await september()).spendingMinor).toBe(24180);
    expect((await balances()).get(ids.chequing!)).toBe(324500 - 1680);
  });
});
