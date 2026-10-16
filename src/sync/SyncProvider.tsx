/**
 * Background sync for the signed-in account: shortly after each change, when the window regains
 * focus, when the connection comes back, and every minute while the app is open.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClearSpendDB } from '../data/db';
import { AccountMismatchError, getMeta, syncOnce, type SyncRemote } from './engine';
import { exclusive } from './lock';
import { SyncError } from './remote';

export type SyncPhase = 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncState {
  phase: SyncPhase;
  /** Local changes not yet saved to the account. */
  pending: number;
  lastSyncedAt: string | null;
  /** Why the last sync failed, in plain language. */
  message: string | null;
  /** The session ended (expired or revoked): signing in again resumes syncing. */
  needsSignIn: boolean;
  email: string | null;
  /** Resolves true when the round finished without errors. */
  syncNow(): Promise<boolean>;
}

const SyncContext = createContext<SyncState | null>(null);

export const OFFLINE_MESSAGE = 'You’re offline. Changes are saved on this device and will sync when you reconnect.';

export function describeSyncError(error: unknown): { phase: 'offline' | 'error'; message: string; needsSignIn?: boolean } {
  const offline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    (error instanceof SyncError && error.kind === 'offline') ||
    (error instanceof TypeError && /fetch|network/i.test(error.message));
  if (offline) return { phase: 'offline', message: OFFLINE_MESSAGE };
  if (error instanceof SyncError && error.kind === 'signed-out') {
    return { phase: 'error', message: 'Your session has ended. Sign in again to keep syncing; your changes are kept on this device meanwhile.', needsSignIn: true };
  }
  if (error instanceof AccountMismatchError) return { phase: 'error', message: 'This device is linked to a different account. Sign out and sign in again.' };
  return { phase: 'error', message: 'Couldn’t sync just now. ClearSpend will try again shortly; your changes are safe on this device.' };
}

interface SyncProviderProps {
  db: ClearSpendDB;
  remote: SyncRemote;
  userId: string;
  email: string | null;
  children: ReactNode;
  debounceMs?: number;
  intervalMs?: number;
}

export function SyncProvider({ db, remote, userId, email, children, debounceMs = 1500, intervalMs = 60_000 }: SyncProviderProps) {
  const pending = useLiveQuery(() => db.syncOutbox.count(), [db]) ?? 0;
  const lastSyncedAt = useLiveQuery(async () => (await getMeta(db)).lastSyncedAt, [db]) ?? null;
  const [phase, setPhase] = useState<SyncPhase>('synced');
  const [message, setMessage] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const running = useRef<Promise<boolean> | null>(null);
  const again = useRef(false);

  const syncNow = useCallback((): Promise<boolean> => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const round = (async () => {
      try {
        do {
          again.current = false;
          setPhase('syncing');
          await exclusive(() => syncOnce(db, remote, userId));
        } while (again.current);
        setPhase('synced');
        setMessage(null);
        setNeedsSignIn(false);
        return true;
      } catch (error) {
        const described = describeSyncError(error);
        setPhase(described.phase);
        setMessage(described.message);
        setNeedsSignIn(described.needsSignIn === true);
        return false;
      } finally {
        running.current = null;
      }
    })();
    running.current = round;
    return round;
  }, [db, remote, userId]);

  // Soon after local changes, batched.
  useEffect(() => {
    if (pending === 0) return;
    const timer = window.setTimeout(() => void syncNow(), debounceMs);
    return () => window.clearTimeout(timer);
  }, [pending, syncNow, debounceMs]);

  // On open, on reconnect, on return to the window, and periodically.
  useEffect(() => {
    void syncNow();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncNow();
    };
    const onOffline = () => {
      setPhase('offline');
      setMessage(OFFLINE_MESSAGE);
    };
    const onOnline = () => void syncNow();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void syncNow();
    }, intervalMs);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [syncNow, intervalMs]);

  const value = useMemo<SyncState>(
    () => ({ phase, pending, lastSyncedAt, message, needsSignIn, email, syncNow }),
    [phase, pending, lastSyncedAt, message, needsSignIn, email, syncNow],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

/** Sync status, or null when ClearSpend runs without an account (local-only). */
export function useSync(): SyncState | null {
  return useContext(SyncContext);
}
