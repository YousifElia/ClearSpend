/**
 * The signed-in account, when ClearSpend is connected to Supabase. A session stored on this device
 * keeps working offline: if it can't be refreshed for lack of a connection, the app opens with the
 * account this device is linked to and syncs once the connection is back.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db as appDb, type ClearSpendDB } from '../data/db';
import { clearLocalCopy, getMeta } from '../sync/engine';
import { exclusive } from '../sync/lock';
import type { AccountService, AccountUser } from './account';

export type AccountState =
  | { status: 'loading' }
  | { status: 'signed-out'; notice: string | null }
  /** Opened from a password-reset email: a new password is needed first. */
  | { status: 'recovery'; user: AccountUser }
  | { status: 'signed-in'; user: AccountUser; offline: boolean };

interface AccountContextValue {
  state: AccountState;
  service: AccountService;
  db: ClearSpendDB;
  /** Sign out on this device and remove its copy of the records (other devices are unaffected). */
  signOut(): Promise<void>;
  /**
   * End the session but keep this browser's records exactly as they are, e.g. to decline uploading
   * them, or to sign in again after a session expired. Signing back in to the same account resumes.
   */
  endSession(): Promise<void>;
  /** Called once a new password has been saved after a reset link. */
  finishRecovery(user: AccountUser): void;
}

const AccountContext = createContext<AccountContextValue | null>(null);

const OFFLINE_NOTICE = 'You’re offline. Signing in needs a connection the first time on each device.';

export function AccountProvider({ service, db = appDb, children }: { service: AccountService; db?: ClearSpendDB; children: ReactNode }) {
  const [state, setState] = useState<AccountState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    const stop = service.onChange((event) => {
      if (!active) return;
      setState((previous) => {
        if (event.type === 'signed-out') return { status: 'signed-out', notice: null };
        if (event.type === 'password-recovery') return { status: 'recovery', user: event.user };
        // A token refresh during recovery shouldn't skip the new-password step.
        if (previous.status === 'recovery') return previous;
        return { status: 'signed-in', user: event.user, offline: false };
      });
    });

    const offlineFallback = async (): Promise<AccountState> => {
      const meta = await getMeta(db);
      return meta.ownerUserId
        ? { status: 'signed-in', user: { id: meta.ownerUserId, email: meta.ownerEmail }, offline: true }
        : { status: 'signed-out', notice: OFFLINE_NOTICE };
    };

    void (async () => {
      let next: AccountState;
      try {
        const restored = await service.restoreSession();
        if (restored.user) next = restored.recovery ? { status: 'recovery', user: restored.user } : { status: 'signed-in', user: restored.user, offline: false };
        else if (restored.offline) next = await offlineFallback();
        else next = { status: 'signed-out', notice: restored.linkError };
      } catch {
        // The account library couldn't load (usually no connection).
        next = await offlineFallback();
      }
      // An auth event may already have arrived; it is newer than the stored session.
      if (active) setState((previous) => (previous.status === 'loading' ? next : previous));
    })();

    return () => {
      active = false;
      stop();
    };
  }, [service, db]);

  const signOut = useCallback(async () => {
    await exclusive(async () => {
      await service.signOut().catch(() => undefined);
      await clearLocalCopy(db);
    });
    setState({ status: 'signed-out', notice: null });
  }, [service, db]);

  const endSession = useCallback(async () => {
    await service.signOut().catch(() => undefined);
    setState({ status: 'signed-out', notice: null });
  }, [service]);

  const finishRecovery = useCallback((user: AccountUser) => setState({ status: 'signed-in', user, offline: false }), []);

  const value = useMemo(() => ({ state, service, db, signOut, endSession, finishRecovery }), [state, service, db, signOut, endSession, finishRecovery]);
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const value = useContext(AccountContext);
  if (!value) throw new Error('useAccount must be used inside <AccountProvider>');
  return value;
}

/** The account context, or null when ClearSpend runs without an account (local-only). */
export function useOptionalAccount(): AccountContextValue | null {
  return useContext(AccountContext);
}
