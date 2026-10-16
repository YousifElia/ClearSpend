import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Button, IconButton } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { describedBy, Field, Input, MoneyInput, Select } from '../../components/ui/Field';
import { Badge, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { createAccount, deleteAccount, setAccountArchived, updateAccount } from '../../data/accounts';
import { DataError, userMessage } from '../../data/errors';
import { ACCOUNT_TYPE_LABELS, computeTrackedBalances, describeBalance } from '../../domain/accounts';
import { minorToInputValue, parseAmountInput } from '../../domain/money';
import type { Account, AccountType } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { currencySymbol } from '../../lib/currency';

export function AccountsSection() {
  const data = useData();
  const fmt = useFormat();
  const toast = useToast();
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const balances = useMemo(() => computeTrackedBalances(data.accounts, data.transactions), [data.accounts, data.transactions]);

  return (
    <Panel
      id="accounts"
      className="scroll-mt-20"
      title="Accounts"
      description="Optional. Accounts let you record transfers and see tracked balances. Balances are calculated only from what you record — they are not your bank’s figures."
      action={
        <Button size="sm" icon={<Plus className="size-3.5" aria-hidden="true" />} onClick={() => setEditing('new')}>
          Add account
        </Button>
      }
    >
      {data.accounts.length === 0 ? (
        <p className="text-sm text-ink-2">No accounts yet. Transactions work fine without them.</p>
      ) : (
        <ul className="divide-y divide-line">
          {data.accounts.map((account) => {
            const described = describeBalance(account, balances.get(account.id) ?? 0);
            return (
              <li key={account.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                    {account.name}
                    {account.isDemo && <Badge tone="sample">Sample</Badge>}
                    {account.archived && <Badge>Archived</Badge>}
                  </p>
                  <p className="text-[12px] text-ink-3">{ACCOUNT_TYPE_LABELS[account.type]}</p>
                </div>
                <div className="text-right">
                  <p className="num text-sm font-medium">{fmt.money(described.amountMinor)}</p>
                  <p className="text-[12px] text-ink-3">{described.label}</p>
                </div>
                <div className="flex">
                  <IconButton label={`Edit ${account.name}`} size="sm" onClick={() => setEditing(account)}>
                    <Pencil className="size-4" aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={account.archived ? `Restore ${account.name}` : `Archive ${account.name}`}
                    size="sm"
                    onClick={async () => {
                      try {
                        await setAccountArchived(account.id, !account.archived);
                        toast.success(account.archived ? 'Account restored' : 'Account archived — it’s hidden from forms but kept in history');
                      } catch (error) {
                        toast.error(userMessage(error));
                      }
                    }}
                  >
                    {account.archived ? <ArchiveRestore className="size-4" aria-hidden="true" /> : <Archive className="size-4" aria-hidden="true" />}
                  </IconButton>
                  <IconButton label={`Delete ${account.name}`} size="sm" onClick={() => setDeleting(account)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <AccountDialog account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        confirmLabel="Delete account"
        message={<p>Accounts with transactions can’t be deleted (it would rewrite your history) — archive them instead. Empty accounts are removed permanently.</p>}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteAccount(deleting.id);
            toast.success('Account deleted');
            setDeleting(null);
          } catch (error) {
            toast.error(userMessage(error));
            setDeleting(null);
          }
        }}
      />
    </Panel>
  );
}

function AccountDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'checking');
  const initialBalance = account?.openingBalanceMinor ?? 0;
  const [balance, setBalance] = useState(initialBalance === 0 ? '' : minorToInputValue(Math.abs(initialBalance)));
  const [owes, setOwes] = useState(initialBalance < 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const isCredit = type === 'credit';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    let openingBalanceMinor = 0;
    if (balance.trim()) {
      const parsed = parseAmountInput(balance);
      if (!parsed.ok) {
        setErrors({ openingBalance: parsed.error });
        return;
      }
      // Credit cards store money owed as a negative balance.
      openingBalanceMinor = isCredit || owes ? -parsed.minor : parsed.minor;
    }
    setSaving(true);
    try {
      const input = { name, type, openingBalanceMinor };
      if (account) await updateAccount(account.id, input);
      else await createAccount(input);
      toast.success(account ? 'Account updated' : `${name.trim()} added`);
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
      title={account ? 'Edit account' : 'Add account'}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id} loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={submit} noValidate className="grid gap-4">
        <Field label="Name" htmlFor={`${id}-name`} error={errors.name}>
          <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Everyday chequing" maxLength={60} autoFocus aria-invalid={Boolean(errors.name)} aria-describedby={describedBy(`${id}-name`, errors.name)} />
        </Field>
        <Field label="Type" htmlFor={`${id}-type`}>
          <Select id={`${id}-type`} value={type} onChange={(e) => setType(e.target.value as AccountType)}>
            {(Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]).map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={isCredit ? 'Amount owed when you start tracking' : 'Starting balance'}
          htmlFor={`${id}-balance`}
          optional
          error={errors.openingBalance}
          hint="Used only to calculate a tracked balance from your records. ClearSpend never reads your real bank balance."
        >
          <MoneyInput id={`${id}-balance`} symbol={currencySymbol(data.settings.currency, data.settings.locale)} value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="0.00" />
        </Field>
        {!isCredit && balance.trim() !== '' && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={owes} onChange={(e) => setOwes(e.target.checked)} className="size-4 accent-[var(--cs-accent)]" />
            This account was overdrawn (negative balance)
          </label>
        )}
      </form>
    </Dialog>
  );
}
