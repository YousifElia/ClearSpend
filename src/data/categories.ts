import { CATEGORY_COLOR_CHOICES } from '../domain/defaults';
import { newId, nowISO } from '../domain/ids';
import type { Category, CategoryKind, ID } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

async function assertUniqueName(name: string, kind: CategoryKind, exceptId?: ID): Promise<void> {
  const lower = name.toLowerCase();
  const clash = await db.categories.filter((c) => c.kind === kind && c.id !== exceptId && c.name.toLowerCase() === lower).first();
  if (clash) {
    throw new DataError(
      clash.archived
        ? `An archived ${kind} category called “${clash.name}” already exists. Restore it from Settings instead.`
        : `You already have a ${kind} category called “${clash.name}”.`,
      { name: 'Choose a different name.' },
    );
  }
}

function validateName(raw: string): string {
  const name = normalizeName(raw);
  if (!name) throw new DataError('Give the category a name.', { name: 'Enter a name.' });
  if (name.toLowerCase() === 'uncategorized') {
    throw new DataError('“Uncategorized” is reserved for transactions without a category. Choose another name.', { name: 'Choose another name.' });
  }
  if (name.length > 60) throw new DataError('Keep category names under 60 characters.', { name: 'Too long.' });
  return name;
}

export async function createCategory(input: { name: string; kind: CategoryKind; color?: string; icon?: string }): Promise<Category> {
  const name = validateName(input.name);
  return db.transaction('rw', db.categories, async () => {
    await assertUniqueName(name, input.kind);
    const count = await db.categories.count();
    const now = nowISO();
    const category: Category = {
      id: newId(),
      name,
      kind: input.kind,
      color: input.color ?? CATEGORY_COLOR_CHOICES[count % CATEGORY_COLOR_CHOICES.length]!,
      icon: input.icon ?? 'tag',
      archived: false,
      isDefault: false,
      sortOrder: count,
      createdAt: now,
      updatedAt: now,
    };
    await db.categories.add(category);
    return category;
  });
}

export async function updateCategory(id: ID, patch: { name?: string; color?: string }): Promise<void> {
  await db.transaction('rw', db.categories, async () => {
    const category = await db.categories.get(id);
    if (!category) throw new DataError('That category no longer exists.');
    const changes: Partial<Category> = { updatedAt: nowISO() };
    if (patch.name !== undefined) {
      const name = validateName(patch.name);
      await assertUniqueName(name, category.kind, id);
      changes.name = name;
    }
    if (patch.color !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(patch.color)) throw new DataError('Choose a valid color.');
      changes.color = patch.color;
    }
    await db.categories.update(id, changes);
  });
}

/** Archived categories disappear from pickers but stay attached to historical records. */
export async function setCategoryArchived(id: ID, archived: boolean): Promise<void> {
  await db.transaction('rw', db.categories, async () => {
    const category = await db.categories.get(id);
    if (!category) throw new DataError('That category no longer exists.');
    if (!archived) await assertUniqueName(category.name, category.kind, id);
    await db.categories.update(id, { archived, updatedAt: nowISO() });
  });
}

export interface CategoryUsage {
  transactions: number;
  budgets: number;
  recurring: number;
}

export async function categoryUsage(id: ID): Promise<CategoryUsage> {
  const [transactions, budgets, recurring] = await Promise.all([
    db.transactions.where('categoryId').equals(id).count(),
    db.budgets.where('categoryId').equals(id).count(),
    db.recurring.filter((r) => r.categoryId === id).count(),
  ]);
  return { transactions, budgets, recurring };
}

/** Delete a category only when nothing refers to it; otherwise archive or merge instead. */
export async function deleteCategory(id: ID): Promise<void> {
  await db.transaction('rw', db.categories, db.transactions, db.budgets, db.recurring, async () => {
    const usage = await categoryUsage(id);
    if (usage.transactions + usage.budgets + usage.recurring > 0) {
      throw new DataError('This category is used by existing records. Archive it to hide it, or merge it into another category.');
    }
    await db.categories.delete(id);
  });
}

/**
 * Move everything from one category into another of the same kind, then delete the source.
 * Budgets in the same month are combined by adding their limits.
 */
export async function mergeCategory(fromId: ID, intoId: ID): Promise<{ transactions: number }> {
  if (fromId === intoId) throw new DataError('Choose a different category to merge into.');
  return db.transaction('rw', db.categories, db.transactions, db.budgets, db.recurring, async () => {
    const [from, into] = await Promise.all([db.categories.get(fromId), db.categories.get(intoId)]);
    if (!from || !into) throw new DataError('One of those categories no longer exists.');
    if (from.kind !== into.kind) throw new DataError('Categories can only be merged with another of the same kind.');
    const now = nowISO();
    const moved = await db.transactions.where('categoryId').equals(fromId).modify({ categoryId: intoId, updatedAt: now });
    await db.recurring.filter((r) => r.categoryId === fromId).modify({ categoryId: intoId, updatedAt: now });
    const fromBudgets = await db.budgets.where('categoryId').equals(fromId).toArray();
    for (const budget of fromBudgets) {
      const target = await db.budgets.where('[month+categoryId]').equals([budget.month, intoId]).first();
      if (target) {
        await db.budgets.update(target.id, { limitMinor: target.limitMinor + budget.limitMinor, updatedAt: now });
        await db.budgets.delete(budget.id);
      } else {
        await db.budgets.update(budget.id, { categoryId: intoId, updatedAt: now });
      }
    }
    await db.categories.delete(fromId);
    return { transactions: moved };
  });
}
