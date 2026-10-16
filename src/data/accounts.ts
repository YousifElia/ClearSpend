import { newId, nowISO } from '../domain/ids';
import { MAX_AMOUNT_MINOR } from '../domain/money';
import type { Account, AccountType, ID } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';

export interface AccountInput {
  name: string;
  type: AccountType;
  openingBalanceMinor: number;
}

function validate(input: AccountInput): AccountInput {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) throw new DataError('Give the account a name.', { name: 'Enter a name.' });
  if (name.length > 60) throw new DataError('Keep account names under 60 characters.', { name: 'Too long.' });
  if (!Number.isInteger(input.openingBalanceMinor) || Math.abs(input.openingBalanceMinor) > MAX_AMOUNT_MINOR) {
    throw new DataError('Enter a valid starting balance.', { openingBalance: 'Enter a valid amount.' });
  }
  return { ...input, name };
}

async function assertUnique(name: string, exceptId?: ID) {
  const lower = name.toLowerCase();
  const clash = await db.accounts.filter((a) => a.id !== exceptId && a.name.toLowerCase() === lower).first();
  if (clash) throw new DataError(`You already have an account called “${clash.name}”.`, { name: 'Choose a different name.' });
}

export async function createAccount(input: AccountInput, isDemo = false): Promise<Account> {
  const clean = validate(input);
  return db.transaction('rw', db.accounts, async () => {
    await assertUnique(clean.name);
    const now = nowISO();
    const account: Account = { id: newId(), ...clean, archived: false, isDemo, createdAt: now, updatedAt: now };
    await db.accounts.add(account);
    return account;
  });
}

export async function updateAccount(id: ID, input: AccountInput): Promise<void> {
  const clean = validate(input);
  await db.transaction('rw', db.accounts, async () => {
    if (!(await db.accounts.get(id))) throw new DataError('That account no longer exists.');
    await assertUnique(clean.name, id);
    await db.accounts.update(id, { ...clean, updatedAt: nowISO() });
  });
}

export async function setAccountArchived(id: ID, archived: boolean): Promise<void> {
  await db.accounts.update(id, { archived, updatedAt: nowISO() });
}

/** Accounts with transactions can't be deleted (it would rewrite history); archive them instead. */
export async function deleteAccount(id: ID): Promise<void> {
  await db.transaction('rw', db.accounts, db.transactions, db.recurring, async () => {
    const used =
      (await db.transactions.where('accountId').equals(id).count()) + (await db.transactions.where('toAccountId').equals(id).count());
    if (used > 0) throw new DataError('This account has transactions. Archive it instead so your history stays intact.');
    await db.recurring.filter((r) => r.accountId === id).modify({ accountId: null });
    await db.accounts.delete(id);
  });
}
