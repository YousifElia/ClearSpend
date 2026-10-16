import { useId } from 'react';
import type { MonthPoint } from '../../domain/summary';
import type { MonthKey } from '../../domain/types';
import { cn } from '../../lib/cn';

interface TrendChartProps {
  points: MonthPoint[];
  selected: MonthKey;
  onSelect?: (month: MonthKey) => void;
  money: (minor: number) => string;
  moneyShort: (minor: number) => string;
  monthLabel: (month: MonthKey) => string;
  monthShort: (month: MonthKey) => string;
}

/**
 * Six months of spending set like a financial-page chart: every column carries its own figure
 * (no axis to decode), the selected month is inked, income sits on each column as a tick and
 * the average is a dashed rule. Columns are real buttons with full spoken descriptions, and the
 * same data is available as a table for screen readers.
 *
 * Figures always show final values. Only the geometry moves: columns and ticks ease to their new
 * height with transforms when the period changes, never through intermediate amounts.
 */
export function TrendChart({ points, selected, onSelect, money, moneyShort, monthLabel, monthShort }: TrendChartProps) {
  const tableId = useId();
  // 8% headroom so the tallest column or income tick never touches the figures above it.
  const max = Math.max(1, ...points.map((p) => Math.max(p.spendingMinor, p.incomeMinor))) * 1.08;
  const withData = points.filter((p) => p.transactionCount > 0);
  const average = withData.length > 1 ? Math.round(withData.reduce((s, p) => s + p.spendingMinor, 0) / withData.length) : 0;
  const pct = (minor: number) => (minor / max) * 100;

  return (
    <figure className="m-0">
      {/* Direct labels: one figure per column, aligned in a row so they can be read like a table. */}
      <div className="flex gap-2 sm:gap-4" aria-hidden="true">
        {points.map((p) => (
          <span
            key={p.month}
            className={cn('num flex-1 text-center text-[12px] whitespace-nowrap sm:text-[13px]', p.month === selected ? 'font-bold text-ink' : 'font-medium text-ink-3')}
          >
            {p.transactionCount > 0 ? moneyShort(p.spendingMinor) : '—'}
          </span>
        ))}
      </div>
      <div className="relative mt-2 h-40 border-b border-ink/70 sm:h-48 lg:h-60" aria-describedby={tableId}>
        {average > 0 && (
          <div className="col-move pointer-events-none absolute inset-0 z-10" style={{ transform: `translateY(${-pct(average)}%)` }} aria-hidden="true">
            <div className="absolute inset-x-0 bottom-0 border-t border-dashed border-ink-2/70">
              <span className="num absolute right-0 bottom-1 rounded-sm bg-canvas/90 px-1 text-[11px] leading-4 font-medium text-ink-2">avg {moneyShort(average)}</span>
            </div>
          </div>
        )}
        <div className="absolute inset-0 flex items-end gap-2 sm:gap-4">
          {points.map((p) => {
            const isSelected = p.month === selected;
            const height = p.spendingMinor > 0 ? Math.max(pct(p.spendingMinor), 1.5) : 0;
            return (
              <button
                key={p.month}
                type="button"
                onClick={() => onSelect?.(p.month)}
                aria-pressed={isSelected}
                aria-label={`${monthLabel(p.month)}: spent ${money(p.spendingMinor)}, income ${money(p.incomeMinor)}${p.transactionCount === 0 ? ', no transactions recorded' : ''}`}
                className="group relative flex h-full min-w-0 flex-1 justify-center rounded-t-sm focus-visible:outline-offset-4"
              >
                <span className="absolute inset-x-0 inset-y-0 rounded-t-sm transition-colors duration-150 group-hover:bg-subtle" aria-hidden="true" />
                <span className="relative h-full w-full max-w-14" aria-hidden="true">
                  <span
                    className={cn('col-grow absolute inset-0 origin-bottom', isSelected ? 'bg-bar-selected' : 'bg-bar group-hover:bg-ink-2')}
                    style={{ transform: `scaleY(${height / 100})` }}
                  />
                  {p.incomeMinor > 0 && (
                    <span className="col-move absolute -inset-x-1.5 inset-y-0" style={{ transform: `translateY(${-pct(p.incomeMinor)}%)` }}>
                      <span className="absolute inset-x-0 -bottom-[1.5px] h-[3px] rounded-full bg-accent ring-2 ring-canvas" />
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex gap-2 sm:gap-4" aria-hidden="true">
        {points.map((p) => (
          <span key={p.month} className={cn('flex-1 text-center text-[12px]', p.month === selected ? 'font-semibold text-ink' : 'text-ink-3')}>
            {monthShort(p.month)}
          </span>
        ))}
      </div>
      <figcaption className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px] text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 bg-bar-selected" aria-hidden="true" /> Spending, selected month
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 bg-bar" aria-hidden="true" /> Other months
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[3px] w-3.5 rounded-full bg-accent" aria-hidden="true" /> Income
        </span>
        {average > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3.5 border-t border-dashed border-ink-2" aria-hidden="true" /> Average spending
          </span>
        )}
      </figcaption>
      <table id={tableId} className="sr-only">
        <caption>Spending and income by month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Spending</th>
            <th scope="col">Income</th>
            <th scope="col">Net</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.month}>
              <th scope="row">{monthLabel(p.month)}</th>
              <td>{money(p.spendingMinor)}</td>
              <td>{money(p.incomeMinor)}</td>
              <td>{money(p.netMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
