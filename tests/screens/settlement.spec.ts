// The settlements on both maps, and the port screen and market as a settlement has them.

import type { Page } from '@playwright/test';
import { FRAME, grow, SHIP } from '../../src/chart/style';
import type { Box, Drawn } from '../../src/chart/scene';
import { MAP_HEIGHT, MAP_WIDTH } from '../../src/chart/view';
import { toDayNumber, type GameState } from '../../src/sim';
import { contrast } from '../../src/ui/contrast';
import { newState, testWorld } from '../rules/helpers';
import { expect, screenshot, test, type Game } from './fixtures';
import { fits } from './patron-states';
import { loadGame, ready } from './sea-states';
import { aboutToSight, allSighted, beforeTheClosing, cleanedOut, closedIn, fullAt, lastOne, lyingAt, offBarawa, offEvery } from './settlement-states';
import { holdTextFloor } from './text-floor';
import { chartFromSea } from './to-chart';

const world = testWorld();
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const stateOf = (page: Page): Promise<GameState> => page.evaluate(() => window.monsoonGame!.state()!);
const meet = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const drawnOn = (page: Page): Promise<Drawn> => page.evaluate(() => window.monsoonChart!.drawn()!);
/** The planning chart, out to the whole ocean. */
async function wholeChart(page: Page): Promise<Drawn> {
  await ready(page);
  await chartFromSea(page);
  await page.keyboard.press('0');
  await ready(page);
  return drawnOn(page);
}
/** The boxes of a settlement's huts and of its name, if it has one. */
const marks = (each: Drawn['settlements'][number]) => (each.label === null ? [each.huts] : [each.huts, each.label]);
/** Presses a point of the planning chart, given in its own pixels. */
async function press(page: Page, { x, y, width, height }: Box): Promise<void> {
  const map = (await page.locator('.chart-map').boundingBox())!;
  const scale = map.width / MAP_WIDTH;
  await page.mouse.click(map.x + (x + width / 2) * scale, map.y + (y + height / 2) * scale);
}
const onMap = async (page: Page) => (await page.evaluate(() => window.monsoonChart!.drawn()!)).settlements.map((each) => each.id);
const hamlet = (page: Page, id: string) => page.locator(`button.sea-city[data-settlement="${id}"]`);

async function loaded(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await loadGame(page, state);
  return page;
}

test('one never sighted is neither drawn nor named, on either map', async ({ open }) => {
  const state = newState(world, 1);
  const page = await loaded(open, state);
  await button(page, 'Set sail').click();
  await ready(page);
  expect(await onMap(page)).toEqual([]);
  await expect(page.locator('button.sea-settlement:visible')).toHaveCount(0);
  await chartFromSea(page);
  await ready(page);
  expect(await onMap(page)).toEqual([]);
});

test('the first sight of one is written on the map, and it is marked from then on', async ({ open }) => {
  const page = await loaded(open, aboutToSight());
  await ready(page);
  await expect(hamlet(page, 'barawa')).toBeHidden();
  await page.keyboard.press(' ');
  const news = page.locator('#place-news');
  await expect(news).toHaveText('A settlement');
  // Its name is said once, by the huts.
  await expect(hamlet(page, 'barawa').locator('.sea-city-name')).toHaveText('Barawa');
  await expect(page.locator('.sea-screen')).not.toContainText('A settlement: Barawa');
  await expect(page.locator('#notice')).toBeHidden();
  await page.keyboard.press(' ');
  await ready(page);
  expect(await onMap(page)).toContain('barawa');
  await expect(hamlet(page, 'barawa')).toBeVisible();
  // It stands beside the huts, clear of them and of the name by them.
  const { huts } = (await page.evaluate(() => window.monsoonChart!.drawn()!)).settlements.find((each) => each.id === 'barawa')!;
  const gap = await news.evaluate((made, box) => {
    const el = made as HTMLElement;
    return Math.hypot(
      Math.max(box.x - el.offsetLeft - el.offsetWidth, el.offsetLeft - box.x - box.width, 0),
      Math.max(box.y - el.offsetTop - el.offsetHeight, el.offsetTop - box.y - box.height, 0));
  }, huts);
  expect(gap).toBeLessThan(40);
  const a = (await news.boundingBox())!;
  const b = (await hamlet(page, 'barawa').boundingBox())!;
  expect(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y).toBe(false);
  await screenshot(page, 'settlement-sighted');
});

test('pointed at, it offers a course, and arriving opens its screen', async ({ open }) => {
  const page = await loaded(open, offBarawa());
  await ready(page);
  const made = hamlet(page, 'barawa');
  await made.hover();
  await expect(made.locator('.sea-make')).toHaveText('Make for Barawa');
  await made.click();
  await expect(page.locator('#proposal-destination')).toHaveText('To Barawa');
  await button(page, '8×').click();
  await button(page, 'Sail this course').click();
  await expect(page.getByRole('heading', { name: 'Barawa', level: 2 })).toBeVisible({ timeout: 30_000 });
  expect((await stateOf(page)).place).toEqual({ kind: 'settlement', settlement: 'barawa' });
  // The call is saved of itself.
  await expect.poll(() => page.evaluate(async () => (await window.monsoon!.saves.list()).includes('autosave'))).toBe(true);
  const [saved] = await page.evaluate(() => window.monsoon!.saves.read('autosave'));
  expect(saved!.text).toContain('"kind":"settlement","settlement":"barawa"');
});

test('its huts on the planning chart propose a course there', async ({ open }) => {
  const page = await loaded(open, offBarawa());
  await ready(page);
  await chartFromSea(page);
  await ready(page);
  const { huts } = (await page.evaluate(() => window.monsoonChart!.drawn()!)).settlements.find((each) => each.id === 'barawa')!;
  const box = (await page.locator('.chart-map').boundingBox())!;
  const scale = box.width / (await page.locator('.chart-map').evaluate((map) => (map as HTMLElement).offsetWidth));
  await page.mouse.click(box.x + (huts.x + huts.width / 2) * scale, box.y + (huts.y + huts.height / 2) * scale);
  await expect(page.locator('#proposal-destination')).toHaveText('To Barawa');
});

test('its name on the planning chart proposes a course there too', async ({ open }) => {
  const page = await loaded(open, offBarawa());
  const { settlements } = await wholeChart(page);
  await press(page, settlements.find((each) => each.id === 'barawa')!.label!);
  await expect(page.locator('#proposal-destination')).toHaveText('To Barawa');
});

test('on the whole chart each of them is named, inside the frame and clear of all other lettering', async ({ open }) => {
  const page = await loaded(open, allSighted());
  const { settlements, towns, names } = await wholeChart(page);
  expect(settlements.map((each) => each.id)).toEqual(world.settlements.map((entry) => entry.id));
  const faults = settlements.flatMap((each) => {
    const others = settlements.filter((other) => other.id !== each.id).flatMap(marks);
    return [
      ...(each.label === null ? [`${each.id} has no name`] : []),
      ...marks(each).flatMap((box) => [
        ...(box.x < FRAME.inkInset || box.y < FRAME.redInset || box.x + box.width > MAP_WIDTH - FRAME.redInset
          || box.y + box.height > MAP_HEIGHT - FRAME.redInset ? [`${each.id} is cut by the frame`] : []),
        ...names.filter((name) => meet(box, name.box)).map((name) => `${each.id} lies over ${name.text}`),
        ...(towns.some((town) => meet(box, town)) ? [`${each.id} lies over a city`] : []),
        ...(others.some((other) => meet(box, other)) ? [`${each.id} lies over another settlement`] : []),
      ]),
    ];
  });
  expect(faults).toEqual([]);
  // No sea name is cut by the frame either.
  expect(names.filter(({ box }) => box.x + box.width > MAP_WIDTH - FRAME.redInset).map((name) => name.text)).toEqual([]);
  // And each can be pressed.
  for (const each of settlements) {
    await press(page, each.huts);
    await expect(page.locator('#proposal-destination')).toHaveText(`To ${world.settlements.find((entry) => entry.id === each.id)!.name}`);
    await page.keyboard.press('Escape');
  }
});

test('a ship lying at one is drawn beside its huts on the planning chart, under neither huts nor names', async ({ open }) => {
  test.setTimeout(120_000);
  const state = allSighted();
  const page = await loaded(open, state);
  for (const { id } of world.settlements) {
    await page.goto(new URL('?debug=1&seed=1&screen=port', page.url()).toString());
    await loadGame(page, { ...allSighted(), place: { kind: 'settlement', settlement: id } });
    await button(page, 'Set sail').click();
    const { ship, settlements, towns } = await wholeChart(page);
    const s = SHIP.size * grow((await page.evaluate(() => window.monsoonChart!.view())).ppd) ** 0.9;
    const hull = { x: ship.x - 1.6 * s, y: ship.y - 2.1 * s, width: 3.2 * s, height: 2.8 * s };
    expect([...towns, ...settlements.flatMap(marks)].filter((box) => meet(hull, box)), id).toEqual([]);
    const { huts } = settlements.find((each) => each.id === id)!;
    expect(Math.hypot(ship.x - huts.x - huts.width / 2, ship.y - huts.y - huts.height / 2), id).toBeLessThan(90);
  }
});

test('the plate naming the ship covers no huts and no name', async ({ open }) => {
  test.setTimeout(120_000);
  const page = await loaded(open, offEvery('barawa'));
  for (const { id } of world.settlements) {
    await page.goto(new URL('?debug=1&seed=1&screen=port', page.url()).toString());
    await loadGame(page, offEvery(id));
    const { shipPlate, settlements, towns } = await wholeChart(page);
    expect(shipPlate, id).not.toBeNull();
    expect([...towns, ...settlements.flatMap(marks)].filter((box) => meet(shipPlate!, box)), id).toEqual([]);
  }
});

test('the screen shows the date and the hull, and a day waited is seen to pass', async ({ open }) => {
  const page = await loaded(open, lyingAt('barawa'));
  await expect(page.locator('#date')).toHaveText('1 November 1480');
  await expect(page.locator('#hull')).toHaveText('100%');
  await expect(page.locator('#lies')).toHaveText(world.settlements.find((each) => each.id === 'barawa')!.lies);
  await expect(button(page, 'Wait a day')).toContainText(/costs \d+ silver/);
  const before = await stateOf(page);
  await page.keyboard.press('d');
  await expect(page.locator('#date')).toHaveText('2 November 1480');
  await button(page, 'Wait a day').click();
  await expect(page.locator('#date')).toHaveText('3 November 1480');
  expect((await stateOf(page)).step).toBe(before.step + 2 * world.config.stepsPerDay);
  await expect(page.locator('#closed-here')).toHaveCount(0);
});

test('on a closed coast it says so, and what a day costs the hull, before any is waited', async ({ open }) => {
  const page = await loaded(open, closedIn());
  await expect(page.locator('#closed-here')).toHaveText(/^⚠ The coast is closed by the monsoon\. A day here: expect about \d+ hull points lost\.$/);
  await expect(page.locator('#hull')).toHaveText('100%');
  await fits(page);
  await screenshot(page, 'settlement-closed-coast');
  await button(page, 'Wait a day').click();
  await expect(page.locator('#lately')).toContainText('Hull damaged');
  await expect(page.locator('#hull')).not.toHaveText('100%');
});

/** The box of each tile of the port screen's menu, seen or not, by the name it is known by. */
const boxes = (page: Page) => page.locator('.port-menu button').evaluateAll((all) => Object.fromEntries(all.map((each) => {
  const el = each as HTMLElement;
  const { x, y, width, height } = el.getBoundingClientRect();
  return [el.dataset['key']!, { x, y, width, height, seen: el.checkVisibility({ visibilityProperty: true }) }];
})));

for (const owing of [false, true]) {
  test(`each tile shown stands where it does at a city, ${owing ? 'with' : 'without'} a debt to list`, async ({ open }) => {
    const there = lyingAt('barawa');
    const city = newState(world, 1);
    if (owing) there.patrons['aden']!.debt = city.patrons['aden']!.debt = 100;
    const page = await loaded(open, city);
    await expect(page.locator('#date')).toBeVisible();
    const before = await boxes(page);
    await page.goto(new URL('?debug=1&seed=1&screen=port', page.url()).toString());
    await loadGame(page, there);
    await expect(page.locator('#lies')).toBeVisible();
    const after = await boxes(page);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    const shown = Object.keys(after).filter((key) => after[key]!.seen);
    expect(shown).toEqual(owing ? ['market', 'favours', 'sleep', 'setSail'] : ['market', 'sleep', 'setSail']);
    for (const key of Object.keys(before)) {
      const { seen: _a, ...was } = before[key]!;
      const { seen: _b, ...is } = after[key]!;
      expect(is, key).toEqual(was);
    }
  });
}

test('what a settlement lacks is out of sight, of the keys and of a screen reader', async ({ open }) => {
  const page = await loaded(open, lyingAt('barawa'));
  await expect(button(page, 'Market')).toBeFocused();
  for (const name of ['Audience', 'Tavern', 'Shipyard', 'Wait for the wind', 'Retire']) {
    await expect(page.getByRole('button', { name, exact: true }), name).toHaveCount(0);
  }
  for (const key of ['a', 't', 'y', 'w', 'r', 'Escape']) {
    await page.keyboard.press(key);
    await expect(page.locator('#lies'), key).toBeVisible();
  }
  // Tab goes round the buttons that are there, and no other.
  const reached = new Set<string>();
  for (let i = 0; i < 14; i += 1) {
    await page.keyboard.press('Tab');
    reached.add(await page.evaluate(() => (document.activeElement as HTMLElement).dataset['key'] ?? document.activeElement!.textContent!));
  }
  expect([...reached].filter((key) => ['audience', 'tavern', 'shipyard', 'wait', 'retire'].includes(key))).toEqual([]);
});

test('the top buttons work, and each way back is to the settlement by name', async ({ open }) => {
  const page = await loaded(open, lyingAt('barawa'));
  for (const [key, shown] of [['c', '.calendar-view'], ['l', '.ledger-view'], ['F5', '.screen h2'], ['F9', '.screen h2']] as const) {
    await page.keyboard.press(key);
    await expect(page.locator(shown).first(), key).toBeVisible();
    await button(page, 'Back to Barawa').click();
    await expect(page.locator('#lies'), key).toBeVisible();
  }
});

test('after the last year there is food and water to be had, and the way on', async ({ open }) => {
  const state = lyingAt('barawa');
  state.step = toDayNumber({ year: 1521, month: 2, day: 1 }, world.config.startDate) * world.config.stepsPerDay;
  state.cargo['cotton-cloth'] = 2;
  state.cargoFrom['cotton-cloth'] = { cambay: 2 };
  const page = await loaded(open, state);
  await expect(page.locator('#career-over')).toHaveText('Your sailing days are over. Sail on to a city to retire.');
  await expect(button(page, 'Wait a day')).toHaveCount(0);
  await expect(button(page, 'Set sail')).toBeVisible();
  await button(page, 'Market').click();
  await expect(page.locator('#buy, #sell, #counter input').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText('Your sailing days are over.')).toBeVisible();
  await button(page, /^1 day more/).click();
  expect((await stateOf(page)).food).toBeGreaterThan(state.food);
});

const row = (page: Page, good: string) => page.locator(`#good-${good} > *`);

test('the market lists only what the place trades, with a dash where a figure does not apply', async ({ open }) => {
  const state = lyingAt('kismayo');
  state.cargo['rice'] = 3;
  state.cargoFrom['rice'] = { calicut: 3 };
  const page = await loaded(open, state);
  await page.keyboard.press('m');
  await expect(page.getByRole('heading', { name: 'The market at Kismayo' })).toBeVisible();
  await expect(page.locator('.goods thead th')).toHaveText(['Good', 'Buy at', 'Sells at', 'To be had', 'Will take', 'Aboard', 'Room each', '']);
  // Rice is aboard and is not traded here: it is in the hold, and not in the table.
  await expect(page.locator('.goods tbody th')).toHaveText(['Pepper', 'Ivory', 'Cotton cloth']);
  await expect(page.locator('.market-hold .bar-legend li').first()).toContainText(String(3 * world.goods.find((g) => g.id === 'rice')!.holdSpace));
  await expect(row(page, 'pepper')).toHaveText(['Pepper', '–', '130', '–', '3', '0', '2', '›']);
  await expect(row(page, 'ivory')).toHaveText(['Ivory', '600', '–', '3', '–', '0', '3', '']);
  await expect(page.locator('#counter')).not.toContainText(/since|First visit/i);
  await fits(page);
  await holdTextFloor(page, 'a settlement’s market');
  await screenshot(page, 'settlement-market');
  await page.keyboard.press('Escape');
  await expect(page.locator('#lies')).toBeVisible();
});

test('none to be had, and no more wanted, are each said once in the trading panel', async ({ open }) => {
  const state = cleanedOut();
  state.cargo['cotton-cloth'] = 2;
  state.cargoFrom['cotton-cloth'] = { cambay: 2 };
  const page = await loaded(open, state);
  await button(page, 'Market').click();
  const said = async (words: RegExp) => (await page.locator('#counter').innerText()).match(words)?.length ?? 0;
  await page.locator('#good-ivory').click();
  expect(await said(/to be had/gi)).toBe(1);
  // Cloth aboard: the line by the button says it. Pepper: there is none aboard, so the fact says it.
  await page.locator('#good-cotton-cloth').click();
  expect(await said(/wants no more|will take/gi)).toBe(1);
  await expect(page.locator('#why-sell')).toHaveText('Kismayo wants no more just now.');
  await page.locator('#good-pepper').click();
  expect(await said(/wants no more|will take/gi)).toBe(1);
  await expect(page.locator('#counter')).toContainText('Will take 0');
});

test('buying the last, or selling the last wanted, from the keys does not leave the market', async ({ open }) => {
  const page = await loaded(open, lastOne());
  await button(page, 'Market').click();
  for (const [good, id] of [['rice', '#buy'], ['cotton-cloth', '#sell']] as const) {
    await page.locator(`#good-${good}`).click();
    await page.locator(id).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(id)).toBeDisabled();
    await expect(page.locator(`#good-${good}`)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'The market at Barawa' })).toBeVisible();
  }
});

test('every control does what it says, by mouse and by keys', async ({ open }) => {
  const page = await loaded(open, lyingAt('barawa'));
  await button(page, 'Market').click();
  const food = (await stateOf(page)).food;
  await button(page, /^1 day more/).click();
  expect((await stateOf(page)).food).toBeGreaterThan(food);
  await button(page, /^Put ashore All/).click();
  expect((await stateOf(page)).food).toBe(0);
  await button(page, /^5 days more/).click();

  await page.locator('#good-rice').click();
  await page.locator('#most').click();
  await page.locator('#buy').focus();
  await page.keyboard.press('Enter');
  expect((await stateOf(page)).cargo['rice']).toBe(6);
  await expect(page.locator('#why-buy')).toHaveText('There is none to be had just now.');
  await expect(page.locator('#buy')).toBeDisabled();
  await page.locator('#good-cotton-cloth').click();
  await expect(page.locator('#none-aboard')).toBeVisible();
  await button(page, 'Back to Barawa').click();

  const date = (await stateOf(page)).step;
  await button(page, 'Wait a day').click();
  expect((await stateOf(page)).step).toBe(date + world.config.stepsPerDay);

  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog', { name: 'Controls' }).locator('#help-settlements')).toBeVisible();
  // Wages are paid off in a port: nothing is said of that here.
  await expect(page.locator('#help-owed')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await button(page, 'Set sail').press('Enter');
  await ready(page);
  await expect(page.locator('#days-out')).toHaveText('At Barawa');
  await button(page, 'Back to Barawa').click();
  await page.keyboard.press('s');
  await ready(page);
  await chartFromSea(page);
  await expect(page.locator('#where')).toHaveText('At Barawa');
  // Escape goes back to the ship, and the ship's own button goes ashore.
  await page.keyboard.press('Escape');
  await expect(page.locator('#days-out')).toHaveText('At Barawa');
  await button(page, 'Back to Barawa').click();
  await expect(page.locator('#lies')).toBeVisible();
});

test('sells what is aboard, no more than is wanted', async ({ open }) => {
  const page = await loaded(open, fullAt());
  await button(page, 'Market').click();
  await page.locator('#good-cotton-cloth').click();
  await page.locator('#all-aboard').click();
  await page.locator('#sell').click();
  expect((await stateOf(page)).cargo['cotton-cloth']).toBe(9);
  await expect(page.locator('#why-sell')).toHaveText('Kismayo wants no more just now.');
  await page.locator('#good-pepper').click();
  await page.getByRole('button', { name: 'One more Pepper' }).click();
  await page.locator('#sell').click();
  expect((await stateOf(page)).cargo['pepper']).toBe(10);
});

for (const [name, make] of [
  ['with stock', () => lyingAt('kismayo')], ['with none left', cleanedOut], ['with a full hold', fullAt],
] as const) {
  test(`fits and can be read ${name}`, async ({ open }) => {
    const page = await loaded(open, make());
    await expect(page.locator('#lies')).toBeVisible();
    await fits(page);
    await holdTextFloor(page, `the settlement ${name}`);
    await screenshot(page, `settlement-${name.replaceAll(' ', '-')}`);
    await button(page, 'Market').click();
    await fits(page);
    await holdTextFloor(page, `the settlement's market ${name}`);
    await screenshot(page, `settlement-market-${name.replaceAll(' ', '-')}`);
  });
}

test('no settlement’s name on the planning chart lies over a city’s', async ({ open }) => {
  const page = await loaded(open, allSighted());
  await ready(page);
  await chartFromSea(page);
  let named = 0;
  // As the chart opens, out to the whole ocean, and in again.
  for (const zoom of ['', '-', '-', '-', '-', '+', '+', '+', '+', '+', '+']) {
    if (zoom !== '') await page.keyboard.press(zoom);
    await ready(page);
    const { towns, settlements } = (await page.evaluate(() => window.monsoonChart!.drawn()!));
    const names = settlements.flatMap((each) => (each.label === null ? [] : [each.label]));
    const over = names.filter((a, i) => [...towns, ...names.slice(i + 1)].some((b) =>
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y));
    expect(over).toEqual([]);
    named += names.length;
  }
  expect(named).toBeGreaterThan(0);
});

test('no city’s name plate on the planning chart hides a settlement’s huts', async ({ open }) => {
  const page = await loaded(open, allSighted());
  await ready(page);
  await chartFromSea(page);
  // As the chart opens, out to the whole ocean, and in again.
  for (const zoom of ['', '-', '-', '-', '-', '+', '+', '+', '+', '+', '+']) {
    if (zoom !== '') await page.keyboard.press(zoom);
    await ready(page);
    const { towns, settlements } = (await page.evaluate(() => window.monsoonChart!.drawn()!));
    // Each town gives its houses and then its plate.
    const hidden = settlements.filter(({ huts: a }) => towns.some((b) =>
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y));
    expect(hidden.map((each) => each.id)).toEqual([]);
    expect(settlements.length).toBe(world.settlements.length);
  }
});

test('the help with its new line still fits', async ({ open }) => {
  const page = await loaded(open, lyingAt('massawa'));
  await page.keyboard.press('F1');
  await fits(page);
  await page.keyboard.press('Escape');
  await button(page, 'Set sail').click();
  await ready(page);
  await page.keyboard.press('F1');
  await fits(page);
});

test('the card for a course to one on a coast about to close warns of it', async ({ open }) => {
  const page = await loaded(open, beforeTheClosing());
  const { settlements } = await wholeChart(page);
  await press(page, settlements.find((each) => each.id === 'lahari-bandar')!.huts);
  await expect(page.locator('#proposal-destination')).toHaveText('To Lahari Bandar');
  await expect(page.locator('.peril-warning')).toContainText('west coast of India');
});

test('every settlement shows the picture of a landing, whole-edged, with words on it that can be read', async ({ open }) => {
  const page = await loaded(open, lyingAt('barawa'));
  const picture = page.locator('img.port-picture');
  await expect(picture).toHaveAttribute('alt', 'A small landing with huts and boats on a beach');
  await expect(picture).toHaveCSS('object-view-box', 'none');
  expect(await picture.evaluate(async (made) => {
    await (made as HTMLImageElement).decode();
    return [(made as HTMLImageElement).naturalWidth, (made as HTMLImageElement).naturalHeight];
  })).toEqual([1344, 756]);
  await expect(page.locator('#stage')).not.toContainText('Picture to come');
  // Each piece of text over the picture stands on an opaque ground of its own, at 4.5 to 1.
  const pairs = await page.locator('.port-nameplate, .port-top').evaluateAll((all) => all.flatMap((box) =>
    [...box.querySelectorAll('*')].filter((each) => [...each.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim() !== ''))
      .map((each) => {
        let ground: Element = each;
        while (/rgba\(.*, 0\)|transparent/.test(getComputedStyle(ground).backgroundColor)) ground = ground.parentElement!;
        return {
          words: each.textContent!, inside: box.contains(ground),
          ink: getComputedStyle(each).color, under: getComputedStyle(ground).backgroundColor,
        };
      })));
  expect(pairs.length).toBeGreaterThan(8);
  const hex = (color: string) => {
    expect(color, 'opaque').toMatch(/^rgb\(/);
    return `#${color.match(/\d+/g)!.map((each) => Number(each).toString(16).padStart(2, '0')).join('')}`;
  };
  for (const { words, inside, ink, under } of pairs) {
    expect(inside, `${words} on its own ground`).toBe(true);
    expect(contrast(hex(ink), hex(under)), words).toBeGreaterThanOrEqual(4.5);
  }
});

test('the line under each settlement’s name stands clear below it, descenders and all', async ({ open }) => {
  test.setTimeout(150_000);
  const page = await loaded(open, lyingAt('barawa'));
  await page.locator('img.port-picture').evaluate((made) => (made as HTMLImageElement).decode());
  for (const { id, name } of world.settlements) {
    await page.goto(new URL('?debug=1&seed=1&screen=port', page.url()).toString());
    await loadGame(page, lyingAt(id));
    await expect(page.locator('.port-nameplate h2')).toHaveText(name);
    // Loaded before the page is left again.
    await page.locator('img.port-picture').evaluate((made) => (made as HTMLImageElement).decode());
    const gap = await page.evaluate(async () => {
      await document.fonts.ready;
      const heading = document.querySelector<HTMLElement>('.port-nameplate h2')!;
      // A box of no height sits on the line the letters stand on.
      const mark = document.createElement('span');
      mark.style.cssText = 'display:inline-block;width:0;height:0';
      heading.append(mark);
      const baseline = mark.getBoundingClientRect().bottom;
      mark.remove();
      const style = getComputedStyle(heading);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const scale = heading.getBoundingClientRect().height / heading.offsetHeight;
      const lowest = baseline + context.measureText(heading.textContent!).actualBoundingBoxDescent * scale;
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('#lies')!);
      return (range.getBoundingClientRect().top - lowest) / scale;
    });
    expect(gap, id).toBeGreaterThanOrEqual(4);
    if (['kismayo', 'manikapatna', 'masulipatnam'].includes(id)) await screenshot(page, `nameplate-${id}`);
  }
});

test('after the last year no heading stands over nothing, and its room is kept', async ({ open }) => {
  const state = lyingAt('barawa');
  const page = await loaded(open, state);
  const heading = page.locator('.port-group h3', { hasText: 'Pass the time' });
  await expect(heading).toBeVisible();
  const before = await heading.boundingBox();
  state.step = toDayNumber({ year: 1521, month: 2, day: 1 }, world.config.startDate) * world.config.stepsPerDay;
  await page.goto(new URL('?debug=1&seed=1&screen=port', page.url()).toString());
  await loadGame(page, state);
  await expect(page.locator('#career-over')).toBeVisible();
  await expect(heading).toBeHidden();
  expect((await heading.boundingBox())!.width).toBeGreaterThan(0);
  expect((await heading.boundingBox())!.x).toBe(before!.x);
  for (const shown of ['In town', 'Leave']) await expect(page.locator('.port-group h3', { hasText: shown })).toBeVisible();
});

test('the settlement’s market has a city’s rows, and its food and water box no empty room', async ({ open }) => {
  const rows = (page: Page) => page.locator('.goods tbody tr').evaluateAll((all) => all.map((each) => (each as HTMLElement).offsetHeight));
  const spare = (page: Page) => page.locator('.supplies').evaluate((made) => {
    const box = made as HTMLElement;
    const lowest = Math.max(...[...box.children].filter((each) => (each as HTMLElement).offsetHeight > 0)
      .map((each) => each.getBoundingClientRect().bottom));
    const scale = box.getBoundingClientRect().height / box.offsetHeight;
    return (box.getBoundingClientRect().bottom - lowest) / scale;
  });
  const page = await loaded(open, newState(world, 1));
  await button(page, 'Market').click();
  const city = (await rows(page))[0]!;
  expect(await spare(page)).toBeLessThan(16);
  for (const state of [lyingAt('kismayo'), fullAt(), cleanedOut(), lyingAt('barawa')]) {
    await page.goto(new URL('?debug=1&seed=1&screen=port', page.url()).toString());
    await loadGame(page, state);
    await button(page, 'Market').click();
    for (const height of await rows(page)) expect(Math.abs(height - city)).toBeLessThanOrEqual(1);
    expect(await spare(page)).toBeLessThan(16);
  }
});
