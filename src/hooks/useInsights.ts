import { useMemo } from 'react';
import { generateInsights } from '../domain/insights/engine';
import type { Insight, InsightContext } from '../domain/insights/types';
import type { MonthKey } from '../domain/types';
import { useData } from './useData';
import { useFormat } from './useFormat';
import { useToday } from './useToday';

export function useInsightContext(month: MonthKey): InsightContext {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  return useMemo(
    () => ({
      month,
      today,
      transactions: data.transactions,
      byMonth: data.byMonth,
      categories: data.categories,
      budgets: data.budgets,
      recurring: data.recurring,
      goals: data.goals,
      goalEntries: data.goalEntries,
      settings: data.settings,
      fmt: (m: number) => fmt.money(m),
      formatDate: fmt.date,
      categoryName: (k) => fmt.categoryName(k),
    }),
    [month, today, data.transactions, data.byMonth, data.categories, data.budgets, data.recurring, data.goals, data.goalEntries, data.settings, fmt],
  );
}

export function useInsights(month: MonthKey): Insight[] {
  const ctx = useInsightContext(month);
  return useMemo(() => generateInsights(ctx), [ctx]);
}
