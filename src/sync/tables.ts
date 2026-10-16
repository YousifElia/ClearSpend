/**
 * Which local tables sync to the account, and the bookkeeping records the sync engine keeps.
 * Sample records (`isDemo: true`) never leave the device.
 */
export const SYNCED_TABLES = [
  'transactions',
  'categories',
  'accounts',
  'budgets',
  'recurring',
  'goals',
  'goalEntries',
  'settings',
  'lessonProgress',
  'challenges',
  'importBatches',
  'checkIns',
] as const;

export type SyncedTable = (typeof SYNCED_TABLES)[number];

const SYNCED_SET: ReadonlySet<string> = new Set(SYNCED_TABLES);

export function isSyncedTable(name: string): name is SyncedTable {
  return SYNCED_SET.has(name);
}

export const OUTBOX_TABLE = 'syncOutbox';
export const META_TABLE = 'syncMeta';

/** A local change waiting to be sent. Only the address is stored; the push reads the current record. */
export interface OutboxEntry {
  table: SyncedTable;
  key: string;
  /** Increases on every re-queue, so a push only clears entries that didn't change meanwhile. */
  queuedAt: number;
}

export interface SyncMeta {
  id: 'state';
  /** The account this device's records belong to (null before the first sign-in). */
  ownerUserId: string | null;
  /** Shown while offline, when the session can't be refreshed. */
  ownerEmail: string | null;
  /** Server time of the newest change already pulled. */
  lastPulledAt: string | null;
  /** Null until this device has completed its first sync with the account. */
  lastSyncedAt: string | null;
  /**
   * Set when a device that already held records signs in: the next pull reads the whole account,
   * then uploads only the records the account doesn't have yet.
   */
  mergePending: boolean;
}

export function isSampleRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && (value as { isDemo?: unknown }).isDemo === true;
}
