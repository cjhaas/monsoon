// Layer 10: the ruled frame and the paper grain, which stay where they are while the map
// moves under them. The compass rose, which is fixed to the map, is in scene.ts.

import { nextFraction, seedRandom } from '../sim/index.ts';
import { CHART_COLOURS as COLOUR } from './palette.ts';
import { FRAME, GRAIN } from './style.ts';
import { MAP_HEIGHT, MAP_WIDTH } from './view.ts';

function frame(context: CanvasRenderingContext2D): void {
  const rule = (colour: string, width: number, inset: number) => {
    context.strokeStyle = colour;
    context.lineWidth = width;
    context.strokeRect(inset, inset, MAP_WIDTH - 2 * inset, MAP_HEIGHT - 2 * inset);
  };
  rule(COLOUR.paper, FRAME.paper, 0);
  rule(COLOUR.gold, FRAME.gold, FRAME.goldInset);
  rule(COLOUR.vermilion, FRAME.red, FRAME.redInset);
  rule(COLOUR.ink, FRAME.ink, FRAME.inkInset);
}

/** A square of speckle and soft blots that repeats without a join: the same every time. */
function grainTile(): HTMLCanvasElement {
  const { tile, blotCell, speckle, blot, lighten } = GRAIN;
  const state = seedRandom(3);
  const cells = tile / blotCell;
  const coarse = Array.from({ length: cells * cells }, () => nextFraction(state) * 2 - 1);
  const at = (x: number, y: number) => coarse[(y % cells) * cells + (x % cells)]!;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = tile;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(tile, tile);
  for (let y = 0; y < tile; y += 1) {
    for (let x = 0; x < tile; x += 1) {
      const [cx, cy] = [Math.floor(x / blotCell), Math.floor(y / blotCell)];
      const [tx, ty] = [x / blotCell - cx, y / blotCell - cy];
      const soft =
        (at(cx, cy) * (1 - tx) + at(cx + 1, cy) * tx) * (1 - ty) + (at(cx, cy + 1) * (1 - tx) + at(cx + 1, cy + 1) * tx) * ty;
      const value = (nextFraction(state) * 2 - 1) * speckle + soft * blot + lighten;
      const i = (y * tile + x) * 4;
      image.data.fill(value > 0 ? 255 : 0, i, i + 3);
      image.data[i + 3] = Math.round(Math.abs(value));
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

export function drawOverlay(
  context: CanvasRenderingContext2D, scale: number, size: { width: number; height: number }, framed: boolean,
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  if (framed) frame(context);
  context.fillStyle = context.createPattern(grainTile(), 'repeat')!;
  context.fillRect(0, 0, size.width, size.height);
}
