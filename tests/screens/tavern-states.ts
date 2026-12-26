// Games that put the tavern in each of its states, loaded through a save.

import type { GameState } from '../../src/sim';
import { onDay } from './career-states';
import { arrived } from './port-states';
import { captain, world } from './patron-states';

/**
 * A few days after the spring turn of 1481, with seed 1: the India wind has newly set in,
 * and the other wind is not expected for half a year or more.
 */
export const nextWindFarOff = () => arrived(onDay(captain(), 165));

/**
 * Nothing worth telling: all but the last unit of everything here has been bought, so that
 * no price elsewhere is above the price here. A constructed state: the game accepts it, but
 * no captain could buy a port down this far.
 */
export function noRumour(): GameState {
  const state = captain('muscat');
  for (const good of world.goods) state.markets['muscat']![good.id] = 1;
  return state;
}
