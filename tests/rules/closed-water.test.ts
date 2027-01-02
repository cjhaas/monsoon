// The closed coast is the water inside the red line: one measure for the rule and the drawing.

import { describe, expect, it } from 'vitest';
import {
  canSetCourseToPort, closedness, closedSeason, closedWater, closedZonesAt, coastDegrees, dayWear, dispatch, distanceKm, estimateVoyage,
  holdHeading, shipPosition, toDayNumber, type GameState, type Position, type SimEvent, type World,
} from '../../src/sim';
import { closedLine } from '../../src/chart/closed-line';
import { newState, testWorld } from './helpers';

const real = testWorld();
const world: World = { ...real, wind: { ...real.wind, maxShiftDays: 0 } };
const zone = world.wind.closedZones[0]!;
const day = (month: number, date: number) => toDayNumber({ year: 1482, month, day: date }, world.config.startDate);
const JULY = day(7, 10);
const OWNER = { longitude: 66.4, latitude: 21 };

function atSea(position: Position, when = JULY): GameState {
  return Object.assign(newState(world, 1), { place: { kind: 'sea', position }, step: when * world.config.stepsPerDay });
}

function sailOn(state: GameState, days: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < days * world.config.stepsPerDay && state.heading !== null; i += 1) {
    const result = dispatch(state, { type: 'advanceTime', steps: 1 }, world);
    if (!result.ok) throw new Error(result.reason);
    events.push(...result.events);
  }
  return events;
}

describe('the water a closed coast closes', () => {
  it('is open where the owner was stopped, and a heading due south from there is held', () => {
    expect(closedZonesAt(world, 1, OWNER, JULY)).toEqual([]);
    const state = atSea(OWNER);
    holdHeading(world, state, 180);
    expect(sailOn(state, 5).filter((event) => event.type === 'hoveTo')).toEqual([]);
    expect(state.heading).not.toBeNull();
    expect(shipPosition(world, state).latitude).toBeLessThan(OWNER.latitude - 2);
  });

  it('stops a ship just outside the red line', () => {
    const state = atSea({ longitude: 71, latitude: 15 });
    holdHeading(world, state, 90);
    expect(sailOn(state, 10)).toContainEqual({ type: 'hoveTo', why: 'closed', zone: zone.name });
    const stopped = shipPosition(world, state);
    expect(closedWater(world, zone, stopped)).toBe(false);
    expect(coastDegrees(world, stopped)).toBeCloseTo(zone.reachDegrees! + zone.standOffDegrees!, 3);
  });

  it('wears the hull inside the line only', () => {
    const inside = { longitude: 73.3, latitude: 15 };
    const outside = { longitude: 71, latitude: 15 };
    const quiet: World = { ...world, sailing: { ...world.sailing, galeDamagePerDay: 0 } };
    expect(dayWear(quiet, 1, inside, JULY)?.cause).toBe('closed');
    expect(dayWear(quiet, 1, outside, JULY)).toBeNull();
  });

  it('is what the line is drawn round, at every point of it', () => {
    const chains = closedLine(world, zone.id);
    const points = chains.flat();
    expect(points.length).toBeGreaterThan(100);
    let sides = 0;
    for (const point of points.filter((_, i) => i % 5 === 0)) {
      // At the reach from the shore, or along one of the two straight ends.
      expect(Math.abs(closedness(world, zone, point))).toBeLessThan(0.02);
    }
    // Across the line, a little way each side: closed toward the shore and open to seaward.
    for (const y of [10, 12, 15, 18]) {
      const line = points.filter((p) => Math.abs(p.latitude - y) < 0.1).sort((a, b) => a.longitude - b.longitude)[0]!;
      expect(closedWater(world, zone, { longitude: line.longitude - 0.15, latitude: line.latitude })).toBe(false);
      expect(closedWater(world, zone, { longitude: line.longitude + 0.15, latitude: line.latitude })).toBe(true);
      sides += 1;
    }
    expect(sides).toBe(4);
  });

  it('is gone round by a course from Hormuz to Colombo in July down the open sea, not round the old outline', () => {
    const state = Object.assign(newState(world, 1), { place: { kind: 'port', port: 'hormuz' }, step: JULY * world.config.stepsPerDay });
    const way = estimateVoyage(world, state, { kind: 'port', port: 'colombo' });
    if (!way.ok) throw new Error(way.reason);
    const points = way.route.points;
    const along = points.slice(1).flatMap((to, i) => Array.from({ length: 101 }, (_, n) => ({
      longitude: points[i]!.longitude + (n / 100) * (to.longitude - points[i]!.longitude),
      latitude: points[i]!.latitude + (n / 100) * (to.latitude - points[i]!.latitude),
    })));
    // The old outline ran down 66.4 E: a way round it never came east of that north of the tip.
    expect(along.some((p) => p.latitude > 9 && p.latitude < 20 && p.longitude > 67)).toBe(true);
    expect(along.filter((p) => closedWater(world, zone, p))).toEqual([]);
    expect(way.route.lengthKm).toBeLessThan(distanceKm(points[0]!, points.at(-1)!) * 1.25);
  });

  it('has the red line round every edge of it, the two straight ends included', () => {
    const segments = closedLine(world, zone.id).flatMap((chain) => chain.slice(1).map((to, i) => [chain[i]!, to] as const));
    const fromLine = (p: Position) => Math.min(...segments.map(([a, b]) => {
      const [vx, vy] = [b.longitude - a.longitude, b.latitude - a.latitude];
      const t = Math.min(1, Math.max(0, ((p.longitude - a.longitude) * vx + (p.latitude - a.latitude) * vy) / (vx * vx + vy * vy || 1)));
      return Math.hypot(p.longitude - a.longitude - t * vx, p.latitude - a.latitude - t * vy);
    }));
    // Every step from open sea into closed water, on a grid finer than the distance allowed.
    const STEP = 0.03;
    const sea = (p: Position) => coastDegrees(world, p) >= 0;
    let edges = 0;
    const far: Position[] = [];
    for (let longitude = 66; longitude < 78; longitude += STEP) {
      for (let latitude = 6.6; latitude < 26; latitude += STEP) {
        const here = { longitude, latitude };
        for (const next of [{ longitude: longitude + STEP, latitude }, { longitude, latitude: latitude + STEP }]) {
          if (closedWater(world, zone, here) === closedWater(world, zone, next) || !sea(here) || !sea(next)) continue;
          edges += 1;
          const middle = { longitude: (here.longitude + next.longitude) / 2, latitude: (here.latitude + next.latitude) / 2 };
          if (fromLine(middle) > 0.05) far.push(middle);
        }
      }
    }
    expect(edges).toBeGreaterThan(500);
    expect(far).toEqual([]);
  }, 60_000);

  it.each([
    ['off Makran, steering east', { longitude: 66, latitude: 24.9 }, 90],
    ['off the cape, steering west', { longitude: 78, latitude: 7.7 }, 270],
  ])('stops a ship short of the straight end %s', (_, from, heading) => {
    const state = atSea(from);
    holdHeading(world, state, heading);
    expect(sailOn(state, 10)).toContainEqual({ type: 'hoveTo', why: 'closed', zone: zone.name });
    expect(closedness(world, zone, shipPosition(world, state))).toBeCloseTo(zone.standOffDegrees!, 3);
  });

  /** The least distance outside closed water anywhere along a course. */
  const nearest = (points: readonly Position[]) => Math.min(...points.slice(1).flatMap((to, i) => {
    const from = points[i]!;
    const samples = Math.ceil(Math.hypot(to.longitude - from.longitude, to.latitude - from.latitude) / 0.01) + 1;
    return Array.from({ length: samples + 1 }, (_, n) => closedness(world, zone, {
      longitude: from.longitude + (n / samples) * (to.longitude - from.longitude),
      latitude: from.latitude + (n / samples) * (to.latitude - from.latitude),
    }));
  }));

  const courseFrom = (from: Position, port: string) => {
    const way = estimateVoyage(world, atSea(from), { kind: 'port', port });
    if (!way.ok) throw new Error(`${from.longitude} ${from.latitude} to ${port}: ${way.reason}`);
    return way.route.points;
  };

  it('is not entered by a course to Colombo from where the checker\u2019s ship lay', () => {
    const from = { longitude: 72.09, latitude: 17.75 };
    const least = Math.min(zone.standOffDegrees!, closedness(world, zone, from));
    expect(nearest(courseFrom(from, 'colombo'))).toBeGreaterThanOrEqual(least - 1e-3);
  });

  it('is not entered by any course begun where a ship has been stopped along the line', () => {
    const stopped: Position[] = [];
    const run = (from: Position, heading: number) => {
      // A ship already nearer than the margin is a different case: she may only go no nearer.
      if (closedness(world, zone, from) <= zone.standOffDegrees!) return;
      const state = atSea(from);
      holdHeading(world, state, heading);
      if (sailOn(state, 12).some((event) => event.type === 'hoveTo' && event.why === 'closed')) {
        stopped.push(shipPosition(world, state));
      }
    };
    for (let latitude = 8.5; latitude <= 22; latitude += 0.75) {
      for (const heading of [60, 90, 120]) run({ longitude: 69, latitude }, heading);
    }
    run({ longitude: 66, latitude: 24.9 }, 90);
    run({ longitude: 78, latitude: 7.7 }, 270);
    expect(stopped.length).toBeGreaterThan(30);
    for (const from of stopped) {
      expect(closedness(world, zone, from)).toBeGreaterThanOrEqual(zone.standOffDegrees! - 1e-6);
      for (const port of ['colombo', 'hormuz', 'mombasa']) {
        expect(nearest(courseFrom(from, port)), `${from.longitude} ${from.latitude} to ${port}`)
          .toBeGreaterThanOrEqual(zone.standOffDegrees! - 1e-3);
      }
    }
  }, 300_000);

  it('is kept clear of by the ship\u2019s margin on a course between open ports', () => {
    const state = Object.assign(newState(world, 1), { step: JULY * world.config.stepsPerDay });
    let least = Infinity;
    for (const [from, to] of [['hormuz', 'colombo'], ['muscat', 'colombo'], ['aden', 'colombo'], ['mombasa', 'colombo']]) {
      state.place = { kind: 'port', port: from! };
      const way = estimateVoyage(world, state, { kind: 'port', port: to! });
      if (!way.ok) throw new Error(way.reason);
      least = Math.min(least, nearest(way.route.points));
    }
    expect(least).toBeGreaterThanOrEqual(zone.standOffDegrees!);
    // Near enough for the margin to be what holds it off.
    expect(least).toBeLessThan(zone.standOffDegrees! + 0.4);
  });

  it('still shuts the ports on the coast', () => {
    const state = Object.assign(newState(world, 1), { step: JULY * world.config.stepsPerDay });
    state.place = { kind: 'port', port: 'aden' };
    for (const port of ['cambay', 'goa', 'calicut', 'cochin']) expect(canSetCourseToPort(world, state, port)).toBe(false);
    expect(canSetCourseToPort(world, state, 'colombo')).toBe(true);
    expect(closedSeason(world, 1, zone.id, 1482).opens).toBe(day(8, 25));
  });
});
