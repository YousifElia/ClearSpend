import { isValidISODate, todayISO } from '../domain/dates';
import { GOAL_COLOR_CHOICES } from '../domain/defaults';
import { savedAmount, validateGoalEntry } from '../domain/goals';
import { newId, nowISO } from '../domain/ids';
import { MAX_AMOUNT_MINOR } from '../domain/money';
import type { Goal, GoalEntry, GoalEntryType, ID, ISODate } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';
import { buildTransaction } from './transactions';

export interface GoalInput {
  name: string;
  targetMinor: number;
  targetDate: ISODate | null;
  color: string;
  notes: string;
}

function validate(input: GoalInput): GoalInput {
  const errors: Record<string, string> = {};
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Enter a name.';
  else if (name.length > 100) errors.name = 'Keep the name under 100 characters.';
  if (!Number.isInteger(input.targetMinor) || input.targetMinor <= 0 || input.targetMinor > MAX_AMOUNT_MINOR) errors.target = 'Enter a target greater than zero.';
  if (input.targetDate !== null && !isValidISODate(input.targetDate)) errors.targetDate = 'Enter a valid date.';
  if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) errors.color = 'Choose a color.';
  if (Object.keys(errors).length > 0) throw new DataError(Object.values(errors)[0]!, errors);
  return { ...input, name, notes: input.notes.trim() };
}

export async function createGoal(input: GoalInput, startingAmountMinor = 0): Promise<Goal> {
  const clean = validate(input);
  if (!Number.isInteger(startingAmountMinor) || startingAmountMinor < 0) throw new DataError('Enter a valid starting amount.', { starting: 'Enter a valid amount.' });
  return db.transaction('rw', db.goals, db.goalEntries, async () => {
    const now = nowISO();
    const goal: Goal = { id: newId(), ...clean, archived: false, isDemo: false, createdAt: now, updatedAt: now };
    await db.goals.add(goal);
    if (startingAmountMinor > 0) {
      await db.goalEntries.add({
        id: newId(),
        goalId: goal.id,
        date: todayISO(),
        type: 'contribution',
        amountMinor: startingAmountMinor,
        note: 'Starting amount',
        transactionId: null,
        isDemo: false,
        createdAt: now,
      });
    }
    return goal;
  });
}

export async function updateGoal(id: ID, input: GoalInput): Promise<void> {
  const clean = validate(input);
  const goal = await db.goals.get(id);
  if (!goal) throw new DataError('That goal no longer exists.');
  await db.goals.put({ ...goal, ...clean, updatedAt: nowISO() });
}

export async function setGoalArchived(id: ID, archived: boolean): Promise<void> {
  await db.goals.update(id, { archived, updatedAt: nowISO() });
}

/** Deleting a goal removes its entries. Linked transfers stay (the money really moved) but are unlinked. */
export async function deleteGoal(id: ID): Promise<void> {
  await db.transaction('rw', db.goals, db.goalEntries, db.transactions, async () => {
    const entries = await db.goalEntries.where('goalId').equals(id).toArray();
    for (const entry of entries) {
      if (entry.transactionId) await db.transactions.update(entry.transactionId, { goalEntryId: null });
    }
    await db.goalEntries.bulkDelete(entries.map((e) => e.id));
    await db.goals.delete(id);
  });
}

export interface GoalEntryInput {
  type: GoalEntryType;
  amountMinor: number;
  date: ISODate;
  note: string;
  /** Optionally record the matching move between accounts as a transfer. */
  transfer?: { fromAccountId: ID; toAccountId: ID } | null;
}

export async function addGoalEntry(goalId: ID, input: GoalEntryInput): Promise<GoalEntry> {
  if (!isValidISODate(input.date)) throw new DataError('Enter a valid date.', { date: 'Enter a valid date.' });
  if (input.note.length > 500) throw new DataError('Keep the note under 500 characters.', { note: 'Too long.' });
  return db.transaction('rw', db.goals, db.goalEntries, db.transactions, db.accounts, async () => {
    const goal = await db.goals.get(goalId);
    if (!goal) throw new DataError('That goal no longer exists.');
    const entries = await db.goalEntries.where('goalId').equals(goalId).toArray();
    const check = validateGoalEntry(input.type, input.amountMinor, savedAmount(entries));
    if (!check.ok) throw new DataError(check.error, { amount: check.error });
    const now = nowISO();
    const entry: GoalEntry = {
      id: newId(),
      goalId,
      date: input.date,
      type: input.type,
      amountMinor: input.amountMinor,
      note: input.note.trim(),
      transactionId: null,
      isDemo: false,
      createdAt: now,
    };
    if (input.transfer) {
      const { fromAccountId, toAccountId } = input.transfer;
      if (fromAccountId === toAccountId) throw new DataError('Choose two different accounts for the transfer.', { toAccountId: 'Choose a different account.' });
      const [from, to] = await Promise.all([db.accounts.get(fromAccountId), db.accounts.get(toAccountId)]);
      if (!from || !to) throw new DataError('Choose accounts for the transfer.', { fromAccountId: 'Choose an account.' });
      const transfer = buildTransaction(
        {
          type: 'transfer',
          amountMinor: input.amountMinor,
          date: input.date,
          description: `${input.type === 'contribution' ? 'Saving for' : 'Withdrawal from'} ${goal.name}`,
          categoryId: null,
          accountId: fromAccountId,
          toAccountId,
          notes: '',
          excluded: false,
        },
        { source: 'goal', goalEntryId: entry.id },
        now,
      );
      entry.transactionId = transfer.id;
      await db.transactions.add(transfer);
    }
    await db.goalEntries.add(entry);
    return entry;
  });
}

/** Remove an entry. Its linked transfer is removed too only when asked. */
export async function deleteGoalEntry(entryId: ID, removeLinkedTransfer: boolean): Promise<void> {
  await db.transaction('rw', db.goalEntries, db.transactions, async () => {
    const entry = await db.goalEntries.get(entryId);
    if (!entry) return;
    const remaining = (await db.goalEntries.where('goalId').equals(entry.goalId).toArray()).filter((e) => e.id !== entryId);
    // Same rule as adding a withdrawal: a goal's total can never go below zero.
    if (savedAmount(remaining) < 0) {
      throw new DataError('Removing this contribution would leave withdrawals larger than the amount saved. Remove a withdrawal first.');
    }
    if (entry.transactionId) {
      if (removeLinkedTransfer) await db.transactions.delete(entry.transactionId);
      else await db.transactions.update(entry.transactionId, { goalEntryId: null });
    }
    await db.goalEntries.delete(entryId);
  });
}

export function nextGoalColor(count: number): string {
  return GOAL_COLOR_CHOICES[count % GOAL_COLOR_CHOICES.length]!;
}
