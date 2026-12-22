// The shape of data/chart.json: how far the sea chart may be looked at, and where its
// hills, dunes and palms go. No rule reads it.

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
    bounds: z.strictObject(box).refine(inOrder, ORDER),
    maxPixelsPerDegree: positive,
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

export type ChartData = z.infer<typeof chartSchema>;
