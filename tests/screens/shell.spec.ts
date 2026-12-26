import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatDate, fromDayNumber, toSave } from '../../src/sim';
import { newState, testWorld, travelled } from '../rules/helpers';
import { portLines } from '../../src/ui/new-game-words';
import { expect, screenshot, test } from './fixtures';
import { fits, unbroken } from './patron-states';
import { holdTextFloor } from './text-floor';

const world = testWorld();
const { startingSilver } = world.config;
const firstDay = formatDate(fromDayNumber(0, world.config.startDate));
const silver = (amount: number) => `${amount.toLocaleString('en-GB')} silver`;

/** A save that is nothing like a new game, so that loading it can be told apart. */
function savedGame(): string {
  const state = Object.assign(travelled(world, newState(world, 7)), { silver: 1234 });
  state.place = { kind: 'port', port: 'muscat' };
  return toSave(world, state);
}

test('the title, a new game at Aden, and back', async ({ open }) => {
  const { page, app } = await open();
  await expect(page.getByRole('heading', { name: 'Monsoon' })).toBeVisible();
  await expect(page.getByText('The Indian Ocean, 1480')).toBeVisible();
  await expect(page.getByRole('button')).toHaveText(
    app ? ['New game', 'Continue', 'Load', 'Help (F1)', 'Quit'] : ['New game', 'Continue', 'Load', 'Help (F1)'],
  );
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await expect(page.getByText('There is no saved game yet.')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, 'title');

  await page.getByRole('button', { name: 'New game' }).click();
  await expect(page.getByRole('radio')).toHaveCount(world.ports.length);
  const standard = world.ports.find((port) => port.id === world.config.defaultStartPort)!;
  await expect(page.getByRole('radio', { name: standard.name, exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: standard.name, exact: true })).toBeFocused();
  // Each port says where it lies, what is cheap there, who holds court and what its shipyard sells.
  for (const [i, port] of world.ports.entries()) {
    // A space as typed, where the screen holds one a line cannot break at.
    const plain = (text: string) => text.replaceAll('\u00a0', ' ');
    const said = portLines(world, port.id);
    const card = page.locator('.choice').nth(i);
    await expect(card.locator('.place-name')).toHaveText(port.name);
    await expect(card.locator('.port-lies')).toHaveText(plain(said.lies));
    await expect(card.locator('.port-rows .caps-label')).toHaveText(['Cheap here', 'Court', 'Shipyard']);
    await expect(card.locator('.port-cheap, .port-court, .port-yard'))
      .toHaveText([said.cheap, said.court, said.yard].map(plain));
    await expect(card.getByRole('radio')).toHaveAccessibleName(port.name);
  }
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => document.fonts.ready);
  await fits(page);
  await unbroken(page, '.choice');
  // The labels line up down each card and across each row of cards, as do their values.
  for (const part of ['.port-rows .caps-label', '.port-cheap, .port-court, .port-yard']) {
    const lefts = await page.locator('.choice').evaluateAll((cards, selector) => cards.map((card) => [
      ...card.querySelectorAll(selector)].map((each) => Math.round(each.getBoundingClientRect().left - card.getBoundingClientRect().left))), part);
    expect(new Set(lefts.flat()).size).toBe(1);
  }
  await holdTextFloor(page, 'new game');
  await screenshot(page, 'new-game');

  await page.getByText('Aden', { exact: true }).click();
  await page.getByRole('button', { name: 'Begin' }).click();
  await expect(page.getByRole('heading', { name: 'Aden' })).toBeVisible();
  await expect(page.getByText(firstDay)).toBeVisible();
  await expect(page.locator('#silver')).toHaveText(startingSilver.toLocaleString('en-GB'));
  await screenshot(page, 'port');

  // Without `?debug=1` there is no handle on the game or the chart: only the host's own object.
  await page.getByRole('button', { name: 'Set sail' }).click();
  await expect(page.locator('.chart-map canvas').first()).toBeVisible();
  expect(await page.evaluate(() => Object.keys(window).filter((key) => /monsoon/i.test(key)))).toEqual(['monsoon']);
  await page.getByRole('button', { name: 'Back to port' }).click();

  await page.getByRole('button', { name: 'Title' }).click();
  await expect(page.getByRole('heading', { name: 'Monsoon' })).toBeVisible();
});

test('the keyboard alone starts a game, with a visible focus ring', async ({ open }) => {
  const { page } = await open();
  const newGame = page.getByRole('button', { name: 'New game' });
  await expect(newGame).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(newGame).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  const standard = world.ports.findIndex((port) => port.id === world.config.defaultStartPort);
  const [next, previous] = [world.ports[standard + 1]!, world.ports[standard - 1]!];
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: next.name, exact: true })).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Begin' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Market' })).toBeFocused();
  await expect(page.getByRole('heading', { name: next.name, exact: true })).toBeVisible();

  // And with Begin clicked.
  await page.getByRole('button', { name: 'Title' }).click();
  await page.getByRole('button', { name: 'New game' }).click();
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Begin' }).click();
  await expect(page.getByRole('heading', { name: previous.name, exact: true })).toBeVisible();
});

test('Continue and Load bring back a written save', async ({ open, userData }) => {
  let { page, app } = await open();
  await page.evaluate((text) => window.monsoon!.saves.write('slot-2', text), savedGame());
  if (app) {
    expect(readFileSync(join(userData, 'saves', 'slot-2.json'), 'utf8')).toContain('monsoon-save');
    await app.close();
    ({ page } = await open());
  } else {
    await page.reload();
  }

  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Muscat' })).toBeVisible();
  await expect(page.locator('#silver')).toHaveText((1234).toLocaleString('en-GB'));

  await page.getByRole('button', { name: 'Title' }).click();
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.locator('#slot-row-autosave .summary')).toHaveText('Empty');
  await expect(page.locator('#slot-row-autosave').getByRole('button')).toHaveCount(0);
  await expect(page.locator('#slot-row-slot-2 .summary')).toHaveText(`Muscat, ${firstDay}, 1,234 silver`);
  await screenshot(page, 'load-screen');
  await page.getByRole('button', { name: 'Load Slot 2' }).click();
  await expect(page.getByRole('heading', { name: 'Muscat' })).toBeVisible();
});

for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1080]] as const) {
  test(`the whole stage is in a ${width} × ${height} window, at 16:9`, async ({ open }) => {
    const { page } = await open();
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([width, height]);
    await expect.poll(async () => (await page.locator('#stage').boundingBox())!.height).toBeCloseTo(height, 0);
    const box = (await page.locator('#stage').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(-0.5);
    expect(box.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(height + 0.5);
    expect(box.width / box.height).toBeCloseTo(16 / 9, 3);
  });
}

test('focusing a control beyond the stage’s edge does not scroll the stage', async ({ open }) => {
  const { page } = await open();
  await expect(page.getByRole('heading', { name: 'Monsoon' })).toBeVisible();
  const found = await page.evaluate(() => {
    const stage = document.getElementById('stage')!;
    const low = document.createElement('button');
    low.style.cssText = 'position: absolute; top: 2000px';
    stage.append(low);
    low.focus();
    const found = { focused: document.activeElement === low, scrolled: stage.scrollTop };
    low.remove();
    return found;
  });
  expect(found).toEqual({ focused: true, scrolled: 0 });
});

test.describe('in Electron only', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'electron', 'needs the Electron app'));

  test('the page has window.monsoon and nothing of Node, and the smoke run’s switches do nothing', async ({ open }) => {
    // Set for a start without --smoke, which must not read them.
    const switches = ['MONSOON_SMOKE_FAIL_SAVE', 'MONSOON_SMOKE_CHANGE_LOAD', 'MONSOON_SMOKE_CONSOLE_ERROR'];
    for (const name of switches) process.env[name] = '1';
    const { page } = await open();
    for (const name of switches) delete process.env[name];
    expect(await page.evaluate(() => window.monsoon!.saves.write('slot-1', 'x').then(() => 'written', String))).toBe('written');
    expect(
      await page.evaluate(() => ({
        host: Object.keys(window.monsoon!).sort(),
        saves: Object.keys(window.monsoon!.saves).sort(),
        require: typeof (window as unknown as Record<string, unknown>)['require'],
        process: typeof (window as unknown as Record<string, unknown>)['process'],
      })),
    ).toEqual({ host: ['closeReady', 'onCloseAsked', 'quit', 'saves'], saves: ['list', 'read', 'write'], require: 'undefined', process: 'undefined' });
  });

  test('a bad slot name is refused by the main process', async ({ open, problems }) => {
    const { page } = await open();
    const refusal = await page.evaluate(() => window.monsoon!.saves.write('../out', 'x').then(() => 'written', String));
    expect(refusal).toMatch(/Not a save slot name/);
    expect(problems).toEqual([]);
  });

  test('the window has no menu, and new windows are refused', async ({ open }) => {
    const { page, app } = await open();
    expect(await app!.evaluate(({ Menu }) => Menu.getApplicationMenu())).toBeNull();
    expect(await page.evaluate(() => window.open('https://example.com') === null)).toBe(true);
    expect(app!.windows()).toHaveLength(1);
  });

  test('the window keeps the page shut off from Node', async ({ open }) => {
    const { app } = await open();
    const preferences = await app!.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]!.webContents as unknown as {
        getLastWebPreferences(): Record<string, unknown>;
      };
      const { contextIsolation, nodeIntegration, sandbox } = contents.getLastWebPreferences();
      return { contextIsolation, nodeIntegration, sandbox };
    });
    expect(preferences).toEqual({ contextIsolation: true, nodeIntegration: false, sandbox: true });
  });

  test('Quit closes the app', async ({ open }) => {
    const { page, app } = await open();
    const closed = app!.waitForEvent('close');
    await page.getByRole('button', { name: 'Quit' }).click();
    await closed;
  });
});
