import { addDays, isValidISODate, monthRange, shiftMonth, monthKeyOf } from '../../domain/dates';
import { minorToDecimalString } from '../../domain/money';
import type { Category, ID, ISODate, Transaction, TransactionType } from '../../domain/types';

export type SortOrder = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

export interface TransactionFilters {
  q: string;
  type: 'all' | TransactionType;
  category: 'all' | 'uncategorized' | ID;
  account: 'all' | 'none' | ID;
  from: ISODate | '';
  to: ISODate | '';
  sort: SortOrder;
}

export const DEFAULT_FILTERS: TransactionFilters = { q: '', type: 'all', category: 'all', account: 'all', from: '', to: '', sort: 'date-desc' };

const SORTS: SortOrder[] = ['date-desc', 'date-asc', 'amount-desc', 'amount-asc'];

export function filtersFromParams(params: URLSearchParams): TransactionFilters {
  const type = params.get('type');
  const sort = params.get('sort');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  return {
    q: (params.get('q') ?? '').slice(0, 100),
    type: type === 'income' || type === 'expense' || type === 'transfer' || type === 'refund' ? type : 'all',
    category: params.get('category') || 'all',
    account: params.get('account') || 'all',
    from: isValidISODate(from) ? from : '',
    to: isValidISODate(to) ? to : '',
    sort: SORTS.includes(sort as SortOrder) ? (sort as SortOrder) : 'date-desc',
  };
}

export function filtersToParams(filters: TransactionFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.type !== 'all') params.set('type', filters.type);
  if (filters.category !== 'all') params.set('category', filters.category);
  if (filters.account !== 'all') params.set('account', filters.account);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.sort !== 'date-desc') params.set('sort', filters.sort);
  return params;
}

export function hasActiveFilters(filters: TransactionFilters): boolean {
  return filters.q !== '' || filters.type !== 'all' || filters.category !== 'all' || filters.account !== 'all' || filters.from !== '' || filters.to !== '';
}

export type PeriodPreset = 'all' | 'this-month' | 'last-month' | 'last-90' | 'this-year' | 'custom';

export function presetRange(preset: PeriodPreset, today: ISODate): { from: ISODate | ''; to: ISODate | '' } {
  const month = monthKeyOf(today);
  const fromRange = (r: { start: ISODate; end: ISODate }) => ({ from: r.start, to: r.end });
  switch (preset) {
    case 'this-month':
      return fromRange(monthRange(month));
    case 'last-month':
      return fromRange(monthRange(shiftMonth(month, -1)));
    case 'last-90':
      return { from: addDays(today, -89), to: today };
    case 'this-year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    default:
      return { from: '', to: '' };
  }
}

export function detectPreset(from: string, to: string, today: ISODate): PeriodPreset {
  if (!from && !to) return 'all';
  for (const preset of ['this-month', 'last-month', 'last-90', 'this-year'] as const) {
    const range = presetRange(preset, today);
    if (range.from === from && range.to === to) return preset;
  }
  return 'custom';
}

/** Search matches description, notes, category name, or an exact amount like "24.50". */
export function applyFilters(transactions: readonly Transaction[], filters: TransactionFilters, categoriesById: Map<ID, Category>): Transaction[] {
  const query = filters.q.trim().toLowerCase();
  const amountQuery = /^\$?\d+(\.\d{1,2})?$/.test(query) ? query.replace('$', '') : null;
  const result = transactions.filter((t) => {
    if (filters.type !== 'all' && t.type !== filters.type) return false;
    if (filters.category === 'uncategorized') {
      if (t.categoryId !== null || t.type === 'transfer') return false;
    } else if (filters.category !== 'all' && t.categoryId !== filters.category) return false;
    if (filters.account === 'none') {
      if (t.accountId !== null || t.toAccountId !== null) return false;
    } else if (filters.account !== 'all' && t.accountId !== filters.account && t.toAccountId !== filters.account) return false;
    if (filters.from && t.date < filters.from) return false;
    if (filters.to && t.date > filters.to) return false;
    if (query) {
      const categoryName = t.categoryId ? (categoriesById.get(t.categoryId)?.name ?? '') : '';
      const haystack = `${t.description}\n${t.notes}\n${categoryName}`.toLowerCase();
      const amountMatch = amountQuery !== null && (minorToDecimalString(t.amountMinor) === Number(amountQuery).toFixed(2));
      if (!haystack.includes(query) && !amountMatch) return false;
    }
    return true;
  });
  const sorted = [...result];
  switch (filters.sort) {
    case 'date-asc':
      sorted.sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date < b.date ? -1 : 1));
      break;
    case 'amount-desc':
      sorted.sort((a, b) => b.amountMinor - a.amountMinor || (a.date < b.date ? 1 : -1));
      break;
    case 'amount-asc':
      sorted.sort((a, b) => a.amountMinor - b.amountMinor || (a.date < b.date ? 1 : -1));
      break;
    default:
      // input is already newest-first
      break;
  }
  return sorted;
}
