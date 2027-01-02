// What the ledger screen works out from the prices last seen: the order of the ports, the rank of
// each price among them, the best known run and the best place to sell. Nothing here reads
// today's prices in any port.

import type { GameState } from '../sim/index.ts';

type Ledger = GameState['ledger'];

/** Selling: what a port pays the captain. Buying: what it charges, where it sells the good at all. */
export type Way = 'sell' | 'buy';

/** Which ports sell a good: only those are places to buy it. */
export type Sells = (port: string) => boolean;

export interface Seen {
  port: string;
  /** The day the prices were seen. */
  day: number;
  price: number;
}

export interface Ranked extends Seen {
  /** 1 for the best; ports with the same price share a rank and the ranks after them are passed over. */
  rank: number;
  /** 1 the strongest tint, then 2 and 3; 0 for none. */
  tint: 0 | 1 | 2 | 3;
  /** Bold, with an arrow. */
  best: boolean;
}

/**
 * With fewer ports than this to compare, only the best is marked. The worst price compared is
 * never marked, so equal prices are not marked at all. From this many on, ranks 2 to 4 take the
 * second tint and ranks 5 to 7 the third.
 */
export const LEAST_FOR_PALE_TINTS = 4;

/** Every port in the ledger, the latest seen first; among equals the port the ship is in. */
export function seenPorts(ledger: Ledger, here: string | null): { port: string; day: number }[] {
  return Object.entries(ledger)
    .flatMap(([port, entry]) => (entry ? [{ port, day: entry.day }] : []))
    .sort((a, b) => b.day - a.day || Number(b.port === here) - Number(a.port === here));
}

/**
 * The ports with a price for a good, the best first: the highest paid when selling, the lowest
 * asked among the ports that sell it when buying. Equal prices keep the order of `seenPorts`.
 */
export function priceRanks(ledger: Ledger, good: string, way: Way, here: string | null, sells: Sells): Ranked[] {
  const seen = seenPorts(ledger, here).flatMap(({ port, day }) => {
    const price = ledger[port]!.prices[good];
    return price && (way === 'sell' || sells(port)) ? [{ port, day, price: price[way] }] : [];
  });
  seen.sort((a, b) => (way === 'sell' ? b.price - a.price : a.price - b.price));
  return seen.map((entry) => {
    // With one port there is nothing to compare it with.
    const rank = seen.findIndex((other) => other.price === entry.price) + 1;
    const compared = seen.length > 1;
    const worst = entry.price === seen.at(-1)!.price;
    const best = compared && rank === 1 && !worst;
    const pale = worst || seen.length < LEAST_FOR_PALE_TINTS ? 0 : rank <= 4 ? 2 : rank <= 7 ? 3 : 0;
    return { ...entry, rank, best, tint: best ? 1 : rank > 1 ? pale : 0 };
  });
}

export interface Run {
  from: string;
  buy: number;
  to: string;
  sell: number;
  gain: number;
}

/**
 * The pair of ports seen with the largest gain on one unit: bought where the good is sold, and
 * sold in another. Null when no pair gains anything.
 */
export function bestRun(ledger: Ledger, good: string, here: string | null, sells: Sells): Run | null {
  let found: Run | null = null;
  for (const from of priceRanks(ledger, good, 'buy', here, sells)) {
    for (const to of priceRanks(ledger, good, 'sell', here, sells)) {
      const gain = to.price - from.price;
      if (to.port !== from.port && gain > 0 && (found === null || gain > found.gain)) {
        found = { from: from.port, buy: from.price, to: to.port, sell: to.price, gain };
      }
    }
  }
  return found;
}

/** The port that pays most for a good, or null when no price for it is known. */
export function bestSale(ledger: Ledger, good: string, here: string | null): Seen | null {
  return priceRanks(ledger, good, 'sell', here, () => false)[0] ?? null;
}

/** Whether prices seen on `day` are old today: more than `oldDays` days have passed. */
export const isOld = (today: number, day: number, oldDays: number) => today - day > oldDays;
