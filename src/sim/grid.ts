// The sea grid: square tiles in degrees, row 0 the northernmost.

import { z } from 'zod';

const whole = z.int().nonnegative();
export const tileSchema = z.strictObject({ column: whole, row: whole });

export const gridSchema = z
  .strictObject({
    origin: z
      .strictObject({ longitude: z.number().min(-180).max(180), latitude: z.number().min(-90).max(90) })
      .describe('north-west corner'),
    tileSize: z.number().positive().describe('degrees'),
    columns: z.int().positive(),
    rows: z.int().positive(),
    tiles: z.array(z.string().regex(/^[01]*$/, 'may hold only 0 (sea) and 1 (land)')),
    anchorages: z.record(z.string(), tileSchema).describe('port id to the sea tile where ships lie'),
  })
  .superRefine((grid, context) => {
    if (grid.tiles.length !== grid.rows) {
      context.addIssue({ code: 'custom', path: ['tiles'], message: `must have ${grid.rows} rows` });
    }
    grid.tiles.forEach((line, row) => {
      if (line.length !== grid.columns) {
        context.addIssue({
          code: 'custom',
          path: ['tiles', row],
          message: `must be ${grid.columns} tiles long, not ${line.length}`,
        });
      }
    });
  });

export type Grid = z.infer<typeof gridSchema>;
export type Tile = z.infer<typeof tileSchema>;

export interface Position {
  longitude: number;
  latitude: number;
}

/** The ground the grid covers, which is the ground a ship can lie on and the chart shows. */
export function gridBounds({ origin, tileSize, columns, rows }: Grid): { west: number; east: number; north: number; south: number } {
  return { west: origin.longitude, east: origin.longitude + columns * tileSize, north: origin.latitude, south: origin.latitude - rows * tileSize };
}

/** The centre of a tile. */
export function tileCentre(grid: Grid, column: number, row: number): Position {
  return {
    longitude: grid.origin.longitude + (column + 0.5) * grid.tileSize,
    latitude: grid.origin.latitude - (row + 0.5) * grid.tileSize,
  };
}

/** The tile holding a position. It may lie outside the grid. */
export function tileAt(grid: Grid, longitude: number, latitude: number): Tile {
  return {
    column: Math.floor((longitude - grid.origin.longitude) / grid.tileSize),
    row: Math.floor((grid.origin.latitude - latitude) / grid.tileSize),
  };
}

/** False for land and for anywhere outside the grid. */
export function isSea(grid: Grid, column: number, row: number): boolean {
  return grid.tiles[row]?.[column] === '0';
}
