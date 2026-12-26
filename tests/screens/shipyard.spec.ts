// The shipyard, state by state: the hull and its repair, the ship for sale set against your own,
// each refusal, the yards with nothing to sell, and that all of it fits.

import type { Page } from '@playwright/test';
import { buyShipRefusal, dailyCost, dayNumber, repairQuote, repairRefusal, shipQuote, type GameState } from '../../src/sim';
import { dateWords, silverWords } from '../../src/ui/words';
import { loadSlot } from './career-states';
import { expect, screenshot, test, type Game } from './fixtures';
import { button, captain, fits, sized, world } from './patron-states';
import {
  boundWithDamage, crowdedYard, damagedHull, favoredHere, fullestYard, largerForSale, ownMerchantman,
  repairPastTheCareer, soundHull, tooLittleSilver, tooManyCrew, tooMuchCargo, tooMuchWithEnvoy,
} from './shipyard-states';
import { holdTextFloor } from './text-floor';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const today = (state: GameState) => dayNumber(state, world);
const repair = (page: Page) => button(page, /^Repair/);
const all = (page: Page) => button(page, 'All');
const count = (page: Page) => page.getByRole('textbox', { name: 'Points of hull to repair' });
const buyMtepe = (page: Page) => page.locator('#sale-mtepe button');
const figure = (page: Page, card: string, fact: string) => page.locator(`#${card} [data-fact="${fact}"] .ship-figure`);
const compared = (page: Page, fact: string) => page.locator(`#sale-mtepe [data-fact="${fact}"] .ship-compared`);
const numbers = async (page: Page, selector: string) =>
  [...(await page.locator(selector).textContent())!.matchAll(/\d[\d,]*/g)].map((found) => Number(found[0].replaceAll(',', '')));
/** How far the hull bar\u2019s fill reaches, as a share of the whole. */
const hullFill = (page: Page) => page.locator('.yard .bar-part').evaluate((part) =>
  Math.round(Number.parseFloat((part as HTMLElement).style.width) * 100) / 10_000);

/** A port with this state loaded, and then its shipyard. */
async function at(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await sized(await open(`screen=port&${QUERY}`));
  await enter(page, state);
  return page;
}

async function enter(page: Page, state: GameState): Promise<void> {
  await loadSlot(page, state);
  await button(page, 'Shipyard').click();
  await expect(page.locator('.yard')).toBeVisible();
}

/** A button\u2019s words stand on one line. */
const linesOf = (page: Page, selector: string) => page.locator(selector).evaluate((made) => {
  const words = document.createRange();
  words.selectNodeContents(made);
  return new Set([...words.getClientRects()].map((found) => Math.round(found.top))).size;
});
const sellHere = (page: Page, ship: string) => page.evaluate((id) => window.monsoonGame!.sellHere(id), ship);

async function sound(page: Page, state: string): Promise<void> {
  await fits(page);
  await holdTextFloor(page, state);
}

test('a sound hull: the place, both ships, and nothing to repair', async ({ open }) => {
  const page = await at(open, soundHull());
  const state = await stateOf(page);
  await expect(page.locator('.side-port')).toHaveText('Kilwa');
  await expect(page.getByRole('heading', { name: 'The shipyard' })).toBeVisible();
  await expect(page.locator('.side-panel [data-emblem="shipyard"]')).toBeVisible();
  await expect(page.locator('.side-panel #date')).toHaveText(dateWords(world, today(state)));
  await expect(page.locator('#silver')).toHaveText('5,000');
  await expect(page.locator('#own-sanbuq .ship-tag')).toHaveText('Your ship');
  await expect(page.locator('#own-sanbuq h3')).toHaveText('Sanbuq');
  await expect(page.locator('#own-sanbuq .ship-figure')).toHaveText(
    ['60 units', '190 km a day', 'about a quarter of that', 'needs 12, holds 20', '100 points']);
  await expect(page.locator('#own-sanbuq .ship-compared')).toHaveCount(0);
  await expect(page.locator('#hull')).toHaveText('Hull 100 of 100 points');
  expect(await hullFill(page)).toBe(1);
  await expect(page.locator('#sound')).toHaveText('Sound. Nothing to repair.');
  for (const hidden of [repair(page), all(page), count(page), page.locator('#quote'), page.locator('#why-repair')]) {
    await expect(hidden).toBeHidden();
  }
  await expect(page.locator('#favored')).toBeHidden();
  await expect(button(page, 'Back to port')).toBeFocused();
  await sound(page, 'sound hull');
  await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
});

test('a smaller ship for sale: each difference, and what you receive', async ({ open }) => {
  const page = await at(open, soundHull());
  const quote = shipQuote(world, await stateOf(page), 'mtepe');
  await expect(page.locator('#sale-mtepe .ship-tag')).toHaveText('For sale');
  await expect(page.locator('#sale-mtepe .ship-figure')).toHaveText(
    ['30 units', '155 km a day', 'about a fifth of that', 'needs 6, holds 12', '60 points']);
  await expect(page.locator('#sale-mtepe .ship-compared')).toHaveText([
    '▼ 30 fewer than yours', '▼ 35 km a day slower', '▼ slower than yours', 'needs 6 fewer, holds 8 fewer',
    '▼ 40 fewer than yours',
  ]);
  await expect(compared(page, 'hold')).toHaveAttribute('data-way', 'worse');
  await expect(page.locator('#sale-mtepe .sum-part .caps-label')).toHaveText(['Yours fetches', 'Price', 'You receive']);
  await expect(page.locator('#sale-mtepe .sum-figure')).toHaveText(
    [quote.tradeIn.toLocaleString('en-GB'), quote.price.toLocaleString('en-GB'), silverWords(quote.net)]);
  await expect(buyMtepe(page)).toHaveText(`Buy this ship: you receive ${silverWords(quote.net)}`);
  // The box of silver to receive is marked as such, in green.
  await expect(page.locator('#result-mtepe')).toHaveClass(/(^| )receive( |$)/);
  await expect(page.locator('#result-mtepe .sum-figure')).toHaveCSS('color', 'rgb(31, 107, 74)');
  await expect(buyMtepe(page)).toBeEnabled();
  await expect(page.locator('#why-buy-mtepe')).toBeHidden();
  await screenshot(page, 'shipyard-kilwa');

  await buyMtepe(page).click();
  const after = await stateOf(page);
  expect([after.ship.type, after.silver]).toEqual(['mtepe', 5000 + quote.net]);
  await expect(page.locator('#message')).toHaveText(`You bought the Mtepe and received ${silverWords(quote.net)}.`);
  await expect(page.locator('#message')).toHaveAttribute('role', 'status');
  await expect(page.locator('#silver')).toHaveText(after.silver.toLocaleString('en-GB'));
  await expect(page.locator('#own-mtepe h3')).toHaveText('Mtepe');
  await expect(page.locator('#sale-mtepe')).toHaveCount(0);
  await expect(page.locator('#none-sold')).toHaveText('No ships are sold here that you do not already own.');
  await expect(button(page, 'Back to port')).toBeFocused();
});

test('a larger ship with a long name: what is to pay, bought by keys', async ({ open }) => {
  const page = await at(open, largerForSale());
  const quote = shipQuote(world, await stateOf(page), 'gujarati-merchantman');
  const card = page.locator('#sale-gujarati-merchantman');
  await expect(card.locator('h3')).toHaveText('Large Gujarati merchantman');
  // The long name stays on one line, within its card.
  const name = await card.locator('h3').evaluate((made) => ({
    lines: Math.round(made.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(made).lineHeight)),
    spills: made.scrollWidth > made.clientWidth,
  }));
  expect(name).toEqual({ lines: 1, spills: false });
  await expect(card.locator('.ship-compared')).toHaveText([
    '▲ 140 more than yours', '▼ 20 km a day slower', '▼ slower than yours', 'needs 12 more, holds 20 more',
    '▲ 60 more than yours',
  ]);
  await expect(card.locator('[data-fact="hold"] .ship-compared')).toHaveAttribute('data-way', 'better');
  await expect(card.locator('.sum-part .caps-label')).toHaveText(['Price', 'Yours fetches', 'To pay']);
  await expect(card.locator('.sum-figure')).toHaveText(
    [quote.price.toLocaleString('en-GB'), quote.tradeIn.toLocaleString('en-GB'), silverWords(-quote.net)]);
  await expect(card.locator('.sum-result')).not.toHaveClass(/(^| )receive( |$)/);
  const buy = card.locator('button');
  await expect(buy).toHaveText(`Buy this ship: pay ${silverWords(-quote.net)}`);
  expect(await linesOf(page, '#sale-gujarati-merchantman button')).toBe(1);
  await sound(page, 'larger ship for sale');
  await buy.focus();
  await page.keyboard.press('Enter');
  expect((await stateOf(page)).ship.type).toBe('gujarati-merchantman');
  await expect(page.locator('#message')).toHaveText(
    `You bought the Large Gujarati merchantman and paid ${silverWords(-quote.net)}.`);
  await expect(button(page, 'Back to port')).toBeFocused();
});

test('the smaller ship is bought by keys', async ({ open }) => {
  const page = await at(open, soundHull());
  const { net } = shipQuote(world, await stateOf(page), 'mtepe');
  await page.keyboard.press('Shift+Tab');
  await expect(buyMtepe(page)).toBeFocused();
  await page.keyboard.press('Enter');
  expect((await stateOf(page)).ship.type).toBe('mtepe');
  await expect(page.locator('#message')).toHaveText(`You bought the Mtepe and received ${silverWords(net)}.`);
  await expect(button(page, 'Back to port')).toBeFocused();
});

test('the larger ship is bought by mouse', async ({ open }) => {
  const page = await at(open, largerForSale());
  const { net } = shipQuote(world, await stateOf(page), 'gujarati-merchantman');
  await page.locator('#sale-gujarati-merchantman button').click();
  const after = await stateOf(page);
  expect([after.ship.type, after.silver]).toEqual(['gujarati-merchantman', 20_000 + net]);
  await expect(button(page, 'Back to port')).toBeFocused();
});

test('two ships for sale both fit, and each can be bought', async ({ open }) => {
  const page = await at(open, crowdedYard());
  await sellHere(page, 'gujarati-merchantman');
  await expect(page.locator('.yard-sales .ship-card')).toHaveCount(2);
  await repair(page).click();
  for (const id of ['message', 'favored', 'why-buy-mtepe', 'why-buy-gujarati-merchantman']) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  for (const ship of ['mtepe', 'gujarati-merchantman']) expect(await linesOf(page, `#sale-${ship} button`)).toBe(1);
  await sound(page, 'two ships for sale, both refused');

  for (const ship of ['mtepe', 'gujarati-merchantman']) {
    await button(page, 'Back to port').click();
    await enter(page, captain('kilwa', 20_000));
    await sound(page, 'two ships for sale');
    await page.locator(`#sale-${ship} button`).click();
    expect((await stateOf(page)).ship.type).toBe(ship);
  }
});

test('with the larger ship yours, the differences go the other way', async ({ open }) => {
  const page = await at(open, ownMerchantman());
  await expect(page.locator('#own-gujarati-merchantman h3')).toHaveText('Large Gujarati merchantman');
  await expect(page.locator('#sale-mtepe .ship-compared')).toHaveText([
    '▼ 170 fewer than yours', '▼ 15 km a day slower', '▲ faster than yours', 'needs 18 fewer, holds 28 fewer',
    '▼ 100 fewer than yours',
  ]);
  await expect(compared(page, 'windward')).toHaveAttribute('data-way', 'better');
  await sound(page, 'your own long name');
});

test('a damaged hull is repaired in part and then in full, by mouse', async ({ open }) => {
  const page = await at(open, damagedHull());
  await expect(page.locator('#hull')).toHaveText('Hull 64 of 100 points. 36 to repair.');
  expect(await hullFill(page)).toBe(0.64);
  await expect(page.locator('#sound')).toBeHidden();
  await expect(repair(page)).toBeFocused();
  await sound(page, 'damaged hull');
  for (let step = 0; step < 9; step += 1) await button(page, 'One more: Points of hull to repair').click();
  let before = await stateOf(page);
  let quote = repairQuote(world, before, 10);
  await expect(repair(page)).toHaveText(`Repair 10: ${silverWords(quote.silver)}`);
  let [days, keep] = await numbers(page, '#quote');
  expect([days, keep]).toEqual([quote.days, quote.days * dailyCost(world, before)]);
  await repair(page).click();
  let after = await stateOf(page);
  expect(after.ship.hull).toBe(74);
  expect(today(after) - today(before)).toBe(days);
  expect(before.silver - after.silver).toBe(quote.silver + keep!);
  await expect(page.locator('#hull')).toHaveText('Hull 74 of 100 points. 26 to repair.');
  expect(await hullFill(page)).toBe(0.74);
  await expect(page.locator('#message')).toHaveText('Repaired 10 points in 1 day.');
  await expect(page.locator('#date')).toHaveText(dateWords(world, today(after)));
  await expect(page.locator('#silver')).toHaveText(after.silver.toLocaleString('en-GB'));
  await sound(page, 'after a part repair');

  await all(page).click();
  await expect(count(page)).toHaveValue('26');
  before = after;
  quote = repairQuote(world, before, 26);
  [days, keep] = await numbers(page, '#quote');
  await repair(page).click();
  after = await stateOf(page);
  expect(after.ship.hull).toBe(100);
  expect(today(after) - today(before)).toBe(days);
  expect(before.silver - after.silver).toBe(quote.silver + keep!);
  await expect(page.locator('#hull')).toHaveText('Hull 100 of 100 points');
  await expect(page.locator('#sound')).toBeVisible();
  await expect(repair(page)).toBeHidden();
  await expect(page.locator('#message')).toHaveText('Repaired 26 points in 3 days.');
  await sound(page, 'after a full repair');
});

test('part of the hull is repaired by keys', async ({ open }) => {
  const page = await at(open, damagedHull());
  // Back past All, the plus button and into the box, where a number is typed.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press('Shift+Tab');
  await expect(count(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('10');
  for (let step = 0; step < 3; step += 1) await page.keyboard.press('Tab');
  await expect(repair(page)).toBeFocused();
  await page.keyboard.press('Enter');
  expect((await stateOf(page)).ship.hull).toBe(74);
  await expect(page.locator('#message')).toHaveText('Repaired 10 points in 1 day.');
  await expect(repair(page)).toBeFocused();
});

test('a repair that runs past the last year returns to the port', async ({ open }) => {
  const page = await at(open, repairPastTheCareer());
  await repair(page).click();
  await expect(page.locator('.port-menu')).toBeVisible();
  await expect(page.locator('.yard')).toHaveCount(0);
  await expect(page.locator('#career-over')).toBeVisible();
});

test('a repair by keys restores the hull and costs what is shown', async ({ open }) => {
  const page = await at(open, damagedHull(65));
  await page.keyboard.press('Shift+Tab');
  await expect(all(page)).toBeFocused();
  await page.keyboard.press('Enter');
  const before = await stateOf(page);
  const quote = repairQuote(world, before, 35);
  await expect(repair(page)).toHaveText(`Repair 35: ${silverWords(quote.silver)}`);
  const [, keep] = await numbers(page, '#quote');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const after = await stateOf(page);
  expect(after.ship.hull).toBe(100);
  expect(before.silver - after.silver).toBe(quote.silver + keep!);
  // The buttons are gone with the damage.
  await expect(button(page, 'Back to port')).toBeFocused();
});

test('each reason a repair is refused is told under the button', async ({ open }) => {
  const page = await at(open, damagedHull(64, 'kilwa', 100));
  const state = await stateOf(page);
  await expect(repair(page)).toBeEnabled();
  await repair(page).click();
  await expect(page.locator('#message')).toHaveText('Repaired 1 point in 1 day.');
  // More than is missing: no price is named, and what was done is no longer said.
  await count(page).fill('40');
  await expect(repair(page)).toBeDisabled();
  await expect(repair(page)).toHaveText('Repair');
  await expect(repair(page)).toHaveAttribute('aria-describedby', 'why-repair');
  await expect(page.locator('#why-repair')).toHaveText('Only 35 points of hull need repair.');
  await expect(page.locator('#quote')).toBeHidden();
  await expect(page.locator('#message')).toHaveText('');
  await sound(page, 'more points than are missing');
  await all(page).click();
  await expect(page.locator('#why-repair')).toHaveText('There is not enough silver for the repair.');
  await expect(repair(page)).toBeDisabled();
  await expect(repair(page)).toHaveText(`Repair 35: ${silverWords(repairQuote(world, state, 35).silver)}`);
  await sound(page, 'not enough silver for the repair');

  await button(page, 'Back to port').click();
  await enter(page, boundWithDamage());
  await expect(page.locator('#why-repair')).toHaveText('A course is set: clear it before staying in port.');
  await expect(page.locator('#why-repair')).toHaveText(repairRefusal(world, boundWithDamage(), 1)!);
  await expect(repair(page)).toBeDisabled();
  await expect(button(page, 'Back to port')).toBeFocused();
  await sound(page, 'course set in the yard');
});

test('each reason a purchase is refused is told under its button', async ({ open }) => {
  const page = await sized(await open(`screen=port&${QUERY}`));
  const cases = [
    ['crew', tooManyCrew(), 'mtepe', 'Dismiss crew first: she holds no more than 12.'],
    ['cargo', tooMuchCargo(), 'mtepe', 'The cargo and supplies will not fit in her hold.'],
    ['envoy', tooMuchWithEnvoy(), 'mtepe', 'The cargo, supplies and the envoy\u2019s party will not fit in her hold.'],
    ['silver', tooLittleSilver(), 'gujarati-merchantman', 'There is not enough silver to buy her.'],
  ] as const;
  for (const [name, state, ship, reason] of cases) {
    expect(buyShipRefusal(world, state, ship)).toBe(reason);
    await enter(page, state);
    const buy = page.locator(`#sale-${ship} button`);
    await expect(buy).toBeDisabled();
    await expect(page.locator(`#why-buy-${ship}`)).toHaveText(reason);
    await expect(buy).toHaveAttribute('aria-describedby', `why-buy-${ship}`);
    await sound(page, `purchase refused, ${name}`);
    await button(page, 'Back to port').click();
  }
});

test('a port that sells no ship says so in the sale card\u2019s place', async ({ open }) => {
  const page = await at(open, captain('calicut'));
  await expect(page.getByRole('heading', { name: 'Ships for sale' })).toBeVisible();
  await expect(page.locator('#none-sold')).toHaveText('No ships are sold at Calicut.');
  await expect(page.locator('#own-sanbuq')).toBeVisible();
  await sound(page, 'no ships sold');
  await screenshot(page, 'shipyard-calicut');
});

test('the shipyard does not offer the ship already owned', async ({ open }) => {
  const page = await at(open, captain('aden'));
  await expect(page.locator('#sale-sanbuq')).toHaveCount(0);
  await expect(page.locator('#none-sold')).toHaveText('No ships are sold here that you do not already own.');
  await sound(page, 'none you do not own');
  await screenshot(page, 'shipyard-aden');
});

test('where the captain is favored the lower prices are noted', async ({ open }) => {
  const page = await at(open, favoredHere());
  const state = await stateOf(page);
  await expect(page.locator('#favored')).toHaveText('You are favored here: repairs and ships cost 20% less.');
  const quote = shipQuote(world, state, 'mtepe');
  expect(quote.price).toBe(1280);
  await expect(page.locator('#first-mtepe .sum-figure')).toHaveText(quote.tradeIn.toLocaleString('en-GB'));
  await expect(page.locator('#second-mtepe .sum-figure')).toHaveText('1,280');
  await all(page).click();
  await expect(repair(page)).toHaveText(`Repair 36: ${silverWords(repairQuote(world, state, 36).silver)}`);
  // The mtepe at its lower price is just what yours fetches.
  expect(quote.net).toBe(0);
  await expect(page.locator('#result-mtepe')).toHaveText('Even exchange');
  await expect(page.locator('#result-mtepe')).not.toHaveClass(/(^| )receive( |$)/);
  await expect(buyMtepe(page)).toHaveText('Buy this ship: nothing to pay');
  await sound(page, 'favored discount');
});

test('the fullest yard fits: two refusals, what was done, and the discount', async ({ open }) => {
  const page = await at(open, fullestYard());
  await repair(page).click();
  await expect(page.locator('#message')).toHaveText('Repaired 1 point in 1 day.');
  for (const id of ['quote', 'why-repair', 'why-buy-gujarati-merchantman', 'favored', 'message']) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  await expect(figure(page, 'sale-gujarati-merchantman', 'hold')).toHaveText('200 units');
  await expect(page.locator('#why-repair')).toHaveText('There is not enough silver for the repair.');
  await sound(page, 'the fullest yard');
});
