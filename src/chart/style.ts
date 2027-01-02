// How the chart is drawn: stroke widths and the shapes of its marks, from the reference
// script. Widths are in stage pixels at the whole view and grow with `grow()`.

/** The reference's factor `g`: 1 at its whole view, 2.3 at its close view. */
export function grow(ppd: number): number {
  return (ppd / 23.9) ** 0.453;
}

export const SHALLOW_BAND = 30;
export const ISLAND_SHALLOW = 9;
export const ISLAND_DOT = 1.3;
export const ISLAND_INK = 1;
/** Islands smaller than a square of this many pixels are drawn as inked dots. */
export const ISLAND_PIXELS = 25;

export const WAVE = { rowGap: 17, radius: 7, step: 31, width: 1.25, alpha: 0.75, jitterX: 2.5, jitterY: 1.5 };
export const COAST_LINES = { gap: 7, width: 1.1, alphas: [0.55, 0.36, 0.2] };
export const LAND_TINT = [{ width: 20, alpha: 0.22 }, { width: 8, alpha: 0.18 }];
export const COAST_INK = 1.55;

/** How far inside the coast, and how far from a town, a mark must be. */
export const MARK_INLAND = 14;
export const TOWN_CLEARANCE = 22;

export const DUNE = { alpha: 0.32, width: 1, radius: [3, 5] as const };
export const HILL = { size: [6.5, 9.5] as const, jitter: 0.27, rowEast: 0.24, rowSouth: 0.14, outline: 1.15, crease: 0.8 };
export const PALM = { size: [4.2, 5.6] as const, trunk: 1, frond: 1.5, angles: [-2.7, -2.1, -1.4, -0.7, -0.2, 0.35, 2.8], dark: [-1.4, 0.35] };

export const FRAME = { paper: 22, gold: 4, goldInset: 14, red: 1.6, redInset: 20.5, ink: 1, inkInset: 11.5 };
export const COMPASS = { radius: 56 };

/**
 * Where the chart ends, in the sailing view: the planning chart's rules outside its edge, on a
 * strip of paper, and a plain dark margin beyond. `at` is how far outside the edge a rule's
 * middle lies; the ship is kept `words` from the margin's near side by the lettering.
 */
export const CHART_END = {
  red: { at: 1.5, width: 2.4 }, gold: { at: 8, width: 6 }, ink: { at: 15, width: 1.5 }, paper: 28,
  words: 46, wordSize: 34, wordSpacing: 5,
  /** A wind mark nearer the edge than this is left out rather than cut in half. */
  windClear: 60,
  /** A ship nearer the edge than this share of a tile has stopped at it. */
  reached: 0.05,
};

/** The closed coast's line: how far offshore, in degrees, far off and near. */
export const CLOSED_LINE = { width: 2.6, dash: [9, 6], cell: 0.07, shortest: 1 };
export const TOWN = { size: 7.5, plate: 21, leastText: 22 };
/** A settlement's huts, beside a town's houses. */
export const HUTS = 0.7;
export const SEA_NAME = { size: 30, spacing: 0.16 };
export const SHIP = {
  size: 10.5,
};
/** By the place of a wind's level in the wind data, from the calm (nothing) upward. */
export const WIND_MARK = { length: 30, levels: [null, { strokes: 1, length: 0.7 }, { strokes: 3, length: 1 }, { strokes: 3, length: 1.3 }, { strokes: 5, length: 1.5 }] };
export const COURSE = { width: 1.8, dash: [7, 6] };
/** Paper grain: the size of the repeated square, and how strong the speckle and blots are. */
export const GRAIN = { tile: 384, blotCell: 24, speckle: 7, blot: 8, lighten: -7 };

/** How far past the view the cached map is drawn, so that a drag has something to show. */
export const CACHE_MARGIN = 300;
export const SETTLE_MS = 150;
/** The sailing view's map moves much faster under its ship, so more of it is drawn ahead. */
export const SAILING_CACHE_MARGIN = 600;
/** The soft rim of what is in sight, in stage pixels. */
export const SIGHT_SOFT = 18;

/** How long, in map pixels, the planning chart draws the line of a heading held. */
export const CHART_HEADING = 130;
