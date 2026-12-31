// @vitest-environment jsdom
/**
 * The app with accounts turned on, against a fake account backend and an in-memory server:
 * sign-up and sign-in, linking a device, first sync, offline start, and sign-out.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import { updateSettings } from '../data/settings';
import { ensureDefaults } from '../data/setup';
import { foreignRows } from '../hosted/testData';
import { bindToAccount, syncOnce } from '../sync/engine';
import { FakeAccount } from '../test/fakeAccount';
import { FakeSyncServer } from '../test/fakeSyncServer';
import { makeTx } from '../test/factories';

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
  db.close();
  await db.delete();
  await db.open();
  server = new FakeSyncServer();
  account = new FakeAccount(server);
});

afterEach(() => {
  document.body.innerHTML = '';
});

function renderApp() {
  const user = userEvent.setup();
  render(<App account={account} />);
  return user;
}

async function signIn(user: ReturnType<typeof userEvent.setup>, email: string, password: string) {
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

/** Another device that already put records into the account. */
async function seedAccount(email: string, password: string) {
  const owner = account.addUser(email, password);
  const { ClearSpendDB } = await import('../data/db');
  const other = new ClearSpendDB(`other-device-${Math.random()}`);
  await bindToAccount(other, owner);
  await syncOnce(other, server.remoteFor(owner.id), owner.id);
  await other.settings.update('settings', { onboarded: true });
  await other.transactions.add(makeTx({ id: 'from-phone', type: 'expense', amountMinor: 4200, date: '2026-10-02', description: 'Groceries from the phone' }));
  await syncOnce(other, server.remoteFor(owner.id), owner.id);
  other.close();
  return owner;
}

describe('with accounts turned on', () => {
  it('creates an account, confirms it, signs in and starts fresh', async () => {
    const user = renderApp();
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'sam@example.test');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(account.calls).not.toContain('signUp');

    await user.type(screen.getByLabelText('Password'), ' enough now');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText('sam@example.test')).toBeInTheDocument();

    account.confirm('sam@example.test');
    await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.getByLabelText('Email')).toHaveValue('sam@example.test');
    await user.type(screen.getByLabelText('Password'), 'short enough now');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: /track your money/i }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(/Synced to every device you sign in to, and not end-to-end encrypted/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start fresh' }));
    expect(await screen.findByText('Your dashboard fills in as you record transactions', undefined, { timeout: 4000 })).toBeInTheDocument();

    const sam = (await db.syncMeta.get('state'))!.ownerUserId!;
    await waitFor(async () => expect(await server.get(sam, 'settings', 'settings')).toMatchObject({ onboarded: true }), { timeout: 4000 });
    expect(await server.liveIds(sam, 'accounts')).toHaveLength(1);
    // The hosted tests start their accounts this way too, and must be able to empty them again.
    expect(foreignRows(await server.remoteFor(sam).pull(null))).toEqual([]);
  }, 20_000);

  it('offers Continue with Google only when the server has it turned on', async () => {
    const { unmount } = render(<App account={account} />);
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument();
    unmount();

    account.googleEnabled = true;
    const user = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    expect(account.calls).toContain('signInWithGoogle');
    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.click(screen.getByRole('button', { name: 'Forgot your password?' }));
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument();
  });

  it('explains a wrong password or an unconfirmed email without signing in', async () => {
    account.addUser('kai@example.test', 'correct horse battery');
    account.addUser('new@example.test', 'not confirmed yet', false);
    const user = renderApp();
    await signIn(user, 'kai@example.test', 'wrong password');
    expect(await screen.findByRole('alert')).toHaveTextContent('That email and password don’t match an account.');

    await user.clear(screen.getByLabelText('Email'));
    await user.clear(screen.getByLabelText('Password'));
    await signIn(user, 'new@example.test', 'not confirmed yet');
    const alert = await screen.findByText(/Confirm your email address first/);
    await user.click(within(alert.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Send the confirmation email again' }));
    expect(account.calls).toContain('resendConfirmation');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('loads the account’s records on a new device instead of the welcome screen', async () => {
    await seedAccount('lee@example.test', 'a long passphrase');
    const user = renderApp();
    await signIn(user, 'lee@example.test', 'a long passphrase');
    goTo('/transactions');
    expect(await screen.findByText('Groceries from the phone', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /track your money/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Synced' }).length).toBeGreaterThan(0);
  });

  it('opens straight into the app offline once the device is linked', async () => {
    const owner = await seedAccount('ola@example.test', 'a long passphrase');
    await bindToAccount(db, owner);
    await syncOnce(db, server.remoteFor(owner.id), owner.id);
    account.offline = true;
    server.offline = true;
    renderApp();
    goTo('/transactions');
    expect(await screen.findByText('Groceries from the phone', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect((await screen.findAllByRole('link', { name: 'Offline' })).length).toBeGreaterThan(0);
  });

  it('opens a linked device offline when the stored session can’t be refreshed for a long time', async () => {
    const owner = await seedAccount('slow@example.test', 'a long passphrase');
    await bindToAccount(db, owner);
    await syncOnce(db, server.remoteFor(owner.id), owner.id);
    account.restoreHangs = true;
    server.offline = true;
    renderApp();
    goTo('/transactions');
    expect(await screen.findByText('Groceries from the phone', undefined, { timeout: 8000 })).toBeInTheDocument();
    expect((await screen.findAllByRole('link', { name: 'Offline' })).length).toBeGreaterThan(0);
  }, 15_000);

  it('asks for a connection on a device that was never linked', async () => {
    account.offline = true;
    renderApp();
    expect(await screen.findByText(/You’re offline. Signing in needs a connection the first time on each device./)).toBeInTheDocument();
  });

  it('signs out from Settings and removes the records from this browser only', async () => {
    const owner = await seedAccount('ari@example.test', 'a long passphrase');
    const user = renderApp();
    await signIn(user, 'ari@example.test', 'a long passphrase');
    goTo('/settings');
    const section = (await screen.findByRole('heading', { name: 'Account and sync' }, { timeout: 4000 })).closest('section')!;
    expect(within(section).getByText('ari@example.test')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(await db.transactions.count()).toBe(0);
    expect((await db.syncMeta.get('state'))?.ownerUserId).toBeNull();
    expect(await server.get(owner.id, 'transactions', 'from-phone')).toBeDefined();
  });

  it('asks before uploading records made before sign-in; "Not now" keeps them and uploads nothing', async () => {
    const owner = account.addUser('dev@example.test', 'a long passphrase');
    await ensureDefaults();
    await updateSettings({ onboarded: true });
    await db.transactions.add(makeTx({ id: 'local-1', type: 'expense', amountMinor: 1800, date: '2026-10-04', description: 'Local lunch' }));
    await db.transactions.add(makeTx({ id: 'sample-1', type: 'expense', amountMinor: 900, date: '2026-10-04', description: 'Sample lunch', isDemo: true }));
    const user = renderApp();
    await signIn(user, 'dev@example.test', 'a long passphrase');

    expect(await screen.findByRole('heading', { name: 'Add this browser’s records to your account?' }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('1 transaction')).toBeInTheDocument();
    expect(screen.getByText(/1 sample record stay on this browser and are never uploaded/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Not now' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(await db.transactions.count()).toBe(2);
    expect((await db.syncMeta.get('state'))?.ownerUserId ?? null).toBeNull();
    expect(await server.liveIds(owner.id, 'transactions')).toEqual([]);
  });

  it('uploads records made before sign-in only after "Add them to my account", never sample ones', async () => {
    const owner = await seedAccount('kim@example.test', 'a long passphrase');
    await ensureDefaults();
    await updateSettings({ onboarded: true });
    await db.transactions.add(makeTx({ id: 'local-1', type: 'expense', amountMinor: 1800, date: '2026-10-04', description: 'Local lunch' }));
    await db.transactions.add(makeTx({ id: 'sample-1', type: 'expense', amountMinor: 900, date: '2026-10-04', description: 'Sample lunch', isDemo: true }));
    const user = renderApp();
    await signIn(user, 'kim@example.test', 'a long passphrase');
    await user.click(await screen.findByRole('button', { name: 'Add them to my account' }, { timeout: 4000 }));

    goTo('/transactions');
    expect(await screen.findByText('Groceries from the phone', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('Local lunch')).toBeInTheDocument();
    expect(await server.liveIds(owner.id, 'transactions')).toEqual(['from-phone', 'local-1']);
  }, 15_000);

  it('keeps unsynced changes when the session has ended, and resumes after signing in again', async () => {
    const owner = await seedAccount('max@example.test', 'a long passphrase');
    const user = renderApp();
    await signIn(user, 'max@example.test', 'a long passphrase');
    goTo('/settings');
    await screen.findByRole('heading', { name: 'Account and sync' }, { timeout: 4000 });

    // The session is revoked elsewhere: every request is now refused as signed out.
    account.sessionEnded = true;
    await db.transactions.add(makeTx({ id: 'made-while-expired', type: 'expense', amountMinor: 300, date: '2026-10-05' }));
    const section = screen.getByRole('heading', { name: 'Account and sync' }).closest('section')!;
    await user.click(within(section).getByRole('button', { name: 'Sync now' }));
    expect(await within(section).findByText(/Your session has ended/)).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Sign in again' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(await db.transactions.get('made-while-expired')).toBeDefined();
    expect(await db.syncOutbox.count()).toBe(1);

    account.sessionEnded = false;
    await signIn(user, 'max@example.test', 'a long passphrase');
    await waitFor(async () => expect(await server.get(owner.id, 'transactions', 'made-while-expired')).toBeDefined(), { timeout: 5000 });
  }, 20_000);
});
