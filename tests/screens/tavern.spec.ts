// The tavern, state by state: the crew and its bar, the buttons and their reasons, the wind
// tiles and the rumor, and that all of it fits.

import type { Page } from '@playwright/test';
import {
  crewCost, dismissRefusal, hireRefusal, shipType, tavernRumour, type GameState,
} from '../../src/sim';
import { owedHelp, rumourWords } from '../../src/ui/port-words';
import { portName } from '../../src/ui/words';
import { loadSlot } from './career-states';
import { expect, test, type Game } from './fixtures';
import { button, captain, fits, sized, world } from './patron-states';
import { closedCoast, fullCrew, owes, owing, shortCrew } from './port-states';
import { nextWindFarOff, noRumour } from './tavern-states';
import { holdTextFloor } from './text-floor';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const hire = (page: Page) => button(page, /^Hire/);
const dismiss = (page: Page) => button(page, /^Dismiss/);
const count = (page: Page) => page.getByRole('textbox', { name: 'Number of hands' });
const owedRefusal = 'The crew will not sign on while wages are owed.';
const { heading, lines } = owedHelp(world.upkeep.minimumCrew);
const owedHelpText = [heading, ...lines].join('');

/** A port with this state loaded, and then its tavern. */
async function at(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await sized(await open(`screen=port&${QUERY}`));
  await enter(page, state);
  return page;
}

async function enter(page: Page, state: GameState): Promise<void> {
  await loadSlot(page, state);
  await button(page, 'Tavern').click();
  await expect(page.locator('#wind-talk')).toBeVisible();
}

async function sound(page: Page, state: string): Promise<void> {
  await fits(page);
  await holdTextFloor(page, state);
}

/** Where the bar\u2019s mark stands and how far its fill reaches, as shares of the whole. */
const crewBar = (page: Page) => page.locator('.tavern .bar').evaluate((made) => {
  const share = (selector: string, side: 'left' | 'width') =>
    Math.round(Number.parseFloat(made.querySelector<HTMLElement>(selector)!.style[side]) * 100) / 10_000;
  return { mark: share('.bar-mark', 'left'), filled: share('.bar-part', 'width') };
});

const boxOf = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;
const figures = (page: Page) => page.locator('#costs .tile-figure');
const wages = (state: GameState) => [
  `${world.upkeep.hireCostPerCrew} silver`,
  `${crewCost(world, state.ship.crew, 'sea')} silver a day`,
  `${crewCost(world, state.ship.crew, 'port')} silver a day`,
];

test('the tavern shows the place, the silver, the crew, the costs, the talk and a rumor', async ({ open }) => {
  const page = await sized(await open(`screen=tavern&${QUERY}`));
  const state = await stateOf(page);
  const type = shipType(world, state.ship);
  await expect(page.locator('.side-port')).toHaveText('Calicut');
  await expect(page.getByRole('heading', { name: 'The tavern' })).toBeVisible();
  await expect(page.locator('.side-panel #date')).toHaveCount(0);
  await expect(page.locator('#silver')).toHaveText(state.silver.toLocaleString('en-GB'));
  await expect(page.locator('#crew')).toHaveText('12 aboard');
  // The bar\u2019s own labels say what the ship needs and holds.
  await expect(page.locator('.tavern .bar-mark-label')).toHaveText(`needs ${type.crewNeeded}`);
  await expect(page.locator('.tavern .bar-end')).toHaveText(`holds ${type.crewMaximum}`);
  expect(await crewBar(page)).toEqual({ mark: 0.6, filled: 0.6 });
  await expect(page.locator('#costs .caps-label')).toHaveText(['To hire', 'Wages at sea', 'Wages in port']);
  await expect(figures(page)).toHaveText(wages(state));
  const rumour = tavernRumour(world, state)!;
  const good = world.goods.find((entry) => entry.id === rumour.good)!.name;
  await expect(page.locator('#rumour')).toHaveText(`“${rumourWords(good, portName(world, rumour.port), rumour.sell)}”`);
  for (const id of ['owed', 'why-hire', 'why-dismiss', 'message']) await expect(page.locator(`#${id}`)).toBeHidden();
  await expect(hire(page)).toHaveClass(/look-main/);
  await expect(dismiss(page)).toHaveClass(/look-quiet/);
  await expect(hire(page)).toBeFocused();
  // An empty reason line is taken out of the layout, not left as an empty box.
  for (const id of ['why-hire', 'why-dismiss']) await expect(page.locator(`#${id}`)).toHaveJSProperty('hidden', true);
  // The wind tiles draw the wind, and the coast tile an anchor.
  const drawn = (tile: string) => page.locator(`#wind-${tile} .line-icon`);
  await expect(drawn('spring-turn')).toHaveAttribute('data-icon', 'wind');
  await expect(drawn('autumn-turn')).toHaveAttribute('data-icon', 'wind');
  await expect(drawn('west-india')).toHaveAttribute('data-icon', 'coast');
  const lines = await Promise.all(['spring-turn', 'west-india'].map((tile) => drawn(tile).locator('path').getAttribute('d')));
  expect(lines[0]).not.toBe(lines[1]);
  await sound(page, 'the tavern');
});

test('the count, Hire and Dismiss stand side by side on one row', async ({ open }) => {
  const page = await sized(await open(`screen=tavern&${QUERY}`));
  const box = await boxOf(page, '.tavern .quantity');
  const hired = (await hire(page).boundingBox())!;
  const dismissed = (await dismiss(page).boundingBox())!;
  const middle = (each: { y: number; height: number }) => each.y + each.height / 2;
  expect(Math.abs(middle(box) - middle(hired))).toBeLessThan(4);
  expect(Math.abs(middle(dismissed) - middle(hired))).toBeLessThan(4);
  expect(box.x + box.width).toBeLessThan(hired.x);
  const gap = dismissed.x - (hired.x + hired.width);
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThanOrEqual(24);
});

test('hands are hired and dismissed by mouse, and what was done is said', async ({ open }) => {
  const page = await sized(await open(`screen=tavern&${QUERY}`));
  const before = await stateOf(page);
  await button(page, 'One more: Number of hands').click();
  await expect(hire(page)).toHaveText(`Hire 2: ${2 * world.upkeep.hireCostPerCrew} silver`);
  await hire(page).click();
  const hired = await stateOf(page);
  expect(hired.ship.crew).toBe(before.ship.crew + 2);
  expect(hired.silver).toBe(before.silver - 2 * world.upkeep.hireCostPerCrew);
  await expect(page.locator('#message')).toHaveText(`Hired 2 hands for ${2 * world.upkeep.hireCostPerCrew} silver.`);
  await expect(page.locator('#message')).toHaveAttribute('role', 'status');
  await expect(page.locator('#silver')).toHaveText(hired.silver.toLocaleString('en-GB'));
  await expect(figures(page)).toHaveText(wages(hired));
  expect(await crewBar(page)).toEqual({ mark: 0.6, filled: 0.7 });
  await sound(page, 'after hiring');
  // What was done stays said while the count can still be acted on, and goes once it cannot.
  await button(page, 'One less: Number of hands').click();
  await expect(page.locator('#message')).toHaveText(`Hired 2 hands for ${2 * world.upkeep.hireCostPerCrew} silver.`);
  await count(page).fill('40');
  await expect(hire(page)).toBeDisabled();
  await expect(page.locator('#message')).toHaveText('');
  await count(page).fill('1');
  await dismiss(page).click();
  const after = await stateOf(page);
  expect([after.ship.crew, after.silver]).toEqual([hired.ship.crew - 1, hired.silver]);
  await expect(page.locator('#message')).toHaveText('Dismissed 1 hand.');
});

test('hands are hired and dismissed by keys, F1 gives help and Escape leaves', async ({ open }) => {
  const page = await sized(await open(`screen=tavern&${QUERY}`));
  const before = await stateOf(page);
  await page.keyboard.press('Enter');
  expect((await stateOf(page)).ship.crew).toBe(before.ship.crew + 1);
  await page.keyboard.press('Tab');
  await expect(dismiss(page)).toBeFocused();
  await page.keyboard.press('Space');
  expect((await stateOf(page)).ship.crew).toBe(before.ship.crew);
  // Back past Hire and the plus button to the box, where a number is typed.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press('Shift+Tab');
  await expect(count(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('3');
  await expect(hire(page)).toHaveText(`Hire 3: ${3 * world.upkeep.hireCostPerCrew} silver`);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(hire(page)).toBeFocused();
  await page.keyboard.press('Enter');
  expect((await stateOf(page)).ship.crew).toBe(before.ship.crew + 3);
  await page.keyboard.press('F1');
  await expect(page.locator('.help')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.help')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
});

test('each refusal is told with its reason, under its own button', async ({ open }) => {
  const page = await sized(await open(`screen=port&${QUERY}`));
  await enter(page, captain('calicut', 30));
  await expect(hire(page)).toBeDisabled();
  await expect(page.locator('#why-hire')).toHaveText('There is not enough silver to hire them.');
  await expect(button(page, 'Back to port')).toBeFocused();
  await button(page, 'Back to port').click();

  await enter(page, captain());
  await count(page).fill('11');
  const state = await stateOf(page);
  await expect(hire(page)).toBeDisabled();
  await expect(dismiss(page)).toBeDisabled();
  await expect(page.locator('#why-hire')).toHaveText(hireRefusal(world, state, 11)!);
  await expect(page.locator('#why-hire')).toHaveText('The ship holds no more than 20 crew.');
  await expect(page.locator('#why-dismiss')).toHaveText(dismissRefusal(world, state, 11)!);
  // Each reason starts at its own button\u2019s edge, beneath the row: Hire\u2019s first.
  const [hired, dismissed] = [(await hire(page).boundingBox())!, (await dismiss(page).boundingBox())!];
  const [first, second] = [await boxOf(page, '#why-hire'), await boxOf(page, '#why-dismiss')];
  expect(first.x).toBeCloseTo(hired.x, 0);
  expect(second.x).toBeCloseTo(dismissed.x, 0);
  expect(first.y).toBeGreaterThanOrEqual(hired.y + hired.height);
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  await expect(hire(page)).toHaveAttribute('aria-describedby', 'why-hire');
  await expect(dismiss(page)).toHaveAttribute('aria-describedby', 'why-dismiss');
  await sound(page, 'both refused');
});

test('owed wages are warned of, refuse hiring, and clear with a day slept', async ({ open }) => {
  const page = await at(open, owes(30, 500));
  await expect(page.locator('#owed')).toHaveText(
    '⚠ Owed: 30 silver. It is taken from your silver when the day ends, so \u201cSleep one day\u201d or sailing pays it. '
    + 'Hands will leave while this stands.');
  await expect(hire(page)).toBeDisabled();
  await expect(page.locator('#why-hire')).toHaveText(owedRefusal);
  await expect(dismiss(page)).toBeEnabled();
  await expect(button(page, 'Back to port')).toBeFocused();
  await sound(page, 'wages owed');
  await button(page, 'Back to port').click();
  await button(page, 'Sleep one day').click();
  await expect(page.locator('#owed')).toHaveCount(0);
  await button(page, 'Tavern').click();
  await expect(page.locator('#owed')).toBeHidden();
  await expect(hire(page)).toBeEnabled();
  await expect(hire(page)).toBeFocused();
});

test('owed wages with no silver say that there is none to pay with', async ({ open }) => {
  const page = await at(open, owing());
  await button(page, 'Back to port').click();
  await button(page, 'Sleep one day').click();
  await button(page, 'Tavern').click();
  const { owed, silver } = await stateOf(page);
  expect(silver).toBe(0);
  await expect(page.locator('#owed')).toContainText(`⚠ Owed: ${owed} silver.`);
  await expect(page.locator('#owed')).toContainText('you have none to pay it with now');
  await expect(page.locator('#why-hire')).toHaveText(owedRefusal);
  await sound(page, 'wages owed, no silver');
});

test('with the crew at its fewest, the warning does not say hands will leave', async ({ open }) => {
  const state = owes(30, 500);
  state.ship.crew = world.upkeep.minimumCrew;
  const page = await at(open, state);
  await expect(page.locator('#owed')).toContainText('sailing pays it.');
  await expect(page.locator('#owed')).not.toContainText('Hands will leave');
  await sound(page, 'wages owed, fewest crew');
});

test('F1 over the tavern says how owed wages are paid', async ({ open }) => {
  const page = await at(open, owes(30, 500));
  await page.keyboard.press('F1');
  await expect(page.locator('#help-owed')).toHaveText(owedHelpText);
  await sound(page, 'help over the tavern');
  await page.keyboard.press('Escape');
  await expect(page.locator('.help')).toHaveCount(0);
});

test('the crew bar marks the number needed, short of it and at the most the ship holds', async ({ open }) => {
  const page = await at(open, shortCrew());
  await expect(page.locator('.tavern-count')).toHaveText('⚠ 9 aboard');
  await expect(page.locator('.tavern-count')).toHaveClass(/warns/);
  expect(await crewBar(page)).toEqual({ mark: 0.6, filled: 0.45 });
  await sound(page, 'short of crew');
  await button(page, 'Back to port').click();
  await enter(page, fullCrew());
  await expect(page.locator('.tavern-count')).toHaveText('20 aboard');
  await expect(page.locator('.tavern-count')).not.toHaveClass(/warns/);
  expect(await crewBar(page)).toEqual({ mark: 0.6, filled: 1 });
  await expect(page.locator('#why-hire')).toHaveText('The ship holds no more than 20 crew.');
  await sound(page, 'full crew');
});

test('the wind tiles take their other forms: a closed coast, and a wind far off', async ({ open }) => {
  const page = await at(open, closedCoast());
  await expect(page.locator('#wind-west-india .tile-figure')).toHaveText('Closed');
  await expect(page.locator('#wind-west-india .tile-note')).toHaveText(/^opens in \d+ to \d+ (weeks|days)$/);
  await sound(page, 'closed coast in the tavern');
  await button(page, 'Back to port').click();
  await enter(page, nextWindFarOff());
  await expect(page.locator('#wind-spring-turn .tile-figure')).toHaveText('Blowing');
  await expect(page.locator('#wind-autumn-turn .tile-figure')).toHaveText('Not expected');
  await expect(page.locator('#wind-autumn-turn .tile-note')).toHaveText('for half a year or more');
  await sound(page, 'next wind far off');
});

test('with nothing worth telling, the tavern says so in the rumor\u2019s place', async ({ open }) => {
  const state = noRumour();
  expect(tavernRumour(world, state)).toBeNull();
  const page = await at(open, state);
  await expect(page.locator('#rumour')).toHaveText('There is nothing worth repeating today.');
  await expect(page.locator('.tavern .quotation')).toHaveCount(0);
  await sound(page, 'no rumor');
});

test('the fullest tavern fits: a debt, two reasons, a result and a rumor of two lines', async ({ open }) => {
  const page = await at(open, Object.assign(nextWindFarOff(), { owed: 8888, silver: 7 }));
  // Six let go leaves six, and six more cannot be spared: what was done stands beside both reasons.
  await count(page).fill('6');
  await dismiss(page).click();
  await expect(page.locator('#message')).toHaveText('Dismissed 6 hands.');
  for (const id of ['owed', 'why-hire', 'why-dismiss', 'message']) await expect(page.locator(`#${id}`)).toBeVisible();
  await page.locator('#rumour').evaluate((quote) => {
    quote.textContent = '“They say frankincense fetches 8,888 a unit at Mogadishu, and cotton cloth a great deal more.”';
  });
  expect((await page.locator('#rumour').boundingBox())!.height).toBeGreaterThan(80);
  await sound(page, 'the fullest tavern');
});
