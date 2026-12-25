import type { Page } from '@playwright/test';
import { MAP_WIDTH } from '../../src/chart/view';
import {
  buyRefusal, courseDaysLeft, dispatch, fromDayNumber, mostBuyable, toDayNumber, toSave, turnShifts, voyageAtWorst, type GameState,
} from '../../src/sim';
import { marketVoyageWords } from '../../src/ui/sailing-words';
import { newState, testWorld } from '../rules/helpers';
import { expect, screenshot, test } from './fixtures';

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
const row = (page: Page, good: string) => page.locator(`#good-${good}`);
const buyButton = (page: Page, good: string) => row(page, good).getByRole('button', { name: /^Buy/ });
const sellButton = (page: Page, good: string) => row(page, good).getByRole('button', { name: /^Sell/ });
const reason = (page: Page, good: string, way: 'buy' | 'sell') => row(page, good).locator(`#why-${way}-${world.goods.find((g) => g.id === good)!.name.toLowerCase().replaceAll(' ', '-')}`);
const quantity = (page: Page, good: string) => row(page, good).locator('input');
/** The first whole number in a piece of text. */
const figure = async (page: Page, selector: string) =>
  Number(/\d[\d,]*/.exec((await page.locator(selector).textContent())!)![0].replaceAll(',', ''));
const shownTotal = async (control: ReturnType<typeof buyButton>) =>
  Number((await control.textContent())!.split(': ')[1]!.replaceAll(',', ''));

test('buying ten pepper and selling them back costs and pays what the buttons say', async ({ open }) => {
  const page = await openAt(open, 'market');
  await screenshot(page, 'market-calicut');
  const space = world.goods.find((good) => good.id === 'pepper')!.holdSpace;
  const silver = await figure(page, '#silver');
  const used = await figure(page, '#hold');
  const price = await figure(page, '#good-pepper .price');

  await quantity(page, 'pepper').fill('10');
  const cost = await shownTotal(buyButton(page, 'pepper'));
  await buyButton(page, 'pepper').click();
  expect(await figure(page, '#silver')).toBe(silver - cost);
  expect(await figure(page, '#hold')).toBe(used + 10 * space);
  expect(await figure(page, '#good-pepper .price')).toBeGreaterThan(price);
  await screenshot(page, 'market-after-buying');

  await expect(quantity(page, 'pepper')).toHaveValue('1');
  await quantity(page, 'pepper').fill('10');
  const income = await shownTotal(sellButton(page, 'pepper'));
  await sellButton(page, 'pepper').click();
  await expect(quantity(page, 'pepper')).toHaveValue('1');
  expect(await figure(page, '#silver')).toBe(silver - cost + income);
  expect(income).toBeLessThan(cost);
  await expect(row(page, 'pepper').locator('.aboard')).toHaveText('0');
});

test('a button the game would refuse is disabled, with the game’s reason', async ({ open }) => {
  const page = await openAt(open, 'market');
  await expect(sellButton(page, 'pepper')).toBeDisabled();
  // Nothing aboard stops every Sell alike, so the reason is said once, above the table.
  await expect(page.locator('#why-all-sell')).toHaveText('There is none aboard to sell.');
  await expect(reason(page, 'pepper', 'sell')).toHaveText('');
  await expect(page.locator('#why-all-buy')).toBeHidden();

  const start = newState(world, 1);
  const over = mostBuyable(world, start, 'gold') + 1;
  const refusal = buyRefusal(world, start, 'gold', over)!;
  expect(refusal).toContain('silver');
  await quantity(page, 'gold').fill(String(over));
  await expect(buyButton(page, 'gold')).toBeDisabled();
  await expect(reason(page, 'gold', 'buy')).toHaveText(refusal);

  // Fill the hold with supplies, the largest lots first.
  for (const name of [/^10 days more/, /^5 days more/, /^1 day more/]) {
    while (await button(page, name).isEnabled()) await button(page, name).click();
  }
  await quantity(page, 'rice').fill('5');
  await expect(buyButton(page, 'rice')).toBeDisabled();
  await expect(reason(page, 'rice', 'buy')).toHaveText('There is not room in the hold for that.');
});

for (const good of ['gold', 'pepper']) {
  test(`Most, then Buy, leaves no room or silver for one more ${good}`, async ({ open }) => {
    const page = await openAt(open, 'market');
    await row(page, good).getByRole('button', { name: /^The most to buy/ }).click();
    await buyButton(page, good).click();
    const state = await stateOf(page);
    expect(state.cargo[good]).toBeGreaterThan(0);
    expect(buyRefusal(world, state, good, 1)).toMatch(/silver|room/);
  });
}

test('ten days of supplies raise food and water by ten days, at the cost shown', async ({ open }) => {
  const page = await openAt(open, 'market');
  const days = async (id: string) => Number(/, (\d+) days/.exec((await page.locator(id).textContent())!)![1]);
  const [food, water, silver] = [await days('#food'), await days('#water'), await figure(page, '#silver')];
  const ten = button(page, /^10 days more/);
  const cost = Number(/: ([\d,]+) silver/.exec((await ten.textContent())!)![1]!.replaceAll(',', ''));
  await ten.click();
  expect(await days('#food')).toBe(food + 10);
  expect(await days('#water')).toBe(water + 10);
  expect(await figure(page, '#silver')).toBe(silver - cost);
});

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
  await button(page, 'Set sail').click();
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
  for (const good of ['pearls', 'cinnamon', 'pepper', 'cotton-cloth', 'rice']) {
    await row(page, good).getByRole('button', { name: /^The most to buy/ }).click();
    if (await buyButton(page, good).isEnabled()) await buyButton(page, good).click();
  }
  expect((await stateOf(page)).silver).toBeLessThan(40);
  await button(page, 'Back to port').click();
  await button(page, 'Set sail').click();
  await sailTo(page, 'colombo');
  await expect(page.locator('#lately h3')).toHaveText('Lately');
  await expect(page.locator('#lately li').first()).toContainText(/⚠ Wages (unpaid|went unpaid)/);
  await expect(page.locator('#lately')).toContainText(/Wages went unpaid for \d+ days; \d+ silver is owed\./);
  await screenshot(page, 'port-lately-merged');
  await button(page, 'Market').click();
  await button(page, 'Back to port').click();
  await expect(page.locator('#lately')).toBeVisible();
  // Sailing on puts it by.
  await button(page, 'Set sail').click();
  await button(page, 'Back to port').click();
  await expect(page.locator('#lately')).toBeVisible();
});

test('prices are remembered from the visit before', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'a long voyage: once is enough');
  test.setTimeout(90_000);
  const { page } = await open('screen=chart&debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  const since = page.locator('.since');

  await sailTo(page, 'colombo');
  await button(page, 'Market').click();
  await expect(since).toHaveText(world.goods.map(() => 'First visit'));
  await button(page, 'Back to port').click();
  await button(page, 'Set sail').click();
  await sailTo(page, 'calicut');
  await button(page, 'Market').click();
  await expect(since).toHaveText(world.goods.map(() => /^(▲ \+\d+, dearer|▼ −\d+, cheaper|＝ 0, the same)$/));
});

test('the market’s supply buttons are the data’s list and nothing else', async ({ open, context }) => {
  test.skip(test.info().project.name !== 'chromium', 'the built page is altered on its way to the browser');
  // The data is built into the page, so another list is put into the script as it is served.
  const listed = `supplyDaysOffered:[${world.upkeep.supplyDaysOffered.join(',')}]`;
  let altered = 0;
  await context.route('**/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    altered += body.split(listed).length - 1;
    await route.fulfill({ response, body: body.replaceAll(listed, 'supplyDaysOffered:[2,7]') });
  });
  const page = await openAt(open, 'market');
  expect(altered).toBe(1);
  await expect(page.locator('.supplies .offer button')).toHaveText([/^2 days more: /, /^7 days more: /]);
});

test('with an envoy’s party aboard, days of supplies are bought for it too and the hold names it', async ({ open }) => {
  const state = newState(world, 1);
  Object.assign(state, { food: 0, water: 0, silver: 10_000, nextFavourId: 2 });
  state.favours = [{
    kind: 'envoy', port: 'aden', payment: 400, party: 'aboard', patron: 'calicut', id: 1, acceptedDay: 0,
    firstDay: null, lastDay: 100, deadline: 'thisSeason', change: 'spring-turn', great: false,
  }];
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, state));
  await button(page, 'Load').click();
  await button(page, 'Load Slot 1').click();
  await button(page, 'Market').click();
  await button(page, /^10 days more/).click();
  await expect(page.locator('#food')).toContainText('10 days');
  await expect(page.locator('#water')).toContainText('10 days');
  const line = (await page.locator('#hold').textContent())!;
  const [total, , ...parts] = [...line.matchAll(/\d+/g)].map((found) => Number(found[0]));
  expect(line).toContain(`envoy’s party ${world.patrons.envoyHoldUnits}`);
  expect(parts.reduce((sum, part) => sum + part, 0)).toBe(total);
  await screenshot(page, 'market-with-envoy');
});

test('the market tells the days of the voyage a course is set for, and nothing with none', async ({ open }) => {
  // Calicut to Aden in late February of a year whose spring turn comes early.
  let seed = 1;
  while (turnShifts(world, seed, 1481).spring > -10) seed += 1;
  const state = newState(world, seed);
  state.step = toDayNumber({ year: 1481, month: 2, day: 24 }, world.config.startDate) * world.config.stepsPerDay;
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  const marketWith = async (game: GameState) => {
    await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, game));
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    const ask = button(page, 'Load it');
    await expect(ask.or(page.locator('.port-menu'))).toBeVisible();
    if (await ask.isVisible()) await ask.click();
    await button(page, 'Market').click();
  };
  await marketWith(state);
  await expect(page.locator('.supplies')).toBeVisible();
  await expect(page.locator('#voyage-days')).toHaveCount(0);

  const bound = structuredClone(state);
  expect(dispatch(bound, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } }, world).ok).toBe(true);
  const worst = voyageAtWorst(world, bound, bound.course!);
  const words = marketVoyageWords(world, 'Aden', courseDaysLeft(world, bound)!, worst);
  expect(words).toContain('if the spring turn comes');
  await button(page, 'Back to port').click();
  await button(page, 'Title').click();
  await marketWith(bound);
  await expect(page.locator('#voyage-days')).toHaveText(words);
});
