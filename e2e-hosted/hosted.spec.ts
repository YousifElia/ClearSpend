/**
 * The deployed site in Chrome, against the HOSTED project, with separate browser profiles and the two
 * dedicated test accounts (`npx playwright test --config playwright.hosted.config.ts`, from your own
 * terminal). Reported as skipped until .env.hosted-tests.local has HOSTED_APP_URL and the accounts.
 * Transactions made here start with "E2E " so the account clean-up can tell them from real records.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { addTransaction, newProfile, nudgeSync, signIn } from '../e2e/support';
import { emptyTestAccount, hostedTestEnv, serverDescriptions } from './hostedApi';

const env = hostedTestEnv();
const run = `E2E ${Date.now().toString(36)}`;

test.skip(!env, 'needs HOSTED_APP_URL, the hosted project and the two test accounts in .env.hosted-tests.local');

test.beforeAll(async () => {
  await emptyTestAccount('a');
  await emptyTestAccount('b');
});

test.afterAll(async () => {
  if (!env) return;
  await emptyTestAccount('a');
  await emptyTestAccount('b');
});

/** After signing in: a brand-new account offers a start; an existing one opens the app. */
async function openApp(page: Page): Promise<void> {
  const welcome = page.getByRole('heading', { name: 'How would you like to start?' });
  const nav = page.getByRole('navigation', { name: 'Main' }).first();
  await expect(welcome.or(nav)).toBeVisible({ timeout: 30_000 });
  if (await welcome.isVisible()) await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(nav).toBeVisible();
}

async function signOut(page: Page): Promise<void> {
  await page.goto('/settings');
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Account and sync' }) });
  await section.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

async function editTransaction(page: Page, description: string): Promise<Locator> {
  await page.goto('/transactions');
  await page.getByRole('main').getByRole('button').filter({ hasText: description }).first().click();
  return page.getByRole('dialog', { name: 'Edit transaction' });
}

test('two browser profiles of one account share records, and edits and deletions follow', async ({ browser }) => {
  const { users } = env!;
  const one = await newProfile(browser);
  const two = await newProfile(browser);
  await signIn(one.page, users.a.email, users.a.password);
  await openApp(one.page);
  await addTransaction(one.page, 'Expense', '4.50', `${run} coffee`, 'Dining Out');
  await expect.poll(() => serverDescriptions('a'), { timeout: 30_000 }).toContain(`${run} coffee`);

  await signIn(two.page, users.a.email, users.a.password);
  await openApp(two.page);
  await two.page.goto('/transactions');
  await expect(two.page.getByText(`${run} coffee`).first()).toBeVisible({ timeout: 30_000 });

  const editor = await editTransaction(two.page, `${run} coffee`);
  await editor.getByLabel(/^Description/).fill(`${run} coffee beans`);
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => serverDescriptions('a'), { timeout: 30_000 }).toContain(`${run} coffee beans`);
  await one.page.goto('/transactions');
  await nudgeSync(one.page);
  await expect(one.page.getByText(`${run} coffee beans`).first()).toBeVisible({ timeout: 30_000 });

  const deleting = await editTransaction(one.page, `${run} coffee beans`);
  await deleting.getByRole('button', { name: 'Delete' }).click();
  await one.page.getByRole('dialog', { name: 'Delete this transaction?' }).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => serverDescriptions('a'), { timeout: 30_000 }).not.toContain(`${run} coffee beans`);
  await two.page.goto('/transactions');
  await nudgeSync(two.page);
  await expect(two.page.getByText(`${run} coffee beans`)).toHaveCount(0, { timeout: 30_000 });
  await one.context.close();
  await two.context.close();
});

test('switching accounts on one browser never shows the previous account’s records', async ({ browser }) => {
  const { users } = env!;
  const { context, page } = await newProfile(browser);
  await signIn(page, users.a.email, users.a.password);
  await openApp(page);
  await addTransaction(page, 'Expense', '27.00', `${run} private to A`, 'Groceries');
  await expect.poll(() => serverDescriptions('a'), { timeout: 30_000 }).toContain(`${run} private to A`);
  await signOut(page);

  await signIn(page, users.b.email, users.b.password);
  await openApp(page);
  await page.goto('/transactions');
  await expect(page.getByText(`${run} private to A`)).toHaveCount(0);
  expect(await serverDescriptions('b')).toEqual([]);
  await context.close();
});

test('changes made offline wait on the device and sync when the connection returns', async ({ browser }) => {
  const { users } = env!;
  const { context, page } = await newProfile(browser);
  await signIn(page, users.a.email, users.a.password);
  await openApp(page);
  await context.setOffline(true);
  await addTransaction(page, 'Expense', '8.20', `${run} offline lunch`, 'Dining Out');
  await nudgeSync(page);
  await expect(page.getByRole('link', { name: /Offline · 1 waiting/ })).toBeVisible({ timeout: 30_000 });
  expect(await serverDescriptions('a')).not.toContain(`${run} offline lunch`);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => serverDescriptions('a'), { timeout: 30_000 }).toContain(`${run} offline lunch`);
  await context.close();
});

test('the site’s security rules block nothing the app needs, and Plaid’s window opens', async ({ browser }) => {
  const { users } = env!;
  const { context, page } = await newProfile(browser);
  // Anything the rules block in ClearSpend's own page (Plaid's window has rules of its own).
  await context.addInitScript(() => {
    const blocked: string[] = [];
    Object.assign(window, { blockedByPolicy: blocked });
    document.addEventListener('securitypolicyviolation', (event) => blocked.push(`${event.effectiveDirective}: ${event.blockedURI}`));
  });
  const blocked = () => page.evaluate(() => (window as unknown as { blockedByPolicy: string[] }).blockedByPolicy);
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(page, users.a.email, users.a.password);
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true); // the page's one inline script ran
  expect(await blocked()).toEqual([]);

  await page.goto('/settings#bank');
  const panel = page.locator('#bank');
  await panel.getByRole('button', { name: 'Connect a bank' }).click();
  const plaid = 'iframe[id^="plaid-link-iframe"]';
  await expect(page.locator(plaid)).toBeVisible({ timeout: 30_000 });
  await expect(page.frameLocator(plaid).getByText(/ClearSpend/).first()).toBeVisible({ timeout: 30_000 });
  expect(await blocked()).toEqual([]);
  await context.close(); // without connecting anything
});

test('installs as an app: manifest, icons and an offline-ready service worker at the hosted address', async ({ page, request }) => {
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as { name: string; display: string; start_url: string; icons: Array<{ src: string; purpose?: string }> };
  expect(manifest).toMatchObject({ name: 'ClearSpend', display: 'standalone', start_url: '/' });
  expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  for (const icon of manifest.icons) expect((await request.get(icon.src)).headers()['content-type'], icon.src).toMatch(/^image\/png/);
  expect((await request.get('/apple-touch-icon.png')).status()).toBe(200);
  const home = await request.get('/');
  expect(home.headers()['strict-transport-security']).toBeTruthy();
  expect(home.headers()['x-frame-options']).toBe('DENY');
  expect(home.headers()['content-security-policy']).toMatch(/script-src 'self' 'sha256-[^']+' https:\/\/cdn\.plaid\.com;/);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The first visit installs it; it takes charge of the page from the next load.
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null).catch(() => false), { timeout: 20_000 }).toBe(true);
});
