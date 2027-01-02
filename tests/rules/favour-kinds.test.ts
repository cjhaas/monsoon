// The house's goods, the envoy and staying away. Deliveries are in favours.test.ts.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildWorld, checkInvariants, dispatch, fairBuyers, fairSuppliers, favoursBrokenByTradeHere, foodDays, fromSave,
  hashState, holdFree, holdParts, legalCommands, offerFault, payingPorts, seaRations, shipType, standingOffer, toSave, waterDays,
  type Command, type Errand, type Favour, type GameState, type Offer, type SimEvent, type World,
} from '../../src/sim';
import { holdBarParts } from '../../src/ui/market-words';
import { eventWords } from '../../src/ui/sailing-words';
import { outsideOfferFault } from '../../tools/career-runs/checks';
import { newState, rawData, testWorld, travelled } from './helpers';
import { fixedPatrons, fixedWorld, onlyKinds, everywhereSold } from './fixed-data';

const world = everywhereSold(fixedWorld(), ['kilwa', 'malindi']);
const { stepsPerDay } = world.config;
const houses = onlyKinds(world, 'houseGoods');
const envoys = onlyKinds(world, 'envoy');
const stays = onlyKinds(world, 'stayAway');
const retuned = (patrons: Partial<World['patrons']>, w = world): World => ({ ...w, patrons: { ...w.patrons, ...patrons } });
/** A world where food and water take next to no room, so the hold share alone sizes a favour. */
const roomy = (w: World): World => ({ ...w, upkeep: { ...w.upkeep, foodRationsPerHoldUnit: 1e6, waterRationsPerHoldUnit: 1e6 } });

type Kind<K extends Errand['kind']> = Extract<Offer, { kind: K }>;

const at = (port: string) => ({ kind: 'port', port }) as const;
const today = (state: GameState) => Math.floor(state.step / stepsPerDay);

const ask = { type: 'askAudience' } as const;
const accept = { type: 'acceptFavour' } as const;
const complete = (favour = 1) => ({ type: 'completeFavour', favour }) as const;
const payDebt = (patron: string) => ({ type: 'payDebt', patron }) as const;
const sleep = { type: 'sleep' } as const;
const buy = (good: string, quantity = 1) => ({ type: 'buy', good, quantity }) as const;
const sell = (good: string, quantity = 1) => ({ type: 'sell', good, quantity }) as const;

/** A captain of this standing everywhere, rich, in a port, on a day. */
function game(port = 'calicut', standing = 40, day = 0, seed = 1): GameState {
  const state = Object.assign(travelled(world, newState(world, seed)), { place: at(port), step: day * stepsPerDay, silver: 1_000_000 });
  for (const entry of Object.values(state.patrons)) Object.assign(entry, { standing, highestBand: band(standing) });
  return state;
}

function band(standing: number): string {
  return world.patrons.bands.findLast((entry) => entry.from <= standing)!.id;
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

function asked<K extends Errand['kind']>(state: GameState, kind: K, w: World): Kind<K> | null {
  const [event] = accepted(state, ask, w);
  if (event?.type !== 'audience') throw new Error('no audience');
  if (event.offer !== null && event.offer.kind !== kind) throw new Error(`asked for ${event.offer.kind}`);
  return event.offer as Kind<K> | null;
}

/** An offer of our own making, put where a patron's would be, and taken on. */
function held(state: GameState, patron: string, errand: Partial<Errand> & { kind: Errand['kind'] }, w = world): SimEvent[] {
  state.place = at(patron);
  const terms = {
    patron, firstDay: null, lastDay: today(state) + 100, deadline: 'thisSeason', change: 'spring-turn', great: false,
    acceptBy: today(state),
  };
  Object.assign(state.patrons[patron]!, { offer: { ...terms, ...errand } as Offer, offerUntil: today(state) + 30 });
  return accepted(state, accept, w);
}

const house = (fields: Record<string, unknown> = {}) =>
  ({ kind: 'houseGoods', good: 'pepper', units: 10, sum: 920, ...fields }) as const;
/** As if the ship had since called at another port: a house's goods may then be paid for. */
function beenAbroad(state: GameState): void {
  for (const favour of state.favours) if (favour.kind === 'houseGoods') favour.calledElsewhere = true;
}
const envoy = (fields: Record<string, unknown> = {}) => ({ kind: 'envoy', port: 'mombasa', payment: 400, ...fields }) as const;
const stay = (fields: Record<string, unknown> = {}) => ({ kind: 'stayAway', port: 'mombasa', ...fields }) as const;

const sleepUntil = (state: GameState, day: number, w = world) => {
  const events: SimEvent[] = [];
  while (today(state) < day) events.push(...accepted(state, sleep, w));
  return events;
};

function sailTo(state: GameState, port: string, w = world): SimEvent[] {
  const events = accepted(state, { type: 'setCourse', destination: at(port) }, w);
  do events.push(...accepted(state, { type: 'advanceTime', steps: stepsPerDay }, w));
  while (state.course !== null);
  expect(state.place).toEqual(at(port));
  return events;
}

const listed = (state: GameState, type: Command['type'], w = world) =>
  legalCommands(state, w).some((command) => command.type === type);

const types = (events: SimEvent[]) => events.map((event) => event.type);

describe('the house’s goods, on offer', () => {
  const sized = roomy(houses);

  it('is offered only at Trusted or above', () => {
    expect(asked(game('calicut', 39, 60), 'houseGoods', houses)).toBeNull();
    expect(asked(game('calicut', 40, 60), 'houseGoods', houses)).not.toBeNull();
  }, 30_000);

  it('puts the largest share of the hold aboard and names the floor price for each unit', () => {
    const offer = asked(game('calicut', 40, 60), 'houseGoods', sized)!;
    // Three fifths of 60, of pepper at two units of room each; 18 at 1.15 times 80.
    expect(offer).toMatchObject({ good: 'pepper', units: 18, sum: 1656, great: false });
    // Silver does not come into it.
    const poor = Object.assign(game('calicut', 40, 60), { silver: 0 });
    expect(asked(poor, 'houseGoods', sized)).toEqual(offer);
  }, 30_000);

  it('is great from Favoured, three quarters of the hold', () => {
    const sure = retuned({ greatFavourChance: 1 }, sized);
    expect(asked(game('calicut', 59, 60), 'houseGoods', sure)).toMatchObject({ great: false, units: 18 });
    expect(asked(game('calicut', 60, 60), 'houseGoods', sure)).toMatchObject({ great: true, units: 22, sum: 2024 });
  }, 30_000);

  it('lowers the units to what two paying ports can be reached with, and no lower than the least share', () => {
    let lowered = 0;
    // A long margin of supplies, so that the longer passages take less than the full share.
    const tight = retuned({ supplyMarginDays: 30 }, houses);
    for (let seed = 1; seed <= 40; seed += 1) {
      const state = game('calicut', 40, 60 + seed * 7, seed);
      const offer = asked(state, 'houseGoods', tight);
      if (offer === null) continue;
      expect(offer.units).toBeGreaterThanOrEqual(7);
      expect(fairBuyers(tight, state, offer, 2)).toHaveLength(2);
      expect(offerFault(tight, state, offer)).toBeNull();
      if (offer.units === 18) continue;
      lowered += 1;
      expect(fairBuyers(tight, state, { ...offer, units: offer.units + 1 }, 2).length).toBeLessThan(2);
    }
    expect(lowered).toBeGreaterThan(0);
    expect(asked(game('calicut', 40, 60), 'houseGoods', retuned({ minHoldShare: 0.6, supplyMarginDays: 60 }, houses))).toBeNull();
  }, 60_000);

  it('pays ports are those whose usual price is above the floor', () => {
    const price = (port: string) => world.economy.markets.find((row) => row.port === port && row.good === 'pepper')!.price;
    const expected = world.ports.map((port) => port.id).filter((id) => id !== 'calicut' && price(id) > 92);
    expect(payingPorts(world, { port: 'calicut' }, 'pepper')).toEqual(expected);
    // Cochin asks 86: not above the floor.
    expect(expected).not.toContain('cochin');
    // With the floor over every price but one port's, nothing is offered.
    expect(payingPorts(retuned({ houseFloorFactor: 3.1 }), { port: 'calicut' }, 'pepper')).toEqual(['aden']);
    expect(asked(game('calicut', 40, 60), 'houseGoods', retuned({ houseFloorFactor: 3.1 }, houses))).toBeNull();
  });

  it('is faulted when it breaks a rule', () => {
    const state = game('calicut', 40, 60);
    const offer = asked(state, 'houseGoods', sized)!;
    const fault = (fields: Partial<Kind<'houseGoods'>>, w = sized) => offerFault(w, state, { ...offer, ...fields });
    expect(fault({})).toBeNull();
    expect(fault({ units: 6, sum: 552 })).toMatch(/too few units/);
    expect(fault({ units: 19, sum: 1748 })).toMatch(/share of the hold/);
    expect(fault({ sum: 1655 })).toMatch(/price named/);
    expect(fault({ lastDay: 79 })).toMatch(/too few days/);
    expect(fault({}, retuned({ fitShare: 0.01 }, sized))).toMatch(/reached and back/);
    // One paying port within reach is not enough.
    let lastDay = today(state);
    while (fairBuyers(sized, state, { ...offer, lastDay }, 2).length === 0) lastDay += 1;
    expect(fairBuyers(sized, state, { ...offer, lastDay }, 2)).toHaveLength(1);
    expect(fault({ lastDay }, retuned({ minDaysToOffer: 0 }, sized))).toMatch(/reached and back/);
    expect(fault({ acceptBy: offer.acceptBy - 1 })).toMatch(/last day to accept/);
    expect(fault({}, retuned({ houseFloorFactor: 3.1 }, sized))).toMatch(/pay more/);
    state.patrons.calicut!.standing = 39;
    expect(fault({})).toMatch(/not trusted/);
  }, 30_000);
});

describe('how many paying ports must be in reach', () => {
  const sized = roomy(houses);
  const one = retuned({ minBuyersInReach: 1 }, sized);
  /** Pepper from Calicut on day 130: of the ports that pay more, only Goa is in reach. */
  const there = () => game('calicut', 40, 130);
  const drawn = () => {
    const state = there();
    return { state, offer: asked(state, 'houseGoods', one)! };
  };

  it('is what the data says: with one, goods that one port alone can be reached with are offered', () => {
    expect(asked(there(), 'houseGoods', sized)).toBeNull();
    const { state, offer } = drawn();
    expect(offer).toMatchObject({ good: 'pepper', units: 18 });
    expect(offer.acceptBy).toBeGreaterThanOrEqual(130);
    expect(fairBuyers(one, state, offer)).toEqual(['goa']);
    expect(offerFault(one, state, offer)).toBeNull();
    expect(outsideOfferFault(one, state, offer)).toBeNull();
    expect(offerFault(sized, state, offer)).toMatch(/too few paying ports can be reached and back in time/);
    // The check from outside asks nothing of the hold, so it is put to it with a nearer last day.
    let lastDay = offer.lastDay;
    while (outsideOfferFault(sized, state, { ...offer, lastDay: lastDay - 1 }) === null) lastDay -= 1;
    const nearer = { ...offer, lastDay: lastDay - 1 };
    expect(outsideOfferFault(sized, state, nearer)).toMatch(/^too few ports serve the errand in time \(1 of \d+, 2 wanted\)/);
    expect(outsideOfferFault(one, state, nearer)).toBeNull();
  }, 60_000);

  it('leaves two ports the least that must pay more', () => {
    const { state, offer } = drawn();
    // Only Aden pays more than this.
    const lone = retuned({ houseFloorFactor: 3.1 }, one);
    const sum = Math.round(3.1 * 80 * offer.units);
    expect(payingPorts(lone, { port: 'calicut' }, 'pepper')).toEqual(['aden']);
    expect(offerFault(lone, state, { ...offer, sum })).toBe('fewer than two ports pay more for the good');
    expect(outsideOfferFault(lone, state, offer)).toBe('fewer than two ports serve the errand (1)');
    expect(asked(there(), 'houseGoods', lone)).toBeNull();
  }, 30_000);
});

describe('the sum and the row of a house’s goods', () => {
  const sized = roomy(houses);

  it('names the sum rounded to the nearest silver', () => {
    // 18 of pepper at 1.159 times 80 is 1668.96.
    const dearer = retuned({ houseFloorFactor: 1.159 }, sized);
    expect(asked(game('calicut', 40, 60), 'houseGoods', dearer)).toMatchObject({ units: 18, sum: 1669 });
  }, 30_000);

  it('puts aboard no more than its row allows', () => {
    const capped: World = retuned({
      patrons: sized.patrons.patrons.map((patron) => ({
        ...patron, favours: patron.favours.map((row) => (row.kind === 'houseGoods' ? { ...row, maxUnits: 10 } : row)),
      })),
      greatFavourChance: 1,
    }, sized);
    const state = game('calicut', 60, 60);
    const offer = asked(state, 'houseGoods', capped)!;
    expect(offer).toMatchObject({ units: 10, sum: 920 });
    expect(offerFault(capped, state, { ...offer, units: 11, sum: 1012 })).toMatch(/more is asked for than the row allows/);
  }, 30_000);
});

describe('the house’s goods, held', () => {
  it('come aboard as if bought at the house’s port, for no silver', () => {
    const state = game();
    const events = held(state, 'calicut', house());
    expect(types(events)).toEqual(['favourAccepted', 'goodsAboard']);
    expect(events[1]).toMatchObject({ good: 'pepper', units: 10, sum: 920 });
    expect([state.silver, state.cargo.pepper, state.cargoFrom.pepper]).toEqual([1_000_000, 10, { calicut: 10 }]);
    expect(state.favours[0]).toMatchObject({ kind: 'houseGoods', sum: 920 });
  });

  it('are refused without the room for them', () => {
    const state = game();
    const room = holdFree(world, state);
    const units = Math.floor(room / 2) + 1;
    Object.assign(state.patrons.calicut!, {
      offer: {
        patron: 'calicut', ...house({ units }), firstDay: null, lastDay: 100, deadline: 'thisSeason',
        change: 'spring-turn', great: false, acceptBy: 0,
      },
      offerUntil: 30,
    });
    expect(refused(state, accept)).toBe(`There is not room in the hold for the goods: they take ${units * 2} units.`);
    expect(listed(state, 'acceptFavour')).toBe(false);
  });

  it('are sold anywhere, and are no use for a delivery to their own port', () => {
    const state = game();
    held(state, 'calicut', house());
    state.place = at('aden');
    accepted(state, sell('pepper', 4));
    expect([state.cargo.pepper, state.cargoFrom.pepper]).toEqual([6, { calicut: 6 }]);
  });

  it('are paid for by the sum at an audience, wherever the goods went, for the standing', () => {
    const state = game();
    held(state, 'calicut', house());
    beenAbroad(state);
    state.silver = 919;
    expect(refused(state, complete())).toBe('There is not enough silver to pay the 920 named for the goods.');
    expect(listed(state, 'completeFavour')).toBe(false);
    state.silver = 1000;
    state.place = at('aden');
    expect(refused(state, complete())).toBe('That favor can be finished only in Calicut.');
    state.place = at('calicut');
    const events = accepted(state, complete());
    expect(events[0]).toMatchObject({ type: 'favourDone', payment: 0, paid: 920, standing: 8 });
    expect([state.silver, state.cargo.pepper, state.favours]).toEqual([80, 10, []]);
    expect(state.patrons.calicut).toMatchObject({ standing: 48, favoursDone: 1, debt: 0 });
  });

  it('count double when great', () => {
    const state = game();
    held(state, 'calicut', house({ great: true }));
    beenAbroad(state);
    accepted(state, complete());
    expect(state.patrons.calicut).toMatchObject({ standing: 56, greatFavoursDone: 1 });
  });

  it('become a debt if the last day passes, at a greater cost in standing, and withdraw any offer', () => {
    const state = game();
    held(state, 'calicut', house({ lastDay: 3 }));
    sleepUntil(state, 3);
    // Put there by hand: no offer is drawn while a favour is held.
    Object.assign(state.patrons.calicut!, {
      offer: {
        patron: 'calicut', ...house(), firstDay: null, lastDay: 100, deadline: 'thisSeason', change: 'spring-turn',
        great: false, acceptBy: 20,
      },
      offerUntil: 30,
    });
    const events = accepted(state, sleep);
    expect(events).toContainEqual(expect.objectContaining({ type: 'favourFailed', standing: 15 }));
    expect(events).toContainEqual({ type: 'debtBegun', patron: 'calicut', shownAs: 'the Shahbandar of Calicut', silver: 920 });
    expect(state.patrons.calicut).toMatchObject({ standing: 25, debt: 920, favoursFailed: 1, offer: null });
    expect([state.favours, state.cargo.pepper, state.silver < 1_000_000]).toEqual([[], 10, true]);
    // It never grows and is never taken.
    const { silver } = state;
    sleepUntil(state, 400);
    expect(state.patrons.calicut!.debt).toBe(920);
    expect(silver - state.silver).toBeLessThan(400 * 30);
  }, 30_000);
});

describe('a house’s goods must be abroad before they are paid for', () => {
  const early = 'The house expects its goods sold abroad before it is paid.';
  const paid = (state: GameState) => (state.favours[0] as Extract<Favour, { kind: 'houseGoods' }>).calledElsewhere;

  it('is refused when accepted and paid in the same audience, silver enough or not', () => {
    const state = game();
    held(state, 'calicut', house());
    expect(paid(state)).toBe(false);
    expect(refused(state, complete())).toBe(early);
    expect(listed(state, 'completeFavour')).toBe(false);
    state.silver = 0;
    expect(refused(state, complete())).toBe(early);
    // Days in the house's own port are no voyage.
    state.silver = 2000;
    sleepUntil(state, 3);
    expect(refused(state, complete())).toBe(early);
  });

  it('is taken after a call at the port next door', () => {
    const state = game('calicut', 40, 0);
    state.food = state.water = 600;
    held(state, 'calicut', house({ lastDay: 200 }));
    sailTo(state, 'goa');
    expect(paid(state)).toBe(true);
    sailTo(state, 'calicut');
    expect(listed(state, 'completeFavour')).toBe(true);
    expect(accepted(state, complete())[0]).toMatchObject({ type: 'favourDone', paid: 920 });
  }, 30_000);

  it('is not made by setting out and coming back with no other port reached', () => {
    const state = game();
    state.food = state.water = 600;
    held(state, 'calicut', house());
    accepted(state, { type: 'setCourse', destination: at('goa') });
    accepted(state, { type: 'advanceTime', steps: stepsPerDay });
    accepted(state, { type: 'setCourse', destination: at('calicut') });
    while (state.course !== null) accepted(state, { type: 'advanceTime', steps: 1 });
    expect(state.place).toEqual(at('calicut'));
    expect(refused(state, complete())).toBe(early);
  });

  it('asks nothing of the other kinds, nor of paying a debt', () => {
    const state = game();
    held(state, 'calicut', house({ lastDay: 0 }));
    sleepUntil(state, 1);
    accepted(state, payDebt('calicut'));
  });

  it('must be said of every house favour held', () => {
    const state = game();
    held(state, 'calicut', house());
    delete (state.favours[0] as unknown as Record<string, unknown>).calledElsewhere;
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(/called at another port/));
  });
});

describe('a debt to a house', () => {
  function debtor(): GameState {
    const state = game();
    held(state, 'calicut', house({ lastDay: 0 }));
    sleepUntil(state, 1);
    return state;
  }
  const owing = 'You owe the Shahbandar of Calicut 920 silver: nothing else will be heard until it is paid.';

  it('leaves an audience with nothing but payment', () => {
    const state = debtor();
    const before = hashState(state);
    expect(accepted(state, ask)).toEqual([
      { type: 'audience', patron: 'calicut', shownAs: 'the Shahbandar of Calicut', offer: null, holding: false, debt: 920 },
    ]);
    expect(hashState(state)).toBe(before);
    expect(refused(state, accept)).toBe(owing);
    expect(refused(state, { type: 'giveGift', patron: 'calicut' })).toBe(owing);
    expect([listed(state, 'giveGift'), listed(state, 'acceptFavour'), listed(state, 'payDebt')]).toEqual([false, false, true]);
  });

  it('blocks nothing at other ports, and a favour already held there can still be finished', () => {
    const state = debtor();
    state.place = at('aden');
    accepted(state, { type: 'giveGift', patron: 'aden' });
    state.place = at('calicut');
    // Put there by hand: no house with a debt lets a second be taken on.
    state.favours.push({
      patron: 'calicut', kind: 'envoy', port: 'aden', payment: 400, party: 'ashore', id: 2, acceptedDay: 1,
      firstDay: null, lastDay: 100, deadline: 'thisSeason', change: 'spring-turn', great: false,
    });
    state.nextFavourId = 3;
    accepted(state, complete(2));
  });

  it('is paid whole, in that port, after which all is as before', () => {
    const state = debtor();
    expect(refused(state, payDebt('aden'))).toBe('What is owed to the Emir of Aden can be paid only in Aden.');
    state.place = at('aden');
    expect(refused(state, payDebt('aden'))).toBe('You owe the Emir of Aden nothing.');
    expect(refused(state, payDebt('calicut'))).toBe('What is owed to the Shahbandar of Calicut can be paid only in Calicut.');
    state.place = at('calicut');
    state.silver = 919;
    expect(refused(state, payDebt('calicut'))).toBe('There is not enough silver to pay the 920 you owe.');
    expect(listed(state, 'payDebt')).toBe(false);
    state.silver = 2000;
    expect(accepted(state, payDebt('calicut'))).toEqual([
      { type: 'debtPaid', patron: 'calicut', shownAs: 'the Shahbandar of Calicut', silver: 920 },
    ]);
    expect([state.silver, state.patrons.calicut!.debt]).toEqual([1080, 0]);
    accepted(state, { type: 'giveGift', patron: 'calicut' });
    expect(accepted(state, ask)[0]).not.toHaveProperty('debt');
  });

  it('never leaves the captain better off than paying on time', () => {
    const ports = ['aden', 'colombo', 'kilwa', 'calicut'];
    const sale = fc.record({ port: fc.constantFrom(...ports), quantity: fc.integer({ min: 1, max: 12 }) });
    fc.assert(fc.property(fc.array(sale, { maxLength: 8 }), fc.integer({ min: 1, max: 500 }), (sales, seed) => {
      const before = game('calicut', 40, 0, seed);
      const state = structuredClone(before);
      held(state, 'calicut', house({ lastDay: 0 }));
      // Accepting changes no silver.
      expect(state.silver).toBe(before.silver);
      for (const { port, quantity } of sales) {
        state.place = at(port);
        dispatch(state, sell('pepper', quantity), world);
      }
      beenAbroad(state);
      const paying = structuredClone(state);
      const failing = structuredClone(state);
      paying.place = at('calicut');
      accepted(paying, complete());
      sleepUntil(paying, 1);
      sleepUntil(failing, 1);
      const wealth = (game: GameState) => game.silver - game.patrons.calicut!.debt;
      expect(wealth(failing)).toBe(wealth(paying));
      expect(failing.patrons.calicut!.standing).toBeLessThan(paying.patrons.calicut!.standing);
      expect(failing.cargo).toEqual(paying.cargo);
      // Kept unsold, the captain is the poorer by the sum and has the goods.
      if (sales.length === 0) {
        const idle = structuredClone(before);
        sleepUntil(idle, 1);
        expect([wealth(idle) - wealth(failing), failing.cargo.pepper]).toEqual([920, 10]);
      }
    }), { numRuns: 60 });
  }, 60_000);
});

describe('an envoy, on offer', () => {
  it('is offered only at Known or above, for the fee, and is never great', () => {
    expect(asked(game('cambay', 19), 'envoy', envoys)).toBeNull();
    expect(asked(game('cambay', 20), 'envoy', envoys)).toMatchObject({ payment: 400, great: false });
    for (let seed = 1; seed <= 10; seed += 1) {
      expect(asked(game('cambay', 100, 60, seed), 'envoy', retuned({ greatFavourChance: 1 }, envoys))?.great ?? false).toBe(false);
    }
  }, 30_000);

  it('goes to one of the ports of its row that passes, drawn by chance', () => {
    const found = new Set<string>();
    for (let seed = 1; seed <= 30; seed += 1) {
      const offer = asked(game('cambay', 40, 300, seed), 'envoy', envoys);
      if (offer !== null) found.add(offer.port);
    }
    expect([...found].sort()).toEqual(['aden', 'calicut']);
  }, 30_000);

  it('needs room for the party and its supplies on the way, and the days', () => {
    expect(asked(game('cambay'), 'envoy', retuned({ envoyHoldUnits: 60 }, envoys))).toBeNull();
    expect(asked(game('cambay'), 'envoy', retuned({ envoyPartySize: 200 }, envoys))).toBeNull();
    expect(asked(game('cambay'), 'envoy', retuned({ fitShare: 0.01 }, envoys))).toBeNull();
  });

  it('is faulted when it breaks a rule', () => {
    const state = game('cambay');
    const offer = asked(state, 'envoy', envoys)!;
    const fault = (fields: Partial<Kind<'envoy'>>, w = envoys) => offerFault(w, state, { ...offer, ...fields });
    expect(fault({})).toBeNull();
    expect(fault({ port: 'kilwa' })).toMatch(/no envoy of this patron/);
    expect(fault({ great: true })).toMatch(/never a great/);
    expect(fault({ payment: 401 })).toMatch(/fee/);
    expect(fault({ lastDay: 19 })).toMatch(/too few days/);
    expect(fault({ lastDay: 22, acceptBy: 0 })).toMatch(/reached and left/);
    expect(fault({ acceptBy: offer.acceptBy - 1 })).toMatch(/last day to accept/);
    state.patrons.cambay!.standing = 19;
    expect(fault({})).toMatch(/not known well enough/);
  });
});

// The voyage is made up, so that each leg is exactly so long and the room can be worked by hand.
describe('the reckoning of a fair errand, leg by leg', () => {
  /** Every voyage takes `out` days to the port and `back` days home, whenever it sets out. */
  const legs = (out: number, back: number) => (_port: string, start: number) =>
    ({ there: start + out, home: start + out + back, outDays: out, backDays: back });
  const holding = (holdSpace: number): World =>
    ({ ...world, ships: world.ships.map((ship) => (ship.id === 'sanbuq' ? { ...ship, holdSpace } : ship)) });
  const envoyOffer = {
    patron: 'cambay', kind: 'envoy', port: 'aden', payment: 400, firstDay: null, lastDay: 100, deadline: 'thisSeason',
    change: 'spring-turn', great: false,
  } as const;
  const docked = () => Object.assign(game('cambay'), { food: 0, water: 0 });
  const fault = (holdSpace: number, out: number, back: number, state = docked()) =>
    offerFault(holding(holdSpace), state, envoyOffer, legs(out, back));
  const unfit = /cannot be reached and left/;

  // Fifteen eat: the crew of 12 and the party of 3, for the leg and 5 days of margin.
  it('takes the party’s room and everyone’s supplies on the way out', () => {
    // 35 days of rations for 15 take 14 of food and 21 of water; the party 4.
    expect(fault(39, 30, 10)).toBeNull();
    expect(fault(38, 30, 10)).toMatch(unfit);
  });

  it('takes everyone’s supplies on the way back too', () => {
    // Out: 4 and 15. Back: 35, and the party has given up its room.
    expect(fault(35, 10, 30)).toBeNull();
    expect(fault(34, 10, 30)).toMatch(unfit);
  });

  it('counts a party already aboard among the mouths and in the room', () => {
    const state = docked();
    state.favours = [{
      kind: 'envoy', port: 'goa', payment: 400, party: 'aboard', patron: 'aden', id: 1, acceptedDay: 0, firstDay: null,
      lastDay: 200, deadline: 'thisSeason', change: 'spring-turn', great: false,
    }];
    // 18 eat for 35 days: 16 and 26. Two parties take 8.
    expect(fault(50, 30, 10, state)).toBeNull();
    expect(fault(49, 30, 10, state)).toMatch(unfit);
  });

  it('must be home within the share of the days', () => {
    // Four fifths of 100 days: home during day 80 at the latest.
    expect(fault(200, 40, 40.75)).toBeNull();
    expect(fault(200, 40, 41)).toMatch(unfit);
  });

  it('carries a house’s goods on the way out, not on the way home', () => {
    const state = Object.assign(game('calicut'), { food: 0, water: 0 });
    const buyers = (units: number) => {
      const sought = { patron: 'calicut', good: 'pepper', units, lastDay: 200 };
      return fairBuyers(world, state, sought, 2, legs(10, 30)).length;
    };
    // Out, 12 eat for 15 days: 13 units of a hold of 60, which leaves 23 of pepper.
    expect([buyers(23), buyers(24)]).toEqual([2, 0]);
  });
});

describe('an envoy, aboard', () => {
  it('takes four units of the hold, which buying, supplies and ships all count', () => {
    const state = game('kilwa');
    state.food = state.water = 0;
    const free = holdFree(world, state);
    const events = held(state, 'kilwa', envoy());
    expect(types(events)).toEqual(['favourAccepted', 'envoyAboard']);
    expect(holdFree(world, state)).toBe(free - 4);
    expect(holdParts(world, state).envoys).toBe(4);
    expect(refused(state, buy('rice', Math.floor((free - 4) / 3) + 1))).toMatch(/not room/);
    expect(refused(state, { type: 'buySupplies', food: (free - 3) * 40, water: 0 })).toMatch(/not room/);
    accepted(state, { type: 'buySupplies', food: (free - 4) * 40, water: 0 });
    const small: World = { ...world, ships: world.ships.map((ship) => (ship.id === 'mtepe' ? { ...ship, holdSpace: free - 1 } : ship)) };
    state.place = at('mombasa');
    expect(refused(state, { type: 'buyShip', ship: 'mtepe' }, small)).toMatch(/will not fit/);
  });

  it('is named by the shipyard when the party is what does not fit', () => {
    const state = game('mombasa');
    state.food = state.water = 0;
    state.cargo.rice = 8;
    state.cargoFrom.rice = { unknown: 8 };
    held(state, 'mombasa', envoy({ port: 'kilwa' }));
    const holding = (holdSpace: number): World =>
      ({ ...world, ships: world.ships.map((ship) => (ship.id === 'mtepe' ? { ...ship, holdSpace } : ship)) });
    const mtepe = { type: 'buyShip', ship: 'mtepe' } as const;
    // 24 of rice and 4 of the party.
    expect(refused(state, mtepe, holding(27))).toBe('The cargo, supplies and the envoy’s party will not fit in her hold.');
    expect(refused(state, mtepe, holding(23))).toBe('The cargo and supplies will not fit in her hold.');
    state.favours.push({ ...state.favours[0]!, id: 2, patron: 'kilwa', party: 'aboard' } as Favour);
    state.nextFavourId = 3;
    expect(refused(state, mtepe, holding(31))).toBe('The cargo, supplies and the envoys’ parties will not fit in her hold.');
  });

  it('is named on the hold’s bar, as one party or as several, and only while aboard', () => {
    const parts = { cargo: 0, food: 3, water: 5, envoys: 4 };
    const shown = (envoys: number, parties: number) =>
      holdBarParts({ ...parts, envoys }, parties).map((part) => `${part.name} ${part.value}`);
    expect(shown(4, 1)).toEqual(['Cargo 0', 'Food and water 8', 'Envoy’s party 4']);
    expect(shown(8, 2)).toEqual(['Cargo 0', 'Food and water 8', 'Envoys’ parties 8']);
    expect(shown(0, 0)).toEqual(['Cargo 0', 'Food and water 8']);
  });

  it('is counted in a day’s rations, so that days bought are the days shown', () => {
    const state = game('kilwa');
    held(state, 'kilwa', envoy());
    state.food = state.water = 0;
    const aDay = seaRations(world, state);
    expect(aDay).toEqual({ food: 15, water: 15 });
    accepted(state, { type: 'buySupplies', food: 10 * aDay.food, water: 10 * aDay.water });
    expect([foodDays(world, state), waterDays(world, state)]).toEqual([10, 10]);
  });

  it('is refused without the room', () => {
    const state = game('kilwa');
    state.food = (60 - 3) * 40;
    state.water = 0;
    Object.assign(state.patrons.kilwa!, {
      offer: {
        patron: 'kilwa', ...envoy(), firstDay: null, lastDay: 100, deadline: 'thisSeason', change: 'spring-turn',
        great: false, acceptBy: 0,
      },
      offerUntil: 30,
    });
    expect(refused(state, accept)).toBe('There is not room in the hold for the envoy’s party: it takes 4 units.');
    state.food -= 40;
    accepted(state, accept);
  });

  it('leaves less room for a delivery, in the accepting and in the sizing', () => {
    const state = game();
    held(state, 'kilwa', envoy());
    state.place = at('calicut');
    Object.assign(state.patrons.calicut!, {
      offer: {
        patron: 'calicut', kind: 'deliver', good: 'rice', units: 19, payment: 1, firstDay: null, lastDay: 100,
        deadline: 'thisSeason', change: 'spring-turn', great: false, acceptBy: 0,
      },
      offerUntil: 30,
    });
    // 19 of rice take 57 of a hold of 60, less the party's 4.
    expect(refused(state, accept)).toBe('This ship cannot carry so much.');

    const without = game('kilwa', 0, 60);
    const withParty = structuredClone(without);
    held(withParty, 'aden', envoy());
    withParty.place = at('kilwa');
    let less = 0;
    for (let units = 2; units <= 30; units += 1) {
      const sought = { patron: 'kilwa', good: 'cotton-cloth', units, lastDay: 200 };
      const [a, b] = [fairSuppliers(world, without, sought).length, fairSuppliers(world, withParty, sought).length];
      expect(b).toBeLessThanOrEqual(a);
      if (b < a) less += 1;
    }
    expect(less).toBeGreaterThan(0);

    // With supplies taking next to no room, the party’s own room is all the difference.
    const spare = roomy(world);
    const most = (state: GameState) => {
      let units = 2;
      const sought = { patron: 'kilwa', good: 'cotton-cloth', lastDay: 300 };
      while (fairSuppliers(spare, state, { ...sought, units: units + 1 }, 2).length === 2) units += 1;
      return units;
    };
    expect([most(without), most(withParty)]).toEqual([29, 27]);
  }, 30_000);

  it('eats and drinks as three more crew at sea, draws no wage, and does no work', () => {
    const state = game();
    held(state, 'calicut', envoy({ port: 'aden' }));
    const alone = structuredClone(state);
    alone.favours = [];
    for (const each of [state, alone]) each.food = each.water = 600;
    expect([foodDays(world, state), waterDays(world, state)]).toEqual([40, 40]);
    // In port the hold is not touched.
    accepted(state, sleep);
    accepted(alone, sleep);
    expect([state.food, state.water, state.silver]).toEqual([600, 600, alone.silver]);
    for (const each of [state, alone]) {
      accepted(each, { type: 'setCourse', destination: at('mombasa') });
      for (let day = 0; day < 3; day += 1) accepted(each, { type: 'advanceTime', steps: stepsPerDay });
    }
    expect([600 - state.food, 600 - state.water, 600 - alone.food]).toEqual([45, 45, 36]);
    expect([state.silver, state.place, state.ship]).toEqual([alone.silver, alone.place, alone.ship]);
  });

  it('never dies or leaves when the food runs out', () => {
    const state = game();
    held(state, 'calicut', envoy({ port: 'aden' }));
    state.food = state.water = 0;
    accepted(state, { type: 'setCourse', destination: at('mombasa') });
    for (let day = 0; day < 12; day += 1) accepted(state, { type: 'advanceTime', steps: stepsPerDay });
    expect(state.ship.crew).toBe(world.upkeep.minimumCrew);
    expect(state.favours[0]).toMatchObject({ party: 'aboard' });
    expect(holdParts(world, state).envoys).toBe(4);
  });

  it('goes ashore at the named port only, and the reply is then taken home for the fee', () => {
    const state = game('kilwa', 30);
    held(state, 'kilwa', envoy({ port: 'malindi' }));
    const away = 'There is no reply yet: the envoy’s party must first go ashore at Malindi.';
    expect(refused(state, complete())).toBe(away);
    expect(types(sailTo(state, 'mombasa'))).not.toContain('envoyAshore');
    expect(state.favours[0]).toMatchObject({ party: 'aboard' });
    const events = sailTo(state, 'malindi');
    expect(events).toContainEqual({ type: 'envoyAshore', patron: 'kilwa', shownAs: 'the Emir of Kilwa', favour: 1, port: 'malindi' });
    expect([holdParts(world, state).envoys, state.favours[0]]).toEqual([0, expect.objectContaining({ party: 'ashore' })]);
    expect(refused(state, complete())).toBe('That favor can be finished only in Kilwa.');
    sailTo(state, 'kilwa');
    const { silver } = state;
    expect(accepted(state, complete())[0]).toMatchObject({ type: 'replyDelivered', payment: 400, standing: 7 });
    expect([state.silver - silver, state.patrons.kilwa!.standing, state.patrons.kilwa!.favoursDone, state.favours])
      .toEqual([400, 37, 1, []]);
  });

  it('fails after its last day, the party leaving the ship at once if still aboard', () => {
    const state = game('kilwa', 30);
    held(state, 'kilwa', envoy({ lastDay: 1 }));
    const events = sleepUntil(state, 2);
    expect(events).toContainEqual(expect.objectContaining({ type: 'envoyFailed', partyAboard: true, standing: 3 }));
    expect(types(events)).not.toContain('favourFailed');
    expect([state.favours, holdParts(world, state).envoys, state.patrons.kilwa!.standing, state.patrons.kilwa!.favoursFailed])
      .toEqual([[], 0, 27, 1]);
    held(state, 'kilwa', envoy({ lastDay: 3 }));
    (state.favours[0] as Extract<Favour, { kind: 'envoy' }>).party = 'ashore';
    expect(sleepUntil(state, 4)).toContainEqual(expect.objectContaining({ type: 'envoyFailed', partyAboard: false }));
  });
});

describe('staying away', () => {
  const traded = (day: number | null, standing = 40) => {
    const state = game('malindi', standing, 400);
    state.lastTradeDay.mombasa = day;
    return state;
  };

  it('is asked only of a captain who has traded there within the year', () => {
    expect(asked(traded(null), 'stayAway', stays)).toBeNull();
    expect(asked(traded(34), 'stayAway', stays)).toBeNull();
    // On the last day of the year it can be taken up only that day.
    expect(asked(traded(35), 'stayAway', stays)).toMatchObject({ port: 'mombasa', acceptBy: 400, great: false });
    expect(asked(traded(400, 0), 'stayAway', retuned({ greatFavourChance: 1 }, stays))).toMatchObject({ great: false });
  });

  it('needs the least days left, and is faulted when it breaks a rule', () => {
    const state = traded(399);
    const offer = asked(state, 'stayAway', stays)!;
    const days = offer.lastDay - today(state);
    expect(offer.acceptBy).toBe(Math.min(429, offer.lastDay - 20));
    expect(asked(traded(399), 'stayAway', retuned({ minDaysToOffer: days + 1 }, stays))).toBeNull();
    const fault = (fields: Partial<Kind<'stayAway'>>) => offerFault(stays, state, { ...offer, ...fields });
    expect(fault({})).toBeNull();
    expect(fault({ port: 'aden' })).toMatch(/does not ask that/);
    expect(fault({ great: true })).toMatch(/never a great/);
    expect(fault({ lastDay: 419 })).toMatch(/too few days/);
    expect(fault({ acceptBy: offer.acceptBy - 1 })).toMatch(/last day to accept/);
    state.lastTradeDay.mombasa = 34;
    expect(fault({})).toMatch(/not traded there/);
  });

  it('notes the day of each purchase and sale', () => {
    const state = game('mombasa', 0, 7);
    expect(Object.values(state.lastTradeDay)).toEqual(world.ports.map(() => null));
    accepted(state, buy('rice', 2));
    expect(state.lastTradeDay.mombasa).toBe(7);
    state.place = at('aden');
    accepted(state, sell('rice'));
    expect([state.lastTradeDay.aden, state.lastTradeDay.kilwa]).toEqual([7, null]);
  });

  it('finishes by itself at the end of its last day, the rivals moved', () => {
    const state = game('malindi', 40);
    held(state, 'malindi', stay({ lastDay: 3 }));
    expect(refused(state, complete())).toBe('There is nothing to hand in: it ends by itself on its last day.');
    expect(listed(state, 'completeFavour')).toBe(false);
    expect(types(sleepUntil(state, 3))).not.toContain('stayAwayKept');
    const { silver } = state;
    const events = accepted(state, sleep);
    expect(events).toContainEqual(expect.objectContaining({ type: 'stayAwayKept', port: 'mombasa', standing: 4 }));
    expect(state.silver).toBeLessThan(silver);
    expect([state.favours, state.patrons.malindi!.standing, state.patrons.mombasa!.standing, state.patrons.malindi!.favoursDone])
      .toEqual([[], 44, 38, 1]);
  });

  it.each([['a purchase', buy('rice')], ['a sale', sell('rice')]])('fails at once on %s at the rival port', (_name, command) => {
    const state = game('malindi', 40);
    held(state, 'malindi', stay());
    accepted(state, buy('rice', 3));
    expect(favoursBrokenByTradeHere(world, state)).toEqual([]);
    state.place = at('mombasa');
    expect(favoursBrokenByTradeHere(world, state)).toEqual(state.favours);
    expect([listed(state, 'buy'), listed(state, 'sell')]).toEqual([true, true]);
    const { rice } = state.cargo;
    const events = accepted(state, command);
    expect(events).toContainEqual(expect.objectContaining({ type: 'stayAwayBroken', port: 'mombasa', standing: 3 }));
    expect(state.cargo.rice).not.toBe(rice);
    expect([state.favours, state.patrons.malindi!.standing, state.patrons.malindi!.favoursFailed]).toEqual([[], 37, 1]);
  });

  it('is not broken by calling, repairing, hiring, supplies or a ship', () => {
    const state = game('malindi', 40);
    held(state, 'malindi', stay());
    sailTo(state, 'mombasa');
    state.ship.hull -= 5;
    accepted(state, { type: 'repair', points: 5 });
    accepted(state, { type: 'dismissCrew', count: 1 });
    accepted(state, { type: 'hireCrew', count: 1 });
    accepted(state, { type: 'buySupplies', food: 1, water: 1 });
    accepted(state, { type: 'buyShip', ship: 'mtepe' });
    expect(state.favours).toHaveLength(1);
  });
});

describe('the new state', () => {
  const full = () => {
    const state = game('kilwa', 40);
    held(state, 'kilwa', envoy());
    held(state, 'calicut', house());
    held(state, 'malindi', stay());
    state.patrons.aden!.debt = 50;
    state.lastTradeDay.aden = 0;
    expect(checkInvariants(world, state)).toEqual([]);
    return state;
  };
  /** A held favour with its fields open to be spoiled. */
  const favour = (state: GameState, index: number) =>
    state.favours[index] as unknown as { sum: number; port: string; party: string };

  it('is kept through a save', () => {
    const state = full();
    const loaded = fromSave(world, toSave(world, state));
    expect(loaded.ok && loaded.state).toEqual(state);
  });

  it.each<[string, (state: GameState) => void, RegExp]>([
    ['a debt under nothing', (s) => (s.patrons.aden!.debt = -1), /debt to aden/],
    ['part of a silver owed', (s) => (s.patrons.aden!.debt = 1.5), /debt to aden/],
    ['a sum of nothing', (s) => (favour(s, 1).sum = 0), /sum of Favor 2/],
    ['an envoy to no port', (s) => (favour(s, 0).port = 'diu'), /names an unknown port, "diu"/],
    ['a party nowhere', (s) => (favour(s, 0).party = 'overboard'), /neither aboard nor ashore/],
    ['a stay away from no port', (s) => (favour(s, 2).port = 'diu'), /names an unknown port/],
    ['parties over the hold', (s) => (s.food = 56 * 40), /of a hold of 60/],
    ['a debtor with an offer', (s) => (s.patrons.aden!.offer = {
      patron: 'aden', kind: 'stayAway', port: 'hormuz', firstDay: null, lastDay: 50, deadline: 'thisSeason',
      change: 'spring-turn', great: false, acceptBy: 0,
    }, s.patrons.aden!.offerUntil = 30), /to whom silver is owed/],
    ['a trade to come', (s) => (s.lastTradeDay.aden = 1), /last trade at aden/],
    ['a trade at no port', (s) => (s.lastTradeDay.diu = null), /unknown port, "diu"/],
  ])('is checked: %s', (_name, spoil, fault) => {
    const state = full();
    spoil(state);
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(fault));
  });

  it('counts the parties against the hold, beside what would fit without them', () => {
    const state = game('kilwa');
    state.food = state.water = 0;
    held(state, 'kilwa', envoy());
    state.food = 56 * 40;
    expect(checkInvariants(world, state)).toEqual([]);
    state.food = 57 * 40;
    expect(checkInvariants(world, state)).toEqual(['Cargo and supplies take 61 of a hold of 60.']);
  });

  it('has a line for each new thing that happens, losses marked', () => {
    const who = { patron: 'aden', shownAs: 'the Emir of Aden', favour: 1 };
    const events: [SimEvent, boolean][] = [
      [{ type: 'goodsAboard', ...who, good: 'pepper', units: 1, sum: 2 }, false],
      [{ type: 'debtBegun', ...who, silver: 2 }, true],
      [{ type: 'debtPaid', ...who, silver: 2 }, false],
      [{ type: 'envoyAboard', ...who, port: 'aden' }, false],
      [{ type: 'envoyAshore', ...who, port: 'aden' }, false],
      [{ type: 'replyDelivered', ...who, payment: 400, standing: 7 }, false],
      [{ type: 'envoyFailed', ...who, standing: 3, partyAboard: true }, true],
      [{ type: 'stayAwayKept', ...who, port: 'aden', standing: 4 }, false],
      [{ type: 'stayAwayBroken', ...who, port: 'aden', standing: 3 }, true],
    ];
    for (const [event, loss] of events) {
      expect(eventWords(event).loss, event.type).toBe(loss);
      expect(eventWords(event).text).toContain('the Emir of Aden');
    }
  });

  it('takes the stand of an offer as before', () => {
    const state = game('cambay');
    const offer = asked(state, 'envoy', envoys)!;
    expect(standingOffer(envoys, state, 'cambay')).toEqual(offer);
    accepted(state, accept, envoys);
    expect(state.favours[0]).toMatchObject({ kind: 'envoy', party: 'aboard', port: offer.port });
    expect(shipType(world, state.ship).holdSpace - holdFree(world, state)).toBeGreaterThanOrEqual(4);
  });
});

describe('broken data for the new kinds is refused', () => {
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
  const row = (d: Raw, patron: number, kind: string) => d.patrons[patron]!.favours.find((entry) => entry.kind === kind)!;
  const index = (patron: number, kind: string) => fixedPatrons().patrons[patron]!.favours.findIndex((entry) => entry.kind === kind);
  const where = (patron: number, id: string, kind: string, field: string) =>
    `patrons.json, row ${patron + 1} (id "${id}"), field favours[${index(patron, kind)}].${field}: `;

  it.each<[string, (data: Raw) => void, string]>([
    ['an envoy to no port', (d) => (row(d, 0, 'envoy').to = ['diu']), `${where(0, 'kilwa', 'envoy', 'to[0]')}unknown port id "diu"`],
    ['an envoy to its own port', (d) => (row(d, 0, 'envoy').to = ['kilwa']),
      `${where(0, 'kilwa', 'envoy', 'to[0]')}must not be the patron’s own port`],
    ['staying away from no port', (d) => (row(d, 0, 'stayAway').port = 'diu'), `${where(0, 'kilwa', 'stayAway', 'port')}unknown port id "diu"`],
    ['staying away from home', (d) => (row(d, 0, 'stayAway').port = 'kilwa'),
      `${where(0, 'kilwa', 'stayAway', 'port')}must not be the patron’s own port`],
    ['house’s goods that are none', (d) => (row(d, 0, 'houseGoods').good = 'silk'),
      `${where(0, 'kilwa', 'houseGoods', 'good')}unknown good id "silk"`],
    ['a field of another kind', (d) => (row(d, 0, 'envoy').good = 'rice'), `${where(0, 'kilwa', 'envoy', 'good')}unknown field`],
  ])('with %s', (_name, spoil, message) => {
    expect(problems(spoil)).toEqual([message]);
  });

  it('with goods no one pays more for', () => {
    expect(problems(() => {}, { port: 'calicut', good: 'pepper', price: 10_000 })).toEqual(
      [`${where(6, 'calicut', 'houseGoods', 'good')}fewer than two ports pay more for "pepper" of port "calicut" than the house asks`]);
  });

  it('with a field missing, or a band that is none', () => {
    expect(problems((d) => delete row(d, 0, 'envoy').to)).toHaveLength(1);
    expect(problems((d) => delete row(d, 0, 'stayAway').port)).toHaveLength(1);
    expect(problems((d) => delete row(d, 0, 'houseGoods').good)).toHaveLength(1);
    expect(problems((d) => (d.envoyFromBand = 'loved'))).toEqual(['patrons.json, field envoyFromBand: unknown band id "loved"']);
    expect(problems((d) => (d.houseGoodsFromBand = 'loved'))).toEqual(['patrons.json, field houseGoodsFromBand: unknown band id "loved"']);
  });

  it.each(['deliver', 'houseGoods', 'stayAway'])('with a field that does not belong on a %s row', (kind) => {
    expect(problems((d) => Object.assign(row(d, 0, kind), { maximum: 3 })))
      .toEqual([`${where(0, 'kilwa', kind, 'maximum')}unknown field`]);
  });

  it('with an envoy bound nowhere', () => {
    const found = problems((d) => (row(d, 0, 'envoy').to = []));
    expect(found).toEqual([expect.stringContaining(where(0, 'kilwa', 'envoy', 'to'))]);
  });

  it('and the real rows load', () => {
    const kinds = testWorld().patrons.patrons.flatMap((patron) => patron.favours.map((favour) => favour.kind));
    expect([...new Set(kinds)].sort()).toEqual(['deliver', 'envoy', 'houseGoods', 'stayAway']);
  });
});
