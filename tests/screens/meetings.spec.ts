// Things at sea on the sailing view: the marks and what is said beside them, the watch, the
// card when pirates are alongside, and the reefs on both views.

import type { Page } from '@playwright/test';
import { caughtQuote, shipPosition, windAt, type GameState } from '../../src/sim';
import { contrast } from '../../src/ui/contrast';
import { testWorld } from '../rules/helpers';
import { expect, screenshot, test } from './fixtures';
import { away, byReef, caught, HERE, pirates, put, reefAstern, squall, trader, with_ } from './meetings-states';
import { loadGame, ready, underHeading } from './sea-states';
import { holdTextFloor } from './text-floor';

const world = testWorld();

const stateOf = (page: Page): Promise<GameState> => page.evaluate(() => window.monsoonChart!.state());
const drawnOf = (page: Page) => page.evaluate(() => window.monsoonChart!.drawn()!);
const clockOf = (page: Page) => page.evaluate(() => window.monsoonChart!.clock());
const words = (page: Page) => page.locator('.sea-thing');
const speed = (page: Page, name: string) => page.locator('.rail-clock button', { hasText: name });
const picture = async (page: Page, name: string) => {
  await page.mouse.move(5, 500);
  await page.waitForTimeout(250);
  await screenshot(page, `meetings-${name}`);
};

/** The contrast of each element\u2019s words against the nearest ground painted behind them. */
async function contrasts(page: Page, selector: string): Promise<number[]> {
  const colours = await page.locator(selector).evaluateAll((all) => all.filter((each) => each.checkVisibility()).map((each) => {
    const hex = (colour: string) => `#${colour.match(/\d+/g)!.slice(0, 3).map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`;
    let on: Element = each;
    while (getComputedStyle(on).backgroundColor === 'rgba(0, 0, 0, 0)') on = on.parentElement!;
    return [hex(getComputedStyle(each).color), hex(getComputedStyle(on).backgroundColor)];
  }));
  return colours.map(([ink, ground]) => contrast(ink!, ground!));
}

async function readable(page: Page, selector: string): Promise<void> {
  const found = await contrasts(page, selector);
  expect(found.length, selector).toBeGreaterThan(0);
  for (const ratio of found) expect(ratio, selector).toBeGreaterThanOrEqual(4.5);
}

async function loaded(open: (query: string) => Promise<{ page: Page }>, state: GameState): Promise<Page> {
  const { page } = await open('debug=1&seed=1');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await loadGame(page, state);
  await ready(page);
  return page;
}

test('a sail not yet known is only a sail: no watch, and every speed can be had', async ({ open }) => {
  // Pirates giving chase, too far off to be told for what they are.
  const page = await loaded(open, with_(pirates(away(-110, 40), { chasedFrom: 0 })));
  await expect(words(page)).toHaveText(['A sail']);
  expect((await drawnOf(page)).things.map((thing) => thing.look)).toEqual(['sail']);
  await expect(page.locator('#stage')).not.toContainText(/Pirates|Traders/);
  await expect(page.locator('#watch')).toBeHidden();
  for (const name of ['1\u00d7', '2\u00d7', '4\u00d7', '8\u00d7']) await expect(speed(page, name)).toBeEnabled();
  await holdTextFloor(page, 'sail sighted');
  await readable(page, '.sea-thing');
  await picture(page, 'sail-sighted');
});

test('traders known are named, and hold no watch', async ({ open }) => {
  const page = await loaded(open, with_(trader(away(-70, 30), true)));
  await expect(words(page)).toHaveText(['Traders']);
  expect((await drawnOf(page)).things.map((thing) => thing.look)).toEqual(['trader']);
  await expect(page.locator('#watch')).toBeHidden();
  await expect(speed(page, '4\u00d7')).toBeEnabled();
  await picture(page, 'traders-known');
});

test('pirates giving chase are said with their distance and their gain', async ({ open }) => {
  const page = await loaded(open, with_(pirates(away(75, 30), { known: true, chasedFrom: 0 })));
  await expect(words(page)).toHaveText([/^Pirates, \d+ km, (gaining|falling behind|holding)$/]);
  expect((await drawnOf(page)).things.map((thing) => thing.look)).toEqual(['pirates']);
  await picture(page, 'pirates-chasing');
  // Kept up to date as they come on.
  const first = await words(page).textContent();
  await page.keyboard.press(' ');
  await expect.poll(() => words(page).textContent(), { timeout: 20_000 }).not.toBe(first);
});

test('pirates who count the hands bear away', async ({ open }) => {
  const page = await loaded(open, with_(pirates(away(85, 0), { men: 8, chasedFrom: 0 })));
  await page.keyboard.press(' ');
  await expect(page.locator('#notice')).toHaveText('They count your hands and bear away.', { timeout: 30_000 });
  await page.keyboard.press(' ');
  await picture(page, 'pirates-bear-away');
});

test('a squall in sight, and the ship inside it', async ({ open }) => {
  const page = await loaded(open, with_(squall(away(-75, -27))));
  await expect(words(page)).toHaveText(['Squall']);
  const [drawn] = (await drawnOf(page)).things;
  // Drawn at its true size: 40 km each way of its middle.
  const { sight } = await drawnOf(page);
  expect(drawn!.radius!.y).toBeCloseTo((sight!.y * 40) / world.sailing.sightKm, 3);
  await expect(page.locator('#watch')).toBeHidden();
  await picture(page, 'squall-sighted');
  await page.keyboard.press(' ');
  await expect(page.locator('#notice')).toContainText('Into a squall', { timeout: 60_000 });
  await page.keyboard.press(' ');
  await picture(page, 'squall-inside');
});

test('a reef is unmarked until seen, then named', async ({ open }) => {
  const page = await loaded(open, byReef(130));
  expect((await drawnOf(page)).reefs).toEqual([]);
  await expect(words(page)).toHaveCount(0);
  await page.keyboard.press(' ');
  await expect(page.locator('#notice')).toHaveText('A reef to the east', { timeout: 20_000 });
  await page.keyboard.press(' ');
  expect((await drawnOf(page)).reefs.map((reef) => [reef.id, reef.washed])).toEqual([['laccadive-north', false]]);
  await expect(words(page)).toHaveText(['Reef']);
  await picture(page, 'reef-sighted');
});

test('a ship that holds her heading onto a reef strikes and heaves to', async ({ open }) => {
  const page = await loaded(open, byReef(40));
  await page.keyboard.press(' ');
  await expect(page.locator('#notice')).toContainText('Hove to: struck a reef, \u22128 points of hull.', { timeout: 30_000 });
  expect((await clockOf(page)).paused).toBe(true);
  expect((await stateOf(page)).heading).toBeNull();
  await picture(page, 'reef-struck');
});

test('a reef found stays marked, washed over out of sight, on the planning chart too', async ({ open }) => {
  const page = await loaded(open, reefAstern());
  expect((await drawnOf(page)).reefs.map((reef) => [reef.id, reef.washed])).toEqual([['laccadive-north', true]]);
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await ready(page);
  expect((await drawnOf(page)).reefs.map((reef) => [reef.id, reef.washed])).toEqual([['laccadive-north', true]]);
  await picture(page, 'reef-on-chart');
});

const answers = async (page: Page) => ({
  pay: await page.locator('#pay-pirates').isVisible(),
  give: await page.locator('#give-cargo').isVisible(),
  goOn: await page.locator('#go-on').isVisible(),
});

test('caught with silver and cargo: two answers, their cost said, and nothing else acts', async ({ open }) => {
  const state = caught(1648, { rice: 6 });
  const quote = caughtQuote(world, state)!;
  const page = await loaded(open, state);
  const card = page.locator('#caught-card');
  await expect(card.getByRole('heading')).toHaveText('Pirates alongside');
  expect(await answers(page)).toEqual({ pay: true, give: true, goOn: false });
  await expect(page.locator('#pay-pirates span').first()).toHaveText(`Pay ${quote.silver.toLocaleString('en-GB')} silver`);
  await expect(page.locator('#pay-pirates .key-cap')).toHaveText('P');
  await expect(page.locator('#give-cargo .key-cap')).toHaveText('G');
  await expect(page.locator('#cargo-given')).toHaveText(`${quote.cargo['rice']} rice`);
  await expect(page.locator('#caught-days')).toHaveText('2 days will be lost, whatever you answer.');
  await holdTextFloor(page, 'pirates alongside');
  await readable(page, '#caught-card h2, #caught-card p, #caught-card button span:first-child, .sea-thing');
  await picture(page, 'caught-two');
  const before = await stateOf(page);
  for (const key of [' ', 'ArrowLeft', '3', 'Escape', 'c', 'l', 'F5']) await page.keyboard.press(key);
  await page.mouse.click(400, 600);
  expect(await stateOf(page)).toEqual(before);
  await expect(page.locator('.overlay')).toHaveCount(0);
  expect(shipPosition(world, before)).toEqual(HERE);
  await page.keyboard.press('p');
  await expect(card).toBeHidden();
  await expect(page.locator('#notice')).toContainText(/Pirates took .+2 days lost\. It is \d+ \w+ \d{4}\./);
  expect((await stateOf(page)).silver).toBeLessThan(1648 - quote.silver + 1);
  await expect(words(page)).toHaveCount(0);
  await picture(page, 'caught-after');
});

test('caught with silver and no cargo: one answer', async ({ open }) => {
  const page = await loaded(open, caught(1648));
  expect(await answers(page)).toEqual({ pay: true, give: false, goOn: false });
  await picture(page, 'caught-one');
});

test('caught with cargo and too little silver: the cargo, by its key', async ({ open }) => {
  const page = await loaded(open, caught(10, { rice: 6 }));
  expect(await answers(page)).toEqual({ pay: false, give: true, goOn: false });
  await page.keyboard.press('g');
  await expect(page.locator('#caught-card')).toBeHidden();
  expect((await stateOf(page)).cargo['rice']).toBeLessThan(6);
});

test('caught with nothing they can be given: only to go on, by Enter', async ({ open }) => {
  const page = await loaded(open, caught(10));
  expect(await answers(page)).toEqual({ pay: false, give: false, goOn: true });
  await expect(page.locator('#go-on span').first()).toHaveText('Go on');
  await picture(page, 'caught-go-on');
  await page.keyboard.press('Enter');
  await expect(page.locator('#caught-card')).toBeHidden();
  expect((await stateOf(page)).silver).toBe(0);
});

const toChart = async (page: Page) => {
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await ready(page);
};
const chartSpeed = (page: Page, name: string) => page.locator('.chart-panel .row button', { hasText: name });

const VIEWS = [['the sailing view', speed], ['the planning chart', chartSpeed]] as const;

/** Things that drop the clock to 1\u00d7 when they come, and whether the days then pass slowly. */
const DROPS = [
  ['a squall first seen', () => with_({ ...squall(away(-145, -53), underHeading(HERE.longitude, HERE.latitude, 250).step + 36), sighted: false }), false],
  ['a sail first seen', () => with_({ ...trader(away(-152, -55)), sighted: false }), false],
  // Pirates who have given up give no chase: only the telling of them is heard.
  ['a sail told as pirates', () => with_(pirates(away(-89.5, -10), { gaveUp: true })), false],
  ['a squall entered', () => with_(squall(away(-40.5, -14))), false],
  ['pirates beginning a chase', () => with_(pirates(away(100, 35), { known: true })), true],
] as const;

for (const [view, button] of VIEWS) {
  for (const [what, game, slowed] of DROPS) {
    test(`on ${view}, ${what} drops the clock to 1\u00d7 once, and the speed can be raised again`, async ({ open }) => {
      const page = await loaded(open, game());
      if (view === 'the planning chart') await toChart(page);
      await page.keyboard.press('4');
      const fast = (await clockOf(page)).speed;
      expect(fast).toBeGreaterThan(1);
      // Space on a button that has the focus would press it: the press must start the clock.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press(' ');
      // Soon: a sail sighted days later would drop the clock of itself.
      await expect.poll(async () => (await clockOf(page)).speed, { timeout: 5_000 }).toBe(1);
      await expect(button(page, '1\u00d7')).toHaveAttribute('aria-pressed', 'true');
      for (const name of ['2\u00d7', '4\u00d7', '8\u00d7']) await expect(button(page, name)).toBeEnabled();
      await expect(page.locator('#watch')).toBeVisible({ visible: slowed });
      await page.keyboard.press('4');
      await expect(button(page, `${fast}\u00d7`)).toHaveAttribute('aria-pressed', 'true');
      // It stays as chosen while the thing stays by.
      const { step } = await stateOf(page);
      await expect.poll(async () => (await stateOf(page)).step, { timeout: 30_000 }).toBeGreaterThan(step + 4);
      expect((await clockOf(page)).speed).toBe(fast);
    });
  }

  /** The steps passed in two seconds of running at 1\u00d7: a day is 24, in 3 seconds or on watch in 12. */
  const passedIn = async (page: Page) => {
    if (view === 'the planning chart') await toChart(page);
    await page.keyboard.press(' ');
    const before = (await stateOf(page)).step;
    await page.waitForTimeout(2000);
    return (await stateOf(page)).step - before;
  };

  test(`on ${view}, the days pass slowly and On watch is shown only while known pirates give chase`, async ({ open }) => {
    const page = await loaded(open, with_(pirates(away(100, 35), { known: true, chasedFrom: 0 })));
    await expect(page.locator('#watch')).toHaveText('On watch');
    await readable(page, '#watch');
    const passed = await passedIn(page);
    expect(passed).toBeGreaterThan(0);
    expect(passed).toBeLessThanOrEqual(6);
    for (const name of ['2\u00d7', '4\u00d7', '8\u00d7']) await expect(button(page, name)).toBeEnabled();
  });

  test(`on ${view}, a squall and a sail not yet known leave the days at their ordinary pace`, async ({ open }) => {
    const page = await loaded(open, with_(squall(away(75, 27)), trader(away(-120, 40))));
    await expect(page.locator('#watch')).toBeHidden();
    expect(await passedIn(page)).toBeGreaterThan(9);
  });
}

// A day of the north-east monsoon, with wind enough to tell one heading from another.
const FAIR = 420;
for (const [off, told] of [[180, 'gaining'], [0, 'falling behind']] as const) {
  test(`a chase ${off} degrees off the wind is told as ${told}`, async ({ open }) => {
    const heading = Math.round(windAt(world, 1, HERE, FAIR).toward + off) % 360;
    const radians = ((heading + 180) * Math.PI) / 180;
    const astern = away(60 * Math.sin(radians), 60 * Math.cos(radians));
    const state = put(
      underHeading(HERE.longitude, HERE.latitude, heading, FAIR),
      pirates(astern, { known: true, chasedFrom: FAIR * world.config.stepsPerDay }),
    );
    const page = await loaded(open, state);
    await expect(words(page)).toHaveText([new RegExp(`^Pirates, \\d+ km, ${told}$`)]);
  });
}

for (const [which, state] of [
  ['giving chase', () => with_(pirates(away(75, 30), { known: true, chasedFrom: 0 }))],
  ['known and lying off', () => with_(pirates(away(-60, -20), { known: true }))],
] as const) {
  test(`the steering label keeps clear of the words of pirates ${which}, wherever the pointer lies on them`, async ({ open }) => {
    const page = await loaded(open, state());
    const box = (await words(page).boundingBox())!;
    for (const across of [0.02, 0.25, 0.5, 0.75, 0.98]) {
      for (const down of [0.05, 0.5, 0.95]) {
        await page.mouse.move(box.x + across * box.width, box.y + down * box.height);
        await expect(page.locator('#steer-label')).toBeVisible();
        const [label, said] = [(await page.locator('#steer-label').boundingBox())!, (await words(page).boundingBox())!];
        const apart = label.x >= said.x + said.width || said.x >= label.x + label.width
          || label.y >= said.y + said.height || said.y >= label.y + label.height;
        expect(apart, `pointer ${across}, ${down}`).toBe(true);
      }
    }
  });
}

test('pirates alongside are drawn beside the ship, and the card is edged in the warning red', async ({ open }) => {
  const page = await loaded(open, caught(1648, { rice: 6 }));
  const { things, ship } = await drawnOf(page);
  // Half the ship\u2019s drawing and half theirs, at the least.
  expect(Math.hypot(things[0]!.at.x - ship.x, things[0]!.at.y - ship.y)).toBeGreaterThanOrEqual(52);
  const card = await page.locator('#caught-card').evaluate((each) => {
    const style = getComputedStyle(each);
    const probe = document.createElement('div');
    probe.style.color = 'var(--colour-vermilion)';
    each.append(probe);
    const red = getComputedStyle(probe).color;
    probe.remove();
    return { edge: style.borderTopColor, width: style.borderTopWidth, red };
  });
  expect(card).toEqual({ edge: card.red, width: '3px', red: card.red });
});

test('help opened with pirates alongside lies over their card, whole', async ({ open }) => {
  const page = await loaded(open, caught(1648, { rice: 6 }));
  const card = (await page.locator('#caught-card').boundingBox())!;
  await page.keyboard.press('F1');
  const help = page.locator('.help');
  await expect(help).toBeVisible();
  await expect(help.locator('#help-things')).toHaveText('Pirates give chase; a crew as large as theirs sees them off');
  const box = (await help.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  // Nothing of the caught card shows through: what lies at each point of it belongs to the help.
  const over = await page.evaluate(({ x, y, width, height }) => {
    // What is inert is passed over in looking, though it is still painted: looked at with none so.
    const still = [...document.querySelectorAll<HTMLElement>('[inert]')];
    for (const each of still) each.inert = false;
    const found = [0.05, 0.5, 0.95].flatMap((across) => [0.05, 0.5, 0.95]
      .map((down) => document.elementFromPoint(x + across * width, y + down * height)!.closest('.overlay') !== null));
    for (const each of still) each.inert = true;
    return found;
  }, card);
  expect(over).toEqual(Array(9).fill(true));
});
