// The ledger: the switch, the grid, a good's page, and the ways in and out.

import type { Page } from '@playwright/test';
import { loadSlot } from './career-states';
import { expect, test, type Game } from './fixtures';
import { onePort, threePorts, twelvePorts } from './ledger-states';
import { fits } from './patron-states';
import { loadGame, ready, underHeading } from './sea-states';
import { holdTextFloor } from './text-floor';
import { chartFromSea } from './to-chart';
import type { GameState } from '../../src/sim';
import { testWorld } from '../rules/helpers';

const world = testWorld();
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

async function sized({ page }: Game): Promise<Page> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  return page;
}

async function at(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await sized(await open('screen=port&debug=1&seed=1'));
  await loadSlot(page, state);
  await button(page, 'Ledger').click();
  await expect(page.locator('.ledger-view')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function sound(page: Page, state: string): Promise<void> {
  await fits(page);
  await holdTextFloor(page, state);
}

const cells = (page: Page) => page.locator('.ledger tbody td[class*="good-"]').allTextContents();
const pressed = (page: Page, name: string) => expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
const listed = (page: Page, id: string) =>
  page.locator(`#${id} li`).evaluateAll((rows) => rows.map((row) => row.getAttribute('data-port')));

test('the switch changes every cell and the hint', async ({ open }) => {
  const page = await at(open, threePorts());
  await button(page, 'I\u2019m selling').click();
  await pressed(page, 'I\u2019m selling');
  await expect(page.locator('#ledger-hint')).toContainText('What each port pays you.');
  const selling = await cells(page);
  await expect(page.locator('#ledger-aden .good-pepper')).toHaveText('\u25b2 233');
  await expect(page.locator('#ledger-goa .good-pepper')).toHaveText('92');

  await button(page, 'I\u2019m buying').click();
  await pressed(page, 'I\u2019m buying');
  await expect(button(page, 'I\u2019m selling')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#ledger-hint')).toContainText('What each port charges');
  const buying = await cells(page);
  expect(buying).toHaveLength(27);
  buying.forEach((said, i) => expect(said, `cell ${i}`).not.toBe(selling[i]));
  await expect(page.locator('#ledger-calicut .good-pepper')).toHaveText('\u25bc 90');
  // Aden sells no pepper: an empty cell, named.
  const unsold = page.locator('#ledger-aden .good-pepper');
  await expect(unsold).toHaveText('');
  await expect(unsold.getByRole('img', { name: 'not sold' })).toBeVisible();
  await sound(page, 'ledger buying, three ports');
});

test('the best price is bold, arrowed and tinted; with one port nothing is', async ({ open }) => {
  const page = await at(open, threePorts(1));
  const best = page.locator('#ledger-aden .good-pepper');
  await expect(best).toHaveCSS('font-weight', '700');
  await expect(best).toHaveCSS('background-color', 'rgb(235, 174, 98)');
  await expect(page.locator('#ledger-goa .good-pepper')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await button(page, 'I\u2019m buying').click();
  await expect(page.locator('#ledger-calicut .good-pepper')).toHaveCSS('background-color', 'rgb(143, 169, 228)');

  await button(page, 'Back to port').click();
  await loadSlot(page, onePort(1));
  await button(page, 'Ledger').click();
  await expect(page.locator('.ledger tbody td.best')).toHaveCount(0);
  await expect(page.locator('.ledger tbody [class*="tint-"]')).toHaveCount(0);
  await expect(page.locator('.ledger tbody')).not.toContainText('\u25b2');
  await sound(page, 'ledger selling, one port');
});

test('it opens on selling with cargo aboard, else on buying, and keeps the choice', async ({ open }) => {
  const page = await at(open, threePorts(1));
  await pressed(page, 'I\u2019m selling');
  await button(page, 'Back to port').click();
  await loadSlot(page, threePorts());
  await button(page, 'Ledger').click();
  await pressed(page, 'I\u2019m buying');

  // The choice made holds through a good's page, and through leaving and coming back.
  await button(page, 'I\u2019m selling').click();
  await button(page, 'Pepper').click();
  await button(page, 'All prices').click();
  await pressed(page, 'I\u2019m selling');
  await button(page, 'Back to port').click();
  await button(page, 'Ledger').click();
  await pressed(page, 'I\u2019m selling');
  // A game loaded starts afresh.
  await button(page, 'Back to port').click();
  await loadSlot(page, threePorts());
  await button(page, 'Ledger').click();
  await pressed(page, 'I\u2019m buying');
});

test('a good\u2019s heading opens its page: both lists, the best run and the notes', async ({ open }) => {
  const page = await at(open, threePorts());
  await button(page, 'Pepper').click();
  await expect(page.getByRole('heading', { name: 'Pepper' })).toBeVisible();
  await expect(button(page, /^Pepper/)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#ledger-run')).toHaveText('Best known run: buy in Calicut at 90, sell in Aden at 233. Gains 143 each.');
  expect(await listed(page, 'ledger-sells')).toEqual(['aden', 'goa', 'calicut']);
  expect(await listed(page, 'ledger-buys')).toEqual(['calicut', 'goa']);
  await expect(page.locator('#ledger-sells li').first()).toContainText('\u25b2 233');
  await expect(page.locator('#ledger-sells li').first()).toHaveClass('best');
  await expect(page.locator('#ledger-sells li').first()).toContainText('5 days ago');
  await expect(page.locator('#ledger-buys li').first()).toContainText('\u25bc 90');
  const widths = await page.locator('#ledger-sells .ledger-bar > span').evaluateAll((bars) => bars.map((bar) => (bar as HTMLElement).style.width));
  expect(widths).toEqual(['100%', '39%', '35%']);
  await expect(page.locator('#ledger-choice-pepper')).toContainText('Sells best in Aden, 233');
  await sound(page, 'a good with a run');

  await page.locator('#ledger-choice-cinnamon').click();
  await expect(page.locator('#ledger-run')).toHaveText('No run between the ports you have seen gains anything on this.');
  await sound(page, 'a good with no gain');
  await page.locator('#ledger-choice-gold').click();
  await expect(page.locator('#ledger-run')).toHaveText('No port you have seen sells this yet.');
  await expect(page.locator('#ledger-buys')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Where to buy, cheapest first' })).toHaveCount(0);
  await sound(page, 'a good nobody sells');
});

test('the port the ship is in is tagged here, and old prices old', async ({ open }) => {
  const page = await at(open, threePorts());
  await expect(page.locator('.ledger tbody tr')).toHaveCount(3);
  expect(await page.locator('.ledger tbody tr').evaluateAll((rows) => rows.map((row) => row.id)))
    .toEqual(['ledger-calicut', 'ledger-aden', 'ledger-goa']);
  await expect(page.locator('#ledger-calicut .ledger-tag')).toHaveText(['here']);
  await expect(page.locator('#ledger-aden .ledger-tag')).toHaveCount(0);
  await expect(page.locator('#ledger-goa .ledger-tag')).toHaveText(['old']);
  await expect(page.locator('#ledger-goa .seen')).toContainText(`${world.config.ledgerOldDays + 1} days ago`);
  await button(page, 'Pepper').click();
  await expect(page.locator('#ledger-sells li[data-port="calicut"] .ledger-tag')).toHaveText(['here']);
  await expect(page.locator('#ledger-sells li[data-port="goa"] .ledger-tag')).toHaveText(['old']);
});

test('Escape goes from a good\u2019s page to the grid, and from the grid to port; Tab goes in order', async ({ open }) => {
  const page = await at(open, threePorts());
  await expect(button(page, 'Back to port')).toBeFocused();
  for (const name of ['I\u2019m selling', 'I\u2019m buying', 'Pepper', 'Cinnamon']) {
    await page.keyboard.press('Tab');
    await expect(button(page, name)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('.ledger-page')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ledger-page')).toHaveCount(0);
  await expect(button(page, 'Cinnamon')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
});

test('twelve ports stand on the stage without scrolling; more scroll, by keyboard too', async ({ open }) => {
  const page = await at(open, twelvePorts());
  const scroll = page.locator('.ledger-scroll');
  await expect(page.locator('.ledger tbody tr')).toHaveCount(12);
  for (const way of ['I\u2019m selling', 'I\u2019m buying']) {
    await button(page, way).click();
    expect(await scroll.evaluate((box) => [box.scrollHeight - box.clientHeight, box.scrollWidth - box.clientWidth])).toEqual([0, 0]);
    await expect(scroll).not.toHaveAttribute('tabindex');
    await sound(page, `ledger of twelve ports, ${way}`);
  }
  await button(page, 'Pepper').click();
  for (const list of await page.locator('.ledger-list ol').all()) {
    expect(await list.evaluate((box) => box.scrollHeight - box.clientHeight)).toBe(0);
  }
  await sound(page, 'a good seen in twelve ports');
});

test('a grid too tall for its box is reached by Tab, ringed, and scrolled by the keys', async ({ open }) => {
  const page = await at(open, twelvePorts());
  // As many rows as settlements might add would not fit; a shorter box says the same.
  await page.locator('.ledger-view').evaluate((view) => ((view as HTMLElement).style.height = '500px'));
  await button(page, 'I\u2019m buying').click();
  await page.keyboard.press('Tab');
  const scroll = page.locator('.ledger-scroll');
  await expect(scroll).toBeFocused();
  await expect(scroll).toHaveCSS('outline-style', 'solid');
  await expect(scroll).toHaveCSS('outline-width', '4px');
  await expect(scroll).toHaveCSS('outline-color', 'rgb(200, 50, 30)');
  await page.keyboard.press('PageDown');
  await expect.poll(() => scroll.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
});

test('the line on when the prices were seen stands over the grid and a good\u2019s page', async ({ open }) => {
  const page = await at(open, threePorts());
  const line = page.getByText('Prices as they were when each port was last seen, not as they are today.');
  await expect(line).toBeVisible();
  await button(page, 'Pepper').click();
  await expect(line).toBeVisible();
});

test('looking at the ledger and pressing its switch changes nothing in the game', async ({ open }) => {
  const page = await sized(await open('screen=port&debug=1&seed=1'));
  await loadSlot(page, threePorts());
  const state = () => page.evaluate(() => window.monsoonGame!.state());
  const before = await state();
  await button(page, 'Ledger').click();
  await button(page, 'I\u2019m selling').click();
  expect(await state()).toEqual(before);
  await button(page, 'I\u2019m buying').click();
  await button(page, 'Pepper').click();
  expect(await state()).toEqual(before);
});

/** Points across the help card at which something else is on top. */
const coveringHelp = (page: Page) => page.evaluate(() => {
  const card = document.querySelector('.help')!;
  // What lies under a cover is inert, which a search by point passes over; it is painted all the same.
  const inert = [...document.querySelectorAll<HTMLElement>('[inert]')];
  inert.forEach((each) => (each.inert = false));
  const box = card.getBoundingClientRect();
  const found = new Set<string>();
  for (let y = box.top + 10; y < box.bottom - 10; y += 8) {
    for (let x = box.left + 10; x < box.right - 10; x += 40) {
      const top = document.elementFromPoint(x, y)!;
      if (!card.contains(top)) found.add(`${top.tagName} ${top.textContent!.slice(0, 20)}`);
    }
  }
  inert.forEach((each) => (each.inert = true));
  return [...found];
});

test('the help lies over everything in the ledger, in port and at sea', async ({ open }) => {
  const page = await at(open, twelvePorts());
  await page.keyboard.press('F1');
  await expect(page.locator('.help')).toBeVisible();
  expect(await coveringHelp(page)).toEqual([]);
  await expect(page.locator('#help-ledger')).toContainText('a good\u2019s heading opens its page, Esc goes back');
  await expect(page.locator('#help-press')).toHaveText('Press the button marked');
  await page.keyboard.press('Escape');
  await button(page, 'Back to port').click();
  await loadSlot(page, threePorts());
  await button(page, 'Set sail').click();
  await ready(page);
  await button(page, 'Ledger').click();
  await page.keyboard.press('F1');
  await expect(page.locator('.help')).toBeVisible();
  expect(await coveringHelp(page)).toEqual([]);
  await expect(page.locator('#help-pause')).toHaveText('Pause and go on, unless a course is proposed');
});

test('the rings are clear of the words and of each other, and the left column is under the title', async ({ open }) => {
  const page = await at(open, threePorts());
  // Room on both sides of a heading's word for the ring drawn at the button's edge.
  const room = await page.locator('.ledger-good-head').evaluateAll((heads) => heads.map((head) => {
    const words = document.createRange();
    words.selectNodeContents(head);
    const [outer, inner] = [head.getBoundingClientRect(), words.getBoundingClientRect()];
    return Math.min(inner.left - outer.left, outer.right - inner.right);
  }));
  expect(Math.min(...room)).toBeGreaterThanOrEqual(5);
  await button(page, 'Pepper').click();
  const all = (await button(page, 'All prices').boundingBox())!;
  const chosen = (await page.locator('#ledger-choice-pepper').boundingBox())!;
  const title = (await page.getByRole('heading', { name: 'Ledger' }).boundingBox())!;
  // The ring stands 4px off and is 4px wide.
  expect(chosen.y - (all.y + all.height)).toBeGreaterThan(8);
  expect(Math.abs(all.x - title.x)).toBeLessThan(1);
});

test('from the sailing view the ledger stops the clock and gives it back', async ({ open }) => {
  const page = await sized(await open('screen=port&debug=1&seed=1'));
  await loadGame(page, underHeading(68, 11, 250));
  await ready(page);
  const clock = () => page.evaluate(() => window.monsoonChart!.clock());
  const step = () => page.evaluate(() => window.monsoonGame!.state()!.step);
  await page.keyboard.press('2');
  await page.keyboard.press(' ');
  expect((await clock()).paused).toBe(false);

  await button(page, 'Ledger').focus();
  await page.keyboard.press('Enter');
  expect((await clock()).paused).toBe(true);
  const held = await step();
  await page.waitForTimeout(1600);
  expect(await step()).toBe(held);
  await expect(page.locator('.ledger-tag.here')).toHaveCount(0);
  await sound(page, 'the ledger at sea');
  await button(page, 'Pepper').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ledger')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ledger-view')).toHaveCount(0);
  expect(await clock()).toMatchObject({ paused: false, speed: 2 });
  await expect(button(page, 'Ledger')).toBeFocused();

  // By the button, and a clock that was paused stays so. Space is the clock's once no button has the focus.
  await button(page, 'Ledger').blur();
  await page.keyboard.press(' ');
  await button(page, 'Ledger').click();
  await button(page, 'Back to the ship').click();
  await expect(page.locator('.ledger-view')).toHaveCount(0);
  expect((await clock()).paused).toBe(true);
});

test('the planning chart opens the ledger too', async ({ open }) => {
  const page = await sized(await open('screen=port&debug=1&seed=1'));
  await loadGame(page, underHeading(68, 11, 250));
  await chartFromSea(page);
  await button(page, 'Ledger').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ledger tbody tr')).toHaveCount(1);
  await button(page, 'Back to the chart').click();
  await expect(page.locator('.chart-panel')).toBeVisible();
  await expect(button(page, 'Ledger')).toBeFocused();
});
