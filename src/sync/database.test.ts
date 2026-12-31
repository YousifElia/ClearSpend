/**
 * Database-level tests: the real migration on a real Postgres engine (PGlite), with Supabase's
 * roles and auth functions provided by supabase/security-tests/local_supabase_shim.sql. The checks
 * themselves live in supabase/security-tests/records_security.sql so they can also be run, unchanged, on
 * the hosted Supabase project.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import plaidSecurityTests from '../../supabase/security-tests/plaid_security.sql?raw';
import securityTests from '../../supabase/security-tests/records_security.sql?raw';
import { createSupabaseLikeDb, MIGRATIONS, type SupabaseLikeOptions } from '../test/pgliteSupabase';

async function runSecurityTests(migrations: string[], options?: SupabaseLikeOptions) {
  const pg = await createSupabaseLikeDb(migrations, options);
  try {
    const results = await pg.exec(securityTests);
    const rows = results.flatMap((r) => r.rows) as Array<{ result?: string }>;
    // The script rolls back: nothing it created is left behind.
    const left = await pg.query<{ n: number }>('select count(*)::int as n from public.records');
    return { passed: rows.some((r) => r.result === 'records security tests passed'), leftBehind: left.rows[0]!.n };
  } finally {
    await pg.close();
  }
}

/** The migrations with one piece taken out, to prove the tests notice. */
function without(fragment: string, replacement = ''): string[] {
  return MIGRATIONS.map((sql) => {
    if (!sql.includes(fragment)) return sql;
    return sql.replace(fragment, replacement);
  });
}

async function runPlaidSecurityTests(migrations: string[], options?: SupabaseLikeOptions) {
  const pg = await createSupabaseLikeDb(migrations, options);
  try {
    const rows = (await pg.exec(plaidSecurityTests)).flatMap((r) => r.rows) as Array<{ result?: string }>;
    return rows.some((r) => r.result === 'plaid security tests passed');
  } finally {
    await pg.close();
  }
}

describe('public.records security (real Postgres)', () => {
  it('passes every check in supabase/security-tests/records_security.sql and leaves nothing behind', async () => {
    expect(MIGRATIONS.length).toBeGreaterThan(0);
    expect(await runSecurityTests(MIGRATIONS)).toEqual({ passed: true, leftBehind: 0 });
  }, 30_000);

  it('keeps Plaid access tokens out of reach of every API role, and bank records safe from devices (supabase/security-tests/plaid_security.sql)', async () => {
    expect(await runPlaidSecurityTests(MIGRATIONS)).toBe(true);
  }, 30_000);

  // What a project created today has: the API roles get only what the migrations grant explicitly,
  // so neither the migrations nor these checks may depend on Supabase's old automatic grants.
  describe('without automatic grants, the hosted default', () => {
    const API_ROLES = ['anon', 'authenticated', 'service_role'];

    async function accessToNewObjects(options: SupabaseLikeOptions) {
      const pg = await createSupabaseLikeDb([], options);
      try {
        await pg.exec('create table public.probe (id int); create function public.probe_fn() returns int language sql as $$ select 1 $$;');
        const { rows } = await pg.query<{ table: boolean; fn: boolean }>(
          `select bool_or(has_table_privilege(api_role::name, 'public.probe', 'select,insert,update,delete,truncate,references,trigger')) as table,
                  bool_or(has_function_privilege(api_role::name, 'public.probe_fn()', 'execute')) as fn,
                  bool_and(has_function_privilege(api_role::name, 'public.probe_fn()', 'execute')) as fn_for_all
           from unnest($1::text[]) as api_role`,
          [API_ROLES],
        );
        return rows[0];
      } finally {
        await pg.close();
      }
    }

    it('gives the API roles nothing on a new table, but a new function stays open to PUBLIC unless its migration closes it', async () => {
      expect(await accessToNewObjects({ automaticGrants: false })).toEqual({ table: false, fn: true, fn_for_all: true });
      expect(await accessToNewObjects({ automaticGrants: false, publicExecute: false })).toEqual({ table: false, fn: false, fn_for_all: false });
    }, 30_000);

    describe.each<[string, SupabaseLikeOptions]>([
      ['with new functions open to PUBLIC, Postgres’s default', { automaticGrants: false }],
      ['with new functions closed to PUBLIC', { automaticGrants: false, publicExecute: false }],
    ])('%s', (_name, options) => {
      it('passes every check in records_security.sql and leaves nothing behind', async () => {
        expect(await runSecurityTests(MIGRATIONS, options)).toEqual({ passed: true, leftBehind: 0 });
      }, 30_000);

      it('passes every check in plaid_security.sql', async () => {
        expect(await runPlaidSecurityTests(MIGRATIONS, options)).toBe(true);
      }, 30_000);

      it('gives each API role exactly the access the app relies on', async () => {
        const pg = await createSupabaseLikeDb(MIGRATIONS, options);
        try {
          const callable = async (role: string) =>
            (
              await pg.query<{ proname: string }>(
                `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and has_function_privilege($1::name, p.oid, 'execute') order by 1`,
                [role],
              )
            ).rows.map((r) => r.proname);
          const onRecords = async (role: string) =>
            (
              await pg.query<{ privilege: string }>(
                `select privilege from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) as privilege
                 where has_table_privilege($1::name, 'public.records', privilege)`,
                [role],
              )
            ).rows.map((r) => r.privilege);

          expect(await callable('anon')).toEqual([]);
          expect(await callable('authenticated')).toEqual(['pull_records']);
          expect(await callable('service_role')).toEqual([
            'plaid_access_token',
            'plaid_apply_sync',
            'plaid_connections',
            'plaid_remove_connection',
            'plaid_save_connection',
            'plaid_set_status',
            'plaid_sync_context',
            'plaid_take_quota',
          ]);
          expect(await onRecords('anon')).toEqual([]);
          expect(await onRecords('authenticated')).toEqual(['select', 'insert', 'update', 'delete']);
          // The plaid function reaches the table only through its database functions.
          expect(await onRecords('service_role')).toEqual([]);
          await expect(pg.exec('set role service_role; select 1 from public.records;')).rejects.toThrow(/permission denied/);
        } finally {
          await pg.close();
        }
      }, 30_000);
    });

    describe('notices a missing grant that automatic grants would hide', () => {
      it('the plaid function not allowed to call a database function', async () => {
        const weakened = without('grant execute on function public.plaid_take_quota(uuid, text, integer, integer) to service_role;');
        expect(weakened.join('\n')).not.toBe(MIGRATIONS.join('\n'));
        await expect(runPlaidSecurityTests(weakened)).resolves.toBe(true);
        await expect(runPlaidSecurityTests(weakened, { automaticGrants: false })).rejects.toThrow(/FAIL:/);
      }, 30_000);

      it('signed-in users not allowed to call pull_records', async () => {
        const weakened = without('grant execute on function public.pull_records(timestamptz, text, text, integer) to authenticated;');
        expect(weakened.join('\n')).not.toBe(MIGRATIONS.join('\n'));
        await expect(runSecurityTests(weakened)).resolves.toEqual({ passed: true, leftBehind: 0 });
        await expect(runSecurityTests(weakened, { automaticGrants: false })).rejects.toThrow(/permission denied/);
      }, 30_000);
    });
  });

  describe('notices a weakened migration', () => {
    // Each weakened migration must still apply cleanly, then fail the checks: either one of the
    // script's own FAIL checks, or a row-level-security rejection where the policies catch what
    // the trigger no longer does (defence in depth).
    const cases: Array<[string, string, string?]> = [
      ['row level security turned off', 'alter table public.records enable row level security;'],
      ['anon keeping Supabase’s default grants', 'revoke all on public.records from anon, authenticated;', 'revoke all on public.records from authenticated;'],
      ['the owner taken from the request', 'new.user_id := coalesce(auth.uid(), new.user_id);', 'new.user_id := coalesce(new.user_id, auth.uid());'],
      ['owners changeable by update', 'new.user_id := old.user_id;'],
      ['older edits allowed to overwrite newer ones', 'if new.edited_at < old.edited_at then', 'if false then'],
      ['a refused edit not sent back to its device', 'new := old;', 'return null;'],
      [
        'anonymous sign-ins let in',
        "using (not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false))\nwith check (not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false));",
        'using (true)\nwith check (true);',
      ],
      ['a read policy open to every account', 'on public.records for select to authenticated\nusing ((select auth.uid()) = user_id);', 'on public.records for select to authenticated\nusing (true);'],
    ];
    it.each(cases)('%s', async (_name, fragment, replacement) => {
      const weakened = without(fragment, replacement);
      expect(weakened.join('\n')).not.toBe(MIGRATIONS.join('\n'));
      await expect(createSupabaseLikeDb(weakened).then((pg) => pg.close())).resolves.toBeUndefined();
      await expect(runSecurityTests(weakened)).rejects.toThrow(/FAIL:|violates row-level security/);
    }, 30_000);
  });

  describe('notices a weakened bank merge (supabase/migrations/20261018120000_bank_edit_merge.sql)', () => {
    // Every weakening is inside records_bank_merge, so one database serves them all: each case swaps
    // in the weakened function, runs the checks, and the original is put back afterwards.
    const migration = MIGRATIONS.find((sql) => sql.includes('create function public.records_bank_merge()'))!;
    const start = migration.indexOf('create function public.records_bank_merge()');
    const original = migration.slice(start, migration.indexOf('\n$$;', start) + 4).replace('create function', 'create or replace function');
    let pg: PGlite;
    beforeAll(async () => {
      pg = await createSupabaseLikeDb(MIGRATIONS);
      const rows = (await pg.exec(plaidSecurityTests)).flatMap((r) => r.rows) as Array<{ result?: string }>;
      expect(rows.some((r) => r.result === 'plaid security tests passed')).toBe(true);
    }, 60_000);
    afterEach(async () => {
      await pg.exec('rollback'); // the failed script leaves its transaction open
      await pg.exec(original);
    });
    afterAll(async () => {
      await pg?.close();
    });

    const cases: Array<[string, string, string]> = [
      ['a device’s request taken for the bank’s', "current_user <> 'authenticated' and ", ''],
      ['new bank records counted as edits', "new.edited_at := '1970-01-01T00:00:00Z';", ''],
      ['devices allowed to change the bank’s bookkeeping', 'new.bank := old.bank;', ''],
      ['old bank values accepted from devices', 'new.data := jsonb_set(new.data, array[field], old.data -> field);', 'null;'],
      ['a removed transaction brought back by a device', "if old.deleted and coalesce((old.bank ->> 'removed')::boolean, false) then", 'if false then'],
      ['records from before the bookkeeping left without the bank’s values', 'new.bank := jsonb_set(new.bank, array[field], jsonb_build_array(old.data -> field));', 'null;'],
    ];
    it.each(cases)('%s', async (_name, fragment, replacement) => {
      expect(original).toContain(fragment);
      await pg.exec(original.replace(fragment, replacement));
      await expect(pg.exec(plaidSecurityTests)).rejects.toThrow(/FAIL:/);
    }, 30_000);

    it('passes again with the original function back, so each failure above came from its weakening', async () => {
      const rows = (await pg.exec(plaidSecurityTests)).flatMap((r) => r.rows) as Array<{ result?: string }>;
      expect(rows.some((r) => r.result === 'plaid security tests passed')).toBe(true);
    });
  });
});
