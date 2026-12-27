/**
 * src/core/dates.ts
 *
 * Local-calendar date helpers shared by views, seeds and engines.
 *
 * Why this exists: `new Date().toISOString().split('T')[0]` returns the UTC
 * date. In Brazil (UTC-3) that is already "tomorrow" after ~21:00, which dated
 * transactions, bill payments and the dashboard month one day ahead. Every
 * "today" in the app must come from `getLocalTodayISO()` instead.
 *
 * All functions are pure string/integer math on 'YYYY-MM-DD' values and never
 * depend on the runtime timezone except `getLocalTodayISO`/`getLocalYearMonth`,
 * which intentionally read the user's local clock.
 */

import type { ISODate, SupportedLocale, YearMonth } from '../types';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Returns the user's LOCAL calendar date as 'YYYY-MM-DD'. */
export function getLocalTodayISO(now: Date = new Date()): ISODate {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Returns the user's LOCAL 'YYYY-MM' for the current month. */
export function getLocalYearMonth(now: Date = new Date()): YearMonth {
  return getLocalTodayISO(now).slice(0, 7);
}

/** Splits a 'YYYY-MM-DD' string into integers. Returns null when malformed. */
export function splitISODate(iso: string): { year: number; month: number; day: number } | null {
  const m = ISO_DATE_RE.exec(iso);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** True when the string is a real calendar date (rejects 2026-02-31, month 13, day 0...). */
export function isValidISODate(iso: string): boolean {
  const p = splitISODate(iso);
  if (!p) return false;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  return (
    d.getUTCFullYear() === p.year &&
    d.getUTCMonth() === p.month - 1 &&
    d.getUTCDate() === p.day
  );
}

// ============================================================================
// Calendar arithmetic (strict: malformed dates throw)
// ============================================================================

/**
 * Checks whether a given Gregorian year is a leap year.
 */
export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year)) {
    throw new TypeError(`[DateError] Year must be an integer, received: ${year}`);
  }
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Returns the exact number of days in the specified month of a given year.
 * Handles February leap years (29 days) and non-leap years (28 days).
 * Month is 1-indexed (1 = January, 12 = December).
 */
export function getDaysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year)) {
    throw new TypeError(`[DateError] Year must be an integer, received: ${year}`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`[DateError] Month must be between 1 and 12, received: ${month}`);
  }

  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

/**
 * Month-End Date Clamping Invariant (DATABASE_SCHEMA.md Invariant 5).
 * Clamps target day D to min(D, daysInMonth(Y, M)).
 * Prevents JavaScript calendar overflow (e.g. Feb 31 -> Mar 3).
 */
export function clampDayToMonth(year: number, month: number, day: number): number {
  if (!Number.isInteger(day) || day < 1) {
    throw new RangeError(`[DateError] Day must be >= 1, received: ${day}`);
  }
  const maxDays = getDaysInMonth(year, month);
  return Math.min(day, maxDays);
}

/**
 * Formats year and month to 'YYYY-MM' format.
 */
export function formatYearMonth(year: number, month: number): YearMonth {
  return `${year}-${pad2(month)}`;
}

/**
 * Formats year, month, and day to 'YYYY-MM-DD' ISO date.
 */
export function formatISODate(year: number, month: number, day: number): ISODate {
  const clamped = clampDayToMonth(year, month, day);
  return `${year}-${pad2(month)}-${pad2(clamped)}`;
}

/**
 * Parses an ISODate ('YYYY-MM-DD') into its components.
 */
export function parseISODate(dateStr: ISODate): { year: number; month: number; day: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new TypeError(`[DateError] Invalid ISODate format: expected 'YYYY-MM-DD', received '${dateStr}'`);
  }
  const [y, m, d] = dateStr.split('-').map((v) => parseInt(v, 10));
  if (m < 1 || m > 12) {
    throw new RangeError(`[DateError] Invalid ISODate month (1-12): '${dateStr}'`);
  }
  const maxDay = getDaysInMonth(y, m);
  if (d < 1 || d > maxDay) {
    throw new RangeError(`[DateError] Invalid ISODate day (1-${maxDay}): '${dateStr}'`);
  }
  return { year: y, month: m, day: d };
}

/**
 * Parses a YearMonth ('YYYY-MM') into year and month numbers.
 */
export function parseYearMonth(ym: YearMonth): { year: number; month: number } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) {
    throw new TypeError(`[DateError] Invalid YearMonth format: expected 'YYYY-MM', received '${ym}'`);
  }
  const [y, m] = ym.split('-').map((v) => parseInt(v, 10));
  return { year: y, month: m };
}

/**
 * Adds integer months to a (year, month) pair, correctly advancing years.
 */
export function addMonths(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number } {
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = (totalMonths % 12) + 1;
  return { year: newYear, month: newMonth };
}

/** Midnight UTC of a calendar day, so no timezone or DST shift can move it. */
function toUTC(iso: ISODate): Date {
  const { year, month, day } = parseISODate(iso);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Whole calendar days from `from` to `to` (positive when `to` is later). */
export function diffCalendarDays(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to).getTime() - toUTC(from).getTime()) / 86_400_000);
}

/** Adds (or subtracts) whole days to a 'YYYY-MM-DD' date. */
export function addDaysISO(iso: ISODate, days: number): ISODate {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return formatISODate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

// ============================================================================
// Display
// ============================================================================

/**
 * Formats a 'YYYY-MM-DD' date for display in the given locale WITHOUT any
 * timezone shift (the date is interpreted as a calendar day, not an instant).
 * pt-BR → '18/10/2026', en-US → '10/18/2026'. Malformed input is returned as is.
 */
export function formatDateForLocale(
  iso: ISODate,
  locale: SupportedLocale,
  options?: Intl.DateTimeFormatOptions
): string {
  const p = splitISODate(iso);
  if (!p) return iso;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...options,
  }).format(d);
}
