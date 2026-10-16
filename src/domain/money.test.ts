import { describe, expect, it } from 'vitest';
import { formatMoney, minorToDecimalString, parseAmountInput, percentOf, prorate } from './money';

describe('parseAmountInput', () => {
  it.each([
    ['12', 1200],
    ['12.5', 1250],
    ['12.50', 1250],
    ['0.01', 1],
    ['1,234.56', 123456],
    ['$ 99.99', 9999],
    [' 7 ', 700],
  ])('parses %s as %d minor units', (raw, expected) => {
    expect(parseAmountInput(raw)).toEqual({ ok: true, minor: expected });
  });

  it.each([
    ['', 'Enter an amount.'],
    ['abc', 'Enter a number, like 24.99.'],
    ['-5', 'Enter a positive amount'],
    ['1.234', 'Use at most 2 decimal places.'],
    ['0', 'The amount must be greater than zero.'],
    ['0.00', 'The amount must be greater than zero.'],
    ['12.3.4', 'Enter a number'],
    ['99999999999999', 'too large'],
  ])('rejects %j', (raw, message) => {
    const result = parseAmountInput(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });

  it('avoids floating-point drift (0.1 + 0.2 style inputs)', () => {
    const a = parseAmountInput('0.10');
    const b = parseAmountInput('0.20');
    expect(a.ok && b.ok && a.minor + b.minor).toBe(30);
  });
});

describe('formatMoney', () => {
  it('formats CAD in en-CA', () => {
    expect(formatMoney(123456, 'CAD', 'en-CA')).toBe('$1,234.56');
    expect(formatMoney(-5000, 'CAD', 'en-CA')).toBe('-$50.00');
    expect(formatMoney(0, 'CAD', 'en-CA')).toBe('$0.00');
  });

  it('respects the selected currency and locale', () => {
    expect(formatMoney(123456, 'USD', 'en-US')).toBe('$1,234.56');
    expect(formatMoney(123456, 'EUR', 'de-DE')).toMatch(/1\.234,56\s€/);
    expect(formatMoney(123456, 'CAD', 'fr-CA')).toMatch(/1\s?234,56\s\$/);
  });

  it('can show signs and compact whole amounts', () => {
    expect(formatMoney(2500, 'CAD', 'en-CA', { signed: true })).toBe('+$25.00');
    expect(formatMoney(2500, 'CAD', 'en-CA', { compact: true })).toBe('$25');
    expect(formatMoney(2550, 'CAD', 'en-CA', { compact: true })).toBe('$25.50');
  });
});

describe('minorToDecimalString', () => {
  it('produces exact decimals', () => {
    expect(minorToDecimalString(123456)).toBe('1234.56');
    expect(minorToDecimalString(-5)).toBe('-0.05');
    expect(minorToDecimalString(0)).toBe('0.00');
  });
  it('refuses non-integers', () => {
    expect(() => minorToDecimalString(1.5)).toThrow();
  });
});

describe('percentOf / prorate', () => {
  it('computes one-decimal percentages', () => {
    expect(percentOf(14500, 20000)).toBe(72.5);
    expect(percentOf(1, 3)).toBe(33.3);
    expect(percentOf(5, 0)).toBeNull();
  });
  it('prorates with integer rounding', () => {
    expect(prorate(20000, 7, 31)).toBe(4516);
    expect(prorate(20000, 0, 0)).toBe(0);
  });
});
