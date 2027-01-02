// The audience, the favours list, and what the calendar, the market and the news say of them.

import type { Locator, Page } from '@playwright/test';
import { MAP_WIDTH } from '../../src/chart/view';
import { dayOfYear, STRIP, xOfDay } from '../../src/ui/calendar-geometry';
import { dayNumber, dispatch, favourVoyage, formatDate, fromDayNumber, toDayNumber, type GameState } from '../../src/sim';
import { eventWords } from '../../src/ui/sailing-words';
import { dateWords, namesOf } from '../../src/ui/words';
import { expect, screenshot, test } from './fixtures';
import {
  button, captain, carrying, AFTER_TURN, doneThenOffer, fits, fullest, holding, JOBS, known, load, mostNews, offering, sized, stand, world, threeAndADebt, threeAndSixDebts, tokenColor, unbroken,
} from './patron-states';
import { PATRON_SEALS } from '../../src/ui/seals';
import { holdTextFloor } from './text-floor';
import { openPlanningChart } from './to-chart';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const audience = (page: Page) => button(page, 'Audience');
const lately = (page: Page) => page.locator('#lately');

/** What the captain reads as a sentence on this screen: none of it under 22px. */
const SENTENCES = [
  '#nothing', '#lapse', '.offer-terms p', '.held-by', '.held-state', '#debt p', '#gift-card p', '.why', '#message', '#title-given',
  '#great', '#result > p', '.done-lines p', '#band-here', '#band-next li', '#band-next .how',
].join(', ');

async function sound(page: Page, state: string): Promise<void> {
  await fits(page);
  await holdTextFloor(page, state);
  const small = await page.locator(SENTENCES).evaluateAll((all) => all
    .filter((each) => each.getClientRects().length > 0 && each.textContent !== '' && Number.parseFloat(getComputedStyle(each).fontSize) < 22)
    .map((each) => `${each.id || each.className}: ${each.textContent}`));
  expect(small, `sentences under 22px on ${state}`).toEqual([]);
}

/** Where the foot ends and the business begins: the same in every state. */
async function frame(page: Page): Promise<{ foot: number; top: number }> {
  const foot = (await page.locator('.audience-foot').boundingBox())!;
  const top = await page.locator('.audience-business').evaluate((made) => [...made.children]
    .find((each) => each.getClientRects().length > 0 && each.getBoundingClientRect().height > 0)!.getBoundingClientRect().top);
  return { foot: foot.y + foot.height, top };
}

/** A button\u2019s reason lies directly under it. */
async function under(page: Page, buttonId: string): Promise<void> {
  const made = (await page.locator(`#${buttonId}`).boundingBox())!;
  const why = (await page.locator(`#why-${buttonId}`).boundingBox())!;
  expect(why.y - (made.y + made.height)).toBeGreaterThanOrEqual(0);
  expect(why.y - (made.y + made.height)).toBeLessThan(12);
  // The gift\u2019s is set to the right, the others to the left.
  const edge = buttonId === 'gift' ? Math.abs(why.x + why.width - made.x - made.width) : Math.abs(why.x - made.x);
  expect(edge).toBeLessThan(2);
}

/** How far along the strip\u2019s track the left and right edges of a mark lie, from 0 to 1. */
async function along(page: Page, selector: string): Promise<{ left: number; right: number; middle: number }> {
  const track = (await page.locator('.strip-track').boundingBox())!;
  const mark = (await page.locator(selector).boundingBox())!;
  const share = (x: number) => (x - track.x) / track.width;
  return { left: share(mark.x), right: share(mark.x + mark.width), middle: share(mark.x + mark.width / 2) };
}

/** Opens the game, loads the state, and goes to the audience unless told not to. */
async function at(open: (query: string) => Promise<{ page: Page; app: unknown }>, state: GameState, enter = true): Promise<Page> {
  const page = await sized(await open(QUERY) as Parameters<typeof sized>[0]);
  await load(page, state);
  if (enter) await audience(page).click();
  return page;
}

test('a house asking for goods behind a closed coast says so once, with when it opens', async ({ open }) => {
  const state = Object.assign(captain('hormuz'), { step: toDayNumber({ year: 1482, month: 6, day: 22 }, world.config.startDate) * world.config.stepsPerDay });
  const today = dayNumber(state, world);
  offering(state, { ...JOBS.deliver, good: 'pepper', deadline: 'thisSeason', days: { firstDay: null, lastDay: today + 145, change: 'autumn-turn' } }, 'hormuz');
  const page = await at(open, state);
  const words = /^⚠ The west coast of India is closed: it should open between \d+(\s(August|September))? and \d+\s(August|September)\.$/;
  await expect(page.locator('#coast-in-the-way')).toHaveText(words);
  expect((await page.locator('#stage').innerText()).match(/should open/g)).toHaveLength(1);
  await screenshot(page, 'audience-coast-closed');
});

test('a favor held behind a closed coast says so once on the favors list and at the audience, until it opens', async ({ open }) => {
  const on = (month: number) => toDayNumber({ year: 1482, month, day: 22 }, world.config.startDate) * world.config.stepsPerDay;
  const state = Object.assign(captain('hormuz'), { step: on(6) });
  const job = (at: number) => ({
    ...JOBS.deliver, good: 'pepper', deadline: 'thisSeason' as const,
    days: { firstDay: null, lastDay: at + 145, change: 'autumn-turn' as const },
  });
  holding(state, 'hormuz', job(dayNumber(state, world)));
  const page = await at(open, state);
  await expect(page.locator('.coast-in-the-way')).toHaveCount(1);
  await expect(page.locator('.held .coast-in-the-way')).toContainText('should open between');
  await screenshot(page, 'audience-held-coast-closed');
  await page.keyboard.press('Escape');
  await page.keyboard.press('f');
  await expect(page.locator('.favours-view .coast-in-the-way')).toHaveCount(1);
  await screenshot(page, 'favours-coast-closed');

  const winter = Object.assign(captain('hormuz'), { step: on(1) });
  holding(winter, 'hormuz', job(dayNumber(winter, world)));
  await page.keyboard.press('Escape');
  await load(page, winter);
  await page.keyboard.press('f');
  await expect(page.locator('.favours-view .held-card')).toHaveCount(1);
  await expect(page.locator('.coast-in-the-way')).toHaveCount(0);
});

test.describe('the port menu', () => {
  test('has an audience by the office where there is a ruler, and no list with nothing to list', async ({ open }) => {
    const page = await at(open, captain(), false);
    await expect(audience(page)).toHaveAccessibleName('Audience');
    await expect(button(page, /^Favors/)).toHaveCount(0);
    await page.keyboard.press('f');
    await expect(page.locator('.port-menu')).toBeVisible();
    await page.keyboard.press('a');
    await expect(page.getByRole('heading', { name: 'The Shahbandar of Calicut', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.port-menu')).toBeVisible();
  });

  test('has no audience where there is no ruler', async ({ open }) => {
    const page = await at(open, captain('mogadishu'), false);
    await expect(audience(page)).toHaveCount(0);
    await page.keyboard.press('a');
    await expect(page.locator('.port-menu')).toBeVisible();
  });
});

test.describe('the audience', () => {
  test('with nothing on offer, says when there may be', async ({ open }) => {
    const page = await at(open, offering(captain(), null));
    await expect(page.locator('#nothing')).toHaveText('Nothing is on offer. The house may have something new to ask from 1 December 1480.');
    await expect(page.locator('#offer')).toHaveCount(0);
    await fits(page);
  });

  const OFFERS = {
    deliver: {
      tiles: ['2 cotton cloth', '500 silver'], notes: ['to this house', 'for the lot'],
      spoken: 'Bring me cotton cloth from across the sea, and Calicut will remember you.',
      said: ['bought in another port', 'Done, it raises your standing here.', 'Fail, and it falls a little.'],
    },
    houseGoods: {
      tiles: ['4 pepper', '400 silver'], notes: ['the house\u2019s own goods', 'the price of the goods'],
      spoken: 'Take the pepper of my house aboard, sell where you will, and bring me back the sum.',
      said: ['bring the sum here after calling at another port', 'falls by 15'],
    },
    envoy: {
      tiles: ['Colombo', '400 silver'], notes: ['and bring the reply back here', 'with the reply'],
      spoken: 'Carry my envoy to Colombo, and bring me back the reply.',
      said: ['takes 4 units of the hold, and eats and drinks as 3 more crew', 'Done, it raises your standing here.'],
    },
    stayAway: {
      tiles: ['Colombo', 'No silver'], notes: ['no buying or selling of goods', 'nothing to hand in'],
      spoken: 'Buy nothing and sell nothing at Colombo for a time, and I will not forget it.',
      said: ['One purchase or sale of goods there breaks your word.', 'Done, it raises your standing here.', 'ends by itself'],
    },
  } as const;
  for (const [kind, { tiles, notes, spoken, said }] of Object.entries(OFFERS)) {
    test(`offers a favour of kind ${kind}, with its figures, its deadline and until when`, async ({ open }) => {
      const page = await at(open, offering(captain(), JOBS[kind as keyof typeof JOBS]));
      await expect(page.locator('#offer h3')).toHaveText('The Shahbandar of Calicut asks a favor');
      await expect(page.locator('#offer .quotation')).toHaveText(`\u201c${spoken}\u201d`);
      await expect(page.locator('.offer-tiles .tile-figure')).toHaveText([...tiles, '149 to 168 days']);
      await expect(page.locator('.offer-tiles .tile-note')).toHaveText([...notes, 'by the turn after next']);
      for (const words of said) await expect(page.locator('#offer')).toContainText(words);
      // What the tiles say is not said again under them.
      await expect(page.locator('.offer-terms')).not.toContainText(/nothing to hand in|no silver/i);
      // The dates are the strip\u2019s to give, and it alone gives them.
      await expect(page.locator('#deadline')).toHaveText('Last day: 30 March to 18 April 1481');
      await expect(page.locator('.strip-closes')).toHaveText('Offer closes 30 November');
      const offered = (await page.locator('#offer').textContent())!.replaceAll('\u00a0', ' ');
      for (const [words, times] of [['30 March', 1], ['18 April', 1], ['30 November', 1], ['turn after next', 1]] as const) {
        expect(offered.split(words).length - 1, words).toBe(times);
      }
      await expect(page.locator('#lapse')).toHaveCount(0);
      await expect(page.locator('#great')).toHaveCount(0);
      await expect(button(page, 'Accept')).toBeEnabled();
      // A window on the strip, from 30 March to 18 April on a strip from 1 November to 1 May.
      const first = toDayNumber({ year: 1481, month: 3, day: 30 }, world.config.startDate);
      const last = toDayNumber({ year: 1481, month: 4, day: 18 }, world.config.startDate);
      const window = await along(page, '.strip-window');
      expect(window.left).toBeCloseTo(first / 181, 2);
      expect(window.right).toBeCloseTo(last / 181, 2);
      expect((await along(page, '.strip-lapse')).left).toBeCloseTo(29 / 181, 2);
      // The labels at their marks.
      expect((await along(page, '.strip-today')).left).toBeCloseTo(0, 3);
      expect((await along(page, '.strip-today-label')).left).toBeCloseTo(0, 3);
      // Centered over the window, unless that would run it off the end.
      const due = await along(page, '.strip-due-label');
      expect(due.middle).toBeCloseTo(Math.min(window.middle, 1 - (due.right - due.left) / 2), 2);
      expect(due.right).toBeLessThan(1.001);
      expect((await along(page, '.strip-closes')).middle).toBeCloseTo((await along(page, '.strip-lapse')).middle, 2);
      await expect(page.locator('.strip-months span')).toHaveText(['Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr']);
      for (const [index, day] of [0, 30, 61, 92, 120, 151].entries()) {
        expect((await along(page, `.strip-months span >> nth=${index}`)).left).toBeCloseTo(day / 181, 3);
      }
      await sound(page, `offer ${kind}`);
      await button(page, 'Decline').click();
      await expect(page.locator('#result')).toHaveText('You have declined the favor asked by the Shahbandar of Calicut');
      await expect(page.locator('#nothing')).toContainText('from 1 December 1480');
      // No line may break inside the date.
      expect(await page.locator('#nothing').textContent()).toContain('1\u00a0December\u00a01480');
    });
  }

  test('gives no day to accept by when an earlier one hangs on the true days', async ({ open }) => {
    const page = await at(open, offering(captain(), { ...JOBS.deliver, acceptBy: 17 }));
    await expect(page.locator('#lapse')).toHaveText(
      'The house will withdraw this offer once it is too late to be done. Do not wait long.');
    await expect(page.locator('#offer')).not.toContainText('18 November');
    await expect(page.locator('#deadline')).toContainText('Last day: ');
    // No point on the strip for a day the game does not name.
    for (const gone of ['.strip-lapse', '.strip-closes']) await expect(page.locator(gone)).toHaveCount(0);
    await sound(page, 'offer with no closing day');
  });

  test('gives dates once the turn they hang on has come', async ({ open }) => {
    const { state, job } = known();
    const page = await at(open, offering(holding(state, 'aden', job), job));
    const last = dateWords(world, state.favours[0]!.lastDay);
    await expect(page.locator('.offer-tiles .tile-figure').last()).toHaveText('39 days');
    await expect(page.locator('.offer-tiles .tile-note').last()).toHaveText('within 40 days of the turn');
    await expect(page.locator('#deadline')).toHaveText(`Last day: ${last}`);
    const due = fromDayNumber(state.favours[0]!.lastDay, world.config.startDate);
    // One point, at the day: 39 days on, on a strip that ends with its month.
    const today = toDayNumber({ year: due.year, month: due.month, day: due.day }, world.config.startDate) - 39;
    const next = due.month === 12 ? { year: due.year + 1, month: 1 } : { year: due.year, month: due.month + 1 };
    const end = toDayNumber({ ...next, day: 1 }, world.config.startDate);
    const mark = await along(page, '.strip-window');
    expect(mark.right - mark.left).toBeLessThan(0.01);
    expect(mark.middle).toBeCloseTo(39 / (end - today), 3);
    // Centered on the day, unless that would run it off the end.
    const label = await along(page, '.strip-due-label');
    expect(label.middle).toBeCloseTo(Math.min(mark.middle, 1 - (label.right - label.left) / 2), 2);
    expect(label.right).toBeLessThan(1.001);
    await sound(page, 'offer with a known day');
  });

  test('marks a great favour', async ({ open }) => {
    const page = await at(open, offering(stand(captain(), 'calicut', 62), { ...JOBS.deliver, great: true }));
    await expect(page.locator('#great')).toContainText('A great favor. It counts for more');
    await sound(page, 'great favour');
  });

  test('will not let goods be taken that there is no room for', async ({ open }) => {
    const page = await at(open, offering(captain(), { ...JOBS.houseGoods, units: 30, sum: 3000 }));
    await expect(button(page, 'Accept')).toBeDisabled();
    await expect(page.locator('#why-accept')).toContainText('There is not room in the hold for the goods');
    await under(page, 'accept');
    await expect(page.locator('#silver')).toHaveText('5,000 silver in hand');
    await sound(page, 'no room for the goods');
  });

  test('will not let a fourth favour be taken', async ({ open }) => {
    const state = offering(captain(), JOBS.deliver);
    for (const patron of ['aden', 'kilwa', 'malindi']) holding(state, patron, JOBS.stayAway);
    const page = await at(open, state);
    await expect(button(page, 'Accept')).toBeDisabled();
    await expect(page.locator('#why-accept')).toHaveText('You already hold 3 favors, as many as you may: finish one first.');
  });

  const held = (state: GameState) => offering(state, null);
  const HELD: [string, () => GameState, string | null, string | null, string | null][] = [
    ['goods ready', () => carrying(holding(held(captain()), 'calicut', JOBS.deliver), 'cotton-cloth', 2, 'colombo'),
      '2 of the 2 are aboard.', 'Hand over', null],
    ['goods bought here', () => carrying(holding(held(captain()), 'calicut', JOBS.deliver), 'cotton-cloth', 2, 'calicut'),
      'None is aboard yet. 2 more aboard do not count: bought here.', 'Hand over', 'must come from another port'],
    ['a sum ready', () => holding(held(captain()), 'calicut', JOBS.houseGoods, { calledElsewhere: true }),
      'so the house will take the sum', 'Pay the sum', null],
    ['a sum before calling elsewhere', () => holding(held(captain()), 'calicut', JOBS.houseGoods),
      null, 'Pay the sum', 'expects its goods sold abroad'],
    ['a reply aboard', () => holding(held(captain()), 'calicut', JOBS.envoy, { party: 'ashore' }),
      'gone ashore at Colombo, and the reply is aboard', 'Deliver the reply', null],
    ['an envoy aboard', () => holding(held(captain()), 'calicut', JOBS.envoy),
      'It must first go ashore at Colombo.', 'Deliver the reply', 'There is no reply yet'],
    ['staying away', () => holding(held(captain()), 'calicut', JOBS.stayAway),
      'Kept so far. It ends by itself: there is nothing to hand in.', null, null],
  ];
  for (const [name, state, words, label, refusal] of HELD) {
    test(`shows a favour held: ${name}`, async ({ open }) => {
      const page = await at(open, state());
      const card = page.locator('.held');
      if (words === null) await expect(card.locator('.held-state')).toHaveCount(0);
      else await expect(card.locator('.held-state')).toContainText(words);
      await expect(card.locator('h3 .caps-label')).toHaveText('A favor held');
      await expect(card.locator('h3 .caps-label')).toHaveCSS('font-family', /Inter/);
      // What can be acted on comes first, and that nothing more is asked is said below it.
      await expect(page.locator('.audience > :first-child')).toHaveClass(/held/);
      await expect(page.locator('.audience > :nth-child(2)')).toHaveAttribute('id', 'nothing');
      await expect(page.locator('#nothing')).toHaveCSS('font-size', '22px');
      await expect(page.locator('#nothing')).not.toHaveClass(/aud-card/);
      await expect(card.locator('.held-by')).toContainText('By the turn after next. The last day is expected between 30 March and 18 April 1481: 149 to 168 days left.');
      await expect(page.locator('#nothing')).toContainText('while you hold a favor');
      if (label === null) await expect(card.getByRole('button')).toHaveCount(0);
      else if (refusal === null) await expect(button(page, label)).toBeEnabled();
      else {
        await expect(button(page, label)).toBeDisabled();
        await expect(card.locator('.why')).toContainText(refusal);
      }
      await sound(page, `held: ${name}`);
    });
  }

  test('marks a great favour held', async ({ open }) => {
    const page = await at(open, holding(held(captain()), 'calicut', { ...JOBS.deliver, great: true }));
    await expect(page.locator('.held h3 .caps-label')).toHaveText('\u2605 A great favor held');
  });

  test('says of a stay-away whose day is known the day once, in the line above the state', async ({ open }) => {
    const state = Object.assign(captain(), { step: AFTER_TURN * world.config.stepsPerDay });
    const days = { firstDay: null, lastDay: AFTER_TURN + 30, change: 'autumn-turn' };
    const page = await at(open, held(holding(state, 'calicut', { ...JOBS.stayAway, deadline: 'firstArrivals', days })));
    await expect(page.locator('.held-by')).toContainText(dateWords(world, days.lastDay).replaceAll(' ', '\u00a0'));
    await expect(page.locator('.held-state')).toHaveText('Kept so far. It ends by itself: there is nothing to hand in.');
  });

  test('says of a stay-away whose day is not yet known the span once, in the line above the state', async ({ open }) => {
    const page = await at(open, held(holding(captain(), 'calicut', JOBS.stayAway)));
    await expect(page.locator('.held-by')).toContainText('The last day is expected between 30 March and 18 April 1481');
    await expect(page.locator('.held-state')).not.toContainText(/March|April/);
  });

  test('gives a title, and says so', async ({ open }) => {
    const page = await at(open, offering(stand(captain(), 'calicut', 62), null));
    const title = world.patrons.patrons.find((patron) => patron.id === 'calicut')!.title.name;
    await expect(page.locator('#title-given')).toHaveText(`The Shahbandar of Calicut gives you a title: ${title}.`);
    await expect(page.locator('#band-here')).toContainText(`the title ${title}`);
    // Said once: coming again, the title is simply held.
    await page.keyboard.press('Escape');
    await expect(lately(page)).toContainText(`has given you a title: ${title}`);
    await audience(page).click();
    await expect(page.locator('#title-given')).toBeHidden();
    await expect(page.locator('#band-here')).toContainText(`the title ${title}`);
  });

  for (const [silver, can] of [[5000, true], [100, false]] as const) {
    test(`in debt shows the debt and the way to pay it, and nothing else, with ${silver} silver`, async ({ open }) => {
      const state = captain('calicut', silver);
      state.patrons['calicut']!.debt = 920;
      const page = await at(open, state);
      await expect(page.locator('#debt')).toContainText('You owe the Shahbandar of Calicut for goods of the house');
      for (const gone of ['#offer', '#nothing', '#gift-card', '.held']) await expect(page.locator(gone)).toHaveCount(0);
      await expect(button(page, 'Property and title')).toBeHidden();
      const pay = button(page, 'Pay 920 silver');
      if (!can) {
        await expect(pay).toBeDisabled();
        await expect(page.locator('#why-pay-debt')).toHaveText('There is not enough silver to pay the 920 you owe.');
        return;
      }
      await fits(page);
      await pay.click();
      await expect(page.locator('#result')).toHaveText('Your debt to the Shahbandar of Calicut is paid: −920 silver');
      await expect(page.locator('#debt')).toHaveCount(0);
      expect((await stateOf(page)).silver).toBe(4080);
    });
  }

  test('takes a gift, and says why when it will take no more', async ({ open }) => {
    const page = await at(open, offering(captain(), null));
    const gift = button(page, 'Give a gift of 500 silver');
    await gift.click();
    await expect(page.locator('#result')).toHaveText(
      'Your gift is taken: your standing with the Shahbandar of Calicut has risen by 2.');
    await expect(gift).toBeFocused();
    await gift.click();
    await expect(gift).toBeDisabled();
    await expect(page.locator('#why-gift')).toHaveText('No more gifts to the Shahbandar of Calicut can be given this year.');
  });

  for (const [name, state, words] of [
    ['the standing is past gifts', () => offering(stand(captain(), 'calicut', 59), null), 'no further'],
    ['there is not the silver', () => offering(captain('calicut', 100), null), 'not enough silver for a gift'],
  ] as const) {
    test(`refuses a gift when ${name}`, async ({ open }) => {
      const page = await at(open, state());
      await expect(button(page, 'Give a gift of 500 silver')).toBeDisabled();
      await expect(page.locator('#why-gift')).toContainText(words);
      await under(page, 'gift');
    });
  }

  const names = world.patrons.bands.map((each) => each.name);
  /** How far along the bar of the present level its mark is, from 0 to 1. */
  const markAt = async (page: Page) => {
    const track = (await page.locator('.band.now .bar-strip').boundingBox())!;
    const mark = (await page.locator('.band.now .bar-mark').boundingBox())!;
    return (mark.x - track.x) / (track.width - mark.width);
  };
  const title = world.patrons.patrons.find((patron) => patron.id === 'calicut')!.title.name;
  for (const [value, band, here, next, gets, how] of [
    [0, 'Stranger', null, 'At Known you get', ['Envoy errands to carry'], null],
    [25, 'Known', null, 'At Trusted you get', ['House goods on trust', 'Better prices here', 'The right to buy a house'], null],
    [45, 'Trusted', ['better prices'], 'At Favored you get',
      ['A title', 'Repairs and ships for less', 'Great favors may be asked', 'The right to buy a compound'],
      null],
    [65, 'Favored', ['better prices', 'repairs and ships for less', `the title ${title}`], 'Next, Of the house',
      ['You may buy land, once you have done a great favor here'], null],
    [90, 'Of the house', ['better prices', 'repairs and ships for less', `the title ${title}`], 'The highest standing',
      [], 'Stay away more than a year and it will begin to slip.'],
  ] as const) {
    test(`shows the standing of ${band}, and how far through it`, async ({ open }) => {
      const page = await at(open, offering(stand(captain(), 'calicut', value), null));
      await expect(page.locator('.band.now .band-name')).toHaveText(band);
      await expect(page.locator('#standing')).not.toContainText('you are here');
      await expect(page.locator('#standing > .caps-label')).toHaveCount(0);
      await expect(page.locator('.band.now .bar-mark-label')).toHaveCount(0);
      // The highest level first.
      await expect(page.locator('.band-name')).toHaveText([...names].reverse());
      await expect(page.locator('.levels')).toHaveAttribute('aria-label', `Your standing: ${band}`);
      await expect(page.locator('.band.now .bar')).toHaveAttribute('data-at', String(value));
      const from = world.patrons.bands.find((each) => each.name === band)!.from;
      expect(await markAt(page)).toBeCloseTo((value - from) / 20, 1);
      if (here === null) await expect(page.locator('#band-here')).toHaveCount(0);
      // Each privilege on its own line.
      else await expect(page.locator('.band.now #band-here > span')).toHaveText([...here]);
      // Set as sentences are, not as a label.
      for (const line of await page.locator('#band-here > span').all()) {
        await expect(line).toHaveCSS('font-size', '22px');
        await expect(line).toHaveCSS('font-weight', '400');
      }
      await expect(page.locator('#band-next .caps-label')).toHaveText(next);
      await expect(page.locator('#band-next li')).toHaveText([...gets]);
      if (how === null) await expect(page.locator('#band-next .how')).toHaveCount(0);
      else {
        await expect(page.locator('#band-next .how')).toBeVisible();
        await expect(page.locator('#band-next .how')).toHaveText(how);
        await expect(page.locator('#band-next .how')).toHaveCSS('font-style', 'italic');
      }
      await sound(page, `standing ${band}`);
    });
  }

  test('puts the captain\u2019s mark where the standing is, within its band', async ({ open }) => {
    const page = await at(open, offering(stand(captain(), 'calicut', 22), null), false);
    const placed = async () => {
      await audience(page).click();
      return markAt(page);
    };
    expect(await placed()).toBeCloseTo(0.1, 2);
    await page.keyboard.press('Escape');
    await load(page, offering(stand(captain(), 'calicut', 38), null));
    expect(await placed()).toBeCloseTo(0.9, 2);
  });

  test('has a seal of its own for each of the nine patrons, on a wider panel', async ({ open }) => {
    test.setTimeout(120_000);
    const page = await sized(await open(QUERY));
    const drawings = new Set<string>();
    for (const patron of world.patrons.patrons) {
      await load(page, offering(captain(patron.port), null, patron.id));
      await audience(page).click();
      const seal = page.locator('.side-panel svg[data-seal]');
      await expect(seal).toBeVisible();
      drawings.add(await seal.innerHTML());
      await expect(page.locator('.side-panel h2')).toHaveText(patron.shownAs.replace(/^t/, 'T'));
      expect((await page.locator('.side-panel').boundingBox())!.width).toBeCloseTo(620, 0);
      await sound(page, `audience of ${patron.id}`);
      await page.keyboard.press('Escape');
    }
    expect(drawings.size).toBe(9);
  });

  test('tells a favour done in tiles, with the sum and the standing', async ({ open }) => {
    const page = await at(open, carrying(holding(offering(captain(), null), 'calicut', JOBS.deliver), 'cotton-cloth', 2, 'colombo'));
    await button(page, 'Hand over').click();
    const card = page.locator('#result .done');
    // The heading says it: no label over it says it again.
    await expect(card.locator(':scope > .caps-label')).toHaveCount(0);
    await expect(card.locator('h3')).toHaveText('The favor for the Shahbandar of Calicut is done');
    await expect(card.locator('.tile-figure')).toHaveText(['+500 silver', '+6']);
    await expect(card.locator('.tile-note').last()).toHaveText('still Known; Trusted is the next step');
    await sound(page, 'favour done');
  });

  test('sets a favour done and a new offer closer, so that both fit', async ({ open }) => {
    const page = await at(open, doneThenOffer());
    await button(page, 'Hand over').click();
    for (const shown of ['#result .done', '#title-given', '#great', '#offer', '#gift-card']) {
      await expect(page.locator(shown)).toBeVisible();
    }
    await sound(page, 'favour done and a new offer');
    expect((await frame(page)).foot).toBeCloseTo(1050, 0);
  });

  test('keeps every other line of a favour done, and the foot where it was', async ({ open }) => {
    const state = mostNews();
    const tried = structuredClone(state);
    dispatch(tried, { type: 'askAudience' }, world);
    const result = dispatch(tried, { type: 'completeFavour', favour: tried.favours[0]!.id }, world);
    const others = (result.ok ? result.events : [])
      .filter((event) => event.type !== 'favourDone')
      .map((event) => eventWords(event, 1, namesOf(world)).text);
    // Two houses gain a level and two lose one.
    expect(others).toHaveLength(4);
    expect(others.filter((line) => line.includes('has fallen below'))).toHaveLength(2);
    const page = await at(open, state);
    const before = await frame(page);
    await button(page, 'Hand over').click();
    await expect(page.locator('.done-lines p')).toHaveText(others);
    // The silver and the new level, once each.
    const card = (await page.locator('#result .done').textContent())!;
    expect(card.split('500 silver').length - 1).toBe(1);
    expect(card.split('the Sheikh of Malindi has risen to Favored').length - 1).toBe(1);
    expect(card).not.toContain('now Favored');
    for (const shown of ['#title-given', '#great', '#offer', '#why-gift']) await expect(page.locator(shown)).toBeVisible();
    await sound(page, 'the most news');
    const after = await frame(page);
    expect(after.foot).toBeCloseTo(before.foot, 0);
    expect(after.top).toBeCloseTo(before.top, 0);
  });

  test('begins the business at one height and ends the foot at another, whatever is in it', async ({ open }) => {
    const page = await at(open, fullest());
    const full = await frame(page);
    for (const state of [offering(captain(), null), offering(captain(), JOBS.deliver)]) {
      await page.keyboard.press('Escape');
      await load(page, state);
      await audience(page).click();
      const made = await frame(page);
      expect(made.top).toBeCloseTo(full.top, 0);
      expect(made.foot).toBeCloseTo(full.foot, 0);
    }
  });

  test('fits a debt paid and a title given with a new offer, and a gift after that', async ({ open }) => {
    const state = stand(captain(), 'calicut', 65);
    state.patrons['calicut']!.debt = 920;
    const page = await at(open, state);
    await button(page, 'Pay 920 silver').click();
    await expect(page.locator('#result')).toBeVisible();
    await sound(page, 'debt paid, title and offer');
  });

  test('says in its own line why the game refused a command', async ({ open }) => {
    const page = await at(open, offering(captain(), { ...JOBS.houseGoods, units: 30, sum: 3000 }));
    const accept = button(page, 'Accept');
    const reason = (await page.locator('#why-accept').textContent())!;
    // No button the game refuses can be pressed: this one is made pressable, to see the line.
    await accept.evaluate((made: HTMLButtonElement) => (made.disabled = false));
    await accept.click();
    await expect(page.locator('#message')).toHaveText(`\u26a0 ${reason}`);
    await expect(page.locator('#message')).toHaveAttribute('role', 'status');
    await sound(page, 'refused command');
  });

  test('takes no key struck twice for a yes', async ({ open }) => {
    const page = await at(open, offering(captain(), JOBS.deliver), false);
    const before = await stateOf(page);
    await page.keyboard.press('a');
    await expect(button(page, 'Back to port')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.port-menu')).toBeVisible();
    expect(await stateOf(page)).toEqual(before);
  });

  /** The focus is on a button of the screen, and on this one. */
  const focusOn = async (page: Page, name: string) => {
    await expect(button(page, name)).toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  };

  for (const [name, state, press] of [
    ['accepting', () => offering(captain(), JOBS.deliver), 'Accept'],
    ['declining', () => offering(captain(), JOBS.deliver), 'Decline'],
    ['handing over', () => carrying(holding(offering(captain(), null), 'calicut', JOBS.deliver), 'cotton-cloth', 2, 'colombo'), 'Hand over'],
    ['paying a debt', () => {
      const owing = captain();
      owing.patrons['calicut']!.debt = 920;
      return owing;
    }, 'Pay 920 silver'],
  ] as const) {
    test(`keeps the focus on the screen after ${name}`, async ({ open }) => {
      const page = await at(open, state());
      await button(page, press).focus();
      await page.keyboard.press('Enter');
      // Accepting is told by the held card alone.
      await expect(page.locator(press === 'Accept' ? '.held' : '#result')).toBeVisible();
      await focusOn(page, 'Back to port');
    });
  }

  test('at its fullest fits the stage, before and after a command', async ({ open }) => {
    const page = await at(open, fullest());
    for (const shown of ['#title-given', '#great', '#offer', '#why-accept', '#why-gift', '#gift-card']) {
      await expect(page.locator(shown)).toBeVisible();
    }
    await fits(page);
    await button(page, 'Decline').click();
    await expect(page.locator('#result')).toBeVisible();
    await fits(page);
  });

  test('has help of its own', async ({ open }) => {
    const page = await at(open, offering(captain(), null));
    for (const openIt of [() => page.keyboard.press('F1'), () => button(page, 'Help').click()]) {
      await openIt();
      const help = page.getByRole('dialog', { name: 'Patrons and favors' });
      await expect(help).toContainText('You may hold 3 favors at once');
      await expect(help).toContainText('If the house’s goods are not paid for by the last day, the sum becomes a debt.');
      await fits(page);
      await page.keyboard.press('Escape');
      await expect(help).toHaveCount(0);
      await expect(page.locator('#standing')).toBeVisible();
    }
  });
});

// --- One whole favour of each kind, with the mouse and with the keys ---

type Press = (control: Locator) => Promise<void>;

const HOW: Record<'mouse' | 'keys', (page: Page) => Press> = {
  mouse: () => (control) => control.click(),
  keys: (page) => async (control) => {
    await control.focus();
    await page.keyboard.press('Enter');
  },
};

/** Sails from the port to another. A place is chosen on the chart with the mouse, as there is no other way. */
async function sail(page: Page, how: 'mouse' | 'keys', id: string): Promise<void> {
  const press = HOW[how](page);
  const port = world.ports.find((entry) => entry.id === id)!;
  await press(button(page, 'Set sail'));
  await press(page.getByRole('button', { name: 'Chart', exact: true }));
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
  const point = await page.evaluate((position) => window.monsoonChart!.project(position), port);
  const box = (await page.locator('.chart-map').boundingBox())!;
  await page.mouse.click(box.x + (point.x * box.width) / MAP_WIDTH, box.y + (point.y * box.width) / MAP_WIDTH);
  await expect(page.locator('#proposal-destination')).toBeVisible();
  if (how === 'mouse') {
    await button(page, '8×').click();
    await button(page, 'Sail this course').click();
  } else {
    await page.keyboard.press('4');
    await page.keyboard.press('Enter');
  }
  await expect(page.getByRole('heading', { name: port.name })).toBeVisible({ timeout: 60_000 });
}

async function enter(page: Page, how: 'mouse' | 'keys'): Promise<void> {
  if (how === 'mouse') await audience(page).click();
  else await page.keyboard.press('a');
  await expect(page.locator('#standing')).toBeVisible();
}

async function leave(page: Page, how: 'mouse' | 'keys'): Promise<void> {
  if (how === 'mouse') await button(page, 'Back to port').click();
  else await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
}

for (const how of ['mouse', 'keys'] as const) {
  test.describe(`a whole favour, by ${how}`, () => {
    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'two voyages: once is enough');
      test.setTimeout(120_000);
    });

    async function begin(open: Parameters<typeof at>[0], kind: keyof typeof JOBS): Promise<Page> {
      const page = await at(open, offering(captain(), JOBS[kind]), false);
      await enter(page, how);
      await HOW[how](page)(button(page, 'Accept'));
      await expect(page.locator('.held')).toBeVisible();
      if (kind === 'houseGoods') await expect(page.locator('#result > p')).toHaveText(['The goods are aboard.']);
      else await expect(page.locator('#result')).toBeHidden();
      await leave(page, how);
      return page;
    }

    test('goods bought abroad and handed over', async ({ open }) => {
      const page = await begin(open, 'deliver');
      const press = HOW[how](page);
      await sail(page, how, 'goa');
      await press(button(page, 'Market'));
      // By keys a row is reached with the arrows.
      if (how === 'mouse') await page.locator('#good-cotton-cloth').click();
      else {
        const down = world.goods.findIndex((good) => good.id === 'cotton-cloth');
        for (let step = 0; step < down; step += 1) await page.keyboard.press('ArrowDown');
      }
      await page.locator('#counter input').fill('2');
      await press(page.locator('#buy'));
      await leave(page, how);
      await sail(page, how, 'calicut');
      await enter(page, how);
      const before = (await stateOf(page)).silver;
      await press(button(page, 'Hand over'));
      await expect(page.locator('#result')).toContainText('The favor for the Shahbandar of Calicut is done');
      await expect(page.locator('#result .done .tile-figure').last()).toHaveText('+6');
      expect((await stateOf(page)).silver).toBe(before + 500);
      await leave(page, how);
      await expect(lately(page)).toContainText('The favor for the Shahbandar of Calicut is done');
    });

    test('the house’s goods sold abroad and paid for', async ({ open }) => {
      const page = await begin(open, 'houseGoods');
      const press = HOW[how](page);
      expect((await stateOf(page)).cargo['pepper']).toBe(4);
      await sail(page, how, 'colombo');
      await press(button(page, 'Market'));
      // Pepper is the one good aboard, so it is chosen on entry.
      await press(page.locator('#all-aboard'));
      await press(page.locator('#sell'));
      await leave(page, how);
      await sail(page, how, 'calicut');
      await enter(page, how);
      await press(button(page, 'Pay the sum'));
      await expect(page.locator('#result')).toContainText('−400 silver');
      await expect(page.locator('#result .done .tile-figure').last()).toHaveText('+8');
      expect((await stateOf(page)).favours).toEqual([]);
    });

    test('an envoy taken and the reply brought back', async ({ open }) => {
      const page = await begin(open, 'envoy');
      await sail(page, how, 'colombo');
      await expect(lately(page)).toContainText('The envoy of the Shahbandar of Calicut has gone ashore at Colombo: the reply is aboard');
      await sail(page, how, 'calicut');
      await enter(page, how);
      await HOW[how](page)(button(page, 'Deliver the reply'));
      await expect(page.locator('#result')).toContainText('The reply is delivered to the Shahbandar of Calicut');
      expect((await stateOf(page)).favours).toEqual([]);
    });
  });

  test(`stays away to the last day and is told so, by ${how}`, async ({ open }) => {
    const page = await at(open, offering(captain(), { ...JOBS.stayAway, deadline: 'thisSeason' }), false);
    const press = HOW[how](page);
    await enter(page, how);
    await press(button(page, 'Accept'));
    await leave(page, how);
    const last = (await stateOf(page)).favours[0]!.lastDay;
    for (let day = 0; day <= last; day += 1) await press(button(page, 'Sleep one day'));
    await expect(lately(page)).toContainText('You have stayed away from Colombo as the Shahbandar of Calicut asked: the favor is done');
    expect((await stateOf(page)).favours).toEqual([]);
  });
}

// --- The list, the calendar and the news ---

const three = () => {
  const state = captain();
  holding(state, 'aden', { ...JOBS.envoy, port: 'cambay' });
  holding(state, 'calicut', { ...JOBS.deliver, deadline: 'thisSeason' });
  holding(state, 'cochin', { ...JOBS.stayAway, deadline: 'beforeClose' });
  return state;
};

test.describe('the favours list', () => {
  test('lists soonest first, with the way still to go, from the port and from the chart', async ({ open }) => {
    const page = await at(open, three(), false);
    await page.keyboard.press('f');
    const cards = page.locator('.favours-view .card');
    await expect(cards.locator('h3')).toHaveText(['The Shahbandar of Calicut', 'The Emir of Aden', 'The Raja of Cochin']);
    await expect(button(page, 'Back to port')).toBeFocused();
    // The dates alone: the days left are the tile’s to say.
    await expect(cards.nth(0).locator('.by')).toHaveText('Last day: 5 to 6 November 1480.');
    await unbroken(page, '.held-name, .held-words');
    await expect(cards.nth(0).locator('.voyage')).toHaveText('None is aboard yet. They must be bought in another port.');
    await expect(cards.nth(0).locator('.where')).toHaveCount(0);
    // A stay-away has the last day alone under its figures.
    await expect(cards.nth(2).locator('.held-words p')).toHaveCount(1);
    await expect(cards.nth(2).locator('.by')).toContainText('Last day:');
    await expect(page.locator('.favours-view .task')).toHaveCount(0);
    // Each card carries the seal of its own house.
    for (const [i, house] of ['calicut', 'aden', 'cochin'].entries()) {
      await expect(cards.nth(i).locator('svg[data-seal]'))
        .toHaveAttribute('data-seal', Object.values(PATRON_SEALS[house]!).join(' '));
    }
    await expect(cards.nth(1).locator('.voyage')).toContainText(
      /About \d+ days from here by the usual winds, by way of Cambay\. If the winds are as usual, some \d+ days to spare\./);
    await expect(cards.nth(1).locator('.where')).toHaveText('To be finished at Aden.');
    // Each card has its house’s seal, and three figures.
    for (const i of [0, 1, 2]) {
      await expect(cards.nth(i).locator('svg[data-seal]')).toHaveCount(1);
      await expect(cards.nth(i).locator('.tile')).toHaveCount(3);
    }
    await expect(cards.nth(0).locator('.tile-figure').first()).toHaveText('2 cotton cloth');
    await expect(cards.nth(0).locator('.tile-figure').last()).toHaveText('4 to 5 days');
    await expect(cards.nth(2).locator('.caps-label').filter({ hasText: 'Stay away from' })).toHaveCount(1);
    await fits(page);
    await button(page, 'Back to port').click();
    await button(page, 'Favors').click();
    await page.keyboard.press('Escape');
    await openPlanningChart(page);
    const map = page.locator('.chart-map');
    await expect(map).toBeVisible();
    // Opened by the keys, so that the focus has a button to come back to.
    await button(page, 'Favors').focus();
    await page.keyboard.press('Enter');
    await expect(cards).toHaveCount(3);
    await fits(page);
    await page.keyboard.press('F1');
    await expect(page.getByRole('dialog', { name: 'Patrons and favors' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cards).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(page.locator('.favours-view')).toHaveCount(0);
    await expect(button(page, 'Favors')).toBeFocused();
  });

  test('over the chart leaves a course being planned as it was', async ({ open }) => {
    const page = await at(open, captain(), false);
    await openPlanningChart(page);
    await page.waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
    const colombo = world.ports.find((port) => port.id === 'colombo')!;
    const point = await page.evaluate((position) => window.monsoonChart!.project(position), colombo);
    const box = (await page.locator('.chart-map').boundingBox())!;
    await page.mouse.click(box.x + (point.x * box.width) / MAP_WIDTH, box.y + (point.y * box.width) / MAP_WIDTH);
    await button(page, 'Favors').click();
    await expect(page.locator('#no-favours')).toContainText('You hold no favor.');
    await button(page, 'Back to the chart').click();
    await expect(page.locator('#proposal-destination')).toHaveText('To Colombo');
  });

  test('lists debts, with the house and the sum, and warns of what cannot be done', async ({ open }) => {
    const state = holding(captain('kilwa'), 'aden', { ...JOBS.deliver, deadline: 'thisSeason' });
    state.patrons['calicut']!.debt = 920;
    const page = await at(open, state, false);
    await button(page, 'Favors').click();
    await expect(page.locator('#debts')).toContainText('⚠ You owe the Shahbandar of Calicut 920 silver. It can be paid only in Calicut.');
    await expect(page.locator('.voyage')).toContainText('it can no longer be done in time');
    await fits(page);
  });

  test('warns where the ship may or may not be there in time', async ({ open }) => {
    // From Colombo the way is within the span of the turn after next, on a day late enough.
    const state = holding(captain('colombo'), 'calicut', JOBS.deliver);
    const favour = state.favours[0]!;
    const on = (day: number) => Object.assign(state, { step: day * world.config.stepsPerDay });
    let day = favour.lastDay - 40;
    while (day < favour.lastDay && favourVoyage(world, on(day), favour)!.fit !== 'maybe') day += 1;
    expect(favourVoyage(world, on(day), favour)!.fit).toBe('maybe');
    const page = await at(open, state, false);
    await button(page, 'Favors').click();
    await expect(page.locator('.voyage')).toContainText('it may not be done in time.');
  });

  test('holds three favors and a debt on the stage, from the port and from the chart', async ({ open }) => {
    const state = threeAndADebt();
    const page = await at(open, state, false);
    const heading = page.locator('.favours-view h2');
    const top = async () => (await heading.boundingBox())!.y;
    await page.keyboard.press('f');
    await expect(page.locator('.favours-view .held-card')).toHaveCount(3);
    await expect(page.locator('#debts')).toContainText('920 silver');
    await expect(page.locator('#listed-1 h3, #listed-2 h3, #listed-3 h3').filter({ hasText: '(a great favor)' }))
      .toHaveText(['The Emir of Aden (a great favor)', 'The Shahbandar of Calicut (a great favor)']);
    await expect(page.locator('.voyage.warning')).toHaveCSS('color', await tokenColor(page, 'warning'));
    await expect(page.locator('#debts .loss')).toHaveCSS('color', await tokenColor(page, 'loss'));
    await unbroken(page, '.held-name, .held-words, .debt-line');
    await fits(page);
    const list = page.locator('.favours-list');
    expect(await list.evaluate((each) => each.scrollHeight - each.clientHeight)).toBeLessThanOrEqual(0);
    const inPort = await top();
    await button(page, 'Back to port').click();
    await openPlanningChart(page);
    await button(page, 'Favors').click();
    await fits(page);
    expect(await top()).toBeCloseTo(inPort, 0);
  });

  test('with a debt to every house that can be owed, scrolls the list and keeps the way back', async ({ open }) => {
    const page = await at(open, threeAndSixDebts(), false);
    const lines = page.locator('.debt-line');
    const list = page.locator('.favours-list');
    const reach = async (back: string) => {
      await expect(lines).toHaveCount(world.patrons.patrons.length - 3);
      await fits(page);
      expect(await list.evaluate((each) => each.scrollHeight - each.clientHeight)).toBeGreaterThan(0);
      await expect(button(page, back)).toBeFocused();
      await expect(button(page, back)).toBeInViewport();
      await expect(lines.last()).not.toBeInViewport();
      // By the keys: back to the list, to its foot, and on to the way out.
      await page.keyboard.press('Shift+Tab');
      await expect(list).toBeFocused();
      await page.keyboard.press('End');
      await expect(lines.last()).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Home');
      await expect(page.locator('.held-card').first()).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Tab');
      await expect(button(page, back)).toBeFocused();
    };
    await button(page, 'Favors').click();
    await expect(button(page, 'Help')).toBeInViewport();
    await reach('Back to port');
    await page.keyboard.press('Tab');
    await expect(button(page, 'Help')).toBeFocused();
    await page.keyboard.press('Escape');
    await openPlanningChart(page);
    await button(page, 'Favors').click();
    await reach('Back to the chart');
  });

  test('is in the menu for a debt alone', async ({ open }) => {
    const state = captain();
    state.patrons['aden']!.debt = 100;
    const page = await at(open, state, false);
    await button(page, 'Favors').click();
    await expect(page.locator('#no-favours')).toBeVisible();
    await expect(page.locator('#debts')).toContainText('100 silver');
  });
});

test('the calendar draws the span of each favour’s last day, and no true day', async ({ open }) => {
  const page = await at(open, three(), false);
  await button(page, 'Wind calendar').click();
  await expect(page.locator('.calendar .due-span')).not.toHaveCount(0);
  await expect(page.locator('#due-list')).toContainText(
    'Favors due, by number; hatched where the day is not yet known. 1: the Shahbandar of Calicut, between 5 and 6 November 1480. '
    + '2: the Emir of Aden, between 30 March and 18 April 1481. 3: the Raja of Cochin, between');
  await fits(page);
});

test('the calendar marks a day that is known, on that day', async ({ open }) => {
  const { state, job } = known();
  const page = await at(open, holding(state, 'calicut', job), false);
  await button(page, 'Wind calendar').click();
  await expect(page.locator('.calendar .due')).toHaveCount(1);
  await expect(page.locator('.calendar .due-span')).toHaveCount(0);
  const due = fromDayNumber(state.favours[0]!.lastDay, world.config.startDate);
  await expect(page.locator('#due-list')).toContainText(`1: the Shahbandar of Calicut, ${formatDate(due)}.`);
  const mark = page.locator('.calendar .due rect');
  const middle = Number(await mark.getAttribute('x')) + Number(await mark.getAttribute('width')) / 2;
  expect(middle).toBeCloseTo(xOfDay(STRIP, dayOfYear(due)), 1);
});

test('the news tells of favours failed while the captain slept, with what was lost', async ({ open }) => {
  const days = { firstDay: null, lastDay: 0, change: 'autumn-turn' };
  const state = holding(captain(), 'calicut', { ...JOBS.houseGoods, days });
  holding(state, 'aden', { ...JOBS.deliver, days });
  const page = await at(open, carrying(state, 'pepper', 4, 'calicut'), false);
  await button(page, 'Sleep one day').click();
  await expect(lately(page)).toContainText('The favor for the Shahbandar of Calicut has failed: its last day has passed (standing −15)');
  await expect(lately(page)).toContainText('You owe the Shahbandar of Calicut 400 silver');
  await expect(lately(page)).toContainText('The favor for the Emir of Aden has failed');
});
