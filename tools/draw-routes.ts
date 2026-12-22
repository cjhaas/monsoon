// Draws the routes from Calicut over the sea grid to reports/routes.png.
// Run: npm run report:routes

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWorld } from '../src/shell/read-data.ts';
import { portRoute } from '../src/sim/index.ts';
import { drawGrid } from './lib/grid-picture.ts';

const FROM = 'calicut';
const LINE_COLOUR = '#C9982E';
const PIXELS = 5; // per tile, as drawGrid uses

const root = fileURLToPath(new URL('..', import.meta.url));
const built = readWorld(join(root, 'data'));
if (!built.ok) throw new Error(built.problems.join('\n'));
const { world } = built;

const routes = world.ports
  .filter((port) => port.id !== FROM)
  .map((port) => {
    const result = portRoute(world, FROM, port.id);
    if (!result.ok) throw new Error(`${FROM} to ${port.id}: ${result.reason}`);
    return { port: port.id, route: result.route };
  });

const captions = Object.fromEntries(
  routes.map(({ port, route }) => [port, `${Math.round(route.lengthKm)} KM`]),
);
const picture = drawGrid(world.grid, [], world.ports, captions);
const { origin, tileSize } = world.grid;
for (const { route } of routes) {
  const pixels = route.points.map((point) => ({
    x: ((point.longitude - origin.longitude) / tileSize) * PIXELS,
    y: ((origin.latitude - point.latitude) / tileSize) * PIXELS,
  }));
  for (let i = 1; i < pixels.length; i += 1) {
    const a = pixels[i - 1];
    const b = pixels[i];
    if (a && b) picture.line(a.x, a.y, b.x, b.y, LINE_COLOUR, 2);
  }
}

mkdirSync(join(root, 'reports'), { recursive: true });
writeFileSync(join(root, 'reports', 'routes.png'), picture.toPng());
console.table(routes.map(({ port, route }) => ({ port, km: Math.round(route.lengthKm), legs: route.points.length - 1 })));
console.log('Wrote reports/routes.png');
