// No favor that the closed season forbids (the owner's note 15): an offer is made only if it
// can be met with a closed coast waited for until the latest day it is forecast to open.

import { describe, expect, it } from 'vitest';
import {
  closedSpans, coastInTheWay, drawOffer, fairSuppliers, formatDate, fromDayNumber, portRoute, shipType, suppliers,
  toDayNumber, usualVoyageDays, type Favour, type GameState, type Offer,
} from '../../src/sim';
import { coastWords } from '../../src/ui/audience-words';
import { newState, testWorld, travelled } from './helpers';

const world = testWorld();
const { stepsPerDay, startDate } = world.config;
const on = (month: number, day: number) => toDayNumber({ year: 1482, month, day }, startDate);
const patron = (id: string) => world.patrons.patrons.find((entry) => entry.id === id)!;

function game(port: string, day: number, seed = 17): GameState {
  return Object.assign(travelled(world, newState(world, seed)), {
    place: { kind: 'port', port }, step: day * stepsPerDay, silver: 5000,
  });
}

const limitOf = (today: number, lastDay: number) => today + Math.floor(world.patrons.fitShare * (lastDay - today) + 1e-9);

/** The day the captain is home: out now, waiting off the coast until its latest opening, and back. */
function home(state: GameState, supplier: string, port: string): number {
  const type = shipType(world, state.ship);
  const ship = { type: type.id, hull: type.sturdiness, crew: type.crewNeeded };
  const days = (from: string, to: string, leaving: number) => {
    const way = portRoute(world, from, to);
    if (!way.ok) throw new Error(way.reason);
    return usualVoyageDays(world, ship, state.seed, way.route, leaving);
  };
  const now = state.step / stepsPerDay;
  const opening = closedSpans(world, state, 'west-india')[0]!.to;
  const there = Math.max(now + days(port, supplier, now), opening);
  return there + days(supplier, port, there);
}

describe('the delivery of pepper offered at Hormuz in late June', () => {
  /** The replay: seed 17, 22 June 1482, as found by search. */
  const replay = () => {
    const state = game('hormuz', on(6, 22));
    return { state, offer: drawOffer(world, structuredClone(state), patron('hormuz')) as Offer };
  };

  it('can be met by sailing at once and waiting for the coast', () => {
    const { state, offer } = replay();
    expect(offer).toMatchObject({ kind: 'deliver', good: 'pepper' });
    const today = on(6, 22);
    const best = Math.min(...suppliers(world, patron('hormuz'), 'pepper').map((port) => home(state, port, 'hormuz')));
    expect(Math.floor(best)).toBeLessThanOrEqual(limitOf(today, offer.lastDay));
  });

  it('is said at the audience to run into the closed coast, with the forecast opening', () => {
    const { state, offer } = replay();
    const inTheWay = coastInTheWay(world, state, offer)!;
    expect(inTheWay).toMatchObject({ coast: 'West coast of India', closed: true });
    // The earliest and the latest day forecast, not one day of the two.
    expect(inTheWay.opens.earliest).toBeLessThan(inTheWay.opens.latest);
    const dayMonth = (day: number) => formatDate(fromDayNumber(day, startDate)).split(' ').slice(0, 2);
    const [from, to] = [dayMonth(inTheWay.opens.earliest), dayMonth(inTheWay.opens.latest)];
    const span = from[1] === to[1] ? `${from[0]} and ${to.join(' ')}` : `${from.join(' ')} and ${to.join(' ')}`;
    expect(coastWords(world, inTheWay)).toBe(`The west coast of India is closed: it should open between ${span}.`);
  });

  it('says nothing of a coast in the open season, or where an open port serves', () => {
    const winter = game('hormuz', on(1, 10));
    expect(coastInTheWay(world, winter, { ...replay().offer })).toBeNull();
    const summer = game('hormuz', on(6, 22));
    const ivory: Offer = { ...replay().offer, good: 'ivory' } as Offer;
    expect(coastInTheWay(world, summer, ivory)).toBeNull();
  });

  it('tells of a coast that will be closed on arrival', () => {
    const may = game('hormuz', on(5, 28));
    const found = coastInTheWay(world, may, replay().offer)!;
    expect(found.closed).toBe(false);
    expect(coastWords(world, found))
      .toMatch(/^The west coast of India will be closed when you get there: it should open between \d+( August| September)? and \d+ (August|September)\.$/);
  });

  it('gives one date where the opening is known', () => {
    const { state, offer } = replay();
    const inTheWay = coastInTheWay(world, state, offer)!;
    const day = on(8, 25);
    expect(coastWords(world, { ...inTheWay, opens: { earliest: day, latest: day } }))
      .toBe('The west coast of India is closed: it opens on 25 August.');
  });
});

describe('a favor held behind a closed coast', () => {
  const held = (state: GameState, job: Record<string, unknown>) => ({
    id: 1, acceptedDay: 0, patron: 'hormuz', great: false, deadline: 'thisSeason', change: 'autumn-turn',
    firstDay: null, lastDay: on(12, 1), standing: 6, ...job,
  }) as unknown as Favour;
  const pepper = { kind: 'deliver', good: 'pepper', units: 2, payment: 100 };

  it('is said to be stopped by it while it is shut or will be on arrival, and not when open', () => {
    const june = game('hormuz', on(6, 22));
    expect(coastInTheWay(world, june, held(june, pepper))).toMatchObject({ coast: 'West coast of India', closed: true });
    const may = game('hormuz', on(5, 28));
    expect(coastInTheWay(world, may, held(may, pepper))).toMatchObject({ closed: false });
    const winter = game('hormuz', on(1, 10));
    expect(coastInTheWay(world, winter, held(winter, pepper))).toBeNull();
  });

  it('is not stopped once the goods are aboard and the house is in open water', () => {
    const june = game('hormuz', on(6, 22));
    june.cargo['pepper'] = 2;
    expect(coastInTheWay(world, june, held(june, pepper))).toBeNull();
  });

  it('is stopped from taking home goods aboard to a house behind the coast', () => {
    const june = game('hormuz', on(6, 22));
    june.cargo['pepper'] = 2;
    expect(coastInTheWay(world, june, held(june, { ...pepper, patron: 'calicut' }))).toMatchObject({ closed: true });
  });
});

describe('a favor the closed season forbids', () => {
  it('is not offered with a last day before the coast can be counted open and the ship home', () => {
    // From Colombo the coast is near: a start on the usual opening day would promise too much.
    const state = game('colombo', on(6, 10));
    const today = on(6, 10);
    const opening = closedSpans(world, state, 'west-india')[0]!.to;
    const ask = (lastDay: number) => fairSuppliers(world, state, { patron: 'colombo', good: 'pepper', units: 2, lastDay });
    let lastDay = today + 20;
    while (ask(lastDay).length === 0) lastDay += 1;
    expect(limitOf(today, lastDay)).toBeGreaterThanOrEqual(opening + 1);
  });

  it('is still offered where it can be met in the open season', () => {
    const state = game('hormuz', on(1, 10));
    expect(fairSuppliers(world, state, { patron: 'hormuz', good: 'pepper', units: 4, lastDay: on(6, 1) })).not.toEqual([]);
  });
});
