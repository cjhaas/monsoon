// What the shipyard says, and which way each figure of a ship for sale differs from your own.

import type { Ship } from '../sim/index.ts';
import { dayWords } from './sailing-words.ts';
import { silverWords } from './words.ts';

const PARTS = [undefined, undefined, 'half', 'a third', 'a quarter', 'a fifth', 'a sixth', 'a seventh', 'an eighth', 'a ninth', 'a tenth'];

/** How a ship does against the wind: the share of her fair-wind speed that she keeps. */
export function windwardFigure(ability: number): string {
  const part = PARTS[Math.round(1 / ability)];
  return `about ${part ?? `${Math.round(ability * 100)}%`} of that`;
}

/** One difference from your ship. `way` is null where it is neither better nor worse, or both. */
export interface Comparison {
  text: string;
  way: 'better' | 'worse' | null;
}

export interface ShipRow {
  id: 'hold' | 'speed' | 'windward' | 'crew' | 'sturdiness';
  label: string;
  figure: string;
  /** Left out on the card of your own ship. */
  comparison?: Comparison;
}

const SAME: Comparison = { text: 'the same as yours', way: null };

/** A difference where more is better. */
function compared(difference: number, better: string, worse: string): Comparison {
  if (difference === 0) return SAME;
  return difference > 0 ? { text: `▲ ${better}`, way: 'better' } : { text: `▼ ${worse}`, way: 'worse' };
}

/** Which is neither better nor worse as a whole: more hands to pay, or room for more. */
function crewCompared(needed: number, most: number): Comparison {
  if (needed === 0 && most === 0) return SAME;
  const words = (difference: number) => (difference === 0 ? 'the same' : `${Math.abs(difference)} ${difference > 0 ? 'more' : 'fewer'}`);
  return { text: `needs ${words(needed)}, holds ${words(most)}`, way: null };
}

/** The facts of a ship, each set against your own where she is for sale. */
export function shipRows(type: Ship, own?: Ship): ShipRow[] {
  const number = (value: number) => value.toLocaleString('en-GB');
  const units = (yours: number, its: number) =>
    compared(its - yours, `${number(its - yours)} more than yours`, `${number(yours - its)} fewer than yours`);
  const row = (id: ShipRow['id'], label: string, figure: string, comparison: (yours: Ship) => Comparison): ShipRow =>
    (own === undefined ? { id, label, figure } : { id, label, figure, comparison: comparison(own) });
  const rows = [
    row('hold', 'Hold', `${type.holdSpace} units`, (yours) => units(yours.holdSpace, type.holdSpace)),
    row('speed', 'With a fair wind', `${type.baseSpeed} km a day`, (yours) => compared(
      type.baseSpeed - yours.baseSpeed,
      `${type.baseSpeed - yours.baseSpeed} km a day faster`, `${yours.baseSpeed - type.baseSpeed} km a day slower`)),
    // By the speed made against the wind, not by the share of it: a faster ship may keep less and still gain.
    row('windward', 'Into the wind', windwardFigure(type.windwardAbility), (yours) => compared(
      Math.round((type.baseSpeed * type.windwardAbility - yours.baseSpeed * yours.windwardAbility) * 1000),
      'faster than yours', 'slower than yours')),
    row('crew', 'Crew', `needs ${type.crewNeeded}, holds ${type.crewMaximum}`, (yours) =>
      crewCompared(type.crewNeeded - yours.crewNeeded, type.crewMaximum - yours.crewMaximum)),
    row('sturdiness', 'Hull', `${type.sturdiness} points`, (yours) => units(yours.sturdiness, type.sturdiness)),
  ];
  // Your own card says the hull's points under its facts, with what there is to repair.
  return own === undefined ? rows.filter(({ id }) => id !== 'sturdiness') : rows;
}

export interface Sum {
  label: string;
  figure: string;
}

/**
 * The sum of a purchase, in the order it is read: what yours fetches less the price is what
 * you receive; the price less what yours fetches is what there is to pay. Where the two are
 * equal it is an even exchange, and no figure is given for it.
 */
export function purchaseSum({ price, tradeIn, net }: { price: number; tradeIn: number; net: number }) {
  const fetches: Sum = { label: 'Yours fetches', figure: tradeIn.toLocaleString('en-GB') };
  const asked: Sum = { label: 'Price', figure: price.toLocaleString('en-GB') };
  const receive = net > 0;
  return {
    first: receive ? fetches : asked,
    second: receive ? asked : fetches,
    result: net === 0
      ? { label: 'Even exchange', figure: '' }
      : { label: receive ? 'You receive' : 'To pay', figure: silverWords(Math.abs(net)) },
    receive,
  };
}

/** The card carries the ship's name, so the button does not repeat it. */
export function buyWords(net: number): string {
  if (net === 0) return 'Buy this ship: nothing to pay';
  return `Buy this ship: ${net > 0 ? 'you receive' : 'pay'} ${silverWords(Math.abs(net))}`;
}

export function boughtWords(name: string, net: number): string {
  if (net === 0) return `You bought the ${name} in an even exchange.`;
  return `You bought the ${name} and ${net > 0 ? 'received' : 'paid'} ${silverWords(Math.abs(net))}.`;
}

const pointWords = (points: number) => `${points} ${points === 1 ? 'point' : 'points'}`;

/** What follows the hull's figure. */
export const hullUnitWords = (missing: number) => (missing === 0 ? 'points' : `points. ${missing} to repair.`);

export const soundWords = 'Sound. Nothing to repair.';

/** No price is named for work that is not wanted: more points than are missing. */
export const repairButtonWords = (points: number, missing: number, silver: number) =>
  (points > missing ? 'Repair' : `Repair ${points}: ${silverWords(silver)}`);

/** How long the work takes and what those days cost besides, under the button that names its price. */
export function repairTimeWords(points: number, missing: number, days: number, dailyCost: number): string {
  if (points > missing) return '';
  return `${dayWords(days)} of work. Those days also cost ${silverWords(days * dailyCost)} in wages and port charges.`;
}

export const repairedWords = (points: number, days: number) => `Repaired ${pointWords(points)} in ${dayWords(days)}.`;

export const noneSoldWords = (soldHere: number, port: string) =>
  (soldHere === 0 ? `No ships are sold at ${port}.` : 'No ships are sold here that you do not already own.');

export const favouredNoteWords = (discount: number) =>
  `You are favored here: repairs and ships cost ${Math.round(discount * 100)}% less.`;
