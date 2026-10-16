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
  resendConfirmation(email: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  remote(userId: string): SyncRemote;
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
