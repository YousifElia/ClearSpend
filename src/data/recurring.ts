import { isValidISODate } from '../domain/dates';
import { newId, nowISO } from '../domain/ids';
import { MAX_AMOUNT_MINOR } from '../domain/money';
import { canUndoPayment, nextDueAfter, planMarkPaid, previousDueBefore, type MarkPaidInput } from '../domain/recurring';
import type { ID, ISODate, RecurrenceInterval, RecurringBill, RecurringStatus, Transaction } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';

export interface BillInput {
  name: string;
  amountMinor: number;
  categoryId: ID | null;
  accountId: ID | null;
  interval: RecurrenceInterval;
  nextDueDate: ISODate;
  isSubscription: boolean;
  notes: string;
}

async function validate(input: BillInput): Promise<BillInput> {
  const errors: Record<string, string> = {};
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Enter a name.';
  else if (name.length > 100) errors.name = 'Keep the name under 100 characters.';
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0 || input.amountMinor > MAX_AMOUNT_MINOR) errors.amount = 'Enter an amount greater than zero.';
  if (!isValidISODate(input.nextDueDate)) errors.nextDueDate = 'Enter a valid date.';
  if (input.notes.length > 2000) errors.notes = 'Keep notes under 2,000 characters.';
  if (input.categoryId) {
    const category = await db.categories.get(input.categoryId);
    if (!category || category.kind !== 'expense') errors.categoryId = 'Choose an expense category.';
  }
  if (input.accountId && !(await db.accounts.get(input.accountId))) errors.accountId = 'Choose an account.';
  if (Object.keys(errors).length > 0) throw new DataError(Object.values(errors)[0]!, errors);
  return { ...input, name, notes: input.notes.trim() };
}

export async function createBill(input: BillInput): Promise<RecurringBill> {
  const clean = await validate(input);
  const now = nowISO();
  const bill: RecurringBill = {
    id: newId(),
    ...clean,
    anchorDate: clean.nextDueDate,
    status: 'active',
    isDemo: false,
    createdAt: now,
    updatedAt: now,
  };
  await db.recurring.add(bill);
  return bill;
}

/** Changing the next due date re-anchors the schedule to that day of the month. */
export async function updateBill(id: ID, input: BillInput): Promise<void> {
  const clean = await validate(input);
  await db.transaction('rw', db.recurring, async () => {
    const bill = await db.recurring.get(id);
    if (!bill) throw new DataError('That bill no longer exists.');
    const anchorDate = clean.nextDueDate !== bill.nextDueDate ? clean.nextDueDate : bill.anchorDate;
    await db.recurring.put({ ...bill, ...clean, anchorDate, updatedAt: nowISO() });
  });
}

export async function setBillStatus(id: ID, status: RecurringStatus): Promise<void> {
  await db.recurring.update(id, { status, updatedAt: nowISO() });
}

/**
 * Record a payment for the bill's current due date: either create one expense transaction or
 * link an existing one. Runs in a single database transaction; the unique
 * [recurringId+recurringDueDate] index guarantees no duplicate payment.
 */
export async function markBillPaid(id: ID, input: MarkPaidInput): Promise<{ transaction: Transaction; dueDate: ISODate }> {
  return db.transaction('rw', db.recurring, db.transactions, async () => {
    const bill = await db.recurring.get(id);
    if (!bill) throw new DataError('That bill no longer exists.');
    const related = await db.transactions.where('recurringId').equals(id).toArray();
    const linkTarget = input.linkTransactionId ? await db.transactions.get(input.linkTransactionId) : undefined;
    const plan = planMarkPaid(bill, linkTarget ? [...related, linkTarget] : related, input);
    if (!plan.ok) throw new DataError(plan.error);
    const now = nowISO();
    let transaction: Transaction;
    if (plan.linkTransactionId && linkTarget) {
      transaction = { ...linkTarget, recurringId: bill.id, recurringDueDate: plan.dueDate, updatedAt: now };
      await db.transactions.put(transaction);
    } else if (plan.create) {
      transaction = { ...plan.create, id: newId(), createdAt: now, updatedAt: now };
      await db.transactions.add(transaction);
    } else {
      throw new DataError('Nothing to record.');
    }
    await db.recurring.update(bill.id, { nextDueDate: plan.nextDueDate, updatedAt: now });
    return { transaction, dueDate: plan.dueDate };
  });
}

/** Move past the current occurrence without recording a payment (e.g. a waived month). */
export async function skipOccurrence(id: ID): Promise<{ skippedDate: ISODate }> {
  return db.transaction('rw', db.recurring, async () => {
    const bill = await db.recurring.get(id);
    if (!bill) throw new DataError('That bill no longer exists.');
    await db.recurring.update(id, { nextDueDate: nextDueAfter(bill, bill.nextDueDate), updatedAt: nowISO() });
    return { skippedDate: bill.nextDueDate };
  });
}

export async function unskipOccurrence(id: ID, skippedDate: ISODate): Promise<void> {
  await db.transaction('rw', db.recurring, async () => {
    const bill = await db.recurring.get(id);
    if (!bill) return;
    if (previousDueBefore(bill, bill.nextDueDate) === skippedDate || nextDueAfter(bill, skippedDate) === bill.nextDueDate) {
      await db.recurring.update(id, { nextDueDate: skippedDate, updatedAt: nowISO() });
    }
  });
}

/**
 * Undo the most recent payment: the occurrence becomes due again. A transaction created by
 * "mark paid" is deleted; a pre-existing transaction that was linked is only unlinked.
 */
export async function undoBillPayment(billId: ID, transactionId: ID): Promise<void> {
  await db.transaction('rw', db.recurring, db.transactions, async () => {
    const [bill, payment] = await Promise.all([db.recurring.get(billId), db.transactions.get(transactionId)]);
    if (!bill || !payment) throw new DataError('That payment no longer exists.');
    if (!canUndoPayment(bill, payment)) throw new DataError('Only the most recent payment can be undone.');
    if (payment.source === 'recurring') await db.transactions.delete(payment.id);
    else await db.transactions.update(payment.id, { recurringId: null, recurringDueDate: null, updatedAt: nowISO() });
    await db.recurring.update(bill.id, { nextDueDate: payment.recurringDueDate!, updatedAt: nowISO() });
  });
}

/** Deleting a bill keeps its past payments as ordinary expenses (they really happened). */
export async function deleteBill(id: ID): Promise<void> {
  await db.transaction('rw', db.recurring, db.transactions, async () => {
    await db.transactions.where('recurringId').equals(id).modify({ recurringId: null, recurringDueDate: null });
    await db.recurring.delete(id);
  });
}
