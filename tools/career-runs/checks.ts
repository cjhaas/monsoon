// The rules a career is held to. Each check gives a plain sentence naming the fault.

import {
  anchorageOf, canReach, canSetCourseToPort, checkInvariants, dayNumber, dispatch, fromSave, hashState, legalCommands,
  lifeSummary, marketOf, offerFault, portRoute, shipType, tileAt, toSave, usualDay, usuallyClosed, usualVoyageDays, zonesOfPort,
  type Command, type DispatchResult, type Errand, type GameState, type Offer, type World,
} from '../../src/sim/index.ts';

/** The most standing there is with any patron. */
const MOST_STANDING = 100;

/** Whether the data has the port sell the good, read from the rows and not asked of the simulation. */
const soldAt = (world: World, port: string, good: string) =>
  world.economy.markets.some((row) => row.port === port && row.good === good && row.sells);

/** No unit is ever bought at a port that does not sell its good. */
export function purchaseFault(world: World, port: string, good: string): string[] {
  return soldAt(world, port, good) ? [] : [`${good} was bought at ${port}, which does not sell it.`];
}

/** The limits on favours held and on standing, asked from outside the simulation. */
export function stateFaults(world: World, state: GameState): string[] {
  const problems: string[] = [];
  const most = world.patrons.maxFavoursHeld;
  if (state.favours.length > most) problems.push(`${state.favours.length} favours are held, more than ${most}.`);
  const patrons = state.favours.map((favour) => favour.patron);
  for (const id of new Set(patrons)) {
    if (patrons.indexOf(id) !== patrons.lastIndexOf(id)) problems.push(`Two favours are held for the patron "${id}".`);
  }
  for (const [id, { standing }] of Object.entries(state.patrons)) {
    if (!Number.isInteger(standing) || standing < 0 || standing > MOST_STANDING) {
      problems.push(`Standing with "${id}" is ${standing}, not a whole number from 0 to ${MOST_STANDING}.`);
    }
  }
  return problems;
}

/**
 * The plainest parts of the web rule and the fairness rule, written again from the data and
 * the public estimates, with no call of the simulation's own rule. In port, where an offer
 * is drawn: enough days before the last; two ports (cheaper than the patron's for a delivery,
 * dearer than the price named for a house's goods), of which as many as the data asks (or the
 * named one for an envoy) can be reached and left for the patron's port, by the usual winds
 * and closed coasts, inside the share of the days left, setting out now or on a usual day of
 * change; the goods no larger than the hold; and for staying away, trade there lately. Not
 * looked at: the room left by food, water and an envoy's party, the silver, the stocks, the
 * row's limit, the sum, the pay and the last day to accept.
 */
export function outsideOfferFault(world: World, state: GameState, offer: Errand): string | null {
  const rules = world.patrons;
  const patron = rules.patrons.find((entry) => entry.id === offer.patron)!;
  if (state.place.kind !== 'port') return 'the offer was not made in port';
  const from = state.place.port;
  const today = dayNumber(state, world);
  const left = offer.lastDay - today;
  if (left < rules.minDaysToOffer) return `only ${left} days are left`;
  if (offer.kind === 'stayAway') {
    const traded = state.lastTradeDay[offer.port] ?? null;
    return traded !== null && today - traded <= rules.stayAwayOnlyIfTradedWithinDays ? null : 'no trade there lately';
  }

  const limit = today + Math.floor(rules.fitShare * left + 1e-9);
  const starts = [state.step / world.config.stepsPerDay];
  const { turns, closedZones } = world.wind;
  const changes = [turns.spring, turns.autumn, ...closedZones.flatMap((zone) => [zone.closes, zone.opens])];
  for (let year = world.config.startDate.year; usualDay(world, year, { month: 1, day: 1 }) < limit; year += 1) {
    for (const date of changes) {
      const day = usualDay(world, year, date);
      if (day > today && day < limit) starts.push(day);
    }
  }
  const type = shipType(world, state.ship);
  const ship = { type: type.id, hull: type.sturdiness, crew: type.crewNeeded };
  const shut = (port: string, time: number) =>
    zonesOfPort(world, port).some((zone) => usuallyClosed(world, zone.id, Math.floor(time)));
  const inTime = (port: string): boolean => {
    const out = portRoute(world, from, port);
    const back = portRoute(world, port, patron.port);
    if (!out.ok || !back.ok) return false;
    return starts.some((start) => {
      if (shut(from, start)) return false;
      const there = start + usualVoyageDays(world, ship, state.seed, out.route, start, limit + 1);
      if (!Number.isFinite(there) || shut(port, there)) return false;
      const home = there + usualVoyageDays(world, ship, state.seed, back.route, there, limit + 1);
      return Number.isFinite(home) && !shut(patron.port, home) && Math.floor(home) <= limit;
    });
  };

  if (offer.kind === 'envoy') return inTime(offer.port) ? null : `${offer.port} cannot be reached and left in time`;
  const space = world.goods.find((good) => good.id === offer.good)!.holdSpace;
  if (offer.units * space > type.holdSpace) return 'the goods are larger than the hold';
  const price = (port: string) => marketOf(world, port, offer.good).price;
  const floor = Math.round(rules.houseFloorFactor * price(patron.port) * 1e9) / 1e9;
  if (soldAt(world, patron.port, offer.good) !== (offer.kind === 'houseGoods')) {
    return offer.kind === 'deliver' ? 'the patron\u2019s own port sells the good' : 'the patron\u2019s port does not sell the good';
  }
  const ports = world.ports.map((port) => port.id).filter((id) => id !== patron.port
    && (offer.kind === 'deliver' ? soldAt(world, id, offer.good) && price(id) < price(patron.port) : price(id) > floor));
  if (ports.length < 2) return `fewer than two ports serve the errand (${ports.length})`;
  const need = offer.kind === 'deliver' ? rules.minSuppliersInReach : rules.minBuyersInReach;
  let found = 0;
  for (const port of ports) {
    if (inTime(port)) found += 1;
    if (found === need) return null;
  }
  return `too few ports serve the errand in time (${found} of ${ports.length}, ${need} wanted)`;
}

/** Ask only straight after the audience that drew the offer, in the port where it was drawn. */
export function offerFaults(world: World, state: GameState, offer: Offer): string[] {
  const named = `${offer.patron}, ${offer.kind} ${JSON.stringify(offer)}`;
  const own = offerFault(world, state, offer);
  const outside = outsideOfferFault(world, state, offer);
  return [
    ...(own === null ? [] : [`An offer breaks a rule: ${own} (${named}).`]),
    ...(outside === null ? [] : [`An offer fails the check from outside: ${outside} (${named}).`]),
  ];
}

/** A career must be over by retirement, with nothing left to do. */
export function retirementFaults(
  world: World, state: GameState, run: typeof dispatch = dispatch, list: typeof legalCommands = legalCommands,
): string[] {
  if (state.retired === null) return ['The career did not end in a retirement.'];
  const problems: string[] = [];
  const listed = list(state, world);
  if (listed.length > 0) problems.push(`Commands are still listed after retirement: ${listed.map((entry) => entry.type).join(', ')}.`);
  const samples: Command[] = [
    { type: 'advanceTime', steps: 1 }, { type: 'setCourse', destination: { kind: 'port', port: world.ports[0]!.id } },
    { type: 'sleep' }, { type: 'sell', good: world.goods[0]!.id, quantity: 1 }, { type: 'askAudience' }, { type: 'retire' },
  ];
  for (const command of samples) {
    if (run(structuredClone(state), command, world).ok) problems.push(`A command was taken after retirement: ${command.type}.`);
  }
  return problems;
}

/** The simulated careers' figure for wealth against the life summary's: silver less debts. */
export function wealthFault(world: World, state: GameState, worth: number): string[] {
  const should = lifeSummary(world, state).worth;
  return worth === should ? [] : [`Wealth is reckoned as ${worth}, but silver less debts is ${should}.`];
}

/** The share of courtier careers that end holding property, against its floor. */
export function houseShareFault(
  results: readonly { player: string; property: readonly unknown[] }[], floor: number,
): string[] {
  const courtiers = results.filter((result) => result.player === 'courtier');
  if (courtiers.length === 0) return [];
  const share = courtiers.filter((result) => result.property.length > 0).length / courtiers.length;
  return share >= floor ? [] : [`Only ${share.toFixed(3)} of courtier careers hold property at the end, under the floor of ${floor}.`];
}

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
    const problems = [...checkInvariants(world, state), ...stateFaults(world, state)];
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
    case 'giveGift':
    case 'payDebt':
      return `${command.type} ${command.patron}`;
    case 'buyProperty':
      return `buyProperty ${command.patron} ${command.tier}`;
    case 'completeFavour':
      return `completeFavour ${command.favour}`;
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
