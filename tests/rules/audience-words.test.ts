// The words of the patrons' screens, where they hold a choice.

import { describe, expect, it } from 'vitest';
import { comingChanges, giftCeiling, type DeadlineKind, type Favour, type FavourVoyage } from '../../src/sim';
import {
  betweenWords, closesWords, daysLeftWords, deadlineKindWords, deadlineWords, dueLabelWords, heldStateWords, listWords, nextLevel,
  lapseWords, MOST_STANDING, nothingWords, offerTerms, offerTiles, paidTile, patronHelp, spokenWords, standingHereWords, standingTile,
  doneHeading, taskWords, unbrokenDates, voyageWords, whereWords, debtWords, giftTakenWords, listedByWords,
} from '../../src/ui/audience-words';
import type { Offer } from '../../src/sim';
import { addEvent, eventWords, type LogEntry } from '../../src/ui/sailing-words';
import { fixedWorld } from './fixed-data';
import { newState, travelled } from './helpers';

const world = fixedWorld();
const terms = (deadline: DeadlineKind, change = 'spring-turn', firstDay: number | null = null) =>
  ({ deadline, change, firstDay, lastDay: 125 });

/** A ship in port on a day, by default after the days of these terms have come. */
const state = (day = 200, seed = 1) =>
  Object.assign(travelled(world, newState(world, seed)), { place: { kind: 'port', port: 'calicut' }, step: day * world.config.stepsPerDay });

describe('a deadline in words', () => {
  it.each<[DeadlineKind, string, string]>([
    ['beforeClose', 'closes:west-india', 'before the coast closes'],
    ['thisSeason', 'spring-turn', 'before the wind turns'],
    ['firstArrivals', 'autumn-turn', 'within 25 days of the turn'],
    ['firstArrivals', 'opens:west-india', 'within 25 days of the coast opening'],
    ['roundTrip', 'autumn-turn', 'by the turn after next'],
  ])('of kind %s after %s', (deadline, change, words) => {
    expect(deadlineKindWords(world, { deadline, change })).toBe(words);
  });

  const errand = (firstDay: number | null = null) =>
    ({ ...terms('thisSeason', 'spring-turn', firstDay), patron: 'aden', great: false, kind: 'stayAway', port: 'hormuz' }) as const;

  it('gives the date, the kind and the days left once the day is known', () => {
    const known = { ...errand(100), deadline: 'firstArrivals', change: 'autumn-turn' } as const;
    expect(deadlineWords(world, state(100), known)).toBe('By 6 March 1481, within 25 days of the turn: 25 days left.');
  });

  it('gives a span, and no true day, while the turn is still to come', () => {
    const at = state(0);
    const turn = comingChanges(world, at).find((change) => change.id === 'spring-turn')!;
    const words = deadlineWords(world, at, { ...errand(), lastDay: turn.day - 1 });
    expect(words).toMatch(/^Before the wind turns\. The last day is expected between .+ and .+ 1481: \d+ to \d+ days left\.$/);
  });

  it('says as much of the first of two days as tells them apart', () => {
    expect(betweenWords(world, { earliest: 153, latest: 169 })).toBe('3 and 19 April 1481');
    expect(betweenWords(world, { earliest: 148, latest: 160 })).toBe('29 March and 10 April 1481');
    expect(betweenWords(world, { earliest: 55, latest: 65 })).toBe('26 December 1480 and 5 January 1481');
  });

  it('counts the last day itself, and gives a span of days left', () => {
    const left = (earliest: number, latest: number) => daysLeftWords({ earliest, latest }, 10);
    expect([left(12, 12), left(11, 11), left(10, 10), left(12, 15), left(10, 13)])
      .toEqual(['2 days left', '1 day left', 'today is the last day', '2 to 5 days left', 'up to 3 days left']);
  });
});

describe('the audience’s words', () => {
  it('lists several', () => {
    expect(listWords(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it('says what the captain has here', () => {
    expect(standingHereWords(false, false, null)).toEqual([]);
    expect(standingHereWords(true, true, 'Patrician')).toEqual(['better prices', 'repairs and ships for less', 'the title Patrician']);
  });

  it('says why nothing is on offer', () => {
    expect(nothingWords(world, true, 30, 0)).toContain('while you hold a favor');
    expect(nothingWords(world, false, 30, 0)).toBe('Nothing is on offer. The house may have something new to ask from 1 December 1480.');
    expect(nothingWords(world, false, 30, 30)).toBe('Nothing is on offer.');
  });

  // Its day has come, so it is known.
  const envoy = {
    id: 1, acceptedDay: 0, patron: 'calicut', kind: 'envoy', port: 'colombo', payment: 400, party: 'aboard',
    firstDay: 0, lastDay: 100, deadline: 'firstArrivals', change: 'autumn-turn', great: false,
  } as const;
  const voyage = (more: Partial<FavourVoyage> = {}): FavourVoyage => ({
    ports: ['calicut'], here: false, before: null, days: 30, waiting: 0, fit: 'inTime', spare: 14, ...more,
  });
  const way = 'About 30 days from here by the usual winds';

  it('gives the days to spare as an expectation, by way of another port where there is one', () => {
    expect(voyageWords(world, state(50), envoy, voyage({ ports: ['colombo', 'calicut'] })))
      .toEqual({ text: `${way}, by way of Colombo. If the winds are as usual, some 14 days to spare.`, late: false });
  });

  it('warns of a close thing and of a voyage too long', () => {
    const said = (fit: 'tight' | 'maybe' | 'late') => voyageWords(world, state(50), envoy, voyage({ fit }));
    expect(said('tight')).toEqual({ text: `⚠ ${way}: it will be a close thing.`, late: true });
    expect(said('maybe')).toEqual({ text: `⚠ ${way}: it may not be done in time.`, late: true });
    expect(said('late')).toEqual({ text: `⚠ ${way}: it can no longer be done in time.`, late: true });
  });

  it('counts the days spent waiting for the coast among the days', () => {
    expect(voyageWords(world, state(50), envoy, voyage({ days: 166, waiting: 96 }))!.text).toBe(
      'About 166 days from here by the usual winds, 96 of them waiting for the coast to open. '
      + 'If the winds are as usual, some 14 days to spare.');
  });

  const rice = { ...envoy, kind: 'deliver', good: 'rice', units: 12 } as unknown as Favour;
  const short = (aboard: number, more: Partial<FavourVoyage> = {}) =>
    voyage({ before: { kind: 'goods', aboard, wanted: 12 }, ...more });

  it('says in words that none of the goods wanted is aboard, and what does not count', () => {
    const at = state(50);
    expect(heldStateWords(world, at, rice, 'calicut')).toBe('None is aboard yet.');
    at.cargo['rice'] = 2;
    at.cargoFrom['rice'] = { calicut: 2 };
    expect(heldStateWords(world, at, rice, 'calicut'))
      .toBe('None is aboard yet. 2 more aboard do not count: bought here.');
    at.cargoFrom['rice'] = { colombo: 2 };
    expect(heldStateWords(world, at, rice, 'calicut')).toBe('2 of the 12 are aboard.');
  });

  it('says how many of the goods count, and in the patron’s port where the rest must come from', () => {
    expect(voyageWords(world, state(50), rice, short(3, { here: true, days: 0 })))
      .toEqual({ text: '3 of the 12 are aboard. The rest must be bought in another port.', late: false });
    expect(voyageWords(world, state(50), rice, short(1, { here: true, days: 0 }))!.text).toContain('1 of the 12 is aboard.');
  });

  it('says that none is aboard yet where none is', () => {
    expect(voyageWords(world, state(50), rice, short(0, { here: true, days: 0 })))
      .toEqual({ text: 'None is aboard yet. They must be bought in another port.', late: false });
  });

  it('gives no line under the figures for a stay-away: the tiles and the last day say it all', () => {
    const away = { ...envoy, kind: 'stayAway', port: 'cochin' } as unknown as Favour;
    expect(voyageWords(world, state(50), away, null)).toBeNull();
    expect(whereWords(world, away, null)).toBeNull();
    expect(heldStateWords(world, state(50), away, 'calicut')).toBe('Kept so far. It ends by itself: there is nothing to hand in.');
  });

  it('leaves the sum for a house’s goods to the heading', () => {
    const goods = { ...envoy, kind: 'houseGoods', good: 'pepper', units: 4, sum: 400, calledElsewhere: false, firstDay: null } as unknown as Favour;
    expect(heldStateWords(world, state(50), goods, 'calicut')).toBeNull();
    expect(heldStateWords(world, state(50), { ...goods, calledElsewhere: true } as Favour, 'calicut'))
      .toBe('You have called at another port, so the house will take the sum.');
    // Before the first day the reason under the button speaks of the day, so the card says this.
    expect(heldStateWords(world, state(50), { ...goods, firstDay: 100 } as Favour, 'calicut'))
      .toBe('The house takes nothing until you have called at another port.');
  });

  it('leaves the figures of a debt and a gift to their buttons', () => {
    expect(debtWords('the Emir of Aden')).toBe(
      'You owe the Emir of Aden for goods of the house that were not paid for in time. Nothing else will be heard until it is paid.');
    expect(giftTakenWords('the Emir of Aden', 2)).toBe('Your gift is taken: your standing with the Emir of Aden has risen by 2.');
  });

  it('speaks of goods, not of supplies, where a captain is to stay away', () => {
    const away = { ...envoy, kind: 'stayAway', port: 'cochin' } as unknown as Favour;
    expect(taskWords(world, away)).toBe('Do not buy or sell goods at Cochin');
    expect(patronHelp(world).flatMap(({ lines }) => lines))
      .toContain('Stay away: do not buy or sell goods at a rival port until the time named.');
  });

  it('gives the way there from elsewhere for once the goods are aboard', () => {
    const to = 'Once the goods are aboard: about 30 days from here to Calicut by the usual winds';
    expect(voyageWords(world, state(50), rice, short(0))!.text)
      .toBe(`None is aboard yet. ${to}. If the winds are as usual, some 14 days to spare.`);
    expect(voyageWords(world, state(50), rice, short(3, { fit: 'tight' })))
      .toEqual({ text: `3 of the 12 are aboard. ⚠ ${to}: it will be a close thing.`, late: true });
    expect(voyageWords(world, state(50), rice, short(0, { fit: 'tight' })))
      .toEqual({ text: `None is aboard yet. ⚠ ${to}: it will be a close thing.`, late: true });
    expect(whereWords(world, rice, short(3))).toBeNull();
  });

  it('asks for a call elsewhere first, and gives no days to spare', () => {
    const goods = { ...envoy, kind: 'houseGoods', good: 'pepper', units: 4, sum: 400 } as unknown as Favour;
    const before = voyage({ here: true, days: 0, before: { kind: 'callElsewhere' } });
    expect(voyageWords(world, state(50), goods, before))
      .toEqual({ text: 'You must first call at another port, then bring the sum back to Calicut.', late: false });
    expect(whereWords(world, goods, before)).toBeNull();
  });

  it('says what stands in the way in the port where it is finished', () => {
    const here = (before: FavourVoyage['before']) => voyage({ here: true, days: 0, before });
    const goods = { ...envoy, kind: 'houseGoods', good: 'pepper', units: 4, sum: 1400 } as unknown as Favour;
    expect(voyageWords(world, state(50), goods, here({ kind: 'silver', wanted: 1400 })))
      .toEqual({ text: 'You are in Calicut, but have not the silver for the sum.', late: false });
    const early = { ...rice, firstDay: 100, lastDay: 125, deadline: 'firstArrivals', change: 'autumn-turn' } as Favour;
    // The first day itself is in the line above, with the last.
    expect(voyageWords(world, state(50), early, here({ kind: 'tooSoon' }))!.text).toBe('You are in Calicut, but it is too soon.');
    expect(listedByWords(world, state(50), early)).toMatch(/The house takes nothing before .+\.$/);
    expect(whereWords(world, early, here({ kind: 'tooSoon' }))).toBeNull();
  });

  it('warns that a house’s goods can no longer be sold abroad in time', () => {
    const goods = { ...envoy, kind: 'houseGoods', good: 'pepper', units: 4, sum: 400 } as unknown as Favour;
    const late = voyage({ here: true, days: 21, fit: 'late', spare: null, before: { kind: 'callElsewhere' } });
    expect(voyageWords(world, state(50), goods, late)).toEqual({
      text: 'You must first call at another port, then bring the sum back to Calicut. '
        + '⚠ About 21 days by way of the nearest other port and back, by the usual winds: it can no longer be done in time.',
      late: true,
    });
  });

  it('says the ship is there, or else where the favour is finished', () => {
    const there = voyage({ here: true, days: 0 });
    expect(voyageWords(world, state(50), rice, there)!.text).toBe('You are in the port where it is finished.');
    expect(whereWords(world, rice, there)).toBeNull();
    expect(whereWords(world, rice, voyage())).toBe('To be finished at Calicut.');
  });
});

describe('the help on patrons', () => {
  it('names the bands a ruler may count the captain as, and says what a debt is', () => {
    const said = Object.fromEntries(patronHelp(world).map(({ heading, lines }) => [heading, lines]));
    expect(said['Standing']![0]).toContain('Each ruler counts you as a Stranger, Known, Trusted, Favored or Of the house.');
    expect(said['Debts']).toEqual([
      'If the house’s goods are not paid for by the last day, the sum becomes a debt. That house hears nothing but payment until it is paid.',
    ]);
  });
});

describe('the news of favours', () => {
  const who = { patron: 'malindi', shownAs: 'the Sheikh of Malindi', favour: 1 };

  it('says which band has been lost', () => {
    expect(eventWords({ type: 'bandLost', patron: 'malindi', shownAs: who.shownAs, band: 'trusted', bandName: 'Trusted' } as never))
      .toEqual({ text: '⚠ Your standing with the Sheikh of Malindi has fallen below Trusted', loss: true });
  });

  it('names the port an envoy goes ashore at', () => {
    expect(eventWords({ type: 'envoyAshore', ...who, port: 'cochin' }).text)
      .toBe('The envoy of the Sheikh of Malindi has gone ashore at Cochin: the reply is aboard');
  });

  it('says what standing a failure lost', () => {
    expect(eventWords({ type: 'favourFailed', ...who, standing: 3 }).text).toContain('(standing −3)');
    expect(eventWords({ type: 'stayAwayBroken', ...who, port: 'mombasa', standing: 3 }).text).toContain('(standing −3)');
  });

  it('keeps no line for an audience itself', () => {
    const log: LogEntry[] = [];
    addEvent(log, 1, { type: 'audience', patron: 'malindi', shownAs: who.shownAs, offer: null, holding: false });
    expect(log).toEqual([]);
  });
});

describe('the offer as it is set out', () => {
  const offer = (more: object) => ({
    ...terms('roundTrip', 'autumn-turn'), patron: 'aden', great: false, acceptBy: 29, ...more,
  }) as Offer;
  const OFFERS = {
    deliver: offer({ kind: 'deliver', good: 'rice', units: 2, payment: 500 }),
    houseGoods: offer({ kind: 'houseGoods', good: 'pepper', units: 4, sum: 1400 }),
    envoy: offer({ kind: 'envoy', port: 'colombo', payment: 400 }),
    stayAway: offer({ kind: 'stayAway', port: 'hormuz' }),
  };

  it('has a spoken line for each kind, with the good or the port filled in', () => {
    expect(spokenWords(world, OFFERS.deliver)).toBe('Bring me rice from across the sea, and Aden will remember you.');
    expect(spokenWords(world, OFFERS.houseGoods)).toBe('Take the pepper of my house aboard, sell where you will, and bring me back the sum.');
    expect(spokenWords(world, OFFERS.envoy)).toBe('Carry my envoy to Colombo, and bring me back the reply.');
    expect(spokenWords(world, OFFERS.stayAway)).toBe('Buy nothing and sell nothing at Hormuz for a time, and I will not forget it.');
  });

  it('has three tiles for each kind, with its figures', () => {
    const figures = (made: Offer) => offerTiles(world, state(0), made).map((tile) => `${tile.label}: ${tile.figure}`);
    expect(figures(OFFERS.deliver).slice(0, 2)).toEqual(['Bring: 2 rice', 'Pays: 500 silver']);
    expect(figures(OFFERS.houseGoods).slice(0, 2)).toEqual(['Put aboard now: 4 pepper', 'Bring back: 1,400 silver']);
    expect(figures(OFFERS.envoy).slice(0, 2)).toEqual(['Carry an envoy to: Colombo', 'Pays: 400 silver']);
    expect(figures(OFFERS.stayAway).slice(0, 2)).toEqual(['Stay away from: Hormuz', 'Pays: No silver']);
    expect(offerTiles(world, state(0), OFFERS.envoy).map((tile) => tile.note).slice(0, 2))
      .toEqual(['and bring the reply back here', 'with the reply']);
    for (const made of Object.values(OFFERS)) {
      const [, , time] = offerTiles(world, state(0), made);
      expect(time).toEqual({ label: 'Time left', figure: expect.stringMatching(/^\d+ to \d+ days$/), note: 'by the turn after next' });
    }
  });

  it('keeps under the tiles what they do not say', () => {
    const terms = (made: Offer) => offerTerms(world, state(0), made).join(' ');
    expect(terms(OFFERS.deliver)).toBe('The goods must be bought in another port: what you buy here does not count.');
    expect(terms(OFFERS.houseGoods)).toContain('your standing here falls by');
    expect(terms(OFFERS.envoy)).toContain('eats and drinks as');
    expect(terms(OFFERS.stayAway)).toContain('One purchase or sale of goods there breaks your word.');
  });

  it('leaves the pay of a stay-away, and that nothing is handed in, to the tile', () => {
    const said = offerTerms(world, state(0), OFFERS.stayAway);
    expect(said[0]).toBe('One purchase or sale of goods there breaks your word. Keep it, and the favor ends by itself.');
    expect(said.join(' ')).not.toMatch(/hand|silver/i);
  });

  it('says under the tiles the first day goods are taken, which neither tiles nor strip give', () => {
    const early = { ...OFFERS.deliver, deadline: 'firstArrivals', change: 'autumn-turn', firstDay: 100 } as Offer;
    expect(offerTerms(world, state(50), early)[0]).toMatch(/^The house takes nothing before .+\.$/);
  });

  it('labels the points of the strip', () => {
    expect(closesWords(world, 29)).toBe('Offer closes 30 November');
    expect(dueLabelWords(world, { earliest: 39, latest: 39 })).toBe('Last day: 10 December 1480');
    expect(dueLabelWords(world, { earliest: 148, latest: 169 })).toBe('Last day: 29 March to 19 April 1481');
  });

  it('gives the day an offer closes to the strip, and says only of one with none that it will be withdrawn', () => {
    // The day is named where the offer stands to the day before the next may be made.
    const at = state(0);
    at.patrons['aden']!.offerUntil = 30;
    expect(lapseWords(at, OFFERS.deliver)).toBeNull();
    expect(lapseWords(at, { ...OFFERS.deliver, acceptBy: 17 })).toContain('will withdraw this offer');
  });

  it('allows no line to break inside a date', () => {
    expect(unbrokenDates('From 1 December 1480, or 3 and 19 April 1481; 12 units of 2 May.'))
      .toBe('From 1\u00a0December\u00a01480, or 3 and 19\u00a0April\u00a01481; 12 units of 2\u00a0May.');
  });
});

describe('the standing', () => {
  it('says what the next level brings and how it is reached, for every level', () => {
    expect(nextLevel(world, 'stranger')).toEqual({
      label: 'At Known you get', gets: ['Envoy errands to carry'], how: null,
    });
    expect(nextLevel(world, 'known')).toEqual({
      label: 'At Trusted you get',
      gets: ['House goods on trust', 'Better prices here', 'The right to buy a house'],
      how: null,
    });
    expect(nextLevel(world, 'trusted')).toEqual({
      label: 'At Favored you get',
      gets: ['A title', 'Repairs and ships for less', 'Great favors may be asked', 'The right to buy a compound'],
      how: null,
    });
    expect(nextLevel(world, 'favoured')).toEqual({
      label: 'Next, Of the house',
      gets: ['You may buy land, once you have done a great favor here'],
      how: null,
    });
    expect(nextLevel(world, 'house')).toEqual({
      label: 'The highest standing', gets: [],
      how: 'Stay away more than a year and it will begin to slip.',
    });
  });

  it('ends the top level where the game ends standing', () => {
    // With the last band named for gifts, the gifts\u2019 ceiling is the most standing there is.
    const top = world.patrons.bands.at(-1)!.id;
    expect(giftCeiling({ ...world, patrons: { ...world.patrons, giftCeilingBand: top } })).toBe(MOST_STANDING);
  });

  it('gives the tiles of a favour done', () => {
    expect(paidTile(2762, undefined, false)).toEqual({ label: 'You were paid', figure: '+2,762 silver', note: 'for the lot' });
    expect(paidTile(400, undefined, true).note).toBe('for the reply');
    expect(paidTile(0, 400, false)).toEqual({ label: 'You paid', figure: '\u2212400 silver', note: 'for the goods' });
    expect(standingTile(world, 25, 31)).toEqual({ label: 'Your standing', figure: '+6', note: 'still Known; Trusted is the next step' });
    expect(standingTile(world, 36, 42).note).toBe('Favored is the next step');
    expect(standingTile(world, 76, 82).note).toBe('The highest there is');
    expect(doneHeading('the Emir of Aden', false)).toBe('The favor for the Emir of Aden is done');
    expect(doneHeading('the Emir of Aden', true)).toBe('The reply is delivered to the Emir of Aden');
    expect(standingTile(world, 85, 91).note).toBe('still Of the house, the highest there is');
  });
});
