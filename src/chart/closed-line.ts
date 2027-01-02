// The line drawn offshore along a closed coast: where the closed water of a zone ends, by
// the same measure of the shore that the rules close it by.

import { closedness, coastDegrees, zoneOutline, type Position, type World } from '../sim/index.ts';
import { CLOSED_LINE } from './style.ts';

interface Field {
  west: number;
  south: number;
  columns: number;
  rows: number;
  /** Degrees outside the closed water, negative within; NaN on land. */
  values: Float64Array;
}

const lines = new WeakMap<World, Map<string, Position[][]>>();

function fieldOf(world: World, zone: World['wind']['closedZones'][number]): Field {
  const outline = zoneOutline(zone);
  const xs = outline.map(({ longitude }) => longitude);
  const ys = outline.map(({ latitude }) => latitude);
  const { cell } = CLOSED_LINE;
  // A cell or two beyond the outline, so that its sides can be drawn.
  const [west, south] = [Math.min(...xs) - 2 * cell, Math.min(...ys) - 2 * cell];
  const columns = Math.ceil((Math.max(...xs) - west) / cell) + 3;
  const rows = Math.ceil((Math.max(...ys) - south) / cell) + 3;
  const values = new Float64Array(columns * rows).fill(Number.NaN);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const at = { longitude: west + column * cell, latitude: south + row * cell };
      // A cell's width onto the land, so that the line comes down to the shore.
      if (coastDegrees(world, at) >= -cell) values[row * columns + column] = closedness(world, zone, at);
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

/** The edge of a zone\u2019s closed water, as chains of points; none for a zone closed all over. */
export function closedLine(world: World, zoneId: string): Position[][] {
  const zone = world.wind.closedZones.find((entry) => entry.id === zoneId)!;
  if (zone.reachDegrees === undefined) return [];
  let made = lines.get(world);
  if (made === undefined) lines.set(world, (made = new Map()));
  let line = made.get(zoneId);
  if (line === undefined) made.set(zoneId, (line = contour(fieldOf(world, zone), 0)));
  return line;
}
