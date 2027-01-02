// What the market says, and how the hold is shared out on its bar. The words for the change
// since the last visit are in port-words.ts, the voyage line in sailing-words.ts and the
// stay-away warning and question in audience-words.ts.

import type { BarOptions } from './parts.ts';
import { dayWords } from './sailing-words.ts';
import { silverWords } from './words.ts';

export const MARKET_WORDS = {
  silver: 'Silver in hand',
  hold: 'Hold',
  free: 'Free',
  goods: 'Goods',
  good: 'Good',
  buyAt: 'Buy at',
  sellsAt: 'Sells at',
  since: 'Since your last visit',
  aboard: 'Aboard',
  roomEach: 'Room each',
  counter: 'Counter',
  trading: 'You are trading',
  howMany: 'How many',
  quantity: 'Quantity',
  cancel: 'Cancel',
  foodAndWater: 'Food and water',
  ashore: 'Put ashore, no silver back',
  atSea: 'a point at sea',
  allAboard: 'All aboard',
  noneAboard: 'None aboard to sell.',
  notThatMuch: 'Not that much aboard.',
  nothingAshore: 'Nothing aboard to put ashore.',
  notSold: 'not sold here',
  notSoldThere: 'not sold',
} as const;

export const marketTitle = (port: string) => `The market at ${port}`;
export const quantityOfWords = (good: string) => `Quantity of ${good}`;
export const oneLessWords = (good: string) => `One less ${good}`;
export const oneMoreWords = (good: string) => `One more ${good}`;
export const anywayWords = (way: 'buy' | 'sell') => (way === 'buy' ? 'Buy anyway' : 'Sell anyway');

/** The hold's bar, part by part. An envoy's party is a part only while one is aboard. */
export function holdBarParts(
  parts: { cargo: number; food: number; water: number; envoys: number }, parties: number,
): BarOptions['parts'] {
  return [
    { name: 'Cargo', value: parts.cargo, fill: 'lapis' },
    { name: MARKET_WORDS.foodAndWater, value: parts.food + parts.water, fill: 'gold' },
    ...(parties === 0 ? [] : [{
      name: parties === 1 ? 'Envoy\u2019s party' : 'Envoys\u2019 parties', value: parts.envoys, fill: 'secondary' as const,
    }]),
  ];
}

export const holdFigureWords = (used: number, space: number) => `${used} of ${space}`;

/** A button's verb, and the count if there is one in the box. */
const counted = (verb: string, count: number) => (count === 0 ? verb : `${verb} ${count.toLocaleString('en-GB')}`);

/** With no price to give (more than the market holds) the button names the count alone. */
export const buyCountWords = (count: number, cost: number | null) =>
  (cost === null ? counted('Buy', count) : `${counted('Buy', count)}: ${silverWords(cost)}`);

export const sellCountWords = (count: number, income: number | null) =>
  (income === null ? counted('Sell', count) : `${counted('Sell', count)}: ${silverWords(income)}`);

export const mostWords = (most: number) => `Most I can buy: ${most.toLocaleString('en-GB')}`;

/** Said behind the free room, of what it would be once the trade being considered was made. */
export const afterWords = (way: 'buy' | 'sell', free: number) => `, ${free} after ${way === 'buy' ? 'buying' : 'selling'}`;

export const suppliesButtonWords = (days: number, cost: number) => `${dayWords(days)} more: ${silverWords(cost)}`;

/**
 * A button to put supplies ashore: what is on it, and its full name, which the label over the
 * group leaves off. No room is named where none would be freed.
 */
const ashoreWords = (shown: string) => ({ shown, name: `Put ashore ${shown}` });
const freed = (what: string, frees: number) => ashoreWords(frees === 0 ? what : `${what}: frees ${frees}`);

/** `frees` is null where there is not so much aboard: the reason is written once, beside them all. */
export const putAshoreWords = (days: number, frees: number | null) =>
  (frees === null ? ashoreWords(dayWords(days)) : freed(dayWords(days), frees));
export const putAshoreAllWords = (frees: number) => freed('All', frees);
