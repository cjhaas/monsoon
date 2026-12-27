// Courses, ship speed, movement along a route, and what a day at sea does to the hull.

import { DAYS_PER_YEAR, fromDayNumber } from './calendar.ts';
import type { HullCause, SimEvent } from './events.ts';
import { tileAt, tileCentre, type Position } from './grid.ts';
import { windForecast, type ForecastEntry } from './harbour.ts';
import { findRoute, insidePolygon, legLengths, pointAlong, portRoute, type Route } from './routes.ts';
import { canReach } from './reach.ts';
import type { SailingData } from './sailing-schema.ts';
import type { Ship } from './schemas.ts';
import { shipType } from './upkeep.ts';
import type { GameState, Place, ShipState } from './state.ts';
import { isClosed, usualDay, windAt, withTurns, type Turns, type Wind } from './wind.ts';
import type { World } from './world.ts';

const RADIANS = Math.PI / 180;

/** Days since the start, including the part of today already gone. */
export function timeInDays(world: World, state: GameState): number {
  return state.step / world.config.stepsPerDay;
}

export function anchorageOf(world: World, portId: string): Position {
  const tile = world.grid.anchorages[portId];
  if (tile === undefined) throw new RangeError(`Unknown port "${portId}"`);
  return tileCentre(world.grid, tile.column, tile.row);
}

export function shipPosition(world: World, state: GameState): Position {
  return state.place.kind === 'sea' ? state.place.position : anchorageOf(world, state.place.port);
}

// Zones close whole tiles, chosen by their centres: the same rule routes use.
function inZone(world: World, polygon: readonly (readonly [number, number])[], position: Position): boolean {
  const { column, row } = tileAt(world.grid, position.longitude, position.latitude);
  const corners = polygon.map(([longitude, latitude]) => ({ longitude, latitude }));
  return insidePolygon(corners, tileCentre(world.grid, column, row));
}

/** The closed zones holding this position on this day. */
export function closedZonesAt(world: World, seed: number, position: Position, day: number) {
  return world.wind.closedZones.filter(
    (zone) => isClosed(world, seed, zone.id, day) && inZone(world, zone.polygon, position),
  );
}

/** What a day at sea here does to a hull, or null if nothing: the one rule, for the day and for the warning. */
export function dayWear(
  world: World, seed: number, position: Position, day: number,
): { points: number; cause: HullCause; coast?: string } | null {
  const { sailing } = world;
  const gale = windAt(world, seed, position, day).name === sailing.galeStrengthName ? sailing.galeDamagePerDay : 0;
  const [zone] = closedZonesAt(world, seed, position, day);
  const closed = zone === undefined ? 0 : sailing.closedZoneDamagePerDay;
  if (gale + closed === 0) return null;
  if (closed === 0) return { points: gale, cause: 'gale' };
  return { points: gale + closed, cause: gale === 0 ? 'closed' : 'both', coast: zone!.name };
}

/** Whether the hull is worn enough for the screens to warn of it. */
export function hullWorn(world: World, ship: ShipState): boolean {
  return ship.hull < shipType(world, ship).sturdiness * world.sailing.hullWarnBelow;
}

export function strengthFactor(sailing: SailingData, strength: number): number {
  const points = sailing.strengthFactors;
  let [lowStrength, low] = points[0] as [number, number];
  for (const [nextStrength, next] of points) {
    if (strength <= nextStrength) {
      const span = nextStrength - lowStrength;
      return span === 0 ? next : low + ((next - low) * (strength - lowStrength)) / span;
    }
    [lowStrength, low] = [nextStrength, next];
  }
  return low;
}

/** `offWind` is the angle, 0 to 180, between the heading and where the wind blows to. */
export function angleFactor(sailing: SailingData, type: Ship, offWind: number): number {
  const across = sailing.acrossFactor;
  if (offWind <= 90) return 1 + ((across - 1) * offWind) / 90;
  return across + ((type.windwardAbility - across) * (offWind - 90)) / 90;
}

export function speedKmPerDay(
  world: World,
  ship: ShipState,
  heading: number,
  wind: Pick<Wind, 'toward' | 'strength'>,
): number {
  const { sailing } = world;
  const type = shipType(world, ship);
  const offWind = Math.abs(((heading - wind.toward + 540) % 360) - 180);
  const lerp = (slowest: number, share: number) => slowest + (1 - slowest) * Math.min(1, share);
  const speed =
    type.baseSpeed *
    angleFactor(sailing, type, offWind) *
    strengthFactor(sailing, wind.strength) *
    lerp(sailing.hullSlowestFactor, ship.hull / type.sturdiness) *
    lerp(sailing.crewSlowestFactor, ship.crew / type.crewNeeded);
  return Math.max(sailing.minSpeedKmPerDay, speed);
}

/** The compass bearing of the leg of a route on which a distance along it falls. */
export function headingAlong(points: readonly Position[], km: number): number {
  let remaining = km;
  let leg = 1;
  const lengths = legLengths(points);
  for (; leg < points.length - 1; leg += 1) {
    const length = lengths[leg - 1] as number;
    if (remaining < length) break;
    remaining -= length;
  }
  const a = points[leg - 1] as Position;
  const b = points[leg] as Position;
  const east = (b.longitude - a.longitude) * Math.cos(((a.latitude + b.latitude) / 2) * RADIANS);
  return (Math.atan2(east, b.latitude - a.latitude) / RADIANS + 360) % 360;
}

/** How far the ship goes in one step from `sailedKm` along these points, at this time. */
function stepKm(
  world: World, seed: number, ship: ShipState, points: Position[], sailedKm: number, day: number,
): number {
  const wind = windAt(world, seed, pointAlong({ points }, sailedKm), day);
  const speed = speedKmPerDay(world, ship, headingAlong(points, sailedKm), wind);
  return speed / world.config.stepsPerDay;
}

export type RouteTo = { ok: true; route: Route } | { ok: false; reason: string };

const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
const same = (a: Position, b: Position) => a.longitude === b.longitude && a.latitude === b.latitude;

// Port-to-port routes round closed coasts, kept like the open ones in routes.ts: by world,
// then by the two ports and the zones closed. A closed season asks for them again and again.
const closedRoutes = new WeakMap<World, Map<string, ReturnType<typeof findRoute>>>();

/**
 * The way from a port or a point to another with these coasts closed: round them, never into
 * them. The one reckoning of a course's way: the chart's, and the favours list's.
 */
export function wayRound(
  world: World, from: string | Position, to: string | Position, closedZoneIds: readonly string[],
): ReturnType<typeof findRoute> {
  const ports = typeof from === 'string' && typeof to === 'string';
  if (ports && closedZoneIds.length === 0) return portRoute(world, from, to);
  const zones = world.wind.closedZones.filter((zone) => closedZoneIds.includes(zone.id));
  const blocked = zones.map((zone) => zone.polygon.map(([longitude, latitude]) => ({ longitude, latitude })));
  const at = (end: string | Position) => (typeof end === 'string' ? anchorageOf(world, end) : end);
  if (!ports) return findRoute(world.grid, at(from), at(to), { blocked });
  let cache = closedRoutes.get(world);
  if (cache === undefined) closedRoutes.set(world, (cache = new Map()));
  const key = [from, to, ...zones.map((zone) => zone.id)].join(' ');
  let result = cache.get(key);
  if (result === undefined) cache.set(key, (result = findRoute(world.grid, at(from), at(to), { blocked })));
  return result;
}

/** The route `setCourse` would take to a destination, or why it would be refused. */
export function routeTo(world: World, state: GameState, destination: Place): RouteTo {
  const day = Math.floor(timeInDays(world, state));
  const from = shipPosition(world, state);
  const port = (id: string) => world.ports.find((entry) => entry.id === id);

  if (state.place.kind === 'port') {
    const [zone] = closedZonesAt(world, state.seed, from, day);
    if (zone) {
      const name = port(state.place.port)?.name ?? state.place.port;
      return { ok: false, reason: `${name} is on the ${zone.name}, which is closed: no ship may leave.` };
    }
  }

  let to: Position;
  if (destination.kind === 'port') {
    if (port(destination.port) === undefined) {
      return { ok: false, reason: `There is no port called "${destination.port}".` };
    }
    if (state.place.kind === 'port' && state.place.port === destination.port) {
      return { ok: false, reason: 'The ship is already there.' };
    }
    to = anchorageOf(world, destination.port);
  } else {
    to = destination.position;
    if (same(from, to)) return { ok: false, reason: 'The ship is already there.' };
  }

  const closed = world.wind.closedZones.filter((zone) => isClosed(world, state.seed, zone.id, day));
  const here = state.place.kind === 'port' ? state.place.port : from;
  const result = wayRound(world, here, destination.kind === 'port' ? destination.port : to, closed.map((zone) => zone.id));
  if (result.ok) return result;

  if (closed.length > 0 && findRoute(world.grid, from, to).ok) {
    const names = closed.map((zone) => zone.name).join(' and ');
    return { ok: false, reason: `The coast is closed: no course can be set into the ${names}.` };
  }
  return { ok: false, reason: sentence(result.reason) };
}

/** Whether `routeTo` would accept a course to this port now, found without finding the route. */
export function canSetCourseToPort(world: World, state: GameState, portId: string): boolean {
  const anchorage = world.grid.anchorages[portId];
  if (anchorage === undefined || (state.place.kind === 'port' && state.place.port === portId)) return false;
  const day = Math.floor(timeInDays(world, state));
  const closed = world.wind.closedZones.filter((zone) => isClosed(world, state.seed, zone.id, day));
  const from = shipPosition(world, state);
  if (state.place.kind === 'port' && closed.some((zone) => inZone(world, zone.polygon, from))) return false;
  const tile = tileAt(world.grid, from.longitude, from.latitude);
  return canReach(world, closed.map((zone) => zone.id), tile, anchorage);
}

/** Sets the course for a route returned by `routeTo`. */
export function setCourseTo(state: GameState, destination: Place, route: Route): void {
  state.course = {
    points: route.points.map((point) => ({ ...point })),
    lengthKm: route.lengthKm,
    sailedKm: 0,
    destinationPort: destination.kind === 'port' ? destination.port : null,
  };
}

/** Moves the ship for the step that has just passed. */
export function sail(world: World, state: GameState, events: SimEvent[]): void {
  const { course } = state;
  if (course === null) return;
  // The wind as it was when the step began.
  const day = (state.step - 1) / world.config.stepsPerDay;
  course.sailedKm = Math.min(
    course.lengthKm,
    course.sailedKm + stepKm(world, state.seed, state.ship, course.points, course.sailedKm, day),
  );
  if (course.sailedKm < course.lengthKm) {
    state.place = { kind: 'sea', position: pointAlong(course, course.sailedKm) };
    return;
  }
  const { destinationPort } = course;
  if (destinationPort === null) {
    state.place = { kind: 'sea', position: { ...(course.points.at(-1) as Position) } };
    events.push({ type: 'reachedPoint' });
  } else {
    state.place = { kind: 'port', port: destinationPort };
    events.push({ type: 'arrived', port: destinationPort });
  }
  state.course = null;
}

// The world with both turns on their usual days, for estimates. Kept, because the wind
// looks things up by world.
const usualWorlds = new WeakMap<World, World>();

/** What a pilot expects: the wind table with no yearly shift. */
function usualYear(world: World): World {
  let usual = usualWorlds.get(world);
  if (usual === undefined) usualWorlds.set(world, (usual = { ...world, wind: { ...world.wind, maxShiftDays: 0 } }));
  return usual;
}

/**
 * Days to go `lengthKm` along these points from `sailed`, each step in the usual wind of its
 * own day. Infinity, without finishing the reckoning, if the voyage would end `before` days
 * after the start of the game or later.
 */
function daysAlong(
  world: World, seed: number, ship: ShipState, startStep: number, points: Position[], sailed: number, lengthKm: number,
  before = Infinity,
): number {
  return daysIn(usualYear(world), seed, ship, startStep, points, sailed, lengthKm, before);
}

/** The same reckoning in the winds of `world` as they are given. */
function daysIn(
  world: World, seed: number, ship: ShipState, startStep: number, points: Position[], sailed: number, lengthKm: number,
  before: number,
): number {
  let km = sailed;
  let steps = 0;
  while (km < lengthKm) {
    const step = stepKm(world, seed, ship, points, km, (startStep + Math.floor(steps)) / world.config.stepsPerDay);
    steps += Math.min(1, (lengthKm - km) / step);
    km += step;
    // The same sum as the caller's arrival, which only grows from here.
    if (startStep / world.config.stepsPerDay + steps / world.config.stepsPerDay >= before) return Infinity;
  }
  return steps / world.config.stepsPerDay;
}

/**
 * The whole days of a voyage as the player is told them: the one rounding, for the chart and
 * the favours list alike. A day begun counts; the noise of adding fractions does not.
 */
export function shownVoyageDays(days: number): number {
  return Math.ceil(Math.round(days * 1e9) / 1e9);
}

export type Estimate = { ok: true; route: Route; days: number } | { ok: false; reason: string };

/** The way there and how long it would take by the usual winds. Changes nothing. */
export function estimateVoyage(world: World, state: GameState, destination: Place): Estimate {
  const result = routeTo(world, state, destination);
  if (!result.ok) return result;
  const { route } = result;
  return { ok: true, route, days: daysAlong(world, state.seed, state.ship, state.step, route.points, 0, route.lengthKm) };
}

/**
 * Days this ship would take over a route by the usual winds, leaving `leaving` days after the
 * start; Infinity if it could not arrive sooner than `before` days after the start.
 */
export function usualVoyageDays(
  world: World, ship: ShipState, seed: number, route: Pick<Route, 'points' | 'lengthKm'>, leaving: number,
  before = Infinity,
): number {
  return daysAlong(world, seed, ship, leaving * world.config.stepsPerDay, route.points, 0, route.lengthKm, before);
}

/** Whether a zone is closed on this day in a year with no shift. */
export function usuallyClosed(world: World, zoneId: string, day: number): boolean {
  return isClosed(usualYear(world), 0, zoneId, day);
}

/** The closed zones in which this port lies, whether or not they are closed just now. */
export function zonesOfPort(world: World, portId: string) {
  return world.wind.closedZones.filter((zone) => inZone(world, zone.polygon, anchorageOf(world, portId)));
}

/** How far the next step will take the ship along its course, or null with no course. */
export function nextStepKm(world: World, state: GameState): number | null {
  const { course } = state;
  if (course === null) return null;
  return stepKm(world, state.seed, state.ship, course.points, course.sailedKm, timeInDays(world, state));
}

/** The days left on the present course by the usual winds, or null with no course. */
export function courseDaysLeft(world: World, state: GameState): number | null {
  const { course } = state;
  if (course === null) return null;
  return daysAlong(world, state.seed, state.ship, state.step, course.points, course.sailedKm, course.lengthKm);
}

/** The days of a voyage on which one thing is expected to wear the hull. */
export interface Peril {
  cause: HullCause;
  /** The closed zone's name, where the coast is a cause. */
  coast?: string;
  /** Hull points expected to be lost on those days. */
  points: number;
  days: number;
  /** The day numbers that begin the first and the last of them. */
  first: number;
  last: number;
}

/**
 * What a voyage along this way, begun now, may be expected to do to the hull, by what a
 * captain can know: the usual winds and the usual dates of a closed season. `intoPort` says
 * that it ends in a port, where the day of arrival costs nothing. Changes nothing.
 */
export function voyagePerils(
  world: World, state: GameState, route: Pick<Route, 'points' | 'lengthKm'>, intoPort: boolean,
): Peril[] {
  const usual = usualYear(world);
  const { stepsPerDay } = world.config;
  // A copy, worn as it goes: a worn hull is slower, and so longer on the way.
  const ship = { ...state.ship };
  const perils: Peril[] = [];
  let km = 0;
  for (let step = state.step + 1; km < route.lengthKm; step += 1) {
    km += stepKm(usual, state.seed, ship, route.points, km, (step - 1) / stepsPerDay);
    if (km >= route.lengthKm && intoPort) break;
    if (step % stepsPerDay !== 0) continue;
    const day = step / stepsPerDay - 1;
    const wear = dayWear(usual, state.seed, pointAlong(route, Math.min(km, route.lengthKm)), day);
    const points = Math.min(ship.hull, wear?.points ?? 0);
    if (wear === null || points === 0) continue;
    ship.hull -= points;
    let peril = perils.find((each) => each.cause === wear.cause && each.coast === wear.coast);
    if (peril === undefined) perils.push((peril = { ...wear, points: 0, days: 0, first: day, last: day }));
    peril.points += points;
    peril.days += 1;
    peril.last = day;
  }
  return perils;
}

export type TurnId = 'spring-turn' | 'autumn-turn';

export interface AtWorst {
  /** Infinity if at the worst the ship would not arrive within a year. */
  days: number;
  /** The coming turn of the wind that makes it so, and at which end of its forecast; null if none does. */
  turn: { id: TurnId; end: 'early' | 'late'; earliest: number; latest: number } | null;
}

/**
 * The days a voyage, or what is left of one, would take at the worst the captain can know: the
 * usual reckoning made again with each coming turn of the wind it may meet on the earliest and
 * on the latest day forecast, and the longest of them all. Only the forecast is asked, never
 * the true days. Changes nothing. The way is the one given: coasts are closed to it as they
 * are on the day a course is set.
 */
export function voyageAtWorst(
  world: World, state: GameState, route: Pick<Route, 'points' | 'lengthKm'>, sailedKm = 0,
): AtWorst {
  const { seed, ship, step } = state;
  const now = timeInDays(world, state);
  const usual = daysAlong(world, seed, ship, step, route.points, sailedKm, route.lengthKm);
  const turns = windForecast(world, state).filter(
    (entry): entry is ForecastEntry & { id: TurnId } => entry.id === 'spring-turn' || entry.id === 'autumn-turn',
  );
  const turnOf = (entry: ForecastEntry) => ({
    turn: entry.id === 'spring-turn' ? 'spring' as const : 'autumn' as const,
    year: fromDayNumber(entry.earliest, world.config.startDate).year,
  });
  const usualTurnDay = (entry: ForecastEntry) => {
    const { turn, year } = turnOf(entry);
    return usualDay(world, year, world.wind.turns[turn]);
  };
  const reckon = (met: typeof turns, days: readonly number[]) => {
    const shifts = new Map<number, Turns>();
    met.forEach((entry, i) => {
      const { turn, year } = turnOf(entry);
      shifts.set(year, { ...(shifts.get(year) ?? { spring: 0, autumn: 0 }), [turn]: days[i]! - usualTurnDay(entry) });
    });
    return daysIn(
      withTurns(world, shifts), seed, ship, step, route.points, sailedKm, route.lengthKm, now + DAYS_PER_YEAR,
    );
  };

  let longest = usual;
  let met: typeof turns = [];
  let worst: number[] = [];
  // A voyage made longer may reach a turn it would not otherwise have met.
  for (;;) {
    // A turn moved off its usual day changes the winds for `taperDays` either side of that day.
    const reached = turns.filter((entry) => now + longest >= usualTurnDay(entry) - world.wind.taperDays);
    if (reached.length === met.length) break;
    met = reached;
    let placings: number[][] = [[]];
    for (const { earliest, latest } of met) {
      placings = placings.flatMap((each) => [...new Set([earliest, latest])].map((day) => [...each, day]));
    }
    for (const days of placings) {
      const taken = reckon(met, days);
      if (taken > longest) [longest, worst] = [taken, days];
    }
  }
  if (worst.length === 0) return { days: longest, turn: null };
  // The first turn whose other end would be better; with one turn, that one.
  const moved = met.slice(0, worst.length);
  let named = moved.findIndex((entry, i) => {
    const other = worst[i] === entry.earliest ? entry.latest : entry.earliest;
    return reckon(moved, worst.map((day, at) => (at === i ? other : day))) < longest;
  });
  named = Math.max(0, named);
  const { id, earliest, latest } = met[named]!;
  return { days: longest, turn: { id, end: worst[named] === earliest ? 'early' : 'late', earliest, latest } };
}
