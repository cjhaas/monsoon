import { describe, expect, it } from 'vitest';
import {
  applyFavourStanding, buildWorld, checkInvariants, dispatch, fromSave, hashState, legalCommands, newGame, standingBand,
  toDayNumber, toSave, type Command, type GameState, type SimEvent,
} from '../../src/sim';
import { newState, rawData, testWorld, travelled } from './helpers';
import { fixedPatrons, fixedWorld } from './fixed-data';

const world = fixedWorld();
const { stepsPerDay } = world.config;

const at = (port: string) => ({ kind: 'port', port }) as const;
const atSea = { kind: 'sea', position: { longitude: 65, latitude: 10 } } as const;
const today = (state: GameState) => Math.floor(state.step / stepsPerDay);

function game(changes: Partial<GameState> = {}): GameState {
  return Object.assign(travelled(world, newState(world, 1)), changes);
}

/** Puts the standing with a patron where a test wants it, the highest band held to match unless given. */
function stand(state: GameState, id: string, standing: number, highestBand = standingBand(world, standing).id): void {
  Object.assign(state.patrons[id]!, { standing, highestBand });
}

const standingWith = (state: GameState, id: string) => state.patrons[id]!.standing;

function accepted(state: GameState, command: Command): SimEvent[] {
  const result = dispatch(state, command, world);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(world, state)).toEqual([]);
  return result.events;
}

function refused(state: GameState, command: unknown): string {
  const before = hashState(state);
  const result = dispatch(state, command, world);
  if (result.ok) throw new Error('the command was done');
  expect(hashState(state)).toBe(before);
  return result.reason;
}

const gift = { type: 'giveGift', patron: 'calicut' } as const;
const bandEvent = (type: 'bandGained' | 'bandLost', patron: string, band: string) =>
  expect.objectContaining({ type, patron, band });

describe('the bands', () => {
  it.each<[number, string]>([
    [0, 'stranger'], [19, 'stranger'], [20, 'known'], [39, 'known'], [40, 'trusted'], [59, 'trusted'],
    [60, 'favoured'], [79, 'favoured'], [80, 'house'], [100, 'house'],
  ])('put a standing of %i in %s', (standing, band) => {
    expect(standingBand(world, standing).id).toBe(band);
  });
});

describe('a new game', () => {
  it('stands the captain at the start port’s patron, and a stranger to the rest', () => {
    const state = game();
    for (const { id } of world.patrons.patrons) {
      const home = id === 'calicut';
      expect(state.patrons[id], id).toEqual({
        standing: home ? 20 : 0, highestBand: home ? 'known' : 'stranger', lastCallDay: home ? 0 : null, giftYear: 1480,
        giftsGiven: 0, offer: null, offerUntil: null, favoursDone: 0, greatFavoursDone: 0, favoursFailed: 0, debt: 0,
        title: false, property: [],
      });
    }
    expect(Object.keys(state.patrons)).toHaveLength(9);
  });

  it('gives no standing to anyone from a port with no patron', () => {
    const started = newGame(world, 1, 'goa');
    if (!started.ok) throw new Error(started.reason);
    expect(Object.values(started.state.patrons).map((entry) => entry.standing)).toEqual(Array(9).fill(0));
  });
});

describe('a gift', () => {
  it('costs silver and raises standing, with no time passing', () => {
    const state = game({ silver: 500 });
    expect(accepted(state, gift)).toEqual([]);
    expect([state.silver, standingWith(state, 'calicut'), state.step]).toEqual([0, 22, 0]);
    expect(state.patrons.calicut!.giftsGiven).toBe(1);
  });

  it('moves no rival or ally', () => {
    const state = game({ silver: 500 });
    stand(state, 'cochin', 30);
    stand(state, 'cambay', 30);
    accepted(state, gift);
    expect([standingWith(state, 'cochin'), standingWith(state, 'cambay')]).toEqual([30, 30]);
  });

  it('says when a band is reached', () => {
    const state = game({ silver: 500 });
    stand(state, 'calicut', 39);
    expect(accepted(state, gift)).toEqual([bandEvent('bandGained', 'calicut', 'trusted')]);
    expect(state.patrons.calicut!.highestBand).toBe('trusted');
  });

  it('may be given twice in a calendar year, and again once the year turns', () => {
    const newYear = toDayNumber({ year: 1481, month: 1, day: 1 }, world.config.startDate);
    const state = game({ silver: 10_000 });
    accepted(state, gift);
    accepted(state, gift);
    expect(refused(state, gift)).toMatch(/No more gifts to the Shahbandar of Calicut can be given this year/);
    state.step = (newYear - 1) * stepsPerDay;
    expect(refused(state, gift)).toMatch(/this year/);
    state.step = newYear * stepsPerDay;
    accepted(state, gift);
    expect(state.patrons.calicut).toMatchObject({ standing: 26, giftYear: 1481, giftsGiven: 1 });
    accepted(state, gift);
    expect(refused(state, gift)).toMatch(/this year/);
  });

  it('stops at the top of the Trusted band', () => {
    const state = game({ silver: 10_000 });
    stand(state, 'calicut', 58);
    accepted(state, gift);
    expect(standingWith(state, 'calicut')).toBe(59);
    expect(refused(state, gift)).toBe('Gifts can raise your standing with the Shahbandar of Calicut no further.');
  });

  it('is refused above the ceiling, and lowers nothing', () => {
    const state = game();
    stand(state, 'calicut', 70);
    expect(refused(state, gift)).toMatch(/no further/);
  });

  it.each<[string, () => GameState, string, RegExp]>([
    ['to nobody', () => game(), 'lisbon', /^There is no patron called "lisbon"\.$/],
    ['in another port', () => game({ place: at('goa') }), 'calicut', /^A gift to the Shahbandar of Calicut can be given only in Calicut\.$/],
    ['at sea', () => game({ place: atSea }), 'calicut', /only in Calicut/],
    ['one silver short', () => game({ silver: 499 }), 'calicut', /^There is not enough silver for a gift\.$/],
  ])('is refused %s', (_name, make, patron, reason) => {
    expect(refused(make(), { type: 'giveGift', patron })).toMatch(reason);
  });

  it('is listed exactly when it would be taken', () => {
    const gifts = (state: GameState) => legalCommands(state, world).filter((command) => command.type === 'giveGift');
    expect(gifts(game())).toEqual([gift]);
    expect(gifts(game({ silver: 499 }))).toEqual([]);
    expect(gifts(game({ place: at('goa') }))).toEqual([]);
    expect(gifts(game({ place: atSea }))).toEqual([]);
    const state = game();
    stand(state, 'calicut', 59);
    expect(gifts(state)).toEqual([]);
  });

  it('is kept by a save', () => {
    const state = game();
    accepted(state, gift);
    const loaded = fromSave(world, toSave(world, state));
    expect(loaded.ok && loaded.state.patrons).toEqual(state.patrons);
  });
});

describe('absence', () => {
  /** A rich captain lying in Goa, which has no patron, on day 0. */
  const away = (standing: number, highestBand?: string) => {
    const state = game({ place: at('goa'), silver: 1_000_000 });
    stand(state, 'calicut', standing, highestBand);
    return state;
  };
  /** Sleeps to the end of the day before `day`, so that `day` has begun. */
  const until = (state: GameState, day: number) => {
    const events: SimEvent[] = [];
    while (today(state) < day) events.push(...accepted(state, { type: 'sleep' }));
    return events.filter((event) => event.type === 'bandLost' || event.type === 'bandGained');
  };

  it('costs nothing for the days of grace, then a point for every further span', () => {
    const state = away(50);
    until(state, 394);
    expect(standingWith(state, 'calicut')).toBe(50);
    until(state, 395);
    expect(standingWith(state, 'calicut')).toBe(49);
    until(state, 424);
    expect(standingWith(state, 'calicut')).toBe(49);
    until(state, 425);
    expect(standingWith(state, 'calicut')).toBe(48);
  });

  it.each<[string, number, number]>([
    ['house', 85, 60],
    ['favoured', 70, 40],
    ['trusted', 50, 20],
    ['known', 30, 0],
    ['stranger', 10, 0],
  ])('after %s was held never takes standing under the band below', (band, standing, floor) => {
    const state = away(standing, band);
    until(state, 395 + 30 * 100);
    expect(standingWith(state, 'calicut')).toBe(floor);
    expect(state.patrons.calicut!.highestBand).toBe(band);
  }, 20_000);

  it('neither lowers nor raises a standing already under that floor', () => {
    const state = away(10, 'favoured');
    until(state, 500);
    expect(standingWith(state, 'calicut')).toBe(10);
  });

  it('costs nothing with a patron never called on', () => {
    const state = away(50);
    stand(state, 'aden', 50);
    expect(state.patrons.aden!.lastCallDay).toBeNull();
    until(state, 600);
    expect([standingWith(state, 'aden'), standingWith(state, 'calicut')]).toEqual([50, 43]);
  });

  it('is counted from the first call', () => {
    const state = away(20);
    stand(state, 'aden', 50);
    until(state, 100);
    state.place = at('aden');
    until(state, 101);
    state.place = at('goa');
    until(state, 101 + 394);
    expect(standingWith(state, 'aden')).toBe(50);
    until(state, 101 + 395);
    expect(standingWith(state, 'aden')).toBe(49);
  });

  it('says when a band is lost', () => {
    const state = away(40);
    expect(until(state, 394)).toEqual([]);
    expect(until(state, 395)).toEqual([bandEvent('bandLost', 'calicut', 'trusted')]);
  });

  it('is counted afresh from a day’s end spent in the port', () => {
    const state = away(50);
    until(state, 390);
    state.place = at('calicut');
    until(state, 391);
    expect(state.patrons.calicut!.lastCallDay).toBe(391);
    state.place = at('goa');
    until(state, 391 + 394);
    expect(standingWith(state, 'calicut')).toBe(50);
    until(state, 391 + 395);
    expect(standingWith(state, 'calicut')).toBe(49);
  });

  it('is counted afresh from an arrival, before any day ends there', () => {
    const state = away(50);
    until(state, 100);
    accepted(state, { type: 'setCourse', destination: at('calicut') });
    for (let steps = 0; state.place.kind !== 'port' || state.place.port !== 'calicut'; steps += 1) {
      if (steps > 1000) throw new Error('never arrived');
      accepted(state, { type: 'advanceTime', steps: 1 });
    }
    // An arrival on the stroke of midnight would be counted by the day's end anyway.
    expect(state.step % stepsPerDay).not.toBe(0);
    expect(state.patrons.calicut!.lastCallDay).toBe(today(state));
  });
});

describe('a favour’s standing', () => {
  const table = (state: GameState) => ['malindi', 'mombasa', 'kilwa', 'cochin'].map((id) => standingWith(state, id));
  const set = (values: [number, number, number, number]) => {
    const state = game();
    ['malindi', 'mombasa', 'kilwa', 'cochin'].forEach((id, index) => stand(state, id, values[index]!));
    return state;
  };
  const favour = (state: GameState, patron: string, gain: number) => {
    const events = applyFavourStanding(world, state, patron, gain);
    expect(checkInvariants(world, state)).toEqual([]);
    return events;
  };

  it('takes half from a hard rival and a fifth from a soft one, and gives a fifth to an ally', () => {
    const state = set([10, 30, 30, 30]);
    favour(state, 'malindi', 10);
    expect(table(state)).toEqual([20, 25, 28, 32]);
  });

  it('rounds each share toward nothing', () => {
    const state = set([10, 30, 30, 30]);
    favour(state, 'malindi', 9);
    expect(table(state)).toEqual([19, 26, 29, 31]);
    favour(state, 'malindi', 4);
    expect(table(state)).toEqual([23, 24, 29, 31]);
  });

  it('keeps every standing from 0 to 100', () => {
    const state = set([95, 3, 1, 99]);
    favour(state, 'malindi', 10);
    expect(table(state)).toEqual([100, 0, 0, 100]);
  });

  it('moves no one else when a favour fails', () => {
    const state = set([2, 30, 30, 30]);
    favour(state, 'malindi', -3);
    expect(table(state)).toEqual([0, 30, 30, 30]);
  });

  it('reports each band gained or lost, and remembers the highest', () => {
    const state = set([0, 62, 0, 0]);
    expect(favour(state, 'malindi', 65)).toEqual([
      bandEvent('bandGained', 'malindi', 'known'),
      bandEvent('bandGained', 'malindi', 'trusted'),
      bandEvent('bandGained', 'malindi', 'favoured'),
      // 62 less 32 is 30.
      bandEvent('bandLost', 'mombasa', 'favoured'),
      bandEvent('bandLost', 'mombasa', 'trusted'),
    ]);
    expect([state.patrons.malindi!.highestBand, state.patrons.mombasa!.highestBand]).toEqual(['favoured', 'favoured']);
  });

  it('is refused for an unknown patron or a part of a point, changing nothing', () => {
    const state = game();
    const before = hashState(state);
    expect(() => applyFavourStanding(world, state, 'lisbon', 5)).toThrow(/no patron/);
    expect(() => applyFavourStanding(world, state, 'malindi', 1.5)).toThrow(/whole numbers/);
    expect(hashState(state)).toBe(before);
  });
});

describe('the invariants of standing', () => {
  it.each<[string, (state: GameState) => void, RegExp]>([
    ['a patron left out', (s) => delete s.patrons.kilwa, /no standing with the patron "kilwa"/],
    ['a patron who is not', (s) => (s.patrons.lisbon = { ...s.patrons.kilwa! }), /no patron called "lisbon"/],
    ['standing under 0', (s) => (s.patrons.kilwa!.standing = -1), /standing with kilwa is -1/],
    ['standing over 100', (s) => (s.patrons.kilwa!.standing = 101), /at most 100/],
    ['part of a point', (s) => (s.patrons.kilwa!.standing = 0.5), /whole number/],
    ['an unknown band', (s) => (s.patrons.kilwa!.highestBand = 'king'), /no such band/],
    ['a call before the game', (s) => (s.patrons.kilwa!.lastCallDay = -1), /last call on kilwa/],
    ['a call not yet made', (s) => (s.patrons.kilwa!.lastCallDay = 1), /not yet come/],
    ['a gift before the game', (s) => (s.patrons.kilwa!.giftYear = 1479), /year of the last gift/],
    ['a gift in a year to come', (s) => (s.patrons.kilwa!.giftYear = 1481), /year of the last gift/],
    ['fewer than no gifts', (s) => (s.patrons.kilwa!.giftsGiven = -1), /gifts given to kilwa/],
  ])('report %s', (_name, spoil, fault) => {
    const state = game();
    spoil(state);
    expect(checkInvariants(world, state)).toEqual([expect.stringMatching(fault)]);
  });
});

describe('a save made before the data was retuned', () => {
  const reload = (state: GameState, w = world) => {
    const result = fromSave(w, toSave(w, state));
    if (!result.ok) throw new Error(result.reason);
    expect(checkInvariants(w, result.state)).toEqual([]);
    return result.state;
  };

  it('keeps more gifts in a year than are now allowed', () => {
    const state = game();
    state.patrons.calicut!.giftsGiven = 5;
    expect(reload(state).patrons.calicut!.giftsGiven).toBe(5);
  });

  it('has each highest band held raised to the band of the standing', () => {
    const state = game();
    stand(state, 'kilwa', 45, 'stranger');
    stand(state, 'aden', 10, 'favoured');
    expect(checkInvariants(world, state)).toEqual([]);
    const loaded = reload(state);
    expect(loaded.patrons.kilwa!.highestBand).toBe('trusted');
    // Never lowered.
    expect(loaded.patrons.aden!.highestBand).toBe('favoured');
  });

  it('is still refused for a band there is not', () => {
    const state = game();
    state.patrons.kilwa!.highestBand = 'king';
    const result = fromSave(world, toSave(world, state));
    expect(result.ok ? '' : result.reason).toMatch(/no such band/);
  });
});

type Raw = ReturnType<typeof fixedPatrons>;
type Spoil = (data: Raw & Record<string, unknown>) => void;

describe('broken patron data is refused, naming the file and field', () => {
  const problems = (spoil: Spoil) => {
    const data = fixedPatrons() as Raw & Record<string, unknown>;
    spoil(data);
    const result = buildWorld({ ...rawData(), 'patrons.json': data });
    return result.ok ? [] : result.problems;
  };
  const row = (data: Raw, index: number) => data.patrons[index] as unknown as Record<string, unknown>;

  it.each<[string, Spoil, string | RegExp]>([
    ['an unknown port', (d) => (d.patrons[0]!.port = 'lisbon'), 'patrons.json, row 1 (id "kilwa"), field port: unknown port id "lisbon"'],
    ['an unknown rival', (d) => (d.patrons[1]!.hardRivals = ['sofala']), 'patrons.json, row 2 (id "malindi"), field hardRivals[0]: unknown patron id "sofala"'],
    ['an unknown ally', (d) => (d.patrons[5]!.allies[1] = 'diu'), 'patrons.json, row 6 (id "cambay"), field allies[1]: unknown patron id "diu"'],
    ['a patron its own rival', (d) => (d.patrons[0]!.softRivals = ['kilwa']), 'patrons.json, row 1 (id "kilwa"), field softRivals[0]: a patron cannot list itself'],
    ['two patrons at one port', (d) => (d.patrons[1]!.port = 'kilwa'), 'patrons.json, row 2 (id "malindi"), field port: a second patron at port "kilwa"'],
    ['a duplicate id', (d) => (d.patrons[8]!.id = 'kilwa'), 'patrons.json, row 9 (id "kilwa"), field id: duplicate id "kilwa"'],
    ['bands not ascending', (d) => (d.bands[2]!.from = 20), 'patrons.json, field bands[2].from: must be above the band before'],
    ['a lowest band above 0', (d) => (d.bands[0]!.from = 1), 'patrons.json, field bands[0].from: the lowest band must start at 0'],
    ['four bands', (d) => (d.bands.pop(), (d.propertyBands.land = 'favoured')), /^patrons\.json, field bands: /],
    ['six bands', (d) => d.bands.push({ id: 'beloved', name: 'Beloved', from: 90 }), /^patrons\.json, field bands: /],
    ['two bands with one id', (d) => ((d.bands[3]!.id = 'known'), (d.greatFavourFromBand = 'house'), (d.favouredFromBand = 'house'), (d.propertyBands.compound = 'house')), 'patrons.json, field bands[3].id: duplicate id "known"'],
    ['an unknown ceiling band', (d) => (d.giftCeilingBand = 'loved'), 'patrons.json, field giftCeilingBand: unknown band id "loved"'],
    ['a negative price', (d) => (d.patrons[2]!.properties[0]!.price = -1), /^patrons\.json, row 3 \(id "mombasa"\), field properties\[0\]\.price: /],
    ['a missing field', (d) => delete row(d, 3).shownAs, /^patrons\.json, row 4 \(id "aden"\), field shownAs: /],
    ['an extra unknown field', (d) => (row(d, 4).army = 3), 'patrons.json, row 5 (id "hormuz"), field army: unknown field'],
    ['property tiers out of order', (d) => d.patrons[0]!.properties.reverse(), /^patrons\.json, row 1 \(id "kilwa"\), field properties: must be a house/],
    ...(['name', 'price', 'yield', 'prestige', 'tier', 'exposure'] as const).map((field): [string, (d: Raw) => void, RegExp] => [
      `a property without its ${field}`,
      (d) => delete (d.patrons[0]!.properties[1] as unknown as Record<string, unknown>)[field],
      new RegExp(`^patrons\\.json, row 1 \\(id "kilwa"\\), field properties(\\[1\\]\\.${field})?: `),
    ]),
    ['a title without its name', (d) => delete (d.patrons[0]!.title as unknown as Record<string, unknown>).name, /^patrons\.json, row 1 \(id "kilwa"\), field title\.name: /],
  ])('%s', (_name, spoil, message) => {
    expect(problems(spoil)).toEqual([typeof message === 'string' ? message : expect.stringMatching(message)]);
  });

  it('a missing file', () => {
    const files = rawData();
    delete files['patrons.json'];
    const result = buildWorld(files);
    expect(result.ok ? [] : result.problems).toEqual(['patrons.json: file is missing']);
  });
});

describe('the real patron data loads and is sane', () => {
  const real = testWorld().patrons;

  it('has the nine patrons of the design, with their ties', () => {
    expect(real.patrons.map(({ id, port, shownAs, hardRivals, softRivals, allies }) => [id, port, shownAs, hardRivals, softRivals, allies])).toEqual(
      fixedPatrons().patrons.map(({ id, port, shownAs, hardRivals, softRivals, allies }) => [id, port, shownAs, hardRivals, softRivals, allies]),
    );
  });

  it('prices property by the patron’s factor, dearer and worthier tier by tier', () => {
    const factors: Record<string, number> = { cochin: 0.6, calicut: 1.3, hormuz: 1.3 };
    for (const patron of real.patrons) {
      const factor = factors[patron.id] ?? 1;
      expect(patron.properties.map((row) => row.price), patron.id).toEqual([6000, 40000, 150000].map((price) => Math.round(price * factor)));
      expect(patron.properties.map((row) => row.yield), patron.id).toEqual([200, 1500, 6000].map((silver) => Math.round(silver * factor)));
      const [house, compound, land] = patron.properties.map((row) => row.prestige);
      expect(house! < compound! && compound! < land!, patron.id).toBe(true);
      expect(patron.title.prestige).toBe(3);
    }
  });
});
