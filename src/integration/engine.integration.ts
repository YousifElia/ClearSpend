/**
 * The shared sync engine scenarios (src/sync/engineScenarios.ts) against the LOCAL Supabase stack:
 * the app's real Supabase adapter (src/sync/remote.ts) talking to Auth, the REST API and Postgres
 * with the real migration. Each test user is a real, disposable Auth user; devices are separate
 * IndexedDB databases. "Offline" fails requests on the client, the way a dropped connection does.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, vi } from 'vitest';
import type { SyncRemote } from '../sync/engine';
import { ALICE, BOB, defineEngineScenarios, type SyncBackend } from '../sync/engineScenarios';
import { createSupabaseRemote } from '../sync/remote';
import { adminClient, createConfirmedUser, deleteUsers, signedInClient, uniqueEmail } from './localStack';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

class LocalSupabaseBackend implements SyncBackend {
  offline = false;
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
    const { error } = await adminClient().from('records').delete().in('user_id', this.ids);
    if (error) throw new Error(error.message);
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

defineEngineScenarios([
  [
    'local Supabase stack (Auth, REST API, Postgres)',
    async () => {
      backend ??= await LocalSupabaseBackend.create();
      await backend.reset();
      return backend;
    },
  ],
]);

afterAll(async () => {
  if (backend) await deleteUsers(backend.ids);
});
