// The report of the simulated careers: what they did, set out for tuning.

import type { World } from '../../src/sim/index.ts';
import type { AudienceTally, CareerResult, FavourTally, Voyage } from './career.ts';
import { PLAYERS } from './players.ts';

export interface RunInfo {
  seconds: number;
  startingSilver: number;
  /** Failed checks of the run as a whole. */
  runFailures?: readonly string[];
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
      mean((r) => r.calls),
    ]);
  }
  return table(
    ['Player', 'Careers', 'Final silver low / middle / high', 'Final worth, silver less debts, low / middle / high', 'Days at sea / in port',
      'Voyages', 'Stakes (share with none)', 'Dead of hunger / thirst, deserted', 'Ships bought', 'Calls at settlements'],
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

/** The value a share of the way up a sorted list: the nearest rank below. */
export function quartiles(values: readonly number[]): string[] {
  if (values.length === 0) return ['-', '-', '-', '-', '-'];
  const sorted = [...values].sort((a, b) => a - b);
  return [0, 0.25, 0.5, 0.75, 1].map((share) => String(Math.round(sorted[Math.floor(share * (sorted.length - 1))]!)));
}

const QUARTILE_HEADS = ['Lowest', 'Lower quartile', 'Median', 'Upper quartile', 'Highest'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Adds up tallies under the key asked for; an entry with no key is left out. */
function added<T extends object>(
  records: readonly Record<string, T>[], key: (parts: string[]) => string | null,
): Map<string, T> {
  const total = new Map<string, T>();
  for (const record of records) {
    for (const [name, tally] of Object.entries(record)) {
      const under = key(name.split('|'));
      if (under === null) continue;
      const sumSoFar = total.get(under) as Record<string, number> | undefined;
      if (sumSoFar === undefined) total.set(under, { ...tally });
      else for (const [field, value] of Object.entries(tally as Record<string, number>)) sumSoFar[field]! += value;
    }
  }
  return total;
}

const favourCells = (t: FavourTally) => [t.offered, t.taken, t.done, t.failed, t.held, percent(t.done, t.done + t.failed)];
const FAVOUR_HEADS = ['Offered', 'Taken', 'Done', 'Failed', 'Given up on retiring', 'Done of those ended'];

function favourSection(world: World, courtiers: readonly CareerResult[], others: readonly CareerResult[]): string[] {
  const records = courtiers.map((result) => result.favours);
  const patrons = world.patrons.patrons;
  const shown = (id: string) => patrons.find((patron) => patron.id === id)?.shownAs ?? id;
  const rows = (head: string, key: (parts: string[]) => string | null, names: readonly [string, string][]) => {
    const totals = added(records, key);
    return table([head, ...FAVOUR_HEADS], names.flatMap(([id, name]) => {
      const tally = totals.get(id);
      return tally === undefined ? [] : [[name, ...favourCells(tally)]];
    }));
  };
  const kinds: [string, string][] = [['deliver', 'deliver'], ['houseGoods', 'house\u2019s goods'], ['envoy', 'envoy'], ['stayAway', 'stay away']];
  const houses: [string, string][] = patrons.map((patron) => [patron.id, shown(patron.id)]);
  const rest = added(others.map((result) => result.favours), () => 'all').get('all');
  return [
    '', '## Favours (courtier careers)', '',
    rows('Kind', ([, kind]) => kind!, kinds),
    '', '### By patron', '',
    rows('Patron', ([patron]) => patron!, houses),
    '', '### Great favours, by kind', '',
    rows('Kind', ([, kind, great]) => (great === 'great' ? kind! : null), kinds),
    '', '### Great favours, by patron', '',
    rows('Patron', ([patron, , great]) => (great === 'great' ? patron! : null), houses),
    '', rest === undefined ? 'No other player was offered a favour.'
      : `Offered to the other players: ${rest.offered}; taken ${rest.taken}, done ${rest.done}, failed ${rest.failed}.`,
  ];
}

function failureReasons(results: readonly CareerResult[]): string[] {
  const reasons = Object.entries(totals(results, (result) => result.failReasons)).sort((a, b) => b[1] - a[1]);
  return ['', '## Why favours failed (all players)', '',
    table(['Kind', 'Reason', 'Count'], reasons.map(([key, count]) => [...key.split('|'), count]))];
}

const audienceCells = (t: AudienceTally) =>
  [t.asked, percent(t.nothing, t.asked), t.drawn, percent(t.drawnNothing, t.drawn)];

function audienceSection(world: World, courtiers: readonly CareerResult[]): string[] {
  const records = courtiers.map((result) => result.audiences);
  const heads = ['Asked', 'With nothing on offer', 'Offer due to be drawn', 'Of those, none could be'];
  const byPatron = added(records, ([patron]) => patron!);
  const byMonth = added(records, ([, month]) => month!);
  return [
    '', '## Audiences (courtier careers)', '',
    table(['Patron', ...heads], world.patrons.patrons.flatMap((patron) => {
      const tally = byPatron.get(patron.id);
      return tally === undefined ? [] : [[patron.shownAs, ...audienceCells(tally)]];
    })),
    '', '### By month', '',
    table(['Month', ...heads], MONTHS.flatMap((name, index) => {
      const tally = byMonth.get(String(index + 1));
      return tally === undefined ? [] : [[name, ...audienceCells(tally)]];
    })),
  ];
}

function standingSection(world: World, courtiers: readonly CareerResult[]): string[] {
  const { bands, patrons } = world.patrons;
  const count = courtiers.length;
  const rank = (id: string | undefined) => bands.findIndex((band) => band.id === id);
  return [
    '', '## Standing reached (share of courtier careers ending in each band)', '',
    table(['Patron', ...bands.map((band) => band.name), 'Highest band any held', 'Ever Trusted or above'],
      patrons.map((patron) => {
        const own = courtiers.map((result) => result.standing[patron.id]);
        const highest = Math.max(0, ...own.map((entry) => rank(entry?.highest)));
        return [
          patron.shownAs,
          ...bands.map((band) => percent(own.filter((entry) => entry?.band === band.id).length, count)),
          bands[highest]!.name,
          percent(own.filter((entry) => rank(entry?.highest) >= rank('trusted')).length, count),
        ];
      })),
  ];
}

function propertySection(world: World, courtiers: readonly CareerResult[]): string[] {
  const { patrons } = world.patrons;
  const count = courtiers.length;
  const holding = (patron: string, tier: string) =>
    courtiers.filter((result) => result.property.some((held) => held.patron === patron && held.tier === tier)).length;
  const any = courtiers.filter((result) => result.property.length > 0).length;
  const short = courtiers.filter((result) => result.property.length === 0);
  return [
    '', '## Titles and property (courtier careers)', '',
    `Careers ending with property: ${any} of ${count} (${percent(any, count)}).`, '',
    table(['Patron', 'Title held', 'House', 'Compound', 'Land'], patrons.map((patron) => [
      patron.shownAs,
      courtiers.filter((result) => result.titles.includes(patron.id)).length,
      holding(patron.id, 'house'), holding(patron.id, 'compound'), holding(patron.id, 'land'),
    ])),
    '',
    table(['Over courtier careers', ...QUARTILE_HEADS], [
      ['Titles held', ...quartiles(courtiers.map((result) => result.titles.length))],
      ['Properties held', ...quartiles(courtiers.map((result) => result.property.length))],
      ['Silver spent on property', ...quartiles(courtiers.map((result) => result.propertySpent))],
      ['Yearly yield at the end', ...quartiles(courtiers.map((result) => result.yearlyYield))],
    ]),
    '', '### Careers with and without property', '',
    table(['', 'Careers', 'Median most silver ever', 'Median stakes', 'Median favours done', 'Trusted or above somewhere, ever'],
      [['with', courtiers.filter((result) => result.property.length > 0)] as const, ['without', short] as const].map(([name, group]) => [
        name,
        group.length,
        quartiles(group.map((result) => result.mostSilver))[2]!,
        quartiles(group.map((result) => result.stakes))[2]!,
        quartiles(group.map((result) => sum(Object.values(result.favours).map((tally) => tally.done))))[2]!,
        percent(group.filter((result) => Object.values(result.standing).some(
          (entry) => !['stranger', 'known'].includes(entry.highest))).length, group.length),
      ])),
  ];
}

function retirementSection(world: World, results: readonly CareerResult[]): string[] {
  const players = PLAYERS.filter((player) => results.some((result) => result.player === player));
  const of = (player: string) => results.filter((result) => result.player === player);
  const rows = (pick: (result: CareerResult) => number) =>
    table(['Player', ...QUARTILE_HEADS], players.map((player) => [player, ...quartiles(of(player).map(pick))]));
  const median = (player: string) => Number(quartiles(of(player).map((result) => result.worth))[2]);
  const { closingLines } = world.career;
  const both = of('courtier').length > 0 && of('season-trader').length > 0;
  return [
    '', '## Age at retirement', '', rows((result) => result.age),
    '', '## Wealth at retirement (silver less debts)', '', rows((result) => result.worth),
    ...(both ? ['', median('season-trader') <= 0 ? 'The season traders\u2019 median wealth is nothing.'
      : `The courtier\u2019s median wealth is ${percent(median('courtier'), median('season-trader'))} of the season trader\u2019s.`] : []),
    '', '## Life summary: score', '', rows((result) => result.score),
    '', '## Life summary: closing lines (careers)', '',
    table(['Line (from score)', ...players], closingLines.map((line, index) => [
      `${index + 1} (${line.fromScore})`,
      ...players.map((player) => of(player).filter((result) => result.closingLine === index).length),
    ])),
    '', '## Debts to houses', '',
    table(['Player', 'Careers', 'Ever owed a house', 'Retired owing', 'Retired'], players.map((player) => [
      player, of(player).length,
      of(player).filter((result) => result.debtsBegun > 0).length,
      of(player).filter((result) => result.owingAtEnd > 0).length,
      of(player).filter((result) => result.retired).length,
    ])),
  ];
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

/** How often a career meets each thing at sea, is caught, and what is taken, by player. */
function seaSection(results: readonly CareerResult[]): string[] {
  const groups = [...groupBy(results, (result) => result.player), ['all', [...results]] as const];
  const mean = (list: readonly CareerResult[], of: (result: CareerResult) => number) => oneDecimal(sum(list.map(of)) / list.length);
  return ['', '## Meetings at sea (mean for a career)', '', table(
    ['Player', 'Sails sighted', 'Known traders', 'Known pirates', 'Squalls', 'Reefs sighted', 'Reefs struck', 'Bore away', 'Gave up',
      'Caught', 'Silver lost', 'Cargo units lost'],
    groups.map(([player, list]) => [
      player, ...(['sails', 'traders', 'pirates', 'squalls', 'reefsSighted', 'reefStrikes', 'bearAway', 'gaveUp', 'caught', 'silverLost', 'cargoLost'] as const)
        .map((key) => mean(list, (result) => result.sea[key])),
    ]),
  )];
}

export function buildReport(world: World, results: readonly CareerResult[], info: RunInfo): string {
  const names = new Map([...world.ports, ...world.settlements].map((place) => [place.id, place.name]));
  const name = (id: string) => names.get(id) ?? id;
  const route = (key: string) => key.split('|').map(name).join(' → ');
  const failures = results.flatMap((result) => result.failures);
  const runFailures = info.runFailures ?? [];
  const failureCount = sum(results.map((result) => result.failureCount)) + runFailures.length;
  const voyages = results.flatMap((result) => result.voyages);
  const parts: string[] = ['# Simulated careers: report', ''];
  parts.push(`Careers: ${results.length}. Failed checks: ${failureCount}. Run time: ${oneDecimal(info.seconds)} s.`, '');
  for (const problem of runFailures) parts.push(`- the run as a whole: ${problem}`);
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
  ), '', 'Goods taken from a house on a favour are sold but never bought, so sold can exceed bought.');

  const trades = Object.entries(totals(results, (r) => r.trades)).sort((a, b) => b[1] - a[1]).slice(0, 10);
  parts.push('', '### The ten most profitable trades (bought in → sold in)', '');
  parts.push(table(['Trade', 'Profit'], trades.map(([key, value]) => [route(key), Math.round(value)])));
  const sailed = [...groupBy(voyages, (v) => `${v.from}|${v.to}`)].sort((a, b) => b[1].length - a[1].length).slice(0, 10);
  parts.push('', '### The ten most sailed routes', '');
  parts.push(table(['Route', 'Voyages'], sailed.map(([key, group]) => [route(key), group.length])));

  const courtiers = results.filter((result) => result.player === 'courtier');
  parts.push(
    ...favourSection(world, courtiers, results.filter((result) => result.player !== 'courtier')),
    ...failureReasons(results),
    ...audienceSection(world, courtiers),
    ...standingSection(world, courtiers),
    ...propertySection(world, courtiers),
    ...retirementSection(world, results),
    ...seaSection(results),
  );

  parts.push('', '## What looks wrong', '');
  const wrong = findings(world, results, voyages, info);
  parts.push(wrong.length === 0 ? 'Nothing the harness looks for.' : wrong.map((line) => `- ${line}`).join('\n'), '');
  return parts.join('\n');
}
