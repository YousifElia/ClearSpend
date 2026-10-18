/**
 * In-memory stand-in for the Supabase `records` table, with the same rules the database enforces
 * (supabase/migrations): rows are scoped to one user, every write gets a fresh server timestamp,
 * edit times are capped at server time, an older edit never replaces a newer one (the stored version
 * is written again with a new server time, so the device that sent it pulls it back), and a deletion
 * keeps the row as a tombstone without its data. src/sync/engine.test.ts runs the same scenarios
 * against this fake and against the real SQL on PGlite.
 */
import type { PushRow, RemoteRow, SyncRemote } from '../sync/engine';

interface StoredRow extends RemoteRow {
  user_id: string;
}

export class FakeSyncServer {
  private rows = new Map<string, StoredRow>();
  private last = 0;
  private offset = 0;
  offline = false;
  pushCalls = 0;

  /** Server time: follows the (possibly faked) clock, strictly increasing. */
  private stamp(): number {
    this.last = Math.max(Date.now() + this.offset, this.last + 1);
    return this.last;
  }

  /** Move server time forward, e.g. past the pull overlap. */
  advance(ms: number): void {
    this.offset += ms;
  }

  remoteFor(userId: string): SyncRemote {
    return {
      push: async (rows: PushRow[]) => {
        if (this.offline) throw new TypeError('Failed to fetch');
        this.pushCalls++;
        for (const row of rows) {
          const key = `${userId}\u0000${row.table_name}\u0000${row.record_id}`;
          const now = this.stamp();
          const edited = Math.min(Date.parse(row.edited_at), now);
          const existing = this.rows.get(key);
          if (existing && edited < Date.parse(existing.edited_at)) {
            existing.updated_at = new Date(now).toISOString();
            continue;
          }
          this.rows.set(key, {
            user_id: userId,
            table_name: row.table_name,
            record_id: row.record_id,
            data: row.deleted ? null : (JSON.parse(JSON.stringify(row.data)) as Record<string, unknown>),
            deleted: row.deleted,
            edited_at: new Date(edited).toISOString(),
            updated_at: new Date(now).toISOString(),
          });
        }
      },
      pull: async (since: string | null) => {
        if (this.offline) throw new TypeError('Failed to fetch');
        return [...this.rows.values()]
          .filter((r) => r.user_id === userId && (since === null || r.updated_at > since))
          .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
          .map(({ user_id: _owner, ...row }) => JSON.parse(JSON.stringify(row)) as RemoteRow);
      },
    };
  }

  /** A user's live (non-deleted) row, or undefined. */
  async get(userId: string, table: string, id: string): Promise<Record<string, unknown> | undefined> {
    const row = this.rows.get(`${userId}\u0000${table}\u0000${id}`);
    return row && !row.deleted ? (row.data ?? undefined) : undefined;
  }

  async tombstoned(userId: string, table: string, id: string): Promise<boolean> {
    return this.rows.get(`${userId}\u0000${table}\u0000${id}`)?.deleted === true;
  }

  async liveIds(userId: string, table: string): Promise<string[]> {
    return [...this.rows.values()]
      .filter((r) => r.user_id === userId && r.table_name === table && !r.deleted)
      .map((r) => r.record_id)
      .sort();
  }
}
