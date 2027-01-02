// Sea routes: A* over the grid, then straightened. A leg is a straight line in
// longitude and latitude (as the chart draws it); its length is the great-circle
// distance between its ends.

import { isSea, tileAt, tileCentre, type Grid, type Position } from './grid.ts';
import type { Reef } from './meetings-schema.ts';
import type { World } from './world.ts';

export const EARTH_RADIUS_KM = 6371;
// Slack, in tiles, so that a line through a tile corner counts as touching it.
const TOUCH = 1e-9;

export interface Route {
  /** First is where it starts, last is where it ends. */
  points: Position[];
  lengthKm: number;
  /** Length of the path through tile centres, before straightening. */
  gridLengthKm: number;
}

export type RouteResult = { ok: true; route: Route } | { ok: false; reason: string };

export interface RouteOptions {
  /** Closed zones. A route may leave one or move inside one, but never enter one. */
  blocked?: readonly (readonly Position[])[];
  /** Reefs: every tile one touches is closed to a route in the same way. */
  shoals?: readonly Reef[];
  /** By tile, 1 where closed, in the same way as a blocked zone: see `closedTiles`. */
  closed?: Uint8Array;
}

export function distanceKm(a: Position, b: Position): number {
  const radians = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * radians) / 2) ** 2 +
    Math.cos(a.latitude * radians) *
      Math.cos(b.latitude * radians) *
      Math.sin(((b.longitude - a.longitude) * radians) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function insidePolygon(polygon: readonly Position[], { longitude, latitude }: Position): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i] as Position;
    const b = polygon[j] as Position;
    if (a.latitude <= latitude !== b.latitude <= latitude) {
      const t = (latitude - a.latitude) / (b.latitude - a.latitude);
      if (longitude < a.longitude + t * (b.longitude - a.longitude)) inside = !inside;
    }
  }
  return inside;
}

/** Sea and blocked flags for every tile, row by row. */
interface Tiles {
  columns: number;
  rows: number;
  sea: Uint8Array;
  blocked: Uint8Array;
  shoal: Uint8Array;
  centres: Position[];
}

const tileCache = new WeakMap<Grid, Map<string, Tiles>>();

const KM_PER_DEGREE = (EARTH_RADIUS_KM * Math.PI) / 180;

/** Whether any part of the tile lies on the reef. */
export function reefTouches(grid: Grid, reef: Reef, column: number, row: number): boolean {
  const west = grid.origin.longitude + column * grid.tileSize;
  const north = grid.origin.latitude - row * grid.tileSize;
  const east = Math.min(west + grid.tileSize, Math.max(west, reef.longitude)) - reef.longitude;
  const south = Math.min(north, Math.max(north - grid.tileSize, reef.latitude)) - reef.latitude;
  return Math.hypot(east * KM_PER_DEGREE * Math.cos((reef.latitude * Math.PI) / 180), south * KM_PER_DEGREE) <= reef.radiusKm;
}

/** Worked out once for each set of zones; a search does not change them. */
function readTiles(grid: Grid, zones: NonNullable<RouteOptions['blocked']>, shoals: readonly Reef[] = []): Tiles {
  let cache = tileCache.get(grid);
  if (cache === undefined) tileCache.set(grid, (cache = new Map()));
  const key = JSON.stringify([zones, shoals]);
  const known = cache.get(key);
  if (known !== undefined) return known;
  const { columns, rows } = grid;
  const sea = new Uint8Array(columns * rows);
  const blocked = new Uint8Array(columns * rows);
  // Reefs are kept apart from closed coasts: a ship leaving a closed coast must still go round them.
  const shoal = new Uint8Array(columns * rows);
  const centres = new Array<Position>(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      sea[index] = isSea(grid, column, row) ? 1 : 0;
      const centre = tileCentre(grid, column, row);
      centres[index] = centre;
      if (zones.length > 0) {
        blocked[index] = zones.some((zone) => insidePolygon(zone, centre)) ? 1 : 0;
      }
      if (shoals.some((reef) => reefTouches(grid, reef, column, row))) shoal[index] = 1;
    }
  }
  const tiles = { columns, rows, sea, blocked, shoal, centres };
  cache.set(key, tiles);
  return tiles;
}

/**
 * True if a ship may sail straight from `a` to `b`: every tile the line passes through
 * or touches is sea, and it meets no blocked tile after meeting an unblocked one, and likewise
 * no tile of a reef after meeting one clear of reefs.
 */
function legIsClear(grid: Grid, tiles: Tiles, a: Position, b: Position): boolean {
  const u1 = (a.longitude - grid.origin.longitude) / grid.tileSize;
  const v1 = (grid.origin.latitude - a.latitude) / grid.tileSize;
  const du = (b.longitude - grid.origin.longitude) / grid.tileSize - u1;
  const dv = (grid.origin.latitude - b.latitude) / grid.tileSize - v1;

  let lastBlocked = -Infinity; // how far along the line each kind is first entered
  let firstOpen = Infinity;
  let lastShoal = -Infinity;
  let firstDeep = Infinity;
  const firstColumn = Math.ceil(Math.min(u1, u1 + du) - TOUCH) - 1;
  const lastColumn = Math.floor(Math.max(u1, u1 + du) + TOUCH);
  for (let column = firstColumn; column <= lastColumn; column += 1) {
    // The part of the line (0 to 1) that lies within this column of tiles.
    let enter = 0;
    let leave = 1;
    if (Math.abs(du) > TOUCH) {
      const t1 = (column - TOUCH - u1) / du;
      const t2 = (column + 1 + TOUCH - u1) / du;
      enter = Math.max(0, Math.min(t1, t2));
      leave = Math.min(1, Math.max(t1, t2));
    }
    if (enter > leave) continue;
    const va = v1 + dv * enter;
    const vb = v1 + dv * leave;
    const firstRow = Math.ceil(Math.min(va, vb) - TOUCH) - 1;
    const lastRow = Math.floor(Math.max(va, vb) + TOUCH);
    for (let row = firstRow; row <= lastRow; row += 1) {
      if (column < 0 || column >= tiles.columns || row < 0 || row >= tiles.rows) return false;
      const index = row * tiles.columns + column;
      if (!tiles.sea[index]) return false;
      let at = enter;
      if (Math.abs(dv) > TOUCH) {
        at = Math.max(enter, Math.min((row - v1) / dv, (row + 1 - v1) / dv));
      }
      if (tiles.blocked[index]) lastBlocked = Math.max(lastBlocked, at);
      else firstOpen = Math.min(firstOpen, at);
      if (tiles.shoal[index]) lastShoal = Math.max(lastShoal, at);
      else firstDeep = Math.min(firstDeep, at);
    }
  }
  return lastBlocked <= firstOpen && lastShoal <= firstDeep;
}

/** Whether a ship may sail straight from one position to another: the rule routes follow. */
export function legOpen(grid: Grid, from: Position, to: Position, blocked: NonNullable<RouteOptions['blocked']> = []): boolean {
  return legIsClear(grid, readTiles(grid, blocked), from, to);
}

/** A binary heap of tile indices, lowest score first, ties by index. */
class Frontier {
  private readonly items: { score: number; index: number }[] = [];

  get size(): number {
    return this.items.length;
  }

  private before(a: number, b: number): boolean {
    const x = this.items[a] as { score: number; index: number };
    const y = this.items[b] as { score: number; index: number };
    return x.score < y.score || (x.score === y.score && x.index < y.index);
  }

  private swap(a: number, b: number): void {
    const x = this.items[a] as { score: number; index: number };
    this.items[a] = this.items[b] as { score: number; index: number };
    this.items[b] = x;
  }

  push(score: number, index: number): void {
    let at = this.items.push({ score, index }) - 1;
    while (at > 0 && this.before(at, (at - 1) >> 1)) {
      this.swap(at, (at - 1) >> 1);
      at = (at - 1) >> 1;
    }
  }

  pop(): number {
    const top = this.items[0] as { score: number; index: number };
    const last = this.items.pop() as { score: number; index: number };
    if (this.items.length > 0) {
      this.items[0] = last;
      let at = 0;
      for (;;) {
        let best = at;
        for (const child of [2 * at + 1, 2 * at + 2]) {
          if (child < this.items.length && this.before(child, best)) best = child;
        }
        if (best === at) break;
        this.swap(at, best);
        at = best;
      }
    }
    return top.index;
  }
}

const STEPS = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
] as const;

/** A*: the tile indices from `start` to `goal`, or undefined if there is no way. */
function search(tiles: Tiles, start: number, goal: number): number[] | undefined {
  const { columns, rows, sea, blocked, shoal } = tiles;
  const centre = (index: number) => tiles.centres[index] as Position;
  const goalCentre = centre(goal);
  const cost = new Float64Array(columns * rows).fill(Infinity);
  const from = new Int32Array(columns * rows).fill(-1);
  const done = new Uint8Array(columns * rows);
  const frontier = new Frontier();
  cost[start] = 0;
  frontier.push(distanceKm(centre(start), goalCentre), start);

  while (frontier.size > 0) {
    const index = frontier.pop();
    if (index === goal) {
      const path = [goal];
      for (let at = goal; at !== start; ) {
        at = from[at] as number;
        path.push(at);
      }
      return path.reverse();
    }
    if (done[index]) continue;
    done[index] = 1;
    const column = index % columns;
    const row = Math.floor(index / columns);
    const here = centre(index);
    for (const [dx, dy] of STEPS) {
      const x = column + dx;
      const y = row + dy;
      if (x < 0 || x >= columns || y < 0 || y >= rows) continue;
      const next = y * columns + x;
      if (!sea[next] || done[next]) continue;
      // No cutting a land corner: both tiles beside a diagonal step must be sea.
      if (dx !== 0 && dy !== 0 && (!sea[row * columns + x] || !sea[y * columns + column])) continue;
      if (!blocked[index] && blocked[next]) continue;
      if (!shoal[index] && shoal[next]) continue;
      const there = centre(next);
      const total = (cost[index] as number) + distanceKm(here, there);
      if (total < (cost[next] as number)) {
        cost[next] = total;
        from[next] = index;
        frontier.push(total + distanceKm(there, goalCentre), next);
      }
    }
  }
  return undefined;
}

function lengthOf(points: readonly Position[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += distanceKm(points[i - 1] as Position, points[i] as Position);
  }
  return total;
}

/** Drops every point that can be skipped by a clear straight leg. */
function straighten(grid: Grid, tiles: Tiles, path: readonly Position[]): Position[] {
  const points = [path[0] as Position];
  let anchor = 0;
  while (anchor < path.length - 1) {
    let next = path.length - 1;
    // The following point is always allowed: the search has already approved that step.
    while (next > anchor + 1 && !legIsClear(grid, tiles, path[anchor] as Position, path[next] as Position)) {
      next -= 1;
    }
    points.push(path[next] as Position);
    anchor = next;
  }
  return points;
}

const samePlace = (a: Position, b: Position) => a.longitude === b.longitude && a.latitude === b.latitude;

export function findRoute(grid: Grid, from: Position, to: Position, options: RouteOptions = {}): RouteResult {
  let tiles = readTiles(grid, options.blocked ?? [], options.shoals ?? []);
  const indexOf = (position: Position): number | undefined => {
    const { column, row } = tileAt(grid, position.longitude, position.latitude);
    if (column < 0 || column >= grid.columns || row < 0 || row >= grid.rows) return undefined;
    return row * grid.columns + column;
  };
  const ends = [
    { name: 'start', position: from, index: indexOf(from) },
    { name: 'destination', position: to, index: indexOf(to) },
  ] as const;
  for (const { name, index } of ends) {
    if (index === undefined) return { ok: false, reason: `the ${name} is outside the chart` };
    if (!tiles.sea[index]) return { ok: false, reason: `the ${name} is on land` };
  }

  const { closed } = options;
  if (closed !== undefined) {
    const blocked = tiles.blocked.slice();
    for (let i = 0; i < blocked.length; i += 1) blocked[i]! |= closed[i]!;
    tiles = { ...tiles, blocked };
  }

  // Where the rule is the same both ways, always work from the same end, so that the
  // way back is the same path reversed.
  const open = ends.every((end) => !tiles.blocked[end.index as number] && !tiles.shoal[end.index as number]);
  const reverse =
    open &&
    (from.longitude - to.longitude || from.latitude - to.latitude) > 0;
  const [first, last] = reverse ? [ends[1], ends[0]] : ends;

  const path = search(tiles, first.index as number, last.index as number);
  if (path === undefined) return { ok: false, reason: 'there is no route: the way is closed' };

  const centres = path.map((index) =>
    tileCentre(grid, index % grid.columns, Math.floor(index / grid.columns)),
  );
  // Start and end exactly where asked, going through the end tiles' centres if need be.
  const full = [first.position, ...centres, last.position].filter(
    (point, i, all) => i === 0 || !samePlace(point, all[i - 1] as Position),
  );
  if (full.length === 1) full.push(last.position);
  const points = straighten(grid, tiles, full);
  const gridLengthKm = lengthOf(full);
  if (reverse) points.reverse();
  return { ok: true, route: { points, lengthKm: lengthOf(points), gridLengthKm } };
}

const portRoutes = new WeakMap<readonly Reef[], Map<string, RouteResult>>();

/** The route between two ports' anchorages, remembered for next time. Do not change it. */
export function portRoute(world: World, fromPortId: string, toPortId: string): RouteResult {
  let cache = portRoutes.get(world.reefs);
  if (cache === undefined) portRoutes.set(world.reefs, (cache = new Map()));
  const key = `${fromPortId} ${toPortId}`;
  let result = cache.get(key);
  if (result === undefined) {
    const from = world.grid.anchorages[fromPortId];
    const to = world.grid.anchorages[toPortId];
    if (!from || !to) return { ok: false, reason: `unknown port "${from ? toPortId : fromPortId}"` };
    result = findRoute(
      world.grid,
      tileCentre(world.grid, from.column, from.row),
      tileCentre(world.grid, to.column, to.row),
      { shoals: world.reefs },
    );
    cache.set(key, result);
  }
  return result;
}

// A sailing ship asks for the same legs at every step. A route's points are never changed
// in place, so their lengths are worked out once.
const legCache = new WeakMap<readonly Position[], number[]>();

/** The length of each leg of a route. */
export function legLengths(points: readonly Position[]): readonly number[] {
  let lengths = legCache.get(points);
  if (lengths === undefined) {
    lengths = points.slice(1).map((point, i) => distanceKm(points[i] as Position, point));
    legCache.set(points, lengths);
  }
  return lengths;
}

/** The position `km` along a route from its start, held to the ends of the route. */
export function pointAlong(route: Pick<Route, 'points'>, km: number): Position {
  let remaining = Math.max(0, km);
  const lengths = legLengths(route.points);
  for (let i = 1; i < route.points.length; i += 1) {
    const a = route.points[i - 1] as Position;
    const b = route.points[i] as Position;
    const leg = lengths[i - 1] as number;
    if (remaining < leg) {
      const t = remaining / leg;
      return {
        longitude: a.longitude + t * (b.longitude - a.longitude),
        latitude: a.latitude + t * (b.latitude - a.latitude),
      };
    }
    remaining -= leg;
  }
  return { ...(route.points.at(-1) as Position) };
}
