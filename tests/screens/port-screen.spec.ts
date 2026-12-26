// The port and the wait screens, state by state: what is shown in each, and that it fits.

import type { Page } from '@playwright/test';
import {
  captainAge, dailyCost, dayNumber, foodDays, shipType, sleepRefusal, waterDays, windForecast, type GameState,
} from '../../src/sim';
import { outlookWords, owedHelp, rangeWords, waitCost } from '../../src/ui/port-words';
import { dayWords } from '../../src/ui/sailing-words';
import { dateWords } from '../../src/ui/words';
import { loadSlot, onDay } from './career-states';
import { expect, test, type Game } from './fixtures';
import { button, captain, fits, sized, world } from './patron-states';
import {
  afterCareer, arrived, bound, closedCoast, debtOnly, fiveInTown, fullCrew, fullestPort, lastYear, noPatron, owes, owing,
  shortCrew,
} from './port-states';
import { holdTextFloor } from './text-floor';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const cards = (page: Page) => page.locator('.port-menu button .place-name');
const groups = (page: Page) => page.locator('.port-group h3');
const notices = (page: Page) => page.locator('.port-notices > p');

async function at(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await sized(await open(QUERY));
  await loadSlot(page, state);
  return page;
}

async function sound(page: Page, state: string): Promise<void> {
  await fits(page);
  await holdTextFloor(page, state);
}

test('a ruler\u2019s port has four in town, and every figure in its place', async ({ open }) => {
  const page = await sized(await open(`screen=port&${QUERY}`));
  const state = await stateOf(page);
  await expect(groups(page)).toHaveText(['In town', 'Pass the time', 'Leave']);
  await expect(cards(page)).toHaveText([
    'Market', 'Audience (A)', 'Tavern', 'Shipyard', 'Sleep one day', 'Wait for the wind', 'Set sail',
  ]);
  await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
  await expect(page.locator('#date')).toHaveText('1 November 1480');
  await expect(page.locator('#days-in-port')).toHaveText('Day 1 in port');
  await expect(page.locator('#silver')).toHaveText(state.silver.toLocaleString('en-GB'));
  await expect(page.locator('#age')).toHaveText('20');
  await expect(page.locator('#crew')).toHaveText(`${state.ship.crew} of ${shipType(world, state.ship).crewNeeded}`);
  await expect(page.locator('#hull')).toHaveText('100%');
  await expect(page.locator('#day-cost')).toHaveText(`costs ${dailyCost(world, state)} silver`);
  await expect(page.locator('#outlook')).toHaveText(outlookWords(windForecast(world, state)[0]!, dayNumber(state, world)));
  await expect(page.locator('.port-top button')).toHaveText(['Wind calendar', 'Ledger', 'Save', 'Load', 'Title', 'Help (F1)']);
  await expect(page.locator('.port-picture')).toHaveAttribute('alt', 'A view of Calicut');
  // The painting's own border is cropped away.
  await expect(page.locator('.port-picture')).toHaveCSS('object-view-box', 'inset(5.8% 3.2%)');
  // Each tile says what its figure is.
  const type = shipType(world, state.ship);
  const tiles = [
    ['silver', 'Silver in hand', state.silver.toLocaleString('en-GB')],
    ['age', 'Your age', String(captainAge(world, state))],
    ['food', 'Food', dayWords(foodDays(world, state))],
    ['water', 'Water', dayWords(waterDays(world, state))],
    ['crew', 'Crew', `${state.ship.crew} of ${type.crewNeeded}`],
    ['hull', 'Hull', '100%'],
  ] as const;
  await expect(page.locator('.port-tiles .tile')).toHaveCount(tiles.length);
  for (const [i, [id, label, figure]] of tiles.entries()) {
    const tile = page.locator('.port-tiles .tile').nth(i);
    await expect(tile.locator('.caps-label')).toHaveText(label);
    await expect(tile.locator(`#${id}`)).toHaveText(figure);
  }
  await expect(button(page, 'Market')).toBeFocused();
  await expect(page.locator('.port-notices')).toBeHidden();
  await expect(page.locator('#lately')).toHaveCount(0);
  await sound(page, 'a ruler\u2019s port');
});

test('a port with no ruler has three in town', async ({ open }) => {
  const page = await at(open, noPatron());
  await expect(cards(page)).toHaveText(['Market', 'Tavern', 'Shipyard', 'Sleep one day', 'Wait for the wind', 'Set sail']);
  await sound(page, 'no ruler');
});

test('with a favor held there are five in town, and F opens the list', async ({ open }) => {
  const page = await at(open, fiveInTown());
  await expect(page.locator('.port-group').first().locator('.place-name')).toHaveText(
    ['Market', 'Audience (A)', 'Tavern', 'Shipyard', 'Favors (F)']);
  await expect(page.locator('svg[data-emblem="favours"]')).toBeVisible();
  await sound(page, 'five in town');
  await page.keyboard.press('f');
  await expect(page.locator('.favours-view')).toBeVisible();
});

test('a debt to a house alone brings the Favors card', async ({ open }) => {
  const page = await at(open, debtOnly());
  await expect(button(page, 'Favors (F)')).toBeVisible();
  await sound(page, 'a debt');
});

test('wages owed are told of with how the debt clears, and there is news of them', async ({ open }) => {
  const page = await at(open, owing());
  await button(page, 'Sleep one day').click();
  const { owed } = await stateOf(page);
  expect(owed).toBeGreaterThan(0);
  expect((await stateOf(page)).silver).toBe(0);
  await expect(page.locator('#owed')).toHaveText(
    `⚠ Owed: ${owed.toLocaleString('en-GB')} silver. It is taken from your silver when a day ends, `
    + 'in port or at sea; you have none to pay it with now.');
  await expect(page.locator('#lately h3')).toHaveText('Lately');
  await expect(page.locator('#lately li').first()).toContainText('⚠');
  await sound(page, 'wages owed');
  // A long run of news scrolls within its panel, which stays on the picture.
  const held = await page.locator('#lately').evaluate((panel) => {
    const list = panel.querySelector('ul')!;
    list.append(...Array.from({ length: 30 }, () => Object.assign(document.createElement('li'), { textContent: 'One more line of news.' })));
    const [box, view] = [panel.getBoundingClientRect(), document.querySelector('.port-view')!.getBoundingClientRect()];
    return { inside: box.top >= view.top && box.bottom <= view.bottom, scrolls: list.scrollHeight > list.clientHeight };
  });
  expect(held).toEqual({ inside: true, scrolls: true });
});

test('with silver to pay them, wages owed are told of with what pays them', async ({ open }) => {
  const how = 'It is taken from your silver when the day ends, so \u201cSleep one day\u201d or sailing pays it';
  const page = await at(open, owes(30, 500));
  await expect(page.locator('#owed')).toHaveText(`⚠ Owed: 30 silver. ${how}.`);
  await loadSlot(page, owes(30, 10));
  await expect(page.locator('#owed')).toHaveText(`⚠ Owed: 30 silver. ${how}, as far as your silver goes.`);
  await sound(page, 'owed, with too little silver');
});

test('F1 over the port says how owed wages are paid, and the chart\u2019s help does not', async ({ open }) => {
  const page = await at(open, owes(30, 500));
  await page.keyboard.press('F1');
  const { heading, lines } = owedHelp(world.upkeep.minimumCrew);
  await expect(page.locator('#help-owed h3')).toHaveText(heading);
  await expect(page.locator('#help-owed p')).toHaveText(lines);
  await sound(page, 'help over the port');
  await page.keyboard.press('Escape');
  await button(page, 'Set sail').click();
  await page.keyboard.press('F1');
  await expect(page.locator('.help')).toBeVisible();
  await expect(page.locator('#help-owed')).toHaveCount(0);
});

test('silver for the debt and not the day too is told of as going only so far', async ({ open }) => {
  // Cargo aboard, so that no merchant settles what is left once the silver is gone.
  const state = Object.assign(owes(65, 70), { food: 0, water: 0, cargo: { rice: 2 }, cargoFrom: { rice: { colombo: 2 } } });
  expect(dailyCost(world, state)).toBeGreaterThan(5);
  const page = await at(open, state);
  await expect(page.locator('#owed')).toContainText('pays it, as far as your silver goes.');
  await button(page, 'Tavern').click();
  await expect(page.locator('#owed')).toContainText('pays it, as far as your silver goes.');
  await button(page, 'Back to port').click();
  await button(page, 'Sleep one day').click();
  expect((await stateOf(page)).owed).toBe(65 + dailyCost(world, state) - 70);
});

test('after the career, F1 over the port says nothing of paying wages', async ({ open }) => {
  const page = await at(open, Object.assign(afterCareer(), { owed: 30 }));
  await page.keyboard.press('F1');
  await expect(page.locator('.help')).toBeVisible();
  await expect(page.locator('#help-owed')).toHaveCount(0);
});

test('the help over the market, the shipyard and the audience has no entry on wages owed', async ({ open }) => {
  const page = await at(open, owes(30, 500));
  for (const [card, back] of [['Market', 'Back to port'], ['Shipyard', 'Back to port'], ['Audience (A)', null]] as const) {
    await button(page, card).click();
    await expect(cards(page)).toHaveCount(0);
    await page.keyboard.press('F1');
    await expect(page.locator('.help')).toBeVisible();
    await expect(page.locator('#help-owed')).toHaveCount(0);
    await page.keyboard.press('Escape');
    if (back !== null) await button(page, back).click();
  }
});

test('cargo sold pays owed wages with the day slept, and hands sign on again', async ({ open }) => {
  const state = Object.assign(owes(30, 5), { food: 0, water: 0, cargo: { rice: 20 }, cargoFrom: { rice: { colombo: 20 } } });
  const page = await at(open, state);
  await expect(page.locator('#owed')).toContainText('as far as your silver goes');
  await button(page, 'Tavern').click();
  await expect(button(page, /^Hire/)).toBeDisabled();
  await button(page, 'Back to port').click();

  await button(page, 'Market').click();
  await page.locator('#good-rice').click();
  await page.locator('#counter input').fill('20');
  await page.locator('#sell').click();
  const sold = await stateOf(page);
  const due = sold.owed + dailyCost(world, sold);
  expect(sold.silver).toBeGreaterThanOrEqual(due);
  await button(page, 'Back to port').click();
  await button(page, 'Sleep one day').click();

  await expect(page.locator('#owed')).toHaveCount(0);
  expect(await stateOf(page)).toMatchObject({ owed: 0, silver: sold.silver - due });
  await button(page, 'Tavern').click();
  await expect(page.locator('#owed')).toBeHidden();
  await expect(button(page, /^Hire/)).toBeEnabled();
});

test('after the career, wages owed are told of with no word of how to pay', async ({ open }) => {
  const page = await at(open, Object.assign(afterCareer(), { owed: 30 }));
  await expect(page.locator('#owed')).toHaveText('⚠ Owed: 30 silver');
  await sound(page, 'owed after the career');
});

test('with more hands than needed, the crew tile gives the number and, under it, the need', async ({ open }) => {
  const page = await at(open, fullCrew());
  await expect(page.locator('#crew')).toHaveText('20');
  await expect(page.locator('.tile:has(#crew) .tile-note')).toHaveText('12 needed');
  await expect(page.locator('.tile.warns')).toHaveCount(0);
  await expect(page.locator('.port-notices')).toBeHidden();
  await sound(page, 'more hands than needed');
});

/** The first day on which the next change forecast is of this kind. */
function dayWhenNext(kind: 'opens' | 'closes'): number {
  for (let day = 0; day < 800; day += 1) {
    if (windForecast(world, onDay(captain(), day))[0]!.id.startsWith(`${kind}:`)) return day;
  }
  throw new Error(`The next change is never one that ${kind}.`);
}

test('the Wait card names a coast closing or opening when that comes before a turn', async ({ open }) => {
  const page = await sized(await open(QUERY));
  for (const kind of ['closes', 'opens'] as const) {
    const state = arrived(onDay(captain(), dayWhenNext(kind)));
    await loadSlot(page, state);
    const words = outlookWords(windForecast(world, state)[0]!, dayNumber(state, world));
    expect(words).toContain(`coast of India ${kind}`);
    await expect(page.locator('#outlook')).toHaveText(words);
  }
});

test('a short crew is marked on its tile and told of', async ({ open }) => {
  const page = await at(open, shortCrew());
  await expect(page.locator('#crew')).toHaveText('⚠ 9 of 12');
  await expect(page.locator('.tile.warns')).toHaveCount(1);
  await expect(notices(page)).toHaveText(['⚠ The ship is short of crew: 9 aboard, 12 needed.']);
  await sound(page, 'short crew');
});

test('a closed coast is told of', async ({ open }) => {
  const page = await at(open, closedCoast());
  await expect(notices(page)).toHaveText(['⚠ The coast is closed by the monsoon. No ship may leave.']);
  await sound(page, 'closed coast');
});

test('the last year is told of', async ({ open }) => {
  const page = await at(open, lastYear());
  await expect(notices(page)).toHaveText(['This is your last year at sea.']);
  await sound(page, 'last year');
});

test('after the career only Favors and Retire are left, and Retire is the main button', async ({ open }) => {
  const page = await at(open, afterCareer());
  await expect(page.locator('.port-menu button')).toHaveText(['Favors (F)', 'Retire (R)']);
  await expect(button(page, 'Retire (R)')).toHaveClass(/look-main/);
  await expect(button(page, 'Retire (R)')).toBeFocused();
  await expect(page.locator('#career-over')).toContainText('it is time to retire');
  await expect(page.locator('#day-cost')).toContainText('A day here costs');
  await expect(page.locator('#outlook')).toContainText(/in \d+/);
  await sound(page, 'after the career');
});

test('with a course set, Sleep is refused and says why on its card', async ({ open }) => {
  const page = await at(open, bound());
  const state = await stateOf(page);
  await expect(button(page, 'Sleep one day')).toBeDisabled();
  const why = button(page, 'Sleep one day').locator('#why-sleep');
  await expect(why).toBeVisible();
  await expect(why).toHaveText(sleepRefusal(state)!);
  await expect(page.locator('#day-cost')).toBeVisible();
  await expect(button(page, 'Wait for the wind')).toBeEnabled();
  await sound(page, 'sleep refused');
});

test('every notice at once, five in town and the news all fit', async ({ open }) => {
  const page = await at(open, fullestPort());
  await page.evaluate(() => window.monsoonGame!.failSaves('EACCES: permission denied, open \u2018C:\\Users\\Some User.DOMAIN\\AppData\\Roaming\\Monsoon\\saves\\autosave.json\u2019'));
  for (let day = 0; day < world.config.autosaveEveryDays; day += 1) await button(page, 'Sleep one day').click();
  await expect(page.locator('#save-problem')).toContainText('The game could not be saved: EACCES');
  for (const id of ['last-year', 'closed-notice', 'owed', 'short-crew', 'save-problem']) {
    await expect(page.locator(`.port-notices > #${id}`)).toBeVisible();
  }
  await expect(page.locator('.port-group').first().locator('button')).toHaveCount(5);
  await expect(page.locator('#lately')).toBeVisible();
  await sound(page, 'the fullest port');
});

test('the wait screen: a card for each change, the question, and what came of it', async ({ open }) => {
  const page = await sized(await open(`screen=wait&${QUERY}`));
  const state = await stateOf(page);
  const today = dayNumber(state, world);
  const forecast = windForecast(world, state);
  await expect(page.getByRole('heading', { name: 'Waiting' })).toBeVisible();
  await expect(page.locator('.side-port')).toHaveText('Calicut');
  await expect(page.locator('#silver')).toHaveText(state.silver.toLocaleString('en-GB'));
  await expect(page.locator('.wait .card')).toHaveCount(forecast.length);
  for (const entry of forecast) {
    const card = page.locator(`#wait-${entry.id.replace(':', '-')}`);
    const { least, most } = waitCost(dailyCost(world, state), today, entry);
    await expect(card.getByRole('button')).toHaveText(entry.name);
    await expect(card.locator('.cost .tile-figure')).toHaveText(`${rangeWords(least, most)} silver`);
    await expect(card.locator('.when .tile-figure')).toHaveText(outlookWords({ ...entry, name: '' }, today).trim());
    await expect(card.locator('.when .tile-note')).toHaveText(`${dateWords(world, entry.earliest)} to ${dateWords(world, entry.latest)}`);
    await expect(card.locator('.wait-choose .notice-line')).toHaveCount(most > state.silver ? 1 : 0);
  }
  await expect(page.locator('.wait .card button').first()).toBeFocused();
  await sound(page, 'wait list');
  const cardsBegin = (await page.locator('.wait .card').first().boundingBox())!.y;
  /** A step's one card begins where the list's cards do. */
  const oneCard = async () => {
    await expect(page.locator('.wait .card')).toHaveCount(1);
    expect((await page.locator('.wait .card').boundingBox())!.y).toBeCloseTo(cardsBegin, 0);
  };
  await page.locator('.wait .card button').first().click();
  await oneCard();
  await expect(page.locator('.wait .caps-label')).toHaveText(['You will stay', 'Waiting would cost about']);
  await expect(button(page, 'Wait')).toBeFocused();
  await expect(button(page, 'Not now')).toBeVisible();
  await sound(page, 'wait confirm');
  await button(page, 'Wait').click();
  await expect(button(page, 'Done')).toBeFocused();
  const after = await stateOf(page);
  await expect(page.locator('#silver')).toHaveText(after.silver.toLocaleString('en-GB'));
  expect(dayNumber(after, world)).toBeGreaterThan(today);
  await expect(page.locator('#date')).toHaveText(dateWords(world, dayNumber(after, world)));
  await oneCard();
  await expect(page.locator('.wait .caps-label')).toHaveText(['You waited', 'Spent', 'In hand']);
  await expect(page.locator('#waited')).toHaveText(dayWords(dayNumber(after, world) - today));
  await expect(page.locator('#spent')).toHaveText(`${(state.silver - after.silver).toLocaleString('en-GB')} silver`);
  await expect(page.locator('#in-hand')).toHaveText(`${after.silver.toLocaleString('en-GB')} silver`);
  await sound(page, 'wait result');
  await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
});

test('a wait refused for a course says why, and offers to drop the course', async ({ open }) => {
  const page = await at(open, bound());
  await button(page, 'Wait for the wind').click();
  await page.locator('.wait .card button').first().click();
  await button(page, 'Wait').click();
  await expect(page.locator('#message')).toHaveText('A course is set: clear it before staying in port.');
  await expect(button(page, 'Drop the course')).toBeFocused();
  await expect(button(page, 'Not now')).toBeVisible();
  await expect(button(page, 'Back to port')).toBeVisible();
  await sound(page, 'wait refused');
  await button(page, 'Drop the course').click();
  await expect(page.locator('#question')).toBeVisible();
});

test('waiting with no silver ends with wages owed', async ({ open }) => {
  const page = await at(open, owing());
  await button(page, 'Wait for the wind').click();
  await expect(page.locator('.wait .card .notice-line').first()).toHaveText('⚠ That may be more than you have');
  await page.locator('.wait .card button').first().click();
  await button(page, 'Wait').click();
  await expect(page.locator('#owed')).toHaveText(/^⚠ [\d,]+ silver$/);
  await expect(page.locator('.wait .caps-label').last()).toHaveText('Owed');
  await sound(page, 'wait result with wages owed');
});
