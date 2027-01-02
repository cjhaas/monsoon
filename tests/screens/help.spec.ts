import type { Page } from '@playwright/test';
import { MAP_WIDTH } from '../../src/chart/view';
import { toSave } from '../../src/sim';
import { HELP } from '../../src/ui/help';
import { newState, testWorld } from '../rules/helpers';
import { expect, test, type Game } from './fixtures';
import { offBarawa } from './settlement-states';
import { chartFromSea, openPlanningChart, sailAndReturn } from './to-chart';

const world = testWorld();
const QUERY = 'debug=1&seed=1';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Each of the keys opens what is named, and Escape comes back to the port. */
async function byKey(page: Page, keys: readonly string[], shows: ReturnType<Page['locator']>): Promise<void> {
  for (const key of keys) {
    await page.keyboard.press(key);
    await expect(shows).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Market', exact: true })).toBeVisible();
  }
}

const help = (page: Page) => page.getByRole('dialog', { name: 'Controls' });
const view = (page: Page) => page.evaluate(() => window.monsoonChart!.view());
const clock = (page: Page) => page.evaluate(() => window.monsoonChart!.clock());

async function sized({ page }: Game): Promise<Page> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function onChart(page: Page): Promise<void> {
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
}

/** A point on the window in the open sea south-west of India. */
async function atSea(page: Page): Promise<{ x: number; y: number }> {
  const at = await page.evaluate(() => window.monsoonChart!.project({ longitude: 70, latitude: 6 }));
  const box = (await page.locator('.chart-map').boundingBox())!;
  return { x: box.x + (at.x * box.width) / MAP_WIDTH, y: box.y + (at.y * box.width) / MAP_WIDTH };
}

/** Presses every key a control names and sees what it does. One for each line of the help. */
const CHECKS: Record<string, (game: Game) => Promise<void>> = {
  async propose({ page }) {
    const { x, y } = await atSea(page);
    await page.mouse.click(x, y);
    await expect(page.locator('#proposal-destination')).toBeVisible();
  },
  async sail({ page }) {
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.monsoonChart!.state().course !== null)).toBe(true);
  },
  async pause({ page }) {
    await page.keyboard.press(' ');
    expect((await clock(page)).paused).toBe(true);
    await page.keyboard.press(' ');
    expect((await clock(page)).paused).toBe(false);
    await page.keyboard.press(' ');
  },
  async speeds({ page }) {
    for (const [i, speed] of [...world.config.speedSettings.entries()].reverse()) {
      await page.keyboard.press(String(i + 1));
      expect((await clock(page)).speed).toBe(speed);
    }
  },
  async follow({ page }) {
    for (const [key, on] of [['Home', true], ['Home', false]] as const) {
      await page.keyboard.press(key);
      expect((await clock(page)).following).toBe(on);
    }
  },
  async zoom({ page }) {
    const from = (await view(page)).ppd;
    await page.keyboard.press('+');
    expect((await view(page)).ppd).toBeGreaterThan(from);
    // The minus sign itself, which Playwright has no key for.
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '−' })));
    expect((await view(page)).ppd).toBeCloseTo(from);
    await page.keyboard.press('=');
    await page.keyboard.press('-');
    expect((await view(page)).ppd).toBeCloseTo(from);
  },
  async arrows({ page }) {
    // Looked at closely, so that there is somewhere to move to.
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('+');
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      const before = await view(page);
      await page.keyboard.press(key);
      expect(await view(page), key).not.toEqual(before);
    }
  },
  async drag({ page }) {
    const before = await view(page);
    const box = (await page.locator('.chart-map').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 200, y + 100, { steps: 5 });
    await page.mouse.up();
    expect(await view(page)).not.toEqual(before);
  },
  async wheel({ page }) {
    const box = (await page.locator('.chart-map').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const before = (await view(page)).ppd;
    await page.mouse.wheel(0, 300);
    await expect.poll(async () => (await view(page)).ppd).toBeLessThan(before);
  },
  async whole({ page }) {
    await page.keyboard.press('+');
    const closer = (await view(page)).ppd;
    await page.keyboard.press('0');
    expect((await view(page)).ppd).toBeLessThan(closer);
  },
  async backToShip({ page }) {
    await page.keyboard.press('Escape');
    await expect(page.locator('.sea-screen')).toBeVisible();
  },
  async settlements({ page }) {
    // Off Barawa, which has been sighted: its huts on the chart propose a course there.
    await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, offBarawa()));
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    const ask = button(page, 'Load it');
    if (await ask.isVisible()) await ask.click();
    await chartFromSea(page);
    await onChart(page);
    const { huts } = (await page.evaluate(() => window.monsoonChart!.drawn()!)).settlements.find((each) => each.id === 'barawa')!;
    const box = (await page.locator('.chart-map').boundingBox())!;
    const scale = box.width / MAP_WIDTH;
    await page.mouse.click(box.x + (huts.x + huts.width / 2) * scale, box.y + (huts.y + huts.height / 2) * scale);
    await expect(page.locator('#proposal-destination')).toHaveText('To Barawa');
    await page.keyboard.press('Escape');
  },
  async market({ page }) {
    await byKey(page, ['m', 'M'], page.locator('.goods'));
  },
  async tavern({ page }) {
    await byKey(page, ['t', 'T'], page.locator('.tavern'));
  },
  async shipyard({ page }) {
    await byKey(page, ['y', 'Y'], page.locator('.yard'));
  },
  async wait({ page }) {
    await byKey(page, ['w', 'W'], page.locator('.wait'));
  },
  async calendar({ page }) {
    await byKey(page, ['c', 'C'], page.locator('.calendar-view'));
  },
  async save({ page }) {
    await byKey(page, ['F5'], page.getByRole('heading', { name: 'Save', exact: true }));
  },
  async load({ page }) {
    await byKey(page, ['F9'], page.getByRole('heading', { name: 'Load', exact: true }));
  },
  async sleep({ page }) {
    const step = () => page.evaluate(() => window.monsoonGame!.state()!.step);
    const before = await step();
    await page.keyboard.press('d');
    await expect.poll(step).toBe(before + world.config.stepsPerDay);
  },
  async setSail({ page }) {
    await page.keyboard.press('s');
    await expect(page.locator('.sea-screen')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Market')).toBeVisible();
  },
  async audience({ page }) {
    for (const key of ['a', 'A']) {
      await page.keyboard.press(key);
      await expect(page.locator('#standing')).toBeVisible();
      await page.keyboard.press('Escape');
    }
  },
  async favours({ page }) {
    // A debt is enough for the list to be in the menu.
    const state = newState(world, 1);
    state.patrons['aden']!.debt = 100;
    await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, state));
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    await button(page, 'Load it').click();
    for (const key of ['f', 'F']) {
      await page.keyboard.press(key);
      await expect(page.locator('.favours-view')).toBeVisible();
      await page.keyboard.press('Escape');
    }
  },
  async retire({ page }) {
    for (const key of ['r', 'R']) {
      await page.keyboard.press(key);
      await expect(page.getByRole('heading', { name: 'Retire from the sea?' })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  },
  async choose({ page }) {
    await button(page, 'Market').click();
    const chosen = page.locator('.goods tbody tr[aria-selected="true"]');
    await expect(chosen).toHaveAttribute('id', `good-${world.goods[0]!.id}`);
    await page.keyboard.press('ArrowDown');
    await expect(chosen).toHaveAttribute('id', `good-${world.goods[1]!.id}`);
    await page.keyboard.press('ArrowUp');
    await expect(chosen).toHaveAttribute('id', `good-${world.goods[0]!.id}`);
    await page.keyboard.press('Escape');
  },
  async ledger({ page }) {
    await page.keyboard.press('l');
    await button(page, 'I\u2019m selling').click();
    await expect(button(page, 'I\u2019m selling')).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Pepper').click();
    await expect(page.locator('.ledger-page')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.ledger')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Market')).toBeVisible();
    await expect(page.locator('.ledger-view')).toHaveCount(0);
  },
  async leave({ page }) {
    for (const name of ['Market', 'Tavern', 'Shipyard', 'Wait for the wind', 'Wind calendar', 'Ledger', 'Save', 'Load']) {
      await button(page, name).click();
      await page.keyboard.press('Escape');
      await expect(button(page, 'Market')).toBeVisible();
    }
  },
  async focus({ page }) {
    await button(page, 'Market').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Audience' })).toBeFocused();
  },
  async press({ page }) {
    for (const key of ['Enter', ' ']) {
      await button(page, 'Tavern').focus();
      await page.keyboard.press(key);
      await expect(page.getByRole('heading', { name: /tavern/ })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  },
  async help({ page }) {
    await page.keyboard.press('F1');
    await expect(help(page)).toBeVisible();
    await page.keyboard.press('F1');
    await expect(help(page)).toHaveCount(1);
    await button(page, 'Close').click();
    await expect(help(page)).toHaveCount(0);
  },
  async close({ page }) {
    await page.keyboard.press('F1');
    await page.keyboard.press('Escape');
    await expect(help(page)).toHaveCount(0);
    await button(page, 'Title').click();
    await button(page, 'New game').click();
    await page.keyboard.press('Escape');
    await expect(button(page, 'New game')).toBeVisible();
  },
  async fullScreen({ app }) {
    const full = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFullScreen());
    for (const to of [true, false]) {
      // Sent through Electron: a key pressed by Playwright does not reach the main process.
      await app!.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' }));
      await expect.poll(full).toBe(to);
    }
  },
};

test('every control the help lists does what it says', async ({ open }) => {
  const game = await open(QUERY);
  const page = await sized(game);
  const listed = HELP.flatMap((group) => group.entries).filter((entry) => game.app !== null || !entry.appOnly);
  expect(listed.filter((entry) => !(entry.id in CHECKS))).toEqual([]);

  await button(page, 'New game').click();
  await button(page, 'Begin').click();
  const inPort = ['In port', 'Port, sea and chart'];
  await openPlanningChart(page);
  await onChart(page);
  for (const { id } of HELP[0]!.entries) {
    await CHECKS[id]!(game);
    // A course sailed goes to the sailing view; these are the planning chart's controls.
    if (await page.locator('.sea-screen').count()) await chartFromSea(page);
    await onChart(page);
  }
  // Back to a ship in port for the rest.
  await page.goto(game.app ? `app://monsoon/index.html?screen=port&${QUERY}` : `/?screen=port&${QUERY}`);
  for (const group of HELP.filter((each) => inPort.includes(each.group))) {
    for (const { id } of group.entries.filter((entry) => listed.includes(entry))) await CHECKS[id]!(game);
  }
});

test('the help opens from its buttons, and lists full screen only in the app', async ({ open }) => {
  const game = await open(QUERY);
  const page = await sized(game);
  // Opened by the keys, so that the focus has a button to come back to on the sea screens too.
  const check = async () => {
    await button(page, 'Help').focus();
    await page.keyboard.press('Enter');
    await expect(help(page)).toBeVisible();
    await expect(page.locator('#help-fullScreen')).toHaveCount(game.app ? 1 : 0);
    await expect(help(page).locator('.help-note')
      .filter({ hasText: 'Each good is sold only in the ports it comes from, and every city buys all of them.' })).toBeVisible();
    // The group says where its keys work, and does not claim that they work anywhere.
    await expect(help(page).getByRole('heading', { name: 'Port, sea and chart' })).toBeVisible();
    await expect(help(page).getByRole('heading', { name: 'Anywhere' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(help(page)).toHaveCount(0);
    await expect(button(page, 'Help')).toBeFocused();
  };
  await check();
  await button(page, 'New game').click();
  await button(page, 'Begin').click();
  await check();
  await openPlanningChart(page);
  await check();
  await button(page, 'Help').click();
  await expect(page.locator('#help-hull'))
    .toHaveText('Gales at sea and a closed coast in its season damage the hull. A shipyard in port mends it.');
});

test('the help’s Close button stands as far from the lower edge as from the side', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await button(page, 'Help').click();
  const card = (await help(page).boundingBox())!;
  const close = (await button(page, 'Close').boundingBox())!;
  const side = close.x - card.x;
  expect(card.y + card.height - (close.y + close.height)).toBeCloseTo(side, 0);
});

test('over the chart the help stops the days, and gives them back', async ({ open }) => {
  const page = await sized(await open(`screen=chart&${QUERY}`));
  await onChart(page);
  const { x, y } = await atSea(page);
  await page.mouse.click(x, y);
  await sailAndReturn(page);
  await page.keyboard.press('4');
  const step = () => page.evaluate(() => window.monsoonChart!.state().step);
  await expect.poll(step).toBeGreaterThan(0);
  for (const cover of [null, 'Wind calendar']) {
    if (cover !== null) await button(page, cover).click();
    await page.keyboard.press('F1');
    await expect(help(page)).toBeVisible();
    expect((await clock(page)).paused).toBe(true);
    const stopped = await step();
    // Keys meant for the chart do nothing behind the help.
    await page.keyboard.press('1');
    await page.waitForTimeout(1200);
    expect(await step()).toBe(stopped);
    await page.keyboard.press('Escape');
    if (cover !== null) {
      await expect(page.locator('.calendar-view')).toBeVisible();
      await page.keyboard.press('Escape');
    }
    expect(await clock(page)).toMatchObject({ paused: false, speed: 8 });
    await expect.poll(step).toBeGreaterThan(stopped);
  }
});
