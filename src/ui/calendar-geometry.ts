// Where things fall on the year strip of the wind calendar. Pure.

import { DAYS_PER_YEAR, MONTH_LENGTHS } from '../sim/index.ts';

export interface Strip {
  left: number;
  width: number;
}

export interface Span {
  x: number;
  width: number;
}

/** The calendar's drawing, and the part of it that the year runs across, beside the names. */
export const WIDTH = 1824;
export const STRIP: Strip = { left: 444, width: WIDTH - 444 };

/** 1 January is 0. */
export function dayOfYear({ month, day }: { month: number; day: number }): number {
  return MONTH_LENGTHS.slice(0, month - 1).reduce<number>((sum, length) => sum + length, 0) + day - 1;
}

/** The x of the start of a day of the year. */
export function xOfDay(strip: Strip, day: number): number {
  return strip.left + (day / DAYS_PER_YEAR) * strip.width;
}

/** From one day to another, in two pieces when it runs over the end of the year. */
export function spans(strip: Strip, from: number, to: number): Span[] {
  const wrap = (day: number) => ((day % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  const [start, end] = [wrap(from), wrap(to)];
  const piece = (a: number, b: number): Span => ({ x: xOfDay(strip, a), width: xOfDay(strip, b) - xOfDay(strip, a) });
  return start <= end ? [piece(start, end)] : [piece(start, DAYS_PER_YEAR), piece(0, end)];
}

/** Where a change that usually falls on a date may fall: that date, give or take. */
export function uncertainty(strip: Strip, date: { month: number; day: number }, maxShift: number): Span[] {
  return spans(strip, dayOfYear(date) - maxShift, dayOfYear(date) + maxShift);
}

export function monthSpan(strip: Strip, month: number): Span {
  const from = dayOfYear({ month, day: 1 });
  return { x: xOfDay(strip, from), width: (MONTH_LENGTHS[month - 1]! / DAYS_PER_YEAR) * strip.width };
}
