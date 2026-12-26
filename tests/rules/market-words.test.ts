// What the market says of the hold, the counter's buttons and the supplies.

import { describe, expect, it } from 'vitest';
import { envoyParties, holdParts, holdUsed, shipType } from '../../src/sim';
import {
  allAboardWords, buyCountWords, holdBarParts, holdFigureWords, mostWords, rationsWords, sellCountWords,
  suppliesButtonWords,
} from '../../src/ui/market-words';
import { newState, testWorld } from './helpers';

const world = testWorld();

describe('the hold’s bar', () => {
  const state = newState(world, 1);
  Object.assign(state.cargo, { pepper: 4, ivory: 2 });
  const envoy = {
    kind: 'envoy', port: 'aden', payment: 400, party: 'aboard', patron: 'calicut', id: 1, acceptedDay: 0,
    firstDay: null, lastDay: 100, deadline: 'thisSeason', change: 'spring-turn', great: false,
  } as const;
  const bar = () => holdBarParts(holdParts(world, state), envoyParties(state));
  const whole = () => bar().reduce((sum, part) => sum + part.value, 0);

  it('has parts that together are what is used of the hold, with a party aboard or none', () => {
    expect(whole()).toBe(holdUsed(world, state));
    expect(bar().map((part) => part.name)).toEqual(['Cargo', 'Food', 'Water']);
    state.favours = [{ ...envoy }];
    expect(whole()).toBe(holdUsed(world, state));
    expect(bar().at(-1)).toEqual({ name: 'Envoy’s party', value: world.patrons.envoyHoldUnits, fill: 'secondary' });
    state.favours = [{ ...envoy }, { ...envoy, id: 2, patron: 'kilwa' }];
    expect(whole()).toBe(holdUsed(world, state));
    expect(bar().at(-1)).toEqual({ name: 'Envoys’ parties', value: 2 * world.patrons.envoyHoldUnits, fill: 'secondary' });
    expect(holdUsed(world, state)).toBeLessThan(shipType(world, state.ship).holdSpace);
  });

  it('keeps food and water apart, each with its own color', () => {
    expect(new Set(bar().map((part) => part.fill)).size).toBe(bar().length);
  });

  it('is figured as what is used of what there is', () => {
    expect(holdFigureWords(59, 60)).toBe('59 of 60');
  });
});

describe('the counter’s words', () => {
  it('put the count and the sum on each button, or the count alone with no price', () => {
    expect(buyCountWords(1, 249)).toBe('Buy 1: 249 silver');
    expect(buyCountWords(40, null)).toBe('Buy 40');
    // Counts are written with the separators the game gives its sums.
    expect(buyCountWords(100_000, null)).toBe('Buy 100,000');
    expect(sellCountWords(1500, 1204)).toBe('Sell 1,500: 1,204 silver');
    expect(sellCountWords(12, 1204)).toBe('Sell 12: 1,204 silver');
    expect(sellCountWords(1, null)).toBe('Sell 1');
  });

  it('say the most that can be bought and how many are aboard', () => {
    expect(mostWords(19)).toBe('Most I can buy: 19');
    expect(allAboardWords(0)).toBe('All aboard: 0');
  });

  it('say food and water apart, in rations and days, and what each step costs', () => {
    expect(rationsWords('Food', 1200, 1)).toBe('Food: 1,200 rations, 1 day');
    expect(rationsWords('Water', 0, 0)).toBe('Water: 0 rations, 0 days');
    expect(suppliesButtonWords(5, 36)).toBe('5 days more: 36 silver');
  });
});
