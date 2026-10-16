import type { AuthError, User } from '@supabase/supabase-js';
import { createSupabaseRemote } from '../sync/remote';
import { loadSupabase, type SupabaseConfig } from '../sync/supabaseClient';
import { AccountError, type AccountService, type AccountUser } from './account';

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

/** Email links land on the app with their result in the address hash. Read it before Supabase clears it. */
function readEmailLink(): { recovery: boolean; linkError: string | null } {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const failed = params.get('error_code') ?? params.get('error');
  return {
    recovery: params.get('type') === 'recovery',
    linkError: failed ? 'That email link has expired or was already used. Request a new one below.' : null,
  };
}

export function createSupabaseAccount(config: SupabaseConfig): AccountService {
  const emailLink = readEmailLink();
  if (emailLink.linkError) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  const client = () => loadSupabase(config);
  const redirectTo = () => `${window.location.origin}/`;

  return {
    async restoreSession() {
      const supabase = await client();
      const { data, error } = await supabase.auth.getSession();
      const user = data.session ? toUser(data.session.user) : null;
      return { user, offline: !user && !!error && isNetworkError(error), recovery: !!user && emailLink.recovery, linkError: emailLink.linkError };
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
  };
}
