/**
 * The hosted tests empty their two test accounts; they must refuse an account holding anything a test
 * run couldn't have made, real bank imports included (src/hosted/testData.ts). All data is made up.
 */
import { describe, expect, it } from 'vitest';
import { foreignRows, refusal, SANDBOX_BANK, type StoredRow } from './testData';

const CREATED = '2026-10-16T12:00:00.000Z';
const starter = { name: 'Chequing', type: 'checking', openingBalanceMinor: 0, createdAt: CREATED, updatedAt: CREATED };
const row = (table_name: string, record_id: string, data: Record<string, unknown> | null = {}, deleted = false): StoredRow => ({ table_name, record_id, data, deleted });

describe('hosted test account clean-up', () => {
  it('treats what the test runs make as test data', () => {
    const rows = [
      row('categories', 'cat-dining', { name: 'Dining Out' }),
      row('settings', 'settings', { currency: 'CAD' }),
      row('accounts', 'c4d5e6', starter),
      row('transactions', 'hosted-abc-tx', { description: 'Synthetic coffee' }),
      row('transactions', 'b1a2c3', { description: 'E2E kxyz coffee' }),
      row('transactions', 'gone', null, true),
      row('accounts', 'plaid-acct-1', { name: `${SANDBOX_BANK} Plaid Checking ••0000` }),
      row('transactions', 'plaid-tx-1', { accountId: 'plaid-acct-1', description: 'United Airlines' }),
    ];
    expect(foreignRows(rows)).toEqual([]);
  });

  it('refuses real records: things typed in the app, and imports from a real bank', () => {
    const rows = [
      row('transactions', 'b9f8e7', { description: 'Groceries' }),
      row('budgets', 'budget-1', { month: '2026-10' }),
      row('accounts', 'with-balance', { ...starter, openingBalanceMinor: 125_000 }),
      row('accounts', 'edited', { ...starter, updatedAt: '2026-10-17T12:00:00.000Z' }),
      row('accounts', 'own-name', { ...starter, name: 'Everyday account' }),
      row('accounts', 'plaid-acct-real', { name: 'Synthetic Credit Union Chequing ••1234' }),
      row('transactions', 'plaid-tx-real', { accountId: 'plaid-acct-real', description: 'Rent' }),
      row('transactions', 'plaid-tx-orphan', { accountId: 'plaid-acct-missing' }),
    ];
    expect(foreignRows(rows).map((r) => r.record_id)).toEqual(['b9f8e7', 'budget-1', 'with-balance', 'edited', 'own-name', 'plaid-acct-real', 'plaid-tx-real', 'plaid-tx-orphan']);
  });

  it('says which records it refused, by table and id only', () => {
    const message = refusal('A', [row('budgets', 'budget-1', { note: 'private words' })]);
    expect(message).toContain('Test account A holds 1 record(s)');
    expect(message).toContain('budgets budget-1');
    expect(message).not.toContain('private words');
  });
});
