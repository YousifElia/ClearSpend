// @vitest-environment jsdom
/**
 * What happens when ClearSpend is opened from an email: its own links carry a one-time code that the
 * app exchanges for a session, and links that no longer work are explained. The local stack's real
 * emails are covered by test:integration:local and test:e2e:local.
 */
import { AuthError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAccount, readAuthRedirect } from './supabaseAccount';

const auth = vi.hoisted(() => ({ verifyOtp: vi.fn(), getSession: vi.fn() }));
vi.mock('../sync/supabaseClient', () => ({ loadSupabase: async () => ({ auth }) }));

const user = { id: 'user-1', email: 'sam@example.com' };
const open = (hash: string) => {
  window.history.replaceState(null, '', `/${hash}`);
  return createSupabaseAccount({ url: 'https://abcdefghijklmnop.supabase.co', publishableKey: 'sb_publishable_test' });
};

beforeEach(() => {
  auth.verifyOtp.mockReset().mockResolvedValue({ data: {}, error: null });
  auth.getSession.mockReset().mockResolvedValue({ data: { session: { user } }, error: null });
});

describe('links in ClearSpend’s own emails', () => {
  it('confirms an account: exchanges the code once and takes it out of the address', async () => {
    const account = open('#token_hash=abc123&type=email');
    expect(window.location.hash).toBe('');
    // React's development mode asks twice; the code only works once.
    const [first, second] = await Promise.all([account.restoreSession(), account.restoreSession()]);
    expect(first).toEqual({ user, offline: false, recovery: false, linkError: null });
    expect(second).toEqual(first);
    expect(auth.verifyOtp.mock.calls).toEqual([[{ token_hash: 'abc123', type: 'email' }]]);
  });

  it('asks for a new password after a reset link', async () => {
    expect(await open('#token_hash=abc123&type=recovery').restoreSession()).toMatchObject({ user, recovery: true, linkError: null });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc123', type: 'recovery' });
  });

  it('explains a link that has expired or was already used', async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: new AuthError('Email link is invalid or has expired', 403, 'otp_expired') });
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect(await open('#token_hash=old&type=email').restoreSession()).toMatchObject({ user: null, linkError: expect.stringContaining('If you’ve confirmed your address, sign in below') });
    expect(await open('#token_hash=old&type=recovery').restoreSession()).toMatchObject({ user: null, linkError: expect.stringContaining('Choose “Forgot your password?”') });
  });

  it('never offers a new password to whoever is already signed in when a reset link is refused', async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: new AuthError('Email link is invalid or has expired', 403, 'otp_expired') });
    expect(await open('#token_hash=old&type=recovery').restoreSession()).toMatchObject({ user, recovery: false });
  });

  it('asks to open the link again when the server can’t be reached', async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: new AuthRetryableFetchError('Failed to fetch', 0) });
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect((await open('#token_hash=abc123&type=email').restoreSession()).linkError).toMatch(/Check your connection, then open the link in the email again/);
  });
});

describe('other ways back into the app', () => {
  it('still reads Supabase’s default email links and Google sign-in', () => {
    expect(readAuthRedirect('')).toEqual({ code: null, recovery: false, linkError: null });
    expect(readAuthRedirect('#bank')).toEqual({ code: null, recovery: false, linkError: null });
    expect(readAuthRedirect('#access_token=a&refresh_token=b&type=recovery')).toEqual({ code: null, recovery: true, linkError: null });
    expect(readAuthRedirect('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid').linkError).toMatch(/expired or was already used/);
    expect(readAuthRedirect('#error=access_denied').linkError).toMatch(/Signing in didn’t finish/);
  });

  it('ignores a code for anything but confirming an account or resetting a password', () => {
    expect(readAuthRedirect('#token_hash=abc&type=email_change').code).toBeNull();
    expect(readAuthRedirect('#token_hash=abc').code).toBeNull();
    expect(readAuthRedirect('#type=email').code).toBeNull();
  });
});

describe('the emails', () => {
  it.each([
    ['confirmation', 'email'],
    ['recovery', 'recovery'],
  ])('%s: links only to the site itself, and loads nothing when opened', (name, type) => {
    const html = readFileSync(`supabase/templates/${name}.html`, 'utf8');
    const link = `{{ .SiteURL }}/#token_hash={{ .TokenHash }}&amp;type=${type}`;
    expect([...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([link, link]);
    // The fragment never reaches the site's own server logs, and the page understands it.
    expect(readAuthRedirect(link.slice(link.indexOf('#')).replace('&amp;', '&')).code?.type).toBe(type);
    expect(html).not.toMatch(/<img|<script|<link|url\(|https?:|supabase/i);
  });
});
