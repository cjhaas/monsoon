// What the screen of a new game says, and of each port: where it lies, what it sells cheaply,
// who holds court there and what its shipyard sells. All but the first is worked out from the
// data, with the market's own price rule, so that the lines cannot disagree with the game.

import { captainPrices, marketOf, midPrice, patronAt, type World } from '../sim/index.ts';
import { unbrokenNames } from './audience-words.ts';
import { START_SCREEN, type StartScreenSettings } from './start-screen.ts';
import { goodName } from './words.ts';

export const NEW_GAME = 'New game';
export const CHOOSE_PORT = 'Choose the port to start from';
export const BACK = 'Back';
export const BEGIN = 'Begin';
export const CARD_LABELS = { cheap: 'Cheap here', court: 'Court', yard: 'Shipyard' } as const;

/** What a unit costs a new captain at the port, at the stock the market rests at. */
function askedAt(world: World, port: string, good: string): number {
  const market = marketOf(world, port, good);
  return captainPrices(world, midPrice(world.economy, market, market.stock), false).buy;
}

/**
 * The goods whose price here is among the lowest of all the ports, the best placed first. Ports
 * that ask the same share a place. Between goods of one place, the one furthest under what the
 * ports ask on average comes first.
 */
export function cheapGoods(world: World, port: string, limits: StartScreenSettings = START_SCREEN): string[] {
  return world.goods
    .map(({ id }) => {
      const prices = world.ports.map((other) => askedAt(world, other.id, id));
      const here = askedAt(world, port, id);
      const average = prices.reduce((sum, price) => sum + price, 0) / prices.length;
      return { id, rank: 1 + prices.filter((price) => price < here).length, share: here / average };
    })
    .filter(({ rank }) => rank <= limits.cheapGoodsRank)
    .sort((a, b) => a.rank - b.rank || a.share - b.share)
    .slice(0, limits.cheapGoodsNamed)
    .map(({ id }) => id);
}

export interface PortLines {
  lies: string;
  cheap: string;
  court: string;
  yard: string;
}

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** The sentence of where it lies, and the value beside each of the three labels. */
export function portLines(world: World, port: string, limits: StartScreenSettings = START_SCREEN): PortLines {
  const goods = cheapGoods(world, port, limits).map((good) => goodName(world, good));
  const patron = patronAt(world, port);
  const ships = world.ships.filter((ship) => ship.soldAt.includes(port)).map((ship) => ship.name);
  const whole = (text: string) => unbrokenNames(world, text);
  return {
    lies: whole(world.ports.find((entry) => entry.id === port)!.lies),
    cheap: goods.length === 0 ? 'Nothing especially cheap' : goods.join(', '),
    court: patron === undefined ? 'No ruler holds court here' : whole(capital(patron.shownAs)),
    yard: ships.length === 0 ? 'No ships sold' : whole(ships.join(', ')),
  };
}
