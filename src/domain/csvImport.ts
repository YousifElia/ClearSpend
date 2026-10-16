/**
 * CSV transaction import (docs/FINANCIAL_RULES.md §6). Pure functions only; persisting the
 * result happens in the data layer.
 *
 * Pipeline: parse → guess mapping → (person confirms mapping, date format, amount convention,
 * categories) → build rows (validate + detect duplicates) → person reviews → commit.
 *
 * Duplicate rules:
 *  - The duplicate key is date | type | amount | normalized description.
 *  - Identical rows inside one file are treated as separate purchases (occurrence index), so
 *    two real coffees with the same price on the same day both import.
 *  - The Nth identical row in a file is a duplicate if the database already holds at least
 *    N matching transactions. Importing the same file twice therefore skips every row.
 *  - Rows with the same date, type and amount but a different description are flagged as
 *    "possible duplicates" but still included unless the person unticks them.
 */
import Papa from 'papaparse';
import { isValidISODate, parseISODate, toISODate } from './dates';
import { MAX_AMOUNT_MINOR } from './money';
import { categoryKindFor, type AccountType, type Category, type ID, type ISODate, type Transaction } from './types';

export interface ParsedCsv {
  rows: string[][];
  delimiter: string;
  errors: string[];
}

export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^\uFEFF/, '');
  const result = Papa.parse<string[]>(clean, { skipEmptyLines: 'greedy' });
  const rows = (result.data as unknown[]).filter(Array.isArray).map((row) => (row as unknown[]).map((cell) => String(cell ?? '').trim()));
  const errors = result.errors
    .filter((e) => e.code !== 'UndetectableDelimiter')
    .slice(0, 20)
    .map((e) => (typeof e.row === 'number' ? `Line ${e.row + 1}: ${e.message}` : e.message));
  return { rows, delimiter: result.meta.delimiter, errors };
}

// ─── Dates ──────────────────────────────────────────────────────────────────────────────

export type CsvDateFormat = 'ymd' | 'mdy' | 'dmy' | 'ymd-compact' | 'd-mon-y' | 'mon-d-y';

export const DATE_FORMAT_LABELS: Record<CsvDateFormat, string> = {
  ymd: 'Year-month-day (2026-10-31)',
  mdy: 'Month/day/year (10/31/2026)',
  dmy: 'Day/month/year (31/10/2026)',
  'ymd-compact': 'Compact (20261031)',
  'd-mon-y': 'Day month-name year (31 Oct 2026)',
  'mon-d-y': 'Month-name day, year (Oct 31, 2026)',
};

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  janv: 1, fev: 2, fevr: 2, mars: 3, avr: 4, mai: 5, juin: 6, juil: 7, aout: 8, déc: 12, dez: 12, okt: 10, mär: 3,
};

function expandYear(raw: string): number | null {
  if (/^\d{4}$/.test(raw)) return Number(raw);
  if (/^\d{2}$/.test(raw)) {
    const yy = Number(raw);
    return yy <= 69 ? 2000 + yy : 1900 + yy;
  }
  return null;
}

function monthFromName(raw: string): number | null {
  const key = raw.toLowerCase().replace(/\./g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return MONTHS[key] ?? MONTHS[key.slice(0, 3)] ?? null;
}

function build(year: number | null, month: number | null, day: number | null): ISODate | null {
  if (year === null || month === null || day === null) return null;
  if (year < 1970 || year > 2100) return null;
  const iso = toISODate(year, month, day);
  return parseISODate(iso) ? iso : null;
}

function stripTime(raw: string): string {
  return raw
    .trim()
    .replace(/[T\s]+\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(AM|PM)?\s*(Z|[+-]\d{2}:?\d{2})?$/i, '')
    .trim();
}

export function parseCsvDate(raw: string, format: CsvDateFormat): ISODate | null {
  const value = stripTime(raw);
  if (!value) return null;
  let m: RegExpExecArray | null;
  switch (format) {
    case 'ymd':
      m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
      return m ? build(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    case 'mdy':
      m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(value);
      return m ? build(expandYear(m[3]!), Number(m[1]), Number(m[2])) : null;
    case 'dmy':
      m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(value);
      return m ? build(expandYear(m[3]!), Number(m[2]), Number(m[1])) : null;
    case 'ymd-compact':
      m = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
      return m ? build(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    case 'd-mon-y':
      m = /^(\d{1,2})[\s\-/.]+([A-Za-zÀ-ÿ.]{3,9})[\s\-/.,]+(\d{2}|\d{4})$/.exec(value);
      return m ? build(expandYear(m[3]!), monthFromName(m[2]!), Number(m[1])) : null;
    case 'mon-d-y':
      m = /^([A-Za-zÀ-ÿ.]{3,9})[\s\-/.]+(\d{1,2})(?:st|nd|rd|th)?[\s,\-/.]+(\d{2}|\d{4})$/.exec(value);
      return m ? build(expandYear(m[3]!), monthFromName(m[1]!), Number(m[2])) : null;
  }
}

export interface DateFormatGuess {
  format: CsvDateFormat | null;
  /** More than one format reads every sample — the person should confirm. */
  ambiguous: boolean;
  candidates: CsvDateFormat[];
}

const DATE_FORMATS: CsvDateFormat[] = ['ymd', 'mdy', 'dmy', 'ymd-compact', 'd-mon-y', 'mon-d-y'];

export function detectDateFormat(samples: readonly string[], preferDayFirst = false): DateFormatGuess {
  const values = samples.map((s) => s.trim()).filter(Boolean).slice(0, 200);
  if (values.length === 0) return { format: null, ambiguous: false, candidates: [] };
  const scored = DATE_FORMATS.map((format) => ({ format, hits: values.filter((v) => parseCsvDate(v, format) !== null).length })).filter(
    (s) => s.hits > 0,
  );
  if (scored.length === 0) return { format: null, ambiguous: false, candidates: [] };
  const best = Math.max(...scored.map((s) => s.hits));
  const candidates = scored.filter((s) => s.hits === best).map((s) => s.format);
  let format = candidates[0] ?? null;
  if (candidates.includes('mdy') && candidates.includes('dmy')) format = preferDayFirst ? 'dmy' : 'mdy';
  return { format, ambiguous: candidates.length > 1, candidates };
}

// ─── Amounts ────────────────────────────────────────────────────────────────────────────

export type DecimalSeparator = '.' | ',';

export type CsvAmountResult =
  | { ok: true; empty: true }
  | { ok: true; empty: false; minor: number; marker: 'CR' | 'DR' | null }
  | { ok: false; error: string };

/**
 * Parse a CSV money cell into signed minor units. Handles currency symbols, thousands
 * separators, parentheses or trailing minus for negatives, and CR/DR suffixes.
 */
export function parseCsvAmount(raw: string, decimalSeparator: DecimalSeparator = '.'): CsvAmountResult {
  let s = raw.replace(/[\u00A0\u202F]/g, ' ').trim();
  if (s === '' || s === '-' || s === '--') return { ok: true, empty: true };
  let negative = false;
  let marker: 'CR' | 'DR' | null = null;
  const markerMatch = /\s*\b(CR|DR)\.?$/i.exec(s);
  if (markerMatch) {
    marker = markerMatch[1]!.toUpperCase() as 'CR' | 'DR';
    s = s.slice(0, markerMatch.index).trim();
  }
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/^(CAD|USD|EUR|GBP|AUD|C\$|US\$|CA\$)\s*/i, '').replace(/\s*(CAD|USD|EUR|GBP|AUD)$/i, '');
  s = s.replace(/[$€£¥₹]/g, '').trim();
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1).trim();
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  if (decimalSeparator === ',') s = s.replace(/[.\s']/g, '').replace(',', '.');
  else s = s.replace(/[,\s']/g, '');
  const match = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) return { ok: false, error: `“${raw}” isn’t a recognizable amount.` };
  let fraction = match[2] ?? '';
  if (fraction.length > 2) {
    if (/^0+$/.test(fraction.slice(2))) fraction = fraction.slice(0, 2);
    else return { ok: false, error: `“${raw}” has more than two decimal places.` };
  }
  const minor = Number(match[1]) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) return { ok: false, error: `“${raw}” is too large.` };
  return { ok: true, empty: false, minor: negative ? -minor : minor, marker };
}

// ─── Mapping ────────────────────────────────────────────────────────────────────────────

export type MappableField = 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'type' | 'category' | 'notes';
export type ColumnMapping = Record<MappableField, number | null>;

export const EMPTY_MAPPING: ColumnMapping = { date: null, description: null, amount: null, debit: null, credit: null, type: null, category: null, notes: null };

export type AmountConvention = 'negative-is-expense' | 'positive-is-expense' | 'debit-credit' | 'type-column' | 'all-expenses' | 'all-income';

export const AMOUNT_CONVENTION_LABELS: Record<AmountConvention, string> = {
  'negative-is-expense': 'Negative amounts are expenses, positive are income (most bank accounts)',
  'positive-is-expense': 'Positive amounts are expenses, negative are payments or refunds (many credit cards)',
  'debit-credit': 'Separate debit (money out) and credit (money in) columns',
  'type-column': 'A type column says income or expense; amounts are treated as positive',
  'all-expenses': 'Every row is an expense',
  'all-income': 'Every row is income',
};

const FIELD_PATTERNS: Array<[MappableField, RegExp]> = [
  ['date', /^(transaction |trans\.? |posted |posting |booking |value )?date$|^date|posted|posting date/],
  ['type', /^type$|transaction type|^dr\/cr$|^cr\/dr$|debit\/credit|^direction$/],
  ['debit', /debit|withdrawal|money out|paid out|outflow|spent/],
  ['credit', /credit|deposit|money in|paid in|inflow|received/],
  ['amount', /^signed amount$|^amount|amount$|^value$|^sum$|montant/],
  ['description', /description|merchant|payee|details|narrative|^name$|transaction$|libellé/],
  ['category', /category|catégorie/],
  ['notes', /^notes?$|memo|comment|reference/],
];

/** Guess which column holds which field from header names. */
export function guessMapping(headers: readonly string[]): ColumnMapping {
  const mapping: ColumnMapping = { ...EMPTY_MAPPING };
  const used = new Set<number>();
  const normalized = headers.map((h) => h.toLowerCase().trim());
  // Prefer an exact "signed amount" column when both exist (ClearSpend's own export).
  const signed = normalized.findIndex((h) => h === 'signed amount');
  if (signed >= 0) {
    mapping.amount = signed;
    used.add(signed);
  }
  for (const [field, pattern] of FIELD_PATTERNS) {
    if (mapping[field] !== null) continue;
    const index = normalized.findIndex((h, i) => !used.has(i) && pattern.test(h));
    if (index >= 0) {
      mapping[field] = index;
      used.add(index);
    }
  }
  return mapping;
}

export function guessConvention(mapping: ColumnMapping): AmountConvention {
  if (mapping.type !== null) return 'type-column';
  if (mapping.amount === null && mapping.debit !== null) return 'debit-credit';
  return 'negative-is-expense';
}

/** True when the first row looks like column names rather than data. */
export function looksLikeHeader(firstRow: readonly string[]): boolean {
  if (firstRow.length === 0) return false;
  const dataLike = firstRow.filter((cell) => {
    if (!cell) return false;
    const amount = parseCsvAmount(cell);
    if (amount.ok && !amount.empty) return true;
    return DATE_FORMATS.some((f) => parseCsvDate(cell, f) !== null);
  }).length;
  return dataLike === 0;
}

// ─── Row building ───────────────────────────────────────────────────────────────────────

export function normalizeDescription(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function duplicateKey(t: Pick<Transaction, 'date' | 'type' | 'amountMinor' | 'description'>): string {
  return `${t.date}|${t.type}|${t.amountMinor}|${normalizeDescription(t.description)}`;
}

function looseKey(t: Pick<Transaction, 'date' | 'type' | 'amountMinor'>): string {
  return `${t.date}|${t.type}|${t.amountMinor}`;
}

type DuplicateCandidate = Pick<Transaction, 'date' | 'type' | 'amountMinor' | 'description'>;

export interface DuplicateMatcher {
  /**
   * Find an existing transaction this row duplicates and claim it, so it can't also match a
   * later row. Checks the stored import fingerprint first (so an imported transaction that was
   * edited afterwards is still recognized), then date + type + amount + description.
   */
  claim(candidate: DuplicateCandidate, fingerprint: string): Transaction | null;
  /** Same date, type and amount but a different description or account — worth a warning. */
  looseMatch(candidate: DuplicateCandidate, excludeId: ID | null): Transaction | null;
}

/**
 * Duplicate matching shared by the import preview and the final commit. A transaction only
 * counts as the same one when its account is compatible: the same account, or either side
 * without an account (e.g. a manual entry).
 */
export function createDuplicateMatcher(existing: readonly Transaction[], accountId: ID | null | undefined): DuplicateMatcher {
  const compatible = (t: Transaction) => !accountId || !t.accountId || t.accountId === accountId;
  const byKey = new Map<string, Transaction[]>();
  const byFingerprint = new Map<string, Transaction[]>();
  const byLoose = new Map<string, Transaction[]>();
  const push = (map: Map<string, Transaction[]>, key: string, t: Transaction) => {
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  };
  for (const t of existing) {
    if (t.type === 'transfer') continue;
    push(byLoose, looseKey(t), t);
    if (!compatible(t)) continue;
    push(byKey, duplicateKey(t), t);
    if (t.importFingerprint) push(byFingerprint, t.importFingerprint, t);
  }
  const claimed = new Set<ID>();
  const firstUnclaimed = (list: Transaction[] | undefined) => list?.find((t) => !claimed.has(t.id)) ?? null;
  return {
    claim(candidate, fingerprint) {
      const match = firstUnclaimed(byFingerprint.get(fingerprint)) ?? firstUnclaimed(byKey.get(duplicateKey(candidate)));
      if (match) claimed.add(match.id);
      return match;
    },
    looseMatch(candidate, excludeId) {
      const key = duplicateKey(candidate);
      return (byLoose.get(looseKey(candidate)) ?? []).find((t) => t.id !== excludeId && !claimed.has(t.id) && (duplicateKey(t) !== key || !compatible(t))) ?? null;
    },
  };
}

const CARD_PAYMENT_RECEIVED = /\b(payment|paiement|pymt|pmt)\b.*\b(thank|merci|received|re[cç]u)|\bthank you\b|\bautopay\b/i;
const CARD_PAYMENT_SENT = /\b(visa|mastercard|master card|amex|american express|credit card|carte de cr[eé]dit)\b.*\b(payment|paiement|pymt|pmt)\b|\b(payment|paiement|pymt|pmt)\b.*\b(visa|mastercard|amex|credit card)\b/i;
const OWN_TRANSFER = /\b(transfer to|xfer to|tfr to|transfer from|to savings|from savings|savings transfer|virement)\b/i;

export interface ImportOptions {
  hasHeader: boolean;
  mapping: ColumnMapping;
  dateFormat: CsvDateFormat;
  convention: AmountConvention;
  decimalSeparator: DecimalSeparator;
  /** Maps normalized category labels from the file to category ids (null = uncategorized). */
  categoryMap: Record<string, ID | null>;
  /** Suggest categories from past transactions with the same description. */
  useHistoryForCategories: boolean;
  /** Account the rows will be added to. Duplicates are only matched within compatible accounts. */
  accountId?: ID | null;
  /** Type of that account; used to spot card payments in credit-card files. */
  accountType?: AccountType | null;
}

export type RowStatus = 'ready' | 'duplicate' | 'error';

export interface ImportRow {
  /** 1-based line number in the original file. */
  line: number;
  cells: string[];
  status: RowStatus;
  errors: string[];
  warnings: string[];
  date: ISODate | null;
  description: string;
  amountMinor: number | null;
  type: 'income' | 'expense' | 'refund' | null;
  categoryId: ID | null;
  categorySource: 'file' | 'history' | 'none';
  notes: string;
  fingerprint: string | null;
  duplicateOfId: ID | null;
  possibleDuplicateOfId: ID | null;
  /** Whether this row will be imported. Errors can never be included. */
  include: boolean;
}

export interface ImportContext {
  existing: readonly Transaction[];
  categories: readonly Category[];
  /** When given, rows dated after this day get a warning (bank exports rarely contain future dates). */
  today?: ISODate;
}

const cell = (cells: readonly string[], index: number | null): string => (index === null ? '' : (cells[index] ?? '').trim());

export function categoryLabelKey(label: string): string {
  return label.trim().toLowerCase();
}

/** Distinct, non-empty category labels found in the mapped category column. */
export function distinctCategoryLabels(rows: readonly string[][], options: Pick<ImportOptions, 'hasHeader' | 'mapping'>): string[] {
  if (options.mapping.category === null) return [];
  const labels = new Map<string, string>();
  for (const row of options.hasHeader ? rows.slice(1) : rows) {
    const value = cell(row, options.mapping.category);
    if (value) labels.set(categoryLabelKey(value), value);
  }
  return [...labels.values()].sort((a, b) => a.localeCompare(b));
}

/** Auto-match file category labels to existing categories by name (case-insensitive). */
export function autoMatchCategories(labels: readonly string[], categories: readonly Category[]): Record<string, ID | null> {
  const byName = new Map(categories.filter((c) => !c.archived).map((c) => [c.name.toLowerCase(), c.id]));
  const result: Record<string, ID | null> = {};
  for (const label of labels) result[categoryLabelKey(label)] = byName.get(label.trim().toLowerCase()) ?? null;
  return result;
}

function historyCategories(existing: readonly Transaction[]): Map<string, ID> {
  const counts = new Map<string, Map<ID, number>>();
  for (const t of existing) {
    if (!t.categoryId || t.type === 'transfer') continue;
    const key = `${t.type}|${normalizeDescription(t.description)}`;
    let inner = counts.get(key);
    if (!inner) counts.set(key, (inner = new Map()));
    inner.set(t.categoryId, (inner.get(t.categoryId) ?? 0) + 1);
  }
  const best = new Map<string, ID>();
  for (const [key, inner] of counts) {
    const top = [...inner.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) best.set(key, top[0]);
  }
  return best;
}

function resolveType(
  row: readonly string[],
  options: ImportOptions,
  errors: string[],
): { type: 'income' | 'expense' | 'refund'; amountMinor: number } | null {
  const { mapping, convention, decimalSeparator } = options;
  if (convention === 'debit-credit') {
    const debit = parseCsvAmount(cell(row, mapping.debit), decimalSeparator);
    const credit = parseCsvAmount(cell(row, mapping.credit), decimalSeparator);
    if (!debit.ok) errors.push(debit.error);
    if (!credit.ok) errors.push(credit.error);
    if (!debit.ok || !credit.ok) return null;
    const debitValue = debit.empty ? 0 : Math.abs(debit.minor);
    const creditValue = credit.empty ? 0 : Math.abs(credit.minor);
    if (debitValue > 0 && creditValue > 0) {
      errors.push('Both the debit and credit columns have values.');
      return null;
    }
    if (debitValue === 0 && creditValue === 0) {
      errors.push(debit.empty && credit.empty ? 'Missing amount.' : 'Amount is zero.');
      return null;
    }
    return debitValue > 0 ? { type: 'expense', amountMinor: debitValue } : { type: 'income', amountMinor: creditValue };
  }

  // Check the type first: transfers have no signed amount in ClearSpend exports, and the
  // person deserves the real reason rather than "missing amount".
  if (convention === 'type-column' && cell(row, mapping.type).toLowerCase() === 'transfer') {
    errors.push('Transfers can’t be imported from CSV. Restore a JSON backup to bring back transfers.');
    return null;
  }

  const amount = parseCsvAmount(cell(row, mapping.amount), decimalSeparator);
  if (!amount.ok) {
    errors.push(amount.error);
    return null;
  }
  if (amount.empty) {
    errors.push('Missing amount.');
    return null;
  }
  if (amount.minor === 0) {
    errors.push('Amount is zero.');
    return null;
  }
  const abs = Math.abs(amount.minor);

  if (convention === 'type-column') {
    const raw = cell(row, mapping.type).toLowerCase();
    if (/^(income|credit|cr|deposit|in)$/.test(raw)) return { type: 'income', amountMinor: abs };
    if (/^(expense|debit|dr|withdrawal|out|purchase)$/.test(raw)) return { type: 'expense', amountMinor: abs };
    if (/^(refund|return|remboursement)$/.test(raw)) return { type: 'refund', amountMinor: abs };
    if (raw === 'transfer') {
      errors.push('Transfers can’t be imported from CSV. Restore a JSON backup to bring back transfers.');
      return null;
    }
    errors.push(raw ? `Unknown type “${cell(row, mapping.type)}”.` : 'Missing type.');
    return null;
  }
  if (convention === 'all-expenses') return { type: 'expense', amountMinor: abs };
  if (convention === 'all-income') return { type: 'income', amountMinor: abs };
  if (amount.marker === 'CR') return { type: 'income', amountMinor: abs };
  if (amount.marker === 'DR') return { type: 'expense', amountMinor: abs };
  const isExpense = convention === 'negative-is-expense' ? amount.minor < 0 : amount.minor > 0;
  return { type: isExpense ? 'expense' : 'income', amountMinor: abs };
}

/** Validate mapping completeness before building rows. Returns a list of problems. */
export function validateMapping(options: Pick<ImportOptions, 'mapping' | 'convention'>): string[] {
  const problems: string[] = [];
  const { mapping, convention } = options;
  if (mapping.date === null) problems.push('Choose the column that holds the date.');
  if (mapping.description === null) problems.push('Choose the column that holds the description or merchant.');
  if (convention === 'debit-credit') {
    if (mapping.debit === null || mapping.credit === null) problems.push('Choose both the debit and credit columns.');
  } else if (mapping.amount === null) {
    problems.push('Choose the column that holds the amount.');
  }
  if (convention === 'type-column' && mapping.type === null) problems.push('Choose the column that holds the transaction type.');
  return problems;
}

export function buildImportRows(rows: readonly string[][], options: ImportOptions, context: ImportContext): ImportRow[] {
  const dataRows = options.hasHeader ? rows.slice(1) : rows;
  const lineOffset = options.hasHeader ? 2 : 1;
  const categoriesById = new Map(context.categories.map((c) => [c.id, c]));
  const history = options.useHistoryForCategories ? historyCategories(context.existing) : new Map<string, ID>();

  const matcher = createDuplicateMatcher(context.existing, options.accountId);
  const occurrences = new Map<string, number>();
  const firstLineForKey = new Map<string, number>();

  return dataRows.map((cells, i) => {
    const line = i + lineOffset;
    const errors: string[] = [];
    const warnings: string[] = [];

    const rawDate = cell(cells, options.mapping.date);
    let date: ISODate | null = null;
    if (!rawDate) errors.push('Missing date.');
    else {
      date = parseCsvDate(rawDate, options.dateFormat);
      if (!date || !isValidISODate(date)) {
        errors.push(`“${rawDate}” isn’t a valid date in the chosen format.`);
        date = null;
      } else if (context.today && date > context.today) {
        warnings.push('This date is in the future. Check the date format if that’s unexpected.');
      }
    }

    let description = cell(cells, options.mapping.description).replace(/\s+/g, ' ');
    if (description.length > 200) {
      description = description.slice(0, 200);
      warnings.push('Description shortened to 200 characters.');
    }
    if (!description) {
      description = 'No description';
      warnings.push('The description was empty, so it was set to “No description”.');
    }

    let resolved = resolveType(cells, options, errors);
    // On a credit card, money coming in is a refund (it reduces spending) or a card payment
    // (a transfer, handled below) — almost never income.
    if (resolved?.type === 'income' && options.accountType === 'credit' && options.convention !== 'type-column' && !CARD_PAYMENT_RECEIVED.test(description)) {
      resolved = { type: 'refund', amountMinor: resolved.amountMinor };
    }
    const notes = cell(cells, options.mapping.notes).slice(0, 2000);

    let categoryId: ID | null = null;
    let categorySource: ImportRow['categorySource'] = 'none';
    if (resolved) {
      const label = cell(cells, options.mapping.category);
      if (label) {
        const mapped = options.categoryMap[categoryLabelKey(label)] ?? null;
        const category = mapped ? categoriesById.get(mapped) : undefined;
        if (category && category.kind === categoryKindFor(resolved.type)) {
          categoryId = category.id;
          categorySource = 'file';
        } else if (category) {
          warnings.push(`“${category.name}” is an ${category.kind} category, so this ${resolved.type} was left uncategorized.`);
        }
      }
      if (!categoryId) {
        const fromHistory = history.get(`${resolved.type}|${normalizeDescription(description)}`);
        if (fromHistory && categoriesById.get(fromHistory)?.archived === false) {
          categoryId = fromHistory;
          categorySource = 'history';
        }
      }
    }

    let fingerprint: string | null = null;
    let duplicateOfId: ID | null = null;
    let possibleDuplicateOfId: ID | null = null;
    if (errors.length === 0 && date && resolved) {
      const candidate = { date, type: resolved.type, amountMinor: resolved.amountMinor, description };
      const key = duplicateKey(candidate);
      const occurrence = occurrences.get(key) ?? 0;
      occurrences.set(key, occurrence + 1);
      fingerprint = `${key}#${occurrence}`;
      if (occurrence > 0) {
        warnings.push(`Identical to line ${firstLineForKey.get(key)} in this file. Both are kept because the file lists them separately.`);
      } else {
        firstLineForKey.set(key, line);
      }
      const match = matcher.claim(candidate, fingerprint);
      if (match) {
        duplicateOfId = match.id;
      } else {
        const loose = matcher.looseMatch(candidate, null);
        if (loose) {
          possibleDuplicateOfId = loose.id;
          warnings.push(`Same date and amount as an existing transaction (“${loose.description}”). Untick it if it’s the same purchase.`);
        }
      }
    }

    // Money moving between your own accounts isn't income or spending. These can't be told
    // apart with certainty from a CSV, so ClearSpend explains and lets the person decide.
    let suggestSkip = false;
    if (resolved && errors.length === 0) {
      if (resolved.type === 'income' && options.accountType === 'credit' && CARD_PAYMENT_RECEIVED.test(description)) {
        suggestSkip = true;
        warnings.push('Looks like a payment to this card. Card payments are transfers, not income, so this row is unticked. Tick it only if it really was income.');
      } else if (resolved.type === 'expense' && CARD_PAYMENT_SENT.test(description)) {
        warnings.push('Looks like a credit-card payment. If you also track that card’s purchases, untick this or record it as a transfer, so the purchases aren’t counted twice.');
      } else if (OWN_TRANSFER.test(description)) {
        warnings.push('Looks like money moved between your own accounts. Transfers aren’t income or spending — untick it, or record it as a transfer, unless it went to someone else.');
      }
    }

    const status: RowStatus = errors.length > 0 ? 'error' : duplicateOfId ? 'duplicate' : 'ready';
    return {
      line,
      cells: [...cells],
      status,
      errors,
      warnings,
      date,
      description,
      amountMinor: resolved?.amountMinor ?? null,
      type: resolved?.type ?? null,
      categoryId,
      categorySource,
      notes,
      fingerprint,
      duplicateOfId,
      possibleDuplicateOfId,
      include: status === 'ready' && !suggestSkip,
    };
  });
}

export interface ImportSummary {
  total: number;
  ready: number;
  duplicates: number;
  errors: number;
  willImport: number;
  willSkip: number;
}

export function summarizeRows(rows: readonly ImportRow[]): ImportSummary {
  const ready = rows.filter((r) => r.status === 'ready').length;
  const duplicates = rows.filter((r) => r.status === 'duplicate').length;
  const errors = rows.filter((r) => r.status === 'error').length;
  const willImport = rows.filter((r) => r.include && r.status !== 'error').length;
  return { total: rows.length, ready, duplicates, errors, willImport, willSkip: rows.length - errors - willImport };
}
