// The markets must pay for distance: data/trade-aims.json holds what is asked of them, and
// tools/trade/measure.ts reckons what the real data gives.

import { beforeAll, describe, expect, it } from 'vitest';
import { readAims, type TradeAims } from '../../tools/trade/aims';
import { aimFaults, between, firstTrips, measureTrade, splitSales, type PairResult } from '../../tools/trade/measure';
import { buyCost, newGame, type World } from '../../src/sim';
import { testWorld } from './helpers';

let world: World;
let aims: TradeAims;
beforeAll(() => {
  world = testWorld();
  aims = readAims(world);
});

describe('the real markets', () => {
  let results: PairResult[];
  let faults: string[];
  beforeAll(() => {
    results = measureTrade(world, aims);
    faults = aimFaults(world, aims, results);
  }, 300_000);

  it('are measured for every pair of ports and every ship asked for', () => {
    const pairs = (world.ports.length * (world.ports.length - 1)) / 2;
    expect(results).toHaveLength(pairs * aims.measure.ships.length);
  });

  it('pay most between East Africa and India', () => {
    expect(aims.longCrossing).toEqual(['east-africa', 'india']);
    for (const ship of aims.measure.ships) {
      expect(between(results.find((result) => result.ship === ship)!, aims.longCrossing)).toBe(true);
    }
  });

  it('break none of the aims', () => {
    expect(faults).toEqual([]);
  });

  it('are tried by a captain with little silver, who loads no more than he can pay for', () => {
    const made = newGame(world, aims.measure.seed);
    if (!made.ok) throw new Error(made.reason);
    const trips = firstTrips(world, aims, 'sanbuq', 3000);
    expect(trips).toHaveLength(world.ports.length);
    for (const { from, best } of trips) {
      const cost = Object.entries(best!.cargo).reduce((sum, [good, units]) => sum + buyCost(world, made.state, from, good, units), 0);
      // The markets may have moved a little by the day he buys.
      expect(cost, from).toBeLessThanOrEqual(3000 * 1.05);
    }
  }, 300_000);

  it('pay less for a full hold in one port than for a third of it in each of three', () => {
    for (const sale of splitSales(world, aims)) expect(sale.one).toBeLessThanOrEqual(aims.onePortMost * sale.split);
  });
});

// Figures made up to break one aim at a time, so that each is seen to be looked at.
describe('each aim is looked at', () => {
  const pair = (a: string, b: string, coasts: [string, string], silverPerDay: number, fewest = 20): PairResult => ({
    ship: 'sanbuq', a, b, coasts, silverPerDay, roundTrips: 1, daysOut: fewest, daysBack: fewest, fewestOut: fewest,
    fewestBack: fewest, waited: 0, carried: {}, supplyShare: 1,
  });
  const faultsOf = (changed: Partial<Record<'far' | 'arabia' | 'red' | 'coast' | 'near', number>>, goldLeft?: number) => {
    const silver = { far: 100, arabia: 50, red: 50, coast: 10, near: 20, ...changed };
    const results = [
      pair('mombasa', 'goa', ['east-africa', 'india'], silver.far),
      pair('muscat', 'goa', ['arabia', 'india'], silver.arabia),
      pair('aden', 'kilwa', ['arabia', 'east-africa'], silver.red),
      pair('kilwa', 'mombasa', ['east-africa', 'east-africa'], silver.coast),
      pair('aden', 'mogadishu', ['arabia', 'east-africa'], silver.near, 8),
    ].sort((x, y) => y.silverPerDay - x.silverPerDay);
    if (goldLeft !== undefined) results[0]!.without = { gold: goldLeft };
    // The sales are of the real data, which breaks nothing.
    return aimFaults(world, { ...aims, measure: { ...aims.measure, ships: ['sanbuq'] } }, results);
  };

  it('passes figures that meet them', () => {
    expect(faultsOf({})).toEqual([]);
  });

  it.each([
    ['another pair is the best of all', { arabia: 101, red: 60, far: 100 }, /best pair of all, and is not between/],
    ['Arabia and India earn too much', { arabia: 81 }, /between arabia and india, earns 81%/],
    ['Arabia and India earn too little', { arabia: 34 }, /between arabia and india, earns 34%/],
    ['East Africa and Arabia earn too little', { red: 34, near: 20 }, /between east-africa and arabia, earns 34%/],
    ['one coast pays', { coast: 16 }, /Kilwa and Mombasa, on one coast, earns 16%/],
    ['two near ports pay', { near: 26 }, /Aden and Mogadishu, 8 and 8 days apart, earns 26%/],
  ] as const)('says when %s', (_, changed, says) => {
    expect(faultsOf(changed).join(' ')).toMatch(says);
  });

  it('says when one good carries a crossing', () => {
    expect(aims.leftOutLeast).toBe(0.45);
    expect(faultsOf({}, 45)).toEqual([]);
    expect(faultsOf({}, 44).join(' ')).toMatch(/Mombasa and Goa, without gold, earns 44%/);
  });

  it('says when a full hold in one port fetches nearly what three ports would', () => {
    const flat = { ...world, economy: { ...world.economy, elasticity: 0.01 } };
    expect(aimFaults(flat, { ...aims, measure: { ...aims.measure, ships: [] } }, []).join(' ')).toMatch(/fetch .* in one port/);
  });
});
