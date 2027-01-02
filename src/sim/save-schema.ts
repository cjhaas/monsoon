// The shape of a saved game. Unknown fields are refused, as in the data files. What the
// numbers may be is mostly left to checkInvariants, which runs on every loaded game.

import { z } from 'zod';
import { DEADLINE_KINDS, PROPERTY_TIERS } from './patrons-schema.ts';
import type { GameState } from './state.ts';

const uint32 = z.int().min(0).max(0xffff_ffff);
const position = z.strictObject({ longitude: z.number(), latitude: z.number() });
const byGood = z.record(z.string(), z.number());

const pricesSeen = {
  day: z.int(),
  prices: z.record(z.string(), z.strictObject({ buy: z.number(), sell: z.number() })),
};

const terms = {
  patron: z.string(),
  firstDay: z.int().nullable(),
  lastDay: z.int(),
  deadline: z.enum(DEADLINE_KINDS),
  change: z.string(),
  great: z.boolean(),
};
const deliver = { kind: z.literal('deliver'), good: z.string(), units: z.number(), payment: z.number() };
const houseGoods = { kind: z.literal('houseGoods'), good: z.string(), units: z.number(), sum: z.number() };
const envoy = { kind: z.literal('envoy'), port: z.string(), payment: z.number() };
const stayAway = { kind: z.literal('stayAway'), port: z.string() };

const offered = { ...terms, acceptBy: z.int() };
const offerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...offered, ...deliver }),
  z.strictObject({ ...offered, ...houseGoods }),
  z.strictObject({ ...offered, ...envoy }),
  z.strictObject({ ...offered, ...stayAway }),
]);

const held = { ...terms, id: z.number(), acceptedDay: z.int() };
const favourSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...held, ...deliver }),
  z.strictObject({ ...held, ...houseGoods, calledElsewhere: z.boolean() }),
  z.strictObject({ ...held, ...envoy, party: z.enum(['aboard', 'ashore']) }),
  z.strictObject({ ...held, ...stayAway }),
]);

const thing = { id: z.int(), position, sighted: z.boolean() };

export const gameStateSchema = z.strictObject({
  seed: uint32,
  random: z.strictObject({ a: uint32, b: uint32, c: uint32, d: uint32 }),
  step: z.number(),
  silver: z.number(),
  food: z.number(),
  water: z.number(),
  owed: z.number(),
  cargo: byGood,
  cargoFrom: z.record(z.string(), z.record(z.string(), z.number())),
  markets: z.record(z.string(), byGood),
  ledger: z.partialRecord(
    z.string(),
    z.strictObject({ ...pricesSeen, arrived: z.int(), before: z.strictObject(pricesSeen).nullable() }),
  ),
  lastTradeDay: z.record(z.string(), z.int().nullable()),
  stakes: z.int().nonnegative(),
  lastStakeDay: z.int().nullable(),
  patrons: z.record(
    z.string(),
    z.strictObject({
      standing: z.number(),
      highestBand: z.string(),
      lastCallDay: z.int().nullable(),
      giftYear: z.int(),
      giftsGiven: z.number(),
      offer: offerSchema.nullable(),
      offerUntil: z.int().nullable(),
      favoursDone: z.number(),
      greatFavoursDone: z.number(),
      favoursFailed: z.number(),
      debt: z.number(),
      title: z.boolean(),
      property: z.array(z.strictObject({ tier: z.enum(PROPERTY_TIERS), day: z.int() })),
    }),
  ),
  favours: z.array(favourSchema),
  nextFavourId: z.number(),
  portsCalled: z.array(z.string()),
  voyages: z.number(),
  retired: z.strictObject({ day: z.int() }).nullable(),
  ship: z.strictObject({ type: z.string(), hull: z.number(), crew: z.number() }),
  place: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('port'), port: z.string() }),
    z.strictObject({ kind: z.literal('settlement'), settlement: z.string() }),
    z.strictObject({ kind: z.literal('sea'), position }),
  ]),
  course: z
    .strictObject({
      points: z.array(position),
      lengthKm: z.number(),
      sailedKm: z.number(),
      destinationPort: z.string().nullable(),
      destinationSettlement: z.string().optional(),
    })
    .nullable(),
  heading: z.strictObject({ degrees: z.number(), latitude: z.number() }).nullable(),
  departed: z.strictObject({ port: z.string(), day: z.int() }).nullable(),
  departureUnknown: z.boolean(),
  seen: z.array(z.string()),
  meetings: z.strictObject({
    next: z.int(),
    things: z.array(z.discriminatedUnion('kind', [
      z.strictObject({ ...thing, kind: z.literal('trader'), heading: z.number(), known: z.boolean() }),
      z.strictObject({
        ...thing, kind: z.literal('pirates'), heading: z.number(), known: z.boolean(), men: z.number(),
        chasedFrom: z.int().nullable(), gaveUp: z.boolean(),
      }),
      z.strictObject({ ...thing, kind: z.literal('squall'), ends: z.int() }),
    ])),
    peaceUntil: z.int(),
    caughtBy: z.int().nullable(),
    squallWear: z.int(),
  }),
  settlements: z.record(z.string(), z.strictObject({
    stock: z.number(), wants: byGood, restockOn: z.int().nullable(), wantsOn: byGood,
  })),
});

export const summarySchema = z.strictObject({
  /** The port the ship lies in, or null when at sea. */
  port: z.string().nullable(),
  day: z.int(),
  silver: z.number(),
  /** The year the captain retired; absent while the career lasts. */
  retired: z.int().optional(),
});

export type SaveSummary = z.infer<typeof summarySchema>;

// The typecheck fails here if the schema and GameState drift apart. Every field is made
// required first, or an optional one present on one side only would go unnoticed.
type Full<T> = T extends object ? { [K in keyof T]-?: Full<T[K]> } : T;
type Saved = Full<z.infer<typeof gameStateSchema>>;
type MustBeTrue<T extends true> = T;
export type SchemaHoldsOnlyGameState = MustBeTrue<Saved extends Full<GameState> ? true : false>;
export type SchemaHoldsAllOfGameState = MustBeTrue<Full<GameState> extends Saved ? true : false>;
