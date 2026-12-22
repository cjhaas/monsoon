import { describe, expect, it } from 'vitest';
import { hashState, nextFraction, nextInt, nextUint32 } from '../../src/sim';
import { newState, testWorld } from './helpers';

const world = testWorld();
const draws = (seed: number) => {
  const state = newState(world, seed);
  const values = Array.from({ length: 100 }, () => nextUint32(state.random));
  return { values, hash: hashState(state) };
};

describe('random source', () => {
  it('gives the same sequence and state hash for the same seed', () => {
    expect(draws(12345)).toEqual(draws(12345));
  });

  it('differs between seeds', () => {
    expect(draws(1).values).not.toEqual(draws(2).values);
    expect(hashState(newState(world, 1))).not.toBe(hashState(newState(world, 2)));
  });

  it('advances the state held in the game state', () => {
    const state = newState(world, 7);
    const before = hashState(state);
    nextUint32(state.random);
    expect(hashState(state)).not.toBe(before);
  });

  it('stays in range', () => {
    const { random } = newState(world, 99);
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i += 1) {
      const raw = nextUint32(random);
      expect(Number.isInteger(raw) && raw >= 0 && raw <= 0xffffffff).toBe(true);
      const fraction = nextFraction(random);
      expect(fraction >= 0 && fraction < 1).toBe(true);
      seen.add(nextInt(random, -2, 3));
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2, 3]);
  });

  it('is roughly uniform', () => {
    const { random } = newState(world, 2024);
    const buckets = new Array<number>(10).fill(0);
    const total = 100_000;
    for (let i = 0; i < total; i += 1) {
      const bucket = nextInt(random, 0, 9);
      buckets[bucket] = (buckets[bucket] ?? 0) + 1;
    }
    for (const count of buckets) {
      expect(Math.abs(count - total / 10)).toBeLessThan((total / 10) * 0.03);
    }
  });

  it('refuses a bad seed or range', () => {
    for (const seed of [-1, 1.5, 2 ** 32, Number.NaN]) {
      expect(() => newState(world, seed)).toThrow(RangeError);
    }
    expect(() => nextInt(newState(world, 1).random, 3, 2)).toThrow(RangeError);
  });
});
