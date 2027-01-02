// What is said at a settlement, and of one on the map. Its port screen and market are the
// city's, and take the rest of their words from port-words.ts and market-words.ts.

import { coastClosedWords } from './port-words.ts';

export const SETTLEMENT_WORDS = {
  /** What the picture shows, for a screen reader. */
  pictureOf: 'A small landing with huts and boats on a beach',
  waitDay: 'Wait a day',
  toBeHad: 'To be had',
  willTake: 'Will take',
  allTheyTake: 'All they will take',
  /** For a figure that does not apply to a good. */
  none: '\u2013',
  over: 'Your sailing days are over. Sail on to a city to retire.',
} as const;

/** The name is on the map beside this, so it is not said here. */
export const sightedWords = 'A settlement';
export const atWords = (name: string) => `At ${name}`;
export const backToWords = (name: string) => `Back to ${name}`;
/** While the coast a ship lies on is closed: what each day there is expected to cost her. */
export const closedHereWords = (points: number) =>
  `${coastClosedWords} A day here: expect about ${points} hull ${points === 1 ? 'point' : 'points'} lost.`;
