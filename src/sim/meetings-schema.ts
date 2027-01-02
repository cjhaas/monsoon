// The shapes of data/meetings.json (sails, squalls and being caught) and data/reefs.json.

import { z } from 'zod';

const share = z.number().min(0).max(1);
const positive = z.number().positive();
const wholeFromZero = z.int().nonnegative();
const positiveWhole = z.int().positive();
const range = z.tuple([positiveWhole, positiveWhole]).refine(([low, high]) => low <= high, 'the first is the least');
/** The chance in a day that one appears, on sea within `coastKm` of land and on sea beyond it. */
const chances = { coastChance: share, openChance: share };

export const meetingsSchema = z.strictObject({
  secondsPerDayOnWatch: positive.describe('real seconds to a game day while on watch'),
  appearNearKm: positive.describe('nearest a new thing appears'),
  appearFarKm: positive.describe('farthest a new thing appears'),
  quietNearPortKm: positive.describe('nothing appears, and no pirate follows, this near a city'),
  mostAtOnce: positiveWhole.describe('most things near the ship at once'),
  coastKm: positive.describe('sea within this of land is coast; beyond it, open'),
  placeTries: positiveWhole.describe('places tried for a thing before it is given up for the day'),
  forgetKm: positive.describe('a thing farther off than this is dropped'),
  noPiratesBeforeDay: wholeFromZero.describe('no pirates appear before this day of a career'),
  peaceAfterCaughtDays: wholeFromZero.describe('no pirates appear for this long after the ship is caught'),
  knownAtKm: positive.describe('within this a sail is known for what it is'),
  holdingKmPerDay: positive.describe('a chase closing or opening by less than this a day is told as holding'),
  trader: z.strictObject({ ...chances, speedKmPerDay: positive }),
  pirates: z.strictObject({
    ...chances,
    baseSpeed: positive.describe('km a day, as data/ships.json'),
    windwardAbility: share.describe('as data/ships.json'),
    chaseDays: positive.describe('days of chasing before they give up'),
    lostAtKm: positive.describe('they give up when the ship is farther than this'),
    catchKm: positive.describe('within this the ship is caught'),
    men: range.describe('the fewest and the most men in a band'),
  }),
  squall: z.strictObject({
    ...chances,
    radiusKm: positive,
    driftKmPerDay: positive.describe('how fast it drifts the way the wind blows'),
    days: range.describe('the shortest and longest it lasts'),
    speedFactor: positive.max(1).describe('the share of its speed a ship makes inside'),
    damagePerDay: wholeFromZero.describe('hull points for a whole day inside'),
  }),
  caught: z.strictObject({
    silverShare: share,
    leastSilver: wholeFromZero,
    mostSilver: positiveWhole.describe('the sum asked is never more than this, before the crew\u2019s share comes off'),
    cargoShare: share,
    crewRelief: share.describe('a crew as large as the pirates would take this share off what is lost'),
    daysLost: wholeFromZero,
  }),
  clearOfReefKm: z.number().positive().describe('a course begun beside a reef first stands this far outside it'),
  reefDamage: wholeFromZero.describe('hull points lost in striking a reef'),
}).refine((data) => data.appearNearKm < data.appearFarKm, { message: 'must be more than appearNearKm', path: ['appearFarKm'] });

export type MeetingsData = z.infer<typeof meetingsSchema>;

export const reefSchema = z.strictObject({
  id: z.string().regex(/^[a-z]+(-[a-z]+)*$/, 'must be lower-case words joined by hyphens'),
  longitude: z.number().min(-180).max(180),
  latitude: z.number().min(-90).max(90),
  radiusKm: positive,
});

export type Reef = z.infer<typeof reefSchema>;
