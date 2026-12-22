// Which ports are the best known for each good, by the prices last seen.

import type { GameState } from '../sim/index.ts';

export interface GoodMarks {
  /** Ports with the lowest price to buy, and with the highest price paid. Ties share. */
  cheapest: string[];
  best: string[];
}

export function ledgerMarks(ledger: GameState['ledger'], good: string): GoodMarks {
  const seen = Object.entries(ledger).flatMap(([port, entry]) => {
    const price = entry?.prices[good];
    return price ? [{ port, ...price }] : [];
  });
  // With one port there is nothing to compare it with.
  if (seen.length < 2) return { cheapest: [], best: [] };
  const least = Math.min(...seen.map((entry) => entry.buy));
  const most = Math.max(...seen.map((entry) => entry.sell));
  return {
    cheapest: seen.filter((entry) => entry.buy === least).map((entry) => entry.port),
    best: seen.filter((entry) => entry.sell === most).map((entry) => entry.port),
  };
}
