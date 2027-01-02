// Courses, ship speed, movement along a route, and what a day at sea does to the hull.

import { DAYS_PER_YEAR, fromDayNumber } from './calendar.ts';
import type { HullCause, SimEvent } from './events.ts';
import { isSea, tileAt, tileCentre, type Position, type Tile } from './grid.ts';
import { closedEntry, closedTiles, closedWater, courseEnds } from './closed-water.ts';
import { windForecast, type ForecastEntry } from './harbour.ts';
import { distanceKm, EARTH_RADIUS_KM, findRoute, legLengths, legOpen, pointAlong, portRoute, type Route } from './routes.ts';
import { canReach } from './reach.ts';
import { squallFactor } from './meetings.ts';
import { reefAhead, reefDistanceKm, reefPosition } from './reefs.ts';
import type { SailingData } from './sailing-schema.ts';
import type { Ship } from './schemas.ts';
import { settlementAnchorage, settlementKnown, settlementOf } from './settlements.ts';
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
  switch (state.place.kind) {
    case 'sea':
      return state.place.position;
    case 'port':
      return anchorageOf(world, state.place.port);
    case 'settlement':
      return settlementAnchorage(world, state.place.settlement);
  }
}

/** The closed zones holding this position on this day. */
export function closedZonesAt(world: World, seed: number, position: Position, day: number) {
  return world.wind.closedZones.filter(
    (zone) => isClosed(world, seed, zone.id, day) && closedWater(world, zone, position),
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

/** The factor on speed for something the ship is short of: `slowest` with none of it, 1 with all. */
const lerp = (slowest: number, share: number) => slowest + (1 - slowest) * Math.min(1, share);

const crewFactor = (world: World, ship: ShipState) =>
  lerp(world.sailing.crewSlowestFactor, ship.crew / shipType(world, ship).crewNeeded);

/** The share of its speed the ship loses for want of crew: 0 with all it needs aboard. */
export function crewSpeedLoss(world: World, ship: ShipState): number {
  return 1 - crewFactor(world, ship);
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
  const speed =
    type.baseSpeed *
    angleFactor(sailing, type, offWind) *
    strengthFactor(sailing, wind.strength) *
    lerp(sailing.hullSlowestFactor, ship.hull / type.sturdiness) *
    crewFactor(world, ship);
  return Math.max(sailing.minSpeedKmPerDay, speed);
}

export interface Arc {
  /** The bearing in the middle of the arc: straight into the wind. */
  middle: number;
  /** Degrees to each side of it. */
  half: number;
}

/**
 * The headings on which this ship, in this wind, makes less than `share` of the best speed
 * any heading gives it, or null if there are none. Read from `speedKmPerDay`, which falls
 * the nearer the heading is to the wind's eye. A calm has none.
 */
export function slowArc(
  world: World, ship: ShipState, wind: Pick<Wind, 'name' | 'toward' | 'strength'>, share: number,
): Arc | null {
  if (wind.name === 'calm') return null;
  // By the angle off the wind, 0 running before it to 180 straight into it.
  const at = (offWind: number) => speedKmPerDay(world, ship, (wind.toward + offWind) % 360, wind);
  const least = share * at(0);
  if (at(180) >= least) return null;
  let [fast, slow] = [0, 180];
  for (let i = 0; i < HALVINGS; i += 1) {
    const middle = (fast + slow) / 2;
    if (at(middle) < least) slow = middle;
    else fast = middle;
  }
  return { middle: (wind.toward + 180) % 360, half: 180 - slow };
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
  stepsPerDay = world.config.stepsPerDay,
): number {
  const wind = windAt(world, seed, pointAlong({ points }, sailedKm), day);
  const speed = speedKmPerDay(world, ship, headingAlong(points, sailedKm), wind);
  return speed / stepsPerDay;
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
  const shoals = world.reefs;
  const zones = world.wind.closedZones.filter((zone) => closedZoneIds.includes(zone.id));
  const closed = closedTiles(world, closedZoneIds);
  const at = (end: string | Position) => (typeof end === 'string' ? anchorageOf(world, end) : end);
  const round = (start: Position) => roundCoasts(world, start, at(to), zones, { closed, shoals });
  if (!ports) {
    const start = at(from);
    // A ship lying by a reef first stands off from it, then goes round. The first way that keeps
    // off every reef is taken.
    let fallback: ReturnType<typeof findRoute> | undefined;
    for (const out of standOffs(world, start)) {
      if (out !== null && closedEntry(world, zones, start, out) !== null) continue;
      const result = round(out ?? start);
      const way = result.ok && out !== null ? joined(result.route, [start], []) : result;
      if (way.ok && way.route.points.every((point, i, all) => i === 0 || reefAhead(world, all[i - 1]!, point) === null)) return way;
      if (fallback === undefined || !fallback.ok) fallback = way;
    }
    return fallback!;
  }
  let cache = closedRoutes.get(world);
  if (cache === undefined) closedRoutes.set(world, (cache = new Map()));
  const key = [from, to, ...zones.map((zone) => zone.id)].join(' ');
  let result = cache.get(key);
  if (result === undefined) cache.set(key, (result = round(at(from))));
  return result;
}

/** A route with more points before and after it. */
function joined(route: Route, before: readonly Position[], after: readonly Position[]): { ok: true; route: Route } {
  const points = [...before, ...route.points, ...after].filter((point, i, all) => i === 0 || !same(point, all[i - 1]!));
  const km = (list: readonly Position[]) => list.slice(1).reduce((sum, point, i) => sum + distanceKm(list[i]!, point), 0);
  const added = km(points) - route.lengthKm;
  return { ok: true, route: { points, lengthKm: route.lengthKm + added, gridLengthKm: route.gridLengthKm + added } };
}

/** Ways tried from the places near a ship by a closed coast before the course is given up. */
const COURSE_END_TRIES = 4;

/**
 * The route from one place to another that keeps off the closed coasts from end to end. An
 * end lying close outside closed water is first left, or last come to, by a straight leg that
 * keeps off it too.
 */
function roundCoasts(
  world: World, from: Position, to: Position, zones: World['wind']['closedZones'],
  options: Parameters<typeof findRoute>[3],
): ReturnType<typeof findRoute> {
  const ids = zones.map((zone) => zone.id);
  const [starts, ends] = [courseEnds(world, ids, from), courseEnds(world, ids, to)];
  const clear = (a: Position, b: Position) => legOpen(world.grid, a, b) && reefAhead(world, a, b) === null;
  let failed: ReturnType<typeof findRoute> = { ok: false, reason: 'there is no route: the way is closed' };
  for (const start of starts.slice(0, COURSE_END_TRIES)) {
    for (const end of ends.slice(0, COURSE_END_TRIES)) {
      // Asked first, since a search for a way there is none of goes over the whole sea.
      const [a, b] = [start, end].map((each) => tileAt(world.grid, each.longitude, each.latitude));
      if (isSea(world.grid, a!.column, a!.row) && isSea(world.grid, b!.column, b!.row) && !canReach(world, ids, a!, b!)) continue;
      const result = findRoute(world.grid, start, end, options);
      if (!result.ok) {
        failed = result;
        continue;
      }
      if (start === from && end === to) return result;
      // Straighten the joins: from each true end, as far along as a clear leg off the coast goes.
      let points = joined(result.route, [from], [to]).route.points;
      for (let i = points.length - 1; i > 1; i -= 1) {
        if (clear(from, points[i]!) && closedEntry(world, zones, from, points[i]!) === null) {
          points = [from, ...points.slice(i)];
          break;
        }
      }
      for (let i = 0; i < points.length - 2; i += 1) {
        if (clear(points[i]!, to) && closedEntry(world, zones, to, points[i]!) === null) {
          points = [...points.slice(0, i + 1), to];
          break;
        }
      }
      const lengthKm = points.slice(1).reduce((sum, point, i) => sum + distanceKm(points[i]!, point), 0);
      return { ok: true, route: { points, lengthKm, gridLengthKm: result.route.gridLengthKm } };
    }
  }
  return failed;
}

/** Turns off the line straight away from a reef, in the order they are tried. */
const STAND_OFF_TURNS = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150];

/**
 * Places a ship close by a reef may first make for, in open water and clear of the reef on the
 * way: straight off from it before any other. Null, for no such first leg, comes last.
 */
function* standOffs(world: World, from: Position): Generator<Position | null> {
  const reef = world.reefs.find((each) => reefDistanceKm(each, from) < each.radiusKm + world.meetings.clearOfReefKm);
  const apart = reef === undefined ? 0 : reefDistanceKm(reef, from);
  if (reef !== undefined && apart > 0) {
    const middle = reefPosition(reef);
    const narrow = Math.cos(middle.latitude * RADIANS);
    const away = Math.atan2((from.longitude - middle.longitude) * narrow, from.latitude - middle.latitude);
    const far = reef.radiusKm + world.meetings.clearOfReefKm;
    // Straight off, out to the full distance; failing that, round to either side, and then nearer.
    for (const reach of [far, (far + apart) / 2]) {
      for (const turn of STAND_OFF_TURNS) {
        const bearing = away + turn * RADIANS;
        const degrees = reach / (EARTH_RADIUS_KM * RADIANS);
        const out = {
          longitude: middle.longitude + (degrees * Math.sin(bearing)) / narrow,
          latitude: middle.latitude + degrees * Math.cos(bearing),
        };
        if (legOpen(world.grid, from, out) && reefAhead(world, from, out) === null) yield out;
      }
    }
  }
  yield null;
}

/** Why a closed coast keeps the ship in the port where it lies; null if it does not, or the ship is at sea. */
export function closedHarbourRefusal(world: World, state: GameState): string | null {
  if (state.place.kind !== 'port') return null;
  const day = Math.floor(timeInDays(world, state));
  const [zone] = closedZonesAt(world, state.seed, shipPosition(world, state), day);
  if (zone === undefined) return null;
  const { port } = state.place;
  const name = world.ports.find((entry) => entry.id === port)?.name ?? port;
  return `${name} is on the ${zone.name}, which is closed: no ship may leave.`;
}

/** The route `setCourse` would take to a destination, or why it would be refused. */
export function routeTo(world: World, state: GameState, destination: Place): RouteTo {
  const day = Math.floor(timeInDays(world, state));
  const from = shipPosition(world, state);
  const port = (id: string) => world.ports.find((entry) => entry.id === id);

  const shutIn = closedHarbourRefusal(world, state);
  if (shutIn !== null) return { ok: false, reason: shutIn };

  let to: Position;
  if (destination.kind === 'port') {
    if (port(destination.port) === undefined) {
      return { ok: false, reason: `There is no port called "${destination.port}".` };
    }
    if (state.place.kind === 'port' && state.place.port === destination.port) {
      return { ok: false, reason: 'The ship is already there.' };
    }
    to = anchorageOf(world, destination.port);
  } else if (destination.kind === 'settlement') {
    if (settlementOf(world, destination.settlement) === undefined || !settlementKnown(world, state, destination.settlement)) {
      return { ok: false, reason: 'No settlement of that name is known.' };
    }
    if (state.place.kind === 'settlement' && state.place.settlement === destination.settlement) {
      return { ok: false, reason: 'The ship is already there.' };
    }
    to = settlementAnchorage(world, destination.settlement);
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
  return canSetCourseToTile(world, state, anchorage);
}

/** The same for a settlement, which must besides have been sighted. */
export function canSetCourseToSettlement(world: World, state: GameState, id: string): boolean {
  const found = settlementOf(world, id);
  if (found === undefined || !settlementKnown(world, state, id)) return false;
  if (state.place.kind === 'settlement' && state.place.settlement === id) return false;
  return canSetCourseToTile(world, state, found.anchorage);
}

function canSetCourseToTile(world: World, state: GameState, anchorage: Tile): boolean {
  const day = Math.floor(timeInDays(world, state));
  const closed = world.wind.closedZones.filter((zone) => isClosed(world, state.seed, zone.id, day));
  const from = shipPosition(world, state);
  if (state.place.kind === 'port' && closed.some((zone) => closedWater(world, zone, from))) return false;
  const ids = closed.map((zone) => zone.id);
  return courseEnds(world, ids, from).some((end) => canReach(world, ids, tileAt(world.grid, end.longitude, end.latitude), anchorage));
}

/** Sets the course for a route returned by `routeTo`. */
export function setCourseTo(state: GameState, destination: Place, route: Route): void {
  state.course = {
    points: route.points.map((point) => ({ ...point })),
    lengthKm: route.lengthKm,
    sailedKm: 0,
    destinationPort: destination.kind === 'port' ? destination.port : null,
    ...(destination.kind === 'settlement' ? { destinationSettlement: destination.settlement } : {}),
  };
  state.heading = null;
}

/** Holds a heading from where the ship lies, dropping any course. */
export function holdHeading(world: World, state: GameState, degrees: number): void {
  state.heading = { degrees, latitude: shipPosition(world, state).latitude };
  state.course = null;
}

/** How far the ship goes in one step on the heading held, from where it lies. */
function headingStepKm(world: World, state: GameState, day: number): number {
  const wind = windAt(world, state.seed, shipPosition(world, state), day);
  return (speedKmPerDay(world, state.ship, state.heading!.degrees, wind) * squallFactor(world, state, shipPosition(world, state)))
    / world.config.stepsPerDay;
}

/** Halvings of a step in looking for the last open point on it: to some metres. */
const HALVINGS = 16;

/** Far inside the last tile of the chart, in tiles: nearer the edge than this, it was the edge. */
const AT_EDGE = 0.01;

/** The straight line on the chart that a step on the heading held would take, and what may shut it. */
function headingRun(world: World, state: GameState, day: number) {
  const { degrees, latitude } = state.heading!;
  const from = shipPosition(world, state);
  // Degrees of longitude and latitude for each other, the same all the way.
  const east = Math.sin(degrees * RADIANS) / Math.cos(latitude * RADIANS);
  const north = Math.cos(degrees * RADIANS);
  const kmPerUnit = EARTH_RADIUS_KM * RADIANS * Math.hypot(east * Math.cos(from.latitude * RADIANS), north);
  const units = headingStepKm(world, state, day) / kmPerUnit;
  const along = (share: number): Position => ({
    longitude: from.longitude + east * units * share,
    latitude: from.latitude + north * units * share,
  });
  const zones = world.wind.closedZones.filter((zone) => isClosed(world, state.seed, zone.id, Math.floor(day)));
  return { from, along, zones };
}

/**
 * Moves the ship a step along its heading, a straight line on the chart. Where the step would
 * meet land, the chart's edge or a closed zone the ship is not in, it goes as far as the sea
 * is open and heaves to.
 */
function alongHeading(world: World, state: GameState, day: number, events: SimEvent[]): void {
  const { grid } = world;
  const { from, along, zones } = headingRun(world, state, day);
  const reef = reefAhead(world, from, along(1));
  if (reef !== null && legOpen(grid, from, along(reef.share)) && closedEntry(world, zones, from, along(reef.share)) === null) {
    if (reef.share > 0) state.place = { kind: 'sea', position: along(reef.share) };
    state.heading = null;
    const points = reef.struck ? Math.min(state.ship.hull, world.meetings.reefDamage) : 0;
    state.ship.hull -= points;
    events.push({ type: 'hoveTo', why: 'reef', points });
    return;
  }
  // As far as the sea is open; `shut` is the first share found on land, if any is.
  let [open, shut] = [1, 1];
  if (!legOpen(grid, from, along(1))) {
    open = 0;
    for (let i = 0; i < HALVINGS; i += 1) {
      const middle = (open + shut) / 2;
      if (legOpen(grid, from, along(middle))) open = middle;
      else shut = middle;
    }
  }
  const closed = closedEntry(world, zones, from, along(open));
  const end = closed === null ? open : open * closed.share;
  if (closed === null && end === 1) {
    state.place = { kind: 'sea', position: along(1) };
    return;
  }
  if (end > 0) state.place = { kind: 'sea', position: along(end) };
  state.heading = null;
  if (closed !== null) {
    events.push({ type: 'hoveTo', why: 'closed', zone: closed.zone.name });
    return;
  }
  const met = along(shut);
  const column = (met.longitude - grid.origin.longitude) / grid.tileSize;
  const row = (grid.origin.latitude - met.latitude) / grid.tileSize;
  const edge = column < AT_EDGE || row < AT_EDGE || column > grid.columns - AT_EDGE || row > grid.rows - AT_EDGE;
  events.push({ type: 'hoveTo', why: edge ? 'edge' : 'land' });
}

/** Moves the ship along its course for the step that has just passed. */
function alongCourse(world: World, state: GameState, day: number, events: SimEvent[]): void {
  const course = state.course!;
  course.sailedKm = Math.min(
    course.lengthKm,
    course.sailedKm
      + stepKm(world, state.seed, state.ship, course.points, course.sailedKm, day) * squallFactor(world, state, shipPosition(world, state)),
  );
  if (course.sailedKm < course.lengthKm) {
    state.place = { kind: 'sea', position: pointAlong(course, course.sailedKm) };
    return;
  }
  const { destinationPort, destinationSettlement } = course;
  if (destinationSettlement !== undefined) {
    state.place = { kind: 'settlement', settlement: destinationSettlement };
    events.push({ type: 'calledAt', settlement: destinationSettlement });
  } else if (destinationPort === null) {
    state.place = { kind: 'sea', position: { ...(course.points.at(-1) as Position) } };
    events.push({ type: 'reachedPoint' });
  } else {
    state.place = { kind: 'port', port: destinationPort };
    events.push({ type: 'arrived', port: destinationPort });
  }
  state.course = null;
}

/** Moves the ship for the step that has just passed, and notes a port left or reached. */
export function sail(world: World, state: GameState, events: SimEvent[]): void {
  // The wind as it was when the step began.
  const day = (state.step - 1) / world.config.stepsPerDay;
  const left = state.place.kind === 'port' ? state.place.port : null;
  if (state.course !== null) alongCourse(world, state, day, events);
  else if (state.heading !== null) alongHeading(world, state, day, events);
  else return;
  if (state.place.kind === 'port') {
    state.departed = null;
    state.departureUnknown = false;
  } else if (left !== null) {
    state.departed = { port: left, day: Math.floor(day) };
  }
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
  return daysIn(usualYear(world), seed, ship, startStep / world.config.stepsPerDay, points, sailed, lengthKm, before);
}

/** The same reckoning in the winds of `world` as they are given. */
function daysIn(
  world: World, seed: number, ship: ShipState, startDay: number, points: Position[], sailed: number, lengthKm: number,
  before: number,
): number {
  // Reckoned in coarser steps than the ship sails by, which the wind does not tell apart.
  const per = world.config.reckoningStepsPerDay;
  let km = sailed;
  let steps = 0;
  while (km < lengthKm) {
    const step = stepKm(world, seed, ship, points, km, startDay + Math.floor(steps) / per, per);
    steps += Math.min(1, (lengthKm - km) / step);
    km += step;
    // The same sum as the caller's arrival, which only grows from here.
    if (startDay + steps / per >= before) return Infinity;
  }
  return steps / per;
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
  return world.wind.closedZones.filter((zone) => closedWater(world, zone, anchorageOf(world, portId)));
}

/** How far the next step will take the ship, or null with neither course nor heading. */
export function nextStepKm(world: World, state: GameState): number | null {
  const { course } = state;
  if (course === null) return state.heading === null ? null : headingStepKm(world, state, timeInDays(world, state));
  return stepKm(world, state.seed, state.ship, course.points, course.sailedKm, timeInDays(world, state))
    * squallFactor(world, state, shipPosition(world, state));
}

/** Where the ship will lie after the next step: where she is with neither course nor heading. */
export function positionAfterStep(world: World, state: GameState): Position {
  const { course } = state;
  const km = nextStepKm(world, state);
  if (km === null) return shipPosition(world, state);
  if (course !== null) return pointAlong(course, Math.min(course.lengthKm, course.sailedKm + km));
  const { from, along, zones } = headingRun(world, state, timeInDays(world, state));
  // A reef stops her at its edge; land or a closed coast is taken to stop her where she is.
  const to = along(reefAhead(world, from, along(1))?.share ?? 1);
  return legOpen(world.grid, from, to) && closedEntry(world, zones, from, to) === null ? to : from;
}

/**
 * The share of its speed the want of crew costs the ship as it now goes, set against the same ship
 * with the crew it needs: 0 where the floor on speed leaves the crew costing nothing more. With
 * neither course nor heading, the share it will cost under way.
 */
export function crewSlowing(world: World, state: GameState): number {
  const { course, heading, ship } = state;
  if (course === null && heading === null) return crewSpeedLoss(world, ship);
  const degrees = course === null ? heading!.degrees : headingAlong(course.points, course.sailedKm);
  const from = course === null ? shipPosition(world, state) : pointAlong(course, course.sailedKm);
  const wind = windAt(world, state.seed, from, timeInDays(world, state));
  const needed = shipType(world, ship).crewNeeded;
  const manned = speedKmPerDay(world, { ...ship, crew: Math.max(ship.crew, needed) }, degrees, wind);
  return 1 - speedKmPerDay(world, ship, degrees, wind) / manned;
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
  const stepsPerDay = world.config.reckoningStepsPerDay;
  const now = Math.floor((state.step * stepsPerDay) / world.config.stepsPerDay);
  // A copy, worn as it goes: a worn hull is slower, and so longer on the way.
  const ship = { ...state.ship };
  const perils: Peril[] = [];
  let km = 0;
  // Short of a port she lies at sea where she stops, so the day of arrival ends there too.
  for (let step = now + 1; km < route.lengthKm || (!intoPort && (step - 1) % stepsPerDay !== 0); step += 1) {
    if (km < route.lengthKm) km += stepKm(usual, state.seed, ship, route.points, km, (step - 1) / stepsPerDay, stepsPerDay);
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
      withTurns(world, shifts), seed, ship, step / world.config.stepsPerDay, route.points, sailedKm, route.lengthKm, now + DAYS_PER_YEAR,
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
