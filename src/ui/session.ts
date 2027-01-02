// The game in play: every change to it goes through `act`, which records what happened and
// saves the game when it should. No screen changes the game by any other way.

import type { MonsoonApi } from '../shell/api.ts';
import { AUTOSAVE_SLOT, isRetiredSlot, retiredSlot } from '../shell/slots.ts';
import {
  dayNumber, dispatch, hashState, toSave, type Command, type DispatchResult, type GameState, type SimEvent, type World,
} from '../sim/index.ts';
import type { App } from './app.ts';
import { autosaveDue, type AutosaveQuestion } from './autosave.ts';
import { addEvent } from './sailing-words.ts';
import { readSlot } from './saved.ts';
import { createWriteQueue, plainReason, type WriteResult } from './write-queue.ts';

export function createApp(world: World, host: MonsoonApi, debug: boolean): App {
  /** Set by tests, through the debug handle, to make writing fail. */
  let failing: string | null = null;
  const queue = createWriteQueue(async (slot, text) => {
    if (failing !== null) throw new Error(failing);
    await host.saves.write(slot, text);
  });
  const listeners = new Set<() => void>();
  let changed = false;
  let savedDay = 0;
  /** The careers being looked for, and written where no slot of their own holds them. */
  let keeping: Promise<void> = Promise.resolve();

  function problem(reason: string | null): void {
    app.saveProblem = reason === null ? null : `The game could not be saved: ${reason}`;
    listeners.forEach((each) => each());
  }

  function autosave(reason: AutosaveQuestion['reason'], events: readonly SimEvent[]): void {
    const { state } = app;
    if (state === null) return;
    const day = dayNumber(state, world);
    const everyDays = world.config.autosaveEveryDays;
    if (!autosaveDue({ reason, changed, daysSince: day - savedDay, everyDays, events })) return;
    changed = false;
    savedDay = day;
    const text = toSave(world, state);
    const writes = [queue.save(AUTOSAVE_SLOT, text)];
    // A retired career is kept besides in a slot of its own, which no later game writes.
    if (state.retired !== null) writes.push(queue.save(retiredSlot(hashState(state)), text));
    // Each answered as it comes, so that what is wrong is known by the time the queue is idle;
    // and one write that worked does not hide another that failed.
    let failure: string | null = null;
    for (const write of writes) {
      void write.then((result) => {
        if (!result.ok) {
          // A game that could not be written is still to be written.
          changed = true;
          failure = result.reason;
        }
        problem(failure);
      });
    }
  }

  /** Writes a retired career to its own slot unless a slot of that kind already holds it. */
  async function keep(career: string, text: string): Promise<void> {
    try {
      await queue.idle();
      for (const slot of (await host.saves.list()).filter(isRetiredSlot)) {
        const held = await readSlot(world, host, slot);
        if (held.kind === 'game' && hashState(held.loaded.state) === career) return;
      }
      const result = await queue.save(retiredSlot(career), text);
      if (!result.ok) problem(result.reason);
    } catch (error) {
      problem(plainReason(error));
    }
  }

  const app: App = {
    world,
    host,
    debug,
    state: null,
    log: [],
    saveProblem: null,
    clock: { speed: world.config.speedSettings[0]!, paused: false, carry: 0 },
    notice: null,

    begin(state: GameState, unsaved = false, news: readonly SimEvent[] = []): void {
      app.state = state;
      app.log = [];
      for (const event of news) addEvent(app.log, dayNumber(state, world), event);
      delete app.chartView;
      delete app.ledgerWay;
      app.saveProblem = null;
      // A game taken up again does not set off before the player says.
      const paused = state.course !== null || state.heading !== null || state.place.kind === 'sea';
      app.clock = { speed: world.config.speedSettings[0]!, paused, carry: 0 };
      app.notice = null;
      changed = unsaved;
      savedDay = dayNumber(state, world);
    },

    act(command: Command): DispatchResult {
      const state = app.state!;
      const since = dayNumber(state, world);
      const result = dispatch(state, command, world);
      if (!result.ok) return result;
      changed = true;
      const day = dayNumber(state, world);
      for (const event of result.events) addEvent(app.log, day, event, since);
      autosave('command', result.events);
      return result;
    },

    leave(): void {
      autosave('leaving', []);
      app.state = null;
      app.log = [];
      app.saveProblem = null;
      delete app.chartView;
      delete app.ledgerWay;
    },

    saveTo(slot: string): Promise<WriteResult> {
      return queue.save(slot, toSave(world, app.state!));
    },

    keepCareer(): void {
      const { state } = app;
      if (state === null || state.retired === null) return;
      const [career, text] = [hashState(state), toSave(world, state)];
      keeping = keeping.then(() => keep(career, text));
    },

    settled: () => keeping.then(() => queue.idle()),

    async beforeClose(): Promise<void> {
      autosave('quitting', []);
      await app.settled();
    },

    async quit(): Promise<void> {
      await app.beforeClose();
      host.quit?.();
    },

    onSaveProblem(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    failSaves(reason: string | null): void {
      failing = reason;
    },
  };
  return app;
}
