// The compass rose, at the same size whatever the zoom.

import { CHART_COLOURS as COLOUR } from './palette.ts';
import { COMPASS } from './style.ts';

export function compass(context: CanvasRenderingContext2D, cx: number, cy: number): void {
  const r = COMPASS.radius;
  context.strokeStyle = COLOUR.namePlate;
  context.globalAlpha = 0.9;
  context.lineWidth = 1.4;
  for (const ring of [0.78, 0.72]) {
    context.beginPath();
    context.arc(cx, cy, r * ring, 0, 2 * Math.PI);
    context.stroke();
  }
  context.globalAlpha = 1;
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = 1;
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const major = i % 2 === 0;
    const length = major ? r : r * 0.6;
    const wide = major ? r * 0.16 : r * 0.11;
    for (const [side, colour] of [[1, major ? COLOUR.gold : COLOUR.vermilion], [-1, COLOUR.namePlate]] as const) {
      context.beginPath();
      context.moveTo(cx, cy);
      context.lineTo(cx + Math.cos(angle + (side * Math.PI) / 2) * wide, cy + Math.sin(angle + (side * Math.PI) / 2) * wide);
      context.lineTo(cx + Math.cos(angle) * length, cy + Math.sin(angle) * length);
      context.closePath();
      context.fillStyle = colour;
      context.fill();
      context.stroke();
    }
  }
}
