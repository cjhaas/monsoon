// The points of the audience's deadline strip against the dates they stand for.

import { describe, expect, it } from 'vitest';
import { toDayNumber, type GameDate } from '../../src/sim';
import { FIRST_MONTH_ROOM, stripGeometry } from '../../src/ui/strip-geometry';

const START: GameDate = { year: 1480, month: 11, day: 1 };
const day = (year: number, month: number, date: number) => toDayNumber({ year, month, day: date }, START);

describe('the deadline strip', () => {
  const today = day(1480, 11, 1);

  it('runs from today to the end of the month of the latest last day, with each point at its date', () => {
    const last = { earliest: day(1481, 3, 21), latest: day(1481, 4, 11) };
    const made = stripGeometry(today, day(1480, 11, 30), last, START);
    // 1 November to 1 May is 181 days.
    expect(made.due.from).toBeCloseTo(140 / 181, 6);
    expect(made.due.to).toBeCloseTo(161 / 181, 6);
    expect(made.lapse).toEqual({ day: day(1480, 11, 30), at: expect.closeTo(29 / 181, 6) });
    expect(made.months.map((each) => each.month)).toEqual([11, 12, 1, 2, 3, 4]);
    expect(made.months.map((each) => Math.round(each.at * 181))).toEqual([0, 30, 61, 92, 120, 151]);
  });

  it('gives a known day one point', () => {
    const due = day(1480, 12, 10);
    const made = stripGeometry(today, null, { earliest: due, latest: due }, START);
    expect(made.due.from).toBe(made.due.to);
    // 1 November to 1 January is 61 days.
    expect(made.due.from).toBeCloseTo(39 / 61, 6);
  });

  it('has no point for the offer closing where the game names no day, or a day gone by', () => {
    const last = { earliest: day(1480, 12, 10), latest: day(1480, 12, 10) };
    expect(stripGeometry(today, null, last, START).lapse).toBeNull();
    expect(stripGeometry(today, today - 1, last, START).lapse).toBeNull();
    expect(stripGeometry(today, today, last, START).lapse).toEqual({ day: today, at: 0 });
  });

  it('holds a day already past at today', () => {
    const made = stripGeometry(today, null, { earliest: today - 5, latest: today + 5 }, START);
    expect(made.due.from).toBe(0);
    expect(made.due.to).toBeCloseTo(5 / 30, 6);
  });

  it('leaves out the first month where the next would be written over it', () => {
    const late = day(1480, 11, 29);
    const last = { earliest: day(1481, 1, 10), latest: day(1481, 1, 20) };
    const made = stripGeometry(late, null, last, START);
    expect(made.months.map((each) => each.month)).toEqual([12, 1]);
    expect(made.months[0]!.at).toBeLessThan(FIRST_MONTH_ROOM);
    // With room for it, it is named.
    expect(stripGeometry(day(1480, 11, 20), null, last, START).months[0]).toEqual({ month: 11, at: 0 });
  });

  it('goes on into the next year, and ends a December with the year', () => {
    const due = day(1480, 12, 31);
    const made = stripGeometry(day(1480, 12, 1), null, { earliest: due, latest: due }, START);
    expect(made.months.map((each) => each.month)).toEqual([12]);
    expect(made.due.from).toBeCloseTo(30 / 31, 6);
  });
});
