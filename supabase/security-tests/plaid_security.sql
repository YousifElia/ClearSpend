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

reset role;

select 'plaid security tests passed' as result;

rollback;
