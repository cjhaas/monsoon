// The captain's ship on the sailing view: her type's drawing, her sails, the water she lies in
// in port, and where she stops at the closed coast's line.

import type { Page } from '@playwright/test';
import { SHIP_ART } from '../../src/chart/ship-art';
import { expect, screenshot, test } from './fixtures';
import { loadGame, ready } from './sea-states';
import { moored, SEA_LOOKS, stoppedAtLine, TYPES, underWay } from './ship-states';
import type { GameState } from '../../src/sim';
import { testWorld } from '../rules/helpers';

const world = testWorld();

const drawnOf = (page: Page) => page.evaluate(() => window.monsoonChart!.drawn()!);

async function loaded(open: (query: string) => Promise<{ page: Page }>, state: GameState): Promise<Page> {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await loadGame(page, state);
  const sail = page.getByRole('button', { name: 'Set sail' });
  if (state.place.kind === 'port') await sail.click();
  await ready(page);
  return page;
}

for (const type of TYPES) {
  for (const [which, off, sails, side] of SEA_LOOKS) {
    test(`the ${type} under way, ${which}`, async ({ open }) => {
      const page = await loaded(open, underWay(type, off));
      expect((await drawnOf(page)).shipLook).toEqual({ type, sails, side });
    });
  }

  test(`the ${type} lies furled in port, in water clear of the town by her own reach`, async ({ open }) => {
    const page = await loaded(open, moored(type));
    const { shipLook, ship, towns } = await drawnOf(page);
    expect(shipLook).toMatchObject({ type, sails: 'furled' });
    const nearest = Math.min(...towns.map(({ x, y, width, height }) =>
      Math.hypot(ship.x - Math.min(x + width, Math.max(x, ship.x)), ship.y - Math.min(y + height, Math.max(y, ship.y)))));
    // The names are buttons over the map; the houses are what the water is measured from.
    expect(nearest).toBeGreaterThanOrEqual(SHIP_ART[type]!.reach - 1);
  });
}

test('no wind arrow is drawn on the ship or her wake, though a mark lies where she is', async ({ open }) => {
  const mark = world.chart.windMarks.find((each) => each.longitude === 68.1 && each.latitude === 11.29)!;
  for (const type of TYPES) {
    // On the mark, and just off it to each side, so that its arrow would lie over her.
    for (const [east, north] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]] as const) {
      const state = underWay(type, 90);
      state.place = { kind: 'sea', position: { longitude: mark.longitude + east, latitude: mark.latitude + north } };
      state.heading!.latitude = mark.latitude + north;
      const page = await loaded(open, state);
      const { ship, winds } = await drawnOf(page);
      for (const { tail, tip } of winds) {
        const [vx, vy] = [tip.x - tail.x, tip.y - tail.y];
        const t = Math.min(1, Math.max(0, ((ship.x - tail.x) * vx + (ship.y - tail.y) * vy) / (vx * vx + vy * vy)));
        expect(Math.hypot(ship.x - tail.x - t * vx, ship.y - tail.y - t * vy)).toBeGreaterThan(SHIP_ART[type]!.span);
      }
      await page.close();
    }
  }
});

test('stopped at the closed coast’s line, furled', async ({ open }) => {
  const page = await loaded(open, stoppedAtLine());
  const drawn = await drawnOf(page);
  expect(drawn.closedLine).toBe(true);
  expect(drawn.shipLook).toMatchObject({ sails: 'furled' });
  await page.mouse.move(5, 500);
  await screenshot(page, 'stopped-at-closed-line');
});
