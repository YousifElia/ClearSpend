/**
 * Order of things when ClearSpend has accounts: sign in → link this device's copy to the account
 * (asking first if it holds records made before sign-in) → first sync → the app. After the first
 * sync the app opens straight away, even offline.
 *
 * Nothing here deletes or uploads the person's records without an explicit choice: declining,
 * signing out from a warning, or a failed first sync all keep this browser's records as they are.
 */
import { CloudOff, CloudUpload, Download, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BrandMark } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { useToast } from '../components/ui/Toast';
import { buildBackup } from '../data/dataManagement';
import { userMessage } from '../data/errors';
import { downloadText, timestampForFilename } from '../lib/download';
import { bindToAccount, getMeta, syncOnce, type LocalSummary } from '../sync/engine';
import { exclusive } from '../sync/lock';
import { BankAutoRefresh } from '../sync/BankAutoRefresh';
import { describeSyncError, SyncProvider } from '../sync/SyncProvider';
import type { AccountUser } from './account';
import { useAccount } from './AccountProvider';
import { AuthScreen } from './AuthScreen';

function StatusScreen({ icon, title, children, actions }: { icon?: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        <BrandMark className="mb-8" />
        {icon}
        <h1 className="display text-[26px] leading-tight font-semibold">{title}</h1>
        {children && <div className="mt-3 space-y-3 text-[15px] text-ink-2">{children}</div>}
        {actions && <div className="mt-6 flex flex-wrap gap-3">{actions}</div>}
      </div>
    </main>
  );
}

function Working({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center gap-2.5 text-sm text-ink-3" role="status">
      <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
      {label}
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function summaryLines(s: LocalSummary): string[] {
  return [
    s.transactions && plural(s.transactions, 'transaction', 'transactions'),
    s.accounts && plural(s.accounts, 'account', 'accounts'),
    s.budgets && plural(s.budgets, 'budget', 'budgets'),
    s.recurring && plural(s.recurring, 'recurring bill', 'recurring bills'),
    s.goals && plural(s.goals, 'savings goal', 'savings goals'),
    s.goalEntries && plural(s.goalEntries, 'goal contribution or withdrawal', 'goal contributions and withdrawals'),
    s.categories && plural(s.categories, 'category you created or changed', 'categories you created or changed'),
    s.other > 0 && 'your settings, lesson progress and import history',
  ].filter((line): line is string => typeof line === 'string');
}

function ConsentScreen({ user, summary, onUpload, onDecline }: { user: AccountUser; summary: LocalSummary; onUpload: () => void; onDecline: () => void }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const downloadBackup = async () => {
    setSaving(true);
    try {
      const backup = await buildBackup();
      downloadText(`clearspend-backup-${timestampForFilename()}.json`, JSON.stringify(backup, null, 2), 'application/json');
      toast.success('Backup downloaded. Keep it somewhere safe: it contains all your financial records.');
    } catch (error) {
      toast.error(userMessage(error, 'The backup couldn’t be created. Nothing was changed.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <StatusScreen
      icon={<CloudUpload className="mb-4 size-7 text-accent" aria-hidden="true" />}
      title="Add this browser’s records to your account?"
      actions={
        <>
          <Button variant="primary" onClick={onUpload}>
            Add them to my account
          </Button>
          <Button icon={<Download className="size-4" aria-hidden="true" />} loading={saving} onClick={downloadBackup}>
            Download a backup first
          </Button>
          <Button variant="ghost" onClick={onDecline}>
            Not now
          </Button>
        </>
      }
    >
      <p>
        This browser already has records made before you signed in as <strong className="font-semibold text-ink">{user.email ?? 'this account'}</strong>:
      </p>
      <ul className="list-disc space-y-0.5 pl-5 text-ink">
        {summaryLines(summary).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p>
        <strong className="font-semibold text-ink">If you add them,</strong> nothing already in your account is replaced. Where the account and this browser have the same record, the
        account’s version is kept; everything else from this browser is uploaded and appears on your other devices.
        {summary.sample > 0 && ` The ${plural(summary.sample, 'sample record', 'sample records')} stay on this browser and are never uploaded.`}
      </p>
      <p>
        <strong className="font-semibold text-ink">Not now</strong> signs you out and leaves this browser’s records exactly as they are.
      </p>
    </StatusScreen>
  );
}

type Phase =
  | { kind: 'linking' }
  | { kind: 'consent'; summary: LocalSummary }
  | { kind: 'first-sync'; merging: boolean }
  | { kind: 'other-account'; pending: number }
  | { kind: 'failed'; offline: boolean; message: string; merging: boolean }
  | { kind: 'ready' };

function DeviceLink({ user, children }: { user: AccountUser; children: ReactNode }) {
  const { service, db, endSession } = useAccount();
  const remote = useMemo(() => service.remote(user.id), [service, user.id]);
  const [phase, setPhase] = useState<Phase>({ kind: 'linking' });
  const started = useRef(false);

  const link = useCallback(
    async (options: { discardOtherAccount?: boolean; uploadLocal?: boolean } = {}) => {
      setPhase({ kind: 'linking' });
      let merging = false;
      try {
        const result = await exclusive(() => bindToAccount(db, user, options));
        if (result.kind === 'other-account' || result.kind === 'needs-consent') {
          setPhase(result.kind === 'needs-consent' ? { kind: 'consent', summary: result.summary } : result);
          return;
        }
        const meta = await getMeta(db);
        merging = meta.mergePending;
        if (meta.lastSyncedAt) {
          setPhase({ kind: 'ready' });
          return;
        }
        setPhase({ kind: 'first-sync', merging });
        await exclusive(() => syncOnce(db, remote, user.id));
        setPhase({ kind: 'ready' });
      } catch (error) {
        const described = describeSyncError(error);
        setPhase({ kind: 'failed', offline: described.phase === 'offline', message: described.message, merging });
      }
    },
    [db, remote, user],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void link();
  }, [link]);

  if (phase.kind === 'ready') {
    return (
      <SyncProvider db={db} remote={remote} userId={user.id} email={user.email}>
        <BankAutoRefresh />
        {children}
      </SyncProvider>
    );
  }
  if (phase.kind === 'linking') return <Working label="Opening your account…" />;
  if (phase.kind === 'first-sync') return <Working label={phase.merging ? 'Adding this browser’s records to your account…' : 'Loading your records…'} />;
  if (phase.kind === 'consent') {
    return <ConsentScreen user={user} summary={phase.summary} onUpload={() => void link({ uploadLocal: true })} onDecline={() => void endSession()} />;
  }

  if (phase.kind === 'other-account') {
    return (
      <StatusScreen
        icon={<TriangleAlert className="mb-4 size-7 text-warn" aria-hidden="true" />}
        title="This browser has unsynced changes from another account"
        actions={
          <>
            <Button onClick={() => void endSession()}>Sign out and keep them</Button>
            <Button variant="danger" onClick={() => void link({ discardOtherAccount: true })}>
              Remove them and continue
            </Button>
          </>
        }
      >
        <p>
          {plural(phase.pending, 'change', 'changes')} made here under a different account {phase.pending === 1 ? 'hasn’t' : 'haven’t'} reached that account yet. Continuing as{' '}
          <strong className="font-semibold text-ink">{user.email ?? 'this account'}</strong> removes {phase.pending === 1 ? 'it' : 'them'} from this browser for good. They are never added
          to this account.
        </p>
        <p>To keep {phase.pending === 1 ? 'it' : 'them'}, sign out here, then sign in with the other account while online and let it sync.</p>
      </StatusScreen>
    );
  }

  return (
    <StatusScreen
      icon={phase.offline ? <CloudOff className="mb-4 size-7 text-ink-3" aria-hidden="true" /> : <TriangleAlert className="mb-4 size-7 text-warn" aria-hidden="true" />}
      title={phase.offline ? 'Connect to load your account' : 'Couldn’t load your account'}
      actions={
        <>
          <Button variant="primary" onClick={() => void link()}>
            Try again
          </Button>
          <Button onClick={() => void endSession()}>Sign out</Button>
        </>
      }
    >
      <p>{phase.offline ? 'The first time you sign in on a device, ClearSpend needs a connection to load your records.' : phase.message}</p>
      {phase.merging && <p>The records on this browser are safe: nothing has been removed, and they’ll be added once this works.</p>}
    </StatusScreen>
  );
}

export function AccountGate({ children }: { children: ReactNode }) {
  const { state } = useAccount();
  if (state.status === 'loading') return <Working label="Loading…" />;
  if (state.status === 'signed-out') return <AuthScreen notice={state.notice} />;
  if (state.status === 'recovery') return <AuthScreen initialMode="new-password" />;
  // Keyed by account, so switching accounts always re-links the device.
  return (
    <DeviceLink key={state.user.id} user={state.user}>
      {children}
    </DeviceLink>
  );
}
