import { describe, expect, it } from 'vitest';
import { tickClock } from '../../src/ui/clock';
import { compassWords, supplyWarning, windWords } from '../../src/ui/sailing-words';
import { foodDays, strengthName, waterDays } from '../../src/sim';
import { newState, testWorld } from './helpers';

const world = testWorld();
// Round figures, so that the sums below can be read.
const rates = { secondsPerDay: 2, stepsPerDay: 4, mostSteps: 8 };

describe('the sailing clock', () => {
  it('turns real time into whole steps and carries the rest', () => {
    expect(tickClock(rates, 500, 1, 0, false)).toEqual({ steps: 1, carry: 0 });
    expect(tickClock(rates, 125, 1, 0, false)).toEqual({ steps: 0, carry: 0.25 });
    expect(tickClock(rates, 125, 1, 0.75, false)).toEqual({ steps: 1, carry: 0 });
    expect(tickClock(rates, 500, 4, 0.5, false)).toEqual({ steps: 4, carry: 0.5 });
  });

  it('loses no time however it is cut into frames', () => {
    let [steps, carry] = [0, 0];
    for (let i = 0; i < 640; i += 1) {
      const ticked = tickClock(rates, 15.625, 2, carry, false);
      steps += ticked.steps;
      carry = ticked.carry;
    }
    expect(steps + carry).toBe(40);
  });

  it('passes no more than the cap in one frame, and saves nothing over it', () => {
    expect(tickClock(rates, 60_000, 8, 0.5, false)).toEqual({ steps: 8, carry: 0 });
    expect(tickClock(rates, 4000, 1, 0, false)).toEqual({ steps: 8, carry: 0 });
  });

  it('stands still while paused', () => {
    expect(tickClock(rates, 60_000, 8, 0.5, true)).toEqual({ steps: 0, carry: 0.5 });
  });
});

describe('what the panel says', () => {
  it('names the direction a wind blows toward', () => {
    expect([0, 44, 46, 90, 135, 180, 225, 270, 315, 350].map(compassWords)).toEqual([
      'north', 'north-east', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north',
    ]);
  });

  it('names a wind’s strength by the wind data’s own levels', () => {
    for (const { name, from } of world.wind.levels) {
      const words = windWords({ name: strengthName(world.wind, from), toward: 45 });
      expect(words.toLowerCase()).toContain(name);
      expect(words.endsWith('toward the north-east')).toBe(name !== 'calm');
    }
    expect(windWords({ name: 'strong', toward: 45 })).toBe('Strong wind toward the north-east');
  });

  it('counts food and water in whole days for the crew aboard', () => {
    const state = newState(world, 1);
    const { foodPerCrewPerDay, waterPerCrewPerDay } = world.upkeep;
    state.food = state.ship.crew * foodPerCrewPerDay * 9;
    state.water = state.ship.crew * waterPerCrewPerDay * 4;
    expect([foodDays(world, state), waterDays(world, state)]).toEqual([9, 4]);
  });

  it('warns exactly when the voyage outlasts the food or the water', () => {
    expect(supplyWarning(10, 10, 10)).toBeNull();
    expect(supplyWarning(10.25, 10, 20)).toBe('⚠ Not enough food for this voyage');
    expect(supplyWarning(10.25, 20, 10)).toBe('⚠ Not enough water for this voyage');
    expect(supplyWarning(11, 10, 10)).toBe('⚠ Not enough food or water for this voyage');
  });
});
