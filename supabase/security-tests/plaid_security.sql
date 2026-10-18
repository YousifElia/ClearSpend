-- Security checks for the Plaid connection storage (private.plaid_items).
-- Rolled back like records_security.sql; safe to run on a real project. Every failure raises an
-- exception starting with "FAIL:"; reaching the final SELECT means every check passed.

begin;

do $$
begin
  if has_schema_privilege('anon', 'private', 'usage') or has_schema_privilege('authenticated', 'private', 'usage') then
    raise exception 'FAIL: an API role can use the private schema';
  end if;
  if has_table_privilege('anon', 'private.plaid_items', 'select') or has_table_privilege('authenticated', 'private.plaid_items', 'select')
     or has_table_privilege('authenticated', 'private.plaid_items', 'insert') or has_table_privilege('authenticated', 'private.plaid_items', 'update')
     or has_table_privilege('authenticated', 'private.plaid_items', 'delete') then
    raise exception 'FAIL: an API role has privileges on private.plaid_items';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private.plaid_items'::regclass) then
    raise exception 'FAIL: row level security is off on private.plaid_items';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'private' and tablename = 'plaid_items') then
    raise exception 'FAIL: private.plaid_items should have no policies';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'private' and table_name = 'plaid_items' and column_name ilike '%access_token%' and data_type <> 'uuid'
  ) then
    raise exception 'FAIL: an access token column holds the token itself instead of a Vault reference';
  end if;
  if has_function_privilege('authenticated', 'private.plaid_items_forget_token()', 'execute') then
    raise exception 'FAIL: authenticated can call the token clean-up function';
  end if;
end $$;

-- The Edge Function's database functions: service_role only, fixed rights, empty search path.
do $$
declare
  f record;
  total integer := 0;
begin
  for f in
    select p.oid, p.proname, p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '') as config
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'plaid\_%'
  loop
    total := total + 1;
    if has_function_privilege('anon', f.oid, 'execute') or has_function_privilege('authenticated', f.oid, 'execute') then
      raise exception 'FAIL: public.% can be called by anon or authenticated', f.proname;
    end if;
    if not has_function_privilege('service_role', f.oid, 'execute') then
      raise exception 'FAIL: public.% can''t be called by service_role', f.proname;
    end if;
    if not f.prosecdef or f.config <> 'search_path=""' then
      raise exception 'FAIL: public.% must be SECURITY DEFINER with an empty search_path', f.proname;
    end if;
  end loop;
  if total <> 7 then
    raise exception 'FAIL: expected 7 plaid server functions, found %', total;
  end if;
end $$;

-- A signed-in user can't read the table through any route.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000c1', 'plaid-test@example.invalid');
insert into private.plaid_items (item_id, user_id, access_token_secret, institution_name)
values ('item-test', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000ff', 'Synthetic Bank');

-- Deleting a connection deletes its token from Vault. (Supabase only: PGlite has no Vault.)
do $$
declare
  token_id uuid;
begin
  if to_regclass('vault.secrets') is null then
    return;
  end if;
  token_id := vault.create_secret('synthetic-access-token', 'plaid-security-test-' || gen_random_uuid(), 'security test');
  insert into private.plaid_items (item_id, user_id, access_token_secret) values ('item-vault-test', '00000000-0000-4000-8000-0000000000c1', token_id);
  if not exists (select 1 from vault.decrypted_secrets where id = token_id and decrypted_secret = 'synthetic-access-token') then
    raise exception 'FAIL: the token could not be read back from Vault';
  end if;
  delete from private.plaid_items where item_id = 'item-vault-test';
  if exists (select 1 from vault.secrets where id = token_id) then
    raise exception 'FAIL: deleting a connection left its token in Vault';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);

do $$
begin
  begin
    perform 1 from private.plaid_items limit 1;
    raise exception 'FAIL: a signed-in user can read private.plaid_items';
  exception when insufficient_privilege then null;
  end;
end $$;

do $$
begin
  begin
    perform public.plaid_access_token('00000000-0000-4000-8000-0000000000c1', 'item-test');
    raise exception 'FAIL: a signed-in user can call plaid_access_token';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test');
    raise exception 'FAIL: a signed-in user can call plaid_sync_context';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

-- As the server (service_role): bank records only, and nothing edited since the refresh read it.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

do $$
declare
  result jsonb;
  version text;
begin
  -- Even the server role reaches the table and Vault only through the functions.
  begin
    perform 1 from private.plaid_items limit 1;
    raise exception 'FAIL: service_role can read private.plaid_items directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-1',
      '[{"table_name":"transactions","record_id":"tx-not-from-the-bank","data":{"id":"tx-not-from-the-bank"},"deleted":false}]', '{}');
    raise exception 'FAIL: plaid_apply_sync wrote a record that isn''t a bank record';
  exception when sqlstate 'CS400' then null;
  end;
  begin
    perform public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-of-nobody', 'cursor-1', '[]', '{}');
    raise exception 'FAIL: plaid_apply_sync accepted a connection the user doesn''t have';
  exception when sqlstate 'CS404' then null;
  end;

  -- First write: the record didn't exist, so no version is expected.
  result := public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-1',
    '[{"table_name":"transactions","record_id":"plaid-tx-sec-1","data":{"id":"plaid-tx-sec-1","description":"Synthetic"},"deleted":false}]', '{}');
  if (result ->> 'written')::int <> 1 or (public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') ->> 'cursor') <> 'cursor-1' then
    raise exception 'FAIL: a first bank write was not applied, or the cursor did not move: %', result;
  end if;

  -- A refresh that read an older version (the person edited the record since): skipped, cursor kept.
  result := public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-2',
    '[{"table_name":"transactions","record_id":"plaid-tx-sec-1","data":{"id":"plaid-tx-sec-1","description":"Stale"},"deleted":false}]',
    '{"plaid-tx-sec-1":"2000-01-01T00:00:00+00:00"}');
  if (result ->> 'skipped')::int <> 1 or (public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') ->> 'cursor') <> 'cursor-1'
     or (select data ->> 'description' from public.records where record_id = 'plaid-tx-sec-1') <> 'Synthetic' then
    raise exception 'FAIL: a stale bank write overwrote a newer record or moved the cursor: %', result;
  end if;

  -- With the current version, it applies and the cursor moves on.
  select to_jsonb(updated_at) #>> '{}' into version from public.records where record_id = 'plaid-tx-sec-1';
  result := public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-3',
    '[{"table_name":"transactions","record_id":"plaid-tx-sec-1","data":{"id":"plaid-tx-sec-1","description":"Updated by the bank"},"deleted":false}]',
    jsonb_build_object('plaid-tx-sec-1', version));
  if (result ->> 'written')::int <> 1 or (public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') ->> 'cursor') <> 'cursor-3' then
    raise exception 'FAIL: a current bank write was not applied: %', result;
  end if;

  -- The context holds only this user's bank records.
  if jsonb_array_length(public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') -> 'records') <> 1 then
    raise exception 'FAIL: plaid_sync_context returned records that aren''t this user''s bank records';
  end if;
  if public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-of-nobody') is not null then
    raise exception 'FAIL: plaid_sync_context answered for a connection the user doesn''t have';
  end if;
end $$;

reset role;

select 'plaid security tests passed' as result;

rollback;
