// Where the points of a deadline strip lie, as fractions of the whole. No DOM here.
//
// The strip runs from today to the end of the month in which the last day may fall latest.

import { fromDayNumber, toDayNumber, type DaySpan, type GameDate } from '../sim/index.ts';

export interface StripGeometry {
  /** The last day to accept the offer, or null where the game names none. */
  lapse: { day: number; at: number } | null;
  /** The last day of the errand: `from` and `to` are equal once the day is known. */
  due: { from: number; to: number };
  /** The month under way, at 0, and each that starts later. */
  months: { month: number; at: number }[];
}

/** A first month with less of the strip than this to itself is not named: the next would lie on it. */
export const FIRST_MONTH_ROOM = 0.06;

export function stripGeometry(today: number, lapse: number | null, last: DaySpan, start: GameDate): StripGeometry {
  const firstOfNext = (day: number) => {
    const { year, month } = fromDayNumber(day, start);
    return toDayNumber(month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: month + 1, day: 1 }, start);
  };
  const end = firstOfNext(Math.max(today, last.latest));
  const at = (day: number) => Math.min(1, Math.max(0, (day - today) / (end - today)));
  const months = [{ month: fromDayNumber(today, start).month, at: 0 }];
  for (let day = firstOfNext(today); day < end; day = firstOfNext(day)) {
    months.push({ month: fromDayNumber(day, start).month, at: at(day) });
  }
  if (months.length > 1 && months[1]!.at < FIRST_MONTH_ROOM) months.shift();
  return {
    lapse: lapse === null || lapse < today ? null : { day: lapse, at: at(lapse) },
    due: { from: at(last.earliest), to: at(last.latest) },
    months,
  };
}
