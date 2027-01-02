// Games for the sailing view, built with the rules and loaded from a save, and the way there.

import type { Page } from '@playwright/test';
import { dayNumber, dispatch, foodDays, fromDayNumber, toSave, type GameState } from '../../src/sim';
import { newState, testWorld } from '../rules/helpers';
import { expect } from './fixtures';

const world = testWorld();

/** The day number of the first such date in the game. */
export function dayOf(month: number, date: number): number {
  for (let day = 0; ; day += 1) {
    const found = fromDayNumber(day, world.config.startDate);
    if (found.month === month && found.day === date) return day;
  }
}

/** At sea a few days out of Calicut, holding a heading from a place. */
export function underHeading(longitude: number, latitude: number, heading: number, day = 0): GameState {
  const state = newState(world, 1);
  state.step = day * world.config.stepsPerDay;
  state.place = { kind: 'sea', position: { longitude, latitude } };
  state.departed = { port: 'calicut', day: dayNumber(state, world) };
  expect(dispatch(state, { type: 'steer', heading }, world).ok).toBe(true);
  return state;
}

/** Just west of the coast below Mogadishu, holding west: land is a day or so ahead. */
export const nearLand = () => underHeading(46.5, 2, 270);

/** A day or so short of the chart's southern edge, and steering for it. */
export const nearSouthEdge = () => underHeading(60, -12.7, 180);

/** The same at the eastern edge. */
export const nearEastEdge = () => underHeading(87.6, -3, 90);

/** Sailed west from Calicut until the sea off the port is out of sight. */
export function sailedWest(): GameState {
  const state = newState(world, 1);
  expect(dispatch(state, { type: 'steer', heading: 262 }, world).ok).toBe(true);
  for (let day = 0; day < 12; day += 1) {
    expect(dispatch(state, { type: 'advanceTime', steps: world.config.stepsPerDay }, world).ok).toBe(true);
  }
  return state;
}

/** At sea with food for `days` days and no more. */
export function shortOfStores(): GameState {
  const state = underHeading(68, 11, 250);
  const rations = state.food / foodDays(world, state);
  state.food = state.water = 3 * rations;
  return state;
}

export function manned(crew: number): GameState {
  const state = underHeading(68, 11, 250);
  state.ship.crew = crew;
  return state;
}

export function worn(): GameState {
  const state = underHeading(68, 11, 250);
  state.ship.hull = 60;
  return state;
}

/** Writes the game to a slot and loads it, which opens the sailing view or the port. */
export async function loadGame(page: Page, state: GameState): Promise<void> {
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, state));
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await page.getByRole('button', { name: 'Load Slot 1' }).click();
  const again = page.getByRole('button', { name: 'Load it' });
  if (await again.isVisible()) await again.click();
}

/** Waits until the map has been drawn and put on screen. */
export async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}
