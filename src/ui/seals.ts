// A patron's seal, drawn from a short description.

import { medallion, type Shape } from './svg.ts';

/** Token names, each with a fill class in screens.css. */
export type SealColor = 'gold' | 'vermilion' | 'palm' | 'lapis' | 'hull' | 'shallow-sea';

export interface SealDescription {
  border: 'eight-point' | 'round' | 'square' | 'diamond' | 'hexagon' | 'octagon' | 'scalloped' | 'twelve-point' | 'quatrefoil';
  outer: SealColor;
  inner: SealColor;
  device: 'roundel' | 'crescent' | 'star' | 'coin' | 'pearls' | 'tower' | 'wheel' | 'leaf' | 'parasol' | 'lotus';
}

/** For the sheet of parts. The first is the seal of the audience mock-up. */
export const EXAMPLE_SEALS: readonly SealDescription[] = [
  { border: 'eight-point', outer: 'gold', inner: 'vermilion', device: 'roundel' },
  { border: 'round', outer: 'gold', inner: 'palm', device: 'crescent' },
];

/** One seal for each patron in data/patrons.json, by id. No two share a border or a device. */
export const PATRON_SEALS: Readonly<Record<string, SealDescription>> = {
  kilwa: { border: 'square', outer: 'gold', inner: 'hull', device: 'coin' },
  malindi: { border: 'eight-point', outer: 'gold', inner: 'vermilion', device: 'roundel' },
  mombasa: { border: 'hexagon', outer: 'palm', inner: 'gold', device: 'crescent' },
  aden: { border: 'scalloped', outer: 'vermilion', inner: 'gold', device: 'tower' },
  hormuz: { border: 'diamond', outer: 'gold', inner: 'shallow-sea', device: 'pearls' },
  cambay: { border: 'round', outer: 'shallow-sea', inner: 'gold', device: 'wheel' },
  calicut: { border: 'octagon', outer: 'gold', inner: 'palm', device: 'leaf' },
  cochin: { border: 'twelve-point', outer: 'gold', inner: 'lapis', device: 'parasol' },
  colombo: { border: 'quatrefoil', outer: 'gold', inner: 'vermilion', device: 'lotus' },
};

export function patronSeal(patron: string, size: number, label?: string): SVGSVGElement {
  return seal(PATRON_SEALS[patron]!, size, label);
}

/** A border shape reaching `radius` from the middle. */
function border(shape: SealDescription['border'], colour: SealColor, radius: number): Shape[] {
  const fill = `seal-${colour}`;
  const edged = `${fill} seal-edged`;
  if (shape === 'round') return [['circle', edged, { r: radius * 0.94 }]];
  const half = Math.round(radius * 0.707 * 10) / 10;
  const polygon = (className: string, points: [number, number][]): Shape => ['polygon', className, { points: points.map((at) => at.join(',')).join(' ') }];
  const square = polygon(edged, [[-half, -half], [half, -half], [half, half], [-half, half]]);
  if (shape === 'square') return [square];
  /** Points round the middle, the first at the top, at each of these reaches in turn. */
  const ring = (count: number, reaches: readonly number[]): [number, number][] => Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI - Math.PI / 2;
    const reach = radius * reaches[i % reaches.length]!;
    return [Math.round(Math.cos(angle) * reach * 10) / 10, Math.round(Math.sin(angle) * reach * 10) / 10];
  });
  if (shape === 'diamond') return [polygon(edged, ring(4, [1.08]))];
  if (shape === 'hexagon') return [polygon(edged, ring(6, [1]))];
  if (shape === 'octagon') return [polygon(edged, [[-half, -radius * 0.38], [-radius * 0.38, -half], [radius * 0.38, -half], [half, -radius * 0.38], [half, radius * 0.38], [radius * 0.38, half], [-radius * 0.38, half], [-half, radius * 0.38]])];
  if (shape === 'twelve-point') return [polygon(edged, ring(24, [1, 0.74]))];
  if (shape === 'scalloped' || shape === 'quatrefoil') {
    // Round bulges, ten small ones or four large.
    const [count, reach, out] = shape === 'scalloped' ? [10, 0.84, 0.24] : [4, 0.62, 0.44];
    const points = ring(count, [reach]);
    const bulge = Math.round(radius * out * 10) / 10;
    const path = points.map(([x, y], i) => {
      const [nx, ny] = points[(i + 1) % count]!;
      const arc = `A${bulge},${bulge} 0 0,1 ${nx},${ny}`;
      return i === 0 ? `M${x},${y} ${arc}` : arc;
    }).join(' ');
    return [['path', edged, { d: `${path} Z` }]];
  }
  // A square and a diamond, and an octagon over both to hide the lines that cross inside.
  const cut = Math.round((radius - half) * 10) / 10;
  return [
    square,
    polygon(edged, [[0, -radius], [radius, 0], [0, radius], [-radius, 0]]),
    polygon(fill, [[-half, -cut], [-cut, -half], [cut, -half], [half, -cut], [half, cut], [cut, half], [-cut, half], [-half, cut]]),
  ];
}

const DISC: Shape = ['circle', 'draw-light seal-edged', { r: 14 }];
const mark = (d: string): Shape => ['path', 'seal-lapis', { d }];
const dot = (cx: number, cy: number, r: number, className = 'seal-lapis'): Shape => ['circle', className, { cx, cy, r }];

export const DEVICES: Record<SealDescription['device'], readonly Shape[]> = {
  // A coin with a square hole.
  coin: [DISC, dot(0, 0, 10.5), dot(0, 0, 8, 'draw-light'), mark('M-4,-4 H4 V4 H-4 Z')],
  // Three pearls.
  pearls: [DISC, dot(0, -6, 5), dot(-6, 5, 5), dot(6, 5, 5)],
  // A fort's tower.
  tower: [DISC, mark('M-9,10 V-10 H-5.5 V-6 H-2 V-10 H2 V-6 H5.5 V-10 H9 V10 H3 V4 Q0,-1 -3,4 V10 Z')],
  // A wheel.
  wheel: [DISC, dot(0, 0, 11), dot(0, 0, 8, 'draw-light'), mark('M-1.5,-9 H1.5 V-1.5 H9 V1.5 H1.5 V9 H-1.5 V1.5 H-9 V-1.5 H-1.5 Z'), dot(0, 0, 3)],
  // A pepper leaf.
  leaf: [DISC, mark('M0,-12 C10,-6 10,5 1,8 V12 H-1 V8 C-10,5 -10,-6 0,-12 Z'), ['path', 'draw-light', { d: 'M-0.8,-7 H0.8 V6 H-0.8 Z' }]],
  // A parasol.
  parasol: [DISC, mark('M-11,-1 Q-10,-11 0,-11 Q10,-11 11,-1 Q7.3,-4 3.7,-1 Q0,-4 -3.7,-1 Q-7.3,-4 -11,-1 Z'), mark('M-1,-2 H1 V11 H-5 V9 H-1 Z'), dot(0, -12, 1.8)],
  // A lotus.
  lotus: [DISC, mark('M0,-11 Q6,-3 0,7 Q-6,-3 0,-11 Z'), mark('M-11,-4 Q-2,-3 -1,8 Q-10,6 -11,-4 Z'), mark('M11,-4 Q2,-3 1,8 Q10,6 11,-4 Z'), mark('M-9,9 H9 V11 H-9 Z')],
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
