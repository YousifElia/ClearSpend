import Papa from 'papaparse';
import { minorToDecimalString } from './money';
import type { Account, Category, Transaction } from './types';

export const EXPORT_COLUMNS = [
  'Date',
  'Type',
  'Description',
  'Amount',
  'Signed Amount',
  'Currency',
  'Category',
  'Account',
  'To Account',
  'Notes',
  'Excluded',
  'Source',
  'ID',
] as const;

/**
 * Spreadsheet apps execute cells that start with = + - @ as formulas. Prefix text fields
 * with an apostrophe so an exported description can never run as a formula.
 */
export function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/**
 * CSV export of transactions, oldest first. `Signed Amount` is negative for expenses and empty
 * for transfers (which are neither income nor spending). ClearSpend's importer can read this
 * file back using the Type column.
 */
export function transactionsToCsv(
  transactions: readonly Transaction[],
  categories: readonly Category[],
  accounts: readonly Account[],
  currency: string,
): string {
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const sorted = [...transactions].sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date < b.date ? -1 : 1));
  const data = sorted.map((t) => [
    t.date,
    t.type,
    neutralizeFormula(t.description),
    minorToDecimalString(t.amountMinor),
    t.type === 'transfer' ? '' : minorToDecimalString(t.type === 'expense' ? -t.amountMinor : t.amountMinor), // income and refunds are money in
    currency,
    neutralizeFormula(t.categoryId ? (categoryNames.get(t.categoryId) ?? '') : ''),
    neutralizeFormula(t.accountId ? (accountNames.get(t.accountId) ?? '') : ''),
    neutralizeFormula(t.toAccountId ? (accountNames.get(t.toAccountId) ?? '') : ''),
    neutralizeFormula(t.notes),
    t.excluded ? 'yes' : 'no',
    t.source,
    t.id,
  ]);
  return Papa.unparse({ fields: [...EXPORT_COLUMNS], data }, { quotes: false, newline: '\r\n' });
}
