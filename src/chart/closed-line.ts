// The line drawn offshore along a closed coast: the places in a closed zone that are a set
// distance to seaward of the mainland.

import type { Position, World } from '../sim/index.ts';
import type { Land } from './coast.ts';
import { coastIndex } from './marks.ts';
import { CLOSED_LINE } from './style.ts';

interface Field {
  west: number;
  south: number;
  columns: number;
  rows: number;
  /** Degrees to the mainland coast, negative on land, NaN outside the zone. */
  values: Float64Array;
}

const fields = new WeakMap<World, Map<string, Field>>();
const lines = new WeakMap<World, Map<string, Position[][]>>();

function inside(polygon: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let within = false;
  polygon.forEach(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length]!;
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) within = !within;
  });
  return within;
}

function fieldOf(polygon: readonly (readonly [number, number])[], coast: readonly Land[]): Field {
  const mainland = coast.reduce((largest, land) => (land.area > largest.area ? land : largest));
  const { onLand, coastDistance } = coastIndex([mainland]);
  const xs = polygon.map(([x]) => x);
  const ys = polygon.map(([, y]) => y);
  const [west, south] = [Math.min(...xs), Math.min(...ys)];
  const columns = Math.ceil((Math.max(...xs) - west) / CLOSED_LINE.cell) + 1;
  const rows = Math.ceil((Math.max(...ys) - south) / CLOSED_LINE.cell) + 1;
  const values = new Float64Array(columns * rows).fill(Number.NaN);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = west + column * CLOSED_LINE.cell;
      const y = south + row * CLOSED_LINE.cell;
      if (inside(polygon, x, y)) values[row * columns + column] = (onLand(x, y) ? -1 : 1) * coastDistance(x, y);
    }
  }
  return { west, south, columns, rows, values };
}

/** The line where the field equals `level`, as chains of points (marching squares). */
function contour({ west, south, columns, rows, values }: Field, level: number): Position[][] {
  const points = new Map<string, Position>();
  const joins = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    for (const [from, to] of [[a, b], [b, a]] as const) {
      const list = joins.get(from);
      if (list) list.push(to);
      else joins.set(from, [to]);
    }
  };
  const { cell } = CLOSED_LINE;
  for (let row = 0; row + 1 < rows; row += 1) {
    for (let column = 0; column + 1 < columns; column += 1) {
      const corners = [[column, row], [column + 1, row], [column + 1, row + 1], [column, row + 1]] as const;
      const found = corners.map(([x, y]) => values[y * columns + x]!);
      if (found.some(Number.isNaN)) continue;
      const crossed: string[] = [];
      corners.forEach(([ax, ay], i) => {
        const [bx, by] = corners[(i + 1) % 4]!;
        const [a, b] = [found[i]!, found[(i + 1) % 4]!];
        if (a >= level === b >= level) return;
        // Named by the edge, the same from the cell on either side of it.
        const key = `${Math.min(ax, bx)},${Math.min(ay, by)},${ax === bx ? 'v' : 'h'}`;
        const t = (level - a) / (b - a);
        points.set(key, { longitude: west + (ax + (bx - ax) * t) * cell, latitude: south + (ay + (by - ay) * t) * cell });
        crossed.push(key);
      });
      for (let i = 0; i + 1 < crossed.length; i += 2) link(crossed[i]!, crossed[i + 1]!);
    }
  }

  const chains: Position[][] = [];
  const done = new Set<string>();
  // Open chains from their ends first, then whatever closes on itself.
  const starts = [...joins.keys()].sort((a, b) => joins.get(a)!.length - joins.get(b)!.length);
  for (const start of starts) {
    const chain: Position[] = [];
    for (let at: string | undefined = start; at !== undefined && !done.has(at); at = joins.get(at)!.find((next) => !done.has(next))) {
      done.add(at);
      chain.push(points.get(at)!);
    }
    const length = chain.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.longitude - chain[i]!.longitude, p.latitude - chain[i]!.latitude), 0);
    if (length >= CLOSED_LINE.shortest) chains.push(chain);
  }
  return chains;
}

/** How far offshore the line lies at a zoom, in steps, so that few lines are ever made. */
export function offshore(ppd: number): number {
  const d = CLOSED_LINE.far * (23.9 / ppd) ** 0.575;
  return Math.round(Math.min(CLOSED_LINE.far, Math.max(CLOSED_LINE.least, d)) / CLOSED_LINE.level) * CLOSED_LINE.level;
}

export function closedLine(world: World, coast: readonly Land[], zoneId: string, ppd: number): Position[][] {
  const zone = world.wind.closedZones.find((entry) => entry.id === zoneId)!;
  let ofZone = fields.get(world);
  if (ofZone === undefined) fields.set(world, (ofZone = new Map()));
  let field = ofZone.get(zoneId);
  if (field === undefined) ofZone.set(zoneId, (field = fieldOf(zone.polygon, coast)));
  let made = lines.get(world);
  if (made === undefined) lines.set(world, (made = new Map()));
  const distance = offshore(ppd);
  const key = `${zoneId} ${distance.toFixed(2)}`;
  let line = made.get(key);
  if (line === undefined) made.set(key, (line = contour(field, distance)));
  return line;
}
