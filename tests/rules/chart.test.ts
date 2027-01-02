import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { loadCoasts, type Land } from '../../src/chart/coast';
import { makeMarks, marksShown, type Mark } from '../../src/chart/marks';
import {
  clampView, MAP_HEIGHT, MAP_WIDTH, minPixelsPerDegree, panBy, project, unproject, wholeView, zoomAt, type View,
} from '../../src/chart/view';
import { buildWorld, dispatch, type ChartData } from '../../src/sim';
import { newState, rawData, testWorld } from './helpers';

const world = testWorld();
const { chart } = world;
const { bounds } = chart;

const anyNumber = (min: number, max: number) => fc.double({ min, max, noNaN: true });
const anyPixel = fc.record({ x: anyNumber(0, MAP_WIDTH), y: anyNumber(0, MAP_HEIGHT) });
const anyView = fc.record({ lon0: anyNumber(-200, 200), latTop: anyNumber(-100, 100), ppd: anyNumber(1, 1000) });

function outside(view: View): string[] {
  const corner = unproject(view, { x: MAP_WIDTH, y: MAP_HEIGHT });
  const faults = [];
  if (view.lon0 < bounds.west - 1e-9) faults.push('west');
  if (view.latTop > bounds.north + 1e-9) faults.push('north');
  if (corner.longitude > bounds.east + 1e-9) faults.push('east');
  if (corner.latitude < bounds.south - 1e-9) faults.push('south');
  if (view.ppd > chart.maxPixelsPerDegree) faults.push('too close');
  return faults;
}

describe('the chart view', () => {
  it('projects and unprojects there and back', async () => {
    await fc.assert(
      fc.property(anyView, anyPixel, (view, pixel) => {
        const back = project(view, unproject(view, pixel));
        expect(back.x).toBeCloseTo(pixel.x, 6);
        expect(back.y).toBeCloseTo(pixel.y, 6);
      }),
    );
    expect(project({ lon0: 70, latTop: 13, ppd: 100 }, { longitude: 71, latitude: 11 })).toEqual({ x: 100, y: 200 });
  });

  it('shows the whole map, and no more, at its widest', () => {
    const view = wholeView(chart);
    expect(view).toEqual({ lon0: bounds.west, latTop: bounds.north, ppd: minPixelsPerDegree(chart) });
    const corner = unproject(view, { x: MAP_WIDTH, y: MAP_HEIGHT });
    expect(corner.longitude).toBeCloseTo(bounds.east, 1);
    // The map's shape is not quite the ground's: the one or two pixels over lie under the frame.
    expect(Math.abs(corner.latitude - bounds.south) * view.ppd).toBeLessThan(2);
  });

  it('never leaves the bounds, however it is zoomed and dragged', async () => {
    const move = fc.oneof(
      fc.record({ at: anyPixel, factor: anyNumber(0.01, 100) }),
      fc.record({ dx: anyNumber(-1e5, 1e5), dy: anyNumber(-1e5, 1e5) }),
    );
    await fc.assert(
      fc.property(anyView, fc.array(move, { maxLength: 30 }), (start, moves) => {
        let view = clampView(chart, start);
        expect(outside(view)).toEqual([]);
        for (const next of moves) {
          view = 'at' in next ? zoomAt(chart, view, next.at, next.factor) : panBy(chart, view, next.dx, next.dy);
          expect(outside(view)).toEqual([]);
        }
      }),
    );
  });

  it('keeps the point under the pointer where it is while zooming', () => {
    const view = clampView(chart, { lon0: 60, latTop: 15, ppd: 60 });
    const at = { x: 300, y: 700 };
    const after = zoomAt(chart, view, at, 1.5);
    const before = unproject(view, at);
    expect(unproject(after, at).longitude).toBeCloseTo(before.longitude, 9);
    expect(unproject(after, at).latitude).toBeCloseTo(before.latitude, 9);
  });
});

/** Written apart from marks.ts: is the place inside any coast ring, by ray casting. */
function onLand(coast: Land[], x: number, y: number): boolean {
  return coast.some((land) => {
    if (x < land.west || x > land.east || y < land.south || y > land.north) return false;
    let inside = false;
    for (const ring of land.rings) {
      ring.forEach(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length]!;
        if (ay! > y !== by! > y && x < ax! + ((y - ay!) / (by! - ay!)) * (bx! - ax!)) inside = !inside;
      });
    }
    return inside;
  });
}

describe('the marks on the land', () => {
  const coast = loadCoasts().detailed;
  const marks = makeMarks(chart, coast, world.ports);
  const key = (mark: Mark) => `${mark.kind} ${mark.longitude} ${mark.latitude}`;

  it('are the same every time', () => {
    expect(makeMarks(chart, coast, world.ports)).toEqual(marks);
    for (const kind of ['hill', 'dune', 'palm']) expect(marks.filter((mark) => mark.kind === kind).length).toBeGreaterThan(50);
  });

  it('all lie on land', () => {
    const wet = marks.filter((mark) => !onLand(coast, mark.longitude, mark.latitude));
    expect(wet.map(key)).toEqual([]);
  }, 30_000);

  it('are only added to by zooming in', () => {
    const zooms = [minPixelsPerDegree(chart), 30, 45, 60, 90, 120, 150, chart.maxPixelsPerDegree];
    const shown = zooms.map((ppd) => new Set(marksShown(chart, marks, ppd)));
    for (let i = 1; i < shown.length; i += 1) {
      expect([...shown[i - 1]!].filter((mark) => !shown[i]!.has(mark))).toEqual([]);
    }
    expect(shown.at(-1)!.size).toBeGreaterThan(2 * shown[0]!.size);
  });
});

describe('the marks a view shows', () => {
  const marks = makeMarks(chart, loadCoasts().detailed, world.ports);
  const full = { ...chart, shownByZoom: chart.shownByZoom.map((row) => ({ ...row, hills: 1, dunes: 1, palms: 1 })) };

  it.each([30, 60, 90])('at %i pixels a degree are those of the lowest ranks', (ppd) => {
    const shown = new Set(marksShown(chart, marks, ppd));
    const could = marksShown(full, marks, ppd);
    for (const kind of ['hill', 'dune', 'palm']) {
      const highest = Math.max(...could.filter((mark) => mark.kind === kind && shown.has(mark)).map((mark) => mark.rank));
      const lowest = Math.min(...could.filter((mark) => mark.kind === kind && !shown.has(mark)).map((mark) => mark.rank));
      expect(highest).toBeLessThan(lowest);
    }
  });
});

describe('a broken chart.json is refused', () => {
  it.each<[string, (data: ChartData & Record<string, unknown>) => void, RegExp]>([
    ['an unknown field', (data) => (data['fog'] = 1), /^chart\.json, field fog: unknown field$/],
    ['bounds of its own, which are the sea grid\u2019s', (data) => (Object.assign(data, { bounds: { west: 30 } })), /^chart\.json, field bounds: unknown field$/],
    ['a share above 1', (data) => (data.shownByZoom[0]!.hills = 2), /^chart\.json, field shownByZoom\[0\]\.hills: /],
    ['fewer marks closer in', (data) => (data.shownByZoom[1]!.palms = 0), /^chart\.json, field shownByZoom\[1\]: must show no less/],
    ['a range of one point', (data) => (data.ranges[0] = [[70, 10]]), /^chart\.json, field ranges\[0\]: /],
  ])('with %s', (_name, change, message) => {
    const files = rawData();
    change(files['chart.json'] as ChartData & Record<string, unknown>);
    const result = buildWorld(files);
    expect(result.ok ? [] : result.problems).toContainEqual(expect.stringMatching(message));
  });
});

describe('where the chart ends', () => {
  it('is where the sea grid ends, on every edge', () => {
    const { origin, tileSize, columns, rows } = world.grid;
    expect(bounds.west).toBe(origin.longitude);
    expect(bounds.north).toBe(origin.latitude);
    expect(bounds.east).toBeCloseTo(origin.longitude + columns * tileSize, 9);
    expect(bounds.south).toBeCloseTo(origin.latitude - rows * tileSize, 9);
  });

  it.each([
    ['south', { longitude: 60, latitude: -12.6 }, 180, 'latitude'],
    ['east', { longitude: 87.6, latitude: -3 }, 90, 'longitude'],
  ] as const)('a ship steering %s stops there', (edge, position, heading, axis) => {
    const state = newState(world, 1);
    state.place = { kind: 'sea', position };
    state.departed = { port: 'calicut', day: 0 };
    state.food = state.water = 400;
    expect(dispatch(state, { type: 'steer', heading }, world).ok).toBe(true);
    const events = [];
    for (let day = 0; day < 20 && state.heading !== null; day += 1) {
      const result = dispatch(state, { type: 'advanceTime', steps: world.config.stepsPerDay }, world);
      if (result.ok) events.push(...result.events);
    }
    expect(events).toContainEqual({ type: 'hoveTo', why: 'edge' });
    expect(state.place.kind === 'sea' && Math.abs(state.place.position[axis] - bounds[edge])).toBeLessThan(0.05 * world.grid.tileSize);
  });
});
