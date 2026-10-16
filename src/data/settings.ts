import { nowISO } from '../domain/ids';
import { settingsRecordSchema } from '../domain/schemas';
import type { Settings } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';
import { buildDefaultSettings } from './setup';

export const THEME_STORAGE_KEY = 'clearspend.theme';

export async function getSettings(): Promise<Settings> {
  return (await db.settings.get('settings')) ?? buildDefaultSettings();
}

export async function updateSettings(patch: Partial<Omit<Settings, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Settings> {
  return db.transaction('rw', db.settings, async () => {
    const current = (await db.settings.get('settings')) ?? buildDefaultSettings();
    const next = { ...current, ...patch, updatedAt: nowISO() };
    const parsed = settingsRecordSchema.safeParse(next);
    if (!parsed.success) throw new DataError('That setting isn’t valid.');
    await db.settings.put(parsed.data as Settings);
    if (patch.theme) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, patch.theme);
      } catch {
        /* storage unavailable — the theme still applies for this session */
      }
    }
    return parsed.data as Settings;
  });
}
