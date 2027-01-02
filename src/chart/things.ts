// The marks of things at sea. Each is told apart by its shape, not by its color alone: a lone
// sail for one not yet known, a round-bellied hull under one sail for traders, a long low hull
// with two sails and oars for pirates, a hatched patch for a squall and small crosses for a reef.
// The patches are drawn at their true size.

import { EARTH_RADIUS_KM, type Position } from '../sim/index.ts';
import { CHART_COLOURS as COLOUR } from './palette.ts';
import { project, type Pixel, type View } from './view.ts';

export type SailLook = 'sail' | 'trader' | 'pirates';

/** From one cross of a reef to the next, and the least half-width a reef is drawn with, in pixels. */
const CROSS_GAP = 13;
const CROSS_ARM = 3.5;
const REEF_LEAST = 18;
const WASHED = 0.6;
const HATCH_GAP = 11;

/** The radii in pixels, east and north, of a round patch this many kilometers across its half. */
export function patchRadii(view: View, at: Position, radiusKm: number): { x: number; y: number } {
  const y = (radiusKm / EARTH_RADIUS_KM) * (180 / Math.PI) * view.ppd;
  return { x: y / Math.cos((at.latitude * Math.PI) / 180), y };
}

/** Crosses within the reef's own round, washed over when it is out of sight. */
export function drawReef(
  context: CanvasRenderingContext2D, view: View, at: Position, radiusKm: number, washed: boolean,
): { at: Pixel; radius: { x: number; y: number } } {
  const middle = project(view, at);
  const true_ = patchRadii(view, at, radiusKm);
  const radius = { x: Math.max(REEF_LEAST, true_.x), y: Math.max(REEF_LEAST, true_.y) };
  context.save();
  context.globalAlpha = washed ? WASHED : 1;
  const crosses: Pixel[] = [];
  const [across, down] = [Math.ceil(radius.x / CROSS_GAP), Math.ceil(radius.y / CROSS_GAP)];
  for (let row = -down; row <= down; row += 1) {
    for (let column = -across; column <= across; column += 1) {
      const x = (column + (row % 2 === 0 ? 0 : 0.5)) * CROSS_GAP;
      const y = row * CROSS_GAP;
      if ((x / radius.x) ** 2 + (y / radius.y) ** 2 <= 1) crosses.push({ x: middle.x + x, y: middle.y + y });
    }
  }
  for (const [colour, width] of [[COLOUR.namePlate, 4.5], [COLOUR.ink, 2]] as const) {
    context.beginPath();
    for (const { x, y } of crosses) {
      context.moveTo(x - CROSS_ARM, y - CROSS_ARM);
      context.lineTo(x + CROSS_ARM, y + CROSS_ARM);
      context.moveTo(x + CROSS_ARM, y - CROSS_ARM);
      context.lineTo(x - CROSS_ARM, y + CROSS_ARM);
    }
    context.strokeStyle = colour;
    context.lineWidth = width;
    context.stroke();
  }
  context.restore();
  return { at: middle, radius };
}

/** Slanting lines filling the squall's round, with a broken edge. */
export function drawSquall(
  context: CanvasRenderingContext2D, view: View, at: Position, radiusKm: number,
): { at: Pixel; radius: { x: number; y: number } } {
  const middle = project(view, at);
  const radius = patchRadii(view, at, radiusKm);
  const reach = Math.max(radius.x, radius.y);
  const edge = () => {
    context.beginPath();
    context.ellipse(middle.x, middle.y, radius.x, radius.y, 0, 0, 2 * Math.PI);
  };
  context.save();
  edge();
  context.globalAlpha = 0.28;
  context.fillStyle = COLOUR.ink;
  context.fill();
  context.clip();
  context.globalAlpha = 0.75;
  context.beginPath();
  for (let k = -2 * reach; k <= 2 * reach; k += HATCH_GAP) {
    context.moveTo(middle.x + k + reach, middle.y - reach);
    context.lineTo(middle.x + k - reach, middle.y + reach);
  }
  context.strokeStyle = COLOUR.namePlate;
  context.lineWidth = 2;
  context.stroke();
  context.restore();
  context.save();
  edge();
  context.setLineDash([10, 7]);
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = 2.5;
  context.stroke();
  context.restore();
  return { at: middle, radius };
}

function shape(context: CanvasRenderingContext2D, fill: string, points: readonly (readonly [number, number])[]): void {
  context.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = 2;
  context.stroke();
}

/** Another vessel, seen from the side, its middle on `at`. */
export function drawSail(context: CanvasRenderingContext2D, at: Pixel, look: SailLook): void {
  context.save();
  context.translate(at.x, at.y);
  if (look === 'sail') {
    // A sail alone, over a line of water: nothing of the hull can be made out.
    shape(context, COLOUR.white, [[-2, -20], [11, 9], [-11, 9]]);
    context.beginPath();
    context.moveTo(-14, 15);
    context.lineTo(14, 15);
    context.strokeStyle = COLOUR.namePlate;
    context.lineWidth = 2.5;
    context.stroke();
  } else if (look === 'trader') {
    context.beginPath();
    context.moveTo(-22, 4);
    context.bezierCurveTo(-16, 22, 16, 22, 22, 4);
    context.closePath();
    context.fillStyle = COLOUR.hull;
    context.fill();
    context.strokeStyle = COLOUR.ink;
    context.lineWidth = 2;
    context.stroke();
    shape(context, COLOUR.white, [[-14, 0], [3, -25], [13, 0]]);
  } else {
    // Oars first, under the hull.
    context.beginPath();
    for (const x of [-18, -9, 0, 9, 18]) {
      context.moveTo(x, 8);
      context.lineTo(x - 7, 19);
    }
    context.strokeStyle = COLOUR.namePlate;
    context.lineWidth = 4;
    context.stroke();
    context.strokeStyle = COLOUR.ink;
    context.lineWidth = 2;
    context.stroke();
    shape(context, COLOUR.ink, [[-30, 1], [30, 1], [19, 10], [-20, 10]]);
    shape(context, COLOUR.vermilion, [[-20, -2], [-9, -25], [-2, -2]]);
    shape(context, COLOUR.vermilion, [[2, -2], [13, -28], [21, -2]]);
  }
  context.restore();
}
