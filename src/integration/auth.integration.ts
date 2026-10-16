/**
 * Authentication against the LOCAL Supabase Auth service (GoTrue) and its development mailbox
 * (Mailpit). This proves the flows and settings the app relies on; it does not prove that a hosted
 * project's email provider delivers real email.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { createSupabaseRemote, SyncError } from '../sync/remote';
import { adminClient, APP_URL, deleteUsers, hashParams, openVerifyLink, publicClient, signedInClient, uniqueEmail, verifyLink, waitForEmail } from './localStack';

const created: string[] = [];
afterAll(async () => {
  await deleteUsers(created);
});

describe('local Supabase Auth', () => {
  it('registers, refuses sign-in until the email is confirmed, and confirms through the emailed link', async () => {
    const email = uniqueEmail('signup');
    const client = publicClient(new Map());
    const { data, error } = await client.auth.signUp({ email, password: 'correct horse battery', options: { emailRedirectTo: `${APP_URL}/` } });
    expect(error).toBeNull();
    expect(data.session).toBeNull(); // confirmation required: the app shows "Check your email"
    created.push(data.user!.id);

    const early = await client.auth.signInWithPassword({ email, password: 'correct horse battery' });
    expect(early.error?.code).toBe('email_not_confirmed');

    const mail = await waitForEmail(email, /confirm/i);
    const landing = await openVerifyLink(verifyLink(mail));
    expect(landing.origin).toBe(APP_URL);
    expect(hashParams(landing).get('type')).toBe('signup');
    expect(hashParams(landing).get('access_token')).toBeTruthy();

    const signedIn = await client.auth.signInWithPassword({ email, password: 'correct horse battery' });
    expect(signedIn.error).toBeNull();
    expect(signedIn.data.user?.email).toBe(email);

    // The same link can't be used twice: the app shows "That email link has expired or was already used".
    const again = await openVerifyLink(verifyLink(mail));
    expect(hashParams(again).get('error_code') ?? hashParams(again).get('error')).toBeTruthy();
  });

  it('rejects wrong passwords, unknown emails and weak passwords with the codes the app explains', async () => {
    const email = uniqueEmail('wrongpw');
    created.push(await (async () => {
      const { data } = await adminClient().auth.admin.createUser({ email, password: 'the right password', email_confirm: true });
      return data.user!.id;
    })());
    const client = publicClient();
    expect((await client.auth.signInWithPassword({ email, password: 'the wrong password' })).error?.code).toBe('invalid_credentials');
    expect((await client.auth.signInWithPassword({ email: uniqueEmail('nobody'), password: 'whatever123' })).error?.code).toBe('invalid_credentials');
    expect((await client.auth.signUp({ email: uniqueEmail('weak'), password: 'short7!' })).error?.code).toBe('weak_password');
  });

  it('does not reveal whether an email is registered when signing up again', async () => {
    const email = uniqueEmail('exists');
    const client = publicClient();
    const first = await client.auth.signUp({ email, password: 'first password 1', options: { emailRedirectTo: `${APP_URL}/` } });
    created.push(first.data.user!.id);
    // Straight away, the per-address email interval refuses it (the app says "Too many emails were sent recently").
    const tooSoon = await client.auth.signUp({ email, password: 'second password 2', options: { emailRedirectTo: `${APP_URL}/` } });
    expect(tooSoon.error?.code).toBe('over_email_send_rate_limit');
    // After the interval, it looks exactly like a new sign-up: no error, no session, no hint the email exists.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const second = await client.auth.signUp({ email, password: 'second password 2', options: { emailRedirectTo: `${APP_URL}/` } });
    expect(second.error).toBeNull();
    expect(second.data.session).toBeNull();
  });

  it('resets a password through the emailed recovery link', async () => {
    const email = uniqueEmail('reset');
    const id = (await adminClient().auth.admin.createUser({ email, password: 'old password 1', email_confirm: true })).data.user!.id;
    created.push(id);
    const client = publicClient(new Map());
    expect((await client.auth.resetPasswordForEmail(email, { redirectTo: `${APP_URL}/` })).error).toBeNull();

    const landing = await openVerifyLink(verifyLink(await waitForEmail(email, /reset/i)));
    expect(landing.origin).toBe(APP_URL);
    const params = hashParams(landing);
    expect(params.get('type')).toBe('recovery'); // the app opens "Choose a new password"
    expect((await client.auth.setSession({ access_token: params.get('access_token')!, refresh_token: params.get('refresh_token')! })).error).toBeNull();
    expect((await client.auth.updateUser({ password: 'new password 2' })).error).toBeNull();

    const fresh = publicClient();
    expect((await fresh.auth.signInWithPassword({ email, password: 'old password 1' })).error?.code).toBe('invalid_credentials');
    expect((await fresh.auth.signInWithPassword({ email, password: 'new password 2' })).error).toBeNull();
  });

  it('only redirects email links to allowed addresses', async () => {
    const email = uniqueEmail('redirect');
    const client = publicClient();
    const { data } = await client.auth.signUp({ email, password: 'redirect test 1', options: { emailRedirectTo: 'https://evil.example/steal' } });
    created.push(data.user!.id);
    const landing = await openVerifyLink(verifyLink(await waitForEmail(email, /confirm/i)));
    expect(landing.hostname).not.toBe('evil.example');
    expect(landing.origin).toBe(APP_URL);
  });

  it('turns an expired session whose refresh was revoked into a signed-out sync error, not a crash', async () => {
    const email = uniqueEmail('expired');
    const userId = (await adminClient().auth.admin.createUser({ email, password: 'expiry test 1', email_confirm: true })).data.user!.id;
    created.push(userId);
    const storage = new Map<string, string>();
    const device = publicClient(storage);
    expect((await device.auth.signInWithPassword({ email, password: 'expiry test 1' })).error).toBeNull();
    const remote = createSupabaseRemote(async () => device, userId);
    await expect(remote.pull(null)).resolves.toEqual([]);

    // Signed out everywhere from another device, and this device's access token has run out.
    const other = await signedInClient(email, 'expiry test 1');
    await other.auth.signOut({ scope: 'global' });
    const key = [...storage.keys()].find((k) => k.endsWith('-auth-token'))!;
    const session = JSON.parse(storage.get(key)!) as { expires_at: number };
    storage.set(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 60 }));

    const failure = await remote.pull(null).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(SyncError);
    expect((failure as SyncError).kind).toBe('signed-out');
  });

  it('reports a network failure as offline, not as signed out', async () => {
    const email = uniqueEmail('network');
    const userId = (await adminClient().auth.admin.createUser({ email, password: 'network test 1', email_confirm: true })).data.user!.id;
    created.push(userId);
    const network = { up: true };
    const device = publicClient(new Map(), network);
    expect((await device.auth.signInWithPassword({ email, password: 'network test 1' })).error).toBeNull();
    network.up = false;
    const failure = await createSupabaseRemote(async () => device, userId)
      .push([{ table_name: 'transactions', record_id: 't', data: { id: 't' }, deleted: false, edited_at: new Date().toISOString() }])
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(SyncError);
    expect((failure as SyncError).kind).toBe('offline');
    network.up = true;
    const stored = await adminClient().from('records').select('record_id').eq('user_id', userId);
    expect(stored.data).toEqual([]);
  });
});
