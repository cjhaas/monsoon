// Games put at a given point of a career, for the screens of property, retirement and the
// life summary.

import type { Page } from '@playwright/test';
import {
  checkInvariants, dispatch, PROPERTY_TIERS, toDayNumber, toSave, type GameState, type PropertyTier,
} from '../../src/sim';
import { expect } from './fixtures';
import { button, captain, holding, JOBS, stand, world } from './patron-states';

export const dayOn = (year: number, month: number, day: number) => toDayNumber({ year, month, day }, world.config.startDate);

export function onDay<State extends GameState>(state: State, day: number): State {
  return Object.assign(state, { step: day * world.config.stepsPerDay });
}

/** Holds these tiers from a house, each bought on the day of the state. */
export function owning(state: GameState, patron: string, tiers: readonly PropertyTier[]): GameState {
  const day = Math.floor(state.step / world.config.stepsPerDay);
  state.patrons[patron]!.property = tiers.map((tier) => ({ tier, day }));
  return state;
}

function retired(state: GameState): GameState {
  const result = dispatch(state, { type: 'retire' }, world);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(world, state)).toEqual([]);
  return state;
}

/** Nothing held, wages and a house owed: the emptiest life, worth less than nothing. */
export function poor(): GameState {
  const state = onDay(captain('calicut', 40), dayOn(1484, 3, 8));
  Object.assign(state, { owed: 120, voyages: 14, portsCalled: ['calicut', 'colombo', 'cochin'] });
  Object.assign(state.patrons['calicut']!, { debt: 920, favoursFailed: 2 });
  return retired(state);
}

export function middling(): GameState {
  const state = onDay(captain('mombasa', 9_400), dayOn(1497, 10, 2));
  Object.assign(state, { voyages: 118, portsCalled: ['calicut', 'colombo', 'kilwa', 'mombasa', 'malindi', 'aden', 'muscat', 'cambay', 'goa'] });
  stand(state, 'kilwa', 66);
  stand(state, 'mombasa', 45);
  stand(state, 'calicut', 28);
  Object.assign(state.patrons['kilwa']!, { title: true, favoursDone: 9, greatFavoursDone: 1 });
  Object.assign(state.patrons['mombasa']!, { favoursDone: 4, favoursFailed: 1 });
  owning(state, 'kilwa', ['house', 'compound']);
  owning(state, 'mombasa', ['house']);
  return retired(state);
}

export function rich(): GameState {
  const state = onDay(captain('cochin', 412_600), dayOn(1514, 1, 20));
  Object.assign(state, { voyages: 402 });
  for (const patron of ['kilwa', 'cochin', 'calicut', 'hormuz']) {
    stand(state, patron, 90);
    Object.assign(state.patrons[patron]!, { title: true, favoursDone: 16, greatFavoursDone: 3 });
    owning(state, patron, PROPERTY_TIERS);
  }
  stand(state, 'malindi', 62);
  Object.assign(state.patrons['malindi']!, { title: true, favoursDone: 6 });
  owning(state, 'malindi', ['house', 'compound']);
  return retired(state);
}

/** Every tier and title at all nine houses, a debt to each, and the largest figures. */
export function richest(): GameState {
  const state = onDay(captain('cambay', 9_999_999), dayOn(1520, 12, 30));
  Object.assign(state, { voyages: 1_888, owed: 8_888 });
  for (const { id } of world.patrons.patrons) {
    stand(state, id, 100);
    Object.assign(state.patrons[id]!, { title: true, favoursDone: 88, greatFavoursDone: 28, favoursFailed: 12, debt: 88_888 });
    owning(state, id, PROPERTY_TIERS);
  }
  return retired(state);
}

/** In Calicut with three favours held, one of them a house\u2019s goods not paid for. */
export function burdened(): GameState {
  const state = onDay(captain('calicut', 5000), dayOn(1483, 9, 12));
  Object.assign(state, { voyages: 26, portsCalled: ['calicut', 'colombo', 'cochin', 'cambay', 'aden', 'kilwa'] });
  holding(state, 'calicut', JOBS.houseGoods, { calledElsewhere: true });
  holding(state, 'aden', { ...JOBS.envoy, port: 'cambay' });
  holding(state, 'kilwa', JOBS.stayAway);
  return state;
}

/** The fullest life as it stands before retiring, with all to be given up and owed. */
export function beforeRetiringFullest(): GameState {
  const state = richest();
  state.retired = null;
  state.favours = [];
  state.nextFavourId = 1;
  for (const id of ['calicut', 'mombasa', 'colombo']) holding(state, id, JOBS.houseGoods, { calledElsewhere: true });
  return state;
}

/** Writes this state into a slot and loads it from the title or a port. */
export async function loadSlot(page: Page, state: GameState): Promise<void> {
  expect(checkInvariants(world, state)).toEqual([]);
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, state));
  await button(page, 'Load').click();
  await button(page, 'Load Slot 1').click();
  const ask = button(page, 'Load it');
  await expect(ask.or(page.locator('#closing-line, .port-menu'))).toBeVisible();
  if (await ask.isVisible()) await ask.click();
  await expect(page.locator('#closing-line, .port-menu')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
