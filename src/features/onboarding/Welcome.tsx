import { ArrowRight, Database, Lightbulb, Lock, Sparkle, Upload } from 'lucide-react';
import { useId, useState } from 'react';
import { BrandMark } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/Field';
import { useToast } from '../../components/ui/Toast';
import { BRAND } from '../../config/brand';
import { createAccount } from '../../data/accounts';
import { readAllData, restoreBackup } from '../../data/dataManagement';
import { loadDemoData } from '../../data/demo';
import { userMessage } from '../../data/errors';
import { updateSettings } from '../../data/settings';
import { parseBackup } from '../../domain/backup';
import { SUPPORTED_CURRENCIES } from '../../domain/money';
import { readFileAsText } from '../../lib/download';
import type { AccountType } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useSync } from '../../sync/SyncProvider';

export function Welcome() {
  const { settings } = useData();
  const synced = useSync() !== null;
  const toast = useToast();
  const id = useId();
  const [currency, setCurrency] = useState(settings.currency);
  const [accountName, setAccountName] = useState('Chequing');
  const [accountType, setAccountType] = useState<AccountType>('checking');
  const [busy, setBusy] = useState<'fresh' | 'demo' | 'restore' | null>(null);
  const [restoreErrors, setRestoreErrors] = useState<string[] | null>(null);

  const startFresh = async () => {
    setBusy('fresh');
    try {
      if (accountName.trim()) await createAccount({ name: accountName, type: accountType, openingBalanceMinor: 0 });
      await updateSettings({ currency, onboarded: true });
    } catch (error) {
      toast.error(userMessage(error));
      setBusy(null);
    }
  };

  const explore = async () => {
    setBusy('demo');
    try {
      await updateSettings({ currency, onboarded: true });
      await loadDemoData();
      toast.success('Sample data loaded. Remove it any time from the banner or Settings.');
    } catch (error) {
      toast.error(userMessage(error));
      setBusy(null);
    }
  };

  const restore = async (file: File) => {
    setRestoreErrors(null);
    setBusy('restore');
    try {
      const result = parseBackup(await readFileAsText(file));
      if (!result.ok) {
        setRestoreErrors(result.errors);
        setBusy(null);
        return;
      }
      // Replace only when nothing of the person's exists yet (it also restores their settings);
      // otherwise merge, which never changes or removes existing records.
      const current = await readAllData();
      const hasOwnData = current.transactions.length + current.accounts.length + current.budgets.length + current.recurring.length + current.goals.length > 0;
      await restoreBackup(result.backup, hasOwnData ? 'merge' : 'replace');
      await updateSettings({ onboarded: true });
      toast.success(`Backup restored: ${result.backup.data.transactions.length} transactions.`);
    } catch (error) {
      toast.error(userMessage(error, 'The backup couldn’t be restored. Nothing was changed.'));
      setBusy(null);
    }
  };

  return (
    <main className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <section className="bg-forest px-5 py-10 text-on-forest sm:px-10 dark:bg-forest-2 sm:py-14 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:px-14 lg:py-14">
        <div className="flex items-center gap-2.5">
          <BrandMark onForest />
          <span className="display text-xl font-semibold">{BRAND.name}</span>
        </div>
        <div className="lg:my-auto">
          <h1 className="display mt-10 max-w-xl text-[34px] leading-[1.08] font-semibold sm:text-[46px] lg:mt-0">Track your money. Understand your habits. Make better decisions.</h1>
          <p className="mt-5 max-w-lg text-[17px] text-on-forest-2">
            {BRAND.name} turns your transactions into plain-language explanations, a budget you can actually keep, and small next steps — with short lessons along the way.
          </p>
          <ul className="mt-10 max-w-lg divide-y divide-forest-line border-y border-forest-line text-[15px]">
            {[
              synced
                ? { icon: Lock, title: 'Private to your account.', body: 'Synced to every device you sign in to, and not end-to-end encrypted. No bank login, no tracking.' }
                : { icon: Lock, title: 'Private by default.', body: 'Everything stays in this browser. No account, no bank login, no tracking.' },
              { icon: Lightbulb, title: 'Insights that explain.', body: 'Each one says what happened, why it matters and what you could do next.' },
              { icon: Database, title: 'Your data, portable.', body: 'Import bank CSVs, export any time, and keep backups you control.' },
            ].map((item) => (
              <li key={item.title} className="flex gap-3 py-3.5">
                <item.icon className="mt-0.5 size-[18px] shrink-0 text-lime" aria-hidden="true" />
                <p>
                  <span className="font-semibold text-on-forest">{item.title}</span> <span className="text-on-forest-2">{item.body}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="px-4 py-10 sm:px-10 sm:py-14 lg:flex lg:flex-col lg:justify-center lg:px-14">
        <div className="mx-auto w-full max-w-xl">
          <h2 className="display text-[26px] leading-tight font-semibold">How would you like to start?</h2>
          <p className="mt-2 text-[15px] text-ink-2">You can switch later: sample data can be removed in one step, and your own entries are always kept separately.</p>

          <section className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" aria-labelledby={`${id}-fresh`}>
            <h3 id={`${id}-fresh`} className="display text-[20px] font-semibold">
              Start with a clean slate
            </h3>
            <p className="mt-1 text-sm text-ink-2">Set your currency and, if you like, your main account. You can add or change both later.</p>
            <div className="mt-4 grid gap-3">
              <Field label="Currency" htmlFor={`${id}-currency`} hint="Amounts are shown in this currency. ClearSpend doesn’t convert between currencies.">
                <Select id={`${id}-currency`} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <Field label="First account" htmlFor={`${id}-account`} optional>
                  <Input id={`${id}-account`} value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Leave empty to skip" maxLength={60} />
                </Field>
                <Field label="Type" htmlFor={`${id}-type`}>
                  <Select id={`${id}-type`} value={accountType} onChange={(e) => setAccountType(e.target.value as AccountType)}>
                    <option value="checking">Chequing</option>
                    <option value="savings">Savings</option>
                    <option value="credit">Credit card</option>
                    <option value="cash">Cash</option>
                  </Select>
                </Field>
              </div>
            </div>
            <Button variant="primary" className="mt-5 w-full" onClick={startFresh} loading={busy === 'fresh'} disabled={busy !== null} icon={<ArrowRight className="size-4" aria-hidden="true" />}>
              Start fresh
            </Button>
          </section>

          <section className="mt-4 rounded-2xl bg-sage p-5 sm:p-6" aria-labelledby={`${id}-demo`}>
            <h3 id={`${id}-demo`} className="display text-[20px] font-semibold">
              Explore with sample data
            </h3>
            <p className="mt-1 text-sm text-ink-2">
              See {BRAND.name} with six months of made-up transactions, budgets, bills and goals. Every sample record is marked “Sample” and can be removed in one step — your own entries are never mixed in.
            </p>
            <Button className="mt-5 w-full" onClick={explore} loading={busy === 'demo'} disabled={busy !== null} icon={<Sparkle className="size-4" aria-hidden="true" />}>
              Load sample data
            </Button>
          </section>

          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line-strong px-5 py-4 text-sm">
            <Upload className="size-4 text-ink-3" aria-hidden="true" />
            <span className="flex-1 text-ink-2">{synced ? 'Have a ClearSpend backup file? Restore it into your account.' : 'Moving from another device or browser? Restore a ClearSpend backup file.'}</span>
            <input
              id={`${id}-restore`}
              type="file"
              accept=".json,application/json"
              className="peer sr-only"
              disabled={busy !== null}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void restore(file);
                e.target.value = '';
              }}
            />
            <label
              htmlFor={`${id}-restore`}
              className="press inline-flex h-9 cursor-pointer items-center rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-semibold hover:border-control hover:bg-subtle peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus"
            >
              {busy === 'restore' ? 'Restoring…' : 'Restore backup'}
            </label>
            {restoreErrors && (
              <div className="w-full rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
                <p className="font-semibold">That file can’t be restored.</p>
                <ul className="mt-1 list-disc pl-5">
                  {restoreErrors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <p className="mt-8 text-[13px] text-ink-3">
            {BRAND.name} offers general financial education, not personalized legal, tax, investment or professional financial advice.
          </p>
        </div>
      </div>
    </main>
  );
}
