// The handle on a map that `?debug=1` gives the screen tests, the same for both views of the sea.

import type { Chart } from '../chart/chart.ts';
import type { Drawn } from '../chart/scene.ts';
import { project } from '../chart/view.ts';
import type { GameState, Position, World } from '../sim/index.ts';
import type { App } from './app.ts';
import type { LogEntry } from './sailing-words.ts';
import type { Voyage } from './voyage.ts';

declare global {
  interface Window {
    /** Only with `?debug=1`, for tests. */
    monsoonChart?: Pick<Chart, 'view' | 'marks' | 'timings' | 'settling'> & {
      project(position: Position): { x: number; y: number };
      /** A copy of the game. */
      state(): GameState;
      /** Jumps a game not yet sailed to another day. */
      setDay(day: number): void;
      /** Every part of the sea has been seen. */
      seeAll(): void;
      clock(): { speed: number; paused: boolean; following: boolean };
      drawn(): Drawn | null;
      /** Puts these in the news. */
      tell(log: LogEntry[]): void;
    };
  }
}

export interface Handle {
  app: App;
  world: World;
  chart: Chart;
  trip: Voyage;
  drawn(): Drawn | null;
  following(): boolean;
  /** Whether something lies over the screen. */
  covered(): boolean;
  refresh(): void;
}

export function setHandle({ app, world, chart, trip, drawn, following, covered, refresh }: Handle): void {
  if (!app.debug) return;
  const { view, marks, timings, settling } = chart;
  const state = app.state!;
  window.monsoonChart = {
    view,
    marks,
    timings,
    settling,
    project: (position) => project(view(), position),
    state: () => structuredClone(state),
    setDay(day) {
      state.step = day * world.config.stepsPerDay;
      refresh();
    },
    seeAll: () => trip.seeAll(),
    clock: () => ({ speed: app.clock.speed, paused: app.clock.paused || covered(), following: following() }),
    drawn,
    tell(log) {
      app.log = log;
      refresh();
    },
  };
}
