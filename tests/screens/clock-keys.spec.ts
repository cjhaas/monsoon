// Space, the clock and the course card, on the sailing view and the planning chart.

import type { Page } from '@playwright/test';
import { testWorld } from '../rules/helpers';
import { expect, test, type Game } from './fixtures';
import { loadGame, ready, underHeading } from './sea-states';
import { chartFromSea } from './to-chart';

const world = testWorld();
const goa = world.ports.find((port) => port.id === 'goa')!;

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const clock = (page: Page) => page.evaluate(() => window.monsoonChart!.clock());
const step = (page: Page) => page.evaluate(() => window.monsoonChart!.state().step);
const course = (page: Page) => page.evaluate(() => window.monsoonChart!.state().course);
const paused = async (page: Page) => (await clock(page)).paused;

type View = 'sea' | 'chart';
const VIEWS = [['sea', 'Back to the ship'], ['chart', 'Back to the chart']] as const;

/** A few days out of Calicut with Goa in sight, on one view or the other, the clock stopped. */
async function at(open: (query: string) => Promise<Game>, view: View): Promise<Page> {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await loadGame(page, underHeading(72.6, 14.6, 250));
  await ready(page);
  if (view === 'chart') {
    await chartFromSea(page);
    await ready(page);
  }
  expect(await paused(page)).toBe(true);
  return page;
}

/** Proposes the course to Goa: by the city's name at sea, by the town on the chart. */
async function propose(page: Page, view: View): Promise<void> {
  if (view === 'sea') await button(page, 'Make for Goa').click();
  else {
    const found = await page.evaluate((position) => window.monsoonChart!.project(position), goa);
    const box = (await page.locator('.chart-map').boundingBox())!;
    const scale = box.width / (await page.locator('.chart-map').evaluate((map) => (map as HTMLElement).offsetWidth));
    await page.mouse.click(box.x + found.x * scale, box.y + found.y * scale);
  }
  await expect(page.locator('#proposal-destination')).toHaveText('To Goa');
}

async function spaceOn(page: Page, name: string): Promise<void> {
  await button(page, name).focus();
  await page.keyboard.press('Space');
}

/** The words of the button that has the focus, or null if none has. */
const focusedButton = (page: Page) =>
  page.evaluate(() => (document.activeElement instanceof HTMLButtonElement ? document.activeElement.textContent : null));

/** On the way to Goa on the sailing view, the clock going. */
async function sailing(page: Page): Promise<void> {
  await expect(page.locator('.sea-screen')).toBeVisible();
  await expect(page.locator('#proposal-destination')).toHaveCount(0);
  expect((await course(page))!.destinationPort).toBe('goa');
  expect(await paused(page)).toBe(false);
}

// The keys open a card only where there is a button for a city: on the sailing view.
test('sea: a card opened by the keys has the focus on "Sail this course", and Space presses it', async ({ open }) => {
  const page = await at(open, 'sea');
  await button(page, 'Make for Goa').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Sail this course')).toBeFocused();
  await page.keyboard.press('Space');
  await sailing(page);
});

test('sea: a card opened by Space on a city takes the focus too', async ({ open }) => {
  const page = await at(open, 'sea');
  await spaceOn(page, 'Make for Goa');
  await expect(button(page, 'Sail this course')).toBeFocused();
  expect(await course(page)).toBeNull();
});

// On the chart a card is opened only by the map, so the keys reach its button by Tab.
test('chart: Space presses "Sail this course" once the keys have reached it', async ({ open }) => {
  const page = await at(open, 'chart');
  await propose(page, 'chart');
  for (let i = 0; i < 30 && await focusedButton(page) !== 'Sail this course'; i += 1) await page.keyboard.press('Tab');
  await expect(button(page, 'Sail this course')).toBeFocused();
  await page.keyboard.press('Space');
  await sailing(page);
});

for (const [view] of VIEWS) {
  test(`${view}: the help says when Space sails a course proposed`, async ({ open }) => {
    const page = await at(open, view);
    await page.keyboard.press('F1');
    await expect(page.locator('#help-sail')).toHaveText('Sail the course proposed; so does Space if its button is marked');
  });
}

for (const [view, back] of VIEWS) {
  test(`${view}: Space presses the buttons of the ledger and the other covers`, async ({ open }) => {
    const page = await at(open, view);
    await page.keyboard.press('Space');
    expect(await paused(page)).toBe(false);

    await button(page, 'Ledger').click();
    await spaceOn(page, 'I\u2019m selling');
    await expect(button(page, 'I\u2019m selling')).toHaveAttribute('aria-pressed', 'true');
    await spaceOn(page, 'Pepper');
    await expect(page.locator('.ledger-page')).toBeVisible();
    await spaceOn(page, 'All prices');
    await expect(page.locator('.ledger')).toBeVisible();
    await spaceOn(page, back);
    await expect(page.locator('.ledger-view')).toHaveCount(0);
    expect(await paused(page)).toBe(false);

    await button(page, 'Wind calendar').click();
    await expect(button(page, back)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.locator('.calendar-view')).toHaveCount(0);
    expect(await paused(page)).toBe(false);
  });

  test(`${view}: Space presses a button reached by the keys, and is the clock\u2019s after a click`, async ({ open }) => {
    const page = await at(open, view);
    await page.keyboard.press('Space');

    // A click leaves no button holding the focus.
    await button(page, /4\u00d7$/).click();
    await page.keyboard.press('Space');
    expect(await clock(page)).toMatchObject({ paused: true, speed: 4 });
    await page.keyboard.press('Space');
    expect(await paused(page)).toBe(false);

    // Nor does a cover opened and closed by the mouse give the focus to the button that opened it.
    await button(page, 'Ledger').click();
    await button(page, back).click();
    await page.keyboard.press('Space');
    await expect(page.locator('.ledger-view')).toHaveCount(0);
    expect(await paused(page)).toBe(true);

    // By the keys, Space presses the button, and the focus comes back to it.
    await spaceOn(page, 'Ledger');
    await expect(page.locator('.ledger-view')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Ledger')).toBeFocused();
    await spaceOn(page, 'Wind calendar');
    await expect(page.locator('.calendar-view')).toBeVisible();
  });

  test(`${view}: while a course card is open the clock stands, and Cancel gives it back`, async ({ open }) => {
    const page = await at(open, view);
    await page.keyboard.press('Space');
    await propose(page, view);
    expect(await paused(page)).toBe(true);
    const held = await step(page);

    // Space after a click, which leaves the focus nowhere; then the rest.
    await expect(button(page, 'Sail this course')).not.toBeFocused();
    await page.keyboard.press('Space');
    expect(await paused(page)).toBe(true);
    await button(page, /Pause/).click();
    expect(await paused(page)).toBe(true);
    for (const key of ['1', '2', '3', '4']) await page.keyboard.press(key);
    await page.waitForTimeout(1200);
    expect(await step(page)).toBe(held);
    expect(await paused(page)).toBe(true);

    await page.keyboard.press('Escape');
    await expect(page.locator('#proposal-destination')).toHaveCount(0);
    expect(await paused(page)).toBe(false);

    // A clock that was stopped stays stopped.
    await page.keyboard.press('Space');
    await propose(page, view);
    await button(page, 'Cancel').click();
    expect(await paused(page)).toBe(true);
  });

  test(`${view}: a card opened by a click takes no focus: Space does nothing, Enter sails, Escape cancels`, async ({ open }) => {
    const page = await at(open, view);
    await propose(page, view);
    expect(await focusedButton(page)).toBeNull();
    await page.keyboard.press('Space');
    expect(await course(page)).toBeNull();
    expect(await paused(page)).toBe(true);
    await expect(page.locator('#proposal-destination')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#proposal-destination')).toHaveCount(0);

    await propose(page, view);
    await page.keyboard.press('Enter');
    await sailing(page);
  });

  test(`${view}: "Sail this course", clicked, sets the clock going`, async ({ open }) => {
    const page = await at(open, view);
    await propose(page, view);
    await button(page, 'Sail this course').click();
    await sailing(page);
  });

  test(`${view}: a game loaded over it while the clock runs waits paused`, async ({ open }) => {
    const page = await at(open, view);
    await page.keyboard.press('Space');
    expect(await paused(page)).toBe(false);
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    await button(page, 'Load it').click();
    await expect(page.locator('.sea-screen')).toBeVisible();
    await ready(page);
    expect(await paused(page)).toBe(true);
    const held = await step(page);
    await page.waitForTimeout(1200);
    expect(await step(page)).toBe(held);
  });
}

for (const [view] of VIEWS) {
  test(`${view}: a game loaded while a course card is open waits paused, the card gone`, async ({ open }) => {
    const page = await at(open, view);
    await page.keyboard.press('Space');
    await propose(page, view);
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    await button(page, 'Load it').click();
    await expect(page.locator('.sea-screen')).toBeVisible();
    await ready(page);
    await expect(page.locator('#proposal-destination')).toHaveCount(0);
    expect(await paused(page)).toBe(true);
    const held = await step(page);
    await page.waitForTimeout(1200);
    expect(await step(page)).toBe(held);
  });
}

test('a card left behind for the chart gives the clock back', async ({ open }) => {
  const page = await at(open, 'sea');
  await page.keyboard.press('Space');
  await propose(page, 'sea');
  await button(page, 'Chart').click();
  await expect(page.locator('.chart-panel')).toBeVisible();
  expect(await paused(page)).toBe(false);
});
