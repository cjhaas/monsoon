// Layers 1 to 6: the map itself, drawn once for a view and then reused.

import { nextFraction, seedRandom } from '../sim/index.ts';
import type { Land, Ring } from './coast.ts';
import type { Mark } from './marks.ts';
import { CHART_COLOURS as COLOUR } from './palette.ts';
import {
  COAST_INK, COAST_LINES, DUNE, grow, HILL, ISLAND_DOT, ISLAND_INK, ISLAND_PIXELS, ISLAND_SHALLOW,
  LAND_TINT, PALM, SHALLOW_BAND, WAVE,
} from './style.ts';
import { project, type View } from './view.ts';

export interface Picture {
  view: View;
  /** Stage pixels. */
  width: number;
  height: number;
  /** Canvas pixels to a stage pixel. */
  scale: number;
}

/** Vertices nearer than this, in stage pixels, to the last one kept are passed over. */
const SIMPLIFY = 0.6;

function addRing(path: Path2D, view: View, ring: Ring): void {
  let lastX = Infinity;
  let lastY = Infinity;
  ring.forEach(([longitude, latitude], i) => {
    const x = (longitude! - view.lon0) * view.ppd;
    const y = (view.latTop - latitude!) * view.ppd;
    if (i === 0) path.moveTo(x, y);
    else if (Math.abs(x - lastX) < SIMPLIFY && Math.abs(y - lastY) < SIMPLIFY) return;
    else path.lineTo(x, y);
    lastX = x;
    lastY = y;
  });
  path.closePath();
}

function paths(picture: Picture, coast: readonly Land[]): { land: Path2D; islands: Path2D } {
  const { view, width, height } = picture;
  // As far out as the widest thing drawn along a coast can reach into the picture.
  const reach = (SHALLOW_BAND * grow(view.ppd)) / view.ppd;
  const east = view.lon0 + width / view.ppd + reach;
  const south = view.latTop - height / view.ppd - reach;
  const small = (ISLAND_PIXELS / view.ppd) ** 2;
  const land = new Path2D();
  const islands = new Path2D();
  for (const piece of coast) {
    if (piece.east < view.lon0 - reach || piece.west > east || piece.north < south || piece.south > view.latTop + reach) continue;
    const path = piece.area < small ? islands : land;
    for (const ring of piece.rings) addRing(path, view, ring);
  }
  return { land, islands };
}

function waves(context: CanvasRenderingContext2D, { view, width, height }: Picture, origin: { west: number; north: number }): void {
  const g = grow(view.ppd);
  const rowGap = WAVE.rowGap * g;
  const radius = WAVE.radius * g;
  const step = WAVE.step * g;
  // Counted from the map's north-west corner, so that the waves stay with the map.
  const left = (view.lon0 - origin.west) * view.ppd;
  const top = (origin.north - view.latTop) * view.ppd;
  context.beginPath();
  for (let row = Math.floor(top / rowGap) - 1; row * rowGap < top + height + rowGap; row += 1) {
    const offset = (Math.abs(row) % 2) * (step / 2);
    for (let column = Math.floor(left / step) - 1; column * step < left + width + step; column += 1) {
      const jitter = seedRandom((Math.imul(row, 73856093) ^ Math.imul(column, 19349663)) >>> 0);
      const x = column * step - offset - left + (nextFraction(jitter) * 2 - 1) * WAVE.jitterX * g;
      const y = row * rowGap + rowGap / 2 - top + (nextFraction(jitter) * 2 - 1) * WAVE.jitterY * g + radius * 0.6;
      context.moveTo(x + radius * Math.cos(Math.PI * 1.2), y + radius * Math.sin(Math.PI * 1.2));
      context.arc(x, y, radius, Math.PI * 1.2, Math.PI * 1.8);
    }
  }
  context.strokeStyle = COLOUR.waveMarks;
  context.globalAlpha = WAVE.alpha;
  context.lineWidth = WAVE.width * Math.sqrt(g);
  context.stroke();
  context.globalAlpha = 1;
}

/** Three lines at set distances off the coast: a wide stroke with its middle cut out. */
function* coastLines(context: CanvasRenderingContext2D, picture: Picture, land: Path2D): Generator<void> {
  const g = grow(picture.view.ppd);
  const layer = document.createElement('canvas');
  layer.width = context.canvas.width;
  layer.height = context.canvas.height;
  const line = layer.getContext('2d')!;
  line.lineJoin = line.lineCap = 'round';
  const width = COAST_LINES.width * Math.sqrt(g);
  for (const [i, alpha] of COAST_LINES.alphas.entries()) {
    const distance = COAST_LINES.gap * g * (i + 1);
    line.setTransform(1, 0, 0, 1, 0, 0);
    line.clearRect(0, 0, layer.width, layer.height);
    line.setTransform(picture.scale, 0, 0, picture.scale, 0, 0);
    line.strokeStyle = COLOUR.namePlate;
    line.lineWidth = 2 * distance + width;
    line.stroke(land);
    line.globalCompositeOperation = 'destination-out';
    line.lineWidth = 2 * distance - width;
    line.stroke(land);
    line.globalCompositeOperation = 'source-over';
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = alpha;
    context.drawImage(layer, 0, 0);
    context.restore();
    yield;
  }
}

const sized = (range: readonly [number, number], at: number) => range[0] + (range[1] - range[0]) * at;

function dunes(context: CanvasRenderingContext2D, view: View, marks: readonly Mark[]): void {
  const g = grow(view.ppd);
  context.beginPath();
  for (const mark of marks) {
    const { x, y } = project(view, mark);
    const radius = sized(DUNE.radius, mark.size) * g;
    context.moveTo(x + radius * Math.cos(Math.PI * 0.2), y - radius + radius * Math.sin(Math.PI * 0.2));
    context.arc(x, y - radius, radius, Math.PI * 0.2, Math.PI * 0.8);
  }
  context.strokeStyle = COLOUR.ink;
  context.globalAlpha = DUNE.alpha;
  context.lineWidth = DUNE.width * Math.sqrt(g);
  context.stroke();
  context.globalAlpha = 1;
}

function hill(context: CanvasRenderingContext2D, x: number, y: number, s: number, g: number): void {
  const body = new Path2D();
  body.moveTo(x - s, y);
  body.bezierCurveTo(x - 0.62 * s, y - 0.45 * s, x - 0.32 * s, y - 1.15 * s, x - 0.05 * s, y - 1.38 * s);
  body.bezierCurveTo(x + 0.22 * s, y - 1.1 * s, x + 0.68 * s, y - 0.42 * s, x + s, y);
  context.fillStyle = COLOUR.land;
  context.fill(body);
  context.fillStyle = COLOUR.landEdge;
  context.globalAlpha = 0.28;
  context.fill(body);
  context.globalAlpha = 0.8;
  const shade = new Path2D();
  shade.moveTo(x - 0.05 * s, y - 1.38 * s);
  shade.bezierCurveTo(x + 0.22 * s, y - 1.1 * s, x + 0.68 * s, y - 0.42 * s, x + s, y);
  shade.lineTo(x + 0.28 * s, y);
  shade.bezierCurveTo(x + 0.18 * s, y - 0.4 * s, x + 0.1 * s, y - 0.85 * s, x - 0.05 * s, y - 1.38 * s);
  context.fill(shade);
  context.globalAlpha = 1;
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = HILL.outline * Math.sqrt(g);
  context.stroke(body);
  context.beginPath();
  context.moveTo(x - 0.05 * s, y - 1.38 * s);
  context.bezierCurveTo(x + 0.1 * s, y - 0.85 * s, x + 0.18 * s, y - 0.4 * s, x + 0.28 * s, y - 0.08 * s);
  context.lineWidth = HILL.crease * Math.sqrt(g);
  context.stroke();
}

function palm(context: CanvasRenderingContext2D, x: number, y: number, s: number, g: number): void {
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = PALM.trunk * Math.sqrt(g);
  context.beginPath();
  context.moveTo(x, y);
  context.bezierCurveTo(x + 0.1 * s, y - 0.5 * s, x + 0.25 * s, y - 0.9 * s, x + 0.2 * s, y - 1.3 * s);
  context.stroke();
  const tx = x + 0.2 * s;
  const ty = y - 1.3 * s;
  context.lineWidth = PALM.frond * g ** 0.6;
  for (const angle of PALM.angles) {
    context.strokeStyle = PALM.dark.includes(angle) ? COLOUR.palmDark : COLOUR.palm;
    const ex = tx + Math.cos(angle) * 0.95 * s;
    const ey = ty + Math.sin(angle) * 0.6 * s;
    context.beginPath();
    context.moveTo(tx, ty);
    context.bezierCurveTo(tx + Math.cos(angle) * 0.5 * s, ty + Math.sin(angle) * 0.6 * s - 0.35 * s, ex, ey - 0.25 * s, ex, ey + 0.1 * s);
    context.stroke();
  }
}

/**
 * `context` is the whole of a canvas of the picture's size times its scale. It stops after
 * each heavy part, so that a picture can be drawn a part to a frame.
 */
export function* drawMap(
  context: CanvasRenderingContext2D,
  picture: Picture,
  coast: readonly Land[],
  marks: readonly Mark[],
  origin: { west: number; north: number },
  /** Another canvas of the same size, on which the land and its coastline are inked solid. */
  cut: CanvasRenderingContext2D,
): Generator<void> {
  const { view, width, height, scale } = picture;
  const g = grow(view.ppd);
  const root = Math.sqrt(g);
  const { land, islands } = paths(picture, coast);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.lineJoin = context.lineCap = 'round';

  // 1. Deep sea, and the shallow band.
  context.fillStyle = COLOUR.deepSea;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = COLOUR.shallowSea;
  context.lineWidth = 2 * SHALLOW_BAND * g;
  context.stroke(land);
  context.lineWidth = 2 * ISLAND_SHALLOW * g;
  context.stroke(islands);

  yield;

  // 2 and 3.
  waves(context, picture, origin);
  yield;
  yield* coastLines(context, picture, land);

  // 4. Land, darker just inside the coast.
  context.fillStyle = COLOUR.land;
  context.fill(land);
  context.save();
  context.clip(land);
  context.strokeStyle = COLOUR.landEdge;
  for (const tint of LAND_TINT) {
    context.globalAlpha = tint.alpha;
    context.lineWidth = tint.width * g;
    context.stroke(land);
  }
  context.restore();

  yield;

  // 6, for the islands: an inked dot, however small the island.
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = (2 * ISLAND_DOT + ISLAND_INK) * root;
  context.stroke(islands);
  context.strokeStyle = COLOUR.land;
  context.lineWidth = (2 * ISLAND_DOT - ISLAND_INK) * root;
  context.stroke(islands);
  context.fill(islands);

  // 5. Dunes, then hills and palms from north to south so that the nearer overlaps.
  dunes(context, view, marks.filter((mark) => mark.kind === 'dune'));
  for (const mark of marks.filter((entry) => entry.kind !== 'dune').sort((a, b) => b.latitude - a.latitude)) {
    const { x, y } = project(view, mark);
    if (x < -40 || y < -40 || x > width + 40 || y > height + 40) continue;
    if (mark.kind === 'hill') hill(context, x, y, sized(HILL.size, mark.size) * g, g);
    else palm(context, x, y, sized(PALM.size, mark.size) * g, g);
  }

  yield;

  // 6. The ink coastline.
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = COAST_INK * g ** 0.55;
  context.stroke(land);

  // What stays in full color whatever has been seen: the land, the islands and their ink.
  cut.setTransform(scale, 0, 0, scale, 0, 0);
  cut.lineJoin = cut.lineCap = 'round';
  cut.fillStyle = cut.strokeStyle = COLOUR.ink;
  cut.fill(land);
  cut.fill(islands);
  cut.lineWidth = COAST_INK * g ** 0.55;
  cut.stroke(land);
  cut.lineWidth = (2 * ISLAND_DOT + ISLAND_INK) * root;
  cut.stroke(islands);
}
