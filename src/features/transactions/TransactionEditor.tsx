import { Trash2 } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Checkbox, describedBy, Field, Input, MoneyInput, SegmentedControl, Select, Textarea, focusFirstInvalid } from '../../components/ui/Field';
import { Badge } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { createCategory } from '../../data/categories';
import { DataError, userMessage } from '../../data/errors';
import { createTransaction, deleteTransaction, restoreTransactions, updateTransaction } from '../../data/transactions';
import { normalizeDescription } from '../../domain/csvImport';
import { localDateOf, todayISO } from '../../domain/dates';
import { minorToInputValue, parseAmountInput } from '../../domain/money';
import type { TransactionInput } from '../../domain/schemas';
import { categoryKindFor, type ID, type Transaction, type TransactionType } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { currencySymbol } from '../../lib/currency';

export interface NewTransactionDefaults {
  type?: TransactionType;
  date?: string;
  categoryId?: ID | null;
  accountId?: ID | null;
  description?: string;
}

interface EditorApi {
  openNew: (defaults?: NewTransactionDefaults) => void;
  openEdit: (transaction: Transaction) => void;
}

const EditorContext = createContext<EditorApi | null>(null);

export function TransactionEditorProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ open: boolean; editing: Transaction | null; defaults: NewTransactionDefaults; key: number }>({
    open: false,
    editing: null,
    defaults: {},
    key: 0,
  });
  const api = useMemo<EditorApi>(
    () => ({
      openNew: (defaults = {}) => setState((s) => ({ open: true, editing: null, defaults, key: s.key + 1 })),
      openEdit: (transaction) => setState((s) => ({ open: true, editing: transaction, defaults: {}, key: s.key + 1 })),
    }),
    [],
  );
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  return (
    <EditorContext.Provider value={api}>
      {children}
      <TransactionFormDialog key={state.key} open={state.open} editing={state.editing} defaults={state.defaults} onClose={close} />
    </EditorContext.Provider>
  );
}

export function useTransactionEditor(): EditorApi {
  const api = useContext(EditorContext);
  if (!api) throw new Error('useTransactionEditor must be used inside <TransactionEditorProvider>');
  return api;
}

const NEW_CATEGORY = '__new__';

const TYPE_LABELS: Record<TransactionType, string> = { expense: 'Expense', income: 'Income', refund: 'Refund', transfer: 'Transfer' };

/** Descriptions that suggest money moving between the person's own accounts. */
const LOOKS_LIKE_TRANSFER = /\b(to savings|transfer to|savings|tfsa|rrsp|fhsa|visa payment|mastercard payment|credit card payment|card payment)\b/i;

interface FormState {
  type: TransactionType;
  amount: string;
  date: string;
  description: string;
  categoryId: string;
  accountId: string;
  toAccountId: string;
  notes: string;
  excluded: boolean;
}

function initialState(editing: Transaction | null, defaults: NewTransactionDefaults, lastAccountId: string): FormState {
  if (editing) {
    return {
      type: editing.type,
      amount: minorToInputValue(editing.amountMinor),
      date: editing.date,
      description: editing.description,
      categoryId: editing.categoryId ?? '',
      accountId: editing.accountId ?? '',
      toAccountId: editing.toAccountId ?? '',
      notes: editing.notes,
      excluded: editing.excluded,
    };
  }
  return {
    type: defaults.type ?? 'expense',
    amount: '',
    date: defaults.date ?? todayISO(),
    description: defaults.description ?? '',
    categoryId: defaults.categoryId ?? '',
    accountId: defaults.accountId ?? lastAccountId,
    toAccountId: '',
    notes: '',
    excluded: false,
  };
}

const LAST_ACCOUNT_KEY = 'clearspend.lastAccount';

function readLastAccount(): string {
  try {
    return localStorage.getItem(LAST_ACCOUNT_KEY) ?? '';
  } catch {
    return '';
  }
}

function TransactionFormDialog({ open, editing, defaults, onClose }: { open: boolean; editing: Transaction | null; defaults: NewTransactionDefaults; onClose: () => void }) {
  const { categories, accounts, accountsById, transactions, recurringById, importBatches, settings } = useData();
  const fmt = useFormat();
  const toast = useToast();
  const formId = useId();
  const [form, setForm] = useState<FormState>(() => {
    const last = readLastAccount();
    return initialState(editing, defaults, accountsById.has(last) ? last : '');
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [categoryTouched, setCategoryTouched] = useState(Boolean(editing) || Boolean(defaults.categoryId));
  const [suggested, setSuggested] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setErrors({});
  }, [form.type]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const copy = { ...e };
      delete copy[key];
      return copy;
    });
  };

  const categoryKind = categoryKindFor(form.type);
  const kindCategories = categories.filter((c) => c.kind === categoryKind && (!c.archived || c.id === editing?.categoryId));
  const activeAccounts = accounts.filter((a) => !a.archived || a.id === editing?.accountId || a.id === editing?.toAccountId);

  const descriptionSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const t of transactions) {
      if (t.type === 'transfer' || seen.has(t.description)) continue;
      seen.add(t.description);
      list.push(t.description);
      if (list.length >= 150) break;
    }
    return list;
  }, [transactions]);

  const suggestCategory = (description: string, type: TransactionType) => {
    if (categoryTouched || type === 'transfer' || !description.trim()) return;
    const key = normalizeDescription(description);
    const counts = new Map<string, number>();
    for (const t of transactions) {
      if (t.type === type && t.categoryId && normalizeDescription(t.description) === key) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best && categories.find((c) => c.id === best[0] && !c.archived)) {
      setForm((f) => ({ ...f, categoryId: best[0] }));
      setSuggested(true);
    }
  };

  const changeType = (type: TransactionType) => {
    setForm((f) => {
      const stillValid = categories.some((c) => c.id === f.categoryId && c.kind === categoryKindFor(type));
      return { ...f, type, categoryId: type === 'transfer' || !stillValid ? '' : f.categoryId };
    });
    setSuggested(false);
  };

  const addCategory = async () => {
    if (!categoryKind) return;
    try {
      const category = await createCategory({ name: newCategoryName, kind: categoryKind });
      setForm((f) => ({ ...f, categoryId: category.id }));
      setNewCategoryName('');
      setCategoryTouched(true);
      toast.success(`Category “${category.name}” created`);
    } catch (error) {
      setErrors((e) => ({ ...e, newCategory: userMessage(error) }));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    const amount = parseAmountInput(form.amount);
    if (!amount.ok) nextErrors.amount = amount.error;
    if (!form.description.trim()) nextErrors.description = 'Add a description or merchant.';
    if (!form.date) nextErrors.date = 'Enter a date.';
    if (form.categoryId === NEW_CATEGORY) nextErrors.categoryId = 'Create the new category or choose an existing one.';
    if (form.type === 'transfer') {
      if (!form.accountId) nextErrors.accountId = 'Choose the account the money left.';
      if (!form.toAccountId) nextErrors.toAccountId = 'Choose the account the money went to.';
      else if (form.accountId === form.toAccountId) nextErrors.toAccountId = 'Choose two different accounts.';
    }
    if (Object.keys(nextErrors).length > 0 || !amount.ok) {
      setErrors(nextErrors);
      focusFirstInvalid();
      return;
    }
    const input: TransactionInput = {
      type: form.type,
      amountMinor: amount.minor,
      date: form.date,
      description: form.description,
      categoryId: form.type === 'transfer' ? null : form.categoryId || null,
      accountId: form.accountId || null,
      toAccountId: form.type === 'transfer' ? form.toAccountId || null : null,
      notes: form.notes,
      excluded: form.type === 'transfer' ? false : form.excluded,
    };
    setSaving(true);
    try {
      if (editing) {
        await updateTransaction(editing.id, input);
        toast.success('Transaction updated');
      } else {
        await createTransaction(input);
        try {
          if (input.accountId) localStorage.setItem(LAST_ACCOUNT_KEY, input.accountId);
        } catch {
          /* ignore */
        }
        toast.success(`${TYPE_LABELS[form.type]} of ${fmt.money(amount.minor)} added`);
      }
      onClose();
    } catch (error) {
      if (error instanceof DataError && Object.keys(error.fieldErrors).length > 0) {
        const mapped: Record<string, string> = {};
        for (const [key, message] of Object.entries(error.fieldErrors)) mapped[key === 'amountMinor' ? 'amount' : key] = message;
        setErrors(mapped);
      } else {
        toast.error(userMessage(error));
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    try {
      const deleted = await deleteTransaction(editing.id);
      setConfirmDelete(false);
      onClose();
      toast.success('Transaction deleted', deleted ? { label: 'Undo', onClick: () => restoreTransactions([deleted]) } : undefined);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const bill = editing?.recurringId ? recurringById.get(editing.recurringId) : undefined;
  const batch = editing?.importBatchId ? importBatches.find((b) => b.id === editing.importBatchId) : undefined;
  const symbol = currencySymbol(settings.currency, settings.locale);
  const ids = {
    amount: `${formId}-amount`,
    date: `${formId}-date`,
    description: `${formId}-description`,
    category: `${formId}-category`,
    account: `${formId}-account`,
    to: `${formId}-to`,
    notes: `${formId}-notes`,
    newCategory: `${formId}-new-category`,
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={editing ? 'Edit transaction' : 'Add transaction'}
        description={editing ? undefined : 'Record money coming in, going out, or moving between your own accounts.'}
        footer={
          <>
            {editing && (
              <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" type="submit" form={formId} loading={saving}>
              {editing ? 'Save changes' : 'Add transaction'}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="grid gap-4">
          {editing && (editing.isDemo || bill || batch || editing.goalEntryId) && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-subtle px-3 py-2 text-[13px] text-ink-2">
              {editing.isDemo && <Badge tone="sample">Sample</Badge>}
              {bill && <span>Records the “{bill.name}” payment due {fmt.date(editing.recurringDueDate ?? editing.date)}.</span>}
              {batch && (
                <span>
                  Imported from {batch.fileName} on {fmt.date(localDateOf(batch.importedAt))}.
                </span>
              )}
              {editing.goalEntryId && <span>Created with a savings-goal contribution.</span>}
            </div>
          )}

          <SegmentedControl<TransactionType>
            label="Transaction type"
            value={form.type}
            onChange={changeType}
            options={[
              { value: 'expense', label: 'Expense' },
              { value: 'income', label: 'Income' },
              { value: 'refund', label: 'Refund' },
              { value: 'transfer', label: 'Transfer' },
            ]}
            className="w-full"
          />
          {form.type === 'transfer' && (
            <p className="-mt-2 text-[13px] text-ink-3">Transfers move money between your own accounts — like paying a credit card or moving money to savings. They never count as income or spending.</p>
          )}
          {form.type === 'refund' && (
            <p className="-mt-2 text-[13px] text-ink-3">Money back from a purchase. It lowers spending in its category (and that month’s budget) instead of counting as income.</p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount" htmlFor={ids.amount} error={errors.amount}>
              <MoneyInput
                id={ids.amount}
                symbol={symbol}
                value={form.amount}
                onChange={(e) => set('amount', e.target.value)}
                placeholder="0.00"
                aria-invalid={Boolean(errors.amount)}
                aria-describedby={describedBy(ids.amount, errors.amount)}
                autoFocus
                required
              />
            </Field>
            <Field label="Date" htmlFor={ids.date} error={errors.date} hint={form.date > todayISO() ? 'This date is in the future. It will count in that month’s totals.' : undefined}>
              <Input id={ids.date} type="date" value={form.date} onChange={(e) => set('date', e.target.value)} aria-invalid={Boolean(errors.date)} aria-describedby={describedBy(ids.date, errors.date, form.date > todayISO() ? 'future' : undefined)} required />
            </Field>
          </div>

          <Field
            label={form.type === 'income' ? 'Description or payer' : 'Description or merchant'}
            htmlFor={ids.description}
            error={errors.description}
            hint={
              form.type === 'expense' && LOOKS_LIKE_TRANSFER.test(form.description)
                ? 'Moving money to your own savings or paying your own card? Record it as a Transfer so it isn’t counted as spending.'
                : undefined
            }
          >
            <Input
              id={ids.description}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              onBlur={() => suggestCategory(form.description, form.type)}
              list={`${formId}-descriptions`}
              placeholder={form.type === 'income' ? 'Paycheque, client name…' : form.type === 'transfer' ? 'Credit card payment' : form.type === 'refund' ? 'Store that refunded you' : 'Grocery store, café…'}
              maxLength={200}
              aria-invalid={Boolean(errors.description)}
              aria-describedby={describedBy(ids.description, errors.description)}
              required
            />
            <datalist id={`${formId}-descriptions`}>
              {descriptionSuggestions.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Field>

          {form.type !== 'transfer' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Category"
                htmlFor={ids.category}
                error={errors.categoryId}
                hint={suggested ? 'Suggested from similar past transactions.' : undefined}
              >
                <Select
                  id={ids.category}
                  value={form.categoryId}
                  onChange={(e) => {
                    set('categoryId', e.target.value);
                    setCategoryTouched(true);
                    setSuggested(false);
                  }}
                  aria-invalid={Boolean(errors.categoryId)}
                  aria-describedby={describedBy(ids.category, errors.categoryId, suggested ? 'hint' : undefined)}
                >
                  <option value="">Uncategorized</option>
                  {kindCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.archived ? ' (archived)' : ''}
                    </option>
                  ))}
                  <option value={NEW_CATEGORY}>+ New category…</option>
                </Select>
              </Field>
              <Field label="Account" htmlFor={ids.account} optional hint={activeAccounts.length === 0 ? 'Add accounts in Settings to track balances.' : undefined}>
                <Select id={ids.account} value={form.accountId} onChange={(e) => set('accountId', e.target.value)}>
                  <option value="">No account</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From account" htmlFor={ids.account} error={errors.accountId} hint={activeAccounts.length < 2 ? 'Transfers need two accounts. Add them in Settings → Accounts.' : undefined}>
                <Select id={ids.account} value={form.accountId} onChange={(e) => set('accountId', e.target.value)} aria-invalid={Boolean(errors.accountId)} aria-describedby={describedBy(ids.account, errors.accountId)}>
                  <option value="">Choose…</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="To account" htmlFor={ids.to} error={errors.toAccountId}>
                <Select id={ids.to} value={form.toAccountId} onChange={(e) => set('toAccountId', e.target.value)} aria-invalid={Boolean(errors.toAccountId)} aria-describedby={describedBy(ids.to, errors.toAccountId)}>
                  <option value="">Choose…</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}

          {form.categoryId === NEW_CATEGORY && form.type !== 'transfer' && (
            <div className="rounded-lg border border-dashed border-line-strong p-3">
              <Field label={`New ${categoryKind ?? 'expense'} category`} htmlFor={ids.newCategory} error={errors.newCategory}>
                <div className="flex gap-2">
                  <Input
                    id={ids.newCategory}
                    value={newCategoryName}
                    onChange={(e) => {
                      setNewCategoryName(e.target.value);
                      setErrors((er) => ({ ...er, newCategory: '' }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void addCategory();
                      }
                    }}
                    placeholder="Pet care"
                    maxLength={60}
                  />
                  <Button onClick={addCategory} disabled={!newCategoryName.trim()}>
                    Create
                  </Button>
                </div>
              </Field>
            </div>
          )}

          <Field label="Notes" htmlFor={ids.notes} optional>
            <Textarea id={ids.notes} value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={2000} placeholder="Anything you want to remember about this transaction" />
          </Field>

          {form.type !== 'transfer' && (
            <Checkbox
              checked={form.excluded}
              onChange={(e) => set('excluded', e.target.checked)}
              label="Exclude from reports and budgets"
              description="For things like reimbursed work expenses. It stays in your history and still affects tracked account balances."
            />
          )}

          {editing && (
            <p className="text-[12px] text-ink-3">
              Added {new Date(editing.createdAt).toLocaleString(settings.locale)} · Last changed {new Date(editing.updatedAt).toLocaleString(settings.locale)}
            </p>
          )}
        </form>
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        title="Delete this transaction?"
        confirmLabel="Delete"
        message={
          <>
            <p>
              “{editing?.description}” ({editing ? fmt.money(editing.amountMinor) : ''}) will be removed and every total that included it will update.
            </p>
            {bill && <p>This was the payment for “{bill.name}”. If it was the most recent payment, that bill will show as due again.</p>}
            {editing?.goalEntryId && <p>It was recorded with a savings-goal contribution. The contribution stays on the goal — remove it in Savings Goals if it didn’t happen.</p>}
          </>
        }
      />
    </>
  );
}
