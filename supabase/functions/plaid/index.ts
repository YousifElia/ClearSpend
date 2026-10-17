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
 * Secrets (supabase/functions/.env locally, project secrets when hosted): PLAID_CLIENT_ID,
 * PLAID_SECRET, PLAID_ENV (sandbox | production), optional PLAID_COUNTRY_CODES (default CA,US) and
 * PLAID_REDIRECT_URI (needed for banks that use OAuth). Supabase provides SUPABASE_URL,
 * SUPABASE_ANON_KEY and SUPABASE_DB_URL.
 *
 * Bank transactions are written into the user's `public.records` rows (see supabase/migrations), so
 * every signed-in device receives them through the normal sync. Tokens live encrypted in Vault and
 * are referenced from `private.plaid_items` (supabase/migrations/20261016120000_plaid_items.sql).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import postgres from 'npm:postgres@3.4.7';
import { planWrites, type PlaidAccount, type PlaidTransaction } from '../_shared/plaidMapping.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const PLAID_ENV = env('PLAID_ENV') === 'production' ? 'production' : 'sandbox';
const PLAID_URL = `https://${PLAID_ENV}.plaid.com`;
const COUNTRY_CODES = (env('PLAID_COUNTRY_CODES') || 'CA,US')
  .split(',')
  .map((c) => c.trim().toUpperCase())
  .filter(Boolean);
const configured = () => Boolean(env('PLAID_CLIENT_ID') && env('PLAID_SECRET'));

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

let connection: ReturnType<typeof postgres> | null = null;
const db = () => (connection ??= postgres(env('SUPABASE_DB_URL'), { prepare: false, max: 2 }));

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

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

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

async function signedInUser(req: Request): Promise<string | null> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY') || env('SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false } });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) return null;
  return data.user.id;
}

async function accessToken(userId: string, itemId: string): Promise<string> {
  const rows = await db()`
    select s.decrypted_secret as token
    from private.plaid_items i join vault.decrypted_secrets s on s.id = i.access_token_secret
    where i.user_id = ${userId} and i.item_id = ${itemId}`;
  if (!rows[0]) throw new HttpError(404, { error: 'not_found' });
  return rows[0].token as string;
}

async function status(userId: string) {
  const rows = configured()
    ? await db()`
        select item_id, institution_name, status, error_code, created_at, last_synced_at
        from private.plaid_items where user_id = ${userId} order by created_at`
    : [];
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
  await db().begin(async (sql) => {
    const [existing] = await sql`select user_id, access_token_secret from private.plaid_items where item_id = ${item_id}`;
    if (existing && existing.user_id !== userId) throw new HttpError(409, { error: 'conflict' });
    if (existing) {
      await sql`select vault.update_secret(${existing.access_token_secret}::uuid, ${access_token})`;
      await sql`update private.plaid_items set status = 'ok', error_code = null, institution_name = coalesce(${institutionName}, institution_name) where item_id = ${item_id}`;
    } else {
      await sql`
        insert into private.plaid_items (item_id, user_id, access_token_secret, institution_id, institution_name)
        values (${item_id}, ${userId}, vault.create_secret(${access_token}, null, 'Plaid access token'), ${item.institution_id}, ${institutionName})`;
    }
  });
  return { institutionName, ...(await syncItem(userId, item_id)) };
}

async function syncItem(userId: string, itemId: string) {
  const token = await accessToken(userId, itemId);
  const [item] = await db()`select sync_cursor, institution_name from private.plaid_items where user_id = ${userId} and item_id = ${itemId}`;
  const start: string | undefined = item.sync_cursor ?? undefined;
  let cursor = start;
  let added: PlaidTransaction[] = [];
  let modified: PlaidTransaction[] = [];
  let removed: Array<{ transaction_id: string }> = [];
  let accounts: PlaidAccount[] = [];

  for (let page = 0; page < 100; page++) {
    try {
      const res = await plaid<{
        added: PlaidTransaction[];
        modified: PlaidTransaction[];
        removed: Array<{ transaction_id: string }>;
        accounts?: PlaidAccount[];
        next_cursor: string;
        has_more: boolean;
      }>('/transactions/sync', { access_token: token, cursor, count: 500 });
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
        await db()`update private.plaid_items set status = 'login_required', error_code = ${error.code} where user_id = ${userId} and item_id = ${itemId}`;
        return { itemId, status: 'login_required', transactions: 0, removed: 0 };
      }
      throw error;
    }
  }
  if (accounts.length === 0) accounts = (await plaid<{ accounts: PlaidAccount[] }>('/accounts/get', { access_token: token })).accounts;

  const now = new Date().toISOString();
  let transactions = 0;
  let deletions = 0;
  await db().begin(async (sql) => {
    const storedRows = await sql`
      select record_id, data, deleted from public.records
      where user_id = ${userId} and table_name in ('transactions', 'accounts') and record_id like 'plaid-%'`;
    const stored = new Map(storedRows.map((r) => [r.record_id as string, { data: r.data as Record<string, unknown> | null, deleted: r.deleted as boolean }]));
    const [settings] = await sql`
      select data ->> 'currency' as currency from public.records
      where user_id = ${userId} and table_name = 'settings' and record_id = 'settings' and not deleted`;
    const writes = planWrites({ added, modified, removed, accounts, institutionName: item.institution_name, stored, displayCurrency: settings?.currency ?? null, now });
    transactions = writes.filter((w) => w.table_name === 'transactions' && !w.deleted).length;
    deletions = writes.filter((w) => w.deleted).length;
    if (writes.length > 0) {
      // Written as this user's rows; the server sets the change time, so every device pulls them.
      await sql`
        insert into public.records (user_id, table_name, record_id, data, deleted, edited_at)
        select ${userId}::uuid, w.table_name, w.record_id, w.data, w.deleted, ${now}::timestamptz
        from jsonb_to_recordset(${sql.json(writes)}) as w(table_name text, record_id text, data jsonb, deleted boolean)
        on conflict (user_id, table_name, record_id)
        do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at`;
    }
    await sql`
      update private.plaid_items set sync_cursor = ${cursor ?? null}, status = 'ok', error_code = null, last_synced_at = now()
      where user_id = ${userId} and item_id = ${itemId}`;
  });
  return { itemId, status: 'ok', transactions, removed: deletions };
}

async function sync(userId: string, itemId: string | null) {
  const ids = itemId ? [itemId] : (await db()`select item_id from private.plaid_items where user_id = ${userId}`).map((r) => r.item_id as string);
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
  await db()`delete from private.plaid_items where user_id = ${userId} and item_id = ${itemId}`;
  return { removed: true };
}

const text = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length < 500 ? value : null);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  try {
    const userId = await signedInUser(req);
    if (!userId) return json({ error: 'not_signed_in' }, 401);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action === 'status') return json(await status(userId));
    if (!configured()) return json({ error: 'not_configured' }, 503);
    switch (body.action) {
      case 'link_token':
        return json(await linkToken(userId, text(body.itemId)));
      case 'exchange': {
        const publicToken = text(body.publicToken);
        if (!publicToken) return json({ error: 'bad_request' }, 400);
        return json(await exchange(userId, publicToken));
      }
      case 'sync':
        return json(await sync(userId, text(body.itemId)));
      case 'remove': {
        const itemId = text(body.itemId);
        if (!itemId) return json({ error: 'bad_request' }, 400);
        return json(await remove(userId, itemId));
      }
      default:
        return json({ error: 'bad_request' }, 400);
    }
  } catch (error) {
    if (error instanceof HttpError) return json(error.body, error.status);
    if (error instanceof PlaidError) return json({ error: 'plaid', code: error.code, message: error.message }, 502);
    console.error('plaid function error', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'server' }, 500);
  }
});
