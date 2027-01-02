import type { Page } from '@playwright/test';
import { MAP_HEIGHT, MAP_WIDTH } from '../../src/chart/view';
import {
  dispatch, estimateVoyage, fromDayNumber, shownVoyageDays, toSave, voyageAtWorst, windAt, type GameState,
} from '../../src/sim';
import { chartWorstWords, dayWords } from '../../src/ui/sailing-words';
import { newState, testWorld } from '../rules/helpers';
import { expect, screenshot, test } from './fixtures';
import { chartFromSea, openPlanningChart, sailAndReturn } from './to-chart';

const world = testWorld();

/** The day number of the first such date in the game. */
function dayOf(month: number, date: number): number {
  for (let day = 0; ; day += 1) {
    const found = fromDayNumber(day, world.config.startDate);
    if (found.month === month && found.day === date) return day;
  }
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.monsoonChart !== undefined && !window.monsoonChart.settling() && window.monsoonChart.drawn() !== null);
  await page.evaluate(() => document.fonts.ready);
}

/** A new game at Calicut, on the chart. */
async function openChart(open: (query: string) => Promise<{ page: Page }>, view: 'whole' | 'close' = 'whole', more = ''): Promise<Page> {
  const { page } = await open(`screen=chart&view=${view}&debug=1&seed=1${more}`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await ready(page);
  return page;
}

/** Where a place on the map is on the window. */
async function pointOf(page: Page, longitude: number, latitude: number) {
  const at = await page.evaluate((position) => window.monsoonChart!.project(position), { longitude, latitude });
  const box = (await page.locator('.chart-map').boundingBox())!;
  const scale = box.width / MAP_WIDTH;
  return { x: box.x + at.x * scale, y: box.y + at.y * scale };
}

async function clickMap(page: Page, longitude: number, latitude: number): Promise<void> {
  const { x, y } = await pointOf(page, longitude, latitude);
  await page.mouse.click(x, y);
}

const clickPort = async (page: Page, id: string) => {
  const port = world.ports.find((entry) => entry.id === id)!;
  await clickMap(page, port.longitude, port.latitude);
};

const stateOf = (page: Page) => page.evaluate(() => window.monsoonChart!.state());
const clockOf = (page: Page) => page.evaluate(() => window.monsoonChart!.clock());
const drawnOf = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return (await page.evaluate(() => window.monsoonChart!.drawn()))!;
};
const setDay = (page: Page, day: number) => page.evaluate((to) => window.monsoonChart!.setDay(to), day);
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

async function sailTo(page: Page, id: string): Promise<void> {
  await clickPort(page, id);
  await sailAndReturn(page);
}

test('from Calicut to Colombo at 8×: the port screen, and a date the estimate allows', async ({ open }) => {
  const page = await openChart(open);
  const start = newState(world, 1);
  const estimate = estimateVoyage(world, start, { kind: 'port', port: 'colombo' });
  if (!estimate.ok) throw new Error(estimate.reason);
  await clickPort(page, 'colombo');
  await expect(page.locator('#proposal-destination')).toHaveText('To Colombo');
  // The food and water aboard are in the figures above, and are not said again.
  await expect(page.locator('.chart-panel')).not.toContainText('Aboard:');
  await expect(page.locator('#where')).toHaveText('In port at Calicut');
  await button(page, '8×').click();
  await sailAndReturn(page);
  await expect(page.locator('#where')).toHaveText(/^At sea, bound for Colombo: about \d+ days? by the usual winds$/);
  await expect(page.locator('#course-warning')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Colombo' })).toBeVisible({ timeout: 20_000 });
  const shown = (await page.locator('#date').textContent())!;
  const { day, month, year } = fromDayNumber(0, world.config.startDate);
  const passed = (Date.parse(`${shown} UTC`) - Date.UTC(year, month - 1, day)) / 86_400_000;
  // The wind may turn a little under way.
  expect(passed).toBeGreaterThanOrEqual(Math.floor(estimate.days * 0.75));
  expect(passed).toBeLessThanOrEqual(Math.ceil(estimate.days * 1.25));
});

test('paused, the date stands still', async ({ open }) => {
  const page = await openChart(open);
  await sailTo(page, 'mombasa');
  await button(page, 'Pause').click();
  const before = await stateOf(page);
  const date = await page.locator('#date').textContent();
  await page.waitForTimeout(3000);
  expect((await stateOf(page)).step).toBe(before.step);
  expect(await page.locator('#date').textContent()).toBe(date);
  expect((await clockOf(page)).paused).toBe(true);
});

/** Steps a second, timed from one change of step to another. */
const stepsPerSecond = (page: Page, ms: number) =>
  page.evaluate(async (length) => {
    const next = () => new Promise<[number, number]>((done) => {
      const from = window.monsoonChart!.state().step;
      const look = () => {
        const { step } = window.monsoonChart!.state();
        if (step !== from) done([step, performance.now()]);
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const [firstStep, firstTime] = await next();
    await new Promise((done) => setTimeout(done, length));
    const [lastStep, lastTime] = await next();
    return ((lastStep - firstStep) * 1000) / (lastTime - firstTime);
  }, ms);

test('4× passes four times the days of 1×', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'slow, and no different in Electron');
  // A sail in sight would slow the days.
  const page = await openChart(open, 'whole', '&calm=1');
  await sailTo(page, 'kilwa');
  const slow = await stepsPerSecond(page, 6000);
  await button(page, '4×').click();
  const fast = await stepsPerSecond(page, 6000);
  console.log(`${test.info().project.name}: ${slow.toFixed(2)} steps a second at 1×, ${fast.toFixed(2)} at 4×`);
  expect(fast / slow).toBeGreaterThan(3.4);
  expect(fast / slow).toBeLessThan(4.6);
});

test('a click on land shows the game’s reason and changes nothing', async ({ open }) => {
  const page = await openChart(open);
  const before = await stateOf(page);
  await clickMap(page, 48.5, 20.5);
  await expect(page.locator('#message')).toHaveText('The destination is on land.');
  await expect(button(page, 'Sail this course')).toBeHidden();
  expect(await stateOf(page)).toEqual(before);
});

test('a course to Cambay from Aden on a closed day is refused', async ({ open }) => {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await button(page, 'New game').click();
  await page.getByText('Aden', { exact: true }).click();
  await button(page, 'Begin').click();
  await openPlanningChart(page);
  await ready(page);
  await setDay(page, dayOf(7, 15));
  await clickPort(page, 'cambay');
  await expect(page.locator('#message')).toContainText('The coast is closed');
  expect((await stateOf(page)).course).toBeNull();
});

for (const [month, closed, name] of [[7, true, 'july'], [1, false, 'january']] as const) {
  test(`in ${name} the closed coast is ${closed ? '' : 'not '}drawn, and every wind mark points with the wind`, async ({ open }) => {
    const page = await openChart(open);
    const day = dayOf(month, 15);
    await setDay(page, day);
    // Wind marks lie only on sea in sight or seen before, so the whole ocean is seen first.
    await page.evaluate(() => window.monsoonChart!.seeAll());
    await ready(page);
    const drawn = await drawnOf(page);
    expect(drawn.closedLine).toBe(closed);
    expect(drawn.closedPlate !== null).toBe(closed);
    // The plate lies clear of every town's houses and name plate.
    expect(drawn.towns).toHaveLength(2 * world.ports.length);
    const plate = drawn.closedPlate;
    const covered = plate === null ? [] : drawn.towns.filter(
      (town) => plate.x < town.x + town.width && town.x < plate.x + plate.width
        && plate.y < town.y + town.height && town.y < plate.y + plate.height,
    );
    expect(covered).toEqual([]);
    // Nor over any sea's name.
    const meets = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(plate === null ? [] : drawn.names.filter((each) => meets(plate, each.box)).map((each) => each.text)).toEqual([]);
    // No town's houses or name plate lie over another town's: each town gives two boxes in turn.
    const collisions = drawn.towns.flatMap((a, i) => drawn.towns.slice(i + 1).flatMap((b, j) => {
      const [first, second] = [Math.floor(i / 2), Math.floor((i + 1 + j) / 2)];
      const meet = first !== second && a.x < b.x + b.width && b.x < a.x + a.width
        && a.y < b.y + b.height && b.y < a.y + a.height;
      return meet ? [`${world.ports[first]!.name} and ${world.ports[second]!.name}`] : [];
    }));
    expect(collisions).toEqual([]);
    expect(drawn.winds.length).toBeGreaterThan(10);
    for (const mark of drawn.winds) {
      const wind = windAt(world, 1, mark, day);
      expect(wind.name).not.toBe('calm');
      const off = Math.abs(((mark.toward - wind.toward + 540) % 360) - 180);
      expect(off, `${mark.longitude}E ${mark.latitude}N`).toBeLessThan(1);
    }
    // Every mark in view that has wind is drawn.
    const expected = world.chart.windMarks.filter((mark) => mark.rank === 0 && windAt(world, 1, mark, day).name !== 'calm');
    for (const mark of expected) {
      expect(drawn.winds.some((found) => found.longitude === mark.longitude && found.latitude === mark.latitude)).toBe(true);
    }
    // No ship can leave Calicut while its coast is closed.
    if (!closed) await sailTo(page, 'colombo');
    await screenshot(page, `sailing-${name}-whole`);
  });
}

test('in July the closed coast’s plate covers no town on the close view either', async ({ open }) => {
  const page = await openChart(open, 'close');
  await setDay(page, dayOf(7, 15));
  await page.evaluate(() => window.monsoonChart!.seeAll());
  await ready(page);
  const { closedPlate: plate, towns } = await drawnOf(page);
  expect(plate).not.toBeNull();
  expect(towns.filter((town) => plate!.x < town.x + town.width && town.x < plate!.x + plate!.width
    && plate!.y < town.y + town.height && town.y < plate!.y + plate!.height)).toEqual([]);
});

test('a long voyage warns that the supplies will not last; a short one does not', async ({ open }) => {
  const page = await openChart(open);
  await clickPort(page, 'kilwa');
  await expect(page.locator('#supply-warning')).toContainText('⚠ Not enough');
  await screenshot(page, 'sailing-proposal-warning');
  await clickPort(page, 'colombo');
  await expect(page.locator('#proposal-destination')).toHaveText('To Colombo');
  await expect(page.locator('#supply-warning')).toHaveCount(0);
  // Under way, the panel goes on saying it, in the proposal's words.
  await expect(page.locator('#course-warning')).toBeHidden();
  await clickPort(page, 'kilwa');
  const said = (await page.locator('#supply-warning').textContent())!;
  await sailAndReturn(page);
  await expect(page.locator('#course-warning')).toBeVisible();
  await expect(page.locator('#course-warning')).toHaveText(said);
  await expect(page.locator('#course-warning')).toHaveClass('warning');
});

test('at sea, a second proposal the same day is reckoned from where the ship then lies', async ({ open }) => {
  // A day out of Calicut for Colombo, sailing away from Aden as the autumn turn comes on.
  const out = newState(world, 1);
  out.step = dayOf(8, 24) * world.config.stepsPerDay;
  dispatch(out, { type: 'setCourse', destination: { kind: 'port', port: 'colombo' } }, world);
  dispatch(out, { type: 'advanceTime', steps: world.config.stepsPerDay }, world);
  expect(out.place.kind).toBe('sea');

  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, out));
  await button(page, 'Load').click();
  await button(page, 'Load Slot 1').click();
  await chartFromSea(page);
  await ready(page);

  /** What the two figures are for Aden from a position, as the chart words them. */
  const figures = (state: GameState) => {
    const estimate = estimateVoyage(world, state, { kind: 'port', port: 'aden' });
    if (!estimate.ok) throw new Error(estimate.reason);
    return { usual: estimate.days, worst: voyageAtWorst(world, state, estimate.route) };
  };
  const words = ({ usual, worst }: ReturnType<typeof figures>) =>
    `about ${dayWords(shownVoyageDays(usual))} by the usual winds${chartWorstWords(world, usual, worst)}`;
  const propose = async () => {
    await clickPort(page, 'aden');
    await expect(page.locator('#proposal-destination')).toBeVisible();
    return stateOf(page);
  };

  const first = await propose();
  await expect(page.locator('#proposal')).toContainText(words(figures(first)));
  await button(page, 'Cancel').click();
  await button(page, 'Paused').click();
  await page.waitForFunction((from) => window.monsoonChart!.state().step >= from, first.step + world.config.stepsPerDay / 2);
  await button(page, 'Pause').click();
  const second = await propose();
  expect(Math.floor(second.step / world.config.stepsPerDay)).toBe(Math.floor(first.step / world.config.stepsPerDay));
  // The figure kept from the first proposal would read differently here.
  const now = figures(second);
  expect(words(now)).not.toBe(words({ usual: now.usual, worst: figures(first).worst }));
  await expect(page.locator('#proposal')).toContainText(words(now));
});

/** A game loaded from a save: west of Mogadishu's coast, a few days out, holding west. */
async function openHeldHeading(open: (query: string) => Promise<{ page: Page }>): Promise<Page> {
  const out = newState(world, 1);
  out.place = { kind: 'sea', position: { longitude: 46.5, latitude: 2 } };
  out.departed = { port: 'calicut', day: 0 };
  expect(dispatch(out, { type: 'steer', heading: 270 }, world).ok).toBe(true);
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, out));
  await button(page, 'Load').click();
  await button(page, 'Load Slot 1').click();
  await chartFromSea(page);
  await ready(page);
  await expect(page.locator('#where')).toHaveText('At sea, holding west');
  return page;
}

test('a held heading is told in the panel, and "Heave to" drops it', async ({ open }) => {
  const page = await openHeldHeading(open);
  await button(page, 'Heave to').click();
  await expect(page.locator('#where')).toHaveText('At sea, no course');
  expect((await stateOf(page)).heading).toBeNull();
  await expect(button(page, 'Heave to')).toBeHidden();
});

test('a ship that heaves to before land pauses the clock and says why', async ({ open }) => {
  const page = await openHeldHeading(open);
  await button(page, '8×').click();
  await button(page, '✓ Paused').click();
  await expect(page.locator('.events li', { hasText: 'Hove to: land ahead.' })).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator('#where')).toHaveText('At sea, no course');
  expect((await clockOf(page)).paused).toBe(true);
  expect((await stateOf(page)).heading).toBeNull();
});

test('the keys do what the buttons do, and a drag sets no course', async ({ open }) => {
  const page = await openChart(open, 'close');
  const from = await pointOf(page, 73, 11);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 90, from.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#proposal-destination')).toHaveCount(0);

  await clickMap(page, 73, 11);
  await expect(page.locator('#proposal-destination')).toHaveText('To a point at sea');
  await page.keyboard.press('Escape');
  await expect(page.locator('#proposal-destination')).toHaveCount(0);
  await clickMap(page, 73, 11);
  await page.keyboard.press('Enter');
  expect((await stateOf(page)).course).not.toBeNull();
  await chartFromSea(page);

  for (const [i, speed] of world.config.speedSettings.entries()) {
    await page.keyboard.press(String(i + 1));
    expect((await clockOf(page)).speed).toBe(speed);
    await expect(button(page, `✓ ${speed}×`)).toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('1');
  await page.keyboard.press('Space');
  expect((await clockOf(page)).paused).toBe(true);
  await expect(button(page, '✓ Paused')).toBeVisible();
  await page.keyboard.press('Space');
  expect((await clockOf(page)).paused).toBe(false);
  // With a button in focus, Space presses it and leaves the clock running.
  await button(page, '1×').or(button(page, '✓ 1×')).focus();
  await page.keyboard.press('4');
  await page.keyboard.press('Space');
  expect(await clockOf(page)).toMatchObject({ paused: false, speed: 1 });
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('4');
  await page.keyboard.press('Space');
  expect(await clockOf(page)).toMatchObject({ paused: true, speed: 8 });
  await page.keyboard.press('Home');
  expect((await clockOf(page)).following).toBe(true);
  await button(page, 'Heave to').click();
  expect((await stateOf(page)).course).toBeNull();
});

/** Sets out for Mombasa from the whole view, then wheels in on the ship to the closest view. */
async function sailAndCloseIn(page: Page): Promise<void> {
  await sailTo(page, 'mombasa');
  await button(page, 'Pause').click();
  const { x, y } = await pointOf(page, 75, 11);
  await page.mouse.move(x, y);
  await expect.poll(async () => {
    await page.mouse.wheel(0, -500);
    return page.evaluate(() => window.monsoonChart!.view().ppd);
  }).toBeGreaterThanOrEqual(world.chart.closeView.pixelsPerDegree);
  await ready(page);
  await button(page, '✓ Paused').click();
}

test('following keeps the ship in the middle third, until a drag', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'slow, and no different in Electron');
  const page = await openChart(open);
  await sailAndCloseIn(page);
  await button(page, 'Follow the ship').click();
  await button(page, '8×').click();
  for (let i = 0; i < 6; i += 1) {
    await page.waitForTimeout(500);
    const { ship } = await drawnOf(page);
    expect(ship.x).toBeGreaterThan(MAP_WIDTH / 3);
    expect(ship.x).toBeLessThan((2 * MAP_WIDTH) / 3);
    expect(ship.y).toBeGreaterThan(MAP_HEIGHT / 3);
    expect(ship.y).toBeLessThan((2 * MAP_HEIGHT) / 3);
  }
  const box = (await page.locator('.chart-map').boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 360, box.y + 330, { steps: 3 });
  await page.mouse.up();
  expect((await clockOf(page)).following).toBe(false);
});

for (const view of ['whole', 'close'] as const) {
  test(`a frame under way at 8× in the ${view} view takes under 16 ms`, async ({ open }) => {
    test.skip(test.info().project.name !== 'chromium', 'measured in Chromium only');
    test.setTimeout(90_000);
    // Measured three times, a fresh voyage each, and the best judged: a frame that is truly
    // slow is slow every time, while a machine loaded by other work is not.
    const averages: number[] = [];
    for (let run = 1; run <= 3; run += 1) {
      const page = await openChart(open);
      if (view === 'close') {
        await sailAndCloseIn(page);
        await button(page, 'Follow the ship').click();
      } else await sailTo(page, 'mombasa');
      await button(page, '8×').click();
      await page.evaluate(() => (window.monsoonChart!.timings().frames.length = 0));
      await page.waitForTimeout(5000);
      const frames = await page.evaluate(() => window.monsoonChart!.timings().frames);
      const average = frames.reduce((sum, ms) => sum + ms, 0) / frames.length;
      console.log(`${view} view under way, run ${run}: ${frames.length} frames, ${average.toFixed(1)} ms on average, worst ${Math.max(...frames).toFixed(1)} ms`);
      expect(frames.length).toBeGreaterThan(30);
      averages.push(average);
      await page.close();
    }
    expect(Math.min(...averages)).toBeLessThan(16);
  });
}

test('under way near Calicut, in the close view', async ({ open }) => {
  const page = await openChart(open, 'close');
  await sailTo(page, 'colombo');
  await page.waitForFunction(() => window.monsoonChart!.state().step >= 3);
  await page.keyboard.press('Space');
  await screenshot(page, 'sailing-close');
});

test('a town’s name plate proposes a course to it', async ({ open }) => {
  const page = await openChart(open);
  const goa = world.ports.find((port) => port.id === 'goa')!;
  const { x, y } = await pointOf(page, goa.longitude, goa.latitude);
  // Goa's plate is to the right of its houses.
  await page.mouse.click(x + 42, y - 4);
  await expect(page.locator('#proposal-destination')).toHaveText('To Goa');
});

test('reaching a point at sea pauses the clock and says so', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'slow, and no different in Electron');
  const page = await openChart(open, 'close');
  await clickMap(page, 74.6, 11.2);
  await sailAndReturn(page);
  await button(page, '8×').click();
  await expect(page.locator('#message')).toContainText('reached the point', { timeout: 15_000 });
  expect((await clockOf(page)).paused).toBe(true);
  await expect(page.locator('#where')).toHaveText('At sea, no course');
});
