import { describe, expect, it } from 'vitest';
import {
  canSetCourseToPort, closedSeason, insidePolygon, nextInt, routeTo, seedRandom,
} from '../../src/sim';
import { newState } from './helpers';
import { pick, portIds, seaTiles, world } from './random-play';

const { stepsPerDay } = world.config;
const CASES = 100;

/** A third of the 300 random cases. Each third has its own file, to run side by side. */
export function compareCourses(share: number): void {
  const zone = world.wind.closedZones[0]!;
  const corners = zone.polygon.map(([longitude, latitude]) => ({ longitude, latitude }));
  const insideZone = seaTiles.filter((position) => insidePolygon(corners, position));

  it('is the answer the route search gives', () => {
    const random = seedRandom(76 + share);
    const differences: string[] = [];
    let closedCases = 0;
    for (let i = 0; i < CASES; i += 1) {
      const state = newState(world, nextInt(random, 0, 1000));
      const kind = i % 3;
      // Two cases in three fall in or near the closed months, where the answers differ most.
      const closes = closedSeason(world, state.seed, zone.id, 1481).closes;
      const day = kind === 0 ? nextInt(random, 0, 364) : closes + nextInt(random, -5, 110);
      state.step = day * stepsPerDay;
      if (i % 2 === 0) state.place = { kind: 'port', port: pick(random, portIds) };
      else state.place = { kind: 'sea', position: pick(random, i % 4 === 1 ? insideZone : seaTiles) };
      if (day >= closes && day < closes + 90) closedCases += 1;
      for (const port of portIds) {
        const quick = canSetCourseToPort(world, state, port);
        const searched = routeTo(world, state, { kind: 'port', port }).ok;
        if (quick !== searched) differences.push(`day ${day}, ${JSON.stringify(state.place)}, to ${port}: ${quick}`);
      }
    }
    expect(closedCases).toBeGreaterThan(CASES / 3);
    expect(differences.slice(0, 5)).toEqual([]);
  }, 60_000);

}
