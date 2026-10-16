/**
 * Connectivity against the local Supabase stack: an unreachable server, the browser's offline mode, a
 * restart without a connection, and a sync interrupted after the server stored the change.
 * All records are synthetic.
 */
import { expect, test } from '@playwright/test';
import { addTransaction, createConfirmedUser, deleteUsers, expectSynced, live, newProfile, nudgeSync, outboxCount, serverRows, signIn, startFresh, uniqueEmail } from './support';

const PASSWORD = 'connectivity e2e 1';
const API = /127\.0\.0\.1:54321/;
const cleanup: string[] = [];
test.afterAll(async () => {
  await deleteUsers(cleanup);
});

const descriptions = async (userId: string) =>
  live(await serverRows(userId), 'transactions')
    .map((r) => String(r.data?.description))
    .sort();

test('changes made without a connection wait on the device and sync once it returns', async ({ browser }) => {
  const email = uniqueEmail('e2e-offline');
  const userId = await createConfirmedUser(email, PASSWORD);
  cleanup.push(userId);
  const { context, page } = await newProfile(browser);
  await signIn(page, email, PASSWORD);
  await startFresh(page);
  await expectSynced(page);

  // The server can't be reached while the app is open.
  await context.route(API, (route) => route.abort('internetdisconnected'));
  await addTransaction(page, 'Expense', '3.75', 'Offline coffee', 'Dining Out');
  await nudgeSync(page);
  await expect(page.getByRole('link', { name: 'Offline · 1 waiting' })).toBeVisible();

  // Restarting without the server: the stored session opens the app with its local records.
  await page.reload();
  await expect(page.getByText('Offline coffee').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Offline · 1 waiting' })).toBeVisible();

  // Even when the access token has expired and can't be refreshed for lack of a connection.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
    const session = JSON.parse(localStorage.getItem(key)!) as { expires_at: number };
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });
  await page.reload();
  await expect(page.getByText('Offline coffee').first()).toBeVisible();
  expect(await outboxCount(page)).toBe(1);
  expect(await descriptions(userId)).toEqual([]);

  // The connection returns: the session refreshes and the waiting change is sent once.
  await context.unroute(API);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectSynced(page);
  expect(await descriptions(userId)).toEqual(['Offline coffee']);

  // The browser's own offline mode behaves the same way.
  await context.setOffline(true);
  await addTransaction(page, 'Expense', '8.20', 'Browser offline lunch', 'Dining Out');
  await expect(page.getByRole('link', { name: 'Offline · 1 waiting' })).toBeVisible();
  await context.setOffline(false);
  await expectSynced(page);
  expect(await descriptions(userId)).toEqual(['Browser offline lunch', 'Offline coffee']);
  await context.close();
});

test('a sync interrupted after the server stored the change is retried without creating a duplicate', async ({ browser }) => {
  const email = uniqueEmail('e2e-interrupt');
  const userId = await createConfirmedUser(email, PASSWORD);
  cleanup.push(userId);
  const one = await newProfile(browser);
  await signIn(one.page, email, PASSWORD);
  await startFresh(one.page);
  await expectSynced(one.page);

  // The first push reaches the server, but the reply is lost on the way back.
  let interrupted = 0;
  await one.context.route(/\/rest\/v1\/records/, async (route) => {
    if (route.request().method() === 'POST' && interrupted === 0) {
      interrupted++;
      await route.fetch();
      await route.abort('connectionreset');
      return;
    }
    await route.continue();
  });
  await addTransaction(one.page, 'Expense', '12.00', 'Interrupted lunch', 'Dining Out');
  await expect.poll(() => interrupted).toBe(1);
  await expect.poll(() => descriptions(userId)).toEqual(['Interrupted lunch']);
  expect(await outboxCount(one.page)).toBe(1); // still queued: the app never heard back

  // Retried, and asked to sync again and again: still exactly one record.
  await nudgeSync(one.page);
  await expectSynced(one.page);
  for (let i = 0; i < 3; i++) await nudgeSync(one.page);
  await expectSynced(one.page);
  expect(await descriptions(userId)).toEqual(['Interrupted lunch']);

  const two = await newProfile(browser);
  await signIn(two.page, email, PASSWORD);
  await expectSynced(two.page);
  await two.page.goto('/transactions');
  await expect(two.page.getByRole('button', { name: /Interrupted lunch/ })).toHaveCount(1);
  await one.context.close();
  await two.context.close();
});
