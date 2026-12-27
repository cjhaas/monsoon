import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  askingPrice, buildWorld, buyCost, buyPrice, dispatch, hashState, holdFree, holdUsed, legalCommands, marketOf,
  midPrice, recoveredStock, sellIncome, sellPrice, stockOf,
  type Command, type GameState,
} from '../../src/sim';
import { newState, rawData } from './helpers';
import { fixedWorld } from './fixed-data';

const world = fixedWorld();
const { stepsPerDay } = world.config;
const rules = world.economy;
const portIds = world.ports.map((port) => port.id);
const goodIds = world.goods.map((good) => good.id);
const anyPort = fc.constantFrom(...portIds);
const anyGood = fc.constantFrom(...goodIds);

/** A new game at Calicut, with room and money to trade if asked. */
function game(changes: Partial<GameState> = {}): GameState {
  return Object.assign(newState(world, 1), changes);
}

/** A rich ship with an empty hold, so only the rule under test refuses. */
function trader(port = 'calicut'): GameState {
  return game({ silver: 1_000_000, food: 0, water: 0, place: { kind: 'port', port } });
}

function accepted(state: GameState, command: Command): void {
  expect(dispatch(state, command, world)).toMatchObject({ ok: true });
}

function refused(state: GameState, command: unknown): string {
  const before = hashState(state);
  const result = dispatch(state, command, world);
  if (result.ok) throw new Error('the command was done');
  expect(hashState(state)).toBe(before);
  return result.reason;
}

function passDays(state: GameState, days: number): void {
  accepted(state, { type: 'advanceTime', steps: days * stepsPerDay });
}

describe('the price', () => {
  it('falls as stock rises', async () => {
    const market = { price: 100, stock: 100 };
    expect([25, 100, 400].map((stock) => midPrice(rules, market, stock))).toEqual([200, 100, 50]);
    await fc.assert(
      fc.property(anyPort, anyGood, fc.integer({ min: 1, max: 100_000 }), (port, good, stock) => {
        const row = marketOf(world, port, good);
        expect(midPrice(rules, row, stock + 1)).toBeLessThanOrEqual(midPrice(rules, row, stock));
      }),
    );
  });

  it('is a whole number inside its limits at any stock', async () => {
    await fc.assert(
      fc.property(anyPort, anyGood, fc.integer({ min: 1, max: 1_000_000_000 }), (port, good, stock) => {
        const row = marketOf(world, port, good);
        const price = midPrice(rules, row, stock);
        expect(Number.isInteger(price)).toBe(true);
        expect(price).toBeGreaterThanOrEqual(row.price * rules.minPriceFactor);
        expect(price).toBeLessThanOrEqual(row.price * rules.maxPriceFactor);
      }),
    );
    const market = { price: 110, stock: 100 };
    expect([midPrice(rules, market, 1), midPrice(rules, market, 1_000_000)]).toEqual([275, 44]);
  });

  it('to buy is always more than the price paid, by at least the spread', async () => {
    await fc.assert(
      fc.property(anyPort, anyGood, fc.integer({ min: 1, max: 100_000 }), (port, good, stock) => {
        const mid = midPrice(rules, marketOf(world, port, good), stock);
        const asked = askingPrice(rules, mid);
        expect(Number.isInteger(asked)).toBe(true);
        expect(asked).toBeGreaterThan(mid);
        expect(asked).toBeGreaterThanOrEqual(mid * (1 + rules.spread) - 1e-6);
      }),
    );
    expect([askingPrice(rules, 100), askingPrice({ ...rules, spread: 0 }, 100)]).toEqual([110, 101]);
  });

  it('is raised by buying and lowered by selling', () => {
    const state = trader();
    const start = sellPrice(world, state, 'calicut', 'cinnamon');
    accepted(state, { type: 'buy', good: 'cinnamon', quantity: 10 });
    const dearer = sellPrice(world, state, 'calicut', 'cinnamon');
    expect(dearer).toBeGreaterThan(start);
    accepted(state, { type: 'sell', good: 'cinnamon', quantity: 5 });
    expect(sellPrice(world, state, 'calicut', 'cinnamon')).toBeLessThan(dearer);
  });
});

describe('buying and selling', () => {
  it('prices a quantity one unit at a time and moves goods, stock and silver', () => {
    const state = trader();
    const market = marketOf(world, 'calicut', 'pepper');
    const mid = (stock: number) => midPrice(rules, market, stock);
    const start = market.stock;
    const cost = [start, start - 1, start - 2].reduce((sum, stock) => sum + askingPrice(rules, mid(stock)), 0);
    expect(buyCost(world, state, 'calicut', 'pepper', 3)).toBe(cost);
    accepted(state, { type: 'buy', good: 'pepper', quantity: 3 });
    expect([state.silver, state.cargo.pepper, stockOf(state, 'calicut', 'pepper')]).toEqual([1_000_000 - cost, 3, start - 3]);

    const income = mid(start - 2) + mid(start - 1);
    expect(sellIncome(world, state, 'calicut', 'pepper', 2)).toBe(income);
    accepted(state, { type: 'sell', good: 'pepper', quantity: 2 });
    expect([state.silver, state.cargo.pepper, stockOf(state, 'calicut', 'pepper')]).toEqual([
      1_000_000 - cost + income, 1, start - 1,
    ]);
  });

  it('pays for each unit sold the price at the stock it makes, even in a thin market', () => {
    const state = trader();
    state.markets.calicut!.cinnamon = 5; // thin, but below the price limit
    const market = marketOf(world, 'calicut', 'cinnamon');
    const silver = state.silver;
    accepted(state, { type: 'buy', good: 'cinnamon', quantity: 1 });
    expect(sellIncome(world, state, 'calicut', 'cinnamon', 1)).toBe(midPrice(rules, market, 5));
    accepted(state, { type: 'sell', good: 'cinnamon', quantity: 1 });
    expect(state.silver).toBeLessThan(silver);
  });

  it('can take all but the last unit of a market', () => {
    const state = trader('aden');
    state.markets.aden!.pearls = 5;
    expect(refused(state, { type: 'buy', good: 'pearls', quantity: 5 })).toBe('The market has only 4 to sell.');
    accepted(state, { type: 'buy', good: 'pearls', quantity: 4 });
    expect(stockOf(state, 'aden', 'pearls')).toBe(1);
  });

  it.each<[string, () => GameState, unknown, RegExp]>([
    ['buying at sea', () => game({ place: { kind: 'sea', position: { longitude: 65, latitude: 10 } } }), { type: 'buy', good: 'rice', quantity: 1 }, /only in port/],
    ['selling at sea', () => game({ place: { kind: 'sea', position: { longitude: 65, latitude: 10 } } }), { type: 'sell', good: 'rice', quantity: 1 }, /only in port/],
    ['buying an unknown good', () => game(), { type: 'buy', good: 'silk', quantity: 1 }, /no good called "silk"/],
    ['selling an unknown good', () => game(), { type: 'sell', good: 'silk', quantity: 1 }, /no good called "silk"/],
    ['buying without the silver', () => game({ silver: 10 }), { type: 'buy', good: 'pepper', quantity: 1 }, /not enough silver/],
    ['buying past the hold', () => trader(), { type: 'buy', good: 'rice', quantity: 21 }, /not room in the hold/],
    ['buying more than the market has', () => trader(), { type: 'buy', good: 'rice', quantity: 1_000_000_000 }, new RegExp(`market has only ${marketOf(world, 'calicut', 'rice').stock - 1}`)],
    ['selling what is not aboard', () => game(), { type: 'sell', good: 'rice', quantity: 1 }, /^There is none aboard to sell\.$/],
    ['buying nothing', () => game(), { type: 'buy', good: 'rice', quantity: 0 }, /Not a valid command/],
    ['selling part of a unit', () => game(), { type: 'sell', good: 'rice', quantity: 1.5 }, /Not a valid command/],
  ])('refuses %s', (_name, make, command, reason) => {
    expect(refused(make(), command)).toMatch(reason);
  });

  it('shares the hold with supplies', () => {
    const state = trader();
    accepted(state, { type: 'buy', good: 'rice', quantity: 20 }); // all 60 hold units
    expect([holdUsed(world, state), holdFree(world, state)]).toEqual([60, 0]);
    expect(refused(state, { type: 'buySupplies', food: 0, water: 1 })).toMatch(/not room in the hold/);
    expect(legalCommands(state, world).some((command) => command.type === 'buySupplies')).toBe(false);

    const stocked = trader();
    accepted(stocked, { type: 'buySupplies', food: 60 * 40, water: 0 });
    expect(refused(stocked, { type: 'buy', good: 'cinnamon', quantity: 1 })).toMatch(/not room in the hold/);
  });

  it('is listed by legalCommands only when it would be done', () => {
    const state = game({ cargo: { ...game().cargo, horses: 1 } });
    const commands = legalCommands(state, world);
    expect(commands).toContainEqual({ type: 'sell', good: 'horses', quantity: 1 });
    expect(commands.filter((command) => command.type === 'sell')).toHaveLength(1);
    for (const command of commands) accepted(structuredClone(state), command);
  });

  it('never gains silver when done and undone in one port', async () => {
    const trade = fc.record({ buying: fc.boolean(), good: anyGood, quantity: fc.integer({ min: 1, max: 25 }) });
    await fc.assert(
      fc.property(anyPort, fc.array(trade, { maxLength: 20 }), fc.array(fc.integer({ min: 0, max: 40 }), { minLength: 9, maxLength: 9 }), fc.integer({ min: 2, max: 400 }), (port, trades, holdings, stock) => {
        const state = trader(port);
        for (const good of goodIds) state.markets[port]![good] = stock;
        state.cargo = Object.fromEntries(goodIds.map((good, i) => [good, holdings[i] ?? 0]));
        const start = { silver: state.silver, cargo: { ...state.cargo } };
        for (const { buying, good, quantity } of trades) {
          dispatch(state, { type: buying ? 'buy' : 'sell', good, quantity }, world);
        }
        // Put the cargo back as it was, whatever that takes.
        for (const good of goodIds) {
          const change = (state.cargo[good] ?? 0) - (start.cargo[good] ?? 0);
          if (change > 0) accepted(state, { type: 'sell', good, quantity: change });
        }
        for (const good of goodIds) {
          const short = (start.cargo[good] ?? 0) - (state.cargo[good] ?? 0);
          // Buy back directly: the starting cargo may be more than the hold takes.
          if (short > 0) {
            state.silver -= buyCost(world, state, port, good, short);
            state.markets[port]![good]! -= short;
            state.cargo[good]! += short;
          }
        }
        expect(state.cargo).toEqual(start.cargo);
        expect(state.silver).toBeLessThanOrEqual(start.silver);
      }),
      { numRuns: 200 },
    );
  });
});

describe('stocks from day to day', () => {
  it('recover a share of the gap, at least 1, and never pass the resting level', () => {
    const recover = (stock: number) => recoveredStock(rules, stock, 300);
    expect([recover(100), recover(500), recover(299), recover(301), recover(300)]).toEqual([106, 494, 300, 300, 300]);
  });

  it('drift back toward the resting level with no trade', () => {
    const state = game();
    state.markets.kilwa!.rice = 5;
    state.markets.mombasa!.rice = 900;
    passDays(state, 120);
    expect(Math.abs(stockOf(state, 'kilwa', 'rice') - marketOf(world, 'kilwa', 'rice').stock)).toBeLessThan(120);
    expect(Math.abs(stockOf(state, 'mombasa', 'rice') - marketOf(world, 'mombasa', 'rice').stock)).toBeLessThan(120);
  });

  it('vary a little each day, by the seed, and never below 1', () => {
    const state = game();
    passDays(state, 1);
    const changes = portIds.flatMap((port) =>
      goodIds.map((good) => {
        const { stock } = marketOf(world, port, good);
        const largest = Math.max(1, Math.round(stock * rules.dailyVariation));
        const change = stockOf(state, port, good) - stock;
        expect(Math.abs(change)).toBeLessThanOrEqual(largest);
        return change;
      }),
    );
    expect(new Set(changes).size).toBeGreaterThan(3);

    state.markets.goa!.gold = 1;
    for (let day = 0; day < 30; day += 1) {
      state.markets.goa!.gold = 1;
      passDays(state, 1);
      expect(stockOf(state, 'goa', 'gold')).toBeGreaterThanOrEqual(1);
    }
  });

  it('are the same for the same seed and commands, and survive JSON', () => {
    const play = (seed: number) => {
      const state = newState(world, seed);
      accepted(state, { type: 'buy', good: 'pepper', quantity: 5 });
      passDays(state, 40);
      return state;
    };
    const state = play(7);
    expect(hashState(play(7))).toBe(hashState(state));
    expect(play(8).markets).not.toEqual(state.markets);
    const loaded = JSON.parse(JSON.stringify(state)) as GameState;
    passDays(loaded, 10);
    passDays(state, 10);
    expect(hashState(loaded)).toBe(hashState(state));
  });
});

describe('the starting markets', () => {
  it('give every port at least two other ports where something bought there sells for more', () => {
    const state = game();
    for (const from of portIds) {
      const profitable = portIds.filter(
        (to) => to !== from && goodIds.some((good) => sellPrice(world, state, to, good) > buyPrice(world, state, from, good)),
      );
      expect(profitable.length, from).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('the price ledger', () => {
  const seen = (state: GameState, port: string) =>
    Object.fromEntries(
      goodIds.map((good) => [good, { buy: buyPrice(world, state, port, good), sell: sellIncome(world, state, port, good, 1) }]),
    );

  function sailTo(state: GameState, port: string): void {
    accepted(state, { type: 'setCourse', destination: { kind: 'port', port } });
    const result = dispatch(state, { type: 'advanceTime', steps: 365 * stepsPerDay }, world);
    expect(result.ok && result.events).toContainEqual({ type: 'arrived', port });
  }

  it('starts with the start port only', () => {
    const state = game();
    expect(state.ledger).toEqual({ calicut: { arrived: 0, day: 0, prices: seen(state, 'calicut'), before: null } });
  });

  it('follows the port while the ship is there, and keeps the last visit as before', () => {
    const state = game({ silver: 100_000 });
    accepted(state, { type: 'buy', good: 'pepper', quantity: 10 });
    expect(state.ledger.calicut).toEqual({ arrived: 0, day: 0, prices: seen(state, 'calicut'), before: null });
    passDays(state, 2);
    expect(state.ledger.calicut).toEqual({ arrived: 0, day: 2, prices: seen(state, 'calicut'), before: null });
    const left = structuredClone(state.ledger.calicut!);

    sailTo(state, 'colombo');
    const arrival = Math.floor(state.step / stepsPerDay);
    expect(state.ledger.colombo).toEqual({ arrived: arrival, day: arrival, prices: seen(state, 'colombo'), before: null });
    // Nothing is learned about a port once the ship has left it.
    expect(state.ledger.calicut).toEqual(left);
    expect(state.ledger.goa).toBeUndefined();

    sailTo(state, 'calicut');
    expect(state.ledger.calicut?.before).toEqual({ day: left.day, prices: left.prices });
    expect(state.ledger.calicut?.day).toBe(Math.floor(state.step / stepsPerDay));
    expect(state.ledger.calicut?.prices).toEqual(seen(state, 'calicut'));
  });

  it('dates a visit from its arrival: days in port do not move it, the next arrival does', () => {
    const state = game({ silver: 100_000 });
    sailTo(state, 'colombo');
    const first = state.ledger.colombo!.arrived;
    expect(first).toBeGreaterThan(0);
    passDays(state, 3);
    expect(state.ledger.colombo).toMatchObject({ arrived: first, day: first + 3 });
    sailTo(state, 'calicut');
    sailTo(state, 'colombo');
    expect(state.ledger.colombo!.arrived).toBe(Math.floor(state.step / stepsPerDay));
    expect(state.ledger.colombo!.arrived).toBeGreaterThan(first + 3);
  });
});

describe('a broken economy.json is refused', () => {
  type Economy = Record<string, unknown> & { markets: Record<string, unknown>[] };
  it.each<[string, (economy: Economy) => void, string | RegExp]>([
    ['an unknown port id', (e) => (e.markets[0]!.port = 'lisbon'), 'economy.json, row 1, field port: unknown port id "lisbon"'],
    ['an unknown good id', (e) => (e.markets[1]!.good = 'silk'), 'economy.json, row 2, field good: unknown good id "silk"'],
    ['a duplicate pair', (e) => (e.markets[1]!.good = 'pepper'), 'economy.json, row 2, field good: a second row for port "kilwa" and good "pepper"'],
    ['a missing pair', (e) => e.markets.pop(), 'economy.json, field markets: no row for port "colombo" and good "rice"'],
    ['a negative price', (e) => (e.markets[2]!.price = -1), /^economy\.json, row 3, field price: /],
    ['a zero stock', (e) => (e.markets[0]!.stock = 0), /^economy\.json, row 1, field stock: /],
    ['a negative spread', (e) => (e.spread = -0.1), /^economy\.json, field spread: /],
  ])('with %s', (_name, change, message) => {
    const files = rawData();
    change(files['economy.json'] as Economy);
    const result = buildWorld(files);
    const problems = result.ok ? [] : result.problems;
    expect(problems).toContainEqual(typeof message === 'string' ? message : expect.stringMatching(message));
  });
});
