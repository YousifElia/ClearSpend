import { savedAmount } from '../domain/goals';
import { newId, nowISO } from '../domain/ids';
import { nextDueAfter, canUndoPayment } from '../domain/recurring';
import { fieldErrors, transactionInputSchema, type TransactionInput } from '../domain/schemas';
import { categoryKindFor, type ID, type Transaction } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';

type TransactionMeta = Partial<
  Pick<Transaction, 'source' | 'isDemo' | 'importBatchId' | 'importFingerprint' | 'recurringId' | 'recurringDueDate' | 'goalEntryId'>
>;

async function validateReferences(input: TransactionInput, existing?: Transaction): Promise<void> {
  if (input.categoryId) {
    const category = await db.categories.get(input.categoryId);
    if (!category) throw new DataError('That category no longer exists.', { categoryId: 'Choose a category.' });
    const kind = categoryKindFor(input.type);
    if (category.kind !== kind) {
      throw new DataError(`“${category.name}” is an ${category.kind} category.`, { categoryId: `Choose an ${kind ?? 'expense'} category.` });
    }
    if (category.archived && existing?.categoryId !== category.id) {
      throw new DataError(`“${category.name}” is archived. Restore it in Settings to use it again.`, { categoryId: 'Choose an active category.' });
    }
  }
  for (const [field, id] of [
    ['accountId', input.accountId],
    ['toAccountId', input.toAccountId],
  ] as const) {
    if (id && !(await db.accounts.get(id))) throw new DataError('That account no longer exists.', { [field]: 'Choose an account.' });
  }
}

function parseInput(input: TransactionInput): TransactionInput {
  const parsed = transactionInputSchema.safeParse(input);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    throw new DataError(Object.values(errors)[0] ?? 'Check the highlighted fields.', errors);
  }
  return parsed.data;
}

export function buildTransaction(input: TransactionInput, meta: TransactionMeta = {}, now: string = nowISO()): Transaction {
  return {
    id: newId(),
    type: input.type,
    amountMinor: input.amountMinor,
    date: input.date,
    description: input.description.trim(),
    categoryId: input.type === 'transfer' ? null : input.categoryId,
    accountId: input.accountId,
    toAccountId: input.type === 'transfer' ? input.toAccountId : null,
    notes: input.notes.trim(),
    excluded: input.excluded,
    isDemo: meta.isDemo ?? false,
    source: meta.source ?? 'manual',
    importBatchId: meta.importBatchId ?? null,
    importFingerprint: meta.importFingerprint ?? null,
    recurringId: meta.recurringId ?? null,
    recurringDueDate: meta.recurringDueDate ?? null,
    goalEntryId: meta.goalEntryId ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function createTransaction(input: TransactionInput, meta: TransactionMeta = {}): Promise<Transaction> {
  const clean = parseInput(input);
  await validateReferences(clean);
  const transaction = buildTransaction(clean, meta);
  await db.transactions.add(transaction);
  return transaction;
}

export async function updateTransaction(id: ID, input: TransactionInput): Promise<Transaction> {
  const clean = parseInput(input);
  return db.transaction('rw', db.transactions, db.categories, db.accounts, db.goalEntries, async () => {
    const existing = await db.transactions.get(id);
    if (!existing) throw new DataError('This transaction no longer exists. It may have been deleted.');
    if (existing.recurringId && clean.type !== 'expense') {
      throw new DataError('This transaction records a bill payment, so it has to stay an expense. Undo the payment from Recurring Bills instead.');
    }
    if (existing.goalEntryId && clean.type !== 'transfer') {
      throw new DataError('This transfer was created with a savings-goal entry, so it has to stay a transfer.');
    }
    await validateReferences(clean, existing);
    const updated: Transaction = {
      ...existing,
      type: clean.type,
      amountMinor: clean.amountMinor,
      date: clean.date,
      description: clean.description.trim(),
      categoryId: clean.type === 'transfer' ? null : clean.categoryId,
      accountId: clean.accountId,
      toAccountId: clean.type === 'transfer' ? clean.toAccountId : null,
      notes: clean.notes.trim(),
      excluded: clean.excluded,
      updatedAt: nowISO(),
    };
    // A transfer recorded with a goal contribution mirrors that entry: keep them in step.
    if (existing.goalEntryId && (updated.amountMinor !== existing.amountMinor || updated.date !== existing.date)) {
      const entry = await db.goalEntries.get(existing.goalEntryId);
      if (entry) {
        const others = (await db.goalEntries.where('goalId').equals(entry.goalId).toArray()).filter((e) => e.id !== entry.id);
        if (savedAmount([...others, { ...entry, amountMinor: updated.amountMinor }]) < 0) {
          throw new DataError('That would make the savings goal’s withdrawals larger than the amount saved.', { amount: 'Too large for this goal.' });
        }
        await db.goalEntries.update(entry.id, { amountMinor: updated.amountMinor, date: updated.date });
      }
    }
    await db.transactions.put(updated);
    return updated;
  });
}

/**
 * Delete transactions. Side effects, kept deliberately small:
 *  - A goal entry linked to a deleted transfer is kept, just unlinked.
 *  - Deleting the most recent payment of a recurring bill re-opens that occurrence.
 * Returns the deleted records so the UI can offer "Undo".
 */
export async function deleteTransactions(ids: readonly ID[]): Promise<Transaction[]> {
  return db.transaction('rw', db.transactions, db.goalEntries, db.recurring, async () => {
    const records = (await db.transactions.bulkGet([...ids])).filter((t): t is Transaction => Boolean(t));
    // Newest bill payments first so consecutive payments of one bill unwind in order.
    records.sort((a, b) => ((b.recurringDueDate ?? '') > (a.recurringDueDate ?? '') ? 1 : -1));
    for (const t of records) {
      if (t.goalEntryId) await db.goalEntries.update(t.goalEntryId, { transactionId: null });
      if (t.recurringId && t.recurringDueDate) {
        const bill = await db.recurring.get(t.recurringId);
        if (bill && canUndoPayment(bill, t)) {
          await db.recurring.update(bill.id, { nextDueDate: t.recurringDueDate, updatedAt: nowISO() });
        }
      }
    }
    await db.transactions.bulkDelete(records.map((t) => t.id));
    return records;
  });
}

export async function deleteTransaction(id: ID): Promise<Transaction | null> {
  const [deleted] = await deleteTransactions([id]);
  return deleted ?? null;
}

/** Put deleted transactions back exactly as they were (used by "Undo"). */
export async function restoreTransactions(records: readonly Transaction[]): Promise<void> {
  await db.transaction('rw', db.transactions, db.goalEntries, db.recurring, async () => {
    const sorted = [...records].sort((a, b) => ((a.recurringDueDate ?? '') > (b.recurringDueDate ?? '') ? 1 : -1));
    for (const t of sorted) {
      if (await db.transactions.get(t.id)) continue;
      if (t.recurringId && t.recurringDueDate) {
        const bill = await db.recurring.get(t.recurringId);
        if (bill && bill.nextDueDate === t.recurringDueDate) {
          await db.recurring.update(bill.id, { nextDueDate: nextDueAfter(bill, t.recurringDueDate), updatedAt: nowISO() });
        }
      }
      if (t.goalEntryId) {
        const entry = await db.goalEntries.get(t.goalEntryId);
        if (entry && !entry.transactionId) await db.goalEntries.update(entry.id, { transactionId: t.id });
      }
      await db.transactions.add(t);
    }
  });
}

export interface BulkResult {
  updated: number;
  skipped: number;
}

/** Recategorize many transactions. Transfers and kind mismatches are skipped, not forced. */
export async function bulkSetCategory(ids: readonly ID[], categoryId: ID | null): Promise<BulkResult> {
  return db.transaction('rw', db.transactions, db.categories, async () => {
    const category = categoryId ? await db.categories.get(categoryId) : null;
    if (categoryId && !category) throw new DataError('That category no longer exists.');
    const records = (await db.transactions.bulkGet([...ids])).filter((t): t is Transaction => Boolean(t));
    const now = nowISO();
    const eligible = records.filter((t) => t.type !== 'transfer' && (!category || category.kind === categoryKindFor(t.type)));
    await db.transactions.bulkPut(eligible.map((t) => ({ ...t, categoryId, updatedAt: now })));
    return { updated: eligible.length, skipped: records.length - eligible.length };
  });
}

export async function setExcluded(ids: readonly ID[], excluded: boolean): Promise<number> {
  const now = nowISO();
  return db.transactions.where('id').anyOf([...ids]).modify({ excluded, updatedAt: now });
}

/** Most recent transactions first, ties broken by creation time. */
export function sortByDateDesc(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}
