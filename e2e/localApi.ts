/**
 * Server-side helpers for the browser tests, as plain HTTP calls to the LOCAL Supabase stack (the
 * Playwright runner can't load supabase-js). The service-role key is read from `supabase status` in
 * this Node process only; the app in the browser never sees it.
 */
import { execFileSync } from 'node:child_process';

interface Stack {
  apiUrl: string;
  serviceKey: string;
  mailpitUrl: string;
}

let cached: Stack | null = null;

function stack(): Stack {
  if (cached) return cached;
  const out = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  const status = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string | undefined>;
  const apiUrl = status.API_URL ?? '';
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(apiUrl)) throw new Error(`Not a local Supabase stack: ${apiUrl || 'none'}`);
  cached = { apiUrl, serviceKey: status.SERVICE_ROLE_KEY ?? '', mailpitUrl: status.MAILPIT_URL ?? status.INBUCKET_URL ?? '' };
  return cached;
}

async function admin(path: string, init: RequestInit = {}): Promise<unknown> {
  const { apiUrl, serviceKey } = stack();
  const res = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} failed: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export const uniqueEmail = (label: string) => `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}@clearspend.test`;

/** A disposable, already-confirmed user (created directly, without the email step). */
export async function createConfirmedUser(email: string, password: string): Promise<string> {
  const user = (await admin('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email, password, email_confirm: true }) })) as { id: string };
  return user.id;
}

export async function deleteUsers(ids: string[]): Promise<void> {
  for (const id of ids) await admin(`/auth/v1/admin/users/${id}`, { method: 'DELETE' }).catch(() => undefined);
}

export async function userIdOf(email: string): Promise<string> {
  const body = (await admin('/auth/v1/admin/users?per_page=1000')) as { users: Array<{ id: string; email: string }> };
  const user = body.users.find((u) => u.email === email);
  if (!user) throw new Error(`No user ${email}`);
  return user.id;
}

/** Sign every session of a user out, as "sign out everywhere" on another device would. */
export async function revokeSessions(email: string, password: string): Promise<void> {
  const { apiUrl, serviceKey } = stack();
  const token = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }).then((r) => r.json() as Promise<{ access_token: string }>);
  const res = await fetch(`${apiUrl}/auth/v1/logout?scope=global`, { method: 'POST', headers: { apikey: serviceKey, Authorization: `Bearer ${token.access_token}` } });
  if (!res.ok && res.status !== 204) throw new Error(`Global sign-out failed: ${res.status}`);
}

export interface StoredRow {
  table_name: string;
  record_id: string;
  data: Record<string, unknown> | null;
  deleted: boolean;
}

/** What the account holds on the server. */
export async function serverRows(userId: string): Promise<StoredRow[]> {
  return (await admin(`/rest/v1/records?user_id=eq.${userId}&select=table_name,record_id,data,deleted`)) as StoredRow[];
}

/** The link in the newest matching ClearSpend email (supabase/templates) in the local mailbox. */
export async function emailLink(address: string, subject: RegExp, timeoutMs = 20_000): Promise<string> {
  const { mailpitUrl } = stack();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const search = (await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`).then((r) => r.json())) as {
      messages?: Array<{ ID: string; Subject: string }>;
    };
    const match = (search.messages ?? []).find((m) => subject.test(m.Subject));
    if (match) {
      const message = (await fetch(`${mailpitUrl}/api/v1/message/${match.ID}`).then((r) => r.json())) as { HTML: string };
      const link = /href="([^"]*#token_hash=[^"]*)"/.exec(message.HTML)?.[1];
      if (!link) throw new Error('No ClearSpend link in the email');
      return link.replace(/&amp;/g, '&');
    }
    if (Date.now() > deadline) throw new Error(`No email matching ${subject} to ${address}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}
