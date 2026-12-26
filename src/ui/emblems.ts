// The emblem of each thing to be done in port, drawn in code.

import { medallion, svgElement, type Shape } from './svg.ts';

const gold = (d: string): Shape => ['path', 'draw-gold', { d }];
/** A gold line of the given thickness, with nothing filled. */
const line = (d: string, width: number): Shape => ['path', 'draw-line', { d, 'stroke-width': width }];

const EMBLEMS = {
  // A balance.
  market: [
    ['rect', 'draw-gold', { x: -2, y: -30, width: 4, height: 56 }],
    gold('M-16,31 L16,31 L11,24 L-11,24 Z'),
    ['rect', 'draw-gold', { x: -28, y: -27, width: 56, height: 4 }],
    ['circle', 'draw-gold', { cx: 0, cy: -30, r: 4.5 }],
    line('M-26,-23 L-35,2 M-26,-23 L-17,2 M26,-23 L17,2 M26,-23 L35,2', 1.8),
    gold('M-37,2 Q-26,15 -15,2 Z'),
    gold('M15,2 Q26,15 37,2 Z'),
  ],
  // A lamp.
  tavern: [
    ['path', 'draw-red', { d: 'M0,-32 C10,-19 10,-6 0,-1 C-10,-6 -10,-19 0,-32 Z' }],
    ['path', 'draw-light', { d: 'M0,-19 C4.5,-13 4.5,-7 0,-4.5 C-4.5,-7 -4.5,-13 0,-19 Z' }],
    ['circle', 'draw-line', { cx: -30, cy: 9, r: 5, 'stroke-width': 3 }],
    gold('M-26,4 Q-22,24 0,24 Q22,24 26,4 Z'),
    gold('M24,5 L37,-1 L33,9 Z'),
    gold('M-10,24 L10,24 L14,32 L-14,32 Z'),
  ],
  // A hull on the stocks.
  shipyard: [
    line('M0,-4 V-31', 3.5),
    gold('M-34,-4 L34,-4 Q27,20 0,20 Q-27,20 -34,-4 Z'),
    ['path', 'draw-ink-line', { d: 'M-17,-4 V16 M0,-4 V20 M17,-4 V16', 'stroke-width': 1.2 }],
    line('M-18,19 L-24,32 M18,19 L24,32 M-32,32 H32', 3.5),
  ],
  // A seat under a canopy.
  audience: [
    ['circle', 'draw-gold', { cx: 0, cy: -34, r: 3.5 }],
    gold('M-31,-13 Q-27,-31 0,-31 Q27,-31 31,-13 Q23.25,-6 15.5,-13 Q7.75,-6 0,-13 Q-7.75,-6 -15.5,-13 Q-23.25,-6 -31,-13 Z'),
    line('M-25,-11 V27 M25,-11 V27', 3.5),
    ['path', 'draw-red', { d: 'M-11,16 V3 Q0,-6 11,3 V16 Z' }],
    gold('M-16,15 H16 V21 H-16 Z'),
    line('M-12,21 V27 M12,21 V27', 3),
    line('M-32,29 H32', 3.5),
  ],
  // A letter closed with a seal: what a ruler has asked, or is owed.
  favours: [
    ['path', 'draw-light', { d: 'M-27,-27 H27 V18 H-27 Z' }],
    ['path', 'draw-ink-line', { d: 'M-18,-17 H18 M-18,-8 H18 M-18,1 H4', 'stroke-width': 2 }],
    line('M-27,-27 H27 M-27,18 H27', 4),
    gold('M6,19 L2,36 L10,31 L15,37 L17,21 Z'),
    ['circle', 'draw-red', { cx: 14, cy: 15, r: 11 }],
    ['circle', 'draw-gold', { cx: 14, cy: 15, r: 3.5 }],
  ],
  // A moon.
  sleep: [gold('M10,-30 A30,30 0 1,0 30,6 A24,24 0 0,1 10,-30 Z')],
  // Lines of wind.
  wait: [
    line('M-30,-13 H6 a9,9 0 1,0 -9,-9', 5),
    line('M-30,3 H20 a9,9 0 1,1 -9,9', 5),
    line('M-30,19 H-6', 5),
  ],
  // A sail.
  sail: [
    line('M-6,17 V-33', 3),
    ['path', 'draw-red', { d: 'M-6,-33 L-19,-28 L-6,-23 Z' }],
    ['path', 'draw-light', { d: 'M-3,-28 L27,11 L-3,11 Z' }],
    gold('M-32,16 H32 L23,29 H-23 Z'),
  ],
} satisfies Record<string, readonly Shape[]>;

export type EmblemName = keyof typeof EMBLEMS;

export const EMBLEM_NAMES = Object.keys(EMBLEMS) as EmblemName[];

export function emblem(name: EmblemName, size: number): SVGSVGElement {
  const made = medallion(size, EMBLEMS[name]);
  made.dataset['emblem'] = name;
  return made;
}

/** Small line drawings: wind lines and an anchor on the tavern's tiles, and the shipyard's check mark. */
const LINE_ICONS = {
  wind: 'M4 14h18a5 5 0 1 0-5-5M4 22h26a5 5 0 1 1-5 5M4 30h12',
  coast: 'M20 4a4 4 0 1 0 0.01 0M20 12v22M12 19h16M6 24c0 6 6 10 14 10s14-4 14-10',
  check: 'M7 21l8 8 18-19',
} as const;

export function lineIcon(name: keyof typeof LINE_ICONS): SVGSVGElement {
  const made = svgElement('svg', { viewBox: '0 0 40 40', width: 40, height: 40, class: 'line-icon' }) as SVGSVGElement;
  made.setAttribute('aria-hidden', 'true');
  made.dataset['icon'] = name;
  made.append(svgElement('path', { d: LINE_ICONS[name] }));
  return made;
}
