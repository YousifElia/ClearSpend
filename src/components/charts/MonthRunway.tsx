import type { CSSProperties } from 'react';
import { cn } from '../../lib/cn';

interface MonthRunwayProps {
  /** Sum of this month's budget limits. */
  limitMinor: number;
  /** Recorded spending in budgeted categories. */
  spentMinor: number;
  /** Bills still expected this month in budgeted categories — an estimate, 0 when not applicable. */
  expectedBillsMinor: number;
  /** Where an even month would be by today (current month only). */
  paceMinor: number | null;
  /** Spending in categories without a budget (reported, not drawn). */
  unbudgetedMinor: number;
  money: (minor: number) => string;
}

/** A clipped layer: the band from `start` to `end` (fractions of the bar), revealed without distortion. */
function band(start: number, end: number): CSSProperties {
  const s = Math.max(0, Math.min(1, start)) * 100;
  const e = Math.max(0, Math.min(1, end)) * 100;
  // --s lets the entrance start each band at zero width from its own left edge.
  return { clipPath: `inset(0 ${100 - e}% 0 ${s}%)`, '--s': `${s}%` } as CSSProperties;
}

/**
 * The month as a runway: one bar for the whole budget showing what's been spent, what bills are
 * still expected (hatched, because it's an estimate), what's left, and where an even month would
 * be today. The bar is decorative; every figure it shows is also written out in the legend.
 */
export function MonthRunway({ limitMinor, spentMinor, expectedBillsMinor, paceMinor, unbudgetedMinor, money }: MonthRunwayProps) {
  const scale = Math.max(1, limitMinor, spentMinor + expectedBillsMinor);
  const spentIn = Math.min(spentMinor, limitMinor);
  const over = Math.max(0, spentMinor - limitMinor);
  const remaining = limitMinor - spentMinor;
  const afterBills = remaining - expectedBillsMinor;
  const f = (minor: number) => minor / scale;
  const pace = paceMinor !== null && paceMinor > 0 && paceMinor < limitMinor ? f(paceMinor) : null;

  return (
    <div>
      <div className="relative h-4" aria-hidden="true">
        <div className="absolute inset-0 overflow-hidden rounded-full bg-sunken ring-1 ring-line ring-inset">
          <div className="runway-band absolute inset-0 bg-forest dark:bg-lime" style={band(0, f(spentIn))} />
          {over > 0 && <div className="runway-band absolute inset-0 bg-danger" style={band(f(limitMinor), f(spentMinor))} />}
          {expectedBillsMinor > 0 && <div className="runway-band hatch absolute inset-0 bg-sage-strong" style={band(f(spentMinor), f(spentMinor + expectedBillsMinor))} />}
        </div>
        {over > 0 && <div className="absolute -top-1.5 -bottom-1.5 w-0.5 rounded-full bg-ink" style={{ left: `calc(${f(limitMinor) * 100}% - 1px)` }} />}
        {pace !== null && (
          <div className="absolute -top-2 -bottom-2 flex w-3 -translate-x-1/2 justify-center" style={{ left: `${pace * 100}%` }}>
            <span className="h-full w-0.5 rounded-full bg-ink" />
            <span className="absolute -top-1 size-2 rotate-45 bg-ink" />
          </div>
        )}
      </div>

      {/* Phones: one ledger line per item. Wider screens: three columns. */}
      <dl className="mt-4 grid gap-y-1.5 text-[13px] sm:grid-cols-3 sm:gap-x-6 sm:gap-y-3">
        <div className="flex min-w-0 items-baseline justify-between gap-3 sm:block">
          <dt className="flex items-center gap-1.5 text-ink-2">
            <span className="inline-block size-2.5 shrink-0 rounded-[3px] bg-forest dark:bg-lime" aria-hidden="true" />
            Spent in budgeted categories
          </dt>
          <dd className="num text-right font-semibold text-ink sm:mt-0.5 sm:text-left">
            {money(spentMinor)} <span className="font-normal text-ink-3">of {money(limitMinor)}</span>
          </dd>
        </div>
        {expectedBillsMinor > 0 && (
          <div className="flex min-w-0 items-baseline justify-between gap-3 sm:block">
            <dt className="flex items-center gap-1.5 text-ink-2">
              <span className="hatch inline-block size-2.5 shrink-0 rounded-[3px] bg-sage-strong ring-1 ring-line-strong" aria-hidden="true" />
              Bills still expected
            </dt>
            <dd className="num text-right font-semibold text-ink sm:mt-0.5 sm:text-left">
              ≈ {money(expectedBillsMinor)} <span className="font-normal text-ink-3">estimate</span>
            </dd>
          </div>
        )}
        <div className="flex min-w-0 items-baseline justify-between gap-3 sm:block">
          <dt className="flex items-center gap-1.5 text-ink-2">
            <span className={cn('inline-block size-2.5 shrink-0 rounded-[3px] ring-1 ring-line-strong', remaining < 0 ? 'bg-danger' : 'bg-sunken')} aria-hidden="true" />
            {remaining < 0 ? 'Over budget' : 'Left'}
          </dt>
          <dd className={cn('num text-right font-semibold sm:mt-0.5 sm:text-left', remaining < 0 ? 'text-danger' : 'text-ink')}>
            {money(Math.abs(remaining))}
            {expectedBillsMinor > 0 && remaining >= 0 && <span className="ml-1.5 font-normal text-ink-3 sm:ml-0 sm:block">≈ {money(afterBills)} after bills</span>}
          </dd>
        </div>
      </dl>
      {(pace !== null || unbudgetedMinor > 0) && (
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
          {pace !== null && paceMinor !== null && (
            <span className="inline-flex items-center gap-1.5">
              <span className="relative inline-block h-3 w-0.5 rounded-full bg-ink" aria-hidden="true" />
              Even pace for today: {money(paceMinor)}
            </span>
          )}
          {unbudgetedMinor > 0 && <span>{money(unbudgetedMinor)} spent in categories without a budget isn’t in this bar.</span>}
        </p>
      )}
    </div>
  );
}
