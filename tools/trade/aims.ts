// What the markets are tuned to: data/trade-aims.json. It is no part of the game's world.

import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { World } from '../../src/sim/index.ts';

const id = z.string().min(1);
const share = z.number().min(0).max(1);

export const tradeAimsSchema = z.strictObject({
  coasts: z.array(z.strictObject({ id, name: id, ports: z.array(id).min(1) })).min(2),
  measure: z.strictObject({
    ships: z.array(id).min(1),
    seed: z.int().nonnegative(),
    days: z.int().positive().describe('how long the captain goes back and forth between a pair'),
    spareDays: z.int().nonnegative().describe('days of food and water carried over what the voyage takes'),
    supplyShares: z.array(share).min(1).describe('the most of the hold food and water may take; the best is kept'),
  }),
  longCrossing: z.tuple([id, id]).describe('the two coasts whose best pair must be the best of all'),
  shorterCrossings: z.array(z.tuple([id, id])).min(1),
  shorterCrossingShare: z.strictObject({ least: share, most: share }),
  oneCoastMost: share.describe('most a pair on one coast may earn, as a share of the best pair'),
  nearDays: z.number().positive().describe('a voyage this short each way is a near one'),
  nearMost: share,
  leftOutLeast: share.describe(
    'least the best pair of each crossing must earn with any one good left out, as a share of what it earns with all',
  ),
  onePortMost: share.describe('most a full hold in one port may fetch, as a share of a third in each of three'),
  splitSales: z.array(z.strictObject({ good: id, ports: z.array(id).length(3) })).min(1),
});

export type TradeAims = z.infer<typeof tradeAimsSchema>;

/** The aims, refused if a port, ship or good they name is not in the game or a port has no coast. */
export function readAims(world: World, url = new URL('../../data/trade-aims.json', import.meta.url)): TradeAims {
  const aims = tradeAimsSchema.parse(JSON.parse(readFileSync(url, 'utf8')));
  const ports = new Set(world.ports.map((port) => port.id));
  const placed = aims.coasts.flatMap((coast) => coast.ports);
  const coasts = new Set(aims.coasts.map((coast) => coast.id));
  const problems = [
    ...[...ports].filter((port) => placed.filter((each) => each === port).length !== 1).map((port) => `${port} is not on exactly one coast`),
    ...[...placed, ...aims.splitSales.flatMap((sale) => sale.ports)].filter((port) => !ports.has(port)).map((port) => `there is no port ${port}`),
    ...aims.measure.ships.filter((ship) => !world.ships.some((type) => type.id === ship)).map((ship) => `there is no ship ${ship}`),
    ...aims.splitSales.filter((sale) => !world.goods.some((good) => good.id === sale.good)).map((sale) => `there is no good ${sale.good}`),
    ...[aims.longCrossing, ...aims.shorterCrossings].flat().filter((coast) => !coasts.has(coast)).map((coast) => `there is no coast ${coast}`),
  ];
  if (problems.length > 0) throw new Error(`trade-aims.json: ${problems.join('; ')}`);
  return aims;
}
