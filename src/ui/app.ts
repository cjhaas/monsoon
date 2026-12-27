import type { View } from '../chart/view.ts';
import type { MonsoonApi } from '../shell/api.ts';
import type { Command, DispatchResult, GameState, SimEvent, World } from '../sim/index.ts';
import type { LogEntry } from './sailing-words.ts';
import type { WriteResult } from './write-queue.ts';

export interface App {
  world: World;
  /** The game being played, or null at the title. */
  state: GameState | null;
  host: MonsoonApi;
  /** True with `?debug=1`, which gives tests a handle on the chart. */
  debug: boolean;
  /** Where the sea chart was last looked at from. */
  chartView?: View;
  /** The latest things that happened at sea. */
  log: LogEntry[];
  /** The line saying the game could not save itself, or null. */
  saveProblem: string | null;
  /** Set when a game is taken up mid-voyage, for the chart to open with its clock stopped. */
  openPaused: boolean;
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

export type ScreenName = 'title' | 'newGame' | 'load' | 'port' | 'market' | 'tavern' | 'shipyard' | 'wait' | 'calendar' | 'ledger' | 'chart' | 'save' | 'audience' | 'favours'
  | 'property' | 'retire' | 'summary';

/** Where a game taken up is gone on with: a retired career is only ever read. */
export function screenFor(state: GameState): ScreenName {
  if (state.retired !== null) return 'summary';
  return state.place.kind === 'sea' ? 'chart' : 'port';
}

export type Show = (name: ScreenName) => void;

/** Fills the root and returns what clears it. */
export type Screen = (root: HTMLElement, app: App, show: Show) => () => void;
