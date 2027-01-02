// The closed coast: the sea of a zone that lies within the zone's reach of the mainland
// shore. The one rule, for the held heading, the hull, the courses and the line drawn.

import { coastIndex, type IndexedLand } from './coast-index.ts';
import { isSea, tileAt, tileCentre, type Grid, type Position } from './grid.ts';
import { reefAhead } from './reefs.ts';
import { distanceKm, insidePolygon, legOpen } from './routes.ts';
import type { World } from './world.ts';

type Zone = World['wind']['closedZones'][number];

/** Degrees between the places asked along a step for the edge of closed water. */
const SAMPLE_DEGREES = 0.02;
const HALVINGS = 16;
/** Degrees: more than any stand-off and half a tile's diagonal. */
const OUTLINE_FAR = 1;

const mainlands = new WeakMap<World['coast'], ReturnType<typeof coastIndex>>();

function landOf(rings: number[][][]): IndexedLand {
  const outer = rings[0]!;
  let doubled = 0;
  outer.forEach(([x, y], i) => {
    const [nextX, nextY] = outer[(i + 1) % outer.length]!;
    doubled += x! * nextY! - nextX! * y!;
  });
  return { rings, area: Math.abs(doubled) / 2 };
}

function mainlandOf(world: World) {
  let index = mainlands.get(world.coast);
  if (index === undefined) {
    const largest = world.coast.polygons.map(landOf).reduce((most, land) => (land.area > most.area ? land : most));
    mainlands.set(world.coast, (index = coastIndex([largest])));
  }
  return index;
}

/** Degrees from a place to the mainland shore, negative on land; not measured far out. */
export function coastDegrees(world: World, { longitude, latitude }: Position): number {
  const { onLand, coastDistance } = mainlandOf(world);
  return (onLand(longitude, latitude) ? -1 : 1) * coastDistance(longitude, latitude);
}

const corners = new WeakMap<Zone['polygon'], Position[]>();

export function zoneOutline(zone: Zone): Position[] {
  let found = corners.get(zone.polygon);
  if (found === undefined) {
    corners.set(zone.polygon, (found = zone.polygon.map(([longitude, latitude]) => ({ longitude, latitude }))));
  }
  return found;
}

/** Whether a place is water this zone closes in its season. A zone with no reach closes all of its outline. */
export function closedWater(world: World, zone: Zone, position: Position, margin = 0): boolean {
  if (!insidePolygon(zoneOutline(zone), position)) return false;
  return zone.reachDegrees === undefined || coastDegrees(world, position) <= zone.reachDegrees + margin;
}

/** Degrees from a place to the nearest side of an outline: negative inside it. */
function outlineDegrees(outline: readonly Position[], { longitude: x, latitude: y }: Position): number {
  let least = Infinity;
  outline.forEach((from, i) => {
    const to = outline[(i + 1) % outline.length]!;
    const [vx, vy] = [to.longitude - from.longitude, to.latitude - from.latitude];
    const t = Math.min(1, Math.max(0, ((x - from.longitude) * vx + (y - from.latitude) * vy) / (vx * vx + vy * vy || 1)));
    least = Math.min(least, Math.hypot(x - from.longitude - t * vx, y - from.latitude - t * vy));
  });
  return insidePolygon(outline, { longitude: x, latitude: y }) ? -least : least;
}

/**
 * How far in degrees a place lies outside a zone's closed water: 0 on its edge, negative
 * within. The edge is the zone's reach from the shore and, where that water is cut off by the
 * outline, the outline's own side. The line drawn is this edge.
 */
export function closedness(world: World, zone: Zone, position: Position): number {
  const outline = outlineDegrees(zoneOutline(zone), position);
  // Well outside the outline the shore need not be measured: the outline's distance will do.
  if (zone.reachDegrees === undefined || outline > OUTLINE_FAR) return outline;
  return Math.max(outline, coastDegrees(world, position) - zone.reachDegrees);
}

const standOffOf = (zone: Zone) => zone.standOffDegrees ?? 0;

const zoneMasks = new WeakMap<Zone, WeakMap<Grid, Uint8Array>>();
const unions = new WeakMap<World, Map<string, Uint8Array>>();

/**
 * By tile, whether a plotted course keeps out of it: any part of it may be closed water or
 * nearer to it than a ship stands off, by its centre and half its diagonal.
 */
function zoneMask(world: World, zone: Zone): Uint8Array {
  const { grid } = world;
  let byGrid = zoneMasks.get(zone);
  if (byGrid === undefined) zoneMasks.set(zone, (byGrid = new WeakMap()));
  let mask = byGrid.get(grid);
  if (mask === undefined) {
    const margin = grid.tileSize * Math.SQRT1_2 + standOffOf(zone);
    mask = new Uint8Array(grid.columns * grid.rows);
    for (let row = 0; row < grid.rows; row += 1) {
      for (let column = 0; column < grid.columns; column += 1) {
        if (closedness(world, zone, tileCentre(grid, column, row)) <= margin) mask[row * grid.columns + column] = 1;
      }
    }
    byGrid.set(grid, mask);
  }
  return mask;
}

/** The tiles closed to courses while these zones are closed. Do not change it. */
export function closedTiles(world: World, zoneIds: readonly string[]): Uint8Array {
  let known = unions.get(world);
  if (known === undefined) unions.set(world, (known = new Map()));
  const key = zoneIds.join(' ');
  let union = known.get(key);
  if (union === undefined) {
    union = new Uint8Array(world.grid.columns * world.grid.rows);
    for (const zone of world.wind.closedZones) {
      if (!zoneIds.includes(zone.id)) continue;
      const mask = zoneMask(world, zone);
      for (let i = 0; i < union.length; i += 1) union[i]! |= mask[i]!;
    }
    known.set(key, union);
  }
  return union;
}

/**
 * How far along the straight line from `from` to `to`, as a share, the ship must stop for
 * closed water, and which zone's; null if she need not. She stops short of the edge by the
 * zone's stand-off. Lying nearer than that already, she may go no nearer; lying in the closed
 * water, she may move about in it.
 */
export function closedEntry(
  world: World, zones: readonly Zone[], from: Position, to: Position,
): { share: number; zone: Zone } | null {
  if (zones.length === 0) return null;
  const length = Math.hypot(to.longitude - from.longitude, to.latitude - from.latitude);
  const samples = Math.max(1, Math.ceil(length / SAMPLE_DEGREES));
  const along = (share: number): Position => ({
    longitude: from.longitude + (to.longitude - from.longitude) * share,
    latitude: from.latitude + (to.latitude - from.latitude) * share,
  });
  let first: { share: number; zone: Zone } | null = null;
  for (const zone of zones) {
    const here = closedness(world, zone, from);
    // Further off than the step and the stand-off: nothing to meet.
    if (here > length + standOffOf(zone)) continue;
    const least = Math.max(0, Math.min(standOffOf(zone), here - 1e-9));
    const shut = (at: Position) => (least === 0 ? closedWater(world, zone, at) : closedness(world, zone, at) < least);
    let inside = shut(from);
    for (let i = 1; i <= samples; i += 1) {
      const closed = shut(along(i / samples));
      if (closed && !inside) {
        let [open, closedAt] = [(i - 1) / samples, i / samples];
        for (let halving = 0; halving < HALVINGS; halving += 1) {
          const middle = (open + closedAt) / 2;
          if (shut(along(middle))) closedAt = middle;
          else open = middle;
        }
        if (first === null || open < first.share) first = { share: open, zone };
        break;
      }
      inside = closed;
    }
  }
  return first;
}

/** Tiles round a ship searched for water a course may be plotted from. */
const STAND_OFF_TILES = 3;

/**
 * Where a course may be plotted from or to, for a place whose own tile courses keep out of
 * though the place is open water: tile centres near by, clear of the closed water all over,
 * reached from the place by a straight leg that keeps off the coast. Nearest first. The place
 * itself if its tile will do, or if it lies in closed water and may only be left.
 */
export function courseEnds(world: World, zoneIds: readonly string[], position: Position): Position[] {
  const { grid } = world;
  const zones = world.wind.closedZones.filter((zone) => zoneIds.includes(zone.id));
  const closed = closedTiles(world, zoneIds);
  const { column, row } = tileAt(grid, position.longitude, position.latitude);
  const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < grid.columns && y < grid.rows;
  if (!inGrid(column, row) || !closed[row * grid.columns + column] || zones.some((zone) => closedWater(world, zone, position))) {
    return [position];
  }
  const found: Position[] = [];
  for (let y = row - STAND_OFF_TILES; y <= row + STAND_OFF_TILES; y += 1) {
    for (let x = column - STAND_OFF_TILES; x <= column + STAND_OFF_TILES; x += 1) {
      if (!inGrid(x, y) || !isSea(grid, x, y) || closed[y * grid.columns + x]) continue;
      const centre = tileCentre(grid, x, y);
      if (legOpen(grid, position, centre) && reefAhead(world, position, centre) === null
        && closedEntry(world, zones, position, centre) === null) found.push(centre);
    }
  }
  return found.sort((a, b) => distanceKm(position, a) - distanceKm(position, b));
}
