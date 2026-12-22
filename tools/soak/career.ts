// One career, played day by day with every rule checked.

import {
  dayNumber, dispatch, fromDayNumber, hashState, legalCommands, newGame, nextInt, seedRandom, toDayNumber,
  formatDate, type Command, type GameState, type SimEvent, type World,
} from '../../src/sim/index.ts';
import { checkSave, dayChecks, send } from './checks.ts';
import { makePlayer, worthOf, type PlayerName } from './players.ts';
import type { SoakSettings } from './settings.ts';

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
}

interface Lot {
  port: string;
  units: number;
  unitCost: number;
}

const FAILURES_KEPT = 50;

export function playCareer(world: World, settings: SoakSettings, spec: CareerSpec): CareerResult {
  const { stepsPerDay, startDate } = world.config;
  const endStep = (toDayNumber(settings.endDate, startDate) + 1) * stepsPerDay;
  const started = newGame(world, spec.seed, spec.port);
  if (!started.ok) throw new Error(started.reason);
  let state = started.state;

  const result: CareerResult = {
    ...spec, failures: [], failureCount: 0, finalHash: '', silver: 0, worth: 0, daysAtSea: 0, daysInPort: 0, voyagesCompleted: 0,
    stakes: 0, hunger: 0, thirst: 0, deserted: 0, shipsBought: 0, bought: {}, sold: {}, profit: {}, trades: {}, voyages: [],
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

  const note = (events: readonly SimEvent[], at: GameState) => {
    for (const event of events) {
      if (event.type === 'crewDied') {
        result[event.cause] += event.count;
        if (voyage !== null) voyage.lostCrew = true;
      } else if (event.type === 'crewLeft') result.deserted += event.count;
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

  const endOfDay = (at: GameState) => {
    for (const problem of check(at)) fail(problem, at);
    if (at.place.kind === 'sea') result.daysAtSea += 1;
    else result.daysInPort += 1;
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
      if (at.step % stepsPerDay === 0) endOfDay(at);
      if (at.step >= endStep || sent.events.some((event) => event.type === 'arrived')) break;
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
    if (command.type === 'repair') copy.silver -= command.points * world.harbour.repairSilverPerHullPoint;
    // Its events are counted from the copy, day by day.
    if (!passDays(copy, sent.steps, legalCommands(copy, world))) return false;
    if (command.type === 'repair') copy.ship.hull += command.points;
    // The career may end part-way through a wait, and the copy stops there.
    if (copy.step === state.step && hashState(copy) !== hashState(state)) {
      fail(`Passing the days of ${command.type} one by one gives a different game.`);
    }
    return true;
  };

  let idle = 0;
  try {
    while (state.step < endStep) {
      const listed = legalCommands(state, world);
      const command = player({ world, state, listed });
      const step = state.step;
      if (command.type === 'advanceTime') {
        if (!passDays(state, command.steps, listed)) break;
      } else if (command.type === 'waitForWind' || command.type === 'repair') {
        if (!longCommand(command, listed)) break;
      } else {
        const silver = state.silver;
        const atSea = state.place.kind === 'sea';
        const { result: sent, problems } = send(world, state, command, listed);
        for (const problem of problems) fail(problem);
        // A player whose command is refused would only send it again.
        if (!sent.ok) break;
        note(sent.events, state);
        if (command.type === 'sleep') endOfDay(state);
        else if (command.type === 'buyShip') result.shipsBought += 1;
        else if (command.type === 'clearCourse') voyage = null;
        else if (command.type === 'setCourse') {
          const to = command.destination.kind === 'port' ? command.destination.port : null;
          voyage = !atSea && to !== null ? { from: lastPort, to, step, lostCrew: false } : null;
        } else if (command.type === 'buy') {
          const { good, quantity } = command;
          result.bought[good] = (result.bought[good] ?? 0) + quantity;
          (lots[good] ??= []).push({ port: lastPort, units: quantity, unitCost: (silver - state.silver) / quantity });
        } else if (command.type === 'sell') {
          const { good, quantity } = command;
          const price = (state.silver - silver) / quantity;
          result.sold[good] = (result.sold[good] ?? 0) + quantity;
          // First bought, first sold.
          for (let left = quantity; left > 0; ) {
            const lot = lots[good]![0]!;
            const units = Math.min(left, lot.units);
            const gain = units * (price - lot.unitCost);
            result.profit[good] = (result.profit[good] ?? 0) + gain;
            const route = `${lot.port}|${lastPort}`;
            result.trades[route] = (result.trades[route] ?? 0) + gain;
            lot.units -= units;
            left -= units;
            if (lot.units === 0) lots[good]!.shift();
          }
        }
      }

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
  if (state.step < endStep) fail('The career did not reach its end date.');

  result.finalHash = hashState(state);
  result.silver = state.silver;
  result.worth = worthOf(world, state, lastPort);
  result.stakes = state.stakes;
  return result;
}

/** A career, and if asked a second playing of it that must end in the very same game. */
export function playAndReplay(world: World, settings: SoakSettings, spec: CareerSpec, replay: boolean): CareerResult {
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
