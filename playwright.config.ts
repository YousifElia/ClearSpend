/**
 * Browser tests of the whole app against the LOCAL Supabase stack, in your installed Chrome.
 *
 *   npm run supabase:start && npm run supabase:env
 *   npm run test:e2e:local
 *
 * Each test uses separate browser contexts as separate "profiles" (their own IndexedDB and
 * session), signed in with disposable accounts. Nothing here touches a hosted project.
 */
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/e2e',
  use: {
    baseURL: 'http://localhost:5175',
    channel: 'chrome',
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev:local-supabase',
    url: 'http://localhost:5175',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
