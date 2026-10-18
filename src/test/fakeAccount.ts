/** An account backend for UI tests: users, email confirmation and sessions, syncing through FakeSyncServer. */
import { AccountError, BankError, type AccountEvent, type AccountService, type AccountUser, type BankConnection, type BankService, type BankStatus, type RestoredSession } from '../auth/account';
import { makeTx } from './factories';
import { SyncError } from '../sync/remote';
import type { FakeSyncServer } from './fakeSyncServer';

interface FakeUser extends AccountUser {
  password: string;
  confirmed: boolean;
}

/**
 * Bank connections for UI tests. Connecting puts synthetic bank transactions on the fake server under
 * the signed-in user, so the app receives them through its normal sync, as with the real `plaid` function.
 */
export class FakeBank implements BankService {
  configured = true;
  environment: BankStatus['environment'] = 'sandbox';
  items: BankConnection[] = [];
  calls: string[] = [];
  /** The next call fails with this error. */
  failNext: BankError | null = null;
  /** How many refreshes Plaid needs before a new connection's transactions are ready (like the Sandbox). */
  refreshesUntilReady = 0;

  constructor(private readonly account: FakeAccount) {}

  private check(): void {
    const failure = this.failNext;
    this.failNext = null;
    if (failure) throw failure;
    if (!this.configured) throw new BankError('Bank connections aren’t set up on this ClearSpend server yet.', 'not-configured');
  }

  async status(): Promise<BankStatus> {
    this.calls.push('status');
    return { configured: this.configured, environment: this.environment, items: this.items.map((i) => ({ ...i })) };
  }

  async linkToken(itemId?: string) {
    this.check();
    this.calls.push(`linkToken:${itemId ?? 'new'}`);
    return 'link-sandbox-fake';
  }

  async exchange(publicToken: string) {
    this.check();
    this.calls.push(`exchange:${publicToken}`);
    const userId = this.account.session?.id;
    if (!userId) throw new BankError('Sign in again to connect a bank.', 'other');
    const now = new Date().toISOString();
    const n = this.items.length + 1;
    this.items.push({ itemId: `item-${n}`, institutionName: 'Synthetic Credit Union', status: 'ok', connectedAt: now, lastRefreshedAt: now });
    const accountId = `plaid-acct-fake-${n}`;
    const account = { id: accountId, name: 'Synthetic Credit Union Chequing ••0000', type: 'checking', openingBalanceMinor: 0, archived: false, isDemo: false, createdAt: now, updatedAt: now };
    const rows = [
      makeTx({ id: `plaid-tx-fake-${n}-1`, type: 'expense', amountMinor: 1234, date: '2026-10-09', description: 'Synthetic Grocer', categoryId: 'cat-groceries', accountId, source: 'bank' }),
      makeTx({ id: `plaid-tx-fake-${n}-2`, type: 'income', amountMinor: 250000, date: '2026-10-01', description: 'Synthetic Payroll', categoryId: 'cat-employment', accountId, source: 'bank' }),
    ];
    await this.account.server.remoteFor(userId).push([
      { table_name: 'accounts', record_id: accountId, data: account, deleted: false, edited_at: now },
      ...rows.map((t) => ({ table_name: 'transactions' as const, record_id: t.id, data: t as unknown as Record<string, unknown>, deleted: false, edited_at: now })),
    ]);
    return { itemId: `item-${n}`, institutionName: 'Synthetic Credit Union', transactions: rows.length, ready: this.refreshesUntilReady === 0 };
  }

  async refresh(itemId?: string) {
    this.check();
    this.calls.push(`refresh:${itemId ?? 'all'}`);
    const now = new Date().toISOString();
    // Like the server: only the refreshed connections are reported on.
    const refreshed = this.items.filter((i) => !itemId || i.itemId === itemId);
    for (const item of refreshed) if (item.status === 'ok') item.lastRefreshedAt = now;
    // The refresh on which Plaid finishes preparing a new connection brings its transactions in.
    const becameReady = this.refreshesUntilReady === 1;
    const ready = this.refreshesUntilReady <= 1;
    this.refreshesUntilReady = Math.max(0, this.refreshesUntilReady - 1);
    return { transactions: becameReady ? 3 : 0, loginRequired: refreshed.some((i) => i.status === 'login_required'), ready };
  }

  async disconnect(itemId: string) {
    this.check();
    this.calls.push(`disconnect:${itemId}`);
    this.items = this.items.filter((i) => i.itemId !== itemId);
  }
}

export class FakeAccount implements AccountService {
  private users = new Map<string, FakeUser>();
  private listeners = new Set<(event: AccountEvent) => void>();
  session: AccountUser | null = null;
  /** Simulate a stored session that can't be refreshed for lack of a connection. */
  offline = false;
  /** Simulate a session revoked or expired elsewhere: every sync request is refused as signed out. */
  sessionEnded = false;
  /** Simulate an expired session whose refresh keeps retrying without a connection: restore never settles. */
  restoreHangs = false;
  /** Whether the server has Google sign-in turned on. */
  googleEnabled = false;
  calls: string[] = [];
  readonly fakeBank: FakeBank = new FakeBank(this);

  constructor(readonly server: FakeSyncServer) {}

  bank(): BankService {
    return this.fakeBank;
  }

  addUser(email: string, password: string, confirmed = true): AccountUser {
    const user = { id: `user-${this.users.size + 1}`, email, password, confirmed };
    this.users.set(email, user);
    return { id: user.id, email };
  }

  confirm(email: string): void {
    const user = this.users.get(email);
    if (user) user.confirmed = true;
  }

  private emit(event: AccountEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  async restoreSession(): Promise<RestoredSession> {
    if (this.restoreHangs) return new Promise<RestoredSession>(() => undefined);
    return { user: this.offline ? null : this.session, offline: this.offline, recovery: false, linkError: null };
  }

  onChange(listener: (event: AccountEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async signUp(email: string, password: string) {
    this.calls.push('signUp');
    if (this.users.has(email)) throw new AccountError('An account with this email already exists. Sign in instead, or reset your password.', 'exists');
    this.addUser(email, password, false);
    return { needsConfirmation: true };
  }

  async signIn(email: string, password: string) {
    this.calls.push('signIn');
    const user = this.users.get(email);
    if (!user || user.password !== password) throw new AccountError('That email and password don’t match an account.', 'credentials');
    if (!user.confirmed) throw new AccountError('Confirm your email address first: open the link we sent you, then sign in.', 'unconfirmed');
    this.session = { id: user.id, email: user.email };
    this.emit({ type: 'signed-in', user: this.session });
    return this.session;
  }

  async signOut() {
    this.calls.push('signOut');
    this.session = null;
    this.emit({ type: 'signed-out' });
  }

  async providers() {
    return { google: this.googleEnabled };
  }

  async signInWithGoogle() {
    this.calls.push('signInWithGoogle');
  }

  async resendConfirmation() {
    this.calls.push('resendConfirmation');
  }

  async sendPasswordReset() {
    this.calls.push('sendPasswordReset');
  }

  async updatePassword(password: string) {
    this.calls.push('updatePassword');
    const user = [...this.users.values()].find((u) => u.id === this.session?.id);
    if (user) user.password = password;
  }

  remote(userId: string) {
    const remote = this.server.remoteFor(userId);
    const check = () => {
      if (this.sessionEnded) throw new SyncError('Sign in again to sync.', 'signed-out');
    };
    return {
      push: async (rows: Parameters<typeof remote.push>[0]) => {
        check();
        return remote.push(rows);
      },
      pull: async (since: string | null) => {
        check();
        return remote.pull(since);
      },
    };
  }
}
