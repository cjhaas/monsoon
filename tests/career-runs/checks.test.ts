// Each check made on the simulated careers is shown its fault.

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  dispatch, hashState, legalCommands, portRoute, shipType, toDayNumber, usuallyClosed, usualVoyageDays, type Command, type Favour, type GameState, type Offer, type World,
} from '../../src/sim';
import { playCareer, replayFailures } from '../../tools/career-runs/career.ts';
import {
  checkSave, dayChecks, houseShareFault, isListed, offerFaults, purchaseFault, outsideOfferFault, retirementFaults, send, stateFaults,
  wealthFault,
} from '../../tools/career-runs/checks.ts';
import { makePlayer, PLAYERS, windingUp, worthOf } from '../../tools/career-runs/players.ts';
import { careerSpec, isReplayed, runSimulatedCareers } from '../../tools/career-runs/run-all.ts';
import { readSettings } from '../../tools/career-runs/settings.ts';
import { fixedWorld } from '../rules/fixed-data';
import { newState } from '../rules/helpers';

const world = fixedWorld();
const settings = readSettings();
const { stepsPerDay } = world.config;

const game = (changes: Partial<GameState> = {}) => Object.assign(newState(world, 1), changes);

/** The same world, with Calicut's anchorage walled in by land. */
function walledIn(): World {
  const { column, row } = world.grid.anchorages.calicut!;
  const tiles = [...world.grid.tiles];
  for (let y = row - 1; y <= row + 1; y += 1) {
    const line = [...tiles[y]!];
    for (let x = column - 1; x <= column + 1; x += 1) if (x !== column || y !== row) line[x] = '1';
    tiles[y] = line.join('');
  }
  return { ...world, grid: { ...world.grid, tiles } };
}

describe('the daily checks', () => {
  const faults = (state: GameState) => dayChecks(world, 366)(state);

  it('pass a sound game', () => {
    expect(faults(game())).toEqual([]);
  });

  it('report negative silver', () => {
    expect(faults(game({ silver: -1 }))).toContainEqual(expect.stringMatching(/^Silver is -1/));
  });

  it('report a sea once seen and seen no longer', () => {
    const check = dayChecks(world, 366);
    check(game({ step: 4 }));
    const forgot = game({ step: 8 });
    forgot.seen = forgot.seen.map(() => '');
    expect(check(forgot)).toContainEqual(expect.stringMatching(/seen are no longer/));
  });

  it('report a ship on land', () => {
    const state = game({ place: { kind: 'sea', position: { longitude: 45, latitude: 22 } } });
    expect(faults(state)).toContainEqual(expect.stringMatching(/not on a sea tile/));
  });

  it('report a date that does not move', () => {
    const check = dayChecks(world, 366);
    check(game({ step: 4 }));
    expect(check(game({ step: 4 }))).toContainEqual(expect.stringMatching(/date did not move forward/));
    expect(check(game({ step: 8 }))).toEqual([]);
  });

  it('report that no port can be reached', () => {
    const pond = walledIn();
    expect(dayChecks(pond, 366)(game())).toContainEqual(expect.stringMatching(/No port can be reached/));
  });

  it('report a port that keeps the ship for 367 days, and not one that keeps it for 366', () => {
    const check = dayChecks(walledIn(), 366);
    const kept = (day: number) => check(game({ step: day * stepsPerDay })).filter((problem) => /kept the ship/.test(problem));
    for (let day = 1; day <= 366; day += 1) expect(kept(day)).toEqual([]);
    expect(kept(367)).toHaveLength(1);
    expect(kept(368)).toEqual([]);
  });

  it('start the count again once the ship can leave', () => {
    const check = dayChecks(walledIn(), 2);
    const on = (day: number, port: string) =>
      check(game({ step: day * stepsPerDay, place: { kind: 'port', port } })).filter((problem) => /kept the ship/.test(problem));
    on(1, 'calicut');
    on(2, 'calicut');
    on(3, 'mombasa');
    on(4, 'calicut');
    expect(on(5, 'calicut')).toEqual([]);
    expect(on(6, 'calicut')).toHaveLength(1);
  });
});

describe('the check of a purchase', () => {
  it('faults a unit bought where the data has the good not sold, and no other', () => {
    expect(purchaseFault(world, 'aden', 'horses')).toEqual([]);
    expect(purchaseFault(world, 'aden', 'ivory')).toEqual(['ivory was bought at aden, which does not sell it.']);
  });
});

describe('the save check', () => {
  it('hands back the loaded game when it is the same', () => {
    const state = game();
    const checked = checkSave(world, state);
    expect(checked.problems).toEqual([]);
    expect(checked.state).not.toBe(state);
    expect(hashState(checked.state)).toBe(hashState(state));
  });

  it('reports a save that loads differently', () => {
    const checked = checkSave(world, game(), () => ({ ok: true, state: game({ silver: 1 }), events: [] }));
    expect(checked.problems).toEqual(['The save loads as a different game.']);
  });

  it('reports a save that will not load', () => {
    const checked = checkSave(world, game(), () => ({ ok: false, reason: 'torn' }));
    expect(checked.problems).toEqual(['The save could not be loaded: torn']);
  });
});

describe('a command from a player', () => {
  const listed = legalCommands(game(), world);

  it('is named when a listed one is refused', () => {
    const { problems } = send(world, game(), { type: 'sleep' }, listed, () => ({ ok: false, reason: 'no' }));
    expect(problems).toEqual([expect.stringMatching(/^A listed command was refused: .*sleep.*: no$/)]);
  });

  it('is named when it was not listed', () => {
    const command: Command = { type: 'sell', good: 'rice', quantity: 1 };
    const { problems } = send(world, game(), command, listed, dispatch);
    expect(problems[0]).toMatch(/not listed/);
  });

  it('is listed whatever its amounts, but not for another port, good or ship', () => {
    const only: Command[] = [{ type: 'buy', good: 'rice', quantity: 1 }, { type: 'setCourse', destination: { kind: 'port', port: 'goa' } }];
    expect(isListed(only, { type: 'buy', good: 'rice', quantity: 9 })).toBe(true);
    expect(isListed(only, { type: 'buy', good: 'gold', quantity: 1 })).toBe(false);
    expect(isListed(only, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } })).toBe(false);
    expect(isListed(only, { type: 'sleep' })).toBe(false);
  });
});

const favour = (id: number, patron: string): Favour => ({
  id, patron, acceptedDay: 0, firstDay: null, lastDay: 300, deadline: 'thisSeason', change: 'spring-turn', great: false,
  kind: 'stayAway', port: 'goa',
});

describe('the checks on favours and standing', () => {
  it('report more than three favours', () => {
    const state = game({ favours: ['kilwa', 'malindi', 'aden', 'hormuz'].map((patron, i) => favour(i + 1, patron)) });
    expect(stateFaults(world, state)).toEqual(['4 favours are held, more than 3.']);
    expect(dayChecks(world, 366)(state)).toContain('4 favours are held, more than 3.');
    state.favours.pop();
    expect(stateFaults(world, state)).toEqual([]);
  });

  it('report two favours for one patron', () => {
    const state = game({ favours: [favour(1, 'aden'), favour(2, 'aden')] });
    expect(stateFaults(world, state)).toEqual(['Two favours are held for the patron "aden".']);
  });

  it.each([101, -1, 2.5])('report a standing of %s', (standing) => {
    const state = game();
    state.patrons['aden']!.standing = standing;
    expect(stateFaults(world, state)).toEqual([`Standing with "aden" is ${standing}, not a whole number from 0 to 100.`]);
  });
});

/** A game just after an audience at Calicut that drew an offer, and the offer. */
function offered(): { state: GameState; offer: Offer } {
  for (let seed = 1; seed < 20; seed += 1) {
    const state = newState(world, seed);
    dispatch(state, { type: 'askAudience' }, world);
    const { offer } = state.patrons['calicut']!;
    if (offer !== null) return { state, offer };
  }
  throw new Error('No offer was drawn.');
}

describe('the check of an offer', () => {
  it('passes one as drawn', () => {
    const { state, offer } = offered();
    expect(offerFaults(world, state, offer)).toEqual([]);
  });

  it('reports, by the rule and from outside it, more goods than could be carried', () => {
    const { state } = offered();
    const offer: Offer = {
      patron: 'calicut', firstDay: null, lastDay: 300, acceptBy: 20, deadline: 'thisSeason', change: 'spring-turn',
      great: false, kind: 'deliver', good: 'rice', units: 10_000, payment: 1,
    };
    expect(offerFaults(world, state, offer)).toEqual([
      expect.stringMatching(/^An offer breaks a rule: /),
      expect.stringMatching(/^An offer fails the check from outside: the goods are larger than the hold/),
    ]);
  });

  it('reports from outside an errand that cannot be done in the days, and too few ports', () => {
    const { state } = offered();
    const terms = { patron: 'calicut', firstDay: null, deadline: 'thisSeason', change: 'spring-turn', great: false } as const;
    const { minDaysToOffer } = world.patrons;
    const days = (lastDay: number) => outsideOfferFault(world, state, { ...terms, lastDay, kind: 'envoy', port: 'mombasa', payment: 1 });
    expect(days(minDaysToOffer)).toBe('mombasa cannot be reached and left in time');
    expect(days(300)).toBeNull();
    expect(days(minDaysToOffer - 1)).toBe(`only ${minDaysToOffer - 1} days are left`);
    expect(outsideOfferFault(world, state, { ...terms, lastDay: 22, kind: 'deliver', good: 'horses', units: 1, payment: 1 }))
      .toMatch(/^too few ports serve the errand in time \(0 of 3, 2 wanted\)/);
    expect(outsideOfferFault(world, state, { ...terms, lastDay: 300, kind: 'stayAway', port: 'cochin' }))
      .toBe('no trade there lately');
  });
});

describe('the check of an offer from outside, at its limits', () => {
  const terms = { patron: 'calicut', firstDay: null, deadline: 'thisSeason', change: 'spring-turn', great: false } as const;
  const envoy = (state: GameState, lastDay: number) =>
    outsideOfferFault(world, state, { ...terms, lastDay, kind: 'envoy', port: 'mombasa', payment: 1 });

  /** The whole days from today to Mombasa and back, sailing today with no coast held closed. */
  const thereAndBack = (state: GameState) => {
    const type = shipType(world, state.ship);
    const ship = { type: type.id, hull: type.sturdiness, crew: type.crewNeeded };
    const today = state.step / stepsPerDay;
    let time = today;
    for (const [from, to] of [['calicut', 'mombasa'], ['mombasa', 'calicut']] as const) {
      const way = portRoute(world, from, to);
      if (!way.ok) throw new Error(way.reason);
      time += usualVoyageDays(world, ship, state.seed, way.route, time);
    }
    return Math.floor(time) - today;
  };

  /** The fewest days left of which the share allowed holds so many. */
  const leftFor = (days: number) => Math.ceil(days / world.patrons.fitShare);

  it('allows the errand the share of the days left, and not a day more', () => {
    const state = game();
    const left = leftFor(thereAndBack(state));
    expect(envoy(state, left)).toBeNull();
    expect(envoy(state, left - 1)).toBe('mombasa cannot be reached and left in time');
  });

  // One test for each place a closed coast is looked at: in each only that one port is on it.
  it.each([
    ['the port she sets out from', 'calicut', 'colombo', 'colombo'],
    ['the port she is bound for', 'colombo', 'calicut', 'colombo'],
    ['the house she comes home to', 'colombo', 'colombo', 'calicut'],
  ])('holds a closed coast against %s', (_, from, port, house) => {
    const zone = world.wind.closedZones[0]!;
    let closes = 0;
    while (!usuallyClosed(world, zone.id, closes)) closes += 1;
    // Late enough that it is shut in every year, whenever this one closes it.
    closes += world.wind.maxShiftDays;
    const patron = world.patrons.patrons.find((entry) => entry.port === house)!.id;
    const fault = (day: number) => outsideOfferFault(
      world, game({ step: day * stepsPerDay, place: { kind: 'port', port: from } }),
      { ...terms, patron, lastDay: day + 40, kind: 'envoy', port, payment: 1 },
    );
    expect(fault(closes)).toBe(`${port} cannot be reached and left in time`);
    // The same days in the open season will do.
    expect(fault(closes - 120)).toBeNull();
  });

  it('waits for a closed coast to open', () => {
    const zone = world.wind.closedZones[0]!;
    let day = 0;
    while (!usuallyClosed(world, zone.id, day)) day += 1;
    const state = game({ step: day * stepsPerDay });
    expect(envoy(state, day + leftFor(thereAndBack(state)))).toBe('mombasa cannot be reached and left in time');
    expect(envoy(state, day + 400)).toBeNull();
  });
});

describe('the checks a career makes', () => {
  const months = { ...settings, endDate: { year: 1481, month: 3, day: 31 } };
  const spec = { seed: 3, player: 'courtier', port: 'calicut' } as const;
  const sound = { offerFaults, purchaseFault, stateFaults, wealthFault };
  const said = (checks: typeof sound) => playCareer(world, months, spec, checks).failures.map((failure) => failure.problem);

  it('include the offer each audience draws', { timeout: 60_000 }, () => {
    expect(said({ ...sound, offerFaults: (_, __, offer) => [`offer of ${offer.patron}`] })).toContain('offer of calicut');
  });

  it('include every purchase', { timeout: 60_000 }, () => {
    expect(said({ ...sound, purchaseFault: (_, port, good) => [`bought ${good} at ${port}`] }))
      .toContainEqual(expect.stringMatching(/^bought /));
  });

  it('include favours and standing after each command', { timeout: 60_000 }, () => {
    expect(said({ ...sound, stateFaults: () => ['the state'] })).toContain('the state');
  });

  it('include the wealth it ends with', { timeout: 60_000 }, () => {
    const result = playCareer(world, months, spec, { ...sound, wealthFault: (_, __, worth) => [`wealth ${worth}`] });
    expect(result.failures.map((failure) => failure.problem)).toEqual([`wealth ${result.worth}`]);
  });
});

describe('the check of the run as a whole', () => {
  it('is made of the share of courtiers holding property', { timeout: 120_000 }, async () => {
    // Too few months for any courtier to buy a house.
    const months = { ...settings, endDate: { year: 1481, month: 3, day: 31 } };
    const { runFailures } = await runSimulatedCareers(months, PLAYERS.length, () => false, join(tmpdir(), 'monsoon-career-runs-check.md'));
    expect(runFailures).toEqual([expect.stringMatching(/courtier careers hold property/)]);
  });
});

describe('the checks at the end of a career', () => {
  const retired = () => {
    const state = game();
    dispatch(state, { type: 'retire' }, world);
    return state;
  };

  it('report a career that did not end in a retirement', () => {
    expect(retirementFaults(world, game())).toEqual(['The career did not end in a retirement.']);
    expect(retirementFaults(world, retired())).toEqual([]);
  });

  it('report commands listed or taken after retirement', () => {
    const faults = retirementFaults(
      world, retired(), () => ({ ok: true, steps: 0, events: [] }), () => [{ type: 'sleep' }],
    );
    expect(faults).toContain('Commands are still listed after retirement: sleep.');
    expect(faults).toContain('A command was taken after retirement: askAudience.');
  });

  it('report wealth that is not silver less debts, whatever cargo is aboard', () => {
    const state = game({ silver: 1000, owed: 100, cargo: { rice: 5 } });
    state.patrons['aden']!.debt = 300;
    expect(worthOf(state)).toBe(600);
    expect(wealthFault(world, state, worthOf(state))).toEqual([]);
    expect(wealthFault(world, state, 1000)).toEqual(['Wealth is reckoned as 1000, but silver less debts is 600.']);
    // A single silver out either way.
    expect(wealthFault(world, state, 599)).toHaveLength(1);
    expect(wealthFault(world, state, 601)).toHaveLength(1);
  });

  it('report too few courtiers holding property', () => {
    const career = (player: string, held: number) => ({ player, property: Array<string>(held).fill('house') });
    const results = [career('courtier', 1), career('courtier', 0), career('courtier', 0), career('waiter', 0)];
    expect(houseShareFault(results, 0.5)).toEqual(['Only 0.333 of courtier careers hold property at the end, under the floor of 0.5.']);
    expect(houseShareFault(results, 0.3)).toEqual([]);
    expect(houseShareFault(results, 0.34)).toHaveLength(1);
    // A share just at the floor meets it.
    expect(houseShareFault([career('courtier', 1), career('courtier', 0)], 0.5)).toEqual([]);
  });

  it('sells what is aboard, then retires, but not where a sale would break a promise', () => {
    const state = game();
    state.cargo['rice'] = 2;
    state.cargoFrom['rice'] = { colombo: 2 };
    const view = () => ({ world, state, listed: legalCommands(state, world) });
    expect(windingUp(view())).toEqual({ type: 'sell', good: 'rice', quantity: 2 });
    state.favours = [{ ...favour(1, 'aden'), kind: 'stayAway', port: 'calicut' }];
    expect(windingUp(view())).toEqual({ type: 'retire' });
  });
});

describe('the courtier', () => {
  const years = { ...settings, endDate: { year: 1484, month: 12, day: 31 } };
  const spec = { seed: 3, player: 'courtier', port: 'calicut' } as const;

  // Two whole careers, some 15 s alone; many times that beside the runs the other files start.
  it('asks audiences, takes favours and finishes some, and the same again', { timeout: 300_000 }, () => {
    const result = playCareer(world, years, spec);
    expect(result.failures).toEqual([]);
    const sum = (pick: (values: number[]) => number[]) => pick([]).reduce((total, value) => total + value, 0);
    expect(sum(() => Object.values(result.audiences).map((tally) => tally.asked))).toBeGreaterThan(0);
    expect(sum(() => Object.values(result.favours).map((tally) => tally.offered))).toBeGreaterThan(0);
    expect(sum(() => Object.values(result.favours).map((tally) => tally.taken))).toBeGreaterThan(0);
    expect(sum(() => Object.values(result.favours).map((tally) => tally.done))).toBeGreaterThan(0);
    expect(replayFailures(world, result, playCareer(world, years, spec))).toEqual([]);
  });
});

describe('the end of every player\u2019s career', () => {
  const short = { ...settings, endDate: { year: 1481, month: 3, day: 31 } };

  it.each(PLAYERS)('is a retirement for the %s', { timeout: 60_000 }, (player) => {
    const result = playCareer(world, short, { seed: 5, player, port: 'calicut' });
    expect(result.failures).toEqual([]);
    expect(result.retired).toBe(true);
    expect(result.age).toBe(20);
  });

  it('is failed when no port is reached to retire in', () => {
    // Given no days after the end date in which to retire.
    const result = playCareer(world, { ...short, retireWithinDays: 0 }, { seed: 5, player: 'ledger-trader', port: 'calicut' });
    expect(result.failures.map((failure) => failure.problem)).toEqual(['The career did not end in a retirement.']);
  });
});

describe('a career', () => {
  const short = { ...settings, endDate: { year: 1481, month: 3, day: 31 } };
  const spec = { seed: 5, player: 'ledger-trader', port: 'calicut' } as const;

  it('runs to its end date, and the same again', () => {
    const first = playCareer(world, short, spec);
    expect(first.failures).toEqual([]);
    const days = toDayNumber(short.endDate, world.config.startDate) + 1;
    expect(first.daysAtSea + first.daysInPort).toBeGreaterThanOrEqual(days);
    expect(replayFailures(world, first, playCareer(world, short, spec))).toEqual([]);
  });

  it('is failed when the same seed gives a different game', () => {
    const first = playCareer(world, short, spec);
    const other = playCareer(world, short, { ...spec, seed: 6 });
    expect(replayFailures(world, first, other)).toEqual([expect.objectContaining({ problem: expect.stringMatching(/different game/) })]);
  });

  it('is failed when the player is stuck, and so does not reach its end', () => {
    const result = playCareer(world, { ...short, maxCommandsWithoutTime: 1 }, spec);
    expect(result.failures.map((failure) => failure.problem)).toEqual([
      expect.stringMatching(/player is stuck/),
      'The career did not reach its end date.',
    ]);
    expect(result.failureCount).toBe(2);
  });
});

describe('the deal', () => {
  it('spreads the careers evenly over players and ports', () => {
    const specs = Array.from({ length: 240 }, (_, k) => careerSpec(world, k));
    const pairs = specs.map((spec) => `${spec.player} ${spec.port}`);
    expect(new Set(pairs).size).toBe(PLAYERS.length * world.ports.length);
    expect(new Set(pairs.map((pair) => pairs.filter((each) => each === pair).length))).toEqual(new Set([4]));
    expect(specs.map((spec) => spec.seed)).toEqual(Array.from({ length: 240 }, (_, k) => k + 1));
  });

  it('replays one career in twenty, of every player', () => {
    const replayed = Array.from({ length: 2000 }, (_, k) => k).filter((k) => isReplayed(k, settings.fullReplayEvery));
    expect(replayed).toHaveLength(100);
    expect(new Set(replayed.map((k) => careerSpec(world, k).player)).size).toBe(PLAYERS.length);
  });
});

describe('the random player', () => {
  it('steers, on headings from its own random source', () => {
    const player = makePlayer('random', 3, 'calicut', settings);
    const state = game();
    const headings = Array.from({ length: 20 }, () => {
      const command = player({ world, state, listed: [{ type: 'steer', heading: 0 }] });
      return command.type === 'steer' ? command.heading : -1;
    });
    expect(headings.every((heading) => heading >= 0 && heading < 360)).toBe(true);
    expect(new Set(headings).size).toBe(20);
  });
});
