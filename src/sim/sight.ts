// What the captain can see, and what of the sea has ever been seen.
//
// The seen sea is one string for each row of the grid, the northernmost first: '' while
// nothing in the row has been seen, else one character for each six columns, its bits (the
// lowest first) the westernmost column on. Only sea tiles are ever marked.

import { isSea, tileAt, type Grid, type Position } from './grid.ts';
import { distanceKm, EARTH_RADIUS_KM } from './routes.ts';
import { shipPosition } from './sailing.ts';
import type { GameState } from './state.ts';
import type { World } from './world.ts';

const RADIANS = Math.PI / 180;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BITS = 6;
const VALUES = new Map([...DIGITS].map((digit, value) => [digit, value]));

const seaMasks = new WeakMap<Grid, number[][]>();

/** By row, then by character: the bits that stand for sea tiles. */
function seaMask(grid: Grid): number[][] {
  let mask = seaMasks.get(grid);
  if (mask === undefined) {
    mask = Array.from({ length: grid.rows }, (_, row) => {
      const line = new Array<number>(Math.ceil(grid.columns / BITS)).fill(0);
      for (let column = 0; column < grid.columns; column += 1) {
        if (isSea(grid, column, row)) line[Math.floor(column / BITS)]! |= 1 << (column % BITS);
      }
      return line;
    });
    seaMasks.set(grid, mask);
  }
  return mask;
}

/** A sea none of which has been seen. */
export function unseenSea(grid: Grid): string[] {
  return new Array<string>(grid.rows).fill('');
}

/** Marks as seen every sea tile whose center lies within `sightKm` of `position`. */
export function see(world: World, seen: string[], position: Position): void {
  const { grid } = world;
  const { origin, tileSize, columns, rows } = grid;
  const mask = seaMask(grid);
  const angle = world.sailing.sightKm / EARTH_RADIUS_KM;
  const reach = angle / RADIANS;
  const latitude = position.latitude * RADIANS;
  const first = Math.max(0, Math.ceil((origin.latitude - position.latitude - reach) / tileSize - 0.5));
  const last = Math.min(rows - 1, Math.floor((origin.latitude - position.latitude + reach) / tileSize - 0.5));
  for (let row = first; row <= last; row += 1) {
    // The great-circle distance solved for the difference in longitude along this row.
    const there = (origin.latitude - (row + 0.5) * tileSize) * RADIANS;
    const part = (Math.sin(angle / 2) ** 2 - Math.sin((there - latitude) / 2) ** 2) / (Math.cos(latitude) * Math.cos(there));
    if (part < 0) continue;
    const span = (2 * Math.asin(Math.min(1, Math.sqrt(part)))) / RADIANS;
    const west = Math.max(0, Math.ceil((position.longitude - span - origin.longitude) / tileSize - 0.5));
    const east = Math.min(columns - 1, Math.floor((position.longitude + span - origin.longitude) / tileSize - 0.5));
    if (west > east) continue;
    let line = seen[row]!;
    for (let at = Math.floor(west / BITS); at <= Math.floor(east / BITS); at += 1) {
      const low = Math.max(0, west - at * BITS);
      const high = Math.min(BITS - 1, east - at * BITS);
      const wanted = (((1 << (high - low + 1)) - 1) << low) & mask[row]![at]!;
      const have = line === '' ? 0 : VALUES.get(line[at]!)!;
      if ((wanted & ~have) === 0) continue;
      if (line === '') line = DIGITS[0]!.repeat(mask[row]!.length);
      line = `${line.slice(0, at)}${DIGITS[have | wanted]}${line.slice(at + 1)}`;
    }
    seen[row] = line;
  }
}

const rowsFound = new WeakMap<Grid, string[]>();

/** What is wrong with a record of the seen sea; nothing when all is well. */
export function seenFaults(grid: Grid, seen: readonly string[]): string[] {
  if (seen.length !== grid.rows) return [`The seen sea has ${seen.length} rows: the chart has ${grid.rows}.`];
  const mask = seaMask(grid);
  // A row found sound is not looked through again while it stays the same.
  let sound = rowsFound.get(grid);
  if (sound === undefined) rowsFound.set(grid, (sound = unseenSea(grid)));
  const problems: string[] = [];
  seen.forEach((line, row) => {
    if (line === '' || line === sound[row]) return;
    const wrong = line.length !== mask[row]!.length
      || [...line].some((digit, at) => (VALUES.get(digit) ?? -1) < 0 || (VALUES.get(digit)! & ~mask[row]![at]!) !== 0);
    if (wrong) problems.push(`Row ${row} of the seen sea is not a record of sea tiles.`);
    else sound[row] = line;
  });
  return problems;
}

function marked(seen: readonly string[], column: number, row: number): boolean {
  const digit = seen[row]?.[Math.floor(column / BITS)];
  return column >= 0 && digit !== undefined && (VALUES.get(digit)! & (1 << (column % BITS))) !== 0;
}

/** Tiles seen in `before` that are not in `after`. */
export function seenLost(grid: Grid, before: readonly string[], after: readonly string[]): number {
  let lost = 0;
  before.forEach((line, row) => {
    if (line === after[row]) return;
    for (let column = 0; column < grid.columns; column += 1) {
      if (marked(before, column, row) && !marked(after, column, row)) lost += 1;
    }
  });
  return lost;
}

/** Whether this sea tile has ever been within sight. False for land. */
export function tileSeen(state: Pick<GameState, 'seen'>, column: number, row: number): boolean {
  return marked(state.seen, column, row);
}

/** Whether the tile holding this position has ever been within sight. */
export function positionSeen(world: World, state: Pick<GameState, 'seen'>, position: Position): boolean {
  const { column, row } = tileAt(world.grid, position.longitude, position.latitude);
  return marked(state.seen, column, row);
}

/** Whether a position is within sight of the ship now. */
export function inSight(world: World, state: GameState, position: Position): boolean {
  return distanceKm(shipPosition(world, state), position) <= world.sailing.sightKm;
}
