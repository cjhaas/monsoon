import type { Page } from '@playwright/test';
import { CHART_COLOURS } from '../../src/chart/palette';
import { MAP_HEIGHT, MAP_WIDTH, unproject, type View } from '../../src/chart/view';
import { testWorld } from '../rules/helpers';
import { expect, screenshot, test } from './fixtures';
import { openPlanningChart } from './to-chart';

const { chart } = testWorld();

/** How far a channel may be from the palette's colour: the paper grain moves it. */
const TOLERANCE = 22;
/**
 * The most the map layers may take to draw, in milliseconds. Measured on the build machine
 * without a graphics processor: see the task report. The limit leaves room for a slower one.
 */
const BUILD_LIMIT = 600;

async function openChart(open: (query: string) => Promise<{ page: Page }>, view: 'whole' | 'close'): Promise<Page> {
  const { page } = await open(`screen=chart&view=${view}&debug=1&seed=1`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await settled(page);
  return page;
}

/** Waits until the chart has been drawn sharp and put on screen. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => window.monsoonChart !== undefined && !window.monsoonChart.settling());
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

const viewOf = (page: Page): Promise<View> => page.evaluate(() => window.monsoonChart!.view());

/** The middle value of each channel in a small square of the screen, so thin marks are passed over. */
async function colourAt(page: Page, longitude: number, latitude: number): Promise<number[]> {
  const at = await page.evaluate((position) => window.monsoonChart!.project(position), { longitude, latitude });
  const box = (await page.locator('.chart-map').boundingBox())!;
  const scale = box.width / MAP_WIDTH;
  const shot = await page.screenshot({ clip: { x: box.x + at.x * scale - 6, y: box.y + at.y * scale - 6, width: 13, height: 13 } });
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

async function expectColour(page: Page, [longitude, latitude]: readonly [number, number], colour: string): Promise<void> {
  const found = await colourAt(page, longitude, latitude);
  const wanted = [1, 3, 5].map((i) => Number.parseInt(colour.slice(i, i + 2), 16));
  const worst = Math.max(...found.map((value, i) => Math.abs(value - wanted[i]!)));
  expect(worst, `${longitude}E ${latitude}N is ${found.join(', ')}, wanted ${wanted.join(', ')}`).toBeLessThanOrEqual(TOLERANCE);
}

/** The sea seen before: the wash over the deep sea, at its share. */
const WASHED = `#${[1, 3, 5].map((i) => Math.round(
  Number.parseInt(CHART_COLOURS.wash.slice(i, i + 2), 16) * chart.seaWashShare
  + Number.parseInt(CHART_COLOURS.deepSea.slice(i, i + 2), 16) * (1 - chart.seaWashShare),
).toString(16).padStart(2, '0')).join('')}`;

// From a new game the whole ocean has next to no open sea in sight, so it is seen first there.
for (const [view, sea, land, seeAll] of [
  ['whole', [64, 15], [48.5, 20.5], true],
  ['close', [74.6, 11], [78.3, 11.8], false],
] as const) {
  test(`the ${view} view has deep sea ${seeAll ? 'seen before' : 'in sight'} and land where they should be`, async ({ open }) => {
    const page = await openChart(open, view);
    if (seeAll) {
      await page.evaluate(() => window.monsoonChart!.seeAll());
      await page.waitForFunction(() => !window.monsoonChart!.settling());
    }
    await screenshot(page, `chart-${view}`);
    await expectColour(page, sea, seeAll ? WASHED : CHART_COLOURS.deepSea);
    await expectColour(page, land, CHART_COLOURS.land);
    const build = await page.evaluate(() => window.monsoonChart!.timings().build);
    console.log(`${test.info().project.name}, ${view} view: map layers drawn in ${build.toFixed(0)} ms`);
    expect(build).toBeLessThan(BUILD_LIMIT);
  });
}

test('a palm stays at its place on the map as the view changes, and is drawn there', async ({ open }) => {
  const page = await openChart(open, 'close');
  const palms = () =>
    page.evaluate(() => window.monsoonChart!.marks().filter((mark) => mark.kind === 'palm').sort((a, b) => a.rank - b.rank));
  const before = await palms();
  const view = await viewOf(page);
  // The lowest rank in the middle of the close view, so that it is on screen at both zooms.
  const corner = unproject(view, { x: MAP_WIDTH * 0.75, y: MAP_HEIGHT * 0.75 });
  const start = unproject(view, { x: MAP_WIDTH * 0.25, y: MAP_HEIGHT * 0.25 });
  const palm = before.find(
    (mark) => mark.longitude > start.longitude && mark.longitude < corner.longitude && mark.latitude < start.latitude && mark.latitude > corner.latitude,
  )!;

  const drawnAtPlace = async () => {
    const now = await viewOf(page);
    const at = await page.evaluate((position) => window.monsoonChart!.project(position), palm);
    expect(at.x).toBeCloseTo((palm.longitude - now.lon0) * now.ppd, 6);
    expect(at.y).toBeCloseTo((now.latTop - palm.latitude) * now.ppd, 6);
    // Its crown is green: some pixel just above its foot is greener than it is red or blue.
    const green = await page.evaluate(
      ({ x, y, size, width }) => {
        const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-layer="map"]')!;
        const scale = canvas.width / width;
        const { data } = canvas.getContext('2d')!.getImageData((x - size) * scale, (y - 2 * size) * scale, 2 * size * scale, 2 * size * scale);
        for (let i = 0; i < data.length; i += 4) if (data[i + 1]! > data[i]! + 25 && data[i + 1]! > data[i + 2]! + 10) return true;
        return false;
      },
      { ...at, size: 14, width: MAP_WIDTH },
    );
    expect(green).toBe(true);
  };
  await drawnAtPlace();

  await page.keyboard.press('+');
  await settled(page);
  expect((await viewOf(page)).ppd).toBeGreaterThan(view.ppd);
  expect(await palms()).toContainEqual(palm);
  await drawnAtPlace();
});

test('wheel and drag stay inside the bounds, and 0 shows the whole map', async ({ open }) => {
  const page = await openChart(open, 'whole');
  const whole = await viewOf(page);
  const box = (await page.locator('.chart-map').boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const inside = async () => {
    const view = await viewOf(page);
    const corner = unproject(view, { x: MAP_WIDTH, y: MAP_HEIGHT });
    expect(view.lon0).toBeGreaterThanOrEqual(chart.bounds.west - 1e-9);
    expect(view.latTop).toBeLessThanOrEqual(chart.bounds.north + 1e-9);
    expect(corner.longitude).toBeLessThanOrEqual(chart.bounds.east + 1e-9);
    expect(corner.latitude).toBeGreaterThanOrEqual(chart.bounds.south - 1e-9);
    return view;
  };

  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(0, -1200);
  await expect.poll(async () => (await viewOf(page)).ppd).toBeGreaterThan(whole.ppd * 4);
  await inside();
  await page.mouse.wheel(0, 500);
  await expect.poll(async () => (await viewOf(page)).ppd).toBeLessThan(whole.ppd * 4);
  await settled(page);

  for (const [x, y] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const) {
    // Several long drags one way, which is enough to meet that edge.
    for (let i = 0; i < 4; i += 1) {
      await page.mouse.move(middle.x - x * 500, middle.y - y * 400);
      await page.mouse.down();
      await page.mouse.move(middle.x + x * 500, middle.y + y * 400, { steps: 4 });
      await page.mouse.up();
    }
    const view = await inside();
    const corner = unproject(view, { x: MAP_WIDTH, y: MAP_HEIGHT });
    if (x === 1) expect(view.lon0).toBeCloseTo(chart.bounds.west, 6);
    if (x === -1) expect(corner.longitude).toBeCloseTo(chart.bounds.east, 6);
    if (y === 1) expect(view.latTop).toBeCloseTo(chart.bounds.north, 6);
    if (y === -1) expect(corner.latitude).toBeCloseTo(chart.bounds.south, 6);
  }

  await page.keyboard.press('0');
  await settled(page);
  expect(await viewOf(page)).toEqual(whole);
});

test('a frame of a drag is drawn from the cached map in under 16 ms', async ({ open }) => {
  test.skip(test.info().project.name !== 'chromium', 'measured in Chromium');
  const page = await openChart(open, 'close');
  const box = (await page.locator('.chart-map').boundingBox())!;
  await page.mouse.move(box.x + 900, box.y + 600);
  await page.mouse.down();
  for (let i = 1; i <= 60; i += 1) {
    await page.mouse.move(box.x + 900 - i * 6, box.y + 600 - i * 3);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  }
  const { frames } = await page.evaluate(() => window.monsoonChart!.timings());
  await page.mouse.up();
  const average = frames.reduce((sum, ms) => sum + ms, 0) / frames.length;
  console.log(`${frames.length} drag frames, ${average.toFixed(2)} ms on average, ${Math.max(...frames).toFixed(2)} ms at worst`);
  expect(frames.length).toBeGreaterThan(30);
  expect(average).toBeLessThan(16);
});

test('the port screen opens the sailing view, that the planning chart, and both go back', async ({ open }) => {
  const { page } = await open();
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Set sail' }).click();
  await expect(page.locator('.sea-map canvas')).toHaveCount(3);
  await page.getByRole('button', { name: 'Back to port' }).click();
  await openPlanningChart(page);
  await expect(page.locator('.chart-map canvas')).toHaveCount(3);
  await page.getByRole('button', { name: 'Back to port' }).click();
  await expect(page.getByRole('heading', { name: 'Calicut' })).toBeVisible();
});
