// A fact is said once: the states where one screen gave it twice.

import type { Page } from '@playwright/test';
import { shipType } from '../../src/sim';
import { loadSlot } from './career-states';
import { expect, test, type Game } from './fixtures';
import { button, captain, holding, JOBS, load, offering, sized, world } from './patron-states';
import { afterCareer, fullCrew, shortCrew } from './port-states';

const QUERY = 'debug=1&seed=1';

async function audienceWith(open: (query: string) => Promise<Game>, state: ReturnType<typeof captain>): Promise<Page> {
  const page = await sized(await open(QUERY));
  await load(page, state);
  await button(page, 'Audience (A)').click();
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

for (const [name, state, words] of [
  ['equal to', () => captain(), '12: needs 12, holds 20'],
  ['over', fullCrew, '20: needs 12, holds 20'],
  ['under', shortCrew, '\u26a0 9: needs 12, holds 20'],
] as const) {
  test(`the chart gives the crew aboard, ${name} what the ship needs, as the port does`, async ({ open }) => {
    const page = await sized(await open(QUERY));
    await loadSlot(page, state());
    await button(page, 'Set sail').click();
    const crew = page.locator('.chart-panel #crew');
    await expect(crew).toHaveText(words);
    await expect(page.locator('.chart-panel #crew.warning')).toHaveCount(name === 'under' ? 1 : 0);
  });
}
