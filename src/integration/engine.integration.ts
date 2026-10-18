/**
 * The shared sync engine scenarios (src/sync/engineScenarios.ts), and the bank refresh scenarios
 * (src/sync/bankSyncScenarios.ts), against the LOCAL Supabase stack:
 * the app's real Supabase adapter (src/sync/remote.ts) talking to Auth, the REST API and Postgres
 * with the real migration. Each test user is a real, disposable Auth user; devices are separate
 * IndexedDB databases. "Offline" fails requests on the client, the way a dropped connection does.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, vi } from 'vitest';
import type { RecordWrite } from '../../supabase/functions/_shared/plaidMapping';
import { defineBankSyncScenarios, type BankBackend } from '../sync/bankSyncScenarios';
import type { SyncRemote } from '../sync/engine';
import { ALICE, BOB, defineEngineScenarios } from '../sync/engineScenarios';
import type { BankSyncContext } from '../test/pgliteSupabase';
import { createSupabaseRemote } from '../sync/remote';
import { adminClient, createConfirmedUser, deleteUsers, signedInClient, uniqueEmail } from './localStack';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

class LocalSupabaseBackend implements BankBackend {
  offline = false;
  private connections: Array<{ user: string; item: string }> = [];
  private constructor(private readonly users: Map<string, { id: string; client: SupabaseClient }>) {}

  static async create(): Promise<LocalSupabaseBackend> {
    const users = new Map<string, { id: string; client: SupabaseClient }>();
    for (const testUser of [ALICE, BOB]) {
      const email = uniqueEmail(testUser.id);
      const id = await createConfirmedUser(email, 'engine scenarios 1');
      users.set(testUser.id, { id, client: await signedInClient(email, 'engine scenarios 1') });
    }
    return new LocalSupabaseBackend(users);
  }

  private user(testUserId: string) {
    const user = this.users.get(testUserId);
    if (!user) throw new Error(`Unknown test user ${testUserId}`);
    return user;
  }

  get ids(): string[] {
    return [...this.users.values()].map((u) => u.id);
  }

  async reset(): Promise<void> {
    this.offline = false;
    // Connections go through the server function, whose trigger also deletes their Vault secrets.
    for (const { user, item } of this.connections.splice(0)) await this.server('plaid_remove_connection', { p_user: user, p_item: item });
    const { error } = await adminClient().from('records').delete().in('user_id', this.ids);
    if (error) throw new Error(error.message);
  }

  /** The plaid function's database functions, called as it calls them (service role, test-only). */
  private async server<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await adminClient().rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
    return data as T;
  }

  async connectBank(testUserId: string): Promise<string> {
    const user = this.user(testUserId).id;
    const item = `item-engine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    // A synthetic token, kept in Vault like a real one; these tests never call Plaid.
    await this.server('plaid_save_connection', { p_user: user, p_item: item, p_token: 'synthetic-not-a-plaid-token', p_institution_id: null, p_institution_name: 'Synthetic Bank' });
    this.connections.push({ user, item });
    return item;
  }

  bankContext(testUserId: string, itemId: string): Promise<BankSyncContext | null> {
    return this.server('plaid_sync_context', { p_user: this.user(testUserId).id, p_item: itemId });
  }

  applyBank(testUserId: string, itemId: string, cursor: string | null, writes: RecordWrite[], versions: Record<string, string>) {
    return this.server<{ written: number; skipped: number }>('plaid_apply_sync', { p_user: this.user(testUserId).id, p_item: itemId, p_cursor: cursor, p_writes: writes, p_versions: versions });
  }

  advance(): void {}

  remoteFor(testUserId: string): SyncRemote {
    const { id, client } = this.user(testUserId);
    const remote = createSupabaseRemote(async () => client, id);
    const check = () => {
      if (this.offline) throw new TypeError('Failed to fetch');
    };
    return {
      push: async (rows) => {
        check();
        return remote.push(rows);
      },
      pull: async (since) => {
        check();
        return remote.pull(since);
      },
    };
  }

  private async row(testUserId: string, table: string, recordId: string) {
    const { data, error } = await adminClient()
      .from('records')
      .select('data, deleted')
      .eq('user_id', this.user(testUserId).id)
      .eq('table_name', table)
      .eq('record_id', recordId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as { data: Record<string, unknown> | null; deleted: boolean } | null;
  }

  async get(testUserId: string, table: string, recordId: string) {
    const row = await this.row(testUserId, table, recordId);
    return row && !row.deleted ? (row.data ?? undefined) : undefined;
  }

  async tombstoned(testUserId: string, table: string, recordId: string) {
    return (await this.row(testUserId, table, recordId))?.deleted === true;
  }

  async liveIds(testUserId: string, table: string) {
    const { data, error } = await adminClient()
      .from('records')
      .select('record_id')
      .eq('user_id', this.user(testUserId).id)
      .eq('table_name', table)
      .eq('deleted', false)
      .order('record_id');
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: { record_id: string }) => r.record_id);
  }
}

let backend: LocalSupabaseBackend | null = null;
const localStackBackend = async () => {
  backend ??= await LocalSupabaseBackend.create();
  await backend.reset();
  return backend;
};

defineEngineScenarios([['local Supabase stack (Auth, REST API, Postgres)', localStackBackend]]);
defineBankSyncScenarios([['local Supabase stack (Auth, REST API, Postgres, Vault)', localStackBackend]]);

afterAll(async () => {
  if (backend) {
    await backend.reset();
    await deleteUsers(backend.ids);
  }
});
