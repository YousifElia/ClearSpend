/**
 * The HOSTED Supabase project, for `npm run test:hosted`. These tests run from your own terminal
 * against the real hosted services, with two dedicated test accounts you create (Supabase dashboard
 * → Authentication → Users → Add user, "Auto Confirm User" on). They use only the publishable key,
 * like the app; there is no admin access from here.
 *
 * Settings, in .env.hosted-tests.local (git-ignored):
 *   HOSTED_SUPABASE_URL              https://<project-ref>.supabase.co
 *   HOSTED_SUPABASE_PUBLISHABLE_KEY  the project's publishable key
 *   HOSTED_PROJECT_REF_CONFIRM       the same <project-ref> again, so the tests can't hit another project
 *   HOSTED_APP_URL                   the deployed site (https://…), for the CORS checks (optional)
 *   HOSTED_USER_A_EMAIL / HOSTED_USER_A_PASSWORD
 *   HOSTED_USER_B_EMAIL / HOSTED_USER_B_PASSWORD
 *
 * The tests delete everything in both test accounts before and after, so they refuse to run if
 * either account holds anything a test run couldn't have made (src/hosted/testData.ts). Never point
 * them at a real account, and never run them at the same time as `npm run test:hosted:e2e`: both use
 * the same two accounts, so one would delete the other's records mid-test.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { hostedSupabaseUrl } from '../config/hostedBuild';
import { foreignRows, refusal, type StoredRow } from './testData';

export interface HostedStack {
  url: string;
  publishableKey: string;
  ref: string;
  appUrl: string | null;
  users: { a: { email: string; password: string }; b: { email: string; password: string } };
}

let cached: HostedStack | null = null;

export function hostedStack(): HostedStack {
  if (cached) return cached;
  const env = process.env;
  const url = hostedSupabaseUrl(env.HOSTED_SUPABASE_URL);
  const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co$/.exec(url ?? '')?.[1] ?? '';
  const missing = ['HOSTED_SUPABASE_PUBLISHABLE_KEY', 'HOSTED_USER_A_EMAIL', 'HOSTED_USER_A_PASSWORD', 'HOSTED_USER_B_EMAIL', 'HOSTED_USER_B_PASSWORD'].filter((name) => !env[name]);
  if (!url || !ref) throw new Error('HOSTED_SUPABASE_URL must be the hosted project, https://<project-ref>.supabase.co (see src/hosted/hostedStack.ts).');
  if (missing.length > 0) throw new Error(`Missing in .env.hosted-tests.local: ${missing.join(', ')}`);
  if (env.HOSTED_PROJECT_REF_CONFIRM !== ref) throw new Error(`HOSTED_PROJECT_REF_CONFIRM must repeat the project ref (${ref}) to run against it.`);
  if (env.HOSTED_USER_A_EMAIL === env.HOSTED_USER_B_EMAIL) throw new Error('The two test accounts must be different.');
  const appUrl = env.HOSTED_APP_URL ? new URL(env.HOSTED_APP_URL).origin : null;
  cached = {
    url,
    publishableKey: env.HOSTED_SUPABASE_PUBLISHABLE_KEY!,
    ref,
    appUrl,
    users: {
      a: { email: env.HOSTED_USER_A_EMAIL!, password: env.HOSTED_USER_A_PASSWORD! },
      b: { email: env.HOSTED_USER_B_EMAIL!, password: env.HOSTED_USER_B_PASSWORD! },
    },
  };
  return cached;
}

/** A client like the app's: publishable key only. `network.up = false` fails every request. */
export function publicClient(network?: { up: boolean }, storage = new Map<string, string>()): SupabaseClient {
  const { url, publishableKey } = hostedStack();
  return createClient(url, publishableKey, {
    global: network && { fetch: (input: RequestInfo | URL, init?: RequestInit) => (network.up ? fetch(input, init) : Promise.reject(new TypeError('Failed to fetch'))) },
    auth: {
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v), removeItem: (k) => void storage.delete(k) },
    },
  });
}

/** A device signed in as test account A or B. `storage` is where its session is kept. */
export async function signedIn(user: 'a' | 'b', network?: { up: boolean }): Promise<{ client: SupabaseClient; id: string; storage: Map<string, string> }> {
  const { email, password } = hostedStack().users[user];
  const storage = new Map<string, string>();
  const client = publicClient(network, storage);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`Couldn't sign in test account ${user.toUpperCase()}: ${error?.message ?? 'no user'}`);
  return { client, id: data.user.id, storage };
}

/**
 * Empty a test account (only its own rows: row level security). Refuses if it holds anything that
 * doesn't look like test data, so a real account is never wiped by mistake.
 */
export async function emptyTestAccount(client: SupabaseClient, label: string): Promise<void> {
  const { data, error } = await client.from('records').select('table_name, record_id, deleted, data');
  if (error) throw new Error(`Couldn't read test account ${label}: ${error.message}`);
  const foreign = foreignRows((data ?? []) as StoredRow[]);
  if (foreign.length > 0) throw new Error(refusal(label, foreign));
  const removed = await client.from('records').delete().neq('record_id', '');
  if (removed.error) throw new Error(`Couldn't empty test account ${label}: ${removed.error.message}`);
}

export const runId = `hosted-${Date.now().toString(36)}`;
