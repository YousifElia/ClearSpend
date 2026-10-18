-- Bank refreshes and edits that haven't synced yet.
--
-- The problem: a bank refresh wrote its records as if they were edits made at that moment, so the
-- whole-record rule in records_before_write ("an older edit never replaces a newer one") let the
-- refresh beat any change a device had made earlier but not sent yet. That change was silently
-- lost: a category or description changed offline, a deletion, a renamed bank account. The reverse
-- happened too: a device that hadn't received the refresh sent the bank's old amount back.
--
-- The rule now: on a bank record, the bank and the person control different fields, so they never
-- compete on time.
--  - The bank controls a transaction's amount and date, an account's opening balance (which keeps
--    its tracked balance equal to the bank's), and whether a transaction exists: one the bank
--    removed stays removed.
--  - Everything else becomes the person's once they edit the record; from then on the mapping
--    (supabase/functions/_shared/plaidMapping.ts) only updates the bank's fields.
--
-- How:
--  - A bank write isn't an edit. It keeps the record's edited_at (the time of the person's last
--    edit), and a new bank record starts with none (1970-01-01), so an edit made on any device is
--    newer than any bank write, whatever that device's clock says. Edits from two devices are still
--    ordered by edit time, as before.
--  - The server remembers every value the bank has written for the fields it controls
--    (records.bank, bookkeeping that devices can't change). A device that hadn't received the bank's
--    latest values sends one of those older values back; it's replaced by the bank's current one.
--    A value the bank never wrote is the person's own change and is kept.
--  - A device's edit to a transaction the bank removed is turned back into the deletion, written
--    anew so that device receives it on its next pull.
-- Values are compared, not clocks: no device clock is compared with the server's.
-- Tests: src/sync/bankSyncScenarios.ts (on PGlite and the local stack) and
-- supabase/security-tests/plaid_security.sql.

alter table public.records add column bank jsonb;

comment on column public.records.bank is
  'Bank records only: every value the bank has written for the fields it controls, and whether it removed the record. Set by plaid_apply_sync; devices can''t change it.';

create function public.records_bank_merge()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Only plaid_apply_sync marks its writes, and it runs as its owner. A signed-in user's request
  -- always runs as `authenticated`, whatever settings it tries.
  bank_write constant boolean := current_user <> 'authenticated' and coalesce(current_setting('clearspend.bank_write', true), '') = 'on';
  owned text[];
  field text;
  written jsonb;
begin
  owned := case new.table_name
    when 'transactions' then array['amountMinor', 'date']
    when 'accounts' then array['openingBalanceMinor']
    else array[]::text[]
  end;

  if bank_write then
    -- Not an edit: keep the time of the person's last edit (a new record has none yet).
    if tg_op = 'INSERT' then
      new.edited_at := '1970-01-01T00:00:00Z';
      new.bank := '{}'::jsonb;
    else
      new.edited_at := old.edited_at;
      new.bank := coalesce(old.bank, '{}'::jsonb);
      -- A bank record from before this migration has no bookkeeping yet: its current values came
      -- from the bank too.
      if old.bank is null and old.data is not null and not old.deleted then
        foreach field in array owned loop
          if old.data ? field then
            new.bank := jsonb_set(new.bank, array[field], jsonb_build_array(old.data -> field));
          end if;
        end loop;
      end if;
    end if;
    if not new.deleted and new.data is not null then
      foreach field in array owned loop
        written := coalesce(new.bank -> field, '[]'::jsonb);
        if new.data ? field and not written @> jsonb_build_array(new.data -> field) then
          new.bank := jsonb_set(new.bank, array[field], written || jsonb_build_array(new.data -> field));
        end if;
      end loop;
    end if;
    new.bank := jsonb_set(new.bank, '{removed}', to_jsonb(new.deleted));
    return new;
  end if;

  -- Any other write (a device's sync): the bookkeeping stays the server's.
  if tg_op = 'INSERT' then
    new.bank := null;
    return new;
  end if;
  new.bank := old.bank;
  if old.bank is null then
    return new;
  end if;

  -- Removed by the bank: it stays removed, written anew so the device that sent this receives it.
  if old.deleted and coalesce((old.bank ->> 'removed')::boolean, false) then
    new.deleted := true;
    new.data := null;
    return new;
  end if;

  -- A value of a bank-controlled field that the bank has since replaced: the device hadn't
  -- received the update, so the bank's current value stays.
  if not new.deleted and new.data is not null and not old.deleted and old.data is not null then
    foreach field in array owned loop
      if new.data -> field is distinct from old.data -> field
         and coalesce(old.bank -> field, '[]'::jsonb) @> jsonb_build_array(new.data -> field) then
        new.data := jsonb_set(new.data, array[field], old.data -> field);
      end if;
    end loop;
  end if;
  return new;
end;
$$;

revoke all on function public.records_bank_merge() from public, anon, authenticated;

-- Same-event triggers run in name order: this one runs before records_before_write, which then
-- stamps the server time, keeps the owner and applies the edit-time rule.
create trigger records_bank_merge
before insert or update on public.records
for each row execute function public.records_bank_merge();

-- As in 20261017120000_plaid_server_functions.sql, but marking its writes as the bank's (for this
-- transaction only). Replacing the function keeps its owner and its grants (service_role only).
create or replace function public.plaid_apply_sync(p_user uuid, p_item text, p_cursor text, p_writes jsonb, p_versions jsonb)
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
  perform set_config('clearspend.bank_write', 'on', true);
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
    -- edited_at and the bookkeeping are set by records_bank_merge.
    insert into public.records (user_id, table_name, record_id, data, deleted)
    values (p_user, w.table_name, w.record_id, w.data, coalesce(w.deleted, false))
    on conflict (user_id, table_name, record_id)
    do update set data = excluded.data, deleted = excluded.deleted;
    written := written + 1;
  end loop;
  perform set_config('clearspend.bank_write', 'off', true);
  update private.plaid_items i
  set sync_cursor = case when skipped = 0 then p_cursor else i.sync_cursor end,
      status = 'ok', error_code = null, last_synced_at = now()
  where i.user_id = p_user and i.item_id = p_item;
  return jsonb_build_object('written', written, 'skipped', skipped);
end;
$$;
