// The way a held favour still asks, from where the ship lies.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  closedSeason, closedSpans, comingChanges, courseDaysLeft, dayNumber, dispatch, estimateVoyage, favourDeadline, favourVoyage,
  findRoute, isClosed, portRoute, shownVoyageDays, toDayNumber, usuallyClosed, usualVoyageDays, windForecast, type Favour, type GameState,
} from '../../src/sim';
import { anchorageOf, wayRound } from '../../src/sim/sailing';
import { voyageWords } from '../../src/ui/audience-words';
import { newState, travelled } from './helpers';
import { fixedWorld } from './fixed-data';

const world = fixedWorld();
const { stepsPerDay, startDate } = world.config;
const on = (year: number, month: number, day: number) => toDayNumber({ year, month, day }, startDate);
const at = (port: string) => ({ kind: 'port', port }) as const;

function game(port: string, day = 0): GameState {
  return Object.assign(travelled(world, newState(world, 1)), { place: at(port), step: day * stepsPerDay });
}

// Counted from a change already come, so the last day is known.
const terms = {
  id: 1, acceptedDay: 0, firstDay: 0, lastDay: 300, deadline: 'firstArrivals', change: 'autumn-turn', great: false,
} as const;
const deliver: Favour = { ...terms, patron: 'calicut', kind: 'deliver', good: 'rice', units: 2, payment: 1 };
const envoy: Favour = { ...terms, patron: 'calicut', kind: 'envoy', port: 'colombo', payment: 400, party: 'aboard' };

/** The day of arrival by the chart's own estimate, counted from today. */
function charted(state: GameState, port: string): number {
  const estimate = estimateVoyage(world, state, at(port));
  if (!estimate.ok) throw new Error(estimate.reason);
  return shownVoyageDays(estimate.days);
}

describe('the way a favour still asks', () => {
  it('is the chart’s own estimate to the patron’s port, with the days to spare', () => {
    const state = game('colombo');
    const days = charted(state, 'calicut');
    expect(days).toBeGreaterThan(0);
    expect(favourVoyage(world, state, deliver)).toEqual({
      ports: ['calicut'], here: false, before: { kind: 'goods', aboard: 0, wanted: 2 }, days, waiting: 0, fit: 'inTime',
      spare: 300 - days,
    });
  });

  it('is nothing to sail from the patron’s own port', () => {
    expect(favourVoyage(world, game('calicut', 7), deliver))
      .toMatchObject({ ports: ['calicut'], here: true, days: 0, waiting: 0, fit: 'inTime', spare: 293 });
  });

  it('goes by the named port while an envoy is aboard, and straight home once ashore', () => {
    const state = game('calicut');
    const out = charted(state, 'colombo');
    const both = favourVoyage(world, state, envoy)!;
    expect(both.ports).toEqual(['colombo', 'calicut']);
    expect(both.days).toBeGreaterThan(out);
    expect(favourVoyage(world, state, { ...envoy, party: 'ashore' })).toMatchObject({ ports: ['calicut'], days: 0 });
  });

  it('takes a course already set for the first leg only, never for a later one', () => {
    const state = game('colombo');
    const out: Favour = { ...envoy, port: 'mombasa', lastDay: 900 };
    const before = favourVoyage(world, state, out)!.days;
    // A course for the patron's port, while the party has still to go ashore elsewhere.
    expect(dispatch(state, { type: 'setCourse', destination: at('calicut') }, world).ok).toBe(true);
    expect(favourVoyage(world, state, out)!.days).toBe(before);
  });

  it('counts a ship as it is', () => {
    const state = game('colombo');
    const sound = favourVoyage(world, state, deliver)!.days;
    Object.assign(state.ship, { hull: 1, crew: 2 });
    expect(favourVoyage(world, state, deliver)!.days).toBeGreaterThan(sound);
  });

  it('goes from where a ship at sea lies', () => {
    const state = game('colombo');
    Object.assign(state, { place: { kind: 'sea', position: { longitude: 70, latitude: 6 } } });
    expect(favourVoyage(world, state, deliver)!.days).toBe(charted(state, 'calicut'));
  });

  it('is too late when the last day comes first, and close with few days in hand', () => {
    const state = game('colombo');
    const { days } = favourVoyage(world, state, deliver)!;
    const tight = world.patrons.voyageTightDays;
    const by = (lastDay: number) => favourVoyage(world, state, { ...deliver, lastDay })!;
    expect(by(days + tight)).toMatchObject({ fit: 'inTime', spare: tight });
    expect(by(days + tight - 1)).toMatchObject({ fit: 'tight', spare: tight - 1 });
    expect(by(days)).toMatchObject({ fit: 'tight', spare: 0 });
    expect(by(days - 1)).toMatchObject({ fit: 'late', spare: null });
    // There is nothing close about a ship already there.
    expect(favourVoyage(world, game('calicut'), { ...deliver, lastDay: 0 })).toMatchObject({ fit: 'inTime', spare: 0 });
  });

  it('says what must be done before it can be finished', () => {
    const state = game('calicut');
    const before = (favour: Favour) => favourVoyage(world, state, favour)!.before;
    const goods: Favour = { ...terms, patron: 'calicut', kind: 'houseGoods', good: 'pepper', units: 4, sum: 400, calledElsewhere: false };
    expect(before(goods)).toEqual({ kind: 'callElsewhere' });
    expect(before({ ...goods, calledElsewhere: true })).toBeNull();
    expect(before(deliver)).toEqual({ kind: 'goods', aboard: 0, wanted: 2 });
    // What was bought in the patron’s port does not count.
    state.cargo['rice'] = 3;
    state.cargoFrom['rice'] = { calicut: 2, colombo: 1 };
    expect(before(deliver)).toEqual({ kind: 'goods', aboard: 1, wanted: 2 });
    state.cargoFrom['rice'] = { colombo: 3 };
    expect(before(deliver)).toBeNull();
    expect(before(envoy)).toBeNull();
  });

  it('goes by what may be known of a day still to be told, not by the day itself', () => {
    const state = game('colombo');
    const way = favourVoyage(world, state, deliver)!.days;
    const turn = comingChanges(world, state).find((change) => change.id === 'spring-turn')!;
    const favour: Favour = { ...deliver, firstDay: null, lastDay: turn.day - 1, deadline: 'thisSeason', change: turn.id };
    const { earliest, latest } = favourDeadline(world, state, favour).last;
    expect(latest).toBeGreaterThan(earliest);
    const from = (day: number) => {
      const found = favourVoyage(world, Object.assign(structuredClone(state), { step: day * stepsPerDay }), favour)!;
      const now = favourDeadline(world, Object.assign(structuredClone(state), { step: day * stepsPerDay }), favour).last;
      const arrival = day + found.days;
      const spare = now.earliest - arrival;
      expect(found.fit).toBe(spare >= world.patrons.voyageTightDays ? 'inTime'
        : spare >= 0 ? 'tight' : arrival <= now.latest ? 'maybe' : 'late');
      expect(found.spare).toBe(spare >= 0 ? spare : null);
      return found.fit;
    };
    const seen = new Set(Array.from({ length: way + 30 }, (_, i) => from(turn.day - way - 29 + i)));
    expect([...seen].sort()).toEqual(['inTime', 'late', 'maybe', 'tight']);
  });

  it('asks none of a favour to stay away', () => {
    expect(favourVoyage(world, game('colombo'), { ...terms, patron: 'calicut', kind: 'stayAway', port: 'cochin' })).toBeNull();
  });
});

// Calicut lies on a coast that closes; Aden and Colombo do not.
describe('a coast that closes', () => {
  const ZONE = 'west-india';
  const forAden: Favour = { ...deliver, patron: 'aden', lastDay: 900 };
  const forecast = (state: GameState, id: string) => windForecast(world, state).find((entry) => entry.id === `${id}:${ZONE}`)!;
  const way = (state: GameState, favour: Favour = forAden) => favourVoyage(world, state, favour)!;

  it('is waited for in the port of departure until the latest day it may open', () => {
    const day = on(1481, 6, 20);
    const state = game('calicut', day);
    const { latest } = forecast(state, 'opens');
    expect(way(state).waiting).toBe(latest - day);
    expect(way(state).days).toBeGreaterThan(latest - day);
  });

  it('is taken as closed until then when it has truly closed before its usual day', () => {
    const usual = on(1481, 6, 1);
    const seed = Array.from({ length: 40 }, (_, i) => i + 1)
      .find((each) => closedSeason(world, each, ZONE, 1481).closes < usual - 3)!;
    const { closes } = closedSeason(world, seed, ZONE, 1481);
    expect(usuallyClosed(world, ZONE, closes)).toBe(false);
    const state = Object.assign(game('calicut', closes), { seed });
    expect(isClosed(world, seed, ZONE, closes)).toBe(true);
    expect(way(state).waiting).toBe(forecast(state, 'opens').latest - closes);
  });

  it('is taken to close on the earliest day it may, by a ship that would come in after that', () => {
    const at = (day: number) => game('colombo', day);
    const forCalicut: Favour = { ...deliver, lastDay: 900 };
    /** Whether the voyage, sailed straight off, would come in on a day the coast may be closed. */
    const comesInLate = (day: number) => {
      const estimate = estimateVoyage(world, at(day), { kind: 'port', port: 'calicut' });
      if (!estimate.ok) throw new Error(estimate.reason);
      return Math.floor(day + estimate.days) >= forecast(at(day), 'closes').earliest;
    };
    let day = on(1481, 4, 20);
    while (!comesInLate(day)) {
      expect(way(at(day), forCalicut).waiting).toBe(0);
      day += 1;
    }
    // The coast is still open as the ship lies, and may stay so for some days yet.
    expect(day).toBeLessThan(forecast(at(day), 'closes').earliest);
    expect(way(at(day), forCalicut).waiting).toBe(forecast(at(day), 'opens').latest - day);
    expect(closedSpans(world, at(day), ZONE)[0]).toEqual({
      from: forecast(at(day), 'closes').earliest, to: forecast(at(day), 'opens').latest,
    });
  });

  it('is waited for at a port on the way', () => {
    const state = game('aden', on(1481, 6, 20));
    const byCalicut: Favour = { ...envoy, patron: 'aden', port: 'calicut', lastDay: 900 };
    expect(way(state, byCalicut).waiting).toBeGreaterThan(30);
  });

  it('is not waited for once a course is set, from the moment it is set in port', () => {
    const forCalicut: Favour = { ...deliver, lastDay: 900 };
    // Open as the ship lies, but the voyage would come in after it may have closed.
    let day = on(1481, 4, 20);
    while (way(game('colombo', day), forCalicut).waiting === 0) day += 1;
    const state = game('colombo', day);
    expect(dispatch(state, { type: 'setCourse', destination: at('calicut') }, world).ok).toBe(true);
    expect(state.place).toEqual(at('colombo'));
    const charted = shownVoyageDays(courseDaysLeft(world, state)!);
    expect(way(state, forCalicut)).toMatchObject({ days: charted, waiting: 0 });
    expect(dispatch(state, { type: 'advanceTime', steps: 1 }, world).ok).toBe(true);
    expect(way(state, forCalicut)).toMatchObject({ days: shownVoyageDays(courseDaysLeft(world, state)!), waiting: 0 });
  });

  it('is not waited for by a ship at sea that may set its course there now, and no warning is given', () => {
    const state = Object.assign(game('colombo', on(1486, 7, 4)), { seed: 113 });
    Object.assign(state, { place: { kind: 'sea', position: { longitude: 75.8, latitude: 9 } } });
    // The case in question: the coast is closed, and the chart offers the course all the same.
    expect(isClosed(world, state.seed, ZONE, dayNumber(state, world))).toBe(true);
    const days = charted(state, 'calicut');
    const favour: Favour = { ...deliver, lastDay: dayNumber(state, world) + days + world.patrons.voyageTightDays };
    const found = way(state, favour);
    expect(found).toMatchObject({ days, waiting: 0, fit: 'inTime', spare: world.patrons.voyageTightDays });
    expect(voyageWords(world, state, favour, found)!.late).toBe(false);
  });

  it('is still waited for by a ship at sea that may not set its course there', () => {
    const state = game('colombo', on(1481, 6, 20));
    Object.assign(state, { place: { kind: 'sea', position: { longitude: 70, latitude: 6 } } });
    expect(estimateVoyage(world, state, at('calicut')).ok).toBe(false);
    expect(way(state, { ...deliver, lastDay: 900 }).waiting).toBeGreaterThan(30);
  });

  it('does not stop a ship already on its course there', () => {
    const state = game('colombo', on(1481, 6, 20));
    // Out to sea, where the chart would not now give a course into the closed coast.
    const position = { longitude: 70, latitude: 6 };
    const route = findRoute(world.grid, position, anchorageOf(world, 'calicut'));
    if (!route.ok) throw new Error(route.reason);
    Object.assign(state, { place: { kind: 'sea', position }, course: { ...route.route, sailedKm: 0, destinationPort: 'calicut' } });
    expect(way(state, { ...deliver, lastDay: 900 })).toMatchObject({ waiting: 0, days: shownVoyageDays(courseDaysLeft(world, state)!) });
    state.course = null;
    expect(way(state, { ...deliver, lastDay: 900 }).waiting).toBeGreaterThan(30);
  });
});

describe('the way while a coast is closed', () => {
  // On 1 July the west India coast is closed, and the way round it is longer than the open sea.
  const july = on(1481, 7, 1);
  const from = (port: string, seed: number) => Object.assign(game(port, july), { seed });
  const rice = (patron: string): Favour => ({ ...deliver, patron, lastDay: july + 500 });

  /** Whole days over the open-sea way, which no course could take today. */
  const openSea = (state: GameState, a: string, b: string) => {
    const way = portRoute(world, a, b);
    if (!way.ok) throw new Error(way.reason);
    return shownVoyageDays(usualVoyageDays(world, state.ship, state.seed, way.route, july) - july);
  };

  it.each([['muscat', 'colombo'], ['hormuz', 'colombo'], ['colombo', 'hormuz']])(
    'is the chart’s from %s to %s, round the closed coast', (a, b) => {
      for (const seed of [1, 2, 3]) {
        const state = from(a, seed);
        const days = favourVoyage(world, state, rice(b))!.days;
        expect(days).toBe(charted(state, b));
        expect(days).toBeGreaterThan(openSea(state, a, b) + 2);
      }
    });

  it('is the chart’s for the leg out of an envoy’s way too, and for the leg that follows', () => {
    for (const seed of [1, 2, 3]) {
      const state = from('colombo', seed);
      const out = estimateVoyage(world, state, at('muscat'));
      if (!out.ok) throw new Error(out.reason);
      const there = july + out.days;
      const onward = Object.assign(from('muscat', seed), { step: Math.round(there * stepsPerDay) });
      const back = estimateVoyage(world, onward, at('colombo'));
      if (!back.ok) throw new Error(back.reason);
      const favour: Favour = { ...envoy, patron: 'colombo', port: 'muscat', lastDay: july + 500 };
      const days = favourVoyage(world, state, favour)!.days;
      // The second leg is reckoned from the very hour of arrival, the chart’s from a whole step.
      expect(Math.abs(days - shownVoyageDays(onward.step / stepsPerDay + back.days - july))).toBeLessThanOrEqual(1);
    }
  });

  it('is what is left of a course already set, as the chart counts it', () => {
    const state = from('colombo', 1);
    const way = estimateVoyage(world, state, at('hormuz'));
    if (!way.ok) throw new Error(way.reason);
    Object.assign(state, { course: { ...way.route, sailedKm: 0, destinationPort: 'hormuz' }, place: { kind: 'sea', position: way.route.points[0]! } });
    expect(favourVoyage(world, state, rice('hormuz'))!.days).toBe(shownVoyageDays(courseDaysLeft(world, state)!));
  });
});

describe('the way round closed coasts', () => {
  it('is kept apart for each set of coasts closed', () => {
    const [first] = world.wind.closedZones;
    const box = [[52, 8], [66, 8], [66, 18], [52, 18]] as [number, number][];
    const two = { ...world, wind: { ...world.wind, closedZones: [first!, { ...first!, id: 'open-sea', polygon: box }] } };
    const round = (ids: string[]) => {
      const found = wayRound(two, 'muscat', 'colombo', ids);
      if (!found.ok) throw new Error(found.reason);
      return found.route.lengthKm;
    };
    const alone = (id: string) => {
      const found = wayRound({ ...two }, 'muscat', 'colombo', [id]);
      if (!found.ok) throw new Error(found.reason);
      return found.route.lengthKm;
    };
    expect(alone('open-sea')).not.toBe(alone(first!.id));
    // Asked one after the other of the same world.
    expect([round([first!.id]), round(['open-sea'])]).toEqual([alone(first!.id), alone('open-sea')]);
  });
});

describe('the days shown for one course', () => {
  /** The chart\u2019s figure, rounded here by hand: a day begun counts, the noise of fractions does not. */
  const byHand = (days: number) => Math.ceil(days - 1e-9);
  const patronAt = (port: string) => world.patrons.patrons.find((patron) => patron.port === port);

  /** Whether the list takes the coasts as the chart finds them: it may not know which have truly closed. */
  const sameCoasts = (state: GameState) => world.wind.closedZones.every((zone) => {
    const day = dayNumber(state, world);
    const taken = closedSpans(world, state, zone.id).some(({ from, to }) => from <= day && day < to);
    return taken === isClosed(world, state.seed, zone.id, day);
  });

  it('is the same on the chart and in the favours list, for many ports, days and ships', { timeout: 30_000 }, () => {
    const seen = { compared: 0, roundClosed: 0, partDays: 0, roundedUp: 0 };
    const destinations = world.ports.filter((port) => patronAt(port.id) !== undefined);
    for (const [i, from] of world.ports.entries()) {
      for (const [j, to] of destinations.entries()) {
        if (from.id === to.id) continue;
        for (const [k, day] of [on(1481, 1, 10), on(1481, 4, 2), on(1481, 7, 1), on(1481, 8, 10), on(1481, 11, 20)].entries()) {
          const state = game(from.id, day);
          const part = (i + j + k) % stepsPerDay;
          Object.assign(state, { step: day * stepsPerDay + part, seed: 1 + ((i + k) % 3) });
          const type = world.ships[(j + k) % world.ships.length]!;
          Object.assign(state.ship, { type: type.id, crew: type.crewNeeded, hull: type.sturdiness });
          const estimate = estimateVoyage(world, state, at(to.id));
          if (!estimate.ok || !sameCoasts(state)) continue;
          const way = favourVoyage(world, state, { ...deliver, patron: patronAt(to.id)!.id, lastDay: day + 500 })!;
          // A wait for a coast to open is no part of the chart\u2019s course.
          if (way.waiting > 0) continue;
          const chart = shownVoyageDays(estimate.days);
          expect(chart, `${from.id} to ${to.id}`).toBe(byHand(estimate.days));
          expect(way.days, `${from.id} to ${to.id}, day ${day}+${part}`).toBe(chart);
          expect(way.spare).toBe(500 - chart);
          seen.compared += 1;
          if (part > 0) seen.partDays += 1;
          if (chart !== Math.floor(part / stepsPerDay + estimate.days)) seen.roundedUp += 1;
          const open = portRoute(world, from.id, to.id);
          if (open.ok && estimate.route.lengthKm > open.route.lengthKm + 1) seen.roundClosed += 1;
        }
      }
    }
    expect(seen.compared).toBeGreaterThan(100);
    expect(seen.partDays).toBeGreaterThan(50);
    expect(seen.roundedUp).toBeGreaterThan(50);
    expect(seen.roundClosed).toBeGreaterThan(5);
  });

  it('counts a day begun, and not the noise of adding fractions', () => {
    expect([0, 0.25, 12, 12.000000000001, 12.25].map(shownVoyageDays)).toEqual([0, 1, 12, 12, 13]);
  });

  it('is what both of the chart\u2019s lines use', () => {
    // The proposed course's line is shared by both views; the line under way is the chart's.
    const read = (path: string) => readFileSync(join(import.meta.dirname, '../../src/ui', path), 'utf8');
    expect(read('voyage.ts')).toContain('proposedDistanceWords(estimate.route.lengthKm, estimate.days, after)');
    expect(read('sailing-words.ts')).toContain('about ${dayWords(shownVoyageDays(days))} by the usual winds');
    expect(read('screens/chart.ts')).toContain('dayWords(shownVoyageDays(days))');
  });

  it('is never said to fit when it does not', () => {
    const state = Object.assign(game('colombo'), { step: 3 });
    const { days } = favourVoyage(world, state, deliver)!;
    expect(favourVoyage(world, state, { ...deliver, lastDay: days })).toMatchObject({ fit: 'tight', spare: 0 });
    expect(favourVoyage(world, state, { ...deliver, lastDay: days - 1 })).toMatchObject({ fit: 'late', spare: null });
  });
});

describe('what stands in the way in the port where it is finished', () => {
  const goods: Favour = {
    ...terms, patron: 'calicut', kind: 'houseGoods', good: 'pepper', units: 4, sum: 400, calledElsewhere: true,
  };

  it('is the silver of the sum, while it is short', () => {
    const state = Object.assign(game('calicut'), { silver: 399 });
    expect(favourVoyage(world, state, goods)!.before).toEqual({ kind: 'silver', wanted: 400 });
    state.silver = 400;
    expect(favourVoyage(world, state, goods)!.before).toBeNull();
    // Away from the port there is time to earn it, and nothing is said.
    expect(favourVoyage(world, Object.assign(game('colombo'), { silver: 0 }), goods)!.before).toBeNull();
  });

  it('is the first day, before it has come', () => {
    const early: Favour = { ...deliver, firstDay: 40, lastDay: 65 };
    const state = game('calicut', 39);
    state.cargo['rice'] = 2;
    state.cargoFrom['rice'] = { colombo: 2 };
    expect(favourVoyage(world, state, early)!.before).toEqual({ kind: 'tooSoon' });
    state.step = 40 * stepsPerDay;
    expect(favourVoyage(world, state, early)!.before).toBeNull();
    // Goods still to be bought are said first.
    expect(favourVoyage(world, game('calicut', 39), early)!.before).toMatchObject({ kind: 'goods' });
  });

  it('is not too late for a house’s goods while the quickest way may still be home by the latest last day', () => {
    const away: Favour = { ...goods, calledElsewhere: false, firstDay: null, deadline: 'thisSeason' };
    const turn = comingChanges(world, game('calicut')).find((change) => change.id === 'spring-turn')!;
    const favour: Favour = { ...away, lastDay: turn.day - 1, change: turn.id };
    /** The days of the quickest way out and back, and what may be known of the last day. */
    const on = (day: number) => {
      const state = game('calicut', day);
      const trips = world.ports.filter((port) => port.id !== 'calicut').map((port) =>
        favourVoyage(world, state, { ...envoy, port: port.id, lastDay: 900 })?.days ?? Infinity);
      return { state, quickest: Math.min(...trips), ...favourDeadline(world, state, favour).last };
    };
    let day = turn.day - 90;
    // The first day on which the quickest way would be home after the earliest last day.
    while (day + on(day).quickest <= on(day).earliest) day += 1;
    const { state, quickest, earliest, latest } = on(day);
    expect(day + quickest).toBeGreaterThan(earliest);
    expect(day + quickest).toBeLessThanOrEqual(latest);
    expect(favourVoyage(world, state, favour)).toMatchObject({ days: 0, before: { kind: 'callElsewhere' } });
  });

  it('is too late for a house’s goods once no other port and back fits before the latest last day', () => {
    const state = game('calicut');
    const away = { ...goods, calledElsewhere: false };
    const roundTrips = world.ports.filter((port) => port.id !== 'calicut').map((port) => {
      const envoyThere: Favour = { ...envoy, port: port.id, lastDay: 900 };
      return favourVoyage(world, state, envoyThere)?.days ?? Infinity;
    });
    const quickest = Math.min(...roundTrips);
    expect(quickest).toBeGreaterThan(0);
    expect(favourVoyage(world, state, { ...away, lastDay: quickest })).toMatchObject({ fit: 'inTime', days: 0 });
    expect(favourVoyage(world, state, { ...away, lastDay: quickest - 1 }))
      .toMatchObject({ fit: 'late', days: quickest, spare: null, before: { kind: 'callElsewhere' } });
  });
});
