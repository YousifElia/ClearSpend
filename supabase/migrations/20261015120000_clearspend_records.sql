-- ClearSpend sync storage.
--
-- Each app record (a transaction, budget, goal…) is one row, owned by the signed-in user. The app
-- keeps its full working copy on the device; this table is what devices sync through. Deleting a
-- record keeps a "tombstone" row (deleted = true, data = null) so every device learns about it.
--
-- Ownership: every row belongs to exactly one auth.users row (user_id). The server sets user_id
-- from the caller's session on insert and never lets it change, so a crafted request can't create
-- or move rows into another account.
--
-- Access: row level security limits every operation to the caller's own rows. Anonymous visitors
-- (the `anon` role) have no privileges at all, and anonymous Supabase sign-ins are refused even
-- though they use the `authenticated` role. The app's publishable key is public by design; these
-- rules are the protection. Tests: supabase/security-tests/records_security.sql.
--
-- Conflicts: `edited_at` is when the change was made on the device. An update carrying an older
-- edit than the stored one is skipped, so a late-arriving offline edit can't overwrite a newer
-- change (including a newer deletion). Ties go to the later write. Device clocks are trusted but
-- capped at server time, so a clock running fast can't make an edit win indefinitely.

create table public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  table_name text not null check (
    table_name in (
      'transactions', 'categories', 'accounts', 'budgets', 'recurring', 'goals',
      'goalEntries', 'settings', 'lessonProgress', 'challenges', 'importBatches', 'checkIns'
    )
  ),
  record_id text not null check (char_length(record_id) between 1 and 200),
  data jsonb check (data is null or octet_length(data::text) <= 65536),
  deleted boolean not null default false,
  -- When the change was made on the device (capped at server time).
  edited_at timestamptz not null default clock_timestamp(),
  -- When the server stored the change: the cursor devices pull from.
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, table_name, record_id),
  check (deleted or data is not null)
);

comment on table public.records is 'ClearSpend: one row per app record per user; deleted rows are kept as tombstones for sync.';

-- Pulls read "everything after this point" in server-time order.
create index records_user_updated_idx on public.records (user_id, updated_at, table_name, record_id);

-- The server, not the device, decides who owns a row and when it was stored.
create function public.records_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  new.edited_at := least(coalesce(new.edited_at, new.updated_at), new.updated_at);
  if tg_op = 'INSERT' then
    new.user_id := coalesce(auth.uid(), new.user_id);
  else
    -- A row's owner and address never change.
    new.user_id := old.user_id;
    new.table_name := old.table_name;
    new.record_id := old.record_id;
    -- An older edit never replaces a newer one: skip this row's update.
    if new.edited_at < old.edited_at then
      return null;
    end if;
  end if;
  if new.deleted then
    new.data := null;
  end if;
  return new;
end;
$$;

create trigger records_before_write
before insert or update on public.records
for each row execute function public.records_before_write();

alter table public.records enable row level security;

create policy "Users can read their own records"
on public.records for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can add their own records"
on public.records for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can change their own records"
on public.records for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their own records"
on public.records for delete to authenticated
using ((select auth.uid()) = user_id);

-- Applies on top of the policies above: anonymous sign-ins (if ever enabled) get nothing.
create policy "Anonymous sign-ins have no access"
on public.records as restrictive for all to authenticated
using (not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false))
with check (not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false));

revoke all on public.records from anon, authenticated;
grant select, insert, update, delete on public.records to authenticated;

-- Page through the caller's changes after a cursor, oldest first. Keyset paging stays correct
-- while other devices keep writing.
create function public.pull_records(
  after_updated_at timestamptz default '-infinity',
  after_table text default '',
  after_record text default '',
  page_size integer default 1000
)
returns table (table_name text, record_id text, data jsonb, deleted boolean, edited_at timestamptz, updated_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.table_name, r.record_id, r.data, r.deleted, r.edited_at, r.updated_at
  from public.records r
  where r.user_id = (select auth.uid())
    and (r.updated_at, r.table_name, r.record_id) > (after_updated_at, after_table, after_record)
  order by r.updated_at, r.table_name, r.record_id
  limit least(greatest(page_size, 1), 1000);
$$;

revoke all on function public.pull_records(timestamptz, text, text, integer) from public, anon;
grant execute on function public.pull_records(timestamptz, text, text, integer) to authenticated;
revoke all on function public.records_before_write() from public, anon, authenticated;
