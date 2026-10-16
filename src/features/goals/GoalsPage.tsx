import { Archive, ArchiveRestore, ChevronDown, Minus, Pencil, PiggyBank, Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Button, IconButton } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Checkbox, describedBy, Field, Input, MoneyInput, Select, Textarea, focusFirstInvalid } from '../../components/ui/Field';
import { Badge, EmptyState, PageHeader, Panel, ProgressBar, type Tone } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { DataError, userMessage } from '../../data/errors';
import { addGoalEntry, createGoal, deleteGoal, deleteGoalEntry, nextGoalColor, setGoalArchived, updateGoal } from '../../data/goals';
import { GOAL_COLOR_CHOICES } from '../../domain/defaults';
import { entriesForGoal, goalProgress, netSavedInMonth, type GoalProgress, type GoalStatus } from '../../domain/goals';
import { monthKeyOf } from '../../domain/dates';
import { minorToInputValue, parseAmountInput } from '../../domain/money';
import type { Goal, GoalEntry, GoalEntryType } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useToday } from '../../hooks/useToday';
import { cn } from '../../lib/cn';
import { currencySymbol } from '../../lib/currency';

const STATUS: Record<GoalStatus, { label: string; tone: Tone }> = {
  complete: { label: 'Reached', tone: 'positive' },
  'on-track': { label: 'On track', tone: 'positive' },
  behind: { label: 'Behind pace', tone: 'attention' },
  'no-date': { label: 'No target date', tone: 'neutral' },
  'past-due': { label: 'Target date passed', tone: 'attention' },
  'no-history': { label: 'Not enough history', tone: 'neutral' },
};

export function GoalsPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const toast = useToast();
  const [editing, setEditing] = useState<Goal | 'new' | null>(null);
  const [entry, setEntry] = useState<{ goal: Goal; type: GoalEntryType } | null>(null);
  const [deleting, setDeleting] = useState<Goal | null>(null);

  const progress = useMemo(
    () => data.goals.map((g) => goalProgress(g, data.goalEntries, today, fmt.money)),
    [data.goals, data.goalEntries, today, fmt.money],
  );
  const active = progress.filter((p) => !p.goal.archived);
  const archived = progress.filter((p) => p.goal.archived);
  const totalSaved = active.reduce((s, p) => s + p.savedMinor, 0);
  const activeIds = new Set(active.map((p) => p.goal.id));
  const savedThisMonth = netSavedInMonth(data.goalEntries.filter((e) => activeIds.has(e.goalId)), monthKeyOf(today));
  const onTrack = active.filter((p) => p.status === 'on-track' || p.status === 'complete').length;

  const archive = async (goal: Goal, value: boolean) => {
    try {
      await setGoalArchived(goal.id, value);
      toast.success(value ? `${goal.name} archived` : `${goal.name} restored`);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  return (
    <>
      <PageHeader
        title="Savings Goals"
        description="Set money aside for things that matter. Contributions are savings, not spending — they never reduce your spending totals or budgets."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing('new')}>
            New goal
          </Button>
        }
      />

      {active.length > 0 && (
        <section aria-label="Savings summary" className="mb-10 grid gap-x-12 gap-y-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="text-[14px] font-semibold text-ink-2">Saved across goals</p>
            <p className="figure mt-1 text-[44px] leading-[1.02] sm:text-[56px]">{fmt.money(totalSaved)}</p>
            <p className="mt-2 text-[14px] text-ink-2">Set aside, not spent: contributions never count toward spending or budgets.</p>
          </div>
          <dl className="self-end border-t border-ink/80 text-[15px] lg:col-span-5">
            <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
              <dt className="text-ink-2">Saved this month</dt>
              <dd className={cn('num font-semibold', savedThisMonth > 0 && 'text-accent')}>{fmt.money(savedThisMonth, { signed: true })}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
              <dt className="text-ink-2">On track or reached</dt>
              <dd className="num font-semibold">
                {onTrack} of {active.length}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {active.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<PiggyBank className="size-5" aria-hidden="true" />}
            title={archived.length > 0 ? 'No active goals' : 'Create your first savings goal'}
            actions={
              <Button variant="primary" onClick={() => setEditing('new')}>
                New goal
              </Button>
            }
          >
            An emergency fund is a good first goal: many people aim for one month of essential expenses, then build from there. Give it a target and, if you like, a date.
          </EmptyState>
        </Panel>
      ) : (
        <ul className="divide-y divide-line border-y border-ink/80">
          {active.map((p) => (
            <GoalCard
              key={p.goal.id}
              progress={p}
              entries={entriesForGoal(p.goal.id, data.goalEntries)}
              onContribute={() => setEntry({ goal: p.goal, type: 'contribution' })}
              onWithdraw={() => setEntry({ goal: p.goal, type: 'withdrawal' })}
              onEdit={() => setEditing(p.goal)}
              onArchive={() => archive(p.goal, true)}
              onDelete={() => setDeleting(p.goal)}
            />
          ))}
        </ul>
      )}

      {archived.length > 0 && (
        <details className="mt-8">
          <summary className="min-h-11 cursor-pointer py-2 text-[13px] font-semibold text-ink-2 hover:text-ink">Archived goals ({archived.length})</summary>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
            {archived.map((p) => (
              <li key={p.goal.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{p.goal.name}</span>
                  <span className="text-ink-3"> · {fmt.money(p.savedMinor)} of {fmt.money(p.goal.targetMinor)}</span>
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" icon={<ArchiveRestore className="size-3.5" aria-hidden="true" />} onClick={() => archive(p.goal, false)}>
                    Restore
                  </Button>
                  <IconButton label={`Delete ${p.goal.name}`} size="sm" onClick={() => setDeleting(p.goal)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </IconButton>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {editing && <GoalDialog goal={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {entry && <EntryDialog goal={entry.goal} type={entry.type} onClose={() => setEntry(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        confirmLabel="Delete goal"
        message={
          <p>
            The goal and its contribution history will be deleted. Any transfers you recorded alongside contributions stay in your transactions (the money really moved). If you just want it out of the
            way, archive it instead.
          </p>
        }
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteGoal(deleting.id);
            toast.success(`${deleting.name} deleted`);
            setDeleting(null);
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
    </>
  );
}

interface GoalCardProps {
  progress: GoalProgress;
  entries: GoalEntry[];
  onContribute: () => void;
  onWithdraw: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

function GoalCard({ progress: p, entries, onContribute, onWithdraw, onEdit, onArchive, onDelete }: GoalCardProps) {
  const fmt = useFormat();
  const toast = useToast();
  const [showHistory, setShowHistory] = useState(false);
  const [removingEntry, setRemovingEntry] = useState<GoalEntry | null>(null);
  const historyId = useId();
  const status = STATUS[p.status];
  const sorted = [...entries].sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : a.date < b.date ? 1 : -1));

  return (
    <li className="py-6">
      <div className="grid gap-x-12 gap-y-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="inline-block size-2.5 rounded-full" style={{ backgroundColor: p.goal.color }} aria-hidden="true" />
              <h2 className="display truncate text-[20px] leading-snug font-semibold">{p.goal.name}</h2>
              {p.goal.isDemo && <Badge tone="sample">Sample</Badge>}
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
            <div className="-mt-1 flex shrink-0">
              <IconButton label={`Edit ${p.goal.name}`} size="sm" onClick={onEdit}>
                <Pencil className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Archive ${p.goal.name}`} size="sm" onClick={onArchive}>
                <Archive className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Delete ${p.goal.name}`} size="sm" onClick={onDelete}>
                <Trash2 className="size-4" aria-hidden="true" />
              </IconButton>
            </div>
          </div>

          <p className="mt-3 flex items-baseline gap-2">
            <span className="figure text-[32px] leading-none">{fmt.money(p.savedMinor)}</span>
            <span className="num text-sm text-ink-3">of {fmt.money(p.goal.targetMinor)}</span>
          </p>
          <div className="mt-3">
            <ProgressBar value={p.percent} tone="custom" color={p.goal.color} label={`${p.goal.name}: ${Math.round(p.percent)}% saved`} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-1">
            <Button size="sm" variant="primary" icon={<Plus className="size-3.5" aria-hidden="true" />} onClick={onContribute}>
              Add contribution
            </Button>
            <Button size="sm" variant="ghost" icon={<Minus className="size-3.5" aria-hidden="true" />} onClick={onWithdraw} disabled={p.savedMinor <= 0}>
              Withdraw
            </Button>
            <button
              type="button"
              className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-ink-2 hover:bg-subtle sm:min-h-8"
              aria-expanded={showHistory}
              aria-controls={historyId}
              onClick={() => setShowHistory((v) => !v)}
            >
              History ({entries.length})
              <ChevronDown className={cn('size-3.5 transition-transform', showHistory && 'rotate-180')} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-w-0">
          <dl className="num text-sm">
            <div className="flex items-baseline justify-between gap-4 border-b border-line py-2">
              <dt className="text-ink-2">Remaining</dt>
              <dd className="font-semibold">{fmt.money(p.remainingMinor)}</dd>
            </div>
            {p.goal.targetDate && (
              <div className="flex items-baseline justify-between gap-4 border-b border-line py-2">
                <dt className="text-ink-2">Target date</dt>
                <dd className="font-semibold">{fmt.date(p.goal.targetDate)}</dd>
              </div>
            )}
            {p.requiredPerMonthMinor !== null && (
              <div className="flex items-baseline justify-between gap-4 border-b border-line py-2">
                <dt className="text-ink-2">Needed to finish on time</dt>
                <dd className="text-right font-semibold">
                  {fmt.money(p.requiredPerMonthMinor)}/mo
                  <span className="block text-[12px] font-normal text-ink-3">≈ {fmt.money(p.requiredPerWeekMinor ?? 0)}/week</span>
                </dd>
              </div>
            )}
          </dl>
          {p.projection && p.status !== 'complete' && (
            // Estimates carry the same hatched mark as the budget runway, so they never read as a record.
            <p className="mt-3 flex gap-2.5 text-[13px] text-ink-2">
              <span className="hatch mt-0.5 inline-block size-3.5 shrink-0 rounded-[3px] bg-sage-strong ring-1 ring-line-strong" aria-hidden="true" />
              <span>
                <span className="font-semibold text-ink">Estimate: </span>
                {p.projection.projectedDate
                  ? `at about ${fmt.money(p.projection.monthlyPaceMinor)} a month, you’d reach this goal around ${fmt.month(p.projection.projectedDate.slice(0, 7))}.`
                  : 'your recent withdrawals outweigh contributions, so there’s no projected finish date right now.'}
                <span className="mt-1 block text-[12px] text-ink-3">{p.projection.assumptions[0]}</span>
              </span>
            </p>
          )}
          {p.status === 'no-history' && <p className="mt-3 text-[13px] text-ink-3">A projection appears after a couple of contributions spread over at least a month.</p>}
        </div>
      </div>
      {showHistory && (
        <div id={historyId} className="mt-4 rounded-xl bg-sage px-4 py-3">
          {sorted.length === 0 ? (
            <p className="text-[13px] text-ink-3">No entries yet.</p>
          ) : (
            <ul className="max-h-64 divide-y divide-line overflow-y-auto text-sm">
              {sorted.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0">
                    <span className="font-medium">{e.type === 'contribution' ? 'Contribution' : 'Withdrawal'}</span>
                    <span className="text-[12px] text-ink-3">
                      {' '}
                      · {fmt.date(e.date)}
                      {e.note ? ` · ${e.note}` : ''}
                      {e.transactionId ? ' · with transfer' : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className={cn('num font-medium', e.type === 'contribution' ? 'text-accent' : 'text-ink-2')}>
                      {e.type === 'contribution' ? '+' : '−'}
                      {fmt.money(e.amountMinor)}
                    </span>
                    <IconButton label="Remove entry" size="sm" onClick={() => setRemovingEntry(e)}>
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </IconButton>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ConfirmDialog
        open={removingEntry !== null}
        onClose={() => setRemovingEntry(null)}
        title="Remove this entry?"
        confirmLabel="Remove"
        message={
          <>
            <p>
              The {removingEntry?.type} of {removingEntry ? fmt.money(removingEntry.amountMinor) : ''} will be removed from {p.goal.name}.
            </p>
            {removingEntry?.transactionId && <p>The transfer recorded with it will be removed from your transactions too.</p>}
          </>
        }
        onConfirm={async () => {
          if (!removingEntry) return;
          try {
            await deleteGoalEntry(removingEntry.id, true);
            toast.success('Entry removed');
            setRemovingEntry(null);
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
    </li>
  );
}

function GoalDialog({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? minorToInputValue(goal.targetMinor) : '');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '');
  const [starting, setStarting] = useState('');
  const [color, setColor] = useState(goal?.color ?? nextGoalColor(data.goals.length));
  const [notes, setNotes] = useState(goal?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const symbol = currencySymbol(data.settings.currency, data.settings.locale);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Enter a name.';
    const parsedTarget = parseAmountInput(target);
    if (!parsedTarget.ok) nextErrors.target = parsedTarget.error;
    const parsedStart = starting.trim() ? parseAmountInput(starting) : { ok: true as const, minor: 0 };
    if (!parsedStart.ok) nextErrors.starting = parsedStart.error;
    if (Object.keys(nextErrors).length > 0 || !parsedTarget.ok || !parsedStart.ok) {
      setErrors(nextErrors);
      focusFirstInvalid();
      return;
    }
    setSaving(true);
    const input = { name, targetMinor: parsedTarget.minor, targetDate: targetDate || null, color, notes };
    try {
      if (goal) await updateGoal(goal.id, input);
      else await createGoal(input, parsedStart.minor);
      toast.success(goal ? 'Goal updated' : `Goal “${name.trim()}” created`);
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
      title={goal ? 'Edit goal' : 'New savings goal'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id} loading={saving}>
            {goal ? 'Save changes' : 'Create goal'}
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={submit} noValidate className="grid gap-4">
        <Field label="Goal name" htmlFor={`${id}-name`} error={errors.name}>
          <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Emergency fund, new laptop, tuition…" maxLength={100} autoFocus aria-invalid={Boolean(errors.name)} aria-describedby={describedBy(`${id}-name`, errors.name)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Target amount" htmlFor={`${id}-target`} error={errors.target}>
            <MoneyInput id={`${id}-target`} symbol={symbol} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="1,000.00" aria-invalid={Boolean(errors.target)} aria-describedby={describedBy(`${id}-target`, errors.target)} />
          </Field>
          <Field label="Target date" htmlFor={`${id}-date`} optional hint="Used to work out how much to save each month.">
            <Input id={`${id}-date`} type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </Field>
        </div>
        {!goal && (
          <Field label="Already saved" htmlFor={`${id}-start`} optional error={errors.starting} hint="Recorded as a starting contribution dated today.">
            <MoneyInput id={`${id}-start`} symbol={symbol} value={starting} onChange={(e) => setStarting(e.target.value)} placeholder="0.00" />
          </Field>
        )}
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Color</legend>
          <div className="flex flex-wrap gap-2">
            {GOAL_COLOR_CHOICES.map((c) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name={`${id}-color`} value={c} checked={color === c} onChange={() => setColor(c)} className="peer sr-only" aria-label={`Color ${c}`} />
                <span className="block size-8 rounded-full ring-offset-2 ring-offset-surface peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:ring-2 peer-focus-visible:ring-focus" style={{ backgroundColor: c }} />
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Notes" htmlFor={`${id}-notes`} optional>
          <Textarea id={`${id}-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} />
        </Field>
      </form>
    </Dialog>
  );
}

function EntryDialog({ goal, type, onClose }: { goal: Goal; type: GoalEntryType; onClose: () => void }) {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const toast = useToast();
  const id = useId();
  const accounts = data.accounts.filter((a) => !a.archived);
  const savingsAccount = accounts.find((a) => a.type === 'savings');
  const everyday = accounts.find((a) => a.type === 'checking') ?? accounts.find((a) => a.id !== savingsAccount?.id);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [withTransfer, setWithTransfer] = useState(false);
  const [fromAccount, setFromAccount] = useState((type === 'contribution' ? everyday?.id : savingsAccount?.id) ?? '');
  const [toAccount, setToAccount] = useState((type === 'contribution' ? savingsAccount?.id : everyday?.id) ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const saved = goalProgress(goal, data.goalEntries, today).savedMinor;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseAmountInput(amount);
    const nextErrors: Record<string, string> = {};
    if (!parsed.ok) nextErrors.amount = parsed.error;
    else if (type === 'withdrawal' && parsed.minor > saved) nextErrors.amount = `This goal holds ${fmt.money(saved)}.`;
    if (withTransfer) {
      if (!fromAccount) nextErrors.fromAccountId = 'Choose an account.';
      if (!toAccount) nextErrors.toAccountId = 'Choose an account.';
      else if (fromAccount === toAccount) nextErrors.toAccountId = 'Choose a different account.';
    }
    if (Object.keys(nextErrors).length > 0 || !parsed.ok) {
      setErrors(nextErrors);
      focusFirstInvalid();
      return;
    }
    setSaving(true);
    try {
      await addGoalEntry(goal.id, { type, amountMinor: parsed.minor, date, note, transfer: withTransfer ? { fromAccountId: fromAccount, toAccountId: toAccount } : null });
      toast.success(`${type === 'contribution' ? 'Added' : 'Withdrew'} ${fmt.money(parsed.minor)} ${type === 'contribution' ? 'to' : 'from'} ${goal.name}`);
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
      title={type === 'contribution' ? `Add to ${goal.name}` : `Withdraw from ${goal.name}`}
      description={type === 'contribution' ? 'Record money you’ve set aside. This is savings, not spending.' : `Currently saved: ${fmt.money(saved)}.`}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id} loading={saving}>
            {type === 'contribution' ? 'Add contribution' : 'Record withdrawal'}
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={submit} noValidate className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" htmlFor={`${id}-amount`} error={errors.amount}>
            <MoneyInput id={`${id}-amount`} symbol={currencySymbol(data.settings.currency, data.settings.locale)} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus aria-invalid={Boolean(errors.amount)} aria-describedby={describedBy(`${id}-amount`, errors.amount)} />
          </Field>
          <Field label="Date" htmlFor={`${id}-date`}>
            <Input id={`${id}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Note" htmlFor={`${id}-note`} optional>
          <Input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={type === 'contribution' ? 'Payday top-up' : 'Car repair'} />
        </Field>
        {accounts.length >= 2 ? (
          <div className="rounded-lg border border-line p-3">
            <Checkbox
              checked={withTransfer}
              onChange={(e) => setWithTransfer(e.target.checked)}
              label="Also record the move between accounts"
              description="Creates a transfer, which is never counted as income or spending — so nothing is double-counted."
            />
            {withTransfer && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="From" htmlFor={`${id}-from`} error={errors.fromAccountId}>
                  <Select id={`${id}-from`} value={fromAccount} onChange={(e) => setFromAccount(e.target.value)}>
                    <option value="">Choose…</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="To" htmlFor={`${id}-to`} error={errors.toAccountId}>
                  <Select id={`${id}-to`} value={toAccount} onChange={(e) => setToAccount(e.target.value)}>
                    <option value="">Choose…</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[13px] text-ink-3">Tip: add a savings account in Settings to also record the transfer between accounts.</p>
        )}
      </form>
    </Dialog>
  );
}
