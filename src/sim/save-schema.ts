// The shape of a saved game. Unknown fields are refused, as in the data files. What the
// numbers may be is mostly left to checkInvariants, which runs on every loaded game.

import { z } from 'zod';
import type { GameState } from './state.ts';

const uint32 = z.int().min(0).max(0xffff_ffff);
const position = z.strictObject({ longitude: z.number(), latitude: z.number() });
const byGood = z.record(z.string(), z.number());

const pricesSeen = {
  day: z.int(),
  prices: z.record(z.string(), z.strictObject({ buy: z.number(), sell: z.number() })),
};

export const gameStateSchema = z.strictObject({
  seed: uint32,
  random: z.strictObject({ a: uint32, b: uint32, c: uint32, d: uint32 }),
  step: z.number(),
  silver: z.number(),
  food: z.number(),
  water: z.number(),
  owed: z.number(),
  cargo: byGood,
  markets: z.record(z.string(), byGood),
  ledger: z.partialRecord(
    z.string(),
    z.strictObject({ ...pricesSeen, arrived: z.int(), before: z.strictObject(pricesSeen).nullable() }),
  ),
  stakes: z.int().nonnegative(),
  lastStakeDay: z.int().nullable(),
  ship: z.strictObject({ type: z.string(), hull: z.number(), crew: z.number() }),
  place: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('port'), port: z.string() }),
    z.strictObject({ kind: z.literal('sea'), position }),
  ]),
  course: z
    .strictObject({
      points: z.array(position),
      lengthKm: z.number(),
      sailedKm: z.number(),
      destinationPort: z.string().nullable(),
    })
    .nullable(),
});

export const summarySchema = z.strictObject({
  /** The port the ship lies in, or null when at sea. */
  port: z.string().nullable(),
  day: z.int(),
  silver: z.number(),
});

export type SaveSummary = z.infer<typeof summarySchema>;

// The typecheck fails here if the schema and GameState drift apart. Every field is made
// required first, or an optional one present on one side only would go unnoticed.
type Full<T> = T extends object ? { [K in keyof T]-?: Full<T[K]> } : T;
type Saved = Full<z.infer<typeof gameStateSchema>>;
type MustBeTrue<T extends true> = T;
export type SchemaHoldsOnlyGameState = MustBeTrue<Saved extends Full<GameState> ? true : false>;
export type SchemaHoldsAllOfGameState = MustBeTrue<Full<GameState> extends Saved ? true : false>;
