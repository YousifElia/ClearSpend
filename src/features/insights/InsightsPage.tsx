import { ArrowRight, Info, Lightbulb } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Badge, EmptyState, MonthSwitcher, PageHeader, Panel } from '../../components/ui/Primitives';
import { ButtonLink } from '../../components/ui/Button';
import { compareCategorySpending, comparisonPeriods } from '../../domain/insights/compare';
import { dataCoverage, rulesInsightProvider } from '../../domain/insights/engine';
import { buildMonthSummary, type SummaryTopic } from '../../domain/insights/monthSummary';
import { countsInReports } from '../../domain/summary';
import { monthTransactionsLink } from '../../domain/links';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useInsightContext } from '../../hooks/useInsights';
import { useMonthParam } from '../../hooks/useMonthParam';
import { useToday } from '../../hooks/useToday';
import { cn } from '../../lib/cn';
import { InsightCard } from './InsightCard';
import { InsightsTabs } from './InsightsTabs';

const TOP_INSIGHTS = 4;

const TOPIC_LABELS: Record<SummaryTopic, string> = {
  spending: 'Spending',
  budgets: 'Budgets',
  categories: 'Categories',
  savings: 'Savings',
};

export function InsightsPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const [month, setMonth, currentMonth] = useMonthParam();
  const ctx = useInsightContext(month);
  const insights = useMemo(() => rulesInsightProvider.generate(ctx), [ctx]);
  const coverage = useMemo(() => dataCoverage({ transactions: data.transactions }), [data.transactions]);

  const periods = useMemo(() => comparisonPeriods(month, today), [month, today]);
  const comparison = useMemo(
    () => compareCategorySpending(data.byMonth.get(month) ?? [], data.byMonth.get(periods.previousMonth) ?? [], periods),
    [data.byMonth, month, periods],
  );

  const summary = useMemo(() => buildMonthSummary(ctx), [ctx]);
  const [showAll, setShowAll] = useState(false);
  const isFuture = month > currentMonth;
  const previousRecords = (data.byMonth.get(periods.previousMonth) ?? []).filter(countsInReports).length;
  // A few high-value insights first; the rest are one click away.
  const visible = showAll ? insights : insights.slice(0, TOP_INSIGHTS);

  return (
    <>
      <PageHeader
        title="Insights"
        description="What your records say about your habits — with the reasoning and figures behind each point, so you can decide what to do."
        actions={<MonthSwitcher month={month} onChange={setMonth} current={currentMonth} format={(m) => fmt.month(m)} />}
      />
      <InsightsTabs />

      <div className="mb-12 grid gap-x-10 gap-y-6 lg:grid-cols-12">
        <section aria-labelledby="glance-title" className={cn('border-t border-ink/80', summary.nextStep ? 'lg:col-span-8' : 'lg:col-span-12')}>
          <h2 id="glance-title" className="display pt-3 text-[21px] leading-snug font-semibold">
            {fmt.month(month)} at a glance
          </h2>
          <dl className="mt-2 divide-y divide-line">
            {summary.lines.map((line, index) => (
              <div key={`${line.topic}-${index}`} className="grid gap-1 py-3.5 sm:grid-cols-[7rem_1fr] sm:gap-4">
                <dt className={cn('text-[13px] font-semibold text-ink-2 sm:pt-0.5', summary.lines[index - 1]?.topic === line.topic && 'sr-only sm:not-sr-only sm:text-transparent sm:select-none')}>
                  {TOPIC_LABELS[line.topic]}
                </dt>
                <dd className="text-sm text-ink">
                  {line.tone !== 'neutral' && (
                    <span
                      className={cn('mr-1.5 inline-block size-2 rounded-full align-middle', line.tone === 'attention' ? 'bg-warn' : 'bg-accent')}
                      role="img"
                      aria-label={line.tone === 'attention' ? 'Needs a look:' : 'Going well:'}
                    />
                  )}
                  <span className="text-[15px]">{line.text}</span>
                  {line.basis === 'estimate' && (
                    <Badge tone="attention" className="ml-2 align-middle">
                      Includes an estimate
                    </Badge>
                  )}
                  {line.link && (
                    <Link to={line.link.to} className="ml-2 inline-flex items-center gap-0.5 text-[13px] font-semibold whitespace-nowrap text-accent underline-offset-4 hover:underline">
                      {line.link.label}
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
          {summary.nextStep && (
            <section aria-labelledby="next-step-title" className="self-start rounded-2xl bg-forest p-5 text-on-forest ring-1 ring-forest-line ring-inset sm:p-6 lg:col-span-4 dark:bg-forest-2">
              <h2 id="next-step-title" className="display text-[20px] leading-snug font-semibold">
                Suggested next step
              </h2>
              <p className="mt-2 text-[15px] text-on-forest">{summary.nextStep.text}</p>
              <ButtonLink to={summary.nextStep.link.to} variant="highlight" size="sm" className="mt-5" icon={<ArrowRight className="size-4" aria-hidden="true" />}>
                {summary.nextStep.link.label}
              </ButtonLink>
            </section>
          )}
      </div>

      {!isFuture &&
        (insights.length === 0 ? (
          <Panel>
            <EmptyState icon={<Lightbulb className="size-5" aria-hidden="true" />} title={`Nothing notable for ${fmt.month(month)}`}>
              {data.transactions.length === 0
                ? 'Record or import some transactions and insights will appear here. ClearSpend only speaks when your data supports it.'
                : 'There isn’t enough activity in this month to say something specific and true. Try another month, or set a budget to get pacing insights.'}
            </EmptyState>
          </Panel>
        ) : (
          <section aria-labelledby="details-title">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="details-title" className="display text-[19px] leading-snug font-semibold text-ink">
                {showAll || insights.length <= TOP_INSIGHTS ? `All insights (${insights.length})` : `Top insights (${TOP_INSIGHTS} of ${insights.length})`}
              </h2>
            </div>
            <div className="divide-y divide-line border-y border-ink/80">
              {visible.map((i) => (
                <InsightCard key={i.id} insight={i} />
              ))}
            </div>
            {insights.length > TOP_INSIGHTS && (
              <div className="mt-3">
                <button type="button" onClick={() => setShowAll((v) => !v)} className="min-h-11 text-sm font-semibold text-accent underline-offset-4 hover:underline" aria-expanded={showAll}>
                  {showAll ? 'Show only the top insights' : `Show ${insights.length - TOP_INSIGHTS} more`}
                </button>
              </div>
            )}
          </section>
        ))}

      <details className="mt-8 rounded-2xl bg-sage px-5 py-4 text-sm text-ink-2">
        <summary className="flex min-h-7 cursor-pointer items-center gap-2 font-semibold text-ink">
          <Info className="size-4 text-info" aria-hidden="true" /> How these insights work
        </summary>
        <p className="mt-2">
          {rulesInsightProvider.description} Facts are labelled “Observed”; projections are labelled “Estimate” and list their assumptions. ClearSpend describes what changed in your records; it
          doesn’t guess why.
        </p>
        <p className="mt-1">
          {coverage.monthsWithData === 0
            ? 'You haven’t recorded any transactions yet.'
            : `Based on ${coverage.monthsWithData} month${coverage.monthsWithData === 1 ? '' : 's'} of records${coverage.earliestMonth ? ` since ${fmt.month(coverage.earliestMonth)}` : ''}.`}{' '}
          {!coverage.canCompare && 'Month-to-month comparisons appear once you have two months of records. '}
          {coverage.canCompare && !coverage.canTrend && 'Multi-month trends need four months of records. '}
        </p>
      </details>

      <Panel
        id="compare"
        className="mt-8 scroll-mt-20"
        title="Compare with last month"
        description={
          periods.monthToDate
            ? `This month so far (${fmt.shortDate(periods.current.start)}–${fmt.shortDate(periods.current.end)}) against the same days of ${fmt.month(periods.previousMonth)}, so a half-finished month isn’t compared with a full one.`
            : `${fmt.month(month)} against ${fmt.month(periods.previousMonth)}.`
        }
      >
        {isFuture ? (
          <p className="text-sm text-ink-2">This month hasn’t started yet, so there’s nothing to compare.</p>
        ) : comparison.rows.length === 0 ? (
          <p className="text-sm text-ink-2">No spending recorded in either period.</p>
        ) : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <caption className="sr-only">Spending by category compared with the previous period</caption>
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-ink-3">
                  <th scope="col" className="px-2 py-2 font-medium">
                    Category
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {periods.monthToDate ? 'This month so far' : fmt.month(month, 'short')}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {periods.monthToDate ? 'Same days last month' : fmt.month(periods.previousMonth, 'short')}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    Change
                  </th>
                </tr>
              </thead>
              <tbody className="num divide-y divide-line">
                {comparison.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row" className="px-2 py-2 text-left font-medium">
                      <Link to={monthTransactionsLink(month, { category: row.key, type: 'expense' })} className="hover:text-accent hover:underline">
                        {fmt.categoryName(row.key)}
                      </Link>
                    </th>
                    <td className="px-2 py-2 text-right">{fmt.money(row.currentMinor)}</td>
                    <td className="px-2 py-2 text-right text-ink-2">{fmt.money(row.previousMinor)}</td>
                    <td className={cn('px-2 py-2 text-right font-medium', row.diffMinor > 0 ? 'text-warn' : row.diffMinor < 0 ? 'text-accent' : 'text-ink-3')}>
                      {row.diffMinor === 0 ? '—' : fmt.money(row.diffMinor, { signed: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-[3px] border-double border-ink font-semibold">
                  <th scope="row" className="px-2 py-2 text-left">
                    Total
                  </th>
                  <td className="num px-2 py-2 text-right">{fmt.money(comparison.currentTotal)}</td>
                  <td className="num px-2 py-2 text-right">{fmt.money(comparison.previousTotal)}</td>
                  <td className="num px-2 py-2 text-right">{fmt.money(comparison.currentTotal - comparison.previousTotal, { signed: true })}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {!isFuture && previousRecords > 0 && previousRecords < 3 && (
          <p className="mt-3 text-[13px] text-warn">{fmt.month(periods.previousMonth)} has only {previousRecords} recorded {previousRecords === 1 ? 'transaction' : 'transactions'}, so this comparison may not be representative.</p>
        )}
        <p className="mt-3 text-[12px] text-ink-3">Higher spending is shown in amber, not red: spending more isn’t automatically a problem, but it’s worth understanding.</p>
      </Panel>

      <p className="mt-8 text-[12px] text-ink-3">
        Insights are general information based on what you’ve recorded. They aren’t personalized legal, tax, investment or professional financial advice.
      </p>
    </>
  );
}
