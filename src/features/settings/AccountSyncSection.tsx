import { CloudCheck, KeyRound, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { accountMessage, MIN_PASSWORD_LENGTH } from '../../auth/account';
import { useOptionalAccount } from '../../auth/AccountProvider';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { describedBy, Field, Input } from '../../components/ui/Field';
import { Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { useData } from '../../hooks/useData';
import { syncLabel } from '../../sync/SyncIndicator';
import { useSync } from '../../sync/SyncProvider';

function relativeTime(iso: string, locale: string, now: number): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  if (Math.abs(seconds) < 45) return 'just now';
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return format.format(hours, 'hour');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const account = useOptionalAccount();
  const toast = useToast();
  const id = useId();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setPassword('');
      setError(undefined);
    }
  }, [open]);

  const save = async () => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    setBusy(true);
    try {
      await account?.service.updatePassword(password);
      toast.success('Password changed. Use the new one next time you sign in.');
      onClose();
    } catch (failure) {
      setError(accountMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const hint = 'At least 8 characters. Your other devices stay signed in.';
  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="Change password"
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save password
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="New password" htmlFor={`${id}-password`} error={error} hint={hint}>
          <Input
            id={`${id}-password`}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(`${id}-password`, error, hint)}
          />
        </Field>
      </form>
    </Dialog>
  );
}

/** Settings → Account and sync. Only shown when ClearSpend is connected to an account. */
export function AccountSyncSection() {
  const account = useOptionalAccount();
  const sync = useSync();
  const { settings } = useData();
  const toast = useToast();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!account || !sync) return null;
  const { label } = syncLabel(sync);

  const syncNow = async () => {
    setSyncing(true);
    const ok = await sync.syncNow();
    setSyncing(false);
    setNow(Date.now());
    if (ok) toast.success('Everything is synced.');
  };

  return (
    <Panel
      id="account"
      className="scroll-mt-20"
      title={
        <span className="flex items-center gap-2">
          <CloudCheck className="size-4 text-ink-3" aria-hidden="true" /> Account and sync
        </span>
      }
      description="Your records sync to your account, so they’re the same on every device you sign in to."
    >
      <dl className="grid gap-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
        <dt className="text-ink-2">Signed in as</dt>
        <dd className="font-semibold break-all">{sync.email ?? 'Your account'}</dd>
        <dt className="text-ink-2">Status</dt>
        <dd>
          <span className="font-semibold">{label}</span>
          {sync.pending > 0 && sync.phase !== 'offline' && (
            <span className="text-ink-2">
              {' '}
              · {sync.pending} {sync.pending === 1 ? 'change' : 'changes'} waiting
            </span>
          )}
          {sync.message && <span className="mt-0.5 block text-ink-2">{sync.message}</span>}
        </dd>
        <dt className="text-ink-2">Last synced</dt>
        <dd>{sync.lastSyncedAt ? relativeTime(sync.lastSyncedAt, settings.locale, now) : 'Not yet'}</dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        {sync.needsSignIn && (
          <Button variant="primary" icon={<LogIn className="size-4" aria-hidden="true" />} onClick={() => void account.endSession()}>
            Sign in again
          </Button>
        )}
        <Button icon={<RefreshCw className="size-4" aria-hidden="true" />} loading={syncing} onClick={syncNow}>
          Sync now
        </Button>
        <Button icon={<KeyRound className="size-4" aria-hidden="true" />} onClick={() => setChangingPassword(true)}>
          Change password
        </Button>
        <Button icon={<LogOut className="size-4" aria-hidden="true" />} onClick={() => setConfirmSignOut(true)}>
          Sign out
        </Button>
      </div>

      <ChangePasswordDialog open={changingPassword} onClose={() => setChangingPassword(false)} />
      <ConfirmDialog
        open={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        title={sync.pending > 0 ? 'Sign out with unsynced changes?' : 'Sign out?'}
        confirmLabel={sync.pending > 0 ? 'Sign out and lose them' : 'Sign out'}
        tone={sync.pending > 0 ? 'danger' : 'default'}
        message={
          sync.pending > 0 ? (
            <>
              <p>
                {sync.pending} {sync.pending === 1 ? 'change hasn’t' : 'changes haven’t'} reached your account yet. Signing out now removes {sync.pending === 1 ? 'it' : 'them'} from this browser for good.
              </p>
              <p>Cancel and choose Sync now first{sync.phase === 'offline' ? ' once you’re back online' : ''}.</p>
            </>
          ) : (
            <p>Your records will be removed from this browser. They stay in your account and come back when you sign in again.</p>
          )
        }
        onConfirm={async () => {
          await account.signOut();
        }}
      />
    </Panel>
  );
}
