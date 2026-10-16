/** Builders for in-app links used by insights and summaries (kept pure so the domain stays UI-free). */
import { monthRange } from './dates';
import type { ID, ISODate, MonthKey, TransactionType } from './types';

export interface TransactionLinkFilter {
  category?: ID | 'uncategorized';
  from?: ISODate;
  to?: ISODate;
  type?: TransactionType;
  q?: string;
}

export function transactionsLink(filter: TransactionLinkFilter): string {
  const params = new URLSearchParams();
  if (filter.q) params.set('q', filter.q);
  if (filter.type) params.set('type', filter.type);
  if (filter.category) params.set('category', filter.category);
  if (filter.from) params.set('from', filter.from);
  if (filter.to) params.set('to', filter.to);
  const query = params.toString();
  return query ? `/transactions?${query}` : '/transactions';
}

export function monthTransactionsLink(month: MonthKey, filter: Omit<TransactionLinkFilter, 'from' | 'to'> = {}): string {
  const range = monthRange(month);
  return transactionsLink({ ...filter, from: range.start, to: range.end });
}

export function budgetsLink(month: MonthKey): string {
  return `/budgets?month=${month}`;
}
