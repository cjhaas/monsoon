// The wind by region and month, the yearly shift of the two turns, and closed coasts.
// Everything here is worked out from (world, seed, day): none of it changes the game state.

import { DAYS_PER_YEAR, fromDayNumber, toDayNumber, type GameDate } from './calendar.ts';
import { isSea, tileAt, tileCentre, type Grid, type Position } from './grid.ts';
import { hashState } from './hash.ts';
import { nextInt, seedRandom } from './random.ts';
import { insidePolygon } from './routes.ts';
import type { WindData } from './wind-schema.ts';
import type { World } from './world.ts';

export interface Wind {
  /** Compass bearing the wind blows toward, in degrees. */
  toward: number;
  /** 0 to 4. */
  strength: number;
  name: string;
  region: string;
}

export interface Turns {
  spring: number;
  autumn: number;
}

const toPositions = (polygon: readonly (readonly [number, number])[]): Position[] =>
  polygon.map(([longitude, latitude]) => ({ longitude, latitude }));

const polygonsOf = (wind: WindData) => wind.regions.map((region) => toPositions(region.polygon));

/** The regions whose polygon holds the centre of this tile. */
function regionsOfTile(polygons: Position[][], grid: Grid, column: number, row: number): number[] {
  const centre = tileCentre(grid, column, row);
  const found: number[] = [];
  polygons.forEach((polygon, i) => {
    if (insidePolygon(polygon, centre)) found.push(i);
  });
  return found;
}

/** Sea tiles that are not in exactly one region, described; at most `limit` of them. */
export function coverageProblems(wind: WindData, grid: Grid, limit = 5): string[] {
  const problems: string[] = [];
  const polygons = polygonsOf(wind);
  for (let row = 0; row < grid.rows && problems.length < limit; row += 1) {
    for (let column = 0; column < grid.columns && problems.length < limit; column += 1) {
      if (!isSea(grid, column, row)) continue;
      const found = regionsOfTile(polygons, grid, column, row);
      if (found.length === 1) continue;
      const { longitude, latitude } = tileCentre(grid, column, row);
      const names = found.map((i) => wind.regions[i]?.id).join(' and ');
      problems.push(
        `sea tile ${column},${row} (longitude ${longitude.toFixed(2)}, latitude ${latitude.toFixed(2)}) ` +
          (found.length === 0 ? 'is in no region' : `is in ${names}`),
      );
    }
  }
  return problems;
}

// Region index by tile, filled in as asked. -2 is not yet worked out, -1 is no region.
const regionCache = new WeakMap<World, Int8Array>();

function regionTable(world: World): Int8Array {
  let cache = regionCache.get(world);
  if (cache === undefined) {
    regionCache.set(world, (cache = new Int8Array(world.grid.columns * world.grid.rows).fill(-2)));
  }
  return cache;
}

/** Whether there is any wind to read here: false off the chart. */
export function windKnown(world: World, position: Position): boolean {
  const { column, row } = tileAt(world.grid, position.longitude, position.latitude);
  if (column < 0 || column >= world.grid.columns || row < 0 || row >= world.grid.rows) return false;
  return (regionsOfTile(polygonsOf(world.wind), world.grid, column, row)[0] ?? -1) >= 0;
}

function regionAt(world: World, position: Position) {
  const { grid, wind } = world;
  const { column, row } = tileAt(grid, position.longitude, position.latitude);
  const cache = regionTable(world);
  const inside = column >= 0 && column < grid.columns && row >= 0 && row < grid.rows;
  let index = inside ? (cache[row * grid.columns + column] as number) : -1;
  if (index === -2) {
    index = regionsOfTile(polygonsOf(wind), grid, column, row)[0] ?? -1;
    cache[row * grid.columns + column] = index;
  }
  const region = wind.regions[index];
  if (region === undefined) {
    throw new RangeError(`No wind region at ${position.longitude}, ${position.latitude}`);
  }
  return region;
}

const shiftCache = new WeakMap<World, Map<number, Turns>>();

// Worlds whose turns are put on given days instead of drawn: see `withTurns`.
const placed = new WeakMap<World, ReadonlyMap<number, Turns>>();
const placedWorlds = new WeakMap<World, Map<string, World>>();
const UNSHIFTED: Turns = { spring: 0, autumn: 0 };

/**
 * The world as it would be if the turns of these years came so many days late (or, if negative,
 * early) and those of every other year on their usual days, whatever the seed. For reckoning
 * what a captain might meet; kept, because the wind looks things up by world.
 */
export function withTurns(world: World, shifts: ReadonlyMap<number, Turns>): World {
  let kept = placedWorlds.get(world);
  if (kept === undefined) placedWorlds.set(world, (kept = new Map()));
  const key = [...shifts].map(([year, { spring, autumn }]) => `${year}:${spring}:${autumn}`).sort().join(' ');
  let made = kept.get(key);
  if (made === undefined) {
    kept.set(key, (made = { ...world }));
    placed.set(made, new Map(shifts));
    // Which region a tile is in does not hang on the turns: one table for them all.
    regionCache.set(made, regionTable(world));
  }
  return made;
}

/** How many days late (or, if negative, early) each turn of this year comes. */
export function turnShifts(world: World, seed: number, year: number): Turns {
  const given = placed.get(world);
  if (given !== undefined) return given.get(year) ?? UNSHIFTED;
  let cache = shiftCache.get(world);
  if (cache === undefined) shiftCache.set(world, (cache = new Map()));
  // One number for the pair, as every reading of the wind looks it up.
  const key = seed * 0x1_0000 + year;
  let shifts = cache.get(key);
  if (shifts === undefined) {
    const { maxShiftDays } = world.wind;
    // A fresh generator for each (seed, year, turn), so the game's own is not touched.
    const draw = (turn: string) => {
      const random = seedRandom(Number.parseInt(hashState([seed, year, turn]).slice(0, 8), 16));
      return nextInt(random, -maxShiftDays, maxShiftDays);
    };
    shifts = { spring: draw('spring'), autumn: draw('autumn') };
    cache.set(key, shifts);
  }
  return shifts;
}

/** The day number of a month and day in a year. */
export function usualDay(world: World, year: number, { month, day }: { month: number; day: number }): number {
  return toDayNumber({ year, month, day }, world.config.startDate);
}

/** The day numbers on which this year's two turns actually fall. */
export function turnDays(world: World, seed: number, year: number): Turns {
  const shifts = turnShifts(world, seed, year);
  return {
    spring: usualDay(world, year, world.wind.turns.spring) + shifts.spring,
    autumn: usualDay(world, year, world.wind.turns.autumn) + shifts.autumn,
  };
}

/**
 * Which day of the usual table applies on `day` (both counted from 1 January). The table
 * day x days from a turn is met `shift * weight(x)` days later, where the weight is 1
 * out to fullShiftDays and falls to 0 at taperDays. This undoes that.
 */
function tableDay(wind: WindData, day: number, usual: number, shift: number): number {
  const { fullShiftDays: full, taperDays: taper } = wind;
  const y = day - usual;
  if (Math.abs(y - shift) <= full) return day - shift;
  if (Math.abs(y) >= taper) return day;
  const slope = shift / (taper - full);
  const side = y - shift > full ? 1 : -1;
  return usual + (y - slope * taper) / (1 - side * slope);
}

interface Entry {
  toward: number;
  strength: number;
}

const RADIANS = Math.PI / 180;

/** The day of the year, from 0, on which each month is half over. */
const MID_MONTHS = Array.from({ length: 12 }, (_, i) =>
  toDayNumber({ year: 0, month: i + 1, day: 15 }, { year: 0, month: 1, day: 1 }),
);

/** Blends the two nearest mid-months as vectors. `dayOfYear` counts from 0. */
function blend(months: readonly Entry[], dayOfYear: number): Entry {
  let next = MID_MONTHS.findIndex((middle) => middle > dayOfYear);
  if (next === -1) next = 0;
  const last = (next + 11) % 12;
  const before = MID_MONTHS[last] as number;
  const span = ((MID_MONTHS[next] as number) - before + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  const t = ((dayOfYear - before + DAYS_PER_YEAR) % DAYS_PER_YEAR) / span;
  const a = months[last] as Entry;
  const b = months[next] as Entry;
  if (t === 0) return a;
  const [from, to] = [(1 - t) * a.strength, t * b.strength];
  const east = from * Math.sin(a.toward * RADIANS) + to * Math.sin(b.toward * RADIANS);
  const north = from * Math.cos(a.toward * RADIANS) + to * Math.cos(b.toward * RADIANS);
  return {
    toward: (Math.atan2(east, north) / RADIANS + 360) % 360,
    strength: Math.hypot(east, north),
  };
}

export function strengthName(wind: WindData, strength: number): string {
  return wind.levels.findLast((level) => strength >= level.from)?.name ?? '';
}

function calendarDay(world: World, day: number): GameDate {
  return fromDayNumber(Math.floor(day), world.config.startDate);
}

// The wind is the same all over a region, and a voyage estimate reads it at every step for
// one day, so the last day's readings are kept.
const readings = new WeakMap<World, { seed: number; day: number; winds: Map<string, Readonly<Wind>> }>();

/** The wind at a sea position on a day (part days allowed). */
export function windAt(world: World, seed: number, position: Position, time: number): Readonly<Wind> {
  const region = regionAt(world, position);
  // Read afresh only so often: the ship moves in finer steps than the wind changes by.
  const often = world.config.reckoningStepsPerDay;
  const day = Math.floor(time * often + 1e-9) / often;
  let last = readings.get(world);
  if (last === undefined) readings.set(world, (last = { seed, day, winds: new Map() }));
  else if (last.seed !== seed || last.day !== day) {
    last.seed = seed;
    last.day = day;
    last.winds.clear();
  }
  let wind = last.winds.get(region.id);
  if (wind === undefined) last.winds.set(region.id, (wind = windIn(world, seed, region, day)));
  return wind;
}

function windIn(world: World, seed: number, region: WindData['regions'][number], day: number): Wind {
  const { year } = calendarDay(world, day);
  const newYear = usualDay(world, year, { month: 1, day: 1 });
  const shifts = turnShifts(world, seed, year);
  let read = day - newYear;
  for (const turn of ['spring', 'autumn'] as const) {
    const usual = usualDay(world, year, world.wind.turns[turn]) - newYear;
    // The two turns are far enough apart that at most one of them moves a given day.
    if (Math.abs(day - newYear - usual) < world.wind.taperDays) {
      read = tableDay(world.wind, day - newYear, usual, shifts[turn]);
    }
  }
  const { toward, strength } = blend(region.months, read);
  return { toward, strength, name: strengthName(world.wind, strength), region: region.id };
}

/** The day this year on which a zone closes, and the day on which it opens again. */
export function closedSeason(world: World, seed: number, zoneId: string, year: number) {
  const zone = world.wind.closedZones.find((entry) => entry.id === zoneId);
  if (zone === undefined) throw new RangeError(`Unknown closed zone "${zoneId}"`);
  const shifts = turnShifts(world, seed, year);
  return {
    closes: usualDay(world, year, zone.closes) + shifts.spring,
    opens: usualDay(world, year, zone.opens) + shifts.autumn,
  };
}

export function isClosed(world: World, seed: number, zoneId: string, day: number): boolean {
  const { closes, opens } = closedSeason(world, seed, zoneId, calendarDay(world, day).year);
  return day >= closes && day < opens;
}
