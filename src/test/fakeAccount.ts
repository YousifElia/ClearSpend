/** An account backend for UI tests: users, email confirmation and sessions, syncing through FakeSyncServer. */
import { AccountError, type AccountEvent, type AccountService, type AccountUser, type RestoredSession } from '../auth/account';
import { SyncError } from '../sync/remote';
import type { FakeSyncServer } from './fakeSyncServer';

interface FakeUser extends AccountUser {
  password: string;
  confirmed: boolean;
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
  calls: string[] = [];

  constructor(readonly server: FakeSyncServer) {}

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
