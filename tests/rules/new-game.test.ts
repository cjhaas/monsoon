import { describe, expect, it } from 'vitest';
import {
  canReach, checkInvariants, findRoute, legalCommands, newGame, tileCentre,
  type GameState, type World,
} from '../../src/sim';
import { newState } from './helpers';
import { fixedWorld } from './fixed-data';

const world = fixedWorld();
const portIds = world.ports.map((port) => port.id);

describe('a new game', () => {
  it('starts sound in each port, whatever the seed', () => {
    for (const port of portIds) {
      for (let seed = 0; seed < 50; seed += 1) {
        const result = newGame(world, seed, port);
        if (!result.ok) throw new Error(result.reason);
        expect(checkInvariants(world, result.state)).toEqual([]);
        expect(result.state.place).toEqual({ kind: 'port', port });
        expect(Object.keys(result.state.ledger)).toEqual([port]);
      }
    }
  });

  it('takes its ship, crew, silver and stores from the data, and the usual port if none is named', () => {
    const result = newGame(world, 3);
    const config = world.config;
    expect(result.ok && result.state).toMatchObject({
      silver: config.startingSilver,
      food: config.startingSupplyDays * config.startingCrew,
      ship: { type: config.starterShip, crew: config.startingCrew },
      place: { kind: 'port', port: config.defaultStartPort },
    });
  });

  it('is refused for an unknown port', () => {
    expect(newGame(world, 1, 'lisbon')).toEqual({ ok: false, reason: 'There is no port called "lisbon".' });
  });
});

describe('checkInvariants', () => {
  const atSea = (longitude: number, latitude: number) =>
    ({ kind: 'sea', position: { longitude, latitude } }) as const;
  const course = { points: [], lengthKm: 100, sailedKm: 101, destinationPort: null };
  const economy = (change: Partial<World['economy']>): World => ({ ...world, economy: { ...world.economy, ...change } });

  it.each<[string, (state: GameState) => void, RegExp]>([
    ['negative silver', (s) => (s.silver = -1), /^Silver is -1/],
    ['part of a silver piece', (s) => (s.silver = 1.5), /^Silver is 1.5/],
    ['negative debt', (s) => (s.owed = -1), /^The silver owed is -1/],
    ['negative food', (s) => (s.food = -1), /^Food is -1/],
    ['part of a ration of water', (s) => (s.water = 0.5), /^Water is 0.5/],
    ['negative cargo', (s) => (s.cargo.rice = -1), /^The cargo of rice is -1/],
    ['an empty market', (s) => (s.markets.goa!.gold = 0), /^The stock of gold at goa is 0/],
    ['an overfull hold', (s) => (s.cargo.rice = 13), /take 63 of a hold of 60/],
    ['too few crew', (s) => (s.ship.crew = 1), /^The crew is 1:/],
    ['too many crew', (s) => (s.ship.crew = 21), /^The crew is 21:/],
    ['a negative hull', (s) => (s.ship.hull = -1), /^The hull is -1:/],
    ['a hull better than new', (s) => (s.ship.hull = 101), /^The hull is 101:/],
    ['an unknown ship', (s) => (s.ship.type = 'raft'), /no ship type called "raft"/],
    ['an unknown port', (s) => (s.place = { kind: 'port', port: 'lisbon' }), /unknown port, "lisbon"/],
    ['a ship on land', (s) => (s.place = atSea(45, 22)), /not on a sea tile/],
    ['a negative step', (s) => (s.step = -1), /^The step is -1/],
    ['a course sailed past its end', (s) => (s.course = { ...course }), /101 km sailed of 100/],
    ['a course sailed backwards', (s) => (s.course = { ...course, sailedKm: -1 }), /-1 km sailed/],
    ['a value JSON drops', (s) => Object.assign(s.ship, { name: undefined }), /cannot be saved as JSON/],
  ])('reports %s', (_name, spoil, message) => {
    const state = newState(world, 1);
    spoil(state);
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(message));
  });

  it('reports a price outside its limits', () => {
    const crossed = economy({ minPriceFactor: 3, maxPriceFactor: 2 }); // no price can satisfy both
    expect(checkInvariants(crossed, newState(world, 1))).toContainEqual(expect.stringMatching(/outside its limits/));
  });

  it('reports a buying price not above the selling price', () => {
    const broken = economy({ spread: Number.NaN });
    expect(checkInvariants(broken, newState(world, 1))).toContainEqual(expect.stringMatching(/is not above the selling price/));
  });
});

describe('the quick answer on a small chart', () => {
  // Two seas that touch only at a corner of land.
  const corner: World = {
    ...world,
    grid: { origin: { longitude: 0, latitude: 2 }, tileSize: 1, columns: 2, rows: 2, tiles: ['01', '10'], anchorages: {} },
  };

  it('does not cut a land corner, just as the route search does not', () => {
    const from = { column: 0, row: 0 };
    const to = { column: 1, row: 1 };
    expect(canReach(corner, [], from, from)).toBe(true);
    expect(canReach(corner, [], from, to)).toBe(false);
    const centre = (tile: typeof from) => tileCentre(corner.grid, tile.column, tile.row);
    expect(findRoute(corner.grid, centre(from), centre(to)).ok).toBe(false);
  });
});

describe('legalCommands at sea', () => {
  it('is fast enough for the simulated careers', () => {
    const state = newState(world, 1);
    state.place = { kind: 'sea', position: { longitude: 65, latitude: 10 } };
    legalCommands(state, world);
    const start = process.hrtime.bigint();
    for (let i = 0; i < 1000; i += 1) legalCommands(state, world);
    expect(Number(process.hrtime.bigint() - start) / 1e6).toBeLessThan(500);
  });
});
