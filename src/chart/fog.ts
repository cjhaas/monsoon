// The three looks of the sea: in sight as drawn, seen before washed over, never seen blank
// paper. Drawn on the cleared canvas that lies over the map, and the land then cut out of it,
// so that the land and its drawing show the same everywhere. It reads what it is given.

import { EARTH_RADIUS_KM, isSea, tileSeen, type GameState, type Position, type World } from '../sim/index.ts';
import { CHART_COLOURS as COLOUR } from './palette.ts';
import { SIGHT_SOFT } from './style.ts';
import { project, type View } from './view.ts';

export interface Fog {
  seen: GameState['seen'];
  /** Where the ship is drawn: what is in sight lies round it. */
  ship: Position;
}

/** How far the eye reaches on the chart from a position, in pixels east and north. */
export function sightRadii(world: World, view: View, at: Position): { x: number; y: number } {
  const y = (world.sailing.sightKm / EARTH_RADIUS_KM) * (180 / Math.PI) * view.ppd;
  return { x: y / Math.cos((at.latitude * Math.PI) / 180), y };
}

/** A copy of what was last made, kept while the tiles under view are the same. */
interface Paper {
  key: string;
  canvas: HTMLCanvasElement;
}

const kept = new WeakMap<World, Paper>();

/** Sub-squares to a tile's side in the picture of the unseen sea, so that its edge can be rounded. */
const fineness = (tilePixels: number) => Math.max(2, Math.min(4, Math.round(tilePixels / 10)));

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** One pass of a box blur, across then down. */
function blur(values: Float32Array, width: number, height: number, reach: number): void {
  const line = new Float32Array(Math.max(width, height));
  const pass = (start: number, step: number, length: number) => {
    for (let i = 0; i < length; i += 1) line[i] = values[start + i * step]!;
    let sum = 0;
    for (let i = -reach; i <= reach; i += 1) sum += line[Math.min(length - 1, Math.max(0, i))]!;
    for (let i = 0; i < length; i += 1) {
      values[start + i * step] = sum / (2 * reach + 1);
      sum += line[Math.min(length - 1, i + reach + 1)]! - line[Math.max(0, i - reach)]!;
    }
  };
  for (let y = 0; y < height; y += 1) pass(y * width, 1, width);
  for (let x = 0; x < width; x += 1) pass(x, width, height);
}

/** The blank paper over the tiles from `column` and `row`: opaque where the sea was never seen. */
function paper(
  world: World, seen: Fog['seen'], column: number, row: number, columns: number, rows: number, fine: number,
): HTMLCanvasElement {
  const { grid } = world;
  const key = [column, row, columns, rows, fine, ...seen.slice(Math.max(0, row - 1), Math.max(0, row + rows + 1))].join(' ');
  const before = kept.get(world);
  if (before?.key === key) return before.canvas;

  const seaSeen = (c: number, r: number) => isSea(grid, c, r) && tileSeen({ seen }, c, r);
  // Land counts as seen beside seen sea, or the paper would creep out from it over that sea.
  const unseen = (c: number, r: number): boolean => {
    if (isSea(grid, c, r)) return !seaSeen(c, r);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) if (seaSeen(c + dx, r + dy)) return false;
    }
    return true;
  };
  const [width, height] = [columns * fine, rows * fine];
  const values = new Float32Array(width * height);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      if (!unseen(column + c, row + r)) continue;
      for (let y = 0; y < fine; y += 1) values.fill(1, (r * fine + y) * width + c * fine, (r * fine + y) * width + (c + 1) * fine);
    }
  }
  const reach = Math.floor(fine / 2);
  blur(values, width, height, reach);
  blur(values, width, height, reach);
  const canvas = before?.canvas ?? document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(width, height);
  const [red, green, blue] = rgb(COLOUR.land);
  const [washRed, washGreen, washBlue] = rgb(COLOUR.wash);
  const share = world.chart.seaWashShare;
  for (let i = 0; i < values.length; i += 1) {
    // Paper laid over the wash, as one color and one strength.
    const blank = values[i]!;
    const alpha = blank + (1 - blank) * share;
    const mix = (over: number, under: number) => Math.round((over * blank + under * share * (1 - blank)) / alpha);
    image.data.set([mix(red, washRed), mix(green, washGreen), mix(blue, washBlue), Math.round(alpha * 255)], i * 4);
  }
  context.putImageData(image, 0, 0);
  kept.set(world, { key, canvas });
  return canvas;
}

/**
 * `context` has been cleared and is scaled to map pixels. `cut` draws the land, to be taken
 * out of what has been laid.
 */
export function paintFog(
  context: CanvasRenderingContext2D, world: World, view: View, size: { width: number; height: number }, fog: Fog,
  cut: (context: CanvasRenderingContext2D) => void,
): void {
  const { grid } = world;
  const { origin, tileSize } = grid;
  // The tiles under the view and a few beyond, so that the rounded edge is the same as it moves.
  const column = Math.floor((view.lon0 - origin.longitude) / tileSize) - 3;
  const row = Math.floor((origin.latitude - view.latTop) / tileSize) - 3;
  const columns = Math.ceil(size.width / view.ppd / tileSize) + 7;
  const rows = Math.ceil(size.height / view.ppd / tileSize) + 7;
  const sheet = paper(world, fog.seen, column, row, columns, rows, fineness(tileSize * view.ppd));
  const corner = project(view, { longitude: origin.longitude + column * tileSize, latitude: origin.latitude - row * tileSize });
  context.imageSmoothingEnabled = true;
  context.drawImage(sheet, corner.x, corner.y, columns * tileSize * view.ppd, rows * tileSize * view.ppd);

  context.save();
  context.globalCompositeOperation = 'destination-out';
  const at = project(view, fog.ship);
  const { x, y } = sightRadii(world, view, fog.ship);
  context.translate(at.x, at.y);
  context.scale(x / y, 1);
  // The soft edge is narrower where the circle is small, as on the whole ocean.
  const soft = Math.min(SIGHT_SOFT, y / 4);
  const rim = context.createRadialGradient(0, 0, y - soft, 0, 0, y + soft / 2);
  rim.addColorStop(0, 'rgba(0,0,0,1)');
  rim.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = rim;
  context.beginPath();
  context.arc(0, 0, y + soft / 2, 0, 2 * Math.PI);
  context.fill();
  context.restore();

  context.save();
  context.globalCompositeOperation = 'destination-out';
  cut(context);
  context.restore();
}
