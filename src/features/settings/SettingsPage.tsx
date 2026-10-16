import { Landmark, Lock, ShieldCheck, Sparkle, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Checkbox, Field, SegmentedControl, Select } from '../../components/ui/Field';
import { PageHeader, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { BRAND } from '../../config/brand';
import { deleteAllData, removeDemoData } from '../../data/dataManagement';
import { loadDemoData } from '../../data/demo';
import { userMessage } from '../../data/errors';
import { updateSettings } from '../../data/settings';
import { formatDate } from '../../domain/dates';
import { SUPPORTED_LOCALES } from '../../domain/defaults';
import { rulesInsightProvider } from '../../domain/insights/engine';
import { formatMoney, SUPPORTED_CURRENCIES } from '../../domain/money';
import type { DateFormatPreference, Settings, ThemePreference } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useSync } from '../../sync/SyncProvider';
import { AccountsSection } from './AccountsSection';
import { AccountSyncSection } from './AccountSyncSection';
import { CategoriesSection } from './CategoriesSection';
import { DataSection } from './DataSection';

const SECTIONS = [
  ['account', 'Account and sync'],
  ['preferences', 'Preferences'],
  ['budgets', 'Budgets'],
  ['accounts', 'Accounts'],
  ['categories', 'Categories'],
  ['data', 'Data'],
  ['sample', 'Sample data'],
  ['privacy', 'Privacy'],
  ['bank', 'Bank connections'],
] as const;

export function SettingsPage() {
  const data = useData();
  const toast = useToast();
  const id = useId();
  const { settings } = data;
  const synced = useSync() !== null;
  const sections = synced ? SECTIONS : SECTIONS.filter(([anchor]) => anchor !== 'account');
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [confirmRemoveDemo, setConfirmRemoveDemo] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [storage, setStorage] = useState<{ persisted: boolean | null; usage: number | null; quota: number | null }>({ persisted: null, usage: null, quota: null });

  const save = async (patch: Partial<Settings>, message = 'Settings saved') => {
    try {
      await updateSettings(patch);
      toast.success(message);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const refreshStorage = async () => {
    if (!navigator.storage) return;
    const [persisted, estimate] = await Promise.all([navigator.storage.persisted?.() ?? Promise.resolve(null), navigator.storage.estimate?.() ?? Promise.resolve(null)]);
    setStorage({ persisted, usage: estimate?.usage ?? null, quota: estimate?.quota ?? null });
  };

  useEffect(() => {
    void refreshStorage();
  }, [data.transactions.length]);

  const requestPersistence = async () => {
    if (!navigator.storage?.persist) {
      toast.error('This browser doesn’t support persistent storage requests.');
      return;
    }
    const granted = await navigator.storage.persist();
    await refreshStorage();
    if (granted) toast.success('Your browser will keep ClearSpend’s data unless you clear it yourself.');
    else toast.show('The browser declined for now. Browsers often grant this to sites you use regularly or install.');
  };

  const sample = formatMoney(123456, settings.currency, settings.locale);

  return (
    <>
      <PageHeader title="Settings" description="Preferences, accounts, categories and control over your data." />

      <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
        {/* A side index on desktop; a wrapping row of links on smaller screens. */}
        <nav aria-label="Settings sections" className="mb-6 lg:sticky lg:top-9 lg:mb-0 lg:self-start">
          <ul className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-0.5 lg:border-l lg:border-line">
            {sections.map(([anchor, label]) => (
              <li key={anchor}>
                <a
                  href={`#${anchor}`}
                  className="inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-[13px] font-semibold text-ink-2 transition-colors hover:border-control hover:text-ink lg:-ml-px lg:rounded-none lg:border-0 lg:border-l lg:border-transparent lg:px-4 lg:hover:border-ink lg:hover:bg-subtle"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-6">
          <AccountSyncSection />
          <Panel
            id="preferences"
            className="scroll-mt-20"
            title="Preferences"
            description={synced ? 'Saved to your account and applied on every device.' : 'Saved on this device and applied everywhere immediately.'}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Display currency" htmlFor={`${id}-currency`} hint="Changes how amounts are labelled. Amounts aren’t converted between currencies.">
                <Select id={`${id}-currency`} value={settings.currency} onChange={(e) => save({ currency: e.target.value }, `Currency set to ${e.target.value}`)}>
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Number and date language" htmlFor={`${id}-locale`} hint={`Example: ${sample}`}>
                <Select id={`${id}-locale`} value={settings.locale} onChange={(e) => save({ locale: e.target.value })}>
                  {SUPPORTED_LOCALES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Date format" htmlFor={`${id}-datefmt`}>
                <Select id={`${id}-datefmt`} value={settings.dateFormat} onChange={(e) => save({ dateFormat: e.target.value as DateFormatPreference })}>
                  {(['medium', 'iso', 'dmy', 'mdy'] as DateFormatPreference[]).map((f) => (
                    <option key={f} value={f}>
                      {formatDate('2026-10-31', f, settings.locale)}
                      {f === 'medium' ? ' (written out)' : f === 'iso' ? ' (ISO)' : f === 'dmy' ? ' (day/month/year)' : ' (month/day/year)'}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Week starts on" htmlFor={`${id}-week`} hint="Used by the weekly check-in.">
                <Select id={`${id}-week`} value={settings.weekStartsOn} onChange={(e) => save({ weekStartsOn: Number(e.target.value) as 0 | 1 })}>
                  <option value={1}>Monday</option>
                  <option value={0}>Sunday</option>
                </Select>
              </Field>
              <div className="md:col-span-2">
                <p className="mb-1.5 text-[13px] font-medium">Theme</p>
                <SegmentedControl<ThemePreference>
                  label="Theme"
                  value={settings.theme}
                  onChange={(theme) => save({ theme }, theme === 'system' ? 'Theme follows your device' : `${theme === 'dark' ? 'Dark' : 'Light'} theme on`)}
                  options={[
                    { value: 'system', label: 'Match device' },
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                />
              </div>
            </div>
          </Panel>

          <Panel id="budgets" className="scroll-mt-20" title="Budget preferences" description="How and when ClearSpend points out budget issues. Alerts appear inside the app; ClearSpend doesn’t send notifications.">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Warn me when a category reaches" htmlFor={`${id}-threshold`} hint="Shown on Budgets, the dashboard and in Insights.">
                <Select id={`${id}-threshold`} value={settings.budgetWarningThreshold} onChange={(e) => save({ budgetWarningThreshold: Number(e.target.value) })}>
                  {[50, 60, 70, 75, 80, 85, 90, 95, 100].map((v) => (
                    <option key={v} value={v}>
                      {v}% of its budget
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex items-end pb-1">
                <Checkbox
                  checked={settings.pacingAlerts}
                  onChange={(e) => save({ pacingAlerts: e.target.checked })}
                  label="Point out spending that’s ahead of pace"
                  description="For example, 70% of a budget used when only 40% of the month has passed."
                />
              </div>
            </div>
          </Panel>

          <AccountsSection />
          <CategoriesSection />
          <DataSection />

          <Panel id="sample" className="scroll-mt-20" title="Sample data" description="Made-up records for exploring ClearSpend. They’re always labelled “Sample” and kept separate from your own entries.">
            {data.hasDemo ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-2">Sample data is currently loaded.</p>
                <Button variant="danger" onClick={() => setConfirmRemoveDemo(true)}>
                  Remove sample data
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-2">No sample data loaded. Loading it adds six months of example records alongside yours.</p>
                <Button
                  icon={<Sparkle className="size-4" aria-hidden="true" />}
                  loading={loadingDemo}
                  onClick={async () => {
                    setLoadingDemo(true);
                    try {
                      await loadDemoData();
                      toast.success('Sample data loaded');
                    } catch (error) {
                      toast.error(userMessage(error));
                    } finally {
                      setLoadingDemo(false);
                    }
                  }}
                >
                  Load sample data
                </Button>
              </div>
            )}
          </Panel>

          <Panel
            id="privacy"
            className="scroll-mt-20"
            title={
              <span className="flex items-center gap-2">
                <Lock className="size-4 text-ink-3" aria-hidden="true" /> Privacy and storage
              </span>
            }
          >
            <div className="grid gap-3 text-sm text-ink-2">
              {synced ? (
                <>
                  <p>
                    <strong className="font-semibold text-ink">Where your data lives.</strong> {BRAND.name} keeps a working copy of your records in this browser’s local database (IndexedDB) and syncs
                    them to your account on {BRAND.name}’s server (Supabase), so they’re the same on every device you sign in to. Access rules on the server limit each account to its own records.
                    Sample data never leaves this device. There are no analytics or tracking scripts, and fonts are bundled with the app.
                  </p>
                  <p>
                    <strong className="font-semibold text-ink">Limitations to know.</strong> Your records are <em>not end-to-end encrypted</em>: they’re protected by your password and the server’s access
                    rules, and the server’s administrator can see them. The copy in this browser isn’t encrypted by {BRAND.name} either — anyone with access to this browser profile could read it. Signing
                    out removes it from this browser.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong className="font-semibold text-ink">Where your data lives.</strong> All your financial records are stored in this browser’s local database (IndexedDB) on this device.{' '}
                    {BRAND.name} has no server and no account, and never sends your records anywhere. There are no analytics or tracking scripts, and fonts are bundled with the app.
                  </p>
                  <p>
                    <strong className="font-semibold text-ink">Limitations to know.</strong> Browser storage is <em>not encrypted by {BRAND.name}</em> — anyone with access to this browser profile could
                    read it. Data isn’t synced between devices or browsers. Clearing site data, uninstalling the browser or using a private window can erase it, so download a backup regularly.
                  </p>
                </>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-3 rounded-lg bg-subtle px-3 py-2.5">
                <ShieldCheck className="size-4 text-ink-3" aria-hidden="true" />
                <span className="flex-1">
                  {storage.persisted === null
                    ? 'Storage persistence status isn’t available in this browser.'
                    : storage.persisted
                      ? 'Persistent storage is on: the browser won’t clear this data automatically to free up space.'
                      : 'Persistent storage is off: the browser may clear data automatically if the device runs low on space.'}
                  {storage.usage !== null && ` Using about ${(storage.usage / 1024 / 1024).toFixed(1)} MB.`}
                </span>
                {storage.persisted === false && (
                  <Button size="sm" onClick={requestPersistence}>
                    Ask browser to keep data
                  </Button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 p-3">
                <div>
                  <p className="font-semibold text-ink">Delete all data</p>
                  <p className="text-[13px]">
                    Permanently removes every transaction, budget, bill, goal, setting and lesson record {synced ? 'from your account and every device signed in to it' : 'from this browser'}.
                  </p>
                </div>
                <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => setConfirmDeleteAll(true)}>
                  Delete everything
                </Button>
              </div>
            </div>
          </Panel>

          <Panel
            id="bank"
            className="scroll-mt-20"
            title={
              <span className="flex items-center gap-2">
                <Landmark className="size-4 text-ink-3" aria-hidden="true" /> Bank connections
              </span>
            }
          >
            <div className="grid gap-2 text-sm text-ink-2">
              <p>
                <strong className="font-semibold text-ink">Not available.</strong> {BRAND.name} doesn’t connect to banks, so it never sees your real balances or downloads transactions automatically. A genuine
                connection needs a supported banking data provider, credentials and a secure server, none of which are configured.
              </p>
              <p>To bring in bank activity, export a CSV from your online banking and use Import. {BRAND.name} will never ask for your bank password.</p>
            </div>
          </Panel>

          <Panel title="About">
            <dl className="grid gap-1 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-2">Version</dt>
                <dd>1.0.0</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-2">Insights</dt>
                <dd className="text-right">{rulesInsightProvider.label} — no AI service configured</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-2">Records stored</dt>
                <dd className="num">
                  {data.transactions.length} transactions · {data.budgets.length} budgets · {data.recurring.length} bills · {data.goals.length} goals
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[12px] text-ink-3">{BRAND.name} provides general financial information and education, not personalized legal, tax, investment or professional financial advice.</p>
          </Panel>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRemoveDemo}
        onClose={() => setConfirmRemoveDemo(false)}
        title="Remove sample data?"
        confirmLabel="Remove sample data"
        message={<p>Only records marked “Sample” are removed. Everything you created yourself stays.</p>}
        onConfirm={async () => {
          try {
            const { removed } = await removeDemoData();
            toast.success(`Sample data removed (${removed} records).`);
            setConfirmRemoveDemo(false);
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
      <ConfirmDialog
        open={confirmDeleteAll}
        onClose={() => setConfirmDeleteAll(false)}
        title="Delete all data?"
        confirmLabel="Delete everything"
        confirmText="DELETE"
        message={
          <>
            <p>
              This permanently deletes all {data.transactions.length} transactions and every other record {synced ? 'in your account, on every device signed in to it' : 'in this browser'}. It can’t be undone.
            </p>
            <p>If you might want this data later, download a backup first (Settings → Data).</p>
          </>
        }
        onConfirm={async () => {
          try {
            await deleteAllData();
            setConfirmDeleteAll(false);
            toast.success('All data deleted. ClearSpend is back to a clean start.');
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
    </>
  );
}
