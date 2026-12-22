// What the sailing panel says.

import type { SimEvent, Wind } from '../sim/index.ts';

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

export function compassWords(bearing: number): string {
  return POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]!;
}

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** "Strong wind toward the north-east", from the wind data's own name for its strength. */
export function windWords(wind: Pick<Wind, 'name' | 'toward'>): string {
  if (wind.name === 'calm') return 'Calm';
  const subject = wind.name === 'gale' ? 'Gale' : `${capital(wind.name)} wind`;
  return `${subject} toward the ${compassWords(wind.toward)}`;
}

export const dayWords = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;

/** A warning when the food or water aboard will not last a voyage of `days`, else null. */
export function supplyWarning(days: number, foodDays: number, waterDays: number): string | null {
  const short = [...(days > foodDays ? ['food'] : []), ...(days > waterDays ? ['water'] : [])];
  return short.length === 0 ? null : `⚠ Not enough ${short.join(' or ')} for this voyage`;
}

export interface LogEntry {
  /** The latest day of the run. */
  day: number;
  event: SimEvent;
  /** How many days of the same thing this one line stands for; 1 when not said. */
  days?: number;
}

/** What makes two events the same thing going on, for those that can happen day after day. */
function runOf(event: SimEvent): string | null {
  switch (event.type) {
    case 'crewDied':
      return `crewDied:${event.cause}`;
    case 'crewLeft':
    case 'hullDamaged':
    case 'wagesUnpaid':
      return event.type;
    default:
      return null;
  }
}

/** The event that stands for both: totals are added, and a debt is what is owed now. */
function joined(before: SimEvent, event: SimEvent): SimEvent {
  if ((event.type === 'crewDied' && before.type === 'crewDied') || (event.type === 'crewLeft' && before.type === 'crewLeft')) {
    return { ...event, count: before.count + event.count };
  }
  if (event.type === 'hullDamaged' && before.type === 'hullDamaged') return { ...event, points: before.points + event.points };
  return event;
}

/**
 * Adds an event. One that happens day after day is joined to the line for it, when the time
 * that has just passed, from `since` to `day`, follows straight on from that line.
 */
export function addEvent(log: LogEntry[], day: number, event: SimEvent, since = day, keep = 12): void {
  if (event.type === 'arrived' || event.type === 'reachedPoint') return;
  const run = runOf(event);
  for (let i = log.length - 1; run !== null && i >= 0; i -= 1) {
    const entry = log[i]!;
    // Once a debt is paid off, what comes after is another run of it.
    if (entry.event.type === 'stakeGiven' && entry.event.settled > 0 && run !== 'hullDamaged') break;
    if (runOf(entry.event) !== run) continue;
    if (entry.day < since - 1) break;
    log.splice(i, 1);
    log.push({ day, event: joined(entry.event, event), days: (entry.days ?? 1) + 1 });
    return;
  }
  log.push({ day, event });
  log.splice(0, Math.max(0, log.length - keep));
}

/** Losses carry a sign as well as their colour. `days` is how long a run of them lasted. */
export function eventWords(event: SimEvent, days = 1): { text: string; loss: boolean } {
  const loss = (text: string) => ({ text: `⚠ ${text}`, loss: true });
  const over = days > 1 ? ` over ${dayWords(days)}` : '';
  switch (event.type) {
    case 'crewDied':
      return loss(`−${event.count} crew${over}, dead of ${event.cause}`);
    case 'crewLeft':
      return loss(`−${event.count} crew${over}, gone over unpaid wages`);
    case 'wagesUnpaid':
      return loss(
        days > 1
          ? `Wages went unpaid for ${dayWords(days)}; ${event.owed} silver is owed.`
          : `Wages unpaid: ${event.owed} silver owed`,
      );
    case 'hullDamaged':
      return loss(`Hull damaged${over}: −${event.points} points`);
    case 'stakeGiven':
      return { text: `A merchant advanced ${event.silver} silver`, loss: false };
    case 'arrived':
      return { text: 'Arrived in port', loss: false };
    case 'reachedPoint':
      return { text: 'Reached the point', loss: false };
  }
}
