// Layers 7 to 9, the compass and the sea names: what is drawn over the map afresh each
// frame. It reads the world and what it is given, and changes neither.

import { isClosed, isSea, tileAt, tileCentre, windAt, type Position, type World } from '../sim/index.ts';
import { closedLine } from './closed-line.ts';
import type { Land } from './coast.ts';
import { compass } from './compass.ts';
import { CHART_COLOURS as COLOUR } from './palette.ts';
import { CLOSED_LINE, COURSE, grow, SEA_NAME, SHIP, TOWN, WIND_MARK } from './style.ts';
import { MAP_HEIGHT, MAP_WIDTH, project, type Pixel, type View } from './view.ts';

export interface Scene {
  seed: number;
  day: number;
  ship: { position: Position; heading: number; underWay: boolean };
  /** The port the ship lies in with no course, or null. */
  mooredAt: string | null;
  /** What is left of the course set, from the ship onward. */
  course: Position[] | null;
  /** A course not yet accepted. */
  proposal: Position[] | null;
}

export interface WindDrawn extends Position {
  /** The bearing of the arrow as it was drawn. */
  toward: number;
  name: string;
}

export interface Drawn {
  winds: WindDrawn[];
  closedLine: boolean;
  /** Where the closed coast's name plate was drawn, and every town's houses and name plate. */
  closedPlate: Box | null;
  towns: Box[];
  ship: Pixel;
  /** Whether a course set was drawn. */
  course: boolean;
}

const TOWN_FONT = (size: number) => `600 ${size}px 'EB Garamond'`;
const NAME_FONT = (size: number) => `italic 500 ${size}px 'EB Garamond'`;

/** The fonts the canvas writes with, to be waited for before they are first used. */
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

/** Where a town's houses and name plate are, both of which can be clicked. */
function town(context: CanvasRenderingContext2D, world: World, port: World['ports'][number], view: View) {
  const g = grow(view.ppd);
  const s = TOWN.size * g ** 0.9;
  const { x, y } = project(view, port);
  const size = textSize(g);
  const off = 2.3 * s;
  const side = port.labelSide;
  const label =
    side === 'right' ? plateBox(context, x + off, y - 0.7 * s, port.name, size, 'left')
    : side === 'left' ? plateBox(context, x - off, y - 0.7 * s, port.name, size, 'right')
    : side === 'top' ? plateBox(context, x, y - 2.6 * s - size * 0.6, port.name, size, 'middle')
    : plateBox(context, x, y + size * 0.95, port.name, size, 'middle');
  const houses: Box = { x: x - 1.9 * s, y: y - 2.1 * s, width: 3.8 * s, height: 2.4 * s };
  return { x, y, s, size, label, houses, g };
}

/** The port whose houses or plate are under a map pixel, if any. */
export function townAt(context: CanvasRenderingContext2D, world: World, view: View, at: Pixel): string | null {
  const within = (box: Box) => at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height;
  const hit = world.ports.find((port) => {
    const { label, houses } = town(context, world, port, view);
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

function trace(context: CanvasRenderingContext2D, view: View, points: readonly Position[]): void {
  points.forEach((point, i) => {
    const { x, y } = project(view, point);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
}

const onMap = ({ x, y }: Pixel, margin = 0) => x >= -margin && y >= -margin && x <= MAP_WIDTH + margin && y <= MAP_HEIGHT + margin;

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
function berth(context: CanvasRenderingContext2D, world: World, portId: string, view: View): Pixel {
  const port = world.ports.find((entry) => entry.id === portId)!;
  const { x, y, houses, label, g } = town(context, world, port, view);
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

/** `context` has been cleared and is scaled to map pixels. */
export function paintScene(context: CanvasRenderingContext2D, world: World, coast: readonly Land[], view: View, scene: Scene): Drawn {
  const g = grow(view.ppd);
  const root = Math.sqrt(g);
  const data = world.chart;
  context.lineJoin = context.lineCap = 'round';

  // 7. The closed coasts.
  const plates: { box: Box; text: string }[] = [];
  let lineDrawn = false;
  let closedPlate: Box | null = null;
  for (const zone of world.wind.closedZones) {
    if (!isClosed(world, scene.seed, zone.id, scene.day)) continue;
    const chains = closedLine(world, coast, zone.id, view.ppd);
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
    box.x = Math.min(Math.max(box.x, 30), MAP_WIDTH - 30 - box.width);
    box.y = Math.min(Math.max(box.y, 30), MAP_HEIGHT - 30 - box.height);
    closedPlate = box;
    plates.push({ box, text });
  }

  // 8. The winds, the courses and the ship.
  const winds: WindDrawn[] = [];
  const shownRanks = data.windRankFrom.filter((from) => view.ppd >= from).length;
  for (const mark of data.windMarks) {
    if (mark.rank >= Math.max(1, shownRanks)) continue;
    const at = project(view, mark);
    if (!onMap(at, 60)) continue;
    const wind = windAt(world, scene.seed, mark, scene.day);
    const level = WIND_MARK.levels[world.wind.levels.findIndex((entry) => entry.name === wind.name)];
    if (!level) continue;
    const toward = windMark(context, at, wind.toward, level, g);
    winds.push({ longitude: mark.longitude, latitude: mark.latitude, toward, name: wind.name });
  }

  const course = (points: Position[], alpha: number) => {
    context.beginPath();
    trace(context, view, points);
    context.strokeStyle = COLOUR.namePlate;
    context.globalAlpha = alpha;
    context.lineWidth = COURSE.width * root;
    context.setLineDash(COURSE.dash.map((length) => length * g ** 0.7));
    context.stroke();
    context.setLineDash([]);
    context.globalAlpha = 1;
  };
  if (scene.course) course(scene.course, 1);
  if (scene.proposal) {
    course(scene.proposal, 0.65);
    const end = project(view, scene.proposal.at(-1)!);
    context.beginPath();
    context.arc(end.x, end.y, 7 * root, 0, 2 * Math.PI);
    context.strokeStyle = COLOUR.namePlate;
    context.lineWidth = COURSE.width * root;
    context.stroke();
  }

  const at = scene.mooredAt === null ? project(view, scene.ship.position) : berth(context, world, scene.mooredAt, view);
  const s = ship(context, at, scene.ship.heading, scene.ship.underWay, g);

  // 9. The towns, then the compass and every name over them.
  const towns = world.ports.map((port) => ({ port, ...town(context, world, port, view) }));
  for (const { x, y, s: size } of towns) houses(context, x, y, size, g);
  const rose = project(view, data.compass);
  if (onMap(rose, 70)) compass(context, rose.x, rose.y);
  for (const { port, label, size } of towns) plate(context, label, port.name, size);
  if (scene.ship.underWay) {
    const size = textSize(g);
    plate(context, plateBox(context, at.x, at.y - 2.3 * s - size * 0.55, 'Your ship', size, 'middle'), 'Your ship', size);
  }
  for (const { box, text } of plates) plate(context, box, text, textSize(g));

  const nameSize = Math.round(SEA_NAME.size * root);
  context.font = NAME_FONT(nameSize);
  context.fillStyle = COLOUR.namePlate;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.letterSpacing = `${nameSize * SEA_NAME.spacing}px`;
  for (const name of data.seaNames) {
    if (view.ppd < name.fromPixelsPerDegree) continue;
    const { x, y } = project(view, name);
    name.text.split('\n').forEach((line, i) => context.fillText(line, x, y + i * nameSize * 1.15));
  }
  context.letterSpacing = '0px';

  const townBoxes = towns.flatMap(({ houses, label }) => [houses, label]);
  return { winds, closedLine: lineDrawn, closedPlate, towns: townBoxes, ship: at, course: scene.course !== null };
}
