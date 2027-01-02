// Reads the ship drawings in docs/ships and writes src/chart/ship-art.ts, so that nothing is
// retyped by hand and no SVG is read while the game runs. One file for each ship type in
// data/ships.json. Run with: npm run build:ships

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

export const OUTPUT = 'src/chart/ship-art.ts';
const GROUPS = ['wake', 'hull', 'sails-full', 'sails-slack', 'sails-furled'] as const;

const attribute = (element: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(element)?.[1];

/** The one figure the file's comment gives under this heading. */
function reach(svg: string, heading: string): number {
  const found = new RegExp(`${heading}[^:\\n]*:\\s*([\\d.]+)`).exec(svg);
  if (!found) throw new Error(`No reach for "${heading}"`);
  return Number(found[1]);
}

function shapesOf(svg: string, id: string) {
  const group = new RegExp(`<g id="${id}"[^>]*>([\\s\\S]*?)</g>`).exec(svg);
  if (!group) throw new Error(`No group "${id}"`);
  const elements = group[1]!.match(/<[a-z][^>]*>/g) ?? [];
  return elements.map((element) => {
    const fill = attribute(element, 'fill');
    const stroke = attribute(element, 'stroke');
    let d = attribute(element, 'd');
    if (element.startsWith('<circle')) {
      const [x, y, r] = ['cx', 'cy', 'r'].map((name) => Number(attribute(element, name)));
      d = `M${x! - r!} ${y} a${r} ${r} 0 1 0 ${2 * r!} 0 a${r} ${r} 0 1 0 ${-2 * r!} 0Z`;
    } else if (!element.startsWith('<path')) {
      throw new Error(`Only paths and circles are read, not ${element}`);
    }
    return {
      d: d!,
      fill: fill === undefined || fill === 'none' ? null : fill,
      stroke: stroke === undefined ? null : stroke,
      width: stroke === undefined ? 0 : Number(attribute(element, 'stroke-width')),
    };
  });
}

/** How far ahead of the pivot the hull reaches: the least y of its outline, which is the first shape. */
function bowOf(d: string): number {
  if (/[^MCLZ\d\s.-]/.test(d)) throw new Error(`The hull's outline is read only in M, C, L and Z: ${d}`);
  const figures = d.match(/-?[\d.]+/g)!.map(Number);
  return -Math.min(...figures.filter((_, i) => i % 2 === 1));
}

/** The farthest from the pivot that any point or control point of these shapes lies. */
function extentOf(shapes: readonly { d: string }[]): number {
  return Math.ceil(Math.max(0, ...shapes.flatMap(({ d }) => {
    if (/[^MCLZ\d\s.-]/.test(d)) throw new Error(`The wake is read only in M, C, L and Z: ${d}`);
    const figures = d.match(/-?[\d.]+/g)!.map(Number);
    return Array.from({ length: figures.length / 2 }, (_, i) => Math.hypot(figures[2 * i]!, figures[2 * i + 1]!));
  })));
}

export function shipArtModule(): string {
  const ids = (JSON.parse(read('data/ships.json')) as { id: string }[]).map((ship) => ship.id);
  const art = ids.map((id) => {
    const svg = read(`docs/ships/${id}.svg`);
    const groups = Object.fromEntries(GROUPS.map((group) => [group, shapesOf(svg, group)]));
    const ownReach = Math.max(reach(svg, 'hull with sails-furled'), reach(svg, 'hull with sails-full'));
    return [id, {
      reach: ownReach,
      span: Math.max(ownReach, extentOf(groups['wake']!)),
      bow: bowOf(groups['hull']![0]!.d),
      wake: groups['wake'],
      hull: groups['hull'],
      sails: { full: groups['sails-full'], slack: groups['sails-slack'], furled: groups['sails-furled'] },
    }] as const;
  });
  return [
    '// Written by tools/build-ships.ts from the drawings in docs/ships. Do not edit: run',
    '// `npm run build:ships`.',
    '',
    'export interface ShipShape { d: string; fill: string | null; stroke: string | null; width: number }',
    '',
    'export interface ShipArt {',
    '  /** From the pivot to the farthest of the hull and any sails, the wake left out. */',
    '  reach: number;',
    '  /** The reach with the wake counted: nothing else is drawn this near the pivot. */',
    '  span: number;',
    '  /** From the pivot to the point of the bow. */',
    '  bow: number;',
    '  wake: readonly ShipShape[];',
    '  hull: readonly ShipShape[];',
    '  /** Drawn to starboard, the bow up. */',
    '  sails: Readonly<Record<\'full\' | \'slack\' | \'furled\', readonly ShipShape[]>>;',
    '}',
    '',
    `export const SHIP_ART: Readonly<Record<string, ShipArt>> = ${JSON.stringify(Object.fromEntries(art), null, 2)};`,
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(new URL(OUTPUT, root), shipArtModule());
