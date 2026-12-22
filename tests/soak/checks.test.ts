// Each check of the soak test is shown its fault.

import { describe, expect, it } from 'vitest';
import {
  dispatch, hashState, legalCommands, toDayNumber, type Command, type GameState, type World,
} from '../../src/sim';
import { playCareer, replayFailures } from '../../tools/soak/career.ts';
import { checkSave, dayChecks, isListed, send } from '../../tools/soak/checks.ts';
import { careerSpec, isReplayed } from '../../tools/soak/run-soak.ts';
import { readSettings } from '../../tools/soak/settings.ts';
import { fixedWorld } from '../rules/fixed-data';
import { newState } from '../rules/helpers';

const world = fixedWorld();
const settings = readSettings();
const { stepsPerDay } = world.config;

const game = (changes: Partial<GameState> = {}) => Object.assign(newState(world, 1), changes);

/** The same world, with Calicut's anchorage walled in by land. */
function walledIn(): World {
  const { column, row } = world.grid.anchorages.calicut!;
  const tiles = [...world.grid.tiles];
  for (let y = row - 1; y <= row + 1; y += 1) {
    const line = [...tiles[y]!];
    for (let x = column - 1; x <= column + 1; x += 1) if (x !== column || y !== row) line[x] = '1';
    tiles[y] = line.join('');
  }
  return { ...world, grid: { ...world.grid, tiles } };
}

describe('the daily checks', () => {
  const faults = (state: GameState) => dayChecks(world, 366)(state);

  it('pass a sound game', () => {
    expect(faults(game())).toEqual([]);
  });

  it('report negative silver', () => {
    expect(faults(game({ silver: -1 }))).toContainEqual(expect.stringMatching(/^Silver is -1/));
  });

  it('report a ship on land', () => {
    const state = game({ place: { kind: 'sea', position: { longitude: 45, latitude: 22 } } });
    expect(faults(state)).toContainEqual(expect.stringMatching(/not on a sea tile/));
  });

  it('report a date that does not move', () => {
    const check = dayChecks(world, 366);
    check(game({ step: 4 }));
    expect(check(game({ step: 4 }))).toContainEqual(expect.stringMatching(/date did not move forward/));
    expect(check(game({ step: 8 }))).toEqual([]);
  });

  it('report that no port can be reached', () => {
    const pond = walledIn();
    expect(dayChecks(pond, 366)(game())).toContainEqual(expect.stringMatching(/No port can be reached/));
  });

  it('report a port that keeps the ship for 367 days, and not one that keeps it for 366', () => {
    const check = dayChecks(walledIn(), 366);
    const kept = (day: number) => check(game({ step: day * stepsPerDay })).filter((problem) => /kept the ship/.test(problem));
    for (let day = 1; day <= 366; day += 1) expect(kept(day)).toEqual([]);
    expect(kept(367)).toHaveLength(1);
    expect(kept(368)).toEqual([]);
  });

  it('start the count again once the ship can leave', () => {
    const check = dayChecks(walledIn(), 2);
    const on = (day: number, port: string) =>
      check(game({ step: day * stepsPerDay, place: { kind: 'port', port } })).filter((problem) => /kept the ship/.test(problem));
    on(1, 'calicut');
    on(2, 'calicut');
    on(3, 'mombasa');
    on(4, 'calicut');
    expect(on(5, 'calicut')).toEqual([]);
    expect(on(6, 'calicut')).toHaveLength(1);
  });
});

describe('the save check', () => {
  it('hands back the loaded game when it is the same', () => {
    const state = game();
    const checked = checkSave(world, state);
    expect(checked.problems).toEqual([]);
    expect(checked.state).not.toBe(state);
    expect(hashState(checked.state)).toBe(hashState(state));
  });

  it('reports a save that loads differently', () => {
    const checked = checkSave(world, game(), () => ({ ok: true, state: game({ silver: 1 }) }));
    expect(checked.problems).toEqual(['The save loads as a different game.']);
  });

  it('reports a save that will not load', () => {
    const checked = checkSave(world, game(), () => ({ ok: false, reason: 'torn' }));
    expect(checked.problems).toEqual(['The save could not be loaded: torn']);
  });
});

describe('a command from a player', () => {
  const listed = legalCommands(game(), world);

  it('is named when a listed one is refused', () => {
    const { problems } = send(world, game(), { type: 'sleep' }, listed, () => ({ ok: false, reason: 'no' }));
    expect(problems).toEqual([expect.stringMatching(/^A listed command was refused: .*sleep.*: no$/)]);
  });

  it('is named when it was not listed', () => {
    const command: Command = { type: 'sell', good: 'rice', quantity: 1 };
    const { problems } = send(world, game(), command, listed, dispatch);
    expect(problems[0]).toMatch(/not listed/);
  });

  it('is listed whatever its amounts, but not for another port, good or ship', () => {
    const only: Command[] = [{ type: 'buy', good: 'rice', quantity: 1 }, { type: 'setCourse', destination: { kind: 'port', port: 'goa' } }];
    expect(isListed(only, { type: 'buy', good: 'rice', quantity: 9 })).toBe(true);
    expect(isListed(only, { type: 'buy', good: 'gold', quantity: 1 })).toBe(false);
    expect(isListed(only, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } })).toBe(false);
    expect(isListed(only, { type: 'sleep' })).toBe(false);
  });
});

describe('a career', () => {
  const short = { ...settings, endDate: { year: 1481, month: 3, day: 31 } };
  const spec = { seed: 5, player: 'ledger-trader', port: 'calicut' } as const;

  it('runs to its end date, and the same again', () => {
    const first = playCareer(world, short, spec);
    expect(first.failures).toEqual([]);
    const days = toDayNumber(short.endDate, world.config.startDate) + 1;
    expect(first.daysAtSea + first.daysInPort).toBeGreaterThanOrEqual(days);
    expect(replayFailures(world, first, playCareer(world, short, spec))).toEqual([]);
  });

  it('is failed when the same seed gives a different game', () => {
    const first = playCareer(world, short, spec);
    const other = playCareer(world, short, { ...spec, seed: 6 });
    expect(replayFailures(world, first, other)).toEqual([expect.objectContaining({ problem: expect.stringMatching(/different game/) })]);
  });

  it('is failed when the player is stuck, and so does not reach its end', () => {
    const result = playCareer(world, { ...short, maxCommandsWithoutTime: 1 }, spec);
    expect(result.failures.map((failure) => failure.problem)).toEqual([
      expect.stringMatching(/player is stuck/),
      'The career did not reach its end date.',
    ]);
    expect(result.failureCount).toBe(2);
  });
});

describe('the deal', () => {
  it('spreads the careers evenly over players and ports', () => {
    const specs = Array.from({ length: 40 }, (_, k) => careerSpec(world, k));
    expect(new Set(specs.map((spec) => `${spec.player} ${spec.port}`)).size).toBe(40);
    expect(specs.map((spec) => spec.seed)).toEqual(Array.from({ length: 40 }, (_, k) => k + 1));
  });

  it('replays one career in twenty, of every player', () => {
    const replayed = Array.from({ length: 2000 }, (_, k) => k).filter((k) => isReplayed(k, settings.fullReplayEvery));
    expect(replayed).toHaveLength(100);
    expect(new Set(replayed.map((k) => careerSpec(world, k).player)).size).toBe(4);
  });
});
