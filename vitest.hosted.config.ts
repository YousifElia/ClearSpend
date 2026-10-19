/**
 * Tests against the HOSTED Supabase project (`npm run test:hosted`). Not part of `npm test`, and run
 * from your own terminal: they sign in with two dedicated test accounts whose details you keep in
 * .env.hosted-tests.local (git-ignored). See src/hosted/hostedStack.ts for the settings.
 */
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/hosted/**/*.hosted.ts'],
    setupFiles: ['src/test/setup.ts'],
    env: loadEnv('hosted-tests', process.cwd(), 'HOSTED_'),
    testTimeout: 180_000,
    hookTimeout: 120_000,
    // One hosted project and two shared test accounts: one file at a time.
    fileParallelism: false,
  },
});
