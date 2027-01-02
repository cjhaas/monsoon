// The shared parts, on the sheet that shows every one of them.

import type { Page } from '@playwright/test';
import { expect, test, type Game } from './fixtures';
import { fits } from './patron-states';
import { holdTextFloor, textSizes } from './text-floor';

const QUERY = 'screen=parts&debug=1&seed=1';
const EMBLEMS = ['market', 'tavern', 'shipyard', 'audience', 'sleep', 'wait', 'sail', 'favours'];

async function sheet(open: (query?: string) => Promise<Game>, number: number): Promise<Page> {
  const { page } = await open(`${QUERY}&page=${number}`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#stage[data-screen="parts"] .screen')).toBeVisible();
  return page;
}

/** Another page of the sheet in the same window: the app runs once, so it is not opened again. */
async function turnTo(page: Page, number: number): Promise<void> {
  const next = new URL(page.url());
  next.searchParams.set('page', String(number));
  await page.goto(next.href);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#stage[data-screen="parts"] .screen')).toBeVisible();
}

const boxOf = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

test('the sheet of parts is not there without debug=1', async ({ open }) => {
  const { page } = await open('screen=parts&seed=1');
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
  await expect(page.locator('#stage[data-screen="parts"]')).toHaveCount(0);
});

test('every emblem, both seals and both forms of tile are drawn', async ({ open }) => {
  const page = await sheet(open, 1);
  for (const name of EMBLEMS) {
    // More than the ring and the field that every emblem has: a drawing of its own.
    expect(await page.locator(`svg[data-emblem="${name}"]`).first().locator(':scope > *').count(), `shapes of ${name}`).toBeGreaterThan(2);
    const drawn = page.locator(`svg[data-emblem="${name}"]`);
    await expect(drawn).toHaveCount(2);
    for (const [i, size] of [160, 80].entries()) {
      await expect(drawn.nth(i)).toHaveAttribute('aria-hidden', 'true');
      const box = (await drawn.nth(i).boundingBox())!;
      expect(box.width).toBeCloseTo(size * (await scale(page)), 0);
      expect(box.height).toBeCloseTo(box.width, 0);
    }
  }
  await expect(page.locator('svg[data-seal]')).toHaveCount(4);
  await expect(page.getByRole('img', { name: /^Example seal/ })).toHaveCount(2);
  // The two examples are different drawings.
  const drawings = await page.locator('svg[data-seal]').evaluateAll((all) => all.map((each) => each.innerHTML));
  expect(drawings[0]).not.toBe(drawings[1]);
  // Every shape takes a color from the stylesheet: none is left to the black of an unstyled SVG.
  const black = await page.locator('.medallion > *').evaluateAll((all) =>
    all.filter((each) => getComputedStyle(each).fill === 'rgb(0, 0, 0)').map((each) => each.outerHTML));
  expect(black).toEqual([]);
  await expect(page.locator('.tile:not(.on-lapis)')).toHaveCount(3);
  await expect(page.locator('.tile.on-lapis')).toHaveCount(2);
  await expect(page.locator('.tile.warns .tile-figure')).toHaveText('⚠ 9 of 12');
  await fits(page);
  await holdTextFloor(page, 'parts sheet, page 1');
});

/** How many screen pixels one pixel of the stage takes. */
const scale = async (page: Page) => (await boxOf(page, '#stage')).width / 1920;

test('the bars are drawn where their numbers say, beside the side panel', async ({ open }) => {
  const page = await sheet(open, 2);
  const one = await scale(page);
  const panel = await boxOf(page, '.side-panel');
  const content = await boxOf(page, '.side-content');
  const stage = await boxOf(page, '#stage');
  expect(panel.x).toBeCloseTo(stage.x, 0);
  expect(panel.width).toBeCloseTo(460 * one, 0);
  expect(panel.height).toBeCloseTo(stage.height, 0);
  expect(content.x).toBeCloseTo(panel.x + panel.width, 0);
  expect(content.x + content.width).toBeCloseTo(stage.x + stage.width, 0);
  await expect(page.getByRole('heading', { name: 'The tavern' })).toBeVisible();
  await expect(page.locator('.side-port')).toHaveText('Malindi');
  await expect(page.locator('#date')).toHaveText('13 December 1480');
  await expect(page.locator('#silver')).toHaveText('2,635');
  await expect(page.locator('.side-panel svg[data-emblem="tavern"]')).toBeVisible();

  /** The bar of this name: its parts' starts and widths, and its mark's middle, as fractions of it. */
  const measure = (name: string) => page.getByRole('img', { name: new RegExp(`^${name}:`) }).evaluate((strip) => {
    const whole = strip.getBoundingClientRect();
    const of = (each: Element) => {
      const box = each.getBoundingClientRect();
      return { start: (box.left - whole.left) / whole.width, width: box.width / whole.width };
    };
    const mark = strip.querySelector('.bar-mark');
    return {
      pixel: 1 / whole.width,
      parts: [...strip.querySelectorAll('.bar-part')].map(of),
      mark: mark === null ? null : of(mark),
    };
  });
  const near = (found: number, expected: number, within: number) => expect(Math.abs(found - expected)).toBeLessThanOrEqual(within);

  const hold = await measure('Hold');
  for (const [i, [start, width]] of [[0, 38 / 60], [38 / 60, 21 / 60]].entries()) {
    near(hold.parts[i]!.start, start!, hold.pixel);
    near(hold.parts[i]!.width, width!, hold.pixel);
  }
  expect(hold.mark).toBeNull();
  const crew = await measure('Crew');
  near(crew.parts[0]!.width, 12 / 20, crew.pixel);
  // The mark is kept inside the bar, so its middle may be up to half its width off.
  near(crew.mark!.start + crew.mark!.width / 2, 12 / 20, 2 * crew.pixel);
  near((await measure('Hull')).parts[0]!.width, 64 / 100, crew.pixel);
  await expect(page.locator('.bar-mark-label')).toHaveText('needs 12');
  await expect(page.locator('.bar-legend li')).toHaveText(['Cargo 38', 'Food and water 21', 'Free 1']);

  await expect(page.locator('.notice-line')).toHaveText(/^⚠ /);
  await expect(page.locator('.why-line')).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('You hired 2 hands for 80 silver.');
  await expect(page.locator('.quotation')).toHaveText('“They say rice fetches 129 a unit at Hormuz.”');
  const sentences = await page.locator('.notice-line, .why-line, .result-line, .quotation')
    .evaluateAll((all) => all.map((each) => Number.parseFloat(getComputedStyle(each).fontSize)));
  expect(Math.min(...sentences)).toBeGreaterThanOrEqual(22);

  // The count keeps its behavior in the new look.
  const box = page.getByRole('textbox', { name: 'hands' });
  await page.getByRole('button', { name: 'One more: hands' }).click();
  await expect(box).toHaveValue('2');
  await page.getByRole('button', { name: 'One less: hands' }).click();
  await expect(box).toHaveValue('1');
  await expect(page.getByRole('button', { name: 'One less: hands' })).toBeDisabled();
  await box.fill('36');
  await expect(box).toHaveValue('36');
  await fits(page);
  await holdTextFloor(page, 'parts sheet, page 2');
});

test('each look of button and the place cards, allowed and refused', async ({ open }) => {
  const page = await sheet(open, 3);
  const edge = (selector: string) => page.locator(selector).evaluateAll((all) => all.map((each) => {
    const { borderTopStyle, backgroundColor } = getComputedStyle(each);
    return { refused: (each as HTMLButtonElement).disabled, style: borderTopStyle, fill: backgroundColor };
  }));
  for (const look of ['look-main', 'look-ordinary', 'look-quiet', 'look-top']) {
    const [allowed, refused] = await edge(`button.${look}`);
    expect([allowed!.refused, refused!.refused]).toEqual([false, true]);
    // A broken edge tells them apart without the color.
    expect([allowed!.style, refused!.style]).toEqual(['solid', 'dashed']);
    expect(refused!.fill).not.toBe(allowed!.fill);
  }
  const places = await edge('button.place');
  expect(places).toHaveLength(11);
  for (const place of places) expect(place.style).toBe(place.refused ? 'dashed' : 'solid');
  const cards = await page.locator('button.place').evaluateAll((all) => all.map((each) => {
    const name = each.querySelector('.place-name')!;
    const note = each.querySelector('.place-note');
    const { fontFamily, fontSize, fontWeight, lineHeight } = getComputedStyle(name);
    return {
      small: each.classList.contains('small-form'),
      refused: (each as HTMLButtonElement).disabled,
      font: `${fontWeight} ${fontSize} ${fontFamily.split(',')[0]!.replaceAll('"', '')}`,
      lines: Math.round((name as HTMLElement).offsetHeight / Number.parseFloat(lineHeight)),
      emblem: each.querySelector('svg')!.getAttribute('width'),
      note: note && getComputedStyle(note).fontSize,
    };
  }));
  for (const card of cards) {
    expect(card).toMatchObject(card.small
      ? { font: '600 24px Inter', lines: 1, emblem: '80' }
      : { font: `600 ${card.font.includes('50px') ? 50 : 38}px EB Garamond`, lines: 1, emblem: '112' });
    // A refused card here carries its reason, at the size of a sentence.
    if (card.refused) expect(card.note).toBe('22px');
    else if (card.note !== null) expect(card.note).toBe('19px');
  }
  for (const small of [false, true]) {
    for (const refused of [false, true]) expect(cards.some((card) => card.small === small && card.refused === refused)).toBe(true);
  }
  await expect(page.locator('button.place svg[data-emblem]')).toHaveCount(11);
  await expect(page.getByRole('button', { name: 'Set sail', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Set sail The coast is closed.' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Sleep one day costs 24 silver' })).toBeEnabled();
  await fits(page);
  await holdTextFloor(page, 'parts sheet, page 3');
});

test('the check for small text names an element under the floor', async ({ open }) => {
  const page = await sheet(open, 1);
  expect((await textSizes(page)).under).toEqual([]);
  await page.evaluate(() => {
    const small = document.createElement('p');
    small.id = 'too-small';
    small.textContent = 'Fifteen';
    small.style.fontSize = '15px';
    document.querySelector('.screen')!.append(small);
  });
  expect(await textSizes(page)).toEqual({ smallest: 15, where: 'p#too-small "Fifteen"', under: ['p#too-small "Fifteen": 15px'] });
});

test('the other forms: fills, seals, a refused count, and labels kept apart', async ({ open }) => {
  const page = await sheet(open, 4);
  await expect(page.locator('.side-panel svg[data-seal]')).toBeVisible();
  await expect(page.locator('.side-panel svg[data-emblem]')).toHaveCount(0);
  await expect(page.locator('.side-content svg[data-seal]')).toHaveCount(3);
  for (const form of ['square', 'star', 'lapis', 'hull', 'shallow-sea']) {
    await expect(page.locator(`svg[data-seal*="${form}"]`).first()).toBeVisible();
  }
  const black = await page.locator('.medallion > *').evaluateAll((all) =>
    all.filter((each) => getComputedStyle(each).fill === 'rgb(0, 0, 0)').map((each) => each.outerHTML));
  expect(black).toEqual([]);
  const fills = await page.locator('.bar-part.fill-hull, .bar-part.fill-sea, .bar-part.fill-secondary')
    .evaluateAll((all) => all.map((each) => getComputedStyle(each).backgroundColor));
  expect(new Set(fills).size).toBe(3);
  expect(fills).not.toContain('rgba(0, 0, 0, 0)');
  await expect(page.locator('.bar-legend li')).toHaveText(['Goods 20', 'Water 15', 'Envoys 4']);

  const barOf = (name: string) => page.locator('.bar', { has: page.getByRole('img', { name: new RegExp(`^${name}:`) }) });
  const noEnds = barOf('Standing');
  await expect(noEnds.locator('.bar-mark-label')).toHaveText('needs 60');
  await expect(noEnds.locator('.bar-start, .bar-end')).toHaveCount(0);
  await expect(barOf('Near the start').locator('.bar-start')).toBeHidden();
  await expect(barOf('Near the start').locator('.bar-end')).toBeVisible();
  await expect(barOf('Near the end').locator('.bar-end')).toBeHidden();
  await expect(barOf('Near the end').locator('.bar-start')).toBeVisible();
  for (const name of ['Near the start', 'Near the end']) {
    await expect(barOf(name).locator('.bar-mark-label')).toBeVisible();
  }

  await expect(page.getByRole('textbox', { name: 'refused hands' })).toBeDisabled();
  const count = page.locator('.large-count > *');
  await expect(count).toHaveCount(3);
  for (const part of await count.all()) {
    await expect(part).toBeDisabled();
    await expect(part).toHaveCSS('border-top-style', 'dashed');
  }
  await fits(page);
  await holdTextFloor(page, 'parts sheet, page 4');
});

test('buttons in a row with a large count are as tall as it is', async ({ open }) => {
  const page = await sheet(open, 2);
  for (const number of [2, 4]) {
    await turnTo(page, number);
    const heights = await page.locator('.count-row').evaluate((row) =>
      [...row.querySelectorAll<HTMLElement>('input, button')].map((each) => each.offsetHeight));
    expect(heights).toHaveLength(5);
    expect(new Set(heights)).toEqual(new Set([64]));
  }
});

test('only the bundled weights of type are used', async ({ open }) => {
  const page = await sheet(open, 1);
  for (const number of [1, 2, 3, 4]) {
    await turnTo(page, number);
    const others = await page.locator('#stage *').evaluateAll((all) => all.flatMap((each) => {
      const { fontWeight, fontStyle, fontFamily } = getComputedStyle(each);
      const bundled = ['400', '600'].includes(fontWeight)
        || (fontWeight === '500' && fontStyle === 'italic' && fontFamily.includes('EB Garamond'));
      return bundled ? [] : [`${each.tagName} ${each.getAttribute('class')}: ${fontWeight}`];
    }));
    expect(others, `page ${number}`).toEqual([]);
  }
});

test('a hidden part takes no room', async ({ open }) => {
  const page = await sheet(open, 1);
  for (const [number, parts] of [
    [1, ['.tile', '.medallion']],
    [2, ['.side-content > .caps-label', '.bar', '.large-count', '.notice-line', '.why-line', '.result-line', '.quotation', '.side-panel', '.side-content']],
    [3, ['button.place']],
  ] as const) {
    await turnTo(page, number);
    for (const part of parts) {
      const one = page.locator(part).first();
      await expect(one).toBeVisible();
      const room = await one.evaluate((each) => {
        each.setAttribute('hidden', '');
        return each.getClientRects().length;
      });
      expect(room, part).toBe(0);
    }
  }
});
