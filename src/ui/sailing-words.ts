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
  // Arriving is seen, and an audience is not news: what it gives has lines of its own.
  if (event.type === 'arrived' || event.type === 'reachedPoint' || event.type === 'audience') return;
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

/** What a port and a good are called, for the lines that name them. */
export interface Names {
  port(id: string): string;
  good(id: string): string;
}

/** Their ids made readable, for want of the data. */
const PLAIN: Names = { port: capital, good: (id) => id.replaceAll('-', ' ') };

/** Losses carry a sign as well as their colour. `days` is how long a run of them lasted. */
export function eventWords(event: SimEvent, days = 1, names: Names = PLAIN): { text: string; loss: boolean } {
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
    case 'retired':
      return { text: 'You have retired from the sea', loss: false };
    case 'stakeGiven':
      return { text: `A merchant advanced ${event.silver} silver`, loss: false };
    case 'bandGained':
      return { text: `Your standing with ${event.shownAs} has risen to ${event.bandName}`, loss: false };
    case 'bandLost':
      return loss(`Your standing with ${event.shownAs} has fallen below ${event.bandName}`);
    case 'audience':
      if (event.debt !== undefined) return loss(`${capital(event.shownAs)} will hear only payment of the ${event.debt} silver you owe`);
      return {
        text: event.offer === null ? `${capital(event.shownAs)} has nothing to ask of you` : `${capital(event.shownAs)} has a favour to ask`,
        loss: false,
      };
    case 'titleGiven':
      return { text: `${capital(event.shownAs)} has given you a title: ${event.title}`, loss: false };
    case 'propertyBought':
      return { text: `You have bought ${event.name} from ${event.shownAs}: \u2212${event.price.toLocaleString('en-GB')} silver`, loss: false };
    case 'yieldPaid':
      return {
        text: `Your property has yielded +${event.silver.toLocaleString('en-GB')} silver (${event.properties} ${event.properties === 1 ? 'holding' : 'holdings'})`,
        loss: false,
      };
    case 'favourAccepted':
      return { text: `You have taken on a favour for ${event.shownAs}`, loss: false };
    case 'favourDeclined':
      return { text: `You have declined the favour asked by ${event.shownAs}`, loss: false };
    case 'favourDone':
      return {
        text: `The favour for ${event.shownAs} is done: ${event.paid === undefined ? `+${event.payment} silver` : `−${event.paid} silver paid for the goods`}`,
        loss: false,
      };
    case 'goodsAboard':
      return {
        text: `${event.units} units of ${names.good(event.good)} from ${event.shownAs} are aboard: ${event.sum} silver is to be brought back`,
        loss: false,
      };
    case 'debtBegun':
      return loss(`You owe ${event.shownAs} ${event.silver} silver`);
    case 'debtPaid':
      return { text: `Your debt to ${event.shownAs} is paid: −${event.silver} silver`, loss: false };
    case 'envoyAboard':
      return { text: `The envoy of ${event.shownAs} has come aboard, bound for ${names.port(event.port)}`, loss: false };
    case 'envoyAshore':
      return { text: `The envoy of ${event.shownAs} has gone ashore at ${names.port(event.port)}: the reply is aboard`, loss: false };
    case 'replyDelivered':
      return { text: `The reply is delivered to ${event.shownAs}: +${event.payment} silver`, loss: false };
    case 'envoyFailed':
      return loss(
        `The errand of the envoy of ${event.shownAs} has failed: its last day has passed${event.partyAboard ? ', and the envoy\u2019s party leaves the ship' : ''} (standing \u2212${event.standing})`,
      );
    case 'stayAwayKept':
      return { text: `You have stayed away from ${names.port(event.port)} as ${event.shownAs} asked: the favour is done`, loss: false };
    case 'stayAwayBroken':
      return loss(`You have traded at ${names.port(event.port)}, which ${event.shownAs} asked you not to do: the favour has failed (standing \u2212${event.standing})`);
    case 'favourFailed':
      return loss(`The favour for ${event.shownAs} has failed: its last day has passed (standing \u2212${event.standing})`);
    case 'arrived':
      return { text: 'Arrived in port', loss: false };
    case 'reachedPoint':
      return { text: 'Reached the point', loss: false };
  }
}
