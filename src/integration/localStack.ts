/**
 * Access to the LOCAL Supabase stack (`npm run supabase:start`) for the integration tests. These run
 * in Node, outside the app: the secret key below is only used here, server-side, to create
 * disposable test users and to inspect stored rows. The app itself only ever gets the publishable key.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';

export interface LocalStack {
  apiUrl: string;
  publishableKey: string;
  secretKey: string;
  mailpitUrl: string;
}

/** Where the local app runs (`npm run dev:local-supabase`); the Auth redirect allow-list points here. */
export const APP_URL = 'http://localhost:5175';

let cached: LocalStack | null = null;

export function localStack(): LocalStack {
  if (cached) return cached;
  const out = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  const status = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string | undefined>;
  const apiUrl = status.API_URL ?? '';
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(apiUrl)) {
    throw new Error(`Not a local Supabase stack (${apiUrl || 'no API URL'}). Start it with npm run supabase:start.`);
  }
  cached = {
    apiUrl,
    publishableKey: status.PUBLISHABLE_KEY ?? status.ANON_KEY ?? '',
    secretKey: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY ?? '',
    mailpitUrl: status.MAILPIT_URL ?? status.INBUCKET_URL ?? '',
  };
  return cached;
}

/**
 * A client like the app's: publishable key only. Sessions live in `storage` when given. With
 * `network`, setting `network.up = false` makes every request fail the way a dropped connection does.
 */
export function publicClient(storage?: Map<string, string>, network?: { up: boolean }): SupabaseClient {
  const { apiUrl, publishableKey } = localStack();
  return createClient(apiUrl, publishableKey, {
    global: network && {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => (network.up ? fetch(input, init) : Promise.reject(new TypeError('Failed to fetch'))),
    },
    auth: {
      persistSession: storage !== undefined,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: storage && {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => void storage.set(key, value),
        removeItem: (key) => void storage.delete(key),
      },
    },
  });
}

/** Test-only administrator (secret key, server-side). Never used by the app. */
export function adminClient(): SupabaseClient {
  const { apiUrl, secretKey } = localStack();
  return createClient(apiUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const uniqueEmail = (label: string) => `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}@clearspend.test`;

/** A disposable, already-confirmed user (created directly, without the email step). */
export async function createConfirmedUser(email: string, password: string): Promise<string> {
  const { data, error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`Couldn't create test user: ${error?.message}`);
  return data.user.id;
}

export async function deleteUsers(ids: string[]): Promise<void> {
  const admin = adminClient();
  for (const id of ids) await admin.auth.admin.deleteUser(id);
}

export async function signedInClient(email: string, password: string): Promise<SupabaseClient> {
  const client = publicClient(new Map());
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Couldn't sign in ${email}: ${error.message}`);
  return client;
}

// ---------------------------------------------------------------- local mailbox (Mailpit)

export interface Email {
  id: string;
  subject: string;
  html: string;
  text: string;
}

export async function emailsTo(address: string): Promise<Array<{ ID: string; Subject: string; Created: string }>> {
  const { mailpitUrl } = localStack();
  const res = await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  if (!res.ok) throw new Error(`Mailpit search failed: ${res.status}`);
  const body = (await res.json()) as { messages?: Array<{ ID: string; Subject: string; Created: string }> };
  return body.messages ?? [];
}

/** The newest email to `address` whose subject matches, waiting for it to arrive. */
export async function waitForEmail(address: string, subject: RegExp, timeoutMs = 20_000): Promise<Email> {
  const { mailpitUrl } = localStack();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const match = (await emailsTo(address)).find((m) => subject.test(m.Subject));
    if (match) {
      const res = await fetch(`${mailpitUrl}/api/v1/message/${match.ID}`);
      const body = (await res.json()) as { ID: string; Subject: string; HTML: string; Text: string };
      return { id: body.ID, subject: body.Subject, html: body.HTML, text: body.Text };
    }
    if (Date.now() > deadline) throw new Error(`No email matching ${subject} to ${address} within ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** The link in one of ClearSpend's own emails (supabase/templates): the app's address and a one-time code. */
export function emailedCode(email: Email): { link: URL; tokenHash: string; type: string | null } {
  const href = /href="([^"]*#token_hash=[^"]*)"/.exec(email.html)?.[1];
  if (!href) throw new Error(`No ClearSpend link in "${email.subject}"`);
  const link = new URL(href.replace(/&amp;/g, '&'));
  const params = hashParams(link);
  return { link, tokenHash: params.get('token_hash') ?? '', type: params.get('type') };
}

/** Where Supabase's default emails would link for the same code: its own address, which redirects to the app. */
export function defaultLink(tokenHash: string, type: 'signup' | 'recovery', redirectTo: string): string {
  return `${localStack().apiUrl}/auth/v1/verify?${new URLSearchParams({ token: tokenHash, type, redirect_to: redirectTo }).toString()}`;
}

/** Open a default link like a browser would, without following the final redirect. */
export async function openVerifyLink(link: string): Promise<URL> {
  const res = await fetch(link, { redirect: 'manual' });
  const location = res.headers.get('location');
  if (!location) throw new Error(`Verification link didn't redirect (status ${res.status})`);
  return new URL(location);
}

export function hashParams(url: URL): URLSearchParams {
  return new URLSearchParams(url.hash.replace(/^#/, ''));
}
