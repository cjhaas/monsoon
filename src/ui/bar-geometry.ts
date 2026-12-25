// Where the parts of a bar and its mark lie, as fractions of the whole. No DOM here.

export interface BarGeometry {
  /** One for each value given, in order, each starting where the one before ends. */
  parts: { start: number; width: number }[];
  /** What no part fills. The widths and this come to 1. */
  rest: number;
  /** Where the mark stands, or null with no mark. */
  mark: number | null;
}

/** Values past either end are held to it: a part takes no more than is left, and none takes less than nothing. */
export function barGeometry(whole: number, values: readonly number[], mark?: number): BarGeometry {
  const fraction = (value: number) => (whole > 0 ? Math.min(1, Math.max(0, value / whole)) : 0);
  let filled = 0;
  const parts = values.map((value) => {
    const start = filled;
    const width = Math.min(fraction(value), 1 - start);
    filled = start + width;
    return { start, width };
  });
  return { parts, rest: 1 - filled, mark: mark === undefined ? null : fraction(mark) };
}

/**
 * Which end labels the mark's label would be drawn over, so that they are left out. Widths and the
 * gap kept between labels are fractions of the bar's width. The mark's label lies as `bar` places
 * it: the further along the mark, the more of the label is to the left of it.
 */
export function coveredEnds(mark: number, widths: { start: number; mark: number; end: number }, gap = 0): { start: boolean; end: boolean } {
  const left = mark * (1 - widths.mark);
  const right = left + widths.mark;
  return {
    start: widths.start > 0 && left < widths.start + gap,
    end: widths.end > 0 && right > 1 - widths.end - gap,
  };
}
