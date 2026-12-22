// Whether there is a way from one sea tile to another, without finding the way. The sea is
// labelled once per world for each set of closed tiles; after that a question is a lookup.
// The answer is that of the route search in routes.ts: the same eight steps, no cutting a
// land corner, and no entering a closed zone from outside it.

import { isSea, tileCentre, type Position, type Tile } from './grid.ts';
import { insidePolygon } from './routes.ts';
import type { World } from './world.ts';

interface Areas {
  /** By tile: the number of its connected area, or -1 for land. Open and closed water never share one. */
  area: Int32Array;
  closed: Uint8Array;
  /** For each area of closed water, the areas of open water that can be entered from it. */
  exits: Map<number, Set<number>>;
}

const STEPS = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
] as const;

function label(world: World, zones: readonly (readonly Position[])[]): Areas {
  const { grid } = world;
  const { columns, rows } = grid;
  const area = new Int32Array(columns * rows).fill(-1);
  const closed = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const centre = tileCentre(grid, column, row);
      closed[row * columns + column] = zones.some((zone) => insidePolygon(zone, centre)) ? 1 : 0;
    }
  }

  const neighbours = (index: number) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return STEPS.filter(
      ([dx, dy]) =>
        isSea(grid, column + dx, row + dy) &&
        (dx === 0 || dy === 0 || (isSea(grid, column + dx, row) && isSea(grid, column, row + dy))),
    ).map(([dx, dy]) => (row + dy) * columns + column + dx);
  };

  const exits: Areas['exits'] = new Map();
  const ways: [number, number][] = []; // from a closed tile to an open one
  let count = 0;
  for (let start = 0; start < area.length; start += 1) {
    if (area[start] !== -1 || !isSea(grid, start % columns, Math.floor(start / columns))) continue;
    area[start] = count;
    const waiting = [start];
    while (waiting.length > 0) {
      const index = waiting.pop() as number;
      for (const next of neighbours(index)) {
        if (closed[next] !== closed[index]) {
          if (closed[index]) ways.push([index, next]);
        } else if (area[next] === -1) {
          area[next] = count;
          waiting.push(next);
        }
      }
    }
    count += 1;
  }
  for (const [from, to] of ways) {
    const key = area[from] as number;
    const open = exits.get(key) ?? new Set<number>();
    exits.set(key, open.add(area[to] as number));
  }
  return { area, closed, exits };
}

const cache = new WeakMap<World, Map<string, Areas>>();

/** `zoneIds` are the closed zones of world.wind that are closed just now. */
export function canReach(world: World, zoneIds: readonly string[], from: Tile, to: Tile): boolean {
  const { grid, wind } = world;
  if (!isSea(grid, from.column, from.row) || !isSea(grid, to.column, to.row)) return false;
  let byZones = cache.get(world);
  if (byZones === undefined) cache.set(world, (byZones = new Map()));
  const key = zoneIds.join(' ');
  let areas = byZones.get(key);
  if (areas === undefined) {
    const zones = wind.closedZones
      .filter((zone) => zoneIds.includes(zone.id))
      .map((zone) => zone.polygon.map(([longitude, latitude]) => ({ longitude, latitude })));
    byZones.set(key, (areas = label(world, zones)));
  }
  const start = from.row * grid.columns + from.column;
  const goal = to.row * grid.columns + to.column;
  const startArea = areas.area[start] as number;
  const goalArea = areas.area[goal] as number;
  if (startArea === goalArea) return true;
  return !areas.closed[goal] && (areas.exits.get(startArea)?.has(goalArea) ?? false);
}
