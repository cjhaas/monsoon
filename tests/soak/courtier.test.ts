// The courtier's rules, each shown on a small state made by hand.

import { describe, expect, it } from 'vitest';
import {
  dispatch, estimateVoyage, favourVoyage, legalCommands, shipType, windForecast, type Command, type Favour, type GameState,
} from '../../src/sim';
import { courtierCourt, makePlayer, windingUp } from '../../tools/soak/players.ts';
import { readSettings } from '../../tools/soak/settings.ts';
import { fixedWorld } from '../rules/fixed-data';
import { newState, travelled } from '../rules/helpers';

const world = fixedWorld();
const settings = readSettings();
const { stepsPerDay } = world.config;
const LIMIT = { timeout: 60_000 };

/** A sound captain lying in a port, with these goods aboard, each bought at the port named. */
function game(port: string, silver: number, cargo: Record<string, [string, number]> = {}): GameState {
  const state = travelled(world, newState(world, 1));
  Object.assign(state, { place: { kind: 'port', port }, silver });
  for (const [good, [origin, units]] of Object.entries(cargo)) {
    state.cargo[good] = units;
    state.cargoFrom[good] = { [origin]: units };
  }
  return state;
}

/** A favour hung on a later change of the wind falls due later: the spring turn, then the coast's closing. */
const terms = (id: number, patron: string, lastDay: number, change = 'spring-turn') => ({
  id, patron, acceptedDay: 0, firstDay: null, lastDay, deadline: 'thisSeason', change, great: false,
}) as const;
const deliver = (id: number, patron: string, good: string, units: number, lastDay = 300, change?: string): Favour =>
  ({ ...terms(id, patron, lastDay, change), kind: 'deliver', good, units, payment: 100 });
const envoy = (id: number, patron: string, port: string, lastDay = 300, change?: string): Favour =>
  ({ ...terms(id, patron, lastDay, change), kind: 'envoy', port, payment: 100, party: 'aboard' });

const view = (state: GameState, w = world) => ({ world: w, state, listed: legalCommands(state, w) });

/** Plays the courtier until it sets a course or the days run out, and gives what it sent. */
function play(state: GameState, days = 20, w = world): Command[] {
  const player = makePlayer('courtier', 1, 'calicut', settings);
  const sent: Command[] = [];
  const end = state.step + days * stepsPerDay;
  while (state.step < end && sent.length < 200) {
    const command = player(view(state, w));
    sent.push(command);
    const result = dispatch(state, command, w);
    if (!result.ok) throw new Error(result.reason);
    if (command.type === 'setCourse') break;
  }
  return sent;
}

const sales = (sent: readonly Command[]) => sent.flatMap((command) => (command.type === 'sell' ? [command] : []));
const courses = (sent: readonly Command[]) =>
  sent.flatMap((command) => (command.type === 'setCourse' && command.destination.kind === 'port' ? [command.destination.port] : []));

describe('goods held for a delivery', () => {
  it('are not sold while it can still be done, however little the silver', LIMIT, () => {
    const state = game('mombasa', 20, { rice: ['mombasa', 8] });
    state.favours = [deliver(1, 'kilwa', 'rice', 8)];
    expect(courtierCourt(settings).court.keep(view(state), 'rice')).toBe(8);
    expect(sales(play(state))).toEqual([]);
    expect(state.cargo['rice']).toBe(8);
  });

  it('are not sold for want of the hands paid off in port', LIMIT, () => {
    // A day from which a full crew is in Kilwa in time, and two hands are not.
    const state = game('colombo', 2000, { rice: ['colombo', 8] });
    const turn = windForecast(world, state).find((entry) => entry.id === 'spring-turn')!;
    state.favours = [deliver(1, 'kilwa', 'rice', 8, turn.earliest - 1)];
    const fit = (crew: number) => favourVoyage(world, { ...state, ship: { ...state.ship, crew } }, state.favours[0]!)!.fit;
    let day = 0;
    while (day < turn.earliest && !(fit(12) !== 'late' && fit(2) === 'late')) state.step = (day += 1) * stepsPerDay;
    expect([fit(12) !== 'late', fit(2)]).toEqual([true, 'late']);
    state.ship.crew = 2;
    expect(courtierCourt(settings).court.keep(view(state), 'rice')).toBe(8);
  });

  it('are sold like any cargo once it is too late', LIMIT, () => {
    const state = game('colombo', 2000, { rice: ['colombo', 8] });
    // Three days short of the turn the favour hangs on, Kilwa cannot be reached before it.
    const turn = windForecast(world, state).find((entry) => entry.id === 'spring-turn')!;
    state.step = (turn.earliest - 3) * stepsPerDay;
    state.favours = [deliver(1, 'kilwa', 'rice', 8, turn.earliest - 1)];
    expect(courtierCourt(settings).court.keep(view(state), 'rice')).toBe(0);
    expect(sales(play(state))[0]).toEqual({ type: 'sell', good: 'rice', quantity: 8 });
  });
});

describe('a hold too full of favour goods to be fed', () => {
  /** A hold with these goods and nothing to eat or drink yet. */
  const laden = (cargo: Record<string, [string, number]>) => {
    const state = game('aden', 5000, cargo);
    Object.assign(state, { food: 0, water: 0 });
    return state;
  };
  /** Two deliveries, of rice (three hold units a unit) and pepper (two). */
  const full = (pepper = 23) => {
    const state = laden({ rice: ['aden', 4], pepper: ['aden', pepper] });
    // Far from any change of the wind, so the ordinary margin of rations.
    state.step = 70 * stepsPerDay;
    state.favours = [deliver(1, 'kilwa', 'rice', 4), deliver(2, 'mombasa', 'pepper', pepper, 320, 'closes:west-india')];
    return state;
  };

  it('gives up the delivery with the latest last day, sells its goods and sails', LIMIT, () => {
    const state = full();
    const sent = play(state);
    expect(sales(sent)).toEqual([{ type: 'sell', good: 'pepper', quantity: 23 }]);
    expect(courses(sent)).toHaveLength(1);
    expect(state.cargo['rice']).toBe(4);
  });

  it('gives up nothing while she can sail with the hands she has', LIMIT, () => {
    // Too full to be fed with a full crew, and not with the two hands aboard.
    const manned = play(full(19));
    expect(sales(manned)).toEqual([{ type: 'sell', good: 'pepper', quantity: 19 }]);
    const state = full(19);
    state.ship.crew = world.upkeep.minimumCrew;
    const sent = play(state);
    expect(sales(sent)).toEqual([]);
    expect(courses(sent)).toHaveLength(1);
    expect(sent.filter((command) => command.type === 'hireCrew')).toEqual([]);
  });

  it('gives up both where the same units count for two', LIMIT, () => {
    const state = laden({ rice: ['aden', 19] });
    state.favours = [deliver(1, 'kilwa', 'rice', 19), deliver(2, 'mombasa', 'rice', 19, 320, 'closes:west-india')];
    const sent = play(state);
    expect(sales(sent)).toEqual([{ type: 'sell', good: 'rice', quantity: 19 }]);
    expect(courses(sent)).toHaveLength(1);
  });

  it('gives up only the favours whose goods are sold', LIMIT, () => {
    const state = laden({ rice: ['aden', 4], pepper: ['aden', 23] });
    // Looked at in turn: the first rice, which frees nothing by itself, and then the pepper.
    state.favours = [
      deliver(1, 'malindi', 'rice', 4), deliver(2, 'mombasa', 'pepper', 23),
      deliver(3, 'kilwa', 'rice', 4, 300, 'closes:west-india'),
    ];
    const { court, heed } = courtierCourt(settings);
    expect(court.relieve(view(state))).toEqual({ type: 'sell', good: 'pepper', quantity: 23 });
    heed(null);
    state.favours = state.favours.filter((favour) => favour.id === 3);
    expect(court.keep(view(state), 'rice')).toBe(4);
  });

  it('does not take on a delivery that would not fit with those held', LIMIT, () => {
    const asked = (units: number) => {
      const state = game('calicut', 1_000_000);
      state.favours = [deliver(1, 'kilwa', 'rice', 8)];
      Object.assign(state.patrons['calicut']!, {
        offer: { ...deliver(2, 'calicut', 'rice', units), acceptBy: 25 }, offerUntil: 30,
      });
      return courtierCourt(settings).court.business(view(state));
    };
    expect(asked(2)).toEqual({ type: 'acceptFavour' });
    expect(asked(11)).not.toEqual({ type: 'acceptFavour' });
  });
});

describe('a favour taken on is worked', () => {
  it('takes the errand due soonest first', LIMIT, () => {
    const errands = (first: string, second: string) => {
      const state = game('mogadishu', 5000);
      state.step = 40 * stepsPerDay;
      state.favours = [envoy(1, 'mombasa', 'malindi', 700, first), envoy(2, 'kilwa', 'mombasa', 700, second)];
      return courtierCourt(settings).court.errand(view(state));
    };
    expect(errands('spring-turn', 'closes:west-india')).toEqual({ ports: ['malindi', 'mombasa'] });
    expect(errands('closes:west-india', 'spring-turn')).toEqual({ ports: ['mombasa', 'malindi'] });
  });

  it('sails on an errand in a season a trader would wait out', LIMIT, () => {
    // A day on which the wind to Mombasa is slower than the season trader accepts.
    const slow = (state: GameState) => {
      const way = estimateVoyage(world, state, { kind: 'port', port: 'mombasa' });
      const { baseSpeed } = shipType(world, state.ship);
      const { slowestAccepted, shortVoyageDays } = settings.seasonTrader;
      return way.ok && way.days > shortVoyageDays && way.days > (way.route.lengthKm / baseSpeed) * slowestAccepted;
    };
    const state = game('calicut', 50_000);
    // A hold with room for the food and water of a slow passage in one leg.
    const roomy = { ...world, ships: world.ships.map((ship) => (ship.id === state.ship.type ? { ...ship, holdSpace: 600 } : ship)) };
    let day = 0;
    while (day < 365 && !slow(state)) state.step = (day += 1) * stepsPerDay;
    expect(slow(state)).toBe(true);
    // Due late enough that there is time for it.
    state.favours = [envoy(1, 'calicut', 'mombasa', day + 300, 'opens:west-india')];
    expect(courses(play(state, 20, roomy))).toEqual(['mombasa']);
  });

  it('goes by a port between when the house is too far to be fed to', LIMIT, () => {
    const errand = (hold: number) => {
      const state = game('aden', 5000, { rice: ['aden', 2] });
      state.step = 40 * stepsPerDay;
      state.favours = [deliver(1, 'malindi', 'rice', 2, 700)];
      const small = { ...world, ships: world.ships.map((ship) => (ship.id === state.ship.type ? { ...ship, holdSpace: hold } : ship)) };
      return courtierCourt(settings).court.errand({ world: small, state, listed: legalCommands(state, small) });
    };
    expect(errand(60)).toEqual({ ports: ['malindi'] });
    expect(errand(30)).toEqual({ ports: ['mogadishu'] });
  });

  it('moves on from a port where it has lain too long, to one with a patron', LIMIT, () => {
    const state = game('goa', 5000);
    const { court, heed } = courtierCourt(settings);
    heed(0);
    state.step = (settings.courtier.idleDays - 1) * stepsPerDay;
    expect(court.wander(view(state))).toEqual([]);
    heed(null);
    state.step = settings.courtier.idleDays * stepsPerDay;
    const ports = court.wander(view(state));
    expect(world.patrons.patrons.map((patron) => patron.port)).toContain(ports[0]);
  });
});

describe('winding up', () => {
  it('pays a house what it holds silver for before retiring, if it is the courtier', LIMIT, () => {
    const state = game('kilwa', 5000);
    state.favours = [{ ...terms(1, 'kilwa', 300), kind: 'houseGoods', good: 'ivory', units: 5, sum: 900, calledElsewhere: true }];
    expect(windingUp(view(state), true)).toEqual({ type: 'completeFavour', favour: 1 });
    expect(windingUp(view(state))).toEqual({ type: 'retire' });
  });
});
