// Ledgers with prices set by hand, for the ledger's tests and pictures.

import type { GameState, LedgerEntry } from '../../src/sim';
import { newState, testWorld } from '../rules/helpers';

const world = testWorld();

export const TODAY = 100;

type Prices = LedgerEntry['prices'];

/** Every good at a buying figure and a selling figure a tenth under it, but for those named. */
function prices(base: number, named: Partial<Record<string, [buy: number, sell: number]>> = {}): Prices {
  return Object.fromEntries(world.goods.map((good, i) => {
    const [buy, sell] = named[good.id] ?? [base + 10 * i, base + 10 * i - 10];
    return [good.id, { buy, sell }];
  }));
}

const entry = (ago: number, made: Prices): LedgerEntry =>
  ({ arrived: TODAY - ago, day: TODAY - ago, prices: made, before: null });

function inCalicut(ledger: GameState['ledger'], cargo = 0): GameState {
  const state = newState(world, 1);
  state.step = TODAY * world.config.stepsPerDay;
  state.ledger = ledger;
  state.portsCalled = world.ports.map((port) => port.id).filter((port) => ledger[port] !== undefined);
  state.voyages = Math.max(0, state.portsCalled.length - 1);
  if (cargo > 0) {
    state.cargo['pepper'] = cargo;
    state.cargoFrom['pepper'] = { unknown: cargo };
  }
  return state;
}

const calicut = () => entry(0, prices(100, { pepper: [90, 81], cinnamon: [200, 180] }));

/** Calicut alone. */
export const onePort = (cargo = 0) => inCalicut({ calicut: calicut() }, cargo);

/**
 * Calicut (here), Aden five days ago, Goa longer ago than prices stay fresh. Pepper gains 143
 * from Calicut to Aden; cinnamon is sold by Calicut alone and fetches less everywhere; none of
 * the three sells gold.
 */
export const threePorts = (cargo = 0) => inCalicut({
  calicut: calicut(),
  aden: entry(5, prices(140, { pepper: [250, 233], cinnamon: [170, 150] })),
  goa: entry(world.config.ledgerOldDays + 1, prices(120, { pepper: [100, 92], cinnamon: [180, 160] })),
}, cargo);

/** All twelve cities, each seen a few days after the next, with prices that differ. */
export const twelvePorts = (cargo = 0) => inCalicut(Object.fromEntries(world.ports.map((port, i) => {
  const ago = port.id === 'calicut' ? 0 : 4 * i + 1;
  // A different order of ports for each good.
  const named = Object.fromEntries(world.goods.map((good, g) => {
    const buy = 100 + 10 * g + ((i * 7 + g * 5) % 12) * 25;
    return [good.id, [buy, buy - 10] as [number, number]];
  }));
  return [port.id, entry(ago, prices(100, named))];
})), cargo);
