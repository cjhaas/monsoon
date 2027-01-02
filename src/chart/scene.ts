// Layers 7 to 9, the compass and the sea names: what is drawn over the map afresh each
// frame. It reads the world and what it is given, and changes neither.

import { coastIndex, isClosed, isSea, tileAt, tileCentre, windAt, type Position, type World } from '../sim/index.ts';
import { closedLine } from './closed-line.ts';
import type { Land } from './coast.ts';
import { compass } from './compass.ts';
import { sightRadii } from './fog.ts';
import { CHART_COLOURS as COLOUR } from './palette.ts';
import { drawReef, drawSail, drawSquall, type SailLook } from './things.ts';
import { SHIP_ART } from './ship-art.ts';
import { LARGEST_REACH, shipLayers, type ShipLook } from './ship-look.ts';
import { CHART_END, CHART_HEADING, CLOSED_LINE, COURSE, FRAME, grow, HUTS, SEA_NAME, SHIP, TOWN, WIND_MARK } from './style.ts';
import { MAP_HEIGHT, MAP_WIDTH, project, unproject, type Pixel, type View } from './view.ts';

export interface Scene {
  seed: number;
  day: number;
  ship: { position: Position; heading: number; underWay: boolean };
  /** The port the ship lies in with no course, or null. */
  mooredAt: string | null;
  /** The settlements sighted, which alone are drawn. */
  settlements: readonly string[];
  /** What is left of the course set, from the ship onward. */
  course: Position[] | null;
  /** A course not yet accepted. */
  proposal: Position[] | null;
  /** The stage pixels of the map; the planning chart's if not said. */
  size?: { width: number; height: number };
  /** Whether the wind is marked at a place: only on sea in sight or seen, and clear of what lies over the map. */
  windShown(position: Position): boolean;
  /** Whether a place is in sight or has been seen: a sea's name over one that is neither is in plain ink. */
  known(position: Position): boolean;
  /** A heading held, as two places on its line: it is drawn from the first toward the second. */
  heading: [Position, Position] | null;
  /** The reefs found, washed over when out of sight. */
  reefs?: readonly (Position & { id: string; radiusKm: number; washed: boolean })[];
  /** The sails and squalls in sight. */
  things?: readonly {
    id: number; look: SailLook | 'squall'; position: Position; radiusKm?: number;
    /** Pirates alongside: drawn beside the ship, not where they would lie on top of it. */
    alongside?: boolean;
  }[];
  /** What the sailing view adds. Its towns are named by buttons over the map, not here. */
  sailing?: {
    /** The port or settlement the ship lies at with no course or heading, or null. */
    mooredAt: string | null;
    /** Which drawing of the captain's ship is shown, and the side her sails are on. */
    ship: ShipLook;
    /** Where the pointer is over water, for the line the ship would steer along. */
    pointer: Pixel | null;
    /** How strongly that line is drawn, from 0 to 1. */
    pointerStrength: number;
    /** What is lettered on the margin once the ship has stopped at the chart's edge. */
    endWords: string;
  };
}

export interface WindDrawn extends Position {
  /** The ends of the arrow as drawn, in map pixels. */
  tail: Pixel;
  tip: Pixel;
  /** The bearing of the arrow as it was drawn. */
  toward: number;
  name: string;
}

export interface Drawn {
  winds: WindDrawn[];
  closedLine: boolean;
  /** How strongly the line to the pointer was drawn, 0 with none. */
  pointerLine: number;
  /** Where the closed coast's name plate was drawn, and every town's houses and name plate. */
  closedPlate: Box | null;
  towns: Box[];
  /** The settlements drawn: the box of each one's huts and, on the planning chart, of its name. */
  settlements: { id: string; huts: Box; label: Box | null }[];
  ship: Pixel;
  /** The place the ship was drawn at, and the bearing on the chart it was drawn pointing. */
  shipAt: Position;
  pointing: number;
  /** The drawing of the ship seen from above; null on the planning chart. */
  shipLook: ShipLook | null;
  /** Whether a course set was drawn. */
  course: boolean;
  /** The sight circle's radii as drawn; null on the planning chart. */
  sight: { x: number; y: number } | null;
  /** The far end of the line of the heading held, or null with none. */
  headingEnd: Pixel | null;
  /** In the sailing view, the box of the chart's edges, within which all of the chart is drawn. */
  frame: Box | null;
  /** The words lettered on the margin and the middle of them, or null. */
  endWords: { text: string; at: Pixel } | null;
  /** The sea names written: where the middle of each lies, its box, and whether it is in plain ink. */
  names: { text: string; at: Pixel; box: Box; plain: boolean }[];
  /** Where the plate naming the ship was drawn, or null without one. */
  shipPlate: Box | null;
  /** The reefs drawn. */
  reefs: { id: string; at: Pixel; radius: { x: number; y: number }; washed: boolean }[];
  /** The sails and squalls drawn; `radius` is a squall's, null for a sail. */
  things: { id: number; look: SailLook | 'squall'; at: Pixel; radius: { x: number; y: number } | null }[];
}

const TOWN_FONT = (size: number) => `600 ${size}px 'EB Garamond'`;
const NAME_FONT = (size: number) => `italic 500 ${size}px 'EB Garamond'`;

/** The fonts the canvas writes with, to be waited for before they are first used. */
/** How far from the ship's middle pirates alongside are drawn: clear of any ship and of theirs. */
const ALONGSIDE_PIXELS = LARGEST_REACH + 30;

export const CHART_FONTS = [TOWN_FONT(TOWN.leastText), NAME_FONT(SEA_NAME.size)];

export interface Box { x: number; y: number; width: number; height: number }

function plateBox(context: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, anchor: 'left' | 'middle' | 'right'): Box {
  context.font = TOWN_FONT(size);
  const width = context.measureText(text).width + size * 0.7;
  const height = size * 1.28;
  const left = anchor === 'middle' ? x - width / 2 : anchor === 'left' ? x : x - width;
  return { x: left, y: y - height / 2, width, height };
}

function plate(context: CanvasRenderingContext2D, box: Box, text: string, size: number): void {
  context.fillStyle = COLOUR.namePlate;
  context.fillRect(box.x, box.y, box.width, box.height);
  context.strokeStyle = COLOUR.vermilion;
  context.lineWidth = Math.max(1, size / 14);
  context.strokeRect(box.x, box.y, box.width, box.height);
  context.font = TOWN_FONT(size);
  context.fillStyle = COLOUR.ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, box.x + box.width / 2, box.y + box.height / 2);
}

const textSize = (g: number) => Math.round(Math.max(TOWN.leastText, TOWN.plate * g ** 0.45));

/** Where each town's houses are drawn, beside which the sailing view puts its name. */
export function townHouses(context: CanvasRenderingContext2D, world: World, view: View): { id: string; houses: Box }[] {
  return world.ports.map((port) => ({ id: port.id, houses: townOn(context, port, view, port.labelSide).houses }));
}

/**
 * Where a town's houses and name plate are, both of which can be clicked. The plate takes another
 * side than the data's if on that one it would hide the huts of a known settlement.
 */
function town(
  context: CanvasRenderingContext2D, world: World, port: World['ports'][number], view: View, known: readonly string[],
) {
  const own = townOn(context, port, view, port.labelSide);
  const small = world.settlements.filter((entry) => known.includes(entry.id))
    .map((entry) => hamlet(context, world, entry, view).houses);
  const hides = (label: Box) => small.some((huts) => overlaps(label, huts));
  if (!hides(own.label)) return own;
  const others = world.ports.filter((each) => each.id !== port.id).flatMap((each) => {
    const { houses, label } = townOn(context, each, view, each.labelSide);
    return [houses, label];
  });
  const moved = SIDES.map((side) => townOn(context, port, view, side))
    .find(({ label }) => !hides(label) && !others.some((other) => overlaps(label, other)));
  return moved ?? own;
}

function townOn(context: CanvasRenderingContext2D, port: World['ports'][number], view: View, side: (typeof SIDES)[number]) {
  const g = grow(view.ppd);
  const s = TOWN.size * g ** 0.9;
  const { x, y } = project(view, port);
  const size = textSize(g);
  const off = 2.3 * s;
  const label =
    side === 'right' ? plateBox(context, x + off, y - 0.7 * s, port.name, size, 'left')
    : side === 'left' ? plateBox(context, x - off, y - 0.7 * s, port.name, size, 'right')
    : side === 'top' ? plateBox(context, x, y - 2.6 * s - size * 0.6, port.name, size, 'middle')
    : plateBox(context, x, y + size * 0.95, port.name, size, 'middle');
  const houses: Box = { x: x - 1.9 * s, y: y - 2.1 * s, width: 3.8 * s, height: 2.4 * s };
  return { x, y, s, size, label, houses, g };
}

/** The port whose houses or plate are under a map pixel, if any. */
export function townAt(
  context: CanvasRenderingContext2D, world: World, view: View, at: Pixel, known: readonly string[],
): string | null {
  const within = (box: Box) => at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height;
  const hit = world.ports.find((port) => {
    const { label, houses } = town(context, world, port, view, known);
    return within(label) || within(houses);
  });
  return hit?.id ?? null;
}

function houses(context: CanvasRenderingContext2D, x: number, y: number, s: number, g: number): void {
  context.lineWidth = 1.15 * Math.sqrt(g);
  context.strokeStyle = COLOUR.ink;
  const house = (hx: number, width: number, height: number) => {
    context.fillStyle = COLOUR.white;
    context.fillRect(hx, y - height, width, height);
    context.strokeRect(hx, y - height, width, height);
    context.fillStyle = COLOUR.ink;
    context.fillRect(hx + width * 0.38, y - height * 0.5, width * 0.24, height * 0.5);
  };
  house(x - 1.6 * s, 1.1 * s, s);
  house(x + 0.55 * s, 1.05 * s, 0.85 * s);
  house(x - 0.6 * s, 1.25 * s, 1.45 * s);
  context.beginPath();
  context.arc(x + 0.02 * s, y - 1.45 * s, 0.52 * s, Math.PI, 2 * Math.PI);
  context.closePath();
  context.fillStyle = COLOUR.vermilion;
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(x - 1.9 * s, y);
  context.lineTo(x + 1.9 * s, y);
  context.stroke();
}

const SIDES = ['left', 'right', 'bottom', 'top'] as const;

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Where a settlement's huts are, which are smaller than a town's houses, and its name on each side of them. */
function hamlet(context: CanvasRenderingContext2D, world: World, entry: World['settlements'][number], view: View) {
  const g = grow(view.ppd);
  const s = TOWN.size * g ** 0.9 * HUTS;
  const { x, y } = project(view, entry);
  const size = TOWN.leastText;
  const off = 2 * s + 2;
  const plateOn = (side: (typeof SIDES)[number]) =>
    side === 'right' ? plateBox(context, x + off, y - 0.6 * s, entry.name, size, 'left')
    : side === 'left' ? plateBox(context, x - off, y - 0.6 * s, entry.name, size, 'right')
    : side === 'top' ? plateBox(context, x, y - 1.6 * s - size * 0.7, entry.name, size, 'middle')
    : plateBox(context, x, y + size * 0.8, entry.name, size, 'middle');
  const houses: Box = { x: x - 1.7 * s, y: y - 1.6 * s, width: 3.4 * s, height: 1.8 * s };
  return { x, y, s, size, plateOn, houses, g };
}

/** Whether a box lies wholly inside the ruled frame of the planning chart. */
const framed = ({ x, y, width, height }: Box) =>
  x >= FRAME.inkInset && y >= FRAME.redInset && x + width <= MAP_WIDTH - FRAME.redInset && y + height <= MAP_HEIGHT - FRAME.redInset;

/**
 * The known settlements with their names placed: each on its own side if that is inside the frame
 * and clear of every town, settlement and sea name, else on another side or at a corner, else left
 * off until looked at more closely.
 */
function hamlets(context: CanvasRenderingContext2D, world: World, view: View, known: readonly string[]) {
  const found = world.settlements.filter((entry) => known.includes(entry.id))
    .map((entry) => ({ entry, ...hamlet(context, world, entry, view) }));
  if (found.length === 0) return [];
  const taken = [
    ...world.ports.flatMap((port) => {
      const { houses, label } = town(context, world, port, view, known);
      return [houses, label];
    }),
    ...seaNameBoxes(context, world, view).map((each) => each.box),
    ...found.map((each) => each.houses),
  ];
  return found.map((each) => {
    const sides = [each.entry.labelSide, ...SIDES].map(each.plateOn);
    // Each corner: as high or low as the plate above or below, and beside the huts.
    const [left, right, bottom, top] = SIDES.map(each.plateOn) as [Box, Box, Box, Box];
    const corners = [top, bottom].flatMap((row) => [left, right].map((column) => ({ ...column, y: row.y })));
    const label = [...sides, ...corners].find((box) => framed(box) && !taken.some((other) => overlaps(box, other))) ?? null;
    if (label !== null) taken.push(label);
    return { ...each, label };
  });
}

/** Where each known settlement's huts are drawn, beside which the sailing view puts its name. */
export function settlementHuts(
  context: CanvasRenderingContext2D, world: World, view: View, known: readonly string[],
): { id: string; houses: Box }[] {
  return hamlets(context, world, view, known).map(({ entry, houses }) => ({ id: entry.id, houses }));
}

/** The known settlement whose huts or plate are under a map pixel, if any. */
export function settlementAt(
  context: CanvasRenderingContext2D, world: World, view: View, at: Pixel, known: readonly string[],
): string | null {
  const within = (box: Box) => at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height;
  // Huts before names: one settlement's plate may lie over another's huts when seen from far off.
  const all = hamlets(context, world, view, known);
  return (all.find(({ houses }) => within(houses)) ?? all.find(({ label }) => label !== null && within(label)))?.entry.id ?? null;
}

/** A few thatched huts: no white walls and no dome, so that no one takes them for a city. */
function huts(context: CanvasRenderingContext2D, x: number, y: number, s: number, g: number): void {
  context.lineWidth = 1.1 * Math.sqrt(g);
  context.strokeStyle = COLOUR.ink;
  context.fillStyle = COLOUR.namePlate;
  for (const [hx, wide] of [[-1.55, 1.1], [0.45, 1.05], [-0.55, 1.2]] as const) {
    context.beginPath();
    context.moveTo(x + hx * s, y);
    context.lineTo(x + hx * s, y - 0.55 * s);
    context.lineTo(x + (hx + wide / 2) * s, y - 1.45 * s);
    context.lineTo(x + (hx + wide) * s, y - 0.55 * s);
    context.lineTo(x + (hx + wide) * s, y);
    context.closePath();
    context.fill();
    context.stroke();
  }
}

/** A settlement's name, on a plate with a thin ink edge where a city's is red. */
function smallPlate(context: CanvasRenderingContext2D, box: Box, text: string, size: number): void {
  context.fillStyle = COLOUR.namePlate;
  context.fillRect(box.x, box.y, box.width, box.height);
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = 1;
  context.strokeRect(box.x, box.y, box.width, box.height);
  context.font = TOWN_FONT(size);
  context.fillStyle = COLOUR.ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, box.x + box.width / 2, box.y + box.height / 2);
}

function trace(context: CanvasRenderingContext2D, view: View, points: readonly Position[]): void {
  points.forEach((point, i) => {
    const { x, y } = project(view, point);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
}

/**
 * A light line with ink round it, so that it shows on deep sea, on washed sea and on blank
 * paper alike. `trace` lays the path.
 */
function litLine(
  context: CanvasRenderingContext2D, width: number, dash: number[], alpha: number, trace: () => void,
  [under, over]: readonly [string | CanvasGradient, string | CanvasGradient] = [COLOUR.ink, COLOUR.namePlate],
): void {
  for (const [colour, wide] of [[under, width + 2.4], [over, width]] as const) {
    context.beginPath();
    trace();
    context.strokeStyle = colour;
    context.globalAlpha = alpha;
    context.lineWidth = wide;
    context.setLineDash(dash);
    context.stroke();
  }
  context.setLineDash([]);
  context.globalAlpha = 1;
}

/** An arrow head at `tip`, pointing the way from `from`. */
function arrowHead(context: CanvasRenderingContext2D, from: Pixel, tip: Pixel, size: number): void {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  context.beginPath();
  context.moveTo(tip.x, tip.y);
  for (const side of [-1, 1]) {
    context.lineTo(tip.x - size * Math.cos(angle + side * 0.45), tip.y - size * Math.sin(angle + side * 0.45));
  }
  context.closePath();
  context.fillStyle = COLOUR.namePlate;
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = 1.5;
  context.fill();
  context.stroke();
}

/** The ship seen from above, its bow toward `pointing`, a bearing on the chart. */
function shipFromAbove(context: CanvasRenderingContext2D, at: Pixel, pointing: number, look: ShipLook): void {
  context.save();
  context.translate(at.x, at.y);
  context.rotate((pointing * Math.PI) / 180);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.setLineDash([]);
  for (const { shapes, mirrored } of shipLayers(look)) {
    context.save();
    if (mirrored) context.scale(-1, 1);
    for (const shape of shapes) {
      const path = new Path2D(shape.d);
      if (shape.fill !== null) {
        context.fillStyle = shape.fill;
        context.fill(path);
      }
      if (shape.stroke !== null) {
        context.strokeStyle = shape.stroke;
        context.lineWidth = shape.width;
        context.stroke(path);
      }
    }
    context.restore();
  }
  context.restore();
}

/** The ends of a wind mark and how far to each side of the line between them it is drawn. */
function windEnds(at: Pixel, toward: number, level: { strokes: number; length: number }, g: number) {
  const radians = (toward * Math.PI) / 180;
  const [ux, uy] = [Math.sin(radians), -Math.cos(radians)];
  const small = g ** 0.7;
  const head = WIND_MARK.length * g ** 0.8 * level.length + 7 * small;
  return {
    tail: { x: at.x - ux * 6 * small, y: at.y - uy * 6 * small },
    tip: { x: at.x + ux * head, y: at.y + uy * head },
    half: 6 * small + Math.sqrt(g),
  };
}

/** Pixels from a place to the nearest point of a line. */
function fromSegment(at: Pixel, from: Pixel, to: Pixel): number {
  const [vx, vy] = [to.x - from.x, to.y - from.y];
  const t = Math.min(1, Math.max(0, ((at.x - from.x) * vx + (at.y - from.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(at.x - from.x - t * vx, at.y - from.y - t * vy);
}

function windMark(context: CanvasRenderingContext2D, at: Pixel, toward: number, level: { strokes: number; length: number }, g: number): number {
  const radians = (toward * Math.PI) / 180;
  const [ux, uy] = [Math.sin(radians), -Math.cos(radians)];
  const length = WIND_MARK.length * g ** 0.8 * level.length;
  const small = g ** 0.7;
  context.strokeStyle = context.fillStyle = COLOUR.namePlate;
  context.globalAlpha = 0.95;
  context.lineWidth = 1.6 * Math.sqrt(g);
  context.beginPath();
  const half = (level.strokes - 1) / 2;
  for (let k = -half; k <= half; k += 1) {
    const sx = at.x - uy * k * 5.5 * small - (k === 0 ? 0 : ux * 6 * small);
    const sy = at.y + ux * k * 5.5 * small - (k === 0 ? 0 : uy * 6 * small);
    const run = k === 0 ? length : length * 0.62;
    context.moveTo(sx, sy);
    context.bezierCurveTo(sx + ux * run * 0.4 - uy * 3, sy + uy * run * 0.4 + ux * 3, sx + ux * run * 0.7, sy + uy * run * 0.7, sx + ux * run, sy + uy * run);
  }
  context.stroke();
  const [hx, hy] = [at.x + ux * length, at.y + uy * length];
  const tip = { x: hx + ux * 7 * small, y: hy + uy * 7 * small };
  context.beginPath();
  context.moveTo(tip.x, tip.y);
  context.lineTo(hx - uy * 4 * small, hy + ux * 4 * small);
  context.lineTo(hx + uy * 4 * small, hy - ux * 4 * small);
  context.closePath();
  context.fill();
  context.globalAlpha = 1;
  return ((Math.atan2(tip.x - at.x, at.y - tip.y) * 180) / Math.PI + 360) % 360;
}

function ship(context: CanvasRenderingContext2D, at: Pixel, heading: number, underWay: boolean, g: number): number {
  const s = SHIP.size * g ** 0.9;
  context.save();
  context.translate(at.x, at.y);
  // The drawing faces east; a ship bound westward is its mirror image.
  if (heading > 180) context.scale(-1, 1);
  if (underWay) {
    context.strokeStyle = COLOUR.namePlate;
    context.globalAlpha = 0.8;
    context.lineWidth = 1.2 * Math.sqrt(g);
    context.beginPath();
    for (const k of [1, 2, 3]) {
      const [x, y] = [-1.3 * s - k * 0.9 * s, 0.35 * s + (k % 2) * 0.2 * s];
      context.moveTo(x, y);
      context.lineTo(x - 0.6 * s, y);
    }
    context.stroke();
    context.globalAlpha = 1;
  }
  const shape = (fill: string, draw: () => void) => {
    context.beginPath();
    draw();
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = COLOUR.ink;
    context.lineWidth = 1.3 * Math.sqrt(g);
    context.stroke();
  };
  shape(COLOUR.hull, () => {
    context.moveTo(-1.35 * s, -0.1 * s);
    context.bezierCurveTo(-0.9 * s, 0.75 * s, 0.9 * s, 0.75 * s, 1.5 * s, -0.25 * s);
  });
  context.beginPath();
  context.moveTo(0.05 * s, -0.1 * s);
  context.lineTo(0.05 * s, -1.75 * s);
  context.stroke();
  shape(COLOUR.white, () => {
    context.moveTo(-1.15 * s, -0.45 * s);
    context.bezierCurveTo(-0.5 * s, -1.2 * s, -0.1 * s, -1.7 * s, 0.25 * s, -1.95 * s);
    context.bezierCurveTo(0.7 * s, -1.3 * s, s, -0.8 * s, 1.1 * s, -0.4 * s);
  });
  context.beginPath();
  context.moveTo(0.25 * s, -1.95 * s);
  context.lineTo(0.8 * s, -2.05 * s);
  context.lineTo(0.3 * s, -1.75 * s);
  context.closePath();
  context.fillStyle = COLOUR.vermilion;
  context.fill();
  context.restore();
  return s;
}

/** The way to the open sea from a town, as a unit step on the map: toward the middle of the sea near it. */
function seaward(world: World, at: Position): [number, number] {
  const { grid } = world;
  const { column, row } = tileAt(grid, at.longitude, at.latitude);
  const reach = Math.round(1.5 / grid.tileSize);
  let [east, south] = [0, 0];
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      if (dx * dx + dy * dy > reach * reach || !isSea(grid, column + dx, row + dy)) continue;
      const centre = tileCentre(grid, column + dx, row + dy);
      east += centre.longitude - at.longitude;
      south += at.latitude - centre.latitude;
    }
  }
  const length = Math.hypot(east, south);
  return length === 0 ? [-Math.SQRT1_2, Math.SQRT1_2] : [east / length, south / length];
}

/**
 * Where a ship in port is drawn: out from the town toward the sea until it is clear
 * of the houses and the name plate.
 */
function berth(
  context: CanvasRenderingContext2D, world: World, portId: string, view: View, known: readonly string[],
): Pixel {
  const port = world.ports.find((entry) => entry.id === portId)!;
  const { x, y, houses, label, g } = town(context, world, port, view, known);
  const [ux, uy] = seaward(world, port);
  const s = SHIP.size * g ** 0.9;
  // The ship's own box, from its stern to its bow and from pennant to keel.
  const overlaps = (at: Pixel, box: Box) =>
    at.x + 1.6 * s > box.x && at.x - 1.6 * s < box.x + box.width && at.y + 0.7 * s > box.y && at.y - 2.1 * s < box.y + box.height;
  let out = 0;
  let at: Pixel = { x, y };
  while (overlaps(at, houses) || overlaps(at, label)) {
    out += 2;
    at = { x: x + ux * out, y: y + uy * out };
  }
  return at;
}

/**
 * Where a ship lying at a settlement is drawn on the planning chart: the nearest water beside the
 * huts where it covers neither them nor any name, trying seaward first.
 */
function mooring(
  context: CanvasRenderingContext2D, world: World, coast: readonly Land[], id: string, view: View, taken: readonly Box[],
): Pixel {
  const entry = world.settlements.find((each) => each.id === id)!;
  const { x, y, g } = hamlet(context, world, entry, view);
  const [ux, uy] = seaward(world, entry);
  const out = Math.atan2(uy, ux);
  const s = SHIP.size * g ** 0.9;
  const onLand = landIndex(coast);
  const boxAt = (at: Pixel): Box => ({ x: at.x - 1.6 * s, y: at.y - 2.1 * s, width: 3.2 * s, height: 2.8 * s });
  const afloat = (at: Pixel) => [[0, 0], [-1.3, 0.3], [1.3, 0.3], [0, 0.6]].every(([dx, dy]) => {
    const { longitude, latitude } = unproject(view, { x: at.x + dx! * s, y: at.y + dy! * s });
    return !onLand(longitude, latitude);
  });
  let dry: Pixel | null = null;
  for (let distance = 8; distance <= 240; distance += 2) {
    for (let turn = 0; turn <= 36; turn += 1) {
      const angle = out + (((turn % 2 ? 1 : -1) * Math.ceil(turn / 2)) * Math.PI) / 18;
      const at = { x: x + distance * Math.cos(angle), y: y + distance * Math.sin(angle) };
      const box = boxAt(at);
      if (!framed(box) || taken.some((other) => overlaps(box, other))) continue;
      if (afloat(at)) return at;
      dry ??= at;
    }
  }
  return dry ?? project(view, entry);
}

/** Beside the ship, the first place where the plate naming it covers no huts and no other plate. */
function shipPlateBox(context: CanvasRenderingContext2D, at: Pixel, g: number, taken: readonly Box[]): Box | null {
  const size = textSize(g);
  const s = SHIP.size * g ** 0.9;
  for (const out of [1, 2, 3, 4]) {
    for (const box of [
      plateBox(context, at.x, at.y - out * 2.3 * s - size * 0.55, 'Your ship', size, 'middle'),
      plateBox(context, at.x, at.y + out * 1.4 * s + size * 0.55, 'Your ship', size, 'middle'),
      plateBox(context, at.x + out * 2 * s, at.y - s, 'Your ship', size, 'left'),
      plateBox(context, at.x - out * 2 * s, at.y - s, 'Your ship', size, 'right'),
    ]) {
      if (!taken.some((other) => overlaps(box, other))) return box;
    }
  }
  return null;
}

/** Where a ship in port lies in the sailing view, wholly on water and clear of its town's houses. */
const lain = new WeakMap<readonly Land[], Map<string, Position>>();
const indexed = new WeakMap<readonly Land[], (x: number, y: number) => boolean>();

/** Whether a place is land on this coast; small islands too, for a town may stand on one. */
function landIndex(coast: readonly Land[]): (x: number, y: number) => boolean {
  let onLand = indexed.get(coast);
  if (!onLand) indexed.set(coast, (onLand = coastIndex(coast.map((land) => ({ ...land, area: Infinity }))).onLand));
  return onLand;
}

function anchorage(
  context: CanvasRenderingContext2D, world: World, coast: readonly Land[], placeId: string, view: View, reach: number,
): Position {
  let found = lain.get(coast);
  if (!found) lain.set(coast, (found = new Map()));
  const key = `${placeId} ${view.ppd} ${reach}`;
  const before = found.get(key);
  if (before) return before;
  const onLand = landIndex(coast);
  const port = world.ports.find((entry) => entry.id === placeId);
  const spot = port ?? world.settlements.find((entry) => entry.id === placeId)!;
  const { x, y, houses } = port ? townOn(context, port, view, port.labelSide)
    : hamlet(context, world, spot as World['settlements'][number], view);
  const [ux, uy] = seaward(world, spot);
  const out = Math.atan2(uy, ux);
  const water = (at: Pixel) => {
    const { longitude, latitude } = unproject(view, at);
    return !onLand(longitude, latitude);
  };
  const clear = (at: Pixel) => {
    const near = (edge: number, low: number, long: number) => Math.min(low + long, Math.max(low, edge));
    if (Math.hypot(at.x - near(at.x, houses.x, houses.width), at.y - near(at.y, houses.y, houses.height)) < reach) return false;
    for (const r of [0, reach / 2, reach]) {
      for (let i = 0; i < 24; i += 1) {
        const angle = (i * Math.PI) / 12;
        if (!water({ x: at.x + r * Math.cos(angle), y: at.y + r * Math.sin(angle) })) return false;
      }
    }
    return true;
  };
  // The nearest such water, and of places as near, the one most nearly seaward.
  let at = project(view, spot);
  search: for (let distance = 0; distance <= 600; distance += 4) {
    for (let turn = 0; turn <= 36; turn += 1) {
      const angle = out + (((turn % 2 ? 1 : -1) * Math.ceil(turn / 2)) * Math.PI) / 18;
      const place = { x: x + distance * Math.cos(angle), y: y + distance * Math.sin(angle) };
      if (!clear(place)) continue;
      at = place;
      break search;
    }
  }
  const position = unproject(view, at);
  found.set(key, position);
  return position;
}

const seaNameSize = (view: View) => Math.round(SEA_NAME.size * Math.sqrt(grow(view.ppd)));

function seaNameStyle(context: CanvasRenderingContext2D, size: number): void {
  context.font = NAME_FONT(size);
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.letterSpacing = `${size * SEA_NAME.spacing}px`;
}

/** The sea names shown at this scale, each with the box it is written in. */
function seaNameBoxes(context: CanvasRenderingContext2D, world: World, view: View) {
  const size = seaNameSize(view);
  seaNameStyle(context, size);
  const found = world.chart.seaNames.filter((name) => view.ppd >= name.fromPixelsPerDegree).map((name) => {
    const { x, y } = project(view, name);
    const lines = name.text.split('\n');
    const width = Math.max(...lines.map((line) => context.measureText(line).width));
    const box: Box = { x, y: y - size * 0.8, width, height: size * (1.1 + (lines.length - 1) * 1.15) };
    return { name, x, y, lines, box };
  });
  context.letterSpacing = '0px';
  return found;
}

function seaNames(
  context: CanvasRenderingContext2D, world: World, view: View, known: (position: Position) => boolean,
): Drawn['names'] {
  const nameSize = seaNameSize(view);
  const all = seaNameBoxes(context, world, view);
  seaNameStyle(context, nameSize);
  context.strokeStyle = COLOUR.ink;
  context.lineWidth = 4;
  const written: Drawn['names'] = [];
  for (const { name, x, y, lines, box } of all) {
    const at = { x: x + box.width / 2, y: y - nameSize * 0.35 + ((lines.length - 1) * nameSize * 1.15) / 2 };
    // Plain ink on blank paper; over sea, light letters with ink round them.
    const plain = !known(unproject(view, at));
    context.fillStyle = plain ? COLOUR.ink : COLOUR.namePlate;
    lines.forEach((line, i) => {
      if (!plain) context.strokeText(line, x, y + i * nameSize * 1.15);
      context.fillText(line, x, y + i * nameSize * 1.15);
    });
    written.push({ text: name.text, at, box, plain });
  }
  context.letterSpacing = '0px';
  return written;
}

/** The box, in map pixels, of the ground the chart covers. */
function frameBox(world: World, view: View): Box {
  const { west, east, north, south } = world.chart.bounds;
  const corner = project(view, { longitude: west, latitude: north });
  const far = project(view, { longitude: east, latitude: south });
  return { x: corner.x, y: corner.y, width: far.x - corner.x, height: far.y - corner.y };
}

/** Which edge of the chart a ship at a position has stopped at, if any. */
function edgeReached(world: World, at: Position): 'south' | 'north' | 'east' | 'west' | null {
  const { west, east, north, south } = world.chart.bounds;
  const near = CHART_END.reached * world.grid.tileSize;
  if (at.latitude - south < near) return 'south';
  if (north - at.latitude < near) return 'north';
  if (east - at.longitude < near) return 'east';
  return at.longitude - west < near ? 'west' : null;
}

/**
 * All that lies outside the chart: a strip of paper with its rules, and the dark margin beyond.
 * It is laid over whatever of the chart's lines ran on past an edge.
 */
function beyond(context: CanvasRenderingContext2D, frame: Box, width: number, height: number): void {
  // Nothing to do while the whole map lies within the chart.
  if (frame.x <= 0 && frame.y <= 0 && frame.x + frame.width >= width && frame.y + frame.height >= height) return;
  const grown = (by: number) => [frame.x - by, frame.y - by, frame.width + 2 * by, frame.height + 2 * by] as const;
  context.save();
  context.setLineDash([]);
  context.lineJoin = 'miter';
  // The margin, round the strip of paper; then the strip, round the chart.
  for (const [inner, outer, colour] of [[CHART_END.paper, null, COLOUR.margin], [0, CHART_END.paper, COLOUR.paper]] as const) {
    context.beginPath();
    if (outer === null) context.rect(-1, -1, width + 2, height + 2);
    else context.rect(...grown(outer));
    context.rect(...grown(inner));
    context.fillStyle = colour;
    context.fill('evenodd');
  }
  for (const [rule, colour] of [[CHART_END.red, COLOUR.vermilion], [CHART_END.gold, COLOUR.gold], [CHART_END.ink, COLOUR.ink]] as const) {
    context.strokeStyle = colour;
    context.lineWidth = rule.width;
    context.strokeRect(...grown(rule.at));
  }
  context.restore();
}

/** Letters the margin beside a ship stopped at an edge, once. */
function chartEndWords(
  context: CanvasRenderingContext2D, frame: Box, edge: NonNullable<ReturnType<typeof edgeReached>>, ship: Pixel, text: string,
): { text: string; at: Pixel } {
  context.save();
  context.font = NAME_FONT(CHART_END.wordSize);
  context.letterSpacing = `${CHART_END.wordSpacing}px`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = COLOUR.paper;
  const out = CHART_END.paper + CHART_END.words;
  const half = context.measureText(text).width / 2 + CHART_END.words / 2;
  // Below the ship at a side edge, clear of the label beside her.
  const at = edge === 'south' ? { x: ship.x, y: frame.y + frame.height + out }
    : edge === 'north' ? { x: ship.x, y: frame.y - out }
      : { x: edge === 'east' ? frame.x + frame.width + CHART_END.paper + half : frame.x - CHART_END.paper - half, y: ship.y + CHART_END.words * 2 };
  context.fillText(text, at.x, at.y);
  context.restore();
  return { text, at };
}

/** `context` has been cleared and is scaled to map pixels. */
export function paintScene(context: CanvasRenderingContext2D, world: World, coast: readonly Land[], view: View, scene: Scene): Drawn {
  const g = grow(view.ppd);
  const root = Math.sqrt(g);
  const data = world.chart;
  const { width: mapWidth, height: mapHeight } = scene.size ?? { width: MAP_WIDTH, height: MAP_HEIGHT };
  const onMap = ({ x, y }: Pixel, margin = 0) => x >= -margin && y >= -margin && x <= mapWidth + margin && y <= mapHeight + margin;
  context.lineJoin = context.lineCap = 'round';

  // In the sailing view the chart is seen to end: what is drawn of it is covered past its
  // edges, which cuts the sight circle flat.
  const frame = scene.sailing ? frameBox(world, view) : null;
  /** Whether a mark would be cut by an edge of the chart. */
  const atTheEdge = ({ x, y }: Pixel) => frame !== null && (x < frame.x + CHART_END.windClear
    || y < frame.y + CHART_END.windClear || x > frame.x + frame.width - CHART_END.windClear
    || y > frame.y + frame.height - CHART_END.windClear);

  let names = scene.sailing ? seaNames(context, world, view, scene.known) : [];

  // 7. The closed coasts.
  const plates: { box: Box; text: string }[] = [];
  let lineDrawn = false;
  let closedPlate: Box | null = null;
  for (const zone of world.wind.closedZones) {
    if (!isClosed(world, scene.seed, zone.id, scene.day)) continue;
    const chains = closedLine(world, zone.id);
    context.beginPath();
    for (const chain of chains) trace(context, view, chain);
    context.strokeStyle = COLOUR.vermilion;
    context.lineWidth = CLOSED_LINE.width * root;
    context.setLineDash(CLOSED_LINE.dash.map((length) => length * g ** 0.7));
    context.stroke();
    context.setLineDash([]);
    lineDrawn = true;
    const places = data.closedPlates[zone.id];
    if (!places || !chains.some((chain) => chain.some((point) => onMap(project(view, point))))) continue;
    const [longitude, latitude] = view.ppd < data.detailedCoastFrom ? places.whole : places.close;
    const at = project(view, { longitude, latitude });
    const text = 'Coast closed by the monsoon';
    const size = textSize(g);
    const box = plateBox(context, at.x, at.y, text, size, 'middle');
    // Held on the map while any of the line is.
    box.x = Math.min(Math.max(box.x, 30), mapWidth - 30 - box.width);
    box.y = Math.min(Math.max(box.y, 30), mapHeight - 30 - box.height);
    closedPlate = box;
    plates.push({ box, text });
  }

  // 8. The winds, the courses and the ship.
  // A ship lying in port with nowhere set lies off the town, pointing out to sea. What is in
  // sight is still reckoned from where it is.
  const moored = scene.sailing?.mooredAt ?? null;
  const moorings = moored === null ? null
    : project(view, anchorage(context, world, coast, moored, view, SHIP_ART[scene.sailing!.ship.type]!.reach));
  // No wind is marked on the ship seen from above, or her wake.
  const keptClear = scene.sailing
    ? { at: moorings ?? project(view, scene.ship.position), span: SHIP_ART[scene.sailing.ship.type]!.span } : null;
  const winds: WindDrawn[] = [];
  const shownRanks = data.windRankFrom.filter((from) => view.ppd >= from).length;
  for (const mark of data.windMarks) {
    if (mark.rank >= Math.max(1, shownRanks)) continue;
    const at = project(view, mark);
    if (!onMap(at, 60) || atTheEdge(at) || !scene.windShown(mark)) continue;
    const wind = windAt(world, scene.seed, mark, scene.day);
    const level = WIND_MARK.levels[world.wind.levels.findIndex((entry) => entry.name === wind.name)];
    if (!level) continue;
    const { tail, tip, half } = windEnds(at, wind.toward, level, g);
    if (keptClear !== null && fromSegment(keptClear.at, tail, tip) < keptClear.span + half) continue;
    const toward = windMark(context, at, wind.toward, level, g);
    winds.push({ longitude: mark.longitude, latitude: mark.latitude, toward, name: wind.name, tail, tip });
  }

  // Reefs and squalls lie on the water, under every line.
  const reefs: Drawn['reefs'] = (scene.reefs ?? []).map((reef) =>
    ({ id: reef.id, washed: reef.washed, ...drawReef(context, view, reef, reef.radiusKm, reef.washed) }));
  const things: Drawn['things'] = (scene.things ?? []).flatMap((thing) => (thing.look === 'squall'
    ? [{ id: thing.id, look: thing.look, ...drawSquall(context, view, thing.position, thing.radiusKm!) }] : []));

  const course = (points: Position[], alpha: number) => {
    litLine(context, COURSE.width * root, COURSE.dash.map((length) => length * g ** 0.7), alpha, () => trace(context, view, points));
  };
  if (scene.course) course(scene.course, 1);
  if (scene.proposal) {
    course(scene.proposal, 0.65);
    const end = project(view, scene.proposal.at(-1)!);
    litLine(context, COURSE.width * root, [], 1, () => context.arc(end.x, end.y, 7 * root, 0, 2 * Math.PI));
  }

  const towns = world.ports.map((port) => ({ port, ...town(context, world, port, view, scene.settlements) }));
  const small = hamlets(context, world, view, scene.settlements);
  const townBoxes = towns.flatMap(({ houses, label }) => [houses, label]);
  const smallBoxes = small.flatMap(({ houses, label }) => (label === null ? [houses] : [houses, label]));
  const moorage = scene.sailing ? null : scene.mooredAt;
  const at = moorage === null ? project(view, scene.ship.position)
    : world.ports.some((port) => port.id === moorage) ? berth(context, world, moorage, view, scene.settlements)
      : mooring(context, world, coast, moorage, view, [...townBoxes, ...smallBoxes]);
  const lying = moorings ?? at;
  let pointing = scene.ship.heading;
  if (moored !== null) {
    const [east, south] = seaward(world, [...world.ports, ...world.settlements].find((entry) => entry.id === moored)!);
    pointing = ((Math.atan2(east, -south) * 180) / Math.PI + 360) % 360;
  }
  let sight: Drawn['sight'] = null;
  let headingEnd: Pixel | null = null;
  if (scene.sailing) {
    const radii = (sight = sightRadii(world, view, scene.ship.position));
    litLine(context, 2.5, [1, 11], 1, () => context.ellipse(at.x, at.y, radii.x, radii.y, 0, 0, 2 * Math.PI));
    const { pointer } = scene.sailing;
    if (pointer) {
      litLine(context, 1.6, [4, 8], scene.sailing.pointerStrength, () => {
        context.moveTo(at.x, at.y);
        context.lineTo(pointer.x, pointer.y);
      });
    }
  }

  // The heading held. In the sailing view it grows fainter from the ship and has no head; on
  // the planning chart it is a set length with one.
  if (scene.heading) {
    const [from, to] = [project(view, scene.heading[0]), project(view, scene.heading[1])];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length > 0) {
      const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
      const along = (distance: number) => ({ x: at.x + ux * distance, y: at.y + uy * distance });
      // From just ahead of the bow of the ship drawn.
      const near = scene.sailing ? SHIP_ART[scene.sailing.ship.type]!.bow + 4 : 40;
      const dashes = (stop: number) => () => {
        context.moveTo(at.x + ux * near, at.y + uy * near);
        context.lineTo(at.x + ux * stop, at.y + uy * stop);
      };
      if (sight) {
        const { headingLineShare, headingLineFadeFrom } = data.sailingView;
        const full = headingLineShare / Math.hypot(ux / sight.x, uy / sight.y);
        headingEnd = along(full);
        if (full > near) {
          const [start, end] = [along(near), along(full)];
          const faded = (colour: string) => {
            const made = context.createLinearGradient(start.x, start.y, end.x, end.y);
            made.addColorStop(0, colour);
            made.addColorStop(headingLineFadeFrom, colour);
            made.addColorStop(1, `${colour}00`);
            return made;
          };
          litLine(context, 3, [14, 10], 1, dashes(full), [faded(COLOUR.ink), faded(COLOUR.namePlate)]);
        }
      } else {
        const end = (headingEnd = along(CHART_HEADING));
        litLine(context, 3, [14, 10], 1, dashes(CHART_HEADING));
        arrowHead(context, at, { x: end.x + ux * 20, y: end.y + uy * 20 }, 24);
      }
    }
  }

  let endWords: Drawn['endWords'] = null;
  if (frame) {
    beyond(context, frame, mapWidth, mapHeight);
    const edge = scene.course === null && scene.heading === null && scene.sailing!.mooredAt === null
      ? edgeReached(world, scene.ship.position) : null;
    if (edge !== null) endWords = chartEndWords(context, frame, edge, at, scene.sailing!.endWords);
  }

  // 9. The towns, then the compass and every name over them.
  const sideShip = () => ship(context, at, scene.ship.heading, scene.ship.underWay, g);
  // The planning chart's side view of the ship; the sailing view's, from above, is drawn last.
  if (!scene.sailing) sideShip();
  // Under the towns: where one lies close by a city, the city is on top.
  for (const { x, y, s: size } of small) huts(context, x, y, size, g);
  for (const { x, y, s: size } of towns) houses(context, x, y, size, g);
  const rose = project(view, data.compass);
  if (onMap(rose, 70)) compass(context, rose.x, rose.y);
  if (!scene.sailing) {
    for (const { entry, label, size } of small) if (label !== null) smallPlate(context, label, entry.name, size);
    for (const { port, label, size } of towns) plate(context, label, port.name, size);
  }
  const shipPlate = scene.ship.underWay && !scene.sailing ? shipPlateBox(context, at, g, [...smallBoxes, ...townBoxes]) : null;
  if (shipPlate !== null) plate(context, shipPlate, 'Your ship', textSize(g));
  for (const { box, text } of plates) plate(context, box, text, textSize(g));

  // The sailing view writes the sea's names first, under its lines.
  if (!scene.sailing) names = seaNames(context, world, view, scene.known);
  // Other vessels over the towns and names, and under the ship.
  for (const thing of scene.things ?? []) {
    if (thing.look === 'squall') continue;
    const where = thing.alongside ? { x: lying.x - ALONGSIDE_PIXELS, y: lying.y } : project(view, thing.position);
    drawSail(context, where, thing.look);
    things.push({ id: thing.id, look: thing.look, at: where, radius: null });
  }
  if (scene.sailing) shipFromAbove(context, lying, pointing, scene.sailing.ship);

  return {
    winds, closedLine: lineDrawn, closedPlate,
    pointerLine: scene.sailing?.pointer ? scene.sailing.pointerStrength : 0, towns: townBoxes, ship: lying, shipPlate,
    settlements: small.map(({ entry, houses, label }) => ({ id: entry.id, huts: houses, label: scene.sailing ? null : label })), shipAt: scene.ship.position, pointing, shipLook: scene.sailing?.ship ?? null,
    course: scene.course !== null, sight, headingEnd, names, frame, endWords, reefs, things,
  };
}
