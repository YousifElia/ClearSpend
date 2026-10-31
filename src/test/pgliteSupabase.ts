/**
 * A real Postgres (PGlite) prepared like a Supabase project: the local shim for Supabase's roles and
 * auth functions, then every migration in supabase/migrations in order. Used by the database
 * security tests and to run the sync engine against the real SQL.
 */
import { PGlite } from '@electric-sql/pglite';
import shim from '../../supabase/security-tests/local_supabase_shim.sql?raw';
import type { PushRow, RemoteRow, SyncRemote } from '../sync/engine';

/** What `public.plaid_sync_context` returns: where a refresh continues, and the user's bank records. */
export interface BankSyncContext {
  cursor: string | null;
  institutionName: string | null;
  currency: string | null;
  records: Array<{ record_id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }>;
}

const migrationFiles = import.meta.glob('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export const MIGRATIONS: string[] = Object.keys(migrationFiles)
  .sort()
  .map((path) => migrationFiles[path]!);

/**
 * `automaticGrants: false` is a project as Supabase now creates them (the default for new projects
 * since 30 May 2026): the API roles get nothing on new public tables, functions and sequences, so
 * only the migrations' explicit grants count. New functions stay executable by PUBLIC, though: that
 * is Postgres's built-in default, which a per-schema revoke (the form in Supabase's guide) can't
 * remove, so each migration has to. `publicExecute: false` removes that default as well, so nothing
 * can depend on it either.
 */
export interface SupabaseLikeOptions {
  automaticGrants?: boolean;
  publicExecute?: boolean;
}

const WITHOUT_AUTOMATIC_GRANTS = `
  alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
  alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
  alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
  alter default privileges for role postgres in schema public revoke execute on functions from public;
`;
const WITHOUT_PUBLIC_EXECUTE = 'alter default privileges for role postgres revoke execute on functions from public;';

export async function createSupabaseLikeDb(migrations: string[] = MIGRATIONS, { automaticGrants = true, publicExecute = true }: SupabaseLikeOptions = {}): Promise<PGlite> {
  const pg = await PGlite.create();
  await pg.exec(shim);
  if (!automaticGrants) await pg.exec(WITHOUT_AUTOMATIC_GRANTS);
  if (!publicExecute) await pg.exec(WITHOUT_PUBLIC_EXECUTE);
  for (const sql of migrations) await pg.exec(sql);
  return pg;
}

export async function addUser(pg: PGlite, id: string, email: string): Promise<void> {
  await pg.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
}

/**
 * Run `fn` the way PostgREST runs a request: in a transaction, as the `authenticated` role, with the
 * user's JWT claims set.
 */
async function asUser<T>(pg: PGlite, userId: string, fn: (tx: Pick<PGlite, 'query'>) => Promise<T>): Promise<T> {
  return pg.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })]);
    return fn(tx);
  });
}

/**
 * The sync engine's server, backed by the real table, trigger, policies and pull function. Push uses
 * the same upsert PostgREST issues for supabase-js `upsert(..., { onConflict })`. Pull pages two rows
 * at a time so cursor paging is exercised.
 */
export function pgliteRemote(pg: PGlite, userId: string, options: { offline?: () => boolean } = {}): SyncRemote {
  return {
    async push(rows: PushRow[]) {
      if (options.offline?.()) throw new TypeError('Failed to fetch');
      await asUser(pg, userId, async (tx) => {
        for (const row of rows) {
          await tx.query(
            `insert into public.records (table_name, record_id, data, deleted, edited_at)
             values ($1, $2, $3, $4, $5)
             on conflict (user_id, table_name, record_id)
             do update set data = excluded.data, deleted = excluded.deleted, edited_at = excluded.edited_at`,
            [row.table_name, row.record_id, row.data === null ? null : JSON.stringify(row.data), row.deleted, row.edited_at],
          );
        }
      });
    },
    async pull(since: string | null) {
      if (options.offline?.()) throw new TypeError('Failed to fetch');
      return asUser(pg, userId, async (tx) => {
        const rows: RemoteRow[] = [];
        let cursor: [string, string, string] = [since ?? '-infinity', '', ''];
        for (;;) {
          const page = await tx.query<{ table_name: string; record_id: string; data: Record<string, unknown> | null; deleted: boolean; edited_at: Date; updated_at: Date }>(
            `select table_name, record_id, data, deleted,
                    to_char(edited_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as edited_at,
                    to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at
             from public.pull_records($1, $2, $3, 2)`,
            cursor,
          );
          for (const r of page.rows) rows.push({ ...r, edited_at: String(r.edited_at), updated_at: String(r.updated_at) });
          const last = page.rows.at(-1);
          if (!last || page.rows.length < 2) return rows;
          cursor = [String(last.updated_at), last.table_name, last.record_id];
        }
      });
    },
  };
}

/**
 * Same inspection interface as FakeSyncServer, backed by PGlite with the real migration. Test user
 * ids ("user-alice") are mapped to UUIDs and created in auth.users on first use.
 */
export class PgliteSyncServer {
  offline = false;
  private ids = new Map<string, Promise<string>>();

  private constructor(readonly pg: PGlite) {}

  static async create(options?: SupabaseLikeOptions): Promise<PgliteSyncServer> {
    return new PgliteSyncServer(await createSupabaseLikeDb(MIGRATIONS, options));
  }

  /** Empty the table, the bank connections and the users between tests. */
  async reset(): Promise<void> {
    // PGlite has no Vault, so the connections go without the trigger that deletes their tokens there.
    await this.pg.exec(`
      alter table private.plaid_items disable trigger plaid_items_forget_token;
      delete from private.plaid_items;
      alter table private.plaid_items enable trigger plaid_items_forget_token;
      delete from public.records;
      delete from auth.users;`);
    this.ids.clear();
    this.offline = false;
  }

  /**
   * A bank connection for the user, as the plaid function stores one after Plaid Link (without a
   * real token: PGlite has no Vault, and these tests never call Plaid).
   */
  async connectBank(userId: string): Promise<string> {
    const itemId = `item-${(await this.uuidFor(userId)).slice(-4)}`;
    await this.pg.query(`insert into private.plaid_items (item_id, user_id, access_token_secret, institution_name) values ($1, $2, gen_random_uuid(), 'Synthetic Bank')`, [
      itemId,
      await this.uuidFor(userId),
    ]);
    return itemId;
  }

  /** Call one of the plaid function's database functions the way it does: as service_role. */
  private async asServer<T>(sql: string, params: unknown[]): Promise<T> {
    return this.pg.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      await tx.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
      return ((await tx.query<{ result: T }>(sql, params)).rows[0] as { result: T }).result;
    });
  }

  async bankContext(userId: string, itemId: string): Promise<BankSyncContext | null> {
    return this.asServer('select public.plaid_sync_context($1, $2) as result', [await this.uuidFor(userId), itemId]);
  }

  async applyBank(userId: string, itemId: string, cursor: string | null, writes: unknown[], versions: Record<string, string>): Promise<{ written: number; skipped: number }> {
    return this.asServer('select public.plaid_apply_sync($1, $2, $3, $4::jsonb, $5::jsonb) as result', [
      await this.uuidFor(userId),
      itemId,
      cursor,
      JSON.stringify(writes),
      JSON.stringify(versions),
    ]);
  }

  private uuidFor(userId: string): Promise<string> {
    let id = this.ids.get(userId);
    if (!id) {
      const uuid = `00000000-0000-4000-8000-${(this.ids.size + 1).toString(16).padStart(12, '0')}`;
      id = addUser(this.pg, uuid, `${userId}@example.invalid`).then(() => uuid);
      this.ids.set(userId, id);
    }
    return id;
  }

  /** PGlite's clock is this process's clock (faked or not); it can't be moved separately. */
  advance(): void {}

  remoteFor(userId: string): SyncRemote {
    const pending = this.uuidFor(userId);
    const offline = () => this.offline;
    return {
      push: async (rows) => pgliteRemote(this.pg, await pending, { offline }).push(rows),
      pull: async (since) => pgliteRemote(this.pg, await pending, { offline }).pull(since),
    };
  }

  private async row(userId: string, table: string, id: string) {
    const result = await this.pg.query<{ data: Record<string, unknown> | null; deleted: boolean }>(
      'select data, deleted from public.records where user_id = $1 and table_name = $2 and record_id = $3',
      [await this.uuidFor(userId), table, id],
    );
    return result.rows[0];
  }

  async get(userId: string, table: string, id: string): Promise<Record<string, unknown> | undefined> {
    const row = await this.row(userId, table, id);
    return row && !row.deleted ? (row.data ?? undefined) : undefined;
  }

  async tombstoned(userId: string, table: string, id: string): Promise<boolean> {
    return (await this.row(userId, table, id))?.deleted === true;
  }

  async liveIds(userId: string, table: string): Promise<string[]> {
    const result = await this.pg.query<{ record_id: string }>(
      'select record_id from public.records where user_id = $1 and table_name = $2 and not deleted order by record_id',
      [await this.uuidFor(userId), table],
    );
    return result.rows.map((r) => r.record_id);
  }
}
