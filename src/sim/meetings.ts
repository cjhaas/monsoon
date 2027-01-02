// Things at sea: sails (traders and pirates) and squalls. Each has a place, appears out of sight
// and is seen before it is felt. Everything drawn at random comes from `state.random`.
//
// The screens must ask only `thingsInSight`, which does not tell a sail's kind before it is known.

import type { SimEvent } from './events.ts';
import { isSea, tileAt, tileCentre, type Position } from './grid.ts';
import { nextFraction, nextInt } from './random.ts';
import { distanceKm, EARTH_RADIUS_KM, legOpen } from './routes.ts';
import { angleFactor, anchorageOf, positionAfterStep, shipPosition, strengthFactor, timeInDays } from './sailing.ts';
import { takeCargo } from './cargo.ts';
import type { GameState } from './state.ts';
import { windAt, windKnown } from './wind.ts';
import type { World } from './world.ts';

const RADIANS = Math.PI / 180;

export type ThingKind = 'trader' | 'pirates' | 'squall';

interface Common {
  id: number;
  position: Position;
  /** It has been within sight of the ship. */
  sighted: boolean;
}

export interface Trader extends Common {
  kind: 'trader';
  heading: number;
  known: boolean;
}

export interface Pirates extends Common {
  kind: 'pirates';
  /** The way they sail while not chasing, and away once they have given up. */
  heading: number;
  known: boolean;
  men: number;
  /** The step at which the chase began, or null before it. */
  chasedFrom: number | null;
  gaveUp: boolean;
}

export interface Squall extends Common {
  kind: 'squall';
  /** The step at which it blows itself out. */
  ends: number;
}

export type Thing = Trader | Pirates | Squall;

export interface MeetingsState {
  /** The id the next thing will have. */
  next: number;
  things: Thing[];
  /** No pirates appear before this day. */
  peaceUntil: number;
  /** The id of the pirates alongside, or null. While set the game waits for an answer. */
  caughtBy: number | null;
  /** Hull wear gathered inside squalls and not yet taken, in damage points times steps. */
  squallWear: number;
}

export const freshMeetings = (): MeetingsState => ({ next: 1, things: [], peaceUntil: 0, caughtBy: null, squallWear: 0 });

/** The bearing from one place to another, as the chart draws it: 0 north, clockwise. */
export function bearingTo(from: Position, to: Position): number {
  const east = (to.longitude - from.longitude) * Math.cos(((from.latitude + to.latitude) / 2) * RADIANS);
  return (Math.atan2(east, to.latitude - from.latitude) / RADIANS + 360) % 360;
}

function offsetBy(from: Position, bearing: number, km: number): Position {
  const degrees = km / (EARTH_RADIUS_KM * RADIANS);
  return {
    longitude: from.longitude + (degrees * Math.sin(bearing * RADIANS)) / Math.cos(from.latitude * RADIANS),
    latitude: from.latitude + degrees * Math.cos(bearing * RADIANS),
  };
}

const nearCity = (world: World, at: Position) =>
  world.ports.some((port) => distanceKm(anchorageOf(world, port.id), at) <= world.meetings.quietNearPortKm);

export function insideSquall(world: World, state: GameState, at: Position): boolean {
  return state.meetings.things.some(
    (thing) => thing.kind === 'squall' && distanceKm(thing.position, at) <= world.meetings.squall.radiusKm,
  );
}

/** The share of its speed a ship makes where it lies. */
export function squallFactor(world: World, state: GameState, at: Position): number {
  return insideSquall(world, state, at) ? world.meetings.squall.speedFactor : 1;
}

/** Pirates move by the captain's own rule: the same wind, the same loss off it, with their own figures. */
export function pirateSpeed(world: World, state: GameState, at: Position, bearing: number, day: number): number {
  const wind = windAt(world, state.seed, at, day);
  const { baseSpeed, windwardAbility } = world.meetings.pirates;
  const offWind = Math.abs(((bearing - wind.toward + 540) % 360) - 180);
  const type = { ...world.ships[0]!, baseSpeed, windwardAbility };
  const speed = baseSpeed * angleFactor(world.sailing, type, offWind) * strengthFactor(world.sailing, wind.strength);
  return Math.max(world.sailing.minSpeedKmPerDay, speed);
}

/** Moves a sail `km` on a bearing if the water is open that way, trying a little to either side. */
function sailTowards(world: World, at: Position, bearing: number, km: number): Position | null {
  for (const turn of [0, 30, -30, 60, -60, 90, -90]) {
    const next = offsetBy(at, (bearing + turn + 360) % 360, km);
    if (legOpen(world.grid, at, next)) return next;
  }
  return null;
}

/** Where chasing pirates come to in one step, making for a ship that then lies at `ship`. */
function chaseStep(world: World, state: GameState, thing: Pirates, ship: Position, day: number): Position {
  const bearing = bearingTo(thing.position, ship);
  const km = (pirateSpeed(world, state, thing.position, bearing, day) * squallFactor(world, state, thing.position))
    / world.config.stepsPerDay;
  const next = km >= distanceKm(thing.position, ship) ? { ...ship } : sailTowards(world, thing.position, bearing, km);
  return next !== null && legOpen(world.grid, thing.position, next) ? next : thing.position;
}

function moveThing(world: World, state: GameState, thing: Thing, events: SimEvent[]): void {
  const { meetings } = world;
  const { stepsPerDay } = world.config;
  const day = (state.step - 1) / stepsPerDay;
  if (thing.kind === 'squall') {
    // Off the chart there is no wind to drift by: it is gone.
    if (!windKnown(world, thing.position)) {
      thing.ends = state.step;
      return;
    }
    const wind = windAt(world, state.seed, thing.position, day);
    if (wind.name !== 'calm') {
      thing.position = offsetBy(thing.position, wind.toward, meetings.squall.driftKmPerDay / stepsPerDay);
    }
    return;
  }
  const slowed = squallFactor(world, state, thing.position);
  if (thing.kind === 'trader') {
    const next = offsetBy(thing.position, thing.heading, (meetings.trader.speedKmPerDay * slowed) / stepsPerDay);
    if (legOpen(world.grid, thing.position, next)) thing.position = next;
    else thing.heading = (thing.heading + 180) % 360;
    return;
  }
  const ship = shipPosition(world, state);
  const apart = distanceKm(thing.position, ship);
  const quiet = state.place.kind !== 'sea' || nearCity(world, ship);
  if (!thing.gaveUp) {
    const chased = thing.chasedFrom !== null && state.step - thing.chasedFrom > meetings.pirates.chaseDays * stepsPerDay;
    const why = quiet && thing.chasedFrom !== null ? 'port' : chased ? 'long'
      : thing.chasedFrom !== null && apart > meetings.pirates.lostAtKm ? 'far' : null;
    if (why !== null) {
      thing.gaveUp = true;
      thing.heading = bearingTo(ship, thing.position);
      // Told only of pirates known: to tell it of a sail would give away what she is.
      if (thing.known) events.push({ type: 'piratesGaveUp' });
    } else if (thing.chasedFrom === null && !quiet && apart <= world.sailing.sightKm) thing.chasedFrom = state.step;
  }
  if (!thing.gaveUp && thing.chasedFrom !== null) {
    thing.position = chaseStep(world, state, thing, ship, day);
    return;
  }
  const km = (pirateSpeed(world, state, thing.position, thing.heading, day) * slowed) / stepsPerDay;
  const next = offsetBy(thing.position, thing.heading, km);
  if (legOpen(world.grid, thing.position, next)) thing.position = next;
  else thing.heading = (thing.heading + 180) % 360;
}

/** What the pirates come to, once the ship and they have both moved. */
function meetPirates(world: World, state: GameState, thing: Pirates, events: SimEvent[]): void {
  const { meetings } = world;
  if (thing.gaveUp || state.place.kind !== 'sea' || state.meetings.caughtBy !== null) return;
  const apart = distanceKm(thing.position, shipPosition(world, state));
  if (apart <= meetings.knownAtKm && state.ship.crew >= thing.men) {
    thing.gaveUp = true;
    thing.heading = bearingTo(shipPosition(world, state), thing.position);
    events.push({ type: 'bearAway' });
    return;
  }
  if (thing.chasedFrom !== null && apart <= meetings.pirates.catchKm && !nearCity(world, shipPosition(world, state))) {
    state.meetings.caughtBy = thing.id;
    thing.known = true;
    thing.sighted = true;
    state.course = null;
    state.heading = null;
    events.push({ type: 'caught' });
  }
}

/** Moves everything for the step that has just passed, and notes what is sighted and known. */
export function meetingsStep(world: World, state: GameState, events: SimEvent[]): void {
  const held = state.meetings;
  if (state.place.kind === 'port') {
    held.things = [];
    return;
  }
  if (held.things.length === 0) return;
  for (const thing of held.things) {
    // The ship caught lies still, and so does everything round her until she answers.
    moveThing(world, state, thing, events);
  }
  const ship = shipPosition(world, state);
  for (const thing of held.things) {
    const apart = distanceKm(thing.position, ship);
    if (!thing.sighted && apart <= world.sailing.sightKm) {
      thing.sighted = true;
      events.push({ type: 'sighted', what: thing.kind === 'squall' ? 'squall' : 'sail', bearing: bearingTo(ship, thing.position) });
    }
    if (thing.kind !== 'squall' && !thing.known && apart <= world.meetings.knownAtKm) {
      thing.known = true;
      events.push({ type: thing.kind === 'trader' ? 'traderKnown' : 'piratesKnown' });
    }
    if (thing.kind === 'pirates') meetPirates(world, state, thing, events);
  }
  held.things = held.things.filter((thing) => {
    const apart = distanceKm(thing.position, ship);
    if (apart > world.meetings.forgetKm) return false;
    if (thing.kind === 'squall') return state.step < thing.ends;
    // Pirates that have given up sail away, and are gone once out of sight.
    return !(thing.kind === 'pirates' && thing.gaveUp && apart > world.sailing.sightKm);
  });
}

/** Whether any land lies within `km` of this place. */
export function nearLand(world: World, at: Position, km: number): boolean {
  const { grid } = world;
  const reach = km / (EARTH_RADIUS_KM * RADIANS);
  const wide = reach / Math.cos(at.latitude * RADIANS);
  const low = tileAt(grid, at.longitude - wide, at.latitude + reach);
  const high = tileAt(grid, at.longitude + wide, at.latitude - reach);
  for (let row = Math.max(0, low.row); row <= Math.min(grid.rows - 1, high.row); row += 1) {
    for (let column = Math.max(0, low.column); column <= Math.min(grid.columns - 1, high.column); column += 1) {
      if (!isSea(grid, column, row) && distanceKm(at, tileCentre(grid, column, row)) <= km) return true;
    }
  }
  return false;
}

/** A place to appear: on sea, as far off as the data says, away from the cities. */
function placeFor(world: World, state: GameState): Position | null {
  const { meetings, grid } = world;
  const ship = shipPosition(world, state);
  for (let i = 0; i < meetings.placeTries; i += 1) {
    const bearing = nextFraction(state.random) * 360;
    const km = meetings.appearNearKm + nextFraction(state.random) * (meetings.appearFarKm - meetings.appearNearKm);
    const at = offsetBy(ship, bearing, km);
    const apart = distanceKm(ship, at);
    const { column, row } = tileAt(grid, at.longitude, at.latitude);
    if (!isSea(grid, column, row) || apart < meetings.appearNearKm || apart > meetings.appearFarKm) continue;
    if (nearCity(world, at)) continue;
    return at;
  }
  return null;
}

/** At a day's end at sea, what new may appear. `day` is the day now beginning. */
export function appear(world: World, state: GameState, day: number): void {
  if (state.place.kind !== 'sea') return;
  const { meetings } = world;
  const held = state.meetings;
  for (const kind of ['pirates', 'trader', 'squall'] as const) {
    if (held.things.length >= meetings.mostAtOnce) return;
    if (kind === 'pirates' && (day < meetings.noPiratesBeforeDay || day < held.peaceUntil)) continue;
    const { coastChance, openChance } = meetings[kind];
    const most = Math.max(coastChance, openChance);
    if (most === 0) continue;
    const roll = nextFraction(state.random);
    if (roll >= most) continue;
    const position = placeFor(world, state);
    if (position === null) continue;
    if (coastChance !== openChance && roll >= (nearLand(world, position, meetings.coastKm) ? coastChance : openChance)) continue;
    const id = held.next;
    held.next += 1;
    const common = { id, position, sighted: false };
    if (kind === 'squall') {
      const lasts = nextInt(state.random, ...meetings.squall.days);
      held.things.push({ ...common, kind, ends: state.step + lasts * world.config.stepsPerDay });
      continue;
    }
    const heading = nextInt(state.random, 0, 359);
    if (kind === 'trader') held.things.push({ ...common, kind, heading, known: false });
    else {
      const men = nextInt(state.random, ...meetings.pirates.men);
      held.things.push({ ...common, kind, heading, known: false, men, chasedFrom: null, gaveUp: false });
    }
  }
}

/** The hull wear of the part of the day just ended that was spent inside squalls. */
export function squallDayEnd(world: World, state: GameState, events: SimEvent[]): void {
  const { stepsPerDay } = world.config;
  const due = Math.floor(state.meetings.squallWear / stepsPerDay);
  if (due === 0) return;
  state.meetings.squallWear -= due * stepsPerDay;
  const points = Math.min(state.ship.hull, due);
  state.ship.hull -= points;
  if (points > 0) events.push({ type: 'hullDamaged', cause: 'squall', points });
}

/** The pirates known for what they are that now give chase, by their ids. */
export function chasers(state: GameState): number[] {
  return state.meetings.things.flatMap((thing) => (thing.kind === 'pirates' && thing.known && !thing.gaveUp
    && thing.chasedFrom !== null && state.meetings.caughtBy !== thing.id ? [thing.id] : []));
}

/** Whether known pirates are giving chase to the ship: the only time the days pass slowly. */
export function onWatch(state: GameState): boolean {
  return state.place.kind !== 'port' && chasers(state).length > 0;
}

export type Trend = 'gaining' | 'falling' | 'holding';

/** A thing as the captain sees it: a sail not yet known is only a sail. */
export interface Seen {
  id: number;
  look: 'sail' | 'trader' | 'pirates' | 'squall';
  position: Position;
  /** For pirates giving chase: how far off, and whether they gain. */
  chase?: { km: number; trend: Trend };
}

/** Whether the distance is closing: as it would be after the next step of the ship and of the pirates. */
function trendOf(world: World, state: GameState, thing: Pirates): Trend {
  const ship = shipPosition(world, state);
  const next = positionAfterStep(world, state);
  const theirs = chaseStep(world, state, thing, next, timeInDays(world, state));
  const closing = (distanceKm(thing.position, ship) - distanceKm(theirs, next)) * world.config.stepsPerDay;
  const { holdingKmPerDay } = world.meetings;
  return closing > holdingKmPerDay ? 'gaining' : closing < -holdingKmPerDay ? 'falling' : 'holding';
}

/** What is within sight now: all that a screen may know of it. */
export function thingsInSight(world: World, state: GameState): Seen[] {
  if (state.place.kind === 'port') return [];
  const ship = shipPosition(world, state);
  return state.meetings.things.flatMap((thing): Seen[] => {
    const apart = distanceKm(thing.position, ship);
    if (apart > world.sailing.sightKm && state.meetings.caughtBy !== thing.id) return [];
    const position = { ...thing.position };
    if (thing.kind === 'squall') return [{ id: thing.id, look: 'squall', position }];
    const look = thing.known ? thing.kind : 'sail';
    // Alongside, the chase is over.
    const chasing = thing.kind === 'pirates' && thing.known && !thing.gaveUp && thing.chasedFrom !== null
      && state.meetings.caughtBy !== thing.id;
    return [{
      id: thing.id, look, position,
      ...(chasing ? { chase: { km: apart, trend: trendOf(world, state, thing as Pirates) } } : {}),
    }];
  });
}

// --- Caught ---

export interface CaughtQuote {
  /** The silver asked. */
  silver: number;
  /** By good id, the units asked; none when there is no cargo. */
  cargo: Record<string, number>;
  canPay: boolean;
  canGive: boolean;
  /** Neither can be done: they take what silver there is. */
  neither: boolean;
  days: number;
}

const roundUp = (value: number) => Math.ceil(Math.round(value * 1e9) / 1e9);

/** What is asked of a ship caught, or null when none is. */
export function caughtQuote(world: World, state: GameState): CaughtQuote | null {
  const by = state.meetings.things.find((thing) => thing.id === state.meetings.caughtBy);
  if (by === undefined || by.kind !== 'pirates') return null;
  const { caught } = world.meetings;
  const factor = 1 - (caught.crewRelief * state.ship.crew) / by.men;
  // Never more than `mostSilver`, before the crew takes their share off it.
  const sum = Math.min(caught.mostSilver, Math.max(caught.leastSilver, caught.silverShare * state.silver));
  const silver = roundUp(sum * factor);
  const cargo: Record<string, number> = {};
  for (const good of world.goods) {
    const units = state.cargo[good.id] ?? 0;
    const asked = Math.min(units, roundUp(caught.cargoShare * units * factor));
    if (asked > 0) cargo[good.id] = asked;
  }
  const canGive = Object.keys(cargo).length > 0;
  const canPay = state.silver >= silver;
  return { silver, cargo, canPay, canGive, neither: !canPay && !canGive, days: caught.daysLost };
}

export function payRefusal(world: World, state: GameState): string | null {
  const quote = caughtQuote(world, state);
  if (quote === null) return 'No pirates are alongside.';
  if (!quote.canPay && !quote.neither) return 'There is not enough silver to pay them.';
  return null;
}

export function giveRefusal(world: World, state: GameState): string | null {
  const quote = caughtQuote(world, state);
  if (quote === null) return 'No pirates are alongside.';
  if (!quote.canGive) return 'There is no cargo aboard to give up.';
  return null;
}

/** Takes what the answer gives and sends the pirates off. Call only when the refusal is null. */
export function settleCaught(world: World, state: GameState, answer: 'pay' | 'give', events: SimEvent[]): void {
  const quote = caughtQuote(world, state)!;
  let silver = 0;
  const cargo: Record<string, number> = {};
  if (answer === 'pay') {
    silver = Math.min(state.silver, quote.silver);
    state.silver -= silver;
  } else {
    for (const [good, units] of Object.entries(quote.cargo)) {
      takeCargo(world, state, good, units, {});
      cargo[good] = units;
    }
  }
  const held = state.meetings;
  held.caughtBy = null;
  // No pirates stay, and none appear for a while, counted from the day the ship is free again.
  held.things = held.things.filter((thing) => thing.kind !== 'pirates');
  const free = Math.floor(state.step / world.config.stepsPerDay) + quote.days;
  held.peaceUntil = free + world.meetings.peaceAfterCaughtDays;
  events.push({ type: 'taken', silver, cargo, days: quote.days });
}
