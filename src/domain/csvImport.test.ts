import { describe, expect, it } from 'vitest';
import { makeTx } from '../test/factories';
import { transactionsToCsv } from './csvExport';
import {
  autoMatchCategories,
  buildImportRows,
  detectDateFormat,
  distinctCategoryLabels,
  EMPTY_MAPPING,
  guessConvention,
  guessMapping,
  looksLikeHeader,
  parseCsv,
  parseCsvAmount,
  parseCsvDate,
  summarizeRows,
  validateMapping,
  type ImportOptions,
} from './csvImport';
import type { Category } from './types';

const categories: Category[] = [
  { id: 'cat-dining', name: 'Dining Out', kind: 'expense', color: '#000000', icon: '', archived: false, isDefault: true, sortOrder: 0, createdAt: '', updatedAt: '' },
  { id: 'cat-groceries', name: 'Groceries', kind: 'expense', color: '#000000', icon: '', archived: false, isDefault: true, sortOrder: 1, createdAt: '', updatedAt: '' },
  { id: 'cat-employment', name: 'Employment', kind: 'income', color: '#000000', icon: '', archived: false, isDefault: true, sortOrder: 2, createdAt: '', updatedAt: '' },
];

function optionsFor(rows: string[][], overrides: Partial<ImportOptions> = {}): ImportOptions {
  const mapping = guessMapping(rows[0]!);
  return {
    hasHeader: true,
    mapping,
    dateFormat: 'ymd',
    convention: guessConvention(mapping),
    decimalSeparator: '.',
    categoryMap: autoMatchCategories(distinctCategoryLabels(rows, { hasHeader: true, mapping }), categories),
    useHistoryForCategories: true,
    ...overrides,
  };
}

describe('parseCsvAmount', () => {
  it.each([
    ['12.34', 1234],
    ['-12.34', -1234],
    ['$1,234.56', 123456],
    ['(45.00)', -4500],
    ['45.00-', -4500],
    ['CAD 10', 1000],
    ['+7.5', 750],
    ['3.5000', 350],
  ])('reads %s', (raw, minor) => {
    const result = parseCsvAmount(raw);
    expect(result.ok && !result.empty && result.minor).toBe(minor);
  });

  it('handles non-breaking-space thousands separators and byte-order marks', () => {
    const nbsp = parseCsvAmount('1\u00A0234.56');
    expect(nbsp.ok && !nbsp.empty && nbsp.minor).toBe(123456);
    const narrow = parseCsvAmount('-2\u202F500,00', ',');
    expect(narrow.ok && !narrow.empty && narrow.minor).toBe(-250000);
    expect(parseCsv('\uFEFFDate,Amount\n2026-10-01,5.00').rows[0]).toEqual(['Date', 'Amount']);
  });

  it('supports decimal commas and CR/DR markers', () => {
    const comma = parseCsvAmount('1.234,56', ',');
    expect(comma.ok && !comma.empty && comma.minor).toBe(123456);
    const cr = parseCsvAmount('50.00 CR');
    expect(cr.ok && !cr.empty && cr.marker).toBe('CR');
  });

  it('rejects malformed values instead of guessing', () => {
    expect(parseCsvAmount('12.345').ok).toBe(false);
    expect(parseCsvAmount('twelve').ok).toBe(false);
    expect(parseCsvAmount('1.2.3').ok).toBe(false);
    expect(parseCsvAmount('')).toEqual({ ok: true, empty: true });
  });
});

describe('dates', () => {
  it('parses common formats', () => {
    expect(parseCsvDate('2026-10-31', 'ymd')).toBe('2026-10-31');
    expect(parseCsvDate('2026/10/31 14:22:05', 'ymd')).toBe('2026-10-31');
    expect(parseCsvDate('10/31/2026', 'mdy')).toBe('2026-10-31');
    expect(parseCsvDate('31/10/2026', 'dmy')).toBe('2026-10-31');
    expect(parseCsvDate('31.10.26', 'dmy')).toBe('2026-10-31');
    expect(parseCsvDate('20261031', 'ymd-compact')).toBe('2026-10-31');
    expect(parseCsvDate('31 Oct 2026', 'd-mon-y')).toBe('2026-10-31');
    expect(parseCsvDate('Oct 31, 2026', 'mon-d-y')).toBe('2026-10-31');
  });

  it('rejects impossible dates such as 29 February in a common year', () => {
    expect(parseCsvDate('2026-02-29', 'ymd')).toBeNull();
    expect(parseCsvDate('2028-02-29', 'ymd')).toBe('2028-02-29');
    expect(parseCsvDate('31/04/2026', 'dmy')).toBeNull();
  });

  it('detects formats and reports ambiguity', () => {
    expect(detectDateFormat(['2026-10-01', '2026-10-15'])).toMatchObject({ format: 'ymd', ambiguous: false });
    expect(detectDateFormat(['10/25/2026', '10/03/2026'])).toMatchObject({ format: 'mdy', ambiguous: false });
    expect(detectDateFormat(['25/10/2026', '03/10/2026'])).toMatchObject({ format: 'dmy', ambiguous: false });
    expect(detectDateFormat(['01/02/2026', '03/04/2026'])).toMatchObject({ ambiguous: true });
  });
});

describe('mapping', () => {
  it('guesses columns from typical bank headers', () => {
    const mapping = guessMapping(['Transaction Date', 'Description', 'Debit', 'Credit', 'Balance']);
    expect(mapping).toMatchObject({ date: 0, description: 1, debit: 2, credit: 3, amount: null });
    expect(guessConvention(mapping)).toBe('debit-credit');
  });

  it('detects header rows', () => {
    expect(looksLikeHeader(['Date', 'Description', 'Amount'])).toBe(true);
    expect(looksLikeHeader(['2026-10-01', 'Coffee', '-4.50'])).toBe(false);
  });

  it('explains missing required columns', () => {
    expect(validateMapping({ mapping: EMPTY_MAPPING, convention: 'negative-is-expense' })).toHaveLength(3);
  });
});

describe('buildImportRows', () => {
  const csv = parseCsv(
    [
      'Date,Description,Amount,Category',
      '2026-10-01,Payroll,2500.00,Employment',
      '2026-10-02,Pho Linh,-24.50,Dining Out',
      '2026-10-02,Pho Linh,-24.50,Dining Out',
      '2026-10-03,FreshCo,-88.10,',
      'not-a-date,Mystery,-5.00,',
      '2026-10-04,Broken amount,abc,',
      '2026-10-05,,-12.00,',
      '2026-10-06,Zero,0.00,',
    ].join('\n'),
  );

  it('validates each row and never silently imports malformed records', () => {
    const rows = buildImportRows(csv.rows, optionsFor(csv.rows), { existing: [], categories });
    expect(rows.map((r) => r.status)).toEqual(['ready', 'ready', 'ready', 'ready', 'error', 'error', 'ready', 'error']);
    expect(rows[4]!.errors[0]).toContain('isn’t a valid date');
    expect(rows[5]!.errors[0]).toContain('isn’t a recognizable amount');
    expect(rows[7]!.errors[0]).toBe('Amount is zero.');
    expect(rows[6]!.description).toBe('No description');
    expect(rows[6]!.warnings[0]).toContain('empty');
    expect(rows.filter((r) => r.status === 'error').every((r) => !r.include)).toBe(true);
  });

  it('maps signs and categories correctly', () => {
    const rows = buildImportRows(csv.rows, optionsFor(csv.rows), { existing: [], categories });
    expect(rows[0]).toMatchObject({ type: 'income', amountMinor: 250000, categoryId: 'cat-employment', categorySource: 'file' });
    expect(rows[1]).toMatchObject({ type: 'expense', amountMinor: 2450, categoryId: 'cat-dining' });
    expect(rows[3]).toMatchObject({ categoryId: null, categorySource: 'none' });
  });

  it('keeps two identical purchases in one file as separate transactions', () => {
    const rows = buildImportRows(csv.rows, optionsFor(csv.rows), { existing: [], categories });
    expect(rows[1]!.include && rows[2]!.include).toBe(true);
    expect(rows[1]!.fingerprint).not.toBe(rows[2]!.fingerprint);
    expect(rows[2]!.warnings[0]).toContain('Identical to line 3');
  });

  it('marks every row as a duplicate when the same file is imported twice', () => {
    const first = buildImportRows(csv.rows, optionsFor(csv.rows), { existing: [], categories });
    const imported = first
      .filter((r) => r.include)
      .map((r) => makeTx({ type: r.type!, amountMinor: r.amountMinor!, date: r.date!, description: r.description, categoryId: r.categoryId }));
    const second = buildImportRows(csv.rows, optionsFor(csv.rows), { existing: imported, categories });
    const summary = summarizeRows(second);
    expect(summary.duplicates).toBe(5);
    expect(summary.willImport).toBe(0);
    expect(summary.errors).toBe(3);
  });

  it('only treats as many identical rows as duplicates as already exist', () => {
    const existing = [makeTx({ type: 'expense', amountMinor: 2450, date: '2026-10-02', description: 'PHO LINH' })];
    const rows = buildImportRows(csv.rows, optionsFor(csv.rows), { existing, categories });
    expect(rows[1]!.status).toBe('duplicate');
    expect(rows[2]!.status).toBe('ready');
  });

  it('flags same-date same-amount rows with different descriptions as possible duplicates but keeps them', () => {
    const existing = [makeTx({ type: 'expense', amountMinor: 8810, date: '2026-10-03', description: 'Groceries run' })];
    const rows = buildImportRows(csv.rows, optionsFor(csv.rows), { existing, categories });
    expect(rows[3]!.status).toBe('ready');
    expect(rows[3]!.possibleDuplicateOfId).toBe(existing[0]!.id);
    expect(rows[3]!.include).toBe(true);
  });

  it('suggests categories from history', () => {
    const existing = [makeTx({ type: 'expense', amountMinor: 1, date: '2026-09-01', description: 'FreshCo', categoryId: 'cat-groceries' })];
    const rows = buildImportRows(csv.rows, optionsFor(csv.rows), { existing, categories });
    expect(rows[3]).toMatchObject({ categoryId: 'cat-groceries', categorySource: 'history' });
  });

  it('handles debit/credit columns and positive-is-expense credit-card files', () => {
    const debitCredit = parseCsv('Date,Details,Debit,Credit\n2026-10-01,Coffee,4.50,\n2026-10-02,Refund,,10.00\n2026-10-03,Both,1.00,2.00');
    const rows = buildImportRows(debitCredit.rows, optionsFor(debitCredit.rows), { existing: [], categories });
    expect(rows.map((r) => [r.type, r.amountMinor, r.status])).toEqual([
      ['expense', 450, 'ready'],
      ['income', 1000, 'ready'],
      [null, null, 'error'],
    ]);

    const card = parseCsv('Date,Description,Amount\n10/01/2026,Store,25.00\n10/05/2026,Payment,-25.00');
    const cardRows = buildImportRows(card.rows, optionsFor(card.rows, { dateFormat: 'mdy', convention: 'positive-is-expense' }), { existing: [], categories });
    expect(cardRows.map((r) => r.type)).toEqual(['expense', 'income']);
  });

  it('round-trips ClearSpend’s own CSV export, rejecting transfers with an explanation', () => {
    const tx = [
      makeTx({ type: 'expense', amountMinor: 2450, date: '2026-10-02', description: '=HYPERLINK("x")', categoryId: 'cat-dining' }),
      makeTx({ type: 'income', amountMinor: 250000, date: '2026-10-01', description: 'Payroll', categoryId: 'cat-employment' }),
      makeTx({ type: 'transfer', amountMinor: 1000, date: '2026-10-03', description: 'To savings', accountId: 'a', toAccountId: 'b' }),
    ];
    const csvText = transactionsToCsv(tx, categories, [], 'CAD');
    expect(csvText).toContain("'=HYPERLINK");
    const parsed = parseCsv(csvText);
    const rows = buildImportRows(parsed.rows, optionsFor(parsed.rows), { existing: [], categories });
    expect(rows.map((r) => r.type)).toEqual(['income', 'expense', null]);
    expect(rows[1]).toMatchObject({ amountMinor: 2450, categoryId: 'cat-dining' });
    expect(rows[2]!.errors[0]).toContain('Transfers can’t be imported from CSV');
  });
});

describe('future dates', () => {
  it('warns about rows dated after today without rejecting them', () => {
    const parsed = parseCsv('Date,Description,Amount\n2026-10-20,Pre-authorized payment,-15.00\n2026-10-01,Coffee,-4.00');
    const mapping = guessMapping(parsed.rows[0]!);
    const rows = buildImportRows(
      parsed.rows,
      { hasHeader: true, mapping, dateFormat: 'ymd', convention: 'negative-is-expense', decimalSeparator: '.', categoryMap: {}, useHistoryForCategories: false },
      { existing: [], categories: [], today: '2026-10-12' },
    );
    expect(rows[0]!.status).toBe('ready');
    expect(rows[0]!.warnings[0]).toContain('in the future');
    expect(rows[1]!.warnings).toEqual([]);
  });
});

describe('own-account transfers in imports', () => {
  const build = (csv: string, accountType: 'credit' | 'checking') => {
    const parsed = parseCsv(csv);
    const mapping = guessMapping(parsed.rows[0]!);
    return buildImportRows(
      parsed.rows,
      { hasHeader: true, mapping, dateFormat: 'ymd', convention: accountType === 'credit' ? 'positive-is-expense' : 'negative-is-expense', decimalSeparator: '.', categoryMap: {}, useHistoryForCategories: false, accountType },
      { existing: [], categories },
    );
  };

  it('unticks card payments in a credit-card file instead of counting them as income', () => {
    const rows = build('Date,Description,Amount\n2026-10-03,PAYMENT - THANK YOU,-500.00\n2026-10-04,Grocery store,42.00\n2026-10-05,Refund from store,-12.00', 'credit');
    expect(rows[0]).toMatchObject({ type: 'income', include: false, status: 'ready' });
    expect(rows[0]!.warnings[0]).toContain('Card payments are transfers');
    expect(rows[1]).toMatchObject({ type: 'expense', include: true });
    expect(rows[2]!.include).toBe(true);
  });

  it('warns about card payments and transfers in a bank file without unticking them', () => {
    const rows = build('Date,Description,Amount\n2026-10-03,VISA PAYMENT,-500.00\n2026-10-04,Transfer to savings,-200.00\n2026-10-05,Rent,-1450.00', 'checking');
    expect(rows[0]!.warnings[0]).toContain('credit-card payment');
    expect(rows[1]!.warnings[0]).toContain('between your own accounts');
    expect(rows.every((r) => r.include)).toBe(true);
    expect(rows[2]!.warnings).toEqual([]);
  });
});
