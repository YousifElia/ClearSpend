import { CalendarClock, ChevronDown, Pause, Pencil, Play, Plus, SkipForward, Trash2, Undo2 } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Button, IconButton } from '../../components/ui/Button';
import { CategoryIcon, UNCATEGORIZED_COLOR } from '../../components/ui/CategoryIcon';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Checkbox, describedBy, Field, Input, MoneyInput, SegmentedControl, Select, Textarea, focusFirstInvalid } from '../../components/ui/Field';
import { Badge, EmptyState, PageHeader, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { DataError, userMessage } from '../../data/errors';
import { createBill, deleteBill, markBillPaid, setBillStatus, skipOccurrence, undoBillPayment, unskipOccurrence, updateBill } from '../../data/recurring';
import { addDays, daysBetween, parseISODate } from '../../domain/dates';
import { minorToInputValue, parseAmountInput } from '../../domain/money';
import { canUndoPayment, findPaymentCandidates, INTERVAL_LABELS, monthlyEquivalentMinor, paymentsForBill } from '../../domain/recurring';
import type { RecurrenceInterval, RecurringBill } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useToday } from '../../hooks/useToday';
import { cn } from '../../lib/cn';
import { currencySymbol } from '../../lib/currency';

type View = 'all' | 'subscriptions';

export function RecurringPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'subscriptions' ? 'subscriptions' : 'all';
  const [editing, setEditing] = useState<RecurringBill | 'new' | null>(null);
  const [paying, setPaying] = useState<RecurringBill | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'cancel' | 'delete'; bill: RecurringBill } | null>(null);

  const bills = useMemo(() => data.recurring.filter((b) => view === 'all' || b.isSubscription), [data.recurring, view]);
  const active = bills.filter((b) => b.status === 'active').sort((a, b) => (a.nextDueDate < b.nextDueDate ? -1 : 1));
  const overdue = active.filter((b) => b.nextDueDate < today);
  const soon = active.filter((b) => b.nextDueDate >= today && b.nextDueDate <= addDays(today, 30));
  const later = active.filter((b) => b.nextDueDate > addDays(today, 30));
  const paused = bills.filter((b) => b.status === 'paused');
  const cancelled = bills.filter((b) => b.status === 'cancelled');

  const activeAll = data.recurring.filter((b) => b.status === 'active');
  const monthlyTotal = activeAll.reduce((s, b) => s + monthlyEquivalentMinor(b), 0);
  const subscriptionsTotal = activeAll.filter((b) => b.isSubscription).reduce((s, b) => s + monthlyEquivalentMinor(b), 0);
  const next7 = activeAll.filter((b) => b.nextDueDate <= addDays(today, 7)).reduce((s, b) => s + b.amountMinor, 0);

  const skip = async (bill: RecurringBill) => {
    try {
      const { skippedDate } = await skipOccurrence(bill.id);
      toast.success(`Skipped ${bill.name} due ${fmt.date(skippedDate)}`, { label: 'Undo', onClick: () => unskipOccurrence(bill.id, skippedDate) });
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const changeStatus = async (bill: RecurringBill, status: RecurringBill['status']) => {
    try {
      await setBillStatus(bill.id, status);
      toast.success(status === 'paused' ? `${bill.name} paused` : status === 'active' ? `${bill.name} is active again` : `${bill.name} cancelled`);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const renderGroup = (title: string, list: RecurringBill[], description?: string) =>
    list.length > 0 && (
      <section aria-label={title} className="mb-6">
        <h2 className="mb-3 flex items-baseline gap-2 display text-[19px] leading-snug font-semibold text-ink">
          {title} {description && <span className="font-sans text-[13px] font-normal text-ink-3">{description}</span>}
        </h2>
        <ul className="divide-y divide-line border-y border-ink/80">
          {list.map((bill) => (
            <BillItem
              key={bill.id}
              bill={bill}
              today={today}
              onPay={() => setPaying(bill)}
              onSkip={() => skip(bill)}
              onEdit={() => setEditing(bill)}
              onPause={() => changeStatus(bill, 'paused')}
              onResume={() => changeStatus(bill, 'active')}
              onCancel={() => setConfirm({ kind: 'cancel', bill })}
              onDelete={() => setConfirm({ kind: 'delete', bill })}
            />
          ))}
        </ul>
      </section>
    );

  return (
    <>
      <PageHeader
        title="Recurring Bills"
        description="Rent, subscriptions, utilities and other regular commitments. Upcoming bills are expected amounts — they only count as spending once you mark them paid."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing('new')}>
            Add bill
          </Button>
        }
      />

      <section aria-label="Commitments summary" className="mb-10 grid gap-x-12 gap-y-5 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <p className="text-[14px] font-semibold text-ink-2">Due in the next 7 days</p>
          <p className="figure mt-1 text-[44px] leading-[1.02] sm:text-[56px]">{fmt.money(next7)}</p>
          <p className="mt-2 text-[14px] text-ink-2">Including anything overdue. Expected amounts: none of this counts as spending until you mark it paid.</p>
        </div>
        <div className="self-end lg:col-span-6">
          <h2 className="border-t border-ink/80 pt-3 text-[13px] font-semibold text-ink-2">Each month, converted from every active schedule</h2>
          <dl className="num mt-1 text-[15px]">
            <div className="flex items-baseline justify-between gap-4 border-b border-line py-2">
              <dt className="text-ink-2">Other bills</dt>
              <dd className="font-semibold">{fmt.money(monthlyTotal - subscriptionsTotal)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-ink/70 py-2">
              <dt className="text-ink-2">
                Subscriptions <span className="text-[13px] text-ink-3">· {fmt.money(subscriptionsTotal * 12)} a year</span>
              </dt>
              <dd className="font-semibold">{fmt.money(subscriptionsTotal)}</dd>
            </div>
            <div className="rule-total flex items-baseline justify-between gap-4 pt-2.5 pb-2">
              <dt className="font-semibold text-ink">Monthly commitments</dt>
              <dd className="figure text-[24px] leading-tight">{fmt.money(monthlyTotal)}</dd>
            </div>
          </dl>
        </div>
      </section>

      <div className="mb-5">
        <SegmentedControl<View>
          label="Show"
          value={view}
          onChange={(v) => setParams(v === 'all' ? {} : { view: v }, { replace: true })}
          options={[
            { value: 'all', label: 'All bills' },
            { value: 'subscriptions', label: 'Subscriptions' },
          ]}
        />
      </div>

      {bills.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<CalendarClock className="size-5" aria-hidden="true" />}
            title={view === 'subscriptions' ? 'No subscriptions recorded' : 'No recurring bills yet'}
            actions={
              <Button variant="primary" onClick={() => setEditing('new')}>
                Add a bill
              </Button>
            }
          >
            {view === 'subscriptions'
              ? 'Add a bill and tick “This is a subscription” to track streaming, apps, memberships and similar services.'
              : 'Add the bills you pay regularly. ClearSpend reminds you what’s coming and records each payment when you mark it paid.'}
          </EmptyState>
        </Panel>
      ) : (
        <>
          {renderGroup('Overdue', overdue, '— not marked paid yet')}
          {renderGroup('Next 30 days', soon)}
          {renderGroup('Later', later)}
          {renderGroup('Paused', paused, '— no reminders while paused')}
          {cancelled.length > 0 && (
            <details className="mb-6">
              <summary className="mb-2 min-h-11 cursor-pointer py-2 text-[13px] font-semibold text-ink-2 hover:text-ink">Cancelled ({cancelled.length})</summary>
              <ul className="divide-y divide-line border-y border-ink/80">
                {cancelled.map((bill) => (
                  <BillItem
                    key={bill.id}
                    bill={bill}
                    today={today}
                    onPay={() => undefined}
                    onSkip={() => undefined}
                    onEdit={() => setEditing(bill)}
                    onPause={() => undefined}
                    onResume={() => changeStatus(bill, 'active')}
                    onCancel={() => undefined}
                    onDelete={() => setConfirm({ kind: 'delete', bill })}
                  />
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {editing && <BillDialog bill={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {paying && <MarkPaidDialog bill={paying} onClose={() => setPaying(null)} />}
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === 'delete' ? `Delete ${confirm.bill.name}?` : `Cancel ${confirm?.bill.name}?`}
        confirmLabel={confirm?.kind === 'delete' ? 'Delete bill' : 'Cancel bill'}
        tone={confirm?.kind === 'delete' ? 'danger' : 'default'}
        message={
          confirm?.kind === 'delete' ? (
            <p>The bill will be removed. Payments you already recorded stay in your transactions as ordinary expenses, because that money really was spent.</p>
          ) : (
            <p>Cancelled bills stop appearing as upcoming and drop out of your commitments. Its payment history is kept, and you can reactivate it later.</p>
          )
        }
        onConfirm={async () => {
          if (!confirm) return;
          try {
            if (confirm.kind === 'delete') {
              await deleteBill(confirm.bill.id);
              toast.success(`${confirm.bill.name} deleted`);
            } else {
              await setBillStatus(confirm.bill.id, 'cancelled');
              toast.success(`${confirm.bill.name} cancelled`);
            }
            setConfirm(null);
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
    </>
  );
}

interface BillItemProps {
  bill: RecurringBill;
  today: string;
  onPay: () => void;
  onSkip: () => void;
  onEdit: () => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

function BillItem({ bill, today, onPay, onSkip, onEdit, onPause, onResume, onCancel, onDelete }: BillItemProps) {
  const data = useData();
  const fmt = useFormat();
  const toast = useToast();
  const [showHistory, setShowHistory] = useState(false);
  const category = bill.categoryId ? data.categoriesById.get(bill.categoryId) : undefined;
  const account = bill.accountId ? data.accountsById.get(bill.accountId) : undefined;
  const payments = useMemo(() => paymentsForBill(bill.id, data.transactions), [bill.id, data.transactions]);
  const days = daysBetween(today, bill.nextDueDate);
  const isActive = bill.status === 'active';
  const historyId = useId();

  const dueText =
    bill.status === 'cancelled'
      ? 'Cancelled'
      : bill.status === 'paused'
        ? `Paused · next would be ${fmt.date(bill.nextDueDate)}`
        : days < 0
          ? `Overdue — was due ${fmt.date(bill.nextDueDate)}`
          : days === 0
            ? 'Due today'
            : days === 1
              ? 'Due tomorrow'
              : `Due ${fmt.date(bill.nextDueDate)} · in ${days} days`;

  const overdue = days < 0 && isActive;
  const [dueYear, dueMonth, dueDay] = bill.nextDueDate.split('-').map(Number) as [number, number, number];
  const stampMonth = new Intl.DateTimeFormat(fmt.locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(dueYear, dueMonth - 1, dueDay)));
  // Only bills that are overdue or due within a week get the solid "Mark paid": one clear action, not nine.
  const imminent = isActive && days <= 7;

  return (
    <li className={cn('py-4', !isActive && 'opacity-80')}>
      <div className="flex items-start gap-3 sm:gap-4">
        <div
          className={cn(
            'flex w-12 shrink-0 flex-col items-center rounded-lg border py-1.5',
            overdue ? 'border-danger/50 bg-danger-soft text-danger' : imminent ? 'border-forest bg-forest text-on-forest dark:border-lime dark:bg-lime dark:text-on-lime' : 'border-line-strong bg-canvas',
          )}
          aria-hidden="true"
        >
          <span className={cn('text-[11px] leading-4 font-semibold', !overdue && !imminent && 'text-ink-3')}>{stampMonth}</span>
          <span className="display num text-[20px] leading-6 font-semibold">{dueDay}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <CategoryIcon icon={category?.icon ?? 'repeat'} color={category?.color ?? UNCATEGORIZED_COLOR} size="sm" />
            <h3 className="truncate text-[15px] font-semibold">{bill.name}</h3>
            {bill.isSubscription && <Badge tone="info">Subscription</Badge>}
            {bill.isDemo && <Badge tone="sample">Sample</Badge>}
            {bill.status === 'paused' && <Badge>Paused</Badge>}
          </div>
          <p className={cn('mt-1 text-[13px]', overdue ? 'font-semibold text-danger' : 'text-ink-2')}>
            {dueText}
            {isActive && <span className="text-ink-3"> · expected</span>}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-3 sm:text-[12px]">
            {INTERVAL_LABELS[bill.interval]} · {fmt.categoryName(bill.categoryId)}
            {account ? ` · ${account.name}` : ''}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="num text-[16px] font-semibold">{fmt.money(bill.amountMinor)}</p>
          {bill.interval !== 'monthly' && <p className="num text-[12px] text-ink-3">≈ {fmt.money(monthlyEquivalentMinor(bill))}/mo</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1 sm:pl-16">
        {isActive && (
          <>
            <Button size="sm" variant={imminent ? 'primary' : 'secondary'} onClick={onPay}>
              Mark paid
            </Button>
            <Button size="sm" variant="ghost" icon={<SkipForward className="size-3.5" aria-hidden="true" />} onClick={onSkip}>
              Skip
            </Button>
          </>
        )}
        {bill.status === 'active' && (
          <Button size="sm" variant="ghost" icon={<Pause className="size-3.5" aria-hidden="true" />} onClick={onPause}>
            Pause
          </Button>
        )}
        {bill.status !== 'active' && (
          <Button size="sm" variant="ghost" icon={<Play className="size-3.5" aria-hidden="true" />} onClick={onResume}>
            {bill.status === 'cancelled' ? 'Reactivate' : 'Resume'}
          </Button>
        )}
        {bill.status !== 'cancelled' && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel bill
          </Button>
        )}
        <span className="ml-auto flex items-center">
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-ink-2 hover:bg-subtle sm:min-h-8"
            aria-expanded={showHistory}
            aria-controls={historyId}
            onClick={() => setShowHistory((v) => !v)}
          >
            {payments.length} payment{payments.length === 1 ? '' : 's'}
            <ChevronDown className={cn('size-3.5 transition-transform', showHistory && 'rotate-180')} aria-hidden="true" />
          </button>
          <IconButton label={`Edit ${bill.name}`} size="sm" onClick={onEdit}>
            <Pencil className="size-4" aria-hidden="true" />
          </IconButton>
          <IconButton label={`Delete ${bill.name}`} size="sm" onClick={onDelete}>
            <Trash2 className="size-4" aria-hidden="true" />
          </IconButton>
        </span>
      </div>
      {showHistory && (
        <div id={historyId} className="mt-3 rounded-xl bg-sage px-4 py-3 sm:ml-16">
          {payments.length === 0 ? (
            <p className="text-[13px] text-ink-3">No payments recorded yet.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {payments.slice(0, 12).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span>
                    <span className="font-medium">Paid {fmt.date(p.date)}</span>
                    <span className="text-[12px] text-ink-3"> · for {fmt.date(p.recurringDueDate ?? p.date)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="num">{fmt.money(p.amountMinor)}</span>
                    {canUndoPayment(bill, p) && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium text-accent hover:bg-accent-soft"
                        onClick={async () => {
                          try {
                            await undoBillPayment(bill.id, p.id);
                            toast.success(`Payment undone — ${bill.name} is due ${fmt.date(p.recurringDueDate ?? p.date)} again`);
                          } catch (error) {
                            toast.error(userMessage(error));
                          }
                        }}
                      >
                        <Undo2 className="size-3" aria-hidden="true" /> Undo
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function MarkPaidDialog({ bill, onClose }: { bill: RecurringBill; onClose: () => void }) {
  const data = useData();
  const fmt = useFormat();
  const toast = useToast();
  const today = useToday();
  const id = useId();
  const candidates = useMemo(() => findPaymentCandidates(bill, data.transactions).slice(0, 5), [bill, data.transactions]);
  const [mode, setMode] = useState<'new' | 'link'>('new');
  const [linkId, setLinkId] = useState(candidates[0]?.id ?? '');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState(minorToInputValue(bill.amountMinor));
  const [accountId, setAccountId] = useState(bill.accountId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseAmountInput(amount);
    if (mode === 'new' && !parsed.ok) {
      setError(parsed.error);
      return;
    }
    setSaving(true);
    try {
      await markBillPaid(bill.id, {
        paidDate: date,
        amountMinor: parsed.ok ? parsed.minor : bill.amountMinor,
        accountId: accountId || null,
        linkTransactionId: mode === 'link' ? linkId : null,
      });
      toast.success(`${bill.name} marked paid for ${fmt.date(bill.nextDueDate)}`);
      onClose();
    } catch (err) {
      setError(err instanceof DataError ? err.message : userMessage(err));
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Mark ${bill.name} paid`}
      description={`For the occurrence due ${fmt.date(bill.nextDueDate)}. The schedule then moves to the next due date.`}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id} loading={saving} disabled={mode === 'link' && !linkId}>
            {mode === 'link' ? 'Link payment' : 'Record payment'}
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={submit} noValidate className="grid gap-4">
        {candidates.length > 0 && (
          <SegmentedControl<'new' | 'link'>
            label="How to record it"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'new', label: 'Record new payment' },
              { value: 'link', label: 'Use existing transaction' },
            ]}
            className="w-full"
          />
        )}
        {mode === 'link' ? (
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] text-ink-2">These expenses look like this payment. Linking one avoids recording it twice.</legend>
            {candidates.map((t) => (
              <label key={t.id} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm', linkId === t.id ? 'border-accent bg-accent-soft/50' : 'border-line')}>
                <input type="radio" name={`${id}-link`} value={t.id} checked={linkId === t.id} onChange={() => setLinkId(t.id)} className="accent-[var(--cs-accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.description}</span>
                  <span className="text-[12px] text-ink-3">{fmt.date(t.date)}</span>
                </span>
                <span className="num font-medium">{fmt.money(t.amountMinor)}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount paid" htmlFor={`${id}-amount`}>
                <MoneyInput id={`${id}-amount`} symbol={currencySymbol(data.settings.currency, data.settings.locale)} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Date paid" htmlFor={`${id}-date`}>
                <Input id={`${id}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Paid from" htmlFor={`${id}-account`} optional>
              <Select id={`${id}-account`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">No account</option>
                {data.accounts
                  .filter((a) => !a.archived)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <p className="text-[13px] text-ink-3">This creates one expense in {fmt.categoryName(bill.categoryId)}. It counts toward that month’s spending and budget from now on.</p>
          </>
        )}
        {error && (
          <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function BillDialog({ bill, onClose }: { bill: RecurringBill | null; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const today = useToday();
  const id = useId();
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? minorToInputValue(bill.amountMinor) : '');
  const [interval, setIntervalValue] = useState<RecurrenceInterval>(bill?.interval ?? 'monthly');
  const [nextDueDate, setNextDueDate] = useState(bill?.nextDueDate ?? today);
  const [categoryId, setCategoryId] = useState(bill?.categoryId ?? '');
  const [accountId, setAccountId] = useState(bill?.accountId ?? '');
  const [isSubscription, setIsSubscription] = useState(bill?.isSubscription ?? false);
  const [notes, setNotes] = useState(bill?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const day = parseISODate(nextDueDate)?.day ?? 1;
  const endOfMonthNote = (interval === 'monthly' || interval === 'quarterly' || interval === 'yearly') && day >= 29;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Enter a name.';
    const parsed = parseAmountInput(amount);
    if (!parsed.ok) nextErrors.amount = parsed.error;
    if (!parseISODate(nextDueDate)) nextErrors.nextDueDate = 'Enter a valid date.';
    if (Object.keys(nextErrors).length > 0 || !parsed.ok) {
      setErrors(nextErrors);
      focusFirstInvalid();
      return;
    }
    setSaving(true);
    const input = { name, amountMinor: parsed.minor, interval, nextDueDate, categoryId: categoryId || null, accountId: accountId || null, isSubscription, notes };
    try {
      if (bill) await updateBill(bill.id, input);
      else await createBill(input);
      toast.success(bill ? 'Bill updated' : `${name.trim()} added`);
      onClose();
    } catch (error) {
      if (error instanceof DataError && Object.keys(error.fieldErrors).length) setErrors(error.fieldErrors);
      else toast.error(userMessage(error));
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={bill ? 'Edit bill' : 'Add recurring bill'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id} loading={saving}>
            {bill ? 'Save changes' : 'Add bill'}
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={submit} noValidate className="grid gap-4">
        <Field label="Name" htmlFor={`${id}-name`} error={errors.name}>
          <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Rent, phone plan, streaming…" maxLength={100} autoFocus aria-invalid={Boolean(errors.name)} aria-describedby={describedBy(`${id}-name`, errors.name)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" htmlFor={`${id}-amount`} error={errors.amount}>
            <MoneyInput id={`${id}-amount`} symbol={currencySymbol(data.settings.currency, data.settings.locale)} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" aria-invalid={Boolean(errors.amount)} aria-describedby={describedBy(`${id}-amount`, errors.amount)} />
          </Field>
          <Field label="Repeats" htmlFor={`${id}-interval`}>
            <Select id={`${id}-interval`} value={interval} onChange={(e) => setIntervalValue(e.target.value as RecurrenceInterval)}>
              {(Object.keys(INTERVAL_LABELS) as RecurrenceInterval[]).map((k) => (
                <option key={k} value={k}>
                  {INTERVAL_LABELS[k]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field
          label={bill ? 'Next due date' : 'First due date'}
          htmlFor={`${id}-due`}
          error={errors.nextDueDate}
          hint={endOfMonthNote ? `In shorter months this bill falls on the last day of the month, then returns to the ${day}th.` : bill ? 'Changing this also changes the day of the month the bill repeats on.' : undefined}
        >
          <Input id={`${id}-due`} type="date" value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} aria-invalid={Boolean(errors.nextDueDate)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor={`${id}-cat`} error={errors.categoryId}>
            <Select id={`${id}-cat`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Uncategorized</option>
              {data.categories
                .filter((c) => c.kind === 'expense' && (!c.archived || c.id === bill?.categoryId))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Paid from" htmlFor={`${id}-account`} optional>
            <Select id={`${id}-account`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">No account</option>
              {data.accounts
                .filter((a) => !a.archived || a.id === bill?.accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        <Checkbox checked={isSubscription} onChange={(e) => setIsSubscription(e.target.checked)} label="This is a subscription" description="Streaming, apps, memberships — anything you could cancel. Subscriptions are totalled separately in Insights." />
        <Field label="Notes" htmlFor={`${id}-notes`} optional>
          <Textarea id={`${id}-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} />
        </Field>
        <p className="text-[13px] text-ink-3">ClearSpend never pays bills for you. It reminds you and records the payment when you mark it paid.</p>
      </form>
    </Dialog>
  );
}
