/**
 * The whole bank-connection journey in Chrome: the local app, the real `plaid` Edge Function on the
 * local Supabase stack, and Plaid's Sandbox (made-up banks only). Reported as skipped without Sandbox
 * keys in supabase/functions/.env.
 *
 * Plaid Link is Plaid's own window, on Plaid's site, where people sign in to their bank. These tests
 * never sign in there:
 *  - The first test opens the real Link with a real Sandbox link token, then closes it.
 *  - The journeys stand in for the person finishing Link. The page's copy of Plaid's Link script is
 *    replaced by a stand-in that returns a public token for Plaid's test bank, created by this Node
 *    process through Plaid's Sandbox API (the token Link returns after signing in with a Sandbox
 *    user). From the exchange onwards, everything is the app's own path, driven through its UI.
 * To check the results, this process reads Plaid's own view of the bank with the stored token (read
 * from Vault with admin access, test-only) and the account's records on the server.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { bankTransactionId, classify, type PlaidAccount, type PlaidTransaction } from '../supabase/functions/_shared/plaidMapping';
import { computeMonthTotals } from '../src/domain/summary';
import type { Transaction } from '../src/domain/types';
import { connectionsOf, plaidApi, plaidKeys, plaidView, sandboxPublicToken, vaultSecretExists, vaultToken, type PlaidView } from './plaidSandbox';
import { createConfirmedUser, deleteUsers, expectSynced, live, newProfile, serverRows, signIn, startFresh, uniqueEmail } from './support';

test.skip(!plaidKeys, 'needs Plaid Sandbox keys in supabase/functions/.env');

const PASSWORD = 'plaid sandbox e2e 1';
const BANK = 'First Platypus Bank';
const LINK_SCRIPT = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
const cleanup: string[] = [];

test.afterAll(async () => {
  // Anything a failed test left connected: revoke it at Plaid, then delete the users (and with them
  // their connections and Vault secrets).
  for (const userId of cleanup) {
    for (const { itemId } of connectionsOf(userId)) await plaidApi('/item/remove', { access_token: vaultToken(itemId) }).catch(() => undefined);
  }
  await deleteUsers(cleanup);
});

const bankPanel = (page: Page) => page.locator('#bank');
const isPlaidCall = (response: { url(): string; request(): { method(): string; postData(): string | null } }, action: string) => {
  if (!response.url().endsWith('/functions/v1/plaid') || response.request().method() !== 'POST') return false;
  try {
    return (JSON.parse(response.request().postData() ?? '{}') as { action?: string }).action === action;
  } catch {
    return false;
  }
};

/** "$1,234.56", "−CA$12.00" → minor units. */
const minorOf = (text: string) => (/[−-]/.test(text) ? -1 : 1) * Number(text.replace(/[^\d]/g, ''));

/** Everything the plaid function sent this page, for the token-leak check. */
function recordPlaidResponses(page: Page): Array<Promise<string>> {
  const bodies: Array<Promise<string>> = [];
  page.on('response', (response) => {
    if (response.url().includes('/functions/v1/plaid')) bodies.push(response.text().catch(() => ''));
  });
  return bodies;
}

/** Stand in for Plaid Link: the person "finishes" it at once, and Link hands back `publicToken`. */
async function finishLinkWith(page: Page, publicToken: string): Promise<void> {
  const standIn = `window.Plaid = { create(config) {
    window.__plaidLinkToken = config.token;
    return { open() { setTimeout(() => config.onSuccess(${JSON.stringify(publicToken)}, {}), 50); }, destroy() {} };
  } };`;
  await page.route(LINK_SCRIPT, (route) => route.fulfill({ contentType: 'application/javascript', body: standIn }));
}

interface LocalBank {
  transactions: Transaction[];
  accounts: Array<{ id: string; name: string }>;
}

/** This device's copy of the bank records (dev server only: imports the app's own database module). */
async function localBank(page: Page): Promise<LocalBank> {
  return page.evaluate(async () => {
    const path = '/src/data/db.ts';
    type Table<T> = { toArray(): Promise<T[]> };
    const { db } = (await import(/* @vite-ignore */ path)) as { db: { transactions: Table<Transaction>; accounts: Table<{ id: string; name: string }> } };
    return {
      transactions: (await db.transactions.toArray()).filter((t) => t.id.startsWith('plaid-tx-')),
      accounts: (await db.accounts.toArray()).filter((a) => a.id.startsWith('plaid-acct-')),
    };
  });
}

/** Everything this profile keeps in the browser, as text, for the token-leak check. */
async function browserStorage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const path = '/src/data/db.ts';
    const { db } = (await import(/* @vite-ignore */ path)) as { db: { tables: Array<{ name: string; toArray(): Promise<unknown[]> }> } };
    const tables: Record<string, unknown[]> = {};
    for (const table of db.tables) tables[table.name] = await table.toArray();
    return JSON.stringify({ tables, local: { ...localStorage }, session: { ...sessionStorage } });
  });
}

const serverBank = async (userId: string) => {
  const rows = await serverRows(userId);
  return {
    rows: rows.filter((r) => r.record_id.startsWith('plaid-')),
    transactions: live(rows, 'transactions')
      .filter((r) => r.record_id.startsWith('plaid-tx-'))
      .map((r) => r.data as unknown as Transaction),
  };
};

/** How a stored record differs from Plaid's own data for the fields the bank owns, if at all. */
function bankFieldsDiffer(stored: Transaction, t: PlaidTransaction): string | null {
  const kind = classify(t);
  const expected = { type: kind.type, amountMinor: Math.round(Math.abs(t.amount) * 100), date: t.date };
  const actual = { type: stored.type, amountMinor: stored.amountMinor, date: stored.date };
  return JSON.stringify(expected) === JSON.stringify(actual) ? null : `${stored.id}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
}

/**
 * A transaction the person hasn't edited follows the bank's latest view, category included (Plaid
 * sometimes re-categorizes a transaction after first sending it).
 */
function expectFollowsBank(stored: Transaction, t: PlaidTransaction): void {
  const kind = classify(t);
  const detail = `${stored.id}: ${JSON.stringify({ stored, plaid: { amount: t.amount, category: t.personal_finance_category } })}`;
  expect({ categoryId: stored.categoryId, excluded: stored.excluded, description: stored.description, edited: stored.updatedAt !== stored.createdAt }, detail).toEqual({
    categoryId: kind.categoryId,
    excluded: kind.excluded,
    description: (t.merchant_name || t.name || 'Bank transaction').slice(0, 500),
    edited: false,
  });
}

/** Whether the account's bank records match Plaid's posted transactions (and, untouched, its categories). */
function matchesPlaid(stored: Transaction[], view: PlaidView): boolean {
  const posted = view.transactions.filter((t) => !t.pending);
  const byId = new Map(stored.map((t) => [t.id, t]));
  return (
    posted.length > 0 &&
    stored.length === posted.length &&
    posted.every((t) => {
      const record = byId.get(bankTransactionId(t.transaction_id));
      if (!record || bankFieldsDiffer(record, t)) return false;
      const untouched = record.updatedAt === record.createdAt;
      return !untouched || (record.categoryId === classify(t).categoryId && record.excluded === classify(t).excluded);
    })
  );
}

/** Choose Refresh on the connection, as the person would, and wait until it's done. */
async function refreshInApp(page: Page): Promise<void> {
  const button = bankPanel(page).getByRole('list', { name: 'Connected banks' }).getByRole('button', { name: 'Refresh' });
  await expect(button).toBeEnabled();
  const synced = page.waitForResponse((r) => isPlaidCall(r, 'sync'));
  await button.click();
  expect((await synced).status()).toBe(200);
  await expect(button).toBeEnabled({ timeout: 60_000 });
}

/**
 * Refresh in the app until it holds exactly the posted transactions Plaid has, with Plaid's amounts
 * and dates. Plaid sends recent transactions first and older history seconds later, and can report
 * the history complete a few seconds before the older transactions show up, so Plaid's view must
 * also stay the same for several checks in a row. (Sandbox data that never reports a complete
 * history is accepted once the view has been stable late in the wait.)
 */
async function catchUp(page: Page, userId: string, itemId: string): Promise<PlaidView> {
  let previous = '';
  let stable = 0;
  for (let attempt = 0; attempt < 30; attempt++) {
    const view = await plaidView(vaultToken(itemId));
    const signature = view.transactions
      .map((t) => `${t.transaction_id}:${t.pending}:${t.amount}:${t.date}:${t.personal_finance_category?.detailed}`)
      .sort()
      .join();
    stable = signature === previous ? stable + 1 : 0;
    previous = signature;
    if (matchesPlaid((await serverBank(userId)).transactions, view) && stable >= 3 && (view.status === 'HISTORICAL_UPDATE_COMPLETE' || attempt >= 12)) return view;
    await page.waitForTimeout(3000);
    await refreshInApp(page);
  }
  throw new Error('The app never caught up with the Sandbox bank');
}

/** What Settings → Accounts should show for a bank account: the bank's own balance. */
function expectedBalance(a: PlaidAccount): { label: string; minor: number } {
  const current = Math.round((a.balances.current ?? 0) * 100);
  if (a.type === 'credit') return current > 0 ? { label: 'Owed', minor: current } : current === 0 ? { label: 'Paid off', minor: 0 } : { label: 'Credit', minor: -current };
  return { label: 'Tracked balance', minor: a.type === 'loan' ? -current : current };
}

async function expectBalancesMatchBank(page: Page, view: PlaidView): Promise<void> {
  await page.goto('/settings#accounts');
  const panel = page.locator('#accounts');
  const accounts = view.accounts.filter((a) => a.balances.current !== null && a.balances.current !== undefined);
  expect(accounts.length).toBeGreaterThan(0);
  for (const a of accounts) {
    const name = `${[BANK, a.name].join(' ')}${a.mask ? ` ••${a.mask}` : ''}`.slice(0, 60);
    const row = panel.getByRole('listitem').filter({ hasText: name });
    await expect(row, name).toHaveCount(1);
    const { label, minor } = expectedBalance(a);
    await expect(row.getByText(label, { exact: true }), name).toBeVisible();
    const shown = await row.locator('p.num').innerText();
    expect(minorOf(shown), `${name} shows ${shown}`).toBe(minor);
  }
}

async function expectMonthSummary(page: Page, month: string, transactions: Transaction[]): Promise<void> {
  const totals = computeMonthTotals(transactions, month);
  expect(totals.spendingMinor, `spending in ${month}`).toBeGreaterThan(0);
  await page.goto(`/?month=${month}`);
  const summary = page.getByRole('region', { name: 'Month summary' });
  const spent = summary.getByText(/^Spent in /).locator('xpath=following-sibling::p[1]');
  await expect.poll(async () => minorOf(await spent.innerText())).toBe(totals.spendingMinor);
  const cashFlow = page.locator('dl', { has: page.locator('dt', { hasText: 'Net cash flow' }) });
  const value = (label: string) => cashFlow.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');
  expect(minorOf(await value('Income').innerText())).toBe(totals.incomeMinor);
  expect(minorOf(await value('Spending').innerText())).toBe(-totals.spendingMinor);
  expect(minorOf(await value('Net cash flow').innerText())).toBe(totals.netMinor);
}

async function signedInProfile(browser: Parameters<typeof newProfile>[0], label: string) {
  const email = uniqueEmail(label);
  const userId = await createConfirmedUser(email, PASSWORD);
  cleanup.push(userId);
  const profile = await newProfile(browser);
  return { ...profile, email, userId };
}

async function openBankPanel(page: Page): Promise<Locator> {
  await page.goto('/settings#bank');
  const panel = bankPanel(page);
  await expect(panel.getByText('Test mode (Plaid Sandbox).')).toBeVisible();
  return panel;
}

test('opens Plaid’s real Link window with a Sandbox link token, and closing it connects nothing', async ({ browser }) => {
  const { context, page, email, userId } = await signedInProfile(browser, 'e2e-plaid-link');
  await signIn(page, email, PASSWORD);
  await startFresh(page);
  const panel = await openBankPanel(page);

  const linkToken = page.waitForResponse((r) => isPlaidCall(r, 'link_token'));
  await panel.getByRole('button', { name: 'Connect a bank' }).click();
  expect(((await (await linkToken).json()) as { linkToken: string }).linkToken).toMatch(/^link-sandbox-/);

  // Plaid's own window, from Plaid's site, introducing the app by name.
  const frame = page.locator('iframe[id^="plaid-link-iframe"]');
  await expect(frame).toBeVisible({ timeout: 30_000 });
  expect(await frame.getAttribute('src')).toMatch(/^https:\/\/cdn\.plaid\.com\//);
  const link = page.frameLocator('iframe[id^="plaid-link-iframe"]');
  await expect(link.getByText(/ClearSpend/).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500); // let Link's opening animation finish, for the screenshot
  await page.screenshot({ path: 'test-results/e2e/plaid-link-open.png' });

  // Close it without signing in (Link asks "Are you sure?"): nothing is connected and the panel is
  // ready again.
  await link.getByRole('button', { name: /close|exit/i }).first().click();
  const confirmExit = link.getByText(/^yes, exit$/i);
  await confirmExit.waitFor({ timeout: 10_000 }).then(
    () => confirmExit.click(),
    () => undefined, // this version of Link closed without asking
  );
  await expect(frame).toBeHidden({ timeout: 15_000 });
  await expect(panel.getByRole('button', { name: 'Connect a bank' })).toBeEnabled();
  await expect(panel.getByRole('list', { name: 'Connected banks' })).toHaveCount(0);
  expect(connectionsOf(userId)).toEqual([]);
  await context.close();
});

for (const sandboxUser of ['user_good', 'user_transactions_dynamic']) {
  test(`connects, reviews, refreshes and disconnects a Sandbox bank (${sandboxUser})`, async ({ browser }) => {
    test.setTimeout(480_000);
    const { context, page, email, userId } = await signedInProfile(browser, 'e2e-plaid');
    const responses = recordPlaidResponses(page);
    await finishLinkWith(page, await sandboxPublicToken(sandboxUser));

    // 1. Sign in.
    await signIn(page, email, PASSWORD);
    await startFresh(page);

    // 2. Connect the Sandbox bank.
    const panel = await openBankPanel(page);
    await panel.getByRole('button', { name: 'Connect a bank' }).click();
    const connectedToast = page.getByText(new RegExp(`^Connected ${BANK}: (\\d+) transactions? brought in\\.$`));
    await expect(connectedToast).toBeVisible({ timeout: 90_000 });
    expect(Number(/: (\d+) /.exec(await connectedToast.innerText())?.[1])).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { __plaidLinkToken?: string }).__plaidLinkToken)).toMatch(/^link-sandbox-/);
    const connectedList = panel.getByRole('list', { name: 'Connected banks' });
    await expect(connectedList.getByText(BANK)).toBeVisible();
    await expect(connectedList.getByText(/^Last refreshed /)).toBeVisible();
    const connections = connectionsOf(userId);
    expect(connections).toHaveLength(1);
    const { itemId, secretId } = connections[0]!;
    const token = vaultToken(itemId);
    expect(token).toMatch(/^access-sandbox-/);

    let view = await catchUp(page, userId, itemId);
    const posted = () => view.transactions.filter((t) => !t.pending);

    // 3. Review: every posted transaction, once, on the server and on this device, classified by the
    //    app's rules; pending ones wait until they post.
    let server = await serverBank(userId);
    expect(server.transactions.map((t) => t.id).sort()).toEqual(posted().map((t) => bankTransactionId(t.transaction_id)).sort());
    for (const t of posted()) {
      const stored = server.transactions.find((s) => s.id === bankTransactionId(t.transaction_id))!;
      expect(bankFieldsDiffer(stored, t)).toBeNull();
      expectFollowsBank(stored, t);
    }
    await expect.poll(async () => (await localBank(page)).transactions.map((t) => t.id).sort(), { timeout: 30_000 }).toEqual(server.transactions.map((t) => t.id).sort());
    const pendingCount = view.transactions.filter((t) => t.pending).length;

    await page.goto('/transactions');
    const rows = page.getByRole('checkbox', { name: /^Select (?!all shown)/ });
    await expect(rows).toHaveCount(Math.min(100, server.transactions.length));
    await page.screenshot({ path: `test-results/e2e/plaid-${sandboxUser}-transactions.png` });
    // A bank expense to edit later. Sandbox merchants repeat, so it's found by its day and description
    // with the page's own filters: no other expense that day may match the search.
    const searchable = (t: Transaction) => `${t.description}
${t.notes}`.toLowerCase();
    const target = server.transactions.find(
      (t) =>
        t.type === 'expense' &&
        !t.excluded &&
        server.transactions.filter((o) => o.type === 'expense' && o.date === t.date && searchable(o).includes(t.description.toLowerCase())).length === 1,
    );
    expect(target, 'a bank expense that can be found on its own').toBeDefined();
    const targetLink = `/transactions?${new URLSearchParams({ q: target!.description, type: 'expense', from: target!.date, to: target!.date }).toString()}`;
    await page.goto(targetLink);
    await expect(rows).toHaveCount(1);

    // 4. Balances match the bank; the month summary matches the records.
    await expectBalancesMatchBank(page, view);
    const months = new Map<string, number>();
    for (const t of server.transactions) if (t.type === 'expense' && !t.excluded) months.set(t.date.slice(0, 7), (months.get(t.date.slice(0, 7)) ?? 0) + 1);
    const busiest = [...months].sort((x, y) => y[1] - x[1])[0]![0];
    await expectMonthSummary(page, busiest, server.transactions);
    await page.screenshot({ path: `test-results/e2e/plaid-${sandboxUser}-summary.png` });

    // 5. The person edits a bank transaction, then the bank changes things and the app refreshes.
    await page.goto(targetLink);
    await expect(rows).toHaveCount(1);
    await page.getByRole('main').getByRole('button').filter({ hasText: target!.description }).first().click();
    const editor = page.getByRole('dialog', { name: 'Edit transaction' });
    await expect(editor.getByLabel(/^Description/)).toHaveValue(target!.description);
    const edited = { description: `${target!.description} (my edit)`, categoryId: target!.categoryId === 'cat-health' ? 'cat-entertainment' : 'cat-health', notes: 'Checked by hand.' };
    await editor.getByLabel(/^Description/).fill(edited.description);
    await editor.getByLabel('Category').selectOption(edited.categoryId);
    await editor.getByLabel(/^Notes/).fill(edited.notes);
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(editor).toBeHidden();
    await expectSynced(page);
    const before = new Map((await serverBank(userId)).transactions.map((t) => [t.id, t]));
    expect(before.get(target!.id)).toMatchObject(edited);

    // Plaid's Sandbox simulates new bank activity: the dynamic user's pending transactions post and
    // the others are reported as modified. (For user_good it may report nothing new.)
    const signature = (v: PlaidView) =>
      v.transactions
        .map((t) => `${t.transaction_id}:${t.pending}`)
        .sort()
        .join();
    const beforeRefresh = signature(view);
    await plaidApi('/transactions/refresh', { access_token: token });
    let changed = false;
    for (let i = 0; i < 10 && !changed; i++) {
      await page.waitForTimeout(3000);
      changed = signature(await plaidView(token)) !== beforeRefresh;
    }
    test.info().annotations.push({ type: 'plaid-refresh', description: changed ? 'Plaid reported new or posted transactions' : 'Plaid reported no new transactions' });
    if (sandboxUser === 'user_transactions_dynamic') expect(changed, 'the dynamic Sandbox user posts its pending transactions').toBe(true);

    await openBankPanel(page);
    await refreshInApp(page);
    view = await catchUp(page, userId, itemId);

    // 6. Nothing duplicated, nothing the person changed overwritten, newly posted ones brought in.
    server = await serverBank(userId);
    const ids = server.transactions.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(posted().map((t) => bankTransactionId(t.transaction_id)).sort());
    if (sandboxUser === 'user_transactions_dynamic') {
      expect(pendingCount).toBeGreaterThan(0);
      expect(ids.length).toBeGreaterThan(before.size);
    }
    const after = new Map(server.transactions.map((t) => [t.id, t]));
    expect(after.get(target!.id)).toMatchObject(edited);
    for (const t of posted()) {
      const stored = after.get(bankTransactionId(t.transaction_id))!;
      expect(bankFieldsDiffer(stored, t)).toBeNull();
      if (before.has(stored.id)) expect(stored.createdAt, stored.id).toBe(before.get(stored.id)!.createdAt);
      if (stored.id !== target!.id) expectFollowsBank(stored, t);
    }
    await expect.poll(async () => (await localBank(page)).transactions.map((t) => t.id).sort(), { timeout: 30_000 }).toEqual([...ids].sort());
    const local = await localBank(page);
    expect(local.transactions.find((t) => t.id === target!.id)).toMatchObject(edited);
    await expectBalancesMatchBank(page, view);

    // 7. Disconnect.
    const recordsBefore = (await serverBank(userId)).rows.length;
    const bankPanelNow = await openBankPanel(page);
    await bankPanelNow.getByRole('list', { name: 'Connected banks' }).getByRole('button', { name: 'Disconnect' }).click();
    const confirm = page.getByRole('dialog', { name: `Disconnect ${BANK}?` });
    await confirm.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByText(`${BANK} is disconnected.`)).toBeVisible();

    // 8. The connection is gone everywhere; the records stay.
    await expect(bankPanelNow.getByRole('list', { name: 'Connected banks' })).toHaveCount(0);
    await page.reload();
    await expect(bankPanel(page).getByRole('button', { name: 'Connect a bank' })).toBeEnabled();
    await expect(bankPanel(page).getByRole('list', { name: 'Connected banks' })).toHaveCount(0);
    expect(connectionsOf(userId)).toEqual([]);
    expect(vaultSecretExists(secretId)).toBe(false);
    await expect(plaidApi('/item/get', { access_token: token })).rejects.toMatchObject({ code: 'ITEM_NOT_FOUND' });
    expect((await serverBank(userId)).rows.length).toBe(recordsBefore);
    expect((await localBank(page)).transactions.length).toBe(ids.length);
    await bankPanel(page).screenshot({ path: `test-results/e2e/plaid-${sandboxUser}-disconnected.png` });

    // The browser never received the access token or the Plaid secret.
    const seen = [...(await Promise.all(responses)), await browserStorage(page)].join('\n');
    expect(seen.includes('access-sandbox-'), 'an access token reached the browser').toBe(false);
    expect(seen.includes(plaidKeys!.secret), 'the Plaid secret reached the browser').toBe(false);
    expect(responses.length).toBeGreaterThan(3);
    await context.close();
  });
}
