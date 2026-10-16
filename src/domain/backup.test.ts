import { describe, expect, it } from 'vitest';
import { makeTx } from '../test/factories';
import { countRecords, createBackup, parseBackup, repairReferences, type BackupData } from './backup';

const emptyData = (): BackupData => ({
  transactions: [],
  categories: [],
  accounts: [],
  budgets: [],
  recurring: [],
  goals: [],
  goalEntries: [],
  settings: null,
  lessonProgress: [],
  challenges: [],
  importBatches: [],
  checkIns: [],
});

describe('parseBackup', () => {
  it('round-trips a valid backup', () => {
    const data = emptyData();
    data.transactions.push(makeTx({ type: 'expense', amountMinor: 1234, date: '2026-10-01' }));
    data.lessonProgress.push({ lessonId: 'budget-basics', completedAt: '2026-10-01T00:00:00.000Z' });
    const text = JSON.stringify(createBackup(data, '2026-10-12T00:00:00.000Z'));
    const result = parseBackup(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.data.transactions[0]!.amountMinor).toBe(1234);
    expect(countRecords(result.backup.data).find((c) => c.key === 'lessonProgress')!.count).toBe(1);
  });

  it('rejects invalid JSON, other files and future versions', () => {
    expect(parseBackup('{not json')).toEqual({ ok: false, errors: [expect.stringContaining('isn’t valid JSON')] });
    expect(parseBackup('{"hello":"world"}')).toEqual({ ok: false, errors: ['This file isn’t a ClearSpend backup.'] });
    const future = JSON.stringify({ ...createBackup(emptyData()), version: 99 });
    expect(parseBackup(future).ok).toBe(false);
  });

  it('rejects records with invalid amounts or dates and says where', () => {
    const data = emptyData();
    data.transactions.push({ ...makeTx({ type: 'expense', amountMinor: 1, date: '2026-10-01' }), amountMinor: 12.5 });
    data.transactions.push({ ...makeTx({ type: 'expense', amountMinor: 1, date: '2026-10-01' }), date: '2026-02-30' });
    const result = parseBackup(JSON.stringify(createBackup(data)));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((e) => e.includes('transactions #1 (amountMinor)'))).toBe(true);
    expect(result.errors.some((e) => e.includes('transactions #2 (date)'))).toBe(true);
  });

  it('warns about and repairs broken references', () => {
    const data = emptyData();
    data.transactions.push(makeTx({ type: 'expense', amountMinor: 1, date: '2026-10-01', categoryId: 'missing', accountId: 'gone' }));
    const result = parseBackup(JSON.stringify(createBackup(data)));
    expect(result.ok && result.warnings.length).toBe(2);
    const repaired = repairReferences(data, { categoryIds: new Set(), accountIds: new Set(), goalIds: new Set() });
    expect(repaired.transactions[0]).toMatchObject({ categoryId: null, accountId: null });
  });
});
