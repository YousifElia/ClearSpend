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
  if total <> 8 then
    raise exception 'FAIL: expected 8 plaid server functions, found %', total;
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
-- Records are read through plaid_sync_context, as the plaid function does: service_role has no
-- direct access to public.records on a project without automatic grants (Supabase's default now).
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
     or (select r -> 'data' ->> 'description' from jsonb_array_elements(public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') -> 'records') r where r ->> 'record_id' = 'plaid-tx-sec-1') is distinct from 'Synthetic' then
    raise exception 'FAIL: a stale bank write overwrote a newer record or moved the cursor: %', result;
  end if;

  -- With the current version, it applies and the cursor moves on.
  select r ->> 'updated_at' into version from jsonb_array_elements(public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') -> 'records') r where r ->> 'record_id' = 'plaid-tx-sec-1';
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

-- Bank records against devices (supabase/migrations/20261018120000_bank_edit_merge.sql): a bank write
-- isn't an edit, a device can't change the bank's bookkeeping or pass itself off as the bank, an old
-- bank value sent back by a device that missed an update is replaced, the person's own values are
-- kept, and a transaction the bank removed stays removed.
do $$
begin
  if has_function_privilege('anon', 'public.records_bank_merge()', 'execute') or has_function_privilege('authenticated', 'public.records_bank_merge()', 'execute') then
    raise exception 'FAIL: an API role can call records_bank_merge';
  end if;
  if not exists (select 1 from pg_proc where proname = 'records_bank_merge' and coalesce(array_to_string(proconfig, ','), '') = 'search_path=""') then
    raise exception 'FAIL: records_bank_merge must have an empty search_path';
  end if;
end $$;

-- The bank imports a transaction.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
begin
  perform public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-4',
    '[{"table_name":"transactions","record_id":"plaid-tx-sec-2","data":{"id":"plaid-tx-sec-2","amountMinor":4211,"date":"2026-09-28","description":"Synthetic"},"deleted":false}]', '{}');
end $$;
reset role;

do $$
begin
  if (select edited_at from public.records where record_id = 'plaid-tx-sec-2') <> '1970-01-01T00:00:00Z'::timestamptz then
    raise exception 'FAIL: a new bank record counts as an edit';
  end if;
  if (select bank from public.records where record_id = 'plaid-tx-sec-2') <> '{"amountMinor":[4211],"date":["2026-09-28"],"removed":false}'::jsonb then
    raise exception 'FAIL: the bank''s values weren''t recorded: %', (select bank from public.records where record_id = 'plaid-tx-sec-2');
  end if;
end $$;

-- The person edits it on a device; then the bank updates the amount.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
insert into public.records (table_name, record_id, data, deleted, edited_at)
values ('transactions', 'plaid-tx-sec-2', '{"id":"plaid-tx-sec-2","amountMinor":4211,"date":"2026-09-28","description":"Mine"}', false, '2026-10-01T10:00:00Z')
on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;
reset role;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
begin
  perform public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-5',
    '[{"table_name":"transactions","record_id":"plaid-tx-sec-2","data":{"id":"plaid-tx-sec-2","amountMinor":4400,"date":"2026-09-28","description":"Mine"},"deleted":false}]',
    jsonb_build_object('plaid-tx-sec-2', (select r ->> 'updated_at' from jsonb_array_elements(public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') -> 'records') r where r ->> 'record_id' = 'plaid-tx-sec-2')));
end $$;
reset role;

do $$
begin
  if (select data ->> 'amountMinor' from public.records where record_id = 'plaid-tx-sec-2') <> '4400' then
    raise exception 'FAIL: the bank''s update wasn''t applied';
  end if;
  if (select edited_at from public.records where record_id = 'plaid-tx-sec-2') <> '2026-10-01T10:00:00Z'::timestamptz then
    raise exception 'FAIL: a bank write changed the time of the person''s last edit';
  end if;
end $$;

-- As the person's device, even claiming to be the bank: an old bank value is replaced, a value the
-- bank never wrote is kept, and the bookkeeping can't be written or created.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
select set_config('clearspend.bank_write', 'on', true);
do $$
begin
  insert into public.records (table_name, record_id, data, deleted, edited_at)
  values ('transactions', 'plaid-tx-sec-2', '{"id":"plaid-tx-sec-2","amountMinor":4211,"date":"2026-09-28","description":"Mine","notes":"Later"}', false, '2026-10-01T11:00:00Z')
  on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;
  if (select data ->> 'amountMinor' from public.records where record_id = 'plaid-tx-sec-2') <> '4400'
     or (select data ->> 'notes' from public.records where record_id = 'plaid-tx-sec-2') <> 'Later' then
    raise exception 'FAIL: a device sent the bank''s old amount back, or lost its own change: %', (select data from public.records where record_id = 'plaid-tx-sec-2');
  end if;

  update public.records set data = jsonb_set(data, '{amountMinor}', '2200'), edited_at = '2026-10-01T12:00:00Z' where record_id = 'plaid-tx-sec-2';
  if (select data ->> 'amountMinor' from public.records where record_id = 'plaid-tx-sec-2') <> '2200' then
    raise exception 'FAIL: an amount the person chose was replaced';
  end if;

  update public.records set bank = '{"removed":true}', edited_at = '2026-10-01T13:00:00Z' where record_id = 'plaid-tx-sec-2';
  if (select bank from public.records where record_id = 'plaid-tx-sec-2') <> '{"amountMinor":[4211,4400],"date":["2026-09-28"],"removed":false}'::jsonb then
    raise exception 'FAIL: a device changed the bank''s bookkeeping';
  end if;
  insert into public.records (table_name, record_id, data, bank) values ('transactions', 'plaid-tx-sec-3', '{"id":"plaid-tx-sec-3"}', '{"amountMinor":[1]}');
  if (select bank from public.records where record_id = 'plaid-tx-sec-3') is not null then
    raise exception 'FAIL: a device created bank bookkeeping';
  end if;
end $$;
reset role;

-- The bank removes the transaction; a device's later edit doesn't bring it back.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
begin
  perform public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-6',
    '[{"table_name":"transactions","record_id":"plaid-tx-sec-2","data":null,"deleted":true}]',
    jsonb_build_object('plaid-tx-sec-2', (select r ->> 'updated_at' from jsonb_array_elements(public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') -> 'records') r where r ->> 'record_id' = 'plaid-tx-sec-2')));
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
begin
  insert into public.records (table_name, record_id, data, deleted, edited_at)
  values ('transactions', 'plaid-tx-sec-2', '{"id":"plaid-tx-sec-2","amountMinor":2200,"date":"2026-09-28","description":"Mine"}', false, '2026-10-01T14:00:00Z')
  on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;
  if not (select deleted from public.records where record_id = 'plaid-tx-sec-2') then
    raise exception 'FAIL: a device brought back a transaction the bank removed';
  end if;
end $$;
reset role;

-- A bank record from before 20261018120000 has no bookkeeping: on the bank's next write, its
-- existing values count as the bank's, so a device holding them can't send them back.
alter table public.records disable trigger records_bank_merge;
insert into public.records (user_id, table_name, record_id, data, edited_at)
values ('00000000-0000-4000-8000-0000000000c1', 'transactions', 'plaid-tx-sec-old', '{"id":"plaid-tx-sec-old","amountMinor":1000,"date":"2026-09-01"}', '2026-09-01T00:00:00Z');
alter table public.records enable trigger records_bank_merge;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
begin
  perform public.plaid_apply_sync('00000000-0000-4000-8000-0000000000c1', 'item-test', 'cursor-7',
    '[{"table_name":"transactions","record_id":"plaid-tx-sec-old","data":{"id":"plaid-tx-sec-old","amountMinor":1100,"date":"2026-09-01"},"deleted":false}]',
    jsonb_build_object('plaid-tx-sec-old', (select r ->> 'updated_at' from jsonb_array_elements(public.plaid_sync_context('00000000-0000-4000-8000-0000000000c1', 'item-test') -> 'records') r where r ->> 'record_id' = 'plaid-tx-sec-old')));
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
begin
  insert into public.records (table_name, record_id, data, deleted, edited_at)
  values ('transactions', 'plaid-tx-sec-old', '{"id":"plaid-tx-sec-old","amountMinor":1000,"date":"2026-09-01","notes":"Mine"}', false, '2026-10-01T15:00:00Z')
  on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;
  if (select data ->> 'amountMinor' from public.records where record_id = 'plaid-tx-sec-old') <> '1100'
     or (select data ->> 'notes' from public.records where record_id = 'plaid-tx-sec-old') <> 'Mine' then
    raise exception 'FAIL: a device sent back the amount of a bank record from before the bookkeeping: %', (select data from public.records where record_id = 'plaid-tx-sec-old');
  end if;
end $$;
reset role;

-- Rate limits for the plaid function (supabase/migrations/20261018130000_sync_hardening.sql): counted
-- per user and kind of work, refused past the limit until the period ends, out of reach of API roles.
do $$
begin
  if has_table_privilege('anon', 'private.plaid_rate_limits', 'select') or has_table_privilege('authenticated', 'private.plaid_rate_limits', 'select')
     or has_table_privilege('authenticated', 'private.plaid_rate_limits', 'update') or has_table_privilege('authenticated', 'private.plaid_rate_limits', 'delete') then
    raise exception 'FAIL: an API role has privileges on private.plaid_rate_limits';
  end if;
end $$;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
begin
  if public.plaid_take_quota('00000000-0000-4000-8000-0000000000c1', 'sync', 2, 3600) <> 0 or public.plaid_take_quota('00000000-0000-4000-8000-0000000000c1', 'sync', 2, 3600) <> 0 then
    raise exception 'FAIL: a request within the limit was refused';
  end if;
  if public.plaid_take_quota('00000000-0000-4000-8000-0000000000c1', 'sync', 2, 3600) not between 1 and 3600 then
    raise exception 'FAIL: a request over the limit was allowed, or got no wait time';
  end if;
  if public.plaid_take_quota('00000000-0000-4000-8000-0000000000c1', 'link_token', 2, 3600) <> 0 then
    raise exception 'FAIL: different kinds of work share one limit';
  end if;
  if public.plaid_take_quota('00000000-0000-4000-8000-0000000000c1', 'sync', 2, 0) <> 0 then
    raise exception 'FAIL: the count didn''t start again once its period ended';
  end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.plaid_take_quota('00000000-0000-4000-8000-0000000000c1', 'sync', 1000000, 1);
    raise exception 'FAIL: a signed-in user can use the rate limit counter';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;

-- After the rollback, so it's the last result shown, in the SQL editor too.
select 'plaid security tests passed' as result;
