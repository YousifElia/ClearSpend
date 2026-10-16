import { useMemo } from 'react';
import type { LearningData } from '../domain/learning';
import { useData } from './useData';
import { useFormat } from './useFormat';
import { useToday } from './useToday';

/** The person's records, shaped for lesson personalization. */
export function useLearningData(): LearningData {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  return useMemo(
    () => ({
      today,
      transactions: data.transactions,
      byMonth: data.byMonth,
      budgets: data.budgets,
      recurring: data.recurring,
      goals: data.goals,
      goalEntries: data.goalEntries,
      accounts: data.accounts,
      locale: data.settings.locale,
      fmt: (m: number) => fmt.money(m),
      formatDate: fmt.date,
      categoryName: (k) => fmt.categoryName(k),
    }),
    [today, data.transactions, data.byMonth, data.budgets, data.recurring, data.goals, data.goalEntries, data.accounts, data.settings.locale, fmt],
  );
}
