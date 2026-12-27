// What the screen of a new game says of each port, held to the data it describes.

import { describe, expect, it } from 'vitest';
import type { World } from '../../src/sim';
import { portLines } from '../../src/ui/new-game-words';
import { goodName } from '../../src/ui/words';
import { testWorld } from './helpers';

const world = testWorld();
const text = (words: string) => words.replaceAll('\u00a0', ' ');
describe.each(world.ports.map((port) => [port.id, port] as const))('the lines of %s', (id, port) => {
  const lines = portLines(world, id);

  it('say where it lies, from the data', () => {
    expect(text(lines.lies)).toBe(port.lies);
  });

  it('name every good it sells, in the order of the goods', () => {
    const sold = world.goods.filter((good) => world.economy.markets.some((row) => row.port === id && row.good === good.id && row.sells));
    expect(sold.length).toBeGreaterThanOrEqual(2);
    expect(text(lines.sells)).toBe(sold.map((good) => goodName(world, good.id)).join(', '));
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

  it('follow the data when it changes: a source, a court and a yard', () => {
    const changed: World = {
      ...world,
      economy: {
        ...world.economy,
        markets: world.economy.markets.map((row) => (row.port === 'kilwa' && row.good === 'cinnamon' ? { ...row, sells: true } : row)),
      },
      patrons: { ...world.patrons, patrons: world.patrons.patrons.filter((patron) => patron.port !== 'kilwa') },
      ships: world.ships.map((ship) => ({ ...ship, soldAt: ship.soldAt.filter((port) => port !== 'kilwa') })),
    };
    const lines = portLines(changed, 'kilwa');
    expect(lines.sells).toContain('cinnamon');
    expect(lines.court).toBe('No ruler holds court here');
    expect(lines.yard).toBe('No ships sold');
  });
});
