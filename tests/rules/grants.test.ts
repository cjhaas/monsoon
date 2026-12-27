// What standing brings: the two privileges, the title, property and its yearly yield.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyFavourStanding, askingPrice, buildWorld, buyCost, buyPrice, buyPropertyRefusal, buyShipRefusal, captainPrices, checkInvariants,
  dispatch, fromDayNumber, fromSave, hashState, legalCommands, marketOf, midPrice, mostBuyable, propertyChoices, sellsGood,
  repairQuote, sellIncome, sellPrice, shipQuote, standingBand, stockOf, tavernRumour, toDayNumber, toSave,
  type Command, type GameState, type PropertyTier, type SimEvent, type World,
} from '../../src/sim';
import { eventWords } from '../../src/ui/sailing-words';
import { newState, rawData, travelled } from './helpers';
import { fixedPatrons, fixedWorld, onlyKinds } from './fixed-data';

const world = fixedWorld();
const { stepsPerDay, startDate } = world.config;
const retuned = (patrons: Partial<World['patrons']>, w = world): World => ({ ...w, patrons: { ...w.patrons, ...patrons } });
/** Patrons who ask nothing, so an audience is only an audience. */
const silent = onlyKinds(world);

const at = (port: string) => ({ kind: 'port', port }) as const;
const today = (state: GameState) => Math.floor(state.step / stepsPerDay);
const patronIds = world.patrons.patrons.map((patron) => patron.id);
const goodIds = world.goods.map((good) => good.id);

function stand(state: GameState, id: string, standing: number): void {
  Object.assign(state.patrons[id]!, { standing, highestBand: standingBand(world, standing).id });
}

/** A rich captain with an empty hold, in a port, of this standing with every patron. */
function game(port = 'calicut', standing = 0, day = 0): GameState {
  const state = Object.assign(travelled(world, newState(world, 1)), { place: at(port), step: day * stepsPerDay, silver: 1_000_000, food: 0, water: 0 });
  for (const id of patronIds) stand(state, id, standing);
  return state;
}

function accepted(state: GameState, command: Command, w = world): SimEvent[] {
  const result = dispatch(state, command, w);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(w, state)).toEqual([]);
  return result.events;
}

function refused(state: GameState, command: unknown, w = world): string {
  const before = hashState(state);
  const result = dispatch(state, command, w);
  if (result.ok) throw new Error('the command was done');
  expect(hashState(state)).toBe(before);
  return result.reason;
}

const buyProperty = (patron: string, tier: PropertyTier) => ({ type: 'buyProperty', patron, tier }) as const;
const sleep = { type: 'sleep' } as const;
const ask = { type: 'askAudience' } as const;
const types = (events: SimEvent[]) => events.map((event) => event.type);

describe('the privilege of trade', () => {
  /** Pepper at Calicut at rest: the port pays 80 and asks 88. */
  const prices = (state: GameState, port = 'calicut') => [buyPrice(world, state, port, 'pepper'), sellPrice(world, state, port, 'pepper')];

  it('halves the gap about its middle at Trusted, and not a point below', () => {
    const state = game('calicut', 39);
    expect(prices(state)).toEqual([88, 80]);
    stand(state, 'calicut', 40);
    expect(prices(state)).toEqual([86, 82]);
    stand(state, 'calicut', 39);
    expect(prices(state)).toEqual([88, 80]);
  });

  it('is in every figure the captain is quoted', () => {
    const [plain, trusted] = [game('calicut', 39), game('calicut', 40)];
    const figures = (state: GameState) => [
      buyCost(world, state, 'calicut', 'pepper', 5), sellIncome(world, state, 'calicut', 'pepper', 5),
    ];
    const [cost, income] = figures(plain);
    const [less, more] = figures(trusted);
    expect(less).toBeLessThan(cost!);
    expect(more).toBeGreaterThan(income!);
    // Silver for exactly ten at the privileged price buys ten.
    trusted.silver = buyCost(world, trusted, 'calicut', 'pepper', 10);
    expect(mostBuyable(world, trusted, 'pepper')).toBe(10);
    accepted(trusted, { type: 'buy', good: 'pepper', quantity: 10 });
    expect(trusted.silver).toBe(0);
    const owed = sellIncome(world, trusted, 'calicut', 'pepper', 10);
    accepted(trusted, { type: 'sell', good: 'pepper', quantity: 10 });
    expect(trusted.silver).toBe(owed);
  });

  it('holds only at the port of the patron who gives it, and at none with no patron', () => {
    const state = game('calicut', 0);
    stand(state, 'calicut', 100);
    expect(prices(state, 'aden')).toEqual(prices(game(), 'aden'));
    for (const id of patronIds) stand(state, id, 100);
    for (const port of ['mogadishu', 'muscat', 'goa']) expect(prices(state, port), port).toEqual(prices(game(), port));
  });

  it('moves the talk of the tavern with it', () => {
    const [plain, trusted] = [game('calicut', 0), game('calicut', 100)];
    const before = tavernRumour(world, plain)!;
    expect(tavernRumour(world, trusted)!.sell).toBe(sellIncome(world, trusted, tavernRumour(world, trusted)!.port, tavernRumour(world, trusted)!.good, 1));
    expect(before.sell).toBe(sellIncome(world, plain, before.port, before.good, 1));
  });

  it('leaves the gap at the share set, rounded up, taken evenly from both sides', () => {
    for (let mid = 1; mid <= 3000; mid += 1) {
      const ask = askingPrice(world.economy, mid);
      const { buy, sell } = captainPrices(world, mid, true);
      expect(buy - sell, `at ${mid}`).toBe(Math.ceil((ask - mid) / 2));
      const [off, on] = [ask - buy, sell - mid];
      expect(off === on || off === on + 1, `at ${mid}: ${off} off, ${on} on`).toBe(true);
      expect(captainPrices(world, mid, false)).toEqual({ buy: ask, sell: mid });
    }
    expect(captainPrices(retuned({ tradeGapFactor: 1 }), 200, true)).toEqual({ buy: 220, sell: 200 });
  });

  it('never lets a trade and its reverse gain silver, though the standing change between them', () => {
    const deal = fc.record({
      port: fc.constantFrom(...patronIds), good: fc.constantFrom(...goodIds), quantity: fc.integer({ min: 1, max: 20 }),
      stock: fc.integer({ min: 25, max: 600 }), first: fc.constantFrom(39, 40), then: fc.constantFrom(39, 40),
      buying: fc.boolean(),
    });
    fc.assert(fc.property(deal, ({ port, good, quantity, stock, first, then, buying }) => {
      const state = game(port, first);
      state.markets[port]![good] = stock;
      state.cargo[good] = buying ? 0 : quantity;
      state.cargoFrom[good] = buying ? {} : { unknown: quantity };
      const space = world.goods.find((entry) => entry.id === good)!.holdSpace;
      fc.pre(quantity * space <= 60 && quantity < stock && sellsGood(world, port, good));
      accepted(state, { type: buying ? 'buy' : 'sell', good, quantity });
      stand(state, port, then);
      accepted(state, { type: buying ? 'sell' : 'buy', good, quantity });
      expect(stockOf(state, port, good)).toBe(stock);
      expect(state.silver).toBeLessThanOrEqual(1_000_000);
    }), { numRuns: 1500 });
  }, 30_000);

  it('is in the ledger as soon as a gift brings it', () => {
    const state = game('calicut', 39);
    accepted(state, { type: 'giveGift', patron: 'calicut' });
    expect(state.patrons.calicut!.standing).toBe(41);
    expect(state.ledger.calicut!.prices.pepper).toEqual({ buy: 86, sell: sellIncome(world, state, 'calicut', 'pepper', 1) });
  });

  it('is gone from the ledger on the day the standing falls', () => {
    const state = game('calicut', 40, 500);
    state.favours = [{
      kind: 'deliver', good: 'rice', units: 2, payment: 1, patron: 'calicut', id: 1, acceptedDay: 400, firstDay: null,
      lastDay: 500, deadline: 'thisSeason', change: 'spring-turn', great: false,
    }];
    state.nextFavourId = 2;
    accepted(state, sleep);
    expect(state.patrons.calicut!.standing).toBe(37);
    expect(state.ledger.calicut!.prices.pepper!.buy).toBe(buyPrice(world, state, 'calicut', 'pepper'));
    expect(buyPrice(world, state, 'calicut', 'pepper'))
      .toBe(askingPrice(world.economy, midPrice(world.economy, marketOf(world, 'calicut', 'pepper'), stockOf(state, 'calicut', 'pepper'))));
  });
});

describe('the privilege of the Favoured', () => {
  it('takes a fifth off repairs, rounded up', () => {
    const [plain, favoured] = [game('aden', 59), game('aden', 60)];
    expect([1, 5, 25].map((points) => repairQuote(world, plain, points).silver)).toEqual([4, 20, 100]);
    expect([1, 5, 25].map((points) => repairQuote(world, favoured, points).silver)).toEqual([4, 16, 80]);
    favoured.ship.hull = 75;
    favoured.silver = 79;
    expect(refused(favoured, { type: 'repair', points: 25 })).toBe('There is not enough silver for the repair.');
    favoured.silver = 80 + 1000;
    const alone = structuredClone(favoured);
    stand(alone, 'aden', 59);
    alone.silver += 20;
    accepted(favoured, { type: 'repair', points: 25 });
    accepted(alone, { type: 'repair', points: 25 });
    expect(favoured.silver).toBe(alone.silver);
  });

  it('takes a fifth off ships at that port alone, and the trade-in is as anywhere', () => {
    const cases = [['aden', 'sanbuq', 2000, 1600], ['mombasa', 'mtepe', 800, 640], ['cambay', 'gujarati-merchantman', 9000, 7200]] as const;
    for (const [port, ship, price, less] of cases) {
      const [plain, favoured] = [game(port, 59), game(port, 60)];
      expect(shipQuote(world, plain, ship).price, ship).toBe(price);
      expect(shipQuote(world, favoured, ship).price, ship).toBe(less);
      expect(shipQuote(world, favoured, ship).tradeIn).toBe(shipQuote(world, plain, ship).tradeIn);
    }
    const state = game('mombasa', 60);
    state.silver = 0;
    // A sound sanbuq fetches 1000, and the mtepe is 640.
    accepted(state, { type: 'buyShip', ship: 'mtepe' });
    expect(state.silver).toBe(360);
    const goa = game('mogadishu', 100);
    expect(shipQuote(world, goa, 'mtepe').price).toBe(800);
    expect(repairQuote(world, goa, 5).silver).toBe(20);
  });

  it('never gains silver by buying a ship and trading back, here or elsewhere', () => {
    const sellers = world.ships.flatMap((ship) => ship.soldAt.map((port) => ({ ship: ship.id, port })));
    let trips = 0;
    for (const first of sellers) {
      for (const second of sellers) {
        if (first.ship === second.ship) continue;
        for (const standing of [[60, 60], [60, 59], [59, 60]]) {
          const state = game(first.port, standing[0]!);
          state.ship = { type: second.ship, hull: world.ships.find((ship) => ship.id === second.ship)!.sturdiness, crew: 12 };
          accepted(state, { type: 'buyShip', ship: first.ship });
          state.place = at(second.port);
          for (const id of patronIds) stand(state, id, standing[1]!);
          expect(buyShipRefusal(world, state, second.ship)).toBeNull();
          accepted(state, { type: 'buyShip', ship: second.ship });
          expect(state.silver).toBeLessThan(1_000_000);
          trips += 1;
        }
      }
    }
    expect(trips).toBeGreaterThan(20);
  });

  it('is refused as data when the discount would make a gain of it', () => {
    const problems = (tradeInFraction: number) => {
      const files = rawData();
      (files['harbour.json'] as Record<string, unknown>).tradeInFraction = tradeInFraction;
      const result = buildWorld(files);
      return result.ok ? [] : result.problems;
    };
    expect(problems(0.8)).toEqual([]);
    expect(problems(0.81)).toEqual(['patrons.json, field favouredDiscount: with tradeInFraction in harbour.json must not come to more than 1']);
  });
});

describe('a title', () => {
  const titled = (events: SimEvent[]) => events.filter((event) => event.type === 'titleGiven');

  it('is given at the first audience at Favoured, though there is nothing on offer', () => {
    const state = game('kilwa', 59);
    expect(titled(accepted(state, ask, silent))).toEqual([]);
    expect(state.patrons.kilwa!.title).toBe(false);
    stand(state, 'kilwa', 60);
    expect(accepted(state, ask, silent)).toEqual([
      expect.objectContaining({ type: 'audience', offer: null }),
      { type: 'titleGiven', patron: 'kilwa', shownAs: 'the Emir of Kilwa', title: 'Title at kilwa' },
    ]);
    expect(state.patrons.kilwa!.title).toBe(true);
    expect(titled(accepted(state, ask, silent))).toEqual([]);
  });

  it('is given only once, and kept when standing falls', () => {
    const state = game('kilwa', 60);
    accepted(state, ask);
    state.patrons.kilwa!.standing = 30;
    accepted(state, ask);
    expect(state.patrons.kilwa!.title).toBe(true);
    state.patrons.kilwa!.standing = 60;
    expect(titled(accepted(state, ask))).toEqual([]);
  });

  it('is not given by a house that is owed silver', () => {
    const state = game('kilwa', 60);
    state.patrons.kilwa!.debt = 10;
    expect(titled(accepted(state, ask))).toEqual([]);
    expect(state.patrons.kilwa!.title).toBe(false);
  });
});

describe('property', () => {
  const great = (state: GameState, id = 'kilwa') =>
    Object.assign(state.patrons[id]!, { favoursDone: 1, greatFavoursDone: 1 });
  const listed = (state: GameState) =>
    legalCommands(state, world).flatMap((command) => (command.type === 'buyProperty' ? [command.tier] : []));

  it.each<[PropertyTier, number, number, string, string]>([
    ['house', 39, 40, 'Trusted', 'the house at kilwa'],
    ['compound', 59, 60, 'Favored', 'the compound at kilwa'],
    ['land', 79, 80, 'Of the house', 'the land at kilwa'],
  ])('of the %s tier needs its band', (tier, below, enough, band, name) => {
    const state = game('kilwa', below);
    great(state);
    expect(refused(state, buyProperty('kilwa', tier))).toBe(
      `Your standing with the Emir of Kilwa must reach ${band} before you can buy ${name}.`,
    );
    expect(listed(state)).not.toContain(tier);
    stand(state, 'kilwa', enough);
    expect(listed(state)).toContain(tier);
    accepted(state, buyProperty('kilwa', tier));
  });

  it('costs its price, takes no time and is held from that day', () => {
    const state = game('kilwa', 60, 7);
    state.silver = 1000;
    expect(accepted(state, buyProperty('kilwa', 'house'))).toEqual([{
      type: 'propertyBought', patron: 'kilwa', shownAs: 'the Emir of Kilwa', tier: 'house', name: 'the house at kilwa', price: 1000,
    }]);
    // Favoured takes nothing off property.
    expect([state.silver, state.step, state.patrons.kilwa!.property]).toEqual([0, 7 * stepsPerDay, [{ tier: 'house', day: 7 }]]);
  });

  it('needs the silver', () => {
    const state = game('kilwa', 60);
    state.silver = 4999;
    expect(refused(state, buyProperty('kilwa', 'compound'))).toBe('There is not enough silver: the price of the compound at kilwa is 5,000 silver, 1 more than you have.');
    expect(listed(state)).toEqual(['house']);
  });

  it('for land needs a great favour done for that patron', () => {
    const state = game('kilwa', 80);
    great(state, 'aden');
    state.patrons.kilwa!.favoursDone = 5;
    expect(refused(state, buyProperty('kilwa', 'land'))).toBe('You must first have done a great favor for the Emir of Kilwa.');
    expect(listed(state)).toEqual(['house', 'compound']);
    great(state);
    expect(listed(state)).toEqual(['house', 'compound', 'land']);
    const two = retuned({ landGreatFavours: 2 });
    expect(buyPropertyRefusal(two, state, 'kilwa', 'land')).toMatch(/2 great favors/);
  });

  it('is one of each tier from a patron, in any order, and kept whatever the standing', () => {
    const state = game('kilwa', 80);
    great(state);
    for (const tier of ['land', 'house', 'compound'] as const) accepted(state, buyProperty('kilwa', tier));
    for (const tier of ['house', 'compound', 'land'] as const) {
      expect(refused(state, buyProperty('kilwa', tier))).toBe(`You already hold the ${tier} at kilwa from the Emir of Kilwa.`);
    }
    state.patrons.kilwa!.standing = 0;
    expect(checkInvariants(world, state)).toEqual([]);
    expect(state.patrons.kilwa!.property).toHaveLength(3);
    // Another patron's house is another property.
    state.place = at('aden');
    stand(state, 'aden', 40);
    accepted(state, buyProperty('aden', 'house'));
  });

  it('is not sold by a house that is owed, nor out of its port', () => {
    const state = game('kilwa', 80);
    state.patrons.kilwa!.debt = 10;
    expect(refused(state, buyProperty('kilwa', 'house'))).toMatch(/^You owe the Emir of Kilwa 10 silver/);
    expect(listed(state)).toEqual([]);
    state.patrons.kilwa!.debt = 0;
    state.place = at('aden');
    expect(refused(state, buyProperty('kilwa', 'house'))).toBe('Property from the Emir of Kilwa can be bought only in Kilwa.');
    expect(refused(state, buyProperty('lisbon', 'house'))).toBe('There is no patron called "lisbon".');
    expect(refused(state, { type: 'buyProperty', patron: 'aden', tier: 'palace' })).toMatch(/Not a valid command/);
  });

  it('can be asked about, tier by tier, with all that stands in the way', () => {
    const state = game('kilwa', 40);
    state.silver = 6000;
    state.patrons.kilwa!.property = [{ tier: 'house', day: 0 }];
    const choices = propertyChoices(world, state, 'kilwa');
    expect(choices.map((choice) => [choice.tier, choice.held, choice.reasons.length]))
      .toEqual([['house', { day: 0 }, 0], ['compound', null, 1], ['land', null, 3]]);
    expect(choices[2]!.row.price).toBe(20000);
    expect(choices[2]!.reasons.join(' ')).toMatch(/Of the house.*great favor.*20,000/);
    state.patrons.kilwa!.debt = 1;
    expect(propertyChoices(world, state, 'kilwa')[1]!.reasons[0]).toMatch(/You owe/);
  });
});

describe('the yearly yield', () => {
  const newYear = toDayNumber({ year: 1481, month: 1, day: 1 }, startDate);
  const next = newYear + 365;
  /** A captain with a house at Kilwa (100 a year) and a compound at Aden (500), lying in Goa. */
  function owner(day = 0): GameState {
    const state = game('goa', 60, day);
    state.patrons.kilwa!.property = [{ tier: 'house', day: 0 }];
    state.patrons.aden!.property = [{ tier: 'compound', day: 0 }];
    return state;
  }
  const paid = (events: SimEvent[]) => events.filter((event) => event.type === 'yieldPaid');
  const yields = { type: 'yieldPaid', silver: 600, properties: 2 };
  const sleepUntil = (state: GameState, day: number) => {
    const events: SimEvent[] = [];
    while (today(state) < day) events.push(...accepted(state, sleep));
    return paid(events);
  };

  it('is paid as 1 January begins, once in each year, for all that is held', () => {
    expect(fromDayNumber(newYear, startDate)).toEqual({ year: 1481, month: 1, day: 1 });
    const state = owner(newYear - 2);
    const bare = owner(newYear - 2);
    bare.patrons.kilwa!.property = [];
    bare.patrons.aden!.property = [];
    expect(sleepUntil(state, newYear - 1)).toEqual([]);
    expect(paid(accepted(state, sleep))).toEqual([yields]);
    expect(sleepUntil(bare, newYear)).toEqual([]);
    expect(state.silver - bare.silver).toBe(600);
    expect(sleepUntil(state, next - 1)).toEqual([]);
    expect(sleepUntil(state, next + 3)).toEqual([yields]);
  }, 30_000);

  it('is paid once by the longest time let pass at once, and by a wait', () => {
    const state = owner();
    const steps = world.config.maxStepsPerCommand;
    expect(steps).toBeGreaterThanOrEqual(365 * stepsPerDay);
    expect(paid(accepted(state, { type: 'advanceTime', steps }))).toEqual([yields]);
    const waiting = owner(newYear - 5);
    const events: SimEvent[] = [];
    while (today(waiting) < newYear) events.push(...accepted(waiting, { type: 'waitForWind', change: 'spring-turn' }));
    expect(paid(events)).toEqual([yields]);
  }, 30_000);

  it('is paid at sea', () => {
    const state = owner(newYear - 2);
    Object.assign(state, { food: 600, water: 600 });
    accepted(state, { type: 'setCourse', destination: at('aden') });
    expect(paid(accepted(state, { type: 'advanceTime', steps: 3 * stepsPerDay }))).toEqual([yields]);
    expect(state.place.kind).toBe('sea');
  });

  it('first comes on the next 1 January for what is bought on the day', () => {
    const state = game('kilwa', 40, newYear);
    accepted(state, buyProperty('kilwa', 'house'));
    expect(sleepUntil(state, newYear + 30)).toEqual([]);
    state.step = (next - 1) * stepsPerDay;
    expect(paid(accepted(state, sleep))).toEqual([{ type: 'yieldPaid', silver: 100, properties: 1 }]);
  }, 30_000);

  it('pays for every property held from one patron', () => {
    const state = game('goa', 80, newYear - 1);
    state.patrons.kilwa!.property = [{ tier: 'house', day: 0 }, { tier: 'compound', day: 0 }, { tier: 'land', day: 0 }];
    expect(paid(accepted(state, sleep))).toEqual([{ type: 'yieldPaid', silver: 2600, properties: 3 }]);
  });

  it('is paid whatever the standing now is', () => {
    const state = owner(newYear - 1);
    for (const id of patronIds) stand(state, id, 0);
    expect(paid(accepted(state, sleep))).toEqual([yields]);
  });

  it('meets the day’s charges, so that no stake is advanced to one with property', () => {
    const state = owner(newYear - 1);
    state.silver = 0;
    const events = accepted(state, sleep);
    expect(types(events)).toEqual(['yieldPaid']);
    expect(state.silver).toBe(600 - 24);
  });
});

describe('what is given is kept when standing truly falls', () => {
  /** A favour for Kilwa whose last day is today: at the day's end it fails. */
  function failing(state: GameState): void {
    state.favours = [{
      kind: 'deliver', good: 'rice', units: 2, payment: 1, patron: 'kilwa', id: 1, acceptedDay: 0, firstDay: null,
      lastDay: today(state), deadline: 'thisSeason', change: 'spring-turn', great: false,
    }];
    state.nextFavourId = 2;
  }
  const ways: [string, (standing: number) => [GameState, () => void]][] = [
    ['a favor failed', (standing) => {
      const state = game('goa', standing);
      failing(state);
      return [state, () => accepted(state, sleep)];
    }],
    ['long absence', (standing) => {
      const state = game('goa', standing, 394);
      state.patrons.kilwa!.lastCallDay = 0;
      return [state, () => accepted(state, sleep)];
    }],
    ['a favor done for a rival', (standing) => {
      const state = game('goa', standing);
      return [state, () => applyFavourStanding(world, state, 'malindi', 10)];
    }],
  ];

  it.each(ways)('a title, after %s', (_name, make) => {
    const [state, fall] = make(60);
    state.patrons.kilwa!.title = true;
    fall();
    expect(state.patrons.kilwa!.standing).toBeLessThan(60);
    expect(state.patrons.kilwa!.title).toBe(true);
    expect(checkInvariants(world, state)).toEqual([]);
  });

  it.each(ways)('property, after %s', (_name, make) => {
    const [state, fall] = make(40);
    state.patrons.kilwa!.property = [{ tier: 'house', day: 0 }];
    fall();
    expect(state.patrons.kilwa!.standing).toBeLessThan(40);
    expect(state.patrons.kilwa!.property).toEqual([{ tier: 'house', day: 0 }]);
    expect(checkInvariants(world, state)).toEqual([]);
  });
});

describe('the state of grants', () => {
  const full = () => {
    const state = game('kilwa', 80);
    Object.assign(state.patrons.kilwa!, { title: true, favoursDone: 1, greatFavoursDone: 1 });
    state.patrons.kilwa!.property = [{ tier: 'house', day: 0 }, { tier: 'land', day: 0 }];
    expect(checkInvariants(world, state)).toEqual([]);
    return state;
  };
  const kilwa = (state: GameState) => state.patrons.kilwa!;

  it('is kept by a save', () => {
    const state = full();
    const loaded = fromSave(world, toSave(world, state));
    expect(loaded.ok && loaded.state).toEqual(state);
  });

  it.each<[string, (state: GameState) => void, RegExp]>([
    ['a title not said', (s) => Object.assign(kilwa(s), { title: undefined }), /title/],
    ['an unknown tier', (s) => (kilwa(s).property[0]!.tier = 'palace' as PropertyTier), /unknown tier/],
    ['a tier twice', (s) => (kilwa(s).property[1]!.tier = 'house'), /house from kilwa is held twice/],
    ['a day to come', (s) => (kilwa(s).property[0]!.day = 1), /not yet come/],
    ['part of a day', (s) => (kilwa(s).property[0]!.day = -0.5), /day The house from kilwa was bought/],
  ])('is checked: %s', (_name, spoil, fault) => {
    const state = full();
    spoil(state);
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(fault));
  });

  it('loads and passes though the data has since asked more for what is held', () => {
    const state = game('kilwa', 60);
    Object.assign(state.patrons.kilwa!, { title: true, favoursDone: 1, greatFavoursDone: 1 });
    state.patrons.kilwa!.property = [{ tier: 'house', day: 0 }, { tier: 'land', day: 0 }];
    const stricter = retuned({
      favouredFromBand: 'house', propertyBands: { house: 'house', compound: 'house', land: 'house' }, landGreatFavours: 5,
    });
    const loaded = fromSave(stricter, toSave(stricter, state));
    expect(loaded.ok ? loaded.state : loaded.reason).toEqual(state);
    expect(checkInvariants(stricter, state)).toEqual([]);
  });

  it('has a line for each new thing that happens', () => {
    const who = { patron: 'aden', shownAs: 'the Emir of Aden' };
    const events: [SimEvent, string][] = [
      [{ type: 'titleGiven', ...who, title: 'Shipmaster' }, 'The Emir of Aden has given you a title: Shipmaster'],
      [{ type: 'propertyBought', ...who, tier: 'house', name: 'a house', price: 10 }, 'You have bought a house from the Emir of Aden: −10 silver'],
      [{ type: 'yieldPaid', silver: 600, properties: 2 }, 'Your property has yielded +600 silver (2 holdings)'],
      [{ type: 'yieldPaid', silver: 100, properties: 1 }, 'Your property has yielded +100 silver (1 holding)'],
    ];
    for (const [event, text] of events) expect(eventWords(event)).toEqual({ text, loss: false });
  });

  const refusedData = (spoil: (data: Record<string, any>) => void) => {
    const data = fixedPatrons() as unknown as Record<string, any>;
    spoil(data);
    const files = { ...rawData(), 'patrons.json': data };
    // Nothing traded in, so that the check of the discount against it cannot answer for another.
    (files['harbour.json'] as Record<string, unknown>).tradeInFraction = 0;
    const result = buildWorld(files);
    return result.ok ? [] : result.problems;
  };

  it.each<[string, number]>([
    ['tradeGapFactor', 0], ['tradeGapFactor', -0.5], ['tradeGapFactor', 1.01],
    ['favouredDiscount', -0.1], ['favouredDiscount', 1], ['favouredDiscount', 1.5], ['landGreatFavours', -1],
  ])('refuses a %s of %d', (field, value) => {
    expect(refusedData((data) => (data[field] = value)))
      .toContainEqual(expect.stringMatching(new RegExp(`^patrons\\.json, field ${field}: `)));
  });

  it.each<[string, (data: Record<string, any>) => void, RegExp]>([
    ['a property row short of a field', (d) => delete d.patrons[0].properties[1].tenure, /row 1 \(id "kilwa"\), field properties\[1\]\.tenure: /],
    ['a property row with one too many', (d) => (d.patrons[0].properties[1].rent = 1), /field properties\[1\]\.rent: unknown field/],
    ['a title short of a field', (d) => delete d.patrons[0].title.prestige, /row 1 \(id "kilwa"\), field title\.prestige: /],
    ['a title with one too many', (d) => (d.patrons[0].title.rank = 1), /field title\.rank: unknown field/],
  ])('refuses %s', (_name, spoil, fault) => {
    expect(refusedData(spoil)).toContainEqual(expect.stringMatching(fault));
  });

  it.each<[string, (data: Record<string, unknown>) => void, string]>([
    ['a privilege from no band', (d) => (d.tradePrivilegeFromBand = 'loved'), 'field tradePrivilegeFromBand'],
    ['a discount from no band', (d) => (d.favouredFromBand = 'loved'), 'field favouredFromBand'],
    ['property from no band', (d) => (d.propertyBands = { house: 'trusted', compound: 'loved', land: 'house' }), 'field propertyBands.compound'],
  ])('refuses data with %s', (_name, spoil, field) => {
    const data = fixedPatrons() as unknown as Record<string, unknown>;
    spoil(data);
    const result = buildWorld({ ...rawData(), 'patrons.json': data });
    expect(result.ok ? [] : result.problems).toEqual([`patrons.json, ${field}: unknown band id "loved"`]);
  });
});
