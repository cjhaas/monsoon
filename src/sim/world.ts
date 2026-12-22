// Turns the parsed data files into the World, or lists everything wrong with them.

import type { z } from 'zod';
import { chartSchema, type ChartData } from './chart-schema.ts';
import { economySchema, type EconomyData } from './economy-schema.ts';
import { harbourSchema, type HarbourData } from './harbour-schema.ts';
import { upkeepSchema, type UpkeepData } from './upkeep-schema.ts';
import { sailingSchema, type SailingData } from './sailing-schema.ts';
import { windSchema, type WindData } from './wind-schema.ts';
import { coverageProblems } from './wind.ts';
import { configSchema, type Config } from './config.ts';
import { gridSchema, isSea, type Grid } from './grid.ts';
import { goodSchema, portSchema, shipSchema, type Good, type Port, type Ship } from './schemas.ts';

/** The fixed data the rules read. It is passed in and never changes; it is not saved. */
export interface World {
  config: Config;
  ports: Port[];
  goods: Good[];
  ships: Ship[];
  grid: Grid;
  wind: WindData;
  sailing: SailingData;
  upkeep: UpkeepData;
  economy: EconomyData;
  harbour: HarbourData;
  chart: ChartData;
}

export const DATA_FILES = ['config.json', 'ports.json', 'goods.json', 'ships.json', 'map/grid.json', 'wind.json', 'sailing.json', 'upkeep.json', 'economy.json', 'harbour.json', 'chart.json'] as const;
export type DataFile = (typeof DATA_FILES)[number];
export type RawFiles = Partial<Record<DataFile, unknown>>;

export type BuildResult = { ok: true; world: World } | { ok: false; problems: string[] };

/** Where a value sits in the data files. */
export interface DataPlace {
  file: string;
  /** Position in the file's list, counting from 1. Absent for a file that is one object. */
  row?: number;
  rowId?: string;
  field?: string;
}

export interface Reference extends DataPlace {
  id: string;
}

export function describeProblem({ file, row, rowId, field }: DataPlace, message: string): string {
  let text = file;
  if (row !== undefined) text += `, row ${row}`;
  if (rowId !== undefined) text += ` (id "${rowId}")`;
  if (field !== undefined) text += `, field ${field}`;
  return `${text}: ${message}`;
}

/** Reports every reference to an id that is not in `defined`. `kind` is "port", "good", ... */
export function checkReferences(
  references: readonly Reference[],
  defined: ReadonlySet<string>,
  kind: string,
): string[] {
  return references
    .filter((reference) => !defined.has(reference.id))
    .map((reference) => describeProblem(reference, `unknown ${kind} id "${reference.id}"`));
}

function fieldName(path: readonly PropertyKey[]): string | undefined {
  let text = '';
  for (const part of path) {
    if (typeof part === 'number') text += `[${part}]`;
    else text += text === '' ? String(part) : `.${String(part)}`;
  }
  return text === '' ? undefined : text;
}

/** `listField` names a list inside a one-object file, whose problems are then given by row. */
function check<T>(
  schema: z.ZodType<T>,
  value: unknown,
  place: DataPlace,
  problems: string[],
  listField?: string,
): T | undefined {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    // An unknown field is reported against the object that holds it, so name the field itself.
    const paths =
      issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [...issue.path, key]) : [issue.path];
    for (const path of paths) {
      const [list, index] = path;
      const inList = list === listField && typeof index === 'number';
      const where = inList ? { ...place, row: index + 1 } : place;
      const field = fieldName(inList ? path.slice(2) : path);
      const message = issue.code === 'unrecognized_keys' ? 'unknown field' : issue.message;
      problems.push(describeProblem(field === undefined ? where : { ...where, field }, message));
    }
  }
  return undefined;
}

// A row as read, before it is known to be valid: cross-references are checked on these,
// so that one bad field does not hide or invent other problems.
interface RawRow {
  place: DataPlace;
  values: Record<string, unknown>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkList<T>(file: DataFile, raw: unknown, schema: z.ZodType<T>, problems: string[]) {
  const items: T[] = [];
  const rows: RawRow[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push(describeProblem({ file }, raw === undefined ? 'file is missing' : 'must be a list with at least one row'));
    return { items, rows, ids };
  }
  raw.forEach((value, index) => {
    const values = isObject(value) ? value : {};
    const place: DataPlace = { file, row: index + 1 };
    if (typeof values.id === 'string') place.rowId = values.id;
    rows.push({ place, values });
    const item = check(schema, value, place, problems);
    if (item !== undefined) items.push(item);
    if (place.rowId !== undefined) {
      if (ids.has(place.rowId)) {
        problems.push(describeProblem({ ...place, field: 'id' }, `duplicate id "${place.rowId}"`));
      }
      ids.add(place.rowId);
    }
  });
  return { items, rows, ids };
}

/** Every port and good must have exactly one market row. */
function checkMarkets(raw: unknown, portIds: ReadonlySet<string>, goodIds: ReadonlySet<string>, problems: string[]): void {
  const file = 'economy.json';
  if (!isObject(raw) || !Array.isArray(raw.markets)) return;
  const ports: Reference[] = [];
  const goods: Reference[] = [];
  const seen = new Set<string>();
  raw.markets.forEach((value, index) => {
    if (!isObject(value)) return;
    const row = index + 1;
    const { port, good } = value;
    if (typeof port === 'string') ports.push({ file, row, field: 'port', id: port });
    if (typeof good === 'string') goods.push({ file, row, field: 'good', id: good });
    if (typeof port !== 'string' || typeof good !== 'string') return;
    const pair = `${port}/${good}`;
    if (seen.has(pair)) {
      problems.push(describeProblem({ file, row, field: 'good' }, `a second row for port "${port}" and good "${good}"`));
    }
    seen.add(pair);
  });
  problems.push(...checkReferences(ports, portIds, 'port'), ...checkReferences(goods, goodIds, 'good'));
  for (const port of portIds) {
    for (const good of goodIds) {
      if (!seen.has(`${port}/${good}`)) {
        problems.push(describeProblem({ file, field: 'markets' }, `no row for port "${port}" and good "${good}"`));
      }
    }
  }
}

function checkStarter(config: Config, ships: Ship[], ids: ReadonlySet<string>, problems: string[]): void {
  const file = 'config.json';
  // With no ship ids at all, the problem is ships.json itself, already reported.
  if (ids.size === 0) return;
  problems.push(...checkReferences([{ file, field: 'starterShip', id: config.starterShip }], ids, 'ship'));
  const ship = ships.find((entry) => entry.id === config.starterShip);
  if (ship && config.startingCrew > ship.crewMaximum) {
    problems.push(describeProblem({ file, field: 'startingCrew' }, `is more than the ${ship.crewMaximum} the starter ship holds`));
  }
}

function checkAnchorages(grid: Grid, portIds: ReadonlySet<string>, problems: string[]): void {
  const file = 'map/grid.json';
  for (const portId of portIds) {
    if (!Object.hasOwn(grid.anchorages, portId)) {
      problems.push(describeProblem({ file, field: 'anchorages' }, `no anchorage for port "${portId}"`));
    }
  }
  for (const [portId, { column, row }] of Object.entries(grid.anchorages)) {
    if (!isSea(grid, column, row)) {
      problems.push(describeProblem({ file, field: `anchorages.${portId}` }, 'is not a sea tile'));
    }
  }
}

export function buildWorld(files: RawFiles): BuildResult {
  const problems: string[] = [];

  const rawConfig = files['config.json'];
  let config: Config | undefined;
  if (rawConfig === undefined) problems.push(describeProblem({ file: 'config.json' }, 'file is missing'));
  else config = check(configSchema, rawConfig, { file: 'config.json' }, problems);

  const ports = checkList('ports.json', files['ports.json'], portSchema, problems);
  const goods = checkList('goods.json', files['goods.json'], goodSchema, problems);
  const ships = checkList('ships.json', files['ships.json'], shipSchema, problems);

  const rawGrid = files['map/grid.json'];
  let grid: Grid | undefined;
  if (rawGrid === undefined) problems.push(describeProblem({ file: 'map/grid.json' }, 'file is missing'));
  else grid = check(gridSchema, rawGrid, { file: 'map/grid.json' }, problems);

  const rawWind = files['wind.json'];
  let wind: WindData | undefined;
  if (rawWind === undefined) problems.push(describeProblem({ file: 'wind.json' }, 'file is missing'));
  else wind = check(windSchema, rawWind, { file: 'wind.json' }, problems);
  if (wind && grid) {
    for (const problem of coverageProblems(wind, grid)) {
      problems.push(describeProblem({ file: 'wind.json', field: 'regions' }, problem));
    }
  }

  const rawSailing = files['sailing.json'];
  let sailing: SailingData | undefined;
  if (rawSailing === undefined) problems.push(describeProblem({ file: 'sailing.json' }, 'file is missing'));
  else sailing = check(sailingSchema, rawSailing, { file: 'sailing.json' }, problems);
  if (sailing && wind && !wind.levels.some((level) => level.name === sailing.galeStrengthName)) {
    const place = { file: 'sailing.json', field: 'galeStrengthName' };
    problems.push(describeProblem(place, `wind.json has no strength named "${sailing.galeStrengthName}"`));
  }
  const rawUpkeep = files['upkeep.json'];
  let upkeep: UpkeepData | undefined;
  if (rawUpkeep === undefined) problems.push(describeProblem({ file: 'upkeep.json' }, 'file is missing'));
  else upkeep = check(upkeepSchema, rawUpkeep, { file: 'upkeep.json' }, problems);
  if (config && upkeep && config.startingCrew < upkeep.minimumCrew) {
    const place = { file: 'config.json', field: 'startingCrew' };
    problems.push(describeProblem(place, `is less than the minimum crew of ${upkeep.minimumCrew}`));
  }
  const rawEconomy = files['economy.json'];
  let economy: EconomyData | undefined;
  if (rawEconomy === undefined) problems.push(describeProblem({ file: 'economy.json' }, 'file is missing'));
  else economy = check(economySchema, rawEconomy, { file: 'economy.json' }, problems, 'markets');
  // Only against complete id lists: a broken ports.json or goods.json is its own problem.
  const complete = (list: { ids: Set<string>; rows: unknown[] }) => list.ids.size > 0 && list.ids.size === list.rows.length;
  if (complete(ports) && complete(goods)) checkMarkets(rawEconomy, ports.ids, goods.ids, problems);
  const rawHarbour = files['harbour.json'];
  let harbour: HarbourData | undefined;
  if (rawHarbour === undefined) problems.push(describeProblem({ file: 'harbour.json' }, 'file is missing'));
  else harbour = check(harbourSchema, rawHarbour, { file: 'harbour.json' }, problems);
  const rawChart = files['chart.json'];
  let chart: ChartData | undefined;
  if (rawChart === undefined) problems.push(describeProblem({ file: 'chart.json' }, 'file is missing'));
  else chart = check(chartSchema, rawChart, { file: 'chart.json' }, problems);
  if (config) checkStarter(config, ships.items, ships.ids, problems);

  // With no port ids at all, the problem is ports.json itself, already reported.
  if (ports.ids.size > 0) {
    const portReferences: Reference[] = [];
    if (isObject(rawConfig) && typeof rawConfig.defaultStartPort === 'string') {
      portReferences.push({ file: 'config.json', field: 'defaultStartPort', id: rawConfig.defaultStartPort });
    }
    for (const { place, values } of ships.rows) {
      if (!Array.isArray(values.soldAt)) continue;
      values.soldAt.forEach((portId, index) => {
        if (typeof portId === 'string') {
          portReferences.push({ ...place, field: `soldAt[${index}]`, id: portId });
        }
      });
    }
    if (grid) {
      for (const portId of Object.keys(grid.anchorages)) {
        portReferences.push({ file: 'map/grid.json', field: `anchorages.${portId}`, id: portId });
      }
    }
    problems.push(...checkReferences(portReferences, ports.ids, 'port'));
  }

  if (grid) checkAnchorages(grid, ports.ids, problems);

  if (problems.length > 0 || config === undefined || grid === undefined || wind === undefined || sailing === undefined || upkeep === undefined || economy === undefined || harbour === undefined || chart === undefined) return { ok: false, problems };
  return { ok: true, world: { config, ports: ports.items, goods: goods.items, ships: ships.items, grid, wind, sailing, upkeep, economy, harbour, chart } };
}
