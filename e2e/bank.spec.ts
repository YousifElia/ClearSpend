/**
 * Settings → Bank connections in the browser, against the real `plaid` Edge Function on the local
 * Supabase stack. Without Plaid keys the panel must say it isn't set up; with Sandbox keys it offers
 * test banks. (Connecting goes through Plaid's own window, tested by hand; see the README.)
 */
import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { createConfirmedUser, deleteUsers, newProfile, signIn, startFresh, uniqueEmail } from './support';

const PASSWORD = 'bank panel e2e 1';
const cleanup: string[] = [];
test.afterAll(async () => {
  await deleteUsers(cleanup);
});

const plaidConfigured = () => existsSync('supabase/functions/.env') && /^PLAID_SECRET=\S+/m.test(readFileSync('supabase/functions/.env', 'utf8'));

test('shows what the server’s bank connection function reports', async ({ browser }) => {
  const email = uniqueEmail('e2e-bank');
  cleanup.push(await createConfirmedUser(email, PASSWORD));
  const { context, page } = await newProfile(browser);
  await signIn(page, email, PASSWORD);
  await startFresh(page);
  await page.goto('/settings#bank');
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Bank connections' }) });
  if (plaidConfigured()) {
    await expect(section.getByText('Test mode (Plaid Sandbox).')).toBeVisible();
    await expect(section.getByRole('button', { name: 'Connect a bank' })).toBeEnabled();
  } else {
    await expect(section.getByText('Not set up on this server yet.')).toBeVisible();
    await expect(section.getByRole('button', { name: /Connect/ })).toHaveCount(0);
  }
  await section.screenshot({ path: 'test-results/e2e/bank-panel.png' });
  await context.close();
});
