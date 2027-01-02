// Things at sea: the clock's finer steps and the watch, sails, pirates, squalls and reefs.

import { describe, expect, it } from 'vitest';
import {
  anchorageOf, appear, caughtQuote, checkInvariants, dayNumber, dispatch, distanceKm, fromSave, hashState, knownReefs,
  legalCommands, meetingsStep, onWatch, pirateSpeed, portRoute, reefDistanceKm, SAVE_VERSION, see, settlementAnchorage,
  shipPosition, speedKmPerDay, thingsInSight, toSave, wayRound, windAt,
  type Command, type GameState, type Pirates, type Position, type SimEvent, type Thing, type World,
} from '../../src/sim';
import { meetingFaults } from '../../tools/career-runs/checks';
import { calm, newState, realWorld, travelled } from './helpers';

const real = realWorld();
/** Nothing appears by chance, and the reefs are where the data puts them. */
const world: World = { ...calm(real), reefs: real.reefs };
const spd = world.config.stepsPerDay;
const KM_PER_DEGREE = (6371 * Math.PI) / 180;
const HERE = { longitude: 68, latitude: 11 };
/** A day of the north-east monsoon, well past the first days without pirates. */
const FAIR = 420;

const away = (east: number, north: number, from: Position = HERE): Position => ({
  longitude: from.longitude + east / (KM_PER_DEGREE * Math.cos((from.latitude * Math.PI) / 180)),
  latitude: from.latitude + north / KM_PER_DEGREE,
});

type New = Thing extends infer T ? (T extends Thing ? Omit<T, 'id'> : never) : never;
const trader = (position: Position, known = false): New => ({ kind: 'trader', position, sighted: true, heading: 0, known });
const pirates = (position: Position, over: Partial<Pirates> = {}): New =>
  ({ kind: 'pirates', position, sighted: true, heading: 0, known: false, men: 20, chasedFrom: null, gaveUp: false, ...over });
const squall = (position: Position, ends = 1_000_000): New => ({ kind: 'squall', position, sighted: true, ends });

function put(state: GameState, ...things: New[]): GameState {
  for (const thing of things) state.meetings.things.push({ ...thing, id: state.meetings.next++ } as Thing);
  return state;
}

function send(w: World, state: GameState, command: Command): SimEvent[] {
  const result = dispatch(state, command, w);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(w, state)).toEqual([]);
  return result.events;
}

/** At sea, hove to. */
function at(position: Position = HERE, day = FAIR, seed = 1): GameState {
  const state = travelled(world, newState(world, seed));
  state.place = { kind: 'sea', position: { ...position } };
  state.departed = { port: 'calicut', day: 0 };
  state.step = day * spd;
  return state;
}

function holding(heading: number, position: Position = HERE, day = FAIR): GameState {
  const state = at(position, day);
  send(world, state, { type: 'steer', heading });
  return state;
}

const oneDay = { type: 'advanceTime', steps: spd } as const;

describe('the finer steps', () => {
  it('loads a save of four steps a day at the same date and place, and ends the day where it did', () => {
    const state = holding(250);
    state.step = FAIR * spd + spd / 2;
    const old = structuredClone(state) as unknown as Record<string, unknown>;
    delete old['meetings'];
    old['step'] = state.step / (spd / 4);
    const body = { version: 11, summary: { port: 'calicut', day: FAIR, silver: state.silver }, state: old };
    const loaded = fromSave(world, JSON.stringify({ format: 'monsoon-save', ...body, goodsSources: true, checksum: hashState(body) }));
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(SAVE_VERSION).toBe(12);
    expect(loaded.state.step).toBe(state.step);
    expect(dayNumber(loaded.state, world)).toBe(FAIR);
    expect(shipPosition(world, loaded.state)).toEqual(shipPosition(world, state));
    const food = loaded.state.food;
    send(world, loaded.state, { type: 'advanceTime', steps: spd / 2 - 1 });
    expect([dayNumber(loaded.state, world), loaded.state.food]).toEqual([FAIR, food]);
    send(world, loaded.state, { type: 'advanceTime', steps: 1 });
    expect(dayNumber(loaded.state, world)).toBe(FAIR + 1);
    expect(loaded.state.food).toBeLessThan(food);
  });

  it('reads the wind afresh only as often as the data says', () => {
    const often = world.config.reckoningStepsPerDay;
    // A day of the turn, when the wind differs from one part of a day to the next.
    const turn = 160;
    expect(windAt(world, 1, HERE, turn + 0.9 / often)).toEqual(windAt(world, 1, HERE, turn));
    expect(windAt(world, 1, HERE, turn + 1 / often)).not.toEqual(windAt(world, 1, HERE, turn));
  });
});

describe('the watch', () => {
  const sight = world.sailing.sightKm;
  it.each([
    ['known pirates giving chase', pirates(away(-60, 0), { known: true, chasedFrom: 0 }), true],
    ['known pirates not yet giving chase', pirates(away(-60, 0), { known: true }), false],
    ['known pirates who gave up', pirates(away(-60, 0), { known: true, chasedFrom: 0, gaveUp: true }), false],
    ['a sail chasing that is not yet known', pirates(away(-100, 0), { chasedFrom: 0 }), false],
    ['a sail not yet known', trader(away(100, 0)), false],
    ['a squall', squall(away(0, 100)), false],
    ['traders known', trader(away(60, 0), true), false],
  ])('with %s', (_, thing, on) => {
    expect(onWatch(put(at(), thing))).toBe(on);
  });

  it('is not held in port', () => {
    const moored = newState(world, 1);
    const inPort = put(moored, pirates(away(10, 0, shipPosition(world, moored)), { known: true, chasedFrom: 0 }));
    expect(onWatch(inPort)).toBe(false);
  });

  it('stops time passed by command at the step a thing first comes into sight', () => {
    const state = put(holding(90), { ...trader(away(sight + 12, 0)), sighted: false });
    const result = dispatch(state, { type: 'advanceTime', steps: 10 * spd }, world);
    if (!result.ok) throw new Error(result.reason);
    expect(result.events.filter((event) => event.type === 'sighted')).toHaveLength(1);
    expect(result.steps).toBeLessThan(10 * spd);
    const ship = shipPosition(world, state);
    expect(distanceKm(ship, state.meetings.things[0]!.position)).toBeGreaterThan(sight - 20);
  });
});

describe('what appears', () => {
  const busy = (chance = 1): World => {
    const { trader: t, pirates: p, squall: s } = real.meetings;
    const all = { coastChance: chance, openChance: chance };
    return { ...world, meetings: { ...world.meetings, trader: { ...t, ...all }, pirates: { ...p, ...all }, squall: { ...s, ...all } } };
  };
  const appeared = (state: GameState, day: number, w = busy()) => {
    appear(w, state, day);
    return state.meetings.things;
  };
  const many = Array.from({ length: 60 }, (_, i) => i + 1);

  it('is always out of sight, and never near a city', () => {
    const calicut = anchorageOf(world, 'calicut');
    expect(world.meetings.appearNearKm).toBeGreaterThan(world.sailing.sightKm);
    for (const seed of many) {
      const from = away(-200, 0, calicut);
      for (const thing of appeared(at(from, FAIR, seed), FAIR)) {
        const apart = distanceKm(from, thing.position);
        expect(apart).toBeGreaterThanOrEqual(world.meetings.appearNearKm);
        expect(apart).toBeLessThanOrEqual(world.meetings.appearFarKm);
        expect(distanceKm(calicut, thing.position)).toBeGreaterThan(world.meetings.quietNearPortKm);
      }
    }
    const near: World = { ...busy(), meetings: { ...busy().meetings, quietNearPortKm: 5000 } };
    expect(appeared(at(), FAIR, near)).toEqual([]);
  });

  it('is never more than the data says at once', () => {
    const state = at();
    for (let i = 0; i < 20; i += 1) appear(busy(), state, FAIR);
    expect(state.meetings.things).toHaveLength(world.meetings.mostAtOnce);
  });

  it('is not hostile in the first days, nor in the peace after a taking', () => {
    const kinds = (day: number, peaceUntil = 0) => {
      const state = at(HERE, day);
      state.meetings.peaceUntil = peaceUntil;
      return appeared(state, day).map((thing) => thing.kind);
    };
    const first = world.meetings.noPiratesBeforeDay;
    expect(kinds(first - 1)).not.toContain('pirates');
    expect(kinds(first)).toContain('pirates');
    expect(kinds(FAIR, FAIR + 1)).not.toContain('pirates');
    expect(kinds(FAIR, FAIR)).toContain('pirates');
  });

  it('does not appear while the ship lies at a settlement', () => {
    const state = at();
    state.place = { kind: 'settlement', settlement: world.settlements[0]!.id };
    for (let i = 0; i < 5; i += 1) appear(busy(), state, FAIR);
    expect(state.meetings.things).toEqual([]);
  });

  it('brings bands of every size in the data’s range', () => {
    const [fewest, most] = world.meetings.pirates.men;
    const men = new Set<number>();
    for (let seed = 1; seed <= 500; seed += 1) {
      for (const thing of appeared(at(HERE, FAIR, seed), FAIR)) if (thing.kind === 'pirates') men.add(thing.men);
    }
    expect(Math.min(...men)).toBe(fewest);
    expect(Math.max(...men)).toBe(most);
    expect(men.size).toBeGreaterThan((most - fewest) / 2);
  });

  it('comes at the end of a day at sea', () => {
    const state = holding(250);
    send(busy(), state, { type: 'advanceTime', steps: spd - 1 });
    expect(state.meetings.things).toEqual([]);
    send(busy(), state, { type: 'advanceTime', steps: 1 });
    expect(state.meetings.things.length).toBeGreaterThan(0);
  });

  it('is dropped when far off, and all of it on entering a port', () => {
    const state = put(at(), trader(away(world.meetings.forgetKm + 30, 0), true), trader(away(100, 0), true));
    meetingsStep(world, state, []);
    expect(state.meetings.things.map((thing) => thing.id)).toEqual([2]);
    state.place = { kind: 'port', port: 'calicut' };
    meetingsStep(world, state, []);
    expect(state.meetings.things).toEqual([]);
  });

  it('gives the same game for the same commands', () => {
    const run = () => {
      const state = holding(250);
      const all: string[] = [];
      for (let i = 0; i < 40; i += 1) {
        const legal = legalCommands(state, busy(0.5));
        const answer = legal.find((command) => command.type === 'payPirates' || command.type === 'giveCargo');
        all.push(...send(busy(0.5), state, answer ?? oneDay).map((event) => event.type));
      }
      return [hashState(state), all];
    };
    expect(run()[1]).toContain('sighted');
    expect(run()).toEqual(run());
  }, 60_000);
});

describe('a sail', () => {
  it('is told as first sighted once, and not again at every step', () => {
    const state = put(holding(90), { ...trader(away(world.sailing.sightKm - 5, 0), true), sighted: false });
    const events: SimEvent[] = [];
    for (let i = 0; i < 6; i += 1) meetingsStep(world, state, events);
    expect(events.filter((event) => event.type === 'sighted')).toHaveLength(1);
  });

  it('that trades holds her heading and moves', () => {
    const state = put(at(), trader(away(60, 0), true));
    const from = state.meetings.things[0]!.position;
    state.step += 1;
    meetingsStep(world, state, []);
    const now = state.meetings.things[0]!.position;
    expect(distanceKm(from, now)).toBeCloseTo(world.meetings.trader.speedKmPerDay / spd, 2);
    expect(now.latitude).toBeGreaterThan(from.latitude);
  });

  it.each(['trader', 'pirates'] as const)('of %s is only a sail until it is close', (kind) => {
    const thing = (km: number) => (kind === 'trader' ? trader(away(km, 0)) : pirates(away(km, 0)));
    const far = put(at(), thing(world.meetings.knownAtKm + 20));
    meetingsStep(world, far, []);
    expect(thingsInSight(world, far).map((seen) => seen.look)).toEqual(['sail']);
    expect(JSON.stringify(thingsInSight(world, far))).not.toContain(kind);
    const near = put(at(), thing(world.meetings.knownAtKm - 20));
    const events: SimEvent[] = [];
    meetingsStep(world, near, events);
    expect(thingsInSight(world, near).map((seen) => seen.look)).toEqual([kind]);
    expect(events.map((event) => event.type)).toContain(kind === 'trader' ? 'traderKnown' : 'piratesKnown');
    // Once known it stays known.
    near.meetings.things[0]!.position = away(world.meetings.knownAtKm + 30, 0);
    expect(thingsInSight(world, near).map((seen) => seen.look)).toEqual([kind]);
  });
});

describe('pirates', () => {
  const chased = (km: number, over: Partial<Pirates> = {}, position = HERE) =>
    put(at(position), pirates(away(km, 0, position), { chasedFrom: FAIR * spd, men: 26, known: true, ...over }));
  const step = (state: GameState) => {
    state.step += 1;
    const events: SimEvent[] = [];
    meetingsStep(world, state, events);
    return events.map((event) => event.type);
  };

  it('come on by the rule the captain’s ship moves by, each step nearer', () => {
    const state = chased(120);
    const from = state.meetings.things[0]!.position;
    const day = state.step / spd;
    step(state);
    const wind = windAt(world, state.seed, from, day);
    const { baseSpeed, windwardAbility } = world.meetings.pirates;
    const as: World = { ...world, ships: [{ ...world.ships[0]!, baseSpeed, windwardAbility }] };
    const ship = { type: as.ships[0]!.id, hull: as.ships[0]!.sturdiness, crew: as.ships[0]!.crewNeeded };
    const expected = speedKmPerDay(as, ship, 270, wind);
    expect(pirateSpeed(world, state, from, 270, day)).toBeCloseTo(expected, 6);
    expect(wind.name).not.toBe('calm');
    expect(distanceKm(from, state.meetings.things[0]!.position)).toBeCloseTo(expected / spd, 2);
    expect(distanceKm(state.meetings.things[0]!.position, shipPosition(world, state))).toBeLessThan(120);
  });

  it('gain slowly on a sound sanbuq on her best heading, and cannot gain on her with her mtepe rivals', () => {
    const wind = windAt(world, 1, HERE, FAIR);
    const theirs = pirateSpeed(world, at(), HERE, wind.toward, FAIR);
    const best = (type: string) => {
      const entry = world.ships.find((each) => each.id === type)!;
      return speedKmPerDay(world, { type, hull: entry.sturdiness, crew: entry.crewNeeded }, wind.toward, wind);
    };
    expect(best('sanbuq')).toBeGreaterThan(theirs);
    expect(best('mtepe')).toBeLessThan(theirs);
  });

  it('begin the chase from the moment the ship is in sight of them', () => {
    const state = put(at(), pirates(away(world.sailing.sightKm + 20, 0), { heading: 270, sighted: false }));
    step(state);
    expect(state.meetings.things[0]).toMatchObject({ chasedFrom: null });
    state.meetings.things[0]!.position = away(world.sailing.sightKm - 5, 0);
    step(state);
    expect(state.meetings.things[0]).toMatchObject({ chasedFrom: state.step });
  });

  it.each([
    ['after as many days as the data says', () => chased(120, { chasedFrom: FAIR * spd - world.meetings.pirates.chaseDays * spd })],
    ['when the ship is far off', () => chased(world.meetings.pirates.lostAtKm + 20)],
    ['near a city', () => {
      const beside = away(-40, 0, anchorageOf(world, 'calicut'));
      return chased(120, { position: away(-120, 0, beside) }, beside);
    }],
  ])('give up %s', (_, make) => {
    const state = make();
    const apart = distanceKm(state.meetings.things[0]!.position, shipPosition(world, state));
    expect(step(state)).toContain('piratesGaveUp');
    expect(state.meetings.things[0] === undefined || (state.meetings.things[0] as Pirates).gaveUp).toBe(true);
    if (state.meetings.things[0]) {
      step(state);
      expect(distanceKm(state.meetings.things[0].position, shipPosition(world, state))).toBeGreaterThan(apart);
    }
  });

  it('count the hands and bear away from as many as their own, and not from fewer', () => {
    const close = world.meetings.knownAtKm - 5;
    const equal = chased(close, { men: 12 });
    expect(step(equal)).toContain('bearAway');
    expect(equal.meetings.things[0]).toMatchObject({ gaveUp: true });
    const fewer = chased(close, { men: 13 });
    expect(step(fewer)).not.toContain('bearAway');
  });

  it('bear away only once near enough to count the hands', () => {
    const state = chased(world.meetings.knownAtKm + 20, { men: 8, known: false });
    expect(step(state)).not.toContain('bearAway');
    expect(state.meetings.things[0]).toMatchObject({ gaveUp: false });
  });

  it('give up when the ship lies at a settlement', () => {
    const settlement = world.settlements[0]!.id;
    const there = settlementAnchorage(world, settlement);
    const state = chased(120, {}, there);
    state.place = { kind: 'settlement', settlement };
    expect(step(state)).toContain('piratesGaveUp');
    expect(state.meetings.things[0]).toMatchObject({ gaveUp: true });
  });

  it('say nothing of giving up while they are only a sail', () => {
    const state = chased(120, { known: false, chasedFrom: FAIR * spd - world.meetings.pirates.chaseDays * spd });
    expect(step(state)).toEqual([]);
    expect(state.meetings.things[0]).toMatchObject({ gaveUp: true });
    expect(thingsInSight(world, state).map((seen) => seen.look)).toEqual(['sail']);
  });

  it('are slowed inside a squall', () => {
    const run = (...weather: New[]) => {
      const state = chased(120);
      const from = state.meetings.things[0]!.position;
      put(state, ...weather);
      step(state);
      return distanceKm(from, state.meetings.things[0]!.position);
    };
    expect(run(squall(away(120, 0)))).toBeCloseTo(run() * world.meetings.squall.speedFactor, 1);
  });

  describe('are told as', () => {
    const toward = windAt(world, 1, HERE, FAIR).toward;
    const astern = (state: GameState, bearing: number) => {
      const back = ((bearing + 180) * Math.PI) / 180;
      return put(state, pirates(away(60 * Math.sin(back), 60 * Math.cos(back)), { known: true, chasedFrom: FAIR * spd }));
    };
    const trend = (state: GameState) => thingsInSight(world, state)[0]!.chase!.trend;

    it('gaining on a ship beating into the wind, and falling behind one running before it', () => {
      const beating = (toward + 180) % 360;
      expect(trend(astern(holding(beating), beating))).toBe('gaining');
      expect(trend(astern(holding(toward), toward))).toBe('falling');
    });

    it('by the leg now sailed, not by where the course ends', () => {
      // Running away from them now, on a course that later doubles back past them.
      const state = astern(at(), toward);
      const radians = (toward * Math.PI) / 180;
      const turn = away(200 * Math.sin(radians), 200 * Math.cos(radians));
      const end = away(-400 * Math.sin(radians), -400 * Math.cos(radians), turn);
      const points = [HERE, turn, end];
      state.course = {
        points, lengthKm: distanceKm(HERE, turn) + distanceKm(turn, end), sailedKm: 0, destinationPort: null,
      };
      expect(trend(state)).toBe('falling');
    });
  });

  it('stop the ship they catch, and no time passes till she answers', () => {
    // Beating into the monsoon, where any ship is the slower.
    const state = holding(45);
    put(state, pirates(away(-9, -9, shipPosition(world, state)), { chasedFrom: state.step, men: 26 }));
    const result = dispatch(state, { type: 'advanceTime', steps: 5 * spd }, world);
    if (!result.ok) throw new Error(result.reason);
    expect(result.events.map((event) => event.type)).toContain('caught');
    expect(result.steps).toBeLessThan(5 * spd);
    expect([state.course, state.heading, state.meetings.caughtBy]).toEqual([null, null, 1]);
    for (const command of [oneDay, { type: 'steer', heading: 90 }, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } }, { type: 'sleep' }] as const) {
      expect(dispatch(structuredClone(state), command, world).ok).toBe(false);
    }
    expect(legalCommands(state, world).map((command) => command.type).sort()).toEqual(['payPirates']);
  });
});

describe('caught', () => {
  function caught(silver: number, cargo: Record<string, number> = {}, men = 20): GameState {
    const state = at();
    state.silver = silver;
    for (const [good, units] of Object.entries(cargo)) {
      state.cargo[good] = units;
      state.cargoFrom[good] = { calicut: units };
    }
    state.meetings.caughtBy = state.meetings.next;
    return put(state, pirates(away(-5, 0), { known: true, chasedFrom: 0, men }));
  }
  const offered = (state: GameState) => legalCommands(state, world).map((command) => command.type).sort();

  it('asks a share of the silver and of each good, less for each hand aboard', () => {
    const { caught: rules } = world.meetings;
    const state = caught(4000, { rice: 10, pepper: 1 });
    const factor = 1 - (rules.crewRelief * 12) / 20;
    expect(caughtQuote(world, state)).toMatchObject({
      silver: Math.ceil(0.25 * 4000 * factor), cargo: { rice: Math.ceil(0.3 * 10 * factor), pepper: 1 },
    });
    expect(caughtQuote(world, caught(200, {}, 20))!.silver).toBe(Math.ceil(rules.leastSilver * factor));
    const more = caught(4000, { rice: 10 });
    more.ship.crew = 18;
    expect(caughtQuote(world, more)!.silver).toBeLessThan(caughtQuote(world, state)!.silver);
    expect(offered(state)).toEqual(['giveCargo', 'payPirates']);
  });

  it('refuses silver that falls short, and cargo where there is none; with neither, takes what silver there is', () => {
    const poor = caught(10, { rice: 5 });
    expect(offered(poor)).toEqual(['giveCargo']);
    expect(dispatch(poor, { type: 'payPirates' }, world)).toMatchObject({ ok: false, reason: 'There is not enough silver to pay them.' });
    const empty = caught(4000);
    expect(offered(empty)).toEqual(['payPirates']);
    expect(dispatch(empty, { type: 'giveCargo' }, world)).toMatchObject({ ok: false, reason: 'There is no cargo aboard to give up.' });
    const nothing = caught(10);
    expect(offered(nothing)).toEqual(['payPirates']);
    send(world, nothing, { type: 'payPirates' });
    expect(nothing.silver).toBeLessThanOrEqual(0);
    expect(dispatch(at(), { type: 'payPirates' }, world)).toMatchObject({ ok: false, reason: 'No pirates are alongside.' });
  });

  it.each(['payPirates', 'giveCargo'] as const)('after %s loses the days, with wages and stores, and peace begins', (type) => {
    const state = caught(4000, { rice: 10 });
    const quote = caughtQuote(world, state)!;
    const { step, food, water } = state;
    const position = shipPosition(world, state);
    const events = send(world, state, { type });
    expect(state.step).toBe(step + world.meetings.caught.daysLost * spd);
    expect(state.food).toBeLessThan(food);
    expect(state.water).toBeLessThan(water);
    expect(shipPosition(world, state)).toEqual(position);
    expect([state.meetings.things, state.meetings.caughtBy]).toEqual([[], null]);
    // Counted from the day she is free again, not from the day she was caught.
    expect(state.meetings.peaceUntil).toBe(FAIR + world.meetings.caught.daysLost + world.meetings.peaceAfterCaughtDays);
    expect(events.find((event) => event.type === 'taken')).toMatchObject({ days: 2 });
    if (type === 'payPirates') expect([state.cargo['rice'], events.find((e) => e.type === 'taken')]).toMatchObject([10, { silver: quote.silver }]);
    else expect(state.cargo['rice']).toBe(10 - quote.cargo['rice']!);
    expect(state.ship).toMatchObject({ crew: 12, hull: 100 });
  });

  it('never asks more silver than the data says, before the crew’s share comes off', () => {
    const { caught: rules } = world.meetings;
    const factor = 1 - (rules.crewRelief * 12) / 20;
    const state = caught(400_000);
    expect(caughtQuote(world, state)!.silver).toBe(Math.ceil(rules.mostSilver * factor));
    send(world, state, { type: 'payPirates' });
    expect(400_000 - state.silver).toBeGreaterThanOrEqual(Math.ceil(rules.mostSilver * factor));
    expect(rules.mostSilver).toBe(1500);
  });

  it('sends off pirates that would not have given up of themselves', () => {
    const state = caught(4000);
    (state.meetings.things[0] as Pirates).chasedFrom = state.step;
    send(world, state, { type: 'payPirates' });
    expect([state.meetings.things, state.meetings.caughtBy]).toEqual([[], null]);
  });

  it('can take a house’s goods, which are owed still, and leaves an envoy’s party be', () => {
    const terms = { firstDay: null, lastDay: FAIR + 100, deadline: 'thisSeason' as const, change: 'spring-turn', great: false, acceptedDay: 0 };
    const state = caught(10, { pepper: 4 });
    state.favours = [
      { ...terms, id: 1, patron: 'calicut', kind: 'houseGoods', good: 'pepper', units: 4, sum: 400, calledElsewhere: false },
      { ...terms, id: 2, patron: 'cochin', kind: 'envoy', port: 'aden', payment: 400, party: 'aboard' },
    ];
    state.nextFavourId = 3;
    const held = structuredClone(state.favours);
    send(world, state, { type: 'giveCargo' });
    expect(state.cargo['pepper']).toBeLessThan(4);
    expect(state.favours).toEqual(held);
  });
});

describe('a squall', () => {
  it('halves the speed of the ship inside, wears the hull by the day, and drifts as the wind blows', () => {
    const free = holding(270);
    send(world, free, { type: 'advanceTime', steps: spd / 4 });
    const slowed = holding(270);
    put(slowed, squall(HERE));
    send(world, slowed, { type: 'advanceTime', steps: spd / 4 });
    const run = (state: GameState) => distanceKm(HERE, shipPosition(world, state));
    expect(run(slowed)).toBeCloseTo(run(free) * world.meetings.squall.speedFactor, 1);
    const entering = put(holding(270), squall(away(-45, 0)));
    expect(send(world, entering, oneDay).map((event) => event.type)).toContain('inSquall');

    const inside = at();
    const at_ = () => inside.meetings.things[0]!.position;
    put(inside, squall(HERE));
    const wind = windAt(world, inside.seed, HERE, FAIR);
    const before = at_();
    inside.step += 1;
    meetingsStep(world, inside, []);
    expect(distanceKm(before, at_())).toBeCloseTo(world.meetings.squall.driftKmPerDay / spd, 2);
    const moved = { east: at_().longitude - before.longitude, north: at_().latitude - before.latitude };
    expect(Math.sign(moved.east)).toBe(Math.sign(Math.sin((wind.toward * Math.PI) / 180)));
    expect(Math.sign(moved.north)).toBe(Math.sign(Math.cos((wind.toward * Math.PI) / 180)));
  });

  it('slows a ship sailing a plotted course', () => {
    const run = (...weather: New[]) => {
      const state = at();
      send(world, state, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } });
      put(state, ...weather);
      send(world, state, { type: 'advanceTime', steps: spd / 4 });
      return state.course!.sailedKm;
    };
    expect(run(squall(HERE))).toBeCloseTo(run() * world.meetings.squall.speedFactor, 1);
  });

  it('wears the hull for the share of the day spent inside', () => {
    // The squall stays with a ship that keeps no way on: a wide one, that the drift does not leave her.
    const wide: World = { ...world, meetings: { ...world.meetings, squall: { ...world.meetings.squall, radiusKm: 500 } } };
    const state = put(holding(270), squall(HERE));
    const events = send(wide, state, oneDay);
    expect(events).toContainEqual({ type: 'hullDamaged', cause: 'squall', points: world.meetings.squall.damagePerDay });
    expect(state.ship.hull).toBe(100 - world.meetings.squall.damagePerDay);
    const half = put(holding(270), squall(HERE, FAIR * spd + spd / 2 + 1));
    send(wide, half, oneDay);
    expect(half.ship.hull).toBe(100 - world.meetings.squall.damagePerDay / 2);
  });
});

describe('a reef', () => {
  const reef = world.reefs.find((each) => each.id === 'laccadive-north')!;
  const middle = { longitude: reef.longitude, latitude: reef.latitude };

  it('is not known till it has been within sight, and stays known', () => {
    const state = at(away(-(world.sailing.sightKm + 20), 0, middle));
    see(world, state.seen, shipPosition(world, state));
    expect(knownReefs(world, state)).toEqual([]);
    send(world, state, { type: 'steer', heading: 90 });
    const events = send(world, state, { type: 'advanceTime', steps: 10 * spd });
    expect(events).toContainEqual({ type: 'sighted', what: 'reef', bearing: expect.closeTo(90, -1) });
    expect(knownReefs(world, state).map((each) => each.id)).toEqual([reef.id]);
    state.place = { kind: 'sea', position: { ...HERE } };
    expect(knownReefs(world, state).map((each) => each.id)).toEqual([reef.id]);
  });

  it('does not stop the days in port when it first comes into sight from there', () => {
    const state = travelled(world, newState(world, 1));
    state.place = { kind: 'port', port: 'kilwa' };
    const result = dispatch(state, { type: 'sleep' }, world);
    expect(result.ok && result.steps).toBe(spd);
    expect(knownReefs(world, state).map((each) => each.id)).toContain('kilwa-channel');
  });

  it('is struck by a ship holding a heading onto it, who heaves to at its edge and may steer off', () => {
    const state = holding(90, away(-40, 0, middle));
    // The first run stops where the reef comes into sight.
    send(world, state, oneDay);
    const events = send(world, state, { type: 'advanceTime', steps: 10 * spd });
    expect(events).toContainEqual({ type: 'hoveTo', why: 'reef', points: world.meetings.reefDamage });
    expect(state.ship.hull).toBe(100 - world.meetings.reefDamage);
    expect(state.heading).toBeNull();
    expect(reefDistanceKm(reef, shipPosition(world, state))).toBeCloseTo(reef.radiusKm, 0);
    // On toward it again: nothing more is struck, and she does not get through.
    send(world, state, { type: 'steer', heading: 90 });
    expect(send(world, state, oneDay)).toContainEqual({ type: 'hoveTo', why: 'reef', points: 0 });
    send(world, state, { type: 'steer', heading: 270 });
    send(world, state, oneDay);
    expect(reefDistanceKm(reef, shipPosition(world, state))).toBeGreaterThan(reef.radiusKm + 20);
  });

  it('is stood straight off from by a course begun beside it', () => {
    const start = away(-(reef.radiusKm + 5), 0, middle);
    const way = wayRound(world, start, 'aden', []);
    if (!way.ok) throw new Error(way.reason);
    const out = way.route.points[1]!;
    expect(reefDistanceKm(reef, out)).toBeCloseTo(reef.radiusKm + world.meetings.clearOfReefKm, 0);
    expect(out.latitude).toBeCloseTo(start.latitude, 3);
    expect(out.longitude).toBeLessThan(start.longitude);
  });

  const clear = (w: World, points: readonly Position[]) => w.reefs.filter((each) => points.some((a, i) => {
    const b = points[i + 1];
    return b !== undefined && Array.from({ length: 101 }, (_, k) => ({
      longitude: a.longitude + ((b.longitude - a.longitude) * k) / 100,
      latitude: a.latitude + ((b.latitude - a.latitude) * k) / 100,
    })).some((point) => reefDistanceKm(each, point) < each.radiusKm);
  })).map((each) => each.id);

  const places = [
    ...world.ports.map((port) => anchorageOf(world, port.id)),
    ...world.settlements.map((entry) => settlementAnchorage(world, entry.id)),
  ];

  it('is kept off by a course begun beside it with land behind the ship', () => {
    // West of the Pemba shoal, with the island between the ship and open water.
    const start = { longitude: 39.72276806295618, latitude: -5.450000042600296 };
    const way = wayRound(world, start, 'hormuz', []);
    expect(way.ok && clear(world, way.route.points)).toEqual([]);
  });

  it('is never on a plotted course, and lies clear of every city and settlement', () => {
    for (const each of world.reefs) {
      for (const place of places) expect(reefDistanceKm(each, place)).toBeGreaterThan(40);
    }
    for (const from of world.ports) {
      for (const to of world.ports) {
        const way = portRoute(world, from.id, to.id);
        if (from.id === to.id || !way.ok) continue;
        expect(clear(world, way.route.points), `${from.id} to ${to.id}`).toEqual([]);
      }
    }
  });

  it('is never on a course plotted out of a closed coast it lies in', () => {
    const start = { longitude: 76.35, latitude: 9.69 };
    for (const zones of [[], ['india-west']]) {
      const closed = zones.length === 0 ? [] : [world.wind.closedZones.find((zone) => zone.name === 'West coast of India')!.id];
      const way = wayRound(world, start, 'aden', closed);
      expect(way.ok && clear(world, way.route.points)).toEqual([]);
    }
  });

  it('lengthens no course between cities and settlements by more than three in a hundred', () => {
    const open: World = { ...world, reefs: [] };
    for (const from of world.ports) {
      for (const to of places) {
        const start = anchorageOf(world, from.id);
        if (distanceKm(start, to) < 1) continue;
        const [with_, without] = [wayRound(world, start, to, []), wayRound(open, start, to, [])];
        expect(with_.ok).toBe(without.ok);
        if (with_.ok && without.ok) expect(with_.route.lengthKm).toBeLessThanOrEqual(without.route.lengthKm * 1.03);
      }
    }
  });
});

describe('the checks on a simulated career', () => {
  it('fault time that can pass with pirates alongside', () => {
    // A caught ship whose pirates are gone: the rules would let time pass, which the check is to say.
    const state = put(at(), pirates(away(-5, 0), { known: true, chasedFrom: 0 }));
    state.meetings.caughtBy = 1;
    expect(meetingFaults(world, state)).toEqual([]);
    const loose = meetingFaults(world, state, () => ({ ok: true, steps: 1, events: [] }));
    expect(loose).toEqual(['Time passed with pirates alongside.']);
  });

  it('fault a thing left in port, and a plotted course over a reef', () => {
    const moored = newState(world, 1);
    expect(meetingFaults(world, moored)).toEqual([]);
    expect(meetingFaults(world, put(moored, trader(HERE)))).toEqual(['A thing at sea is still there in port.']);
    const state = holding(250);
    const reef = world.reefs[3]!;
    const over = [away(-60, 0, reef), away(60, 0, reef)];
    state.heading = null;
    state.course = { destination: { kind: 'port', port: 'aden' }, points: over, lengthKm: 120, sailedKm: 0 } as unknown as GameState['course'];
    expect(meetingFaults(world, state)).toEqual([`A plotted course runs over the reef "${reef.id}".`]);
  });
});
