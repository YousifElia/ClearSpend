import { ArrowRight, CalendarCheck, ChevronLeft, ChevronRight, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, ButtonLink, IconButton } from '../../components/ui/Button';
import { CategoryIcon, UNCATEGORIZED_COLOR } from '../../components/ui/CategoryIcon';
import { PageHeader, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { userMessage } from '../../data/errors';
import { completeCheckIn, undoCheckIn } from '../../data/learning';
import { buildWeeklyReview } from '../../domain/checkin';
import { addDays, isValidISODate, localDateOf, startOfWeek } from '../../domain/dates';
import { transactionsLink } from '../../domain/links';
import { UNCATEGORIZED } from '../../domain/summary';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useToday } from '../../hooks/useToday';
import { cn } from '../../lib/cn';
import { InsightsTabs } from './InsightsTabs';

export function WeeklyCheckInPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const currentWeek = startOfWeek(today, data.settings.weekStartsOn);
  const requested = params.get('week');
  const weekStart = requested && isValidISODate(requested) ? startOfWeek(requested, data.settings.weekStartsOn) : currentWeek;

  const review = useMemo(
    () =>
      buildWeeklyReview({
        weekStart,
        today,
        transactions: data.transactions,
        budgets: data.budgets,
        recurring: data.recurring,
        goals: data.goals,
        goalEntries: data.goalEntries,
        fmt: (m) => fmt.money(m),
        categoryName: (k) => fmt.categoryName(k),
        formatDate: fmt.date,
      }),
    [weekStart, today, data.transactions, data.budgets, data.recurring, data.goals, data.goalEntries, fmt],
  );

  const checkIn = data.checkIns.find((c) => c.weekStart === weekStart);
  const goWeek = (start: string) => setParams(start === currentWeek ? {} : { week: start }, { replace: true });
  const diff = review.spentMinor - review.previousSpentMinor;
  const comparison = review.inProgress ? 'the same days last week' : 'the week before';
  const rangeLabel = `${fmt.shortDate(review.range.start)} – ${fmt.shortDate(review.range.end)}`;
  const empty = review.transactionCount === 0 && review.previousSpentMinor === 0;

  const toggleComplete = async () => {
    try {
      if (checkIn) {
        await undoCheckIn(weekStart);
        toast.show('Check-in marked as not done');
      } else {
        await completeCheckIn(weekStart);
        toast.success('Check-in complete. See you next week.');
      }
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  return (
    <>
      <PageHeader
        title="Weekly check-in"
        description="Five minutes, once a week: what happened, what changed, and one thing worth doing next."
        actions={
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5 shadow-card" role="group" aria-label="Week">
            <IconButton label="Previous week" size="sm" onClick={() => goWeek(addDays(weekStart, -7))}>
              <ChevronLeft className="size-4" aria-hidden="true" />
            </IconButton>
            <span className="min-w-36 text-center text-sm font-medium" aria-live="polite">
              {rangeLabel}
            </span>
            <IconButton label="Next week" size="sm" onClick={() => goWeek(addDays(weekStart, 7))} disabled={weekStart >= currentWeek}>
              <ChevronRight className="size-4" aria-hidden="true" />
            </IconButton>
            {weekStart !== currentWeek && (
              <button type="button" onClick={() => goWeek(currentWeek)} className="ml-1 rounded-md px-2 py-1 text-[13px] font-medium text-accent hover:bg-accent-soft">
                This week
              </button>
            )}
          </div>
        }
      />
      <InsightsTabs />

      <article className="mx-auto max-w-3xl space-y-5">
        <section className="rounded-xl border border-line bg-surface p-6 shadow-card" aria-label="Week summary">
          <p className="text-[13px] font-medium text-ink-3">
            {review.inProgress ? 'This week so far' : 'Week of'} {rangeLabel}
          </p>
          <p className="display num mt-2 text-[40px] leading-none font-semibold">{fmt.money(review.spentMinor)}</p>
          <p className="mt-2 text-[15px] text-ink-2">
            {empty
              ? `No spending recorded this week or ${comparison}.`
              : review.previousSpentMinor === 0
                ? `spent${review.inProgress ? ' so far' : ''}. Nothing was recorded ${comparison}, so there’s no comparison yet.`
                : diff === 0
                  ? `spent — exactly the same as ${comparison}.`
                  : `spent${review.inProgress ? ' so far' : ''} — ${fmt.money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${comparison} (${fmt.money(review.previousSpentMinor)}).`}
          </p>
          {review.budgetSentence && <p className="mt-4 rounded-lg bg-subtle px-4 py-3 text-[15px] text-ink">{review.budgetSentence}</p>}
          {review.budgetLines.length > 0 && (
            <p className="mt-2 text-[12px] text-ink-3">
              Weekly share = each monthly budget, minus its recurring bills, divided by the days in that month, times the {review.inProgress ? 'days so far this week' : 'days of this week'}. Bill payments are left out on both sides.
            </p>
          )}
        </section>

        {review.highlights.length > 0 && (
          <section aria-label="Highlights" className="grid gap-3 sm:grid-cols-2">
            {review.highlights.map((h) => {
              const Icon = h.tone === 'positive' ? CircleCheck : h.tone === 'attention' ? TriangleAlert : Info;
              return (
                <div key={h.text} className="flex gap-3 rounded-xl border border-line bg-surface p-4 text-sm shadow-card">
                  <Icon className={cn('mt-0.5 size-4 shrink-0', h.tone === 'positive' ? 'text-accent' : h.tone === 'attention' ? 'text-warn' : 'text-info')} aria-hidden="true" />
                  <p className="text-ink">{h.text}</p>
                </div>
              );
            })}
          </section>
        )}

        <section aria-label="Suggested next step" className="rounded-2xl bg-forest p-5 text-on-forest ring-1 ring-forest-line ring-inset sm:p-6 dark:bg-forest-2">
          <h2 className="display text-[20px] leading-snug font-semibold">One thing to do next</h2>
          <p className="mt-2 text-[16px] text-on-forest">{review.suggestedAction.text}</p>
          <ButtonLink to={review.suggestedAction.link.to} variant="highlight" size="sm" className="mt-5" icon={<ArrowRight className="size-4" aria-hidden="true" />}>
            {review.suggestedAction.link.label}
          </ButtonLink>
        </section>

        <div className="grid gap-5 md:grid-cols-2">
          <Panel title="Spending by category" description={review.inProgress ? 'This week so far, with the same days last week in grey' : 'This week, with last week in grey'}>
            {review.byCategory.length === 0 ? (
              <p className="text-sm text-ink-2">No spending recorded this week.</p>
            ) : (
              <ul className="divide-y divide-line">
                {review.byCategory.slice(0, 8).map((c) => {
                  const category = c.key === UNCATEGORIZED ? undefined : data.categoriesById.get(c.key);
                  return (
                    <li key={c.key}>
                      <Link to={transactionsLink({ from: review.range.start, to: review.range.end, category: c.key })} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-subtle">
                        <CategoryIcon icon={category?.icon ?? 'tag'} color={category?.color ?? UNCATEGORIZED_COLOR} size="sm" />
                        <span className="min-w-0 flex-1 truncate font-medium">{fmt.categoryName(c.key)}</span>
                        <span className="num text-right">
                          {fmt.money(c.amountMinor)}
                          <span className="block text-[12px] text-ink-3">{fmt.money(c.previousMinor)}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <div className="space-y-5">
            <Panel title="Budget performance" description="Flexible spending vs. weekly share">
              {review.budgetLines.length === 0 ? (
                <p className="text-sm text-ink-2">
                  No budgets cover this week.{' '}
                  <Link to="/budgets" className="font-medium text-accent hover:underline">
                    Set one
                  </Link>
                </p>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {review.budgetLines.map((l) => (
                    <li key={l.categoryId} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="truncate">{fmt.categoryName(l.categoryId)}</span>
                      <span className="num text-right">
                        {fmt.money(l.spentMinor)} <span className="text-ink-3">/ {fmt.money(l.weeklyShareMinor)}</span>
                        <span className={cn('block text-[12px]', l.differenceMinor < 0 ? 'text-warn' : 'text-accent')}>
                          {l.differenceMinor < 0 ? `${fmt.money(-l.differenceMinor)} over` : `${fmt.money(l.differenceMinor)} under`}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Savings and bills">
              <p className="text-sm">
                {review.savedMinor > 0 ? (
                  <>
                    <span className="num font-semibold text-accent">{fmt.money(review.savedMinor)}</span> went to savings goals this week.
                  </>
                ) : review.savedMinor < 0 ? (
                  <>
                    <span className="num font-semibold">{fmt.money(-review.savedMinor)}</span> was withdrawn from savings goals this week.
                  </>
                ) : (
                  'No savings contributions recorded this week.'
                )}
              </p>
              <h3 className="mt-4 text-[13px] font-semibold text-ink-2">Due in the next 7 days</h3>
              {review.upcomingBills.length === 0 ? (
                <p className="mt-1 text-sm text-ink-3">Nothing due.</p>
              ) : (
                <ul className="mt-1 divide-y divide-line text-sm">
                  {review.upcomingBills.map((o) => (
                    <li key={`${o.billId}-${o.dueDate}`} className="flex justify-between gap-2 py-1.5">
                      <span>
                        {data.recurringById.get(o.billId)?.name}
                        <span className={cn('text-[12px]', o.overdue ? 'text-danger' : 'text-ink-3')}> · {o.overdue ? 'overdue' : fmt.shortDate(o.dueDate)}</span>
                      </span>
                      <span className="num">{fmt.money(o.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>

        <section className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface p-6 text-center shadow-card">
          <CalendarCheck className="size-6 text-accent" aria-hidden="true" />
          {checkIn ? (
            <>
              <p className="text-[15px] font-semibold">Check-in complete</p>
              <p className="text-sm text-ink-2">Marked done on {fmt.date(localDateOf(checkIn.completedAt))}.</p>
              <Button size="sm" variant="ghost" onClick={toggleComplete}>
                Mark as not done
              </Button>
            </>
          ) : (
            <>
              <p className="text-[15px] font-semibold">Finished reviewing?</p>
              <p className="max-w-md text-sm text-ink-2">Marking your check-in complete counts toward the weekly check-in challenge in Learn.</p>
              <Button variant="primary" onClick={toggleComplete}>
                Mark check-in complete
              </Button>
            </>
          )}
        </section>
      </article>
    </>
  );
}
