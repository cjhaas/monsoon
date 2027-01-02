import type { Page } from '@playwright/test';
import { CHART_COLOURS } from '../../src/chart/palette';
import {
  dayNumber, daysOut, dispatch, distanceKm, foodDays, inSight, nextStepKm, positionSeen, shipPosition, slowArc, timeInDays, waterDays, windAt,
  type GameState,
} from '../../src/sim';
import { compassLabel, dayWords, headingWords, windWords } from '../../src/ui/sailing-words';
import { headingTo } from '../../src/ui/steering';
import { dateWords } from '../../src/ui/words';
import { newState, testWorld } from '../rules/helpers';
import { expect, screenshot, test } from './fixtures';
import { holdTextFloor } from './text-floor';
import {
  dayOf, loadGame, manned, nearLand, ready, sailedWest, shortOfStores, underHeading, worn,
} from './sea-states';

const world = testWorld();

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const stateOf = (page: Page): Promise<GameState> => page.evaluate(() => window.monsoonChart!.state());
const clockOf = (page: Page) => page.evaluate(() => window.monsoonChart!.clock());
const drawnOf = (page: Page) => page.evaluate(() => window.monsoonChart!.drawn()!);
const city = (page: Page, id: string) => page.locator(`button.sea-city[data-port="${id}"]`);

/** A new game at Calicut in the sailing view. */
async function atSea(open: (query: string) => Promise<{ page: Page }>, query = 'screen=sea'): Promise<Page> {
  const { page } = await open(`${query}&debug=1&seed=1`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await ready(page);
  return page;
}

/** A game loaded from a save, its clock stopped. */
async function loaded(open: (query: string) => Promise<{ page: Page }>, state: GameState): Promise<Page> {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await loadGame(page, state);
  await ready(page);
  return page;
}

async function pointOf(page: Page, longitude: number, latitude: number) {
  const at = await page.evaluate((position) => window.monsoonChart!.project(position), { longitude, latitude });
  const box = (await page.locator('.chart-map').boundingBox())!;
  const width = (await page.locator('.chart-map').evaluate((map) => (map as HTMLElement).offsetWidth));
  const scale = box.width / width;
  return { x: box.x + at.x * scale, y: box.y + at.y * scale };
}

async function clickSea(page: Page, longitude: number, latitude: number): Promise<void> {
  const { x, y } = await pointOf(page, longitude, latitude);
  await page.mouse.click(x, y);
}

/** The middle value of each channel in a small square of the screen, so thin marks are passed over. */
async function colourAt(page: Page, longitude: number, latitude: number): Promise<number[]> {
  const { x, y } = await pointOf(page, longitude, latitude);
  const shot = await page.screenshot({ clip: { x: x - 6, y: y - 6, width: 13, height: 13 } });
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    return [0, 1, 2].map((channel) => {
      const values = data.filter((_, i) => i % 4 === channel).sort();
      return values[values.length >> 1]!;
    });
  }, shot.toString('base64'));
}

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const share = world.chart.seaWashShare;
const LOOKS = {
  inSight: rgb(CHART_COLOURS.deepSea),
  seen: rgb(CHART_COLOURS.wash).map((value, i) => value * share + rgb(CHART_COLOURS.deepSea)[i]! * (1 - share)),
  never: rgb(CHART_COLOURS.land),
};

async function expectLook(page: Page, [longitude, latitude]: readonly [number, number], look: keyof typeof LOOKS): Promise<void> {
  const found = await colourAt(page, longitude, latitude);
  const worst = Math.max(...found.map((value, i) => Math.abs(value - LOOKS[look][i]!)));
  expect(worst, `${look}: ${longitude}E ${latitude}N is ${found.join(', ')}`).toBeLessThanOrEqual(24);
}

test('Set sail opens the sailing view, and Back to port goes back', async ({ open }) => {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await button(page, 'New game').click();
  await button(page, 'Begin').click();
  await button(page, 'Set sail').click();
  await expect(page.locator('.sea-screen')).toBeVisible();
  await expect(page.locator('.chart-panel')).toHaveCount(0);
  await ready(page);
  await expect(page.locator('#days-out')).toHaveText('In port at Calicut');
  await expect(page.locator('#heading')).toHaveText('Hove to');
  await expect(button(page, 'Heave to')).toBeHidden();
  await button(page, 'Back to port').click();
  await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
});

test('a click on water sets the heading to it, and the ship moves that way', async ({ open }) => {
  const page = await loaded(open, underHeading(66, 20, 90));
  const from = shipPosition(world, await stateOf(page));
  expect(from).toEqual({ longitude: 66, latitude: 20 });
  await clickSea(page, 65, 19);
  // By hand: a degree west is cos 20 degrees = 0.93969 of a degree south in length, and the
  // angle whose tangent is 0.93969 is 43.22 degrees, west of south: 180 + 43.22.
  const held = (await stateOf(page)).heading!;
  expect(Math.abs(held.degrees - 223.22)).toBeLessThan(0.3);
  await expect(page.locator('#heading')).toHaveText('South-west');
  await page.keyboard.press('Space');
  await expect.poll(async () => distanceKm(from, shipPosition(world, await stateOf(page)))).toBeGreaterThan(10);
  const at = shipPosition(world, await stateOf(page));
  expect(at.longitude).toBeLessThan(from.longitude);
  expect(at.latitude).toBeLessThan(from.latitude);
  await expect(page.locator('#days-out')).toHaveText(/^Day \d+ out of Calicut$/);
  await expect(button(page, 'Back to port')).toBeHidden();
});

test('the pointer over water is labelled with the heading, and a click on land does nothing', async ({ open }) => {
  const page = await atSea(open);
  const from = shipPosition(world, await stateOf(page));
  const sea = await pointOf(page, 74.4, 10.2);
  await page.mouse.move(sea.x, sea.y);
  await expect(page.locator('#steer-label')).toBeVisible();
  await expect(page.locator('#steer-label')).toHaveText(`Steer ${headingWords(headingTo(from, { longitude: 74.4, latitude: 10.2 }))}`);
  const land = await pointOf(page, 76.8, 11.6);
  await page.mouse.move(land.x, land.y);
  await expect(page.locator('#steer-label')).toBeHidden();
  const before = await stateOf(page);
  await page.mouse.click(land.x, land.y);
  expect(await stateOf(page)).toEqual(before);
});

test('under a heading the ship is drawn part of the way between steps', async ({ open }) => {
  const page = await atSea(open);
  await clickSea(page, 74.2, 11);
  // The test's own clock makes the frames, so that it does not matter how fast they come.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  const now = () => page.evaluate(() => ({ step: window.monsoonChart!.state().step, at: window.monsoonChart!.drawn()!.shipAt }));
  // A step stands for an eighth of a second at 1\u00d7. Two places drawn while one step stands:
  // frames are run one at a time until a step has just passed, then three more.
  const frame = () => page.clock.runFor(16);
  const first = await (async () => {
    const { step } = await now();
    for (let i = 0; i < 40 && (await now()).step === step; i += 1) await frame();
    await frame();
    return now();
  })();
  expect(first.step).toBeGreaterThan(0);
  for (let i = 0; i < 3; i += 1) await frame();
  const second = await now();
  expect(second.step).toBe(first.step);
  const pair = [first.at, second.at];
  expect(pair[1]!.longitude).toBeLessThan(pair[0]!.longitude - 0.001);
  // And the view goes with it: the ship stays at the middle of the map.
  const { ship } = await drawnOf(page);
  expect(ship.x).toBeCloseTo(960, -1);
  expect(ship.y).toBeCloseTo(488, -1);
});

test('a city’s name makes for it: the voyage with its warnings, then "Sail this course"', async ({ open }) => {
  const page = await atSea(open);
  await expect(button(page, 'Make for Cochin')).toBeVisible();
  await city(page, 'cochin').hover();
  await expect(city(page, 'cochin').locator('.sea-make')).toBeVisible();
  await button(page, 'Make for Cochin').click();
  await expect(page.locator('#proposal-destination')).toHaveText('To Cochin');
  await expect(page.locator('#proposal')).toContainText(/km, about \d+ days? by the usual winds/);
  expect((await stateOf(page)).course).toBeNull();
  await button(page, 'Cancel').click();
  await expect(page.locator('#proposal-destination')).toHaveCount(0);
  await button(page, 'Make for Cochin').click();
  await button(page, 'Sail this course').click();
  expect((await stateOf(page)).course!.destinationPort).toBe('cochin');
  await expect(page.locator('#heading')).toHaveText('For Cochin');
});

test('a course proposed from a city’s name carries the warnings the planning chart gives', async ({ open }) => {
  const state = underHeading(72.6, 14.6, 250);
  state.food = state.water = 0;
  const page = await loaded(open, state);
  await button(page, 'Make for Goa').click();
  await expect(page.locator('#proposal-destination')).toHaveText('To Goa');
  await expect(page.locator('#supply-warning')).toHaveText(/^⚠ Not enough food or water/);
  const card = await page.locator('#proposal').textContent();
  await button(page, 'Chart').click();
  await ready(page);
  const goa = world.ports.find((port) => port.id === 'goa')!;
  await clickSea(page, goa.longitude, goa.latitude);
  await expect(page.locator('#proposal')).toHaveText(card!);
});

test('"Heave to" drops a heading, and a course', async ({ open }) => {
  const page = await atSea(open);
  await clickSea(page, 74.4, 10.6);
  await expect.poll(async () => (await stateOf(page)).place.kind).toBe('sea');
  await button(page, 'Heave to').click();
  expect((await stateOf(page)).heading).toBeNull();
  await expect(page.locator('#heading')).toHaveText('Hove to');
  await button(page, 'Make for Cochin').click();
  await button(page, 'Sail this course').click();
  await button(page, 'Heave to').click();
  expect((await stateOf(page)).course).toBeNull();
  await expect(button(page, 'Heave to')).toBeHidden();
});

test('a ship heaving to at land says so once, beside it, and the clock stops', async ({ open }) => {
  const page = await loaded(open, nearLand());
  await button(page, '8×').click();
  await button(page, 'Paused').click();
  await expect(page.locator('#ship-news')).toHaveText('Hove to: land ahead.', { timeout: 20_000 });
  await expect(page.getByText('Hove to: land ahead.').filter({ visible: true })).toHaveCount(1);
  await expect(page.locator('#notice')).toBeHidden();
  expect((await clockOf(page)).paused).toBe(true);
  await expect(button(page, 'Paused')).toHaveAttribute('aria-pressed', 'true');
});

test('a heading from a closed coast is refused, and the notice says why', async ({ open }) => {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await button(page, 'New game').click();
  await page.getByText('Calicut', { exact: true }).click();
  await button(page, 'Begin').click();
  await page.evaluate((day) => window.monsoonGame!.setDay(day), dayOf(7, 15));
  await button(page, 'Set sail').click();
  await ready(page);
  await clickSea(page, 74.6, 11);
  await expect(page.locator('#notice')).toContainText('which is closed: no ship may leave.');
  expect((await stateOf(page)).heading).toBeNull();
});

test('"Chart" opens the planning chart, and "Back to the ship" returns with the clock as it was', async ({ open }) => {
  const page = await atSea(open);
  await button(page, '4×').click();
  await page.keyboard.press('Space');
  await button(page, 'Chart').click();
  await expect(page.locator('.chart-panel')).toBeVisible();
  expect(await clockOf(page)).toMatchObject({ speed: 4, paused: true });
  await page.keyboard.press('3');
  await page.keyboard.press('2');
  await button(page, 'Back to the ship').click();
  await expect(page.locator('.sea-screen')).toBeVisible();
  expect(await clockOf(page)).toMatchObject({ speed: 2, paused: true });
  await expect(button(page, '2×')).toHaveAttribute('aria-pressed', 'true');
});

test('a course set on the planning chart goes to the sailing view', async ({ open }) => {
  const page = await atSea(open, 'screen=chart&view=close');
  await clickSea(page, 74.6, 11.2);
  await button(page, 'Sail this course').click();
  await expect(page.locator('.sea-screen')).toBeVisible();
  await expect(page.locator('#heading')).toHaveText('For a point at sea');
});

test('the rail’s figures are the game’s', async ({ open }) => {
  const state = underHeading(68, 11, 225, 3);
  const page = await loaded(open, state);
  const now = await stateOf(page);
  await expect(page.locator('#date')).toHaveText(dateWords(world, dayNumber(now, world)));
  await expect(page.locator('#days-out')).toHaveText(`Day ${daysOut(now, world)!.day} out of Calicut`);
  await expect(page.locator('#heading')).toHaveText('South-west');
  const wind = windAt(world, now.seed, shipPosition(world, now), timeInDays(world, now));
  await expect(page.locator('#wind')).toHaveText(windWords(wind));
  await expect(page.locator('#speed')).toHaveText(`${Math.round(nextStepKm(world, now)! * world.config.stepsPerDay)} km a day`);
  await expect(page.locator('#food')).toHaveText(dayWords(Math.min(foodDays(world, now), waterDays(world, now))));
  await expect(page.locator('#food')).not.toHaveClass(/warning/);
  await expect(page.locator('#hull')).toHaveText('100%');
  await expect(page.getByRole('img', { name: compassLabel(now.heading!.degrees, wind) })).toBeVisible();
  const arc = slowArc(world, now.ship, wind, world.chart.sailingView.slowArcShare);
  await expect(page.locator('.compass-arc')).toHaveAttribute('data-half', arc === null ? '' : String(arc.half));
  await expect(page.locator('.rail')).not.toContainText(/silver|crew/i);
  const fits = await page.locator('.rail').evaluate((rail) => rail.scrollWidth <= rail.clientWidth);
  expect(fits).toBe(true);
});

test('stores running short and a worn hull are marked on the rail, which holds its longest words', async ({ open }) => {
  const page = await loaded(open, shortOfStores());
  await expect(page.locator('#food')).toHaveText('⚠ 3 days');
  await expect(page.locator('#food')).toHaveClass(/warning/);
  await loadGame(page, worn());
  await ready(page);
  await expect(page.locator('#hull')).toHaveText('⚠ 60%');
  await expect(page.locator('#hull')).toHaveClass(/warning/);
  const spill = await page.locator('.rail').evaluate((rail) => {
    const texts: Record<string, string> = {
      '#date': '30 September 1499', '#days-out': 'Day 888 out of Mogadishu', '#heading': 'North-north-west',
      '#wind': 'Moderate wind toward the north-east', '#speed': '288 km a day', '#food': '⚠ 188 days', '#hull': '⚠ 100%',
    };
    for (const [selector, text] of Object.entries(texts)) rail.querySelector(selector)!.textContent = text;
    return rail.querySelector('.rail-clock')!.getBoundingClientRect().right - rail.getBoundingClientRect().right;
  });
  expect(spill).toBeLessThanOrEqual(0);
});

test('wages owed are said once, above the rail, as the view opens', async ({ open }) => {
  const state = underHeading(68, 11, 250);
  state.owed = 40;
  const page = await loaded(open, state);
  await expect(page.locator('#notice')).toHaveText('⚠ Owed: 40 silver');
});

test('the three looks of the sea: in sight, seen before, and never seen', async ({ open }) => {
  const state = sailedWest();
  const page = await loaded(open, state);
  const at = shipPosition(world, state);
  await expectLook(page, [at.longitude - 0.6, at.latitude - 0.3], 'inSight');
  await expectLook(page, [at.longitude + 2.4, at.latitude + 0.15], 'seen');
  await expectLook(page, [at.longitude - 2.6, at.latitude + 0.2], 'never');
  await screenshot(page, 'sea-three-looks');
  // The planning chart shows the same sea the same ways.
  await button(page, 'Chart').click();
  await ready(page);
  await expectLook(page, [at.longitude - 0.4, at.latitude - 0.2], 'inSight');
  await expectLook(page, [at.longitude + 2.4, at.latitude + 0.15], 'seen');
  await expectLook(page, [62, 5], 'never');
});

test('cities and their coast are drawn where the sea was never seen', async ({ open }) => {
  const page = await loaded(open, underHeading(71.8, 15.4, 180));
  // Goa lies beyond the eye's reach: its coast has never been seen.
  const goa = world.ports.find((port) => port.id === 'goa')!;
  expect(distanceKm(shipPosition(world, await stateOf(page)), goa)).toBeGreaterThan(world.sailing.sightKm + 50);
  await expectLook(page, [goa.longitude - 0.5, goa.latitude - 0.2], 'never');
  await expect(button(page, 'Make for Goa')).toBeVisible();
  // The ink of its coast, south of the town.
  const shore = await pointOf(page, goa.longitude + 0.15, goa.latitude - 0.35);
  const ink = await page.screenshot({ clip: { x: shore.x - 90, y: shore.y - 60, width: 180, height: 120 } });
  const dark = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! + data[i + 1]! + data[i + 2]! < 270) count += 1;
    return count;
  }, ink.toString('base64'));
  expect(dark).toBeGreaterThan(150);
  // The white of its houses, a little above its place.
  const { x, y } = await pointOf(page, goa.longitude, goa.latitude);
  const shot = await page.screenshot({ clip: { x: x - 45, y: y - 40, width: 90, height: 40 } });
  const white = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 232 && data[i + 1]! > 232 && data[i + 2]! > 215) count += 1;
    return count;
  }, shot.toString('base64'));
  expect(white).toBeGreaterThan(200);
});

test('a frame under way at 8× in the sailing view takes under 16 ms', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'measured in Chromium only');
  test.setTimeout(90_000);
  // Measured three times, a fresh voyage each, and the best judged, as on the planning chart.
  const averages: number[] = [];
  for (let run = 1; run <= 3; run += 1) {
    const page = await atSea(open);
    await clickSea(page, 74.2, 10);
    await button(page, '8×').click();
    await page.evaluate(() => (window.monsoonChart!.timings().frames.length = 0));
    await page.waitForTimeout(5000);
    const frames = await page.evaluate(() => window.monsoonChart!.timings().frames);
    const average = frames.reduce((sum, ms) => sum + ms, 0) / frames.length;
    console.log(`sailing view under way, run ${run}: ${frames.length} frames, ${average.toFixed(1)} ms on average, worst ${Math.max(...frames).toFixed(1)} ms`);
    expect(frames.length).toBeGreaterThan(30);
    averages.push(average);
    await page.close();
  }
  expect(Math.min(...averages)).toBeLessThan(16);
});

test('arriving from the sailing view goes to the port', async ({ open }) => {
  const page = await atSea(open);
  await button(page, 'Make for Cochin').click();
  await button(page, '8×').click();
  await button(page, 'Sail this course').click();
  await expect(page.getByRole('heading', { name: 'Cochin' })).toBeVisible({ timeout: 30_000 });
});

test('F1 over the sailing view says how to steer', async ({ open }) => {
  const page = await atSea(open);
  await page.keyboard.press('F1');
  await expect(page.locator('#help-steer')).toHaveText('Steer that way');
  await expect(page.locator('#help-drag')).toHaveCount(0);
});

/** How many pixels of the ink of an outline, and of the light of a line, lie in a square of the screen. */
async function marksIn(page: Page, x: number, y: number, half = 16): Promise<{ ink: number; light: number }> {
  // The whole screen, cut down afterwards: Electron can lose the pointer line to a clipped picture.
  const shot = await page.screenshot();
  return page.evaluate(async ({ base64, left, top, size }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, left, top, size, size, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    let [ink, light] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      // Darker than the deep sea; lighter than the paper.
      if (r < 75 && g < 56 && b < 104) ink += 1;
      if (r > 238 && g > 230 && b > 205) light += 1;
    }
    return { ink, light };
  }, { base64: shot.toString('base64'), left: Math.round(x) - half, top: Math.round(y) - half, size: 2 * half });
}

async function expectLitLine(page: Page, x: number, y: number, where: string): Promise<void> {
  const { ink, light } = await marksIn(page, x, y, 24);
  expect(ink, `ink round the line ${where}`).toBeGreaterThan(8);
  expect(light, `light of the line ${where}`).toBeGreaterThan(3);
}

test('the sight circle and the heading line are drawn', async ({ open }) => {
  const page = await loaded(open, sailedWest());
  const { sight, headingEnd, ship } = await drawnOf(page);
  expect(sight).not.toBeNull();
  expect(headingEnd).not.toBeNull();
  for (const degrees of [30, 150, 330]) {
    const angle = (degrees * Math.PI) / 180;
    await expectLitLine(page, ship.x + sight!.x * Math.cos(angle), ship.y + sight!.y * Math.sin(angle), `on the circle at ${degrees}`);
  }
  // Near the ship, where the line has not begun to fade.
  await expectLitLine(page, ship.x + (headingEnd!.x - ship.x) / 4, ship.y + (headingEnd!.y - ship.y) / 4, 'of the heading');
});

test('the heading held fades from the ship and ends two thirds of the way to the circle, with no head', async ({ open }) => {
  const page = await loaded(open, underHeading(66, 14, 250));
  await page.mouse.move(10, 1070);
  await ready(page);
  const { ship, sight, headingEnd } = await drawnOf(page);
  const { headingLineShare } = world.chart.sailingView;
  expect(headingLineShare).toBeCloseTo(2 / 3, 2);
  expect(Math.hypot((headingEnd!.x - ship.x) / sight!.x, (headingEnd!.y - ship.y) / sight!.y)).toBeCloseTo(headingLineShare, 2);
  const along = (share: number): [number, number] =>
    [ship.x + (headingEnd!.x - ship.x) * share, ship.y + (headingEnd!.y - ship.y) * share];
  const near = await marksIn(page, ...along(0.3), 12);
  const far = await marksIn(page, ...along(0.92), 12);
  expect(near.light, 'light near the ship').toBeGreaterThan(3);
  expect(far.light, 'no full light near the end').toBe(0);
  // Past the end there is nothing: no head, and no line on to the circle.
  for (const share of [1.2, 1.35]) expect(await marksIn(page, ...along(share), 12), String(share)).toEqual({ ink: 0, light: 0 });
});

test('the light lines have their ink outline on sea in sight, washed sea and blank paper', async ({ open }) => {
  const state = sailedWest();
  const page = await loaded(open, state);
  const at = shipPosition(world, state);
  const { ship, sight } = await drawnOf(page);
  // The circle borders washed sea astern, to the east, and blank paper ahead, to the west.
  await expectLitLine(page, ship.x + sight!.x, ship.y, 'on the circle beside washed sea');
  await expectLitLine(page, ship.x - sight!.x, ship.y, 'on the circle beside blank paper');
  for (const [longitude, latitude, look] of [
    [at.longitude + 2.4, at.latitude + 0.15, 'washed sea'], [at.longitude - 2.6, at.latitude + 0.2, 'blank paper'],
  ] as const) {
    const to = await pointOf(page, longitude, latitude);
    for (const [share, over] of [[0.3, 'sea in sight'], [0.82, look]] as const) {
      const [x, y] = [ship.x + (to.x - ship.x) * share, ship.y + (to.y - ship.y) * share];
      await page.mouse.move(10, 1070);
      await expect(page.locator('#steer-label')).toBeHidden();
      expect((await marksIn(page, x, y)).ink, `no ink there without the line, ${over}`).toBe(0);
      await page.mouse.move(to.x, to.y);
      await expect(page.locator('#steer-label')).toBeVisible();
      // Faded in all the way, which takes a moment.
      await expect(page.locator('#steer-label')).toHaveCSS('opacity', '1');
      await ready(page);
      await expectLitLine(page, x, y, `of the pointer over ${over}`);
    }
  }
});

test('the planning chart draws the heading held, and "Heave to" drops it', async ({ open }) => {
  const page = await loaded(open, underHeading(66, 14, 250));
  await button(page, 'Chart').click();
  await ready(page);
  const { headingEnd, ship } = await drawnOf(page);
  expect(headingEnd).not.toBeNull();
  const box = (await page.locator('.chart-map').boundingBox())!;
  const scale = box.width / (await page.locator('.chart-map').evaluate((map) => (map as HTMLElement).offsetWidth));
  await expectLitLine(page, box.x + ((ship.x + headingEnd!.x) / 2) * scale, box.y + ((ship.y + headingEnd!.y) / 2) * scale, 'of the heading');
  await expect(button(page, 'Drop the course')).toHaveCount(0);
  await button(page, 'Heave to').click();
  expect((await stateOf(page)).heading).toBeNull();
  await expect(button(page, 'Heave to')).toBeHidden();
  await ready(page);
  expect((await drawnOf(page)).headingEnd).toBeNull();
});

/** A wind mark of the data far from any port, shown at every zoom. */
const MARK = world.chart.windMarks.find((mark) => mark.rank === 0 && mark.longitude === 66 && mark.latitude === 7)!;

const winds = async (page: Page) => (await drawnOf(page)).winds;
const atMark = (drawn: Awaited<ReturnType<typeof winds>>) =>
  drawn.some((wind) => wind.longitude === MARK.longitude && wind.latitude === MARK.latitude);

test('a wind is marked only on sea in sight or seen, in both views', async ({ open }) => {
  const day = dayOf(12, 1);
  expect(windAt(world, 1, MARK, day).name).not.toBe('calm');
  // Two degrees east of the mark: inside the view, and past the eye's reach.
  const state = underHeading(68, 7, 250, day);
  const page = await loaded(open, state);
  const where = await pointOf(page, MARK.longitude, MARK.latitude);
  expect(where.x).toBeGreaterThan(0);
  expect(where.y).toBeLessThan(976);
  for (const view of ['sailing view', 'planning chart']) {
    const drawn = await winds(page);
    expect(atMark(drawn), `${view}: the mark on sea never seen`).toBe(false);
    for (const wind of drawn) {
      expect(inSight(world, state, wind) || positionSeen(world, state, wind), `${view}: ${wind.longitude}E ${wind.latitude}N`).toBe(true);
    }
    if (view === 'sailing view') {
      await button(page, 'Chart').click();
      await ready(page);
    }
  }
  await loadGame(page, underHeading(66.5, 7, 250, day));
  await ready(page);
  expect(atMark(await winds(page))).toBe(true);
  await button(page, 'Chart').click();
  await ready(page);
  expect(atMark(await winds(page))).toBe(true);
});

test('a course proposed along a closed coast says so on its card', async ({ open }) => {
  const page = await loaded(open, underHeading(73.9, 9.6, 90, dayOf(6, 1)));
  await button(page, 'Make for Cochin').click();
  await expect(page.locator('#proposal .peril-warning')).toHaveText(
    /^⚠ The course runs \d+ days? along the closed west coast of India: expect about \d+ hull points lost\.$/);
});

test('the rail shows the lesser of food and water', async ({ open }) => {
  const state = underHeading(68, 11, 250);
  const rations = state.food / foodDays(world, state);
  Object.assign(state, { food: 20 * rations, water: 8 * rations });
  expect([foodDays(world, state) > waterDays(world, state), waterDays(world, state)]).toEqual([true, 8]);
  const page = await loaded(open, state);
  await expect(page.locator('#food')).toHaveText('8 days');
  Object.assign(state, { food: 9 * rations, water: 20 * rations });
  await loadGame(page, state);
  await ready(page);
  await expect(page.locator('#food')).toHaveText('9 days');
});

test('a city’s name is whole, clear of the button plate and the rail, and off its houses', async ({ open }) => {
  const cochin = world.ports.find((port) => port.id === 'cochin')!;
  const index = world.ports.indexOf(cochin);
  const ppd = world.chart.sailingView.sightRadiusPixels / ((world.sailing.sightKm / 6371) * (180 / Math.PI));
  let page: Page | null = null;
  // Where on the screen the town is put: at the right edge, under the plate, on the rail's edge.
  for (const [where, x, y] of [['right edge', 1890, 488], ['button plate', 1600, 50], ['rail', 1250, 968]] as const) {
    const state = underHeading(cochin.longitude - (x - 960) / ppd, cochin.latitude + (y - 488) / ppd, 270);
    if (page) {
      await loadGame(page, state);
      await ready(page);
    } else page = await loaded(open, state);
    const houses = (await drawnOf(page)).towns[2 * index]!;
    expect(Math.abs(houses.x + houses.width / 2 - x), `${where}: the town is where it was put`).toBeLessThan(30);
    const plate = (await page.locator('.sea-buttons').boundingBox())!;
    for (const state_ of ['its name', '"Make for"']) {
      if (state_ === '"Make for"') await city(page, 'cochin').focus();
      const name = (await city(page, 'cochin').boundingBox())!;
      const meets = (other: { x: number; y: number; width: number; height: number }) =>
        name.x < other.x + other.width && other.x < name.x + name.width
        && name.y < other.y + other.height && other.y < name.y + name.height;
      const label = `${where}, ${state_}: ${JSON.stringify(name)}`;
      expect(name.x, label).toBeGreaterThanOrEqual(0);
      expect(name.x + name.width, label).toBeLessThanOrEqual(1920);
      expect(name.y, label).toBeGreaterThanOrEqual(0);
      expect(name.y + name.height, label).toBeLessThanOrEqual(976);
      expect(meets(plate), `${label} under the plate`).toBe(false);
      expect(meets(houses), `${label} over its houses`).toBe(false);
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    }
  }
});

test('a ship moored in port lies wholly on water', async ({ open }) => {
  test.setTimeout(120_000);
  for (const port of world.ports) {
    const { page } = await open(`screen=sea&port=${port.id}&debug=1&seed=1`);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await ready(page);
    const { ship, pointing } = await drawnOf(page);
    // Round the ship, just inside its reach; where the bow itself lies is passed over.
    for (let i = 0; i < 12; i += 1) {
      const angle = (i * Math.PI) / 6;
      if (Math.abs(((i * 30 - (pointing - 90) + 540) % 360) - 180) < 25) continue;
      const shot = await page.screenshot({
        clip: { x: ship.x + 41 * Math.cos(angle) - 2, y: ship.y + 41 * Math.sin(angle) - 2, width: 5, height: 5 },
      });
      const [red, , blue] = await page.evaluate(async (base64) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [image.width, image.height];
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, image.width, image.height);
        return [0, 1, 2].map((channel) => data.filter((_, k) => k % 4 === channel).sort()[12]!);
      }, shot.toString('base64'));
      expect(blue! - red!, `${port.name}, round the ship at ${i * 30} degrees`).toBeGreaterThan(20);
    }
    await page.close();
  }
});

test('a sea’s name over blank paper is in plain ink, and over seen sea in light letters', async ({ open }) => {
  const page = await loaded(open, underHeading(73.5, 9.2, 250));
  const laccadive = async () => (await drawnOf(page)).names.find((name) => name.text === 'Laccadive Sea')!;
  const unseen = await laccadive();
  expect(unseen.plain).toBe(true);
  const onPaper = await marksIn(page, unseen.at.x, unseen.at.y, 40);
  expect(onPaper.ink).toBeGreaterThan(100);
  expect(onPaper.light).toBe(0);
  await page.evaluate(() => window.monsoonChart!.seeAll());
  await ready(page);
  const seen = await laccadive();
  expect(seen.plain).toBe(false);
  expect((await marksIn(page, seen.at.x, seen.at.y, 40)).light).toBeGreaterThan(100);
});

test('the compass’s wind arrow shows in a head wind and in a following wind', async ({ open }) => {
  const day = dayOf(6, 20);
  const wind = windAt(world, 1, { longitude: 68, latitude: 11 }, day);
  expect(wind.name).not.toBe('calm');
  let page: Page | null = null;
  for (const [name, heading] of [['head', (wind.toward + 180) % 360], ['following', wind.toward]] as const) {
    const state = underHeading(68, 11, heading, day);
    if (page) {
      await loadGame(page, state);
      await ready(page);
    } else page = await loaded(open, state);
    // What lies on top at the middle of the arrow's head and of its shaft.
    const top = await page.evaluate(() => ['.compass-wind-head', '.compass-wind-shaft'].map((selector) => {
      const part = document.querySelector<SVGPathElement>(selector)!;
      const box = part.getBBox();
      const at = new DOMPoint(box.x + box.width / 2, box.y + box.height / 3).matrixTransform(part.getScreenCTM()!);
      // A line has no width of its own to be hit by, so the point is on it.
      return document.elementFromPoint(at.x, at.y)?.getAttribute('class') ?? '';
    }));
    expect(top[0], `${name} wind, the head`).toBe('compass-wind-head');
    expect(top[1], `${name} wind, the shaft`).toBe('compass-wind-shaft');
  }
});

const { crewNeeded, crewMaximum } = world.ships.find((ship) => ship.id === newState(world, 1).ship.type)!;

for (const [name, crew] of [['under', crewNeeded - 3], ['at', crewNeeded], ['over', crewMaximum]] as const) {
  test(`with the crew ${name} what the ship needs, the rail and the chart ${name === 'under' ? 'say' : 'do not say'} it is short`, async ({ open }) => {
    const page = await loaded(open, manned(crew));
    // Three hands short of twelve is 15 in the hundred off the speed, by the data.
    const words = `\u26a0 Short of crew: ${crew} of ${crewNeeded}, ${Math.round(100 * (1 - world.sailing.crewSlowestFactor) * (1 - crew / crewNeeded))}% slower`;
    const check = async () => {
      const line = page.locator('#crew-short');
      if (name !== 'under') return expect(line).toBeHidden();
      await expect(line).toBeVisible();
      await expect(line).toHaveText(words);
      await expect(line).toHaveClass(/warning/);
      // The warning's colour, not the quiet one of the other notes.
      expect(await line.evaluate((each) => getComputedStyle(each).color))
        .toBe(await page.evaluate(() => {
          const probe = document.body.appendChild(Object.assign(document.createElement('p'), { className: 'warning' }));
          const colour = getComputedStyle(probe).color;
          probe.remove();
          return colour;
        }));
    };
    await check();
    // Nothing on the rail or the panel is pushed out of it.
    const whole = (box: string) => page.locator(box).evaluate(
      (each) => each.scrollWidth <= each.clientWidth + 1 && each.scrollHeight <= each.clientHeight + 1);
    expect(await whole('.rail')).toBe(true);
    await holdTextFloor(page, `sailing view, crew ${name}`);
    await button(page, 'Chart').click();
    await ready(page);
    await check();
    expect(await whole('.chart-panel')).toBe(true);
    await holdTextFloor(page, `planning chart, crew ${name}`);
  });
}

test('the longest line on the crew stands on one line, on the rail and on the chart', async ({ open }) => {
  const state = underHeading(68, 11, 250);
  Object.assign(state.ship, { type: 'gujarati-merchantman', crew: 10 });
  state.food = state.water = 30;
  expect(dispatch(state, { type: 'setCourse', destination: { kind: 'port', port: 'mogadishu' } }, world).ok).toBe(true);
  const page = await loaded(open, state);
  const oneLine = async (box: string) => {
    const line = page.locator('#crew-short');
    await expect(line).toHaveText(/^\u26a0 Short of crew: 10 of 24, \d\d% slower$/);
    expect(await line.evaluate((each) => {
      const words = document.createRange();
      words.selectNodeContents(each);
      return new Set([...words.getClientRects()].map((found) => Math.round(found.top))).size;
    })).toBe(1);
    expect(await page.locator(box).evaluate(
      (each) => each.scrollWidth <= each.clientWidth + 1 && each.scrollHeight <= each.clientHeight + 1)).toBe(true);
  };
  await oneLine('.rail');
  await screenshot(page, 'rail-short-of-crew-longest');
  await button(page, 'Chart').click();
  await ready(page);
  await oneLine('.chart-panel');
});
