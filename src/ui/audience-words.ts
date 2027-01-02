// What the audience screen, the favours list, the market's warning and their help say.
// The figures are the game's own; only the words are here.

import type { CoastInTheWay, DaySpan, DeadlineKind, Errand, Favour, FavourVoyage, GameState, Offer, World } from '../sim/index.ts';
import { dayNumber, favourDeadline, fromDayNumber, MONTH_NAMES, offerLapse, standingBand, unitsNotFrom } from '../sim/index.ts';
import { dayWords } from './sailing-words.ts';
import { dateWords, goodName, portName, silverWords } from './words.ts';

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** "the Sheikh of Malindi and the Sultan of Mombasa". */
export const listWords = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const units = (count: number, good: string) => `${count} ${count === 1 ? 'unit' : 'units'} of ${good}`;

// --- Deadlines ---
//
// The days of a favour or an offer are never read here: what may be known of them comes from
// `favourDeadline` and `offerLapse`.

const known = ({ earliest, latest }: DaySpan) => earliest === latest;

/** "3 and 19 April 1481", with as much said of the first day as tells the two apart. */
export function betweenWords(world: World, { earliest, latest }: DaySpan, joint = 'and'): string {
  const [from, to] = [dateWords(world, earliest).split(' '), dateWords(world, latest).split(' ')];
  const same = from[2] !== to[2] ? 0 : from[1] !== to[1] ? 1 : 2;
  return `${from.slice(0, from.length - same).join(' ')} ${joint} ${to.join(' ')}`;
}

const arrivalsOf = (change: string) => (change.startsWith('opens:') ? 'the coast opening' : 'the turn');

export function deadlineKindWords(world: World, { deadline, change }: { deadline: DeadlineKind; change: string }): string {
  switch (deadline) {
    case 'beforeClose':
      return 'before the coast closes';
    case 'thisSeason':
      return 'before the wind turns';
    case 'firstArrivals':
      return `within ${dayWords(world.patrons.firstArrivalDays)} of ${arrivalsOf(change)}`;
    case 'roundTrip':
      return 'by the turn after next';
  }
}

export function daysLeftWords({ earliest, latest }: DaySpan, today: number): string {
  const [least, most] = [earliest - today, latest - today];
  if (most <= 0) return 'today is the last day';
  if (least === most) return `${dayWords(most)} left`;
  return least <= 0 ? `up to ${dayWords(most)} left` : `${least} to ${most} days left`;
}

/** The span is that of the last day itself, not of the change it hangs on. */
const lastDayWords = (world: World, last: DaySpan) => `The last day is expected between ${betweenWords(world, last)}`;

/**
 * "By 30 October 1481, before the wind turns: 24 days left." Or, while the day is not known,
 * "Before the wind turns. The last day is expected between 3 and 19 April 1481: 31 to 47 days left."
 */
export function deadlineWords(world: World, state: GameState, errand: Errand): string {
  const { last } = favourDeadline(world, state, errand);
  const kind = deadlineKindWords(world, errand);
  const left = daysLeftWords(last, dayNumber(state, world));
  if (known(last)) return `By ${dateWords(world, last.latest)}, ${kind}: ${left}.`;
  return `${capital(kind)}. ${lastDayWords(world, last)}: ${left}.`;
}

/** Said only where goods are not taken before a day, and that day may not have come. */
export function firstDayWords(world: World, state: GameState, errand: Errand): string | null {
  const { first } = favourDeadline(world, state, errand);
  if (first === null || dayNumber(state, world) >= first.latest) return null;
  if (known(first)) return `The house takes nothing before ${dateWords(world, first.latest)}.`;
  const what = errand.change.startsWith('opens:') ? 'the coast opens' : 'the turn';
  return `The house takes nothing before ${what}, expected between ${betweenWords(world, first)}.`;
}

/** The deadline, with the first day after it where there is one. */
export function byWords(world: World, state: GameState, errand: Errand): string {
  const first = firstDayWords(world, state, errand);
  return `${deadlineWords(world, state, errand)}${first === null ? '' : ` ${first}`}`;
}

/** When a favour that ends by itself does so, for a day not yet known. */
function untilWords(world: World, errand: Errand, last: DaySpan): string {
  const what = {
    beforeClose: 'the coast closes',
    thisSeason: 'the wind turns',
    firstArrivals: `${dayWords(world.patrons.firstArrivalDays)} after ${arrivalsOf(errand.change)}`,
    roundTrip: 'the turn after next',
  }[errand.deadline];
  return `${what}. ${lastDayWords(world, last)}`;
}

/** Said only of an offer with no day to accept by: where there is one, the strip gives it. */
export function lapseWords(state: GameState, offer: Offer): string | null {
  return offerLapse(state, offer) === null
    ? 'The house will withdraw this offer once it is too late to be done. Do not wait long.'
    : null;
}

/** A favour\u2019s line in the calendar\u2019s numbered list. */
export function dueWords(world: World, number: number, shownAs: string, last: DaySpan): string {
  return `${number}: ${shownAs}, ${known(last) ? dateWords(world, last.latest) : `between ${betweenWords(world, last)}`}`;
}

// --- The offer ---

/** "The west coast of India is closed: it should open between 12 August and 8 September." */
export function coastWords(world: World, { coast, closed, opens }: CoastInTheWay): string {
  const name = `The ${coast.charAt(0).toLowerCase()}${coast.slice(1)}`;
  const [from, to] = [opens.earliest, opens.latest].map((day) => dateWords(world, day).split(' ').slice(0, 2));
  // The month is said once where both days fall in it.
  const span = from![1] === to![1] ? `${from![0]} and ${to!.join(' ')}` : `${from!.join(' ')} and ${to!.join(' ')}`;
  const opening = known(opens) ? `it opens on ${to!.join(' ')}` : `it should open between ${span}`;
  return `${name} ${closed ? 'is closed' : 'will be closed when you get there'}: ${opening}.`;
}

export const DONE_RAISES = 'Done, it raises your standing here.';
export const FAIL_LOWERS = 'Fail, and it falls a little.';
const STANDING_AT_RISK = `${DONE_RAISES} ${FAIL_LOWERS}`;

/** What is asked, in the sentences the captain needs to decide by. The deadline is said apart. */
export function offerWords(world: World, state: GameState, offer: Errand): string[] {
  const { patrons } = world;
  switch (offer.kind) {
    case 'deliver':
      return [
        `Bring ${units(offer.units, goodName(world, offer.good))} here. You are paid ${silverWords(offer.payment)} for the lot.`,
        'The goods must be bought in another port: what you buy here does not count.',
        STANDING_AT_RISK,
      ];
    case 'houseGoods':
      return [
        `${capital(units(offer.units, goodName(world, offer.good)))} will be put aboard now. You must bring back ${silverWords(offer.sum)} for them.`,
        'Sell them wherever you like, then bring the sum here after calling at another port. What they fetch above it is yours.',
        `If the last day passes unpaid, the sum becomes a debt to this house and your standing here falls by ${patrons.houseGoodsFailStanding}.`,
      ];
    case 'envoy':
      return [
        `Carry an envoy to ${portName(world, offer.port)} and bring the reply back here. The fee is ${silverWords(offer.payment)}, paid with the reply.`,
        `The envoy\u2019s party takes ${patrons.envoyHoldUnits} units of the hold, and eats and drinks as ${patrons.envoyPartySize} more crew at sea until it goes ashore.`,
        STANDING_AT_RISK,
      ];
    case 'stayAway': {
      const { last } = favourDeadline(world, state, offer);
      const until = known(last) ? `${dateWords(world, last.latest)} is past` : untilWords(world, offer, last);
      return [
        `Do not buy or sell goods at ${portName(world, offer.port)} until ${until}.`,
        'One purchase or sale of goods there breaks your word. Keep it, and the favor ends by itself.',
        STANDING_AT_RISK,
      ];
    }
  }
}

/** What the patron says in asking, set as a quotation. */
export function spokenWords(world: World, offer: Offer): string {
  switch (offer.kind) {
    case 'deliver': {
      const home = finishedAt(world, offer.patron);
      return `Bring me ${goodName(world, offer.good)} from across the sea, and ${home} will remember you.`;
    }
    case 'houseGoods':
      return `Take the ${goodName(world, offer.good)} of my house aboard, sell where you will, and bring me back the sum.`;
    case 'envoy':
      return `Carry my envoy to ${portName(world, offer.port)}, and bring me back the reply.`;
    case 'stayAway':
      return `Buy nothing and sell nothing at ${portName(world, offer.port)} for a time, and I will not forget it.`;
  }
}

export interface TileWords {
  label: string;
  figure: string;
  note: string;
}

/** The days left to do it, and the kind of deadline. */
function timeTile(world: World, state: GameState, errand: Errand): TileWords {
  const { last } = favourDeadline(world, state, errand);
  const left = daysLeftWords(last, dayNumber(state, world));
  return { label: 'Time left', figure: left.replace(/ left$/, ''), note: deadlineKindWords(world, errand) };
}

/** A favor held, in three figures, for the list of favors. */
export function heldTiles(world: World, state: GameState, favour: Favour): TileWords[] {
  const time = timeTile(world, state, favour);
  switch (favour.kind) {
    case 'deliver':
      return [
        { label: 'Bring', figure: `${favour.units} ${goodName(world, favour.good)}`, note: 'to the house' },
        { label: 'Pays', figure: silverWords(favour.payment), note: 'for the lot' },
        time,
      ];
    case 'houseGoods':
      return [
        { label: 'The house\u2019s goods', figure: `${favour.units} ${goodName(world, favour.good)}`, note: 'put aboard on trust' },
        { label: 'Bring back', figure: silverWords(favour.sum), note: 'the price of the goods' },
        time,
      ];
    case 'envoy':
      return [
        { label: 'Envoy to', figure: portName(world, favour.port), note: 'and back with the reply' },
        { label: 'Pays', figure: silverWords(favour.payment), note: 'with the reply' },
        time,
      ];
    case 'stayAway':
      return [
        { label: 'Stay away from', figure: portName(world, favour.port), note: 'no buying or selling' },
        { label: 'Pays', figure: 'No silver', note: 'nothing to hand in' },
        time,
      ];
  }
}

/** The offer in three figures: what is asked, what it pays, and the time left to do it. */
export function offerTiles(world: World, state: GameState, offer: Offer): TileWords[] {
  const time = timeTile(world, state, offer);
  switch (offer.kind) {
    case 'deliver':
      return [
        { label: 'Bring', figure: `${offer.units} ${goodName(world, offer.good)}`, note: 'to this house' },
        { label: 'Pays', figure: silverWords(offer.payment), note: 'for the lot' },
        time,
      ];
    case 'houseGoods':
      return [
        { label: 'Put aboard now', figure: `${offer.units} ${goodName(world, offer.good)}`, note: 'the house\u2019s own goods' },
        { label: 'Bring back', figure: silverWords(offer.sum), note: 'the price of the goods' },
        time,
      ];
    case 'envoy':
      return [
        { label: 'Carry an envoy to', figure: portName(world, offer.port), note: 'and bring the reply back here' },
        { label: 'Pays', figure: silverWords(offer.payment), note: 'with the reply' },
        time,
      ];
    case 'stayAway':
      return [
        { label: 'Stay away from', figure: portName(world, offer.port), note: 'no buying or selling of goods' },
        { label: 'Pays', figure: 'No silver', note: 'nothing to hand in' },
        time,
      ];
  }
}

/** The sentences under the tiles and the strip: what neither says. */
export function offerTerms(world: World, state: GameState, offer: Offer): string[] {
  const first = firstDayWords(world, state, offer);
  // The tiles say what the first sentence of each kind says, and the strip gives the dates.
  const said = offerWords(world, state, offer).slice(1).filter((line) => line !== STANDING_AT_RISK);
  return first === null ? said : [first, ...said];
}

/** Whether done or failed, the favour moves the standing: all but the house\u2019s goods say so in one pair of lines. */
export const riskShown = (offer: Offer) => offer.kind !== 'houseGoods';

// --- The deadline strip ---

export const shortMonth = (month: number) => MONTH_NAMES[month - 1]!.slice(0, 3);

export const TODAY = 'Today';

export const closesWords = (world: World, day: number) => `Offer closes ${dateWords(world, day).replace(/ \d{4}$/, '')}`;

/** The strip\u2019s label over the last day: one date once it is known, else the span it may fall in. */
export const dueLabelWords = (world: World, last: DaySpan) =>
  `Last day: ${known(last) ? dateWords(world, last.latest) : betweenWords(world, last, 'to')}`;

const DATE = new RegExp(`(?<!\\d)\\d{1,2} (?:${MONTH_NAMES.join('|')})(?: \\d{4})?`, 'g');

/** The same words, with no place inside a date where a line may break. */
export const unbrokenDates = (text: string) => text.replace(DATE, (date) => date.replaceAll(' ', '\u00a0'));

/** The first day of a span given by its day alone, as in "5 to 6 November". */
const SPAN_START = new RegExp(`(?<!\\d)(\\d{1,2}) (to|and) (?=\\d{1,2}[ \u00a0](?:${MONTH_NAMES.join('|')}))`, 'g');

/** With no place to break a line inside a date, a span of days or a name of more than one word. */
export function unbrokenNames(world: World, text: string): string {
  const shown = world.patrons.patrons.flatMap(({ shownAs, title }) => [shownAs, capital(shownAs), title.name]);
  const names = [...shown, ...world.patrons.bands.map((band) => band.name), ...world.ports.map((port) => port.name),
    ...world.ships.map((ship) => ship.name)]
    .filter((name) => name.includes(' '))
    .sort((a, b) => b.length - a.length);
  const whole = names.reduce((done, name) => done.replaceAll(name, name.replaceAll(' ', '\u00a0')), text);
  return unbrokenDates(whole).replace(SPAN_START, '$1\u00a0$2\u00a0');
}

export function greatWords(world: World): string {
  const factor = world.patrons.greatStandingFactor;
  return `A great favor. It counts for more with this house: ${factor === 2 ? 'twice' : `${factor} times`} the standing.`;
}

export function nothingWords(world: World, holding: boolean, offerUntil: number | null, today: number): string {
  if (holding) return 'Nothing more is asked of you while you hold a favor for this house.';
  if (offerUntil !== null && offerUntil > today) {
    return `Nothing is on offer. The house may have something new to ask from ${dateWords(world, offerUntil)}.`;
  }
  return 'Nothing is on offer.';
}

// --- Standing ---

/** What the captain has at a port now, a line each under the present level\u2019s name. */
export function standingHereWords(trade: boolean, favoured: boolean, title: string | null): string[] {
  return [
    ...(trade ? ['better prices'] : []),
    ...(favoured ? ['repairs and ships for less'] : []),
    ...(title === null ? [] : [`the title ${title}`]),
  ];
}

export interface NextLevel {
  label: string;
  gets: string[];
  /** Said only at the highest level: below it, the gift card says how far gifts lift. */
  how: string | null;
}

/** What the next band brings, by the id of the present band. */
export function nextLevel(world: World, bandId: string): NextLevel {
  const { bands } = world.patrons;
  const next = bands[bands.findIndex((band) => band.id === bandId) + 1];
  if (next === undefined) {
    return { label: 'The highest standing', gets: [], how: 'Stay away more than a year and it will begin to slip.' };
  }
  const label = next.id === 'house' ? `Next, ${next.name}` : `At ${next.name} you get`;
  switch (next.id) {
    case 'known':
      return { label, gets: ['Envoy errands to carry'], how: null };
    case 'trusted':
      return { label, gets: ['House goods on trust', 'Better prices here', 'The right to buy a house'], how: null };
    case 'favoured':
      return {
        label,
        gets: ['A title', 'Repairs and ships for less', 'Great favors may be asked', 'The right to buy a compound'],
        how: null,
      };
    default:
      return {
        label,
        gets: ['You may buy land, once you have done a great favor here'],
        how: null,
      };
  }
}

// --- A favour done ---

/** The done card\u2019s heading: the silver is in its tile. */
export const doneHeading = (shownAs: string, reply: boolean) =>
  (reply ? `The reply is delivered to ${shownAs}` : `The favor for ${shownAs} is done`);

/** The silver that changed hands, as a tile. `paid` is the sum brought back for a house\u2019s goods. */
export function paidTile(payment: number, paid: number | undefined, reply: boolean): TileWords {
  if (paid !== undefined) return { label: 'You paid', figure: `\u2212${silverWords(paid)}`, note: 'for the goods' };
  return { label: 'You were paid', figure: `+${silverWords(payment)}`, note: reply ? 'for the reply' : 'for the lot' };
}

/** The standing won, as a tile, with the band it has left the captain in. */
export function standingTile(world: World, before: number, after: number): TileWords {
  const { bands } = world.patrons;
  const band = standingBand(world, after);
  const next = bands[bands.findIndex((each) => each.id === band.id) + 1];
  // A new level has a line of its own in the same card, so the note does not name it again.
  const risen = standingBand(world, before).id !== band.id;
  const ahead = next === undefined ? 'the highest there is' : `${next.name} is the next step`;
  return {
    label: YOUR_STANDING,
    figure: `+${after - before}`,
    note: risen ? capital(ahead) : `still ${band.name}${next === undefined ? ',' : ';'} ${ahead}`,
  };
}

export const titleGivenWords = (shownAs: string, title: string) => `${capital(shownAs)} gives you a title: ${title}.`;

/** The sum is the button\u2019s to say. */
export const debtWords = (shownAs: string) =>
  `You owe ${shownAs} for goods of the house that were not paid for in time. Nothing else will be heard until it is paid.`;

export function giftWords(world: World): string {
  const { patrons } = world;
  const ceiling = patrons.bands.find((band) => band.id === patrons.giftCeilingBand)!.name;
  return `A gift raises your standing by up to ${patrons.giftStanding}. Each house takes ${patrons.giftsPerYear} a year, and gifts lift you no higher than ${ceiling}.`;
}

export const giftTakenWords = (shownAs: string, gained: number) =>
  `Your gift is taken: your standing with ${shownAs} has risen by ${gained}.`;

// --- Favours held ---

/** What a held favour asks, in one line. */
export function taskWords(world: World, favour: Errand): string {
  switch (favour.kind) {
    case 'deliver':
      return `Bring ${units(favour.units, goodName(world, favour.good))} to the house`;
    case 'houseGoods':
      return `Bring back ${silverWords(favour.sum)} for ${units(favour.units, goodName(world, favour.good))}`;
    case 'envoy':
      return `Carry an envoy to ${portName(world, favour.port)} and bring back the reply`;
    case 'stayAway':
      return `Do not buy or sell goods at ${portName(world, favour.port)}`;
  }
}

/**
 * How a held favour stands today, or null where the card says it without a line of its own.
 * `port` is the patron\u2019s.
 */
export function heldStateWords(world: World, state: GameState, favour: Favour, port: string): string | null {
  switch (favour.kind) {
    case 'deliver': {
      const good = goodName(world, favour.good);
      const count = unitsNotFrom(state, favour.good, port);
      const bought = (state.cargo[favour.good] ?? 0) - count;
      const aboard = count === 0 ? 'None is aboard yet.' : aboardOfWords(count, favour.units);
      return bought > 0 ? `${aboard} ${bought} more aboard ${bought === 1 ? 'does' : 'do'} not count: bought here.` : aboard;
    }
    case 'houseGoods':
      if (favour.calledElsewhere) return 'You have called at another port, so the house will take the sum.';
      // The reason under the button says it, but before the first day that reason is another.
      return favour.firstDay !== null && dayNumber(state, world) < favour.firstDay
        ? 'The house takes nothing until you have called at another port.'
        : null;
    case 'envoy':
      return favour.party === 'aboard'
        ? `The envoy\u2019s party is aboard. It must first go ashore at ${portName(world, favour.port)}.`
        : `The envoy\u2019s party has gone ashore at ${portName(world, favour.port)}, and the reply is aboard.`;
    case 'stayAway':
      return 'Kept so far. It ends by itself: there is nothing to hand in.';
  }
}

/** Said on accepting a house\u2019s goods: the held card has the rest, but not this. */
export const GOODS_ABOARD = 'The goods are aboard.';

export const HAND_IN: Readonly<Record<Favour['kind'], string | null>> = {
  deliver: 'Hand over',
  houseGoods: 'Pay the sum',
  envoy: 'Deliver the reply',
  stayAway: null,
};

const finishedAt = (world: World, patron: string) =>
  portName(world, world.patrons.patrons.find((entry) => entry.id === patron)!.port);

const aboardOfWords = (count: number, wanted: number) =>
  `${Math.min(count, wanted)} of the ${wanted} ${count === 1 ? 'is' : 'are'} aboard.`;

/**
 * The way still to go and what else must be done, for the favours list; null for a favour to
 * stay away, whose card says it all. `voyage` is null for such a favour or with no way by sea.
 */
export function voyageWords(
  world: World, state: GameState, favour: Favour, voyage: FavourVoyage | null,
): { text: string; late: boolean } | null {
  if (favour.kind === 'stayAway') return null;
  if (voyage === null) return { text: '\u26a0 There is no way there by sea from here.', late: true };
  const home = finishedAt(world, favour.patron);
  const { before } = voyage;
  if (before?.kind === 'callElsewhere') {
    const first = `You must first call at another port, then bring the sum back to ${home}.`;
    if (voyage.fit !== 'late') return { text: first, late: false };
    const way = `About ${dayWords(voyage.days)} by way of the nearest other port and back, by the usual winds`;
    return { text: `${first} \u26a0 ${way}: it can no longer be done in time.`, late: true };
  }
  // The day is in the line above, with the last day.
  if (before?.kind === 'tooSoon') return { text: `You are in ${home}, but it is too soon.`, late: false };
  if (before?.kind === 'silver') {
    return { text: `You are in ${home}, but have not the silver for the sum.`, late: false };
  }
  const short = before?.kind === 'goods' ? before : null;
  const count = short === null ? ''
    : short.aboard === 0 ? 'None is aboard yet. ' : `${aboardOfWords(short.aboard, short.wanted)} `;
  if (short !== null && voyage.here) {
    const rest = short.aboard === 0 ? 'They' : 'The rest';
    const text = `${count}${rest} must be bought in another port.`;
    return { text, late: false };
  }
  if (voyage.here && voyage.fit === 'inTime') return { text: 'You are in the port where it is finished.', late: false };
  const to = short === null ? '' : ` to ${home}`;
  const by = voyage.ports.length > 1 ? `, by way of ${portName(world, voyage.ports[0]!)}` : '';
  const waiting = voyage.waiting > 0 ? `, ${voyage.waiting} of them waiting for the coast to open` : '';
  const about = `about ${dayWords(voyage.days)} from here${to} by the usual winds${by}${waiting}`;
  // Said first, so that the waiting does not read as coming after the goods.
  const way = short === null ? capital(about) : `Once the goods are aboard: ${about}`;
  const warned = (end: string) => ({ text: `${count}\u26a0 ${way}: ${end}.`, late: true });
  switch (voyage.fit) {
    case 'late':
      return warned('it can no longer be done in time');
    case 'maybe':
      return warned('it may not be done in time');
    case 'tight':
      return warned('it will be a close thing');
    case 'inTime':
      return { text: `${count}${way}. If the winds are as usual, some ${dayWords(voyage.spare!)} to spare.`, late: false };
  }
}

/** Where a favour is finished; null when there is nothing to add to the voyage\u2019s line. */
export function whereWords(world: World, favour: Favour, voyage: FavourVoyage | null): string | null {
  if (favour.kind === 'stayAway') return null;
  // The voyage\u2019s line has said it, with what must be done first or that the ship is there.
  if (voyage !== null && (voyage.before !== null || voyage.here)) return null;
  return `To be finished at ${finishedAt(world, favour.patron)}.`;
}

export const FAVOURS_HEADING = 'Favors';
export const NO_FAVOURS = 'You hold no favor. Ask for an audience in a port with a ruler.';
export const DEBTS_HEADING = 'Debts';
export const listedName = (shownAs: string, great: boolean) => `${capital(shownAs)}${great ? ' (a great favor)' : ''}`;
export const listedTask = (world: World, favour: Errand) => `${taskWords(world, favour)}.`;

/** The last day as the strip gives it: the days left are the tile\u2019s to say. */
export function listedByWords(world: World, state: GameState, errand: Errand): string {
  const first = firstDayWords(world, state, errand);
  const due = `${dueLabelWords(world, favourDeadline(world, state, errand).last)}.`;
  return first === null ? due : `${due} ${first}`;
}

export const debtListWords = (world: World, shownAs: string, debt: number, port: string) =>
  `You owe ${shownAs} ${silverWords(debt)}. It can be paid only in ${portName(world, port)}.`;

// --- The market ---

export const breakWarningWords = (shownAs: readonly string[]) =>
  `\u26a0 Buying or selling goods here breaks your word to ${listWords(shownAs)}. Supplies, crew and repairs do not.`;

export function breakQuestionWords(world: World, way: 'buy' | 'sell', count: number, good: string, shownAs: readonly string[]): string {
  return `${way === 'buy' ? 'Buy' : 'Sell'} ${units(count, goodName(world, good))} here? It breaks your word to ${listWords(shownAs)}: `
    + `the favor fails and your standing falls by ${world.patrons.failStanding}.`;
}

// --- Help ---

export function patronHelp(world: World): readonly { heading: string; lines: string[] }[] {
  const { patrons } = world;
  return [
    {
      heading: 'Standing',
      lines: [
        `Each ruler counts you as a ${patrons.bands.map((band) => band.name).join(', ').replace(/, ([^,]+)$/, ' or $1')}. Higher standing brings envoys, the house\u2019s goods, better prices, a title, repairs and ships for less, and property.`,
        'Favors and gifts raise it. It falls if you fail a favor, do a favor for a rival of the house, or stay away from the port for more than a year.',
      ],
    },
    {
      heading: 'Favors',
      lines: [
        'Deliver: bring goods, bought in another port, to the house.',
        'The house\u2019s goods: take them aboard, sell them, and bring back the sum named.',
        'Envoy: carry a party to another port and bring back the reply.',
        'Stay away: do not buy or sell goods at a rival port until the time named.',
        'A great favor, asked of the Favored, is far larger and counts for more.',
        `You may hold ${patrons.maxFavoursHeld} favors at once, and one for each house.`,
      ],
    },
    {
      heading: 'Debts',
      lines: ['If the house\u2019s goods are not paid for by the last day, the sum becomes a debt. That house hears nothing but payment until it is paid.'],
    },
  ];
}


// --- The screen\u2019s own labels and buttons ---

/** The most standing there can be, which ends the top level\u2019s bar. A rule test holds it to the game\u2019s own. */
export const MOST_STANDING = 100;

export const YOUR_STANDING = 'Your standing';
export const standingListWords = (band: string) => `${YOUR_STANDING}: ${band}`;
export const BAR_MARK = 'You';
export const howFarWords = (band: string) => `How far through ${band}`;
export const asksWords = (shownAs: string) => `${capital(shownAs)} asks a favor`;
export const ACCEPT = 'Accept';
export const DECLINE = 'Decline';
export const heldKicker = (great: boolean) => (great ? '\u2605 A great favor held' : 'A favor held');
export const DEBT_HEADING = 'A debt stands';
export const payWords = (silver: number) => `Pay ${silverWords(silver)}`;
export const giftButtonWords = (silver: number) => `Give a gift of ${silverWords(silver)}`;
export const inHandWords = (silver: number) => `${silverWords(silver)} in hand`;
export const PROPERTY_BUTTON = 'Property and title';
export const HELP_BUTTON = 'Help';
