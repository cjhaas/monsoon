// The reckonings the sailing view makes: the heading a click on the chart names, and the red
// arc on its compass.

import { describe, expect, it } from 'vitest';
import { CHART_COLOURS } from '../../src/chart/palette';
import { contrast, LEAST_CONTRAST } from '../../src/ui/contrast';
import {
  dispatch, nextStepKm, slowArc, speedKmPerDay, type Position, type Wind,
} from '../../src/sim';
import { chartBearing, headingTo, pointOnHeading } from '../../src/ui/steering';
import { newState, testWorld } from './helpers';

const world = testWorld();

/** Open sea, far enough from land for two days' sail toward the places round it. */
const OPEN_SEA: readonly Position[] = [
  { longitude: 66, latitude: -9 }, { longitude: 62, latitude: 0.5 }, { longitude: 66, latitude: 12 },
  { longitude: 63, latitude: 19 },
];
const AROUND: readonly [number, number][] = [[2, 0.4], [1.7, -1.9], [-0.3, -2], [-2, -0.7], [-1.4, 1.8], [0.2, 2]];

describe('the heading a click on the chart names', () => {
  it('takes the ship’s track through the place clicked, at several latitudes', () => {
    for (const from of OPEN_SEA) {
      for (const [east, north] of AROUND) {
        const to = { longitude: from.longitude + east, latitude: from.latitude + north };
        const state = newState(world, 1);
        state.place = { kind: 'sea', position: { ...from } };
        state.departed = { port: 'calicut', day: 0 };
        expect(dispatch(state, { type: 'steer', heading: headingTo(from, to) }, world).ok).toBe(true);
        expect(dispatch(state, { type: 'advanceTime', steps: 4 }, world).ok).toBe(true);
        const at = (state.place as { position: Position }).position;
        const [dx, dy] = [at.longitude - from.longitude, at.latitude - from.latitude];
        // How far, in degrees on the chart, the place clicked lies off the line sailed.
        const off = Math.abs(dx * north - dy * east) / Math.hypot(dx, dy);
        expect(off, `${from.latitude}N, ${east} east and ${north} north`).toBeLessThan(1e-6);
        expect(dx * east + dy * north).toBeGreaterThan(0);
      }
    }
  });

  it('is where the drawn ship is carried, as the simulation moves it', () => {
    const state = newState(world, 1);
    state.place = { kind: 'sea', position: { longitude: 66, latitude: 12 } };
    state.departed = { port: 'calicut', day: 0 };
    dispatch(state, { type: 'steer', heading: 230 }, world);
    const from = { longitude: 66, latitude: 12 };
    const drawn = pointOnHeading(from, state.heading!, nextStepKm(world, state)!);
    dispatch(state, { type: 'advanceTime', steps: 1 }, world);
    const at = (state.place as { position: Position }).position;
    expect(drawn.longitude).toBeCloseTo(at.longitude, 9);
    expect(drawn.latitude).toBeCloseTo(at.latitude, 9);
    // And drawn pointing along the line on the chart, not along the compass bearing.
    const run = Math.atan2(at.longitude - from.longitude, at.latitude - from.latitude) * (180 / Math.PI);
    expect(chartBearing(230, 12)).toBeCloseTo((run + 360) % 360, 6);
    expect(chartBearing(230, 12)).not.toBeCloseTo(230, 1);
  });
});

const WINDS: readonly Pick<Wind, 'name' | 'toward' | 'strength'>[] = [
  { name: 'light', toward: 0, strength: 1 }, { name: 'moderate', toward: 217, strength: 2 },
  { name: 'strong', toward: 355, strength: 3 }, { name: 'gale', toward: 90, strength: 4 },
];

describe('the red arc', () => {
  const share = world.chart.sailingView.slowArcShare;
  const ship = () => newState(world, 1).ship;

  it('covers every heading that makes less than the share of the best, and no other', () => {
    for (const type of world.ships) {
      const vessel = { ...ship(), type: type.id, hull: type.sturdiness, crew: type.crewNeeded };
      for (const wind of WINDS) {
        const speeds = Array.from({ length: 360 }, (_, heading) => speedKmPerDay(world, vessel, heading, wind));
        const best = Math.max(...speeds);
        const arc = slowArc(world, vessel, wind, share);
        expect(arc, `${type.id} ${wind.name}`).not.toBeNull();
        speeds.forEach((speed, heading) => {
          const off = Math.abs(((heading - arc!.middle + 540) % 360) - 180);
          // A heading on the very edge of the arc may be either.
          if (Math.abs(off - arc!.half) < 0.01) return;
          expect(off < arc!.half, `${type.id} ${wind.name} ${heading}`).toBe(speed < share * best);
        });
      }
    }
  });

  it('is widest round straight into the wind', () => {
    expect(slowArc(world, ship(), WINDS[0]!, share)!.middle).toBe(180);
    expect(slowArc(world, ship(), WINDS[0]!, 0.9)!.half).toBeGreaterThan(slowArc(world, ship(), WINDS[0]!, share)!.half);
  });

  it('is not there in a calm, nor when no heading is slow enough', () => {
    expect(slowArc(world, ship(), { name: 'calm', toward: 40, strength: 0.2 }, share)).toBeNull();
    expect(slowArc(world, ship(), WINDS[2]!, 0.1)).toBeNull();
  });
});

describe('the light lines of the maps', () => {
  /** One color laid over another at a strength, as the canvas does. */
  const over = (top: string, under: string, share: number) => {
    const channel = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
    return `#${[1, 3, 5]
      .map((i) => Math.round(channel(top, i) * share + channel(under, i) * (1 - share)).toString(16).padStart(2, '0'))
      .join('')}`;
  };

  it('show on every look of the sea, by their light core or by the ink round it', () => {
    const { deepSea, shallowSea, wash, land, namePlate, ink } = CHART_COLOURS;
    const share = world.chart.seaWashShare;
    const seas = { deepSea, shallowSea, washedDeep: over(wash, deepSea, share), washedShallow: over(wash, shallowSea, share), paper: land };
    for (const [name, sea] of Object.entries(seas)) {
      expect(Math.max(contrast(namePlate, sea), contrast(ink, sea)), name).toBeGreaterThanOrEqual(LEAST_CONTRAST);
    }
  });
});
