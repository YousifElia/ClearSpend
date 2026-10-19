/**
 * Plain-HTTP helpers for the hosted browser tests (Playwright's loader can't load supabase-js).
 * They sign in as the two dedicated test accounts with the publishable key only, like the app, to
 * look at what each account holds and to empty it. Settings come from .env.hosted-tests.local (see
 * src/hosted/hostedStack.ts); run from your own terminal.
 */
import { foreignRows, type StoredRow } from '../src/hosted/testData';

export interface HostedTestEnv {
  supabaseUrl: string;
  publishableKey: string;
  appUrl: string;
  users: Record<'a' | 'b', { email: string; password: string }>;
}

export function hostedTestEnv(): HostedTestEnv | null {
  const env = process.env;
  const supabaseUrl = (env.HOSTED_SUPABASE_URL ?? '').replace(/\/+$/, '');
  const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co$/.exec(supabaseUrl)?.[1];
  if (!ref || env.HOSTED_PROJECT_REF_CONFIRM !== ref || !env.HOSTED_APP_URL || !env.HOSTED_SUPABASE_PUBLISHABLE_KEY) return null;
  if (!env.HOSTED_USER_A_EMAIL || !env.HOSTED_USER_A_PASSWORD || !env.HOSTED_USER_B_EMAIL || !env.HOSTED_USER_B_PASSWORD) return null;
  if (env.HOSTED_USER_A_EMAIL === env.HOSTED_USER_B_EMAIL) return null;
  return {
    supabaseUrl,
    publishableKey: env.HOSTED_SUPABASE_PUBLISHABLE_KEY,
    appUrl: new URL(env.HOSTED_APP_URL).origin,
    users: {
      a: { email: env.HOSTED_USER_A_EMAIL, password: env.HOSTED_USER_A_PASSWORD },
      b: { email: env.HOSTED_USER_B_EMAIL, password: env.HOSTED_USER_B_PASSWORD },
    },
  };
}

function env(): HostedTestEnv {
  const value = hostedTestEnv();
  if (!value) throw new Error('Hosted test settings missing or inconsistent (see src/hosted/hostedStack.ts).');
  return value;
}

async function accessToken(user: 'a' | 'b'): Promise<string> {
  const { supabaseUrl, publishableKey, users } = env();
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(users[user]),
  });
  if (!res.ok) throw new Error(`Couldn't sign in test account ${user.toUpperCase()} (${res.status})`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function rest(user: 'a' | 'b', path: string, init: RequestInit = {}): Promise<Response> {
  const { supabaseUrl, publishableKey } = env();
  return fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: publishableKey, Authorization: `Bearer ${await accessToken(user)}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
}

/** Descriptions of the account's live transactions on the server. */
export async function serverDescriptions(user: 'a' | 'b'): Promise<string[]> {
  const res = await rest(user, 'records?table_name=eq.transactions&deleted=eq.false&select=data');
  if (!res.ok) throw new Error(`Couldn't read test account ${user.toUpperCase()} (${res.status})`);
  return ((await res.json()) as Array<{ data: { description?: string } | null }>).map((r) => r.data?.description ?? '').sort();
}

/** Empty a dedicated test account; refuses if it holds anything a test run couldn't have made. */
export async function emptyTestAccount(user: 'a' | 'b'): Promise<void> {
  const res = await rest(user, 'records?select=table_name,record_id,data,deleted');
  if (!res.ok) throw new Error(`Couldn't read test account ${user.toUpperCase()} (${res.status})`);
  const foreign = foreignRows((await res.json()) as StoredRow[]);
  if (foreign.length > 0) throw new Error(`Test account ${user.toUpperCase()} holds ${foreign.length} records that don't look like test data. Use a dedicated test account.`);
  const removed = await rest(user, 'records?record_id=neq.', { method: 'DELETE' });
  if (!removed.ok) throw new Error(`Couldn't empty test account ${user.toUpperCase()} (${removed.status})`);
}
