// Escape goes back (the owner's note 13): from the planning chart to the ship, and from the
// screens in town to the port, each back button showing its Esc cap.

import type { Page } from '@playwright/test';
import { expect, screenshot, test } from './fixtures';
import { button, captain, holding, JOBS, load, sized } from './patron-states';
import { chartFromSea } from './to-chart';

const cap = (page: Page, name: string) => button(page, name).locator('.key-cap');
/** That the key cap lies clear of the button's words. */
async function clearOfWords(page: Page, name: string): Promise<void> {
  const room = await button(page, name).evaluate((each) => {
    const range = document.createRange();
    range.selectNodeContents([...each.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!);
    return each.querySelector('.key-cap')!.getBoundingClientRect().left - range.getBoundingClientRect().right;
  });
  expect(room, name).toBeGreaterThanOrEqual(2);
}
const screenName = (page: Page) => page.locator('#stage').getAttribute('data-screen');

async function moored(open: (query: string) => Promise<unknown>): Promise<Page> {
  const page = await sized(await open('screen=port&debug=1&seed=1') as Parameters<typeof sized>[0]);
  await load(page, holding(captain(), 'calicut', { ...JOBS.deliver }));
  return page;
}

test('Escape on the planning chart goes back to the sailing view, closing a course card first', async ({ open }) => {
  const page = await moored(open);
  await button(page, 'Set sail').click();
  await chartFromSea(page);
  await expect(cap(page, 'Back to the ship')).toHaveText('Esc');
  await clearOfWords(page, 'Back to the ship');
  await page.keyboard.press('Escape');
  await expect(page.locator('.chart-panel')).toHaveCount(0);
  expect(await screenName(page)).toBe('sea');

  await chartFromSea(page);
  const box = (await page.locator('.chart-map canvas').first().boundingBox())!;
  // Open water off the coast.
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.6);
  await expect(page.locator('#proposal-destination')).toHaveCount(1);
  await screenshot(page, 'escape-chart-card');
  await page.keyboard.press('Escape');
  await expect(page.locator('#proposal-destination')).toHaveCount(0);
  expect(await screenName(page)).toBe('chart');
  await page.keyboard.press('Escape');
  await expect(page.locator('.chart-panel')).toHaveCount(0);
  expect(await screenName(page)).toBe('sea');
});

test('help lists Escape on the planning chart', async ({ open }) => {
  const page = await moored(open);
  await button(page, 'Set sail').click();
  await chartFromSea(page);
  await page.keyboard.press('F1');
  await expect(page.locator('#help-backToShip')).toHaveText('Back to the ship; a course card closes first');
});

const TOWN = [['Market', 'm'], ['Tavern', 't'], ['Shipyard', 'y'], ['Ledger', 'l'], ['Wind calendar', 'c'], ['Favors', 'f']] as const;

for (const [name, key] of TOWN) {
  test(`on the ${name} screen the way back shows Esc, and Escape takes it`, async ({ open }) => {
    const page = await moored(open);
    await page.keyboard.press(key);
    await expect(cap(page, 'Back to port')).toHaveText('Esc');
    await clearOfWords(page, 'Back to port');
    await expect(page.locator('.port-menu')).toHaveCount(0);
    await screenshot(page, `escape-${name.split(' ')[0]!.toLowerCase()}`);
    await page.keyboard.press('Escape');
    await expect(page.locator('.port-menu')).toBeVisible();
  });
}

test('Escape with a question open closes the question only, on the load and the save screen', async ({ open }) => {
  const page = await moored(open);
  await button(page, 'Save').click();
  await button(page, 'Save in Slot 2').click();
  await expect(page.locator('#saved')).toHaveText('Saved in Slot 2.');
  await button(page, 'Save in Slot 2').click();
  await expect(page.getByText(/^Replace the save from /)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/^Replace the save from /)).toHaveCount(0);
  expect(await screenName(page)).toBe('save');
  await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();

  await button(page, 'Load').click();
  await button(page, 'Load Slot 2').click();
  await expect(page.getByText(/^Load this save\?/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/^Load this save\?/)).toHaveCount(0);
  expect(await screenName(page)).toBe('load');
  await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
});
