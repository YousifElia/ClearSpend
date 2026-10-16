/**
 * Money helpers. Amounts are integer minor units (cents). Floating point is only used at
 * the very edge, when handing a value to Intl.NumberFormat for display.
 */

export interface CurrencyOption {
  code: string;
  name: string;
}

/** Supported display currencies. All use two decimal places (see docs/FINANCIAL_RULES.md). */
export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: 'CAD', name: 'Canadian dollar' },
  { code: 'USD', name: 'US dollar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'GBP', name: 'British pound' },
  { code: 'AUD', name: 'Australian dollar' },
  { code: 'NZD', name: 'New Zealand dollar' },
  { code: 'CHF', name: 'Swiss franc' },
  { code: 'SEK', name: 'Swedish krona' },
  { code: 'NOK', name: 'Norwegian krone' },
  { code: 'DKK', name: 'Danish krone' },
  { code: 'MXN', name: 'Mexican peso' },
  { code: 'INR', name: 'Indian rupee' },
  { code: 'SGD', name: 'Singapore dollar' },
  { code: 'HKD', name: 'Hong Kong dollar' },
  { code: 'ZAR', name: 'South African rand' },
  { code: 'BRL', name: 'Brazilian real' },
  { code: 'PLN', name: 'Polish złoty' },
  { code: 'AED', name: 'UAE dirham' },
];

export const MINOR_UNIT_DIGITS = 2;
const MINOR_FACTOR = 10 ** MINOR_UNIT_DIGITS;
/** Upper bound for a single amount: 1 billion in major units. */
export const MAX_AMOUNT_MINOR = 1_000_000_000 * MINOR_FACTOR;

export type AmountParseResult = { ok: true; minor: number } | { ok: false; error: string };

/**
 * Normalize the separators in a typed amount to a plain "1234.56" form, or return null when
 * the separators are ambiguous. Handles both conventions:
 *   "1,234.56" / "1 234.56" (period decimal) and "1.234,56" / "1 234,56" / "24,50" (comma decimal).
 * A single comma followed by one or two digits is a decimal comma; groups of exactly three
 * digits are thousands. Anything else (e.g. "1,2,3") is rejected rather than guessed.
 */
function normalizeSeparators(value: string): string | null {
  const lastComma = value.lastIndexOf(',');
  const lastDot = value.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // Whichever separator comes last is the decimal mark.
    return lastComma > lastDot ? value.replace(/\./g, '').replace(',', '.') : value.replace(/,/g, '');
  }
  if (lastComma >= 0) {
    const commas = value.split(',').length - 1;
    if (commas === 1 && value.length - lastComma - 1 <= 2) return value.replace(',', '.');
    return /^\d{1,3}(,\d{3})+$/.test(value) ? value.replace(/,/g, '') : null;
  }
  if (value.split('.').length - 1 > 1) return /^\d{1,3}(\.\d{3})+$/.test(value) ? value.replace(/\./g, '') : null;
  return value;
}

/**
 * Parse an amount typed by a person into positive minor units.
 * Accepts "12", "12.5", "1,234.56", "$1,234.56", "24,50", "1 234,56" and " 12 ".
 */
export function parseAmountInput(raw: string): AmountParseResult {
  const stripped = raw.trim().replace(/[\s\u00A0\u202F'$€£]/g, '');
  if (stripped === '') return { ok: false, error: 'Enter an amount.' };
  if (stripped.startsWith('-')) {
    return { ok: false, error: 'Enter a positive amount. Choose the type to set the direction.' };
  }
  const normalized = normalizeSeparators(stripped);
  if (normalized === null) return { ok: false, error: 'Enter a number, like 24.99.' };
  const cleaned = normalized.startsWith('.') ? `0${normalized}` : normalized;
  const match = /^(\d+)(?:\.(\d*))?$/.exec(cleaned);
  if (!match) return { ok: false, error: 'Enter a number, like 24.99.' };
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > MINOR_UNIT_DIGITS) {
    return { ok: false, error: `Use at most ${MINOR_UNIT_DIGITS} decimal places.` };
  }
  const minor = Number(whole) * MINOR_FACTOR + Number(fraction.padEnd(MINOR_UNIT_DIGITS, '0') || '0');
  if (!Number.isSafeInteger(minor)) return { ok: false, error: 'That amount is too large.' };
  if (minor <= 0) return { ok: false, error: 'The amount must be greater than zero.' };
  if (minor > MAX_AMOUNT_MINOR) return { ok: false, error: 'That amount is too large.' };
  return { ok: true, minor };
}

/** Exact decimal string for a minor-unit amount, e.g. -123456 → "-1234.56". */
export function minorToDecimalString(minor: number): string {
  if (!Number.isInteger(minor)) throw new Error('Amount must be an integer number of minor units');
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / MINOR_FACTOR);
  const fraction = String(abs % MINOR_FACTOR).padStart(MINOR_UNIT_DIGITS, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/** Value for an <input> when editing an existing amount: 2500 → "25.00". */
export function minorToInputValue(minor: number): string {
  return minorToDecimalString(minor);
}

const formatterCache = new Map<string, Intl.NumberFormat>();

function getFormatter(currency: string, locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${currency}|${locale}|${JSON.stringify(options)}`;
  let formatter = formatterCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { style: 'currency', currency, ...options });
    formatterCache.set(key, formatter);
  }
  return formatter;
}

export interface FormatMoneyOptions {
  /** Show + for positive values. */
  signed?: boolean;
  /** Drop cents for whole amounts (used on dense chart labels). */
  compact?: boolean;
}

export function formatMoney(minor: number, currency: string, locale: string, options: FormatMoneyOptions = {}): string {
  const fractionDigits = options.compact && minor % MINOR_FACTOR === 0 ? 0 : MINOR_UNIT_DIGITS;
  const formatter = getFormatter(currency, locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    signDisplay: options.signed ? 'exceptZero' : 'auto',
  });
  return formatter.format(minor / MINOR_FACTOR);
}

/** Short axis label such as "$1.2K". */
export function formatMoneyShort(minor: number, currency: string, locale: string): string {
  const formatter = getFormatter(currency, locale, { notation: 'compact', maximumFractionDigits: 1 });
  return formatter.format(minor / MINOR_FACTOR);
}

export function sumMinor(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/** Percentage with one decimal place, or null when the whole is zero. 145/200 → 72.5 */
export function percentOf(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

export function formatPercent(value: number | null, locale: string): string {
  if (value === null) return '—';
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)}%`;
}

/** Proportional share of an integer amount, rounded to the nearest minor unit. */
export function prorate(minor: number, numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((minor * numerator) / denominator);
}
