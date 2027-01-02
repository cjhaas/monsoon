// The shape of data/chart.json: how close the sea chart may be looked at, and where its
// hills, dunes and palms go. Where its edges are is not here: they are the sea grid's, so that
// the chart ends where a ship stops. No rule reads it.

import { z } from 'zod';

const longitude = z.number().min(-180).max(180);
const latitude = z.number().min(-90).max(90);
const positive = z.number().positive();
const share = z.number().min(0).max(1);

const box = { west: longitude, south: latitude, east: longitude, north: latitude };
const inOrder = (area: { west: number; south: number; east: number; north: number }) =>
  area.west < area.east && area.south < area.north;
const ORDER = 'west must be less than east, and south than north';

export const chartSchema = z
  .strictObject({
    maxPixelsPerDegree: positive,
    settlementEdgeDegrees: positive.describe('least a settlement lies inside the bounds, so that its huts and name can be drawn and clicked'),
    closeView: z.strictObject({ longitude, latitude, pixelsPerDegree: positive }),
    detailedCoastFrom: positive.describe('pixels per degree from which the 1:10m coast is drawn'),
    maxBackingWidth: z.int().positive().describe('most canvas pixels across the map, however large the screen'),
    markSeed: z.int().nonnegative(),
    hillSpacingDegrees: positive,
    dunesPerDesertCount: positive,
    palmsPerSquareDegree: positive,
    palmBands: z.array(z.strictObject({ withinDegrees: positive, chance: share })).min(1),
    shownByZoom: z
      .array(z.strictObject({ pixelsPerDegree: positive, hills: share, dunes: share, palms: share }))
      .min(1),
    clickPixels: positive.describe('a pointer let go within this of where it went down is a click'),
    compass: z.strictObject({ longitude, latitude }),
    seaWashShare: share.describe('how strongly sea seen but out of sight is washed over'),
    sailingView: z.strictObject({
      sightRadiusPixels: positive.describe('stage pixels from the ship to the sight circle in the sailing view'),
      headingLineShare: share.describe('how far the line of a held heading runs, as a share of the way to the sight circle'),
      headingLineFadeFrom: share.describe('the share of that line, from the ship, drawn at full strength before it fades to nothing'),
      sailSideMarginDegrees: z.number().min(0).max(90).describe('with the wind this near dead astern or dead ahead the sails stay on the side they were'),
      slowArcShare: share.describe('headings making less than this share of the best speed are shown in the red arc'),
      steerStepDegrees: z.number().positive().max(180).describe('how far Left or Right turns the heading'),
      pointerLineFadeMs: positive.describe('how long the pointer lies still before the line to it fades away'),
      pointerLineFadeTakesMs: positive.describe('how long that line takes to fade out, or back'),
    }),
    windMarks: z.array(z.strictObject({ longitude, latitude, rank: z.int().min(0).max(2) })),
    windRankFrom: z.tuple([positive, positive, positive]).describe('pixels per degree from which each rank shows'),
    seaNames: z.array(
      z.strictObject({ text: z.string().min(1), longitude, latitude, fromPixelsPerDegree: z.number().nonnegative() }),
    ),
    closedPlates: z
      .record(z.string(), z.strictObject({ whole: z.tuple([longitude, latitude]), close: z.tuple([longitude, latitude]) }))
      .describe('by closed zone id: where its name plate goes, far off and near'),
    ranges: z.array(z.array(z.tuple([longitude, latitude])).min(2)),
    deserts: z.array(z.strictObject({ ...box, count: z.int().nonnegative() }).refine(inOrder, ORDER)),
    greens: z.array(z.strictObject(box).refine(inOrder, ORDER)),
  })
  .superRefine((chart, context) => {
    // Zooming in must only ever add marks.
    chart.shownByZoom.slice(1).forEach((row, i) => {
      const before = chart.shownByZoom[i]!;
      const rises =
        row.pixelsPerDegree > before.pixelsPerDegree &&
        row.hills >= before.hills && row.dunes >= before.dunes && row.palms >= before.palms;
      if (!rises) {
        context.addIssue({ code: 'custom', path: ['shownByZoom', i + 1], message: 'must show no less, at a closer zoom, than the row before' });
      }
    });
  });

export type ChartData = z.infer<typeof chartSchema> & {
  /** Filled in from the sea grid as the world is built. */
  bounds: { west: number; east: number; north: number; south: number };
};
