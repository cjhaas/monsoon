// The game in play: every change to it goes through `act`, which records what happened and
// saves the game when it should. No screen changes the game by any other way.

import type { MonsoonApi } from '../shell/api.ts';
import { AUTOSAVE_SLOT } from '../shell/slots.ts';
import {
  dayNumber, dispatch, toSave, type Command, type DispatchResult, type GameState, type SimEvent, type World,
} from '../sim/index.ts';
import type { App } from './app.ts';
import { autosaveDue, type AutosaveQuestion } from './autosave.ts';
import { addEvent } from './sailing-words.ts';
import { createWriteQueue, type WriteResult } from './write-queue.ts';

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
    void queue.save(AUTOSAVE_SLOT, toSave(world, state)).then((result) => {
      // A game that could not be written is still to be written.
      if (!result.ok) changed = true;
      problem(result.ok ? null : result.reason);
    });
  }

  const app: App = {
    world,
    host,
    debug,
    state: null,
    log: [],
    saveProblem: null,
    openPaused: false,

    begin(state: GameState, unsaved = false): void {
      app.state = state;
      app.log = [];
      delete app.chartView;
      app.saveProblem = null;
      // A game taken up again does not set off before the player says.
      app.openPaused = state.course !== null || state.place.kind === 'sea';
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
    },

    saveTo(slot: string): Promise<WriteResult> {
      return queue.save(slot, toSave(world, app.state!));
    },

    settled: () => queue.idle(),

    async beforeClose(): Promise<void> {
      autosave('quitting', []);
      await queue.idle();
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
