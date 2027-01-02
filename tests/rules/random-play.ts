import { expect, it } from 'vitest';
import {
  buyRefusal, careerOver, checkInvariants, comingChanges, daysToPutAshore, dispatch, hashState, isSea, legalCommands, newGame, nextInt, routeTo,
  seedRandom, sellRefusal, shipType, suppliesRefusal, tileCentre, toDayNumber,
  type Command, type GameState, type Position, type RandomState,
} from '../../src/sim';
import { realWorld } from './helpers';

export const world = realWorld();
const { grid } = world;
const { stepsPerDay } = world.config;
export const portIds = world.ports.map((port) => port.id);

export function pick<T>(random: RandomState, list: readonly T[]): T {
  return list[nextInt(random, 0, list.length - 1)] as T;
}

export const seaTiles: Position[] = [];
for (let row = 0; row < grid.rows; row += 1) {
  for (let column = 0; column < grid.columns; column += 1) {
    if (isSea(grid, column, row)) seaTiles.push(tileCentre(grid, column, row));
  }
}

const COMMANDS = 2000;
const SAMPLE_EVERY = 100;
const SAMPLE_EVERY_PAST = 10;
/** A random captain soon goes broke, so a fresh one takes over this often, every other one rich. */
const GAME_LENGTH = 100;
const RICH_SILVER = 100_000;
/** How often a captain in port retires. */
const RETIRE_ONE_IN = 60;
const lastDay = toDayNumber({ year: world.career.careerLastYear, month: 12, day: 31 }, world.config.startDate);

/** The largest count from 1 that `refusal` allows, or 1 if it allows none. */
function most(refusal: (count: number) => string | null, ceiling: number): number {
  let count = 1;
  while (count < ceiling && refusal(count + 1) === null) count += 1;
  return count;
}

/** A legal command: a type from the list, then its fields varied within what is allowed. */
export function choose(random: RandomState, state: GameState): Command {
  const all = legalCommands(state, world);
  // Retiring ends a game, so it is chosen only when nothing else is left: see `randomPlay`.
  const others = all.filter((command) => command.type !== 'retire');
  const listed = others.length > 0 ? others : all;
  // Waiting can pass a year at a stroke, so it is picked less often than the rest.
  const types = [...new Set(listed.map((command) => command.type))];
  const type = pick(random, types.flatMap((entry) => (entry === 'waitForWind' ? [entry] : [entry, entry, entry, entry])));
  const command = pick(random, listed.filter((entry) => entry.type === type));
  const upTo = (count: number) => nextInt(random, 1, Math.max(1, count));
  const hull = () => shipType(world, state.ship).sturdiness - state.ship.hull;
  switch (command.type) {
    case 'advanceTime':
      return { ...command, steps: upTo(40 * stepsPerDay) };
    case 'setCourse': {
      if (nextInt(random, 0, 3) > 0) return command;
      const destination = { kind: 'sea', position: pick(random, seaTiles) } as const;
      return routeTo(world, state, destination).ok ? { ...command, destination } : command;
    }
    case 'steer':
      return { ...command, heading: nextInt(random, 0, 3599) / 10 };
    case 'hireCrew': {
      const affordable = Math.floor(state.silver / world.upkeep.hireCostPerCrew);
      return { ...command, count: upTo(Math.min(affordable, shipType(world, state.ship).crewMaximum - state.ship.crew)) };
    }
    case 'dismissCrew':
      return { ...command, count: upTo(state.ship.crew - world.upkeep.minimumCrew) };
    case 'buySupplies': {
      let [food, water] = [nextInt(random, 0, 600), nextInt(random, 0, 600)];
      while (suppliesRefusal(world, state, food, water) !== null) {
        [food, water] = [Math.floor(food / 2), Math.floor(water / 2)];
        if (food + water === 0) return command;
      }
      return { ...command, food, water };
    }
    case 'putAshore':
      return { ...command, days: upTo(daysToPutAshore(world, state)) };
    case 'buy':
      return { ...command, quantity: upTo(most((n) => buyRefusal(world, state, command.good, n), 200)) };
    case 'sell':
      return { ...command, quantity: upTo(most((n) => sellRefusal(world, state, command.good, n), 200)) };
    case 'repair':
      return { ...command, points: upTo(Math.min(hull(), Math.floor(state.silver / world.harbour.repairSilverPerHullPoint))) };
    default:
      return command;
  }
}

/** One example of every command type, so that those not listed can be tried. */
function examples(state: GameState): Command[] {
  return [
    { type: 'advanceTime', steps: 1 },
    { type: 'payPirates' },
    { type: 'giveCargo' },
    ...portIds.map((port) => ({ type: 'setCourse' as const, destination: { kind: 'port' as const, port } })),
    { type: 'clearCourse' },
    { type: 'steer', heading: 200 },
    { type: 'hireCrew', count: 1 },
    { type: 'dismissCrew', count: 1 },
    { type: 'buySupplies', food: 1, water: 0 },
    { type: 'buySupplies', food: 0, water: 1 },
    { type: 'putAshore', days: 1 },
    ...world.goods.flatMap((good): Command[] => [
      { type: 'buy', good: good.id, quantity: 1 },
      { type: 'sell', good: good.id, quantity: 1 },
    ]),
    { type: 'sleep' },
    ...comingChanges(world, state).map((change): Command => ({ type: 'waitForWind', change: change.id })),
    { type: 'repair', points: 1 },
    ...world.ships.map((ship): Command => ({ type: 'buyShip', ship: ship.id })),
    ...world.patrons.patrons.map((patron): Command => ({ type: 'giveGift', patron: patron.id })),
    ...world.patrons.patrons.map((patron): Command => ({ type: 'payDebt', patron: patron.id })),
    { type: 'askAudience' },
    { type: 'acceptFavour' },
    { type: 'declineFavour' },
    { type: 'retire' },
    ...world.patrons.patrons.flatMap((patron) =>
      (['house', 'compound', 'land'] as const).map((tier): Command => ({ type: 'buyProperty', patron: patron.id, tier }))),
    // Every favour held, and one that is not.
    ...[...state.favours.map((favour) => favour.id), state.nextFavourId].map(
      (favour): Command => ({ type: 'completeFavour', favour }),
    ),
  ];
}

const movesTime = new Set<Command['type']>(['advanceTime', 'sleep', 'waitForWind', 'repair', 'payPirates', 'giveCargo']);
export function freshGame(random: RandomState, seed: number, rich: boolean): GameState {
  const result = newGame(world, seed, pick(random, portIds));
  if (!result.ok) throw new Error(result.reason);
  if (rich) {
    result.state.silver = RICH_SILVER;
    // Well thought of, and lately trading everywhere, so that every kind of favour is asked.
    for (const entry of Object.values(result.state.patrons)) {
      entry.standing = nextInt(random, 40, 100);
      entry.highestBand = world.patrons.bands.findLast((band) => band.from <= entry.standing)!.id;
    }
    for (const port of portIds) result.state.lastTradeDay[port] = 0;
    // Some are very rich and have served greatly, so that property of every tier is bought.
    if (nextInt(random, 0, 1) === 0) {
      result.state.silver = 10 * RICH_SILVER;
      for (const entry of Object.values(result.state.patrons)) Object.assign(entry, { favoursDone: 1, greatFavoursDone: 1 });
    }
  }
  return result.state;
}

/** One seed's share of the 10,000 random commands. Each share has its own file, to run side by side. */
export function randomPlay(seed: number): void {
  it('stays sound and always lets time pass', () => {
    let state!: GameState;
    const random = seedRandom(seed + 1000);
    const reached = { retired: 0, overAtSea: 0, overInPort: 0 };
    for (let i = 0; i < COMMANDS; i += 1) {
      if (i % GAME_LENGTH === 0 || state.retired !== null) {
        const game = Math.floor(i / GAME_LENGTH);
        state = freshGame(random, seed * 100 + game, i % (2 * GAME_LENGTH) > 0);
        // Every fourth game starts in the last weeks of the last year.
        if (game % 4 === 3) state.step = nextInt(random, lastDay - 40, lastDay) * stepsPerDay;
      }
      const retiring = nextInt(random, 0, RETIRE_ONE_IN - 1) === 0 && state.place.kind === 'port' && state.meetings.caughtBy === null;
      const command: Command = retiring ? { type: 'retire' } : choose(random, state);
      const step = state.step;
      const result = dispatch(state, command, world);
      const where = `seed ${seed}, command ${i}, ${JSON.stringify(command)}`;
      expect(result.ok ? '' : result.reason, where).toBe('');
      expect(checkInvariants(world, state), where).toEqual([]);
      if (movesTime.has(command.type)) expect(state.step, where).toBeGreaterThan(step);
      if (state.retired !== null) {
        reached.retired += 1;
        expect(legalCommands(state, world), where).toEqual([]);
      } else if (careerOver(world, state)) {
        reached[state.place.kind === 'sea' ? 'overAtSea' : 'overInPort'] += 1;
        if (state.place.kind === 'port') expect(legalCommands(state, world), where).toEqual([{ type: 'retire' }]);
      }

      // Past the end of the career the samples come closer, so that those states are tried too.
      const past = state.retired !== null || careerOver(world, state);
      if (i % (past ? SAMPLE_EVERY_PAST : SAMPLE_EVERY) !== 0) continue;
      const listed = legalCommands(state, world);
      const ended = state.retired !== null || (state.place.kind === 'port' && careerOver(world, state));
      if (!ended) expect(listed.some((entry) => movesTime.has(entry.type)), where).toBe(true);
      const before = hashState(state);
      for (const entry of listed) {
        const copy = structuredClone(state);
        expect(dispatch(copy, entry, world).ok, `${where}: listed ${JSON.stringify(entry)}`).toBe(true);
      }
      const types = new Set(listed.map((entry) => entry.type));
      const ports = new Set(listed.flatMap((entry) =>
        entry.type === 'setCourse' && entry.destination.kind === 'port' ? [entry.destination.port] : []));
      const buyable = new Set(listed.flatMap((entry) => (entry.type === 'buyProperty' ? [`${entry.patron} ${entry.tier}`] : [])));
      const completable = new Set(listed.flatMap((entry) => (entry.type === 'completeFavour' ? [entry.favour] : [])));
      for (const example of examples(state)) {
        const unlisted =
          example.type === 'setCourse' && example.destination.kind === 'port'
            ? !ports.has(example.destination.port)
            : example.type === 'buyProperty'
              ? !buyable.has(`${example.patron} ${example.tier}`)
              : example.type === 'completeFavour'
              ? !completable.has(example.favour)
              : !types.has(example.type);
        if (!unlisted) continue;
        const copy = structuredClone(state);
        expect(dispatch(copy, example, world).ok, `${where}: unlisted ${JSON.stringify(example)}`).toBe(false);
        expect(hashState(copy)).toBe(before);
      }
    }
    expect(Object.values(reached).every((count) => count > 0), JSON.stringify(reached)).toBe(true);
  }, 60_000);
}
