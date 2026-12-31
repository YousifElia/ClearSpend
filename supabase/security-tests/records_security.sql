-- Security and integrity tests for public.records.
--
-- Runs entirely inside one transaction that is rolled back, so it leaves nothing behind: safe to
-- run on a real project (SQL editor or the Supabase MCP `execute_sql`)
-- as well as in the automated suite (src/sync/database.test.ts, on PGlite).
-- Every check raises an exception starting with "FAIL:" when it doesn't hold, which aborts the
-- script; reaching the final SELECT means every check passed.
--
-- Requests are simulated the way PostgREST makes them: switch to the API role and set the JWT
-- claims for the transaction. All fixtures are disposable and made up.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'rls-test-a@example.invalid'),
  ('00000000-0000-4000-8000-00000000000b', 'rls-test-b@example.invalid');

-- ------------------------------------------------------------------ structure and privileges

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.records'::regclass) then
    raise exception 'FAIL: row level security is off on public.records';
  end if;
  if has_table_privilege('anon', 'public.records', 'select') or has_table_privilege('anon', 'public.records', 'insert')
     or has_table_privilege('anon', 'public.records', 'update') or has_table_privilege('anon', 'public.records', 'delete')
     or has_table_privilege('anon', 'public.records', 'truncate') then
    raise exception 'FAIL: the anon role has privileges on public.records';
  end if;
  if has_table_privilege('authenticated', 'public.records', 'truncate') or has_table_privilege('authenticated', 'public.records', 'references')
     or has_table_privilege('authenticated', 'public.records', 'trigger') then
    raise exception 'FAIL: authenticated has more than select/insert/update/delete on public.records';
  end if;
  if has_function_privilege('anon', 'public.pull_records(timestamptz, text, text, integer)', 'execute') then
    raise exception 'FAIL: the anon role can call pull_records';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'records' and not (roles = array['authenticated']::name[])
  ) then
    raise exception 'FAIL: a policy on public.records applies to a role other than authenticated';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'records' and permissive = 'PERMISSIVE') <> 4 then
    raise exception 'FAIL: expected exactly 4 permissive policies (select, insert, update, delete)';
  end if;
end $$;

-- ------------------------------------------------------------------ user A writes their records

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

insert into public.records (table_name, record_id, data, edited_at) values
  ('transactions', 'tx-a-1', '{"id":"tx-a-1","description":"Test coffee","amountMinor":450}', '2026-10-01T10:00:00Z'),
  ('budgets', 'budget-a-1', '{"id":"budget-a-1","limitMinor":30000}', '2026-10-01T10:00:00Z'),
  ('goals', 'goal-a-1', '{"id":"goal-a-1","name":"Test goal"}', '2026-10-01T10:00:00Z');

-- A crafted request naming user B as the owner, and a forged server timestamp.
insert into public.records (user_id, table_name, record_id, data, updated_at)
values ('00000000-0000-4000-8000-00000000000b', 'transactions', 'tx-forged', '{"id":"tx-forged"}', '2000-01-01T00:00:00Z');

-- A tries to hand an existing row to B.
update public.records set user_id = '00000000-0000-4000-8000-00000000000b' where record_id = 'goal-a-1';

do $$
begin
  if (select count(*) from public.records) <> 4 then
    raise exception 'FAIL: user A should see exactly their 4 rows, sees %', (select count(*) from public.records);
  end if;
  if (select count(*) from public.pull_records()) <> 4 then
    raise exception 'FAIL: pull_records should return A''s 4 rows';
  end if;
end $$;

-- ------------------------------------------------------------------ user B can't see or touch A's rows

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
begin
  if (select count(*) from public.records) <> 0 then
    raise exception 'FAIL: user B can read % of user A''s rows', (select count(*) from public.records);
  end if;
  if (select count(*) from public.pull_records()) <> 0 then
    raise exception 'FAIL: pull_records returns user A''s rows to user B';
  end if;
end $$;

update public.records set data = '{"id":"tx-a-1","description":"changed by B"}' where record_id = 'tx-a-1';
update public.records set user_id = '00000000-0000-4000-8000-00000000000b' where user_id = '00000000-0000-4000-8000-00000000000a';
delete from public.records where record_id = 'budget-a-1';
-- An upsert aimed at A's record id only ever creates or changes B's own row.
insert into public.records (table_name, record_id, data, edited_at)
values ('transactions', 'tx-a-1', '{"id":"tx-a-1","description":"B''s own record"}', '2026-10-05T10:00:00Z')
on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;

reset role;

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000000a';
  b constant uuid := '00000000-0000-4000-8000-00000000000b';
begin
  if (select data ->> 'description' from public.records where user_id = a and record_id = 'tx-a-1') is distinct from 'Test coffee' then
    raise exception 'FAIL: user B changed user A''s transaction';
  end if;
  if not exists (select 1 from public.records where user_id = a and record_id = 'budget-a-1') then
    raise exception 'FAIL: user B deleted user A''s budget';
  end if;
  if (select count(*) from public.records where user_id = a) <> 4 then
    raise exception 'FAIL: user A should still own 4 rows, owns %', (select count(*) from public.records where user_id = a);
  end if;
  if (select user_id from public.records where record_id = 'tx-forged') <> a then
    raise exception 'FAIL: a crafted user_id filed a row under another account';
  end if;
  if (select user_id from public.records where record_id = 'goal-a-1') <> a then
    raise exception 'FAIL: an update moved a row to another account';
  end if;
  if (select updated_at from public.records where record_id = 'tx-forged') < '2026-01-01' then
    raise exception 'FAIL: a client could set updated_at';
  end if;
  if (select count(*) from public.records where user_id = b) <> 1
     or (select data ->> 'description' from public.records where user_id = b and record_id = 'tx-a-1') <> 'B''s own record' then
    raise exception 'FAIL: user B''s upsert should have created only B''s own row';
  end if;
end $$;

-- ------------------------------------------------------------------ signed-out visitors get nothing

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
begin
  begin
    perform 1 from public.records limit 1;
    raise exception 'FAIL: the anon role can read records';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.records (user_id, table_name, record_id, data)
    values ('00000000-0000-4000-8000-00000000000a', 'transactions', 'tx-anon', '{"id":"tx-anon"}');
    raise exception 'FAIL: the anon role can insert records';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.records set deleted = true;
    raise exception 'FAIL: the anon role can update records';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.records;
    raise exception 'FAIL: the anon role can delete records';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.pull_records();
    raise exception 'FAIL: the anon role can call pull_records';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

-- ------------------------------------------------------------------ anonymous sign-ins get nothing

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated","is_anonymous":true}', true);

do $$
begin
  if (select count(*) from public.records) <> 0 then
    raise exception 'FAIL: an anonymous sign-in can read records';
  end if;
  begin
    insert into public.records (table_name, record_id, data) values ('transactions', 'tx-anon-2', '{"id":"tx-anon-2"}');
    raise exception 'FAIL: an anonymous sign-in can insert records';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ------------------------------------------------------------------ conflicts: newer edits win

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

-- An offline edit made before the stored one arrives late, by update and by upsert.
update public.records set data = '{"id":"tx-a-1","description":"Older offline edit"}', edited_at = '2026-09-30T10:00:00Z'
where record_id = 'tx-a-1';
insert into public.records (table_name, record_id, data, deleted, edited_at)
values ('transactions', 'tx-a-1', '{"id":"tx-a-1","description":"Older upsert"}', false, '2026-09-30T11:00:00Z')
on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;

do $$
begin
  if (select data ->> 'description' from public.records where record_id = 'tx-a-1') <> 'Test coffee' then
    raise exception 'FAIL: an older edit overwrote a newer one';
  end if;
end $$;

-- The refused edit is written back: the stored version gets a new server time, so the device that
-- sent the older edit pulls it instead of keeping its own copy.
do $$
declare
  before timestamptz;
begin
  select updated_at into before from public.records where record_id = 'tx-a-1';
  insert into public.records (table_name, record_id, data, deleted, edited_at)
  values ('transactions', 'tx-a-1', '{"id":"tx-a-1","description":"Another older edit"}', false, '2026-09-30T12:00:00Z')
  on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;
  if (select data ->> 'description' from public.records where record_id = 'tx-a-1') <> 'Test coffee' then
    raise exception 'FAIL: an older edit overwrote a newer one';
  end if;
  if (select updated_at from public.records where record_id = 'tx-a-1') <= before then
    raise exception 'FAIL: a refused older edit wasn''t written back for the device that sent it';
  end if;
end $$;

-- A newer edit wins; a newer deletion leaves a tombstone without data.
insert into public.records (table_name, record_id, data, deleted, edited_at)
values ('transactions', 'tx-a-1', '{"id":"tx-a-1","description":"Newer edit"}', false, '2026-10-02T10:00:00Z')
on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;

do $$
begin
  if (select data ->> 'description' from public.records where record_id = 'tx-a-1') <> 'Newer edit' then
    raise exception 'FAIL: a newer edit was not applied';
  end if;
end $$;

insert into public.records (table_name, record_id, data, deleted, edited_at)
values ('transactions', 'tx-a-1', null, true, '2026-10-03T10:00:00Z')
on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;

-- An edit made before the deletion must not bring the record back.
insert into public.records (table_name, record_id, data, deleted, edited_at)
values ('transactions', 'tx-a-1', '{"id":"tx-a-1","description":"Stale edit"}', false, '2026-10-02T12:00:00Z')
on conflict (user_id, table_name, record_id) do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at;

-- A device clock running fast is capped at server time.
insert into public.records (table_name, record_id, data, edited_at)
values ('transactions', 'tx-a-future', '{"id":"tx-a-future"}', '2099-01-01T00:00:00Z');

do $$
begin
  if not (select deleted and data is null from public.records where record_id = 'tx-a-1') then
    raise exception 'FAIL: a stale edit resurrected a deleted record, or the tombstone kept its data';
  end if;
  if (select edited_at from public.records where record_id = 'tx-a-future') > clock_timestamp() then
    raise exception 'FAIL: an edit time in the future was not capped';
  end if;
  -- Paging: everything after the first row's cursor is the rest, in order.
  if (select count(*) from public.pull_records(
        (select updated_at from public.pull_records() limit 1),
        (select table_name from public.pull_records() limit 1),
        (select record_id from public.pull_records() limit 1))) <> (select count(*) from public.pull_records()) - 1 then
    raise exception 'FAIL: pull_records paging skipped or repeated rows';
  end if;
end $$;

reset role;

-- ------------------------------------------------------------------ deleting a user removes their rows

delete from auth.users where id = '00000000-0000-4000-8000-00000000000b';

do $$
begin
  if exists (select 1 from public.records where user_id = '00000000-0000-4000-8000-00000000000b') then
    raise exception 'FAIL: rows outlived their user';
  end if;
end $$;

rollback;

-- After the rollback, so it's the last result shown, in the SQL editor too.
select 'records security tests passed' as result;
