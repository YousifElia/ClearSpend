/**
 * Regression tests for defects found in the independent audit. Each test describes the
 * behaviour that was broken before the fix.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createBackup, parseBackup } from '../domain/backup';
import { buildImportRows, guessConvention, guessMapping, parseCsv } from '../domain/csvImport';
import { defaultCategoryId } from '../domain/defaults';
import { parseAmountInput } from '../domain/money';
import type { TransactionInput } from '../domain/schemas';
import { createAccount } from './accounts';
import { setBudget } from './budgets';
import { createCategory } from './categories';
import { readAllData, removeDemoData, restoreBackup } from './dataManagement';
import { db } from './db';
import { loadDemoData } from './demo';
import { addGoalEntry, createGoal } from './goals';
import { commitImport } from './imports';
import { ensureDefaults } from './setup';
import { createTransaction, updateTransaction } from './transactions';

const groceries = defaultCategoryId('groceries');

beforeEach(async () => {
  db.close();
  await db.delete();
  await db.open();
  await ensureDefaults();
});

async function rowsFor(text: string, accountId: string | null) {
  const parsed = parseCsv(text);
  const mapping = guessMapping(parsed.rows[0]!);
  return buildImportRows(
    parsed.rows,
    { hasHeader: true, mapping, dateFormat: 'ymd', convention: guessConvention(mapping), decimalSeparator: '.', categoryMap: {}, useHistoryForCategories: false, accountId },
    { existing: await db.transactions.toArray(), categories: await db.categories.toArray() },
  );
}

describe('amount entry in comma-decimal locales', () => {
  it('reads “24,50” as $24.50, not $2,450.00', () => {
    expect(parseAmountInput('24,50')).toEqual({ ok: true, minor: 2450 });
    expect(parseAmountInput('1 234,56')).toEqual({ ok: true, minor: 123456 });
    expect(parseAmountInput('1.234,56')).toEqual({ ok: true, minor: 123456 });
    expect(parseAmountInput('1,234.56')).toEqual({ ok: true, minor: 123456 });
    expect(parseAmountInput('1,234')).toEqual({ ok: true, minor: 123400 });
    expect(parseAmountInput('1,2,3').ok).toBe(false);
  });
});

describe('re-importing after editing an imported transaction', () => {
  it('still recognizes the edited row as a duplicate (via its import fingerprint)', async () => {
    const csv = 'Date,Description,Amount\n2026-10-03,SQ *CORNER STORE,-18.75';
    await commitImport({ fileName: 'a.csv', fileHash: 'h', accountId: null, rows: await rowsFor(csv, null) });
    const imported = (await db.transactions.toArray())[0]!;
    await updateTransaction(imported.id, {
      type: 'expense', amountMinor: 1875, date: '2026-10-03', description: 'Corner store', categoryId: groceries,
      accountId: null, toAccountId: null, notes: '', excluded: false,
    });
    const again = await rowsFor(csv, null);
    expect(again[0]!.status).toBe('duplicate');
    const result = await commitImport({ fileName: 'a.csv', fileHash: 'h', accountId: null, rows: again });
    expect(result.imported).toBe(0);
    expect(await db.transactions.count()).toBe(1);
  });
});

describe('duplicate detection across accounts', () => {
  it('does not treat the same purchase on a different account as a duplicate', async () => {
    const chequing = await createAccount({ name: 'Chequing', type: 'checking', openingBalanceMinor: 0 });
    const card = await createAccount({ name: 'Card', type: 'credit', openingBalanceMinor: 0 });
    const csv = 'Date,Description,Amount\n2026-10-03,Coffee,-4.00';
    await commitImport({ fileName: 'chq.csv', fileHash: 'h1', accountId: chequing.id, rows: await rowsFor(csv, chequing.id) });
    const cardRows = await rowsFor(csv, card.id);
    expect(cardRows[0]!.status).toBe('ready');
    expect(cardRows[0]!.possibleDuplicateOfId).not.toBeNull();
    // Same account again is a true duplicate.
    expect((await rowsFor(csv, chequing.id))[0]!.status).toBe('duplicate');
  });
});

describe('sample-data removal never takes the person’s own records', () => {
  it('keeps a budget the person set over a sample budget', async () => {
    await loadDemoData();
    const sample = (await db.budgets.toArray()).find((b) => b.isDemo)!;
    await setBudget(sample.month, sample.categoryId, 12345);
    await removeDemoData();
    const kept = await db.budgets.where('[month+categoryId]').equals([sample.month, sample.categoryId]).first();
    expect(kept?.limitMinor).toBe(12345);
  });

  it('clears links from the person’s transfers to removed sample goal entries', async () => {
    await loadDemoData();
    const mine1 = await createAccount({ name: 'My chequing', type: 'checking', openingBalanceMinor: 0 });
    const mine2 = await createAccount({ name: 'My savings', type: 'savings', openingBalanceMinor: 0 });
    const sampleGoal = (await db.goals.toArray()).find((g) => g.isDemo)!;
    await addGoalEntry(sampleGoal.id, { type: 'contribution', amountMinor: 1000, date: '2026-10-05', note: '', transfer: { fromAccountId: mine1.id, toAccountId: mine2.id } });
    await removeDemoData();
    const transfer = (await db.transactions.toArray()).find((t) => t.type === 'transfer')!;
    expect(transfer).toBeDefined();
    expect(transfer.goalEntryId).toBeNull();
  });
});

describe('backup restore keeps every record it can', () => {
  it('keeps transfers whose accounts are missing instead of silently dropping them', async () => {
    const a = await createAccount({ name: 'A', type: 'checking', openingBalanceMinor: 0 });
    const b = await createAccount({ name: 'B', type: 'savings', openingBalanceMinor: 0 });
    const input: TransactionInput = { type: 'transfer', amountMinor: 5000, date: '2026-10-01', description: 'Move', categoryId: null, accountId: a.id, toAccountId: b.id, notes: '', excluded: false };
    await createTransaction(input);
    const data = await readAllData();
    data.accounts = []; // a hand-edited or partial backup
    const parsed = parseBackup(JSON.stringify(createBackup(data)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    await restoreBackup(parsed.backup, 'replace');
    const restored = await db.transactions.toArray();
    expect(restored).toHaveLength(1);
    expect(restored[0]!.excluded).toBe(true);
  });

  it('merges categories and accounts by name instead of creating duplicates', async () => {
    const coffee = await createCategory({ name: 'Coffee', kind: 'expense' });
    await createAccount({ name: 'Chequing', type: 'checking', openingBalanceMinor: 0 });
    // A backup from another device with its own “Coffee” and “Chequing” (different ids).
    const other = await readAllData();
    other.categories = other.categories.map((c) => (c.id === coffee.id ? { ...c, id: 'other-coffee' } : c));
    other.accounts = other.accounts.map((acc) => ({ ...acc, id: 'other-chequing' }));
    other.transactions = [
      {
        id: 'tx-from-other', type: 'expense', amountMinor: 450, date: '2026-10-02', description: 'Latte', categoryId: 'other-coffee', accountId: 'other-chequing',
        toAccountId: null, notes: '', excluded: false, isDemo: false, source: 'manual', importBatchId: null, importFingerprint: null, recurringId: null,
        recurringDueDate: null, goalEntryId: null, createdAt: '2026-10-02T00:00:00.000Z', updatedAt: '2026-10-02T00:00:00.000Z',
      },
    ];
    const parsed = parseBackup(JSON.stringify(createBackup(other)));
    if (!parsed.ok) throw new Error('backup should parse');
    await restoreBackup(parsed.backup, 'merge');
    expect((await db.categories.toArray()).filter((c) => c.name === 'Coffee')).toHaveLength(1);
    expect(await db.accounts.count()).toBe(1);
    const tx = await db.transactions.get('tx-from-other');
    expect(tx?.categoryId).toBe(coffee.id);
  });
});

describe('editing a transfer created with a goal contribution', () => {
  it('keeps the goal entry in step with the transfer amount and date', async () => {
    const a = await createAccount({ name: 'A', type: 'checking', openingBalanceMinor: 0 });
    const b = await createAccount({ name: 'B', type: 'savings', openingBalanceMinor: 0 });
    const goal = await createGoal({ name: 'Trip', targetMinor: 100000, targetDate: null, color: '#2F7A55', notes: '' });
    const entry = await addGoalEntry(goal.id, { type: 'contribution', amountMinor: 5000, date: '2026-10-05', note: '', transfer: { fromAccountId: a.id, toAccountId: b.id } });
    await updateTransaction(entry.transactionId!, {
      type: 'transfer', amountMinor: 7500, date: '2026-10-06', description: 'Saving for Trip', categoryId: null, accountId: a.id, toAccountId: b.id, notes: '', excluded: false,
    });
    const updated = await db.goalEntries.get(entry.id);
    expect(updated).toMatchObject({ amountMinor: 7500, date: '2026-10-06' });
  });
});

describe('reserved category names', () => {
  it('rejects a category called “Uncategorized”, which would be indistinguishable from no category', async () => {
    await expect(createCategory({ name: 'uncategorized', kind: 'expense' })).rejects.toThrow('reserved');
  });
});

describe('refund transactions', () => {
  it('accept expense categories and reject income ones', async () => {
    const base: TransactionInput = { type: 'refund', amountMinor: 4000, date: '2026-10-09', description: 'Returned jacket', categoryId: defaultCategoryId('shopping'), accountId: null, toAccountId: null, notes: '', excluded: false };
    await expect(createTransaction(base)).resolves.toMatchObject({ type: 'refund' });
    await expect(createTransaction({ ...base, categoryId: defaultCategoryId('employment') })).rejects.toThrow('income category');
  });

  it('treats credits on a credit-card import as refunds, and card payments as transfers to skip', async () => {
    const card = await createAccount({ name: 'Card', type: 'credit', openingBalanceMinor: 0 });
    const parsed = parseCsv('Date,Description,Amount\n2026-10-03,Store,89.00\n2026-10-09,Store refund,-40.00\n2026-10-20,PAYMENT THANK YOU,-49.00');
    const mapping = guessMapping(parsed.rows[0]!);
    const rows = buildImportRows(
      parsed.rows,
      { hasHeader: true, mapping, dateFormat: 'ymd', convention: 'positive-is-expense', decimalSeparator: '.', categoryMap: {}, useHistoryForCategories: false, accountId: card.id, accountType: 'credit' },
      { existing: [], categories: await db.categories.toArray() },
    );
    expect(rows.map((r) => [r.type, r.include])).toEqual([
      ['expense', true],
      ['refund', true],
      ['income', false],
    ]);
  });
});

describe('undoing an import that a bill payment relies on', () => {
  it('re-opens the bill occurrence instead of leaving it marked paid with no payment', async () => {
    const { createBill, markBillPaid } = await import('./recurring');
    const { undoImport } = await import('./imports');
    const result = await commitImport({ fileName: 'b.csv', fileHash: 'hb', accountId: null, rows: await rowsFor('Date,Description,Amount\n2026-10-15,ROGERS WIRELESS,-65.00', null) });
    const bill = await createBill({ name: 'Phone', amountMinor: 6500, categoryId: defaultCategoryId('bills'), accountId: null, interval: 'monthly', nextDueDate: '2026-10-15', isSubscription: false, notes: '' });
    const imported = (await db.transactions.toArray())[0]!;
    await markBillPaid(bill.id, { paidDate: '2026-10-15', amountMinor: 6500, accountId: null, linkTransactionId: imported.id });
    expect((await db.recurring.get(bill.id))!.nextDueDate).toBe('2026-11-15');
    await undoImport(result.batch.id);
    expect(await db.transactions.count()).toBe(0);
    expect((await db.recurring.get(bill.id))!.nextDueDate).toBe('2026-10-15');
  });
});

describe('undo after the records changed', () => {
  it('refuses to restore a bill payment that was recorded again, without changing anything', async () => {
    const { createBill, markBillPaid } = await import('./recurring');
    const { deleteTransaction, restoreTransactions } = await import('./transactions');
    const bill = await createBill({ name: 'Rent', amountMinor: 145000, categoryId: defaultCategoryId('housing'), accountId: null, interval: 'monthly', nextDueDate: '2026-10-01', isSubscription: false, notes: '' });
    const { transaction } = await markBillPaid(bill.id, { paidDate: '2026-10-01', amountMinor: 145000, accountId: null });
    const deleted = await deleteTransaction(transaction.id);
    await markBillPaid(bill.id, { paidDate: '2026-10-02', amountMinor: 145000, accountId: null });
    await expect(restoreTransactions([deleted!])).rejects.toThrow();
    expect(await db.transactions.count()).toBe(1);
    expect((await db.recurring.get(bill.id))!.nextDueDate).toBe('2026-11-01');
  });
});
