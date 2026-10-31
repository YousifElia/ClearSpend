/**
 * `plaid` Edge Function: the only ClearSpend code that holds Plaid's keys or a bank access token.
 * The app calls it with the signed-in user's session; everything is scoped to that user.
 *
 * POST JSON { action, ... }:
 *   status                → { configured, environment, items }   connections, without any token
 *   link_token [itemId]   → { linkToken }   for Plaid Link (with itemId: reconnect an expired login)
 *   exchange publicToken  → { itemId, institutionName, ... }   after Link succeeds; then refreshes
 *   sync [itemId]         → { items }   bring new bank transactions into the account's records
 *   remove itemId         → { removed }   disconnect: revoke at Plaid, delete the stored token
 *
 * Who is calling: the user id always comes from the caller's session, validated by Supabase Auth
 * (auth.getUser), never from the request body. Anonymous sign-ins are refused.
 *
 * Database access: only the `public.plaid_*` functions in supabase/migrations (seven in
 * 20261017120000_plaid_server_functions.sql, plus plaid_take_quota in 20261018130000_sync_hardening.sql),
 * called with the project's secret key, which Supabase provides to Edge Functions. Those functions are
 * executable by service_role only, each scoped to one user and connection; there is no direct
 * database connection. The secret key is needed because the tokens must be unreachable with a
 * user's own session.
 *
 * Rate limits (LIMITS below): each user may only ask for so much work that reaches Plaid per period;
 * past that the answer is 429 { error: 'rate_limited', retryAfterSeconds } with a Retry-After header.
 *
 * Secrets (supabase/functions/.env locally, mapped in supabase/config.toml; project secrets when
 * hosted): PLAID_CLIENT_ID, PLAID_SECRET, PLAID_ENV (sandbox | production), optional
 * PLAID_COUNTRY_CODES (default CA,US) and PLAID_REDIRECT_URI (for banks that use OAuth), and
 * ALLOWED_ORIGINS, the app's address(es) when hosted (see ../_shared/cors.ts; unset, only local
 * development pages may call this from a browser, and with production keys none). Supabase provides
 * SUPABASE_URL and the project's API keys (read in ../_shared/apiKeys.ts).
 *
 * Bank transactions are written into the user's `public.records` rows, so every signed-in device
 * receives them through the normal sync. Tokens live encrypted in Vault, referenced from
 * `private.plaid_items` (supabase/migrations/20261016120000_plaid_items.sql).
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { publishableKey, secretKey } from '../_shared/apiKeys.ts';
import { corsHeaders, originAllowed, originPolicy } from '../_shared/cors.ts';
import { planWrites, type PlaidAccount, type PlaidTransaction, type StoredRecord } from '../_shared/plaidMapping.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const PLAID_ENV = env('PLAID_ENV') === 'production' ? 'production' : 'sandbox';
const PLAID_URL = `https://${PLAID_ENV}.plaid.com`;
const COUNTRY_CODES = (env('PLAID_COUNTRY_CODES') || 'CA,US')
  .split(',')
  .map((c) => c.trim().toUpperCase())
  .filter(Boolean);
const configured = () => Boolean(env('PLAID_CLIENT_ID') && env('PLAID_SECRET'));
/** Which sites' pages may call this from a browser. Not authentication: see ../_shared/cors.ts. */
const ORIGINS = originPolicy(env('ALLOWED_ORIGINS'), PLAID_ENV);

let serverClient: SupabaseClient | null = null;
/** Server credentials: used only to call the public.plaid_* functions. */
const server = () => (serverClient ??= createClient(env('SUPABASE_URL'), secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } }));

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super(String(body.error));
  }
}

class PlaidError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

async function plaid<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${PLAID_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env('PLAID_CLIENT_ID'), secret: env('PLAID_SECRET'), ...body }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new PlaidError(payload.error_code ?? 'PLAID_ERROR', payload.display_message ?? payload.error_message ?? 'The bank connection service returned an error.');
  return payload as T;
}

/** Call one of the server-only database functions. */
async function db<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await server().rpc(fn, args);
  if (error) {
    if (error.code === 'CS409') throw new HttpError(409, { error: 'conflict' });
    if (error.code === 'CS404') throw new HttpError(404, { error: 'not_found' });
    throw new Error(`database ${fn}: ${error.code}`);
  }
  return data as T;
}

async function signedInUser(req: Request): Promise<string | null> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const supabase = createClient(env('SUPABASE_URL'), publishableKey(env), { auth: { persistSession: false } });
  // Validates the session with Supabase Auth; the user id is never taken from the request body.
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) return null;
  return data.user.id;
}

async function accessToken(userId: string, itemId: string): Promise<string> {
  const token = await db<string | null>('plaid_access_token', { p_user: userId, p_item: itemId });
  if (!token) throw new HttpError(404, { error: 'not_found' });
  return token;
}

interface Connection {
  item_id: string;
  institution_name: string | null;
  status: string;
  error_code: string | null;
  created_at: string;
  last_synced_at: string | null;
}

async function status(userId: string) {
  const rows = configured() ? await db<Connection[]>('plaid_connections', { p_user: userId }) : [];
  return {
    configured: configured(),
    environment: PLAID_ENV,
    items: rows.map((r) => ({
      itemId: r.item_id,
      institutionName: r.institution_name,
      status: r.status,
      errorCode: r.error_code,
      connectedAt: r.created_at,
      lastRefreshedAt: r.last_synced_at,
    })),
  };
}

async function linkToken(userId: string, itemId: string | null) {
  const body: Record<string, unknown> = { client_name: 'ClearSpend', language: 'en', country_codes: COUNTRY_CODES, user: { client_user_id: userId } };
  if (itemId) body.access_token = await accessToken(userId, itemId);
  else {
    body.products = ['transactions'];
    body.transactions = { days_requested: 730 };
  }
  if (env('PLAID_REDIRECT_URI')) body.redirect_uri = env('PLAID_REDIRECT_URI');
  const { link_token } = await plaid<{ link_token: string }>('/link/token/create', body);
  return { linkToken: link_token };
}

async function exchange(userId: string, publicToken: string) {
  const { access_token, item_id } = await plaid<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: publicToken });
  const { item } = await plaid<{ item: { institution_id: string | null } }>('/item/get', { access_token });
  let institutionName: string | null = null;
  if (item.institution_id) {
    institutionName = await plaid<{ institution: { name: string } }>('/institutions/get_by_id', { institution_id: item.institution_id, country_codes: COUNTRY_CODES })
      .then((r) => r.institution.name)
      .catch(() => null);
  }
  await db('plaid_save_connection', { p_user: userId, p_item: item_id, p_token: access_token, p_institution_id: item.institution_id, p_institution_name: institutionName });
  return { institutionName, ...(await syncItem(userId, item_id)) };
}

interface SyncContext {
  cursor: string | null;
  institutionName: string | null;
  currency: string | null;
  records: Array<{ record_id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }>;
}

async function syncItem(userId: string, itemId: string) {
  const token = await accessToken(userId, itemId);
  const context = await db<SyncContext | null>('plaid_sync_context', { p_user: userId, p_item: itemId });
  if (!context) throw new HttpError(404, { error: 'not_found' });
  const start: string | undefined = context.cursor ?? undefined;
  let cursor = start;
  let added: PlaidTransaction[] = [];
  let modified: PlaidTransaction[] = [];
  let removed: Array<{ transaction_id: string }> = [];
  let accounts: PlaidAccount[] = [];
  let updateStatus = '';

  for (let page = 0; page < 100; page++) {
    try {
      const res = await plaid<{
        added: PlaidTransaction[];
        modified: PlaidTransaction[];
        removed: Array<{ transaction_id: string }>;
        accounts?: PlaidAccount[];
        next_cursor: string;
        has_more: boolean;
        transactions_update_status?: string;
      }>('/transactions/sync', { access_token: token, cursor, count: 500 });
      updateStatus = res.transactions_update_status ?? updateStatus;
      added.push(...res.added);
      modified.push(...res.modified);
      removed.push(...res.removed);
      if (res.accounts?.length) accounts = res.accounts;
      cursor = res.next_cursor;
      if (!res.has_more) break;
    } catch (error) {
      if (error instanceof PlaidError && error.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION') {
        // The bank changed data mid-way: start this refresh again from where it began.
        cursor = start;
        added = [];
        modified = [];
        removed = [];
        continue;
      }
      if (error instanceof PlaidError && (error.code === 'ITEM_LOGIN_REQUIRED' || error.code === 'PENDING_EXPIRATION')) {
        await db('plaid_set_status', { p_user: userId, p_item: itemId, p_status: 'login_required', p_error: error.code });
        return { itemId, status: 'login_required', transactions: 0, removed: 0, skipped: 0, ready: true };
      }
      throw error;
    }
  }
  // Accounts come with the transactions feed, which lists only accounts that carry transactions (not
  // investment or retirement accounts). Until Plaid has prepared them, they arrive with a later refresh.

  const stored = new Map<string, StoredRecord>(context.records.map((r) => [r.record_id, { data: r.data, deleted: r.deleted }]));
  const versions = Object.fromEntries(context.records.map((r) => [r.record_id, r.updated_at]));
  const writes = planWrites({ added, modified, removed, accounts, institutionName: context.institutionName, stored, displayCurrency: context.currency, now: new Date().toISOString() });
  // Written as this user's rows with a server change time, so every device pulls them. Records edited
  // since the context was read are skipped and the cursor stays put, so the next refresh retries them.
  const applied = await db<{ written: number; skipped: number }>('plaid_apply_sync', {
    p_user: userId,
    p_item: itemId,
    p_cursor: cursor ?? null,
    p_writes: writes,
    p_versions: versions,
  });
  return {
    itemId,
    status: 'ok',
    transactions: writes.filter((w) => w.table_name === 'transactions' && !w.deleted).length,
    removed: writes.filter((w) => w.deleted).length,
    skipped: applied.skipped,
    // False while Plaid is still preparing this bank's transactions (right after connecting).
    ready: updateStatus === 'INITIAL_UPDATE_COMPLETE' || updateStatus === 'HISTORICAL_UPDATE_COMPLETE',
  };
}

async function sync(userId: string, itemId: string | null) {
  const ids = itemId ? [itemId] : (await db<Connection[]>('plaid_connections', { p_user: userId })).map((r) => r.item_id);
  const items = [];
  for (const id of ids) items.push(await syncItem(userId, id));
  return { items };
}

async function remove(userId: string, itemId: string) {
  const token = await accessToken(userId, itemId);
  await plaid('/item/remove', { access_token: token }).catch((error) => {
    if (!(error instanceof PlaidError && error.code === 'ITEM_NOT_FOUND')) throw error;
  });
  // The delete trigger removes the token from Vault. Imported transactions stay in the account.
  await db('plaid_remove_connection', { p_user: userId, p_item: itemId });
  return { removed: true };
}

const text = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length < 500 ? value : null);

/**
 * Per user, per kind of work that calls Plaid. Generous for a person (connecting checks back about
 * ten times in 30 seconds; a refresh is a click), tight enough that a stuck script or a stolen session
 * can't run up Plaid usage. New connections are Items, which Plaid counts (and bills in production).
 */
const LIMITS: Record<string, { limit: number; windowSeconds: number }> = {
  sync: { limit: 40, windowSeconds: 60 },
  link_token: { limit: 20, windowSeconds: 3600 },
  exchange: { limit: 10, windowSeconds: 86_400 },
  remove: { limit: 20, windowSeconds: 3600 },
};

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const cors = corsHeaders(origin, ORIGINS);
  const reply = (body: unknown, status = 200) => json(body, status, cors);
  // A browser page from a site that isn't allowed: refused before anything else happens.
  if (origin !== null && !originAllowed(origin, ORIGINS)) return reply({ error: 'origin_not_allowed' }, 403);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  try {
    const userId = await signedInUser(req);
    if (!userId) return reply({ error: 'not_signed_in' }, 401);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action === 'status') return reply(await status(userId));
    if (!configured()) return reply({ error: 'not_configured' }, 503);
    const quota = typeof body.action === 'string' ? LIMITS[body.action] : undefined;
    if (quota) {
      const wait = await db<number>('plaid_take_quota', { p_user: userId, p_action: body.action, p_limit: quota.limit, p_window_seconds: quota.windowSeconds });
      if (wait > 0) return json({ error: 'rate_limited', retryAfterSeconds: wait }, 429, { ...cors, 'Retry-After': String(wait) });
    }
    switch (body.action) {
      case 'link_token':
        return reply(await linkToken(userId, text(body.itemId)));
      case 'exchange': {
        const publicToken = text(body.publicToken);
        if (!publicToken) return reply({ error: 'bad_request' }, 400);
        return reply(await exchange(userId, publicToken));
      }
      case 'sync':
        return reply(await sync(userId, text(body.itemId)));
      case 'remove': {
        const itemId = text(body.itemId);
        if (!itemId) return reply({ error: 'bad_request' }, 400);
        return reply(await remove(userId, itemId));
      }
      default:
        return reply({ error: 'bad_request' }, 400);
    }
  } catch (error) {
    if (error instanceof HttpError) return reply(error.body, error.status);
    if (error instanceof PlaidError) return reply({ error: 'plaid', code: error.code, message: error.message }, 502);
    console.error('plaid function error', error instanceof Error ? error.message : 'unknown');
    return reply({ error: 'server' }, 500);
  }
});
