import { ArrowRight, ChevronLeft, ChevronRight, FileUp, Plus, Sparkle } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { CategoryBreakdown } from '../../components/charts/CategoryBreakdown';
import { MonthRunway } from '../../components/charts/MonthRunway';
import { TrendChart } from '../../components/charts/TrendChart';
import { Button, ButtonLink, IconButton } from '../../components/ui/Button';
import { Badge, EmptyState, Panel, ProgressBar, TextLink } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { loadDemoData } from '../../data/demo';
import { userMessage } from '../../data/errors';
import { computeTrackedBalances, describeBalance } from '../../domain/accounts';
import { computeBudgetReport } from '../../domain/budgets';
import { addDays, daysInMonthKey, formatMonthName, formatMonthShort, isCurrentMonth, monthRange, shiftMonth } from '../../domain/dates';
import { goalProgress, netSavedInMonth } from '../../domain/goals';
import type { Insight } from '../../domain/insights/types';
import { budgetsLink, monthTransactionsLink } from '../../domain/links';
import { upcomingOccurrences } from '../../domain/recurring';
import { computeMonthTotals, monthlySeries, rankCategories } from '../../domain/summary';
import type { MonthKey } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useInsights } from '../../hooks/useInsights';
import { useMonthParam } from '../../hooks/useMonthParam';
import { useToday } from '../../hooks/useToday';
import { cn } from '../../lib/cn';
import { TransactionRow } from '../transactions/TransactionRow';
import { useTransactionEditor } from '../transactions/TransactionEditor';

const basisLabel = { observed: 'Observed', estimate: 'Estimate', mixed: 'Observed + estimate' } as const;

/** One line of the cash-flow slip. */
function LedgerLine({ label, value, className }: { label: ReactNode; value: string; className?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 py-2', className)}>
      <dt className="text-ink-2">{label}</dt>
      <dd className="num font-semibold text-ink">{value}</dd>
    </div>
  );
}

/** The insight worth reading first, set on the forest ground, with a link to the records behind it. */
function FeaturedInsight({ insights, month, currentMonth, monthName }: { insights: Insight[]; month: MonthKey; currentMonth: MonthKey; monthName: string }) {
  const top = insights[0];
  const more = insights.length - 1;
  const allLink = month === currentMonth ? '/insights' : `/insights?month=${month}`;
  if (!top) {
    return (
      <section aria-label="Featured insight" className="rounded-2xl bg-forest p-5 text-on-forest ring-1 ring-forest-line ring-inset sm:p-6 dark:bg-forest-2">
        <h2 className="display text-[20px] leading-snug font-semibold">Nothing stands out in {monthName} yet</h2>
        <p className="mt-2 text-[14px] text-on-forest-2">Insights appear once there’s enough recorded activity to say something specific. They’re worked out from your records, never guessed.</p>
        <Link to="/insights/weekly" className="mt-5 inline-flex min-h-6 items-center gap-1.5 text-[14px] font-semibold text-lime underline-offset-4 hover:underline">
          Open this week’s check-in <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </section>
    );
  }
  // Lead with the records behind the insight; a link elsewhere (a budget, the goals page) stays secondary.
  const records = top.records ?? top.link ?? { label: 'View the transactions', to: monthTransactionsLink(month) };
  const secondary = top.records && top.link ? top.link : null;
  return (
    <section aria-label="Featured insight" className="flex flex-col rounded-2xl bg-forest p-5 text-on-forest ring-1 ring-forest-line ring-inset sm:p-6 dark:bg-forest-2">
      <h2 className="display text-[20px] leading-snug font-semibold sm:text-[22px]">{top.title}</h2>
      <p className="mt-2 text-[14px] text-on-forest-2">{top.why}</p>
      {top.evidence.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-forest-line pt-4">
          {top.evidence.slice(0, 2).map((e, index) => (
            <div key={`${index}-${e.label}`} className="min-w-0">
              <dt className="text-[12px] text-on-forest-2">{e.label}</dt>
              <dd className="num mt-0.5 text-[17px] font-semibold text-lime">{e.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-4 text-[14px] text-on-forest">{top.action}</p>
      <Link to={records.to} className="mt-auto inline-flex min-h-6 items-center gap-1.5 pt-5 text-[14px] font-semibold text-lime underline-offset-4 hover:underline">
        {records.label} <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
      <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-forest-line pt-3 text-[12px] text-on-forest-2">
        <span>{basisLabel[top.basis]}</span>
        {secondary && (
          <Link to={secondary.to} className="font-semibold underline underline-offset-4 hover:text-on-forest">
            {secondary.label}
          </Link>
        )}
        {more > 0 && (
          <Link to={allLink} className="font-semibold underline underline-offset-4 hover:text-on-forest">
            {more} more {more === 1 ? 'insight' : 'insights'}
          </Link>
        )}
      </p>
    </section>
  );
}

export function DashboardPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const editor = useTransactionEditor();
  const toast = useToast();
  const [month, setMonth, currentMonth] = useMonthParam();
  const [loadingDemo, setLoadingDemo] = useState(false);
  const insights = useInsights(month);

  const monthTx = useMemo(() => data.byMonth.get(month) ?? [], [data.byMonth, month]);
  const totals = useMemo(() => computeMonthTotals(monthTx, month), [monthTx, month]);
  const previousTotals = useMemo(() => computeMonthTotals(data.byMonth.get(shiftMonth(month, -1)) ?? [], shiftMonth(month, -1)), [data.byMonth, month]);
  const report = useMemo(
    () =>
      computeBudgetReport(month, data.budgets, monthTx, {
        today,
        warningThreshold: data.settings.budgetWarningThreshold,
        pacingAlerts: data.settings.pacingAlerts,
      }),
    [month, data.budgets, monthTx, today, data.settings.budgetWarningThreshold, data.settings.pacingAlerts],
  );
  const trend = useMemo(() => {
    const months = [5, 4, 3, 2, 1, 0].map((n) => shiftMonth(month, -n));
    return monthlySeries(data.byMonth, months);
  }, [data.byMonth, month]);

  const budgetByCategory = new Map(report.lines.map((l) => [l.categoryId, l.limitMinor]));
  const breakdown = rankCategories(totals.spendingByCategory).map((r) => ({
    key: r.key,
    amountMinor: r.amountMinor,
    budgetMinor: budgetByCategory.get(r.key),
    to: monthTransactionsLink(month, { category: r.key, type: 'expense' }),
  }));

  const inCurrentMonth = isCurrentMonth(month, today);
  const isFuture = month > currentMonth;
  const upcoming = useMemo(() => upcomingOccurrences(data.recurring, today, addDays(today, 30)).slice(0, 5), [data.recurring, today]);
  const nextBill = useMemo(
    () => data.recurring.filter((b) => b.status === 'active').sort((a, b) => (a.nextDueDate < b.nextDueDate ? -1 : 1))[0] ?? null,
    [data.recurring],
  );
  // Expected bills still to come this month in budgeted categories (an estimate, not spending).
  const expectedBudgetedBills = useMemo(() => {
    if (!inCurrentMonth) return 0;
    const end = monthRange(month).end;
    const budgeted = new Set(report.lines.map((l) => l.categoryId));
    return upcomingOccurrences(data.recurring, today, end)
      .filter((o) => {
        const bill = data.recurringById.get(o.billId);
        return bill?.categoryId && budgeted.has(bill.categoryId);
      })
      .reduce((s, o) => s + o.amountMinor, 0);
  }, [inCurrentMonth, month, report.lines, data.recurring, data.recurringById, today]);

  const activeGoals = data.goals.filter((g) => !g.archived);
  const goals = activeGoals.map((g) => goalProgress(g, data.goalEntries, today, fmt.money)).slice(0, 3);
  const savedThisMonth = netSavedInMonth(data.goalEntries, month);
  const balances = useMemo(() => computeTrackedBalances(data.accounts, data.transactions), [data.accounts, data.transactions]);
  const openAccounts = data.accounts.filter((a) => !a.archived);
  const recent = monthTx.slice(0, 6);
  const hasAnyTransactions = data.transactions.length > 0;
  const monthName = formatMonthName(month, fmt.locale);
  const previousName = formatMonthName(shiftMonth(month, -1), fmt.locale);
  const spendDiff = totals.spendingMinor - previousTotals.spendingMinor;
  const dayOfMonth = Number(today.slice(8, 10));
  const daysInMonth = daysInMonthKey(month);

  const loadDemo = async () => {
    setLoadingDemo(true);
    try {
      await loadDemoData();
      toast.success('Sample data loaded.');
    } catch (error) {
      toast.error(userMessage(error));
    } finally {
      setLoadingDemo(false);
    }
  };

  const monthStatus = inCurrentMonth
    ? `Day ${dayOfMonth} of ${daysInMonth} · ${daysInMonth - dayOfMonth === 0 ? 'last day of the month' : `${daysInMonth - dayOfMonth} ${daysInMonth - dayOfMonth === 1 ? 'day' : 'days'} left`}`
    : isFuture
      ? 'A future month: only scheduled bills appear until you record something.'
      : 'A completed month.';

  const spendingSentence =
    totals.transactionCount === 0
      ? `No transactions recorded in ${monthName}${inCurrentMonth ? ' yet' : ''}.`
      : `From ${totals.transactionCount} recorded ${totals.transactionCount === 1 ? 'transaction' : 'transactions'}${totals.refundsMinor > 0 ? `, after ${fmt.money(totals.refundsMinor)} in refunds` : ''}. Transfers between your own accounts aren’t spending.`;

  const comparison =
    !inCurrentMonth && !isFuture && previousTotals.spendingMinor > 0 && totals.spendingMinor > 0
      ? `${spendDiff >= 0 ? '+' : '−'}${fmt.money(Math.abs(spendDiff))} compared with ${previousName}.`
      : null;

  const billsPanel = (
    <Panel
      variant="sage"
      className="order-3"
      title="Upcoming bills"
      description="Expected, not counted until paid"
      action={<TextLink to="/recurring">Manage</TextLink>}
    >
      {upcoming.length > 0 ? (
        <ul className="divide-y divide-sage-strong">
          {upcoming.map((o) => {
            const bill = data.recurringById.get(o.billId);
            return (
              <li key={`${o.billId}-${o.dueDate}`} className="flex items-center gap-3 py-2.5 text-sm">
                <span className={cn('num w-12 shrink-0 text-[12px] leading-tight font-semibold', o.overdue ? 'text-danger' : 'text-ink-2')}>{fmt.shortDate(o.dueDate)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-semibold">{bill?.name}</span>
                    {bill?.isDemo && <Badge tone="sample">Sample</Badge>}
                  </span>
                  <span className={cn('text-[12px]', o.overdue ? 'font-semibold text-danger' : 'text-ink-3')}>
                    {o.overdue ? `Overdue since ${fmt.shortDate(o.dueDate)}` : o.daysUntil === 0 ? 'Due today' : o.daysUntil === 1 ? 'Due tomorrow' : `In ${o.daysUntil} days`}
                  </span>
                </span>
                <span className="num font-semibold">{fmt.money(o.amountMinor)}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-ink-2">
          No bills due in the next 30 days.{' '}
          {nextBill ? (
            <>
              Next: {nextBill.name}, {fmt.money(nextBill.amountMinor)} on {fmt.shortDate(nextBill.nextDueDate)}.
            </>
          ) : (
            <>
              <Link to="/recurring" className="font-semibold text-accent underline-offset-4 hover:underline">
                Add recurring bills
              </Link>{' '}
              to see them coming.
            </>
          )}
        </p>
      )}
    </Panel>
  );

  const goalsPanel = (
    <Panel
      variant="sage"
      className="order-6"
      title="Savings goals"
      description={savedThisMonth !== 0 ? `${fmt.money(savedThisMonth, { signed: true })} set aside in ${formatMonthShort(month)}, not counted as spending` : undefined}
      action={<TextLink to="/goals">Open</TextLink>}
    >
      {goals.length > 0 ? (
        <ul className="space-y-4">
          {goals.map((g) => (
            <li key={g.goal.id}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-semibold">{g.goal.name}</span>
                  {g.goal.isDemo && <Badge tone="sample">Sample</Badge>}
                </span>
                <span className="num shrink-0 text-[12px] font-semibold text-ink-2">{Math.round(g.percent)}%</span>
              </div>
              <ProgressBar value={g.percent} tone="custom" color={g.goal.color} label={`${g.goal.name} progress`} size="sm" />
              <p className="num mt-1 text-[12px] text-ink-3">
                {fmt.money(g.savedMinor, { compact: true })} of {fmt.money(g.goal.targetMinor, { compact: true })}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-2">
          No goals yet.{' '}
          <Link to="/goals" className="font-semibold text-accent underline-offset-4 hover:underline">
            Create one
          </Link>
          . An emergency fund is a good first goal.
        </p>
      )}
    </Panel>
  );

  if (!hasAnyTransactions) {
    return (
      <>
        <header className="mb-7 border-b border-line pb-5">
          <h1 className="display text-[30px] leading-[1.1] font-semibold sm:text-[40px]">{fmt.month(month)}</h1>
          <p className="mt-2 text-sm text-ink-2">{monthStatus}</p>
        </header>
        <section className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-10">
          <h2 className="display max-w-2xl text-[26px] leading-tight font-semibold sm:text-[34px]">Your dashboard fills in as you record transactions</h2>
          <p className="mt-3 max-w-xl text-[15px] text-ink-2">
            Every number here is calculated from what you record. Nothing is pulled from your bank, and nothing leaves this browser.
          </p>
          <ul className="mt-8 divide-y divide-line border-y border-line">
            <li className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:gap-6">
              <Button variant="primary" className="sm:w-56" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => editor.openNew()}>
                Add your first transaction
              </Button>
              <p className="text-sm text-ink-2">
                One recent purchase is enough to start.<span className="max-sm:hidden"> Press N anywhere to add another.</span>
              </p>
            </li>
            <li className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:gap-6">
              <ButtonLink to="/import" className="sm:w-56" icon={<FileUp className="size-4" aria-hidden="true" />}>
                Import a bank CSV
              </ButtonLink>
              <p className="text-sm text-ink-2">Map your bank’s columns, review every row, then import. Likely duplicates are flagged.</p>
            </li>
            <li className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:gap-6">
              <Button className="sm:w-56" icon={<Sparkle className="size-4" aria-hidden="true" />} onClick={loadDemo} loading={loadingDemo}>
                Try sample data
              </Button>
              <p className="text-sm text-ink-2">Made-up records, each marked “Sample”, that you can remove in one step.</p>
            </li>
          </ul>
        </section>
        {(data.recurring.length > 0 || activeGoals.length > 0) && (
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            {billsPanel}
            {goalsPanel}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <header className="mb-5 flex flex-col gap-3 border-b border-line pb-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between sm:pb-5">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="display text-[30px] leading-[1.1] font-semibold sm:text-[40px]">{fmt.month(month)}</h1>
            <div className="flex items-center rounded-lg border border-line-strong bg-surface p-0.5" role="group" aria-label="Reporting month">
              <IconButton label="Previous month" size="sm" onClick={() => setMonth(shiftMonth(month, -1))}>
                <ChevronLeft className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label="Next month" size="sm" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= shiftMonth(currentMonth, 12)}>
                <ChevronRight className="size-4" aria-hidden="true" />
              </IconButton>
            </div>
          </div>
          <p className="mt-2 text-sm text-ink-2">{monthStatus}</p>
          <p className="sr-only" aria-live="polite">
            Showing {fmt.month(month)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {month !== currentMonth && (
            <Button size="sm" onClick={() => setMonth(currentMonth)}>
              Back to this month
            </Button>
          )}
          <ButtonLink to="/import" size="sm" icon={<FileUp className="size-4" aria-hidden="true" />} className="max-sm:hidden">
            Import CSV
          </ButtonLink>
        </div>
      </header>

      <section aria-label="Month summary" className="grid gap-x-12 gap-y-6 sm:gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <p className="text-[14px] font-semibold text-ink-2">Spent in {monthName}</p>
          <p className="figure mt-1 text-[46px] leading-[1.02] sm:text-[64px]">{fmt.money(totals.spendingMinor)}</p>
          <p className="mt-2 max-w-xl text-[14px] text-ink-2 sm:mt-3">
            {spendingSentence}
            {comparison && <span className="block font-semibold text-ink">{comparison}</span>}
          </p>
          <div className="mt-5 sm:mt-7">
            {report.lines.length > 0 ? (
              <MonthRunway
                limitMinor={report.totalLimitMinor}
                spentMinor={report.totalBudgetedSpentMinor}
                expectedBillsMinor={expectedBudgetedBills}
                paceMinor={inCurrentMonth ? report.totalExpectedByNowMinor : null}
                unbudgetedMinor={report.unbudgetedSpentMinor}
                money={fmt.money}
              />
            ) : (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-sage px-4 py-3 text-sm text-ink-2">
                No budgets set for {monthName}.
                <Link to={budgetsLink(month)} className="font-semibold text-accent underline-offset-4 hover:underline">
                  Set a budget to see how the month is pacing
                </Link>
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="border-t border-ink/80 lg:mt-1">
            <h2 className="display pt-3 text-[18px] leading-snug font-semibold">Cash flow</h2>
            <dl className="mt-1 text-[15px]">
              <LedgerLine label="Income" value={fmt.money(totals.incomeMinor)} />
              <LedgerLine label="Spending" value={totals.spendingMinor === 0 ? fmt.money(0) : `−${fmt.money(totals.spendingMinor)}`} className="border-b border-ink/70" />
              <div className="rule-total flex items-baseline justify-between gap-4 pt-2.5 pb-2">
                <dt className="font-semibold text-ink">Net cash flow</dt>
                <dd className={cn('figure text-[26px] leading-tight', totals.netMinor > 0 && 'text-accent', totals.netMinor < 0 && 'text-warn')}>
                  {totals.netMinor > 0 ? '+' : totals.netMinor < 0 ? '−' : ''}
                  {fmt.money(Math.abs(totals.netMinor))}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-[12px] text-ink-3">Income minus spending. Transfers and money set aside for goals are left out.</p>
          </div>
        </div>
      </section>

      <div className="mt-10 grid gap-x-8 gap-y-8 lg:grid-cols-12">
        <div className="order-1 lg:order-none lg:col-span-4 lg:col-start-9 lg:row-start-1">
          <FeaturedInsight insights={insights} month={month} currentMonth={currentMonth} monthName={monthName} />
        </div>

        <Panel
          variant="plain"
          className="order-4 lg:order-none lg:col-span-8 lg:col-start-1 lg:row-start-1"
          title="Spending trend"
          description="Six months to the selected month. Select a column to open that month."
        >
          <TrendChart
            points={trend}
            selected={month}
            onSelect={setMonth}
            money={fmt.money}
            moneyShort={fmt.moneyShort}
            monthLabel={(m) => fmt.month(m)}
            monthShort={formatMonthShort}
          />
        </Panel>

        <Panel
          variant="plain"
          className="order-2 lg:order-none lg:col-span-8 lg:col-start-1 lg:row-start-2"
          title="Recent transactions"
          description={fmt.month(month)}
          action={<TextLink to={monthTransactionsLink(month)}>View all</TextLink>}
          bodyClassName="-mx-2 pt-1 sm:-mx-3"
        >
          {recent.length > 0 ? (
            <div className="divide-y divide-line">
              {recent.map((t) => (
                <TransactionRow key={t.id} transaction={t} onOpen={editor.openEdit} showDate />
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              title={`No transactions in ${monthName}`}
              actions={
                <Button size="sm" onClick={() => editor.openNew({ date: inCurrentMonth ? today : monthRange(month).end })}>
                  Add one
                </Button>
              }
            />
          )}
        </Panel>

        {/* On phones this column dissolves into the page grid so bills, goals and accounts can sit
            between the main sections; on desktop it's one stacked column. */}
        <div className="contents lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-2 lg:block lg:space-y-6">
          {billsPanel}
          {goalsPanel}
          <Panel variant="plain" className="order-7" title="Accounts" description="Tracked from your records, not your bank’s balance" action={<TextLink to="/settings#accounts">Edit</TextLink>}>
            {openAccounts.length > 0 ? (
              <ul className="divide-y divide-line">
                {openAccounts.map((a) => {
                  const described = describeBalance(a, balances.get(a.id) ?? 0);
                  return (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-semibold">{a.name}</span>
                          {a.isDemo && <Badge tone="sample">Sample</Badge>}
                        </span>
                        <span className="text-[12px] text-ink-3">{described.label}</span>
                      </span>
                      <span className="num font-semibold">{fmt.money(described.amountMinor)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">
                Accounts are optional.{' '}
                <Link to="/settings#accounts" className="font-semibold text-accent underline-offset-4 hover:underline">
                  Add one
                </Link>{' '}
                to track balances and transfers.
              </p>
            )}
          </Panel>
        </div>

        <Panel
          variant="plain"
          className="order-5 lg:order-none lg:col-span-8 lg:col-start-1 lg:row-start-3"
          title="Where your money went"
          description={report.lines.length > 0 ? 'Ticks mark each category’s budget.' : `Spending by category in ${monthName}.`}
          action={<TextLink to={monthTransactionsLink(month, { type: 'expense' })}>All expenses</TextLink>}
        >
          {breakdown.length > 0 ? (
            <CategoryBreakdown rows={breakdown} total={totals.spendingMinor} categoriesById={data.categoriesById} money={fmt.money} categoryName={fmt.categoryName} />
          ) : (
            <EmptyState compact title={`No spending recorded in ${monthName}`}>
              Pick another month, or add a transaction for this one.
            </EmptyState>
          )}
        </Panel>
      </div>

      <div className="mt-10 flex justify-end border-t border-line pt-4">
        <Link to="/insights/weekly" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent underline-offset-4 hover:underline">
          Open this week’s check-in <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}
