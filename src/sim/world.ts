// Turns the parsed data files into the World, or lists everything wrong with them.

import type { z } from 'zod';
import { careerSchema, type CareerData } from './career-schema.ts';
import { chartSchema, type ChartData } from './chart-schema.ts';
import { economySchema, type EconomyData } from './economy-schema.ts';
import { harbourSchema, type HarbourData } from './harbour-schema.ts';
import { favourRowProblems } from './favours.ts';
import { patronsSchema, type PatronsData } from './patrons-schema.ts';
import { upkeepSchema, type UpkeepData } from './upkeep-schema.ts';
import { sailingSchema, type SailingData } from './sailing-schema.ts';
import { settlementSchema, type Settlement } from './settlements-schema.ts';
import { windSchema, type WindData } from './wind-schema.ts';
import { meetingsSchema, reefSchema, type MeetingsData, type Reef } from './meetings-schema.ts';
import { coverageProblems } from './wind.ts';
import { coastSchema, type CoastData } from './coast-schema.ts';
import { configSchema, type Config } from './config.ts';
import { gridBounds, gridSchema, isSea, tileAt, type Grid } from './grid.ts';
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
  patrons: PatronsData;
  career: CareerData;
  settlements: Settlement[];
  meetings: MeetingsData;
  reefs: Reef[];
  /** The shore lines of the detailed map: the closed coast is measured from the mainland’s. */
  coast: CoastData;
}

export const DATA_FILES = ['config.json', 'ports.json', 'goods.json', 'ships.json', 'map/grid.json', 'wind.json', 'sailing.json', 'upkeep.json', 'economy.json', 'harbour.json', 'chart.json', 'patrons.json', 'career.json', 'settlements.json', 'meetings.json', 'reefs.json', 'map/coast-10m.json'] as const;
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

/** The id of a row of a list inside a one-object file, when it has one. */
function rowIdOf(file: unknown, list: string, index: number): { rowId?: string } {
  const rows = isObject(file) ? file[list] : undefined;
  const row: unknown = Array.isArray(rows) ? rows[index] : undefined;
  return isObject(row) && typeof row.id === 'string' ? { rowId: row.id } : {};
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
      const where = inList ? { ...place, row: index + 1, ...rowIdOf(value, list as string, index) } : place;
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

/** The patrons must stand at real ports, one to a port, and name real patrons other than themselves. */
function checkPatrons(raw: unknown, portIds: ReadonlySet<string>, problems: string[]): void {
  const file = 'patrons.json';
  if (!isObject(raw) || !Array.isArray(raw.patrons)) return;
  const rows: RawRow[] = raw.patrons.map((value, index) => ({
    place: { file, row: index + 1, ...rowIdOf(raw, 'patrons', index) },
    values: isObject(value) ? value : {},
  }));
  const ids = new Set<string>();
  const ports = new Set<string>();
  for (const { place, values } of rows) {
    if (place.rowId !== undefined) {
      if (ids.has(place.rowId)) {
        problems.push(describeProblem({ ...place, field: 'id' }, `duplicate id "${place.rowId}"`));
      }
      ids.add(place.rowId);
    }
    const { port } = values;
    if (typeof port !== 'string') continue;
    problems.push(...checkReferences([{ ...place, field: 'port', id: port }], portIds, 'port'));
    if (ports.has(port)) problems.push(describeProblem({ ...place, field: 'port' }, `a second patron at port "${port}"`));
    ports.add(port);
  }
  for (const { place, values } of rows) {
    for (const list of ['hardRivals', 'softRivals', 'allies']) {
      const named = values[list];
      if (!Array.isArray(named)) continue;
      named.forEach((other, index) => {
        if (typeof other !== 'string') return;
        const reference = { ...place, field: `${list}[${index}]` };
        if (other === place.rowId) problems.push(describeProblem(reference, 'a patron cannot list itself'));
        else problems.push(...checkReferences([{ ...reference, id: other }], ids, 'patron'));
      });
    }
  }
  const bandIds = Array.isArray(raw.bands) ? raw.bands.filter(isObject).map((band) => band.id) : [];
  const tiers = isObject(raw.propertyBands) ? raw.propertyBands : {};
  const named: [string, unknown][] = [
    ...['giftCeilingBand', 'greatFavourFromBand', 'houseGoodsFromBand', 'envoyFromBand', 'tradePrivilegeFromBand', 'favouredFromBand']
      .map((field): [string, unknown] => [field, raw[field]]),
    ...Object.entries(tiers).map(([tier, band]): [string, unknown] => [`propertyBands.${tier}`, band]),
  ];
  for (const [field, band] of named) {
    if (typeof band !== 'string' || bandIds.length === 0) continue;
    problems.push(...checkReferences([{ file, field, id: band }], new Set(bandIds as string[]), 'band'));
  }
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

/** A settlement is named apart from every port, lies on sea, and buys and sells goods there are. */
function checkSettlements(
  rows: readonly RawRow[], grid: Grid | undefined, chart: z.infer<typeof chartSchema> | undefined,
  portIds: ReadonlySet<string>, goodIds: ReadonlySet<string>, problems: string[],
): void {
  for (const { place, values } of rows) {
    if (chart && grid) {
      const bounds = gridBounds(grid);
      const { settlementEdgeDegrees: edge } = chart;
      for (const [field, low, high] of [['longitude', bounds.west, bounds.east], ['latitude', bounds.south, bounds.north]] as const) {
        const value = values[field];
        if (typeof value === 'number' && !(value >= low + edge && value <= high - edge)) {
          problems.push(describeProblem({ ...place, field }, `is off the planning chart, or within ${edge} degrees of its edge`));
        }
      }
    }
    if (place.rowId !== undefined && portIds.has(place.rowId)) {
      problems.push(describeProblem({ ...place, field: 'id' }, `"${place.rowId}" is already a port`));
    }
    const at = values.anchorage;
    if (grid && isObject(at) && typeof at.column === 'number' && typeof at.row === 'number' && !isSea(grid, at.column, at.row)) {
      problems.push(describeProblem({ ...place, field: 'anchorage' }, 'is not a sea tile'));
    }
    const sold = isObject(values.sells) ? values.sells.good : undefined;
    const bought = Array.isArray(values.buys) ? values.buys.map((row) => (isObject(row) ? row.good : undefined)) : [];
    const references: Reference[] = [];
    if (typeof sold === 'string') references.push({ ...place, field: 'sells.good', id: sold });
    bought.forEach((good, index) => {
      if (typeof good !== 'string') return;
      const field = `buys[${index}].good`;
      references.push({ ...place, field, id: good });
      if (good === sold) problems.push(describeProblem({ ...place, field }, 'is what it sells: it cannot buy that too'));
      if (bought.indexOf(good) !== index) problems.push(describeProblem({ ...place, field }, `a second row for "${good}"`));
    });
    if (goodIds.size > 0) problems.push(...checkReferences(references, goodIds, 'good'));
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
  let chart: z.infer<typeof chartSchema> | undefined;
  if (rawChart === undefined) problems.push(describeProblem({ file: 'chart.json' }, 'file is missing'));
  else chart = check(chartSchema, rawChart, { file: 'chart.json' }, problems);
  const rawPatrons = files['patrons.json'];
  let patrons: PatronsData | undefined;
  if (rawPatrons === undefined) problems.push(describeProblem({ file: 'patrons.json' }, 'file is missing'));
  else patrons = check(patronsSchema, rawPatrons, { file: 'patrons.json' }, problems, 'patrons');
  // Against a complete list of ports only, as for the markets.
  if (complete(ports)) checkPatrons(rawPatrons, ports.ids, problems);
  const rawCareer = files['career.json'];
  let career: CareerData | undefined;
  if (rawCareer === undefined) problems.push(describeProblem({ file: 'career.json' }, 'file is missing'));
  else career = check(careerSchema, rawCareer, { file: 'career.json' }, problems, 'closingLines');
  if (config && career && career.careerLastYear <= config.startDate.year) {
    const place = { file: 'career.json', field: 'careerLastYear' };
    problems.push(describeProblem(place, `must be after the start year ${config.startDate.year}`));
  }
  if (config) checkStarter(config, ships.items, ships.ids, problems);
  // Else a ship bought cheaply where favoured could be traded in for more than was paid.
  if (harbour && patrons && harbour.tradeInFraction + patrons.favouredDiscount > 1) {
    problems.push(describeProblem(
      { file: 'patrons.json', field: 'favouredDiscount' },
      'with tradeInFraction in harbour.json must not come to more than 1',
    ));
  }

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

  const settlements = checkList('settlements.json', files['settlements.json'], settlementSchema, problems);
  checkSettlements(settlements.rows, grid, chart, ports.ids, goods.ids, problems);

  const rawMeetings = files['meetings.json'];
  let meetings: MeetingsData | undefined;
  if (rawMeetings === undefined) problems.push(describeProblem({ file: 'meetings.json' }, 'file is missing'));
  else meetings = check(meetingsSchema, rawMeetings, { file: 'meetings.json' }, problems);
  const reefs = checkList('reefs.json', files['reefs.json'], reefSchema, problems);
  if (grid) {
    for (const { place, values } of reefs.rows) {
      const { longitude, latitude } = values;
      if (typeof longitude !== 'number' || typeof latitude !== 'number') continue;
      const tile = tileAt(grid, longitude, latitude);
      if (!isSea(grid, tile.column, tile.row)) problems.push(describeProblem({ ...place, field: 'longitude' }, 'its middle is not on sea'));
    }
  }

  const rawCoast = files['map/coast-10m.json'];
  let coast: CoastData | undefined;
  if (rawCoast === undefined) problems.push(describeProblem({ file: 'map/coast-10m.json' }, 'file is missing'));
  else coast = check(coastSchema, rawCoast, { file: 'map/coast-10m.json' }, problems);

  if (problems.length > 0 || coast === undefined || config === undefined || grid === undefined || wind === undefined || sailing === undefined || upkeep === undefined || economy === undefined || harbour === undefined || chart === undefined || patrons === undefined || career === undefined || meetings === undefined) return { ok: false, problems };
  const world = { config, ports: ports.items, goods: goods.items, ships: ships.items, grid, wind, sailing, upkeep, economy, harbour, chart: { ...chart, bounds: gridBounds(grid) }, patrons, career, settlements: settlements.items, meetings, reefs: reefs.items, coast };
  // These ask the finished world what supplies what, so they come last.
  const faults = favourRowProblems(world).map(({ patron, favour, field, message }) => {
    const place = { file: 'patrons.json', row: patron + 1, rowId: patrons.patrons[patron]!.id, field: `favours[${favour}].${field}` };
    return describeProblem(place, message);
  });
  return faults.length > 0 ? { ok: false, problems: faults } : { ok: true, world };
}
