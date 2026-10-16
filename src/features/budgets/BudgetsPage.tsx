import { Copy, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { MonthRunway } from '../../components/charts/MonthRunway';
import { Button, IconButton } from '../../components/ui/Button';
import { CategoryIcon, UNCATEGORIZED_COLOR } from '../../components/ui/CategoryIcon';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { describedBy, Field, MoneyInput, Select, focusFirstInvalid } from '../../components/ui/Field';
import { Badge, EmptyState, MonthSwitcher, PageHeader, Panel, ProgressBar } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { copyBudgets, deleteBudget, restoreBudget, setBudget } from '../../data/budgets';
import { userMessage } from '../../data/errors';
import { computeBudgetReport, describeBudgetLine, suggestBudget, type BudgetLine } from '../../domain/budgets';
import { formatMonthName, isCurrentMonth, monthRange, shiftMonth } from '../../domain/dates';
import { monthTransactionsLink } from '../../domain/links';
import { minorToInputValue, parseAmountInput } from '../../domain/money';
import { upcomingOccurrences } from '../../domain/recurring';
import { computeMonthTotals, UNCATEGORIZED } from '../../domain/summary';
import type { ID, MonthKey } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useMonthParam } from '../../hooks/useMonthParam';
import { useToday } from '../../hooks/useToday';
import { cn } from '../../lib/cn';
import { currencySymbol } from '../../lib/currency';

interface EditorState {
  open: boolean;
  categoryId: ID | '';
  budgetId: ID | null;
}

export function BudgetsPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const toast = useToast();
  const [month, setMonth, currentMonth] = useMonthParam();
  const [editor, setEditor] = useState<EditorState>({ open: false, categoryId: '', budgetId: null });
  const [removing, setRemoving] = useState<BudgetLine | null>(null);

  const monthTx = useMemo(() => data.byMonth.get(month) ?? [], [data.byMonth, month]);
  const report = useMemo(
    () => computeBudgetReport(month, data.budgets, monthTx, { today, warningThreshold: data.settings.budgetWarningThreshold, pacingAlerts: data.settings.pacingAlerts }),
    [month, data.budgets, monthTx, today, data.settings.budgetWarningThreshold, data.settings.pacingAlerts],
  );
  const previousMonth = shiftMonth(month, -1);
  const previousCount = data.budgets.filter((b) => b.month === previousMonth).length;
  const nextMonth = shiftMonth(month, 1);
  const inCurrentMonth = isCurrentMonth(month, today);
  const isPast = month < currentMonth;

  const spendingHistory = (categoryId: ID): number[] =>
    [3, 2, 1].map((n) => {
      const m = shiftMonth(month, -n);
      return computeMonthTotals(data.byMonth.get(m) ?? [], m).spendingByCategory.get(categoryId) ?? 0;
    });

  const expectedBills = useMemo(() => {
    if (!inCurrentMonth) return new Map<ID, number>();
    const map = new Map<ID, number>();
    for (const o of upcomingOccurrences(data.recurring, today, monthRange(month).end)) {
      const categoryId = data.recurringById.get(o.billId)?.categoryId;
      if (categoryId) map.set(categoryId, (map.get(categoryId) ?? 0) + o.amountMinor);
    }
    return map;
  }, [inCurrentMonth, data.recurring, data.recurringById, today, month]);

  const lines = [...report.lines].sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0));
  // Bills still expected this month in budgeted categories: an estimate shown hatched on the runway.
  const expectedBudgetedBills = report.lines.reduce((sum, l) => sum + (expectedBills.get(l.categoryId) ?? 0), 0);
  const lineTone = (l: BudgetLine) =>
    l.status === 'over' ? 'danger' : l.status === 'warning' || (l.status === 'at-limit' && l.committedMinor < l.limitMinor) || l.aheadOfPace ? 'warn' : 'accent';

  const copyFromPrevious = async () => {
    try {
      const count = await copyBudgets(previousMonth, month);
      toast.success(count > 0 ? `Copied ${count} budget${count === 1 ? '' : 's'} from ${fmt.month(previousMonth)}` : 'Every category already had a budget this month.');
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const copyToNext = async () => {
    try {
      const count = await copyBudgets(month, nextMonth);
      toast.success(count > 0 ? `Copied ${count} budget${count === 1 ? '' : 's'} to ${fmt.month(nextMonth)}` : `${fmt.month(nextMonth)} already has budgets for these categories.`, {
        label: 'View',
        onClick: () => setMonth(nextMonth),
      });
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const remove = async () => {
    if (!removing) return;
    try {
      const deleted = await deleteBudget(removing.budgetId);
      setRemoving(null);
      toast.success('Budget removed', deleted ? { label: 'Undo', onClick: () => restoreBudget(deleted) } : undefined);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const unbudgetedTotal = report.unbudgetedSpentMinor;

  return (
    <>
      <PageHeader
        title="Budgets"
        description="Plan how much to spend in each category this month, then see how actual spending compares."
        actions={
          <>
            <MonthSwitcher month={month} onChange={setMonth} current={currentMonth} format={(m) => fmt.month(m)} />
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditor({ open: true, categoryId: '', budgetId: null })}>
              Add budget
            </Button>
          </>
        }
      />

      {report.lines.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Wallet className="size-5" aria-hidden="true" />}
            title={`No budgets for ${fmt.month(month)}`}
            actions={
              <>
                <Button variant="primary" onClick={() => setEditor({ open: true, categoryId: '', budgetId: null })}>
                  Create a budget
                </Button>
                {previousCount > 0 && (
                  <Button icon={<Copy className="size-4" aria-hidden="true" />} onClick={copyFromPrevious}>
                    Copy {previousCount} from {fmt.month(previousMonth, 'short')}
                  </Button>
                )}
              </>
            }
          >
            Start with one or two categories you want to keep an eye on — groceries or dining out are common choices. Each month’s budgets are kept separately, so past months stay as they were.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <section aria-label="Budget overview" className="mb-10 grid gap-x-12 gap-y-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <p className="text-[14px] font-semibold text-ink-2">{report.totalRemainingMinor < 0 ? 'Over budget' : 'Left to spend'} in {formatMonthName(month, fmt.locale)}</p>
              <p className={cn('figure mt-1 text-[44px] leading-[1.02] sm:text-[56px]', report.totalRemainingMinor < 0 && 'text-danger')}>{fmt.money(Math.abs(report.totalRemainingMinor))}</p>
              <p className="mt-3 max-w-md text-[14px] text-ink-2">
                {fmt.percent(report.utilizationPercent)} of {fmt.money(report.totalLimitMinor)} used across {report.lines.length} {report.lines.length === 1 ? 'budget' : 'budgets'}.{' '}
                {inCurrentMonth
                  ? `${Math.round(report.elapsedFraction * 100)}% of the month has passed (${report.daysRemaining} ${report.daysRemaining === 1 ? 'day' : 'days'} left).`
                  : isPast
                    ? 'This month is complete. You can still adjust its budgets; other months won’t change.'
                    : 'Planning ahead: spending will appear here as the month happens.'}
              </p>
            </div>
            <div className="lg:col-span-7 lg:pt-4">
              <MonthRunway
                limitMinor={report.totalLimitMinor}
                spentMinor={report.totalBudgetedSpentMinor}
                expectedBillsMinor={expectedBudgetedBills}
                paceMinor={inCurrentMonth ? report.totalExpectedByNowMinor : null}
                unbudgetedMinor={unbudgetedTotal}
                money={fmt.money}
              />
              {inCurrentMonth && (
                <p className="mt-2 text-[12px] text-ink-3">The even pace counts bills already paid, plus an even share of the rest of each budget for the days so far.</p>
              )}
            </div>
          </section>

          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="display text-[21px] leading-snug font-semibold">By category</h2>
            <p className="text-[13px] text-ink-3">Most used first</p>
          </div>
          <ul className="divide-y divide-line border-y border-ink/80" aria-label="Category budgets">
            {lines.map((line) => {
              const category = data.categoriesById.get(line.categoryId);
              const message = describeBudgetLine(line, report, fmt.money);
              const expected = expectedBills.get(line.categoryId) ?? 0;
              return (
                <li key={line.budgetId} className="py-4">
                  <div className="flex items-center gap-3">
                    <CategoryIcon icon={category?.icon ?? 'tag'} color={category?.color ?? UNCATEGORIZED_COLOR} />
                    <h3 className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold">
                      <span className="truncate">{fmt.categoryName(line.categoryId)}</span>
                      {line.status === 'over' && <Badge tone="danger">Over budget</Badge>}
                      {line.status === 'warning' && <Badge tone="attention">Approaching limit</Badge>}
                      {line.status === 'at-limit' && (line.committedMinor >= line.limitMinor ? <Badge>Bills paid</Badge> : <Badge tone="attention">Fully used</Badge>)}
                      {line.aheadOfPace && line.status === 'on-track' && <Badge tone="attention">Ahead of pace</Badge>}
                    </h3>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Link
                        to={monthTransactionsLink(month, { category: line.categoryId, type: 'expense' })}
                        className="inline-flex min-h-9 items-center rounded-md px-2 text-[13px] font-semibold text-accent hover:bg-accent-soft"
                      >
                        Transactions
                      </Link>
                      <IconButton label={`Edit ${fmt.categoryName(line.categoryId)} budget`} size="sm" onClick={() => setEditor({ open: true, categoryId: line.categoryId, budgetId: line.budgetId })}>
                        <Pencil className="size-4" aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Remove ${fmt.categoryName(line.categoryId)} budget`} size="sm" onClick={() => setRemoving(line)}>
                        <Trash2 className="size-4" aria-hidden="true" />
                      </IconButton>
                    </div>
                  </div>
                  <div className="mt-3 sm:pl-12">
                    <div className="flex items-center gap-4">
                      <div className="min-w-0 flex-1">
                        <ProgressBar
                          value={line.usedPercent ?? 0}
                          tone={lineTone(line)}
                          marker={inCurrentMonth && line.limitMinor > 0 ? (line.expectedByNowMinor / line.limitMinor) * 100 : null}
                          markerLabel="Where you’d expect to be by today"
                          label={`${fmt.categoryName(line.categoryId)} budget used`}
                        />
                      </div>
                      <span className="num w-14 shrink-0 text-right text-[13px] font-semibold">{fmt.percent(line.usedPercent)}</span>
                    </div>
                    <div className="num mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px] text-ink-2">
                      <span>
                        <span className="font-semibold text-ink">{fmt.money(line.spentMinor)}</span> spent of {fmt.money(line.limitMinor)}
                      </span>
                      <span className={cn(line.remainingMinor < 0 && 'text-danger')}>
                        {line.remainingMinor < 0 ? 'Over by' : 'Left'} <strong className="font-semibold">{fmt.money(Math.abs(line.remainingMinor))}</strong>
                      </span>
                    </div>
                    {/* The plain "X left." message repeats the figure above, so only notes that add something are shown. */}
                    {!(message.tone === 'neutral' && line.status === 'on-track') && (
                      <p className={cn('mt-1.5 text-[13px]', message.tone === 'attention' ? 'text-warn' : message.tone === 'positive' ? 'text-accent' : 'text-ink-2')}>{message.text}</p>
                    )}
                    {expected > 0 && <p className="mt-1 text-[12px] text-ink-3">≈ {fmt.money(expected)} in bills is still expected this month in this category (an estimate, not counted until paid).</p>}
                  </div>
                </li>
              );
            })}
          </ul>

          {report.unbudgetedByCategory.length > 0 && (
            <Panel variant="sage" className="mt-6" title="Spending without a budget" description="These categories have spending this month but no limit.">
              <ul className="divide-y divide-line">
                {report.unbudgetedByCategory.map((u) => (
                  <li key={u.key} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="font-medium">{fmt.categoryName(u.key)}</span>
                    <span className="flex items-center gap-3">
                      <span className="num">{fmt.money(u.amountMinor)}</span>
                      {u.key !== UNCATEGORIZED && data.categoriesById.get(u.key)?.archived === false ? (
                        <Button size="sm" onClick={() => setEditor({ open: true, categoryId: u.key, budgetId: null })}>
                          Set budget
                        </Button>
                      ) : u.key === UNCATEGORIZED ? (
                        <Link to={monthTransactionsLink(month, { category: 'uncategorized' })} className="text-[13px] font-semibold text-accent underline-offset-4 hover:underline">
                          Categorize
                        </Link>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <Button icon={<Copy className="size-4" aria-hidden="true" />} onClick={copyToNext}>
              Copy these budgets to {fmt.month(nextMonth)}
            </Button>
            <Link to="/settings#budgets" className="inline-flex min-h-9 items-center text-[13px] font-semibold text-accent underline-offset-4 hover:underline">
              Warning at {data.settings.budgetWarningThreshold}% · change
            </Link>
          </div>
        </>
      )}

      <details className="mt-8 rounded-2xl bg-sage px-5 py-4 text-sm text-ink-2">
        <summary className="min-h-7 cursor-pointer font-semibold text-ink">How budgets are calculated</summary>
        <ul className="mt-3 list-disc space-y-1.5 pl-5">
          <li>Each month has its own budgets. Editing one month never changes another, so your history stays accurate.</li>
          <li>“Spent” is the total of expenses in that category during the selected month. Transfers between your accounts and excluded transactions never count.</li>
          <li>Spending in categories without a budget is “unbudgeted”: it’s part of your total spending, but not of budget used or remaining.</li>
          <li>Expected recurring bills are shown as estimates and only count once you record them as paid.</li>
          <li>Going over isn’t automatically bad. If a purchase was worth it, you can move budget from another category.</li>
        </ul>
      </details>

      {editor.open && (
        <BudgetDialog
          month={month}
          categoryId={editor.categoryId}
          budgetId={editor.budgetId}
          onClose={() => setEditor({ open: false, categoryId: '', budgetId: null })}
          suggestionFor={(categoryId) => suggestBudget(spendingHistory(categoryId))}
          symbol={currencySymbol(data.settings.currency, data.settings.locale)}
        />
      )}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title="Remove this budget?"
        confirmLabel="Remove budget"
        message={<p>The {removing ? fmt.categoryName(removing.categoryId) : ''} budget for {fmt.month(month)} will be removed. Transactions aren’t affected, and other months keep their budgets.</p>}
      />
    </>
  );
}

function BudgetDialog({
  month,
  categoryId: initialCategory,
  budgetId,
  onClose,
  suggestionFor,
  symbol,
}: {
  month: MonthKey;
  categoryId: ID | '';
  budgetId: ID | null;
  onClose: () => void;
  suggestionFor: (categoryId: ID) => number | null;
  symbol: string;
}) {
  const data = useData();
  const fmt = useFormat();
  const toast = useToast();
  const id = useId();
  const existing = budgetId ? data.budgets.find((b) => b.id === budgetId) : undefined;
  const [categoryId, setCategoryId] = useState<string>(initialCategory);
  const [amount, setAmount] = useState(existing ? minorToInputValue(existing.limitMinor) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const taken = new Set(data.budgets.filter((b) => b.month === month && b.id !== budgetId).map((b) => b.categoryId));
  const options = data.categories.filter((c) => c.kind === 'expense' && (!c.archived || c.id === initialCategory) && !taken.has(c.id));
  const suggestion = categoryId ? suggestionFor(categoryId) : null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!categoryId) nextErrors.categoryId = 'Choose a category.';
    const parsed = parseAmountInput(amount);
    if (!parsed.ok) nextErrors.amount = parsed.error;
    if (Object.keys(nextErrors).length > 0 || !parsed.ok) {
      setErrors(nextErrors);
      focusFirstInvalid();
      return;
    }
    setSaving(true);
    try {
      await setBudget(month, categoryId, parsed.minor);
      toast.success(`${fmt.categoryName(categoryId)} budget ${existing ? 'updated' : 'set'} to ${fmt.money(parsed.minor)} for ${fmt.month(month)}`);
      onClose();
    } catch (error) {
      toast.error(userMessage(error));
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={existing ? 'Edit budget' : 'Add budget'}
      description={`For ${fmt.month(month)} only. Other months keep their own budgets.`}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id} loading={saving}>
            Save budget
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={save} noValidate className="grid gap-4">
        <Field label="Category" htmlFor={`${id}-cat`} error={errors.categoryId}>
          <Select
            id={`${id}-cat`}
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setErrors((er) => ({ ...er, categoryId: '' }));
            }}
            disabled={Boolean(existing)}
            aria-invalid={Boolean(errors.categoryId)}
            aria-describedby={describedBy(`${id}-cat`, errors.categoryId)}
          >
            <option value="">Choose a category…</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Monthly limit"
          htmlFor={`${id}-amount`}
          error={errors.amount}
          hint={
            suggestion ? (
              <>
                You spent about {fmt.money(suggestion)} a month here recently.{' '}
                <button type="button" className="font-medium text-accent hover:underline" onClick={() => setAmount(minorToInputValue(suggestion))}>
                  Use this
                </button>
              </>
            ) : categoryId ? (
              'No spending in this category in the previous three months to base a suggestion on.'
            ) : undefined
          }
        >
          <MoneyInput
            id={`${id}-amount`}
            symbol={symbol}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setErrors((er) => ({ ...er, amount: '' }));
            }}
            placeholder="200.00"
            aria-invalid={Boolean(errors.amount)}
            aria-describedby={describedBy(`${id}-amount`, errors.amount, suggestion || categoryId ? 'hint' : undefined)}
            autoFocus={Boolean(initialCategory)}
          />
        </Field>
        <p className="text-[13px] text-ink-3">A realistic budget starts from what you actually spend, then nudges it toward where you’d like it to be.</p>
      </form>
    </Dialog>
  );
}
