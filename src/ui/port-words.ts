// What the port and market screens say.

import type { ForecastEntry } from '../sim/index.ts';
import { dayWords } from './sailing-words.ts';
import { silverWords } from './words.ts';

/** The next change of the wind, from the forecast's span. The true day is never given. */
export function outlookWords({ name, earliest, latest }: ForecastEntry, today: number): string {
  const [from, to] = [earliest - today, latest - today];
  if (from === to) return `${name} in ${dayWords(from)}`;
  // In weeks only when both ends are at least a week off and weeks tell them apart.
  const [first, last] = [Math.floor(from / 7), Math.ceil(to / 7)];
  if (from >= 7 && to >= 14 && first < last) return `${name} in ${first} to ${last} weeks`;
  return `${name} in ${from} to ${to} days`;
}

/**
 * Wages owed in port. While days can still pass, it says how the debt clears: the day's end
 * takes it from the silver in hand, whether the day is slept in port or spent at sea. Silver
 * short of the debt and `dayCost`, the day's own cost, leaves something still owed. With no
 * silver in hand, no way of paying is advised.
 */
export function owedNoticeWords(
  owed: number, silver: number, daysPass: boolean, dayCost: number, aDay = 'Sleep one day',
): string {
  const debt = `Owed: ${silverWords(owed)}`;
  if (!daysPass) return debt;
  if (silver === 0) {
    return `${debt}. It is taken from your silver when a day ends, in port or at sea; you have none to pay it with now.`;
  }
  const short = silver < owed + dayCost ? ', as far as your silver goes' : '';
  return `${debt}. It is taken from your silver when the day ends, so \u201c${aDay}\u201d or sailing pays it${short}.`;
}

export function shortCrewWords(crew: number, needed: number): string {
  return `The ship is short of crew: ${crew} aboard, ${needed} needed.`;
}

export const coastClosedWords = 'The coast is closed by the monsoon.';
export const closedCoastWords = `${coastClosedWords} No ship may leave.`;

/** On the card for a day in port. */
export const dayCostWords = (cost: number) => `costs ${silverWords(cost)}`;

/** The mark beside a price for what it has done since the captain was last in this port. */
export interface SinceVisit {
  text: string;
  /** Which way the price went, for its color; null on a first visit or no change. */
  way: 'dearer' | 'cheaper' | 'more' | 'less' | null;
  /** The mark in words, for a screen reader; null where the text is words already. */
  said: string | null;
}

/** An arrow and the size of the change, or "same". */
export function sinceWords(now: number, before: number | undefined): SinceVisit {
  if (before === undefined) return { text: 'First visit', way: null, said: null };
  const change = now - before;
  if (change === 0) return { text: 'same', way: null, said: 'no change since your last visit' };
  return change > 0
    ? { text: `▲ ${change}`, way: 'dearer', said: `up ${change} since your last visit` }
    : { text: `▼ ${-change}`, way: 'cheaper', said: `down ${-change} since your last visit` };
}

/** As `sinceWords`, for a good not sold here, where a rise is the captain\u2019s gain. */
export function fetchesWords(now: number, before: number | undefined): SinceVisit {
  const seen = sinceWords(now, before);
  if (seen.way === null) return seen;
  return { ...seen, way: now > before! ? 'more' : 'less' };
}

// The wind after the spring turn carries ships to India, after the autumn turn away from it.
const WINDS: Record<string, { label: string; holdsUntil: string }> = {
  'spring-turn': { label: 'Wind for India', holdsUntil: 'autumn' },
  'autumn-turn': { label: 'Wind for Arabia and Africa', holdsUntil: 'spring' },
};

/** One thing the tavern says of the wind or of a coast, in three parts. */
export interface WindFact {
  id: string;
  kind: 'wind' | 'coast';
  label: string;
  figure: string;
  /** Empty when the figure says it all. */
  note: string;
}

const capital = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/** "in 2 to 4 weeks": the forecast's span, never the true day. */
const spanWords = (entry: ForecastEntry, today: number) => outlookWords({ ...entry, name: '' }, today).trim();

/**
 * All the tavern says of the wind: the wind now blowing, the next wind to come, and then
 * each coast. The wind now blowing is said to have set in while its next coming is far off,
 * and nothing is said of that coming. Each coast is said to be open or closed, then only its
 * next change: when an open one closes, or when a closed one opens. `blowing` is the id of
 * the last turn, `closed` the ids of the zones closed today.
 */
export function tavernWindFacts(
  forecast: readonly ForecastEntry[], blowing: string, closed: readonly string[], today: number, longWaitWeeks: number,
): WindFact[] {
  const far = (entry: ForecastEntry) => isFarOff(entry, today, longWaitWeeks);
  const again = forecast.find((entry) => entry.id === blowing)!;
  const now: WindFact = {
    id: blowing,
    kind: 'wind',
    label: WINDS[blowing]!.label,
    ...(far(again)
      ? { figure: 'Blowing', note: `has set in; should hold until the ${WINDS[blowing]!.holdsUntil}` }
      : { figure: 'Still blowing', note: '' }),
  };
  const next = forecast
    .filter((entry) => entry.id.endsWith('-turn') && entry !== again)
    .map((entry): WindFact => ({
      id: entry.id,
      kind: 'wind',
      label: WINDS[entry.id]!.label,
      ...(far(entry)
        ? { figure: 'Not expected', note: 'for half a year or more' }
        : { figure: capital(spanWords(entry, today)), note: 'not blowing yet' }),
    }));
  const coasts = forecast.flatMap((entry): WindFact[] => {
    const [kind, zone] = entry.id.split(':');
    if (zone === undefined) return [];
    const shut = closed.includes(zone);
    if (kind !== (shut ? 'opens' : 'closes')) return [];
    const change = shut ? 'open' : 'close';
    return [{
      id: zone,
      kind: 'coast',
      label: capital(entry.name.replace(/^The /, '').replace(/ (closes|opens)$/, '')),
      figure: shut ? 'Closed' : 'Open',
      note: far(entry) ? `not expected to ${change} for half a year or more` : `${change}s ${spanWords(entry, today)}`,
    }];
  });
  return [now, ...next, ...coasts];
}

/** Whether even the soonest a change may come is more than `longWaitWeeks` away. */
export function isFarOff({ earliest }: Pick<ForecastEntry, 'earliest'>, today: number, longWaitWeeks: number): boolean {
  return earliest - today > longWaitWeeks * 7;
}

/** When nothing bought here would sell for more anywhere. */
export const noRumourWords = 'There is nothing worth repeating today.';

export const aboardWords = (crew: number) => `${crew} aboard`;

export const crewRoomWords = (most: number) => `holds ${most}`;
export const crewBoundsWords = (needed: number, most: number) => `needs ${needed}, ${crewRoomWords(most)}`;

/**
 * The tavern's warning: the port's sentence, and what goes on while the debt stands. With the
 * crew at its fewest, no more hands can leave.
 */
export const tavernOwedWords = (owed: number, silver: number, canLeave: boolean, dayCost: number) =>
  `${owedNoticeWords(owed, silver, true, dayCost)}${canLeave ? ' Hands will leave while this stands.' : ''}`;

/** The entry in the help over the port and the tavern. */
export const owedHelp = (fewestCrew: number) => ({
  heading: 'Wages owed',
  lines: [
    'When a day ends, in port or at sea, what you owe and that day\u2019s cost are taken from your silver, '
      + 'and whatever it does not cover stays owed.',
    'So \u201cSleep one day\u201d or sailing pays what is owed in wages, if you have silver enough for it and the day.',
    'Hands will not sign on while wages are owed.',
    `In port, hands leave when a day ends with wages still owed, though never so many that fewer than ${fewestCrew} remain.`,
  ],
});

const handWords = (count: number) => `${count} ${count === 1 ? 'hand' : 'hands'}`;

export const hiredWords = (count: number, silver: number) => `Hired ${handWords(count)} for ${silverWords(silver)}.`;

export const dismissedWords = (count: number) => `Dismissed ${handWords(count)}.`;

export function rumourWords(good: string, port: string, sell: number): string {
  const verb = good.endsWith('s') ? 'fetch' : 'fetches';
  return `They say ${good.toLowerCase()} ${verb} ${sell.toLocaleString('en-GB')} a unit at ${port}.`;
}

/** What a wait would cost, from the soonest the change may come to the latest. */
export function waitCost(dailyCost: number, today: number, { earliest, latest }: Pick<ForecastEntry, 'earliest' | 'latest'>) {
  return { least: dailyCost * (earliest - today), most: dailyCost * (latest - today) };
}

export function rangeWords(from: number, to: number): string {
  const n = (value: number) => value.toLocaleString('en-GB');
  return from === to ? n(from) : `${n(from)} to ${n(to)}`;
}

/** How long a wait would be, from the soonest the change may come to the latest. */
export function stayWords({ earliest, latest }: Pick<ForecastEntry, 'earliest' | 'latest'>, today: number): string {
  const [from, to] = [earliest - today, latest - today];
  return `${rangeWords(from, to)} ${to === 1 ? 'day' : 'days'}`;
}

/** How long the stay would be is the tile\u2019s to say. */
export function waitQuestion({ name }: ForecastEntry): string {
  const what = `${name.charAt(0).toLowerCase()}${name.slice(1)}`.replace(/ closes$/, ' to close').replace(/ opens$/, ' to open');
  return `Wait for ${what}?`;
}

export function agoWords(today: number, day: number): string {
  return day === today ? 'today' : `${dayWords(today - day)} ago`;
}
