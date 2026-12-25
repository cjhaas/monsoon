// A patron's seal, drawn from a short description.

import { medallion, type Shape } from './svg.ts';

/** Token names, each with a fill class in screens.css. */
export type SealColour = 'gold' | 'vermilion' | 'palm' | 'lapis' | 'hull' | 'shallow-sea';

export interface SealDescription {
  border: 'eight-point' | 'round' | 'square';
  outer: SealColour;
  inner: SealColour;
  device: 'roundel' | 'crescent' | 'star';
}

/** The first is the seal of the audience mock-up. The nine patrons' own come later. */
export const EXAMPLE_SEALS: readonly SealDescription[] = [
  { border: 'eight-point', outer: 'gold', inner: 'vermilion', device: 'roundel' },
  { border: 'round', outer: 'gold', inner: 'palm', device: 'crescent' },
];

/** A border shape reaching `radius` from the middle. */
function border(shape: SealDescription['border'], colour: SealColour, radius: number): Shape[] {
  const fill = `seal-${colour}`;
  const edged = `${fill} seal-edged`;
  if (shape === 'round') return [['circle', edged, { r: radius * 0.94 }]];
  const half = Math.round(radius * 0.707 * 10) / 10;
  const polygon = (className: string, points: [number, number][]): Shape => ['polygon', className, { points: points.map((at) => at.join(',')).join(' ') }];
  const square = polygon(edged, [[-half, -half], [half, -half], [half, half], [-half, half]]);
  if (shape === 'square') return [square];
  // A square and a diamond, and an octagon over both to hide the lines that cross inside.
  const cut = Math.round((radius - half) * 10) / 10;
  return [
    square,
    polygon(edged, [[0, -radius], [radius, 0], [0, radius], [-radius, 0]]),
    polygon(fill, [[-half, -cut], [-cut, -half], [cut, -half], [half, -cut], [half, cut], [cut, half], [-cut, half], [-half, cut]]),
  ];
}

const DEVICES: Record<SealDescription['device'], readonly Shape[]> = {
  roundel: [['circle', 'draw-light seal-edged', { r: 9 }], ['circle', 'seal-lapis', { r: 3.5 }]],
  crescent: [['circle', 'draw-light seal-edged', { r: 12 }], ['path', 'seal-lapis', { d: 'M2,-9 A9,9 0 1,0 9,3 A7.5,7.5 0 0,1 2,-9 Z' }]],
  star: [['circle', 'draw-light seal-edged', { r: 12 }], ['path', 'seal-lapis', { d: 'M0,-10 L2.5,-2.5 L10,0 L2.5,2.5 L0,10 L-2.5,2.5 L-10,0 L-2.5,-2.5 Z' }]],
};

/** `label` names the seal to a screen reader; without it the seal is decoration. */
export function seal(description: SealDescription, size: number, label?: string): SVGSVGElement {
  const made = medallion(size, [
    ...border(description.border, description.outer, 38.2),
    ...border(description.border, description.inner, 24),
    ...DEVICES[description.device],
  ], label);
  made.dataset['seal'] = `${description.border} ${description.outer} ${description.inner} ${description.device}`;
  return made;
}
