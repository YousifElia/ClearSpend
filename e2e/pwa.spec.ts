/**
 * The installable app (production build, accounts off): Chrome accepts it as installable, it has
 * the icons iPhones use for "Add to Home Screen", and once loaded it opens without a connection.
 */
import { chromium, expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('is installable, with the manifest and icons phones use', async ({ request, baseURL }) => {
  // A normal browser profile: Chrome never offers to install from incognito windows, which is what
  // Playwright's default contexts are.
  const profile = mkdtempSync(join(tmpdir(), 'clearspend-pwa-'));
  const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(baseURL!);
    await expect(page.getByRole('heading', { name: /track your money/i })).toBeVisible();
    const cdp = await context.newCDPSession(page);
    await expect
      .poll(async () => ((await cdp.send('Page.getInstallabilityErrors')) as { installabilityErrors: Array<{ errorId: string }> }).installabilityErrors.map((e) => e.errorId))
      .toEqual([]);
    expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toBe('/apple-touch-icon.png');
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }

  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as { name: string; display: string; icons: Array<{ src: string; purpose?: string }> };
  expect(manifest).toMatchObject({ name: 'ClearSpend', display: 'standalone' });
  expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  for (const icon of manifest.icons) expect((await request.get(icon.src)).headers()['content-type']).toBe('image/png');
  expect((await request.get('/apple-touch-icon.png')).status()).toBe(200);
});

test('opens without a connection once it has been loaded, keeping its records', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(page.getByText('Your dashboard fills in as you record transactions')).toBeVisible();
  // Wait until the service worker controls the page and has cached the app.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

  await page.getByRole('button', { name: 'Add transaction' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add transaction' });
  await dialog.getByLabel('Amount').fill('4.50');
  await dialog.getByLabel(/Description/).fill('Offline-ready coffee');
  await dialog.getByLabel('Category').selectOption({ label: 'Dining Out' });
  await dialog.getByRole('button', { name: 'Add transaction' }).click();
  await expect(dialog).toBeHidden();

  // No connection at all: a cold start and a deep link both load from the installed app.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Offline-ready coffee').first()).toBeVisible();
  await page.goto('/transactions');
  await expect(page.getByRole('button', { name: /Offline-ready coffee/ })).toBeVisible();
  await page.goto('/budgets');
  await expect(page.getByRole('heading', { name: 'Budgets', level: 1 })).toBeVisible();
  await context.close();
});
