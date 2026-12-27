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
  food: 'Food',
  water: 'Water',
  atSea: 'a point at sea',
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
    { name: 'Food', value: parts.food, fill: 'gold' },
    { name: 'Water', value: parts.water, fill: 'sea' },
    ...(parties === 0 ? [] : [{
      name: parties === 1 ? 'Envoy\u2019s party' : 'Envoys\u2019 parties', value: parts.envoys, fill: 'secondary' as const,
    }]),
  ];
}

export const holdFigureWords = (used: number, space: number) => `${used} of ${space}`;

/** With no price to give (more than the market holds) the button names the count alone. */
export const buyCountWords = (count: number, cost: number | null) =>
  (cost === null ? `Buy ${count.toLocaleString('en-GB')}` : `Buy ${count.toLocaleString('en-GB')}: ${silverWords(cost)}`);

export const sellCountWords = (count: number, income: number | null) =>
  (income === null ? `Sell ${count.toLocaleString('en-GB')}` : `Sell ${count.toLocaleString('en-GB')}: ${silverWords(income)}`);

export const mostWords = (most: number) => `Most I can buy: ${most.toLocaleString('en-GB')}`;

export const allAboardWords = (aboard: number) => `All aboard: ${aboard.toLocaleString('en-GB')}`;

export const rationsWords = (what: 'Food' | 'Water', rations: number, days: number) =>
  `${what}: ${rations.toLocaleString('en-GB')} rations, ${dayWords(days)}`;

export const suppliesButtonWords = (days: number, cost: number) => `${dayWords(days)} more: ${silverWords(cost)}`;
