import type { AuthError, User } from '@supabase/supabase-js';
import { createSupabaseRemote } from '../sync/remote';
import { loadSupabase, type SupabaseConfig } from '../sync/supabaseClient';
import { AccountError, BankError, type AccountService, type AccountUser, type BankService, type BankStatus } from './account';

const toUser = (user: User): AccountUser => ({ id: user.id, email: user.email ?? null });

function isNetworkError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AuthRetryableFetchError' || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

function toAccountError(error: AuthError | Error): AccountError {
  if (isNetworkError(error)) return new AccountError('Can’t reach the ClearSpend server. Check your connection and try again.', 'offline');
  const { code, status } = error as AuthError;
  switch (code) {
    case 'invalid_credentials':
      return new AccountError('That email and password don’t match an account.', 'credentials');
    case 'email_not_confirmed':
      return new AccountError('Confirm your email address first: open the link we sent you, then sign in.', 'unconfirmed');
    case 'user_already_exists':
    case 'email_exists':
      return new AccountError('An account with this email already exists. Sign in instead, or reset your password.', 'exists');
    case 'weak_password':
      return new AccountError('That password is too easy to guess. Use at least 8 characters; a few unrelated words work well.', 'weak-password');
    case 'same_password':
      return new AccountError('Choose a password that’s different from your current one.', 'weak-password');
    case 'email_address_invalid':
      return new AccountError('Enter a valid email address.', 'other');
    case 'signup_disabled':
      return new AccountError('New accounts can’t be created right now.', 'other');
    case 'over_email_send_rate_limit':
      return new AccountError('Too many emails were sent recently. Wait a few minutes, then try again.', 'rate-limit');
    case 'over_request_rate_limit':
      return new AccountError('Too many attempts. Wait a few minutes, then try again.', 'rate-limit');
  }
  if (status === 429) return new AccountError('Too many attempts. Wait a few minutes, then try again.', 'rate-limit');
  return new AccountError('Something went wrong on the server. Try again in a moment.', 'other');
}

/** What an email link or Google sign-in left in the address hash. */
export interface AuthRedirect {
  /** A one-time code from one of ClearSpend's own emails, still to be exchanged for a session. */
  code: { tokenHash: string; type: 'email' | 'recovery' } | null;
  /** From a password-reset email: a new password comes before anything else. */
  recovery: boolean;
  linkError: string | null;
}

/**
 * Reads the address hash the app was opened with. ClearSpend's own emails (supabase/templates) link
 * straight here with a one-time code. Supabase's default emails and Google sign-in go through the
 * server first and arrive with a session or an error: read those before Supabase clears them.
 */
export function readAuthRedirect(hash: string): AuthRedirect {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const type = params.get('type');
  const tokenHash = params.get('token_hash');
  if (tokenHash && (type === 'email' || type === 'recovery')) return { code: { tokenHash, type }, recovery: type === 'recovery', linkError: null };
  const code = params.get('error_code');
  const failed = code ?? params.get('error');
  let linkError: string | null = null;
  if (code === 'otp_expired' || /email link/i.test(params.get('error_description') ?? '')) {
    linkError = 'That email link has expired or was already used. Request a new one below.';
  } else if (failed) {
    linkError = 'Signing in didn’t finish. If you cancelled, try again, or use your email and password.';
  }
  return { code: null, recovery: type === 'recovery', linkError };
}

/** What to tell someone whose emailed code was refused. */
function linkProblem(error: AuthError, type: 'email' | 'recovery'): string {
  if (isNetworkError(error)) return 'Can’t reach the ClearSpend server. Check your connection, then open the link in the email again.';
  if (error.code !== 'otp_expired') return toAccountError(error).message;
  return type === 'recovery'
    ? 'That reset link has expired or was already used. Choose “Forgot your password?” to get a new one.'
    : 'That email link has expired or was already used. If you’ve confirmed your address, sign in below.';
}

/** Calls the server's `plaid` function as the signed-in user, turning failures into plain messages. */
async function callPlaid<T>(client: () => ReturnType<typeof loadSupabase>, body: Record<string, unknown>): Promise<T> {
  let result: Awaited<ReturnType<Awaited<ReturnType<typeof loadSupabase>>['functions']['invoke']>>;
  try {
    result = await (await client()).functions.invoke('plaid', { body });
  } catch {
    throw new BankError('Can’t reach the ClearSpend server. Check your connection and try again.', 'offline');
  }
  const { data, error } = result;
  if (!error) return data as T;
  if (error.name === 'FunctionsFetchError' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    throw new BankError('Can’t reach the ClearSpend server. Check your connection and try again.', 'offline');
  }
  const context = (error as { context?: Response }).context;
  throw bankErrorFrom((await context?.json().catch(() => null)) as PlaidFailure | null);
}

interface PlaidFailure {
  error?: string;
  message?: string;
  retryAfterSeconds?: number;
}

/** What the person is told when the `plaid` function refuses or fails a request. */
export function bankErrorFrom(payload: PlaidFailure | null): BankError {
  if (payload?.error === 'not_configured') return new BankError('Bank connections aren’t set up on this ClearSpend server yet.', 'not-configured');
  if (payload?.error === 'rate_limited') {
    const minutes = Math.max(1, Math.ceil((payload.retryAfterSeconds ?? 60) / 60));
    return new BankError(`That’s a lot of bank requests in a short time. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`, 'rate-limited');
  }
  if (payload?.error === 'plaid') return new BankError(payload.message || 'The bank connection service returned an error. Try again in a moment.', 'bank');
  return new BankError('Something went wrong with the bank connection. Try again in a moment.', 'other');
}

function supabaseBank(client: () => ReturnType<typeof loadSupabase>): BankService {
  return {
    status: () => callPlaid<BankStatus>(client, { action: 'status' }),
    linkToken: async (itemId) => (await callPlaid<{ linkToken: string }>(client, { action: 'link_token', itemId })).linkToken,
    exchange: async (publicToken) => {
      const result = await callPlaid<{ itemId: string; institutionName: string | null; transactions: number; ready: boolean }>(client, { action: 'exchange', publicToken });
      return { itemId: result.itemId, institutionName: result.institutionName, transactions: result.transactions, ready: result.ready };
    },
    refresh: async (itemId) => {
      const result = await callPlaid<{ items: Array<{ status: string; transactions: number; ready?: boolean }> }>(client, { action: 'sync', itemId });
      return {
        transactions: result.items.reduce((sum, item) => sum + item.transactions, 0),
        loginRequired: result.items.some((item) => item.status === 'login_required'),
        ready: result.items.every((item) => item.ready !== false),
      };
    },
    disconnect: async (itemId) => {
      await callPlaid(client, { action: 'remove', itemId });
    },
  };
}

export function createSupabaseAccount(config: SupabaseConfig): AccountService {
  const emailLink = readAuthRedirect(window.location.hash);
  // A code works once: take it out of the address, so it's never reloaded, bookmarked or shared.
  if (emailLink.code || emailLink.linkError) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  // A link opened in a tab that already shows ClearSpend only changes the hash: start again to read it.
  window.addEventListener('hashchange', () => {
    if (readAuthRedirect(window.location.hash).code) window.location.reload();
  });
  const client = () => loadSupabase(config);
  const redirectTo = () => `${window.location.origin}/`;

  // Exchanged once, however often it's asked for (React repeats start-up effects in development).
  let exchanged: Promise<string | null> | null = null;
  /** Swaps an emailed code for a session on this device; returns what to say if that didn't work. */
  const exchangeCode = ({ tokenHash, type }: NonNullable<AuthRedirect['code']>) =>
    (exchanged ??= (async () => {
      const { error } = await (await client()).auth.verifyOtp({ token_hash: tokenHash, type });
      return error ? linkProblem(error, type) : null;
    })());

  return {
    async restoreSession() {
      const linkError = emailLink.code ? await exchangeCode(emailLink.code) : emailLink.linkError;
      const { data, error } = await (await client()).auth.getSession();
      const user = data.session ? toUser(data.session.user) : null;
      // A refused reset link must not offer a new password to whoever was already signed in here.
      return { user, offline: !user && !!error && isNetworkError(error), recovery: !!user && emailLink.recovery && !linkError, linkError };
    },

    onChange(listener) {
      let unsubscribe: (() => void) | null = null;
      let active = true;
      void client().then((supabase) => {
        if (!active) return;
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY' && session) listener({ type: 'password-recovery', user: toUser(session.user) });
          else if (event === 'SIGNED_OUT') listener({ type: 'signed-out' });
          else if (session && event !== 'INITIAL_SESSION') listener({ type: 'signed-in', user: toUser(session.user) });
        });
        unsubscribe = () => data.subscription.unsubscribe();
      });
      return () => {
        active = false;
        unsubscribe?.();
      };
    },

    async signUp(email, password) {
      const { data, error } = await (await client()).auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } });
      if (error) throw toAccountError(error);
      return { needsConfirmation: !data.session };
    },

    async signIn(email, password) {
      const { data, error } = await (await client()).auth.signInWithPassword({ email, password });
      if (error) throw toAccountError(error);
      return toUser(data.user);
    },

    async signOut() {
      // Removes the session on this device even when the server can't be reached.
      await (await client()).auth.signOut({ scope: 'local' });
    },

    async providers() {
      // Auth's public settings list the sign-in methods that are turned on.
      try {
        const res = await fetch(`${config.url}/auth/v1/settings`, { headers: { apikey: config.publishableKey } });
        if (!res.ok) return { google: false };
        const body = (await res.json()) as { external?: Record<string, boolean> };
        return { google: body.external?.google === true };
      } catch {
        return { google: false };
      }
    },

    async signInWithGoogle() {
      const { error } = await (await client()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo() } });
      if (error) throw toAccountError(error);
    },

    async resendConfirmation(email) {
      const { error } = await (await client()).auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirectTo() } });
      if (error) throw toAccountError(error);
    },

    async sendPasswordReset(email) {
      const { error } = await (await client()).auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
      if (error) throw toAccountError(error);
    },

    async updatePassword(password) {
      const { error } = await (await client()).auth.updateUser({ password });
      if (error) throw toAccountError(error);
    },

    remote: (userId) => createSupabaseRemote(client, userId),

    bank: () => supabaseBank(client),
  };
}
