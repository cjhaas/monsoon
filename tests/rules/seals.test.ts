// A seal for each patron, no two alike.

import { describe, expect, it } from 'vitest';
import { DEVICES, PATRON_SEALS } from '../../src/ui/seals';
import { testWorld } from './helpers';

const world = testWorld();

describe('the patrons\u2019 seals', () => {
  it('are one for each patron in the data, and for no one else', () => {
    expect(Object.keys(PATRON_SEALS).sort()).toEqual(world.patrons.patrons.map((patron) => patron.id).sort());
    expect(Object.keys(PATRON_SEALS)).toHaveLength(9);
  });

  it('share no border and no device', () => {
    const seals = Object.values(PATRON_SEALS);
    expect(new Set(seals.map((seal) => seal.border)).size).toBe(seals.length);
    expect(new Set(seals.map((seal) => seal.device)).size).toBe(seals.length);
  });

  it('draw no two devices alike, whatever their names', () => {
    const drawn = Object.values(DEVICES).map((shapes) => JSON.stringify(shapes));
    expect(new Set(drawn).size).toBe(drawn.length);
  });
});
