// One career, played day by day with every rule checked.

import {
  dayNumber, dispatch, fromDayNumber, hashState, legalCommands, newGame, nextInt, seedRandom, toDayNumber,
  formatDate, favourVoyage, settleCaught, lifeSummary, patronAt, repairQuote, shipType, unitsNotFrom, type Command, type Favour, type GameState, type SimEvent,
  type World,
} from '../../src/sim/index.ts';
import { checkSave, dayChecks, offerFaults, purchaseFault, retirementFaults, send, stateFaults, wealthFault } from './checks.ts';
import { answering, makePlayer, windingUp, worthOf, type PlayerName } from './players.ts';
import type { CareerRunsSettings } from './settings.ts';

export interface CareerSpec {
  seed: number;
  player: PlayerName;
  port: string;
}

export interface Failure extends CareerSpec {
  day: number;
  date: string;
  problem: string;
}

/** A passage from one port straight to another, with no change of course. */
export interface Voyage {
  from: string;
  to: string;
  /** The month and day of the month of leaving. */
  month: number;
  date: number;
  days: number;
  lostCrew: boolean;
}

/** What became of the favours of one patron and kind. */
export interface FavourTally {
  offered: number;
  taken: number;
  done: number;
  failed: number;
  /** Still held on retiring, and so given up. */
  held: number;
}

export interface AudienceTally {
  asked: number;
  /** Audiences with nothing on offer, whatever the reason. */
  nothing: number;
  /** Audiences at which an offer was due to be drawn, and those at which none could be. */
  drawn: number;
  drawnNothing: number;
}

export interface CareerResult extends CareerSpec {
  /** The first of them; `failureCount` counts them all. */
  failures: Failure[];
  failureCount: number;
  finalHash: string;
  silver: number;
  worth: number;
  daysAtSea: number;
  daysInPort: number;
  voyagesCompleted: number;
  stakes: number;
  /** Calls at settlements. */
  calls: number;
  hunger: number;
  thirst: number;
  deserted: number;
  shipsBought: number;
  /** By good id. */
  bought: Record<string, number>;
  sold: Record<string, number>;
  profit: Record<string, number>;
  /** Profit by "from|to": the port bought in and the port sold in. */
  trades: Record<string, number>;
  voyages: Voyage[];
  /** By "patron|kind|great", great being "great" or "ordinary". */
  favours: Record<string, FavourTally>;
  /** Failed favours by "kind|reason". */
  failReasons: Record<string, number>;
  /** By "patron|month", the month as 1 to 12. */
  audiences: Record<string, AudienceTally>;
  /** By patron id: the band at the end and the highest ever held. */
  standing: Record<string, { band: string; highest: string }>;
  titles: string[];
  property: { patron: string; tier: string }[];
  propertySpent: number;
  yearlyYield: number;
  age: number;
  score: number;
  /** The place of the closing line in the data, from 0. */
  closingLine: number;
  /** Times a sum owed to a house began, and what is owed at the end. */
  debtsBegun: number;
  owingAtEnd: number;
  retired: boolean;
  /** The highest silver at the end of any day. */
  mostSilver: number;
  /** What was met at sea and what came of it. */
  sea: SeaTally;
}

export interface SeaTally {
  sails: number;
  traders: number;
  pirates: number;
  squalls: number;
  reefsSighted: number;
  reefStrikes: number;
  bearAway: number;
  gaveUp: number;
  caught: number;
  silverLost: number;
  cargoLost: number;
}

export const noSea = (): SeaTally => ({
  sails: 0, traders: 0, pirates: 0, squalls: 0, reefsSighted: 0, reefStrikes: 0, bearAway: 0, gaveUp: 0, caught: 0,
  silverLost: 0, cargoLost: 0,
});

interface Lot {
  port: string;
  units: number;
  unitCost: number;
}

const FAILURES_KEPT = 50;

/** The checks a test stands in for, to see that each is made and what it says recorded. */
const CHECKS = { offerFaults, purchaseFault, stateFaults, wealthFault };

export function playCareer(world: World, settings: CareerRunsSettings, spec: CareerSpec, checks = CHECKS): CareerResult {
  const { stepsPerDay, startDate } = world.config;
  const endStep = (toDayNumber(settings.endDate, startDate) + 1) * stepsPerDay;
  const stopStep = endStep + settings.retireWithinDays * stepsPerDay;
  const started = newGame(world, spec.seed, spec.port);
  if (!started.ok) throw new Error(started.reason);
  let state = started.state;

  const result: CareerResult = {
    ...spec, failures: [], failureCount: 0, finalHash: '', silver: 0, worth: 0, daysAtSea: 0, daysInPort: 0, voyagesCompleted: 0,
    stakes: 0, calls: 0, hunger: 0, thirst: 0, deserted: 0, shipsBought: 0, bought: {}, sold: {}, profit: {}, trades: {}, voyages: [],
    favours: {}, failReasons: {}, audiences: {}, standing: {}, titles: [], property: [], propertySpent: 0, yearlyYield: 0,
    age: 0, score: 0, closingLine: 0, debtsBegun: 0, owingAtEnd: 0, retired: false, mostSilver: 0, sea: noSea(),
  };
  /** Every favour taken, as it was last seen. */
  const taken = new Map<number, Favour>();
  /** Deliveries whose goods have been aboard while the favour could still be done. */
  const aboardInTime = new Set<number>();
  const homeOf = (favour: Favour) => world.patrons.patrons.find((patron) => patron.id === favour.patron)!.port;
  const noteAboard = (at: GameState) => {
    for (const favour of at.favours) {
      if (favour.kind !== 'deliver' || aboardInTime.has(favour.id)) continue;
      if (unitsNotFrom(at, favour.good, homeOf(favour)) < favour.units) continue;
      // With a full crew: hands paid off in port do not make a favour late.
      const crew = Math.max(at.ship.crew, shipType(world, at.ship).crewNeeded);
      const fit = favourVoyage(world, { ...at, ship: { ...at.ship, crew } }, favour)?.fit;
      if (fit === 'inTime' || fit === 'tight') aboardInTime.add(favour.id);
    }
  };
  const see = (at: GameState) => {
    for (const favour of at.favours) taken.set(favour.id, structuredClone(favour));
    noteAboard(at);
  };
  const tally = (patron: string, kind: string, great: boolean): FavourTally =>
    (result.favours[`${patron}|${kind}|${great ? 'great' : 'ordinary'}`] ??= { offered: 0, taken: 0, done: 0, failed: 0, held: 0 });
  const tallyOf = (favour: Favour) => tally(favour.patron, favour.kind, favour.great);
  const whyFailed = (favour: Favour, at: GameState): string => {
    switch (favour.kind) {
      case 'deliver':
        // Goods that came aboard only when it was already too late count as not aboard.
        return unitsNotFrom(at, favour.good, homeOf(favour)) < favour.units || !aboardInTime.has(favour.id)
          ? 'last day passed with the goods not aboard' : 'goods aboard but not handed over in time';
      case 'houseGoods':
        if (!favour.calledElsewhere) return 'sum unpaid: no other port called at';
        return at.silver < favour.sum ? 'sum unpaid: not enough silver' : 'sum unpaid: not brought back in time';
      case 'envoy':
        return favour.party === 'aboard' ? 'the named port not reached' : 'reply not brought back in time';
      case 'stayAway':
        return 'traded at the rival port';
    }
  };
  const fail = (problem: string, at: GameState = state) => {
    result.failureCount += 1;
    // A broken rule would fail every day after; the first few say it all.
    if (result.failures.length >= FAILURES_KEPT) return;
    const day = dayNumber(at, world);
    result.failures.push({ ...spec, day, date: formatDate(fromDayNumber(day, startDate)), problem });
  };

  const player = makePlayer(spec.player, spec.seed, spec.port, settings);
  const check = dayChecks(world, settings.maxDaysKeptInPort);
  const saveDay = nextInt(seedRandom((spec.seed + 0x8000_0000) >>> 0), 1, Math.floor(endStep / stepsPerDay) - 1);
  let saved = false;
  let lastPort = spec.port;
  const lots: Record<string, Lot[]> = {};
  let voyage: { from: string; to: string; step: number; lostCrew: boolean } | null = null;

  /** Where trade is being done: the settlement the ship lies at, or the port last arrived in. */
  const tradingAt = () => (state.place.kind === 'settlement' ? state.place.settlement : lastPort);

  const note = (events: readonly SimEvent[], at: GameState) => {
    for (const event of events) {
      const { sea } = result;
      if (event.type === 'sighted') sea[event.what === 'sail' ? 'sails' : event.what === 'squall' ? 'squalls' : 'reefsSighted'] += 1;
      else if (event.type === 'traderKnown') sea.traders += 1;
      else if (event.type === 'piratesKnown') sea.pirates += 1;
      else if (event.type === 'bearAway') sea.bearAway += 1;
      else if (event.type === 'piratesGaveUp') sea.gaveUp += 1;
      else if (event.type === 'caught') sea.caught += 1;
      else if (event.type === 'hoveTo' && event.why === 'reef' && event.points > 0) sea.reefStrikes += 1;
      else if (event.type === 'taken') {
        sea.silverLost += event.silver;
        for (const [good, units] of Object.entries(event.cargo)) {
          sea.cargoLost += units;
          spend(good, units);
        }
      }
      if (event.type === 'crewDied') {
        result[event.cause] += event.count;
        if (voyage !== null) voyage.lostCrew = true;
      } else if (event.type === 'crewLeft') result.deserted += event.count;
      else if (event.type === 'favourAccepted') {
        see(at);
        tallyOf(taken.get(event.favour)!).taken += 1;
      } else if (event.type === 'favourDone' || event.type === 'replyDelivered' || event.type === 'stayAwayKept') {
        const favour = taken.get(event.favour)!;
        tallyOf(favour).done += 1;
        // Goods handed over are no longer there to be sold.
        if (favour.kind === 'deliver') spend(favour.good, favour.units);
      } else if (event.type === 'favourFailed' || event.type === 'envoyFailed' || event.type === 'stayAwayBroken') {
        const favour = taken.get(event.favour)!;
        tallyOf(favour).failed += 1;
        const reason = `${favour.kind}|${whyFailed(favour, at)}`;
        result.failReasons[reason] = (result.failReasons[reason] ?? 0) + 1;
      } else if (event.type === 'calledAt') {
        // A voyage broken for a settlement is not one from port to port.
        voyage = null;
        result.calls += 1;
      } else if (event.type === 'goodsAboard') {
        (lots[event.good] ??= []).push({ port: lastPort, units: event.units, unitCost: event.sum / event.units });
      } else if (event.type === 'debtBegun') result.debtsBegun += 1;
      else if (event.type === 'propertyBought') result.propertySpent += event.price;
      else if (event.type === 'arrived') {
        result.voyagesCompleted += 1;
        lastPort = event.port;
        if (voyage !== null && voyage.to === event.port) {
          const left = fromDayNumber(Math.floor(voyage.step / stepsPerDay), startDate);
          result.voyages.push({
            from: voyage.from, to: voyage.to, month: left.month, date: left.day,
            days: Math.ceil((at.step - voyage.step) / stepsPerDay), lostCrew: voyage.lostCrew,
          });
        }
        voyage = null;
      }
    }
  };

  /** Takes units from the lots, first bought first; `each` hears of every lot drawn on. */
  function spend(good: string, units: number, each: (lot: Lot, units: number) => void = () => {}): void {
    const held = lots[good] ?? [];
    for (let left = units; left > 0 && held.length > 0; ) {
      const lot = held[0]!;
      const some = Math.min(left, lot.units);
      each(lot, some);
      lot.units -= some;
      left -= some;
      if (lot.units === 0) held.shift();
    }
  }

  const endOfDay = (at: GameState) => {
    for (const problem of check(at)) fail(problem, at);
    result.mostSilver = Math.max(result.mostSilver, at.silver);
    if (at.place.kind === 'port') result.daysInPort += 1;
    else result.daysAtSea += 1;
  };

  /** Sends `advanceTime` a day at a time, stopping as the whole command would on arrival. */
  const passDays = (at: GameState, steps: number, listed: readonly Command[]): boolean => {
    let left = steps;
    while (left > 0) {
      const chunk = Math.min(left, stepsPerDay - (at.step % stepsPerDay));
      const { result: sent, problems } = send(world, at, { type: 'advanceTime', steps: chunk }, listed);
      for (const problem of problems) fail(problem, at);
      if (!sent.ok) return false;
      left -= sent.steps;
      note(sent.events, at);
      see(at);
      if (at.step % stepsPerDay === 0) endOfDay(at);
      if (at.step >= stopStep || at.meetings.caughtBy !== null
        || sent.events.some((event) => event.type === 'arrived' || event.type === 'calledAt')) break;
    }
    return true;
  };

  /**
   * Waits and repairs pass many days in one command. The command is sent as it is, and the
   * same days are then passed one at a time on a copy, to check each and to compare.
   */
  const longCommand = (command: Command, listed: readonly Command[]): boolean => {
    const copy = structuredClone(state);
    const { result: sent, problems } = send(world, state, command, listed);
    for (const problem of problems) fail(problem);
    if (!sent.ok) return false;
    if (command.type === 'repair') copy.silver -= repairQuote(world, copy, command.points).silver;
    if (command.type === 'payPirates' || command.type === 'giveCargo') {
      const taking: SimEvent[] = [];
      settleCaught(world, copy, command.type === 'payPirates' ? 'pay' : 'give', taking);
      note(taking, copy);
    }
    // Its events are counted from the copy, day by day.
    if (!passDays(copy, sent.steps, legalCommands(copy, world))) return false;
    if (command.type === 'repair') copy.ship.hull += command.points;
    // The career may end part-way through a wait, and the copy stops there.
    if (copy.step === state.step && hashState(copy) !== hashState(state)) {
      fail(`Passing the days of ${command.type} one by one gives a different game.`);
    }
    return true;
  };

  /** An audience, with the offer it draws checked at once, from where it was drawn. */
  const audience = (command: Command, listed: readonly Command[]): boolean => {
    const patron = patronAt(world, (state.place as { port: string }).port)!;
    const before = state.patrons[patron.id]!;
    const today = dayNumber(state, world);
    const due = before.debt === 0 && !state.favours.some((favour) => favour.patron === patron.id)
      && (before.offerUntil === null || today >= before.offerUntil);
    const { result: sent, problems } = send(world, state, command, listed);
    for (const problem of problems) fail(problem);
    if (!sent.ok) return false;
    const heard = sent.events.find((event) => event.type === 'audience')!;
    const { month } = fromDayNumber(today, startDate);
    const count = (result.audiences[`${patron.id}|${month}`] ??= { asked: 0, nothing: 0, drawn: 0, drawnNothing: 0 });
    count.asked += 1;
    if (heard.offer === null) count.nothing += 1;
    if (due) {
      count.drawn += 1;
      const offer = state.patrons[patron.id]!.offer;
      if (offer === null) count.drawnNothing += 1;
      else {
        tally(patron.id, offer.kind, offer.great).offered += 1;
        for (const problem of checks.offerFaults(world, state, offer)) fail(problem);
      }
    }
    note(sent.events, state);
    return true;
  };

  let idle = 0;
  try {
    while (state.retired === null && state.step < stopStep) {
      const listed = legalCommands(state, world);
      const view = { world, state, listed };
      const command = state.step < endStep ? player(view) : answering((at) => windingUp(at, spec.player === 'courtier'))(view);
      const step = state.step;
      if (command.type === 'advanceTime') {
        if (!passDays(state, command.steps, listed)) break;
      } else if (command.type === 'waitForWind' || command.type === 'repair' || command.type === 'payPirates' || command.type === 'giveCargo') {
        if (!longCommand(command, listed)) break;
      } else if (command.type === 'askAudience') {
        if (!audience(command, listed)) break;
      } else {
        if (command.type === 'retire') for (const favour of state.favours) tallyOf(favour).held += 1;
        const silver = state.silver;
        const fromPort = state.place.kind === 'port';
        const { result: sent, problems } = send(world, state, command, listed);
        for (const problem of problems) fail(problem);
        // A player whose command is refused would only send it again.
        if (!sent.ok) break;
        note(sent.events, state);
        if (command.type === 'sleep') endOfDay(state);
        else if (command.type === 'buyShip') result.shipsBought += 1;
        else if (command.type === 'clearCourse' || command.type === 'steer') voyage = null;
        else if (command.type === 'setCourse') {
          const to = command.destination.kind === 'port' ? command.destination.port : null;
          voyage = fromPort && to !== null ? { from: lastPort, to, step, lostCrew: false } : null;
        } else if (command.type === 'buy') {
          const { good, quantity } = command;
          for (const problem of checks.purchaseFault(world, tradingAt(), good)) fail(problem);
          result.bought[good] = (result.bought[good] ?? 0) + quantity;
          (lots[good] ??= []).push({ port: tradingAt(), units: quantity, unitCost: (silver - state.silver) / quantity });
        } else if (command.type === 'sell') {
          const { good, quantity } = command;
          const price = (state.silver - silver) / quantity;
          result.sold[good] = (result.sold[good] ?? 0) + quantity;
          spend(good, quantity, (lot, units) => {
            const gain = units * (price - lot.unitCost);
            result.profit[good] = (result.profit[good] ?? 0) + gain;
            const route = `${lot.port}|${tradingAt()}`;
            result.trades[route] = (result.trades[route] ?? 0) + gain;
          });
        }
      }

      see(state);
      for (const problem of checks.stateFaults(world, state)) fail(problem);
      idle = state.step === step ? idle + 1 : 0;
      if (idle > settings.maxCommandsWithoutTime) {
        fail(`The player is stuck: ${idle} commands with no time passing, the last ${JSON.stringify(command)}.`);
        break;
      }
      if (!saved && dayNumber(state, world) >= saveDay) {
        saved = true;
        const loaded = checkSave(world, state);
        for (const problem of loaded.problems) fail(problem);
        state = loaded.state;
      }
    }
  } catch (error) {
    fail(`The game could not be played on: ${(error as Error).stack ?? String(error)}`);
  }
  if (state.retired === null && state.step < endStep) fail('The career did not reach its end date.');
  else for (const problem of retirementFaults(world, state)) fail(problem);

  result.finalHash = hashState(state);
  result.silver = state.silver;
  result.worth = worthOf(state);
  for (const problem of checks.wealthFault(world, state, result.worth)) fail(problem);
  result.stakes = state.stakes;
  const summary = lifeSummary(world, state);
  for (const patron of summary.patrons) {
    result.standing[patron.id] = { band: patron.band.id, highest: state.patrons[patron.id]!.highestBand };
    if (patron.title !== null) result.titles.push(patron.id);
    for (const { tier } of patron.properties) result.property.push({ patron: patron.id, tier });
    result.owingAtEnd += patron.debt;
  }
  result.yearlyYield = summary.yearlyYield;
  result.age = summary.age;
  result.score = summary.score;
  result.closingLine = world.career.closingLines.findIndex((row) => row.line === summary.closingLine);
  result.retired = summary.retired;
  return result;
}

/** A career, and if asked a second playing of it that must end in the very same game. */
export function playAndReplay(world: World, settings: CareerRunsSettings, spec: CareerSpec, replay: boolean): CareerResult {
  const result = playCareer(world, settings, spec);
  if (replay) {
    const different = replayFailures(world, result, playCareer(world, settings, spec));
    result.failures.push(...different);
    result.failureCount += different.length;
  }
  return result;
}

export function replayFailures(world: World, first: CareerResult, second: CareerResult): Failure[] {
  if (first.finalHash === second.finalHash) return [];
  const { seed, player, port } = first;
  const day = first.daysAtSea + first.daysInPort;
  const date = formatDate(fromDayNumber(day, world.config.startDate));
  return [{ seed, player, port, day, date, problem: 'The same seed, player and port gave a different game.' }];
}
