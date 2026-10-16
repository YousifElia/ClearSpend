import type { Budget, Goal, GoalEntry, RecurringBill, Transaction } from '../domain/types';

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${++counter}`;
const STAMP = '2026-01-01T00:00:00.000Z';

export function makeTx(partial: Partial<Transaction> & Pick<Transaction, 'type' | 'amountMinor' | 'date'>): Transaction {
  return {
    id: nextId('tx'),
    description: 'Test transaction',
    categoryId: null,
    accountId: null,
    toAccountId: null,
    notes: '',
    excluded: false,
    isDemo: false,
    source: 'manual',
    importBatchId: null,
    importFingerprint: null,
    recurringId: null,
    recurringDueDate: null,
    goalEntryId: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...partial,
  };
}

export function makeBudget(month: string, categoryId: string, limitMinor: number): Budget {
  return { id: nextId('budget'), month, categoryId, limitMinor, isDemo: false, createdAt: STAMP, updatedAt: STAMP };
}

export function makeBill(partial: Partial<RecurringBill> & Pick<RecurringBill, 'nextDueDate'>): RecurringBill {
  return {
    id: nextId('bill'),
    name: 'Rent',
    amountMinor: 150000,
    categoryId: 'cat-housing',
    accountId: null,
    interval: 'monthly',
    anchorDate: partial.anchorDate ?? partial.nextDueDate,
    status: 'active',
    isSubscription: false,
    notes: '',
    isDemo: false,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...partial,
  };
}

export function makeGoal(partial: Partial<Goal> = {}): Goal {
  return {
    id: nextId('goal'),
    name: 'Emergency fund',
    targetMinor: 100000,
    targetDate: null,
    color: '#2F7A55',
    archived: false,
    notes: '',
    isDemo: false,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...partial,
  };
}

export function makeEntry(goalId: string, date: string, amountMinor: number, type: GoalEntry['type'] = 'contribution'): GoalEntry {
  return { id: nextId('entry'), goalId, date, type, amountMinor, note: '', transactionId: null, isDemo: false, createdAt: STAMP };
}

export const fmtCAD = (minor: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(minor / 100);
