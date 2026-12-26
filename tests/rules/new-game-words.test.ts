// What the screen of a new game says of each port, held to the data it describes.

import { describe, expect, it } from 'vitest';
import { buyPrice, type World } from '../../src/sim';
import settings from '../../data/start-screen.json';
import { cheapGoods, portLines } from '../../src/ui/new-game-words';
import { startScreenProblems } from '../../src/ui/start-screen';
import { goodName } from '../../src/ui/words';
import { newState, testWorld } from './helpers';

const world = testWorld();
// A new captain's market: every stock at rest, and no house's trust yet.
const state = newState(world, 1);
const asked = (port: string, good: string) => buyPrice(world, state, port, good);
/** A port\u2019s place among the twelve for a good: one more than the number that ask less. */
const rank = (port: string, good: string) => 1 + world.ports.filter((other) => asked(other.id, good) < asked(port, good)).length;
const goods = world.goods.map((good) => good.id);
const text = (words: string) => words.replaceAll('\u00a0', ' ');
describe.each(world.ports.map((port) => [port.id, port] as const))('the lines of %s', (id, port) => {
  const lines = portLines(world, id);

  it('say where it lies, from the data', () => {
    expect(text(lines.lies)).toBe(port.lies);
  });

  it('name as cheap only goods placed among the lowest, the best placed first', () => {
    const named = cheapGoods(world, id);
    expect(named.length).toBeLessThanOrEqual(settings.cheapGoodsNamed);
    for (const good of named) expect(rank(id, good), good).toBeLessThanOrEqual(settings.cheapGoodsRank);
    expect(named.map((good) => rank(id, good))).toEqual(named.map((good) => rank(id, good)).sort((a, b) => a - b));
    // None left out is placed better than one named, and none that qualifies while there is room.
    for (const other of goods.filter((good) => !named.includes(good))) {
      if (named.length < settings.cheapGoodsNamed) expect(rank(id, other), other).toBeGreaterThan(settings.cheapGoodsRank);
      else expect(rank(id, other), other).toBeGreaterThanOrEqual(rank(id, named.at(-1)!));
    }
    const lowest = goods.filter((good) => rank(id, good) === 1);
    if (lowest.length > 0) expect(rank(id, named[0]!)).toBe(1);
    if (lowest.length <= settings.cheapGoodsNamed) for (const good of lowest) expect(named).toContain(good);
    expect(lines.cheap).toBe(named.length === 0 ? 'Nothing especially cheap' : named.map((good) => goodName(world, good)).join(', '));
  });

  it('name the ruler the data gives it, and no other', () => {
    const patron = world.patrons.patrons.find((entry) => entry.port === id);
    if (patron === undefined) expect(lines.court).toBe('No ruler holds court here');
    else expect(text(lines.court)).toBe(`The${patron.shownAs.slice(3)}`);
  });

  it('name the ship its shipyard sells, or say it sells none', () => {
    const sold = world.ships.filter((ship) => ship.soldAt.includes(id));
    expect(text(lines.yard)).toBe(sold.length === 0 ? 'No ships sold' : sold.map((ship) => ship.name).join(', '));
  });
});

describe('the lines of the ports', () => {
  it('say there is no ship for sale at Goa, Calicut, Cochin and Colombo only', () => {
    expect(world.ports.filter((port) => portLines(world, port.id).yard === 'No ships sold').map((port) => port.id))
      .toEqual(['goa', 'calicut', 'cochin', 'colombo']);
  });

  it('take how many goods, and how well placed, from the settings', () => {
    for (const { id } of world.ports) {
      const strict = cheapGoods(world, id, { cheapGoodsNamed: 1, cheapGoodsRank: 1 });
      expect(strict.length).toBeLessThanOrEqual(1);
      for (const good of strict) expect(rank(id, good)).toBe(1);
    }
    expect(portLines(world, 'kilwa', { cheapGoodsNamed: 2, cheapGoodsRank: 0 }).cheap).toBe('Nothing especially cheap');
  });

  it('have settings the schema passes, and it refuses others', () => {
    expect(startScreenProblems()).toEqual([]);
    expect(startScreenProblems({ cheapGoodsNamed: 0, cheapGoodsRank: 3 })).toHaveLength(1);
    expect(startScreenProblems({ cheapGoodsNamed: 2 })).toHaveLength(1);
  });

  it('follow the data when it changes: a price, a court and a yard', () => {
    const changed: World = {
      ...world,
      economy: {
        ...world.economy,
        markets: world.economy.markets.map((row) => (row.port === 'kilwa' && row.good === 'cinnamon' ? { ...row, price: 1 } : row)),
      },
      patrons: { ...world.patrons, patrons: world.patrons.patrons.filter((patron) => patron.port !== 'kilwa') },
      ships: world.ships.map((ship) => ({ ...ship, soldAt: ship.soldAt.filter((port) => port !== 'kilwa') })),
    };
    const lines = portLines(changed, 'kilwa');
    expect(lines.cheap).toContain('cinnamon');
    expect(lines.court).toBe('No ruler holds court here');
    expect(lines.yard).toBe('No ships sold');
  });
});
