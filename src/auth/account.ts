/**
 * Everything the app needs from the account backend, behind one small interface so the screens
 * can be tested with a fake. `createSupabaseAccount` in `./supabaseAccount` is the real one.
 */
import type { SyncRemote } from '../sync/engine';

export interface AccountUser {
  id: string;
  email: string | null;
}

export interface RestoredSession {
  user: AccountUser | null;
  /** The stored session couldn't be checked because there's no connection. */
  offline: boolean;
  /** Opened from a password-reset email: ask for a new password before anything else. */
  recovery: boolean;
  /** An email link that was expired or already used. */
  linkError: string | null;
}

export type AccountEvent = { type: 'signed-in'; user: AccountUser } | { type: 'signed-out' } | { type: 'password-recovery'; user: AccountUser };

export interface AccountService {
  restoreSession(): Promise<RestoredSession>;
  onChange(listener: (event: AccountEvent) => void): () => void;
  /** `needsConfirmation` when the account must be confirmed from an email before signing in. */
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  signIn(email: string, password: string): Promise<AccountUser>;
  /** Ends the session on this device only; other devices stay signed in. */
  signOut(): Promise<void>;
  /** Sign-in methods the server has turned on, besides email and password. */
  providers(): Promise<{ google: boolean }>;
  /** Leaves the page for Google's sign-in, which returns to ClearSpend signed in. */
  signInWithGoogle(): Promise<void>;
  resendConfirmation(email: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  remote(userId: string): SyncRemote;
  /** Bank connections through Plaid, run by the server's `plaid` function. */
  bank(): BankService;
}

export interface BankConnection {
  itemId: string;
  institutionName: string | null;
  /** `login_required`: the bank needs the person to sign in again (Reconnect). */
  status: 'ok' | 'login_required' | 'error';
  connectedAt: string;
  lastRefreshedAt: string | null;
}

export interface BankStatus {
  /** False when the server has no Plaid keys. */
  configured: boolean;
  /** `sandbox`: Plaid's test banks only. */
  environment: 'sandbox' | 'production';
  items: BankConnection[];
}

export interface BankService {
  status(): Promise<BankStatus>;
  /** A token for Plaid Link; with an item, for signing in to that bank again. */
  linkToken(itemId?: string): Promise<string>;
  /**
   * After Plaid Link succeeds: store the connection on the server and bring in its transactions.
   * `ready` is false while Plaid is still preparing the bank's transactions (a few seconds).
   */
  exchange(publicToken: string): Promise<{ itemId: string; institutionName: string | null; transactions: number; ready: boolean }>;
  refresh(itemId?: string): Promise<{ transactions: number; loginRequired: boolean; ready: boolean }>;
  disconnect(itemId: string): Promise<void>;
}

export type BankErrorKind = 'offline' | 'not-configured' | 'bank' | 'rate-limited' | 'other';

export class BankError extends Error {
  constructor(
    message: string,
    readonly kind: BankErrorKind,
  ) {
    super(message);
    this.name = 'BankError';
  }
}

export type AccountErrorKind = 'offline' | 'credentials' | 'unconfirmed' | 'exists' | 'weak-password' | 'rate-limit' | 'other';

export class AccountError extends Error {
  constructor(
    message: string,
    readonly kind: AccountErrorKind,
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

export const MIN_PASSWORD_LENGTH = 8;

export function accountMessage(error: unknown): string {
  if (error instanceof AccountError) return error.message;
  return 'Something went wrong. Try again in a moment.';
}
