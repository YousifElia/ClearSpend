import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { UNCATEGORIZED, type CategoryKey } from '../../domain/summary';
import type { Category } from '../../domain/types';
import { CategoryIcon, UNCATEGORIZED_COLOR } from '../ui/CategoryIcon';

export interface BreakdownRow {
  key: CategoryKey;
  amountMinor: number;
  budgetMinor?: number;
  to: string;
}

interface Props {
  rows: BreakdownRow[];
  total: number;
  categoriesById: Map<string, Category>;
  money: (minor: number) => string;
  categoryName: (key: CategoryKey) => string;
  limit?: number;
}

/** Ranked horizontal bars: easier to compare than a pie, and every row links to its transactions. */
export function CategoryBreakdown({ rows, total, categoriesById, money, categoryName, limit = 6 }: Props) {
  const visible = rows.slice(0, limit);
  const rest = rows.slice(limit);
  const restTotal = rest.reduce((s, r) => s + r.amountMinor, 0);
  const max = Math.max(1, ...visible.map((r) => Math.max(r.amountMinor, r.budgetMinor ?? 0)));
  return (
    <ul className="divide-y divide-line">
      {visible.map((row) => {
        const category = row.key === UNCATEGORIZED ? undefined : categoriesById.get(row.key);
        const color = category?.color ?? UNCATEGORIZED_COLOR;
        const pct = total > 0 ? Math.round((row.amountMinor / total) * 100) : 0;
        const over = row.budgetMinor !== undefined && row.amountMinor > row.budgetMinor;
        return (
          <li key={row.key}>
            <Link to={row.to} className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-subtle">
              <CategoryIcon icon={category?.icon ?? 'tag'} color={color} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-semibold">{categoryName(row.key)}</span>
                  <span className="num shrink-0 font-semibold">
                    {money(row.amountMinor)}
                    <span className="ml-2 inline-block w-9 text-right text-[12px] font-medium text-ink-3">{pct}%</span>
                  </span>
                </div>
                <div className="relative mt-2 h-1.5" aria-hidden="true">
                  <div className="absolute inset-0 overflow-hidden rounded-full bg-sunken">
                    <div
                      className="bar-grow h-full w-full origin-left"
                      style={{ transform: `scaleX(${row.amountMinor / max})`, backgroundColor: over ? 'var(--cs-danger)' : color }}
                    />
                  </div>
                  {row.budgetMinor !== undefined && (
                    <div className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-ink" style={{ left: `calc(${Math.min(100, (row.budgetMinor / max) * 100)}% - 1px)` }} />
                  )}
                </div>
                {row.budgetMinor !== undefined && (
                  <p className="num mt-1.5 text-[12px] text-ink-3">
                    {over ? <span className="font-semibold text-danger">{money(row.amountMinor - row.budgetMinor)} over</span> : `${money(row.budgetMinor - row.amountMinor)} left`} of{' '}
                    {money(row.budgetMinor)} budget
                  </p>
                )}
              </div>
              <ChevronRight className="size-4 shrink-0 text-ink-3 opacity-40 transition-opacity group-hover:opacity-100" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
      {rest.length > 0 && (
        <li className="flex items-center justify-between py-3 text-sm text-ink-2">
          <span>
            {rest.length} other {rest.length === 1 ? 'category' : 'categories'}
          </span>
          <span className="num font-medium">{money(restTotal)}</span>
        </li>
      )}
    </ul>
  );
}
