import { describe, expect, it } from 'vitest';
import { MAP_HEIGHT, MAP_WIDTH, minPixelsPerDegree } from '../../src/chart/view';
import { isSea, tileAt } from '../../src/sim';
import { testWorld } from './helpers';

const world = testWorld();
const { chart, grid } = world;

const atSea = (longitude: number, latitude: number) => {
  const { column, row } = tileAt(grid, longitude, latitude);
  return isSea(grid, column, row);
};

describe('the wind marks', () => {
  it('all stand at sea', () => {
    expect(chart.windMarks.filter((mark) => !atSea(mark.longitude, mark.latitude))).toEqual([]);
  });

  it.each([minPixelsPerDegree(chart), 45, 95, chart.maxPixelsPerDegree])(
    'at %d pixels a degree, two or more are in any view that is mostly sea',
    (ppd) => {
      const width = MAP_WIDTH / ppd;
      const height = MAP_HEIGHT / ppd;
      const ranks = chart.windRankFrom.filter((from) => ppd >= from).length;
      const marks = chart.windMarks.filter((mark) => mark.rank < Math.max(1, ranks));
      const bare: string[] = [];
      const { west, east, north, south } = chart.bounds;
      for (let left = west; left <= east - width + 1e-6; left += 1) {
        for (let top = north; top >= south + height - 1e-6; top -= 1) {
          let sea = 0;
          for (let i = 0; i < 10; i += 1) {
            for (let j = 0; j < 10; j += 1) if (atSea(left + ((i + 0.5) * width) / 10, top - ((j + 0.5) * height) / 10)) sea += 1;
          }
          if (sea < 50) continue;
          const inView = marks.filter(
            (mark) => mark.longitude >= left && mark.longitude <= left + width && mark.latitude <= top && mark.latitude >= top - height,
          );
          if (inView.length < 2) bare.push(`${left} E, ${top} N: ${inView.length}`);
        }
      }
      expect(bare).toEqual([]);
    },
  );
});
