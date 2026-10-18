-- Two hardening changes before hosting.
--
-- 1. A refused edit comes back to the device that sent it.
--    An edit older than the stored one is refused (records_before_write). Before, the refusal was
--    silent: the device cleared it from its queue but kept its own copy, and if it had already
--    pulled past the stored version it never received it again. A device whose clock runs behind
--    could stay out of step indefinitely, showing something the account doesn't hold. Now the stored
--    version is written again, unchanged, with a new server time, so that device's next pull brings
--    it back. Other devices receive an identical copy, which changes nothing there.
--    Tests: src/sync/engineScenarios.ts, supabase/security-tests/records_security.sql.
--
-- 2. Rate limits for the plaid Edge Function.
--    Each user may only ask for so much work that reaches Plaid (refreshes, Link tokens, new
--    connections, disconnections) per period, so a stuck script or a stolen session can't run up
--    Plaid usage or connection fees. The limits themselves are in supabase/functions/plaid/index.ts;
--    this is the counter. Tests: supabase/security-tests/plaid_security.sql,
--    src/integration/plaid.integration.ts.

-- As in 20261015120000_clearspend_records.sql, except for what happens to a refused older edit.
create or replace function public.records_before_write()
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
    -- An older edit never replaces a newer one. The stored version is written again with a new
    -- server time, so the device that sent the older edit receives it instead of keeping its own.
    if new.edited_at < old.edited_at then
      new := old;
      new.updated_at := clock_timestamp();
      return new;
    end if;
  end if;
  if new.deleted then
    new.data := null;
  end if;
  return new;
end;
$$;

-- How much plaid-function work each user has asked for in the current period, per kind of work.
create table private.plaid_rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (char_length(action) between 1 and 40),
  window_start timestamptz not null,
  calls integer not null,
  primary key (user_id, action)
);

alter table private.plaid_rate_limits enable row level security;
revoke all on private.plaid_rate_limits from public, anon, authenticated;

-- Count one request. Returns 0 when it's within the limit, otherwise the seconds until the period
-- ends. Fixed periods: the count starts again once p_window_seconds have passed since it started.
create function public.plaid_take_quota(p_user uuid, p_action text, p_limit integer, p_window_seconds integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  started timestamptz;
  used integer;
begin
  insert into private.plaid_rate_limits as r (user_id, action, window_start, calls)
  values (p_user, p_action, clock_timestamp(), 1)
  on conflict (user_id, action) do update
  set window_start = case when r.window_start <= clock_timestamp() - make_interval(secs => p_window_seconds) then clock_timestamp() else r.window_start end,
      calls = case when r.window_start <= clock_timestamp() - make_interval(secs => p_window_seconds) then 1 else r.calls + 1 end
  returning r.window_start, r.calls into started, used;
  if used <= p_limit then
    return 0;
  end if;
  return greatest(1, ceil(extract(epoch from (started + make_interval(secs => p_window_seconds) - clock_timestamp())))::integer);
end;
$$;

revoke all on function public.plaid_take_quota(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.plaid_take_quota(uuid, text, integer, integer) to service_role;
