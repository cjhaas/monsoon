import type { Page } from '@playwright/test';
import {
  comingChanges, dayNumber, formatDate, fromDayNumber, isClosed, type GameState,
} from '../../src/sim';
import { dayOfYear, monthSpan } from '../../src/ui/calendar-geometry';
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
  await expect(page.locator('#silver')).toHaveText((before.silver - cost!).toLocaleString('en-GB'));
  expect((await stateOf(page)).silver).toBe(before.silver - cost!);
});

test('waiting for the coast to open ends on the day it opens, at the cost stated', async ({ open }) => {
  const page = await openAt(open, 'wait');
  await setDay(page, dayOf(6, 20));
  await screenshot(page, 'wait');
  const before = await stateOf(page);
  await button(page, 'The west coast of India opens').click();
  await expect(page.locator('#question')).toHaveText('Wait for the west coast of India to open?');
  await expect(page.locator('.wait-tiles')).toContainText('You will stay');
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
    { day: 0, blowing: ['Still blowing'], coast: 'Open', other: 'autumn-turn', change: 'closes' },
    {
      day: dayOf(6, 20), blowing: ['Blowing', 'has set in; should hold until the autumn'],
      coast: 'Closed', other: 'autumn-turn', change: 'opens',
    },
  ];
  for (const { day, blowing, coast, other, change } of cases) {
    await setDay(page, day);
    const state = await stateOf(page);
    await expect(page.locator('#wind-talk .wind-tile')).toHaveCount(3);
    await expect(page.locator('#wind-talk .caps-label').nth(1)).toHaveText('Wind for India');
    const india = page.locator('#wind-spring-turn');
    await expect(india.locator('.tile-figure')).toHaveText(blowing[0]!);
    await expect(india.locator('.tile-note')).toHaveText(blowing.slice(1));
    await expect(page.locator('#wind-west-india .tile-figure')).toHaveText(coast);
    // What is to come: the other wind, and the coast.
    const ahead = [
      [(await page.locator(`#wind-${other} .tile-figure`).textContent())!, other],
      [(await page.locator('#wind-west-india .tile-note').textContent())!, `${change}:west-india`],
    ] as const;
    for (const [words, id] of ahead) {
      const days = comingChanges(world, state).find((entry) => entry.id === id)!.day - today(state);
      if (words === 'Not expected' || words.endsWith('for half a year or more')) {
        expect(days, words).toBeGreaterThan(world.config.longWaitWeeks * 7);
        continue;
      }
      const [, from, to, unit] = /[Ii]n (\d+) to (\d+) (days|weeks)$/.exec(words)!;
      const length = unit === 'weeks' ? 7 : 1;
      expect(days, words).toBeGreaterThanOrEqual(Number(from) * length);
      expect(days, words).toBeLessThanOrEqual(Number(to) * length);
    }
    expect(await page.locator('#wind-talk').textContent()).not.toMatch(/\d{4}/);
  }
});

test('a change far off is listed apart, and its cost shown again', async ({ open }) => {
  const page = await openAt(open, 'wait');
  await expect(page.locator('#far-off h3')).toHaveText('Far off');
  const far = page.locator('#far-off .card').first();
  const cost = (await far.locator('.cost .tile-figure').textContent())!;
  await screenshot(page, 'wait-far-off');
  await far.getByRole('button').click();
  await expect(page.locator('#question')).toBeVisible();
  const again = page.locator('.wait-step .tile').filter({ hasText: 'Waiting would cost about' });
  await expect(again.locator('.tile-figure')).toHaveText(cost);
  // The tile alone says it: no sentence repeats the cost.
  await expect(page.locator('#question-cost')).toHaveCount(0);
  await expect(page.locator('.wait p').filter({ hasText: /Waiting would cost about \S/ })).toHaveCount(0);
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
    // The note alone says that the turns vary.
    await expect(page.getByText('may come early or late')).toHaveCount(0);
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
  await expect(page.locator('#ledger-calicut .ledger-tag.here')).toHaveText('here');
  await button(page, 'Back to port').click();
  await openPlanningChart(page);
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
  // No cargo aboard: it opens on the buying prices.
  await expect(page.locator('.ledger')).toContainText('▼ ');
  // Colombo sells cinnamon and not ivory: a named empty cell stands where ivory’s price would.
  const unsold = page.locator('#ledger-colombo .good-ivory');
  await expect(unsold.getByRole('img', { name: 'not sold' })).toBeVisible();
  await expect(unsold).toHaveText('');
  await expect(page.locator('#ledger-colombo .good-cinnamon')).toHaveText(/[\d,]+/);
  await button(page, 'I’m selling').click();
  await expect(page.locator('.ledger')).toContainText('▲ ');
  await expect(unsold).toHaveText(/[\d,]+/);
  await screenshot(page, 'ledger-two-ports');
});
