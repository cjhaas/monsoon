// The game calendar: 365-day years, the twelve real months, no leap days.
// Day numbers count from the start date, which is day 0; earlier days are negative.

export interface GameDate {
  year: number;
  month: number; // 1 to 12
  day: number; // 1 to the length of the month
}

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export const DAYS_PER_YEAR = 365;

// Summed once: every date the game works out needs one of these.
const DAYS_BEFORE_MONTH = MONTH_LENGTHS.map((_, month) =>
  MONTH_LENGTHS.slice(0, month).reduce<number>((sum, length) => sum + length, 0),
);

function daysBeforeMonth(month: number): number {
  return DAYS_BEFORE_MONTH[month - 1] as number;
}

export function isValidDate({ year, month, day }: GameDate): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const length = MONTH_LENGTHS[month - 1];
  return length !== undefined && day >= 1 && day <= length;
}

// Days since 1 January of year 0.
function ordinal(date: GameDate): number {
  if (!isValidDate(date)) {
    throw new RangeError(`Not a calendar date: ${JSON.stringify(date)}`);
  }
  return date.year * DAYS_PER_YEAR + daysBeforeMonth(date.month) + date.day - 1;
}

export function toDayNumber(date: GameDate, startDate: GameDate): number {
  return ordinal(date) - ordinal(startDate);
}

export function fromDayNumber(dayNumber: number, startDate: GameDate): GameDate {
  if (!Number.isInteger(dayNumber)) {
    throw new RangeError(`Day number must be a whole number: ${dayNumber}`);
  }
  const total = ordinal(startDate) + dayNumber;
  const year = Math.floor(total / DAYS_PER_YEAR);
  let remaining = total - year * DAYS_PER_YEAR;
  let month = 1;
  for (const length of MONTH_LENGTHS) {
    if (remaining < length) break;
    remaining -= length;
    month += 1;
  }
  return { year, month, day: remaining + 1 };
}

export function formatDate(date: GameDate): string {
  if (!isValidDate(date)) {
    throw new RangeError(`Not a calendar date: ${JSON.stringify(date)}`);
  }
  return `${date.day} ${MONTH_NAMES[date.month - 1]} ${date.year}`;
}
