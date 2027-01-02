import type { Page } from '@playwright/test';
import { MAP_WIDTH } from '../../src/chart/view';
import { fromDayNumber, type GameState } from '../../src/sim';
import { testWorld } from '../rules/helpers';
import { expect, screenshot, test } from './fixtures';
import { openPlanningChart } from './to-chart';

const world = testWorld();

function dayOf(month: number, date: number): number {
  for (let day = 0; ; day += 1) {
    const found = fromDayNumber(day, world.config.startDate);
    if (found.month === month && found.day === date) return day;
  }
}

async function openAt(open: (query: string) => Promise<{ page: Page }>, screen: 'port' | 'market'): Promise<Page> {
  const { page } = await open(`screen=${screen}&debug=1&seed=1`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
test('the port shows the closed coast in July and not in January', async ({ open }) => {
  const page = await openAt(open, 'port');
  await screenshot(page, 'port-calicut');
  await expect(page.locator('#days-in-port')).toHaveText('Day 1 in port');
  await expect(page.locator('#outlook')).toContainText(/in \d+( to \d+)? (day|week)/);
  await expect.poll(() => page.locator('.port-picture').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(1000);
  await page.evaluate((day) => window.monsoonGame!.setDay(day), dayOf(1, 15));
  await expect(page.locator('#closed-notice')).toHaveCount(0);
  await page.evaluate((day) => window.monsoonGame!.setDay(day), dayOf(7, 15));
  await expect(page.locator('#closed-notice')).toContainText('⚠ The coast is closed by the monsoon. No ship may leave.');
  await screenshot(page, 'port-calicut-closed');
  await openPlanningChart(page);
  await expect(page.locator('.chart-map canvas')).toHaveCount(3);
});

test('a ship in port lies clear of its town', async ({ open }) => {
  const { page } = await open('screen=chart&view=close&debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
  await page.evaluate(() => document.fonts.ready);
  const calicut = world.ports.find((port) => port.id === 'calicut')!;
  const [ship, town] = await page.evaluate(
    (port) => [window.monsoonChart!.drawn()!.ship, window.monsoonChart!.project(port)],
    calicut,
  );
  expect(Math.hypot(ship!.x - town!.x, ship!.y - town!.y)).toBeGreaterThan(40);
  // Seaward of this coast is to the west.
  expect(ship!.x).toBeLessThan(town!.x);
  await screenshot(page, 'sailing-in-port-close');
});

/** From the chart, sets a course to a port at 8× and waits to arrive. */
async function sailTo(page: Page, id: string): Promise<void> {
  const port = world.ports.find((entry) => entry.id === id)!;
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
  const at = await page.evaluate((position) => window.monsoonChart!.project(position), port);
  const box = (await page.locator('.chart-map').boundingBox())!;
  const scale = box.width / MAP_WIDTH;
  await page.mouse.click(box.x + at.x * scale, box.y + at.y * scale);
  await button(page, /8×/).click();
  await button(page, 'Sail this course').click();
  await expect(page.getByRole('heading', { name: port.name })).toBeVisible({ timeout: 60_000 });
}

test('losses on the voyage are told once, at the port reached', async ({ open }) => {
  const page = await openAt(open, 'market');
  // Spend nearly all the silver, so that wages go unpaid at sea.
  // All that Calicut sells, the dearest first.
  for (const good of ['cinnamon', 'pepper', 'rice']) {
    await page.locator(`#good-${good}`).click();
    // Refused at nothing to buy, when Buy is too.
    if (await page.locator('#most').isEnabled()) await page.locator('#most').click();
    if (await page.locator('#buy').isEnabled()) await page.locator('#buy').click();
  }
  // Less than five days’ wages for the crew, on a voyage of more.
  expect((await stateOf(page)).silver).toBeLessThan(60);
  await button(page, 'Back to port').click();
  await openPlanningChart(page);
  await sailTo(page, 'colombo');
  await expect(page.locator('#lately h3')).toHaveText('Lately');
  await expect(page.locator('#lately li').first()).toContainText(/⚠ Wages (unpaid|went unpaid)/);
  await expect(page.locator('#lately')).toContainText(/Wages went unpaid for \d+ days; \d+ silver is owed\./);
  await screenshot(page, 'port-lately-merged');
  await button(page, 'Market').click();
  await button(page, 'Back to port').click();
  await expect(page.locator('#lately')).toBeVisible();
  // Sailing on puts it by.
  await openPlanningChart(page);
  await button(page, 'Back to port').click();
  await expect(page.locator('#lately')).toBeVisible();
});
