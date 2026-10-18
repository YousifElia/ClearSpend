// @vitest-environment jsdom
/**
 * Settings → Bank connections with a fake account service and fake bank (src/test/fakeAccount.ts).
 * Plaid's own window can't load here, so only the Link opener is replaced; everything after it (the
 * server exchange, the sync that brings transactions to this device, the list) is the app's real code.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { BankError } from '../../auth/account';
import { db } from '../../data/db';
import { bindToAccount, syncOnce } from '../../sync/engine';
import { exclusive } from '../../sync/lock';
import { FakeAccount } from '../../test/fakeAccount';
import { FakeSyncServer } from '../../test/fakeSyncServer';

// Each test opens Settings, talks to the fake bank and syncs: give the whole test room for its own
// 5-second waits when the full suite runs in parallel.
vi.setConfig({ testTimeout: 15_000 });

const link = vi.hoisted(() => ({ result: 'public-sandbox-fake' as string | null, opened: [] as string[] }));
vi.mock('./plaidLink', () => ({
  openPlaidLink: async (token: string) => {
    link.opened.push(token);
    return link.result;
  },
  pendingOAuthReturn: () => null,
}));

function goTo(path: string) {
  act(() => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

let server: FakeSyncServer;
let account: FakeAccount;

beforeEach(async () => {
  goTo('/');
  server = new FakeSyncServer();
  account = new FakeAccount(server);
  link.result = 'public-sandbox-fake';
  link.opened = [];
  const user = account.addUser('bank@example.test', 'a long passphrase');
  // Through the app's own one-at-a-time lock, so sync work still finishing from the previous test
  // completes before the database is reset. Then: a signed-in, already-linked device.
  await exclusive(async () => {
    db.close();
    await db.delete();
    await db.open();
    await bindToAccount(db, user);
    await syncOnce(db, server.remoteFor(user.id), user.id);
    await db.settings.update('settings', { onboarded: true });
  });
  account.session = user;
});

afterEach(() => {
  document.body.innerHTML = '';
});

async function openBankSettings() {
  const user = userEvent.setup();
  render(<App account={account} />);
  goTo('/settings');
  const heading = await screen.findByRole('heading', { name: 'Bank connections' }, { timeout: 5000 });
  return { user, section: heading.closest('section')! };
}

describe('Settings → Bank connections', () => {
  it('explains when the server has no Plaid keys', async () => {
    account.fakeBank.configured = false;
    const { section } = await openBankSettings();
    expect(await within(section).findByText('Not set up on this server yet.')).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /Connect/ })).not.toBeInTheDocument();
  });

  it('connects a test bank, brings its transactions to this device, and lists the connection', async () => {
    const { user, section } = await openBankSettings();
    expect(await within(section).findByText('Test mode (Plaid Sandbox).')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Connect a bank' }));

    // Connecting, syncing and the confirmation take a few seconds when the whole suite runs in parallel.
    expect(await screen.findByText('Connected Synthetic Credit Union: 2 transactions brought in.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(link.opened).toEqual(['link-sandbox-fake']);
    expect(account.fakeBank.calls).toContain('exchange:public-sandbox-fake');
    const list = await within(section).findByRole('list', { name: 'Connected banks' });
    expect(within(list).getByText('Synthetic Credit Union')).toBeInTheDocument();
    await waitFor(async () => expect(await db.transactions.filter((t) => t.source === 'bank').count()).toBe(2));

    goTo('/transactions');
    expect(await screen.findByRole('button', { name: /Synthetic Grocer/ })).toBeInTheDocument();
  });

  it('keeps checking briefly while Plaid prepares a new connection’s transactions', async () => {
    account.fakeBank.refreshesUntilReady = 1;
    const { user, section } = await openBankSettings();
    await user.click(await within(section).findByRole('button', { name: 'Connect a bank' }));
    expect(await screen.findByText('Connected Synthetic Credit Union: 5 transactions brought in.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(account.fakeBank.calls).toContain('refresh:item-1');
  });

  it('does nothing when Plaid’s window is closed without connecting', async () => {
    link.result = null;
    const { user, section } = await openBankSettings();
    await user.click(await within(section).findByRole('button', { name: 'Connect a bank' }));
    await waitFor(() => expect(link.opened).toHaveLength(1));
    expect(account.fakeBank.calls.some((c) => c.startsWith('exchange'))).toBe(false);
    expect(within(section).queryByRole('list', { name: 'Connected banks' })).not.toBeInTheDocument();
  });

  it('refreshes, reconnects an expired sign-in, and disconnects after confirming', async () => {
    const now = new Date().toISOString();
    account.fakeBank.items = [
      { itemId: 'item-a', institutionName: 'Synthetic Bank A', status: 'ok', connectedAt: now, lastRefreshedAt: now },
      { itemId: 'item-b', institutionName: 'Synthetic Bank B', status: 'login_required', connectedAt: now, lastRefreshedAt: now },
    ];
    const { user, section } = await openBankSettings();
    const list = await within(section).findByRole('list', { name: 'Connected banks' });
    const rowA = within(list).getByText('Synthetic Bank A').closest('li')!;
    const rowB = within(list).getByText('Synthetic Bank B').closest('li')!;
    expect(within(rowB).getByText('Sign-in expired')).toBeInTheDocument();

    await user.click(within(rowA).getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Up to date.', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(account.fakeBank.calls).toContain('refresh:item-a');

    await user.click(within(rowB).getByRole('button', { name: 'Reconnect' }));
    // Other bank buttons are disabled until the reconnect finishes.
    expect(await screen.findByText('Synthetic Bank B is connected again.', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(account.fakeBank.calls).toEqual(expect.arrayContaining(['linkToken:item-b', 'refresh:item-b']));

    await user.click(within(rowA).getByRole('button', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect Synthetic Bank A?' });
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Synthetic Bank A is disconnected.', undefined, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(within(section).queryByText('Synthetic Bank A')).not.toBeInTheDocument());
  });

  it('shows the bank service’s message when connecting fails', async () => {
    account.fakeBank.failNext = new BankError('The bank is temporarily unavailable.', 'bank');
    const { user, section } = await openBankSettings();
    await user.click(await within(section).findByRole('button', { name: 'Connect a bank' }));
    expect(await screen.findByText('The bank is temporarily unavailable.')).toBeInTheDocument();
  });
});

describe('without an account', () => {
  it('explains that bank connections need accounts', async () => {
    render(<App />);
    goTo('/settings');
    expect(await screen.findByText('Needs a ClearSpend account.', undefined, { timeout: 5000 })).toBeInTheDocument();
  });
});
