// The coastlines, prepared once for drawing and for asking whether a place is on land.

import detailed from '../../data/map/coast-10m.json';
import coarse from '../../data/map/coast-50m.json';

export type Ring = readonly (readonly number[])[];

export interface Land {
  /** The outer ring first, then any lakes. */
  rings: Ring[];
  west: number;
  south: number;
  east: number;
  north: number;
  /** Square degrees inside the outer ring. */
  area: number;
}

export function prepareCoast(data: { polygons: number[][][][] }): Land[] {
  return data.polygons.map((rings) => {
    const outer = rings[0]!;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity, doubled = 0;
    outer.forEach(([x, y], i) => {
      const [nextX, nextY] = outer[(i + 1) % outer.length]!;
      doubled += x! * nextY! - nextX! * y!;
      west = Math.min(west, x!);
      east = Math.max(east, x!);
      south = Math.min(south, y!);
      north = Math.max(north, y!);
    });
    return { rings, west, south, east, north, area: Math.abs(doubled) / 2 };
  });
}

export interface Coasts {
  coarse: Land[];
  detailed: Land[];
}

export function loadCoasts(): Coasts {
  return { coarse: prepareCoast(coarse), detailed: prepareCoast(detailed) };
}
