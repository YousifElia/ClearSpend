import { useCallback, useMemo } from 'react';
import { formatDate, formatDayHeading, formatMonth, formatShortDate } from '../domain/dates';
import { formatMoney, formatMoneyShort, formatPercent, type FormatMoneyOptions } from '../domain/money';
import { UNCATEGORIZED, type CategoryKey } from '../domain/summary';
import type { ISODate, MonthKey } from '../domain/types';
import { useData } from './useData';
import { UNCATEGORIZED_COLOR } from '../components/ui/CategoryIcon';

/** Formatters bound to the person's currency, locale and date preferences. */
export function useFormat() {
  const { settings, categoriesById } = useData();
  const { currency, locale, dateFormat } = settings;

  const money = useCallback((minor: number, options?: FormatMoneyOptions) => formatMoney(minor, currency, locale, options), [currency, locale]);
  const moneyShort = useCallback((minor: number) => formatMoneyShort(minor, currency, locale), [currency, locale]);
  const date = useCallback((iso: ISODate) => formatDate(iso, dateFormat, locale), [dateFormat, locale]);
  const shortDate = useCallback((iso: ISODate) => formatShortDate(iso, locale), [locale]);
  const dayHeading = useCallback((iso: ISODate) => formatDayHeading(iso, locale), [locale]);
  const month = useCallback((key: MonthKey, style: 'long' | 'short' = 'long') => formatMonth(key, locale, style), [locale]);
  const percent = useCallback((value: number | null) => formatPercent(value, locale), [locale]);
  const categoryName = useCallback(
    (key: CategoryKey | null | undefined) => {
      if (!key || key === UNCATEGORIZED) return 'Uncategorized';
      const category = categoriesById.get(key);
      if (!category) return 'Deleted category';
      return category.archived ? `${category.name} (archived)` : category.name;
    },
    [categoriesById],
  );
  const categoryColor = useCallback((key: CategoryKey | null | undefined) => (key && key !== UNCATEGORIZED ? categoriesById.get(key)?.color : undefined) ?? UNCATEGORIZED_COLOR, [categoriesById]);

  return useMemo(
    () => ({ money, moneyShort, date, shortDate, dayHeading, month, percent, categoryName, categoryColor, currency, locale }),
    [money, moneyShort, date, shortDate, dayHeading, month, percent, categoryName, categoryColor, currency, locale],
  );
}

export type Formatters = ReturnType<typeof useFormat>;
