/**
 * Bank refreshes racing with unsynced edits (src/sync/bankSyncScenarios.ts) against the real
 * migrations on PGlite. The same scenarios run against the local Supabase stack in
 * src/integration/engine.integration.ts.
 */
import { afterAll, vi } from 'vitest';
import { PgliteSyncServer } from '../test/pgliteSupabase';
import { defineBankSyncScenarios } from './bankSyncScenarios';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

let pglite: PgliteSyncServer | null = null;

defineBankSyncScenarios([
  [
    'real migrations on PGlite',
    async () => {
      pglite ??= await PgliteSyncServer.create();
      await pglite.reset();
      return pglite;
    },
  ],
]);

afterAll(async () => {
  await pglite?.pg.close();
});
