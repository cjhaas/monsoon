// Which ports are the best known for each good, by the prices last seen.

import type { GameState } from '../sim/index.ts';

export interface GoodMarks {
  /** Ports with the lowest price to buy, and with the highest price paid. Ties share. */
  cheapest: string[];
  best: string[];
}

/** `sells` says which ports sell the good: only those can be the cheapest to buy it in. */
export function ledgerMarks(ledger: GameState['ledger'], good: string, sells: (port: string) => boolean = () => true): GoodMarks {
  const seen = Object.entries(ledger).flatMap(([port, entry]) => {
    const price = entry?.prices[good];
    return price ? [{ port, ...price }] : [];
  });
  // With one port there is nothing to compare it with.
  if (seen.length < 2) return { cheapest: [], best: [] };
  const selling = seen.filter((entry) => sells(entry.port));
  const least = Math.min(...selling.map((entry) => entry.buy));
  const most = Math.max(...seen.map((entry) => entry.sell));
  return {
    cheapest: selling.length < 2 ? [] : selling.filter((entry) => entry.buy === least).map((entry) => entry.port),
    best: seen.filter((entry) => entry.sell === most).map((entry) => entry.port),
  };
}
