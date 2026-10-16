import { planBudgetCopy } from '../domain/budgets';
import { isValidMonthKey } from '../domain/dates';
import { newId, nowISO } from '../domain/ids';
import { MAX_AMOUNT_MINOR } from '../domain/money';
import type { Budget, ID, MonthKey } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';

/** Create or update the budget for one category in one month. Other months are untouched. */
export async function setBudget(month: MonthKey, categoryId: ID, limitMinor: number): Promise<Budget> {
  if (!isValidMonthKey(month)) throw new DataError('Choose a valid month.');
  if (!Number.isInteger(limitMinor) || limitMinor <= 0 || limitMinor > MAX_AMOUNT_MINOR) {
    throw new DataError('Enter a budget greater than zero.', { amount: 'Enter an amount greater than zero.' });
  }
  return db.transaction('rw', db.budgets, db.categories, async () => {
    const category = await db.categories.get(categoryId);
    if (!category) throw new DataError('That category no longer exists.', { categoryId: 'Choose a category.' });
    if (category.kind !== 'expense') throw new DataError('Budgets can only be set for expense categories.', { categoryId: 'Choose an expense category.' });
    const now = nowISO();
    const existing = await db.budgets.where('[month+categoryId]').equals([month, categoryId]).first();
    if (existing) {
      // Editing a sample budget makes it the person's own, so removing sample data keeps it.
      const updated = { ...existing, limitMinor, isDemo: false, updatedAt: now };
      await db.budgets.put(updated);
      return updated;
    }
    const budget: Budget = { id: newId(), month, categoryId, limitMinor, isDemo: false, createdAt: now, updatedAt: now };
    await db.budgets.add(budget);
    return budget;
  });
}

export async function deleteBudget(id: ID): Promise<Budget | null> {
  const budget = await db.budgets.get(id);
  if (!budget) return null;
  await db.budgets.delete(id);
  return budget;
}

export async function restoreBudget(budget: Budget): Promise<void> {
  const clash = await db.budgets.where('[month+categoryId]').equals([budget.month, budget.categoryId]).first();
  if (!clash) await db.budgets.add(budget);
}

/** Copy one month's budgets into another, skipping categories that already have a budget there. */
export async function copyBudgets(fromMonth: MonthKey, toMonth: MonthKey): Promise<number> {
  if (fromMonth === toMonth) throw new DataError('Choose a different month to copy from.');
  return db.transaction('rw', db.budgets, db.categories, async () => {
    const [source, target] = await Promise.all([
      db.budgets.where('month').equals(fromMonth).toArray(),
      db.budgets.where('month').equals(toMonth).toArray(),
    ]);
    const archived = new Set((await db.categories.filter((c) => c.archived).toArray()).map((c) => c.id));
    const plan = planBudgetCopy(source, target).filter((p) => !archived.has(p.categoryId));
    const now = nowISO();
    await db.budgets.bulkAdd(
      plan.map((p) => ({ id: newId(), month: toMonth, categoryId: p.categoryId, limitMinor: p.limitMinor, isDemo: false, createdAt: now, updatedAt: now })),
    );
    return plan.length;
  });
}
