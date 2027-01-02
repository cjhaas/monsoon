// The hold bar's preview of a trade, the keys of buttons, things said once, and the line to the
// pointer that fades.

import type { Locator, Page } from '@playwright/test';
import { buyCost, holdParts, holdUsed, mostBuyable, shipType, type GameState } from '../../src/sim';
import { HELP } from '../../src/ui/help';
import { loadSlot } from './career-states';
import { expect, screenshot, test, type Game } from './fixtures';
import { freshStart, fullestMarket, twoAboard } from './market-states';
import { button, captain, fits, sized, world } from './patron-states';
import { debtOnly, fiveInTown } from './port-states';
import { loadGame, ready, underHeading } from './sea-states';
import { cleanedOut, fullAt, lyingAt } from './settlement-states';
import { holdTextFloor } from './text-floor';
import { chartFromSea } from './to-chart';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const space = (state: GameState) => shipType(world, state.ship).holdSpace;
const roomOf = (good: string) => world.goods.find((entry) => entry.id === good)!.holdSpace;

async function inPort(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await sized(await open(`screen=port&${QUERY}`));
  await loadSlot(page, state);
  return page;
}

async function atSettlement(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const { page } = await open(QUERY);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await loadGame(page, state);
  return page;
}

/** Another game on the same page, by way of a port. */
async function instead(page: Page, state: GameState): Promise<void> {
  await page.goto(new URL(`?${QUERY}&screen=port`, page.url()).toString());
  await loadGame(page, state);
}

/** Where a stretch of the bar starts and how long it is, in units of hold. */
async function stretch(at: Locator, whole: number) {
  return at.evaluate((made, units) => {
    const el = made as HTMLElement;
    const share = (value: string) => Math.round((Number.parseFloat(value) / 100) * units * 1000) / 1000;
    return { start: share(el.style.left), length: share(el.style.width) };
  }, whole);
}

const free = (page: Page) => page.locator('.market-hold .bar-legend li').last();
const preview = (page: Page) => page.locator('.market-hold .bar-preview');

// --- A. The hold bar shows the trade being considered ---

test('the market’s bar hatches what the count would take, and the plus button stops at the most', async ({ open }) => {
  const state = freshStart();
  const page = await inPort(open, state);
  await button(page, 'Market').click();
  const whole = space(state);
  const used = holdUsed(world, state);
  const each = roomOf('pepper');
  await page.locator('#good-pepper').click();
  const box = page.locator('#counter input');
  const more = button(page, 'One more Pepper');
  await more.click();
  await more.click();
  await expect(box).toHaveValue('3');
  expect(await stretch(preview(page), whole)).toEqual({ start: used, length: 3 * each });
  await expect(preview(page)).toHaveClass(/preview-buy/);
  await expect(preview(page)).toHaveCSS('background-image', /repeating-linear-gradient/);
  await expect(free(page)).toHaveText(`Free ${whole - used}, ${whole - used - 3 * each} after buying`);
  await expect(page.locator('.market-hold .bar-strip')).toHaveAttribute('aria-label',
    new RegExp(`Free ${whole - used}, ${whole - used - 3 * each} after buying`));

  const most = mostBuyable(world, state, 'pepper');
  await box.fill(String(most - 1));
  await expect(more).toBeEnabled();
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue(String(most));
  await expect(more).toBeDisabled();
  // The dead button hands the focus to the number.
  await expect(box).toBeFocused();
  await box.fill(String(most + 500));
  await expect(box).toHaveValue(String(most));
  expect(await stretch(preview(page), whole)).toEqual({ start: used, length: most * each });
  // At 1 the minus button is dead, and above it alive.
  await box.fill('2');
  await button(page, 'One less Pepper').focus();
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('1');
  await expect(button(page, 'One less Pepper')).toBeDisabled();
  await expect(box).toBeFocused();
  // An empty box and a good not sold here show nothing.
  await box.fill('');
  await expect(preview(page)).toHaveCount(0);
  await expect(free(page)).toHaveText(`Free ${whole - used}`);
  await page.locator('#good-ivory').click();
  await expect(preview(page)).toHaveCount(0);
  await page.locator('#good-pepper').click();
  await page.locator('#counter input').fill('4');
  await fits(page);
  await holdTextFloor(page, 'market, a purchase considered');
  await screenshot(page, 'mends-market-buy-preview');
});

test('pointed at or focused, Sell shows what it would free, and only then', async ({ open }) => {
  const state = twoAboard();
  const page = await inPort(open, state);
  await button(page, 'Market').click();
  const whole = space(state);
  const used = holdUsed(world, state);
  const cargo = holdParts(world, state).cargo;
  const each = roomOf('cinnamon');
  const box = page.locator('#counter input');
  await box.fill('2');
  await expect(preview(page)).toHaveClass(/preview-buy/);
  await page.locator('#sell').hover();
  await expect(preview(page)).toHaveClass(/preview-sell/);
  expect(await stretch(preview(page), whole)).toEqual({ start: cargo - 2 * each, length: 2 * each });
  await expect(free(page)).toHaveText(`Free ${whole - used}, ${whole - used + 2 * each} after selling`);
  await screenshot(page, 'mends-market-sell-preview');
  await page.mouse.move(5, 5);
  await expect(preview(page)).toHaveClass(/preview-buy/);
  await page.locator('#sell').focus();
  await expect(preview(page)).toHaveClass(/preview-sell/);
  // More than is aboard, though it can be bought: nothing to sell, and the purchase stays shown.
  await box.fill('3');
  await page.locator('#sell').hover();
  await expect(preview(page)).toHaveClass(/preview-buy/);
});

test('the count goes to what is aboard when less can be bought, and no purchase that does not fit is drawn', async ({ open }) => {
  const state = fullestMarket();
  const page = await inPort(open, state);
  await button(page, 'Market').click();
  const aboard = state.cargo['cinnamon']!;
  expect(mostBuyable(world, state, 'cinnamon')).toBeLessThan(aboard);
  const box = page.locator('#counter input');
  await box.fill('9999');
  await expect(box).toHaveValue(String(aboard));
  await expect(button(page, 'One more Cinnamon')).toBeDisabled();
  await expect(page.locator('#buy')).toBeDisabled();
  await expect(preview(page)).toHaveCount(0);
});

test('a settlement’s boxes have the same limits and the same preview', async ({ open }) => {
  const state = fullAt();
  state.cargo['pepper'] = 2;
  state.cargoFrom['pepper'] = { calicut: 2 };
  const page = await atSettlement(open, state);
  await button(page, 'Market').click();
  await page.locator('#good-pepper').click();
  const whole = space(state);
  const used = holdUsed(world, state);
  const box = page.getByRole('textbox', { name: 'Quantity of Pepper' });
  await box.fill('50');
  await expect(box).toHaveValue('2');
  await expect(button(page, 'One more Pepper')).toBeDisabled();
  await page.locator('#sell').hover();
  await expect(preview(page)).toHaveClass(/preview-sell/);
  expect((await stretch(preview(page), whole)).length).toBe(2 * roomOf('pepper'));
  await expect(free(page)).toHaveText(`Free ${whole - used}, ${whole - used + 2 * roomOf('pepper')} after selling`);

  const roomy = lyingAt('kismayo');
  await instead(page, roomy);
  await button(page, 'Market').click();
  const good = world.settlements.find((each) => each.id === 'kismayo')!.sells.good;
  const name = world.goods.find((each) => each.id === good)!.name;
  await page.locator(`#good-${good}`).click();
  const count = page.getByRole('textbox', { name: `Quantity of ${name}` });
  await count.fill('999');
  const most = mostBuyable(world, roomy, good);
  await expect(count).toHaveValue(String(most));
  await expect(button(page, `One more ${name}`)).toBeDisabled();
  expect((await stretch(preview(page), whole))).toEqual({ start: holdUsed(world, roomy), length: most * roomOf(good) });
  await fits(page);
  await holdTextFloor(page, 'settlement, a purchase considered');
  await screenshot(page, 'mends-settlement-buy-preview');
});

// --- B. Keys ---

/** Every button with a key that can be seen, with its cap. */
const caps = (page: Page) => page.locator('button[data-key]:visible').evaluateAll((all) => all.map((each) => ({
  key: each.querySelector('.key-cap')!.textContent!,
  shortcut: each.getAttribute('aria-keyshortcuts'),
  hidden: each.querySelector('.key-cap')!.getAttribute('aria-hidden'),
  size: Number.parseFloat(getComputedStyle(each.querySelector('.key-cap')!).fontSize),
})));

/** Each cap on the screen is told as the button's key, is large enough, and is in the help. */
async function capped(page: Page, keys: readonly string[]): Promise<void> {
  const found = await caps(page);
  expect(found.map((each) => each.key).sort()).toEqual([...keys].sort());
  const listed = HELP.flatMap((group) => group.entries).map((entry) => entry.control);
  for (const { key, shortcut, hidden, size } of found) {
    expect([shortcut, hidden]).toEqual([key, 'true']);
    expect(size).toBeGreaterThanOrEqual(16);
    expect(listed, `help lists ${key}`).toContain(key);
  }
}

const PORT_KEYS = ['M', 'A', 'T', 'Y', 'F', 'D', 'W', 'S', 'C', 'L', 'F5', 'F9', 'F1', 'R'];

test('every button on the port screen but Title has a key, and the key does what the button does', async ({ open }) => {
  const page = await inPort(open, fiveInTown());
  await capped(page, PORT_KEYS);
  await expect(page.locator('.port-menu button:not([data-key]), .port-top button:not([data-key])')).toHaveText(['Title']);
  await expect(button(page, 'Market')).toHaveAccessibleName('Market');
  await fits(page);
  await screenshot(page, 'mends-port-keys');
  const opens = [
    ['m', page.locator('.goods')], ['a', page.locator('#standing')], ['t', page.locator('.tavern')],
    ['y', page.locator('.yard')], ['f', page.locator('.favours-view')],
    ['w', page.locator('.wait')], ['c', page.locator('.calendar-view')], ['l', page.locator('.ledger-view')],
    ['F5', page.getByRole('heading', { name: 'Save', exact: true })],
    ['F9', page.getByRole('heading', { name: 'Load', exact: true })],
    ['r', page.getByRole('heading', { name: 'Retire from the sea?' })],
    ['s', page.locator('.sea-screen')],
  ] as const;
  await page.evaluate(() => Object.assign(window, { notLoadedAgain: true }));
  for (const [key, shown] of opens) {
    await page.keyboard.press(key);
    await expect(shown, key).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Market'), key).toBeVisible();
  }
  const before = (await stateOf(page)).step;
  await page.keyboard.press('d');
  await expect.poll(async () => (await stateOf(page)).step).toBe(before + world.config.stepsPerDay);
  // F5 and F9 have not loaded the page again.
  expect(await page.evaluate(() => 'notLoadedAgain' in window)).toBe(true);
});

test('no letter acts in a box, with Ctrl, Alt or Meta, under a cover, or for a dead button', async ({ open }) => {
  const page = await inPort(open, debtOnly());
  const still = async () => expect(page.locator('.port-menu')).toBeVisible();
  for (const key of ['Control+m', 'Alt+m', 'Meta+m']) await page.keyboard.press(key);
  await still();
  await page.evaluate(() => {
    const box = document.createElement('input');
    box.id = 'typed-in';
    document.querySelector('.port-menu')!.append(box);
    box.focus();
  });
  await page.keyboard.press('m');
  await expect(page.locator('#typed-in')).toHaveValue('m');
  await still();
  await page.evaluate(() => document.getElementById('typed-in')!.remove());
  await page.keyboard.press('F1');
  await page.keyboard.press('m');
  await page.keyboard.press('Escape');
  await still();
  // A dead button's key does nothing.
  const step = (await stateOf(page)).step;
  await page.evaluate(() => (document.querySelector<HTMLButtonElement>('[data-key="sleep"]')!.disabled = true));
  await page.keyboard.press('d');
  expect((await stateOf(page)).step).toBe(step);
});

test('the sailing view, the planning chart and a settlement have the same keys on the same buttons', async ({ open }) => {
  const page = await atSettlement(open, lyingAt('barawa'));
  await capped(page, ['M', 'D', 'S', 'C', 'L', 'F5', 'F9', 'F1']);
  await page.keyboard.press('s');
  await ready(page);
  await capped(page, ['L', 'C', 'F', 'F5', 'F9', 'F1']);
  await screenshot(page, 'mends-sea-keys');
  for (const [key, shown] of [
    ['l', '.ledger-view'], ['c', '.calendar-view'], ['f', '.favours-view'], ['F5', '.covered'], ['F9', '.covered'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page.locator(shown), key).toBeVisible();
    // Behind the cover no other button's key is heard.
    await page.keyboard.press(key === 'l' ? 'c' : 'l');
    await expect(page.locator('.overlay')).toHaveCount(1);
    await expect(page.locator(shown), key).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.overlay'), key).toHaveCount(0);
  }
  await chartFromSea(page);
  await ready(page);
  await capped(page, ['L', 'C', 'F', 'Home', 'F5', 'F9', 'F1', 'Esc']);
  await screenshot(page, 'mends-chart-keys');
  const following = () => page.evaluate(() => window.monsoonChart!.clock().following);
  // V is no longer a key.
  await page.keyboard.press('v');
  await expect(page.locator('.favours-view')).toHaveCount(0);
  await page.keyboard.press('Home');
  expect(await following()).toBe(true);
  await expect(page.getByRole('button', { name: /Follow the ship/ }).locator('.key-cap')).toHaveText('Home');
  await page.keyboard.press('Home');
  expect(await following()).toBe(false);
  for (const [key, shown] of [['f', '.favours-view'], ['l', '.ledger-view'], ['c', '.calendar-view'], ['F5', '.covered']] as const) {
    await page.keyboard.press(key);
    await expect(page.locator(shown), key).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.overlay'), key).toHaveCount(0);
  }
});

// --- C. Say it once ---

test('a settlement’s market shows no selling controls for what is not aboard, and says so once', async ({ open }) => {
  const page = await atSettlement(open, lyingAt('kismayo'));
  await button(page, 'Market').click();
  for (const good of ['pepper', 'cotton-cloth']) {
    await page.locator(`#good-${good}`).click();
    await expect(page.locator('#sell'), good).toBeHidden();
    await expect(page.locator('#all-aboard'), good).toBeHidden();
    expect((await page.locator('#counter').innerText()).match(/aboard/gi), good).toEqual(['aboard']);
    await expect(page.locator('#none-aboard')).toHaveText('None aboard to sell.');
  }
  // Ivory is not bought here: nothing is said of selling it.
  await page.locator('#good-ivory').click();
  await expect(page.locator('#sell')).toBeHidden();
  await expect(page.locator('#none-aboard')).toBeHidden();
  await fits(page);
  await screenshot(page, 'mends-settlement-none-aboard');

  // Fewer wanted than are aboard: the button does not name a number, nor claim to sell all.
  const some = fullAt();
  some.settlements['kismayo']!.wants['pepper'] = 3;
  some.cargo['cotton-cloth'] = 2;
  some.cargoFrom['cotton-cloth'] = { cambay: 2 };
  await instead(page, some);
  await button(page, 'Market').click();
  await page.locator('#good-pepper').click();
  await expect(page.locator('#all-aboard')).toHaveText('All they will take');
  await expect(page.locator('#counter')).toContainText('Aboard 12');
  await page.locator('#all-aboard').click();
  await expect(page.getByRole('textbox', { name: 'Quantity of Pepper' })).toHaveValue('3');
  await page.locator('#good-cotton-cloth').click();
  await expect(page.locator('#all-aboard')).toHaveText('All aboard');

  // Nothing to be had: the reason stands alone, with no "Most I can buy: 0" beside it.
  await instead(page, cleanedOut());
  await button(page, 'Market').click();
  await page.locator('#good-ivory').click();
  await expect(page.locator('#most')).toBeHidden();
});

test('the help lists each key once', () => {
  const controls = HELP.flatMap((group) => group.entries).map((entry) => entry.control);
  for (const key of PORT_KEYS) expect(controls.filter((each) => each === key), key).toHaveLength(1);
});

// --- D. The line to the pointer ---

const label = (page: Page) => page.locator('#steer-label');
const line = (page: Page) => page.evaluate(() => window.monsoonChart!.drawn()!.pointerLine);

/** At sea with the clock stopped and the page's time in the test's hands. */
async function atSea(open: (query: string) => Promise<Game>, noMotion = false) {
  const { page } = await open(QUERY);
  await page.setViewportSize({ width: 1920, height: 1080 });
  if (noMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: 0 });
  await page.reload();
  await loadGame(page, underHeading(70, 8, 250));
  // Time now passes only when the test says so.
  await page.clock.pauseAt(600_000);
  await page.clock.runFor(2000);
  const box = (await page.locator('.sea-map').boundingBox())!;
  // A place on the water west of the ship, and one beside it.
  const at = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.45 };
  return { page, at };
}

const pass = (page: Page, ms: number) => page.clock.runFor(ms);
const opacity = async (page: Page) => Number(await label(page).evaluate((made) => (made as HTMLElement).style.opacity));

test('the line to the pointer fades when the pointer lies still, and comes back when it moves', async ({ open }) => {
  const { fadeAfter, takes } = {
    fadeAfter: world.chart.sailingView.pointerLineFadeMs, takes: world.chart.sailingView.pointerLineFadeTakesMs,
  };
  const { page, at } = await atSea(open);
  await page.mouse.move(at.x, at.y);
  await pass(page, takes + 100);
  expect(await label(page).isVisible()).toBe(true);
  expect([await opacity(page), await line(page)]).toEqual([1, 1]);
  await pass(page, fadeAfter - takes - 200);
  expect(await opacity(page)).toBe(1);
  await pass(page, 100 + takes / 2);
  expect(await opacity(page)).toBeGreaterThan(0);
  expect(await opacity(page)).toBeLessThan(1);
  await pass(page, takes);
  expect(await label(page).isVisible()).toBe(false);
  expect(await line(page)).toBe(0);
  await page.mouse.move(at.x + 20, at.y);
  await pass(page, takes + 100);
  expect(await label(page).isVisible()).toBe(true);

  // Over the rail it is never shown.
  const rail = (await page.locator('.rail').boundingBox())!;
  await page.mouse.move(rail.x + 300, rail.y + rail.height / 2);
  await pass(page, 100);
  expect(await label(page).isVisible()).toBe(false);

  // After an arrow key steers, it stays away until the pointer next moves.
  await page.mouse.move(at.x, at.y);
  await pass(page, takes + 100);
  expect(await label(page).isVisible()).toBe(true);
  await page.keyboard.press('ArrowLeft');
  await pass(page, 100);
  expect(await label(page).isVisible()).toBe(false);
  await pass(page, 500);
  expect(await label(page).isVisible()).toBe(false);
  await page.mouse.move(at.x + 30, at.y);
  await pass(page, takes + 100);
  expect(await label(page).isVisible()).toBe(true);
});

test('with reduced motion asked for, the line goes and comes without a fade', async ({ open }) => {
  const fadeAfter = world.chart.sailingView.pointerLineFadeMs;
  const { page, at } = await atSea(open, true);
  await page.mouse.move(at.x, at.y);
  await pass(page, 40);
  expect(await opacity(page)).toBe(1);
  await pass(page, fadeAfter + 40);
  expect(await label(page).isVisible()).toBe(false);
  await page.mouse.move(at.x + 20, at.y);
  await pass(page, 40);
  expect(await opacity(page)).toBe(1);
});

test('F5 and F9 are never the browser’s, on a screen with no such button either', async ({ open }) => {
  const { page } = await open(QUERY);
  await page.evaluate(() => {
    const taken: string[] = [];
    window.addEventListener('keydown', (event) => event.defaultPrevented && taken.push(event.key));
    Object.assign(window, { taken });
  });
  await expect(page.locator('[data-key="save"]')).toHaveCount(0);
  await page.keyboard.press('F5');
  await page.keyboard.press('F9');
  expect(await page.evaluate(() => (window as unknown as { taken: string[] }).taken)).toEqual(['F5', 'F9']);
});

// --- Plus, goods not sold, the count box and the keys ---

/** Cinnamon: seventeen aboard, and silver for two more. */
function twoBuyable(): GameState {
  const state = captain();
  state.cargo['cinnamon'] = 17;
  state.cargoFrom['cinnamon'] = { colombo: 17 };
  state.food = state.water = 0;
  state.silver = buyCost(world, state, 'calicut', 'cinnamon', 2);
  expect(mostBuyable(world, state, 'cinnamon')).toBe(2);
  return state;
}

test('plus stops at what can be bought, whatever is aboard; typing and All aboard still go to what is aboard', async ({ open }) => {
  const page = await inPort(open, twoBuyable());
  await button(page, 'Market').click();
  await page.locator('#good-cinnamon').click();
  const box = page.locator('#counter input');
  const more = button(page, 'One more Cinnamon');
  await more.click();
  await expect(box).toHaveValue('2');
  await expect(more).toBeDisabled();
  await expect(page.locator('#buy')).toBeEnabled();
  await box.fill('10');
  await expect(box).toHaveValue('10');
  await expect(more).toBeDisabled();
  await expect(page.locator('#buy')).toBeDisabled();
  await expect(page.locator('#why-buy')).toHaveText('There is not enough silver to buy that.');
  await expect(page.locator('#sell')).toBeEnabled();
  await box.fill('99');
  await expect(box).toHaveValue('17');
  await box.fill('1');
  await page.locator('#all-aboard').click();
  await expect(box).toHaveValue('17');
  // With none to be bought, plus runs to what can be sold.
  const none = twoBuyable();
  none.silver = 0;
  await instead(page, none);
  await button(page, 'Market').click();
  await page.locator('#good-cinnamon').click();
  await box.fill('16');
  await expect(more).toBeEnabled();
  await more.click();
  await expect(box).toHaveValue('17');
  await expect(more).toBeDisabled();
});

test('a good not sold here has no buying controls, and with none aboard one line and no counter', async ({ open }) => {
  const page = await inPort(open, freshStart());
  await button(page, 'Market').click();
  const oneLine = async (name: string) => {
    for (const gone of ['#buy', '#why-buy', '#most', '#sell', '#all-aboard', '#counter input', '.counter-many']) {
      await expect(page.locator(gone), `${name}: ${gone}`).toBeHidden();
    }
    await expect(page.locator('.counter-deal'), name).toHaveText('None aboard to sell.', { useInnerText: true });
    await expect(page.locator('#counter')).not.toContainText(/does not sell|not sold/);
  };
  await page.locator('#good-gold').click();
  await oneLine('gold at Calicut');
  await screenshot(page, 'mends-market-not-sold-none-aboard');
  await page.locator('#good-pepper').click();
  await expect(page.locator('#counter input')).toBeVisible();
  await expect(page.locator('#buy')).toBeVisible();

  await instead(page, lyingAt('kismayo'));
  await button(page, 'Market').click();
  await page.locator('#good-pepper').click();
  await oneLine('pepper at Kismayo');
  const aboard = lyingAt('kismayo');
  aboard.cargo['pepper'] = 2;
  aboard.cargoFrom['pepper'] = { calicut: 2 };
  await instead(page, aboard);
  await button(page, 'Market').click();
  await page.locator('#good-pepper').click();
  for (const gone of ['#buy', '#why-buy', '#most']) await expect(page.locator(gone), gone).toBeHidden();
  await expect(page.locator('#counter input')).toBeVisible();
  await expect(page.locator('#sell')).toBeEnabled();
});

test('the buttons say what the box says while it is typed in, and never trade another number', async ({ open }) => {
  const state = twoAboard();
  const page = await inPort(open, state);
  await button(page, 'Market').click();
  const box = page.locator('#counter input');
  const [buy, sell] = [page.locator('#buy'), page.locator('#sell')];
  for (const typed of ['', '0', '-5', 'abc', '1e5', '0.5']) {
    await box.fill('2');
    await box.fill(typed);
    await expect(box, typed).toHaveValue(typed);
    for (const [each, words] of [[buy, 'Buy'], [sell, 'Sell']] as const) {
      await expect(each, typed).toHaveText(words);
      await expect(each, typed).toBeDisabled();
    }
    await expect(preview(page)).toHaveCount(0);
  }
  // Clicked where it stands, a dead button trades nothing, though the box is left by the click.
  for (const each of [buy, sell]) {
    await box.fill('0');
    const at = (await each.boundingBox())!;
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  }
  expect((await stateOf(page)).cargo).toEqual(state.cargo);
  await box.fill('2.9');
  await expect(buy).toHaveText(/^Buy 2: [\d,]+ silver$/);
  await expect(sell).toHaveText(/^Sell 2: [\d,]+ silver$/);
  await buy.click();
  expect((await stateOf(page)).cargo['cinnamon']).toBe(state.cargo['cinnamon']! + 2);
});

test('F1 does nothing with Ctrl, Alt or Meta held', async ({ open }) => {
  const page = await inPort(open, freshStart());
  await expect(button(page, 'Market')).toBeVisible();
  for (const key of ['Control+F1', 'Alt+F1', 'Meta+F1']) {
    await page.keyboard.press(key);
    await expect(page.getByRole('dialog'), key).toHaveCount(0);
  }
  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog', { name: 'Controls' })).toBeVisible();
});

test('a key held down presses its button once', async ({ open }) => {
  const state = freshStart();
  const page = await inPort(open, state);
  await expect(button(page, 'Market')).toBeVisible();
  // The second and third are the repeats a held key sends.
  for (let i = 0; i < 3; i += 1) await page.keyboard.down('d');
  await page.keyboard.up('d');
  expect((await stateOf(page)).step).toBe(state.step + world.config.stepsPerDay);
});
