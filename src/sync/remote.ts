/**
 * The sync engine's server, backed by the `records` table and `pull_records` function in
 * `supabase/migrations`. Every call first checks that the signed-in session belongs to the
 * account this device is linked to, so one account's changes can never be sent to another's.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PushRow, RemoteRow, SyncRemote } from './engine';

const PAGE_SIZE = 1000;

export type SyncErrorKind = 'offline' | 'signed-out' | 'server';

export class SyncError extends Error {
  constructor(
    message: string,
    readonly kind: SyncErrorKind,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

function fromPostgrest(error: { message: string; code?: string }, status: number): SyncError {
  if (status === 0) return new SyncError('No connection to the server.', 'offline');
  if (status === 401 || error.code === 'PGRST301' || error.code === '42501') return new SyncError('Your session has ended. Sign in again to sync.', 'signed-out');
  return new SyncError(`The server rejected the sync (${error.code || status}).`, 'server');
}

export function createSupabaseRemote(getClient: () => Promise<SupabaseClient>, userId: string): SyncRemote {
  async function signedInClient(): Promise<SupabaseClient> {
    const client = await getClient();
    const { data, error } = await client.auth.getSession();
    if (!data.session) {
      throw error?.name === 'AuthRetryableFetchError'
        ? new SyncError('No connection to the server.', 'offline')
        : new SyncError('Sign in again to sync.', 'signed-out');
    }
    if (data.session.user.id !== userId) throw new SyncError('A different account is signed in.', 'signed-out');
    return client;
  }

  return {
    async push(rows: PushRow[]) {
      const client = await signedInClient();
      // The server fills in the owner and the change time.
      const { error, status } = await client.from('records').upsert(rows, { onConflict: 'user_id,table_name,record_id', defaultToNull: false });
      if (error) throw fromPostgrest(error, status);
    },

    async pull(since: string | null) {
      const client = await signedInClient();
      const rows: RemoteRow[] = [];
      let cursor = { after_updated_at: since ?? '-infinity', after_table: '', after_record: '' };
      for (;;) {
        const { data, error, status } = await client.rpc('pull_records', { ...cursor, page_size: PAGE_SIZE });
        if (error) throw fromPostgrest(error, status);
        const page = (data ?? []) as RemoteRow[];
        rows.push(...page);
        const last = page.at(-1);
        if (!last || page.length < PAGE_SIZE) return rows;
        cursor = { after_updated_at: last.updated_at, after_table: last.table_name, after_record: last.record_id };
      }
    },
  };
}
