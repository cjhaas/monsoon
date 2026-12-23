// What the port and market screens say.

import type { ForecastEntry } from '../sim/index.ts';
import { dayWords } from './sailing-words.ts';

/** The next change of the wind, from the forecast's span. The true day is never given. */
export function outlookWords({ name, earliest, latest }: ForecastEntry, today: number): string {
  const [from, to] = [earliest - today, latest - today];
  if (from === to) return `${name} in ${dayWords(from)}`;
  // In weeks only when both ends are at least a week off and weeks tell them apart.
  const [first, last] = [Math.floor(from / 7), Math.ceil(to / 7)];
  if (from >= 7 && to >= 14 && first < last) return `${name} in ${first} to ${last} weeks`;
  return `${name} in ${from} to ${to} days`;
}

/** What is in the hold, part by part; envoys' parties are named only when there are any. */
export function holdWords(
  used: number, space: number, parts: { cargo: number; food: number; water: number; envoys: number }, parties: number,
): string {
  const aboard = parties === 0 ? '' : `, ${parties === 1 ? 'envoy\u2019s party' : 'envoys\u2019 parties'} ${parts.envoys}`;
  return `Hold ${used} of ${space}: cargo ${parts.cargo}, food ${parts.food}, water ${parts.water}${aboard}`;
}

export interface SinceVisit {
  text: string;
  /** Which way the buying price went; null on a first visit or no change. */
  way: 'dearer' | 'cheaper' | null;
}

export function sinceWords(now: number, before: number | undefined): SinceVisit {
  if (before === undefined) return { text: 'First visit', way: null };
  const change = now - before;
  if (change === 0) return { text: '＝ 0, the same', way: null };
  return change > 0
    ? { text: `▲ +${change}, dearer`, way: 'dearer' }
    : { text: `▼ −${-change}, cheaper`, way: 'cheaper' };
}

/** The talk of the tavern for one coming change: a span of days, never the true one. */
export function windTalk(entry: ForecastEntry, today: number, longWaitWeeks: number): string {
  // The wind after the spring turn carries ships to India, after the autumn turn away from it.
  const names: Record<string, string> = {
    'spring-turn': 'The wind for India is expected',
    'autumn-turn': 'The wind for Arabia and Africa is expected',
  };
  const name = names[entry.id] ?? entry.name;
  if (isFarOff(entry, today, longWaitWeeks)) {
    const coast = / (close|open)s$/.exec(name);
    const subject = coast
      ? `${name.slice(0, coast.index)} is not expected to ${coast[1]}`
      : `${name.replace(/ is expected$/, '')} is not expected`;
    return `${subject} for half a year or more.`;
  }
  return `${outlookWords({ ...entry, name }, today)}.`;
}

// What is said of the wind each turn brought: when it is newly come, and as the next nears.
const SET_IN: Record<string, string> = {
  'spring-turn': 'The wind for India has set in. It should hold until the autumn.',
  'autumn-turn': 'The wind for Arabia and Africa has set in. It should hold until the spring.',
};
const STILL: Record<string, string> = {
  'spring-turn': 'The wind for India is still blowing.',
  'autumn-turn': 'The wind for Arabia and Africa is still blowing.',
};

/**
 * All the tavern says of the wind: the wind now blowing, the next wind to come, and then
 * two lines for each coast. The wind now blowing is said to have set in while its next
 * coming is far off, and nothing is said of that coming. Each coast is said to be open
 * or closed, then only its next change: when an open one closes, or when a closed one
 * opens. `blowing` is the id of the last turn, `closed` the ids of the zones closed today.
 */
export function tavernWindTalk(
  forecast: readonly ForecastEntry[], blowing: string, closed: readonly string[], today: number, longWaitWeeks: number,
): string[] {
  const say = (entry: ForecastEntry) => windTalk(entry, today, longWaitWeeks);
  const again = forecast.find((entry) => entry.id === blowing)!;
  const now = (isFarOff(again, today, longWaitWeeks) ? SET_IN : STILL)[blowing]!;
  const next = forecast.filter((entry) => entry.id.endsWith('-turn') && entry !== again).map(say);
  const coasts = forecast.flatMap((entry) => {
    const [kind, zone] = entry.id.split(':');
    if (zone === undefined) return [];
    const shut = closed.includes(zone);
    if (kind !== (shut ? 'opens' : 'closes')) return [];
    return [`${entry.name.replace(/ (closes|opens)$/, '')} is ${shut ? 'closed' : 'open'}.`, say(entry)];
  });
  return [now, ...next, ...coasts];
}

/** Whether even the soonest a change may come is more than `longWaitWeeks` away. */
export function isFarOff({ earliest }: Pick<ForecastEntry, 'earliest'>, today: number, longWaitWeeks: number): boolean {
  return earliest - today > longWaitWeeks * 7;
}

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

export function waitQuestion({ name, earliest, latest }: ForecastEntry, today: number): string {
  const what = `${name.charAt(0).toLowerCase()}${name.slice(1)}`.replace(/ closes$/, ' to close').replace(/ opens$/, ' to open');
  const [from, to] = [earliest - today, latest - today];
  return `Wait for ${what}? You will stay ${rangeWords(from, to)} ${to === 1 ? 'day' : 'days'}.`;
}

export function agoWords(today: number, day: number): string {
  return day === today ? 'today' : `${dayWords(today - day)} ago`;
}

const PARTS = [undefined, undefined, 'half', 'a third', 'a quarter', 'a fifth', 'a sixth', 'a seventh', 'an eighth', 'a ninth', 'a tenth'];

/** How a ship does against the wind, from the share of her fair-wind speed she keeps. */
export function windwardWords(ability: number): string {
  const part = PARTS[Math.round(1 / ability)];
  return `Into the wind, about ${part ?? `${Math.round(ability * 100)}%`} of that speed`;
}
