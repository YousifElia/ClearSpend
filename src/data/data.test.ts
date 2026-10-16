import { beforeEach, describe, expect, it } from 'vitest';
import { parseBackup } from '../domain/backup';
import { buildImportRows, guessConvention, guessMapping, parseCsv } from '../domain/csvImport';
import { defaultCategoryId } from '../domain/defaults';
import { computeMonthTotals } from '../domain/summary';
import type { TransactionInput } from '../domain/schemas';
import { createAccount } from './accounts';
import { copyBudgets, setBudget } from './budgets';
import { createCategory, mergeCategory, setCategoryArchived, deleteCategory } from './categories';
import { buildBackup, deleteAllData, removeDemoData, restoreBackup } from './dataManagement';
import { ClearSpendDB, db } from './db';
import { loadDemoData } from './demo';
import { addGoalEntry, createGoal, deleteGoalEntry } from './goals';
import { commitImport, undoImport } from './imports';
import { createBill, markBillPaid, undoBillPayment } from './recurring';
import { ensureDefaults } from './setup';
import { createTransaction, deleteTransaction, restoreTransactions, updateTransaction } from './transactions';

const dining = defaultCategoryId('dining');
const groceries = defaultCategoryId('groceries');
const employment = defaultCategoryId('employment');

const expense = (overrides: Partial<TransactionInput> = {}): TransactionInput => ({
  type: 'expense',
  amountMinor: 2450,
  date: '2026-10-02',
  description: 'Pho Linh',
  categoryId: dining,
  accountId: null,
  toAccountId: null,
  notes: '',
  excluded: false,
  ...overrides,
});

beforeEach(async () => {
  db.close();
  await db.delete();
  await db.open();
  await ensureDefaults();
});

describe('persistence', () => {
  it('keeps data after the database is closed and reopened (like a page refresh)', async () => {
    const created = await createTransaction(expense());
    db.close();
    const reopened = new ClearSpendDB();
    await reopened.open();
    expect(await reopened.transactions.get(created.id)).toMatchObject({ amountMinor: 2450, description: 'Pho Linh' });
    reopened.close();
    await db.open();
  });
});

describe('transactions', () => {
  it('validates input and references', async () => {
    await expect(createTransaction(expense({ amountMinor: 0 }))).rejects.toThrow('greater than zero');
    await expect(createTransaction(expense({ description: '   ' }))).rejects.toThrow('Add a description');
    await expect(createTransaction(expense({ date: '2026-02-30' }))).rejects.toThrow('valid date');
    await expect(createTransaction(expense({ categoryId: employment }))).rejects.toThrow('income category');
    await expect(createTransaction(expense({ type: 'transfer', categoryId: null }))).rejects.toThrow('Choose the account');
  });

  it('updates summaries after edits and deletes, and undo restores them', async () => {
    const lunch = await createTransaction(expense());
    await createTransaction(expense({ amountMinor: 8000, categoryId: groceries, description: 'FreshCo' }));
    const totals = async () => computeMonthTotals(await db.transactions.toArray(), '2026-10');
    expect((await totals()).spendingByCategory.get(dining)).toBe(2450);

    await updateTransaction(lunch.id, expense({ categoryId: groceries }));
    expect((await totals()).spendingByCategory.get(dining)).toBeUndefined();
    expect((await totals()).spendingByCategory.get(groceries)).toBe(10450);

    const deleted = await deleteTransaction(lunch.id);
    expect((await totals()).spendingMinor).toBe(8000);
    await restoreTransactions([deleted!]);
    expect((await totals()).spendingMinor).toBe(10450);
  });
});

describe('recurring bills', () => {
  it('marks a bill paid once, prevents duplicates, and can undo', async () => {
    const bill = await createBill({
      name: 'Rent', amountMinor: 145000, categoryId: defaultCategoryId('housing'), accountId: null,
      interval: 'monthly', nextDueDate: '2026-01-31', isSubscription: false, notes: '',
    });
    const { transaction } = await markBillPaid(bill.id, { paidDate: '2026-01-31', amountMinor: 145000, accountId: null });
    expect(transaction).toMatchObject({ type: 'expense', recurringDueDate: '2026-01-31', source: 'recurring' });
    expect((await db.recurring.get(bill.id))!.nextDueDate).toBe('2026-02-28');

    // The database-level unique index rejects a second payment for the same occurrence.
    await expect(db.transactions.add({ ...transaction, id: 'dup' })).rejects.toThrow();

    await markBillPaid(bill.id, { paidDate: '2026-02-27', amountMinor: 145000, accountId: null });
    expect((await db.recurring.get(bill.id))!.nextDueDate).toBe('2026-03-31');

    // Only the latest payment can be undone.
    await expect(undoBillPayment(bill.id, transaction.id)).rejects.toThrow('most recent');
    const latest = (await db.transactions.where('recurringId').equals(bill.id).toArray()).find((t) => t.recurringDueDate === '2026-02-28')!;
    await undoBillPayment(bill.id, latest.id);
    expect((await db.recurring.get(bill.id))!.nextDueDate).toBe('2026-02-28');
    expect(await db.transactions.where('recurringId').equals(bill.id).count()).toBe(1);
  });

  it('links an existing expense without creating a duplicate transaction', async () => {
    const bill = await createBill({
      name: 'Phone', amountMinor: 6500, categoryId: defaultCategoryId('bills'), accountId: null,
      interval: 'monthly', nextDueDate: '2026-10-15', isSubscription: false, notes: '',
    });
    const existing = await createTransaction(expense({ amountMinor: 6500, description: 'ROGERS', categoryId: defaultCategoryId('bills'), date: '2026-10-15' }));
    await markBillPaid(bill.id, { paidDate: '2026-10-15', amountMinor: 6500, accountId: null, linkTransactionId: existing.id });
    expect(await db.transactions.count()).toBe(1);
    expect((await db.transactions.get(existing.id))!.recurringId).toBe(bill.id);
  });
});

describe('savings goals', () => {
  it('records contributions and withdrawals without counting them as spending', async () => {
    const chequing = await createAccount({ name: 'Chequing', type: 'checking', openingBalanceMinor: 100000 });
    const savings = await createAccount({ name: 'Savings', type: 'savings', openingBalanceMinor: 0 });
    const goal = await createGoal({ name: 'Laptop', targetMinor: 150000, targetDate: null, color: '#2F7A55', notes: '' }, 20000);
    const entry = await addGoalEntry(goal.id, { type: 'contribution', amountMinor: 30000, date: '2026-10-05', note: '', transfer: { fromAccountId: chequing.id, toAccountId: savings.id } });
    await expect(addGoalEntry(goal.id, { type: 'withdrawal', amountMinor: 60000, date: '2026-10-06', note: '' })).rejects.toThrow('can’t withdraw more');
    await addGoalEntry(goal.id, { type: 'withdrawal', amountMinor: 10000, date: '2026-10-07', note: '' });

    const entries = await db.goalEntries.where('goalId').equals(goal.id).toArray();
    expect(entries.reduce((s, e) => s + (e.type === 'contribution' ? e.amountMinor : -e.amountMinor), 0)).toBe(40000);
    const totals = computeMonthTotals(await db.transactions.toArray(), '2026-10');
    expect(totals.spendingMinor).toBe(0);
    expect(totals.transfersMinor).toBe(30000);

    await deleteGoalEntry(entry.id, true);
    expect(await db.transactions.count()).toBe(0);
  });
});

describe('categories and budgets', () => {
  it('prevents duplicate names and keeps history when archiving or merging', async () => {
    await expect(createCategory({ name: 'groceries', kind: 'expense' })).rejects.toThrow('already have');
    const coffee = await createCategory({ name: 'Coffee', kind: 'expense' });
    await createTransaction(expense({ categoryId: coffee.id }));
    await setBudget('2026-10', coffee.id, 3000);
    await setBudget('2026-10', dining, 20000);
    await expect(deleteCategory(coffee.id)).rejects.toThrow('Archive it');

    await setCategoryArchived(coffee.id, true);
    expect((await db.transactions.toArray())[0]!.categoryId).toBe(coffee.id);

    await mergeCategory(coffee.id, dining);
    expect((await db.transactions.toArray())[0]!.categoryId).toBe(dining);
    const budgets = await db.budgets.where('month').equals('2026-10').toArray();
    expect(budgets).toHaveLength(1);
    expect(budgets[0]!.limitMinor).toBe(23000);
  });

  it('edits one month without touching others and copies to future months', async () => {
    await setBudget('2026-10', dining, 20000);
    expect(await copyBudgets('2026-10', '2026-11')).toBe(1);
    await setBudget('2026-11', dining, 25000);
    const oct = await db.budgets.where('[month+categoryId]').equals(['2026-10', dining]).first();
    expect(oct!.limitMinor).toBe(20000);
    expect(await copyBudgets('2026-10', '2026-11')).toBe(0);
    await expect(setBudget('2026-10', employment, 100)).rejects.toThrow('expense categories');
  });
});

describe('CSV import', () => {
  const text = 'Date,Description,Amount\n2026-10-01,Payroll,2500.00\n2026-10-02,Pho Linh,-24.50\n2026-10-02,Pho Linh,-24.50\n2026-10-03,bad,xyz';

  async function rowsFor() {
    const parsed = parseCsv(text);
    const mapping = guessMapping(parsed.rows[0]!);
    return buildImportRows(
      parsed.rows,
      { hasHeader: true, mapping, dateFormat: 'ymd', convention: guessConvention(mapping), decimalSeparator: '.', categoryMap: {}, useHistoryForCategories: true },
      { existing: await db.transactions.toArray(), categories: await db.categories.toArray() },
    );
  }

  it('imports valid rows, skips duplicates on re-import, and can be undone', async () => {
    const first = await commitImport({ fileName: 'oct.csv', fileHash: 'h1', accountId: null, rows: await rowsFor() });
    expect(first).toMatchObject({ imported: 3, rejected: 1, skipped: 0 });

    const second = await commitImport({ fileName: 'oct.csv', fileHash: 'h1', accountId: null, rows: await rowsFor() });
    expect(second).toMatchObject({ imported: 0, rejected: 1, skipped: 3 });
    expect(await db.transactions.count()).toBe(3);

    await undoImport(first.batch.id);
    expect(await db.transactions.count()).toBe(0);
    await expect(undoImport(first.batch.id)).rejects.toThrow('already undone');
  });
});

describe('backup, restore and sample data', () => {
  it('restores a backup by replacing, and merging never overwrites existing records', async () => {
    await createTransaction(expense());
    const backup = await buildBackup();
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    await deleteAllData();
    expect(await db.transactions.count()).toBe(0);
    expect(await db.categories.count()).toBeGreaterThan(0); // defaults recreated

    await restoreBackup(parsed.backup, 'replace');
    expect(await db.transactions.count()).toBe(1);

    const merge = await restoreBackup(parsed.backup, 'merge');
    expect(merge.added.transactions).toBe(0);
    expect(merge.skipped.transactions).toBe(1);
    expect(await db.transactions.count()).toBe(1);
  });

  it('removes sample data without touching the person’s own records', async () => {
    await loadDemoData();
    await expect(loadDemoData()).rejects.toThrow('already loaded');
    const mine = await createTransaction(expense({ description: 'My own lunch' }));
    expect(await db.transactions.count()).toBeGreaterThan(100);

    await removeDemoData();
    const remaining = await db.transactions.toArray();
    expect(remaining.map((t) => t.id)).toEqual([mine.id]);
    expect(await db.accounts.count()).toBe(0);
    expect(await db.goals.count()).toBe(0);
    expect(await db.recurring.count()).toBe(0);
    expect(await db.budgets.count()).toBe(0);
  });
});
