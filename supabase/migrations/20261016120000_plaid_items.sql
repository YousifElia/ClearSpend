-- Plaid bank connections (optional; see README "Bank connections").
--
-- A Plaid access token can read someone's bank transactions, so it is handled like a password:
--  - the token itself is stored encrypted in Supabase Vault, never in a plain column;
--  - the row pointing to it lives in a `private` schema the REST API doesn't expose, and the anon
--    and authenticated roles have no privileges on it at all;
--  - only the `plaid` Edge Function reads it, server-side, over a direct database connection.
-- People see their connections (bank name, status, last refresh) only through that function.
-- Deleting a connection row (directly, or because its user was deleted) also deletes the token from
-- Vault. Tests: supabase/security-tests/plaid_security.sql.

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table private.plaid_items (
  item_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- vault.secrets.id of the encrypted access token.
  access_token_secret uuid not null,
  institution_id text,
  institution_name text,
  -- Where the next /transactions/sync call continues from.
  sync_cursor text,
  status text not null default 'ok' check (status in ('ok', 'login_required', 'error')),
  error_code text,
  created_at timestamptz not null default now(),
  last_synced_at timestamptz
);

create index plaid_items_user_idx on private.plaid_items (user_id);

-- No policies: the API roles get nothing even if a privilege were granted by mistake.
alter table private.plaid_items enable row level security;
revoke all on private.plaid_items from public, anon, authenticated;

create function private.plaid_items_forget_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.access_token_secret;
  return old;
end;
$$;

revoke all on function private.plaid_items_forget_token() from public, anon, authenticated;

create trigger plaid_items_forget_token
after delete on private.plaid_items
for each row execute function private.plaid_items_forget_token();
