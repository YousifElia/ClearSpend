/**
 * Recurring bills (docs/FINANCIAL_RULES.md §4).
 *
 * - A bill is a schedule, not money spent. Upcoming occurrences are "expected" and never
 *   count toward spending or budgets.
 * - Marking an occurrence paid records (or links) exactly one expense transaction tagged with
 *   the bill id and that due date, then advances the schedule. The (billId, dueDate) pair is
 *   unique, which prevents duplicate payments.
 * - Monthly, quarterly and yearly schedules keep the day-of-month of `anchorDate`, clamped to
 *   shorter months (Jan 31 → Feb 28/29 → Mar 31).
 */
import { addDays, addMonthsClamped, daysBetween, parseISODate } from './dates';
import type { ID, ISODate, RecurrenceInterval, RecurringBill, Transaction } from './types';

export const INTERVAL_LABELS: Record<RecurrenceInterval, string> = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Every 3 months',
  yearly: 'Yearly',
};

function anchorDayOf(bill: Pick<RecurringBill, 'anchorDate'>): number {
  return parseISODate(bill.anchorDate)?.day ?? 1;
}

/** The due date that follows `dueDate` for this bill's schedule. */
export function nextDueAfter(bill: Pick<RecurringBill, 'interval' | 'anchorDate'>, dueDate: ISODate): ISODate {
  switch (bill.interval) {
    case 'weekly':
      return addDays(dueDate, 7);
    case 'biweekly':
      return addDays(dueDate, 14);
    case 'monthly':
      return addMonthsClamped(dueDate, 1, anchorDayOf(bill));
    case 'quarterly':
      return addMonthsClamped(dueDate, 3, anchorDayOf(bill));
    case 'yearly':
      return addMonthsClamped(dueDate, 12, anchorDayOf(bill));
  }
}

/** The due date that precedes `dueDate` (used when undoing a payment or skip). */
export function previousDueBefore(bill: Pick<RecurringBill, 'interval' | 'anchorDate'>, dueDate: ISODate): ISODate {
  switch (bill.interval) {
    case 'weekly':
      return addDays(dueDate, -7);
    case 'biweekly':
      return addDays(dueDate, -14);
    case 'monthly':
      return addMonthsClamped(dueDate, -1, anchorDayOf(bill));
    case 'quarterly':
      return addMonthsClamped(dueDate, -3, anchorDayOf(bill));
    case 'yearly':
      return addMonthsClamped(dueDate, -12, anchorDayOf(bill));
  }
}

/** Approximate monthly cost, rounded to the nearest minor unit. */
export function monthlyEquivalentMinor(bill: Pick<RecurringBill, 'interval' | 'amountMinor'>): number {
  switch (bill.interval) {
    case 'weekly':
      return Math.round((bill.amountMinor * 52) / 12);
    case 'biweekly':
      return Math.round((bill.amountMinor * 26) / 12);
    case 'monthly':
      return bill.amountMinor;
    case 'quarterly':
      return Math.round(bill.amountMinor / 3);
    case 'yearly':
      return Math.round(bill.amountMinor / 12);
  }
}

export interface Occurrence {
  billId: ID;
  dueDate: ISODate;
  amountMinor: number;
  overdue: boolean;
  /** Days from today until due (negative when overdue). */
  daysUntil: number;
}

/**
 * Expected occurrences of active bills up to `until` (inclusive), oldest first. Unpaid
 * occurrences before `today` are returned once (as the bill's next due date) and flagged
 * overdue.
 */
export function upcomingOccurrences(bills: readonly RecurringBill[], today: ISODate, until: ISODate, maxPerBill = 12): Occurrence[] {
  const result: Occurrence[] = [];
  for (const bill of bills) {
    if (bill.status !== 'active') continue;
    let due = bill.nextDueDate;
    let count = 0;
    while (due <= until && count < maxPerBill) {
      result.push({ billId: bill.id, dueDate: due, amountMinor: bill.amountMinor, overdue: due < today, daysUntil: daysBetween(today, due) });
      due = nextDueAfter(bill, due);
      count += 1;
    }
  }
  return result.sort((a, b) => (a.dueDate === b.dueDate ? a.amountMinor - b.amountMinor : a.dueDate < b.dueDate ? -1 : 1));
}

export interface MarkPaidInput {
  paidDate: ISODate;
  amountMinor: number;
  accountId: ID | null;
  /** Link an existing expense instead of creating a new transaction. */
  linkTransactionId?: ID | null;
}

export type MarkPaidPlan =
  | {
      ok: true;
      dueDate: ISODate;
      nextDueDate: ISODate;
      /** Either a new transaction to create, or the id of the existing one to link. */
      create: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'> | null;
      linkTransactionId: ID | null;
    }
  | { ok: false; error: string };

/** Validate and plan a payment for the bill's current due date without touching storage. */
export function planMarkPaid(bill: RecurringBill, existing: readonly Transaction[], input: MarkPaidInput): MarkPaidPlan {
  if (bill.status === 'cancelled') return { ok: false, error: 'This bill is cancelled. Reactivate it to record a payment.' };
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) return { ok: false, error: 'Enter an amount greater than zero.' };
  if (!parseISODate(input.paidDate)) return { ok: false, error: 'Enter a valid payment date.' };
  const dueDate = bill.nextDueDate;
  const duplicate = existing.find((t) => t.recurringId === bill.id && t.recurringDueDate === dueDate);
  if (duplicate) {
    return { ok: false, error: 'This occurrence is already marked as paid.' };
  }
  const nextDueDate = nextDueAfter(bill, dueDate);
  if (input.linkTransactionId) {
    const target = existing.find((t) => t.id === input.linkTransactionId);
    if (!target) return { ok: false, error: 'The selected transaction no longer exists.' };
    if (target.type !== 'expense') return { ok: false, error: 'Only an expense can be linked to a bill payment.' };
    if (target.recurringId && target.recurringId !== bill.id) {
      return { ok: false, error: 'That transaction is already linked to another bill.' };
    }
    if (target.recurringId === bill.id) return { ok: false, error: 'That transaction is already linked to this bill.' };
    return { ok: true, dueDate, nextDueDate, create: null, linkTransactionId: target.id };
  }
  return {
    ok: true,
    dueDate,
    nextDueDate,
    linkTransactionId: null,
    create: {
      type: 'expense',
      amountMinor: input.amountMinor,
      date: input.paidDate,
      description: bill.name,
      categoryId: bill.categoryId,
      accountId: input.accountId,
      toAccountId: null,
      notes: '',
      excluded: false,
      isDemo: bill.isDemo,
      source: 'recurring',
      importBatchId: null,
      importFingerprint: null,
      recurringId: bill.id,
      recurringDueDate: dueDate,
      goalEntryId: null,
    },
  };
}

/**
 * Expenses that might be the payment for the bill's next occurrence: same amount (±10%)
 * within 7 days of the due date, in the bill's category (or uncategorized, as bank imports
 * often are), and not already linked to a bill. A $60 restaurant meal is never suggested as
 * the payment for a $65 phone bill.
 */
export function findPaymentCandidates(bill: RecurringBill, transactions: readonly Transaction[]): Transaction[] {
  const tolerance = Math.max(Math.round(bill.amountMinor * 0.1), 100);
  return transactions
    .filter(
      (t) =>
        t.type === 'expense' &&
        !t.recurringId &&
        Math.abs(t.amountMinor - bill.amountMinor) <= tolerance &&
        (!bill.categoryId || !t.categoryId || t.categoryId === bill.categoryId) &&
        Math.abs(daysBetween(bill.nextDueDate, t.date)) <= 7,
    )
    .sort((a, b) => Math.abs(daysBetween(bill.nextDueDate, a.date)) - Math.abs(daysBetween(bill.nextDueDate, b.date)));
}

/** Payments recorded for a bill, newest due date first. */
export function paymentsForBill(billId: ID, transactions: readonly Transaction[]): Transaction[] {
  return transactions
    .filter((t) => t.recurringId === billId)
    .sort((a, b) => ((b.recurringDueDate ?? b.date) < (a.recurringDueDate ?? a.date) ? -1 : 1));
}

/**
 * A payment can be undone when it covers the occurrence right before the bill's current due
 * date — i.e. it is the most recent step of the schedule. Undoing returns the schedule to it.
 */
export function canUndoPayment(bill: RecurringBill, payment: Transaction): boolean {
  if (payment.recurringId !== bill.id || !payment.recurringDueDate) return false;
  return nextDueAfter(bill, payment.recurringDueDate) === bill.nextDueDate;
}

export function isSubscriptionCandidate(bill: RecurringBill): boolean {
  return bill.isSubscription && bill.status === 'active';
}
