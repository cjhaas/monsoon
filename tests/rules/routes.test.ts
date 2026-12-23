import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  distanceKm, findRoute, insidePolygon, isSea, pointAlong, portRoute, tileAt, tileCentre,
  type Position, type Route, type RouteOptions,
} from '../../src/sim';
import { testWorld } from './helpers';

const world = testWorld();
const { grid } = world;
const portIds = world.ports.map((port) => port.id);
const pairs = portIds.flatMap((a) => portIds.filter((b) => b !== a).map((b) => [a, b] as const));

function anchorage(portId: string): Position {
  const tile = grid.anchorages[portId];
  if (!tile) throw new Error(`no anchorage for ${portId}`);
  return tileCentre(grid, tile.column, tile.row);
}

function routed(from: Position, to: Position, options?: RouteOptions): Route {
  const result = findRoute(grid, from, to, options);
  if (!result.ok) throw new Error(result.reason);
  return result.route;
}

function between(a: string, b: string): Route {
  const result = portRoute(world, a, b);
  if (!result.ok) throw new Error(`${a} to ${b}: ${result.reason}`);
  return result.route;
}

/** Points every 5 km or closer along the route's legs. */
function samples({ points }: Route): Position[] {
  return points.slice(1).flatMap((b, i) => {
    const a = points[i] as Position;
    const count = Math.ceil(distanceKm(a, b) / 5) || 1;
    return Array.from({ length: count + 1 }, (_, n) => ({
      longitude: a.longitude + ((b.longitude - a.longitude) * n) / count,
      latitude: a.latitude + ((b.latitude - a.latitude) * n) / count,
    }));
  });
}

const onSea = ({ longitude, latitude }: Position) => {
  const { column, row } = tileAt(grid, longitude, latitude);
  return isSea(grid, column, row);
};

/** Does the straight line a-b meet the closed square of this tile? Written apart from routes.ts. */
function touches(a: Position, b: Position, column: number, row: number): boolean {
  const west = grid.origin.longitude + column * grid.tileSize;
  const north = grid.origin.latitude - row * grid.tileSize;
  let enter = 0;
  let leave = 1;
  const limits = [
    [a.longitude, b.longitude - a.longitude, west, west + grid.tileSize],
    [a.latitude, b.latitude - a.latitude, north - grid.tileSize, north],
  ] as const;
  for (const [start, change, low, high] of limits) {
    if (change === 0) {
      if (start < low || start > high) return false;
    } else {
      const t1 = (low - start) / change;
      const t2 = (high - start) / change;
      enter = Math.max(enter, Math.min(t1, t2));
      leave = Math.min(leave, Math.max(t1, t2));
    }
  }
  return enter <= leave + 1e-9;
}

function landTouched({ points }: Route): string[] {
  const found: string[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1] as Position;
    const b = points[i] as Position;
    const from = tileAt(grid, a.longitude, a.latitude);
    const to = tileAt(grid, b.longitude, b.latitude);
    for (let row = Math.min(from.row, to.row) - 1; row <= Math.max(from.row, to.row) + 1; row += 1) {
      for (let column = Math.min(from.column, to.column) - 1; column <= Math.max(from.column, to.column) + 1; column += 1) {
        if (!isSea(grid, column, row) && touches(a, b, column, row)) found.push(`${column},${row}`);
      }
    }
  }
  return found;
}

describe('port to port', () => {
  it('has a route for every ordered pair of ports, from anchorage to anchorage, never over land', () => {
    expect(pairs).toHaveLength(portIds.length * (portIds.length - 1));
    for (const [a, b] of pairs) {
      const route = between(a, b);
      expect(route.points[0]).toEqual(anchorage(a));
      expect(route.points.at(-1)).toEqual(anchorage(b));
      expect(samples(route).every(onSea), `${a} to ${b}`).toBe(true);
      expect(landTouched(route), `${a} to ${b}`).toEqual([]);
    }
  }, 30_000);

  it('is the same path and length both ways', () => {
    for (const [a, b] of pairs) {
      expect(between(b, a).lengthKm, `${a} and ${b}`).toBeCloseTo(between(a, b).lengthKm, 6);
      expect(between(b, a).points).toEqual([...between(a, b).points].reverse());
    }
  });

  it('is no shorter than the great circle and no longer than the path before straightening', () => {
    for (const [a, b] of pairs) {
      const route = between(a, b);
      expect(route.lengthKm).toBeGreaterThanOrEqual(distanceKm(anchorage(a), anchorage(b)) - 1e-6);
      expect(route.lengthKm).toBeLessThanOrEqual(route.gridLengthKm + 1e-6);
    }
  });

  it('crosses from Mombasa to Calicut nearly directly', () => {
    const direct = distanceKm(anchorage('mombasa'), anchorage('calicut'));
    expect(between('mombasa', 'calicut').lengthKm).toBeLessThanOrEqual(direct * 1.1);
  });

  it('goes round Arabia from Aden to Hormuz', () => {
    const route = between('aden', 'hormuz');
    // The sea way is about 1.33 times the straight line: geography allows no more.
    expect(route.lengthKm).toBeGreaterThan(1.25 * distanceKm(anchorage('aden'), anchorage('hormuz')));
    expect(Math.max(...route.points.map((point) => point.longitude))).toBeGreaterThan(59);
  });

  it('remembers a route, and refuses an unknown port', () => {
    expect(portRoute(world, 'aden', 'goa')).toBe(portRoute(world, 'aden', 'goa'));
    expect(portRoute(world, 'aden', 'lisbon')).toEqual({ ok: false, reason: 'unknown port "lisbon"' });
  });

  it('computes every route, uncached, within 20 seconds', () => {
    const started = performance.now();
    for (const [a, b] of pairs) routed(anchorage(a), anchorage(b));
    const seconds = (performance.now() - started) / 1000;
    console.log(`${pairs.length} routes: ${seconds.toFixed(2)} s`);
    expect(seconds).toBeLessThan(20);
  }, 60_000);
});

describe('free points', () => {
  const sea = { longitude: 65.01, latitude: 10.02 };

  it('starts and ends exactly where asked', () => {
    const from = { longitude: 60.123, latitude: 15.456 };
    const route = routed(from, sea);
    expect(route.points[0]).toEqual(from);
    expect(route.points.at(-1)).toEqual(sea);
  });

  it.each([
    ['destination on land', sea, { longitude: 45, latitude: 22 }, 'the destination is on land'],
    ['start on land', { longitude: 78, latitude: 20 }, sea, 'the start is on land'],
    ['destination off the chart', sea, { longitude: 100, latitude: 10 }, 'the destination is outside the chart'],
    ['start off the chart', { longitude: 65, latitude: 40 }, sea, 'the start is outside the chart'],
  ])('refuses a %s', (_name, from, to, reason) => {
    expect(findRoute(grid, from, to)).toEqual({ ok: false, reason });
  });

  it('never cuts a corner of land', async () => {
    const seaTiles = grid.tiles.flatMap((line, row) =>
      [...line].flatMap((tile, column) => (tile === '0' ? [tileCentre(grid, column, row)] : [])),
    );
    const anySea = fc.integer({ min: 0, max: seaTiles.length - 1 }).map((i) => seaTiles[i] as Position);
    await fc.assert(
      fc.property(anySea, anySea, (from, to) => {
        expect(landTouched(routed(from, to))).toEqual([]);
      }),
      { numRuns: 100, seed: 1480 },
    );
  }, 30_000);
});

describe('blocked zones', () => {
  // The west-India polygon of docs/monsoon-chart-reference.py.
  const westIndia = (
    [[66.4, 25.8], [73.4, 25.8], [73.4, 20], [74.6, 16], [76.3, 11], [77.45, 8.2], [77.45, 6.9], [66.4, 6.9]] as const
  ).map(([longitude, latitude]) => ({ longitude, latitude }));
  const blocked = { blocked: [westIndia] };

  // Zones close whole tiles, chosen by their centres, so that is what a route keeps out of.
  const inClosedTile = (zone: Position[], point: Position) => {
    const { column, row } = tileAt(grid, point.longitude, point.latitude);
    return insidePolygon(zone, tileCentre(grid, column, row));
  };

  it('cannot be entered', () => {
    expect(findRoute(grid, anchorage('aden'), anchorage('calicut'), blocked)).toEqual({
      ok: false,
      reason: 'there is no route: the way is closed',
    });
  });

  it('can be left by a ship already inside', () => {
    const route = routed(anchorage('calicut'), anchorage('aden'), blocked);
    expect(route.points.at(-1)).toEqual(anchorage('aden'));
    expect(landTouched(route)).toEqual([]);
    // Once out, it stays out.
    const inside = samples(route).map((point) => inClosedTile(westIndia, point));
    expect(inside.lastIndexOf(true)).toBeLessThan(inside.indexOf(false));
  });

  it('is gone round', () => {
    const route = routed(anchorage('aden'), anchorage('colombo'), blocked);
    expect(samples(route).some((point) => inClosedTile(westIndia, point))).toBe(false);
    expect(route.lengthKm).toBeGreaterThanOrEqual(between('aden', 'colombo').lengthKm - 1e-6);
  });

  it('in open ocean makes a route longer', () => {
    const open = between('mombasa', 'calicut');
    const middle = pointAlong(open, open.lengthKm / 2);
    const box = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => ({
      longitude: middle.longitude + x,
      latitude: middle.latitude + y,
    }));
    const route = routed(anchorage('mombasa'), anchorage('calicut'), { blocked: [box] });
    expect(route.lengthKm).toBeGreaterThan(open.lengthKm + 1);
    expect(samples(route).some((point) => inClosedTile(box, point))).toBe(false);
  });
});

describe('along a route', () => {
  const route = between('mombasa', 'calicut');
  const a = { longitude: 60, latitude: 10 };
  const b = { longitude: 62, latitude: 12 };
  const straight = routed(a, b);

  it('gives the start, the end, and holds to them', () => {
    expect(pointAlong(route, 0)).toEqual(route.points[0]);
    expect(pointAlong(route, -5)).toEqual(route.points[0]);
    expect(pointAlong(route, route.lengthKm)).toEqual(route.points.at(-1));
    expect(pointAlong(route, route.lengthKm + 500)).toEqual(route.points.at(-1));
  });

  it('gives the midpoint halfway along one leg', () => {
    expect(straight.points).toEqual([a, b]);
    const middle = pointAlong(straight, straight.lengthKm / 2);
    expect(middle.longitude).toBeCloseTo(61, 9);
    expect(middle.latitude).toBeCloseTo(11, 9);
  });

  it('moves the distance asked', () => {
    const first = route.points[0] as Position;
    expect(distanceKm(first, pointAlong(route, 10))).toBeCloseTo(10, 1);
  });
});
