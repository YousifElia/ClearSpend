/**
 * Integration tests against the LOCAL Supabase stack (Docker). Not part of `npm test`: start the
 * stack first (`npm run supabase:start`), then run `npm run test:integration:local`.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/integration/**/*.integration.ts'],
    setupFiles: ['src/test/setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // The suites share one local stack and its mailbox.
    fileParallelism: false,
  },
});
