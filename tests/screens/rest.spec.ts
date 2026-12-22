import type { Page } from '@playwright/test';
import {
  comingChanges, dayNumber, formatDate, fromDayNumber, isClosed, type GameState,
} from '../../src/sim';
import { dayOfYear, monthSpan } from '../../src/ui/calendar-geometry';
import { testWorld } from '../rules/helpers';
import { expect, screenshot, test } from './fixtures';

const world = testWorld();

function dayOf(month: number, date: number): number {
  for (let day = 0; ; day += 1) {
    const found = fromDayNumber(day, world.config.startDate);
    if (found.month === month && found.day === date) return day;
  }
}

async function openAt(open: (query: string) => Promise<{ page: Page }>, screen: string, extra = ''): Promise<Page> {
  const { page } = await open(`screen=${screen}&debug=1&seed=1${extra}`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const setDay = (page: Page, day: number) => page.evaluate((to) => window.monsoonGame!.setDay(to), day);
const today = (state: GameState) => dayNumber(state, world);
/** The numbers in a piece of text. */
const figures = async (page: Page, selector: string) =>
  [...(await page.locator(selector).textContent())!.matchAll(/\d[\d,]*/g)].map((found) => Number(found[0].replaceAll(',', '')));

test('each screen opens from the port and closes again, by button and by Escape', async ({ open }) => {
  const page = await openAt(open, 'port');
  for (const name of ['Market', 'Tavern', 'Shipyard', 'Wait for the wind', 'Wind calendar', 'Ledger']) {
    for (const close of ['button', 'Escape']) {
      await button(page, name).click();
      await expect(button(page, 'Back to port')).toBeVisible();
      if (close === 'button') await button(page, 'Back to port').click();
      else await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
    }
  }
});

test('the calendar over the chart pauses it and gives it back as it was', async ({ open }) => {
  const { page } = await open('screen=chart&debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
  await button(page, '4×').click();
  for (const close of ['button', 'Escape']) {
    await button(page, 'Wind calendar').click();
    await expect(page.locator('.calendar-view')).toBeVisible();
    expect(await page.evaluate(() => window.monsoonChart!.clock().paused)).toBe(true);
    await page.keyboard.press('1');
    if (close === 'button') await button(page, 'Back to the chart').click();
    else await page.keyboard.press('Escape');
    await expect(page.locator('.calendar-view')).toHaveCount(0);
    expect(await page.evaluate(() => window.monsoonChart!.clock())).toMatchObject({ paused: false, speed: 4 });
  }
});

test('a day’s sleep moves the date by one and costs what the screen says', async ({ open }) => {
  const page = await openAt(open, 'port');
  const [cost] = await figures(page, '#day-cost');
  const before = await stateOf(page);
  await button(page, 'Sleep one day').click();
  await expect(page.locator('#date')).toHaveText(formatDate(fromDayNumber(1, world.config.startDate)));
  await expect(page.locator('#days-in-port')).toHaveText('Day 2 in port');
  await expect(page.locator('#silver')).toHaveText(`${(before.silver - cost!).toLocaleString('en-GB')} silver`);
  expect((await stateOf(page)).silver).toBe(before.silver - cost!);
});

test('waiting for the coast to open ends on the day it opens, at the cost stated', async ({ open }) => {
  const page = await openAt(open, 'wait');
  await setDay(page, dayOf(6, 20));
  await screenshot(page, 'wait');
  const before = await stateOf(page);
  await button(page, 'The west coast of India opens').click();
  await expect(page.locator('#question')).toContainText('Wait for the west coast of India to open? You will stay');
  await button(page, 'Wait').click();
  await expect(page.locator('#happened')).toContainText('The west coast of India opens');
  await screenshot(page, 'wait-result');
  const after = await stateOf(page);
  expect(isClosed(world, 1, 'west-india', today(after))).toBe(false);
  expect(isClosed(world, 1, 'west-india', today(after) - 1)).toBe(true);
  const [spent] = await figures(page, '#spent');
  expect(before.silver - after.silver).toBe(spent);
  expect(await figures(page, '#waited')).toEqual([today(after) - today(before)]);
});

test('hands are hired at twice the cost for two, within the ship’s bounds', async ({ open }) => {
  const page = await openAt(open, 'tavern');
  await screenshot(page, 'tavern');
  const count = page.getByRole('textbox', { name: 'Number of hands' });
  const before = await stateOf(page);
  await count.fill('2');
  await button(page, /^Hire/).click();
  const after = await stateOf(page);
  expect(after.silver).toBe(before.silver - 2 * world.upkeep.hireCostPerCrew);
  expect(after.ship.crew).toBe(before.ship.crew + 2);
  await count.fill('40');
  await expect(button(page, /^Hire/)).toBeDisabled();
  await expect(page.locator('#why-hire')).toContainText('holds no more than 20');
  await count.fill('13');
  await expect(button(page, /^Dismiss/)).toBeDisabled();
  await expect(page.locator('#why-dismiss')).toContainText(`fewer than ${world.upkeep.minimumCrew}`);
});

test('the talk of the wind gives spans holding the true days, and never a single true day', async ({ open }) => {
  const page = await openAt(open, 'tavern');
  // On the first day the India wind has yet to turn and the coast is open; on 20 June it
  // has newly set in and the coast is closed.
  const cases = [
    { day: 0, blowing: 'The wind for India is still blowing.', coast: 'open', other: 'autumn-turn', change: 'closes' },
    {
      day: dayOf(6, 20),
      blowing: 'The wind for India has set in. It should hold until the autumn.',
      coast: 'closed', other: 'autumn-turn', change: 'opens',
    },
  ];
  for (const { day, blowing, coast, other, change } of cases) {
    await setDay(page, day);
    const state = await stateOf(page);
    const lines = await page.locator('#wind-talk p').allTextContents();
    expect(lines).toHaveLength(4);
    expect([lines[0], lines[2]]).toEqual([blowing, `The west coast of India is ${coast}.`]);
    // The two lines of what is to come: the other wind, and the coast.
    for (const [line, id] of [[lines[1]!, other], [lines[3]!, `${change}:west-india`]] as const) {
      const ahead = comingChanges(world, state).find((entry) => entry.id === id)!.day - today(state);
      if (line.endsWith('for half a year or more.')) {
        expect(ahead, line).toBeGreaterThan(world.config.longWaitWeeks * 7);
        continue;
      }
      const [, from, to, unit] = /in (\d+) to (\d+) (days|weeks)\.$/.exec(line)!;
      const length = unit === 'weeks' ? 7 : 1;
      expect(ahead, line).toBeGreaterThanOrEqual(Number(from) * length);
      expect(ahead, line).toBeLessThanOrEqual(Number(to) * length);
    }
    expect(lines.join(' ')).not.toMatch(/\d{4}/);
  }
});

test('the shipyard at Kilwa lists the mtepe', async ({ open }) => {
  const page = await openAt(open, 'shipyard', '&port=kilwa');
  await expect(page.locator('#sale-mtepe')).toBeVisible();
  await expect(page.locator('#own-sanbuq')).toBeVisible();
});

test('the shipyard does not offer the ship already owned', async ({ open }) => {
  const page = await openAt(open, 'shipyard', '&port=aden');
  await expect(page.locator('#sale-sanbuq')).toHaveCount(0);
  await expect(page.locator('#none-sold')).toHaveText('No ships are sold here that you do not already own.');
  await screenshot(page, 'shipyard-aden');
});

test('a change far off is listed apart, and its cost said again', async ({ open }) => {
  const page = await openAt(open, 'wait');
  await expect(page.locator('#far-off h3')).toHaveText('Far off');
  const far = page.locator('#far-off .card').first();
  const cost = (await far.locator('.cost').textContent())!;
  await screenshot(page, 'wait-far-off');
  await far.getByRole('button').click();
  await expect(page.locator('#question-cost')).toHaveText(`${cost}.`);
});

test('at Calicut no ships are sold', async ({ open }) => {
  const page = await openAt(open, 'shipyard');
  await expect(page.locator('#none-sold')).toHaveText('No ships are sold at Calicut.');
  await expect(page.getByRole('heading', { name: 'Ships for sale' })).toBeVisible();
  await screenshot(page, 'shipyard-calicut');
});

test('a ship too small for the cargo cannot be bought', async ({ open }) => {
  const page = await openAt(open, 'market', '&port=kilwa');
  const rice = page.locator('#good-rice');
  await rice.getByRole('button', { name: /^The most to buy/ }).click();
  await rice.getByRole('button', { name: /^Buy/ }).click();
  await button(page, 'Back to port').click();
  await button(page, 'Shipyard').click();
  await expect(button(page, 'Buy the Mtepe')).toBeDisabled();
  await expect(page.locator('#sale-mtepe')).toContainText('The cargo and supplies will not fit in her hold.');
});

test('a repair restores the hull, costs what is shown and takes the days shown', async ({ open }) => {
  const page = await openAt(open, 'shipyard');
  await page.evaluate(() => window.monsoonGame!.setHull(65));
  await button(page, 'All').click();
  const [points, cost, days, keep] = await figures(page, '#quote');
  expect(points).toBe(35);
  const before = await stateOf(page);
  await page.getByRole('button', { name: 'Repair', exact: true }).click();
  await expect(page.locator('#hull')).toHaveText('Hull: 100 of 100 points');
  const after = await stateOf(page);
  expect(today(after) - today(before)).toBe(days);
  // The days in port are charged for as well as the work.
  expect(before.silver - after.silver).toBe(cost! + keep!);
});

for (const [name, month, date] of [['october', 10, 1], ['july', 7, 15]] as const) {
  test(`the calendar marks today in ${name}`, async ({ open }) => {
    const page = await openAt(open, 'calendar');
    await setDay(page, dayOf(month, date));
    const x = Number(await page.locator('#today').getAttribute('x1'));
    // The strip as the calendar lays it out.
    const span = monthSpan({ left: 444, width: 1824 - 444 }, month);
    expect(x).toBeGreaterThanOrEqual(span.x);
    expect(x).toBeLessThan(span.x + span.width);
    await expect(page.locator('#calendar-note')).toContainText('up to 14 days early or late');
    await expect(page.locator('.calendar .here')).toContainText('you are here');
    if (month === 7) {
      const bar = page.locator('.calendar .closed');
      const [left, width] = [Number(await bar.getAttribute('x')), Number(await bar.getAttribute('width'))];
      expect(x).toBeGreaterThan(left);
      expect(x).toBeLessThan(left + width);
      expect(dayOfYear({ month, day: date })).toBeGreaterThan(0);
      await screenshot(page, 'calendar-july');
    }
  });
}

test('the ledger lists the ports visited, the latest first', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'a voyage: once is enough');
  const page = await openAt(open, 'ledger');
  await expect(page.locator('.ledger tbody tr')).toHaveCount(1);
  await expect(page.locator('#ledger-calicut')).toContainText('(here)');
  await button(page, 'Back to port').click();
  await button(page, 'Set sail').click();
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
  const colombo = world.ports.find((port) => port.id === 'colombo')!;
  const at = await page.evaluate((position) => window.monsoonChart!.project(position), colombo);
  const box = (await page.locator('.chart-map').boundingBox())!;
  await page.mouse.click(box.x + (at.x * box.width) / 1424, box.y + (at.y * box.width) / 1424);
  await button(page, /8×/).click();
  await button(page, 'Sail this course').click();
  await expect(page.getByRole('heading', { name: 'Colombo' })).toBeVisible({ timeout: 20_000 });
  await button(page, 'Ledger').click();
  const rows = page.locator('.ledger tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toHaveAttribute('id', 'ledger-colombo');
  await expect(rows.first()).toContainText('today');
  await expect(rows.nth(1)).toContainText(/\d+ days ago/);
  await expect(page.locator('.ledger')).toContainText('▼ cheapest');
  await expect(page.locator('.ledger')).toContainText('▲ best');
  await screenshot(page, 'ledger-two-ports');
});
