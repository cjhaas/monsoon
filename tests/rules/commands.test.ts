import { describe, expect, it } from 'vitest';
import { dayNumber, dispatch, hashState, legalCommands, nextUint32, type GameState } from '../../src/sim';
import { newState } from './helpers';
import { fixedWorld } from './fixed-data';

const world = fixedWorld();

describe('dispatch', () => {
  it.each([
    ['an unknown command', { type: 'sinkTheFleet' }],
    ['no command', undefined],
    ['null', null],
    ['a string', 'advanceTime'],
    ['missing steps', { type: 'advanceTime' }],
    ['an extra field', { type: 'advanceTime', steps: 1, extra: true }],
    ['zero steps', { type: 'advanceTime', steps: 0 }],
    ['negative steps', { type: 'advanceTime', steps: -4 }],
    ['part of a step', { type: 'advanceTime', steps: 1.5 }],
    ['text steps', { type: 'advanceTime', steps: '4' }],
    ['infinite steps', { type: 'advanceTime', steps: Number.POSITIVE_INFINITY }],
    ['more steps than one command may take', { type: 'advanceTime', steps: world.config.maxStepsPerCommand + 1 }],
    ['clearing no course', { type: 'clearCourse' }],
    ['steering nowhere', { type: 'steer' }],
    ['a heading of a full turn', { type: 'steer', heading: 360 }],
    ['a heading below north', { type: 'steer', heading: -0.5 }],
    ['a heading that is no number', { type: 'steer', heading: Number.NaN }],
    ['a course with no destination', { type: 'setCourse' }],
    ['a course to an unknown port', { type: 'setCourse', destination: { kind: 'port', port: 'lisbon' } }],
    ['a course to the port we are in', { type: 'setCourse', destination: { kind: 'port', port: 'calicut' } }],
    ['a course to land', { type: 'setCourse', destination: { kind: 'sea', position: { longitude: 45, latitude: 22 } } }],
    ['a course off the chart', { type: 'setCourse', destination: { kind: 'sea', position: { longitude: 100, latitude: 10 } } }],
    ['a course to nowhere in particular', { type: 'setCourse', destination: { kind: 'sea' } }],
  ])('refuses %s and leaves the state untouched', (_name, command) => {
    const state = newState(world, 5);
    const copy = structuredClone(state);
    const hash = hashState(state);
    const result = dispatch(state, command, world);
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/\S/) });
    expect(state).toEqual(copy);
    expect(hashState(state)).toBe(hash);
  });

  it('refuses a step count that would overflow', () => {
    const state = newState(world, 5);
    state.step = Number.MAX_SAFE_INTEGER;
    expect(dispatch(state, { type: 'advanceTime', steps: 1 }, world).ok).toBe(false);
    expect(state.step).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('advances by exactly the steps asked, and derives the day from steps per day', () => {
    const state = newState(world, 5);
    const { stepsPerDay } = world.config;
    expect(dispatch(state, { type: 'advanceTime', steps: stepsPerDay - 1 }, world)).toMatchObject({ ok: true });
    expect([state.step, dayNumber(state, world)]).toEqual([stepsPerDay - 1, 0]);
    dispatch(state, { type: 'advanceTime', steps: 1 }, world);
    expect([state.step, dayNumber(state, world)]).toEqual([stepsPerDay, 1]);
    dispatch(state, { type: 'advanceTime', steps: stepsPerDay * 10 }, world);
    expect(dayNumber(state, world)).toBe(11);
  });

  it('takes steps per day from the config it is given', () => {
    const other = { ...world, config: { ...world.config, stepsPerDay: 6 } };
    const state = newState(other, 5);
    dispatch(state, { type: 'advanceTime', steps: 12 }, other);
    expect(dayNumber(state, other)).toBe(2);
  });

  it('accepts everything legalCommands lists', () => {
    const state = newState(world, 5);
    const commands = legalCommands(state, world);
    expect(new Set(commands.map((command) => command.type))).toEqual(
      new Set(['advanceTime', 'setCourse', 'steer', 'hireCrew', 'dismissCrew', 'buySupplies', 'putAshore', 'buy', 'sleep', 'waitForWind', 'giveGift', 'askAudience', 'retire']),
    );
    for (const command of commands) expect(dispatch(structuredClone(state), command, world).ok).toBe(true);
  });
});

describe('state', () => {
  it('survives JSON and continues identically', () => {
    const state = newState(world, 42);
    dispatch(state, { type: 'advanceTime', steps: 9 }, world);
    nextUint32(state.random);

    const loaded = JSON.parse(JSON.stringify(state)) as GameState;
    expect(loaded).toEqual(state);
    expect(hashState(loaded)).toBe(hashState(state));

    const later = (game: GameState) => {
      dispatch(game, { type: 'advanceTime', steps: 3 }, world);
      return { draws: Array.from({ length: 50 }, () => nextUint32(game.random)), hash: hashState(game) };
    };
    expect(later(loaded)).toEqual(later(state));
  });
});
