-- Server-only database functions for the `plaid` Edge Function, replacing its direct Postgres
-- connection.
--
-- Before, the function connected with SUPABASE_DB_URL as the `postgres` role, which can read and
-- change anything, including Vault and auth. Now it can only call these functions, through the REST
-- API with the service-role key Supabase gives every Edge Function:
--  - EXECUTE is granted to service_role only. Signed-in users and signed-out visitors can't call
--    them, so nobody can fetch an access token or act on a connection with their own session.
--  - Each function does one job for one user and one connection. The user id comes from the Edge
--    Function, which takes it from the caller's validated session (auth.getUser), never from the
--    request body.
--  - SECURITY DEFINER, because they need the private schema and Vault, on which service_role has no
--    privileges; with an empty search_path and fully qualified names.
--  - plaid_apply_sync only writes bank-owned records (transactions and accounts with ids starting
--    "plaid-"), and skips any record that changed after the refresh read it, so a refresh can't
--    overwrite an edit made meanwhile. Skipped changes are read again on the next refresh.
-- Tests: supabase/security-tests/plaid_security.sql.

-- Connections for one user, without any token.
create function public.plaid_connections(p_user uuid)
returns table (item_id text, institution_name text, status text, error_code text, created_at timestamptz, last_synced_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select i.item_id, i.institution_name, i.status, i.error_code, i.created_at, i.last_synced_at
    from private.plaid_items i
    where i.user_id = p_user
    order by i.created_at;
end;
$$;

-- The decrypted access token for one of the user's connections, or null.
create function public.plaid_access_token(p_user uuid, p_item text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  token text;
begin
  select s.decrypted_secret into token
  from private.plaid_items i
  join vault.decrypted_secrets s on s.id = i.access_token_secret
  where i.user_id = p_user and i.item_id = p_item;
  return token;
end;
$$;

-- Store a new connection's token in Vault, or replace the token of the user's existing one.
create function public.plaid_save_connection(p_user uuid, p_item text, p_token text, p_institution_id text, p_institution_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_owner uuid;
  existing_secret uuid;
begin
  select i.user_id, i.access_token_secret into existing_owner, existing_secret
  from private.plaid_items i where i.item_id = p_item
  for update;
  if existing_owner is not null and existing_owner <> p_user then
    raise exception 'This bank connection belongs to another account.' using errcode = 'CS409';
  end if;
  if existing_owner is not null then
    perform vault.update_secret(existing_secret, p_token);
    update private.plaid_items
    set status = 'ok', error_code = null,
        institution_id = coalesce(p_institution_id, institution_id),
        institution_name = coalesce(p_institution_name, institution_name)
    where item_id = p_item;
  else
    insert into private.plaid_items (item_id, user_id, access_token_secret, institution_id, institution_name)
    values (p_item, p_user, vault.create_secret(p_token, null, 'Plaid access token'), p_institution_id, p_institution_name);
  end if;
end;
$$;

-- What a refresh needs: where to continue, and the user's existing bank records with their versions.
create function public.plaid_sync_context(p_user uuid, p_item text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  item_cursor text;
  item_institution text;
begin
  select i.sync_cursor, i.institution_name into item_cursor, item_institution
  from private.plaid_items i where i.user_id = p_user and i.item_id = p_item;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'cursor', item_cursor,
    'institutionName', item_institution,
    'currency', (
      select r.data ->> 'currency' from public.records r
      where r.user_id = p_user and r.table_name = 'settings' and r.record_id = 'settings' and not r.deleted
    ),
    'records', coalesce((
      select jsonb_agg(jsonb_build_object('record_id', r.record_id, 'data', r.data, 'deleted', r.deleted, 'updated_at', r.updated_at))
      from public.records r
      where r.user_id = p_user and r.table_name in ('transactions', 'accounts') and r.record_id like 'plaid-%'
    ), '[]'::jsonb)
  );
end;
$$;

-- Apply one refresh in one transaction: write the bank records, then move the cursor.
-- p_versions maps record_id → the updated_at the refresh read (absent: the record didn't exist).
create function public.plaid_apply_sync(p_user uuid, p_item text, p_cursor text, p_writes jsonb, p_versions jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w record;
  current_version timestamptz;
  expected text;
  written integer := 0;
  skipped integer := 0;
begin
  if not exists (select 1 from private.plaid_items i where i.user_id = p_user and i.item_id = p_item) then
    raise exception 'Unknown bank connection.' using errcode = 'CS404';
  end if;
  for w in
    select * from jsonb_to_recordset(coalesce(p_writes, '[]'::jsonb)) as x(table_name text, record_id text, data jsonb, deleted boolean)
  loop
    if w.table_name is null or w.table_name not in ('transactions', 'accounts') or w.record_id is null or w.record_id not like 'plaid-%' then
      raise exception 'A bank refresh can only write bank records.' using errcode = 'CS400';
    end if;
    expected := p_versions ->> w.record_id;
    select r.updated_at into current_version
    from public.records r
    where r.user_id = p_user and r.table_name = w.table_name and r.record_id = w.record_id;
    if (expected is null and current_version is not null)
       or (expected is not null and (current_version is null or current_version <> expected::timestamptz)) then
      skipped := skipped + 1;
      continue;
    end if;
    insert into public.records (user_id, table_name, record_id, data, deleted, edited_at)
    values (p_user, w.table_name, w.record_id, w.data, coalesce(w.deleted, false), clock_timestamp())
    on conflict (user_id, table_name, record_id)
    do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;
    written := written + 1;
  end loop;
  update private.plaid_items i
  set sync_cursor = case when skipped = 0 then p_cursor else i.sync_cursor end,
      status = 'ok', error_code = null, last_synced_at = now()
  where i.user_id = p_user and i.item_id = p_item;
  return jsonb_build_object('written', written, 'skipped', skipped);
end;
$$;

-- Record that a connection needs the person's attention (e.g. the bank asks them to sign in again).
create function public.plaid_set_status(p_user uuid, p_item text, p_status text, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.plaid_items i set status = p_status, error_code = p_error
  where i.user_id = p_user and i.item_id = p_item;
end;
$$;

-- Delete one of the user's connections; the delete trigger removes its token from Vault.
create function public.plaid_remove_connection(p_user uuid, p_item text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.plaid_items i where i.user_id = p_user and i.item_id = p_item;
  return found;
end;
$$;

revoke all on function public.plaid_connections(uuid) from public, anon, authenticated;
revoke all on function public.plaid_access_token(uuid, text) from public, anon, authenticated;
revoke all on function public.plaid_save_connection(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.plaid_sync_context(uuid, text) from public, anon, authenticated;
revoke all on function public.plaid_apply_sync(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.plaid_set_status(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.plaid_remove_connection(uuid, text) from public, anon, authenticated;

grant execute on function public.plaid_connections(uuid) to service_role;
grant execute on function public.plaid_access_token(uuid, text) to service_role;
grant execute on function public.plaid_save_connection(uuid, text, text, text, text) to service_role;
grant execute on function public.plaid_sync_context(uuid, text) to service_role;
grant execute on function public.plaid_apply_sync(uuid, text, text, jsonb, jsonb) to service_role;
grant execute on function public.plaid_set_status(uuid, text, text, text) to service_role;
grant execute on function public.plaid_remove_connection(uuid, text) to service_role;
