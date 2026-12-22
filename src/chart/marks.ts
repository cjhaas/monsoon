// Hills, dunes and palms. Each is made once, at a place on the map, with a rank: a closer
// zoom shows higher ranks as well, and nothing ever moves. Nothing here reads the view.

import { nextFraction, seedRandom, type ChartData, type Position } from '../sim/index.ts';
import type { Land } from './coast.ts';
import { grow, HILL, MARK_INLAND, TOWN_CLEARANCE } from './style.ts';

export type MarkKind = 'hill' | 'dune' | 'palm';

export interface Mark extends Position {
  kind: MarkKind;
  /** From 0 to 1; the lowest ranks show at the widest view. */
  rank: number;
  /** Degrees to the nearest coast, and to the nearest port. */
  inland: number;
  town: number;
  /** From 0 to 1: where in its range of sizes this one is. */
  size: number;
}

/** Degrees. Coast distances are not measured past this. */
const FAR = 1.5;
/** Marks go only on land at least this large, in square degrees. */
const LARGE = 1;
const CELL = 0.5;

interface Segment { ax: number; ay: number; bx: number; by: number }

/** The coast's segments by the cells and by the rows they cross. */
export function coastIndex(coast: readonly Land[]) {
  const cells = new Map<string, Segment[]>();
  const rows = new Map<number, Segment[]>();
  const add = <K>(map: Map<K, Segment[]>, key: K, segment: Segment) => {
    const list = map.get(key);
    if (list) list.push(segment);
    else map.set(key, [segment]);
  };
  const cell = (value: number) => Math.floor(value / CELL);
  for (const land of coast) {
    if (land.area < LARGE) continue;
    for (const ring of land.rings) {
      ring.forEach((from, i) => {
        const to = ring[(i + 1) % ring.length]!;
        const segment = { ax: from[0]!, ay: from[1]!, bx: to[0]!, by: to[1]! };
        const [west, east] = [Math.min(segment.ax, segment.bx), Math.max(segment.ax, segment.bx)];
        const [south, north] = [Math.min(segment.ay, segment.by), Math.max(segment.ay, segment.by)];
        for (let y = cell(south); y <= cell(north); y += 1) {
          add(rows, y, segment);
          for (let x = cell(west); x <= cell(east); x += 1) add(cells, `${x},${y}`, segment);
        }
      });
    }
  }

  return {
    onLand(x: number, y: number): boolean {
      let inside = false;
      for (const { ax, ay, bx, by } of rows.get(cell(y)) ?? []) {
        if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      }
      return inside;
    },
    coastDistance(x: number, y: number): number {
      let least = FAR * FAR;
      for (let row = cell(y - FAR); row <= cell(y + FAR); row += 1) {
        for (let column = cell(x - FAR); column <= cell(x + FAR); column += 1) {
          // No segment in a cell further off than the best so far can be nearer.
          const dx = Math.max(column * CELL - x, 0, x - (column + 1) * CELL);
          const dy = Math.max(row * CELL - y, 0, y - (row + 1) * CELL);
          if (dx * dx + dy * dy >= least) continue;
          for (const { ax, ay, bx, by } of cells.get(`${column},${row}`) ?? []) {
            const [vx, vy] = [bx - ax, by - ay];
            const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
            least = Math.min(least, (x - ax - t * vx) ** 2 + (y - ay - t * vy) ** 2);
          }
        }
      }
      return Math.sqrt(least);
    },
  };
}

/** 0, 1/2, 1/4, 3/4, …: any first part of it is spread evenly along the line. */
function spread(i: number): number {
  let result = 0;
  for (let bit = 0.5; i > 0; i >>= 1, bit /= 2) if (i & 1) result += bit;
  return result;
}

/** The nearest the coast a mark can ever be shown: at the closest zoom. */
export function leastInland(chart: ChartData): number {
  return (MARK_INLAND * grow(chart.maxPixelsPerDegree)) / chart.maxPixelsPerDegree;
}

export function makeMarks(chart: ChartData, coast: readonly Land[], towns: readonly Position[]): Mark[] {
  const { onLand, coastDistance } = coastIndex(coast);
  const state = seedRandom(chart.markSeed);
  const random = () => nextFraction(state);
  const between = (low: number, high: number) => low + random() * (high - low);
  const nearest = leastInland(chart);
  const { bounds } = chart;
  const marks: Mark[] = [];

  const place = (kind: MarkKind, longitude: number, latitude: number, rank: number, wanted?: (inland: number) => boolean) => {
    const size = random();
    if (longitude < bounds.west || longitude > bounds.east || latitude < bounds.south || latitude > bounds.north) return;
    if (!onLand(longitude, latitude)) return;
    const inland = coastDistance(longitude, latitude);
    if (inland < nearest || wanted?.(inland) === false) return;
    const town = Math.min(...towns.map((at) => Math.hypot(at.longitude - longitude, at.latitude - latitude)));
    marks.push({ kind, longitude, latitude, rank, inland, town, size });
  };

  for (const range of chart.ranges) {
    const legs = range.slice(1).map(([x, y], i) => ({ from: range[i]!, to: [x, y] as const, length: Math.hypot(x - range[i]![0], y - range[i]![1]) }));
    const length = legs.reduce((sum, leg) => sum + leg.length, 0);
    const count = Math.max(1, Math.floor(length / chart.hillSpacingDegrees));
    const rowsOfHills = length > 2 ? 2 : 1;
    for (let i = 0; i <= count; i += 1) {
      let along = (i / count) * length;
      let leg = 0;
      while (leg < legs.length - 1 && along > legs[leg]!.length) along -= legs[leg++]!.length;
      const { from, to, length: run } = legs[leg]!;
      const t = run === 0 ? 0 : Math.min(1, along / run);
      for (let row = 0; row < rowsOfHills; row += 1) {
        const x = from[0] + (to[0] - from[0]) * t + between(-HILL.jitter, HILL.jitter) + row * HILL.rowEast;
        const y = from[1] + (to[1] - from[1]) * t + between(-HILL.jitter, HILL.jitter) - row * HILL.rowSouth;
        place('hill', x, y, spread(i * rowsOfHills + row));
      }
    }
  }

  for (const desert of chart.deserts) {
    for (let i = 0; i < Math.round(desert.count * chart.dunesPerDesertCount); i += 1) {
      place('dune', between(desert.west, desert.east), between(desert.south, desert.north), random());
    }
  }

  for (const green of chart.greens) {
    const count = Math.round((green.east - green.west) * (green.north - green.south) * chart.palmsPerSquareDegree);
    for (let i = 0; i < count; i += 1) {
      const x = between(green.west, green.east);
      const y = between(green.south, green.north);
      const rank = random();
      const chance = random();
      place('palm', x, y, rank, (inland) => chance < (chart.palmBands.find((band) => inland < band.withinDegrees)?.chance ?? 0));
    }
  }
  return marks;
}

/** The share of each kind shown at a zoom, read between the rows of the table by ratio. */
export function shownShare(chart: ChartData, ppd: number): Record<MarkKind, number> {
  const rows = chart.shownByZoom;
  let i = rows.findIndex((row) => row.pixelsPerDegree >= ppd);
  if (i === -1) i = rows.length - 1;
  const high = rows[i]!;
  const low = rows[Math.max(0, i - 1)]!;
  const span = Math.log(high.pixelsPerDegree / low.pixelsPerDegree);
  const t = span === 0 ? 0 : Math.min(1, Math.max(0, Math.log(ppd / low.pixelsPerDegree) / span));
  const at = (a: number, b: number) => a + (b - a) * t;
  return { hill: at(low.hills, high.hills), dune: at(low.dunes, high.dunes), palm: at(low.palms, high.palms) };
}

/** Which marks show at a zoom. A closer zoom always shows these and may show more. */
export function marksShown(chart: ChartData, marks: readonly Mark[], ppd: number): Mark[] {
  const share = shownShare(chart, ppd);
  const g = grow(ppd);
  const inland = (MARK_INLAND * g) / ppd;
  const town = (TOWN_CLEARANCE * g) / ppd;
  return marks.filter((mark) => mark.rank < share[mark.kind] && mark.inland >= inland && mark.town >= town);
}
