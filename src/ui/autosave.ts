// When the game saves itself. Pure, so that each rule can be tested without a screen.

import type { SimEvent } from '../sim/index.ts';

export interface AutosaveQuestion {
  /** A command that was accepted, or the player on the way out. */
  reason: 'command' | 'leaving' | 'quitting';
  /** Whether anything has been done since the game was begun, loaded or last autosaved. */
  changed: boolean;
  /** Game days since the last autosave. */
  daysSince: number;
  everyDays: number;
  /** What happened in the command. */
  events: readonly SimEvent[];
}

export function autosaveDue({ reason, changed, daysSince, everyDays, events }: AutosaveQuestion): boolean {
  // A game merely looked at must not replace the autosave of another.
  if (!changed) return false;
  if (reason !== 'command') return true;
  return daysSince >= everyDays || events.some((event) => event.type === 'arrived' || event.type === 'calledAt' || event.type === 'retired');
}
