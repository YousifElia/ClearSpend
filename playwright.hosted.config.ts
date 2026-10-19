/**
 * Browser tests against the DEPLOYED site and the HOSTED Supabase project, in your installed Chrome.
 * Run from your own terminal: npx playwright test --config playwright.hosted.config.ts
 * Settings (HOSTED_APP_URL, the project and two dedicated test accounts) come from
 * .env.hosted-tests.local; see src/hosted/hostedStack.ts. Nothing here starts a local server.
 */
import { defineConfig } from '@playwright/test';
import { loadEnv } from 'vite';

Object.assign(process.env, loadEnv('hosted-tests', process.cwd(), 'HOSTED_'));

export default defineConfig({
  testDir: 'e2e-hosted',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/e2e-hosted',
  use: {
    channel: 'chrome',
    headless: true,
    baseURL: process.env.HOSTED_APP_URL,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
