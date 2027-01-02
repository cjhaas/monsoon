// The one way the simulation changes.
//
// Convention: dispatch changes `state` in place and returns { ok: true }, or returns
// { ok: false, reason } and leaves `state` exactly as it was. So every handler makes all
// of its checks before its first change. A refusal is never signalled by throwing.

import { z } from 'zod';
import { CAREER_OVER_REFUSAL, careerOver, RETIRED_REFUSAL, retire, retireRefusal } from './career.ts';
import type { SimEvent } from './events.ts';
import {
  acceptFavour, acceptRefusal, askAudience, audienceRefusal, breakByTrade, completeFavour, completeRefusal, declineFavour,
  declineRefusal, payDebt, payDebtRefusal,
} from './favours.ts';
import { buyProperty, buyPropertyRefusal } from './grants.ts';
import {
  buyShipRefusal, comingChanges, repairQuote, repairRefusal, shipQuote, sleepRefusal, waitRefusal,
} from './harbour.ts';
import { tileAt, tileCentre } from './grid.ts';
import { giveRefusal, payRefusal, settleCaught } from './meetings.ts';
import { giftRefusal, giveGift, patronAt } from './patrons.ts';
import { PROPERTY_TIERS } from './patrons-schema.ts';
import { canSetCourseToPort, canSetCourseToSettlement, closedHarbourRefusal, holdHeading, routeTo, setCourseTo, shipPosition } from './sailing.ts';
import type { GameState, Place } from './state.ts';
import { passTime } from './time.ts';
import { buyGoods, buyRefusal, recordPrices, sellGoods, sellRefusal } from './trade.ts';
import {
  dismissRefusal, hireRefusal, suppliesCost, putAshoreAmounts, putAshoreRefusal, shipType, suppliesRefusal,
} from './upkeep.ts';
import type { World } from './world.ts';

const destinationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('port'), port: z.string().min(1) }),
  z.strictObject({ kind: z.literal('settlement'), settlement: z.string().min(1) }),
  z.strictObject({
    kind: z.literal('sea'),
    position: z.strictObject({ longitude: z.number(), latitude: z.number() }),
  }),
]) satisfies z.ZodType<Place>;

export const commandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('advanceTime'), steps: z.int().positive() }),
  z.strictObject({ type: z.literal('setCourse'), destination: destinationSchema }),
  z.strictObject({ type: z.literal('clearCourse') }),
  z.strictObject({ type: z.literal('steer'), heading: z.number().min(0).lt(360) }),
  z.strictObject({ type: z.literal('hireCrew'), count: z.int().positive() }),
  z.strictObject({ type: z.literal('dismissCrew'), count: z.int().positive() }),
  z.strictObject({ type: z.literal('buySupplies'), food: z.int().nonnegative(), water: z.int().nonnegative() }),
  z.strictObject({ type: z.literal('putAshore'), days: z.int().nonnegative() }),
  z.strictObject({ type: z.literal('buy'), good: z.string().min(1), quantity: z.int().positive() }),
  z.strictObject({ type: z.literal('sell'), good: z.string().min(1), quantity: z.int().positive() }),
  z.strictObject({ type: z.literal('sleep') }),
  z.strictObject({ type: z.literal('waitForWind'), change: z.string().min(1) }),
  z.strictObject({ type: z.literal('repair'), points: z.int().positive() }),
  z.strictObject({ type: z.literal('buyShip'), ship: z.string().min(1) }),
  z.strictObject({ type: z.literal('giveGift'), patron: z.string().min(1) }),
  z.strictObject({ type: z.literal('askAudience') }),
  z.strictObject({ type: z.literal('acceptFavour') }),
  z.strictObject({ type: z.literal('declineFavour') }),
  z.strictObject({ type: z.literal('completeFavour'), favour: z.int().positive() }),
  z.strictObject({ type: z.literal('payDebt'), patron: z.string().min(1) }),
  z.strictObject({ type: z.literal('buyProperty'), patron: z.string().min(1), tier: z.enum(PROPERTY_TIERS) }),
  z.strictObject({ type: z.literal('retire') }),
  z.strictObject({ type: z.literal('payPirates') }),
  z.strictObject({ type: z.literal('giveCargo') }),
]);

export type Command = z.infer<typeof commandSchema>;

export type DispatchResult =
  /** `steps` is the time that passed; `events` is what happened in it. */
  { ok: true; steps: number; events: SimEvent[] } | { ok: false; reason: string };

export const CAUGHT_REFUSAL = 'Pirates are alongside: pay them or give up cargo.';

function refuse(reason: string): DispatchResult {
  return { ok: false, reason };
}

const done = (): DispatchResult => ({ ok: true, steps: 0, events: [] });

// A held heading never makes port, so it is not taken up once the career is over, even at sea.
function steerRefusal(world: World, state: GameState): string | null {
  return careerOver(world, state) ? CAREER_OVER_REFUSAL : closedHarbourRefusal(world, state);
}

// After the last year a ship at a settlement sails on to port: there she may take on food and
// water, or put it ashore, and no more.
const ENDED_AT_A_SETTLEMENT: readonly Command['type'][] = ['buy', 'sell', 'sleep'];

const endedAtSettlement = (world: World, state: GameState, type: Command['type']) =>
  state.place.kind === 'settlement' && ENDED_AT_A_SETTLEMENT.includes(type) && careerOver(world, state);

/** `command` is checked at run time, so it may come from anywhere. */
export function dispatch(state: GameState, command: unknown, world: World): DispatchResult {
  const parsed = commandSchema.safeParse(command);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'command'}: ${issue.message}`)
      .join('; ');
    return refuse(`Not a valid command (${problems})`);
  }

  if (state.retired !== null) return refuse(RETIRED_REFUSAL);
  const answer = parsed.data.type === 'payPirates' || parsed.data.type === 'giveCargo';
  if (state.meetings.caughtBy !== null && !answer) return refuse(CAUGHT_REFUSAL);
  // At sea the ship sails on to port; there, nothing is left but to retire.
  if (parsed.data.type !== 'retire' && state.place.kind === 'port' && careerOver(world, state)) {
    return refuse(CAREER_OVER_REFUSAL);
  }

  if (endedAtSettlement(world, state, parsed.data.type)) return refuse(CAREER_OVER_REFUSAL);

  switch (parsed.data.type) {
    case 'payPirates':
    case 'giveCargo': {
      const pay = parsed.data.type === 'payPirates';
      const reason = (pay ? payRefusal : giveRefusal)(world, state);
      if (reason !== null) return refuse(reason);
      const events: SimEvent[] = [];
      settleCaught(world, state, pay ? 'pay' : 'give', events);
      // The ship lies where she is for the days lost, at sea for all of it.
      const passed = passTime(world, state, world.meetings.caught.daysLost * world.config.stepsPerDay, true);
      return { ok: true, steps: passed.steps, events: [...events, ...passed.events] };
    }
    case 'retire': {
      const reason = retireRefusal(state);
      if (reason !== null) return refuse(reason);
      return { ok: true, steps: 0, events: retire(world, state) };
    }
    case 'advanceTime': {
      const { steps } = parsed.data;
      if (steps > world.config.maxStepsPerCommand) {
        return refuse(`Time can pass at most ${world.config.maxStepsPerCommand} steps at once.`);
      }
      if (!Number.isSafeInteger(state.step + steps)) return refuse('That is too far ahead.');
      return { ok: true, ...passTime(world, state, steps) };
    }
    case 'setCourse': {
      const { destination } = parsed.data;
      const result = routeTo(world, state, destination);
      if (!result.ok) return refuse(result.reason);
      setCourseTo(state, destination, result.route);
      return done();
    }
    case 'clearCourse':
      // Drops whichever is set.
      if (state.course === null && state.heading === null) return refuse('No course is set.');
      state.course = null;
      state.heading = null;
      return done();
    case 'steer': {
      const reason = steerRefusal(world, state);
      if (reason !== null) return refuse(reason);
      holdHeading(world, state, parsed.data.heading);
      return done();
    }
    case 'hireCrew': {
      const { count } = parsed.data;
      const reason = hireRefusal(world, state, count);
      if (reason !== null) return refuse(reason);
      state.silver -= count * world.upkeep.hireCostPerCrew;
      state.ship.crew += count;
      return done();
    }
    case 'dismissCrew': {
      const { count } = parsed.data;
      const reason = dismissRefusal(world, state, count);
      if (reason !== null) return refuse(reason);
      state.ship.crew -= count;
      return done();
    }
    case 'buySupplies': {
      const { food, water } = parsed.data;
      const reason = suppliesRefusal(world, state, food, water);
      if (reason !== null) return refuse(reason);
      state.silver -= suppliesCost(world, state, food, water);
      state.food += food;
      state.water += water;
      return done();
    }
    case 'putAshore': {
      const { days } = parsed.data;
      const reason = putAshoreRefusal(world, state, days);
      if (reason !== null) return refuse(reason);
      // Nothing is paid back.
      const { food, water } = putAshoreAmounts(world, state, days);
      state.food -= food;
      state.water -= water;
      return done();
    }
    case 'buy': {
      const { good, quantity } = parsed.data;
      const reason = buyRefusal(world, state, good, quantity);
      if (reason !== null) return refuse(reason);
      buyGoods(world, state, good, quantity);
      return { ok: true, steps: 0, events: breakByTrade(world, state) };
    }
    case 'sell': {
      const { good, quantity } = parsed.data;
      const reason = sellRefusal(world, state, good, quantity);
      if (reason !== null) return refuse(reason);
      sellGoods(world, state, good, quantity);
      return { ok: true, steps: 0, events: breakByTrade(world, state) };
    }
    case 'sleep': {
      const reason = sleepRefusal(state);
      if (reason !== null) return refuse(reason);
      return { ok: true, ...passTime(world, state, world.config.stepsPerDay) };
    }
    case 'waitForWind': {
      const { change } = parsed.data;
      const reason = waitRefusal(world, state, change);
      const coming = comingChanges(world, state).find((entry) => entry.id === change);
      if (reason !== null || coming === undefined) return refuse(reason ?? 'There is no such wind change.');
      // Up to the start of the day itself.
      return { ok: true, ...passTime(world, state, coming.day * world.config.stepsPerDay - state.step) };
    }
    case 'repair': {
      const { points } = parsed.data;
      const reason = repairRefusal(world, state, points);
      if (reason !== null) return refuse(reason);
      const { silver, days } = repairQuote(world, state, points);
      state.silver -= silver;
      const passed = passTime(world, state, days * world.config.stepsPerDay);
      state.ship.hull += points;
      return { ok: true, ...passed };
    }
    case 'buyShip': {
      const { ship } = parsed.data;
      const reason = buyShipRefusal(world, state, ship);
      if (reason !== null) return refuse(reason);
      state.silver += shipQuote(world, state, ship).net;
      state.ship.type = ship;
      state.ship.hull = shipType(world, state.ship).sturdiness;
      return done();
    }
    case 'giveGift': {
      const { patron } = parsed.data;
      const reason = giftRefusal(world, state, patron);
      if (reason !== null) return refuse(reason);
      const events = giveGift(world, state, patron);
      // The standing may have changed the prices here.
      recordPrices(world, state);
      return { ok: true, steps: 0, events };
    }
    case 'askAudience': {
      const reason = audienceRefusal(world, state);
      if (reason !== null) return refuse(reason);
      return { ok: true, steps: 0, events: askAudience(world, state) };
    }
    case 'acceptFavour': {
      const reason = acceptRefusal(world, state);
      if (reason !== null) return refuse(reason);
      return { ok: true, steps: 0, events: acceptFavour(world, state) };
    }
    case 'declineFavour': {
      const reason = declineRefusal(world, state);
      if (reason !== null) return refuse(reason);
      return { ok: true, steps: 0, events: declineFavour(world, state) };
    }
    case 'completeFavour': {
      const { favour } = parsed.data;
      const reason = completeRefusal(world, state, favour);
      if (reason !== null) return refuse(reason);
      const events = completeFavour(world, state, favour);
      recordPrices(world, state);
      return { ok: true, steps: 0, events };
    }
    case 'payDebt': {
      const { patron } = parsed.data;
      const reason = payDebtRefusal(world, state, patron);
      if (reason !== null) return refuse(reason);
      return { ok: true, steps: 0, events: payDebt(world, state, patron) };
    }
    case 'buyProperty': {
      const { patron, tier } = parsed.data;
      const reason = buyPropertyRefusal(world, state, patron, tier);
      if (reason !== null) return refuse(reason);
      return { ok: true, steps: 0, events: buyProperty(world, state, patron, tier) };
    }
  }
}

// When no port can be made for, a short course on the spot may still be allowed.
function nearbySeaCourse(world: World, state: GameState): Command | undefined {
  if (state.place.kind !== 'sea') return undefined;
  const { longitude, latitude } = shipPosition(world, state);
  const { column, row } = tileAt(world.grid, longitude, latitude);
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const destination = { kind: 'sea', position: tileCentre(world.grid, column + dx, row + dy) } as const;
    if (routeTo(world, state, destination).ok) return { type: 'setCourse', destination };
  }
  return undefined;
}

/** One ready-to-send example of each command that is allowed now; a course to each port open to us. */
export function legalCommands(state: GameState, world: World): Command[] {
  if (state.retired !== null) return [];
  if (state.meetings.caughtBy !== null) {
    return [
      ...(payRefusal(world, state) === null ? [{ type: 'payPirates' } as const] : []),
      ...(giveRefusal(world, state) === null ? [{ type: 'giveCargo' } as const] : []),
    ];
  }
  if (state.place.kind === 'port' && careerOver(world, state)) return [{ type: 'retire' }];
  const commands: Command[] = [{ type: 'advanceTime', steps: 1 }];
  if (state.course !== null || state.heading !== null) commands.push({ type: 'clearCourse' });
  if (steerRefusal(world, state) === null) commands.push({ type: 'steer', heading: 0 });
  const courses: Command[] = world.ports
    .filter((port) => canSetCourseToPort(world, state, port.id))
    .map((port) => ({ type: 'setCourse', destination: { kind: 'port', port: port.id } }));
  const spot = courses.length === 0 ? nearbySeaCourse(world, state) : undefined;
  const small: Command[] = world.settlements
    .filter((entry) => canSetCourseToSettlement(world, state, entry.id))
    .map((entry) => ({ type: 'setCourse', destination: { kind: 'settlement', settlement: entry.id } }));
  // The ports first: the first course listed is taken by those who only want to be going.
  commands.push(...courses, ...(spot === undefined ? [] : [spot]), ...small);
  if (hireRefusal(world, state, 1) === null) commands.push({ type: 'hireCrew', count: 1 });
  if (dismissRefusal(world, state, 1) === null) commands.push({ type: 'dismissCrew', count: 1 });
  const ration = [[1, 0], [0, 1]].find(([food = 0, water = 0]) => suppliesRefusal(world, state, food, water) === null);
  if (ration) commands.push({ type: 'buySupplies', food: ration[0] ?? 0, water: ration[1] ?? 0 });
  if (putAshoreRefusal(world, state, 1) === null) commands.push({ type: 'putAshore', days: 1 });
  for (const { id } of world.goods) {
    if (buyRefusal(world, state, id, 1) === null) commands.push({ type: 'buy', good: id, quantity: 1 });
    if (sellRefusal(world, state, id, 1) === null) commands.push({ type: 'sell', good: id, quantity: 1 });
  }
  if (sleepRefusal(state) === null) {
    commands.push({ type: 'sleep' });
    for (const { id } of comingChanges(world, state)) {
      if (waitRefusal(world, state, id) === null) commands.push({ type: 'waitForWind', change: id });
    }
  }
  if (repairRefusal(world, state, 1) === null) commands.push({ type: 'repair', points: 1 });
  for (const { id } of world.ships) {
    if (buyShipRefusal(world, state, id) === null) commands.push({ type: 'buyShip', ship: id });
  }
  const patron = state.place.kind === 'port' ? patronAt(world, state.place.port) : undefined;
  if (patron !== undefined && giftRefusal(world, state, patron.id) === null) {
    commands.push({ type: 'giveGift', patron: patron.id });
  }
  if (patron !== undefined && payDebtRefusal(world, state, patron.id) === null) {
    commands.push({ type: 'payDebt', patron: patron.id });
  }
  if (patron !== undefined) {
    for (const tier of PROPERTY_TIERS) {
      if (buyPropertyRefusal(world, state, patron.id, tier) === null) {
        commands.push({ type: 'buyProperty', patron: patron.id, tier });
      }
    }
  }
  if (audienceRefusal(world, state) === null) commands.push({ type: 'askAudience' });
  if (acceptRefusal(world, state) === null) commands.push({ type: 'acceptFavour' });
  if (declineRefusal(world, state) === null) commands.push({ type: 'declineFavour' });
  for (const { id } of state.favours) {
    if (completeRefusal(world, state, id) === null) commands.push({ type: 'completeFavour', favour: id });
  }
  if (retireRefusal(state) === null) commands.push({ type: 'retire' });
  return commands.filter((command) => !endedAtSettlement(world, state, command.type));
}
