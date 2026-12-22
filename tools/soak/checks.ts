// The rules a career is held to. Each check gives a plain sentence naming the fault.

import {
  anchorageOf, canReach, canSetCourseToPort, checkInvariants, dayNumber, dispatch, fromSave, hashState,
  tileAt, toSave, type Command, type DispatchResult, type GameState, type World,
} from '../../src/sim/index.ts';

/** Whether some port can be made for from where the ship is. */
function somePortReachable(world: World, state: GameState): boolean {
  const { place } = state;
  if (place.kind === 'sea') return world.ports.some((port) => canSetCourseToPort(world, state, port.id));
  // In port a closed coast may hold the ship: that is judged by how long it lasts. So ask with all open.
  const from = anchorageOf(world, place.port);
  const tile = tileAt(world.grid, from.longitude, from.latitude);
  return world.ports.some(
    (port) => port.id !== place.port && canReach(world, [], tile, world.grid.anchorages[port.id]!),
  );
}

/** The checks made at the end of every game day, which remember the days before. */
export function dayChecks(world: World, maxDaysKept: number) {
  let lastStep = -1;
  let daysKept = 0;
  return (state: GameState): string[] => {
    const problems = checkInvariants(world, state);
    if (state.step <= lastStep) problems.push(`The date did not move forward: step ${state.step} after ${lastStep}.`);
    lastStep = state.step;
    // A state this broken cannot be asked where it may sail.
    const placed = state.place.kind === 'sea' || world.ports.some((port) => port.id === (state.place as { port: string }).port);
    if (!placed) return problems;
    if (!somePortReachable(world, state)) problems.push('No port can be reached from where the ship is.');
    const { place } = state;
    const kept = place.kind === 'port' && !world.ports.some((port) => canSetCourseToPort(world, state, port.id));
    daysKept = kept ? daysKept + 1 : 0;
    // Once for each such spell, not every day of it.
    if (daysKept === maxDaysKept + 1) {
      problems.push(`The port has kept the ship from leaving for more than ${maxDaysKept} days (day ${dayNumber(state, world)}).`);
    }
    return problems;
  };
}

/** Saves and loads the game: the loaded copy to carry on with, and what went wrong. */
export function checkSave(
  world: World,
  state: GameState,
  load: typeof fromSave = fromSave,
): { state: GameState; problems: string[] } {
  const result = load(world, toSave(world, state));
  if (!result.ok) return { state, problems: [`The save could not be loaded: ${result.reason}`] };
  if (hashState(result.state) !== hashState(state)) {
    return { state, problems: ['The save loads as a different game.'] };
  }
  return { state: result.state, problems: [] };
}

const key = (command: Command): string => {
  switch (command.type) {
    case 'setCourse':
      return `setCourse ${command.destination.kind === 'port' ? command.destination.port : 'sea'}`;
    case 'buy':
    case 'sell':
      return `${command.type} ${command.good}`;
    case 'buyShip':
      return `buyShip ${command.ship}`;
    case 'waitForWind':
      return `waitForWind ${command.change}`;
    default:
      return command.type;
  }
};

/**
 * Whether the command is one of those listed, whatever its amounts. A course to a point
 * at sea counts as listed when any course is: the list gives ports only.
 */
export function isListed(listed: readonly Command[], command: Command): boolean {
  if (command.type === 'setCourse' && command.destination.kind === 'sea') {
    return listed.some((entry) => entry.type === 'setCourse');
  }
  return listed.some((entry) => key(entry) === key(command));
}

/** Sends a player's command, naming it if it was not listed or was refused. */
export function send(
  world: World,
  state: GameState,
  command: Command,
  listed: readonly Command[],
  run: typeof dispatch = dispatch,
): { result: DispatchResult; problems: string[] } {
  const problems = isListed(listed, command) ? [] : [`The player sent a command not listed: ${JSON.stringify(command)}`];
  const result = run(state, command, world);
  if (!result.ok) problems.push(`A listed command was refused: ${JSON.stringify(command)}: ${result.reason}`);
  return { result, problems };
}
