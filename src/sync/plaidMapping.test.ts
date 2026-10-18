/**
 * Plaid → ClearSpend conversion used by the `plaid` Edge Function (supabase/functions/_shared/plaidMapping.ts).
 * Every record it produces must be a valid ClearSpend record, and bank account balances must come out
 * equal to the bank's through ClearSpend's own balance calculation. All data is synthetic.
 */
import { describe, expect, it } from 'vitest';
import {
  bankAccountId,
  bankTransactionId,
  classify,
  planWrites,
  toAccountRecord,
  toTransactionRecord,
  type PlaidAccount,
  type PlaidTransaction,
  type StoredRecord,
} from '../../supabase/functions/_shared/plaidMapping';
import { computeTrackedBalances } from '../domain/accounts';
import { accountRecordSchema, transactionRecordSchema } from '../domain/schemas';
import type { Account, Transaction } from '../domain/types';

const NOW = '2026-10-16T12:00:00.000Z';
const LATER = '2026-10-17T12:00:00.000Z';

const tx = (id: string, amount: number, primary: string, detailed: string, extra: Partial<PlaidTransaction> = {}): PlaidTransaction => ({
  transaction_id: id,
  account_id: 'acc-chq',
  amount,
  iso_currency_code: 'CAD',
  date: '2026-10-10',
  name: `SYNTHETIC ${id}`,
  merchant_name: `Merchant ${id}`,
  pending: false,
  personal_finance_category: { primary, detailed },
  ...extra,
});

const chequing: PlaidAccount = { account_id: 'acc-chq', name: 'Chequing', mask: '0000', type: 'depository', subtype: 'checking', balances: { current: 1000, iso_currency_code: 'CAD' } };
const card: PlaidAccount = { account_id: 'acc-card', name: 'Visa', mask: '3333', type: 'credit', subtype: 'credit card', balances: { current: 250.5, iso_currency_code: 'CAD' } };

describe('classifying bank transactions', () => {
  it('turns outflows into expenses in the matching category', () => {
    expect(classify(tx('a', 42.11, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES'))).toEqual({ type: 'expense', categoryId: 'cat-groceries', excluded: false });
    expect(classify(tx('b', 18, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_RESTAURANT'))).toEqual({ type: 'expense', categoryId: 'cat-dining', excluded: false });
    expect(classify(tx('c', 1600, 'RENT_AND_UTILITIES', 'RENT_AND_UTILITIES_RENT')).categoryId).toBe('cat-housing');
    expect(classify(tx('d', 80, 'RENT_AND_UTILITIES', 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY')).categoryId).toBe('cat-bills');
    expect(classify(tx('e', 5, 'SOMETHING_NEW', 'SOMETHING_NEW_OTHER')).categoryId).toBe('cat-other');
  });

  it('turns paycheques into income and money back from a merchant into refunds', () => {
    expect(classify(tx('p', -2500, 'INCOME', 'INCOME_WAGES'))).toEqual({ type: 'income', categoryId: 'cat-employment', excluded: false });
    expect(classify(tx('i', -3.2, 'INCOME', 'INCOME_INTEREST_EARNED')).categoryId).toBe('cat-investment');
    expect(classify(tx('r', -15, 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES'))).toEqual({ type: 'refund', categoryId: 'cat-shopping', excluded: false });
  });

  it('keeps moves between your own accounts out of reports', () => {
    expect(classify(tx('t', 500, 'TRANSFER_OUT', 'TRANSFER_OUT_SAVINGS'))).toEqual({ type: 'expense', categoryId: null, excluded: true });
    expect(classify(tx('t2', -500, 'TRANSFER_IN', 'TRANSFER_IN_ACCOUNT_TRANSFER'))).toEqual({ type: 'income', categoryId: null, excluded: true });
    expect(classify(tx('cc', 300, 'LOAN_PAYMENTS', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT')).excluded).toBe(true);
    expect(classify(tx('loan', 300, 'LOAN_PAYMENTS', 'LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT'))).toEqual({ type: 'expense', categoryId: 'cat-debt', excluded: false });
  });

  it('keeps payments arriving on a loan account, and borrowed money, out of income and refunds', () => {
    // As Plaid Sandbox reports them: the loan side of a payment is money in, categorized as a loan payment.
    expect(classify(tx('l-in', -250, 'LOAN_PAYMENTS', 'LOAN_PAYMENTS_MORTGAGE_PAYMENT'))).toEqual({ type: 'income', categoryId: null, excluded: true });
    expect(classify(tx('l-in2', -250, 'LOAN_PAYMENTS', 'LOAN_PAYMENTS_OTHER_PAYMENT'))).toEqual({ type: 'income', categoryId: null, excluded: true });
    expect(classify(tx('disb', -5000, 'LOAN_DISBURSEMENTS', 'LOAN_DISBURSEMENTS_OTHER_DISBURSEMENT'))).toEqual({ type: 'income', categoryId: null, excluded: true });
  });
});

describe('bank transaction records', () => {
  it('produces valid ClearSpend transactions linked to the bank account', () => {
    for (const t of [tx('a', 42.11, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES'), tx('p', -2500, 'INCOME', 'INCOME_WAGES'), tx('t', 500, 'TRANSFER_OUT', 'TRANSFER_OUT_SAVINGS')]) {
      const record = toTransactionRecord(t, undefined, NOW, 'CAD')!;
      expect(transactionRecordSchema.parse(record)).toBeTruthy();
      expect(record).toMatchObject({ id: bankTransactionId(t.transaction_id), accountId: bankAccountId('acc-chq'), source: 'bank', isDemo: false });
    }
    expect(toTransactionRecord(tx('a', 42.11, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES'), undefined, NOW, 'CAD')).toMatchObject({ amountMinor: 4211, description: 'Merchant a' });
  });

  it('skips pending transactions until they post', () => {
    expect(toTransactionRecord(tx('pend', 9, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE', { pending: true }), undefined, NOW, 'CAD')).toBeNull();
  });

  it('notes a currency different from the one ClearSpend displays', () => {
    expect(toTransactionRecord(tx('usd', 10, 'TRAVEL', 'TRAVEL_FLIGHTS', { iso_currency_code: 'USD' }), undefined, NOW, 'CAD')?.notes).toMatch(/Bank amount in USD/);
  });

  it('keeps your own changes when the bank updates a transaction, and keeps deletions', () => {
    const first = toTransactionRecord(tx('a', 42.11, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES'), undefined, NOW, 'CAD')!;
    expect(first).toMatchObject({ createdAt: NOW, updatedAt: NOW });
    // Editing in the app moves updatedAt on, as every edit does (src/data/transactions.ts).
    const EDITED = '2026-10-16T18:00:00.000Z';
    const edited: StoredRecord = { deleted: false, data: { ...first, categoryId: 'cat-dining', description: 'Lunch with Sam', notes: 'mine', excluded: true, updatedAt: EDITED } };
    const updated = toTransactionRecord(tx('a', 44, 'TRANSFER_OUT', 'TRANSFER_OUT_SAVINGS', { date: '2026-10-11' }), edited, LATER, 'CAD')!;
    expect(updated).toMatchObject({ categoryId: 'cat-dining', description: 'Lunch with Sam', notes: 'mine', excluded: true, amountMinor: 4400, date: '2026-10-11', createdAt: NOW, updatedAt: EDITED });
    expect(transactionRecordSchema.parse(updated)).toBeTruthy();
    expect(toTransactionRecord(tx('a', 44, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES'), { deleted: true, data: null }, LATER, 'CAD')).toBeNull();
  });

  it('keeps the type you chose when the bank updates a transaction you edited', () => {
    const refund = toTransactionRecord(tx('r', -15, 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE'), undefined, NOW, 'CAD')!;
    expect(refund).toMatchObject({ type: 'refund', categoryId: 'cat-shopping' });
    const edited: StoredRecord = { deleted: false, data: { ...refund, type: 'income', categoryId: 'cat-other-income', updatedAt: '2026-10-16T18:00:00.000Z' } };
    const updated = toTransactionRecord(tx('r', -15.5, 'GENERAL_SERVICES', 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES', { date: '2026-10-12' }), edited, LATER, 'CAD')!;
    expect(updated).toMatchObject({ type: 'income', categoryId: 'cat-other-income', amountMinor: 1550, date: '2026-10-12' });
    expect(transactionRecordSchema.parse(updated)).toBeTruthy();
  });

  it('follows the bank’s new category for a transaction you haven’t edited', () => {
    // As seen in Plaid's Sandbox: first sent as a transfer, re-sent seconds later as a grocery purchase.
    const first = toTransactionRecord(tx('g', 48.25, 'TRANSFER_OUT', 'TRANSFER_OUT_ACCOUNT_TRANSFER', { name: 'CARD PURCHASE 1234', merchant_name: null }), undefined, NOW, 'CAD')!;
    expect(first).toMatchObject({ type: 'expense', categoryId: null, excluded: true });
    const regrouped = toTransactionRecord(tx('g', 48.25, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES', { merchant_name: 'Synthetic Grocer' }), { deleted: false, data: first }, LATER, 'CAD')!;
    expect(regrouped).toMatchObject({ type: 'expense', categoryId: 'cat-groceries', excluded: false, notes: '', description: 'Synthetic Grocer', createdAt: NOW, updatedAt: NOW });
    expect(transactionRecordSchema.parse(regrouped)).toBeTruthy();
    // And the other way: a purchase the bank later recognizes as a card payment leaves spending.
    const payment = toTransactionRecord(tx('g', 48.25, 'LOAN_PAYMENTS', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'), { deleted: false, data: regrouped }, LATER, 'CAD')!;
    expect(payment).toMatchObject({ categoryId: null, excluded: true });
  });
});

describe('bank accounts', () => {
  it('sets the opening balance so ClearSpend’s tracked balance equals the bank’s', () => {
    const plan = planWrites({
      added: [tx('a', 42.11, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES'), tx('p', -2500, 'INCOME', 'INCOME_WAGES'), tx('c1', 60, 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_OTHER', { account_id: 'acc-card' })],
      modified: [],
      removed: [],
      accounts: [chequing, card],
      institutionName: 'Synthetic Bank',
      stored: new Map(),
      displayCurrency: 'CAD',
      now: NOW,
    });
    const accounts = plan.filter((w) => w.table_name === 'accounts').map((w) => accountRecordSchema.parse(w.data) as Account);
    const transactions = plan.filter((w) => w.table_name === 'transactions').map((w) => transactionRecordSchema.parse(w.data) as Transaction);
    const balances = computeTrackedBalances(accounts, transactions);
    expect(balances.get(bankAccountId('acc-chq'))).toBe(100_000);
    expect(balances.get(bankAccountId('acc-card'))).toBe(-25_050); // money owed on the card
    expect(accounts.find((a) => a.id === bankAccountId('acc-card'))).toMatchObject({ name: 'Synthetic Bank Visa ••3333', type: 'credit' });
  });

  it('leaves an account alone once you have edited it', () => {
    const managed = toAccountRecord(chequing, 'Synthetic Bank', undefined, [], NOW)!;
    const edited: StoredRecord = { deleted: false, data: { ...managed, name: 'My main account', updatedAt: LATER } };
    expect(toAccountRecord(chequing, 'Synthetic Bank', edited, [], LATER)).toBeNull();
  });
});

describe('a refresh', () => {
  it('writes deletions the bank reports only for transactions that exist, and repeats safely', () => {
    const added = [tx('a', 42.11, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES')];
    const first = planWrites({ added, modified: [], removed: [], accounts: [chequing], institutionName: 'Synthetic Bank', stored: new Map(), displayCurrency: 'CAD', now: NOW });
    const stored = new Map(first.map((w) => [w.record_id, { data: w.data, deleted: w.deleted }]));

    // The same changes again: same ids and the same content, so nothing is duplicated.
    const again = planWrites({ added, modified: [], removed: [], accounts: [chequing], institutionName: 'Synthetic Bank', stored, displayCurrency: 'CAD', now: NOW });
    expect(again.map((w) => w.record_id).sort()).toEqual(first.map((w) => w.record_id).sort());
    expect(again).toEqual(first);

    const removal = planWrites({ added: [], modified: [], removed: [{ transaction_id: 'a' }, { transaction_id: 'never-seen' }], accounts: [], institutionName: null, stored, displayCurrency: 'CAD', now: LATER });
    expect(removal).toEqual([{ table_name: 'transactions', record_id: bankTransactionId('a'), data: null, deleted: true }]);
  });
});
