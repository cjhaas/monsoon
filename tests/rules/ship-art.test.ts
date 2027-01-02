// The captain's ship from above: the generated drawings match the designer's files, each type
// has its own, and which sails are shown, and on which side, follows the ship and the wind.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHIP_ART } from '../../src/chart/ship-art';
import { LARGEST_REACH, sailsOf, shipLayers, sideOf, type Sails } from '../../src/chart/ship-look';
import type { GameState, Wind } from '../../src/sim';
import { OUTPUT, shipArtModule } from '../../tools/build-ships';
import { newState, testWorld } from './helpers';

const world = testWorld();
const ids = world.ships.map((ship) => ship.id);

describe('the ship drawings', () => {
  it('are in step with the files in docs/ships', () => {
    expect(readFileSync(OUTPUT, 'utf8'), 'run npm run build:ships').toBe(shipArtModule());
  });

  it('are one for each ship type, each its own, with the reach and bow of its file', () => {
    expect(Object.keys(SHIP_ART).sort()).toEqual([...ids].sort());
    expect(new Set(ids.map((id) => SHIP_ART[id]!.hull[0]!.d)).size).toBe(ids.length);
    expect(ids.map((id) => [id, SHIP_ART[id]!.reach, SHIP_ART[id]!.bow]).sort()).toEqual(
      [['gujarati-merchantman', 52, 51], ['mtepe', 36, 35], ['sanbuq', 45, 44]]);
    expect(LARGEST_REACH).toBe(52);
  });

  it.each(['sanbuq', 'mtepe', 'gujarati-merchantman'])('show the %s in each of three states, the sails alone turned over', (type) => {
    const art = SHIP_ART[type]!;
    const drawn = (sails: Sails, side: 'port' | 'starboard') => shipLayers({ type, sails, side });
    expect(drawn('full', 'starboard').map((layer) => layer.shapes)).toEqual([art.wake, art.hull, art.sails.full]);
    expect(drawn('slack', 'starboard').map((layer) => layer.shapes)).toEqual([art.wake, art.hull, art.sails.slack]);
    expect(drawn('furled', 'starboard').map((layer) => layer.shapes)).toEqual([art.hull, art.sails.furled]);
    expect(drawn('full', 'port').map((layer) => layer.mirrored)).toEqual([false, false, true]);
    expect(drawn('furled', 'port').map((layer) => layer.mirrored)).toEqual([false, true]);
    expect(new Set(Object.values(art.sails).map((shapes) => shapes.map((shape) => shape.d).join())).size).toBe(3);
  });
});

/** A wind blowing from this bearing. */
const from = (bearing: number): Wind => ({ toward: (bearing + 180) % 360, name: 'moderate' }) as Wind;

describe('the sails', () => {
  const holding = (degrees: number): GameState =>
    Object.assign(newState(world, 1), { place: { kind: 'sea', position: { longitude: 68, latitude: 11 } }, heading: { degrees, latitude: 11 } });

  it('are full off the wind, slack inside the red arc, and furled hove to, moored or caught', () => {
    expect(sailsOf(world, holding(90), 90, from(270))).toBe('full');
    expect(sailsOf(world, holding(270), 270, from(270))).toBe('slack');
    expect(sailsOf(world, Object.assign(holding(90), { heading: null }), 90, from(270))).toBe('furled');
    expect(sailsOf(world, newState(world, 1), 90, from(270))).toBe('furled');
    const caught = holding(90);
    caught.meetings.caughtBy = 1;
    expect(sailsOf(world, caught, 90, from(270))).toBe('furled');
  });

  const margin = world.chart.sailingView.sailSideMarginDegrees;

  it('belly away from a wind on either beam', () => {
    expect(margin).toBe(15);
    // Heading north: a wind from the west is on the port side, and the sails go to starboard.
    expect(sideOf(0, from(270), margin, 'port')).toBe('starboard');
    expect(sideOf(0, from(90), margin, 'starboard')).toBe('port');
    // The same by the bow, whatever the heading.
    expect(sideOf(200, from(110), margin, undefined)).toBe('starboard');
    expect(sideOf(200, from(290), margin, undefined)).toBe('port');
  });

  it('stay where they were through dead astern, and change once clearly past it', () => {
    let side = sideOf(0, from(225), margin, undefined);
    expect(side).toBe('starboard');
    for (const bearing of [180, 175, 166]) expect((side = sideOf(0, from(bearing), margin, side))).toBe('starboard');
    expect(sideOf(0, from(164), margin, side)).toBe('port');
  });

  it('stay through dead ahead and in a calm, and with no side yet follow the plain rule', () => {
    expect(sideOf(0, from(10), margin, 'starboard')).toBe('starboard');
    expect(sideOf(0, from(350), margin, 'port')).toBe('port');
    expect(sideOf(0, { ...from(90), name: 'calm' } as Wind, margin, 'starboard')).toBe('starboard');
    expect(sideOf(0, from(170), margin, undefined)).toBe('port');
  });
});
