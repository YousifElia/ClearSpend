import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { isValidMonthKey, monthKeyOf } from '../domain/dates';
import type { MonthKey } from '../domain/types';
import { useToday } from './useToday';

/** The selected reporting month, kept in the URL (`?month=YYYY-MM`) so links and refreshes keep it. */
export function useMonthParam(): [MonthKey, (month: MonthKey) => void, MonthKey] {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const current = monthKeyOf(today);
  const raw = params.get('month');
  const month = isValidMonthKey(raw) ? raw : current;
  const setMonth = useCallback(
    (next: MonthKey) => {
      setParams(
        (prev) => {
          const copy = new URLSearchParams(prev);
          if (next === current) copy.delete('month');
          else copy.set('month', next);
          return copy;
        },
        { replace: true },
      );
    },
    [setParams, current],
  );
  return [month, setMonth, current];
}
