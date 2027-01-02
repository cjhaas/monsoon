import type { Page } from '@playwright/test';
import { chmodSync, existsSync, mkdirSync, readFileSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_WIDTH } from '../../src/chart/view';
import { formatDate, fromDayNumber, readSummary, type GameState } from '../../src/sim';
import { testWorld } from '../rules/helpers';
import { expect, screenshot, test, type Game } from './fixtures';
import { chartFromSea, openPlanningChart } from './to-chart';

const world = testWorld();
const QUERY = 'debug=1&seed=1';
/** The date a new game starts on, and the one after, as the screens write them. */
const FIRST_DAY = formatDate(fromDayNumber(0, world.config.startDate));
const SECOND_DAY = formatDate(fromDayNumber(1, world.config.startDate));

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const row = (page: Page, slot: string) => page.locator(`#slot-row-${slot}`);
const saveFile = (userData: string, name: string) => join(userData, 'saves', name);

const onlyIn = (project: 'electron' | 'chromium') => () =>
  test.skip(test.info().project.name !== project, `for the ${project} project`);

async function sized({ page }: Game): Promise<Page> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function newGame(page: Page): Promise<void> {
  await button(page, 'New game').click();
  await button(page, 'Begin').click();
  await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
}

async function saveTo(page: Page, slot: number): Promise<void> {
  await button(page, 'Save').click();
  await button(page, `Save in Slot ${slot}`).click();
  const replace = button(page, 'Replace');
  await expect(replace.or(page.getByText(`Saved in Slot ${slot}.`))).toBeVisible();
  if (await replace.isVisible()) await replace.click();
  await expect(page.locator('#saved')).toHaveText(`Saved in Slot ${slot}.`);
  await button(page, 'Back to port').click();
}

async function setCourse(page: Page, id: string): Promise<void> {
  const port = world.ports.find((entry) => entry.id === id)!;
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
  const at = await page.evaluate((position) => window.monsoonChart!.project(position), port);
  const box = (await page.locator('.chart-map').boundingBox())!;
  await page.mouse.click(box.x + (at.x * box.width) / MAP_WIDTH, box.y + (at.y * box.width) / MAP_WIDTH);
  await button(page, 'Sail this course').click();
}

test('a favor the rules no longer allow is withdrawn from an old save, and told once', async ({ open }) => {
  const page = await sized(await open(QUERY));
  // Written by the game as it was before goods had sources.
  const old = readFileSync(new URL('../rules/fixtures/save-before-goods-sources.json', import.meta.url), 'utf8');
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), old);
  await button(page, 'Load').click();
  await button(page, 'Load Slot 1').click();
  await expect(page.locator('.port-menu')).toBeVisible();
  await expect(page.locator('#lately li').filter({ hasText: 'withdrawn' }))
    .toHaveText([/: The favor for the King of Kotte no longer stands and is withdrawn\.$/]);
  expect((await stateOf(page)).favours.map((favour) => favour.patron)).toEqual(['cochin']);
});

test('the save and load screens open and close', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await newGame(page);
  for (const name of ['Save', 'Load']) {
    for (const close of ['button', 'Escape']) {
      await button(page, name).click();
      await expect(row(page, 'autosave')).toBeVisible();
      if (close === 'button') await button(page, 'Back to port').click();
      else await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
    }
  }
  // Over the chart they stop the clock, and give it back as it was.
  await openPlanningChart(page);
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
  for (const name of ['Save', 'Load']) {
    await button(page, name).click();
    await expect(row(page, 'slot-1')).toBeVisible();
    expect(await page.evaluate(() => window.monsoonChart!.clock().paused)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.overlay')).toHaveCount(0);
    expect(await page.evaluate(() => window.monsoonChart!.clock().paused)).toBe(false);
  }
});

test('a saved game comes back exactly after the game is started again', async ({ open }) => {
  let game = await open(QUERY);
  let page = await sized(game);
  await newGame(page);
  await button(page, 'Market').click();
  await page.locator('#good-pepper').click();
  await page.locator('#counter input').fill('10');
  await page.locator('#buy').click();
  await button(page, 'Back to port').click();
  await saveTo(page, 1);
  const saved = await stateOf(page);
  expect(saved.cargo['pepper']).toBe(10);

  if (game.app) {
    await game.app.close();
    game = await open(QUERY);
  } else {
    await page.reload();
  }
  page = await sized(game);
  await button(page, 'Load').click();
  await expect(row(page, 'slot-1').locator('.summary')).toHaveText(
    `Calicut, ${FIRST_DAY}, ${saved.silver.toLocaleString('en-GB')} silver`,
  );
  await button(page, 'Load Slot 1').click();
  await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
  expect(await stateOf(page)).toEqual(saved);
});

test('an occupied slot asks before it is replaced', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await newGame(page);
  await saveTo(page, 1);
  await button(page, 'Sleep one day').click();
  await button(page, 'Save').click();
  const summary = row(page, 'slot-1').locator('.summary');
  const before = (await summary.textContent())!;
  await screenshot(page, 'save-screen');
  await button(page, 'Save in Slot 1').click();
  await expect(row(page, 'slot-1').locator('.question')).toHaveText(`Replace the save from ${FIRST_DAY}?`);
  await screenshot(page, 'save-overwrite');
  await button(page, 'Cancel').click();
  await expect(summary).toHaveText(before);
  await button(page, 'Back to port').click();
  await button(page, 'Load').click();
  await expect(summary).toHaveText(before);
  // A game is in hand, so loading asks too.
  await button(page, 'Load Slot 1').click();
  await expect(row(page, 'slot-1').locator('.question')).toContainText('Your present game since the last save will be lost.');
  await button(page, 'Load it').click();
  await expect(page.locator('#date')).toHaveText(FIRST_DAY);
});

test.describe('on disk', () => {
  test.beforeEach(onlyIn('electron'));

  test('arriving saves the game, and Continue takes it up', async ({ open, userData }) => {
    const page = await sized(await open(QUERY));
    await newGame(page);
    await openPlanningChart(page);
    await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
    await button(page, /8×/).click();
    expect(existsSync(saveFile(userData, 'autosave.json'))).toBe(false);
    await setCourse(page, 'colombo');
    await expect(page.getByRole('heading', { name: 'Colombo' })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => existsSync(saveFile(userData, 'autosave.json'))).toBe(true);
    const summary = readSummary(readFileSync(saveFile(userData, 'autosave.json'), 'utf8'));
    expect(summary).toMatchObject({ ok: true, summary: { port: 'colombo' } });
    const arrived = await stateOf(page);
    await button(page, 'Title').click();
    await button(page, 'Continue').click();
    await expect(page.getByRole('heading', { name: 'Colombo' })).toBeVisible();
    expect(await stateOf(page)).toEqual(arrived);
  });

  test('a damaged save gives the one before, with a word; with none left it says so', async ({ open, userData }) => {
    const page = await sized(await open(QUERY));
    await newGame(page);
    await saveTo(page, 1);
    await button(page, 'Sleep one day').click();
    await saveTo(page, 1);
    await button(page, 'Title').click();
    truncateSync(saveFile(userData, 'slot-1.json'), 40);

    await button(page, 'Load').click();
    await expect(row(page, 'slot-1').locator('.summary')).toContainText(FIRST_DAY);
    await expect(row(page, 'slot-1').locator('.summary')).toContainText('(earlier version)');
    await button(page, 'Load Slot 1').click();
    await expect(page.locator('#damaged')).toContainText(
      `The latest save in this slot was damaged and could not be read. An earlier save, from ${FIRST_DAY}, was loaded instead.`,
    );
    await page.getByText('Details').click();
    await expect(page.locator('.dialog li')).toContainText('The latest save:');
    await screenshot(page, 'load-damaged-message');
    await button(page, 'OK').click();
    await expect(page.locator('#date')).toHaveText(FIRST_DAY);

    // The autosave made on leaving is put out of the way, so only the slot is in question.
    await button(page, 'Title').click();
    truncateSync(saveFile(userData, 'slot-1.1.json'), 40);
    await button(page, 'Load').click();
    await expect(row(page, 'slot-1').locator('.summary')).toContainText('This save cannot be read.');
    await expect(row(page, 'slot-1').getByRole('button')).toHaveCount(0);
  });

  test('a game saved at sea comes back to the sailing view, stopped, with its course', async ({ open }) => {
    let game = await open(QUERY);
    let page = await sized(game);
    await newGame(page);
    await openPlanningChart(page);
    await setCourse(page, 'kilwa');
    await expect.poll(async () => (await stateOf(page)).place.kind).toBe('sea');
    await button(page, 'Save').click();
    await button(page, 'Save in Slot 1').click();
    await expect(page.locator('#saved')).toHaveText('Saved in Slot 1.');
    // The clock stands still under the save screen.
    const saved = await stateOf(page);
    await game.app!.close();

    game = await open(QUERY);
    page = await sized(game);
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    await expect(page.locator('.sea-screen')).toBeVisible();
    await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
    expect(await page.evaluate(() => window.monsoonChart!.clock().paused)).toBe(true);
    expect((await page.evaluate(() => window.monsoonChart!.drawn()))!.course).toBe(true);
    const loaded = await stateOf(page);
    expect(loaded.course?.destinationPort).toBe('kilwa');
    expect(loaded).toEqual(saved);
  });

  test('a folder that cannot be written to is told of, and play goes on', async ({ open, userData }) => {
    const folder = join(userData, 'saves');
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, 0o500);
    const page = await sized(await open(QUERY));
    await newGame(page);
    for (let day = 0; day < 30; day += 1) await button(page, 'Sleep one day').click();
    await expect(page.locator('#save-problem')).toContainText('The game could not be saved: EACCES');
    await button(page, 'Sleep one day').click();
    await expect(page.locator('#days-in-port')).toHaveText('Day 32 in port');
    chmodSync(folder, 0o700);
  });

  test('Quit waits for the game to be written', async ({ open, userData }) => {
    const { app, page } = await open(QUERY);
    await newGame(page);
    await button(page, 'Sleep one day').click();
    await button(page, 'Title').click();
    const closed = app!.waitForEvent('close');
    await button(page, 'Quit').click();
    await closed;
    expect(readSummary(readFileSync(saveFile(userData, 'autosave.json'), 'utf8'))).toMatchObject({ ok: true });
  });
});

test('a save that fails is told of in the port and on the chart', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await newGame(page);
  await page.evaluate(() => window.monsoonGame!.failSaves('the disk is full'));
  await button(page, 'Save').click();
  await button(page, 'Save in Slot 1').click();
  await expect(page.locator('#saved')).toHaveText('⚠ The game could not be saved: the disk is full');
  await button(page, 'Back to port').click();
  for (let day = 0; day < 30; day += 1) await button(page, 'Sleep one day').click();
  await expect(page.locator('#save-problem')).toHaveText('⚠ The game could not be saved: the disk is full');
  await openPlanningChart(page);
  await expect(page.locator('#save-problem')).toHaveText('⚠ The game could not be saved: the disk is full');
});

test('a game that could not be saved on leaving can be gone back to', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await newGame(page);
  await button(page, 'Sleep one day').click();
  await page.evaluate(() => window.monsoonGame!.failSaves('the disk is full'));
  await button(page, 'Title').click();
  await expect(page.locator('#save-problem')).toHaveText('⚠ The game could not be saved: the disk is full');
  await button(page, 'Return to the game').click();
  await expect(page.locator('#date')).toHaveText(SECOND_DAY);
  // With the disk well again, leaving saves it.
  await page.evaluate(() => window.monsoonGame!.failSaves(null));
  await button(page, 'Title').click();
  await button(page, 'Continue').click();
  await expect(page.locator('#date')).toHaveText(SECOND_DAY);
});

test('a career written over by a new game is had back from the earlier versions', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await newGame(page);
  await button(page, 'Sleep one day').click();
  await button(page, 'Title').click();
  await button(page, 'New game').click();
  await page.getByText('Aden', { exact: true }).click();
  await button(page, 'Begin').click();
  await button(page, 'Sleep one day').click();
  await button(page, 'Title').click();
  await button(page, 'Load').click();
  const autosave = row(page, 'autosave');
  await expect(autosave.locator('.summary')).toContainText('Aden');
  await expect(autosave.locator('.earlier li')).toBeHidden();
  await autosave.getByText('Earlier versions').click();
  await expect(autosave.locator('.earlier li')).toContainText(`Calicut, ${SECOND_DAY}`);
  await autosave.locator('.earlier').getByRole('button', { name: /earlier version 1/ }).click();
  await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
  // It is now what Continue finds, without anything more being done.
  await button(page, 'Title').click();
  await button(page, 'Continue').click();
  await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
});

test.describe('closing and ruin, on disk', () => {
  test.beforeEach(onlyIn('electron'));

  test('closing the window saves the game', async ({ open }) => {
    let game = await open(QUERY);
    let page = await sized(game);
    await newGame(page);
    await button(page, 'Market').click();
    await page.locator('#good-pepper').click();
    await page.locator('#buy').click();
    const closed = game.app!.waitForEvent('close');
    await game.app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await closed;
    game = await open(QUERY);
    page = await sized(game);
    await button(page, 'Continue').click();
    await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
    expect((await stateOf(page)).cargo['pepper']).toBe(1);
  });

  test('Continue says when the most recent save is ruined and an older game is taken', async ({ open, userData }) => {
    const page = await sized(await open(QUERY));
    await newGame(page);
    await saveTo(page, 1);
    await button(page, 'Sleep one day').click();
    await button(page, 'Title').click();
    await button(page, 'Load').click();
    await expect(row(page, 'autosave').locator('.summary')).toContainText(SECOND_DAY);
    truncateSync(saveFile(userData, 'autosave.json'), 40);
    await button(page, 'Back').click();
    await button(page, 'Continue').click();
    await expect(page.locator('#damaged')).toContainText(
      `The most recent save, in Autosave, could not be read. An older game, from ${FIRST_DAY}, was loaded instead.`,
    );
    await page.getByText('Details').click();
    await expect(page.locator('.dialog li').first()).toContainText('Autosave:');
    await button(page, 'OK').click();
    await expect(page.locator('#date')).toHaveText(FIRST_DAY);
  });
});
