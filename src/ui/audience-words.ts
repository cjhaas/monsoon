// What the audience screen, the favours list, the market's warning and their help say.
// The figures are the game's own; only the words are here.

import type { DaySpan, DeadlineKind, Errand, Favour, FavourVoyage, GameState, Offer, World } from '../sim/index.ts';
import { dayNumber, favourDeadline, offerLapse, unitsNotFrom } from '../sim/index.ts';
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
export function betweenWords(world: World, { earliest, latest }: DaySpan): string {
  const [from, to] = [dateWords(world, earliest).split(' '), dateWords(world, latest).split(' ')];
  const same = from[2] !== to[2] ? 0 : from[1] !== to[1] ? 1 : 2;
  return `${from.slice(0, from.length - same).join(' ')} and ${to.join(' ')}`;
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

export function lapseWords(world: World, state: GameState, offer: Offer): string {
  const day = offerLapse(state, offer);
  return day === null
    ? 'The house will withdraw this offer once it is too late to be done. Do not wait long.'
    : `This offer stands until ${dateWords(world, day)}. After that day it cannot be accepted.`;
}

/** A favour\u2019s line in the calendar\u2019s numbered list. */
export function dueWords(world: World, number: number, shownAs: string, last: DaySpan): string {
  return `${number}: ${shownAs}, ${known(last) ? dateWords(world, last.latest) : `between ${betweenWords(world, last)}`}`;
}

// --- The offer ---

const STANDING_AT_RISK = 'Done, it raises your standing here. Fail, and it falls a little.';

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
        'One purchase or sale of goods there breaks your word. Keep it, and the favour ends by itself: there is nothing to hand in, and no silver changes hands.',
        STANDING_AT_RISK,
      ];
    }
  }
}

export function greatWords(world: World): string {
  const factor = world.patrons.greatStandingFactor;
  return `A great favour. It counts for more with this house: ${factor === 2 ? 'twice' : `${factor} times`} the standing.`;
}

export function nothingWords(world: World, holding: boolean, offerUntil: number | null, today: number): string {
  if (holding) return 'Nothing more is asked of you while you hold a favour for this house.';
  if (offerUntil !== null && offerUntil > today) {
    return `Nothing is on offer. The house may have something new to ask from ${dateWords(world, offerUntil)}.`;
  }
  return 'Nothing is on offer.';
}

// --- Standing ---

/** What the captain has at a port now. */
export function standingHereWords(trade: boolean, favoured: boolean, title: string | null): string {
  const has = [
    ...(trade ? ['better prices'] : []),
    ...(favoured ? ['cheaper repairs and ships'] : []),
    ...(title === null ? [] : [`the title ${title}`]),
  ];
  return has.length === 0 ? 'You have no privileges here yet.' : `Here you have ${listWords(has)}.`;
}

/** What the next band brings and how it is reached, by the id of the present band. */
export const NEXT_BAND_WORDS: Readonly<Record<string, string>> = {
  stranger: 'At Known the house will ask you to carry its envoys. Standing is won by doing favours and by giving gifts.',
  known: 'At Trusted the house will trust you with its own goods, you buy and sell here at better prices, and you may buy a house. Favours and gifts raise your standing.',
  trusted: 'At Favoured you are given a title, repairs and ships cost less here, great favours may be asked, and you may buy a compound. Only favours reach it: gifts stop short.',
  favoured: 'Next, Of the house: you may buy land, once you have done a great favour here. Only favours reach it: gifts raise you no further.',
  house: 'This is the highest standing there is. Stay away more than a year and it will begin to slip.',
};

export const titleGivenWords = (shownAs: string, title: string) => `${capital(shownAs)} gives you a title: ${title}.`;

export const debtWords = (shownAs: string, debt: number) =>
  `You owe ${shownAs} ${silverWords(debt)} for goods of the house that were not paid for in time. Nothing else will be heard until it is paid.`;

export function giftWords(world: World): string {
  const { patrons } = world;
  const ceiling = patrons.bands.find((band) => band.id === patrons.giftCeilingBand)!.name;
  return `A gift raises your standing by up to ${patrons.giftStanding}. Each house takes ${patrons.giftsPerYear} a year, and gifts lift you no higher than ${ceiling}.`;
}

export const giftTakenWords = (world: World, shownAs: string, gained: number) =>
  `Your gift of ${silverWords(world.patrons.giftSilver)} is taken: your standing with ${shownAs} has risen by ${gained}.`;

export const standingRisenWords = (shownAs: string, gained: number) => `Your standing with ${shownAs} has risen by ${gained}.`;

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

/** How a held favour stands today. `port` is the patron\u2019s. */
export function heldStateWords(world: World, state: GameState, favour: Favour, port: string): string {
  switch (favour.kind) {
    case 'deliver': {
      const good = goodName(world, favour.good);
      const count = unitsNotFrom(state, favour.good, port);
      const bought = (state.cargo[favour.good] ?? 0) - count;
      const wanted = `of the ${units(favour.units, good)} wanted`;
      const aboard = count === 0 ? `None ${wanted} is aboard yet.`
        : `${Math.min(count, favour.units)} ${wanted} ${count === 1 ? 'is' : 'are'} aboard.`;
      return bought > 0 ? `${aboard} ${bought} more aboard ${bought === 1 ? 'does' : 'do'} not count: bought here.` : aboard;
    }
    case 'houseGoods':
      return favour.calledElsewhere
        ? `${silverWords(favour.sum)} is owed for the goods. You have called at another port, so the house will take it.`
        : `${silverWords(favour.sum)} is owed for the goods. The house takes nothing until you have called at another port.`;
    case 'envoy':
      return favour.party === 'aboard'
        ? `The envoy\u2019s party is aboard. It must first go ashore at ${portName(world, favour.port)}.`
        : `The envoy\u2019s party has gone ashore at ${portName(world, favour.port)}, and the reply is aboard.`;
    case 'stayAway': {
      const { last } = favourDeadline(world, state, favour);
      return known(last)
        ? `Kept so far. It ends by itself after ${dateWords(world, last.latest)}.`
        : `Kept so far. Keep it until ${untilWords(world, favour, last)}, and it then ends by itself.`;
    }
  }
}

export const HAND_IN: Readonly<Record<Favour['kind'], string | null>> = {
  deliver: 'Hand over',
  houseGoods: 'Pay the sum',
  envoy: 'Deliver the reply',
  stayAway: null,
};

const finishedAt = (world: World, patron: string) =>
  portName(world, world.patrons.patrons.find((entry) => entry.id === patron)!.port);

/**
 * The way still to go and what else must be done, for the favours list. `voyage` is null for
 * a favour to stay away or with no way by sea.
 */
export function voyageWords(
  world: World, state: GameState, favour: Favour, voyage: FavourVoyage | null,
): { text: string; late: boolean } {
  if (favour.kind === 'stayAway') {
    const { last } = favourDeadline(world, state, favour);
    const text = known(last)
      ? `No voyage: it ends by itself after ${dateWords(world, last.latest)}.`
      : `No voyage: keep away until ${untilWords(world, favour, last)}.`;
    return { text, late: false };
  }
  if (voyage === null) return { text: '\u26a0 There is no way there by sea from here.', late: true };
  const home = finishedAt(world, favour.patron);
  const { before } = voyage;
  if (before?.kind === 'callElsewhere') {
    const first = `You must first call at another port, then bring the sum back to ${home}.`;
    if (voyage.fit !== 'late') return { text: first, late: false };
    const way = `About ${dayWords(voyage.days)} by way of the nearest other port and back, by the usual winds`;
    return { text: `${first} \u26a0 ${way}: it can no longer be done in time.`, late: true };
  }
  if (before?.kind === 'tooSoon') {
    // The first-day words, carried on from where the ship is.
    const first = firstDayWords(world, state, favour)!;
    return { text: `You are in ${home}, but ${first.charAt(0).toLowerCase()}${first.slice(1)}`, late: false };
  }
  if (before?.kind === 'silver') {
    return { text: `You are in ${home}, but have not the silver for the sum: ${silverWords(before.wanted)} wanted.`, late: false };
  }
  const short = before?.kind === 'goods' ? before : null;
  const count = short === null ? ''
    : short.aboard === 0 ? `None of the ${short.wanted} units is aboard yet. `
      : `${short.aboard} of the ${short.wanted} units ${short.aboard === 1 ? 'is' : 'are'} aboard. `;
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
  if (favour.kind === 'stayAway') return 'Nothing to hand in.';
  // The voyage\u2019s line has said it, with what must be done first or that the ship is there.
  if (voyage !== null && (voyage.before !== null || voyage.here)) return null;
  return `To be finished at ${finishedAt(world, favour.patron)}.`;
}

export const debtListWords = (world: World, shownAs: string, debt: number, port: string) =>
  `You owe ${shownAs} ${silverWords(debt)}. It can be paid only in ${portName(world, port)}.`;

// --- The market ---

export const breakWarningWords = (shownAs: readonly string[]) =>
  `\u26a0 Buying or selling goods here breaks your word to ${listWords(shownAs)}. Supplies, crew and repairs do not.`;

export function breakQuestionWords(world: World, way: 'buy' | 'sell', count: number, good: string, shownAs: readonly string[]): string {
  return `${way === 'buy' ? 'Buy' : 'Sell'} ${units(count, goodName(world, good))} here? It breaks your word to ${listWords(shownAs)}: `
    + `the favour fails and your standing falls by ${world.patrons.failStanding}.`;
}

// --- Help ---

export function patronHelp(world: World): readonly { heading: string; lines: string[] }[] {
  const { patrons } = world;
  return [
    {
      heading: 'Standing',
      lines: [
        `Each ruler counts you as a ${patrons.bands.map((band) => band.name).join(', ').replace(/, ([^,]+)$/, ' or $1')}. Higher standing brings envoys, the house\u2019s goods, better prices, a title, cheaper repairs and ships, and property.`,
        'Favours and gifts raise it. It falls if you fail a favour, do a favour for a rival of the house, or stay away from the port for more than a year.',
      ],
    },
    {
      heading: 'Favours',
      lines: [
        'Deliver: bring goods, bought in another port, to the house.',
        'The house\u2019s goods: take them aboard, sell them, and bring back the sum named.',
        'Envoy: carry a party to another port and bring back the reply.',
        'Stay away: do not buy or sell goods at a rival port until the time named.',
        'A great favour, asked of the Favoured, is far larger and counts for more.',
        `You may hold ${patrons.maxFavoursHeld} favours at once, and one for each house.`,
      ],
    },
    {
      heading: 'Debts',
      lines: ['If the house\u2019s goods are not paid for by the last day, the sum becomes a debt. That house hears nothing but payment until it is paid.'],
    },
  ];
}

