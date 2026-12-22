// Turns the downloaded land polygons into the sea grid and the clipped coastlines.
// No network and no clock: the same inputs always give the same bytes.

export const GRID = {
  origin: { longitude: 30, latitude: 31 }, // north-west corner
  tileSize: 0.225,
  columns: 258,
  rows: 196,
} as const;

const SAMPLES_PER_SIDE = 5;
const COAST_MARGIN = 2;
const MAX_ANCHORAGE_TILES = 3;

export type Point = [number, number]; // longitude, latitude
export type Ring = Point[];
export type Polygon = Ring[]; // outer ring, then holes

export interface Tile {
  column: number;
  row: number;
}

export interface Override extends Tile {
  to: 'sea' | 'land';
  note: string;
}

export interface PortPosition {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
}

export interface GridFile {
  origin: { longitude: number; latitude: number };
  tileSize: number;
  columns: number;
  rows: number;
  /** One string per row, north first: "0" sea, "1" land. */
  tiles: string[];
  anchorages: Record<string, Tile>;
}

export function readPolygons(geojson: string): Polygon[] {
  const data = JSON.parse(geojson) as {
    features: { geometry: { type: string; coordinates: unknown } }[];
  };
  return data.features.flatMap(({ geometry }) => {
    if (geometry.type === 'Polygon') return [geometry.coordinates as Polygon];
    if (geometry.type === 'MultiPolygon') return geometry.coordinates as Polygon[];
    throw new Error(`Unexpected geometry: ${geometry.type}`);
  });
}

/**
 * Land rule: each tile is sampled at 5 x 5 evenly spaced points (a scan line at a time,
 * even-odd over all rings, so holes are not land). It is land if 13 or more are land.
 */
export function sampleLand(polygons: readonly Polygon[]): boolean[] {
  const { origin, tileSize, columns, rows } = GRID;
  const spacing = tileSize / SAMPLES_PER_SIDE;
  const lines = rows * SAMPLES_PER_SIDE;
  const crossings: number[][] = Array.from({ length: lines }, () => []);
  const lineLatitude = (line: number) => origin.latitude - (line + 0.5) * spacing;

  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (let i = 0; i + 1 < ring.length; i += 1) {
        const [x1, y1] = ring[i] as Point;
        const [x2, y2] = ring[i + 1] as Point;
        const first = Math.max(0, Math.floor((origin.latitude - Math.max(y1, y2)) / spacing - 1));
        const last = Math.min(lines - 1, Math.ceil((origin.latitude - Math.min(y1, y2)) / spacing));
        for (let line = first; line <= last; line += 1) {
          const y = lineLatitude(line);
          if (y1 <= y !== y2 <= y) crossings[line]?.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
    }
  }

  const landSamples = new Array<number>(columns * rows).fill(0);
  crossings.forEach((list, line) => {
    list.sort((a, b) => a - b);
    const row = Math.floor(line / SAMPLES_PER_SIDE);
    let passed = 0;
    for (let sample = 0; sample < columns * SAMPLES_PER_SIDE; sample += 1) {
      const x = origin.longitude + (sample + 0.5) * spacing;
      while (passed < list.length && (list[passed] as number) < x) passed += 1;
      if (passed % 2 === 1) {
        const index = row * columns + Math.floor(sample / SAMPLES_PER_SIDE);
        landSamples[index] = (landSamples[index] ?? 0) + 1;
      }
    }
  });

  return landSamples.map((count) => count * 2 > SAMPLES_PER_SIDE ** 2);
}

/** The four tiles that share an edge with `index`. */
function neighbours(index: number): number[] {
  const { columns, rows } = GRID;
  const column = index % columns;
  const row = Math.floor(index / columns);
  const found: number[] = [];
  if (column > 0) found.push(index - 1);
  if (column < columns - 1) found.push(index + 1);
  if (row > 0) found.push(index - columns);
  if (row < rows - 1) found.push(index + columns);
  return found;
}

/** Turns every sea tile outside the largest body of sea into land. */
export function fillCutOffSea(land: readonly boolean[]): boolean[] {
  const seen = new Array<boolean>(land.length).fill(false);
  let largest: number[] = [];
  for (let start = 0; start < land.length; start += 1) {
    if (land[start] || seen[start]) continue;
    const body = [start];
    seen[start] = true;
    for (let at = 0; at < body.length; at += 1) {
      for (const next of neighbours(body[at] as number)) {
        if (!land[next] && !seen[next]) {
          seen[next] = true;
          body.push(next);
        }
      }
    }
    if (body.length > largest.length) largest = body;
  }
  const filled = new Array<boolean>(land.length).fill(true);
  for (const index of largest) filled[index] = false;
  return filled;
}

export function tileCentre({ column, row }: Tile): { longitude: number; latitude: number } {
  return {
    longitude: GRID.origin.longitude + (column + 0.5) * GRID.tileSize,
    latitude: GRID.origin.latitude - (row + 0.5) * GRID.tileSize,
  };
}

export function distanceKm(
  a: { longitude: number; latitude: number },
  b: { longitude: number; latitude: number },
): number {
  const radians = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * radians) / 2) ** 2 +
    Math.cos(a.latitude * radians) *
      Math.cos(b.latitude * radians) *
      Math.sin(((b.longitude - a.longitude) * radians) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The sea tile beside land nearest the port, no more than 3 tile widths from it. */
export function findAnchorage(land: readonly boolean[], port: PortPosition): Tile {
  let best: Tile | undefined;
  let bestDistance = Infinity;
  for (let index = 0; index < land.length; index += 1) {
    if (land[index] || !neighbours(index).some((next) => land[next])) continue;
    const tile = { column: index % GRID.columns, row: Math.floor(index / GRID.columns) };
    const centre = tileCentre(tile);
    const degrees = Math.hypot(centre.longitude - port.longitude, centre.latitude - port.latitude);
    if (degrees > MAX_ANCHORAGE_TILES * GRID.tileSize) continue;
    const distance = distanceKm(port, centre);
    if (distance < bestDistance) {
      best = tile;
      bestDistance = distance;
    }
  }
  if (best === undefined) {
    throw new Error(
      `No anchorage within ${MAX_ANCHORAGE_TILES} tiles of port "${port.id}"; add an override`,
    );
  }
  return best;
}

export function buildGrid(
  polygons: readonly Polygon[],
  overrides: readonly Override[],
  ports: readonly PortPosition[],
): GridFile {
  const { columns, rows } = GRID;
  const sampled = sampleLand(polygons);
  for (const { column, row, to, note } of overrides) {
    const inside = Number.isInteger(column) && Number.isInteger(row) &&
      column >= 0 && column < columns && row >= 0 && row < rows;
    if (!inside || (to !== 'sea' && to !== 'land') || !note) {
      throw new Error(`Bad override: ${JSON.stringify({ column, row, to, note })}`);
    }
    sampled[row * columns + column] = to === 'land';
  }
  const land = fillCutOffSea(sampled);
  return {
    origin: { ...GRID.origin },
    tileSize: GRID.tileSize,
    columns,
    rows,
    tiles: Array.from({ length: rows }, (_, row) =>
      land.slice(row * columns, (row + 1) * columns).map((isLand) => (isLand ? '1' : '0')).join(''),
    ),
    anchorages: Object.fromEntries(ports.map((port) => [port.id, findAnchorage(land, port)])),
  };
}

// Sutherland-Hodgman: keep the part of a ring on one side of a straight edge.
function clipSide(ring: Ring, axis: 0 | 1, limit: number, keepAbove: boolean): Ring {
  const inside = (point: Point) => (keepAbove ? point[axis] >= limit : point[axis] <= limit);
  const out: Ring = [];
  ring.forEach((point, i) => {
    const previous = ring[(i + ring.length - 1) % ring.length] as Point;
    if (inside(point) !== inside(previous)) {
      const t = (limit - previous[axis]) / (point[axis] - previous[axis]);
      out.push([
        previous[0] + t * (point[0] - previous[0]),
        previous[1] + t * (point[1] - previous[1]),
      ]);
    }
    if (inside(point)) out.push(point);
  });
  return out;
}

/** Returns a closed ring with rounded coordinates, or undefined if nothing is left. */
function clipRing(ring: Ring, decimals: number): Ring | undefined {
  const { origin, tileSize, columns, rows } = GRID;
  let out = ring.slice(0, -1); // GeoJSON repeats the first point at the end
  out = clipSide(out, 0, origin.longitude - COAST_MARGIN, true);
  out = clipSide(out, 0, origin.longitude + columns * tileSize + COAST_MARGIN, false);
  out = clipSide(out, 1, origin.latitude - rows * tileSize - COAST_MARGIN, true);
  out = clipSide(out, 1, origin.latitude + COAST_MARGIN, false);

  const rounded: Ring = [];
  for (const [x, y] of out) {
    const point: Point = [Number(x.toFixed(decimals)), Number(y.toFixed(decimals))];
    const last = rounded.at(-1);
    if (last === undefined || last[0] !== point[0] || last[1] !== point[1]) rounded.push(point);
  }
  const first = rounded[0];
  const last = rounded.at(-1);
  if (first && last && rounded.length > 1 && first[0] === last[0] && first[1] === last[1]) {
    rounded.pop();
  }
  return rounded.length < 3 ? undefined : [...rounded, rounded[0] as Point];
}

export function clipCoast(polygons: readonly Polygon[], decimals: number): Polygon[] {
  return polygons.flatMap((polygon) => {
    const [outer, ...holes] = polygon.map((ring) => clipRing(ring, decimals));
    if (outer === undefined) return [];
    return [[outer, ...holes.filter((hole) => hole !== undefined)]];
  });
}

export interface MapInputs {
  land10m: string; // GeoJSON text
  land50m: string;
  overrides: readonly Override[];
  ports: readonly PortPosition[];
}

/** The contents of the three generated files, by file name. */
export function buildMapFiles(inputs: MapInputs) {
  const land10m = readPolygons(inputs.land10m);
  const grid = buildGrid(land10m, inputs.overrides, inputs.ports);
  const coast = (polygons: Polygon[], decimals: number) =>
    `${JSON.stringify({ polygons: clipCoast(polygons, decimals) })}\n`;
  return {
    'grid.json': `${JSON.stringify(grid, null, 1)}\n`,
    'coast-10m.json': coast(land10m, 4),
    'coast-50m.json': coast(readPolygons(inputs.land50m), 3),
  };
}
