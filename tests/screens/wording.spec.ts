// A fact is said once: the states where one screen gave it twice.

import type { Page } from '@playwright/test';
import { seaRations, shipType } from '../../src/sim';
import { loadSlot } from './career-states';
import { expect, test, type Game } from './fixtures';
import { visitedBefore } from './market-states';
import { chartValuesOnOneLine } from './one-line';
import { button, captain, holding, JOBS, load, offering, sized, world } from './patron-states';
import { afterCareer, fullCrew, shortCrew } from './port-states';
import { soundHull } from './shipyard-states';
import { openPlanningChart } from './to-chart';

const QUERY = 'debug=1&seed=1';

async function audienceWith(open: (query: string) => Promise<Game>, state: ReturnType<typeof captain>): Promise<Page> {
  const page = await sized(await open(QUERY));
  await load(page, state);
  await button(page, 'Audience').click();
  return page;
}

/** The words a player sees there, with the spaces kept inside dates and names made plain. */
const seen = async (page: Page, selector: string) =>
  (await page.locator(selector).innerText()).replaceAll('\u00a0', ' ');

for (const calledElsewhere of [false, true]) {
  test(`gives the sum for a house\u2019s goods once, called elsewhere: ${calledElsewhere}`, async ({ open }) => {
    const state = holding(offering(captain(), null), 'calicut', JOBS.houseGoods, { calledElsewhere });
    const page = await audienceWith(open, state);
    await expect(page.locator('.held')).toBeVisible();
    expect((await seen(page, '.audience-side')).match(/(?<![\d,])400(?![\d,])/g)).toHaveLength(1);
  });
}

for (const kind of ['deliver', 'houseGoods', 'envoy', 'stayAway'] as const) {
  test(`just after a favour of kind ${kind} is accepted, only what the held card does not say is told`, async ({ open }) => {
    const page = await audienceWith(open, offering(captain(), JOBS[kind]));
    await button(page, 'Accept').click();
    await expect(page.locator('.held')).toBeVisible();
    if (kind === 'houseGoods') {
      // Nothing on the card says the goods were put aboard.
      await expect(page.locator('#result > *')).toHaveText(['The goods are aboard.']);
      await expect(page.locator('#result')).not.toContainText(/\d/);
    } else {
      await expect(page.locator('#result')).toBeHidden();
      await expect(page.locator('#result > *')).toHaveCount(0);
    }
  });
}

test('a stay-away card on the favours list gives the span of the last day once', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await load(page, holding(captain(), 'calicut', JOBS.stayAway));
  await page.keyboard.press('f');
  await expect(page.locator('.favours-view .card')).toHaveCount(1);
  const words = await seen(page, '.favours-view .card');
  expect(words.match(/18 April/g)).toHaveLength(1);
  expect(words.match(/30 March/g)).toHaveLength(1);
  await expect(page.locator('.favours-view .card :is(.task, .voyage, .where)')).toHaveCount(0);
});

for (const [name, state, figure] of [
  ['equal to', () => captain(), '12'],
  ['over', fullCrew, '20'],
  ['under', shortCrew, '\u26a0 9'],
] as const) {
  test(`the crew tile gives the number aboard, ${name} what the ship needs`, async ({ open }) => {
    const page = await sized(await open(QUERY));
    const made = state();
    await loadSlot(page, made);
    const type = shipType(world, made.ship);
    await expect(page.locator('#crew')).toHaveText(figure);
    await expect(page.locator('.tile:has(#crew) .tile-note')).toHaveText(`needs ${type.crewNeeded}, holds ${type.crewMaximum}`);
    await expect(page.locator('.tile.warns')).toHaveCount(name === 'under' ? 1 : 0);
  });
}

test('after the career the card has no figures, so the sentence says what was asked', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await loadSlot(page, afterCareer());
  await page.keyboard.press('f');
  const cards = page.locator('.favours-view .held-card');
  await expect(cards.first()).toBeVisible();
  await expect(cards.locator('.tile')).toHaveCount(0);
  await expect(cards.locator('.task')).toHaveCount(await cards.count());
});

for (const [name, state, number] of [
  ['equal to', () => captain(), '12'],
  ['over', fullCrew, '20'],
  ['under', shortCrew, '9'],
] as const) {
  test(`the chart gives the crew aboard, ${name} what the ship needs, as the port does`, async ({ open }) => {
    const page = await sized(await open(QUERY));
    await loadSlot(page, state());
    await openPlanningChart(page);
    const crew = page.locator('.chart-panel #crew');
    // Short of crew, the line under the speed gives the number aboard and the number needed.
    const short = name === 'under';
    if (short) await expect(crew).toBeHidden();
    else await expect(crew).toHaveText(number);
    // What the ship needs and holds is a note of its own, under the number.
    const note = page.locator('.chart-panel #crew-bounds');
    await expect(note).toHaveText(short ? 'holds 20' : 'needs 12, holds 20');
    if (!short) {
      expect((await note.boundingBox())!.y).toBeGreaterThanOrEqual((await crew.boundingBox())!.y + (await crew.boundingBox())!.height);
    }
    // The want is said once, under the speed: the row for the crew carries no mark of it.
    await expect(page.locator('.chart-panel #crew.warning')).toHaveCount(0);
    await expect(page.locator('.chart-panel #crew-short')).toBeVisible({ visible: name === 'under' });
  });
}

test('each value in the chart\u2019s list takes one line, at its longest too', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await loadSlot(page, shortCrew());
  await openPlanningChart(page);
  await expect(page.locator('.chart-panel #silver')).toBeVisible();
  await chartValuesOnOneLine(page, 'short of crew');
  await page.locator('.chart-panel').evaluate((panel) => {
    const longest = { '#speed': '888 km a day', '#food': '888 days', '#hull': '\u26a0 100%', '#silver': '9,999,999 silver' };
    for (const [id, text] of Object.entries(longest)) panel.querySelector(id)!.textContent = text;
  });
  await chartValuesOnOneLine(page, 'the longest figures');
});

/** Every word on the page, with what is said only to a screen reader or on hover. */
const everyWord = (page: Page) => page.evaluate(() => [
  document.body.textContent,
  ...[...document.querySelectorAll('[aria-label], [title], [alt]')]
    .flatMap((each) => ['aria-label', 'title', 'alt'].map((name) => each.getAttribute(name))),
].join('\n'));

test('no price change is put as dearer, cheaper, fetching more or fetching less', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await loadSlot(page, visitedBefore());
  const clean = async () => expect(await everyWord(page)).not.toMatch(/dearer|cheaper|fetches (more|less)/i);
  const helped = async (dialog: string) => {
    await page.keyboard.press('F1');
    await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
    await clean();
    await page.keyboard.press('Escape');
  };
  await helped('Controls');
  for (const screen of ['Market', 'Ledger', 'Tavern']) {
    await button(page, screen).click();
    await clean();
    await button(page, 'Back to port').click();
  }
  await button(page, 'Audience').click();
  await clean();
  await helped('Patrons and favors');
});

test('a price mark is an arrow and a number alone, or "same", and is named in words', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await loadSlot(page, visitedBefore());
  await button(page, 'Market').click();
  const marks = page.locator('.goods .since');
  await expect(marks).toHaveText(world.goods.map(() => /^(▲ \d+|▼ \d+|same)$/));
  for (const mark of await marks.all()) {
    const text = (await mark.textContent())!;
    const [arrow, size] = text.split(' ');
    const name = text === 'same' ? 'no change since your last visit'
      : `${arrow === '▲' ? 'up' : 'down'} ${size} since your last visit`;
    await expect(mark.getByRole('img', { name, exact: true })).toHaveText(text);
  }
});

for (const [scarce, foodDaysAboard, waterDaysAboard] of [['water', 12, 3], ['food', 2, 9]] as const) {
  test(`the port, the chart and the market give one figure for stores, ${scarce} being short`, async ({ open }) => {
    const state = captain();
    const aDay = seaRations(world, state);
    Object.assign(state, { food: foodDaysAboard * aDay.food, water: waterDaysAboard * aDay.water });
    const figure = `${Math.min(foodDaysAboard, waterDaysAboard)} days`;
    const page = await sized(await open(QUERY));
    await loadSlot(page, state);
    const one = async (label: string) => {
      await expect(page.locator(label).filter({ hasText: /food|water/i })).toHaveText(['Food and water']);
      await expect(page.locator('#food')).toHaveText(figure);
      await expect(page.locator('#water')).toHaveCount(0);
    };
    await one('.port-tiles .caps-label');
    await button(page, 'Market').click();
    await one('.supplies .caps-label');
    await button(page, 'Back to port').click();
    await openPlanningChart(page);
    await one('.chart-panel dt');
  });
}

test('the shipyard calls the hull by one name', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await loadSlot(page, soundHull());
  await button(page, 'Shipyard').click();
  await expect(page.locator('#sale-mtepe [data-fact="sturdiness"] dt')).toHaveText('Hull');
  // Your own card says it once, with its points.
  await expect(page.locator('#own-sanbuq .caps-label').filter({ hasText: 'Hull' })).toHaveCount(1);
  await expect(page.locator('#hull')).toHaveText('Hull 100 of 100 points');
  expect(await everyWord(page)).not.toMatch(/sturd/i);
});
