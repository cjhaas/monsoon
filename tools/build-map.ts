// Builds data/map/ from Natural Earth land (public domain). Run: npm run build:map
// Downloads are kept in tools/.cache/ and reused, so it works offline once that is filled.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchorageDistancesKm, drawGrid } from './lib/grid-picture.ts';
import { buildMapFiles, type GridFile, type Override, type PortPosition } from './lib/map-core.ts';

// Tag v5.1.2 (commit f1890d9f152c896d250a77557a5751a93d494776).
const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';
export const SOURCES = {
  land10m: { file: 'ne_10m_land.geojson', url: `${BASE}/ne_10m_land.geojson`, sha256: '1ac90796408bc6ad6911d69448485d3c4dbf2190370080368a09976e1c9f7416' },
  land50m: { file: 'ne_50m_land.geojson', url: `${BASE}/ne_50m_land.geojson`, sha256: 'e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b' },
};

const root = fileURLToPath(new URL('..', import.meta.url));
export const cacheDir = join(root, 'tools', '.cache');
const mapDir = join(root, 'data', 'map');

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export const isCached = () =>
  Object.values(SOURCES).every(({ file }) => existsSync(join(cacheDir, file)));

function verified(bytes: Buffer, source: { url: string; sha256: string }): string {
  const actual = sha256(bytes);
  if (actual !== source.sha256) {
    throw new Error(`Wrong SHA-256 for ${source.url}: expected ${source.sha256}, got ${actual}`);
  }
  return bytes.toString('utf8');
}

async function download(source: (typeof SOURCES)['land10m']): Promise<void> {
  const path = join(cacheDir, source.file);
  if (existsSync(path)) return;
  console.log(`Downloading ${source.url}`);
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(`${source.url}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  verified(bytes, source);
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(path, bytes);
}

/** Builds from the cache into `outDir`. Never touches the network. */
export function buildFromCache(outDir: string) {
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;
  const overrides = read(join(mapDir, 'overrides.json')) as Override[];
  const ports = read(join(root, 'data', 'ports.json')) as PortPosition[];
  const cached = (source: (typeof SOURCES)['land10m']) =>
    verified(readFileSync(join(cacheDir, source.file)), source);
  const files = buildMapFiles({
    land10m: cached(SOURCES.land10m),
    land50m: cached(SOURCES.land50m),
    overrides,
    ports,
  });
  mkdirSync(outDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(outDir, name), text);
  return { files, overrides, ports };
}

async function main(): Promise<void> {
  for (const source of Object.values(SOURCES)) await download(source);
  const { files, overrides, ports } = buildFromCache(mapDir);
  const grid = JSON.parse(files['grid.json']) as GridFile;

  const reports = join(root, 'reports');
  mkdirSync(reports, { recursive: true });
  writeFileSync(join(reports, 'grid.png'), drawGrid(grid, overrides, ports).toPng());

  for (const [name, text] of Object.entries(files)) {
    console.log(`data/map/${name}: ${Buffer.byteLength(text)} bytes`);
  }
  console.table(anchorageDistancesKm(grid, ports));
  console.log('Wrote reports/grid.png');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
