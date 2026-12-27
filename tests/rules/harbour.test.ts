import { describe, expect, it } from 'vitest';
import {
  buildWorld, closedSeason, comingChanges, dispatch, fromDayNumber, hashState, isClosed, legalCommands, repairQuote, sellIncome, sellPrice, shipQuote, shipType, buyPrice, sellsGood, tavernRumour, toDayNumber, turnDays, usualDay, windForecast, type Command, type DispatchResult, type GameState, type World, rumourOrder, seedRandom, nextInt,
} from '../../src/sim';
import { newState, rawData } from './helpers';
import { fixedWorld } from './fixed-data';

const world = fixedWorld();
const soldIn = (port: string) => world.goods.filter((good) => sellsGood(world, port, good.id));
const { stepsPerDay } = world.config;
const harbour = world.harbour;
const changeIds = ['autumn-turn', 'closes:west-india', 'opens:west-india', 'spring-turn'];

function game(changes: Partial<GameState> = {}, seed = 1): GameState {
  return Object.assign(newState(world, seed), changes);
}

const at = (port: string) => ({ kind: 'port', port }) as const;
const atSea = { kind: 'sea', position: { longitude: 65, latitude: 10 } } as const;
const day = (month: number, date: number, year = 1481) =>
  toDayNumber({ year, month, day: date }, world.config.startDate);
const today = (state: GameState) => Math.floor(state.step / stepsPerDay);

function accepted(state: GameState, command: Command, w: World = world): Extract<DispatchResult, { ok: true }> {
  const result = dispatch(state, command, w);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

function refused(state: GameState, command: unknown): string {
  const before = hashState(state);
  const result = dispatch(state, command, world);
  if (result.ok) throw new Error('the command was done');
  expect(hashState(state)).toBe(before);
  return result.reason;
}

const cargo = (units: Record<string, number>) => ({ ...newState(world, 1).cargo, ...units });
const damaged = (hull: number, changes: Partial<GameState> = {}) => {
  const state = game(changes);
  state.ship.hull = hull;
  return state;
};
const withCourse = () => {
  const state = game();
  accepted(state, { type: 'setCourse', destination: at('colombo') });
  return state;
};

describe('a new game', () => {
  it('can leave every port on day 0, whatever the seed', () => {
    const stuck: string[] = [];
    for (let seed = 1; seed <= 200; seed += 1) {
      const state = newState(world, seed);
      for (const port of world.ports) {
        state.place = at(port.id);
        state.course = null;
        const leaves = world.ports.some(
          (other) => other.id !== port.id && dispatch(state, { type: 'setCourse', destination: at(other.id) }, world).ok,
        );
        if (!leaves) stuck.push(`seed ${seed}, ${port.id}`);
      }
    }
    expect(stuck).toEqual([]);
  });
});

describe('sleeping', () => {
  it('passes one day and charges it', () => {
    const state = game({ step: 2 });
    accepted(state, { type: 'sleep' });
    expect(state.step).toBe(2 + stepsPerDay);
    expect(state.silver).toBe(1500 - 24);
  });

  it('is refused at sea, and with a course set so the ship does not slip away', () => {
    expect(refused(game({ place: atSea }), { type: 'sleep' })).toMatch(/only in port/);
    expect(refused(withCourse(), { type: 'sleep' })).toMatch(/course is set/);
  });
});

describe('wind changes', () => {
  it('are the two turns and the closing and opening of each closed coast, soonest first', () => {
    const changes = comingChanges(world, game());
    expect(changes.map((change) => change.id)).toEqual(['autumn-turn', 'spring-turn', 'closes:west-india', 'opens:west-india']);
    expect(changes.map((change) => change.name)).toEqual([
      'The autumn turn of the wind', 'The spring turn of the wind',
      'The west coast of India closes', 'The west coast of India opens',
    ]);
    const spring = turnDays(world, 1, 1481).spring;
    const season = closedSeason(world, 1, 'west-india', 1481);
    expect(changes.map((change) => change.day)).toEqual([turnDays(world, 1, 1480).autumn, spring, season.closes, season.opens]);
  });

  it('look into next year only once this year\'s day has come', () => {
    const spring = turnDays(world, 1, 1481).spring;
    const next = (on: number) => comingChanges(world, game({ step: on * stepsPerDay })).find((c) => c.id === 'spring-turn');
    expect(next(spring - 1)?.day).toBe(spring);
    expect(next(spring)?.day).toBe(turnDays(world, 1, 1482).spring);
  });
});

describe('waiting for the wind', () => {
  it.each(changeIds)('for %s ends on the true day and costs what the days cost one by one', (id) => {
    const state = game({ silver: 100_000 });
    const slept = structuredClone(state);
    const target = comingChanges(world, state).find((change) => change.id === id)!.day;
    accepted(state, { type: 'waitForWind', change: id });
    expect(state.step).toBe(target * stepsPerDay);
    for (let i = 0; i < target; i += 1) accepted(slept, { type: 'sleep' });
    expect(hashState(state)).toBe(hashState(slept));
    expect(state.silver).toBe(100_000 - target * 24);
  });

  it('for the coast to open ends on the first open day', () => {
    const state = game({ silver: 100_000, step: day(6, 1) * stepsPerDay + 3 });
    accepted(state, { type: 'waitForWind', change: 'opens:west-india' });
    expect(state.step % stepsPerDay).toBe(0);
    expect(isClosed(world, state.seed, 'west-india', today(state))).toBe(false);
    expect(isClosed(world, state.seed, 'west-india', today(state) - 1)).toBe(true);
  });

  it('returns what happened on the days', () => {
    const state = game({ silver: 30, cargo: cargo({ pepper: 1 }) });
    const { events, steps } = accepted(state, { type: 'waitForWind', change: 'autumn-turn' });
    expect(steps).toBe(state.step);
    expect(events).toContainEqual({ type: 'crewLeft', count: 1 });
  });

  it('is refused for an unknown change, at sea and with a course set', () => {
    expect(refused(game(), { type: 'waitForWind', change: 'tide' })).toMatch(/no wind change called "tide"/);
    expect(refused(game({ place: atSea }), { type: 'waitForWind', change: 'spring-turn' })).toMatch(/only in port/);
    expect(refused(withCourse(), { type: 'waitForWind', change: 'spring-turn' })).toMatch(/course is set/);
  });
});

describe('the forecast', () => {
  const usualFor = (id: string, year: number) => {
    const { turns, closedZones } = world.wind;
    const zone = closedZones[0]!;
    const dates = { 'spring-turn': turns.spring, 'autumn-turn': turns.autumn, 'closes:west-india': zone.closes, 'opens:west-india': zone.opens };
    return usualDay(world, year, dates[id as keyof typeof dates]);
  };

  it('holds the true day, only narrows, and stays within its limits, over 200 years', () => {
    const faults: string[] = [];
    const last = new Map<string, { day: number; earliest: number; latest: number }>();
    for (let seed = 1; seed <= 5; seed += 1) {
      const state = newState(world, seed);
      last.clear();
      for (let now = 0; now < 40 * 365; now += 1) {
        state.step = now * stepsPerDay;
        const truth = new Map(comingChanges(world, state).map((change) => [change.id, change.day]));
        const forecast = windForecast(world, state);
        expect(forecast.length).toBe(4);
        for (const { id, earliest, latest } of forecast) {
          const real = truth.get(id)!;
          const usual = usualFor(id, fromDayNumber(real, world.config.startDate).year);
          const before = last.get(id);
          // Built only for a fault: making the text every day costs more than the checks.
          const fault = (what: string) =>
            faults.push(`seed ${seed}, day ${now}, ${id}: ${earliest} to ${latest}, true ${real}: ${what}`);
          if (real < earliest || real > latest) fault('misses the true day');
          if (earliest <= now) fault('starts in the past');
          if (latest - earliest > harbour.forecastMaxWidthDays) fault('too wide');
          if (latest - earliest > Math.floor((real - now) * harbour.forecastWidthPerDayAhead)) fault('wide for how near it is');
          if (earliest < usual - world.wind.maxShiftDays || latest > usual + world.wind.maxShiftDays) fault('outside the season');
          if (before?.day === real && (earliest < before.earliest || latest > before.latest)) fault('widened');
          last.set(id, { day: real, earliest, latest });
        }
      }
    }
    expect(faults.slice(0, 5)).toEqual([]);
  }, 60_000);

  it('does not have the true day in its middle most years', () => {
    const state = newState(world, 1);
    let exactly = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      state.seed = seed;
      const real = comingChanges(world, state).find((change) => change.id === 'spring-turn')!.day;
      const seen = windForecast(world, state).find((change) => change.id === 'spring-turn')!;
      if (Math.round((seen.earliest + seen.latest) / 2) === real) exactly += 1;
    }
    expect(exactly).toBeLessThan(100);
  });

  it('puts the true day in a different place in its span from year to year', () => {
    // 20 days out the season limits are far off, so only the draw places the span.
    const state = newState(world, 1);
    const places = new Set<number>();
    for (let seed = 1; seed <= 200; seed += 1) {
      state.seed = seed;
      state.step = 0;
      const real = comingChanges(world, state).find((change) => change.id === 'spring-turn')!.day;
      state.step = (real - 20) * stepsPerDay;
      const seen = windForecast(world, state).find((change) => change.id === 'spring-turn')!;
      places.add(real - seen.earliest);
    }
    expect(places.size).toBeGreaterThanOrEqual(5);
  });

  it('is never wider than the data allows', () => {
    const narrow: World = { ...world, harbour: { ...harbour, forecastMaxWidthDays: 6 } };
    const widths = windForecast(narrow, newState(narrow, 1)).map((entry) => entry.latest - entry.earliest);
    expect(Math.max(...widths)).toBe(6);
  });

  it('never carries the true day as a field', () => {
    for (const entry of windForecast(world, game())) {
      expect(Object.keys(entry).sort()).toEqual(['earliest', 'id', 'latest', 'name']);
    }
  });
});

describe('repairs', () => {
  it('cost silver and days and restore the hull', () => {
    const state = damaged(75);
    const quote = repairQuote(world, state, 25);
    expect(quote).toEqual({ silver: 100, days: 3 });
    const { steps } = accepted(state, { type: 'repair', points: 25 });
    expect([state.ship.hull, steps, state.step]).toEqual([100, 3 * stepsPerDay, 3 * stepsPerDay]);
    expect(state.silver).toBe(1500 - quote.silver - 3 * 24);
  });

  it('take silver before the days are charged', () => {
    const state = damaged(90, { silver: 40, cargo: cargo({ pepper: 1 }) });
    accepted(state, { type: 'repair', points: 10 });
    expect([state.silver, state.owed]).toEqual([0, 24]);
  });

  it.each<[string, () => GameState, number, RegExp]>([
    ['more than is missing', () => damaged(90), 11, /Only 10 points/],
    ['without the silver', () => damaged(90, { silver: 7 }), 2, /not enough silver/],
    ['at sea', () => damaged(90, { place: atSea }), 1, /only in port/],
    ['with a course set', () => Object.assign(withCourse(), { ship: { type: 'sanbuq', hull: 90, crew: 12 } }), 1, /course is set/],
  ])('are refused %s', (_name, make, points, reason) => {
    expect(refused(make(), { type: 'repair', points })).toMatch(reason);
  });
});

describe('buying a ship', () => {
  it('trades the old one in and carries everything across', () => {
    const state = game({ silver: 5000, place: at('mombasa'), cargo: cargo({ gold: 3 }) });
    state.ship.hull = 50;
    state.ship.crew = 8;
    const quote = shipQuote(world, state, 'mtepe');
    const old = shipType(world, { type: 'sanbuq' }).price;
    const price = shipType(world, { type: 'mtepe' }).price;
    expect(quote).toEqual({ price, tradeIn: Math.floor(old * 0.5 * 0.5), net: Math.floor(old * 0.25) - price });
    const before = structuredClone(state);
    accepted(state, { type: 'buyShip', ship: 'mtepe' });
    expect(state.ship).toEqual({ type: 'mtepe', crew: 8, hull: shipType(world, state.ship).sturdiness });
    expect([state.cargo, state.food, state.water, state.step]).toEqual([before.cargo, before.food, before.water, 0]);
    expect(state.silver).toBe(5000 + quote.net);
  });

  it('may be paid for with exactly the silver and trade-in', () => {
    const state = game({ place: at('cambay') });
    state.silver = -shipQuote(world, state, 'gujarati-merchantman').net;
    state.ship.crew = shipType(world, { type: 'gujarati-merchantman' }).crewMaximum;
    accepted(state, { type: 'buyShip', ship: 'gujarati-merchantman' });
    expect(state.silver).toBe(0);
  });

  it('is refused one silver short', () => {
    const state = game({ place: at('cambay') });
    state.silver = -shipQuote(world, state, 'gujarati-merchantman').net - 1;
    expect(refused(state, { type: 'buyShip', ship: 'gujarati-merchantman' })).toMatch(/not enough silver/);
  });

  const rich = (port: string, changes: Partial<GameState> = {}) => game({ silver: 100_000, place: at(port), ...changes });
  const crowded = () => {
    const state = rich('mombasa');
    state.ship.crew = shipType(world, { type: 'mtepe' }).crewMaximum + 1;
    return state;
  };
  it.each<[string, () => GameState, string, RegExp]>([
    ['an unknown ship', () => rich('mombasa'), 'raft', /no ship called "raft"/],
    ['one not sold here', () => rich('calicut'), 'mtepe', /for sale here/],
    ['the type already owned', () => rich('aden'), 'sanbuq', /already own/],
    ['with too many crew', crowded, 'mtepe', /^Dismiss crew first/],
    ['with a cargo that will not fit', () => rich('mombasa', { cargo: cargo({ rice: 30 }) }), 'mtepe', /will not fit/],
    ['without the silver', () => rich('cambay', { silver: 1 }), 'gujarati-merchantman', /not enough silver/],
    ['at sea', () => rich('cambay', { place: atSea }), 'gujarati-merchantman', /only in port/],
  ])('is refused: %s', (_name, make, ship, reason) => {
    const state = make();
    expect(refused(state, { type: 'buyShip', ship })).toMatch(reason);
  });
});

describe('the stake', () => {
  const given = { type: 'stakeGiven', silver: harbour.stakeSilver, settled: 0 };

  it('is advanced in port at the end of a day with no silver and no cargo, and counted', () => {
    const state = game({ silver: 24 }); // exactly one day's charges
    expect(accepted(state, { type: 'sleep' }).events).toEqual([given]);
    expect([state.silver, state.stakes]).toEqual([200, 1]);
    expect(state.lastStakeDay).toBe(1);
  });

  it('settles everything owed, and says how much', () => {
    // 126 already owed and a day's charges of 24 with nothing to pay them.
    const state = game({ silver: 0, owed: 126 });
    const { events } = accepted(state, { type: 'sleep' });
    expect(events).toContainEqual({ ...given, settled: 150 });
    expect([state.silver, state.owed]).toEqual([harbour.stakeSilver, 0]);
  });

  it('settles nothing when no stake is given', () => {
    const state = game({ silver: 0, owed: 126, cargo: cargo({ rice: 1 }) });
    const { events } = accepted(state, { type: 'sleep' });
    expect(events.map((event) => event.type)).not.toContain('stakeGiven');
    expect(state.owed).toBe(150);
  });

  const penniless = (state: GameState) => {
    state.silver = 0;
    accepted(state, { type: 'sleep' });
    return state.stakes;
  };

  it('is not advanced again until the days between have passed', () => {
    const state = game();
    expect(penniless(state)).toBe(1); // day 1
    state.step = (harbour.stakeMinDaysApart - 1) * stepsPerDay;
    expect(penniless(state)).toBe(1); // day 60: 59 days on
    expect(penniless(state)).toBe(2); // day 61: 60 days on
    expect(state.lastStakeDay).toBe(1 + harbour.stakeMinDaysApart);
  });

  it('cannot be farmed by spending to nothing and sleeping', () => {
    const state = game();
    for (let day = 0; day < 59; day += 1) penniless(state);
    expect(state.stakes).toBe(1);
  });

  it.each<[string, Partial<GameState>]>([
    ['with 1 silver left', { silver: 25 }],
    ['with 1 unit of cargo', { silver: 0, cargo: cargo({ rice: 1 }) }],
    ['at sea', { silver: 0, place: atSea }],
  ])('is not advanced %s', (_name, changes) => {
    const state = game(changes);
    accepted(state, { type: 'advanceTime', steps: stepsPerDay });
    expect(state.stakes).toBe(0);
    expect(state.silver).toBeLessThanOrEqual(1);
  });
});

describe('the tavern rumour', () => {
  const rumourAt = (on: number, seed = 1, w = world) => {
    const state = game({ step: on * stepsPerDay }, seed);
    return { state, rumour: tavernRumour(w, state) };
  };

  const ratio = (state: GameState, here: string, there: string, good: string) =>
    sellIncome(world, state, there, good, 1) / buyPrice(world, state, here, good);
  /** The other ports where something bought here would sell for more. */
  const paying = (state: GameState, here: string) =>
    world.ports
      .filter((port) => port.id !== here && soldIn(here).some((good) => ratio(state, here, port.id, good.id) > 1))
      .map((port) => port.id);

  it('tells truly what would sell best at another port, whenever any port would pay', () => {
    const faults: string[] = [];
    let told = 0;
    for (const { id: here } of world.ports) {
      for (let seed = 1; seed <= 30; seed += 1) {
        const state = game({ place: at(here) }, seed);
        const rumour = tavernRumour(world, state);
        const open = paying(state, here);
        if (rumour === null) {
          if (open.length > 0) faults.push(`${here}, seed ${seed}: silent, though ${open.join(', ')} would pay`);
          continue;
        }
        told += 1;
        const { port, good, sell } = rumour;
        expect(open).toContain(port);
        // What one unit would fetch, as the market there would show it.
        expect(sell).toBe(sellIncome(world, state, port, good, 1));
        // The best of what can be bought here.
        expect(sellsGood(world, here, good)).toBe(true);
        expect(ratio(state, here, port, good)).toBe(Math.max(...soldIn(here).map((entry) => ratio(state, here, port, entry.id))));
      }
    }
    expect(faults.slice(0, 5)).toEqual([]);
    expect(told).toBeGreaterThan(0);
  });

  // Every market alike, so that stocks alone say which port pays.
  const level: World = {
    ...world,
    economy: { ...world.economy, markets: world.economy.markets.map((row) => ({ ...row, price: 100, stock: 10 })) },
  };

  it.each(world.ports.map((port) => port.id).filter((id) => id !== 'calicut'))(
    'is not silent about %s when it alone would pay',
    (only) => {
      for (let seed = 1; seed <= 10; seed += 1) {
        const state = newState(level, seed);
        for (const port of level.ports) {
          if (port.id === 'calicut') continue;
          for (const good of level.goods) state.markets[port.id]![good.id] = port.id === only ? 1 : 1_000_000;
        }
        expect(tavernRumour(level, state)?.port, `seed ${seed}`).toBe(only);
      }
    },
  );

  /** A port pays when one unit sold there would fetch more than one unit costs here. */
  const pays = (state: GameState, here: string, there: string) =>
    soldIn(here).some((good) => sellIncome(world, state, there, good.id, 1) > buyPrice(world, state, here, good.id));

  it('tells of the first port in the period’s order that pays, and of no price at or under the cost here', () => {
    const faults: string[] = [];
    const periodOf = (day: number) => Math.floor(day / harbour.rumourDays);
    for (const { id: here } of world.ports) {
      for (let seed = 1; seed <= 15; seed += 1) {
        for (const day of [0, 3, 40, 41, 200, 365]) {
          // Stocks far from rest, so that many prices lie close to one another.
          const state = game({ place: at(here), step: day * stepsPerDay }, seed);
          const random = seedRandom(seed * 1000 + day);
          for (const stocks of Object.values(state.markets)) {
            for (const good of Object.keys(stocks)) stocks[good] = nextInt(random, 2, 400);
          }
          const order = rumourOrder(world, seed, here, periodOf(day));
          expect([...order].sort()).toEqual(world.ports.map((port) => port.id).filter((id) => id !== here).sort());
          const rumour = tavernRumour(world, state);
          const first = order.find((there) => pays(state, here, there));
          if (rumour?.port !== first) faults.push(`${here}, seed ${seed}, day ${day}: ${rumour?.port}, not ${first}`);
          if (rumour && !(rumour.sell > buyPrice(world, state, here, rumour.good))) {
            faults.push(`${here}, seed ${seed}, day ${day}: ${rumour.good} fetches ${rumour.sell}, no more than it costs`);
          }
        }
      }
    }
    expect(faults.slice(0, 5)).toEqual([]);
  });

  it('keeps one order through a period and takes another for the next', () => {
    const orders = (day: number) => rumourOrder(world, 1, 'calicut', Math.floor(day / harbour.rumourDays)).join();
    expect(orders(harbour.rumourDays - 1)).toBe(orders(0));
    expect(orders(harbour.rumourDays)).not.toBe(orders(0));
    const told = Array.from({ length: 20 }, (_, i) => rumourAt(i * harbour.rumourDays).rumour?.port);
    expect(new Set(told).size).toBeGreaterThan(3);
  });

  it('says nothing of a good that would fetch no more than it costs, though its price there is higher', () => {
    // What a port pays for the next unit is under its price at this stock: here 111 against
    // a cost of 110, and one unit sold there fetches less than that.
    const state = newState(level, 1);
    for (const port of level.ports) for (const good of level.goods) state.markets[port.id]![good.id] = 1_000_000;
    for (const good of level.goods) state.markets.calicut![good.id] = 10;
    state.markets.mombasa!.rice = 8;
    expect(sellPrice(level, state, 'mombasa', 'rice')).toBeGreaterThan(buyPrice(level, state, 'calicut', 'rice'));
    expect(sellIncome(level, state, 'mombasa', 'rice', 1)).toBeLessThanOrEqual(buyPrice(level, state, 'calicut', 'rice'));
    expect(tavernRumour(level, state)).toBeNull();
  });

  it('depends on the seed, changes nothing, and is silent at sea', () => {
    expect(new Set(Array.from({ length: 20 }, (_, i) => rumourAt(0, i).rumour?.port)).size).toBeGreaterThan(3);
    const state = game();
    const before = hashState(state);
    expect(tavernRumour(world, state)).toEqual(tavernRumour(world, state));
    expect(hashState(state)).toBe(before);
    expect(tavernRumour(world, game({ place: atSea }))).toBeNull();
  });

  it('is silent when nothing bought here would sell for more there', () => {
    const state = game();
    for (const good of world.goods) {
      state.markets.calicut![good.id] = 1;
      for (const port of world.ports) if (port.id !== 'calicut') state.markets[port.id]![good.id] = 1_000_000;
    }
    expect(tavernRumour(world, state)).toBeNull();
  });
});

describe('legalCommands in port', () => {
  it('lists the harbour commands that would be done', () => {
    const state = damaged(90, { silver: 100_000, place: at('mombasa') });
    const commands = legalCommands(state, world);
    expect(commands).toContainEqual({ type: 'sleep' });
    expect(commands).toContainEqual({ type: 'repair', points: 1 });
    expect(commands).toContainEqual({ type: 'buyShip', ship: 'mtepe' });
    expect(commands.filter((c) => c.type === 'buyShip')).toHaveLength(1);
    expect(commands.filter((c) => c.type === 'waitForWind')).toHaveLength(4);
    for (const command of commands) accepted(structuredClone(state), command);
  });

  it('lists none of them at sea', () => {
    const types = legalCommands(damaged(90, { place: atSea }), world).map((command) => command.type);
    for (const type of ['sleep', 'waitForWind', 'repair', 'buyShip']) expect(types).not.toContain(type);
  });
});

describe('a broken harbour.json is refused', () => {
  it.each<[string, (harbour: Record<string, unknown>) => void, RegExp]>([
    ['a missing field', (h) => delete h.rumourDays, /^harbour\.json, field rumourDays: /],
    ['a negative number', (h) => (h.stakeSilver = -1), /^harbour\.json, field stakeSilver: /],
    ['an unknown field', (h) => (h.rum = 1), /^harbour\.json, field rum: unknown field$/],
  ])('with %s', (_name, change, message) => {
    const files = rawData();
    change(files['harbour.json'] as Record<string, unknown>);
    const result = buildWorld(files);
    expect(result.ok ? [] : result.problems).toEqual([expect.stringMatching(message)]);
  });
});
