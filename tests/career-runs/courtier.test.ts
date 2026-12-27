// The courtier's rules, each shown on a small state made by hand.

import { describe, expect, it } from 'vitest';
import {
  dispatch, estimateVoyage, favourDeadline, favourVoyage, legalCommands, mouths, portRoute, shipType, suppliers, toDayNumber, usualDay, usualVoyageDays, windForecast,
  type Command, type Favour, type GameState,
} from '../../src/sim';
import { courtierCourt, makePlayer, windingUp } from '../../tools/career-runs/players.ts';
import { readSettings } from '../../tools/career-runs/settings.ts';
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

const portsOf = (steps: readonly ({ stay: true } | { ports: string[] })[]) =>
  steps.flatMap((step) => ('ports' in step ? step.ports : []));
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
  /** Two deliveries, of rice (three hold units a unit) and pepper (two). 24 pepper fill the hold. */
  const full = (pepper = 24) => {
    const state = laden({ rice: ['aden', 4], pepper: ['aden', pepper] });
    // Far from any change of the wind, so the ordinary margin of rations.
    state.step = 70 * stepsPerDay;
    state.favours = [deliver(1, 'kilwa', 'rice', 4), deliver(2, 'mombasa', 'pepper', pepper, 320, 'closes:west-india')];
    return state;
  };

  it('gives up the delivery with the latest last day, sells its goods and sails', LIMIT, () => {
    const state = full();
    const sent = play(state);
    expect(sales(sent)).toEqual([{ type: 'sell', good: 'pepper', quantity: 24 }]);
    expect(courses(sent)).toHaveLength(1);
    expect(state.cargo['rice']).toBe(4);
  });

  it('pays off hands and gives up nothing where fewer can be fed', LIMIT, () => {
    const state = full(19);
    const crew = state.ship.crew;
    const sent = play(state);
    expect(sales(sent)).toEqual([]);
    expect(sent.some((command) => command.type === 'dismissCrew')).toBe(true);
    expect(courses(sent)).toHaveLength(1);
    expect(state.ship.crew).toBeLessThan(crew);
  });

  it('sails with the most hands who can be fed where her crew cannot', LIMIT, () => {
    const state = laden({});
    const small = { ...world, ships: world.ships.map((ship) => (ship.id === state.ship.type ? { ...ship, holdSpace: 10 } : ship)) };
    state.step = 70 * stepsPerDay;
    const crew = state.ship.crew;
    expect(courses(play(state, 1, small))).toHaveLength(1);
    expect(state.ship.crew).toBeLessThan(crew);
    expect(state.ship.crew).toBeGreaterThanOrEqual(world.upkeep.minimumCrew);
  });

  it('looks again at a favour she gave up, and does not buy back its goods where she gave it up', LIMIT, () => {
    const state = full();
    const [here, other] = suppliers(world, { port: 'mombasa' }, 'pepper') as [string, string];
    state.place = { kind: 'port', port: here };
    state.cargoFrom['pepper'] = { [here]: 24 };
    const { court, heed } = courtierCourt(settings);
    const sale = court.relieve(view(state))!;
    expect(sale).toEqual({ type: 'sell', good: 'pepper', quantity: 24 });
    dispatch(state, sale, world);
    heed(null);
    const roomy = { ...world, ships: world.ships.map((ship) => (ship.id === state.ship.type ? { ...ship, holdSpace: 600 } : ship)) };
    const keys = court.errand({ world: roomy, state, listed: legalCommands(state, roomy) }).map((step) => step.key);
    // Still worked, after the one not given up.
    expect(keys).toEqual(['favour 1', 'favour 2']);
    const pepper = (port: string) => {
      const there = { ...state, place: { kind: 'port', port } as const, silver: 100_000 };
      heed(null);
      return court.mustBuy({ world: roomy, state: there, listed: legalCommands(there, roomy) }).some((buy) => buy.good === 'pepper');
    };
    expect(pepper(other)).toBe(true);
    // At the port where she gave it up the goods stay ashore.
    expect(pepper(here)).toBe(false);
  });

  it('gives up both where the same units count for two', LIMIT, () => {
    const state = laden({ rice: ['aden', 20] });
    state.favours = [deliver(1, 'kilwa', 'rice', 20), deliver(2, 'mombasa', 'rice', 20, 320, 'closes:west-india')];
    const sent = play(state);
    expect(sales(sent)).toEqual([{ type: 'sell', good: 'rice', quantity: 20 }]);
    expect(courses(sent)).toHaveLength(1);
  });

  it('gives up only the favours whose goods are sold', LIMIT, () => {
    const state = laden({ rice: ['aden', 4], pepper: ['aden', 24] });
    // Looked at in turn: the first rice, which frees nothing by itself, and then the pepper.
    state.favours = [
      deliver(1, 'malindi', 'rice', 4), deliver(2, 'mombasa', 'pepper', 24),
      deliver(3, 'kilwa', 'rice', 4, 300, 'closes:west-india'),
    ];
    const { court, heed } = courtierCourt(settings);
    expect(court.relieve(view(state))).toEqual({ type: 'sell', good: 'pepper', quantity: 24 });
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
      return portsOf(courtierCourt(settings).court.errand(view(state)));
    };
    expect(errands('spring-turn', 'closes:west-india')).toEqual(['malindi', 'mombasa']);
    expect(errands('closes:west-india', 'spring-turn')).toEqual(['mombasa', 'malindi']);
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
      return portsOf(courtierCourt(settings).court.errand({ world: small, state, listed: legalCommands(state, small) }));
    };
    expect(errand(60)).toEqual(['malindi']);
    expect(errand(30)).toEqual(['mogadishu']);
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

/** A day of the game on which nothing is near a change of the wind, and a step for it. */
const onDay = (state: GameState, day: number) => {
  state.step = day * stepsPerDay;
  return state;
};

/**
 * A favour hangs on a change of the wind, which is only forecast: this moves the game to the
 * day from which its last day, or its first, is so many days off at the soonest.
 */
function dueIn(state: GameState, favour: Favour, days: number, end: 'first' | 'last' = 'last'): GameState {
  for (let day = 0; day < 400; day += 1) {
    const due = favourDeadline(world, onDay(state, day), favour)[end];
    if (due !== null && due.earliest - day === days) return state;
  }
  throw new Error(`no day from which the favour is ${days} days off`);
}

describe('a house kept in reach', () => {
  /** Rice for Kilwa aboard in Aden, due some `spare` days after she could be in by the straight way. */
  const bound = (spare: number) => {
    const state = game('aden', 5000, { rice: ['aden', 2] });
    const favour = deliver(1, 'kilwa', 'rice', 2, 1000);
    state.favours = [favour];
    // The passage and the forecast both change with the day: look for one on which they agree.
    for (let day = 0; day < 400; day += 1) {
      const way = estimateVoyage(world, onDay(state, day), { kind: 'port', port: 'kilwa' });
      if (!way.ok) continue;
      const days = Math.ceil(way.days);
      const over = favourDeadline(world, state, favour).last.earliest - day - days - spare;
      if (over >= 0 && over <= 3) return { state, days };
    }
    throw new Error(`no day with ${spare} days to spare`);
  };
  const allowed = (state: GameState, port: string) => courtierCourt(settings).court.inReach(view(state))(port);

  it('refuses a voyage that puts the house out of reach', LIMIT, () => {
    const { state } = bound(40);
    expect(allowed(state, 'kilwa')).toBe(true);
    expect(allowed(state, 'cambay')).toBe(false);
  });

  it('still bounds the voyage when the favour is inside the days to spare', LIMIT, () => {
    const { state } = bound(3);
    const later = { ...state, favours: [deliver(1, 'kilwa', 'rice', 2, 1000, 'closes:west-india')] };
    // Ports she could call at and still go on to Kilwa, were the favour due much later.
    const calls = world.ports.map((port) => port.id).filter((port) => port !== 'aden' && port !== 'kilwa' && allowed(later, port));
    expect(calls.length).toBeGreaterThan(0);
    expect(allowed(state, 'kilwa')).toBe(true);
    expect(calls.filter((port) => allowed(state, port))).toEqual([]);
  });

  it('counts the wait to get into a closed port on the way', LIMIT, () => {
    const sailed = (from: string, to: string, day: number) => {
      const route = portRoute(world, from, to);
      if (!route.ok) throw new Error(route.reason);
      return Math.ceil(usualVoyageDays(world, newState(world, 1).ship, 1, route.route, day));
    };
    // A hold with room for the food and water of any passage.
    const roomy = { ...world, ships: world.ships.map((ship) => ({ ...ship, holdSpace: 900 })) };
    let found = 0;
    for (const { id: house, port: home } of world.patrons.patrons) {
      if (home === 'colombo' || home === 'calicut' || home === 'cochin' || home === 'cambay') continue;
      for (let date = 16; date < 55; date += 3) {
        const state = game('colombo', 50_000, { rice: ['colombo', 2] });
        const day = usualDay(world, 1481, { month: 6, day: 1 }) + date;
        onDay(state, day);
        // Due before the coast opens, so nothing that calls behind it can be in time.
        const favour = deliver(1, house, 'rice', 2, day + 500, 'opens:west-india');
        state.favours = [favour];
        const left = favourDeadline(world, state, favour).last.earliest - day;
        const there = sailed('colombo', 'calicut', day);
        // By a reckoning that forgets the closed coast it would be in time.
        if (there + sailed('calicut', home, day + there) > left - world.patrons.voyageTightDays - 3) continue;
        if (sailed('colombo', home, day) > left - world.patrons.voyageTightDays) continue;
        found += 1;
        const reach = courtierCourt(settings).court.inReach({ world: roomy, state, listed: legalCommands(state, roomy) });
        expect([house, date, reach('calicut')]).toEqual([house, date, false]);
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('keeps the days to spare for the voyage there and on to the house', LIMIT, () => {
    const { state, days } = bound(45);
    const left = favourDeadline(world, state, state.favours[0]!).last.earliest - state.step / stepsPerDay;
    /** A call that leaves her in time, but only just. */
    const whole = (port: string) => {
      const out = estimateVoyage(world, state, { kind: 'port', port });
      if (!out.ok) return Infinity;
      const there = { ...state, step: state.step + Math.ceil(out.days) * stepsPerDay, place: { kind: 'port', port } as const };
      const on = estimateVoyage(world, there, { kind: 'port', port: 'kilwa' });
      return on.ok ? Math.ceil(out.days) + Math.ceil(on.days) : Infinity;
    };
    const call = world.ports.map((port) => port.id)
      .find((port) => port !== 'aden' && port !== 'kilwa' && whole(port) >= days && whole(port) < left - 2)!;
    expect(call).toBeDefined();
    const allowedWith = (tight: number) => {
      const spared = { ...world, patrons: { ...world.patrons, voyageTightDays: tight } };
      return courtierCourt(settings).court.inReach({ world: spared, state, listed: legalCommands(state, spared) })(call);
    };
    expect(allowedWith(0)).toBe(true);
    // With more days to spare asked than the call would leave.
    expect(allowedWith(left - whole(call) + 1)).toBe(false);
  });

  it('counts the wait for a closed coast', LIMIT, () => {
    const waiting = (change: string) => {
      const state = game('colombo', 5000, { rice: ['colombo', 2] });
      // The first day of July, with the west coast of India closed.
      onDay(state, usualDay(world, 1481, { month: 7, day: 1 }));
      state.favours = [deliver(1, 'calicut', 'rice', 2, state.step / stepsPerDay + 500, change)];
      return courtierCourt(settings).court.waiting(view(state));
    };
    // Calicut is a few days off by sea, and nothing can go in before the coast opens.
    expect(waiting('opens:west-india')).toBe(false);
    expect(waiting('closes:west-india')).toBe(true);
  });

  it('pays off down to a crew only if it is still in time with them', LIMIT, () => {
    const ports = (spare: number) => {
      const { state } = bound(spare);
      const few = { ...state, ship: { ...state.ship, crew: world.upkeep.minimumCrew } };
      return portsOf(courtierCourt(settings).court.errand(view(few), 'favour 1'));
    };
    // With two hands the passage is much slower than the figure for a full crew.
    expect(ports(2)).toEqual([]);
    expect(ports(120)).toEqual(['kilwa']);
  });
});

describe('a first day', () => {
  /** Rice aboard in Calicut for Calicut, not to be handed over for `first` days at the soonest. */
  const early = (first: number) => {
    const state = game('calicut', 5000, { rice: ['aden', 2] });
    const favour: Favour = { ...deliver(1, 'calicut', 'rice', 2, 1060), deadline: 'firstArrivals', firstDay: 1000 };
    state.favours = [favour];
    return dueIn(state, favour, first, 'first');
  };

  it('keeps her from a voyage that would bring her back late for it', LIMIT, () => {
    // In the house's port with the first day all but come, she goes nowhere.
    expect(courtierCourt(settings).court.inReach(view(early(5)))('cochin')).toBe(false);
    const state = early(40);
    const allowed = courtierCourt(settings).court.inReach(view(state));
    const there = (port: string) => {
      const out = estimateVoyage(world, state, { kind: 'port', port });
      return out.ok ? out.days : Infinity;
    };
    // Too far to go and come back before the first day, though not before the last.
    expect(2 * there('aden')).toBeGreaterThan(40 - world.patrons.voyageTightDays);
    expect(allowed('aden')).toBe(false);
  });

  it('keeps her in the port once it is near', LIMIT, () => {
    const sent = play(early(Math.min(20, settings.courtier.waitFirstDays)), 1);
    expect(sent.filter((command) => command.type === 'setCourse')).toEqual([]);
    expect(sent).toContainEqual({ type: 'sleep' });
  });
});

describe('a favour gone late in port', () => {
  it('has its goods sold where she is', LIMIT, () => {
    const state = game('colombo', 2000, { rice: ['colombo', 8] });
    const turn = windForecast(world, state).find((entry) => entry.id === 'spring-turn')!;
    state.favours = [deliver(1, 'kilwa', 'rice', 8, turn.earliest - 1)];
    const player = makePlayer('courtier', 1, 'calicut', settings);
    // Past the sale on coming in and on with her plans, the rice kept.
    for (let turn = 0; turn < 2; turn += 1) expect(player(view(state)).type).not.toBe('sell');
    onDay(state, turn.earliest - 3);
    expect(player(view(state))).toEqual({ type: 'sell', good: 'rice', quantity: 8 });
  });
});

describe('moving on', () => {
  it('leaves even when every port was traded at lately, for the patron port longest ago', LIMIT, () => {
    const state = game('goa', 5000);
    const { court, heed } = courtierCourt(settings);
    heed(0);
    state.step = settings.courtier.idleDays * stepsPerDay;
    const today = settings.courtier.idleDays;
    state.lastTradeDay = Object.fromEntries(world.ports.map(({ id }) => [id, today - 5]));
    state.lastTradeDay['aden'] = today - 50;
    expect(court.wander(view(state))[0]).toBe('aden');
  });
});

describe('a house owed near the end of the career', () => {
  const owing = () => {
    const state = game('aden', 5000);
    onDay(state, toDayNumber(settings.endDate, world.config.startDate) - 45);
    state.patrons['kilwa']!.debt = 900;
    return state;
  };

  it('is sailed to, and kept in reach and in silver', LIMIT, () => {
    const state = owing();
    const { court } = courtierCourt(settings);
    expect(court.errand(view(state))).toContainEqual(expect.objectContaining({ key: 'pay kilwa', ports: ['kilwa'] }));
    expect(court.inReach(view(state))('cambay')).toBe(false);
    expect(court.reserve(world, state)).toBe(900);
  });
});

describe('food and water', () => {
  /** What is bought for the first voyage, and for how many mouths and days at sea. */
  const provisions = (state: GameState) => {
    Object.assign(state, { food: 0, water: 0 });
    const player = makePlayer('courtier', 1, 'calicut', settings);
    let bought = { food: 0, water: 0 };
    for (let turn = 0; turn < 50; turn += 1) {
      const command = player(view(state));
      if (command.type === 'buySupplies') bought = command;
      if (command.type === 'setCourse') {
        const way = estimateVoyage(world, state, command.destination);
        if (!way.ok) throw new Error(way.reason);
        return { food: bought.food, days: way.days, fed: mouths(world, state) };
      }
      const result = dispatch(state, command, world);
      if (!result.ok) throw new Error(result.reason);
    }
    throw new Error('no voyage');
  };
  const wanted = (days: number, share: number, extra: number, fed: number) =>
    Math.ceil(days * (1 + share) + extra) * fed * world.upkeep.foodPerCrewPerDay;
  const { supplyMarginFraction, supplyExtraDays, changeMarginFraction, changeExtraDays } = settings.courtier;
  const errandFrom = (day: number) => {
    const state = onDay(game('mogadishu', 50_000), day);
    state.favours = [envoy(1, 'mombasa', 'malindi', day + 300, 'autumn-turn')];
    return state;
  };

  it('has her own wider margin near a change of the wind, and feeds an envoy\u2019s party', LIMIT, () => {
    expect(changeMarginFraction).toBeGreaterThan(supplyMarginFraction);
    const near = provisions(errandFrom(usualDay(world, 1481, world.wind.turns.spring)));
    expect(near.fed).toBe(12 + world.patrons.envoyPartySize);
    expect(near.food).toBe(wanted(near.days, changeMarginFraction, changeExtraDays, near.fed));
    const far = provisions(errandFrom(usualDay(world, 1481, { month: 1, day: 15 })));
    expect(far.food).toBe(wanted(far.days, supplyMarginFraction, supplyExtraDays, far.fed));
  });
});

describe('the scripted trader\u2019s cargo', () => {
  /** What she loads at Calicut, when elsewhere pepper pays well and gold, not sold there, pays this. */
  function loaded(goldSells: number): Command[] {
    const state = game('calicut', 3000);
    for (const { id } of world.ports) {
      const prices = Object.fromEntries(Object.entries(state.ledger['calicut']!.prices).map(([good, price]) => [
        good, good === 'gold' ? { ...price, sell: goldSells } : good === 'pepper' ? { ...price, sell: price.sell * 3 } : price,
      ]));
      if (id !== 'calicut') state.ledger[id] = { ...state.ledger['calicut']!, prices, before: null };
    }
    const player = makePlayer('ledger-trader', 1, 'calicut', settings);
    const bought: Command[] = [];
    for (let sent = 0; sent < 50; sent += 1) {
      const command = player(view(state));
      if (command.type === 'buy') bought.push(command);
      const result = dispatch(state, command, world);
      expect(result.ok ? '' : result.reason).toBe('');
      if (command.type === 'setCourse') break;
    }
    return bought;
  }

  it('is planned only from what the port sells, however well another good would pay', LIMIT, () => {
    const without = loaded(0);
    expect(without).toContainEqual(expect.objectContaining({ good: 'pepper' }));
    // Gold at a fortune would take the silver and the room in her plan, were it weighed at all.
    expect(loaded(100_000)).toEqual(without);
  });
});
