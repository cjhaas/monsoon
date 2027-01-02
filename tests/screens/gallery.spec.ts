// Every screen and state, pictured, and a short career played through the screens.
// The pictures and a page showing them are written under reports/screens/.

import type { ElectronApplication, Page } from '@playwright/test';
import { mkdirSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_WIDTH } from '../../src/chart/view';
import { dayNumber, dispatch, fromDayNumber, toDayNumber, toSave, turnShifts, windAt, type GameState } from '../../src/sim';
import { newState, testWorld } from '../rules/helpers';
import { beforeRetiringFullest, burdened, dayOn, loadSlot, middling, onDay, owning, poor, rich, richest } from './career-states';
import { expect, test, type Game } from './fixtures';
import {
  freshStart, fullestMarket, fullHold, littleSilver, noSilverForSupplies, oneEnvoy, stayAway,
  threeWords, twoAboard, visitedBefore,
} from './market-states';
import { onePort, threePorts, twelvePorts } from './ledger-states';
import { away, byReef, caught, pirates, reefAstern, squall, trader, with_ } from './meetings-states';
import {
  captain, carrying, doneThenOffer, fits, fullest, holding, JOBS, known, load, mostNews, offering, stand,
  threeAndADebt, threeAndSixDebts,
} from './patron-states';
import {
  afterCareer, arrived, bound, closedCoast, debtOnly, fiveInTown, fullCrew, fullestPort, lastYear, noPatron, owes, owing,
  shortCrew,
} from './port-states';
import {
  boundWithDamage, crowdedYard, damagedHull, favoredHere, fullestYard, largerForSale, ownMerchantman, soundHull,
  tooLittleSilver, tooManyCrew, tooMuchCargo, tooMuchWithEnvoy,
} from './shipyard-states';
import { aboutToSight, allSighted, cleanedOut, closedIn, fullAt, lyingAt } from './settlement-states';
import { nextWindFarOff, noRumour } from './tavern-states';
import { chartValuesOnOneLine } from './one-line';
import { moored, SEA_LOOKS, stoppedAtLine, TYPES, underWay } from './ship-states';
import { holdTextFloor } from './text-floor';
import { loadGame, manned, nearEastEdge, nearLand, nearSouthEdge, ready, sailedWest, shortOfStores, underHeading, worn } from './sea-states';
import { chartFromSea, openPlanningChart, sailAndReturn } from './to-chart';

const world = testWorld();
const FOLDER = 'reports/screens/gallery';
const QUERY = 'debug=1&seed=1';
const GROUPS = [
  'Title and new game', 'Port', 'Market and tavern', 'Shipyard', 'Waiting', 'Wind calendar', 'Chart and sailing',
  'Ledger', 'Saving and loading', 'When things go wrong', 'Help', 'A short career', 'Audiences and favors',
  'Property and retirement', 'Shared parts', 'Sailing view', 'Settlements', 'Things at sea', 'The ship from above',
];

/** How many pictures each group has so far, whichever test took them. */
const taken = new Map<string, number>();

/** Takes the pictures of one group, numbered in the order taken. */
function camera(page: () => Page, group: string) {
  const number = String(GROUPS.indexOf(group) + 1).padStart(2, '0');
  return async (name: string) => {
    await page().evaluate(() => document.fonts.ready);
    if (await page().locator('.chart-map').count()) {
      await page().waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
      // Two frames, so that what was last asked for is on the canvas.
      await page().evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    const nth = (taken.get(group) ?? 0) + 1;
    taken.set(group, nth);
    const file = `${number}-${String(nth).padStart(2, '0')}-${name}`;
    await page().screenshot({ path: join(FOLDER, `${file}.png`) });
    // Every state pictured is held to the smallest size of text.
    await holdTextFloor(page(), file);
    await chartValuesOnOneLine(page(), file);
  };
}

async function sized({ page }: Game): Promise<Page> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  return page;
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const url = (query: string) => `app://monsoon/index.html?${query}&${QUERY}`;

/** The ledger's group: the grid each way with one, three and twelve ports, a good's page, and at sea. */
async function ledgerPictures(page: Page): Promise<void> {
  const ledger = camera(() => page, 'Ledger');
  await page.goto(url('screen=port'));
  for (const [name, state] of [['one-port', onePort()], ['three-ports', threePorts()], ['twelve-ports', twelvePorts()]] as const) {
    await loadSlot(page, state);
    await button(page, 'Ledger').click();
    for (const [way, label] of [['selling', 'I\u2019m selling'], ['buying', 'I\u2019m buying']] as const) {
      await button(page, label).click();
      await fits(page);
      await ledger(`ledger-${way}-${name}`);
    }
    await button(page, 'Back to port').click();
  }
  await loadSlot(page, threePorts());
  await button(page, 'Ledger').click();
  await button(page, 'Pepper').click();
  for (const [name, good] of [['with-a-run', 'pepper'], ['with-no-gain', 'cinnamon'], ['nobody-sells', 'gold']] as const) {
    await page.locator(`#ledger-choice-${good}`).click();
    await fits(page);
    await ledger(`ledger-good-${name}`);
  }
  await button(page, 'Back to port').click();
  await loadGame(page, underHeading(68, 11, 250));
  await ready(page);
  await button(page, 'Ledger').click();
  await fits(page);
  await ledger('ledger-from-the-sailing-view');
}

function dayOf(month: number, date: number): number {
  for (let day = 0; ; day += 1) {
    const found = fromDayNumber(day, world.config.startDate);
    if (found.month === month && found.day === date) return day;
  }
}

const setDay = (page: Page, day: number) => page.evaluate((to) => window.monsoonGame!.setDay(to), day);
const setChartDay = (page: Page, day: number) => page.evaluate((to) => window.monsoonChart!.setDay(to), day);

async function newGame(page: Page): Promise<void> {
  await button(page, 'New game').click();
  await button(page, 'Begin').click();
  await expect(heading(page, 'Calicut')).toBeVisible();
}

/** Clicks a port on the chart, which proposes a course there. */
async function propose(page: Page, id: string): Promise<void> {
  const port = world.ports.find((entry) => entry.id === id)!;
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null);
  const at = await page.evaluate((position) => window.monsoonChart!.project(position), port);
  const box = (await page.locator('.chart-map').boundingBox())!;
  await page.mouse.click(box.x + (at.x * box.width) / MAP_WIDTH, box.y + (at.y * box.width) / MAP_WIDTH);
  await expect(page.locator('#proposal-destination')).toBeVisible();
}

async function sail(page: Page, id: string): Promise<void> {
  await openPlanningChart(page);
  await propose(page, id);
  await button(page, '8×').click();
  await button(page, 'Sail this course').click();
  const name = world.ports.find((entry) => entry.id === id)!.name;
  await expect(heading(page, name)).toBeVisible({ timeout: 60_000 });
}

test.describe('the gallery', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'electron', 'pictured once, in the app');
    test.setTimeout(120_000);
  });

  test.beforeAll(({}, testInfo) => {
    if (testInfo.project.name !== 'electron') return;
    rmSync(FOLDER, { recursive: true, force: true });
    mkdirSync(FOLDER, { recursive: true });
  });

  test.afterAll(({}, testInfo) => {
    if (testInfo.project.name === 'electron') writeIndex();
  });

  test('things at sea', async ({ open }, testInfo) => {
    test.skip(testInfo.project.name !== 'electron', 'pictured once, in the app');
    const page = await sized(await open(QUERY));
    const picture = camera(() => page, 'Things at sea');
    const set = async (state: GameState) => {
      await page.goto(url('seed=1'));
      await loadGame(page, state);
      await ready(page);
    };
    const untilTold = async (text: string) => {
      await page.keyboard.press(' ');
      await expect(page.locator('#notice')).toContainText(text, { timeout: 60_000 });
      await page.keyboard.press(' ');
    };
    const said = async (name: string) => {
      await expect(page.locator('.sea-thing').first()).toBeVisible();
      await picture(name);
    };
    await set(with_(pirates(away(-110, 40), { chasedFrom: 0 })));
    await said('a-sail-first-sighted-on-watch');
    await set(with_(trader(away(-70, 30), true)));
    await said('traders-known');
    await set(with_(pirates(away(75, 30), { known: true, chasedFrom: 0 })));
    await said('pirates-giving-chase');
    await set(with_(pirates(away(85, 0), { men: 8, chasedFrom: 0 })));
    await untilTold('bear away');
    await said('pirates-bearing-away');
    await set(with_(squall(away(-75, -27))));
    await said('a-squall-in-sight');
    await untilTold('Into a squall');
    await said('the-ship-inside-a-squall');
    await set(byReef(130));
    await untilTold('A reef');
    await said('a-reef-sighted');
    await set(byReef(40));
    await untilTold('struck a reef');
    await said('a-reef-struck');
    await set(reefAstern());
    await chartFromSea(page);
    await picture('a-reef-on-the-planning-chart');
    await set(caught(1648, { rice: 6 }));
    await said('caught-pay-or-give-cargo');
    await page.keyboard.press('p');
    await expect(page.locator('#caught-card')).toHaveCount(0);
    await picture('after-paying');
    await set(caught(1648));
    await said('caught-silver-only');
    await set(caught(10));
    await said('caught-nothing-to-give');
    await set(with_(pirates(away(75, 30), { known: true, chasedFrom: 0 })));
    await chartFromSea(page);
    await expect(page.locator('#watch')).toBeVisible();
    await picture('the-planning-chart-on-watch');
    await set(caught(1648, { rice: 6 }));
    await page.keyboard.press('F1');
    await expect(page.locator('.help')).toBeVisible();
    await picture('help-over-the-caught-card');
  });

  test('the ship from above', async ({ open }, testInfo) => {
    test.skip(testInfo.project.name !== 'electron', 'pictured once, in the app');
    const page = await sized(await open(QUERY));
    const picture = camera(() => page, 'The ship from above');
    const set = async (state: GameState) => {
      await loadGame(page, state);
      if (state.place.kind === 'port') await button(page, 'Set sail').click();
      await ready(page);
      await page.mouse.move(5, 500);
    };
    for (const type of TYPES) {
      for (const [which, off] of SEA_LOOKS) {
        await set(underWay(type, off));
        await picture(`${type}-${which}`);
      }
      await set(moored(type));
      await picture(`${type}-furled-in-port`);
    }
    await set(stoppedAtLine());
    await picture('stopped-at-the-closed-line');
  });

  test('the settlements', async ({ open }, testInfo) => {
    test.skip(testInfo.project.name !== 'electron', 'pictured once, in the app');
    const page = await sized(await open(QUERY));
    const picture = camera(() => page, 'Settlements');
    await loadGame(page, aboutToSight());
    await ready(page);
    await page.keyboard.press(' ');
    await expect(page.locator('#place-news')).toHaveText('A settlement');
    await page.keyboard.press(' ');
    await picture('first-sighted');
    await chartFromSea(page);
    await picture('mark-on-the-planning-chart');
    await page.goto(url('screen=port'));
    await loadGame(page, allSighted());
    await ready(page);
    await chartFromSea(page);
    await picture('all-on-the-planning-chart');
    await page.goto(url('screen=port'));
    await loadGame(page, { ...allSighted(), place: { kind: 'settlement', settlement: 'barawa' } });
    await button(page, 'Set sail').click();
    await ready(page);
    await chartFromSea(page);
    await page.keyboard.press('0');
    await ready(page);
    await picture('lying-at-one-on-the-chart');
    for (const [name, state] of [
      ['with-stock', lyingAt('kismayo')], ['with-none-left', cleanedOut()], ['with-a-full-hold', fullAt()],
      ['on-a-closed-coast', closedIn()],
    ] as const) {
      await page.goto(url('screen=port'));
      await loadGame(page, state);
      await expect(page.locator('#lies')).toBeVisible();
      await fits(page);
      await picture(name);
      await button(page, 'Market').click();
      await fits(page);
      await picture(`market-${name}`);
    }
  });

  test('title, new game, port, market and tavern', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const title = camera(() => page, 'Title and new game');
    await expect(page.getByText('There is no saved game yet.')).toBeVisible();
    await title('title-no-saves');
    await button(page, 'New game').click();
    await title('new-game');
    await fits(page);
    await button(page, 'Begin').click();
    const port = camera(() => page, 'Port');
    await port('port');
    const market = camera(() => page, 'Market and tavern');
    await button(page, 'Market').click();
    await market('market-new-game-nothing-aboard');
    await expect(page.locator('#none-aboard')).toHaveText('None aboard to sell.');
    await page.locator('#counter input').fill('30');
    await expect(page.locator('#counter input')).not.toHaveValue('30');
    await market('market-buy-stops-at-the-most');
    // Nearly all the silver is laid out, the dearest goods first, so that wages go unpaid at sea.
    for (const good of ['cinnamon', 'pepper', 'rice']) {
      await page.locator(`#good-${good}`).click();
      // Refused at nothing to buy, when Buy is too.
      if (await page.locator('#most').isEnabled()) await page.locator('#most').click();
      if (await page.locator('#buy').isEnabled()) await page.locator('#buy').click();
    }
    // With the silver gone, the counter says so.
    await page.locator('#good-cinnamon').click();
    await page.locator('#counter input').fill('1');
    await expect(page.locator('#why-buy')).toContainText('not enough silver');
    await market('market-silver-spent');
    // A button for each length of supplies in the data, each on one line.
    const supplies = page.locator('.supplies .offer:not(.ashore) button');
    await expect(supplies).toHaveText(world.upkeep.supplyDaysOffered.map((days) => new RegExp(`^${days} days? more: `)));
    const tallest = await supplies.evaluateAll((all) =>
      Math.max(...all.map((each) => {
        const words = document.createRange();
        words.selectNodeContents(each);
        return new Set([...words.getClientRects()].map((found) => Math.round(found.top))).size;
      })));
    expect(tallest).toBe(1);
    await button(page, 'Back to port').click();
    await button(page, 'Tavern').click();
    await market('tavern');
    await button(page, 'Back to port').click();

    await sail(page, 'colombo');
    await expect(page.locator('#lately')).toBeVisible();
    await port('port-on-arrival-with-lately');
    await button(page, 'Sleep one day').click();
    await expect(page.locator('#owed')).toHaveText(/^⚠ Owed: [\d,]+ silver\. It is taken from your silver when a day ends, in port or at sea/);
    await port('port-wages-owed');
    // The tiles and the nameplate hold their lines at their fullest: the longest port name and
    // date, the largest figures.
    const spill = await page.locator('#stage').evaluate((stage) => {
      const texts: Record<string, string> = {
        '.port-nameplate h2': 'Mogadishu', '#date': '30 September 1499', '#days-in-port': 'Day 888 in port',
        '#silver': '9,999,999', '#age': '60', '#food': '888 days', '#crew': '⚠ 40', '#hull': '100%',
      };
      for (const [selector, text] of Object.entries(texts)) stage.querySelector(selector)!.textContent = text;
      const figures = [...stage.querySelectorAll<HTMLElement>('.port-tiles .tile-figure')];
      const box = (selector: string) => stage.querySelector(selector)!.getBoundingClientRect();
      const [plate, view] = [box('.port-nameplate'), box('.port-view')];
      const meets = (other: DOMRect) => plate.left < other.right && other.left < plate.right
        && plate.top < other.bottom && other.top < plate.bottom;
      /** A line of the nameplate that has wrapped, or is wider than its room. */
      const broken = [...stage.querySelectorAll<HTMLElement>('.port-nameplate h2, .nameplate-when')]
        .filter((each) => {
          const words = document.createRange();
          words.selectNodeContents(each);
          const tops = new Set([...words.getClientRects()].map((found) => Math.round(found.top)));
          return tops.size > 1 || each.scrollWidth > each.clientWidth;
        }).map((each) => each.textContent);
      return {
        plate: {
          onPicture: plate.left >= view.left && plate.right <= view.right && plate.top >= view.top && plate.bottom <= view.bottom,
          onNews: meets(box('#lately')),
          onButtons: meets(box('.port-top')),
          broken,
        },
        tiles: figures.filter((each) => each.scrollWidth > each.clientWidth || each.offsetHeight > 50).map((each) => each.id),
        buttons: Math.max(...[...stage.querySelectorAll('.port-top button')].map((each) => each.scrollWidth - each.clientWidth)),
      };
    });
    expect(spill).toEqual({ plate: { onPicture: true, onNews: false, onButtons: false, broken: [] }, tiles: [], buttons: 0 });
    await openPlanningChart(page);
    await expect(page.locator('#owed')).toBeVisible();
    await port('chart-wages-owed');
    await button(page, 'Back to port').click();
    await button(page, 'Title').click();
    await expect(button(page, 'Continue')).toBeEnabled();
    await title('title-with-a-save');

    await atSeaPanel(page);

    await page.goto(url('screen=port'));
    await loadSlot(page, closedCoast());
    await expect(page.locator('#closed-notice')).toBeVisible();
    await port('port-coast-closed');
  });

  test('shipyard, waiting and the wind calendar', async ({ open }) => {
    const page = await sized(await open(`screen=shipyard&port=kilwa&${QUERY}`));
    const yard = camera(() => page, 'Shipyard');
    await yard('shipyard-ships-sold');
    await page.goto(url('screen=shipyard'));
    await expect(page.locator('#none-sold')).toBeVisible();
    await yard('shipyard-none-sold');
    await page.evaluate(() => window.monsoonGame!.setHull(65));
    await button(page, 'All').click();
    await yard('shipyard-hull-damaged');

    await page.goto(url('screen=wait'));
    const wait = camera(() => page, 'Waiting');
    await expect(page.locator('#far-off')).toBeVisible();
    await wait('wait-list-with-far-off');
    await page.locator('#far-off button').first().click();
    await wait('wait-confirm');
    await button(page, 'Not now').click();
    await button(page, 'The autumn turn of the wind').click();
    await button(page, 'Wait').click();
    await expect(page.locator('#happened')).toBeVisible();
    await wait('wait-result');

    await page.goto(url('screen=calendar'));
    const calendar = camera(() => page, 'Wind calendar');
    for (const [name, month] of [['january', 1], ['july', 7], ['october', 10]] as const) {
      await setDay(page, month === 10 ? dayOf(10, 1) : dayOf(month, 15));
      await calendar(`calendar-${name}`);
    }
  });

  test('the chart and sailing, and the ledger', async ({ open }) => {
    const page = await sized(await open(`screen=chart&view=whole&${QUERY}`));
    const chart = camera(() => page, 'Chart and sailing');
    for (const [name, month] of [['january', 1], ['july-coast-closed', 7]] as const) {
      await page.waitForFunction(() => window.monsoonChart !== undefined);
      await setChartDay(page, dayOf(month, 15));
      await chart(`chart-whole-${name}`);
    }
    await page.goto(url('screen=chart&view=close'));
    await chart('chart-close');

    await page.goto(url('screen=chart&view=whole'));
    await propose(page, 'kilwa');
    await expect(page.locator('#supply-warning')).toBeVisible();
    await chart('course-proposed-with-supply-warning');
    await sailAndReturn(page);
    await expect.poll(async () => (await page.evaluate(() => window.monsoonChart!.state())).place.kind).toBe('sea');
    for (const [i, speed] of world.config.speedSettings.entries()) {
      await page.keyboard.press(String(i + 1));
      await chart(`sailing-${speed}x`);
    }
    await page.keyboard.press(' ');
    await chart('sailing-paused');

    await ledgerPictures(page);
  });

  test('saving, loading, the things that go wrong, and help', async ({ open, userData }) => {
    const page = await sized(await open(QUERY));
    const saving = camera(() => page, 'Saving and loading');
    const wrong = camera(() => page, 'When things go wrong');
    const help = camera(() => page, 'Help');
    const slot = page.locator('#slot-row-slot-1');
    const file = (name: string) => join(userData, 'saves', name);

    await newGame(page);
    await button(page, 'Save').click();
    await expect(slot.locator('.summary')).toHaveText('Empty');
    await saving('save-empty');
    await button(page, 'Save in Slot 1').click();
    await expect(page.locator('#saved')).toHaveText('Saved in Slot 1.');
    await saving('save-done');
    await button(page, 'Save in Slot 1').click();
    await saving('save-overwrite-question');
    await button(page, 'Cancel').click();
    await button(page, 'Back to port').click();
    await button(page, 'Sleep one day').click();
    await button(page, 'Save').click();
    await button(page, 'Save in Slot 1').click();
    await button(page, 'Replace').click();
    await expect(page.locator('#saved')).toHaveText('Saved in Slot 1.');
    await button(page, 'Back to port').click();

    await button(page, 'Load').click();
    await expect(slot.getByText('Earlier versions')).toBeVisible();
    await saving('load-with-saves');
    await slot.getByText('Earlier versions').click();
    await saving('load-earlier-versions-open');
    await button(page, 'Load Slot 1').click();
    await saving('load-question');
    await button(page, 'Cancel').click();
    await button(page, 'Back to port').click();

    await page.keyboard.press('F1');
    await expect(page.locator('#help-owed')).toBeVisible();
    await help('help-over-the-port');
    await page.keyboard.press('Escape');
    await openPlanningChart(page);
    await page.keyboard.press('F1');
    await help('help-over-the-chart');
    await page.keyboard.press('Escape');
    await button(page, 'Back to port').click();
    await button(page, 'Tavern').click();
    await page.keyboard.press('F1');
    await expect(page.locator('#help-owed')).toBeVisible();
    await help('help-over-the-tavern');
    await page.keyboard.press('Escape');
    await button(page, 'Back to port').click();

    await page.evaluate(() => window.monsoonGame!.failSaves('the disk is full'));
    await button(page, 'Sleep one day').click();
    await button(page, 'Title').click();
    await expect(button(page, 'Return to the game')).toBeVisible();
    await wrong('save-problem-on-the-title');
    await button(page, 'Return to the game').click();
    // Thirty days bring the next autosave, which fails too.
    for (let day = 0; day < world.config.autosaveEveryDays; day += 1) await button(page, 'Sleep one day').click();
    await expect(page.locator('#save-problem')).toBeVisible();
    await wrong('save-problem-in-port');
    await openPlanningChart(page);
    await wrong('save-problem-on-the-chart');
    await button(page, 'Back to port').click();
    await page.evaluate(() => window.monsoonGame!.failSaves(null));
    await button(page, 'Title').click();

    truncateSync(file('slot-1.json'), 40);
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    await page.getByText('Details').click();
    await wrong('damaged-save-message');
    await button(page, 'OK').click();
    await button(page, 'Title').click();
    await expect(button(page, 'Continue')).toBeEnabled();
    // The newest save now is the autosave just made; with all its versions ruined, it is passed over.
    for (const name of readdirSync(join(userData, 'saves'))) {
      if (name.startsWith('autosave')) truncateSync(file(name), 40);
    }
    await button(page, 'Load').click();
    await button(page, 'Back').click();
    await button(page, 'Continue').click();
    await page.getByText('Details').click();
    await wrong('most-recent-save-passed-over');
    await button(page, 'OK').click();
  });

  test('a short career: pepper from Calicut to Aden', async ({ open }) => {
    // Nothing new at sea: the career is followed to the day.
    let game = await open(`${QUERY}&calm=1`);
    let page = await sized(game);
    const career = camera(() => page, 'A short career');
    const silver = async () => (await stateOf(page)).silver;
    await newGame(page);

    await button(page, 'Market').click();
    await page.locator('#good-pepper').click();
    await page.locator('#counter input').fill('12');
    const before = await silver();
    await page.locator('#buy').click();
    const cost = before - (await silver());
    await career('pepper-bought');
    await button(page, 'Back to port').click();

    // With seed 1, a new game starts shortly before the autumn turn of the wind. It is worth
    // waiting the few days for it, to have the wind behind a ship for Aden.
    await button(page, 'Wait for the wind').click();
    await button(page, 'The autumn turn of the wind').click();
    await button(page, 'Wait').click();
    await expect(page.locator('#happened')).toBeVisible();
    await career('waited-for-the-turn');
    await button(page, 'Done').click();

    // The wind takes weeks to swing right round, so the chart is looked at again every week,
    // and the ship waits until the voyage it foresees is one the hold can be victualled for.
    let days = Infinity;
    for (let week = 0; days > 30; week += 1) {
      expect(week, 'weeks waited for a fair wind').toBeLessThan(9);
      if (week > 0) {
        await button(page, 'Cancel').click();
        await button(page, 'Back to port').click();
        for (let day = 0; day < 7; day += 1) await button(page, 'Sleep one day').click();
      }
      await openPlanningChart(page);
      await propose(page, 'aden');
      const said = (await page.locator('#proposal').textContent())!;
      days = Number(/about (\d+) days? by the usual winds/.exec(said)![1]);
      console.log(`career: ${dayNumber(await stateOf(page), world)} days from the start, the chart foresees ${days} days to Aden`);
    }
    await career('course-to-aden-proposed');
    await button(page, 'Cancel').click();
    await button(page, 'Back to port').click();
    await button(page, 'Market').click();
    // Food and water for the voyage and a few days over, ten days at a time.
    const aboard = async () => Number(/^(\d+) days?$/.exec((await page.locator('#food').textContent())!)![1]);
    // Ten days over what the chart foresees, for a wind that may not hold.
    while ((await aboard()) < days + 10) await button(page, /^10 days more/).click();
    const supplied = await aboard();
    await career('supplies-taken');
    await button(page, 'Back to port').click();

    await sail(page, 'aden');
    await career('arrived-at-aden');
    const arrived = await stateOf(page);
    expect(arrived.cargo['pepper']).toBe(12);
    expect(arrived.owed).toBe(0);

    await button(page, 'Market').click();
    await page.locator('#good-pepper').click();
    await page.locator('#all-aboard').click();
    const unsold = await silver();
    await page.locator('#sell').click();
    const proceeds = (await silver()) - unsold;
    expect(proceeds).toBeGreaterThan(cost);
    await career('pepper-sold');
    await button(page, 'Back to port').click();
    console.log(
      `career: 12 pepper for ${cost}, sold at Aden for ${proceeds}, ${proceeds - cost} to the good; `
      + `estimate ${days} days, supplied for ${supplied}, arrived on day ${dayNumber(arrived, world)}`,
    );

    await button(page, 'Save').click();
    await button(page, 'Save in Slot 1').click();
    await expect(page.locator('#saved')).toHaveText('Saved in Slot 1.');
    const saved = await stateOf(page);
    await button(page, 'Back to port').click();
    await button(page, 'Title').click();
    await quit(game.app!, page);

    game = await open(QUERY);
    page = await sized(game);
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    await expect(heading(page, 'Aden')).toBeVisible();
    const loaded = await stateOf(page);
    expect(loaded.place).toEqual({ kind: 'port', port: 'aden' });
    expect(dayNumber(loaded, world)).toBe(dayNumber(saved, world));
    expect(loaded.silver).toBe(saved.silver);
    expect(loaded.cargo).toEqual(saved.cargo);
    await career('loaded-again');
  });

  test('audiences and favours', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const shot = camera(() => page, 'Audiences and favors');
    const home = async () => {
      if (await page.locator('.port-menu').count() === 0) await button(page, 'Back to port').click();
    };
    /** Loads a state and goes to its audience. */
    const audience = async (state: GameState, name: string) => {
      if (await page.locator('#standing').count()) await home();
      await load(page, state);
      await button(page, 'Audience').click();
      await shot(name);
    };

    await audience(offering(captain(), null), 'audience-no-offer');
    for (const [kind, job] of Object.entries(JOBS)) {
      await audience(offering(captain(), job), `audience-offer-${kind.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`);
    }
    await audience(offering(stand(captain(), 'calicut', 65), { ...JOBS.deliver, great: true, units: 18, payment: 4200 }), 'audience-great-favour-and-title');
    const dated = known();
    await audience(offering(dated.state, dated.job), 'audience-offer-known-day');
    await audience(offering(captain(), { ...JOBS.deliver, deadline: 'firstArrivals', acceptBy: 8 }), 'audience-offer-to-be-withdrawn');
    await audience(offering(stand(captain(), 'calicut', 0), null), 'audience-standing-stranger');
    await audience(offering(stand(captain(), 'calicut', 90), null), 'audience-standing-of-the-house');
    const owing = captain('calicut', 100);
    owing.patrons['calicut']!.debt = 920;
    await audience(owing, 'audience-debt');
    await audience(carrying(holding(offering(captain(), null), 'calicut', JOBS.deliver), 'cotton-cloth', 2, 'colombo'), 'audience-goods-held-ready');
    await button(page, 'Hand over').click();
    await shot('audience-after-handing-over');
    await audience(holding(offering(captain(), null), 'calicut', JOBS.houseGoods), 'audience-sum-held');
    await audience(holding(offering(captain(), null), 'calicut', JOBS.envoy), 'audience-envoy-held');
    await audience(fullest(), 'audience-fullest');
    await page.keyboard.press('F1');
    await shot('audience-help');
    await page.keyboard.press('Escape');
    await home();
    await shot('audience-port-menu');
    await button(page, 'Favors').click();
    await shot('favours-list-full');
    await home();
    await button(page, 'Wind calendar').click();
    await shot('favours-calendar-marks');
    await home();
    await openPlanningChart(page);
    await button(page, 'Favors').click();
    await shot('favours-over-the-chart');
    await button(page, 'Back to the chart').click();
    await shot('favours-chart-panel');
    await home();

    const debts = holding(holding(captain('kilwa'), 'aden', { ...JOBS.deliver, deadline: 'thisSeason' }), 'malindi', JOBS.houseGoods);
    debts.patrons['calicut']!.debt = 920;
    await load(page, debts);
    await button(page, 'Favors').click();
    await shot('favours-late-and-debt');
    await home();

    const near = known();
    await load(page, holding(holding(near.state, 'calicut', near.job), 'aden', { ...JOBS.envoy, port: 'cambay' }));
    await button(page, 'Favors').click();
    await shot('favours-list-known-day');
    await home();
    await button(page, 'Wind calendar').click();
    await shot('favours-calendar-known-day');
    await home();

    // What is still to be done, a closed coast to wait for, and a day or two to spare.
    const summer = Object.assign(captain('colombo'), { step: 232 * world.config.stepsPerDay });
    holding(summer, 'calicut', JOBS.houseGoods);
    holding(summer, 'cochin', JOBS.deliver);
    holding(summer, 'aden', { ...JOBS.envoy, port: 'calicut' });
    await load(page, summer);
    await button(page, 'Favors').click();
    await shot('favours-list-still-to-do');
    await home();

    const close = holding(captain('cochin'), 'calicut', JOBS.houseGoods, { calledElsewhere: true });
    close.favours[0]!.firstDay = 0;
    Object.assign(close.favours[0]!, { deadline: 'firstArrivals', change: 'autumn-turn', lastDay: 8 });
    await load(page, close);
    await button(page, 'Favors').click();
    await shot('favours-list-close-thing');
    await home();

    await load(page, threeAndADebt());
    await button(page, 'Favors').click();
    await shot('favours-list-three-and-a-debt');
    await fits(page);
    await home();

    await load(page, threeAndSixDebts());
    await button(page, 'Favors').click();
    await shot('favours-list-many-debts');
    await fits(page);
    await home();

    await load(page, holding(captain('colombo'), 'calicut', JOBS.stayAway));
    await button(page, 'Market').click();
    await shot('audience-market-warning');
    await page.locator('#good-rice').click();
    await page.locator('#buy').click();
    await shot('audience-market-confirmation');
    await button(page, 'Buy anyway').click();
    await shot('audience-market-after-breaking');
    await home();
    await shot('audience-port-lately-broken');

    // The audience as rebuilt: the states the pictures above do not show.
    for (const [value, name] of [[25, 'known'], [45, 'trusted'], [65, 'favored']] as const) {
      await audience(offering(stand(captain(), 'calicut', value), null), `audience-standing-${name}`);
    }
    await audience(offering(stand(captain(), 'calicut', 90), JOBS.houseGoods), 'audience-longest-name-and-title-with-offer');
    await audience(offering(captain(), { ...JOBS.houseGoods, units: 30, sum: 3000 }), 'audience-accept-refused-no-room');
    await button(page, 'Accept').evaluate((made: HTMLButtonElement) => (made.disabled = false));
    await button(page, 'Accept').click();
    await shot('audience-error-line');
    await audience(offering(captain('calicut', 100), JOBS.deliver), 'audience-gift-refused-no-silver');
    await audience(offering(captain(), null), 'audience-before-a-gift');
    await button(page, 'Give a gift of 500 silver').click();
    await shot('audience-gift-taken');
    const payer = captain();
    payer.patrons['calicut']!.debt = 920;
    await audience(payer, 'audience-debt-can-pay');
    await button(page, 'Pay 920 silver').click();
    await shot('audience-debt-paid');
    await audience(holding(offering(captain(), null), 'calicut', JOBS.stayAway), 'audience-staying-away-held');
    await audience(holding(offering(captain(), null), 'calicut', { ...JOBS.houseGoods, great: true }, { calledElsewhere: true }), 'audience-great-favour-held');
    await button(page, 'Pay the sum').click();
    await shot('audience-sum-paid');
    await audience(offering(captain(), JOBS.deliver), 'audience-before-accepting');
    await button(page, 'Accept').click();
    await shot('audience-after-accepting');
    await audience(doneThenOffer(), 'audience-before-done-and-new-offer');
    await button(page, 'Hand over').click();
    await shot('audience-done-and-new-offer');
    await audience(mostNews(), 'audience-before-most-news');
    await button(page, 'Hand over').click();
    await shot('audience-most-news');
    for (const port of ['kilwa', 'malindi', 'cambay']) {
      const patron = world.patrons.patrons.find((entry) => entry.port === port)!.id;
      await audience(offering(captain(port), null, patron), `audience-seal-${patron}`);
    }
  });

  test('property, age, retirement and the end of the career', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const shot = camera(() => page, 'Property and retirement');
    /** Back to where a save can be loaded from, then loads this state. */
    const take = async (state: GameState) => {
      const home = button(page, /^Back to (the title screen|port|the audience)$|^Not yet$/);
      while (await page.locator('.port-menu').count() === 0 && await home.count() > 0) await home.first().click();
      await loadSlot(page, state);
    };
    const property = async (state: GameState, name: string) => {
      await take(state);
      await button(page, 'Audience').click();
      await button(page, 'Property and title').click();
      await shot(name);
    };
    const standing = (value: number, silver: number) => offering(stand(captain('calicut', silver), 'calicut', value), null);

    await property(standing(20, 900), 'property-cannot-buy-yet');
    await property(standing(65, 60_000), 'property-can-buy');
    await button(page, 'Buy a house in the merchant quarter').click();
    await shot('property-confirmation');
    await button(page, 'Buy it').click();
    await shot('property-just-bought');
    await property(owning(standing(90, 12_000), 'calicut', ['house', 'compound', 'land']), 'property-held-all-three');
    await page.keyboard.press('F1');
    await shot('property-help');
    await page.keyboard.press('Escape');
    await take(captain());
    await shot('age-in-port');
    await take(burdened());
    await button(page, 'Retire').click();
    await shot('retire-confirmation');
    await take(beforeRetiringFullest());
    await button(page, 'Retire').click();
    await shot('retire-confirmation-fullest');
    for (const [name, make] of [['poor', poor], ['middling', middling], ['rich', rich], ['fullest', richest]] as const) {
      await take(make());
      await shot(`summary-${name}`);
    }
    await button(page, 'Back to the title screen').click();
    await expect(button(page, 'Continue: the life of a retired captain')).toBeVisible();
    await shot('title-continue-retired');
    await button(page, 'Load').click();
    // Each of the four lives opened above from a slot the player saves in now has its own.
    await expect(page.locator('[id^="slot-row-retired-"]')).toHaveCount(4);
    // The retired careers are at the foot of the list.
    await page.locator('.slots').evaluate((list) => (list.scrollTop = list.scrollHeight));
    await shot('load-list-retired');
    await button(page, 'Back').click();
    await button(page, 'New game').click();
    await button(page, 'Begin').click();

    const after = onDay(burdened(), dayOn(1521, 1, 2));
    after.favours.forEach((favour) => (favour.lastDay = dayOn(1521, 6, 1)));
    await take(arrived(after));
    await shot('port-after-1520');
    await button(page, 'Favors').click();
    await shot('favours-after-1520');
    await take(arrived(onDay(captain(), dayOn(1520, 3, 1))));
    await shot('port-last-year');
    const atSea = onDay(captain(), dayOn(1521, 2, 1));
    atSea.place = { kind: 'sea', position: { longitude: 70, latitude: 6 } };
    atSea.departed = { port: 'calicut', day: 0 };
    await button(page, 'Title').click();
    await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, atSea));
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    await chartFromSea(page);
    await expect(page.locator('#career-over')).toBeVisible();
    await shot('sailing-after-1520');
  });

  test('each state of the port, and the wait screen refused', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const port = camera(() => page, 'Port');
    const waiting = camera(() => page, 'Waiting');
    const take = async (state: GameState) => {
      await page.goto(url('screen=port'));
      await loadSlot(page, state);
    };
    await take(noPatron());
    await port('port-no-patron-three-in-town');
    await take(fiveInTown());
    await port('port-favours-held-five-in-town');
    await take(debtOnly());
    await port('port-debt-owed-to-a-house');
    await take(owing());
    await button(page, 'Sleep one day').click();
    await port('port-wages-owed-with-news');
    await take(shortCrew());
    await port('port-short-of-crew');
    await take(closedCoast());
    await expect(page.locator('#closed-notice')).toBeVisible();
    await port('port-coast-closed-notice');
    await take(lastYear());
    await port('port-last-year-notice');
    await take(afterCareer());
    await port('port-after-the-career');
    await take(bound());
    await expect(page.locator('#why-sleep')).toBeVisible();
    await port('port-course-set-sleep-refused');
    await button(page, 'Wait for the wind').click();
    await page.locator('.wait .card button').first().click();
    await button(page, 'Wait').click();
    await expect(button(page, 'Drop the course')).toBeFocused();
    await waiting('wait-refused-course-set');

    await take(fullestPort());
    await page.evaluate(() => window.monsoonGame!.failSaves('the disk is full'));
    for (let day = 0; day < world.config.autosaveEveryDays; day += 1) await button(page, 'Sleep one day').click();
    await expect(page.locator('#save-problem')).toBeVisible();
    await port('port-fullest-every-notice');
  });

  test('the sheet of shared parts', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const shot = camera(() => page, 'Shared parts');
    for (const [i, name] of ['emblems-seals-and-tiles', 'side-panel-bars-and-lines', 'buttons-and-place-cards', 'other-forms', 'patron-seals'].entries()) {
      await page.goto(url(`screen=parts&page=${i + 1}`));
      await expect(page.locator('#stage[data-screen="parts"] .screen')).toBeVisible();
      await shot(name);
    }
  });

  // Last, so that it sees what every test before it pictured.
  test('a voyage that a change of the wind may make far longer', async ({ open }) => {
    // Calicut to Aden in late February of a year whose spring turn comes early.
    let seed = 1;
    while (turnShifts(world, seed, 1481).spring > -10) seed += 1;
    const state = newState(world, seed);
    state.step = toDayNumber({ year: 1481, month: 2, day: 24 }, world.config.startDate) * world.config.stepsPerDay;
    const page = await sized(await open(QUERY));
    await loadSlot(page, state);
    await openPlanningChart(page);
    await propose(page, 'aden');
    await expect(page.locator('#proposal')).toContainText(/by the usual winds\. The spring turn is expected .*, as many as \d+ days\./);
    await camera(() => page, 'Chart and sailing')('course-proposed-with-change-of-wind');
    await panelFits(page);

    const bound = structuredClone(state);
    expect(dispatch(bound, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } }, world).ok).toBe(true);
    await button(page, 'Cancel').click();
    await button(page, 'Back to port').click();
    await loadSlot(page, bound);
    await button(page, 'Market').click();
    await expect(page.locator('#voyage-days')).toContainText('if the spring turn comes early.');
    await camera(() => page, 'Market and tavern')('market-with-course-set');
    await button(page, 'Back to port').click();

    await openPlanningChart(page);
    await expect(page.locator('#where')).toContainText('The spring turn is expected');
    await panelFits(page);
    await camera(() => page, 'Chart and sailing')('course-set-with-change-of-wind');

    // Stores for forty days: enough for the usual figure, not for the longer one.
    const stocked = structuredClone(state);
    stocked.food = stocked.water = 40 * stocked.ship.crew;
    await page.goto(url('screen=port'));
    await loadSlot(page, stocked);
    await openPlanningChart(page);
    await propose(page, 'aden');
    const warned = /^⚠ Stores enough for the usual \d+ days, but not enough food or water for \d+ days$/;
    await expect(page.locator('#supply-warning')).toHaveText(warned);
    await panelFits(page);
    await camera(() => page, 'Chart and sailing')('course-proposed-stores-short-of-the-longer-figure');
    await sailAndReturn(page);
    await button(page, 'Pause').click();
    await expect(page.locator('#course-warning')).toHaveText(warned);
    await panelFits(page);
  });

  // After the voyage above, so that the pictures already in this group keep their numbers.
  test('each state of the tavern', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const shot = camera(() => page, 'Market and tavern');
    const take = async (state: GameState) => {
      await page.goto(url('screen=port'));
      await loadSlot(page, state);
      await button(page, 'Tavern').click();
      await expect(page.locator('#wind-talk')).toBeVisible();
    };
    const count = page.getByRole('textbox', { name: 'Number of hands' });

    await take(captain());
    await shot('tavern-ordinary');
    await button(page, /^Hire/).click();
    await expect(page.locator('#message')).toBeVisible();
    await shot('tavern-after-hiring');
    await count.fill('12');
    await expect(page.locator('#why-dismiss')).toBeVisible();
    await shot('tavern-both-refused-with-reasons');
    await take(shortCrew());
    await shot('tavern-short-of-crew');
    await take(fullCrew());
    await shot('tavern-full-crew');
    await take(owes(30, 500));
    await shot('tavern-wages-owed-hire-refused');
    await take(owing());
    await button(page, 'Back to port').click();
    await button(page, 'Sleep one day').click();
    await button(page, 'Tavern').click();
    await shot('tavern-wages-owed-no-silver');
    await take(noRumour());
    await shot('tavern-no-rumor');
    await take(closedCoast());
    await shot('tavern-coast-closed');
    await take(nextWindFarOff());
    await shot('tavern-next-wind-far-off');
    await take(Object.assign(nextWindFarOff(), { owed: 30, silver: 7 }));
    await count.fill('6');
    await button(page, /^Dismiss/).click();
    await expect(page.locator('#why-dismiss')).toBeVisible();
    await shot('tavern-fullest');
  });

  // After the group’s first test, so that its three pictures keep their numbers.
  test('each state of the shipyard', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const shot = camera(() => page, 'Shipyard');
    const take = async (state: GameState) => {
      await page.goto(url('screen=port'));
      await loadSlot(page, state);
      await button(page, 'Shipyard').click();
      await expect(page.locator('.yard')).toBeVisible();
    };
    const count = page.getByRole('textbox', { name: 'Points of hull to repair' });
    const repair = button(page, /^Repair/);

    await take(soundHull());
    await shot('shipyard-sound-hull-smaller-ship');
    await take(damagedHull());
    await shot('shipyard-damaged-hull');
    await count.fill('10');
    await repair.click();
    await expect(page.locator('#message')).toBeVisible();
    await shot('shipyard-after-part-repair');
    await button(page, 'All').click();
    await repair.click();
    await expect(page.locator('#sound')).toBeVisible();
    await shot('shipyard-after-full-repair');
    await take(damagedHull());
    await count.fill('40');
    await expect(page.locator('#why-repair')).toBeVisible();
    await shot('shipyard-more-points-than-missing');
    await take(damagedHull(64, 'kilwa', 100));
    await button(page, 'All').click();
    await shot('shipyard-not-enough-silver-to-repair');
    await take(boundWithDamage());
    await shot('shipyard-course-set');
    await take(largerForSale());
    await shot('shipyard-larger-ship-long-name-to-pay');
    await take(ownMerchantman());
    await shot('shipyard-your-own-long-name');
    await take(tooManyCrew());
    await shot('shipyard-refused-too-many-crew');
    await take(tooMuchCargo());
    await shot('shipyard-refused-cargo');
    await take(tooMuchWithEnvoy());
    await shot('shipyard-refused-envoy');
    await take(tooLittleSilver());
    await shot('shipyard-refused-silver');
    await take(captain('aden'));
    await shot('shipyard-none-you-do-not-own');
    await take(favoredHere());
    await button(page, 'All').click();
    await shot('shipyard-favored-discount');
    await take(fullestYard());
    await repair.click();
    await expect(page.locator('#message')).toBeVisible();
    await shot('shipyard-fullest');
    await take(largerForSale());
    await page.locator('#sale-gujarati-merchantman button').click();
    await expect(page.locator('#message')).toBeVisible();
    await shot('shipyard-after-a-purchase');
    // A constructed yard, selling two ships: no port in the data does. Last, as the game keeps it.
    await take(crowdedYard());
    await page.evaluate(() => window.monsoonGame!.sellHere('gujarati-merchantman'));
    await repair.click();
    await expect(page.locator('#message')).toBeVisible();
    await shot('shipyard-two-ships-for-sale');
  });

  test('each state of the market', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const shot = camera(() => page, 'Market and tavern');
    const enter = async (state: GameState) => {
      await page.goto(url('screen=port'));
      await loadSlot(page, state);
      await button(page, 'Market').click();
      await expect(page.locator('#counter')).toBeVisible();
    };
    const pick = (good: string) => page.locator(`#good-${good}`).click();
    const count = (to: number) => page.locator('#counter input').fill(String(to));
    /** Pictured once nothing is off the stage, cut off or laid over its neighbour. */
    const take = async (name: string) => {
      await fits(page);
      await shot(name);
    };

    await enter(fullHold());
    await take('market-full-hold');
    await enter(littleSilver());
    await take('market-refused-silver');
    await enter(captain());
    await pick('rice');
    await count(100_000);
    await take('market-count-brought-down');
    await enter(twoAboard());
    await count(5);
    await take('market-refused-only-so-many-aboard');
    await enter(freshStart());
    await pick('horses');
    await take('market-first-visit');
    await enter(visitedBefore());
    await take('market-prices-since-the-last-visit');
    await enter(oneEnvoy());
    await take('market-envoy-party-aboard');
    await enter(captain());
    await button(page, /^10 days more/).click();
    await take('market-after-buying-supplies');
    await enter(noSilverForSupplies());
    await take('market-supplies-refused-silver');
    await enter(captain());
    for (const days of [...world.upkeep.supplyDaysOffered].reverse()) {
      const supply = button(page, new RegExp(`^${days} days? more`));
      while (await supply.isEnabled()) await supply.click();
    }
    await take('market-supplies-refused-no-room');
    await enter(stayAway());
    await pick('rice');
    await take('market-stay-away-warning');
    await page.locator('#buy').click();
    await take('market-stay-away-question');
    await button(page, 'Buy anyway').click();
    await take('market-after-buy-anyway');
    await enter(twoAboard());
    await pick('rice');
    await page.locator('#sell').click();
    await take('market-after-a-sale');
    await enter(fullestMarket());
    await take('market-fullest');
    await page.locator('#sell').click();
    await take('market-fullest-question-open');
    await enter(threeWords());
    await pick('rice');
    await page.locator('#buy').click();
    await button(page, 'Buy anyway').click();
    await take('market-three-words-broken');
  });

  // After the states above, so that the pictures already taken keep their numbers.
  test('danger is told: warnings on a course, the news and a worn hull', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const chart = camera(() => page, 'Chart and sailing');
    const coast = 'West coast of India';
    const atAden = (month: number, date: number) => onDay(captain('aden'), dayOn(1481, month, date));
    const lines = page.locator('.peril-warning');
    const proposeCalicut = async (state: GameState) => {
      await page.goto(url('screen=port'));
      await loadSlot(page, state);
      await openPlanningChart(page);
      await propose(page, 'calicut');
    };

    await proposeCalicut(atAden(5, 29));
    // The closed water ends at the red line: gales outside it are told apart from those inside.
    await expect(lines).toHaveText([
      /^⚠ Gales on the way in June: expect about \d+ hull points lost\.$/,
      /^⚠ Gales on the closed west coast of India in June: expect about \d+ hull points lost\.$/,
    ]);
    await panelFits(page);
    await chart('course-proposed-through-gales');

    await proposeCalicut(atAden(5, 17));
    await expect(lines).toHaveText([/^⚠ The course runs \d+ days? along the closed west coast of India: expect about \d+ hull points lost\.$/]);
    await panelFits(page);
    await chart('course-proposed-along-the-closed-coast');

    await proposeCalicut(atAden(1, 10));
    await expect(lines).toHaveCount(0);

    await page.evaluate((name) => window.monsoonChart!.tell([
      { day: 200, event: { type: 'hullDamaged', points: 6, cause: 'gale' }, days: 3 },
      { day: 202, event: { type: 'hullDamaged', points: 2, cause: 'closed', coast: name } },
      { day: 203, event: { type: 'hullDamaged', points: 4, cause: 'both', coast: name } },
    ]), coast);
    await expect(page.locator('.chart-panel .events li')).toContainText([
      'Hull damaged by a gale over 3 days: −6 points',
      'Hull damaged on the closed west coast of India: −2 points',
      'Hull damaged by a gale on the closed west coast of India: −4 points',
    ]);
    await panelFits(page);
    await chart('news-of-hull-damage-by-cause');

    const worn = atAden(1, 10);
    worn.ship.hull = 60;
    await page.goto(url('screen=port'));
    await loadSlot(page, worn);
    await expect(page.locator('#hull')).toHaveText('⚠ 60%');
    await expect(page.locator('#worn-hull')).toHaveText('⚠ A worn hull sails slower; a shipyard mends it.');
    await fits(page);
    await camera(() => page, 'Port')('port-hull-worn');
    await openPlanningChart(page);
    await expect(page.locator('#hull')).toHaveText('⚠ 60%');
    await expect(page.locator('#hull')).toHaveClass(/warning/);
    await expect(page.locator('#worn-hull')).toHaveText('⚠ A worn hull sails slower; a shipyard mends it.');
    await panelFits(page);
    await chart('chart-hull-worn');

    // A sound hull is said nothing of.
    await page.goto(url('screen=port'));
    await loadSlot(page, atAden(1, 10));
    await expect(page.locator('#hull')).toHaveText('100%');
    await expect(page.locator('#worn-hull')).toHaveCount(0);

    // The panel at its fullest with a worn hull: two warnings of the way, short stores, wages owed.
    const full = atAden(5, 12);
    Object.assign(full, { food: 12, water: 12, owed: 8004 });
    full.ship.hull = 18;
    await proposeCalicut(full);
    await expect(lines).toHaveText([
      /^⚠ Gales on the way in June: /,
      /closed west coast of India in June: .*That would leave the hull at nothing\.$/,
    ]);
    // A course being considered leaves no room for it; the figure still warns.
    await expect(page.locator('#worn-hull')).toBeHidden();
    await expect(page.locator('#hull')).toHaveText(/^⚠/);
    await panelFits(page);
    await chart('course-proposed-worn-hull-every-warning');

    const crowded = fullestPort();
    crowded.ship.hull = 10;
    await page.goto(url('screen=port'));
    await loadSlot(page, crowded);
    await expect(page.locator('#worn-hull')).toBeVisible();
    await fits(page);
    await camera(() => page, 'Port')('port-fullest-and-hull-worn');
  });

  test('the sailing view', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const sea = camera(() => page, 'Sailing view');
    const load = async (state: GameState) => {
      await page.goto(url('screen=port'));
      await loadGame(page, state);
      await ready(page);
    };

    await button(page, 'New game').click();
    await button(page, 'Begin').click();
    await button(page, 'Set sail').click();
    await ready(page);
    await sea('in-port-before-leaving-a-career-s-first-minute');

    await load(underHeading(64, 9, 250, dayOf(12, 1)));
    await button(page, '8×').click();
    await button(page, 'Paused').click();
    await expect.poll(async () => (await page.evaluate(() => window.monsoonChart!.state())).step).toBeGreaterThan(dayOf(12, 1) * 4 + 12);
    await sea('under-way-on-a-heading-at-8x-nothing-but-sea');

    await load(underHeading(73.4, 15.1, 200));
    await button(page, 'Make for Goa').hover();
    await sea('near-a-coast-the-pointer-on-a-city');

    const worded = underHeading(73.9, 9.6, 90, dayOf(6, 1));
    Object.assign(worded, { food: 12, water: 12 });
    worded.ship.hull = 4;
    await load(worded);
    await button(page, 'Make for Cochin').click();
    await expect(page.locator('#supply-warning')).toBeVisible();
    await expect(page.locator('.peril-warning')).toContainText('closed west coast of India');
    await sea('a-course-proposed-with-its-warnings');
    await button(page, 'Sail this course').click();
    await button(page, '1×').click();
    await sea('under-way-on-a-plotted-course');

    await load(nearSouthEdge());
    await sea('near-the-south-edge-of-the-chart');
    await load(nearSouthEdge());
    await button(page, '8×').click();
    await button(page, 'Paused').click();
    await expect(page.locator('#ship-news')).toHaveText('Hove to: the edge of the chart.', { timeout: 20_000 });
    await sea('hove-to-at-the-south-edge');
    await load(nearEastEdge());
    await button(page, '8×').click();
    await button(page, 'Paused').click();
    await expect(page.locator('#ship-news')).toHaveText('Hove to: the edge of the chart.', { timeout: 20_000 });
    await sea('hove-to-at-the-east-edge');

    await load(nearLand());
    await button(page, '8×').click();
    await button(page, 'Paused').click();
    await expect(page.locator('#ship-news')).toHaveText('Hove to: land ahead.', { timeout: 20_000 });
    await sea('hove-to-at-land');

    const headWind = strongestHeadWind();
    await load(headWind);
    await sea('a-strong-head-wind-the-widest-red-arc');

    await load(calm());
    await expect(page.locator('#wind')).toHaveText('Calm');
    await expect(page.locator('#arc-note')).toBeHidden();
    await sea('a-calm');

    await load(shortOfStores());
    await sea('food-and-water-short');
    await load(worn());
    await sea('a-worn-hull');

    await load(underHeading(62, 14, 230));
    await page.evaluate(() => window.monsoonChart!.seeAll());
    await ready(page);
    await sea('a-late-career-much-of-the-sea-seen');

    await load(sailedWest());
    await button(page, 'Chart').click();
    await ready(page);
    await camera(() => page, 'Chart and sailing')('planning-chart-with-the-three-looks-of-the-sea');

    await load(manned(9));
    await expect(page.locator('#crew-short')).toBeVisible();
    await sea('short-of-crew');
    await button(page, 'Chart').click();
    await ready(page);
    await camera(() => page, 'Chart and sailing')('planning-chart-short-of-crew');
  });

  test('every picture has its own number, counting up from 1 in each group', () => {
    const numbers = readdirSync(FOLDER).filter((name) => name.endsWith('.png')).sort().map((name) => name.slice(0, 5));
    expect(numbers.length).toBeGreaterThan(0);
    const counted = new Map<string, number>();
    expect(numbers).toEqual(numbers.map((each) => {
      const group = each.slice(0, 2);
      counted.set(group, (counted.get(group) ?? 0) + 1);
      return `${group}-${String(counted.get(group)).padStart(2, '0')}`;
    }));
  });
});

/** A heading straight into the strongest wind to be had in June in the open sea. */
function strongestHeadWind(): GameState {
  const day = dayOf(6, 20);
  const places = [[62, 12], [66, 9], [58, 10], [64, 15], [70, 8]] as const;
  const found = places
    .map(([longitude, latitude]) => ({ longitude, latitude, wind: windAt(world, 1, { longitude, latitude }, day) }))
    .sort((a, b) => b.wind.strength - a.wind.strength)[0]!;
  return underHeading(found.longitude, found.latitude, (found.wind.toward + 180) % 360, day);
}

/** At sea where and when there is no wind. */
function calm(): GameState {
  for (let day = 0; day < 365; day += 5) {
    for (const [longitude, latitude] of [[62, 12], [66, 6], [70, 2], [60, 0]] as const) {
      if (windAt(world, 1, { longitude, latitude }, day).name === 'calm') return underHeading(longitude, latitude, 200, day);
    }
  }
  throw new Error('no calm');
}

async function quit(app: ElectronApplication, page: Page): Promise<void> {
  const closed = app.waitForEvent('close');
  await button(page, 'Quit').click();
  await closed;
}

/**
 * The panel at its fullest, from a port with wages owed: under way on a course the supplies
 * will not last, a save that has failed with a long reason, four long pieces of news, and
 * another course asked for.
 */
async function atSeaPanel(page: Page): Promise<void> {
  const chart = camera(() => page, 'Chart and sailing');
  // As Windows words a failed rename: long, and with no space to break at in much of it.
  const saves = 'C:\\Users\\Some User.DOMAIN\\AppData\\Roaming\\Monsoon\\saves\\';
  const reason = `EPERM: operation not permitted, rename '${saves}autosave.json.tmp' -> '${saves}autosave.json'`;
  await page.evaluate((why) => window.monsoonGame!.failSaves(why), reason);
  await button(page, 'Continue').click();
  // The autosave on arrival fails.
  await sail(page, 'calicut');
  await openPlanningChart(page);
  await propose(page, 'kilwa');
  // In port there is the way back to port as well, under all of it.
  await expect(page.locator('#where')).toHaveText('In port at Calicut');
  await expect(page.locator('#save-problem')).toBeVisible();
  // The whole reason is there to be read, cut short on the panel though it is.
  await expect(page.locator('#save-problem')).toHaveAttribute('title', `The game could not be saved: ${reason}`);
  await expect(page.locator('#owed')).toBeVisible();
  await panelFits(page);
  await sailAndReturn(page);
  await expect(page.locator('#where')).toHaveText(/^At sea, bound for Kilwa/);
  await button(page, 'Pause').click();
  await expect(page.locator('#course-warning')).toBeVisible();
  await expect(page.locator('#owed')).toBeVisible();
  await expect(page.locator('#save-problem')).toBeVisible();
  await panelFits(page);

  await page.evaluate(() => window.monsoonChart!.tell(
    [1, 2, 3, 4].map((day) => ({ day, event: { type: 'wagesUnpaid' as const, owed: 8000 + day }, days: 888 })),
  ));
  await panelFits(page);
  await propose(page, 'mombasa');
  await expect(page.locator('#proposal-destination')).toHaveText('To Mombasa');
  await expect(page.locator('#supply-warning')).toBeVisible();
  for (const gone of ['#where', '#course-warning']) await expect(page.locator(gone)).toBeHidden();
  await expect(button(page, 'Heave to')).toBeHidden();
  await panelFits(page);
  // The newest news is what stays.
  await expect(page.locator('.chart-panel .events li').last()).toContainText('8,004 silver');
  await chart('proposal-under-way-wages-owed');

  await button(page, 'Cancel').click();
  for (const back of ['#where', '#course-warning']) await expect(page.locator(back)).toBeVisible();
  await expect(button(page, 'Heave to')).toBeVisible();
  await panelFits(page);
  // Out of port, then with the course dropped.
  await button(page, '✓ Paused').click();
  await expect.poll(async () => (await page.evaluate(() => window.monsoonChart!.state())).place.kind).toBe('sea');
  await button(page, 'Pause').click();
  await button(page, 'Heave to').click();
  await propose(page, 'mombasa');
  await expect(page.locator('#where')).toHaveText('At sea, no course');
  await panelFits(page);
  await page.evaluate(() => window.monsoonGame!.failSaves(null));
}

/** Nothing in the panel is off the stage, squeezed or scrolled, and the mouse reaches every button. */
async function panelFits(page: Page): Promise<void> {
  const found = await page.evaluate(() => {
    const stage = document.getElementById('stage')!;
    const panel = document.querySelector('.chart-panel')!;
    const foot = stage.getBoundingClientRect().bottom;
    const outOfReach = [...panel.querySelectorAll('button')].filter((each) => {
      if (each.offsetParent === null) return false;
      const box = each.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return box.bottom > foot || hit !== each;
    });
    const over = (each: Element) => Math.max(0, each.scrollHeight - each.clientHeight);
    return {
      outOfReach: outOfReach.map((each) => each.textContent),
      panel: over(panel),
      wide: [panel, ...panel.querySelectorAll('*')]
        .filter((each) => each.clientWidth > 0 && each.scrollWidth > each.clientWidth)
        .map((each) => each.id || each.className),
      // A failed save's reason is the one thing cut short on purpose, after two lines.
      problemLines: [...panel.querySelectorAll('#save-problem:not(:empty)')]
        .map((each) => Math.round(each.clientHeight / Number.parseFloat(getComputedStyle(each).lineHeight)))
        .filter((lines) => lines > 2),
      // A part that cuts off or scrolls what does not fit in it.
      parts: [...panel.querySelectorAll('*')]
        .filter((each) => each.id !== 'save-problem' && getComputedStyle(each).overflowY !== 'visible' && over(each) > 0)
        .map((each) => each.id || each.className),
      stage: over(stage) + stage.scrollTop,
    };
  });
  expect(found).toEqual({ outOfReach: [], panel: 0, wide: [], problemLines: [], parts: [], stage: 0 });
}

/** One page of the pictures, under their headings, with no script and nothing from outside. */
function writeIndex(): void {
  const names = readdirSync(FOLDER).filter((name) => name.endsWith('.png')).sort();
  const sections = GROUPS.flatMap((group, i) => {
    const mine = names.filter((name) => Number(name.slice(0, 2)) === i + 1);
    if (mine.length === 0) return [];
    const figures = mine.map((name) => {
      const caption = name.replace(/^\d+-\d+-|\.png$/g, '').replaceAll('-', ' ');
      return `<figure><a href="gallery/${name}"><img src="gallery/${name}" alt="${caption}" loading="lazy"></a><figcaption>${caption}</figcaption></figure>`;
    });
    return [`<h2>${group}</h2>\n<div>\n${figures.join('\n')}\n</div>`];
  });
  writeFileSync('reports/screens/index.html', `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Monsoon screens</title>
<style>
  body { margin: 24px; font: 16px system-ui, sans-serif; background: #f4ead7; color: #1d1a15; }
  div { display: flex; flex-wrap: wrap; gap: 16px; }
  figure { margin: 0; width: 460px; }
  img { width: 100%; height: auto; border: 1px solid #a8763e; }
</style>
<h1>Monsoon screens</h1>
${sections.join('\n')}
</html>
`);
}
