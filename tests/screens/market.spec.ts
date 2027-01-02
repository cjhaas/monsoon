// The market: the table and the row chosen in it, buying and selling through the counter, each
// refusal, the hold and supplies, a course set, a word given to stay away, and that all fits.

import type { Locator, Page } from '@playwright/test';
import { MAP_WIDTH } from '../../src/chart/view';
import {
  buyRefusal, courseDaysLeft, daysToPutAshore, holdUsed, mostBuyable, putAshoreAmounts, seaRations, sellRefusal, shipType, suppliesRefusal, voyageAtWorst, foodDays, waterDays,
  type GameState,
} from '../../src/sim';
import { marketVoyageWords } from '../../src/ui/sailing-words';
import { newState } from '../rules/helpers';
import { loadSlot } from './career-states';
import { expect, screenshot, test, type Game } from './fixtures';
import { loadGame, ready, underHeading } from './sea-states';
import {
  beforeAnEarlyTurn, boundFor, freshStart, fullestMarket, fullHold, littleSilver, noSilverForSupplies, oneEnvoy,
  stayAway, threeWords, twoAboard, visitedBefore,
} from './market-states';
import { button, captain, fits, sized, world } from './patron-states';
import { holdTextFloor } from './text-floor';
import { openPlanningChart } from './to-chart';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const row = (page: Page, good: string) => page.locator(`#good-${good}`);
const rows = (page: Page) => page.locator('.goods tbody tr');
const counted = (page: Page) => page.locator('#counter input');
const buy = (page: Page) => page.locator('#buy');
const sell = (page: Page) => page.locator('#sell');
const most = (page: Page) => page.locator('#most');
const allAboard = (page: Page) => page.locator('#all-aboard');
const supply = (page: Page, days: number) => button(page, new RegExp(`^${days} days? more: `));
const chosenIs = async (page: Page, good: string) => {
  const name = world.goods.find((entry) => entry.id === good)!.name;
  await expect(page.locator('#chosen')).toHaveText(name);
  await expect(page.locator('.goods tbody tr[aria-selected="true"]')).toHaveAttribute('id', `good-${good}`);
  await expect(counted(page)).toHaveAttribute('aria-label', `Quantity of ${name}`);
};
/** The first whole number in a piece of text. */
const figure = async (page: Page, selector: string) =>
  Number(/\d[\d,]*/.exec((await page.locator(selector).textContent())!)![0].replaceAll(',', ''));
/** The sum a button names after its colon. */
const shownSum = async (control: Locator) =>
  Number(/: ([\d,]+) silver/.exec((await control.textContent())!)![1]!.replaceAll(',', ''));
/** Each part of the hold’s legend with its number, the free room last. */
const legend = async (page: Page) => (await page.locator('.market-hold .bar-legend li').allTextContents())
  .map((entry) => /^(.*?) (\d+)(?:, .*)?$/.exec(entry)!.slice(1, 3) as [string, string])
  .map(([name, value]) => [name, Number(value)] as const);

/** A port with this state loaded, and then its market. */
async function at(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await sized(await open(`screen=port&${QUERY}`));
  await enter(page, state);
  return page;
}

async function enter(page: Page, state: GameState): Promise<void> {
  // From a market already open, by way of the port.
  if (await page.locator('#counter').count() > 0) await button(page, 'Back to port').click();
  await loadSlot(page, state);
  await button(page, 'Market').click();
  await expect(page.locator('#counter')).toBeVisible();
}

async function sound(page: Page, state: string): Promise<void> {
  await fits(page);
  await holdTextFloor(page, state);
}

test('a new game: the place, every good with its room, the first good chosen', async ({ open }) => {
  const page = await at(open, freshStart());
  const state = await stateOf(page);
  await expect(page.getByRole('heading', { name: 'The market at Calicut' })).toBeVisible();
  await expect(page.locator('.market-head [data-emblem="market"]')).toBeVisible();
  await expect(page.locator('#silver')).toHaveText(state.silver.toLocaleString('en-GB'));
  await expect(button(page, 'Back to port')).toBeFocused();
  await expect(rows(page).locator('th')).toHaveText(world.goods.map((good) => good.name));
  // The room each good takes is the data’s, in the table and at the counter.
  await expect(page.locator('.goods .room')).toHaveText(world.goods.map((good) => String(good.holdSpace)));
  for (const good of world.goods) {
    await row(page, good.id).click();
    await chosenIs(page, good.id);
    await expect(page.locator('.counter-facts')).toContainText(`Room each ${good.holdSpace}`);
  }
  await expect(page.locator('.goods .since')).toHaveText(world.goods.map(() => 'First visit'));
  await expect(page.locator('.counter-facts .since')).toHaveText('First visit');
  await expect(page.locator('.counter-facts p').last().locator('span').first()).toBeHidden();
  await expect(page.locator('#broken-warning')).toBeHidden();
  await expect(page.locator('#voyage-days')).toHaveCount(0);
  await expect(page.locator('.side-panel')).toHaveCount(0);
  await row(page, 'pepper').click();
  await sound(page, 'market, nothing aboard');
  await screenshot(page, 'market-calicut');
  await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
});

test('a good not sold here has no buying price, cannot be bought, and can be sold', async ({ open }) => {
  const state = captain();
  state.cargo['pearls'] = 2;
  state.cargoFrom['pearls'] = { colombo: 2 };
  const page = await at(open, state);
  // Calicut sells no pearls and no ivory, and does sell pepper.
  for (const good of ['pearls', 'ivory']) {
    await expect(row(page, good).locator('.price')).toHaveText('not sold here');
    await expect(row(page, good).locator('.paid')).toHaveText(/^[\d,]+$/);
  }
  await expect(row(page, 'pepper').locator('.price')).toHaveText(/^[\d,]+$/);
  await chosenIs(page, 'pearls');
  await expect(page.locator('.counter-prices .tile:visible')).toHaveCount(1);
  // No buying controls, and nothing repeats what the table says.
  for (const gone of [buy(page), page.locator('#why-buy'), most(page)]) await expect(gone).toBeHidden();
  await expect(page.locator('#counter')).not.toContainText('does not sell');
  await expect(counted(page)).toBeVisible();
  await expect(sell(page)).toBeEnabled();
  await sound(page, 'market, a good not sold here');
  await screenshot(page, 'market-not-sold-here');
  await sell(page).click();
  await expect(row(page, 'pearls').locator('.aboard')).toHaveText('1');
  await row(page, 'pepper').click();
  await expect(page.locator('.counter-prices .tile:visible')).toHaveCount(2);
});

test('the good chosen on entry is the first aboard', async ({ open }) => {
  const page = await at(open, twoAboard());
  await chosenIs(page, 'cinnamon');
});

test('a row is chosen by mouse or by the arrows, and keeps the count asked for it', async ({ open }) => {
  const page = await at(open, captain());
  const ids = world.goods.map((good) => good.id);
  await chosenIs(page, ids[0]!);
  // From Back to port the arrows move the choice and leave the focus where it is.
  await page.keyboard.press('ArrowDown');
  await chosenIs(page, ids[1]!);
  await expect(button(page, 'Back to port')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await chosenIs(page, ids[0]!);
  // A click chooses; from a row the focus goes with the arrows.
  await row(page, 'gold').click();
  await chosenIs(page, 'gold');
  await expect(row(page, 'gold')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await chosenIs(page, 'ivory');
  await expect(row(page, 'ivory')).toBeFocused();
  for (let step = 0; step < ids.length; step += 1) await page.keyboard.press('ArrowDown');
  await chosenIs(page, ids.at(-1)!);
  // One stop for Tab: the row chosen, and then the counter. From a row with others below it.
  await row(page, 'pepper').click();
  await page.keyboard.press('Tab');
  // At 1 the minus button is dead, so the counter's first stop is the number.
  await expect(counted(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(row(page, 'pepper')).toBeFocused();
  // In the count box the arrows are the box’s own.
  await counted(page).focus();
  for (const key of ['ArrowDown', 'ArrowUp', 'ArrowUp']) {
    await page.keyboard.press(key);
    await chosenIs(page, 'pepper');
    await expect(counted(page)).toBeFocused();
  }

  await row(page, 'pepper').click();
  await counted(page).fill('7');
  await row(page, 'rice').click();
  await expect(counted(page)).toHaveValue('1');
  await row(page, 'pepper').click();
  await expect(counted(page)).toHaveValue('7');
});

test('buying ten pepper and selling them back costs and pays what the buttons say', async ({ open }) => {
  const page = await at(open, freshStart());
  await chosenIs(page, 'pepper');
  const space = world.goods.find((good) => good.id === 'pepper')!.holdSpace;
  const silver = await figure(page, '#silver');
  const used = await figure(page, '#hold');
  const price = await figure(page, '#good-pepper .price');
  await expect(sell(page)).toHaveText('Sell 1');

  await counted(page).fill('10');
  const cost = await shownSum(buy(page));
  await expect(buy(page)).toHaveText(`Buy 10: ${cost.toLocaleString('en-GB')} silver`);
  await buy(page).click();
  expect(await figure(page, '#silver')).toBe(silver - cost);
  expect(await figure(page, '#hold')).toBe(used + 10 * space);
  expect(await figure(page, '#good-pepper .price')).toBeGreaterThan(price);
  await expect(row(page, 'pepper').locator('.aboard')).toHaveText('10');
  await screenshot(page, 'market-after-buying');

  await expect(counted(page)).toHaveValue('1');
  await counted(page).fill('10');
  const income = await shownSum(sell(page));
  await sell(page).click();
  await expect(counted(page)).toHaveValue('1');
  expect(await figure(page, '#silver')).toBe(silver - cost + income);
  expect(income).toBeLessThan(cost);
  await expect(row(page, 'pepper').locator('.aboard')).toHaveText('0');
});

test('the count is changed by the buttons, and typed; nothing is below one', async ({ open }) => {
  const page = await at(open, twoAboard());
  const state = await stateOf(page);
  await button(page, 'One more Cinnamon').click();
  await button(page, 'One more Cinnamon').click();
  await expect(counted(page)).toHaveValue('3');
  await button(page, 'One less Cinnamon').click();
  await expect(counted(page)).toHaveValue('2');
  await expect(allAboard(page)).toHaveText('All aboard');
  await expect(most(page)).toHaveText(`Most I can buy: ${mostBuyable(world, state, 'cinnamon')}`);
  await most(page).click();
  await expect(counted(page)).toHaveValue(String(mostBuyable(world, state, 'cinnamon')));
  await allAboard(page).click();
  await expect(counted(page)).toHaveValue('2');
  await counted(page).fill('nothing');
  await counted(page).blur();
  await expect(counted(page)).toHaveValue('1');
  await counted(page).fill('0');
  await counted(page).blur();
  await expect(counted(page)).toHaveValue('1');
});

for (const good of ['cinnamon', 'pepper']) {
  test(`Most, then Buy, leaves no room or silver for one more ${good}`, async ({ open }) => {
    const page = await at(open, freshStart());
    await row(page, good).click();
    await most(page).click();
    await buy(page).click();
    const state = await stateOf(page);
    expect(state.cargo[good]).toBeGreaterThan(0);
    expect(buyRefusal(world, state, good, 1)).toMatch(/silver|room/);
  });
}

test('each reason buying or selling is refused stands at the counter', async ({ open }) => {
  const page = await at(open, freshStart());
  const refused = async (control: Locator, id: string, words: string) => {
    await expect(control).toBeDisabled();
    await expect(page.locator(`#${id}`)).toHaveText(words);
    await expect(control).toHaveAttribute('aria-describedby', id);
    const [above, reason] = [(await control.boundingBox())!, (await page.locator(`#${id}`).boundingBox())!];
    const gap = reason.y - (above.y + above.height);
    expect(gap, `${id} under its button`).toBeGreaterThanOrEqual(0);
    expect(gap, `${id} under its button`).toBeLessThan(12);
  };
  await expect(buy(page)).toBeEnabled();
  await expect(page.locator('#why-buy')).toHaveText('');

  await enter(page, fullHold());
  await refused(buy(page), 'why-buy', 'There is not room in the hold for that.');
  await sound(page, 'market, no room');

  // More than is aboard can be chosen only where more can be bought.
  for (const [aboard, words] of [[1, 'There is only 1 aboard to sell.'], [3, 'There are only 3 aboard to sell.']] as const) {
    const state = captain();
    state.cargo['pepper'] = aboard;
    state.cargoFrom['pepper'] = { colombo: aboard };
    await enter(page, state);
    await counted(page).fill('5');
    expect(sellRefusal(world, state, 'pepper', 5)).toBe(words);
    await refused(sell(page), 'why-sell', words);
    await expect(sell(page)).toHaveText('Sell 5');
  }
  await enter(page, littleSilver());
  await chosenIs(page, 'rice');
  // Nothing of this can be bought with so little: the count goes as far as what is aboard.
  await row(page, 'cinnamon').click();
  await refused(buy(page), 'why-buy', buyRefusal(world, littleSilver(), 'cinnamon', 1)!);
  await expect(page.locator('#why-buy')).toContainText('silver');
  await sound(page, 'market, not enough silver');
});

test('with none aboard there is one line and no selling controls; Most goes where nothing can be bought', async ({ open }) => {
  const page = await at(open, freshStart());
  const none = page.locator('#none-aboard');
  await expect(none).toHaveText('None aboard to sell.');
  await expect(sell(page)).toBeHidden();
  await expect(allAboard(page)).toBeHidden();
  await expect(page.locator('.counter-facts p').first()).toBeHidden();
  await expect(most(page)).toBeVisible();
  // Said once in the whole counter.
  expect((await page.locator('#counter').innerText()).match(/aboard/gi)).toHaveLength(1);
  await buy(page).click();
  await expect(none).toBeHidden();
  await expect(sell(page)).toBeVisible();
  await expect(allAboard(page)).toHaveText('All aboard');
  await expect(page.locator('.counter-facts p').first()).toHaveText('Aboard 1');

  await enter(page, fullHold());
  await expect(most(page)).toBeHidden();
  await expect(allAboard(page)).toBeVisible();
  await expect(page.locator('#why-buy')).toHaveText('There is not room in the hold for that.');
});

test('food and water are one figure in days, the lesser of the two', async ({ open }) => {
  const state = captain();
  const aDay = seaRations(world, state);
  Object.assign(state, { food: 12 * aDay.food, water: 3 * aDay.water });
  const page = await at(open, state);
  await expect(page.locator('#food')).toHaveText('3 days');
  await expect(page.locator('.supplies-aboard p:not(.why-line)')).toHaveText(['Food and water', '3 days']);
});

test('the ledger’s table is not dressed as the market’s', async ({ open }) => {
  const page = await at(open, visitedBefore());
  await expect(page.locator('.goods thead th').first()).toHaveCSS('font-weight', '600');
  await button(page, 'Back to port').click();
  await button(page, 'Ledger').click();
  const heading = page.locator('.ledger thead th').first();
  await expect(heading).toHaveCSS('font-size', '22px');
  await expect(heading).toHaveCSS('text-transform', 'none');
  await expect(page.locator('.ledger tbody tr').first()).toHaveCSS('cursor', 'auto');
  await expect(page.locator('.ledger tbody td').first()).toHaveCSS('font-variant-numeric', 'tabular-nums');
  await expect(page.locator('.goods')).toHaveCount(0);
});

test('prices since the visit before are told by arrow and size, and named in words', async ({ open }) => {
  const page = await at(open, visitedBefore());
  await expect(row(page, 'pepper').locator('.since')).toHaveText('▲ 12');
  await expect(row(page, 'pepper').getByRole('img', { name: 'up 12 since your last visit' })).toHaveText('▲ 12');
  await expect(row(page, 'pepper').locator('.since')).toHaveCSS('color', 'rgb(163, 40, 26)');
  // Calicut sells neither gold nor ivory: the colors are for what they fetch.
  await expect(row(page, 'gold').locator('.since')).toHaveText('▼ 30');
  await expect(row(page, 'gold').locator('.since')).toHaveCSS('color', 'rgb(163, 40, 26)');
  await expect(row(page, 'ivory').locator('.since')).toHaveText('▲ 7');
  await expect(row(page, 'ivory').locator('.since')).toHaveCSS('color', 'rgb(31, 107, 74)');
  await expect(row(page, 'rice').locator('.since')).toHaveText('same');
  await expect(page.locator('.counter-facts .since')).toHaveText('▲ 12');
  await expect(page.locator('.counter-facts .since')).toHaveAttribute('aria-label', 'up 12 since your last visit');
  await expect(page.locator('.counter-facts p').last().locator('span').first()).toBeVisible();
  // The last of them on one line.
  expect((await page.locator('.counter-facts p').last().boundingBox())!.height).toBeLessThan(40);
  await sound(page, 'market, visited before');
});

test('the hold is shown part by part, with food and water as one', async ({ open }) => {
  const page = await at(open, twoAboard());
  const state = await stateOf(page);
  const space = shipType(world, state.ship).holdSpace;
  await expect(page.locator('#hold')).toHaveText(`${holdUsed(world, state)} of ${space}`);
  let parts = await legend(page);
  expect(parts.map(([name]) => name)).toEqual(['Cargo', 'Food and water', 'Free']);
  expect(parts.reduce((sum, [, value]) => sum + value, 0)).toBe(space);
  await expect(page.locator('.market-hold .bar-part')).toHaveCount(2);

  await enter(page, oneEnvoy());
  parts = await legend(page);
  expect(parts.map(([name]) => name)).toEqual(['Cargo', 'Food and water', 'Envoy’s party', 'Free']);
  expect(parts[2]![1]).toBe(world.patrons.envoyHoldUnits);
  expect(parts.reduce((sum, [, value]) => sum + value, 0)).toBe(space);
  await expect(page.locator('.market-hold [data-part="Envoy’s party"]')).toHaveCount(1);
  await sound(page, 'market, envoy aboard');
});

test('ten days of supplies raise food and water by ten days, at the cost shown', async ({ open }) => {
  const page = await at(open, freshStart());
  const [days, silver] = [await figure(page, '#food'), await figure(page, '#silver')];
  const ten = supply(page, 10);
  const cost = await shownSum(ten);
  await ten.focus();
  await page.keyboard.press('Enter');
  expect(await figure(page, '#food')).toBe(days + 10);
  const after = await stateOf(page);
  expect([foodDays(world, after), waterDays(world, after)]).toEqual([days + 10, days + 10]);
  expect(await figure(page, '#silver')).toBe(silver - cost);
  await expect(ten).toBeFocused();
});

test('a reason that stops every length of supplies is written once, for the row', async ({ open }) => {
  const page = await at(open, noSilverForSupplies());
  const none = 'There is not enough silver for these supplies.';
  for (const days of world.upkeep.supplyDaysOffered) {
    await expect(supply(page, days)).toBeDisabled();
    await expect(page.locator(`#why-supplies-${days}`)).toHaveText('');
    await expect(supply(page, days)).toHaveAttribute('aria-describedby', 'why-supplies-shared');
  }
  await expect(page.locator('#why-supplies-shared')).toHaveText(none);
  expect((await page.locator('.supplies').innerText()).match(/not enough silver/g)).toHaveLength(1);
  await sound(page, 'market, no silver for supplies');

  // Fill the hold with supplies, the largest lots first, until the last press refuses itself.
  await enter(page, captain());
  for (const days of [...world.upkeep.supplyDaysOffered].reverse()) {
    while (await supply(page, days).isEnabled()) {
      await supply(page, days).focus();
      await page.keyboard.press('Enter');
    }
    // Refused, it gives the focus to the way out.
    await expect(button(page, 'Back to port')).toBeFocused();
  }
  const state = await stateOf(page);
  expect(suppliesRefusal(world, state, state.ship.crew, state.ship.crew)).toContain('room');
  await expect(page.locator('#why-supplies-shared')).toHaveText('There is not room in the hold for these supplies.');
  expect((await page.locator('.supplies').innerText()).match(/not room in the hold/g)).toHaveLength(1);
  await sound(page, 'market, no room for supplies');
});

test('the focus stays on the button used, or goes to the way out', async ({ open }) => {
  const page = await at(open, captain('colombo'));
  await row(page, 'rice').click();
  await buy(page).focus();
  await page.keyboard.press('Enter');
  await expect(buy(page)).toBeFocused();
  await allAboard(page).click();
  await sell(page).focus();
  await page.keyboard.press('Enter');
  await expect(sell(page)).toBeDisabled();
  await expect(button(page, 'Back to port')).toBeFocused();
});

test('an arrow that leaves the focused button refused moves the focus to the row chosen', async ({ open }) => {
  const page = await at(open, twoAboard());
  await sell(page).focus();
  await page.keyboard.press('ArrowUp');
  await chosenIs(page, 'pepper');
  await expect(sell(page)).toBeDisabled();
  await expect(row(page, 'pepper')).toBeFocused();
  // A button still allowed keeps it.
  await buy(page).focus();
  await page.keyboard.press('ArrowDown');
  await chosenIs(page, 'cinnamon');
  await expect(buy(page)).toBeFocused();
});

test('prices are remembered from the visit before', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'a long voyage: once is enough');
  test.setTimeout(90_000);
  const page = await sized(await open(`screen=chart&${QUERY}`));
  const since = page.locator('.goods .since');
  const sailTo = async (id: string) => {
    const port = world.ports.find((entry) => entry.id === id)!;
    await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
    const spot = await page.evaluate((position) => window.monsoonChart!.project(position), port);
    const box = (await page.locator('.chart-map').boundingBox())!;
    const scale = box.width / MAP_WIDTH;
    await page.mouse.click(box.x + spot.x * scale, box.y + spot.y * scale);
    await button(page, '8×').click();
    await button(page, 'Sail this course').click();
    await expect(page.getByRole('heading', { name: port.name })).toBeVisible({ timeout: 60_000 });
  };

  await sailTo('colombo');
  await button(page, 'Market').click();
  await expect(since).toHaveText(world.goods.map(() => 'First visit'));
  await button(page, 'Back to port').click();
  await openPlanningChart(page);
  await sailTo('calicut');
  await button(page, 'Market').click();
  // Sold here or not, the mark reads the same way.
  await expect(since).toHaveText(world.goods.map(() => /^(▲ \d+|▼ \d+|same)$/));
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
  const page = await sized(await open(`screen=market&${QUERY}`));
  expect(altered).toBe(1);
  // Bought, and then put ashore, by the same lengths.
  await expect(page.locator('.supplies .offer button'))
    .toHaveText([/^2 days more: /, /^7 days more: /, /^2 days/, /^7 days/, /^All: /]);
});

test('with an envoy’s party aboard, days of supplies are bought for it too', async ({ open }) => {
  const state = oneEnvoy();
  Object.assign(state, { food: 0, water: 0, silver: 10_000 });
  const page = await at(open, state);
  await supply(page, 10).click();
  await expect(page.locator('#food')).toHaveText('10 days');
  await screenshot(page, 'market-with-envoy');
});

test('the market tells the days of the voyage a course is set for, and nothing with none', async ({ open }) => {
  const state = beforeAnEarlyTurn();
  const page = await at(open, state);
  await expect(page.locator('.supplies')).toBeVisible();
  await expect(page.locator('#voyage-days')).toHaveCount(0);

  const bound = boundFor(structuredClone(state), 'aden');
  const words = marketVoyageWords(world, 'Aden', courseDaysLeft(world, bound)!, voyageAtWorst(world, bound, bound.course!));
  expect(words).toContain('if the spring turn comes');
  await button(page, 'Back to port').click();
  await enter(page, bound);
  await expect(page.locator('#voyage-days')).toHaveText(words);
  await sound(page, 'market, course set');
});

// --- A word given to stay away ---

type Press = (control: Locator) => Promise<void>;

const HOW: Record<'mouse' | 'keys', (page: Page) => Press> = {
  mouse: () => (control) => control.click(),
  keys: (page) => async (control) => {
    await control.focus();
    await page.keyboard.press('Enter');
  },
};

/** Chooses rice, by a click or by the arrows. */
async function chooseRice(page: Page, how: 'mouse' | 'keys'): Promise<void> {
  if (how === 'mouse') await row(page, 'rice').click();
  else for (let step = 0; step < world.goods.length; step += 1) await page.keyboard.press('ArrowDown');
  await chosenIs(page, 'rice');
}

for (const how of ['mouse', 'keys'] as const) {
  test(`answers the help before the market’s question on Escape, by ${how}`, async ({ open }) => {
    const page = await at(open, stayAway());
    const press = HOW[how](page);
    await chooseRice(page, how);
    await press(buy(page));
    await page.keyboard.press('F1');
    const help = page.getByRole('dialog');
    await expect(help).toBeVisible();
    // The arrows choose nothing behind the help.
    await page.keyboard.press('ArrowUp');
    await chosenIs(page, 'rice');
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await expect(page.locator('#break-question')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#break-question')).toHaveCount(0);
    await expect(page.locator('#silver')).toBeVisible();
    expect((await stateOf(page)).cargo['rice']).toBe(0);
  });

  test(`breaks a stay-away only after the market has asked, by ${how}`, async ({ open }) => {
    const page = await at(open, stayAway());
    const press = HOW[how](page);
    const warning = page.locator('#broken-warning');
    await expect(warning).toHaveText('⚠ Buying or selling goods here breaks your word to the Shahbandar of Calicut. Supplies, crew and repairs do not.');
    await chooseRice(page, how);
    await press(buy(page));
    await expect(page.locator('#counter #break-question')).toHaveText(
      'Buy 1 unit of rice here? It breaks your word to the Shahbandar of Calicut: the favor fails and your standing falls by 3.');
    await expect(button(page, 'Cancel')).toBeFocused();
    await expect(buy(page)).toBeHidden();
    await expect(warning).toBeVisible();
    await sound(page, 'market, the question');
    await press(button(page, 'Cancel'));
    await expect(buy(page)).toBeFocused();
    expect((await stateOf(page)).cargo['rice']).toBe(0);
    // Escape answers the question and no more.
    await press(buy(page));
    await page.keyboard.press('Escape');
    await expect(page.locator('#break-question')).toHaveCount(0);
    await expect(buy(page)).toBeFocused();
    expect((await stateOf(page)).cargo['rice']).toBe(0);
    await press(buy(page));
    await press(button(page, 'Buy anyway'));
    expect((await stateOf(page)).cargo['rice']).toBe(1);
    await expect(page.locator('#message')).toContainText('the favor has failed (standing −3)');
    await expect(page.locator('#message')).toHaveAttribute('role', 'status');
    await expect(warning).toBeHidden();
    await expect(buy(page)).toBeFocused();
    await sound(page, 'market, after breaking');
    // Asked once: the next goes through.
    await press(buy(page));
    expect((await stateOf(page)).cargo['rice']).toBe(2);
  });
}

test('a sale is asked about too, and a change of count or row puts the question away', async ({ open }) => {
  const state = stayAway();
  state.cargo['rice'] = 2;
  state.cargoFrom['rice'] = { colombo: 2 };
  const page = await at(open, state);
  await chosenIs(page, 'rice');
  await sell(page).click();
  await expect(page.locator('#break-question')).toContainText('Sell 1 unit of rice here?');
  await button(page, 'One more Rice').click();
  await expect(page.locator('#break-question')).toHaveCount(0);
  await expect(sell(page)).toBeVisible();
  await sell(page).click();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#break-question')).toHaveCount(0);
  await chosenIs(page, 'frankincense');
  await expect(row(page, 'frankincense')).toBeFocused();
  expect((await stateOf(page)).cargo['rice']).toBe(2);
  await page.keyboard.press('ArrowDown');
  await sell(page).click();
  await button(page, 'Sell anyway').click();
  expect((await stateOf(page)).cargo['rice']).toBe(0);
  // Sell is refused with none aboard: the focus goes to the way out.
  await expect(button(page, 'Back to port')).toBeFocused();
});

test('typing a count, Most, All aboard and a click on a row each put the question away', async ({ open }) => {
  const state = stayAway();
  state.cargo['rice'] = 2;
  state.cargoFrom['rice'] = { colombo: 2 };
  const page = await at(open, state);
  const question = page.locator('#break-question');
  const ways: [string, () => Promise<void>][] = [
    ['typing', () => counted(page).fill('2')],
    ['Most', () => most(page).click()],
    ['All aboard', () => allAboard(page).click()],
    ['a row', () => row(page, 'cinnamon').click()],
  ];
  for (const [way, act] of ways) {
    // One, which may be sold, whatever the last way left in the box.
    await counted(page).fill('1');
    await sell(page).click();
    await expect(question, way).toBeVisible();
    await act();
    await expect(question, way).toHaveCount(0);
    await expect(buy(page), way).toBeVisible();
  }
  expect((await stateOf(page)).cargo['rice']).toBe(2);
});

/** Whether two rectangles have any ground in common. */
type Box = { x: number; y: number; width: number; height: number };
const meet = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const way of ['buy', 'sell'] as const) {
  test(`a double click on ${way === 'buy' ? 'Buy' : 'Sell'} confirms nothing`, async ({ open }) => {
    const state = stayAway();
    state.cargo['rice'] = 2;
    state.cargoFrom['rice'] = { colombo: 2 };
    const page = await at(open, state);
    await chosenIs(page, 'rice');
    const start = await stateOf(page);
    const pressed = way === 'buy' ? buy(page) : sell(page);
    const earlier = [(await buy(page).boundingBox())!, (await sell(page).boundingBox())!];
    const box = (await pressed.boundingBox())!;
    const anyway = button(page, way === 'buy' ? 'Buy anyway' : 'Sell anyway');
    for (const x of [box.x + 4, box.x + box.width / 2, box.x + box.width - 4]) {
      for (const y of [box.y + 4, box.y + box.height - 4]) {
        await page.mouse.dblclick(x, y);
        await expect(page.locator('#break-question')).toBeVisible();
        const answer = (await anyway.boundingBox())!;
        expect(earlier.map((each) => meet(answer, each))).toEqual([false, false]);
        const now = await stateOf(page);
        expect([now.silver, now.cargo, now.favours]).toEqual([start.silver, start.cargo, start.favours]);
        await page.keyboard.press('Escape');
        await expect(page.locator('#break-question')).toHaveCount(0);
      }
    }
  });
}

test('the fullest market fits, with the question open', async ({ open }) => {
  const page = await at(open, fullestMarket());
  const state = await stateOf(page);
  await expect(page.locator('#voyage-days')).toContainText('if the spring turn comes');
  await expect(page.locator('#broken-warning')).toContainText('and');
  await chosenIs(page, 'cinnamon');
  await expect(page.locator('#why-buy')).toHaveText('There is not room in the hold for that.');
  expect(await legend(page)).toContainEqual(['Envoy’s party', world.patrons.envoyHoldUnits]);
  await expect(page.locator('#why-supplies-shared')).not.toHaveText('');
  await sound(page, 'the fullest market');
  const earlier = [(await buy(page).boundingBox())!, (await sell(page).boundingBox())!];
  await sell(page).click();
  await expect(page.locator('#break-question')).toBeVisible();
  await sound(page, 'the fullest market, the question open');
  const answer = (await button(page, 'Sell anyway').boundingBox())!;
  expect(earlier.map((each) => meet(answer, each))).toEqual([false, false]);
  expect(await stateOf(page)).toEqual(state);
  await button(page, 'Sell anyway').click();
  await expect(page.locator('#message p')).not.toHaveCount(0);
  await sound(page, 'the fullest market, after selling');
});

test('three words broken at once: the question and the news fit', async ({ open }) => {
  const state = threeWords();
  state.cargo['rice'] = 1;
  state.cargoFrom['rice'] = { colombo: 1 };
  const page = await at(open, state);
  await row(page, 'rice').click();
  const earlier = [(await buy(page).boundingBox())!, (await sell(page).boundingBox())!];
  await buy(page).click();
  await sound(page, 'three words, the question');
  const answer = (await button(page, 'Buy anyway').boundingBox())!;
  expect(earlier.map((each) => meet(answer, each))).toEqual([false, false]);
  await button(page, 'Buy anyway').click();
  expect((await stateOf(page)).favours).toEqual([]);
  await expect(page.locator('#message p')).not.toHaveCount(0);
  await sound(page, 'three words broken');
});


const ashore = (page: Page, days: number) => button(page, new RegExp(`^Put ashore ${days} days?(: |$)`));

const allAshore = (page: Page) => page.locator('#put-ashore-all');
/** What stands on a button of the data's length: the room it frees if any, or that there is not so much. */
const ashoreSays = (days: number, room: number | null) =>
  `${days} ${days === 1 ? 'day' : 'days'}${room === null || room === 0 ? '' : `: frees ${room}`}`;

test('food and water are put ashore for nothing, and the hold is the freer', async ({ open }) => {
  const page = await at(open, freshStart());
  const before = await stateOf(page);
  const aDay = seaRations(world, before);
  const offered = world.upkeep.supplyDaysOffered;
  for (const days of offered) {
    const { room } = putAshoreAmounts(world, before, days);
    await expect(ashore(page, days)).toHaveText(ashoreSays(days, room));
    await expect(ashore(page, days)).toHaveAccessibleName(`Put ashore ${ashoreSays(days, room)}`);
    await expect(ashore(page, days)).toHaveAttribute('aria-describedby', 'ashore-label');
  }
  // The buttons are a group under a label of their own, which stands on their line.
  const group = page.getByRole('group', { name: 'Put ashore, no silver back' });
  await expect(group.locator('button')).toHaveCount(offered.length + 1);
  const label = (await page.locator('#ashore-label').boundingBox())!;
  const first = (await ashore(page, offered[0]!).boundingBox())!;
  expect(label.x + label.width).toBeLessThanOrEqual(first.x);
  expect(Math.abs(label.y + label.height / 2 - (first.y + first.height / 2))).toBeLessThan(4);
  // Each button's words on one line.
  expect(await group.locator('button').evaluateAll((all) => Math.max(...all.map((each) => {
    const words = document.createRange();
    words.selectNodeContents(each);
    return new Set([...words.getClientRects()].map((found) => Math.round(found.top))).size;
  })))).toBe(1);
  await sound(page, 'market, food and water to put ashore');

  const most = offered.at(-1)!;
  const freed = putAshoreAmounts(world, before, most).room;
  await ashore(page, most).click();
  await expect(ashore(page, most)).toBeFocused();
  // With twenty days aboard a day frees no room, and the button says nothing of it.
  expect(putAshoreAmounts(world, await stateOf(page), 1).room).toBe(0);
  await expect(ashore(page, 1)).toHaveText('1 day');
  const after = await stateOf(page);
  expect([after.food, after.water, after.silver]).toEqual([before.food - most * aDay.food, before.water - most * aDay.water, before.silver]);
  await expect(page.locator('#food')).toHaveText(`${foodDays(world, after)} days`);
  const space = shipType(world, after.ship).holdSpace;
  const used = holdUsed(world, before) - freed;
  expect(holdUsed(world, after)).toBe(used);
  await expect(page.locator('#hold')).toHaveText(`${used} of ${space}`);
  expect(await legend(page)).toEqual([['Cargo', 0], ['Food and water', used], ['Free', space - used]]);
  await screenshot(page, 'market-food-put-ashore');

  // Down to nothing: the buttons go, and one line says why.
  const live = async (days: number) => (await ashore(page, days).isVisible()) && ashore(page, days).isEnabled();
  while (await live(most)) await ashore(page, most).click();
  while (await live(offered[0]!)) await ashore(page, offered[0]!).click();
  const empty = await stateOf(page);
  expect([empty.food, empty.water, empty.silver]).toEqual([0, 0, before.silver]);
  for (const days of offered) await expect(ashore(page, days)).toBeHidden();
  await expect(page.locator('#why-ashore')).toHaveText('Nothing aboard to put ashore.');
  await expect(allAshore(page)).toBeHidden();
  await expect(button(page, 'Back to port')).toBeFocused();
  await sound(page, 'market, nothing to put ashore');
});

test('all the food and water is put ashore at a press, and the button is gone with it', async ({ open }) => {
  const page = await at(open, freshStart());
  const before = await stateOf(page);
  const { room } = putAshoreAmounts(world, before, daysToPutAshore(world, before));
  await expect(allAshore(page)).toHaveText(`All: frees ${room}`);
  await expect(allAshore(page)).toHaveAccessibleName(`Put ashore All: frees ${room}`);
  await expect(page.locator('.supplies-ashore button').last()).toHaveAttribute('id', 'put-ashore-all');
  await sound(page, 'market, all to put ashore');
  await screenshot(page, 'market-put-ashore-all');
  await allAshore(page).focus();
  await page.keyboard.press('Enter');
  const after = await stateOf(page);
  expect([after.food, after.water, after.silver, holdUsed(world, after)]).toEqual([0, 0, before.silver, holdUsed(world, before) - room]);
  await expect(allAshore(page)).toBeHidden();
  await expect(supply(page, world.upkeep.supplyDaysOffered[0]!)).toBeFocused();
});

/** With so many days of food and water for those aboard. */
function stocked(days: number, silver = 5000): GameState {
  const state = captain('calicut', silver);
  state.food = state.water = days * state.ship.crew;
  return state;
}

for (const key of ['Enter', 'Space']) {
  test(`a button to put ashore pressed by ${key} that goes dead gives the focus to the nearest live one`, async ({ open }) => {
    const [one, five, ten] = world.upkeep.supplyDaysOffered as [number, number, number];
    const page = await at(open, stocked(25));
    const press = async (days: number) => {
      await ashore(page, days).focus();
      await page.keyboard.press(key);
    };
    // Still live, it keeps the focus.
    await press(ten);
    await expect(ashore(page, ten)).toBeFocused();
    // Five days left: ten goes dead, and five and all are as near, so the shorter.
    await press(ten);
    await expect(ashore(page, ten)).toBeDisabled();
    await expect(ashore(page, ten)).toHaveText(`${ten} days`);
    await expect(page.locator('#why-ashore')).toHaveText('Not that much aboard.');
    await expect(ashore(page, ten)).toHaveAttribute('aria-describedby', 'ashore-label why-ashore');
    await expect(ashore(page, five)).toBeFocused();
    // Nothing left: every one of them is dead or gone, so the first to buy with.
    await press(five);
    await expect(supply(page, one)).toBeFocused();

    // Three days left of eight: the nearest live is the shorter one.
    await enter(page, stocked(8));
    await press(five);
    await expect(ashore(page, one)).toBeFocused();
  });
}

test('with nothing to put ashore and nothing to buy with, the focus goes to the good chosen', async ({ open }) => {
  const page = await at(open, stocked(3, 0));
  await allAshore(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.goods tbody tr[aria-selected="true"]')).toBeFocused();
});

test('food and water that come to no whole day are given as under 1 day, in port and at sea', async ({ open }) => {
  const state = captain();
  Object.assign(state, { food: 5, water: 5 });
  const page = await at(open, state);
  await expect(page.locator('#food')).toHaveText('under 1 day');
  await button(page, 'Back to port').click();
  await expect(page.locator('#food')).toHaveText('under 1 day');
  const atSea = underHeading(68, 11, 250);
  Object.assign(atSea, { food: 5, water: 5 });
  await loadGame(page, atSea);
  await ready(page);
  await expect(page.locator('#food')).toHaveText('\u26a0 under 1 day');
  await button(page, 'Chart').click();
  await ready(page);
  await expect(page.locator('#food')).toHaveText('under 1 day');
});

test('the words of every button to put ashore stand inside it, at the fullest market', async ({ open }) => {
  const page = await at(open, fullestMarket());
  await expect(page.locator('#why-ashore')).toHaveText('Not that much aboard.');
  const tight = await page.locator('.supplies-ashore button:visible').evaluateAll((all) => all.map((each) => {
    const words = document.createRange();
    words.selectNodeContents(each);
    const box = each.getBoundingClientRect();
    const found = words.getBoundingClientRect();
    return { text: each.textContent, room: Math.min(found.left - box.left, box.right - found.right) };
  }).filter((each) => each.room < 4));
  expect(tight, 'buttons whose words touch their edges').toEqual([]);
});
