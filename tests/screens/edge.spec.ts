// Where the chart ends, as the sailing view shows it, and the small mends to keys and caps.

import type { Page } from '@playwright/test';
import { CHART_COLOURS } from '../../src/chart/palette';
import { dispatch, type GameState } from '../../src/sim';
import { testWorld } from '../rules/helpers';
import { expect, screenshot, test, type Game } from './fixtures';
import { loadGame, nearEastEdge, nearSouthEdge, ready } from './sea-states';
import { chartFromSea } from './to-chart';

const world = testWorld();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const drawnOf = (page: Page) => page.evaluate(() => window.monsoonChart!.drawn()!);
const stateOf = (page: Page): Promise<GameState> => page.evaluate(() => window.monsoonChart!.state());

async function opened(open: (query: string) => Promise<Game>, query = 'debug=1&seed=1'): Promise<Page> {
  const { page } = await open(query);
  await page.setViewportSize({ width: 1920, height: 1080 });
  return page;
}

async function loaded(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await opened(open);
  await loadGame(page, state);
  await ready(page);
  return page;
}

/** Run on until the ship has hove to at the edge. */
function atEdge(state: GameState): GameState {
  for (let day = 0; day < 20 && state.heading !== null; day += 1) {
    expect(dispatch(state, { type: 'advanceTime', steps: world.config.stepsPerDay }, world).ok).toBe(true);
  }
  expect(state.heading).toBeNull();
  return state;
}

/** The color of one pixel of the sailing view, whose map pixels are the window's, as #rrggbb. */
async function pixel(page: Page, x: number, y: number): Promise<string> {
  const shot = await page.screenshot();
  return page.evaluate(async ({ base64, left, top }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, left, top, 1, 1, 0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return `#${[r!, g!, b!].map((each) => each.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  }, { base64: shot.toString('base64'), left: Math.round(x), top: Math.round(y) });
}

const MARGIN = '#241D17';

function alike(found: string, wanted: string): void {
  const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const worst = Math.max(...channels(found).map((each, i) => Math.abs(each - channels(wanted)[i]!)));
  expect(worst, `${found} for ${wanted}`).toBeLessThanOrEqual(10);
}

for (const [edge, near] of [['south', nearSouthEdge], ['east', nearEastEdge]] as const) {
  test(`at the ${edge} edge the chart is seen to end, and it is said once when the ship is there`, async ({ open }) => {
    const short = await loaded(open, near());
    // Seen ahead, before the ship is there: the margin, and no words.
    let drawn = await drawnOf(short);
    expect(drawn.endWords).toBeNull();
    await loadGameAgain(short, atEdge(near()));
    drawn = await drawnOf(short);
    const { frame, ship, sight, endWords } = drawn;
    expect(endWords!.text).toBe('Here the chart ends');
    const line = edge === 'south' ? frame!.y + frame!.height : frame!.x + frame!.width;
    // The ship stands on the edge, and the border stands where she stopped.
    expect(Math.abs((edge === 'south' ? ship.y : ship.x) - line)).toBeLessThan(4);
    // The sight circle would reach well past it: that side of it is cut.
    expect(edge === 'south' ? ship.y + sight!.y : ship.x + sight!.x).toBeGreaterThan(line + 60);
    await screenshot(short, `edge-${edge}`);
    // Well beyond the border, clear of the words: plain dark margin.
    const beyond = (by: number): [number, number] => (edge === 'south' ? [ship.x + 420, line + by] : [line + by, ship.y - 260]);
    // To within the shade or two that a screenshot changes a color by.
    alike(await pixel(short, ...beyond(120)), MARGIN);
    alike(await pixel(short, ...beyond(8)), CHART_COLOURS.gold);

    // Pointed at beyond the border, nothing is proposed and no line is drawn.
    const [outX, outY] = beyond(90);
    const before = await stateOf(short);
    await short.mouse.move(outX, outY);
    await expect(short.locator('#steer-label')).toBeHidden();
    expect((await drawnOf(short)).pointerLine).toBe(0);
    await short.mouse.click(outX, outY);
    const after = await stateOf(short);
    expect([after.heading, after.course]).toEqual([before.heading, before.course]);
  });
}

async function loadGameAgain(page: Page, state: GameState): Promise<void> {
  await page.goto(new URL('?debug=1&seed=1&screen=port', page.url()).toString());
  await loadGame(page, state);
  await ready(page);
}

/** Every button with a cap, the place cards apart: how far the cap stands inside, and clear of the words. */
const caps = (page: Page) => page.locator('#stage button[data-key]:not(.place):visible').evaluateAll((all) => all.map((each) => {
  const cap = each.querySelector('.key-cap')!.getBoundingClientRect();
  const own = each.getBoundingClientRect();
  const scale = own.width / (each as HTMLElement).offsetWidth;
  const words: DOMRect[] = [];
  const walk = document.createTreeWalker(each, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
    if (node.parentElement!.closest('.key-cap') || node.textContent!.trim() === '') continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    words.push(...range.getClientRects());
  }
  return {
    name: (each as HTMLElement).dataset['key']!,
    inside: Math.min(cap.top - own.top, own.bottom - cap.bottom, own.right - cap.right, cap.left - own.left) / scale,
    // Words on the cap's own lines stop short of it.
    clear: Math.min(99, ...words.filter((line) => line.bottom > cap.top && line.top < cap.bottom)
      .map((line) => (cap.left - line.right) / scale)),
  };
}));

async function roomy(page: Page, where: string): Promise<void> {
  const found = await caps(page);
  expect(found.length, where).toBeGreaterThan(0);
  for (const { name, inside, clear } of found) {
    expect(inside, `${where}: ${name}, inside`).toBeGreaterThanOrEqual(4);
    expect(clear, `${where}: ${name}, clear of the words`).toBeGreaterThanOrEqual(6);
  }
}

test('each key cap stands clear inside its button, in port, at sea and on the planning chart', async ({ open }) => {
  const page = await opened(open, 'screen=port&debug=1&seed=1');
  await expect(button(page, 'Market')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await roomy(page, 'port');
  await page.keyboard.press('s');
  await ready(page);
  await roomy(page, 'sea');
  await chartFromSea(page);
  await ready(page);
  await roomy(page, 'planning chart');
});

test('the parts sheet shows keys as caps and not in brackets', async ({ open }) => {
  const page = await opened(open, 'screen=parts&page=3&debug=1&seed=1');
  await expect(page.locator('#stage[data-screen="parts"] .screen')).toBeVisible();
  await expect(page.locator('#stage')).not.toContainText(/\((R|A|F)\)/);
  for (const key of ['retire', 'audience', 'favours']) {
    await expect(page.locator(`#stage button[data-key="${key}"] .key-cap`).first(), key).toBeAttached();
  }
});

test('the title screen’s Load answers F9, and shows it', async ({ open }) => {
  const page = await opened(open);
  await expect(button(page, 'Load').locator('.key-cap')).toHaveText('F9');
  await page.keyboard.press('F9');
  await expect(page.getByRole('heading', { name: 'Load', exact: true })).toBeVisible();
});

/** Keeps count of how often the end of the chart is lettered between one clearing of a canvas and the next. */
async function countLettering(page: Page): Promise<() => Promise<{ most: number; frames: number }>> {
  await page.evaluate(() => {
    const seen = { most: 0, frames: 0 };
    const now = new WeakMap<CanvasRenderingContext2D, number>();
    const { clearRect, fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      now.set(this, 0);
      seen.frames += 1;
      clearRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (args[0] === 'Here the chart ends') {
        now.set(this, (now.get(this) ?? 0) + 1);
        seen.most = Math.max(seen.most, now.get(this)!);
      }
      fillText.apply(this, args);
    };
    Object.assign(window, { lettering: seen });
  });
  return async () => {
    await page.evaluate(() => Object.assign((window as unknown as { lettering: object }).lettering, { most: 0, frames: 0 }));
    await ready(page);
    await page.waitForTimeout(300);
    return page.evaluate(() => (window as unknown as { lettering: { most: number; frames: number } }).lettering);
  };
}

test('the end of the chart is lettered once when she is stopped there, and not while she is under way', async ({ open }) => {
  const page = await loaded(open, atEdge(nearSouthEdge()));
  let lettered = await countLettering(page);
  const stopped = await lettered();
  expect(stopped.frames).toBeGreaterThan(0);
  expect(stopped.most).toBe(1);
  // On the edge still, and under way again.
  const leaving = atEdge(nearSouthEdge());
  expect(dispatch(leaving, { type: 'steer', heading: 0 }, world).ok).toBe(true);
  await loadGameAgain(page, leaving);
  lettered = await countLettering(page);
  expect((await drawnOf(page)).endWords).toBeNull();
  const under = await lettered();
  expect(under.frames).toBeGreaterThan(0);
  expect(under.most).toBe(0);
});

test('the sight circle draws nothing beyond the border', async ({ open }) => {
  const page = await loaded(open, atEdge(nearSouthEdge()));
  const { frame, ship, sight } = await drawnOf(page);
  const line = frame!.y + frame!.height;
  // Along the circle, to each side of the words, well beyond the border and its rules.
  const places: [number, number][] = [];
  for (let degrees = 25; degrees <= 55; degrees += 0.25) {
    for (const side of [1, -1]) {
      for (const off of [-1, 0, 1]) {
        const t = (degrees * Math.PI) / 180;
        const y = ship.y + (sight!.y + off) * Math.sin(t);
        if (y > line + 40) places.push([ship.x + side * (sight!.x + off) * Math.cos(t), y]);
      }
    }
  }
  expect(places.length).toBeGreaterThan(100);
  const shot = await page.screenshot();
  const worst = await page.evaluate(async ({ base64, at }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return Math.max(...at.map(([x, y]) => {
      const [r, g, b] = context.getImageData(Math.round(x!), Math.round(y!), 1, 1).data;
      return Math.max(Math.abs(r! - 0x24), Math.abs(g! - 0x1d), Math.abs(b! - 0x17));
    }));
  }, { base64: shot.toString('base64'), at: places });
  expect(worst).toBeLessThanOrEqual(10);
});
