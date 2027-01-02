// Steering by the arrow keys in the sailing view.

import type { Page } from '@playwright/test';
import type { GameState } from '../../src/sim';
import { testWorld } from '../rules/helpers';
import { expect, test, type Game } from './fixtures';
import { loadGame, ready } from './sea-states';
import { offBarawa } from './settlement-states';

const step = testWorld().chart.sailingView.steerStepDegrees;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const stateOf = (page: Page): Promise<GameState> => page.evaluate(() => window.monsoonGame!.state()!);
const heading = async (page: Page) => (await stateOf(page)).heading?.degrees ?? null;

/** Hove to at sea off Barawa, with the clock stopped. */
async function atSea(open: (query: string) => Promise<Game>): Promise<Page> {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await loadGame(page, offBarawa());
  await ready(page);
  return page;
}

test('Left and Right turn the heading a step each, from the one held', async ({ open }) => {
  const page = await atSea(open);
  await page.keyboard.press('ArrowLeft');
  const first = (await heading(page))!;
  await page.keyboard.press('ArrowLeft');
  expect(await heading(page)).toBeCloseTo((first - step + 360) % 360);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect(await heading(page)).toBeCloseTo((first + step) % 360);
  await page.keyboard.press('ArrowUp');
  expect(await heading(page)).toBeCloseTo((first + step) % 360);
});

test('hove to, they turn from the heading she last held', async ({ open }) => {
  const page = await atSea(open);
  await page.keyboard.press('ArrowLeft');
  const held = (await heading(page))!;
  await button(page, 'Heave to').click();
  expect(await heading(page)).toBeNull();
  // The view is left and made again, so that nothing drawn still points that way.
  await button(page, 'Chart').click();
  await button(page, 'Back to the ship').click();
  await ready(page);
  await page.keyboard.press('ArrowRight');
  expect(await heading(page)).toBeCloseTo((held + step) % 360);
});

test('a key held down turns one step for each time the system sends it, and no more', async ({ open }) => {
  const page = await atSea(open);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  const from = (await heading(page))!;
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(700);
  expect(await heading(page)).toBeCloseTo((from - step + 360) % 360);
  // As the system repeats it.
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.up('ArrowLeft');
  expect(await heading(page)).toBeCloseTo((from - 3 * step + 360) % 360);
});

test('a course set gives way to the heading, from the way she was going', async ({ open }) => {
  const page = await atSea(open);
  await page.locator('button.sea-city[data-settlement="barawa"]').click();
  // Nothing turns while the card asks.
  await page.keyboard.press('ArrowLeft');
  expect(await heading(page)).toBeNull();
  await expect(page.locator('#proposal-destination')).toBeVisible();
  await button(page, 'Sail this course').click();
  await button(page, 'Paused').or(button(page, 'Pause')).click();
  expect((await stateOf(page)).course).not.toBeNull();
  await page.keyboard.press('ArrowLeft');
  const state = await stateOf(page);
  expect(state.course).toBeNull();
  expect(state.heading).not.toBeNull();
});

test('they do nothing behind a cover or in a box being typed in', async ({ open }) => {
  const page = await atSea(open);
  await button(page, 'Help').click();
  await page.keyboard.press('ArrowLeft');
  expect(await heading(page)).toBeNull();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const box = document.createElement('input');
    box.id = 'typing';
    document.querySelector('.sea-screen')!.append(box);
    box.focus();
  });
  await page.keyboard.press('ArrowLeft');
  expect(await heading(page)).toBeNull();
});
