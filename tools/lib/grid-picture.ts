import { distanceKm, tileCentre, type GridFile, type Override, type PortPosition } from './map-core.ts';
import { Picture } from './picture.ts';

const PIXELS = 5; // per tile
const COLOURS = {
  sea: '#23407F',
  land: '#EAD9B0',
  forced: '#C9982E',
  port: '#C8321E',
  anchorage: '#FFFFFF',
  ink: '#1E1A17',
  plate: '#FBF5E6',
};

export function drawGrid(
  grid: GridFile,
  overrides: readonly Override[],
  ports: readonly PortPosition[],
  /** A second line under a port's name, by port id. */
  captions: Record<string, string> = {},
) {
  const picture = new Picture(grid.columns * PIXELS, grid.rows * PIXELS);
  grid.tiles.forEach((line, row) => {
    [...line].forEach((tile, column) => {
      const colour = tile === '1' ? COLOURS.land : COLOURS.sea;
      picture.rect(column * PIXELS, row * PIXELS, PIXELS, PIXELS, colour);
    });
  });
  for (const { column, row } of overrides) {
    picture.rect(column * PIXELS, row * PIXELS, PIXELS, PIXELS, COLOURS.forced);
  }
  for (const port of ports) {
    const x = ((port.longitude - grid.origin.longitude) / grid.tileSize) * PIXELS;
    const y = ((grid.origin.latitude - port.latitude) / grid.tileSize) * PIXELS;
    const anchorage = grid.anchorages[port.id];
    if (anchorage) {
      const ax = anchorage.column * PIXELS;
      const ay = anchorage.row * PIXELS;
      picture.rect(ax - 1, ay - 1, PIXELS + 2, PIXELS + 2, COLOURS.ink);
      picture.rect(ax + 1, ay + 1, PIXELS - 2, PIXELS - 2, COLOURS.anchorage);
    }
    picture.rect(x - 2, y - 2, 5, 5, COLOURS.port);
    const width = picture.textWidth(port.name, 2);
    const left = x + 10 + width < picture.width ? x + 10 : x - 10 - width;
    picture.rect(left - 2, y - 9, width + 4, 18, COLOURS.plate);
    picture.text(left, y - 7, port.name, COLOURS.ink, 2);
    const caption = captions[port.id];
    if (caption !== undefined) {
      picture.rect(left - 2, y + 9, picture.textWidth(caption, 2) + 4, 18, COLOURS.plate);
      picture.text(left, y + 11, caption, COLOURS.ink, 2);
    }
  }
  return picture;
}

export function anchorageDistancesKm(grid: GridFile, ports: readonly PortPosition[]) {
  return ports.map((port) => {
    const tile = grid.anchorages[port.id];
    if (!tile) throw new Error(`No anchorage for ${port.id}`);
    return { port: port.id, ...tile, km: Math.round(distanceKm(port, tileCentre(tile)) * 10) / 10 };
  });
}
