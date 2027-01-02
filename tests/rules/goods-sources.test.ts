// Where goods come from: a good is sold only in the ports it comes from, and bought everywhere.
// And the saves written before that was so.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildWorld, checkInvariants, dispatch, favourRowProblems, fromSave, hashState, legalCommands, mostBuyable, offerFault,
  fairSuppliers, type GoodsAsk,
  restingMarkets, freshMeetings, rumourOrder, suppliers, tavernRumour, toSave, type Errand, type GameState, type World,
} from '../../src/sim';
import { outsideOfferFault } from '../../tools/career-runs/checks';
import { priceRanks } from '../../src/ui/ledger-marks';
import { eventWords } from '../../src/ui/sailing-words';
import { newState, rawData, travelled } from './helpers';
import { fixedPatrons, fixedWorld } from './fixed-data';

const world = fixedWorld();
const at = (port: string) => ({ kind: 'port', port }) as const;
const sells = (w: World, port: string, good: string) =>
  w.economy.markets.find((row) => row.port === port && row.good === good)!.sells;

/** A rich captain lying in a port. */
function game(port: string, silver = 1_000_000): GameState {
  return Object.assign(travelled(world, newState(world, 1)), { place: at(port), silver });
}

describe('buying and selling', () => {
  it('refuses to buy a good where it is not sold, naming it, and changes nothing', () => {
    for (const port of world.ports) {
      for (const good of world.goods.filter((each) => !sells(world, port.id, each.id))) {
        const state = game(port.id);
        const before = hashState(state);
        const result = dispatch(state, { type: 'buy', good: good.id, quantity: 1 }, world);
        expect(result, `${good.id} at ${port.id}`).toEqual({ ok: false, reason: `This port does not sell ${good.name.toLowerCase()}.` });
        expect(hashState(state)).toBe(before);
      }
    }
  });

  it('gives that reason ahead of the others', () => {
    const state = game('aden', 0);
    const result = dispatch(state, { type: 'buy', good: 'ivory', quantity: 1_000_000 }, world);
    expect(result).toEqual({ ok: false, reason: 'This port does not sell ivory.' });
  });

  it('lets a good be bought where it is sold', () => {
    expect(dispatch(game('kilwa'), { type: 'buy', good: 'ivory', quantity: 1 }, world).ok).toBe(true);
  });

  it('says none can be bought, and lists no such purchase', () => {
    const state = game('aden');
    expect(mostBuyable(world, state, 'ivory')).toBe(0);
    expect(mostBuyable(world, state, 'horses')).toBeGreaterThan(0);
    const listed = legalCommands(state, world).flatMap((command) => (command.type === 'buy' ? [command.good] : []));
    expect(listed).toEqual(world.goods.filter((good) => sells(world, 'aden', good.id)).map((good) => good.id));
  });

  it('lets any good be sold where it is not sold', () => {
    for (const port of world.ports) {
      for (const good of world.goods.filter((each) => !sells(world, port.id, each.id))) {
        const state = game(port.id, 0);
        state.cargo[good.id] = 1;
        state.cargoFrom[good.id] = { unknown: 1 };
        const result = dispatch(state, { type: 'sell', good: good.id, quantity: 1 }, world);
        expect(result.ok, `${good.id} at ${port.id}`).toBe(true);
        expect(state.silver).toBeGreaterThan(0);
      }
    }
  });

  it('marks as cheapest to buy only a port that sells the good', () => {
    const entry = (buy: number) => ({ arrived: 0, day: 0, before: null, prices: { ivory: { buy, sell: buy } } });
    const ledger = { aden: entry(10), kilwa: entry(90), mombasa: entry(80) };
    const cheapest = (of: typeof ledger | { aden: ReturnType<typeof entry>; kilwa: ReturnType<typeof entry> }) =>
      priceRanks(of, 'ivory', 'buy', null, (port) => sells(world, port, 'ivory')).filter((each) => each.best).map((each) => each.port);
    expect(cheapest(ledger)).toEqual(['mombasa']);
    expect(cheapest({ aden: entry(10), kilwa: entry(90) })).toEqual([]);
  });
});

describe('the tavern’s rumor', () => {
  it('never speaks of a good that cannot be bought where it is told', () => {
    let heard = 0;
    for (const port of world.ports) {
      for (let seed = 1; seed <= 20; seed += 1) {
        const state = Object.assign(game(port.id), { seed });
        const rumour = tavernRumour(world, state);
        if (rumour === null) continue;
        heard += 1;
        expect(sells(world, port.id, rumour.good), `${rumour.good} told in ${port.id}`).toBe(true);
        expect(rumourOrder(world, seed, port.id, 0)).toContain(rumour.port);
      }
    }
    expect(heard).toBeGreaterThan(100);
  });
});

/** The patrons' rows with one more for Calicut or another, as the data check sees them. */
function withRow(patron: string, row: { kind: 'deliver' | 'houseGoods'; good: string }): World {
  const patrons = world.patrons.patrons.map((each) => (each.id === patron
    ? { ...each, favours: [...each.favours, { ...row, deadline: 'thisSeason' as const }] }
    : each));
  return { ...world, patrons: { ...world.patrons, patrons } };
}

const terms = { firstDay: null, lastDay: 100, deadline: 'thisSeason', change: 'spring-turn', great: false } as const;

describe('favors', () => {
  it('has as suppliers only ports that sell the good', () => {
    for (const patron of world.patrons.patrons) {
      for (const good of world.goods) {
        for (const port of suppliers(world, patron, good.id)) expect(sells(world, port, good.id), `${good.id} from ${port}`).toBe(true);
      }
    }
    // Muscat asks less for cotton cloth than Kilwa does, and sells none.
    expect(suppliers(world, { port: 'kilwa' }, 'cotton-cloth')).toEqual(['cambay', 'goa']);
  });

  it('never asks for a delivery of a good the patron’s own port sells', () => {
    const offer: Errand = { ...terms, patron: 'colombo', kind: 'deliver', good: 'rice', units: 5, payment: 1 };
    expect(offerFault(world, game('colombo'), offer)).toBe('the patron’s own port sells the good');
    expect(favourRowProblems(withRow('colombo', { kind: 'deliver', good: 'rice' })).map((each) => each.message))
      .toContain('port "colombo" sells "rice" itself');
  });

  it('puts aboard only a house’s goods that its port sells', () => {
    const offer: Errand = { ...terms, patron: 'aden', kind: 'houseGoods', good: 'ivory', units: 5, sum: 1 };
    const state = game('aden');
    state.patrons['aden']!.standing = 60;
    expect(offerFault(world, state, offer)).toBe('the patron’s port does not sell the good');
    expect(favourRowProblems(withRow('aden', { kind: 'houseGoods', good: 'ivory' })).map((each) => each.message))
      .toContain('port "aden" does not sell "ivory"');
  });

  it('refuses data with a row that could break either rule', () => {
    const files = rawData();
    const patrons = fixedPatrons();
    patrons.patrons.find((each) => each.id === 'colombo')!.favours.push({ kind: 'deliver', good: 'rice', deadline: 'thisSeason' });
    files['patrons.json'] = patrons;
    const built = buildWorld(files);
    expect(built.ok ? [] : built.problems.join('\n')).toContain('sells "rice" itself');
  });
});

/** Written by the game as it was before goods had sources: see the test that loads it. */
const OLD = readFileSync(new URL('./fixtures/save-before-goods-sources.json', import.meta.url), 'utf8');

interface Document {
  version: number;
  summary: unknown;
  state: GameState;
  checksum: string;
}

/** The old save changed on purpose, its checksum made right again. */
function altered(change: (state: GameState) => void): string {
  const document = JSON.parse(OLD) as Document;
  change(document.state);
  const { version, summary, state } = document;
  document.checksum = hashState({ version, summary, state });
  return JSON.stringify(document);
}

function loaded(text: string) {
  const result = fromSave(world, text);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(world, result.state)).toEqual([]);
  return result;
}

/** A game as the fixtures hold it, its four steps to a day made today's and nothing at sea. */
const asNow = (old: GameState): GameState =>
  Object.assign(structuredClone(old), { step: old.step * (world.config.stepsPerDay / 4), meetings: freshMeetings() });

describe('a save written before goods had sources', () => {
  const written = (JSON.parse(OLD) as Document).state;

  it('drops the delivery of a good its patron’s port now sells, at no cost, and says so', () => {
    expect(written.favours.map((favour) => favour.patron)).toEqual(['colombo', 'cochin']);
    const { state, events } = loaded(OLD);
    expect(state.favours).toEqual([written.favours[1]]);
    expect(events.map((event) => eventWords(event).text))
      .toEqual(['The favor for the King of Kotte no longer stands and is withdrawn.']);
    expect(state.patrons).toEqual(written.patrons);
    expect(state.silver).toBe(written.silver);
    expect(state.cargo).toEqual(written.cargo);
  });

  it('says nothing more once saved again', () => {
    const again = loaded(toSave(world, loaded(OLD).state));
    expect(again.events).toEqual([]);
    expect(again.state.favours).toEqual([written.favours[1]]);
  });

  it('plays a day and a sale', () => {
    const { state } = loaded(OLD);
    expect(dispatch(state, { type: 'sleep' }, world).ok).toBe(true);
    const silver = state.silver;
    expect(dispatch(state, { type: 'sell', good: 'ivory', quantity: 1 }, world).ok).toBe(true);
    expect(state.silver).toBeGreaterThan(silver);
    expect(checkInvariants(world, state)).toEqual([]);
  });

  it('withdraws an offer standing that could no longer be made, and no other', () => {
    let kept: unknown;
    const text = altered((state) => {
      // An offer as the rules now make it, at Mombasa; and one of a good that Aden itself sells.
      const there: GameState = Object.assign(asNow(state), { place: at('mombasa'), course: null });
      expect(dispatch(there, { type: 'askAudience' }, world).ok).toBe(true);
      kept = there.patrons['mombasa']!.offer;
      expect(kept).not.toBeNull();
      Object.assign(state.patrons['mombasa']!, { offer: kept, offerUntil: there.patrons['mombasa']!.offerUntil });
      Object.assign(state.patrons['aden']!, {
        offer: { ...terms, patron: 'aden', kind: 'deliver', good: 'frankincense', units: 5, payment: 100, acceptBy: 29 },
        offerUntil: 30,
      });
    });
    const { state } = loaded(text);
    expect(state.patrons['aden']).toMatchObject({ offer: null, offerUntil: null });
    expect(state.patrons['mombasa']!.offer).toEqual(kept);
  });

  it('leaves a house’s goods owed, an envoy and a promise to stay away as they were', () => {
    const base = { firstDay: null, lastDay: 100, deadline: 'thisSeason' as const, change: 'spring-turn', great: false, acceptedDay: 0 };
    // Kilwa sells no horses: goods already aboard are owed all the same.
    const held = [
      { ...base, id: 1, patron: 'kilwa', kind: 'houseGoods' as const, good: 'horses', units: 1, sum: 900, calledElsewhere: true },
      { ...base, id: 3, patron: 'malindi', kind: 'envoy' as const, port: 'cochin', payment: 400, party: 'ashore' as const },
      { ...base, id: 4, patron: 'aden', kind: 'stayAway' as const, port: 'hormuz' },
    ];
    const text = altered((state) => {
      state.favours = structuredClone(held);
      state.nextFavourId = 5;
    });
    const { state, events } = loaded(text);
    expect(state.favours).toEqual(held);
    expect(events).toEqual([]);
  });
});

/** Written by the old rules too: a delivery held, and one on offer, that only time now rules out. */
const TOO_FAR = readFileSync(new URL('./fixtures/save-before-goods-sources-too-far.json', import.meta.url), 'utf8');

describe('a delivery that can no longer be done in time', () => {
  const written = (JSON.parse(TOO_FAR) as Document).state;

  it('is one whose sources are too far, and nothing else is wrong with it', () => {
    const [held] = written.favours;
    const offer = written.patrons['mombasa']!.offer!;
    expect([held!.patron, held!.kind, offer.kind]).toEqual(['kilwa', 'deliver', 'deliver']);
    for (const [port, good] of [['kilwa', 'cotton-cloth'], ['mombasa', 'cotton-cloth']] as const) {
      expect(sells(world, port, good)).toBe(false);
      expect(suppliers(world, { port }, good).length).toBeGreaterThanOrEqual(2);
    }
    expect(held!.lastDay).toBeGreaterThanOrEqual(Math.floor(written.step / 4));
    expect(offerFault(world, asNow(written), offer)).toMatch(/reached and back in time/);
  });

  it('is dropped or withdrawn from an old save, at no cost', () => {
    const { state, events } = loaded(TOO_FAR);
    expect(state.favours).toEqual([]);
    expect(events.map((event) => eventWords(event).text))
      .toEqual(['The favor for the Emir of Kilwa no longer stands and is withdrawn.']);
    expect(state.patrons['mombasa']).toMatchObject({ offer: null, offerUntil: null });
    expect(state.patrons['kilwa']).toEqual(written.patrons['kilwa']);
    expect([state.silver, state.cargo]).toEqual([written.silver, written.cargo]);
  });

  it('is kept when enough of the goods are aboard and there is time to sail home', () => {
    const text = altered((state) => {
      Object.assign(state, structuredClone(written));
      state.cargo['cotton-cloth'] = 16;
      state.cargoFrom['cotton-cloth'] = { cambay: 16 };
    });
    const { state, events } = loaded(text);
    expect(state.favours).toEqual(written.favours);
    expect(events).toEqual([]);
  });

  it('is dropped all the same when no port sells the good', () => {
    const none: World = {
      ...world,
      economy: { ...world.economy, markets: world.economy.markets.map((row) => (row.good === 'cotton-cloth' ? { ...row, sells: false } : row)) },
    };
    const text = altered((state) => {
      Object.assign(state, structuredClone(written));
      state.cargo['cotton-cloth'] = 16;
      state.cargoFrom['cotton-cloth'] = { cambay: 16 };
    });
    const result = fromSave(none, text);
    expect(result.ok && [result.state.favours, result.events.length]).toEqual([[], 1]);
  });
});

describe('a save written under the rules of sources', () => {
  const marked = (text: string) => (JSON.parse(text) as { goodsSources?: boolean }).goodsSources;

  it('is marked as such, every time one is written', () => {
    expect([marked(OLD), marked(TOO_FAR)]).toEqual([undefined, undefined]);
    for (const state of [newState(world, 1), loaded(OLD).state, loaded(TOO_FAR).state, game('aden')]) {
      expect(marked(toSave(world, state))).toBe(true);
    }
  });

  it('is loaded as it was left, a late delivery and a stale offer with it', () => {
    const written = (JSON.parse(TOO_FAR) as Document).state;
    // What a save gained since the fixture was written, as loading it gives it.
    const { heading, departed, departureUnknown, seen, settlements } = loaded(TOO_FAR).state;
    const late = { ...asNow(written), heading, departed, departureUnknown, seen, settlements };
    const text = toSave(world, late);
    const { state, events } = loaded(text);
    expect(events).toEqual([]);
    expect(state.favours).toEqual(written.favours);
    expect(state.patrons).toEqual(written.patrons);
  });
});

describe('the markets of a loaded save', () => {
  const marked = (text: string) => loaded(text).state.markets;

  it.each([['the old save', OLD], ['the save with a delivery too far', TOO_FAR]])(
    'are all at rest after %s, written before goods had sources', (_, text) => {
      expect((JSON.parse(text) as Document).state.markets).not.toEqual(restingMarkets(world));
      expect(marked(text)).toEqual(restingMarkets(world));
    },
  );

  it('are as they were left in a save written since', () => {
    const state = loaded(OLD).state;
    state.markets['aden']!['pearls'] = 1;
    state.markets['goa']!['pepper'] = 500;
    const written = structuredClone(state.markets);
    expect(marked(toSave(world, state))).toEqual(written);
  });
});

describe('how many suppliers must be in reach', () => {
  const one: World = { ...world, patrons: { ...world.patrons, minSuppliersInReach: 1 } };
  /** Ivory for Cochin on 11 November: of the four ports that sell it, only Mogadishu serves. */
  const there = () => Object.assign(game('cochin'), { step: 10 * world.config.stepsPerDay });
  const ivoryOnly = (of: World): World => ({
    ...of,
    patrons: {
      ...of.patrons,
      patrons: of.patrons.patrons.map((each) => (each.id === 'cochin'
        ? { ...each, favours: [{ kind: 'deliver' as const, good: 'ivory', deadline: 'roundTrip' as const }] }
        : each)),
    },
  });
  const drawn = (of: World) => {
    const state = there();
    expect(dispatch(state, { type: 'askAudience' }, ivoryOnly(of)).ok).toBe(true);
    return { state, offer: state.patrons['cochin']!.offer };
  };

  it('is what the data says: with one, a delivery that one alone can bring is offered', () => {
    expect(drawn(world).offer).toBeNull();
    const { state, offer } = drawn(one);
    expect(offer).toMatchObject({ kind: 'deliver', good: 'ivory' });
    expect(offer!.acceptBy).toBeGreaterThanOrEqual(10);
    expect(fairSuppliers(one, state, offer as GoodsAsk)).toEqual(['mogadishu']);
    expect(offerFault(ivoryOnly(one), state, offer!)).toBeNull();
    expect(outsideOfferFault(ivoryOnly(one), state, offer!)).toBeNull();
    expect(offerFault(ivoryOnly(world), state, offer!)).toMatch(/too few suppliers can be reached and back in time/);
    // The check from outside asks nothing of the hold, so it is put to it with a nearer last day.
    let lastDay = offer!.lastDay;
    while (outsideOfferFault(ivoryOnly(world), state, { ...offer!, lastDay: lastDay - 1 }) === null) lastDay -= 1;
    const nearer = { ...offer!, lastDay: lastDay - 1 };
    expect(outsideOfferFault(ivoryOnly(world), state, nearer)).toMatch(/^too few ports serve the errand in time \(1 of 4, 2 wanted\)/);
    expect(outsideOfferFault(ivoryOnly(one), state, nearer)).toBeNull();
  });

  it('leaves two ports the least that must sell the good', () => {
    const { state, offer } = drawn(one);
    const lone: World = {
      ...one,
      economy: {
        ...one.economy,
        markets: one.economy.markets.map((row) => (row.good === 'ivory' && row.port !== 'mogadishu' ? { ...row, sells: false } : row)),
      },
    };
    expect(offerFault(lone, state, offer!)).toBe('fewer than two ports supply the good');
    expect(outsideOfferFault(lone, state, offer!)).toBe('fewer than two ports serve the errand (1)');
  });
});
