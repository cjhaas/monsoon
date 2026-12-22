// Draws the wind regions and the twelve months of wind. Run: npm run report:wind

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWorld } from '../src/shell/read-data.ts';
import {
  isClosed, isSea, MONTH_NAMES, tileCentre, toDayNumber, windAt, type World,
} from '../src/sim/index.ts';
import { Picture } from './lib/picture.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = readWorld(join(root, 'data'));
if (!built.ok) throw new Error(built.problems.join('\n'));
const world = built.world;
const { grid } = world;

const LAND = '#EAD9B0';
const INK = '#1E1A17';
const PLATE = '#FBF5E6';
const SEA = '#23407F';
const VERMILION = '#C8321E';
const TINTS = [
  '#3A62A0', '#2F7D5B', '#7A5200', '#A3281A', '#5A4A3A',
  '#1F6B4A', '#688CC8', '#23407F', '#AA783E', '#7A3F8F',
];
// One colour for each named strength, calm first.
const STRENGTH_COLOURS = ['#9FB4D8', '#FFFFFF', '#F2D45C', '#F2913D', '#FF5040'];

function drawMap(picture: Picture, left: number, top: number, scale: number, seaColour: (column: number, row: number) => string) {
  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      const colour = isSea(grid, column, row) ? seaColour(column, row) : LAND;
      picture.rect(left + column * scale, top + row * scale, scale, scale, colour);
    }
  }
}

const pixel = (longitude: number, latitude: number, scale: number) => ({
  x: ((longitude - grid.origin.longitude) / grid.tileSize) * scale,
  y: ((grid.origin.latitude - latitude) / grid.tileSize) * scale,
});

function label(picture: Picture, x: number, y: number, text: string, scale: number) {
  picture.rect(x - 3, y - 3, picture.textWidth(text, scale) + 6, 7 * scale + 6, PLATE);
  picture.text(x, y, text, INK, scale);
}

function drawRegions(): Picture {
  const scale = 5;
  const picture = new Picture(grid.columns * scale, grid.rows * scale);
  const sums = world.wind.regions.map(() => ({ x: 0, y: 0, count: 0 }));
  drawMap(picture, 0, 0, scale, (column, row) => {
    const centre = tileCentre(grid, column, row);
    const region = windAt(world, 0, centre, 0).region;
    const index = world.wind.regions.findIndex((entry) => entry.id === region);
    const sum = sums[index];
    if (sum) {
      sum.x += column * scale;
      sum.y += row * scale;
      sum.count += 1;
    }
    return TINTS[index % TINTS.length] as string;
  });
  world.wind.regions.forEach((region, i) => {
    const { x, y, count } = sums[i] ?? { x: 0, y: 0, count: 0 };
    if (count === 0) return;
    const width = picture.textWidth(region.name, 2);
    const left = Math.max(4, Math.min(picture.width - width - 4, x / count - width / 2));
    label(picture, left, y / count - 7, region.name, 2);
  });
  return picture;
}

/** Twelve months of a year in which both turns come on their usual days. */
function drawYear(): Picture {
  const usual: World = { ...world, wind: { ...world.wind, maxShiftDays: 0 } };
  const scale = 3;
  const gap = 8;
  const width = grid.columns * scale;
  const height = grid.rows * scale;
  const columns = 3;
  const picture = new Picture(columns * width + (columns + 1) * gap, 4 * height + 5 * gap + 40);
  picture.rect(0, 0, picture.width, picture.height, PLATE);
  const spacing = 11; // tiles between arrows

  MONTH_NAMES.forEach((month, i) => {
    const left = gap + (i % columns) * (width + gap);
    const top = gap + Math.floor(i / columns) * (height + gap);
    const day = toDayNumber({ year: 1481, month: i + 1, day: 15 }, world.config.startDate);
    drawMap(picture, left, top, scale, () => SEA);
    for (let row = spacing >> 1; row < grid.rows; row += spacing) {
      for (let column = spacing >> 1; column < grid.columns; column += spacing) {
        if (!isSea(grid, column, row)) continue;
        const wind = windAt(usual, 0, tileCentre(grid, column, row), day);
        const x = left + (column + 0.5) * scale;
        const y = top + (row + 0.5) * scale;
        const level = world.wind.levels.findIndex((entry) => entry.name === wind.name);
        const colour = STRENGTH_COLOURS[level] as string;
        if (level === 0) {
          picture.rect(x - 2, y - 2, 4, 4, colour);
          continue;
        }
        const half = 5 + wind.strength * 3;
        const angle = (wind.toward * Math.PI) / 180;
        const dx = Math.sin(angle) * half;
        const dy = -Math.cos(angle) * half;
        picture.arrow(x - dx, y - dy, x + dx, y + dy, colour, 2, 7);
      }
    }
    for (const zone of world.wind.closedZones) {
      if (!isClosed(usual, 0, zone.id, day)) continue;
      zone.polygon.forEach((corner, n) => {
        const next = zone.polygon[(n + 1) % zone.polygon.length] ?? corner;
        const a = pixel(corner[0], corner[1], scale);
        const b = pixel(next[0], next[1], scale);
        picture.line(left + a.x, top + a.y, left + b.x, top + b.y, VERMILION, 3);
      });
    }
    label(picture, left + 8, top + 8, month, 3);
  });

  const keyTop = picture.height - 32;
  let x = gap;
  world.wind.levels.forEach((level, i) => {
    picture.rect(x, keyTop, 40, 20, SEA);
    if (i === 0) picture.rect(x + 18, keyTop + 8, 4, 4, STRENGTH_COLOURS[i] as string);
    else picture.arrow(x + 4, keyTop + 10, x + 36, keyTop + 10, STRENGTH_COLOURS[i] as string, 2, 7);
    picture.text(x + 48, keyTop + 3, level.name, INK, 2);
    x += 70 + picture.textWidth(level.name, 2);
  });
  picture.rect(x, keyTop + 8, 40, 3, VERMILION);
  picture.text(x + 48, keyTop + 3, 'Closed coast', INK, 2);
  return picture;
}

mkdirSync(join(root, 'reports'), { recursive: true });
writeFileSync(join(root, 'reports', 'wind-regions.png'), drawRegions().toPng());
writeFileSync(join(root, 'reports', 'wind-year.png'), drawYear().toPng());
console.log('Wrote reports/wind-regions.png and reports/wind-year.png');
