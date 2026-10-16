import { describe, expect, it } from 'vitest';
import { makeBill, makeTx } from '../test/factories';
import { canUndoPayment, findPaymentCandidates, monthlyEquivalentMinor, nextDueAfter, planMarkPaid, upcomingOccurrences } from './recurring';

describe('nextDueAfter', () => {
  it('keeps a bill due on the 31st on the last day of shorter months', () => {
    const bill = makeBill({ nextDueDate: '2026-01-31', anchorDate: '2026-01-31' });
    const dates: string[] = [];
    let due = bill.nextDueDate;
    for (let i = 0; i < 4; i++) {
      due = nextDueAfter(bill, due);
      dates.push(due);
    }
    expect(dates).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });

  it('handles leap years for monthly and yearly bills', () => {
    const monthly = makeBill({ nextDueDate: '2028-01-30', anchorDate: '2028-01-30' });
    expect(nextDueAfter(monthly, '2028-01-30')).toBe('2028-02-29');
    const yearly = makeBill({ nextDueDate: '2028-02-29', anchorDate: '2028-02-29', interval: 'yearly' });
    expect(nextDueAfter(yearly, '2028-02-29')).toBe('2029-02-28');
    expect(nextDueAfter(yearly, '2031-02-28')).toBe('2032-02-29');
  });

  it('steps weekly, biweekly and quarterly schedules', () => {
    expect(nextDueAfter(makeBill({ nextDueDate: '2026-12-28', interval: 'weekly' }), '2026-12-28')).toBe('2027-01-04');
    expect(nextDueAfter(makeBill({ nextDueDate: '2026-10-02', interval: 'biweekly' }), '2026-10-02')).toBe('2026-10-16');
    expect(nextDueAfter(makeBill({ nextDueDate: '2026-11-30', anchorDate: '2026-11-30', interval: 'quarterly' }), '2026-11-30')).toBe('2027-02-28');
  });
});

describe('planMarkPaid', () => {
  const bill = makeBill({ id: 'rent', nextDueDate: '2026-10-31', anchorDate: '2026-01-31', amountMinor: 150000 });

  it('creates exactly one expense for the current due date and advances the schedule', () => {
    const plan = planMarkPaid(bill, [], { paidDate: '2026-10-30', amountMinor: 150000, accountId: 'chequing' });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.dueDate).toBe('2026-10-31');
    expect(plan.nextDueDate).toBe('2026-11-30');
    expect(plan.create).toMatchObject({ type: 'expense', amountMinor: 150000, recurringId: 'rent', recurringDueDate: '2026-10-31', date: '2026-10-30' });
  });

  it('refuses to pay the same occurrence twice', () => {
    const paid = makeTx({ type: 'expense', amountMinor: 150000, date: '2026-10-30', recurringId: 'rent', recurringDueDate: '2026-10-31' });
    const plan = planMarkPaid(bill, [paid], { paidDate: '2026-10-30', amountMinor: 150000, accountId: null });
    expect(plan).toEqual({ ok: false, error: 'This occurrence is already marked as paid.' });
  });

  it('can link an existing expense instead of creating a duplicate', () => {
    const existing = makeTx({ id: 'bank-row', type: 'expense', amountMinor: 150000, date: '2026-10-31' });
    const plan = planMarkPaid(bill, [existing], { paidDate: '2026-10-31', amountMinor: 150000, accountId: null, linkTransactionId: 'bank-row' });
    expect(plan.ok && plan.create === null && plan.linkTransactionId).toBe('bank-row');
  });

  it('rejects invalid amounts, cancelled bills and wrong link targets', () => {
    expect(planMarkPaid(bill, [], { paidDate: '2026-10-30', amountMinor: 0, accountId: null }).ok).toBe(false);
    expect(planMarkPaid({ ...bill, status: 'cancelled' }, [], { paidDate: '2026-10-30', amountMinor: 1, accountId: null }).ok).toBe(false);
    const income = makeTx({ id: 'inc', type: 'income', amountMinor: 150000, date: '2026-10-31' });
    expect(planMarkPaid(bill, [income], { paidDate: '2026-10-31', amountMinor: 1, accountId: null, linkTransactionId: 'inc' }).ok).toBe(false);
  });
});

describe('payment helpers', () => {
  it('only allows undoing the most recent payment', () => {
    const bill = makeBill({ id: 'b', nextDueDate: '2026-11-15', anchorDate: '2026-01-15' });
    const latest = makeTx({ type: 'expense', amountMinor: 1, date: '2026-10-15', recurringId: 'b', recurringDueDate: '2026-10-15' });
    const older = makeTx({ type: 'expense', amountMinor: 1, date: '2026-09-15', recurringId: 'b', recurringDueDate: '2026-09-15' });
    expect(canUndoPayment(bill, latest)).toBe(true);
    expect(canUndoPayment(bill, older)).toBe(false);
  });

  it('finds likely matching expenses near the due date', () => {
    const bill = makeBill({ nextDueDate: '2026-10-15', amountMinor: 6500 });
    const match = makeTx({ type: 'expense', amountMinor: 6500, date: '2026-10-16' });
    const tooFar = makeTx({ type: 'expense', amountMinor: 6500, date: '2026-10-30' });
    const wrongAmount = makeTx({ type: 'expense', amountMinor: 20000, date: '2026-10-15' });
    expect(findPaymentCandidates(bill, [tooFar, wrongAmount, match]).map((t) => t.id)).toEqual([match.id]);
  });

  it('computes monthly equivalents', () => {
    expect(monthlyEquivalentMinor({ interval: 'yearly', amountMinor: 12000 })).toBe(1000);
    expect(monthlyEquivalentMinor({ interval: 'weekly', amountMinor: 1200 })).toBe(5200);
    expect(monthlyEquivalentMinor({ interval: 'biweekly', amountMinor: 1200 })).toBe(2600);
    expect(monthlyEquivalentMinor({ interval: 'quarterly', amountMinor: 3000 })).toBe(1000);
  });
});

describe('upcomingOccurrences', () => {
  it('lists expected bills chronologically, flags overdue ones, and skips paused bills', () => {
    const rent = makeBill({ id: 'rent', nextDueDate: '2026-10-10', amountMinor: 150000 });
    const phone = makeBill({ id: 'phone', nextDueDate: '2026-10-20', amountMinor: 6500 });
    const paused = makeBill({ id: 'gym', nextDueDate: '2026-10-18', status: 'paused' });
    const result = upcomingOccurrences([phone, rent, paused], '2026-10-15', '2026-11-15');
    expect(result.map((o) => `${o.billId}:${o.dueDate}`)).toEqual(['rent:2026-10-10', 'phone:2026-10-20', 'rent:2026-11-10']);
    expect(result[0]!.overdue).toBe(true);
    expect(result[1]!.daysUntil).toBe(5);
  });
});

describe('payment candidates respect the bill’s category', () => {
  it('never suggests a restaurant meal as the phone bill', () => {
    const bill = makeBill({ nextDueDate: '2026-10-13', amountMinor: 6500, categoryId: 'cat-bills' });
    const dinner = makeTx({ type: 'expense', amountMinor: 6000, date: '2026-10-13', categoryId: 'cat-dining' });
    const imported = makeTx({ type: 'expense', amountMinor: 6500, date: '2026-10-14', categoryId: null, description: 'ROGERS' });
    const categorized = makeTx({ type: 'expense', amountMinor: 6500, date: '2026-10-12', categoryId: 'cat-bills' });
    expect(findPaymentCandidates(bill, [dinner, imported, categorized]).map((t) => t.id).sort()).toEqual([imported.id, categorized.id].sort());
  });
});
