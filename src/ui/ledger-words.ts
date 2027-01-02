// What the ledger says. "Seen so long ago" is `agoWords` in port-words.ts, and the name for a
// good a port does not sell is in market-words.ts.

import type { Way } from './ledger-marks.ts';

export const LEDGER_WORDS = {
  title: 'Ledger',
  asSeen: 'Prices as they were when each port was last seen, not as they are today.',
  backToPort: 'Back to port',
  backToShip: 'Back to the ship',
  backToChart: 'Back to the chart',
  which: 'Which prices to show',
  selling: 'I\u2019m selling',
  buying: 'I\u2019m buying',
  port: 'Port',
  lastSeen: 'Last seen',
  here: 'here',
  old: 'old',
  goods: 'Goods',
  allPrices: 'All prices',
  sellList: 'Where to sell, best first',
  buyList: 'Where to buy, cheapest first',
  noSeller: 'No port you have seen sells this yet.',
  noGain: 'No run between the ports you have seen gains anything on this.',
} as const;

export const hintWords = (way: Way) => (way === 'sell'
  ? 'What each port pays you. Darker cells pay more; \u25b2 marks the best price. Click a good to rank its ports.'
  : 'What each port charges, only for goods it sells. Darker cells cost less; \u25bc marks the cheapest. Click a good to rank its ports.');

export const priceWords = (price: number) => price.toLocaleString('en-GB');

/** The best price carries an arrow, for those who cannot tell the tints apart. */
export const markedPriceWords = (way: Way, price: number, best: boolean) =>
  (best ? `${way === 'sell' ? '\u25b2' : '\u25bc'} ${priceWords(price)}` : priceWords(price));

export const sellsBestWords = (port: string, price: number) => `Sells best in ${port}, ${priceWords(price)}`;

export const runWords = (from: string, buy: number, to: string, sell: number) =>
  `Best known run: buy in ${from} at ${priceWords(buy)}, sell in ${to} at ${priceWords(sell)}.`;

export const gainWords = (gain: number) => `Gains ${priceWords(gain)} each.`;
