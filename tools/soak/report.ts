// The soak report: what the careers did, set out for tuning.

import type { World } from '../../src/sim/index.ts';
import type { CareerResult, Voyage } from './career.ts';
import { PLAYERS } from './players.ts';

export interface RunInfo {
  seconds: number;
  startingSilver: number;
}

/** Month and day of month, as 1231 for 31 December. */
const stamp = (voyage: Voyage) => voyage.month * 100 + voyage.date;

interface NamedRoute {
  from: string[];
  to: string[];
  leaving: string;
  /** Spans of month-and-day, both ends included. A span may run over the new year. */
  spans: [number, number][];
  recorded: string;
  /** The recorded days, where there is a figure to compare with. */
  days?: [number, number];
}

export const NAMED_ROUTES: NamedRoute[] = [
  { from: ['mombasa'], to: ['calicut'], leaving: 'April–May', spans: [[401, 531]], days: [23, 26],
    recorded: '23 to 26 days (Da Gama left Malindi 24 April 1498, anchored 20 May)' },
  { from: ['calicut'], to: ['mombasa'], leaving: 'April–September', spans: [[401, 930]], days: [75, 100],
    recorded: 'nearly 3 months, with heavy loss of crew' },
  { from: ['calicut'], to: ['mombasa', 'kilwa'], leaving: 'December–February', spans: [[1201, 229]], days: [20, 30],
    recorded: '20 to 30 days' },
  { from: ['calicut'], to: ['muscat', 'aden'], leaving: 'December–February', spans: [[1201, 229]], days: [25, 35],
    recorded: 'about 1 month (Ibn Battuta, Calicut to Dhofar)' },
  { from: ['aden'], to: ['calicut', 'cambay'], leaving: '20 August–September, or October–February', spans: [[820, 229]],
    recorded: "the pilots' window; no day count recorded" },
  { from: ['cambay'], to: ['aden'], leaving: 'October–December', spans: [[1001, 1231]], recorded: "the pilots' window" },
  { from: ['aden'], to: ['mombasa', 'mogadishu'], leaving: '8–18 October', spans: [[1008, 1018]], recorded: "the pilots' window" },
  { from: ['hormuz'], to: ['mombasa'], leaving: '24 January–7 February', spans: [[124, 207]], recorded: "the pilots' window" },
  { from: ['mombasa', 'kilwa'], to: ['aden', 'muscat', 'cambay', 'goa', 'calicut'], leaving: 'April–May, or August',
    spans: [[401, 531], [801, 831]], recorded: "the pilots' window" },
];

const within = (value: number, [first, last]: [number, number]) =>
  first <= last ? value >= first && value <= last : value >= first || value <= last;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Lowest, middle and highest; dashes for nothing. */
export function spread(values: readonly number[]): [string, string, string] {
  if (values.length === 0) return ['-', '-', '-'];
  const sorted = [...values].sort((a, b) => a - b);
  const at = (i: number) => String(Math.round(sorted[i]!));
  return [at(0), at(Math.floor((sorted.length - 1) / 2)), at(sorted.length - 1)];
}

const average = (values: readonly number[]) => (values.length === 0 ? 0 : sum(values) / values.length);
const oneDecimal = (value: number) => (Math.round(value * 10) / 10).toString();
const percent = (part: number, whole: number) => (whole === 0 ? '-' : `${Math.round((100 * part) / whole)}%`);

function table(headings: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  return [line(headings), line(headings.map(() => '---')), ...rows.map(line)].join('\n');
}

const voyageCells = (voyages: readonly Voyage[]) => [
  voyages.length,
  ...spread(voyages.map((voyage) => voyage.days)),
  voyages.filter((voyage) => voyage.lostCrew).length,
];

function totals(results: readonly CareerResult[], pick: (result: CareerResult) => Record<string, number>) {
  const total: Record<string, number> = {};
  for (const result of results) {
    for (const [key, value] of Object.entries(pick(result))) total[key] = (total[key] ?? 0) + value;
  }
  return total;
}

function playerSection(results: readonly CareerResult[]): string {
  const rows: (string | number)[][] = [];
  for (const player of PLAYERS) {
    const own = results.filter((result) => result.player === player);
    if (own.length === 0) continue;
    const of = (pick: (result: CareerResult) => number) => own.map(pick);
    const mean = (pick: (result: CareerResult) => number) => oneDecimal(average(of(pick)));
    rows.push([
      player,
      own.length,
      spread(of((r) => r.silver)).join(' / '),
      spread(of((r) => r.worth)).join(' / '),
      `${mean((r) => r.daysAtSea)} / ${mean((r) => r.daysInPort)}`,
      mean((r) => r.voyagesCompleted),
      `${mean((r) => r.stakes)} (${percent(own.filter((r) => r.stakes === 0).length, own.length)} none)`,
      `${mean((r) => r.hunger)} / ${mean((r) => r.thirst)} / ${mean((r) => r.deserted)}`,
      mean((r) => r.shipsBought),
    ]);
  }
  return table(
    ['Player', 'Careers', 'Final silver low / middle / high', 'Final worth low / middle / high', 'Days at sea / in port',
      'Voyages', 'Stakes (share with none)', 'Dead of hunger / thirst, deserted', 'Ships bought'],
    rows,
  );
}

const onRoute = (voyages: readonly Voyage[], route: NamedRoute) =>
  voyages.filter(
    (v) => route.from.includes(v.from) && route.to.includes(v.to) && route.spans.some((span) => within(stamp(v), span)),
  );

function namedSection(voyages: readonly Voyage[], name: (id: string) => string): string {
  return table(
    ['Route', 'Leaving', 'Count', 'Fewest', 'Middle', 'Most', 'Lost crew', 'Recorded'],
    NAMED_ROUTES.map((route) => {
      const found = onRoute(voyages, route);
      return [`${route.from.map(name).join(' or ')} → ${route.to.map(name).join(', ')}`, route.leaving, ...voyageCells(found), route.recorded];
    }),
  );
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group === undefined) groups.set(key(item), [item]);
    else group.push(item);
  }
  return groups;
}

/** Plain sentences on what looks wrong. */
function findings(world: World, results: readonly CareerResult[], voyages: readonly Voyage[], info: RunInfo): string[] {
  const found: string[] = [];
  const traders = results.filter((result) => result.player !== 'random');
  const bought = totals(traders, (r) => r.bought);
  const sold = totals(traders, (r) => r.sold);
  const profit = totals(traders, (r) => r.profit);
  for (const good of world.goods) {
    if (!bought[good.id]) found.push(`No trader ever bought ${good.name.toLowerCase()}.`);
    else if ((profit[good.id] ?? 0) < 0) found.push(`Traders lose money on ${good.name.toLowerCase()}: ${oneDecimal(profit[good.id]! / sold[good.id]!)} a unit.`);
  }
  for (const player of PLAYERS) {
    const own = results.filter((result) => result.player === player);
    if (own.length === 0) continue;
    const middle = Number(spread(own.map((r) => r.worth))[1]);
    if (middle < info.startingSilver) {
      found.push(`The ${player} player ends poorer than it started: middle final worth ${middle}, against ${info.startingSilver}.`);
    }
    const staked = own.filter((r) => r.stakes > 0).length;
    if (staked * 2 > own.length) {
      found.push(`Most ${player} careers need a stake: ${percent(staked, own.length)}, ${oneDecimal(average(own.map((r) => r.stakes)))} each on average.`);
    }
    if (own.every((r) => r.shipsBought === 0)) found.push(`No ${player} career ever bought a ship.`);
  }
  for (const route of NAMED_ROUTES) {
    const sailed = onRoute(voyages, route);
    const names = (ids: string[]) => ids.map((id) => world.ports.find((port) => port.id === id)?.name ?? id).join(' or ');
    const title = `${names(route.from)} to ${names(route.to)}, leaving ${route.leaving}`;
    if (sailed.length === 0) found.push(`No career sailed ${title}.`);
    else if (route.days !== undefined) {
      const middle = Number(spread(sailed.map((v) => v.days))[1]);
      const [low, high] = route.days;
      if (middle < low || middle > high) {
        found.push(`${title}: the middle voyage takes ${middle} days, against ${low} to ${high} recorded.`);
      }
    }
  }
  const visited = new Set(voyages.map((v) => v.to));
  for (const port of world.ports) if (!visited.has(port.id)) found.push(`No direct voyage ever reached ${port.name}.`);
  return found;
}

export function buildReport(world: World, results: readonly CareerResult[], info: RunInfo): string {
  const names = new Map(world.ports.map((port) => [port.id, port.name]));
  const name = (id: string) => names.get(id) ?? id;
  const route = (key: string) => key.split('|').map(name).join(' → ');
  const failures = results.flatMap((result) => result.failures);
  const failureCount = sum(results.map((result) => result.failureCount));
  const voyages = results.flatMap((result) => result.voyages);
  const parts: string[] = ['# Soak report', ''];
  parts.push(`Careers: ${results.length}. Failed checks: ${failureCount}. Run time: ${oneDecimal(info.seconds)} s.`, '');
  for (const f of failures.slice(0, 20)) {
    parts.push(`- seed ${f.seed}, ${f.player}, from ${name(f.port)}, day ${f.day} (${f.date}): ${f.problem}`);
  }

  parts.push('', '## Players', '', playerSection(results));

  parts.push('', '## Recorded voyages', '', namedSection(voyages, name));

  const byRouteMonth = [...groupBy(voyages, (v) => `${v.from}|${v.to}|${String(v.month).padStart(2, '0')}`)]
    .filter(([, group]) => group.length >= 5)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  parts.push('', '## Every route and month sailed at least 5 times', '');
  parts.push(table(
    ['Route', 'Month of leaving', 'Count', 'Fewest', 'Middle', 'Most', 'Lost crew'],
    byRouteMonth.map(([key, group]) => [route(key.slice(0, key.lastIndexOf('|'))), group[0]!.month, ...voyageCells(group)]),
  ));

  const bought = totals(results, (r) => r.bought);
  const sold = totals(results, (r) => r.sold);
  const profit = totals(results, (r) => r.profit);
  parts.push('', '## Trade', '', table(
    ['Good', 'Units bought', 'Units sold', 'Profit per unit sold'],
    world.goods.map((good) => [
      good.name, bought[good.id] ?? 0, sold[good.id] ?? 0,
      sold[good.id] ? oneDecimal((profit[good.id] ?? 0) / sold[good.id]!) : '-',
    ]),
  ));

  const trades = Object.entries(totals(results, (r) => r.trades)).sort((a, b) => b[1] - a[1]).slice(0, 10);
  parts.push('', '### The ten most profitable trades (bought in → sold in)', '');
  parts.push(table(['Trade', 'Profit'], trades.map(([key, value]) => [route(key), Math.round(value)])));
  const sailed = [...groupBy(voyages, (v) => `${v.from}|${v.to}`)].sort((a, b) => b[1].length - a[1].length).slice(0, 10);
  parts.push('', '### The ten most sailed routes', '');
  parts.push(table(['Route', 'Voyages'], sailed.map(([key, group]) => [route(key), group.length])));

  parts.push('', '## What looks wrong', '');
  const wrong = findings(world, results, voyages, info);
  parts.push(wrong.length === 0 ? 'Nothing the harness looks for.' : wrong.map((line) => `- ${line}`).join('\n'), '');
  return parts.join('\n');
}
