// Games put in a given state of audience and favour, loaded into the game through a save.

import type { Page } from '@playwright/test';
import {
  checkInvariants, dayNumber, deadlineFor, dispatch, offerFault, standingBand, standingOffer, toSave, turnDays,
  type Command, type DeadlineKind, type Errand, type Favour, type GameState, type Offer,
} from '../../src/sim';
import { newState, testWorld, travelled } from '../rules/helpers';
import { expect, type Game } from './fixtures';

export const world = testWorld();

type Terms = 'patron' | 'firstDay' | 'lastDay' | 'deadline' | 'change' | 'great';
type Job = Errand extends infer E ? (E extends Errand ? Omit<E, Terms> : never) : never;

/**
 * A job and, where it matters, its terms. The days are those the game itself would give a
 * favour of this kind of deadline on the day of the state, unless `days` says otherwise.
 */
export type Asked = Job & {
  deadline?: DeadlineKind;
  follows?: string;
  days?: { firstDay: number | null; lastDay: number; change: string };
  great?: boolean;
  acceptBy?: number;
};

export const JOBS = {
  deliver: { kind: 'deliver', good: 'cotton-cloth', units: 2, payment: 500 },
  houseGoods: { kind: 'houseGoods', good: 'pepper', units: 4, sum: 400 },
  envoy: { kind: 'envoy', port: 'colombo', payment: 400 },
  stayAway: { kind: 'stayAway', port: 'colombo' },
} as const;

/** A captain with plenty of silver in a port. */
export function captain(port = 'calicut', silver = 5000): GameState {
  return Object.assign(travelled(world, newState(world, 1)), { place: { kind: 'port', port }, silver });
}

export function stand(state: GameState, patron: string, standing: number): GameState {
  Object.assign(state.patrons[patron]!, { standing, highestBand: standingBand(world, standing).id });
  return state;
}

function termsOf(state: GameState, patron: string, { days, follows, deadline = 'roundTrip', great = false }: Asked) {
  const { port } = world.patrons.patrons.find((entry) => entry.id === patron)!;
  return { great, deadline, ...(days ?? deadlineFor(world, state, { port }, { deadline, follows: follows ?? 'autumn-turn' })!) };
}

/** The job alone: what else was asked for is in the terms. */
function jobOf({ days: _days, follows: _follows, acceptBy: _acceptBy, ...job }: Asked) {
  return job;
}

/** Puts a favour on offer, or nothing when none is given, so that no offer is drawn. */
export function offering(state: GameState, asked: Asked | null, patron = 'calicut'): GameState {
  const today = dayNumber(state, world);
  let offer: Offer | null = null;
  if (asked !== null) {
    const terms = termsOf(state, patron, asked);
    // As a rule the last day the offer stands, which the captain can count for himself.
    const acceptBy = asked.acceptBy ?? Math.min(today + 29, terms.lastDay);
    offer = { ...jobOf(asked), ...terms, patron, acceptBy } as Offer;
  }
  Object.assign(state.patrons[patron]!, { offer, offerUntil: today + 30 });
  return state;
}

/** Adds a favour held. A house\u2019s goods are put aboard with it. */
export function holding(
  state: GameState, patron: string, asked: Asked, more: { party?: 'aboard' | 'ashore'; calledElsewhere?: boolean } = {},
): GameState {
  const own = asked.kind === 'envoy' ? { party: more.party ?? 'aboard' }
    : asked.kind === 'houseGoods' ? { calledElsewhere: more.calledElsewhere ?? false } : {};
  state.favours.push({
    ...jobOf(asked), ...termsOf(state, patron, asked), patron, id: state.nextFavourId, acceptedDay: dayNumber(state, world), ...own,
  } as Favour);
  state.nextFavourId += 1;
  return state;
}

/**
 * The day after an autumn turn, when what hung on it is known. Not the turn of 1480: it
 * comes too soon after the game begins for first arrivals to be asked fairly.
 */
export const AFTER_TURN = turnDays(world, 1, 1481).autumn + 1;

/** A captain after the autumn turn, asked to bring cloth among the first arrivals: the days are known. */
export function known(port = 'calicut'): { state: GameState; job: Asked } {
  const state = Object.assign(captain(port), { step: AFTER_TURN * world.config.stepsPerDay });
  const firstDay = AFTER_TURN - 1;
  const days = { firstDay, lastDay: firstDay + world.patrons.firstArrivalDays, change: 'autumn-turn' };
  const job: Asked = { ...JOBS.deliver, good: 'cotton-cloth', deadline: 'firstArrivals', days };
  // Checked as of when it would have been asked, before the turn; the last day to accept is
  // left out, since only the game\u2019s own drawing names it.
  const then = Object.assign(captain(port), { step: (firstDay - 29) * world.config.stepsPerDay });
  const { acceptBy: _, ...errand } = standingOffer(world, offering(then, job), 'calicut')!;
  expect(offerFault(world, then, errand)).toBeNull();
  expect(checkInvariants(world, state)).toEqual([]);
  return { state, job };
}

export function carrying(state: GameState, good: string, units: number, from: string): GameState {
  state.cargo[good] = (state.cargo[good] ?? 0) + units;
  state.cargoFrom[good] = { ...state.cargoFrom[good], [from]: units };
  return state;
}

export const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });

export async function sized({ page }: Game): Promise<Page> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/** Loads this state into a game already open at its title or in a port. */
export async function load(page: Page, state: GameState): Promise<void> {
  expect(checkInvariants(world, state)).toEqual([]);
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, state));
  await button(page, 'Load').click();
  await button(page, 'Load Slot 1').click();
  const ask = button(page, 'Load it');
  // Asked only when there is a game in hand.
  await expect(ask.or(page.locator('.port-menu'))).toBeVisible();
  if (await ask.isVisible()) await ask.click();
  await expect(page.locator('.port-menu')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** A command the game must accept, to make a state the game itself would reach. */
export function done(state: GameState, command: Command): boolean {
  return dispatch(state, command, world).ok;
}

/** The house\u2019s offer, where the rules are kept by it and by the state: checked, not supposed. */
function sound(state: GameState, patron?: string): GameState {
  if (patron !== undefined) expect(offerFault(world, state, standingOffer(world, state, patron)!)).toBeNull();
  expect(checkInvariants(world, state)).toEqual([]);
  return state;
}

/** A ship with room for a great favour of a house\u2019s goods and the food and water to sell them far off. */
const LARGE = { type: 'gujarati-merchantman', hull: 160, crew: 24 };

/**
 * The fullest audience the game can show: a title to be given, a great favour of a house\u2019s
 * goods offered that cannot be taken for the three held for other houses, and a gift that is
 * refused. A house whose favour is held makes no offer, so no card of one held is beside it.
 * Every favour and the offer are the game\u2019s own, drawn and accepted by its commands; the
 * seed is the first that brings them.
 */
export function fullest(): GameState {
  for (let seed = 1; seed < 2000; seed += 1) {
    const state = Object.assign(captain('calicut'), { seed, random: newState(world, seed).random, ship: { ...LARGE } });
    for (const patron of ['kilwa', 'aden', 'cochin']) stand(state, patron, 45);
    stand(state, 'calicut', 70);
    const taken = ['kilwa', 'aden', 'cochin'].every((port) => {
      state.place = { kind: 'port', port };
      return done(state, { type: 'askAudience' }) && done(state, { type: 'acceptFavour' });
    });
    if (!taken) continue;
    state.place = { kind: 'port', port: 'calicut' };
    done(state, { type: 'askAudience' });
    const offer = standingOffer(world, state, 'calicut');
    if (offer?.kind !== 'houseGoods' || !offer.great) continue;
    // Not yet given when the captain comes in: the screen gives it.
    state.patrons['calicut']!.title = false;
    return sound(state, 'calicut');
  }
  throw new Error('No seed gives the fullest audience.');
}

/**
 * A delivery ready to be handed over that will bring a band, a title, and at once a new offer:
 * the most the screen shows after a command. The seed is the first that brings a great favour
 * of the house\u2019s goods, tried on a copy by the game\u2019s own commands.
 */
export function doneThenOffer(): GameState {
  for (let seed = 1; seed < 2000; seed += 1) {
    const state = Object.assign(captain('calicut'), { seed, random: newState(world, seed).random, ship: { ...LARGE } });
    carrying(holding(state, 'calicut', JOBS.deliver), 'cotton-cloth', 2, 'colombo');
    stand(state, 'calicut', 57);
    stand(state, 'cambay', 39);
    stand(state, 'cochin', 60);
    const tried = structuredClone(state);
    if (!done(tried, { type: 'askAudience' }) || !done(tried, { type: 'completeFavour', favour: tried.favours[0]!.id })
      || !done(tried, { type: 'askAudience' })) continue;
    const offer = standingOffer(world, tried, 'calicut');
    if (offer?.kind !== 'houseGoods' || !offer.great) continue;
    return sound(state);
  }
  throw new Error('No seed gives a new offer after a favour done.');
}

/**
 * The most a command can be told of: at Malindi a delivery that moves the standing with four
 * houses, brings a title, and at once a great favour. The seed is the first that brings it,
 * tried on a copy by the game\u2019s own commands.
 */
export function mostNews(): GameState {
  for (let seed = 1; seed < 2000; seed += 1) {
    const state = Object.assign(captain('malindi'), { seed, random: newState(world, seed).random });
    carrying(holding(state, 'malindi', JOBS.deliver), 'cotton-cloth', 2, 'colombo');
    stand(state, 'malindi', 57);
    stand(state, 'mombasa', 41);
    stand(state, 'kilwa', 40);
    stand(state, 'cochin', 59);
    const tried = structuredClone(state);
    if (!done(tried, { type: 'askAudience' }) || !done(tried, { type: 'completeFavour', favour: tried.favours[0]!.id })
      || !done(tried, { type: 'askAudience' })) continue;
    const offer = standingOffer(world, tried, 'malindi');
    if (offer?.kind !== 'deliver' || !offer.great) continue;
    return sound(state);
  }
  throw new Error('No seed gives a great favour after a favour done at Malindi.');
}

/**
 * The list of favors at its fullest: three held, each with long words (a great favor, a day
 * before which nothing is taken, the longest names), and a debt to a fourth house.
 */
export function threeAndADebt(): GameState {
  const state = captain('kilwa');
  holding(state, 'aden', { ...JOBS.deliver, good: 'cotton-cloth', units: 18, payment: 4200, great: true, deadline: 'firstArrivals' });
  holding(state, 'mombasa', { ...JOBS.envoy, port: 'mogadishu' });
  holding(state, 'calicut', { ...JOBS.houseGoods, great: true });
  state.patrons['cambay']!.debt = 920;
  expect(checkInvariants(world, state)).toEqual([]);
  return state;
}

/** Three favors held, and a debt to every house that can be owed beside them: all the others. */
export function threeAndSixDebts(): GameState {
  const state = threeAndADebt();
  const held = state.favours.map((favour) => favour.patron);
  for (const { id } of world.patrons.patrons.filter((patron) => !held.includes(patron.id))) state.patrons[id]!.debt = 920;
  expect(checkInvariants(world, state)).toEqual([]);
  return state;
}

/**
 * No date or name of more than one word, in any of these parts, has a space a line can break at.
 * Read from the text itself, so it holds whether or not the present layout would break there.
 */
export async function unbroken(page: Page, selector: string): Promise<void> {
  const names = [
    ...world.patrons.patrons.flatMap(({ shownAs, title }) => [shownAs, title.name]),
    ...world.patrons.bands.map((band) => band.name), ...world.ports.map((port) => port.name),
    ...world.ships.map((ship) => ship.name),
  ].filter((name) => name.includes(' '));
  const texts = await page.locator(selector).allTextContents();
  expect(texts.length).toBeGreaterThan(0);
  const month = '(?:January|February|March|April|May|June|July|August|September|October|November|December)';
  const date = new RegExp(`\\d (?:to |and )?(?:\\d{1,2}[ \u00a0])?${month}|\\d (?:to|and)[ \u00a0]\\d{1,2}[ \u00a0]${month}|${month} \\d{4}`);
  for (const text of texts) {
    expect(text).not.toMatch(date);
    for (const name of names) expect(text.toLowerCase()).not.toContain(name.toLowerCase());
  }
}

/** A color token as the browser gives a computed color. */
export const tokenColor = (page: Page, name: string) => page.evaluate((token) => {
  const probe = document.body.appendChild(document.createElement('span'));
  probe.style.color = `var(--colour-${token})`;
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}, name);

/** Nothing on the stage is off it, cut off, squeezed or laid over its neighbour. */
export async function fits(page: Page): Promise<void> {
  const found = await page.evaluate(() => {
    const stage = document.getElementById('stage')!;
    const whole = stage.getBoundingClientRect();
    const top = stage.querySelector('.overlay') ?? stage.querySelector('.screen')!;
    const all = [top, ...top.querySelectorAll('*')].filter((each) => each.getClientRects().length > 0 && !(each instanceof SVGElement));
    const name = (each: Element) => each.id || each.getAttribute('class') || each.tagName;
    // The list of favors scrolls by design when there are many debts: what is in it may be below
    // its foot, and the list itself must still lie on the stage.
    const scrolls = (each: Element) => each.classList.contains('favours-list');
    const off = all.filter((each) => {
      if (!scrolls(each) && each.closest('.favours-list') !== null) return false;
      const box = each.getBoundingClientRect();
      return box.top < whole.top - 1 || box.bottom > whole.bottom + 1 || box.left < whole.left - 1 || box.right > whole.right + 1;
    });
    // Boxes, not lines of type: a heading's descenders reach past its line.
    const boxes = all.filter((each) => ['DIV', 'SECTION', 'BUTTON', 'ASIDE'].includes(each.tagName));
    const cut = boxes.filter((each) => (!scrolls(each) && each.scrollHeight > each.clientHeight + 1)
      || each.scrollWidth > each.clientWidth + 1);
    const over: string[] = [];
    // A mark lies across its bar on purpose: `bar-mark` in a shared bar, `strip-mark` on a deadline
    // strip, and `bar-preview` over the stretch that a sale would free.
    const marks = ['bar-mark', 'strip-mark', 'bar-preview'];
    for (const parent of [top, ...boxes]) {
      // What is not drawn lies over nothing: the market's Buy and Sell keep their place unseen under its question.
      const parts = [...parent.children].filter((each) => each.getClientRects().length > 0
        && getComputedStyle(each).visibility !== 'hidden' && !marks.some((mark) => each.classList.contains(mark)));
      parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
        // In port the picture is the screen: the nameplate, the top-row buttons and the news lie on it.
        const onPicture = ['port-nameplate', 'port-top', 'lately'];
        const laid = (under: Element, upper: Element) => under.classList.contains('port-picture')
          && onPicture.some((each) => upper.classList.contains(each) || upper.id === each);
        if (laid(a, b) || laid(b, a)) return;
        const [x, y] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
        if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) {
          over.push(`${name(a)} over ${name(b)}`);
        }
      }));
    }
    return { off: off.map(name), cut: cut.map(name), over, scrolled: stage.scrollTop };
  });
  expect(found).toEqual({ off: [], cut: [], over: [], scrolled: 0 });
}
