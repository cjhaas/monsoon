import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { closedSpans,
  buildWorld, checkInvariants, closedSeason, comingChanges, deadlineFor, dispatch, estimateVoyage, fairSuppliers,
  fromDayNumber, fromSave, hashState, legalCommands, offerFault, standingBand, standingOffer, supplyCap, toDayNumber,
  suppliers, tileAt, toSave, turnDays, type Command, type Favour, type GameState, type Offer as AnyOffer, type SimEvent, type World,
} from '../../src/sim';
import { newState, rawData, testWorld, travelled } from './helpers';
import { everywhereSold, fixedPatrons, fixedWorld, onlyKinds } from './fixed-data';

// This file is about deliveries: the other kinds are in favour-kinds.test.ts.
const world = onlyKinds(everywhereSold(fixedWorld(), ['mombasa', 'malindi']), 'deliver');
/** The same with each good sold only where it comes from. */
const sourced = onlyKinds(fixedWorld(), 'deliver');
type Offer = Extract<AnyOffer, { kind: 'deliver' }>;
const { stepsPerDay, startDate } = world.config;

const at = (port: string) => ({ kind: 'port', port }) as const;
const atSea = { kind: 'sea', position: { longitude: 65, latitude: 10 } } as const;
const today = (state: GameState) => Math.floor(state.step / stepsPerDay);
const dayOf = (month: number, day: number, year = 1481) => toDayNumber({ year, month, day }, startDate);
const retuned = (patrons: Partial<World['patrons']>): World => ({ ...world, patrons: { ...world.patrons, ...patrons } });

/** A rich captain in a port, on a day. */
function game(port = 'calicut', day = 0, seed = 1): GameState {
  return Object.assign(travelled(world, newState(world, seed)), { place: at(port), step: day * stepsPerDay, silver: 1_000_000 });
}

function accepted(state: GameState, command: Command, w = world): SimEvent[] {
  const result = dispatch(state, command, w);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(w, state)).toEqual([]);
  return result.events;
}

function refused(state: GameState, command: Command, w = world): string {
  const before = hashState(state);
  const result = dispatch(state, command, w);
  if (result.ok) throw new Error('the command was done');
  expect(hashState(state)).toBe(before);
  return result.reason;
}

/** A world where food and water take next to no room, so the hold share alone sizes a favour. */
const roomy = (w: World): World => ({ ...w, upkeep: { ...w.upkeep, foodRationsPerHoldUnit: 1e6, waterRationsPerHoldUnit: 1e6 } });

const ask = { type: 'askAudience' } as const;
const accept = { type: 'acceptFavour' } as const;
const decline = { type: 'declineFavour' } as const;
const complete = (favour = 1) => ({ type: 'completeFavour', favour }) as const;
const sleep = { type: 'sleep' } as const;

/** Puts the captain in another ship, sound. */
function board(state: GameState, ship: string): void {
  state.ship.type = ship;
  state.ship.hull = world.ships.find((entry) => entry.id === ship)!.sturdiness;
}

function asked(state: GameState, w = world): Offer | null {
  const [event, ...rest] = accepted(state, ask, w);
  // A first audience of one Favoured also brings the title.
  expect(rest.filter((each) => each.type !== 'titleGiven')).toEqual([]);
  if (event?.type !== 'audience') throw new Error('no audience');
  if (event.offer !== null && event.offer.kind !== 'deliver') throw new Error(`asked for ${event.offer.kind}`);
  return event.offer;
}

/** An offer of our own making, put where a patron's would be. */
function offered(state: GameState, patron: string, fields: Partial<Offer> = {}): Offer {
  const offer: Offer = {
    patron, kind: 'deliver', good: 'rice', units: 5, firstDay: null, lastDay: today(state) + 100,
    deadline: 'thisSeason', change: 'spring-turn', great: false, payment: 312,
    acceptBy: Math.min(today(state) + 29, fields.lastDay ?? today(state) + 100), ...fields,
  };
  Object.assign(state.patrons[patron]!, { offer, offerUntil: today(state) + 30 });
  return offer;
}

/** Puts goods aboard, bought at a port. */
function stow(state: GameState, good: string, units: number, origin = 'unknown'): void {
  state.cargo[good] = units;
  state.cargoFrom[good] = units > 0 ? { [origin]: units } : {};
}

/** A favour taken on in the patron's port. */
function held(state: GameState, patron: string, fields: Partial<Offer> = {}): void {
  state.place = at(patron);
  offered(state, patron, fields);
  accepted(state, accept);
}

const sleepUntil = (state: GameState, day: number) => {
  const events: SimEvent[] = [];
  while (today(state) < day) events.push(...accepted(state, sleep));
  return events;
};

describe('an audience', () => {
  it('takes no time, and draws an offer that stands and is not redrawn by asking again', () => {
    const state = game();
    const offer = asked(state);
    expect(offer).not.toBeNull();
    expect([state.step, state.patrons.calicut!.offerUntil]).toEqual([0, 30]);
    const after = hashState(state);
    expect(asked(state)).toEqual(offer);
    expect(hashState(state)).toBe(after);
    sleepUntil(state, 29);
    const random = { ...state.random };
    expect(asked(state)).toEqual(offer);
    expect(state.random).toEqual(random);
  }, 30_000);

  it('draws afresh once the stand has run out', () => {
    const state = game();
    asked(state);
    sleepUntil(state, 30);
    expect(standingOffer(world, state, 'calicut')).toBeNull();
    expect(refused(state, accept)).toBe('The Shahbandar of Calicut has nothing on offer.');
    const random = { ...state.random };
    expect(asked(state)).not.toBeNull();
    expect(state.random).not.toEqual(random);
    expect(state.patrons.calicut!.offerUntil).toBe(60);
  });

  it('records that there is nothing on offer, and does not draw again until the stand runs out', () => {
    const none = retuned({ minDaysToOffer: 100_000 });
    const state = game();
    expect(asked(state, none)).toBeNull();
    expect(state.patrons.calicut).toMatchObject({ offer: null, offerUntil: 30 });
    const after = hashState(state);
    // The rows would pass in the usual world, but the answer stands.
    expect(asked(state)).toBeNull();
    expect(hashState(state)).toBe(after);
  });

  it('is had only in a patron’s port', () => {
    expect(refused(game('goa'), ask)).toBe('No ruler here gives audiences.');
    const state = Object.assign(game(), { place: atSea });
    expect(refused(state, ask)).toBe('The ship is at sea: an audience can be had only in port.');
    for (const command of [accept, decline]) expect(refused(state, command)).toMatch(/only in port/);
    const listed = (s: GameState) => legalCommands(s, world).map((command) => command.type);
    expect(listed(game())).toContain('askAudience');
    expect(listed(game('goa'))).not.toContain('askAudience');
  });

  it('offers nothing new from a patron whose favour is held', () => {
    const state = game();
    held(state, 'calicut');
    sleepUntil(state, 31);
    const before = hashState(state);
    expect(accepted(state, ask)).toEqual([
      { type: 'audience', patron: 'calicut', shownAs: 'the Shahbandar of Calicut', offer: null, holding: true },
    ]);
    expect(hashState(state)).toBe(before);
  });
});

describe('accepting and declining', () => {
  it('takes the standing offer as it was, and offers no other until the stand runs out', () => {
    const state = game();
    const offer = asked(state)!;
    accepted(state, accept);
    const { acceptBy: _, ...errand } = offer;
    expect(state.favours).toEqual([{ ...errand, id: 1, acceptedDay: 0 }]);
    expect([state.nextFavourId, state.patrons.calicut!.offer]).toEqual([2, null]);
    state.favours = [];
    expect(asked(state)).toBeNull();
    sleepUntil(state, 30);
    expect(asked(state)).not.toBeNull();
  });

  it('declines at no cost, leaving nothing on offer until the days are up', () => {
    const state = game();
    asked(state);
    const { silver } = state;
    const { standing } = state.patrons.calicut!;
    accepted(state, decline);
    expect([state.silver, state.patrons.calicut!.standing, state.favours]).toEqual([silver, standing, []]);
    expect(refused(state, decline)).toBe('The Shahbandar of Calicut has nothing on offer.');
    expect(refused(state, accept)).toMatch(/nothing on offer/);
    sleepUntil(state, 29);
    expect(asked(state)).toBeNull();
    sleepUntil(state, 30);
    expect(asked(state)).not.toBeNull();
  });

  it('will not take an offer whose last day has gone by', () => {
    const state = game();
    offered(state, 'calicut', { lastDay: 4 });
    sleepUntil(state, 4);
    expect(standingOffer(world, state, 'calicut')).not.toBeNull();
    sleepUntil(state, 5);
    expect(refused(state, accept)).toMatch(/nothing on offer/);
  });

  it('refuses a fourth favour, and a second for the same patron', () => {
    const state = game();
    for (const port of ['kilwa', 'malindi', 'mombasa']) held(state, port);
    state.place = at('aden');
    offered(state, 'aden');
    expect(refused(state, accept)).toBe('You already hold 3 favors, as many as you may: finish one first.');
    expect(legalCommands(state, world)).not.toContainEqual(accept);
    state.place = at('kilwa');
    offered(state, 'kilwa');
    expect(refused(state, accept)).toBe('You already hold a favor for the Emir of Kilwa.');
    state.favours.pop();
    expect(refused(state, accept)).toBe('You already hold a favor for the Emir of Kilwa.');
    state.place = at('aden');
    accepted(state, accept);
  });

  it('keeps a favour and an offer through a save', () => {
    const state = game();
    asked(state);
    accepted(state, accept);
    state.place = at('aden');
    asked(state);
    const loaded = fromSave(world, toSave(world, state));
    expect(loaded.ok && loaded.state).toEqual(state);
  });
});

// --- Deadlines ---

describe('the last day', () => {
  /** The first of these after `day`, from the wind functions over three years. */
  const next = (day: number, each: (year: number) => number) =>
    [1480, 1481, 1482, 1483].map(each).filter((value) => value > day).sort((a, b) => a - b)[0]!;

  it.each([1, 2, 3, 4, 5])('is read from the true wind of seed %i for each kind', (seed) => {
    for (let day = 0; day < 730; day += 23) {
      const state = game('calicut', day, seed);
      const spring = next(day, (year) => turnDays(world, seed, year).spring);
      const autumn = next(day, (year) => turnDays(world, seed, year).autumn);
      const closes = next(day, (year) => closedSeason(world, seed, 'west-india', year).closes);
      const opens = next(day, (year) => closedSeason(world, seed, 'west-india', year).opens);
      const [first, second] = spring < autumn
        ? [['spring-turn', spring], ['autumn-turn', autumn]] as const
        : [['autumn-turn', autumn], ['spring-turn', spring]] as const;
      const found = (deadline: Offer['deadline'], follows?: string) =>
        deadlineFor(world, state, { port: 'calicut' }, { deadline, ...(follows ? { follows } : {}) });

      expect(found('thisSeason')).toEqual({ firstDay: null, lastDay: first[1] - 1, change: first[0] });
      expect(found('roundTrip')).toEqual({ firstDay: null, lastDay: second[1] - 1, change: second[0] });
      expect(found('beforeClose')).toEqual({ firstDay: null, lastDay: closes - 1, change: 'closes:west-india' });
      for (const [change, on] of [['spring-turn', spring], ['autumn-turn', autumn], ['opens:west-india', opens]] as const) {
        expect(found('firstArrivals', change)).toEqual({ firstDay: on, lastDay: on + 25, change });
      }
    }
  });
});

// --- The web rule and the fairness rule ---

/**
 * The prices at the two cheapest suppliers (or fewer, if there are not two) that can bring the
 * units by the end of `limit`, setting out from the present port now or on a later change,
 * with the goods and the food and water of the crew the ship needs for the leg home in the
 * hold together. Worked without the generator's own functions.
 */
function outsideFair(w: World, state: GameState, offer: Offer, limit: number, known = state): number[] {
  const day = today(state);
  const patron = w.patrons.patrons.find((entry) => entry.id === offer.patron)!;
  const rows = w.economy.markets.filter((row) => row.good === offer.good);
  const home = rows.find((row) => row.port === patron.port)!.price;
  const supplying = rows.filter((row) => row.sells && row.port !== patron.port && row.price < home);

  // The chart's own estimate, with no coast closed to the routes. A closed coast is waited for
  // until the latest day it is forecast to open, by what is forecast on the day of the offer.
  const open: World = { ...w, wind: { ...w.wind, closedZones: [], maxShiftDays: 0 } };
  const westIndia = ['cambay', 'goa', 'calicut', 'cochin'];
  const spans = w.wind.closedZones.length === 0 ? [] : closedSpans(w, known, 'west-india');
  const opened = (port: string, time: number) => {
    let at = time;
    for (const span of westIndia.includes(port) ? spans : []) {
      if (span.from <= Math.floor(at) && Math.floor(at) < span.to) at = span.to;
    }
    return at;
  };
  const type = w.ships.find((ship) => ship.id === state.ship.type)!;
  const size = w.goods.find((good) => good.id === offer.good)!.holdSpace;
  const ship = { type: type.id, hull: type.sturdiness, crew: type.crewNeeded };
  const days = (from: string, to: string, time: number) => {
    const there = estimateVoyage(open, { ...state, ship, step: time * stepsPerDay, place: at(from), course: null }, at(to));
    if (!there.ok) throw new Error(there.reason);
    return there.days;
  };
  const room = (leg: number) => {
    const rations = type.crewNeeded * (Math.ceil(leg - 1e-9) + 5);
    return type.holdSpace - Math.ceil(rations / 40) - Math.ceil(rations / 25);
  };
  const usualChanges = [1480, 1481, 1482, 1483, 1484].flatMap((year) =>
    [[4, 5], [11, 1], [6, 1], [8, 25]].map(([month, date]) => dayOf(month!, date!, year)));
  const starts = [state.step / stepsPerDay, ...usualChanges.filter((d) => d > day && d < limit).sort((a, b) => a - b)];
  const here = (state.place as { port: string }).port;
  const fair: number[] = [];
  for (const { port, price } of supplying.sort((a, b) => a.price - b.price)) {
    if (fair.length >= 2) break;
    const fits = starts.some((start) => {
      const leaves = opened(here, start);
      if (leaves >= limit + 1) return false;
      const out = days(here, port, leaves);
      const there = opened(port, leaves + out);
      if (Math.floor(there) > limit) return false;
      const back = days(port, patron.port, there);
      return Math.floor(opened(patron.port, there + back)) <= limit && offer.units * size <= room(back);
    });
    if (fits) fair.push(price);
  }
  return fair;
}

/** The web rule and the fairness rule worked again without the generator's own functions. */
function outsideFaults(w: World, state: GameState, offer: Offer): string[] {
  const faults: string[] = [];
  const day = today(state);
  const patron = w.patrons.patrons.find((entry) => entry.id === offer.patron)!;
  const rows = w.economy.markets.filter((row) => row.good === offer.good);
  const home = rows.find((row) => row.port === patron.port)!.price;
  const supplying = rows.filter((row) => row.sells && row.port !== patron.port && row.price < home);
  if (rows.find((row) => row.port === patron.port)!.sells) faults.push('web: sold at the patron’s own port');
  if (supplying.length < 2) faults.push('web: under two suppliers');
  const second = supplying.map((row) => row.stock).sort((a, b) => b - a)[1] ?? 0;
  if (offer.units > Math.floor(second * 0.6) || offer.units < 2) faults.push(`units: ${offer.units}`);
  if (offer.payment !== Math.floor(offer.units * 1.25 * home)) faults.push(`payment: ${offer.payment}`);
  if (offer.lastDay - day < 20) faults.push('days: under 20');
  const fair = outsideFair(w, state, offer, day + Math.floor((offer.lastDay - day) * 0.8 + 1e-9));
  if (fair.length < 2) faults.push(`fairness: ${fair.length} suppliers fit`);
  else if (offer.units * fair[1]! > state.silver * 0.7 + 1e-6) faults.push(`silver: ${offer.units} at ${fair[1]} from ${state.silver}`);

  // The last day to accept: within the stand and ten days to spare, and no earlier than need be.
  const top = Math.min(day + 29, offer.lastDay - 10);
  if (offer.acceptBy < day || offer.acceptBy > top) faults.push(`accept by ${offer.acceptBy}, today ${day}, latest ${top}`);
  const on = (date: number) => ({ ...state, step: date === day ? state.step : date * stepsPerDay });
  if (outsideFair(w, on(offer.acceptBy), offer, offer.lastDay - 10, state).length < 2) faults.push(`accept by ${offer.acceptBy}: too late`);
  for (let later = offer.acceptBy + 1; later <= top; later += 1) {
    if (outsideFair(w, on(later), offer, offer.lastDay - 10, state).length >= 2) faults.push(`still fair on ${later}, after ${offer.acceptBy}`);
  }
  return faults;
}

describe('every offer', () => {
  const ports = sourced.patrons.patrons.map((patron) => patron.port);

  it('keeps the web rule and the fairness rule, over seeds, ports, days and ships', () => {
    const faults: string[] = [];
    let offers = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      for (const [index, port] of ports.entries()) {
        const day = (seed * 97 + index * 41) % 1100;
        const state = game(port, day, seed);
        board(state, ['sanbuq', 'sanbuq', 'mtepe', 'gujarati-merchantman'][seed % 4]!);
        Object.assign(state.patrons[port]!, seed % 2 ? { standing: 0 } : { standing: 70, highestBand: 'favoured' });
        // Every third captain is short of silver.
        if (seed % 3 === 0) state.silver = 2000;
        const offer = asked(state, { ...sourced, patrons: { ...sourced.patrons, greatFavourChance: 0.5 } });
        if (offer === null) continue;
        offers += 1;
        const found = [...outsideFaults(sourced, state, offer), ...[offerFault(sourced, state, offer) ?? []].flat()];
        if (found.length > 0) faults.push(`${port}, seed ${seed}, day ${day}: ${found.join('; ')}`);
      }
    }
    expect(faults.slice(0, 5)).toEqual([]);
    expect(offers).toBeGreaterThan(50);
  }, 60_000);

  it('is faulted when it breaks a rule', () => {
    const state = game();
    const good = asked(state)!;
    expect(offerFault(world, state, good)).toBeNull();
    expect(offerFault(world, state, { ...good, lastDay: 19 })).toMatch(/too few days/);
    expect(offerFault(world, state, { ...good, units: 1 })).toMatch(/too few units/);
    expect(offerFault(world, state, { ...good, units: supplyCap(world, { port: 'calicut' }, good.good) + 1 })).toMatch(/more is asked/);
    // With cotton cloth cheaper at Calicut than at Goa, only Cambay is cheaper still.
    const dear: World = {
      ...world,
      economy: {
        ...world.economy,
        markets: world.economy.markets.map((row) => (row.port === 'calicut' && row.good === 'cotton-cloth' ? { ...row, price: 70 } : row)),
      },
    };
    expect(offerFault(dear, state, { ...good, good: 'cotton-cloth' })).toMatch(/fewer than two ports supply/);
    expect(offerFault(world, state, { ...good, good: 'gold', lastDay: 21 })).toMatch(/reached and back/);
  });

  it('is faulted when it asks more than its row allows', () => {
    const state = game();
    const gold = { patron: 'calicut', kind: 'deliver', good: 'gold', deadline: 'roundTrip', change: 'autumn-turn',
      units: 8, firstDay: null, lastDay: 300, great: false, payment: 0 } as const;
    expect(offerFault(world, state, gold)).toBeNull();
    expect(offerFault(world, state, { ...gold, units: 9 })).toBe('more is asked for than the row allows');
  });

  it('is faulted when its last day to accept is not the one the rule gives', () => {
    const wrong = 'the last day to accept it is not the day the rule gives';
    const state = game();
    const offer = asked(state)!;
    for (const acceptBy of [offer.acceptBy - 1, offer.acceptBy + 1]) {
      expect(offerFault(world, state, { ...offer, acceptBy })).toBe(wrong);
    }
    // Asked about later in the stand, the day is still counted from the draw.
    sleepUntil(state, 5);
    expect(offer.acceptBy).toBeGreaterThanOrEqual(5);
    expect(offerFault(world, state, offer)).toBeNull();
  });

  it('is not offered when the days are too few, however short the errand', () => {
    const state = game();
    const offer = asked(state)!;
    expect(asked(game(), retuned({ minDaysToOffer: offer.lastDay + 400 }))).toBeNull();
  });
});

describe('the fairness rule', () => {
  const rice = { patron: 'kilwa', good: 'rice', units: 2, lastDay: 300 };

  it('allows only a share of the days', () => {
    const state = game('kilwa');
    expect(fairSuppliers(world, state, rice).length).toBeGreaterThan(1);
    expect(fairSuppliers(retuned({ fitShare: 0 }), state, rice)).toEqual([]);
    /** The soonest last day that leaves any supplier. */
    const soonest = (w: World) => {
      let lastDay = 1;
      while (fairSuppliers(w, state, { ...rice, lastDay }, 1).length === 0) lastDay += 1;
      return lastDay;
    };
    expect(soonest(world)).toBeGreaterThan(soonest(retuned({ fitShare: 1 })));
  });

  it('lets the errand wait for a change of wind, out of a closed port', () => {
    const state = game('calicut', dayOf(7, 1));
    const offer = { patron: 'calicut', good: 'gold', units: 2, lastDay: dayOf(7, 1) + 400 };
    expect(fairSuppliers(world, state, offer).length).toBeGreaterThan(1);
  });

  it('keeps out of a closed port in the usual season', () => {
    const state = game('kilwa', dayOf(6, 1));
    // The limit falls before the coast opens again on 25 August.
    const offer = { patron: 'calicut', good: 'gold', units: 2, lastDay: dayOf(6, 1) + 90 };
    expect(fairSuppliers(world, state, offer)).toEqual([]);
    expect(fairSuppliers(world, state, { ...offer, lastDay: dayOf(6, 1) + 400 }).length).toBeGreaterThan(1);
  });
});

describe('the size asked', () => {
  /** Offers of one patron over many seeds. */
  function offers(port: string, ship: string, w = world, standing = 0) {
    const found: Offer[] = [];
    for (let seed = 1; seed <= 150; seed += 1) {
      // Clear of the autumn turn, which would leave this season too short to offer anything.
      const state = game(port, 60, seed);
      board(state, ship);
      state.patrons[port]!.standing = standing;
      const offer = asked(state, w);
      if (offer !== null) found.push(offer);
    }
    return found;
  }
  const units = (list: Offer[], good: string) => list.filter((offer) => offer.good === good).map((offer) => offer.units);
  const range = (values: number[]) => [Math.min(...values), Math.max(...values)];

  it('is from a quarter to three fifths of the hold, by the size of the good', () => {
    expect(range(units(offers('kilwa', 'sanbuq'), 'cotton-cloth'))).toEqual([7, 17]);
    // Colombo's pepper comes from along the same coast.
    expect(range(units(offers('colombo', 'sanbuq'), 'pepper'))).toEqual([7, 17]);
  }, 30_000);

  it('is never more than the suppliers hold', () => {
    // Cambay and Goa each rest at 300 cloth.
    expect(supplyCap(world, { port: 'kilwa' }, 'cotton-cloth')).toBe(180);
    // One supplier with far more than the rest does not count: the second largest does.
    const glut: World = {
      ...world,
      economy: {
        ...world.economy,
        markets: world.economy.markets.map((row) => (row.port === 'cambay' && row.good === 'cotton-cloth' ? { ...row, stock: 900 } : row)),
      },
    };
    expect(supplyCap(glut, { port: 'kilwa' }, 'cotton-cloth')).toBe(180);
    const tight = retuned({ stockShare: 0.05 });
    expect(supplyCap(tight, { port: 'kilwa' }, 'cotton-cloth')).toBe(15);
    expect(range(units(offers('kilwa', 'gujarati-merchantman', tight), 'cotton-cloth'))).toEqual([15, 15]);
  });

  it('leaves out a row that would ask under the least', () => {
    expect(units(offers('colombo', 'mtepe'), 'horses').every((n) => n === 2)).toBe(true);
    expect(units(offers('colombo', 'mtepe', retuned({ minUnits: 3 })), 'horses')).toEqual([]);
  }, 30_000);

  it('pays the premium on the price at the patron’s port', () => {
    for (const offer of offers('kilwa', 'sanbuq')) {
      expect(offer.payment).toBe(Math.floor(offer.units * 1.25 * (offer.good === 'rice' ? 50 : 180)));
    }
  });
});

describe('a great favour', () => {
  const sure = roomy(retuned({ greatFavourChance: 1 }));
  const draw = (standing: number, w = sure, ship = 'sanbuq', seed = 1) => {
    const state = game('kilwa', 60, seed);
    board(state, ship);
    Object.assign(state.patrons.kilwa!, { standing, highestBand: standingBand(sure, standing).id });
    return asked(state, w)!;
  };

  it('comes only at Favoured or above, three quarters of the hold', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      expect(draw(59, sure, 'sanbuq', seed).great).toBe(false);
      for (const standing of [60, 100]) {
        const offer = draw(standing, sure, 'sanbuq', seed);
        expect(offer).toMatchObject({ great: true, units: offer.good === 'rice' ? 15 : 22 });
        expect(offer.payment).toBe(Math.floor(offer.units * 1.25 * (offer.good === 'rice' ? 50 : 180)));
      }
    }
  });

  it('comes by chance', () => {
    const great = Array.from({ length: 200 }, (_, seed) => draw(60, roomy(world), 'sanbuq', seed + 1).great).filter(Boolean).length;
    expect(great).toBeGreaterThan(35);
    expect(great).toBeLessThan(90);
  }, 60_000);

  it('is an ordinary favour when the suppliers cannot fill the great size', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      // The great size is 75 of cloth or 50 of rice; a fifth of the second stock is 60 or 20.
      const offer = draw(60, roomy(retuned({ greatFavourChance: 1, stockShare: 0.2 })), 'gujarati-merchantman', seed);
      expect(offer.great).toBe(false);
      expect(offer.units).toBeLessThanOrEqual(offer.good === 'rice' ? 20 : 60);
    }
  }, 30_000);

  it('is ordinary when the silver cuts it to no more than the ordinary size', () => {
    const fixedShare = roomy(retuned({ greatFavourChance: 1, minHoldShare: 0.6 }));
    for (let seed = 1; seed <= 20; seed += 1) {
      const state = game('kilwa', 60, seed);
      Object.assign(state.patrons.kilwa!, { standing: 70, highestBand: 'favoured' });
      // Seven tenths of 1700 buys 7 cloth at 170, but the great size of rice too: only the rice can be great.
      state.silver = 1700;
      const offer = asked(state, fixedShare)!;
      if (offer.good === 'cotton-cloth') expect(offer).toMatchObject({ great: false, units: 7 });
      else expect(offer).toMatchObject({ great: true, units: 15 });
    }
  });

  it('is cut to what the hold takes with the supplies, and is still great if that beats the ordinary', () => {
    let cut = 0;
    for (let seed = 1; seed <= 80; seed += 1) {
      const port = ['aden', 'calicut', 'hormuz', 'cambay'][seed % 4]!;
      const state = game(port, 60, seed);
      Object.assign(state.patrons[port]!, { standing: 70, highestBand: 'favoured' });
      const offer = asked(state, retuned({ greatFavourChance: 1 }));
      if (!offer?.great) continue;
      // Three quarters of the hold, whole units of the good.
      if (offer.units < Math.floor(45 / world.goods.find((good) => good.id === offer.good)!.holdSpace)) cut += 1;
      expect(fairSuppliers(world, state, offer, 2)).toHaveLength(2);
    }
    expect(cut).toBeGreaterThan(0);
  }, 30_000);

  it('doubles the standing gained and counts as great', () => {
    const state = game('kilwa');
    held(state, 'kilwa', { great: true });
    stow(state, 'rice', 5);
    accepted(state, complete());
    expect(state.patrons.kilwa).toMatchObject({ standing: 12, favoursDone: 1, greatFavoursDone: 1 });
  });
});

// --- Delivering ---

describe('a delivery', () => {
  it('hands over the goods for the silver agreed and the standing', () => {
    const state = game('malindi');
    state.patrons.mombasa!.standing = 30;
    state.patrons.mombasa!.highestBand = 'known';
    held(state, 'malindi', { units: 5, payment: 312 });
    stow(state, 'rice', 8);
    const { silver, step } = state;
    expect(legalCommands(state, world)).toContainEqual(complete());
    const events = accepted(state, complete());
    expect(events[0]).toEqual({
      type: 'favourDone', patron: 'malindi', shownAs: 'the Sheikh of Malindi', favour: 1, payment: 312, standing: 6,
    });
    expect([state.cargo.rice, state.silver - silver, state.step - step, state.favours]).toEqual([3, 312, 0, []]);
    expect(state.patrons.malindi).toMatchObject({ standing: 6, favoursDone: 1, greatFavoursDone: 0, favoursFailed: 0 });
    // The hard rival loses half.
    expect(state.patrons.mombasa!.standing).toBe(27);
    expect(refused(state, complete())).toBe('You hold no such favor.');
  });

  it('is refused with too few aboard', () => {
    const state = game('kilwa');
    held(state, 'kilwa');
    stow(state, 'rice', 4);
    expect(refused(state, complete())).toBe('Not enough rice is aboard: 5 wanted, 4 aboard.');
    expect(legalCommands(state, world)).not.toContainEqual(complete());
  });

  it('is refused away from the patron’s port', () => {
    const state = game('kilwa');
    held(state, 'kilwa');
    stow(state, 'rice', 5);
    state.place = at('mombasa');
    expect(refused(state, complete())).toBe('That favor can be finished only in Kilwa.');
    state.place = atSea;
    expect(refused(state, complete())).toMatch(/only in Kilwa/);
  });

  it('is refused before first arrivals are wanted', () => {
    const state = game('kilwa');
    held(state, 'kilwa', { firstDay: 3, lastDay: 28, deadline: 'firstArrivals', change: 'autumn-turn' });
    stow(state, 'rice', 5);
    sleepUntil(state, 2);
    expect(refused(state, complete())).toBe(
      'It is too soon: the Emir of Kilwa will not take these goods before the autumn turn of the wind.',
    );
    sleepUntil(state, 3);
    accepted(state, complete());
  });

  it('may be finished on the last day, and fails once, at the end of it, at a cost in standing', () => {
    const state = game('kilwa');
    state.patrons.kilwa!.standing = 10;
    held(state, 'kilwa', { lastDay: 3 });
    stow(state, 'rice', 5);
    sleepUntil(state, 3);
    accepted(structuredClone(state), complete());
    const events = accepted(state, sleep);
    expect(events).toContainEqual({ type: 'favourFailed', patron: 'kilwa', shownAs: 'the Emir of Kilwa', favour: 1, standing: 3 });
    expect([state.favours, state.patrons.kilwa!.standing, state.patrons.kilwa!.favoursFailed, state.cargo.rice]).toEqual([[], 7, 1, 5]);
    expect(sleepUntil(state, 8).filter((event) => event.type === 'favourFailed')).toEqual([]);
    expect([state.patrons.kilwa!.standing, state.patrons.kilwa!.favoursFailed]).toEqual([7, 1]);
  });

  it('is refused once the last day has passed', () => {
    const state = game('kilwa');
    held(state, 'kilwa', { lastDay: 3 });
    stow(state, 'rice', 5);
    state.step = 4 * stepsPerDay;
    expect(refused(state, complete())).toBe('The last day for that favor has passed.');
  });
});

describe('the invariants of favours', () => {
  const spoiled = (spoil: (state: GameState) => void) => {
    const state = game('kilwa');
    held(state, 'kilwa');
    state.place = at('aden');
    offered(state, 'aden');
    expect(checkInvariants(world, state)).toEqual([]);
    spoil(state);
    return checkInvariants(world, state);
  };
  const favour = (state: GameState) => state.favours[0] as Extract<Favour, { kind: 'deliver' }>;

  it.each<[string, (state: GameState) => void, RegExp]>([
    ['an id used twice', (s) => s.favours.push({ ...favour(s), patron: 'aden' }), /Two favors have the id 1/],
    ['two for one patron', (s) => (s.favours.push({ ...favour(s), id: 2 }), (s.nextFavourId = 3)), /second favor/],
    ['an id not yet given', (s) => (favour(s).id = 2), /not yet given out/],
    ['an unknown patron', (s) => (favour(s).patron = 'diu'), /patron who is not/],
    ['an unknown good', (s) => (favour(s).good = 'silk'), /unknown good/],
    ['no units', (s) => (favour(s).units = 0), /units of Favor 1/],
    ['an unknown change', (s) => (favour(s).change = 'winter'), /unknown wind change/],
    ['days out of order', (s) => (favour(s).firstDay = 200), /opens after its last day/],
    ['acceptance to come', (s) => (favour(s).acceptedDay = 1), /not yet come/],
    ['one past its day', (s) => ((s.step = 101 * stepsPerDay), (s.patrons.aden!.offer = null)), /still held after its last day/],
    ['an offer with no end', (s) => (s.patrons.aden!.offerUntil = null), /no day on which it runs out/],
    ['an offer in another name', (s) => (s.patrons.aden!.offer!.patron = 'kilwa'), /in the name of/],
    ['an offer of nothing', (s) => ((s.patrons.aden!.offer as Offer).units = 0), /offer of aden/],
    ['fewer than no favours done', (s) => (s.patrons.aden!.favoursDone = -1), /favors done for aden/],
    ['more great than all', (s) => (s.patrons.aden!.greatFavoursDone = 1), /More great favors/],
    ['a payment under nothing', (s) => (favour(s).payment = -1), /payment for Favor 1/],
    ['fewer than no great favours', (s) => (s.patrons.aden!.greatFavoursDone = -1), /great favors done for aden/],
    ['fewer than no failures', (s) => (s.patrons.aden!.favoursFailed = -1), /favors failed for aden/],
    ['one accepted after its last day', (s) => ((s.step = 9 * stepsPerDay), (favour(s).acceptedDay = 9), (favour(s).lastDay = 8)),
      /was accepted after its last day/],
    ['a stand that ends part way through a day', (s) => (s.patrons.aden!.offerUntil = 30.5), /day the offer of aden runs out/],
    ['a next id of nothing', (s) => (s.nextFavourId = 0), /The next favor id is 0/],
    ['part of a day to accept by', (s) => (s.patrons.aden!.offer!.acceptBy = 2.5), /last day to accept the offer of aden/],
    ['accepting after the last day', (s) => (s.patrons.aden!.offer!.lastDay = 20), /accepted after its last day/],
    ['accepting after the stand', (s) => (s.patrons.aden!.offer!.acceptBy = 30), /accepted after it has run out/],
    ['origins that add up wrong', (s) => (s.cargo.rice = 2), /origins of rice add up to 0, but 2 are aboard/],
    ['an origin that is no port', (s) => stow(s, 'rice', 2, 'diu'), /bought at an unknown port, "diu"/],
    ['an origin of nothing', (s) => (s.cargoFrom.rice = { goa: 0 }), /The rice from goa is 0/],
  ])('report %s', (_name, spoil, fault) => {
    expect(spoiled(spoil)).toContainEqual(expect.stringMatching(fault));
  });

  it('say nothing of more favours than are now allowed', () => {
    const state = game('kilwa');
    for (const port of ['kilwa', 'malindi', 'mombasa']) held(state, port);
    expect(checkInvariants(retuned({ maxFavoursHeld: 1 }), state)).toEqual([]);
  });
});

// --- Where cargo was bought ---

describe('cargo remembers where it was bought', () => {
  const buy = (good: string, quantity: number) => ({ type: 'buy', good, quantity }) as const;
  const sell = (good: string, quantity: number) => ({ type: 'sell', good, quantity }) as const;
  const none = 'These must come from another port: 5 wanted, none aboard that was not bought here.';

  it('refuses what was bought at the patron’s port, however far it has since been carried', () => {
    const state = game('kilwa');
    held(state, 'kilwa');
    // No patron asks for what its port sells, so such cargo is only from an older save.
    stow(state, 'rice', 5, 'kilwa');
    expect(state.cargoFrom.rice).toEqual({ kilwa: 5 });
    expect(refused(state, complete())).toBe(none);
    expect(legalCommands(state, world)).not.toContainEqual(complete());
    for (const port of ['mombasa', 'kilwa']) {
      accepted(state, { type: 'setCourse', destination: at(port) });
      do accepted(state, { type: 'advanceTime', steps: stepsPerDay });
      while (state.course !== null);
      expect(state.place).toEqual(at(port));
    }
    expect(state.cargoFrom.rice).toEqual({ kilwa: 5 });
    expect(refused(state, complete())).toBe(none);
  });

  it('takes what was bought elsewhere', () => {
    const state = game('kilwa');
    held(state, 'kilwa');
    state.place = at('mombasa');
    accepted(state, buy('rice', 5));
    state.place = at('kilwa');
    expect(legalCommands(state, world)).toContainEqual(complete());
    accepted(state, complete());
    expect([state.cargo.rice, state.cargoFrom.rice]).toEqual([0, {}]);
  });

  /** Rice aboard by the port it came from. */
  const lots = (state: GameState, from: Record<string, number>) => {
    state.cargo.rice = Object.values(from).reduce((sum, units) => sum + units, 0);
    state.cargoFrom.rice = { ...from };
  };

  it('counts only the other ports’ lots, and hands them over largest first', () => {
    const state = game('kilwa');
    held(state, 'kilwa', { units: 6 });
    lots(state, { kilwa: 9, mombasa: 3, unknown: 2 });
    expect(refused(state, complete())).toBe('These must come from another port: 6 wanted, 5 aboard that were not bought here.');
    lots(state, { kilwa: 9, mombasa: 1 });
    expect(refused(state, complete())).toBe('These must come from another port: 6 wanted, 1 aboard that was not bought here.');
    lots(state, { kilwa: 9, mombasa: 3, goa: 4, unknown: 2 });
    accepted(state, complete());
    expect([state.cargo.rice, state.cargoFrom.rice]).toEqual([12, { kilwa: 9, mombasa: 1, unknown: 2 }]);
  });

  it('sells this port’s lot first, then the largest, ties by the order of the ports and the unknown last', () => {
    const state = game('goa');
    lots(state, { goa: 2, mombasa: 3, aden: 5 });
    accepted(state, sell('rice', 4));
    expect(state.cargoFrom.rice).toEqual({ mombasa: 3, aden: 3 });
    lots(state, { unknown: 3, aden: 3, kilwa: 3 });
    accepted(state, sell('rice', 4));
    expect(state.cargoFrom.rice).toEqual({ unknown: 3, aden: 2 });
    // Unknown is now the largest; then a tie, which it loses to a port.
    accepted(state, sell('rice', 3));
    expect(state.cargoFrom.rice).toEqual({ aden: 2 });
    lots(state, { unknown: 2, aden: 2 });
    accepted(state, sell('rice', 2));
    expect(state.cargoFrom.rice).toEqual({ unknown: 2 });
  });

  it('sells first what counts for no delivery held, even before the lot of the port sold in', () => {
    for (const port of ['goa', 'mombasa']) {
      const state = game('kilwa');
      held(state, 'kilwa');
      state.place = at(port);
      // Eight that count, and three bought where they are wanted.
      lots(state, { mombasa: 8, kilwa: 3 });
      accepted(state, sell('rice', 3));
      expect(state.cargoFrom.rice).toEqual({ mombasa: 8 });
      // Then those that count, when there is nothing else.
      accepted(state, sell('rice', 2));
      expect(state.cargoFrom.rice).toEqual({ mombasa: 6 });
    }
  });

  it('sells what counts for one of two deliveries before what counts for both', () => {
    const state = game('kilwa');
    held(state, 'kilwa');
    held(state, 'mombasa');
    // A lot from one patron's port counts for the other alone. Sold in the port of the lot
    // that counts for both, which would otherwise go first.
    state.place = at('aden');
    lots(state, { aden: 6, kilwa: 2, mombasa: 3 });
    accepted(state, sell('rice', 4));
    expect(state.cargoFrom.rice).toEqual({ aden: 6, kilwa: 1 });
    accepted(state, sell('rice', 2));
    expect(state.cargoFrom.rice).toEqual({ aden: 5 });
  });

  it('sells as before with no delivery of the good held, and hands over as before with two', () => {
    const state = game('kilwa');
    held(state, 'kilwa', { good: 'pepper' });
    state.place = at('goa');
    lots(state, { goa: 2, kilwa: 5, aden: 3 });
    accepted(state, sell('rice', 4));
    expect(state.cargoFrom.rice).toEqual({ kilwa: 3, aden: 3 });

    const two = game('kilwa');
    held(two, 'kilwa');
    held(two, 'mombasa');
    two.place = at('kilwa');
    // The largest lot not bought here, though it counts for both and the other for one.
    lots(two, { aden: 6, mombasa: 3 });
    accepted(two, complete(1));
    expect(two.cargoFrom.rice).toEqual({ aden: 1, mombasa: 3 });
  });

  it('keeps the lots adding up to the cargo through any run of legal commands', () => {
    const ports = ['kilwa', 'mombasa', 'goa', 'calicut'];
    const step = fc.record({
      port: fc.constantFrom(...ports),
      command: fc.oneof(
        fc.record({ type: fc.constant('buy' as const), good: fc.constantFrom('rice', 'pepper'), quantity: fc.integer({ min: 1, max: 9 }) }),
        fc.record({ type: fc.constant('sell' as const), good: fc.constantFrom('rice', 'pepper'), quantity: fc.integer({ min: 1, max: 9 }) }),
        fc.constant(complete()),
      ),
    });
    fc.assert(fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      const state = game('kilwa');
      held(state, 'kilwa', { lastDay: 300 });
      for (const { port, command } of steps) {
        state.place = at(port);
        dispatch(state, command, world);
        for (const [good, units] of Object.entries(state.cargo)) {
          expect(Object.values(state.cargoFrom[good] ?? {}).reduce((sum, each) => sum + each, 0)).toBe(units);
        }
        expect(checkInvariants(world, state)).toEqual([]);
      }
    }), { numRuns: 100 });
  }, 30_000);
});

// --- Room, silver and the last day to accept ---

describe('the goods and the supplies must go in the hold together', () => {
  /** Offers asking for as much as the rules allow, with days enough that fairness alone limits them. */
  const largest = (w: World = retuned({ minHoldShare: 1, maxHoldShare: 1, stockShare: 1 })) => {
    const found: { state: GameState; offer: Offer }[] = [];
    for (let seed = 1; seed <= 60; seed += 1) {
      const state = game('kilwa', 60, seed);
      const offer = asked(state, w);
      if (offer !== null) found.push({ state, offer });
    }
    return found;
  };

  it('lowers the units to the largest number two suppliers can bring', () => {
    let lowered = 0;
    for (const { state, offer } of largest()) {
      if (offer.lastDay - today(state) < 50) continue;
      expect(fairSuppliers(world, state, offer, 2)).toHaveLength(2);
      const size = offer.good === 'rice' ? 3 : 2;
      if (offer.units === Math.floor(60 / size)) continue;
      lowered += 1;
      expect(fairSuppliers(world, state, { ...offer, units: offer.units + 1 }, 2).length).toBeLessThan(2);
      expect(offerFault(world, state, { ...offer, units: offer.units + 1 })).toMatch(/room for the supplies/);
    }
    expect(lowered).toBeGreaterThan(10);
  }, 30_000);

  it('counts the crew the ship needs, not the most it takes, and the days of margin', () => {
    const { state, offer } = largest().find((entry) => entry.offer.lastDay - today(entry.state) >= 50)!;
    const carried = (w: World) => {
      let units = 0;
      while (units < 60 && fairSuppliers(w, state, { ...offer, units: units + 1 }, 2).length === 2) units += 1;
      return units;
    };
    const short = structuredClone(state);
    short.ship.crew = 2;
    expect(fairSuppliers(world, short, offer)).toEqual(fairSuppliers(world, state, offer));
    const manned = (change: (ship: World['ships'][number]) => Partial<World['ships'][number]>): World =>
      ({ ...world, ships: world.ships.map((ship) => ({ ...ship, ...change(ship) })) });
    expect(carried(manned((ship) => ({ crewMaximum: ship.crewMaximum * 3 })))).toBe(carried(world));
    expect(carried(manned((ship) => ({ crewNeeded: ship.crewMaximum })))).toBeLessThan(carried(world));
    expect(carried(retuned({ supplyMarginDays: 0 }))).toBeGreaterThan(carried(world));
    expect(carried(retuned({ supplyMarginDays: 40 }))).toBeLessThan(carried(world));
  }, 30_000);
});

describe('the captain’s silver limits what is asked', () => {
  const units = (silver: number, port = 'kilwa', good = 'cotton-cloth', w = roomy(world)) => {
    const found: number[] = [];
    for (let seed = 1; seed <= 80; seed += 1) {
      const state = game(port, 60, seed);
      state.silver = silver;
      const offer = asked(state, w);
      if (offer?.good === good) found.push(offer.units);
    }
    return found;
  };

  it('to seven tenths of it, at the second cheapest fair supplier’s price', () => {
    // Cloth for Kilwa: Cambay asks least, 60, and Goa next, 90, but neither can be fetched
    // this season. Of those that can, Mogadishu asks 160 and Mombasa 170. 170 x 9 is 0.7 x 2186.
    expect(Math.max(...units(2186))).toBe(9);
    expect(Math.max(...units(2185))).toBe(8);
    // Under two units' worth the row is not offered at all.
    expect(units(485)).toEqual([]);
    expect(Math.max(...units(486))).toBe(2);
  }, 30_000);

  it('and an offer made now that asks for more is at fault', () => {
    const state = game('kilwa', 60);
    state.silver = 2186;
    const { acceptBy: _, ...drawn } = asked(game('kilwa', 60))!;
    const offer = { ...drawn, good: 'cotton-cloth', units: 9, lastDay: 160 };
    expect(offerFault(world, state, offer)).toBeNull();
    state.silver = 2185;
    expect(offerFault(world, state, offer)).toBe('the silver does not reach to it at the dearest of the fair suppliers that must be in reach');
  });

  it('and a row never asks more than its most', () => {
    const share = roomy(retuned({ minHoldShare: 0.6 }));
    expect(new Set(units(1_000_000, 'calicut', 'gold', share))).toEqual(new Set([8]));
    const unlimited: World = {
      ...share,
      patrons: {
        ...share.patrons,
        patrons: share.patrons.patrons.map((patron) => ({ ...patron, favours: patron.favours.map((row) => ({ ...row, maxUnits: undefined })) })),
      },
    };
    expect(Math.min(...units(1_000_000, 'calicut', 'gold', unlimited))).toBeGreaterThan(8);
  }, 30_000);
});

describe('the last day to accept', () => {
  it('ends the offer, with nothing more on offer until the stand runs out', () => {
    const state = game();
    offered(state, 'calicut', { acceptBy: 3 });
    sleepUntil(state, 3);
    accepted(structuredClone(state), accept);
    sleepUntil(state, 4);
    expect(standingOffer(world, state, 'calicut')).toBeNull();
    expect(refused(state, accept)).toBe('The Shahbandar of Calicut has nothing on offer.');
    expect(legalCommands(state, world)).not.toContainEqual(accept);
    expect(asked(state)).toBeNull();
    sleepUntil(state, 30);
    expect(asked(state)).not.toBeNull();
  });

  it('refuses goods the present ship could not hold at all', () => {
    const state = game();
    offered(state, 'calicut', { units: 20 });
    accepted(structuredClone(state), accept);
    offered(state, 'calicut', { units: 21 });
    expect(refused(state, accept)).toBe('This ship cannot carry so much.');
    expect(legalCommands(state, world)).not.toContainEqual(accept);
    board(state, 'gujarati-merchantman');
    accepted(state, accept);
  });
});

// --- What the fairness rule looks at ---

describe('the fairness rule, further', () => {
  it('reckons with the ship sound, whatever harm it has taken', () => {
    const state = game('kilwa', 60);
    const damaged = structuredClone(state);
    damaged.ship.hull = 1;
    // The days matter both to the deadline and to the room the supplies take.
    for (let lastDay = 80; lastDay < 300; lastDay += 4) {
      for (const units of [2, 8, 14]) {
        const offer = { patron: 'kilwa', good: 'cotton-cloth', units, lastDay };
        expect(fairSuppliers(world, damaged, offer), `${units} by ${lastDay}`).toEqual(fairSuppliers(world, state, offer));
      }
    }
  }, 30_000);

  it('leaves out a supplier whose port is shut when the ship would get there', () => {
    const state = game('hormuz', dayOf(6, 1));
    // The coast of western India stays shut until 25 August; Hormuz's does not close.
    const offer = { patron: 'hormuz', good: 'cotton-cloth', units: 2, lastDay: dayOf(6, 1) + 90 };
    const shut = ['cambay', 'goa', 'calicut', 'cochin'];
    const open: World = { ...world, wind: { ...world.wind, closedZones: [] } };
    expect(fairSuppliers(open, state, offer).some((port) => shut.includes(port))).toBe(true);
    expect(fairSuppliers(world, state, offer).filter((port) => shut.includes(port))).toEqual([]);
  });

  it('offers a row with just the least days left, and not with one fewer', () => {
    const state = game();
    const offer = asked(state)!;
    const days = offer.lastDay - today(state);
    expect(offerFault(retuned({ minDaysToOffer: days }), state, offer)).toBeNull();
    expect(offerFault(retuned({ minDaysToOffer: days + 1 }), state, offer)).toMatch(/too few days/);
  });

  it('is not misled by a voyage given up under a shorter limit', () => {
    // Pepper here is sized by an earlier day than the last day to accept is looked for by, so
    // the same voyage is asked about under two limits.
    const state = game('mombasa', 42);
    const offer = asked(state, sourced)!;
    expect(offer).toMatchObject({ good: 'pepper', units: 10, acceptBy: 43 });
    expect(outsideFaults(sourced, state, offer)).toEqual([]);
  });

  it('counts no supplier that cannot be reached by sea', () => {
    expect(suppliers(world, { port: 'kilwa' }, 'cotton-cloth')).toContain('cambay');
    // Cambay's anchorage moved inland.
    const inland: World = { ...world, grid: { ...world.grid, anchorages: { ...world.grid.anchorages, cambay: tileAt(world.grid, 78, 22) } } };
    expect(suppliers(inland, { port: 'kilwa' }, 'cotton-cloth')).not.toContain('cambay');
  });
});

describe('the last day to accept is one on which two suppliers can still bring the goods', () => {
  // A supplier’s good days are not one unbroken run. From here, one supplier serves as late
  // as day 312 and another as late as 300, but on 300 itself the first does not.
  it('though each of two serves later', () => {
    const state = game('aden', 286, 5);
    board(state, 'mtepe');
    Object.assign(state, { silver: 3000, food: 0, water: 0 });
    state.ship.crew = world.ships.find((ship) => ship.id === 'mtepe')!.crewNeeded;
    // Every port but Aden sells what it is asked for, so that Aden has many suppliers.
    const others = world.patrons.patrons.flatMap((patron) => (patron.id === 'aden' ? [] : [patron.id]));
    const many = onlyKinds(everywhereSold(fixedWorld(), others), 'deliver');
    const offer = asked(state, many)!;
    expect(offer).toMatchObject({ good: 'pepper', units: 4, acceptBy: 292 });
    expect(outsideFaults(many, state, offer)).toEqual([]);
  }, 30_000);
});

// --- The data ---

describe('broken favour data is refused', () => {
  type Raw = ReturnType<typeof fixedPatrons> & Record<string, unknown>;
  const problems = (spoil: (data: Raw) => void, price?: { port: string; good: string; price: number }) => {
    const data = fixedPatrons() as Raw;
    spoil(data);
    const files = rawData();
    const { markets } = files['economy.json'] as { markets: { port: string; good: string; price: number }[] };
    if (price) markets.find((row) => row.port === price.port && row.good === price.good)!.price = price.price;
    const result = buildWorld({ ...files, 'patrons.json': data });
    return result.ok ? [] : result.problems;
  };
  const row = (d: Raw, patron: number, favour: number) => d.patrons[patron]!.favours[favour]!;

  it.each<[string, (data: Raw) => void, string | RegExp]>([
    ['an unknown good', (d) => (row(d, 0, 0).good = 'silk'),
      'patrons.json, row 1 (id "kilwa"), field favours[0].good: unknown good id "silk"'],
    ['before the close on an open coast', (d) => (row(d, 0, 1).deadline = 'beforeClose'),
      'patrons.json, row 1 (id "kilwa"), field favours[1].deadline: port "kilwa" is not on a coast that closes'],
    ['first arrivals after nothing', (d) => delete row(d, 1, 1).follows,
      'patrons.json, row 2 (id "malindi"), field favours[1].follows: first arrivals must name the wind change they follow'],
    ['first arrivals after an unknown change', (d) => (row(d, 1, 1).follows = 'closes:west-india'),
      'patrons.json, row 2 (id "malindi"), field favours[1].follows: unknown wind change id "closes:west-india"'],
    ['a change on another kind', (d) => (row(d, 0, 0).follows = 'autumn-turn'),
      'patrons.json, row 1 (id "kilwa"), field favours[0].follows: only first arrivals follow a wind change'],
    ['an unknown great band', (d) => (d.greatFavourFromBand = 'loved'),
      'patrons.json, field greatFavourFromBand: unknown band id "loved"'],
    ['a largest share under the smallest', (d) => (d.maxHoldShare = 0.1),
      'patrons.json, field maxHoldShare: must not be below minHoldShare'],
    ['an unknown kind', (d) => (row(d, 0, 0).kind = 'passage'), /^patrons\.json, row 1 \(id "kilwa"\), field favours\[0\]\.kind: /],
  ])('with %s', (_name, spoil, message) => {
    expect(problems(spoil)).toEqual([typeof message === 'string' ? message : expect.stringMatching(message)]);
  });

  it('with a good only one port supplies', () => {
    // Cotton cloth is sold at Cambay and Goa: at this price Goa’s is no cheaper than Calicut’s.
    expect(problems(() => {}, { port: 'calicut', good: 'cotton-cloth', price: 61 })).toEqual(
      ['patrons.json, row 7 (id "calicut"), field favours[0].good: fewer than two ports supply "cotton-cloth" for port "calicut"']);
  });
});

describe('the real favour data loads and is sane', () => {
  const real = testWorld().patrons;

  it('has the rows of the design, with the deadlines lengthened in tuning', () => {
    // Rows given a round trip because they failed too often in the simulated careers.
    const lengthened = [
      'mombasa deliver pepper', 'aden houseGoods frankincense', 'cambay houseGoods cotton-cloth', 'malindi deliver cotton-cloth',
      'colombo deliver horses',
    ];
    // And rows given one when sources made them all but vanish.
    lengthened.push('kilwa deliver cotton-cloth', 'mombasa deliver cotton-cloth', 'calicut deliver horses', 'cochin deliver horses');
    expect(real.patrons.map((patron) => [patron.id, patron.favours])).toEqual(
      fixedPatrons().patrons.map((patron) => [patron.id, patron.favours.map((row) => {
        if (!('good' in row) || !lengthened.includes(`${patron.id} ${row.kind} ${row.good}`)) return row;
        const { follows: _, ...rest } = row;
        return { ...rest, deadline: 'roundTrip' };
      })]),
    );
  });

  it('asks within its own limits', () => {
    expect(real.minHoldShare).toBeLessThanOrEqual(real.maxHoldShare);
    expect(real.greatHoldShare).toBeGreaterThan(real.maxHoldShare);
    expect(real.deliverPremium).toBeGreaterThan(1);
    expect(standingBand(testWorld(), 100).id).toBe('house');
    expect(comingChanges(testWorld(), newState(testWorld(), 1)).length).toBeGreaterThan(0);
  });
});
