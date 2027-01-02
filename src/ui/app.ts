import type { View } from '../chart/view.ts';
import type { MonsoonApi } from '../shell/api.ts';
import type { Command, DispatchResult, GameState, SimEvent, World } from '../sim/index.ts';
import type { LogEntry } from './sailing-words.ts';
import type { WriteResult } from './write-queue.ts';

export interface Clock {
  speed: number;
  paused: boolean;
  /** The part of a step passed on the screen but not yet in the game. */
  carry: number;
}

export interface Notice {
  text: string;
  loss: boolean;
  /** The step at which it was said. */
  step: number;
  /** Set for news that has its place beside the ship. */
  atShip: boolean;
  /** The settlement it is written beside, on the sailing view's map. */
  settlement?: string;
}

export interface App {
  world: World;
  /** The game being played, or null at the title. */
  state: GameState | null;
  host: MonsoonApi;
  /** True with `?debug=1`, which gives tests a handle on the chart. */
  debug: boolean;
  /** The ledger's switch as the player last set it; unset, the cargo aboard decides. Not saved. */
  ledgerWay?: 'sell' | 'buy';
  /** Where the sea chart was last looked at from. */
  chartView?: View;
  /** The latest things that happened at sea. */
  log: LogEntry[];
  /** The line saying the game could not save itself, or null. */
  saveProblem: string | null;
  /** The one clock of the sailing view and the planning chart. */
  clock: Clock;
  /** The latest news to be shown at sea, or null. */
  notice: Notice | null;
  /** Takes up a game, new or loaded. `unsaved` is for one that no save holds as it is; `news` is told at once. */
  begin(state: GameState, unsaved?: boolean, news?: readonly SimEvent[]): void;
  /** The one way a screen changes the game. */
  act(command: Command): DispatchResult;
  /** Saves as need be and puts the game down. */
  leave(): void;
  saveTo(slot: string): Promise<WriteResult>;
  /** Gives the retired career in hand a slot of its own, if no slot of that kind holds it. */
  keepCareer(): void;
  /** Resolves when no save is still being written. */
  settled(): Promise<void>;
  quit(): Promise<void>;
  /** Makes the save a closing window calls for, and resolves when it is written. */
  beforeClose(): Promise<void>;
  /** Returns what stops the listening. */
  onSaveProblem(listener: () => void): () => void;
  /** For tests: every write fails with this reason, or null to write again. */
  failSaves(reason: string | null): void;
}

export type ScreenName = 'title' | 'newGame' | 'load' | 'port' | 'market' | 'tavern' | 'shipyard' | 'wait' | 'calendar' | 'ledger' | 'chart' | 'sea' | 'save' | 'audience' | 'favours'
  | 'property' | 'retire' | 'summary';

/** Where a game taken up is gone on with: a retired career is only ever read. */
export function screenFor(state: GameState): ScreenName {
  if (state.retired !== null) return 'summary';
  return ashoreScreen(state) ?? 'sea';
}

/** The screen of the place the ship lies at, a city\u2019s or a settlement\u2019s; null at sea. */
export function ashoreScreen(state: GameState): 'port' | null {
  return state.place.kind === 'sea' ? null : 'port';
}

export type Show = (name: ScreenName) => void;

/** Fills the root and returns what clears it. */
export type Screen = (root: HTMLElement, app: App, show: Show) => () => void;
