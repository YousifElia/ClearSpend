/**
 * Helpers for the browser tests. Server-side checks go through ./localApi from this Node process;
 * the app in the browser only has the publishable key.
 */
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

export { createConfirmedUser, deleteUsers, emailLink, revokeSessions, serverRows, uniqueEmail, userIdOf, type StoredRow } from './localApi';
import type { StoredRow } from './localApi';

export interface Profile {
  context: BrowserContext;
  page: Page;
}

/** A separate browser profile: its own storage, session and IndexedDB. */
export async function newProfile(browser: Browser): Promise<Profile> {
  const context = await browser.newContext();
  const page = await context.newPage();
  return { context, page };
}

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  if (!(await page.getByRole('heading', { name: 'Sign in' }).isVisible().catch(() => false))) await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** On a new account's welcome screen, start fresh; the app opens on whatever page was last shown. */
export async function startFresh(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'How would you like to start?' })).toBeVisible();
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(page.getByRole('heading', { name: 'How would you like to start?' })).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Main' }).first()).toBeVisible();
}

/** Changes waiting in this profile's outbox (dev server only: imports the app's own database module). */
export async function outboxCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const path = '/src/data/db.ts';
    const { db } = (await import(/* @vite-ignore */ path)) as { db: { syncOutbox: { count(): Promise<number> } } };
    return db.syncOutbox.count();
  });
}

/**
 * Everything changed on this profile has reached the account. The outbox entry is written in the same
 * database transaction as the change, so an empty outbox means the change was pushed; the indicator
 * alone could still be showing "Synced" from before the change was queued.
 */
export async function expectSynced(page: Page): Promise<void> {
  await expect.poll(() => outboxCount(page), { timeout: 20_000 }).toBe(0);
  await expect(page.getByRole('link', { name: 'Synced', exact: true })).toBeVisible();
}

/** Ask the app to sync now, the way returning to the window does. */
export async function nudgeSync(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

export async function addTransaction(page: Page, type: 'Expense' | 'Refund', amount: string, description: string, category: string): Promise<void> {
  await page.getByRole('button', { name: 'Add transaction' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add transaction' });
  await dialog.getByRole('radio', { name: type }).click();
  await dialog.getByLabel('Amount').fill(amount);
  await dialog.getByLabel(/Description/).fill(description);
  await dialog.getByLabel('Category').selectOption({ label: category });
  await dialog.getByRole('button', { name: 'Add transaction' }).click();
  await expect(dialog).toBeHidden();
}

export const live = (rows: StoredRow[], table: string) => rows.filter((r) => r.table_name === table && !r.deleted);

/** Read this profile's local copy (dev server only: imports the app's own database module). */
export async function localTransactions(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const path = '/src/data/db.ts';
    const { db } = (await import(/* @vite-ignore */ path)) as { db: { transactions: { toArray(): Promise<Array<{ description: string }>> } } };
    return (await db.transactions.toArray()).map((t) => t.description).sort();
  });
}
