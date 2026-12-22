import { expect, it } from 'vitest';
import {
  buyRefusal, checkInvariants, comingChanges, dispatch, hashState, isSea, legalCommands, newGame, nextInt, routeTo,
  seedRandom, sellRefusal, shipType, suppliesRefusal, tileCentre,
  type Command, type GameState, type Position, type RandomState,
} from '../../src/sim';
import { testWorld } from './helpers';

export const world = testWorld();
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
/** A random captain soon goes broke, so a fresh one takes over this often, every other one rich. */
const GAME_LENGTH = 100;
const RICH_SILVER = 100_000;

/** The largest count from 1 that `refusal` allows, or 1 if it allows none. */
function most(refusal: (count: number) => string | null, ceiling: number): number {
  let count = 1;
  while (count < ceiling && refusal(count + 1) === null) count += 1;
  return count;
}

/** A legal command: a type from the list, then its fields varied within what is allowed. */
export function choose(random: RandomState, state: GameState): Command {
  const listed = legalCommands(state, world);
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
    ...portIds.map((port) => ({ type: 'setCourse' as const, destination: { kind: 'port' as const, port } })),
    { type: 'clearCourse' },
    { type: 'hireCrew', count: 1 },
    { type: 'dismissCrew', count: 1 },
    { type: 'buySupplies', food: 1, water: 0 },
    { type: 'buySupplies', food: 0, water: 1 },
    ...world.goods.flatMap((good): Command[] => [
      { type: 'buy', good: good.id, quantity: 1 },
      { type: 'sell', good: good.id, quantity: 1 },
    ]),
    { type: 'sleep' },
    ...comingChanges(world, state).map((change): Command => ({ type: 'waitForWind', change: change.id })),
    { type: 'repair', points: 1 },
    ...world.ships.map((ship): Command => ({ type: 'buyShip', ship: ship.id })),
  ];
}

const movesTime = new Set<Command['type']>(['advanceTime', 'sleep', 'waitForWind', 'repair']);
function freshGame(random: RandomState, seed: number, rich: boolean): GameState {
  const result = newGame(world, seed, pick(random, portIds));
  if (!result.ok) throw new Error(result.reason);
  if (rich) result.state.silver = RICH_SILVER;
  return result.state;
}

/** One seed's share of the 10,000 random commands. Each share has its own file, to run side by side. */
export function randomPlay(seed: number): void {
  it('stays sound and always lets time pass', () => {
    let state!: GameState;
    const random = seedRandom(seed + 1000);
    for (let i = 0; i < COMMANDS; i += 1) {
      if (i % GAME_LENGTH === 0) state = freshGame(random, seed * 100 + i / GAME_LENGTH, i % (2 * GAME_LENGTH) > 0);
      const command = choose(random, state);
      const step = state.step;
      const result = dispatch(state, command, world);
      const where = `seed ${seed}, command ${i}, ${JSON.stringify(command)}`;
      expect(result.ok ? '' : result.reason, where).toBe('');
      expect(checkInvariants(world, state), where).toEqual([]);
      if (movesTime.has(command.type)) expect(state.step, where).toBeGreaterThan(step);

      if (i % SAMPLE_EVERY !== 0) continue;
      const listed = legalCommands(state, world);
      expect(listed.some((entry) => movesTime.has(entry.type)), where).toBe(true);
      const before = hashState(state);
      for (const entry of listed) {
        const copy = structuredClone(state);
        expect(dispatch(copy, entry, world).ok, `${where}: listed ${JSON.stringify(entry)}`).toBe(true);
      }
      const types = new Set(listed.map((entry) => entry.type));
      const ports = new Set(listed.flatMap((entry) =>
        entry.type === 'setCourse' && entry.destination.kind === 'port' ? [entry.destination.port] : []));
      for (const example of examples(state)) {
        const unlisted =
          example.type === 'setCourse' && example.destination.kind === 'port'
            ? !ports.has(example.destination.port)
            : !types.has(example.type);
        if (!unlisted) continue;
        const copy = structuredClone(state);
        expect(dispatch(copy, example, world).ok, `${where}: unlisted ${JSON.stringify(example)}`).toBe(false);
        expect(hashState(copy)).toBe(before);
      }
    }
  }, 60_000);
}
