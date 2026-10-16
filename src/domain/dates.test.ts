import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsClamped,
  daysInMonth,
  daysRemainingInMonth,
  formatDate,
  isValidISODate,
  monthElapsedFraction,
  monthRange,
  monthsBetween,
  shiftMonth,
  startOfWeek,
} from './dates';

describe('month boundaries', () => {
  it('knows month lengths including leap years', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2026, 9)).toBe(30);
    expect(daysInMonth(2026, 10)).toBe(31);
  });

  it('builds inclusive month ranges', () => {
    expect(monthRange('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('shifts months across years', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-10', -14)).toBe('2025-08');
    expect(monthsBetween('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });
});

describe('addMonthsClamped', () => {
  it('clamps to shorter months', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2026-03-31', 1)).toBe('2026-04-30');
  });
  it('returns to the anchor day after a short month', () => {
    expect(addMonthsClamped('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addMonthsClamped('2026-04-30', 1, 31)).toBe('2026-05-31');
  });
  it('handles leap-day anniversaries', () => {
    expect(addMonthsClamped('2028-02-29', 12, 29)).toBe('2029-02-28');
    expect(addMonthsClamped('2031-02-28', 12, 29)).toBe('2032-02-29');
  });
  it('goes backwards too', () => {
    expect(addMonthsClamped('2026-03-31', -1, 31)).toBe('2026-02-28');
  });
});

describe('day arithmetic and weeks', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('finds the start of the week', () => {
    // 2026-10-15 is a Thursday.
    expect(startOfWeek('2026-10-15', 1)).toBe('2026-10-12');
    expect(startOfWeek('2026-10-15', 0)).toBe('2026-10-11');
    expect(startOfWeek('2026-10-12', 1)).toBe('2026-10-12');
  });
});

describe('month progress', () => {
  it('measures elapsed fraction', () => {
    expect(monthElapsedFraction('2026-09', '2026-09-15')).toBeCloseTo(0.5);
    expect(monthElapsedFraction('2026-09', '2026-10-01')).toBe(1);
    expect(monthElapsedFraction('2026-11', '2026-10-01')).toBe(0);
    expect(daysRemainingInMonth('2026-10', '2026-10-21')).toBe(10);
    expect(daysRemainingInMonth('2026-10', '2026-10-31')).toBe(0);
  });
});

describe('validation and formatting', () => {
  it('rejects impossible dates', () => {
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2028-02-29')).toBe(true);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('2026-1-01')).toBe(false);
    expect(isValidISODate(undefined)).toBe(false);
  });
  it('formats according to preference without time-zone shifts', () => {
    expect(formatDate('2026-10-31', 'iso', 'en-CA')).toBe('2026-10-31');
    expect(formatDate('2026-10-31', 'dmy', 'en-CA')).toBe('31/10/2026');
    expect(formatDate('2026-10-31', 'mdy', 'en-CA')).toBe('10/31/2026');
    expect(formatDate('2026-01-01', 'medium', 'en-CA')).toBe('Jan 1, 2026');
  });
});
