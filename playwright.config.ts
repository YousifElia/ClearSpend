/**
 * Browser tests in your installed Chrome.
 *
 *   local-supabase  The whole app against the LOCAL Supabase stack (dev server, port 5175).
 *                   Needs: npm run supabase:start && npm run supabase:env
 *   pwa             The installable app: a production build without accounts (port 4174), checked
 *                   for installability and for opening offline. Needs nothing else running.
 *
 *   npm run test:e2e:local                 both
 *   npx playwright test --project=pwa      just the installable-app checks
 *
 * Each test uses separate browser contexts as separate "profiles" (their own IndexedDB and
 * session). Nothing here touches a hosted project.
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
    channel: 'chrome',
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'local-supabase', testIgnore: /pwa\.spec\.ts/, use: { baseURL: 'http://localhost:5175' } },
    { name: 'pwa', testMatch: /pwa\.spec\.ts/, use: { baseURL: 'http://localhost:4174' } },
  ],
  webServer: [
    {
      command: 'npm run dev:local-supabase',
      url: 'http://localhost:5175',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      // A production build with accounts turned off, whatever .env.local says.
      command: 'npx vite build --outDir dist-pwa-test && npx vite preview --outDir dist-pwa-test --port 4174 --strictPort',
      url: 'http://localhost:4174',
      reuseExistingServer: false,
      timeout: 180_000,
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '' },
    },
  ],
});
