// Many short games by a captain who seeks favours out and sails about them, so that all four
// kinds are taken on, finished and failed.

import { describe, expect, it } from 'vitest';
import {
  buyRefusal, checkInvariants, dispatch, fromSave, legalCommands, nextInt, seedRandom, sellsGood, toSave,
  type Command, type Favour, type GameState, type RandomState,
} from '../../src/sim';
import { choose, freshGame, pick, world } from './random-play';

const GAMES = 450;
const COMMANDS = 120;

const courseTo = (listed: Command[], port: string) =>
  listed.find((entry) => entry.type === 'setCourse' && entry.destination.kind === 'port' && entry.destination.port === port);

/** A course or a purchase that carries a held favour forward, if one can be made now. */
function errandCommand(random: RandomState, state: GameState, listed: Command[]): Command | undefined {
  const owed = world.patrons.patrons.find((patron) => state.patrons[patron.id]!.debt > 0);
  if (owed !== undefined && nextInt(random, 0, 1) === 0) return courseTo(listed, owed.port);
  if (state.favours.length === 0) return undefined;
  const favour: Favour = pick(random, state.favours);
  const home = world.patrons.patrons.find((patron) => patron.id === favour.patron)!.port;
  let port = home;
  if (favour.kind === 'envoy' && favour.party === 'aboard') port = favour.port;
  if (favour.kind === 'stayAway') port = favour.port;
  if (favour.kind === 'houseGoods' && !favour.calledElsewhere) port = pick(random, world.ports).id;
  if (favour.kind === 'deliver' && state.place.kind === 'port' && state.place.port !== home) {
    const quantity = favour.units - (state.cargo[favour.good] ?? 0);
    if (quantity > 0 && buyRefusal(world, state, favour.good, quantity) === null) {
      return { type: 'buy', good: favour.good, quantity };
    }
    // Only some ports sell it.
    if (quantity > 0) port = pick(random, world.ports.filter((each) => sellsGood(world, each.id, favour.good))).id;
  }
  return courseTo(listed, port);
}

function next(random: RandomState, state: GameState): Command {
  const listed = legalCommands(state, world);
  const eager = listed.filter((entry) => ['askAudience', 'acceptFavour', 'completeFavour', 'payDebt', 'buyProperty'].includes(entry.type));
  if (eager.length > 0 && nextInt(random, 0, 1) === 0) return pick(random, eager);
  const roll = nextInt(random, 0, 9);
  if (roll < 3) return errandCommand(random, state, listed) ?? choose(random, state);
  if (roll < 6 && state.course !== null) return { type: 'advanceTime', steps: 40 };
  return choose(random, state);
}

describe('random play with favours', () => {
  it('takes on, finishes and fails all four kinds, and breaks no invariant', () => {
    const seen = new Set<string>();
    for (let game = 0; game < GAMES; game += 1) {
      const random = seedRandom(game + 5000);
      const state = freshGame(random, game, true);
      const kinds = new Map<number, string>();
      for (let i = 0; i < COMMANDS; i += 1) {
        const command = next(random, state);
        const result = dispatch(state, command, world);
        const where = `game ${game}, command ${i}, ${JSON.stringify(command)}`;
        expect(result.ok ? '' : result.reason, where).toBe('');
        expect(checkInvariants(world, state), where).toEqual([]);
        for (const favour of state.favours) {
          kinds.set(favour.id, favour.kind);
          seen.add(`taken ${favour.kind}`);
        }
        if (!result.ok) continue;
        for (const event of result.events) {
          if (event.type === 'favourDone' || event.type === 'favourFailed') seen.add(`${event.type} ${kinds.get(event.favour)}`);
          else seen.add(event.type);
        }
      }
      const loaded = fromSave(world, toSave(world, state));
      expect(loaded.ok ? loaded.state : loaded.reason).toEqual(state);
    }
    const wanted = [
      'taken deliver', 'taken houseGoods', 'taken envoy', 'taken stayAway', 'favourDone deliver', 'favourDone houseGoods',
      'favourFailed deliver', 'favourFailed houseGoods', 'goodsAboard', 'debtBegun', 'debtPaid', 'envoyAboard',
      'envoyAshore', 'replyDelivered', 'envoyFailed', 'stayAwayKept', 'stayAwayBroken', 'titleGiven', 'propertyBought',
      'yieldPaid',
    ];
    expect(wanted.filter((entry) => !seen.has(entry))).toEqual([]);
  }, 120_000);
});
