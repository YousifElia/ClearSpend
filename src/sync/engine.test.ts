/**
 * The sync engine scenarios (src/sync/engineScenarios.ts) against two backends: the in-memory fake
 * server, and the real migration (table, trigger, row level security, pull function) on PGlite.
 * The same scenarios run against the local Supabase stack in src/integration/engine.integration.ts.
 */
import { afterAll, vi } from 'vitest';
import { FakeSyncServer } from '../test/fakeSyncServer';
import { PgliteSyncServer } from '../test/pgliteSupabase';
import { defineEngineScenarios } from './engineScenarios';

// Creating the PGlite database (first PGlite test) can take a while on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

let pglite: PgliteSyncServer | null = null;
let pgliteWithoutGrants: PgliteSyncServer | null = null;

defineEngineScenarios([
  ['in-memory fake server', async () => new FakeSyncServer()],
  [
    'real migration on PGlite',
    async () => {
      pglite ??= await PgliteSyncServer.create();
      await pglite.reset();
      return pglite;
    },
  ],
  [
    'real migration on PGlite, without automatic grants (the hosted default)',
    async () => {
      pgliteWithoutGrants ??= await PgliteSyncServer.create({ automaticGrants: false });
      await pgliteWithoutGrants.reset();
      return pgliteWithoutGrants;
    },
  ],
]);

afterAll(async () => {
  await pglite?.pg.close();
  await pgliteWithoutGrants?.pg.close();
});
