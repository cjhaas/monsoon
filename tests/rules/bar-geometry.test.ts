import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { barGeometry, coveredEnds } from '../../src/ui/bar-geometry';

const sum = (parts: { width: number }[]) => parts.reduce((total, part) => total + part.width, 0);

describe('the geometry of a bar', () => {
  it('gives each part its share, one after another, and the parts and the rest come to the whole', () => {
    const { parts, rest } = barGeometry(60, [38, 21]);
    expect(parts).toEqual([{ start: 0, width: 38 / 60 }, { start: 38 / 60, width: 21 / 60 }]);
    expect(rest).toBeCloseTo(1 / 60, 12);
    expect(sum(parts) + rest).toBeCloseTo(1, 12);
  });

  it('puts the mark at its value as a fraction of the whole', () => {
    expect(barGeometry(20, [12], 12).mark).toBe(0.6);
    expect(barGeometry(40, [], 24).mark).toBe(0.6);
    expect(barGeometry(20, [12]).mark).toBeNull();
  });

  it('holds values past either end to the end', () => {
    expect(barGeometry(10, [15, 4], 12)).toEqual({ parts: [{ start: 0, width: 1 }, { start: 1, width: 0 }], rest: 0, mark: 1 });
    expect(barGeometry(10, [-3, 5], -1)).toEqual({ parts: [{ start: 0, width: 0 }, { start: 0, width: 0.5 }], rest: 0.5, mark: 0 });
    expect(barGeometry(0, [3], 2)).toEqual({ parts: [{ start: 0, width: 0 }], rest: 1, mark: 0 });
  });

  it('never fills past the whole, whatever the values', () => {
    const value = fc.integer({ min: -100, max: 1000 });
    fc.assert(fc.property(fc.integer({ min: 0, max: 500 }), fc.array(value, { maxLength: 5 }), value, (whole, values, mark) => {
      const drawn = barGeometry(whole, values, mark);
      expect(sum(drawn.parts) + drawn.rest).toBeCloseTo(1, 9);
      expect(drawn.rest).toBeGreaterThanOrEqual(-1e-9);
      for (const part of drawn.parts) expect(part.width).toBeGreaterThanOrEqual(0);
      expect(drawn.mark).toBeGreaterThanOrEqual(0);
      expect(drawn.mark).toBeLessThanOrEqual(1);
    }));
  });
});

describe('the labels under a bar', () => {
  const widths = { start: 0.05, mark: 0.1, end: 0.1 };

  it('are all kept when the mark is well inside the bar', () => {
    expect(coveredEnds(0.6, widths, 0.01)).toEqual({ start: false, end: false });
  });

  it('lose the end label on the side the mark is near', () => {
    expect(coveredEnds(0, widths)).toEqual({ start: true, end: false });
    expect(coveredEnds(0.05, widths)).toEqual({ start: true, end: false });
    expect(coveredEnds(0.95, widths)).toEqual({ start: false, end: true });
    expect(coveredEnds(1, widths)).toEqual({ start: false, end: true });
  });

  it('keep a gap between them', () => {
    // The mark's label runs from 0.063 to 0.163, clear of the start label but not of a gap after it.
    expect(coveredEnds(0.07, widths).start).toBe(false);
    expect(coveredEnds(0.07, widths, 0.02).start).toBe(true);
  });

  it('have nothing to lose where there is no end label', () => {
    expect(coveredEnds(0, { start: 0, mark: 0.1, end: 0 }, 0.01)).toEqual({ start: false, end: false });
  });
});
