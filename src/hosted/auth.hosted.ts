/**
 * Sign-in flows against the HOSTED Auth service with the two test accounts: wrong passwords, signing
 * out, switching accounts on one device, and a session revoked elsewhere. Registration, email
 * confirmation and password reset need a real inbox and are checked by hand (README, "Private beta").
 * See src/hosted/hostedStack.ts.
 */
import { describe, expect, it } from 'vitest';
import { createSupabaseRemote, SyncError } from '../sync/remote';
import { hostedStack, publicClient, signedIn } from './hostedStack';

describe('hosted project: sign-in and sessions', () => {
  it('refuses a wrong password with the code the app explains, without saying whether the account exists', async () => {
    const { users } = hostedStack();
    const wrong = await publicClient().auth.signInWithPassword({ email: users.a.email, password: `${users.a.password}-wrong` });
    expect(wrong.error?.code).toBe('invalid_credentials');
    const unknown = await publicClient().auth.signInWithPassword({ email: `nobody-${Date.now()}@example.invalid`, password: 'not a real password 1' });
    expect(unknown.error?.code).toBe('invalid_credentials');
  });

  it('signs out: the session is gone and its refresh token no longer works', async () => {
    const { client } = await signedIn('a');
    const before = (await client.auth.getSession()).data.session;
    expect(before?.refresh_token).toBeTruthy();
    expect((await client.auth.signOut()).error).toBeNull();
    expect((await client.auth.getSession()).data.session).toBeNull();
    const reuse = await publicClient().auth.refreshSession({ refresh_token: before!.refresh_token });
    expect(reuse.error).not.toBeNull();
  });

  it('switches accounts on one device: the next account sees only its own records', async () => {
    const { client, id: aId } = await signedIn('a');
    expect((await client.auth.getUser()).data.user?.id).toBe(aId);
    await client.auth.signOut();
    const { users } = hostedStack();
    const { data } = await client.auth.signInWithPassword({ email: users.b.email, password: users.b.password });
    expect(data.user?.id).not.toBe(aId);
    const rows = ((await client.from('records').select('user_id')).data ?? []) as Array<{ user_id: string }>;
    expect(rows.every((r) => r.user_id === data.user?.id)).toBe(true);
    await client.auth.signOut();
  });

  it('turns a session signed out everywhere into a "sign in again" sync error, not a crash', async () => {
    const laptop = await signedIn('a');
    const remote = createSupabaseRemote(async () => laptop.client, laptop.id);
    await expect(remote.pull(null)).resolves.toBeInstanceOf(Array);

    // Signed out everywhere from another device, and the laptop's access token has run out.
    const phone = await signedIn('a');
    await phone.client.auth.signOut({ scope: 'global' });
    const key = [...laptop.storage.keys()].find((k) => k.endsWith('-auth-token'))!;
    const session = JSON.parse(laptop.storage.get(key)!) as { expires_at: number };
    laptop.storage.set(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 60 }));

    const failure = await remote.pull(null).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(SyncError);
    expect((failure as SyncError).kind).toBe('signed-out');
  });
});
