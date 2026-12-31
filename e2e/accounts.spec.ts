/**
 * Accounts in the browser against the local Supabase stack: signing up by email, switching accounts,
 * sample data, upload consent, wrong passwords, password reset by email, and an expired session. All
 * records are synthetic.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  addTransaction,
  createConfirmedUser,
  deleteUsers,
  emailLink,
  expectSynced,
  live,
  localTransactions,
  newProfile,
  outboxCount,
  revokeSessions,
  serverRows,
  signIn,
  startFresh,
  uniqueEmail,
  userIdOf,
} from './support';

const PASSWORD = 'accounts e2e 1';
const cleanup: string[] = [];
test.afterAll(async () => {
  await deleteUsers(cleanup);
});

const descriptions = async (userId: string) =>
  live(await serverRows(userId), 'transactions')
    .map((r) => String(r.data?.description))
    .sort();

async function signOut(page: Page) {
  await page.goto('/settings');
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Account and sync' }) });
  await section.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

test('switching accounts never shows the previous account’s records, and sample data never uploads', async ({ browser }) => {
  const emailA = uniqueEmail('e2e-switch-a');
  const emailB = uniqueEmail('e2e-switch-b');
  const a = await createConfirmedUser(emailA, PASSWORD);
  const b = await createConfirmedUser(emailB, PASSWORD);
  cleanup.push(a, b);
  const { context, page } = await newProfile(browser);

  await signIn(page, emailA, PASSWORD);
  await startFresh(page);
  await addTransaction(page, 'Expense', '27.00', 'A private expense', 'Groceries');
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await expect(page.getByText('You’re exploring sample data.')).toBeVisible();
  await expectSynced(page);
  const rowsA = await serverRows(a);
  expect(await descriptions(a)).toEqual(['A private expense']);
  expect(rowsA.filter((r) => r.data?.isDemo === true)).toEqual([]);
  expect((await localTransactions(page)).length).toBeGreaterThan(10); // sample records are here, locally

  await signOut(page);
  expect(await localTransactions(page)).toEqual([]);

  await signIn(page, emailB, PASSWORD);
  await startFresh(page);
  await page.goto('/transactions');
  await expect(page.getByText('A private expense')).toBeHidden();
  expect(await localTransactions(page)).toEqual([]);
  expect(await descriptions(b)).toEqual([]);
  await context.close();
});

test('records made before signing in are uploaded only after the person agrees', async ({ browser }) => {
  const email = uniqueEmail('e2e-consent');
  const userId = await createConfirmedUser(email, PASSWORD);
  cleanup.push(userId);
  const { context, page } = await newProfile(browser);

  // This browser already holds a record made without an account (seeded through the app's own data layer).
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    await (await load('/src/data/setup.ts')).ensureDefaults();
    await (await load('/src/data/settings.ts')).updateSettings({ onboarded: true });
    await (await load('/src/data/transactions.ts')).createTransaction({
      type: 'expense',
      amountMinor: 1880,
      date: '2026-10-10',
      description: 'Local-only lunch',
      categoryId: 'cat-dining',
      accountId: null,
      toAccountId: null,
      notes: '',
      excluded: false,
    });
  });

  await signIn(page, email, PASSWORD);
  await expect(page.getByRole('heading', { name: 'Add this browser’s records to your account?' })).toBeVisible();
  await expect(page.getByText('1 transaction', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await localTransactions(page)).toEqual(['Local-only lunch']);
  expect(await serverRows(userId)).toEqual([]);

  await signIn(page, email, PASSWORD);
  await page.getByRole('button', { name: 'Add them to my account' }).click();
  // Wait for the app to open: reloading before the choice is saved just asks again (nothing uploaded).
  await expect(page.getByRole('heading', { name: 'Add this browser’s records to your account?' })).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Main' }).first()).toBeVisible();
  await page.goto('/transactions');
  await expect(page.getByRole('button', { name: /Local-only lunch/ })).toBeVisible();
  await expectSynced(page);
  expect(await descriptions(userId)).toEqual(['Local-only lunch']);
  await context.close();
});

test('signing up: the emailed link opens the app signed in, on any device, and works only once', async ({ browser }) => {
  const email = uniqueEmail('e2e-signup');
  const laptop = await newProfile(browser);
  await laptop.page.goto('/');
  await laptop.page.getByRole('button', { name: 'Create an account' }).click();
  await laptop.page.getByLabel('Email').fill(email);
  await laptop.page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await laptop.page.getByRole('button', { name: 'Create account' }).click();
  await expect(laptop.page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const link = await emailLink(email, /confirm/i);
  cleanup.push(await userIdOf(email));
  expect(link).toMatch(/^http:\/\/localhost:5175\/#token_hash=/); // the app itself, not the server's address

  // Opened on the phone, where the email arrived.
  const phone = await newProfile(browser);
  await phone.page.goto(link);
  await expect(phone.page.getByRole('heading', { name: 'How would you like to start?' })).toBeVisible();
  expect(phone.page.url()).toBe('http://localhost:5175/'); // the one-time code is gone from the address

  // Opened again on the laptop, in the tab that already shows ClearSpend: used up, so sign in instead.
  await laptop.page.goto(link);
  await expect(laptop.page.getByText('That email link has expired or was already used. If you’ve confirmed your address, sign in below.')).toBeVisible();
  await signIn(laptop.page, email, PASSWORD);
  await expect(laptop.page.getByRole('heading', { name: 'How would you like to start?' })).toBeVisible();
  await laptop.context.close();
  await phone.context.close();
});

test('wrong password, password reset by email, and an expired session that keeps unsynced changes', async ({ browser }) => {
  const email = uniqueEmail('e2e-reset');
  const userId = await createConfirmedUser(email, 'original password 1');
  cleanup.push(userId);
  const { context, page } = await newProfile(browser);

  await signIn(page, email, 'not the password');
  await expect(page.getByRole('alert')).toHaveText('That email and password don’t match an account.');

  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await emailLink(email, /reset/i));
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('replacement password 2');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await startFresh(page);
  await addTransaction(page, 'Expense', '5.00', 'Before expiry', 'Groceries');
  await expectSynced(page);

  // Signed out everywhere from another device, and this device's access token has run out.
  await revokeSessions(email, 'replacement password 2');
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
    const session = JSON.parse(localStorage.getItem(key)!) as { expires_at: number };
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });
  await addTransaction(page, 'Expense', '6.00', 'Made after expiry', 'Groceries');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await localTransactions(page)).toEqual(['Before expiry', 'Made after expiry']);
  expect(await outboxCount(page)).toBe(1);
  expect(await descriptions(userId)).toEqual(['Before expiry']);

  // Signing back in to the same account resumes and sends the waiting change.
  await signIn(page, email, 'replacement password 2');
  await expectSynced(page);
  expect(await descriptions(userId)).toEqual(['Before expiry', 'Made after expiry']);
  await context.close();
});
