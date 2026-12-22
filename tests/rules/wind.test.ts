import { describe, expect, it } from 'vitest';
import {
  buildWorld, closedSeason, distanceKm, fromDayNumber, isClosed, pointAlong, portRoute, tileCentre,
  toDayNumber, turnDays, turnShifts, windAt, coverageProblems,
  type Position, type WindData, type World,
} from '../../src/sim';
import { rawData, testWorld } from './helpers';

const world = testWorld();
const { grid } = world;
const ZONE = 'west-india';
const YEARS = Array.from({ length: 1000 }, (_, i) => 1481 + i);

const day = (year: number, month: number, date: number) =>
  toDayNumber({ year, month, day: date }, world.config.startDate);

/** The same world with both turns always on their usual days. */
const usual: World = { ...world, wind: { ...world.wind, maxShiftDays: 0 } };

const seaTiles: Position[] = grid.tiles.flatMap((line, row) =>
  [...line].flatMap((tile, column) => (tile === '0' ? [tileCentre(grid, column, row)] : [])),
);

/** One sea point near the middle of each region's list of tiles. */
const samplePoints = (() => {
  const byRegion = new Map<string, Position[]>();
  for (const point of seaTiles) {
    const { region } = windAt(world, 0, point, 0);
    byRegion.set(region, [...(byRegion.get(region) ?? []), point]);
  }
  return [...byRegion].map(([region, points]) => [region, points[points.length >> 1] as Position] as const);
})();

const angleBetween = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe('regions', () => {
  it('cover every sea tile exactly once', () => {
    expect(coverageProblems(world.wind, grid)).toEqual([]);
    expect(samplePoints.map(([region]) => region).sort()).toEqual(world.wind.regions.map((r) => r.id).sort());
  });

  const problemsWith = (change: (wind: WindData) => void) => {
    const files = rawData();
    change(files['wind.json'] as WindData);
    const result = buildWorld(files);
    return result.ok ? [] : result.problems;
  };
  const region = (wind: WindData, id: string) => wind.regions.find((entry) => entry.id === id)!;

  it.each([
    [
      'a hole in the cover',
      (wind: WindData) => wind.regions.splice(wind.regions.indexOf(region(wind, 'red-sea')), 1),
      /^wind\.json, field regions: sea tile .* is in no region$/,
    ],
    [
      'an overlap',
      (wind: WindData) => (region(wind, 'red-sea').polygon = [[30, 9.5], [50, 9.5], [50, 31], [30, 31]]),
      /^wind\.json, field regions: sea tile .* is in red-sea and /,
    ],
    [
      'a month missing',
      (wind: WindData) => wind.regions[2]!.months.pop(),
      /^wind\.json, field regions\[2\]\.months: /,
    ],
    [
      'a strength above 4',
      (wind: WindData) => (wind.regions[1]!.months[3]!.strength = 4.5),
      /^wind\.json, field regions\[1\]\.months\[3\]\.strength: /,
    ],
    [
      'an unknown field',
      (wind: WindData) => Object.assign(wind.regions[0]!, { gusts: 1 }),
      /^wind\.json, field regions\[0\]\.gusts: unknown field$/,
    ],
    [
      'a shift too large for its taper',
      (wind: WindData) => (wind.maxShiftDays = 40),
      /^wind\.json, field taperDays: /,
    ],
  ])('refuses %s', (_name, change, message) => {
    const problems = problemsWith(change);
    expect(problems.length).toBeGreaterThan(0);
    for (const problem of problems) expect(problem).toMatch(message);
  });
});

describe('the monsoon', () => {
  const openSea = { longitude: 65, latitude: 12 };
  const westCoast = { longitude: 73, latitude: 14 };

  it.each([1, 2, 3, 4, 5])('blows toward India in July and away from it in January (seed %i)', (seed) => {
    for (const point of [openSea, westCoast]) {
      const july = windAt(world, seed, point, day(1481, 7, 15)).toward;
      expect(july).toBeGreaterThanOrEqual(20);
      expect(july).toBeLessThanOrEqual(100);
      const january = windAt(world, seed, point, day(1481, 1, 15)).toward;
      expect(january).toBeGreaterThanOrEqual(200);
      expect(january).toBeLessThanOrEqual(280);
    }
    expect(windAt(world, seed, westCoast, day(1481, 7, 15))).toMatchObject({ name: 'gale', region: ZONE });
  });

  it('is never more than light south of 10 degrees south', () => {
    const south = seaTiles.filter((point) => point.latitude < -10);
    expect(south.length).toBeGreaterThan(0);
    const names = new Set<string>();
    for (const point of [south[0]!, south.at(-1)!]) {
      for (let d = day(1481, 1, 1); d < day(1486, 1, 1); d += 1) names.add(windAt(world, 7, point, d).name);
    }
    expect([...names].filter((name) => name !== 'calm' && name !== 'light')).toEqual([]);
    for (const region of new Set(south.map((point) => windAt(world, 0, point, 0).region))) {
      expect(region).toBe('southern-sea');
    }
  });

  /** The share of a port route's length on which `holds` is true of the wind and heading. */
  function share(from: string, to: string, when: number, holds: (off: number, strength: number) => boolean) {
    const result = portRoute(world, from, to);
    if (!result.ok) throw new Error(result.reason);
    const { route } = result;
    const count = 400;
    let good = 0;
    for (let i = 0; i < count; i += 1) {
      const at = pointAlong(route, (route.lengthKm * (i + 0.5)) / count);
      const ahead = pointAlong(route, (route.lengthKm * (i + 0.5)) / count + 1);
      const east = (ahead.longitude - at.longitude) * Math.cos((at.latitude * Math.PI) / 180);
      const heading = (Math.atan2(east, ahead.latitude - at.latitude) * 180) / Math.PI;
      const wind = windAt(world, 1, at, when);
      if (holds(angleBetween(wind.toward, heading), wind.strength)) good += 1;
    }
    expect(distanceKm(route.points[0]!, route.points.at(-1)!)).toBeGreaterThan(1000);
    return good / count;
  }

  const moderate = world.wind.levels.find((level) => level.name === 'moderate')!.from;
  const behind = (off: number, strength: number) => off <= 60 && strength >= moderate;

  it('gives the pilots their sailing windows', () => {
    expect(share('mombasa', 'calicut', day(1481, 5, 10), behind)).toBeGreaterThan(0.7);
    expect(share('calicut', 'mombasa', day(1481, 1, 10), behind)).toBeGreaterThan(0.7);
    expect(share('calicut', 'mombasa', day(1481, 7, 15), (off) => off > 120)).toBeGreaterThan(0.7);
  });

  it('equals the table on the 15th of each month when the turns are on time', () => {
    for (const [id, point] of samplePoints) {
      const table = world.wind.regions.find((entry) => entry.id === id)!.months;
      table.forEach((row, i) => {
        expect(windAt(usual, 3, point, day(1481, i + 1, 15))).toMatchObject(row);
      });
    }
  });

  it('changes smoothly from day to day', () => {
    let largest = 0;
    for (let seed = 0; seed < 20; seed += 1) {
      for (const [, point] of samplePoints) {
        let before: [number, number] | undefined;
        for (let d = day(1481, 1, 1); d <= day(1482, 1, 1); d += 1) {
          const { toward, strength } = windAt(world, seed, point, d);
          const radians = (toward * Math.PI) / 180;
          const now: [number, number] = [strength * Math.sin(radians), strength * Math.cos(radians)];
          if (before) largest = Math.max(largest, Math.hypot(now[0] - before[0], now[1] - before[1]));
          before = now;
        }
      }
    }
    console.log(`largest day-to-day wind change: ${largest.toFixed(4)}`);
    expect(largest).toBeLessThan(0.15);
  });

  it('changes nothing', () => {
    const freeze = (value: unknown): void => {
      if (typeof value === 'object' && value !== null) {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
      }
    };
    const frozen = testWorld();
    freeze(frozen);
    const before = JSON.stringify(frozen);
    expect(() => windAt(frozen, 9, openSea, 100)).not.toThrow();
    expect(JSON.stringify(frozen)).toBe(before);
  });
});

describe('the yearly turns', () => {
  const shifts = (seed: number) => YEARS.map((year) => turnShifts(world, seed, year));

  it('come within 14 days either way, and vary', () => {
    const all = shifts(11);
    for (const turn of ['spring', 'autumn'] as const) {
      const values = all.map((entry) => entry[turn]);
      expect(values.every((v) => Number.isInteger(v) && Math.abs(v) <= 14)).toBe(true);
      expect(Math.min(...values)).toBeLessThanOrEqual(-10);
      expect(Math.max(...values)).toBeGreaterThanOrEqual(10);
    }
    expect(all.some((entry) => entry.spring !== entry.autumn)).toBe(true);
  });

  it('are fixed by the seed and year', () => {
    const again = testWorld(); // nothing remembered from the first run
    expect(shifts(11)).toEqual(YEARS.map((year) => turnShifts(again, 11, year)));
    expect(shifts(11)).not.toEqual(shifts(12));
  });

  it('move the turn days', () => {
    const { turns } = world.wind;
    const { spring, autumn } = turnShifts(world, 11, 1490);
    expect(turnDays(world, 11, 1490)).toEqual({
      spring: day(1490, turns.spring.month, turns.spring.day) + spring,
      autumn: day(1490, turns.autumn.month, turns.autumn.day) + autumn,
    });
  });

  it('bring the calm of the spring turn early or late with them', () => {
    const years = YEARS.slice(0, 200);
    const late = years.find((year) => turnShifts(world, 11, year).spring >= 12)!;
    const early = years.find((year) => turnShifts(world, 11, year).spring <= -12)!;
    const open = { longitude: 65, latitude: 5 };
    // Days after 1 January of the weakest wind between mid-February and late May.
    const calm = (year: number) => {
      let best = 0;
      let weakest = Infinity;
      for (let d = day(year, 2, 15); d < day(year, 5, 25); d += 1) {
        const { strength } = windAt(world, 11, open, d);
        if (strength < weakest) [best, weakest] = [d - day(year, 1, 1), strength];
      }
      return best;
    };
    const difference = turnShifts(world, 11, late).spring - turnShifts(world, 11, early).spring;
    expect(Math.abs(calm(late) - calm(early) - difference)).toBeLessThanOrEqual(1);
  });
});

describe('the closed coast', () => {
  it('is closed in mid July and open in mid January, every year', () => {
    for (const year of YEARS) {
      expect(isClosed(world, 11, ZONE, day(year, 7, 15))).toBe(true);
      expect(isClosed(world, 11, ZONE, day(year, 1, 15))).toBe(false);
    }
  });

  const usualZone = world.wind.closedZones.find((zone) => zone.id === ZONE)!;

  it('closes with the spring turn and opens with the autumn turn', () => {
    for (const year of YEARS) {
      const { spring, autumn } = turnShifts(world, 11, year);
      const { closes, opens } = closedSeason(world, 11, ZONE, year);
      expect([closes, opens]).toEqual([
        day(year, usualZone.closes.month, usualZone.closes.day) + spring,
        day(year, usualZone.opens.month, usualZone.opens.day) + autumn,
      ]);
      expect([closes - 1, closes, opens - 1, opens].map((d) => isClosed(world, 11, ZONE, d))).toEqual(
        [false, true, true, false],
      );
    }
    expect(fromDayNumber(closedSeason(usual, 0, ZONE, 1481).closes, world.config.startDate)).toEqual(
      { year: 1481, ...usualZone.closes },
    );
  });

  it('refuses an unknown zone', () => {
    expect(() => isClosed(world, 1, 'nowhere', 0)).toThrow(RangeError);
  });

});
