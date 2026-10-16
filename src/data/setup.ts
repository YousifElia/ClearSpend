import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS, defaultCategoryId } from '../domain/defaults';
import { nowISO } from '../domain/ids';
import type { Category, Settings } from '../domain/types';
import { db as appDb, type ClearSpendDB } from './db';

export function buildDefaultCategories(now: string = nowISO()): Category[] {
  return DEFAULT_CATEGORIES.map((c, index) => ({
    id: defaultCategoryId(c.key),
    name: c.name,
    kind: c.kind,
    color: c.color,
    icon: c.icon,
    archived: false,
    isDefault: true,
    sortOrder: index,
    createdAt: now,
    updatedAt: now,
  }));
}

export function buildDefaultSettings(now: string = nowISO()): Settings {
  return { ...DEFAULT_SETTINGS, createdAt: now, updatedAt: now };
}

/** Idempotent first-run setup: default categories and settings. Safe to call on every start. */
export async function ensureDefaults(db: ClearSpendDB = appDb): Promise<void> {
  await db.transaction('rw', db.categories, db.settings, async () => {
    if ((await db.categories.count()) === 0) await db.categories.bulkAdd(buildDefaultCategories());
    if (!(await db.settings.get('settings'))) await db.settings.add(buildDefaultSettings());
  });
}
