// What the sailing panel says.

import { fromDayNumber, MONTH_NAMES, shownVoyageDays, type AtWorst, type Peril, type SimEvent, type Wind, type World } from '../sim/index.ts';
import { betweenWords } from './audience-words.ts';
import { dateWords, silverWords } from './words.ts';
import { sightedWords } from './settlement-words.ts';

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

export function compassWords(bearing: number): string {
  return POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]!;
}

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const HEADINGS = [
  'north', 'north-north-east', 'north-east', 'east-north-east', 'east', 'east-south-east', 'south-east', 'south-south-east',
  'south', 'south-south-west', 'south-west', 'west-south-west', 'west', 'west-north-west', 'north-west', 'north-north-west',
] as const;

/** The nearest of the sixteen points of the compass to a heading held. */
export function headingWords(degrees: number): string {
  return HEADINGS[Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16]!;
}

export const steerWords = (degrees: number) => `Steer ${headingWords(degrees)}`;
export const makeForWords = (port: string) => `Make for ${port}`;

/** The words on the sailing view's buttons and rail, and those it shares with the planning chart. */
export const seaWords = {
  chart: 'Chart',
  chartEnds: 'Here the chart ends',
  ledger: 'Ledger',
  windCalendar: 'Wind calendar',
  favours: 'Favors',
  save: 'Save',
  load: 'Load',
  help: 'Help',
  backToPort: 'Back to port',
  backToShip: 'Back to the ship',
  sail: 'Sail this course',
  cancel: 'Cancel',
  courseProposed: 'Course proposed',
  heaveTo: 'Heave to',
  pause: 'Pause',
  paused: 'Paused',
  heading: 'Heading',
  wind: 'Wind',
  speed: 'Speed',
  noSpeed: '\u2014',
  stores: 'Food and water',
  hull: 'Hull',
  aPointAtSea: 'a point at sea',
} as const;

export const speedSettingWords = (setting: number) => `${setting}\u00d7`;
export const kmADayWords = (km: number) => `${Math.round(km)} km a day`;
/** `lost` is the share of speed the want of crew costs; where it costs nothing, none is named. */
export function shortOfCrewAtSeaWords(crew: number, needed: number, lost: number): string {
  const percent = Math.round(100 * lost);
  return `Short of crew: ${crew} of ${needed}${percent === 0 ? '' : `, ${percent}% slower`}`;
}
export const hullShareWords = (percent: number) => `${percent}%`;
/** A figure or a line marked as a warning. */
export const warningWords = (text: string) => `\u26a0 ${text}`;
export const proposedToWords = (name: string) => `To ${name}`;
/** How far the course proposed runs and how long it takes; `after` is what may make it longer. */
export const proposedDistanceWords = (km: number, days: number, after: string) =>
  `${Math.round(km).toLocaleString('en-GB')} km, about ${dayWords(shownVoyageDays(days))} by the usual winds${after}`;

/** The heading on the rail: the port made for, or the point of the compass, or neither. */
export function railHeadingWords(degrees: number | null, port: string | null): string {
  if (port !== null) return `For ${port}`;
  return degrees === null ? 'Hove to' : capital(headingWords(degrees));
}

/** What the small compass says of itself. */
export function compassLabel(heading: number | null, wind: Pick<Wind, 'name' | 'toward'>): string {
  const held = heading === null ? 'Hove to' : `Heading ${headingWords(heading)}`;
  return `Compass. ${held}. ${windWords(wind)}.`;
}

/** Under the compass's wind, while there is a red arc. */
export const slowArcWords = 'Slow inside the red arc';

export const daysOutWords = (day: number, port: string) => `Day ${day} out of ${port}`;
export const inPortWords = (port: string) => `In port at ${port}`;
export const reachedPointWords = 'The ship has reached the point. The clock is paused.';

/** "Strong wind toward the north-east", from the wind data's own name for its strength. */
export function windWords(wind: Pick<Wind, 'name' | 'toward'>): string {
  if (wind.name === 'calm') return 'Calm';
  const subject = wind.name === 'gale' ? 'Gale' : `${capital(wind.name)} wind`;
  return `${subject} toward the ${compassWords(wind.toward)}`;
}

export const dayWords = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;

/**
 * How long the food and water aboard will last, as port and sea give it: the lesser in whole days,
 * or "under 1 day" while there is anything aboard and it comes to no whole day.
 */
export const storesDaysWords = (days: number, food: number, water: number) =>
  (days === 0 && food + water > 0 ? 'under 1 day' : dayWords(days));

/** A warning when the food or water aboard will not last a voyage of `days`, else null. */
export function supplyWarning(days: number, foodDays: number, waterDays: number): string | null {
  const short = shortOf(days, foodDays, waterDays);
  return short === null ? null : `⚠ Not enough ${short} for this voyage`;
}

/** "food", "water" or "food or water", whichever will not last `days`; else null. */
function shortOf(days: number, foodDays: number, waterDays: number): string | null {
  const short = [...(days > foodDays ? ['food'] : []), ...(days > waterDays ? ['water'] : [])];
  return short.length === 0 ? null : short.join(' or ');
}

const lowerFirst = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
/** "the closed west coast of India", from the zone's name in the wind data. */
const closedCoast = (name: string | undefined) => `the closed ${lowerFirst(name ?? 'coast')}`;

/** "June", "June and July": the months the days from `first` to `last` fall in. */
function monthsWords(world: World, first: number, last: number): string {
  const months: string[] = [];
  for (let day = first; day <= last; day += 1) {
    const name = MONTH_NAMES[fromDayNumber(day, world.config.startDate).month - 1]!;
    if (!months.includes(name)) months.push(name);
  }
  return months.length < 3 ? months.join(' and ') : `${months.slice(0, -1).join(', ')} and ${months.at(-1)}`;
}

/**
 * The warnings on a proposed course of what may wear the hull on the way; the last says so if
 * all the hull has left, `hull`, would go. A closed coast is named once: its days with a gale
 * and without are told in one line.
 */
export function perilWarnings(world: World, perils: readonly Peril[], hull: number): string[] {
  const lost = (points: number) => `expect about ${points} hull ${points === 1 ? 'point' : 'points'} lost.`;
  const lines: string[] = [];
  for (const peril of perils) {
    const when = () => monthsWords(world, peril.first, peril.last);
    if (peril.cause === 'gale') {
      lines.push(`⚠ Gales on the way in ${when()}: ${lost(peril.points)}`);
      continue;
    }
    const same = perils.filter((each) => each.cause !== 'gale' && each.coast === peril.coast);
    if (same[0] !== peril) continue;
    const sum = (of: 'days' | 'points') => same.reduce((all, each) => all + each[of], 0);
    const gales = same.find((each) => each.cause === 'both');
    if (gales !== undefined && same.length === 1) {
      lines.push(`⚠ Gales on ${closedCoast(peril.coast)} in ${when()}: ${lost(peril.points)}`);
    } else {
      const also = gales === undefined ? '' : `, with gales in ${monthsWords(world, gales.first, gales.last)}`;
      lines.push(`⚠ The course runs ${dayWords(sum('days'))} along ${closedCoast(peril.coast)}${also}: ${lost(sum('points'))}`);
    }
  }
  const total = perils.reduce((sum, peril) => sum + peril.points, 0);
  if (lines.length > 0 && total >= hull) lines.push(`${lines.pop()} That would leave the hull at nothing.`);
  return lines;
}

const pointWords = (points: number) => `${points} ${points === 1 ? 'point' : 'points'}`;

/** Said on the chart and in port while the hull is worn; each adds the warning sign. */
export const wornHullWords = 'A worn hull sails slower; a shipyard mends it.';

const TURNS = { 'spring-turn': 'spring turn', 'autumn-turn': 'autumn turn' } as const;

/** Whether the longer figure is far enough over the usual one to be told. */
function told(world: World, usual: number, worst: AtWorst): worst is AtWorst & { turn: NonNullable<AtWorst['turn']> } {
  return worst.turn !== null && shownVoyageDays(worst.days) - shownVoyageDays(usual) >= world.harbour.estimateWarnDays;
}

/**
 * The warning about the stores on the chart. By the usual figure where they fall short of it;
 * where they cover it but not the longer figure shown, said so; else null.
 */
export function chartSupplyWarning(world: World, usual: number, worst: AtWorst, food: number, water: number): string | null {
  const plain = supplyWarning(usual, food, water);
  if (plain !== null || !told(world, usual, worst)) return plain;
  const short = shortOf(worst.days, food, water);
  if (short === null) return null;
  const longer = Number.isFinite(worst.days) ? `for ${dayWords(shownVoyageDays(worst.days))}` : 'if it takes far longer';
  return `⚠ Stores enough for the usual ${dayWords(shownVoyageDays(usual))}, but not enough ${short} ${longer}`;
}

/** What follows "about N days by the usual winds" on the chart: nothing, unless a turn of the wind may make it far longer. */
export function chartWorstWords(world: World, usual: number, worst: AtWorst): string {
  if (!told(world, usual, worst)) return '';
  const { id, end, earliest, latest } = worst.turn;
  const far = !Number.isFinite(worst.days);
  const days = far ? 'far longer' : `as many as ${dayWords(shownVoyageDays(worst.days))}`;
  // With one day forecast there is no early or late to speak of.
  return earliest === latest
    ? `. The ${TURNS[id]} is expected on ${dateWords(world, latest)}; the voyage may take ${days}.`
    : `. The ${TURNS[id]} is expected between ${betweenWords(world, { earliest, latest })}; if it comes ${end}, ${days}.`;
}

/** The market's line on the voyage for which a course is set. */
export function marketVoyageWords(world: World, to: string, usual: number, worst: AtWorst): string {
  const line = `The voyage to ${to}: about ${dayWords(shownVoyageDays(usual))} by the usual winds`;
  if (!told(world, usual, worst)) return `${line}.`;
  const { id, end, earliest, latest } = worst.turn;
  const days = Number.isFinite(worst.days) ? `as many as ${shownVoyageDays(worst.days).toLocaleString('en-GB')}` : 'far longer';
  const when = earliest === latest ? `on ${dateWords(world, latest)}` : end;
  return `${line}, ${days} if the ${TURNS[id]} comes ${when}.`;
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
    case 'wagesUnpaid':
      return event.type;
    // Damage of another cause, or on another coast, is another line.
    case 'hullDamaged':
      return `hullDamaged:${event.cause}:${event.coast ?? ''}`;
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
  if (event.type === 'arrived' || event.type === 'calledAt' || event.type === 'reachedPoint' || event.type === 'audience') return;
  const run = runOf(event);
  for (let i = log.length - 1; run !== null && i >= 0; i -= 1) {
    const entry = log[i]!;
    // Once a debt is paid off, what comes after is another run of it.
    if (entry.event.type === 'stakeGiven' && entry.event.settled > 0 && event.type !== 'hullDamaged') break;
    if (runOf(entry.event) !== run) {
      // A change of cause ends the run of damage before it.
      if (event.type === 'hullDamaged' && entry.event.type === 'hullDamaged') break;
      continue;
    }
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
  settlement(id: string): string;
}

/** Their ids made readable, for want of the data. */
const PLAIN: Names = { port: capital, good: (id) => id.replaceAll('-', ' '), settlement: capital };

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
          ? `Wages went unpaid for ${dayWords(days)}; ${silverWords(event.owed)} is owed.`
          : `Wages unpaid: ${silverWords(event.owed)} owed`,
      );
    case 'hullDamaged': {
      const gale = event.cause === 'closed' ? '' : event.cause === 'squall' ? ' by a squall' : ' by a gale';
      const coast = event.cause === 'gale' || event.cause === 'squall' ? '' : ` on ${closedCoast(event.coast)}`;
      return loss(`Hull damaged${gale}${coast}${over}: −${pointWords(event.points)}`);
    }
    case 'retired':
      return { text: 'You have retired from the sea', loss: false };
    case 'stakeGiven':
      return { text: `A merchant advanced ${silverWords(event.silver)}`, loss: false };
    case 'bandGained':
      return { text: `Your standing with ${event.shownAs} has risen to ${event.bandName}`, loss: false };
    case 'bandLost':
      return loss(`Your standing with ${event.shownAs} has fallen below ${event.bandName}`);
    case 'audience':
      if (event.debt !== undefined) return loss(`${capital(event.shownAs)} will hear only payment of the ${silverWords(event.debt)} you owe`);
      return {
        text: event.offer === null ? `${capital(event.shownAs)} has nothing to ask of you` : `${capital(event.shownAs)} has a favor to ask`,
        loss: false,
      };
    case 'titleGiven':
      return { text: `${capital(event.shownAs)} has given you a title: ${event.title}`, loss: false };
    case 'propertyBought':
      return { text: `You have bought ${event.name} from ${event.shownAs}: \u2212${silverWords(event.price)}`, loss: false };
    case 'yieldPaid':
      return {
        text: `Your property has yielded +${silverWords(event.silver)} (${event.properties} ${event.properties === 1 ? 'holding' : 'holdings'})`,
        loss: false,
      };
    case 'favourAccepted':
      return { text: `You have taken on a favor for ${event.shownAs}`, loss: false };
    case 'favourWithdrawn':
      return { text: `The favor for ${event.shownAs} no longer stands and is withdrawn.`, loss: false };
    case 'favourDeclined':
      return { text: `You have declined the favor asked by ${event.shownAs}`, loss: false };
    case 'favourDone':
      return {
        text: `The favor for ${event.shownAs} is done: ${event.paid === undefined ? `+${silverWords(event.payment)}` : `−${silverWords(event.paid)} paid for the goods`}`,
        loss: false,
      };
    case 'goodsAboard':
      return {
        text: `${event.units} units of ${names.good(event.good)} from ${event.shownAs} are aboard: ${silverWords(event.sum)} is to be brought back`,
        loss: false,
      };
    case 'debtBegun':
      return loss(`You owe ${event.shownAs} ${silverWords(event.silver)}`);
    case 'debtPaid':
      return { text: `Your debt to ${event.shownAs} is paid: −${silverWords(event.silver)}`, loss: false };
    case 'envoyAboard':
      return { text: `The envoy of ${event.shownAs} has come aboard, bound for ${names.port(event.port)}`, loss: false };
    case 'envoyAshore':
      return { text: `The envoy of ${event.shownAs} has gone ashore at ${names.port(event.port)}: the reply is aboard`, loss: false };
    case 'replyDelivered':
      return { text: `The reply is delivered to ${event.shownAs}: +${silverWords(event.payment)}`, loss: false };
    case 'envoyFailed':
      return loss(
        `The errand of the envoy of ${event.shownAs} has failed: its last day has passed${event.partyAboard ? ', and the envoy\u2019s party leaves the ship' : ''} (standing \u2212${event.standing})`,
      );
    case 'stayAwayKept':
      return { text: `You have stayed away from ${names.port(event.port)} as ${event.shownAs} asked: the favor is done`, loss: false };
    case 'stayAwayBroken':
      return loss(`You have traded at ${names.port(event.port)}, which ${event.shownAs} asked you not to do: the favor has failed (standing \u2212${event.standing})`);
    case 'favourFailed':
      return loss(`The favor for ${event.shownAs} has failed: its last day has passed (standing \u2212${event.standing})`);
    case 'arrived':
      return { text: 'Arrived in port', loss: false };
    case 'reachedPoint':
      return { text: 'Reached the point', loss: false };
    case 'calledAt':
      return { text: `Came to ${names.settlement(event.settlement)}`, loss: false };
    case 'settlementSighted':
      return { text: sightedWords, loss: false };
    case 'hoveTo': {
      if (event.why === 'reef') {
        return event.points === 0
          ? { text: 'Hove to: a reef lies that way.', loss: false }
          : loss(`Hove to: struck a reef, \u2212${pointWords(event.points)} of hull.`);
      }
      const why = { land: 'land ahead', edge: 'the edge of the chart', closed: `the ${event.zone} is closed` }[event.why];
      return { text: `Hove to: ${why}.`, loss: false };
    }
    case 'sighted':
      return { text: `${{ sail: 'A sail', squall: 'A squall', reef: 'A reef' }[event.what]} to the ${compassWords(event.bearing)}`, loss: false };
    case 'traderKnown':
      return { text: 'The sail is a trader', loss: false };
    case 'piratesKnown':
      return loss('The sail is pirates');
    case 'bearAway':
      return { text: 'They count your hands and bear away.', loss: false };
    case 'piratesGaveUp':
      return { text: 'The pirates give up the chase', loss: false };
    case 'inSquall':
      return loss('Into a squall');
    case 'caught':
      return loss('Pirates alongside');
    case 'taken': {
      const goods = Object.entries(event.cargo).map(([good, units]) => `${units} ${names.good(good)}`).join(', ');
      const took = goods !== '' ? goods : event.silver > 0 ? silverWords(event.silver) : 'nothing';
      return loss(`Pirates took ${took}: ${dayWords(event.days)} lost`);
    }
  }
}
