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
import { createSupabaseLikeDb, MIGRATIONS } from '../test/pgliteSupabase';

async function runSecurityTests(migrations: string[]) {
  const pg = await createSupabaseLikeDb(migrations);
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

async function runPlaidSecurityTests(migrations: string[]) {
  const pg = await createSupabaseLikeDb(migrations);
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
