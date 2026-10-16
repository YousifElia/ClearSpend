/**
 * Calendar-date helpers working on `YYYY-MM-DD` strings. Dates never carry a time zone, so a
 * purchase on the 31st stays on the 31st regardless of where the app is opened.
 */
import type { DateFormatPreference, ISODate, MonthKey } from './types';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY = /^(\d{4})-(\d{2})$/;

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 30;
}

export function toISODate(year: number, month: number, day: number): ISODate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseISODate(value: string): DateParts | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function isValidISODate(value: unknown): value is ISODate {
  return typeof value === 'string' && parseISODate(value) !== null;
}

function partsOrThrow(value: ISODate): DateParts {
  const parts = parseISODate(value);
  if (!parts) throw new Error(`Invalid date: ${value}`);
  return parts;
}

export function todayISO(now: Date = new Date()): ISODate {
  return toISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** The local calendar date of an ISO timestamp (timestamps are stored in UTC). */
export function localDateOf(timestamp: string): ISODate {
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime()) ? timestamp.slice(0, 10) : todayISO(parsed);
}

export function monthKeyOf(date: ISODate): MonthKey {
  return date.slice(0, 7);
}

export function isValidMonthKey(value: unknown): value is MonthKey {
  if (typeof value !== 'string') return false;
  const match = MONTH_KEY.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function parseMonthKey(key: MonthKey): { year: number; month: number } {
  const match = MONTH_KEY.exec(key);
  if (!match) throw new Error(`Invalid month: ${key}`);
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function currentMonthKey(now: Date = new Date()): MonthKey {
  return monthKeyOf(todayISO(now));
}

export interface DateRange {
  start: ISODate;
  end: ISODate; // inclusive
}

export function monthRange(key: MonthKey): DateRange {
  const { year, month } = parseMonthKey(key);
  return { start: toISODate(year, month, 1), end: toISODate(year, month, daysInMonth(year, month)) };
}

export function daysInMonthKey(key: MonthKey): number {
  const { year, month } = parseMonthKey(key);
  return daysInMonth(year, month);
}

export function shiftMonth(key: MonthKey, delta: number): MonthKey {
  const { year, month } = parseMonthKey(key);
  const index = year * 12 + (month - 1) + delta;
  const newYear = Math.floor(index / 12);
  const newMonth = (index % 12) + 1;
  return `${String(newYear).padStart(4, '0')}-${String(newMonth).padStart(2, '0')}`;
}

/** Months from `from` to `to`, inclusive, oldest first. */
export function monthsBetween(from: MonthKey, to: MonthKey): MonthKey[] {
  const result: MonthKey[] = [];
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 1200) {
    result.push(cursor);
    cursor = shiftMonth(cursor, 1);
    guard += 1;
  }
  return result;
}

export function inRange(date: ISODate, range: DateRange): boolean {
  return date >= range.start && date <= range.end;
}

function toUTCms(value: ISODate): number {
  const { year, month, day } = partsOrThrow(value);
  return Date.UTC(year, month - 1, day);
}

function fromUTCms(ms: number): ISODate {
  const d = new Date(ms);
  return toISODate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromUTCms(toUTCms(date) + days * 86_400_000);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((toUTCms(b) - toUTCms(a)) / 86_400_000);
}

/**
 * Add calendar months, clamping to the end of shorter months. `anchorDay` keeps a schedule
 * on its original day: Jan 31 + 1 month → Feb 28 (or 29), and Feb 28 + 1 month with anchor
 * 31 → Mar 31.
 */
export function addMonthsClamped(date: ISODate, months: number, anchorDay?: number): ISODate {
  const { year, month, day } = partsOrThrow(date);
  const index = year * 12 + (month - 1) + months;
  const newYear = Math.floor(index / 12);
  const newMonth = (index % 12) + 1;
  const wanted = anchorDay ?? day;
  return toISODate(newYear, newMonth, Math.min(wanted, daysInMonth(newYear, newMonth)));
}

/** Day of week, 0 = Sunday. */
export function dayOfWeek(date: ISODate): number {
  return new Date(toUTCms(date)).getUTCDay();
}

export function startOfWeek(date: ISODate, weekStartsOn: 0 | 1): ISODate {
  const offset = (dayOfWeek(date) - weekStartsOn + 7) % 7;
  return addDays(date, -offset);
}

export function weekRange(weekStart: ISODate): DateRange {
  return { start: weekStart, end: addDays(weekStart, 6) };
}

/**
 * Fraction of a month that has elapsed as of `today`, counting today as elapsed.
 * Past months return 1 and future months return 0.
 */
export function monthElapsedFraction(key: MonthKey, today: ISODate): number {
  const range = monthRange(key);
  if (today > range.end) return 1;
  if (today < range.start) return 0;
  const day = partsOrThrow(today).day;
  return day / daysInMonthKey(key);
}

export function daysRemainingInMonth(key: MonthKey, today: ISODate): number {
  const range = monthRange(key);
  if (today > range.end) return 0;
  if (today < range.start) return daysInMonthKey(key);
  return daysBetween(today, range.end);
}

export function isCurrentMonth(key: MonthKey, today: ISODate): boolean {
  return monthKeyOf(today) === key;
}

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(date: ISODate, preference: DateFormatPreference, locale: string): string {
  const parts = parseISODate(date);
  if (!parts) return date;
  const { year, month, day } = parts;
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  switch (preference) {
    case 'iso':
      return date;
    case 'dmy':
      return `${dd}/${mm}/${year}`;
    case 'mdy':
      return `${mm}/${dd}/${year}`;
    case 'medium':
    default:
      return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
        new Date(Date.UTC(year, month - 1, day)),
      );
  }
}

export function formatDayHeading(date: ISODate, locale: string): string {
  const { year, month, day } = partsOrThrow(date);
  return new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

export function formatShortDate(date: ISODate, locale: string): string {
  const { year, month, day } = partsOrThrow(date);
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

export function formatMonth(key: MonthKey, locale: string, style: 'long' | 'short' = 'long'): string {
  const { year, month } = parseMonthKey(key);
  return new Intl.DateTimeFormat(locale, { month: style, year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function formatMonthShort(key: MonthKey): string {
  const { month } = parseMonthKey(key);
  return MONTH_NAMES_SHORT[month - 1] ?? key;
}

export function formatMonthName(key: MonthKey, locale: string): string {
  const { year, month } = parseMonthKey(key);
  return new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
}
