// What the scripted players know of the settlements.

import { describe, expect, it } from 'vitest';
import { legalCommands, see, settlementAnchorage, type GameState } from '../../src/sim';
import { makePlayer, nearerSettlement } from '../../tools/career-runs/players.ts';
import { readSettings } from '../../tools/career-runs/settings.ts';
import { newState, testWorld } from '../rules/helpers';

const world = testWorld();

/** Off Barawa, which is sighted, with stores for `days` rations. */
function offBarawa(rations: number): GameState {
  const state = newState(world, 1);
  see(world, state.seen, settlementAnchorage(world, 'barawa'));
  state.place = { kind: 'sea', position: { longitude: 45, latitude: 0.3 } };
  state.departed = { port: 'calicut', day: 0 };
  state.food = state.water = rations;
  return state;
}

const decide = (state: GameState) =>
  makePlayer('ledger-trader', 1, 'calicut', readSettings())({ world, state, listed: legalCommands(state, world) });

describe('a scripted player', () => {
  it('knows which settlement is nearer than any city', () => {
    const state = offBarawa(0);
    expect(nearerSettlement({ world, state, listed: legalCommands(state, world) })).toBe('barawa');
  });

  it('short of food and water makes for it', () => {
    expect(decide(offBarawa(12))).toEqual({ type: 'setCourse', destination: { kind: 'settlement', settlement: 'barawa' } });
  });

  it('with stores enough does not', () => {
    expect(decide(offBarawa(2000))).not.toMatchObject({ destination: { kind: 'settlement' } });
  });

  it('sells and buys at one when what it has seen says it gains', () => {
    const state = offBarawa(400);
    state.place = { kind: 'settlement', settlement: 'barawa' };
    state.silver = 5000;
    const seen = (buy: number, sell: number) => ({
      day: 0, arrived: 0, before: null, prices: Object.fromEntries(world.goods.map((good) => [good.id, { buy, sell }])),
    });
    // Rice fetches well at Calicut, and cotton cloth is to be had for little at Cambay.
    state.ledger = { calicut: seen(100, 120), cambay: seen(100, 90) };
    state.cargo['cotton-cloth'] = 3;
    state.cargoFrom['cotton-cloth'] = { cambay: 3 };
    expect(decide(state)).toEqual({ type: 'sell', good: 'cotton-cloth', quantity: 3 });
    state.cargo['cotton-cloth'] = 0;
    state.cargoFrom['cotton-cloth'] = {};
    expect(decide(state)).toEqual({ type: 'buy', good: 'rice', quantity: 6 });
    state.ledger = { calicut: seen(500, 60) };
    expect(decide(state).type).not.toBe('buy');
  });
});
