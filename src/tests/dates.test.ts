import { describe, it, expect } from 'vitest';
import {
  addDaysISO,
  addMonths,
  clampDayToMonth,
  diffCalendarDays,
  formatISODate,
  formatYearMonth,
  getDaysInMonth,
  isLeapYear,
  parseISODate,
  parseYearMonth,
} from '../core/dates';

describe('Calendar helpers (src/core/dates.ts)', () => {
  describe('Month-End Date Clamping & Leap Year Utilities', () => {
    it('identifies leap years accurately', () => {
      expect(isLeapYear(2020)).toBe(true);
      expect(isLeapYear(2024)).toBe(true);
      expect(isLeapYear(2028)).toBe(true);
      expect(isLeapYear(2000)).toBe(true); // divisible by 400

      expect(isLeapYear(2021)).toBe(false);
      expect(isLeapYear(2022)).toBe(false);
      expect(isLeapYear(2023)).toBe(false);
      expect(isLeapYear(2025)).toBe(false);
      expect(isLeapYear(2026)).toBe(false);
      expect(isLeapYear(1900)).toBe(false); // century not div by 400

      expect(() => isLeapYear(2024.5)).toThrow(TypeError);
    });

    it('returns exact days in month for all 12 months including February leap/non-leap', () => {
      // 31-day months: Jan(1), Mar(3), May(5), Jul(7), Aug(8), Oct(10), Dec(12)
      expect(getDaysInMonth(2026, 1)).toBe(31);
      expect(getDaysInMonth(2026, 3)).toBe(31);
      expect(getDaysInMonth(2026, 5)).toBe(31);
      expect(getDaysInMonth(2026, 7)).toBe(31);
      expect(getDaysInMonth(2026, 8)).toBe(31);
      expect(getDaysInMonth(2026, 10)).toBe(31);
      expect(getDaysInMonth(2026, 12)).toBe(31);

      // 30-day months: Apr(4), Jun(6), Sep(9), Nov(11)
      expect(getDaysInMonth(2026, 4)).toBe(30);
      expect(getDaysInMonth(2026, 6)).toBe(30);
      expect(getDaysInMonth(2026, 9)).toBe(30);
      expect(getDaysInMonth(2026, 11)).toBe(30);

      // February: 28 in non-leap, 29 in leap
      expect(getDaysInMonth(2025, 2)).toBe(28);
      expect(getDaysInMonth(2026, 2)).toBe(28);
      expect(getDaysInMonth(2027, 2)).toBe(28);
      expect(getDaysInMonth(2024, 2)).toBe(29);
      expect(getDaysInMonth(2028, 2)).toBe(29);

      expect(() => getDaysInMonth(2026, 0)).toThrow(RangeError);
      expect(() => getDaysInMonth(2026, 13)).toThrow(RangeError);
    });

    it('clamps target day D to min(D, daysInMonth(Y, M)) (Invariant 5)', () => {
      // Day 31 clamped in 30-day month (April)
      expect(clampDayToMonth(2026, 4, 31)).toBe(30);
      expect(clampDayToMonth(2026, 4, 30)).toBe(30);
      expect(clampDayToMonth(2026, 4, 15)).toBe(15);

      // Day 31 clamped in February non-leap (2026) -> 28
      expect(clampDayToMonth(2026, 2, 31)).toBe(28);
      expect(clampDayToMonth(2026, 2, 30)).toBe(28);
      expect(clampDayToMonth(2026, 2, 29)).toBe(28);
      expect(clampDayToMonth(2026, 2, 28)).toBe(28);

      // Day 31 clamped in February leap (2024) -> 29
      expect(clampDayToMonth(2024, 2, 31)).toBe(29);
      expect(clampDayToMonth(2024, 2, 30)).toBe(29);
      expect(clampDayToMonth(2024, 2, 29)).toBe(29);
      expect(clampDayToMonth(2024, 2, 28)).toBe(28);

      // 31-day month: preserved
      expect(clampDayToMonth(2026, 1, 31)).toBe(31);
      expect(clampDayToMonth(2026, 3, 31)).toBe(31);
    });

    it('formats and parses ISO dates and YearMonths with zero distortion', () => {
      expect(formatISODate(2026, 2, 31)).toBe('2026-02-28');
      expect(formatISODate(2024, 2, 31)).toBe('2024-02-29');
      expect(formatISODate(2026, 10, 16)).toBe('2026-10-16');

      expect(formatYearMonth(2026, 5)).toBe('2026-05');
      expect(formatYearMonth(2026, 12)).toBe('2026-12');

      expect(parseISODate('2026-10-16')).toEqual({ year: 2026, month: 10, day: 16 });
      expect(parseYearMonth('2026-10')).toEqual({ year: 2026, month: 10 });

      expect(addMonths(2026, 10, 1)).toEqual({ year: 2026, month: 11 });
      expect(addMonths(2026, 10, 3)).toEqual({ year: 2027, month: 1 });
      expect(addMonths(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
      expect(addMonths(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    });
  });

  describe('Month-End Date Clamping Invariant (2024 Leap Year to 2027 Non-Leap)', () => {
    it('verifies February closing day 31 clamps to exactly 29 in 2024 and 28 in 2025/2026/2027', () => {
      // 2024 is a leap year (366 days, Feb has 29 days)
      expect(isLeapYear(2024)).toBe(true);
      expect(getDaysInMonth(2024, 2)).toBe(29);
      expect(clampDayToMonth(2024, 2, 31)).toBe(29);
      expect(clampDayToMonth(2024, 2, 30)).toBe(29);
      expect(clampDayToMonth(2024, 2, 29)).toBe(29);
      expect(clampDayToMonth(2024, 2, 28)).toBe(28);

      // 2025 is a non-leap year (365 days, Feb has 28 days)
      expect(isLeapYear(2025)).toBe(false);
      expect(getDaysInMonth(2025, 2)).toBe(28);
      expect(clampDayToMonth(2025, 2, 31)).toBe(28);
      expect(clampDayToMonth(2025, 2, 30)).toBe(28);
      expect(clampDayToMonth(2025, 2, 29)).toBe(28);
      expect(clampDayToMonth(2025, 2, 28)).toBe(28);

      // 2026 is a non-leap year (365 days, Feb has 28 days)
      expect(isLeapYear(2026)).toBe(false);
      expect(getDaysInMonth(2026, 2)).toBe(28);
      expect(clampDayToMonth(2026, 2, 31)).toBe(28);
      expect(clampDayToMonth(2026, 2, 30)).toBe(28);
      expect(clampDayToMonth(2026, 2, 29)).toBe(28);
      expect(clampDayToMonth(2026, 2, 28)).toBe(28);

      // 2027 is a non-leap year (365 days, Feb has 28 days)
      expect(isLeapYear(2027)).toBe(false);
      expect(getDaysInMonth(2027, 2)).toBe(28);
      expect(clampDayToMonth(2027, 2, 31)).toBe(28);
      expect(clampDayToMonth(2027, 2, 30)).toBe(28);
      expect(clampDayToMonth(2027, 2, 29)).toBe(28);
      expect(clampDayToMonth(2027, 2, 28)).toBe(28);
    });

    it('verifies closing day 31 across all 48 months of 2024-2027 yields exact month length', () => {
      const years = [2024, 2025, 2026, 2027];
      const thirtyDayMonths = [4, 6, 9, 11];
      const thirtyOneDayMonths = [1, 3, 5, 7, 8, 10, 12];

      for (const y of years) {
        for (let m = 1; m <= 12; m++) {
          const clamped = clampDayToMonth(y, m, 31);
          if (m === 2) {
            expect(clamped).toBe(y === 2024 ? 29 : 28);
          } else if (thirtyDayMonths.includes(m)) {
            expect(clamped).toBe(30);
          } else if (thirtyOneDayMonths.includes(m)) {
            expect(clamped).toBe(31);
          }
        }
      }
    });

    it('verifies days 1 through 28 are never clamped across all 48 months', () => {
      for (const y of [2024, 2025, 2026, 2027]) {
        for (let m = 1; m <= 12; m++) {
          for (let d = 1; d <= 28; d++) {
            expect(clampDayToMonth(y, m, d)).toBe(d);
          }
        }
      }
    });
  });

  it('parseISODate rejects impossible months and days with RangeError', () => {
    expect(() => parseISODate('2026-13-01')).toThrow(RangeError);
    expect(() => parseISODate('2026-00-10')).toThrow(RangeError);
    expect(() => parseISODate('2026-02-30')).toThrow(RangeError);
    expect(() => parseISODate('2026-04-31')).toThrow(RangeError);
    expect(parseISODate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it('computes exact calendar day difference', () => {
    expect(diffCalendarDays('2026-10-16', '2026-10-16')).toBe(0);
    expect(diffCalendarDays('2026-10-16', '2026-10-20')).toBe(4);
    expect(diffCalendarDays('2026-10-16', '2026-10-10')).toBe(-6);

    expect(addDaysISO('2026-10-16', 5)).toBe('2026-10-21');
    expect(addDaysISO('2026-10-31', 1)).toBe('2026-11-01');
  });

  it('verifies day arithmetic utilities across month and year boundaries', () => {
    expect(diffCalendarDays('2026-02-28', '2026-03-01')).toBe(1);
    expect(diffCalendarDays('2026-12-31', '2027-01-01')).toBe(1);
    expect(addDaysISO('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDaysISO('2028-02-28', 1)).toBe('2028-02-29'); // Leap day
  });
});
