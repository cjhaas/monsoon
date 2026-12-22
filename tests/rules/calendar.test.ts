import { describe, expect, it } from 'vitest';
import { formatDate, fromDayNumber, toDayNumber, MONTH_LENGTHS } from '../../src/sim';
import { testWorld } from './helpers';

const { startDate } = testWorld().config;

describe('calendar', () => {
  it('counts every day from 1480 to 1520 once, and converts both ways', () => {
    let expected = toDayNumber({ year: 1480, month: 1, day: 1 }, startDate);
    let days = 0;
    for (let year = 1480; year <= 1520; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        for (let day = 1; day <= (MONTH_LENGTHS[month - 1] ?? 0); day += 1) {
          const date = { year, month, day };
          expect(toDayNumber(date, startDate)).toBe(expected);
          expect(fromDayNumber(expected, startDate)).toEqual(date);
          expected += 1;
          days += 1;
        }
      }
    }
    expect(days).toBe(41 * 365);
  });

  it('has the twelve real month lengths, with February always 28', () => {
    for (let year = 1480; year <= 1520; year += 1) {
      const lengths = Array.from({ length: 12 }, (_, index) => {
        const month = index + 1;
        const next = month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: month + 1, day: 1 };
        return toDayNumber(next, startDate) - toDayNumber({ year, month, day: 1 }, startDate);
      });
      expect(lengths).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    }
  });

  it('follows 31 December with 1 January of the next year', () => {
    const last = toDayNumber({ year: 1480, month: 12, day: 31 }, startDate);
    expect(fromDayNumber(last + 1, startDate)).toEqual({ year: 1481, month: 1, day: 1 });
  });

  it('starts on the configured start date and works before the start', () => {
    expect(fromDayNumber(0, startDate)).toEqual(startDate);
    // Counted here from the month lengths, not by the calendar under test.
    const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const intoYear = lengths.slice(0, startDate.month - 1).reduce((sum, length) => sum + length, startDate.day - 1);
    const { year } = startDate;
    expect(intoYear).toBeGreaterThan(0);
    expect(fromDayNumber(-intoYear, startDate)).toEqual({ year, month: 1, day: 1 });
    expect(fromDayNumber(-intoYear - 1, startDate)).toEqual({ year: year - 1, month: 12, day: 31 });
    expect(fromDayNumber(365 - intoYear, startDate)).toEqual({ year: year + 1, month: 1, day: 1 });
    expect(formatDate(fromDayNumber(-intoYear, startDate))).toBe(`1 January ${year}`);
  });

  it('writes each of the twelve months by name', () => {
    const written = [
      [{ year: 1481, month: 1, day: 15 }, '15 January 1481'],
      [{ year: 1481, month: 2, day: 15 }, '15 February 1481'],
      [{ year: 1481, month: 3, day: 15 }, '15 March 1481'],
      [{ year: 1481, month: 4, day: 15 }, '15 April 1481'],
      [{ year: 1481, month: 5, day: 15 }, '15 May 1481'],
      [{ year: 1481, month: 6, day: 15 }, '15 June 1481'],
      [{ year: 1481, month: 7, day: 15 }, '15 July 1481'],
      [{ year: 1481, month: 8, day: 15 }, '15 August 1481'],
      [{ year: 1481, month: 9, day: 15 }, '15 September 1481'],
      [{ year: 1481, month: 10, day: 15 }, '15 October 1481'],
      [{ year: 1481, month: 11, day: 15 }, '15 November 1481'],
      [{ year: 1481, month: 12, day: 15 }, '15 December 1481'],
    ] as const;
    for (const [date, text] of written) expect(formatDate(date)).toBe(text);
  });

  it('refuses dates and day numbers that do not exist', () => {
    expect(() => toDayNumber({ year: 1480, month: 2, day: 29 }, startDate)).toThrow(RangeError);
    expect(() => toDayNumber({ year: 1480, month: 13, day: 1 }, startDate)).toThrow(RangeError);
    expect(() => fromDayNumber(1.5, startDate)).toThrow(RangeError);
  });
});
