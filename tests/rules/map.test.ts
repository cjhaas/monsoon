import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFromCache, isCached } from '../../tools/build-map.ts';
import { buildGrid, type Polygon } from '../../tools/lib/map-core.ts';
import { buildWorld, isSea, tileAt, tileCentre, type Grid, type Tile } from '../../src/sim';
import { dataDir, rawData, testWorld } from './helpers';

const { grid, ports } = testWorld();

const key = ({ column, row }: Tile) => row * grid.columns + column;
const at = (longitude: number, latitude: number) => tileAt(grid, longitude, latitude);
const seaAt = (longitude: number, latitude: number) => {
  const tile = at(longitude, latitude);
  return isSea(grid, tile.column, tile.row);
};

const sharingAnEdge = ({ column, row }: Tile): Tile[] => [
  { column: column - 1, row },
  { column: column + 1, row },
  { column, row: row - 1 },
  { column, row: row + 1 },
];

interface Box {
  west: number;
  east: number;
  south: number;
  north: number;
}

/** Every sea tile reachable from `start` across shared edges, never entering `blocked`. */
function flood(start: Tile, blocked?: Box): Set<number> {
  const seen = new Set([key(start)]);
  const queue = [start];
  for (const tile of queue) {
    for (const next of sharingAnEdge(tile)) {
      if (!isSea(grid, next.column, next.row) || seen.has(key(next))) continue;
      const { longitude, latitude } = tileCentre(grid, next.column, next.row);
      if (
        blocked &&
        longitude >= blocked.west && longitude <= blocked.east &&
        latitude >= blocked.south && latitude <= blocked.north
      ) continue;
      seen.add(key(next));
      queue.push(next);
    }
  }
  return seen;
}

function anchorage(portId: string): Tile {
  const tile = grid.anchorages[portId];
  if (!tile) throw new Error(`no anchorage for ${portId}`);
  return tile;
}

describe('sea grid', () => {
  it('covers the planned area', () => {
    expect([grid.columns, grid.rows, grid.tileSize]).toEqual([258, 196, 0.225]);
    expect(grid.origin).toEqual({ longitude: 30, latitude: 31 });
    expect(grid.tiles).toHaveLength(196);
    for (const line of grid.tiles) expect(line).toMatch(/^[01]{258}$/);
  });

  it('converts tiles to positions and back', () => {
    for (let row = 0; row < grid.rows; row += 1) {
      for (let column = 0; column < grid.columns; column += 1) {
        const { longitude, latitude } = tileCentre(grid, column, row);
        expect(tileAt(grid, longitude, latitude)).toEqual({ column, row });
      }
    }
  }, 30_000);

  it('knows sea from land, and counts nothing outside the grid as sea', () => {
    expect(seaAt(65, 10)).toBe(true);
    expect(seaAt(45, 22)).toBe(false);
    expect(seaAt(78, 20)).toBe(false);
    expect(seaAt(36, 0)).toBe(false);
    for (const [column, row] of [[-1, 100], [258, 100], [200, -1], [200, 196]] as const) {
      expect(isSea(grid, column, row)).toBe(false);
    }
  });

  it('gives every port an anchorage: sea, beside land, within 3 tiles', () => {
    for (const port of ports) {
      const tile = anchorage(port.id);
      expect(isSea(grid, tile.column, tile.row), port.id).toBe(true);
      expect(sharingAnEdge(tile).some((next) => !isSea(grid, next.column, next.row)), port.id).toBe(true);
      const centre = tileCentre(grid, tile.column, tile.row);
      const degrees = Math.hypot(centre.longitude - port.longitude, centre.latitude - port.latitude);
      expect(degrees, port.id).toBeLessThanOrEqual(3 * grid.tileSize);
    }
  });

  it('joins every port by sea, with no sea tile cut off', () => {
    const main = flood(anchorage('kilwa'));
    for (const port of ports) expect(main.has(key(anchorage(port.id))), port.id).toBe(true);
    const seaTiles = grid.tiles.join('').split('0').length - 1;
    expect(main.size).toBe(seaTiles);
  });

  it.each<[string, [number, number], [number, number], Box]>([
    ['Strait of Hormuz', [52, 27], [59, 24.5], { west: 56, east: 56.7, south: 25.9, north: 27.3 }],
    ['Bab-el-Mandeb', [40, 18], [47, 12.5], { west: 43, east: 43.8, south: 12.2, north: 13.2 }],
  ])('has the %s open, and it is the only way through', (_name, inside, outside, strait) => {
    const from = at(...inside);
    const to = at(...outside);
    expect(seaAt(...inside) && seaAt(...outside)).toBe(true);
    expect(flood(from).has(key(to))).toBe(true);
    expect(flood(from, strait).has(key(to))).toBe(false);
  });

  it('reaches the head of the Gulf of Cambay', () => {
    const tile = anchorage('cambay');
    expect(tileCentre(grid, tile.column, tile.row).latitude).toBeGreaterThan(21.5);
    expect(flood(anchorage('colombo')).has(key(tile))).toBe(true);
  });
});

describe('a broken grid is refused', () => {
  const problemsWith = (change: (broken: Grid) => void) => {
    const files = rawData();
    change(files['map/grid.json'] as Grid);
    const result = buildWorld(files);
    return result.ok ? [] : result.problems;
  };

  it.each([
    [
      'a row of the wrong length',
      (broken: Grid) => (broken.tiles[3] = '1'),
      /^map\/grid\.json, field tiles\[3\]: must be 258 tiles long, not 1$/,
    ],
    [
      'an anchorage on land',
      (broken: Grid) => (broken.anchorages.goa = { column: 0, row: 0 }),
      /^map\/grid\.json, field anchorages\.goa: is not a sea tile$/,
    ],
    [
      'an anchorage for an unknown port',
      (broken: Grid) => (broken.anchorages.lisbon = { ...anchorage('goa') }),
      /^map\/grid\.json, field anchorages\.lisbon: unknown port id "lisbon"$/,
    ],
    [
      'a port with no anchorage',
      (broken: Grid) => delete broken.anchorages.goa,
      /^map\/grid\.json, field anchorages: no anchorage for port "goa"$/,
    ],
  ])('%s', (_name, change, message) => {
    expect(problemsWith(change)).toEqual([expect.stringMatching(message)]);
  });
});

const cached = isCached();
const skipped = cached ? '' : ' [SKIPPED: tools/.cache is empty, run npm run build:map]';
if (!cached) console.warn(`Map build test${skipped}`);

describe('map build', () => {
  it.skipIf(!cached)(
    `gives the same bytes every time, matching data/map${skipped}`,
    () => {
      const folder = mkdtempSync(join(tmpdir(), 'monsoon-map-'));
      try {
        const first = buildFromCache(join(folder, 'a')).files;
        buildFromCache(join(folder, 'b'));
        for (const name of Object.keys(first)) {
          const bytes = readFileSync(join(folder, 'a', name));
          expect(readFileSync(join(folder, 'b', name)).equals(bytes), name).toBe(true);
          expect(readFileSync(join(dataDir, 'map', name)).equals(bytes), `committed ${name}`).toBe(true);
        }
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    },
    60_000,
  );
});

describe('overrides', () => {
  // A square of land, 4.5 degrees a side, in open sea.
  const square: Polygon[] = [[[[50, 0], [54.5, 0], [54.5, 4.5], [50, 4.5], [50, 0]]]];
  const inOpenSea = { column: 150, row: 100 };
  const plain = buildGrid(square, [], []);
  const middleRow = tileAtLatitude(2.2);
  const coast = plain.tiles[middleRow]?.indexOf('1') ?? -1;

  function tileAtLatitude(latitude: number): number {
    return Math.floor((31 - latitude) / 0.225);
  }

  it('force tiles to land and to sea', () => {
    const made = buildGrid(
      square,
      [
        { ...inOpenSea, to: 'land', note: 'test' },
        { column: coast, row: middleRow, to: 'sea', note: 'test' },
      ],
      [],
    );
    expect(plain.tiles[inOpenSea.row]?.[inOpenSea.column]).toBe('0');
    expect(made.tiles[inOpenSea.row]?.[inOpenSea.column]).toBe('1');
    expect(plain.tiles[middleRow]?.[coast]).toBe('1');
    expect(made.tiles[middleRow]?.[coast]).toBe('0');
  });

  it.each([
    ['east of the grid', 258, 0],
    ['south of the grid', 0, 196],
    ['west of the grid', -1, 0],
  ])('are refused %s', (_name, column, row) => {
    expect(() => buildGrid(square, [{ column, row, to: 'sea', note: 'test' }], [])).toThrow(/Bad override/);
  });
});
