// What the screen of a new game says, and of each port: where it lies, what it sells, who
// holds court there and what its shipyard sells. All but the first is worked out from the
// data, so that the lines cannot disagree with the game.

import { patronAt, sellsGood, type World } from '../sim/index.ts';
import { unbrokenNames } from './audience-words.ts';
import { goodName } from './words.ts';

export const NEW_GAME = 'New game';
export const CHOOSE_PORT = 'Choose the port to start from';
export const BACK = 'Back';
export const BEGIN = 'Begin';
export const CARD_LABELS = { sells: 'Sells', court: 'Court', yard: 'Shipyard' } as const;

/** The goods a port sells, in the order of the goods. */
export function goodsSold(world: World, port: string): string[] {
  return world.goods.filter(({ id }) => sellsGood(world, port, id)).map(({ id }) => id);
}

export interface PortLines {
  lies: string;
  sells: string;
  court: string;
  yard: string;
}

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** The sentence of where it lies, and the value beside each of the three labels. */
export function portLines(world: World, port: string): PortLines {
  const goods = goodsSold(world, port).map((good) => goodName(world, good));
  const patron = patronAt(world, port);
  const ships = world.ships.filter((ship) => ship.soldAt.includes(port)).map((ship) => ship.name);
  const whole = (text: string) => unbrokenNames(world, text);
  return {
    lies: whole(world.ports.find((entry) => entry.id === port)!.lies),
    sells: whole(goods.join(', ')),
    court: patron === undefined ? 'No ruler holds court here' : whole(capital(patron.shownAs)),
    yard: ships.length === 0 ? 'No ships sold' : whole(ships.join(', ')),
  };
}
