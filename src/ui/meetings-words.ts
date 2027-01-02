// What is said of things at sea: the words beside each on the map, the watch, the card shown
// when pirates come alongside, and the help.

import type { Seen, Trend } from '../sim/index.ts';
import { silverWords } from './words.ts';

const LOOKS = { sail: 'A sail', trader: 'Traders', pirates: 'Pirates', squall: 'Squall' } as const;
const TRENDS: Record<Trend, string> = { gaining: 'gaining', falling: 'falling behind', holding: 'holding' };

/** The words beside a thing on the map. */
export function thingWords(thing: Pick<Seen, 'look' | 'chase'>): string {
  if (thing.chase === undefined) return LOOKS[thing.look];
  return `Pirates, ${Math.round(thing.chase.km)} km, ${TRENDS[thing.chase.trend]}`;
}

export const reefWords = 'Reef';
export const watchWords = 'On watch';

export const caughtWords = {
  title: 'Pirates alongside',
  give: 'Give up cargo',
  goOn: 'Go on',
  neither: 'There is nothing to pay with and no cargo: they take what silver there is.',
} as const;

export const caughtDaysWords = (days: number) => `${days} ${days === 1 ? 'day' : 'days'} will be lost, whatever you answer.`;
export const payWords = (silver: number) => `Pay ${silverWords(silver)}`;

/** "4 ivory, 3 rice". */
export const goodsWords = (cargo: Record<string, number>, name: (good: string) => string) =>
  Object.entries(cargo).map(([good, units]) => `${units} ${name(good)}`).join(', ');

/** What the pirates took and the date it now is. */
export const takenWords = (took: string, date: string) => `${took}. It is ${date}.`;

export const thingsHelp = { id: 'things', control: 'Sails', does: 'Pirates give chase; a crew as large as theirs sees them off' } as const;
export const squallHelp = { id: 'squalls', control: 'Squall, reef', does: 'Each wears the hull' } as const;
export const watchHelp = { id: 'watch', control: watchWords, does: 'Pirates in chase: slow days. A sighting sets 1\u00d7' } as const;
