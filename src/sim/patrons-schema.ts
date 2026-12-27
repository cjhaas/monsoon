// The patrons: the rulers a captain may stand well or ill with, and the rules of standing.

import { z } from 'zod';

const id = z.string().regex(/^[a-z]+(-[a-z]+)*$/, 'must be lower-case words joined by hyphens');
const name = z.string().min(1);
const fromZero = z.int().nonnegative();
const positive = z.int().positive();
const standing = z.int().min(0).max(100);
const share = z.number().min(0).max(1);

export const PROPERTY_TIERS = ['house', 'compound', 'land'] as const;

export const FAVOUR_KINDS = ['deliver', 'houseGoods', 'envoy', 'stayAway'] as const;
export const DEADLINE_KINDS = ['beforeClose', 'thisSeason', 'firstArrivals', 'roundTrip'] as const;

const deadline = {
  deadline: z.enum(DEADLINE_KINDS),
  follows: z.string().optional().describe('for first arrivals: the wind change they follow'),
};
const goods = {
  good: id,
  maxUnits: positive.optional().describe('the most this row ever asks for'),
};

const favourSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('deliver'), ...goods, ...deadline }),
  z.strictObject({ kind: z.literal('houseGoods'), ...goods, ...deadline }),
  z.strictObject({ kind: z.literal('envoy'), to: z.array(id).min(1).describe('the ports the envoy may be bound for'), ...deadline }),
  z.strictObject({ kind: z.literal('stayAway'), port: id.describe('the rival port'), ...deadline }),
]);

const bandSchema = z.strictObject({
  id,
  name,
  from: standing.describe('lowest standing in the band'),
});

const propertySchema = z.strictObject({
  tier: z.enum(PROPERTY_TIERS),
  name,
  price: positive.describe('silver'),
  yield: fromZero.describe('silver a year'),
  prestige: fromZero,
  exposure: z.enum(['shore', 'town', 'inland']),
  tenure: z.enum(['atPleasure', 'heritable']),
});

const patronSchema = z.strictObject({
  id,
  port: id,
  shownAs: name.describe('the words the screens use for the patron'),
  title: z.strictObject({ name, prestige: fromZero }),
  hardRivals: z.array(id),
  softRivals: z.array(id),
  allies: z.array(id),
  favours: z.array(favourSchema).describe('what this patron may ask'),
  properties: z
    .array(propertySchema)
    .refine((rows) => rows.map((row) => row.tier).join() === PROPERTY_TIERS.join(), 'must be a house, a compound and land, in that order'),
});

export const patronsSchema = z.strictObject({
  bands: z
    .array(bandSchema)
    .length(5)
    .superRefine((bands, context) => {
      bands.forEach((band, index) => {
        const fault = (field: string, message: string) => context.addIssue({ code: 'custom', path: [index, field], message });
        if (index === 0 && band.from !== 0) fault('from', 'the lowest band must start at 0');
        if (index > 0 && band.from <= bands[index - 1]!.from) fault('from', 'must be above the band before');
        if (bands.findIndex((other) => other.id === band.id) !== index) fault('id', `duplicate id "${band.id}"`);
      });
    }),
  startStandingAtHomePort: standing,
  giftSilver: positive,
  giftStanding: positive,
  giftsPerYear: fromZero,
  giftCeilingBand: id.describe('gifts lift standing no higher than the top of this band'),
  absenceGraceDays: fromZero.describe('days away before standing begins to fall'),
  absenceDaysPerPoint: positive,
  hardRivalShare: share.describe('of a gain, lost by each hard rival'),
  softRivalShare: share.describe('of a gain, lost by each soft rival'),
  allyShare: share.describe('of a gain, won by each ally'),
  failStanding: fromZero.describe('standing lost by failing a favor'),
  offerStandsDays: positive,
  maxFavoursHeld: positive,
  minDaysToOffer: fromZero.describe('a favor with fewer days than this to its last day is not offered'),
  firstArrivalDays: positive.describe('days from the change within which first arrivals count'),
  voyageTightDays: positive.describe('fewer days to spare than this and the favors list calls the voyage a close thing'),
  fitShare: share.describe('of the days to the last day, within which the errand must be possible'),
  minHoldShare: share,
  maxHoldShare: share,
  greatHoldShare: share,
  supplyMarginDays: fromZero.describe('days of food and water beyond the estimate that the hold must take with the goods'),
  silverShare: share.describe('of the captain\u2019s silver, the most the goods may cost at the second cheapest supplier'),
  acceptMarginDays: fromZero.describe('days to spare the errand must have when it is accepted'),
  greatFavourChance: share,
  greatFavourFromBand: id,
  greatStandingFactor: positive,
  stockShare: share.describe('of the second largest resting stock among the suppliers: the most asked for'),
  minSuppliersInReach: positive.describe(
    'a delivery is offered only if so many suppliers can each bring it in time; two ports at least must sell the good all the same',
  ),
  minBuyersInReach: positive.describe(
    'a house\u2019s goods are offered only if so many paying ports can each be reached with them in time; two ports at least must pay more all the same',
  ),
  minUnits: positive,
  deliverPremium: z.number().positive().describe('of the base price at the patron\u2019s port, paid for each unit'),
  deliverStanding: positive,
  houseGoodsFromBand: id.describe('a house trusts its goods only to a captain of this band or above'),
  houseFloorFactor: z.number().positive().describe('of the base price at the patron\u2019s port: the price named for each unit'),
  houseGoodsStanding: positive,
  houseGoodsFailStanding: fromZero.describe('standing lost by not bringing back the sum'),
  envoyFromBand: id,
  envoyHoldUnits: positive.describe('hold units the envoy\u2019s party takes'),
  envoyPartySize: positive.describe('crew the party eats and drinks as, at sea'),
  envoyFee: positive.describe('silver paid for the reply'),
  envoyStanding: positive,
  stayAwayOnlyIfTradedWithinDays: positive,
  stayAwayStanding: positive,
  tradePrivilegeFromBand: id.describe('at this band or above the gap between buying and selling is narrowed at the patron\u2019s port'),
  tradeGapFactor: z.number().positive().max(1).describe('of the gap, what is left of it under the privilege'),
  favouredFromBand: id.describe('at this band or above repairs and ships cost less at the port, and a title is given'),
  favouredDiscount: z.number().min(0).lt(1).describe('taken off the price of repairs and ships'),
  propertyBands: z
    .strictObject({ house: id, compound: id, land: id })
    .describe('the band a captain must stand in to buy each tier'),
  landGreatFavours: fromZero.describe('great favors done for the patron before land may be bought'),
  patrons: z.array(patronSchema).min(1),
}).superRefine((data, context) => {
  if (data.maxHoldShare < data.minHoldShare) {
    context.addIssue({ code: 'custom', path: ['maxHoldShare'], message: 'must not be below minHoldShare' });
  }
});

export type PatronsData = z.infer<typeof patronsSchema>;
export type Patron = PatronsData['patrons'][number];
export type Band = PatronsData['bands'][number];
export type PropertyTier = (typeof PROPERTY_TIERS)[number];
export type PropertyRow = Patron['properties'][number];
export type FavourRow = Patron['favours'][number];
export type FavourKind = (typeof FAVOUR_KINDS)[number];
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];
