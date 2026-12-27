// npm run measure-trade    what going back and forth between each pair of ports earns a day

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { careerRunsWorld } from './career-runs/world.ts';
import { readAims } from './trade/aims.ts';
import { aimFaults, between, crossings, firstTrips, measureTrade, splitSales, type PairResult } from './trade/measure.ts';

const world = careerRunsWorld();
const aims = readAims(world);
const results = measureTrade(world, aims);

const port = (id: string) => world.ports.find((entry) => entry.id === id)!.name;
const coast = (id: string) => aims.coasts.find((entry) => entry.id === id)!.name;
const table = (rows: (string | number)[][]) => [
  ['Pair', 'Coasts', 'Silver a day', '% of best', 'Days there / back (middle)', 'Fewest days', 'Waited', 'Round trips', 'Carried (units)'],
  Array(9).fill('---'), ...rows,
].map((row) => `| ${row.join(' | ')} |`).join('\n');
const cells = (result: PairResult, best: number) => [
  `${port(result.a)} - ${port(result.b)}`,
  result.coasts[0] === result.coasts[1] ? coast(result.coasts[0]) : `${coast(result.coasts[0])} / ${coast(result.coasts[1])}`,
  Math.round(result.silverPerDay),
  Math.round((100 * result.silverPerDay) / best),
  `${result.daysOut ?? '-'} / ${result.daysBack ?? '-'}`,
  `${result.fewestOut} / ${result.fewestBack}`,
  result.waited,
  result.roundTrips,
  Object.entries(result.carried).sort((a, b) => b[1] - a[1]).map(([good, units]) => `${good} ${units}`).join(', '),
];

const parts = ['# What going back and forth between two ports earns', '',
  `Each pair worked for ${aims.measure.days} days. How it is reckoned: the head of \`tools/trade/measure.ts\`.`];
for (const type of aims.measure.ships) {
  const own = results.filter((result) => result.ship === type);
  const best = own[0]!.silverPerDay;
  const rows = (list: PairResult[]) => table(list.map((result) => cells(result, best)));
  const couplings = aims.coasts.flatMap((one, i) => aims.coasts.slice(i).map((other) => [one.id, other.id] as const));
  parts.push('', `## ${world.ships.find((entry) => entry.id === type)!.name}`, '', '### The ten best pairs', '', rows(own.slice(0, 10)),
    '', '### The best of each coast pairing', '', rows(couplings.map((pairing) => own.find((result) => between(result, pairing))!)),
    '', `### Every pair ${aims.nearDays} days or less apart each way`, '',
    rows(own.filter((result) => result.fewestOut <= aims.nearDays && result.fewestBack <= aims.nearDays)),
    '', '### Every pair', '', rows(own));
}
parts.push('', '## The best pair of each crossing with one good left out', '',
  `Silver a day. With any one good left out it must be at least ${Math.round(100 * aims.leftOutLeast)}% of the figure with all.`, '',
  `| Ship | Pair | All goods | ${world.goods.map((good) => `no ${good.id}`).join(' | ')} |`,
  `| ${Array(world.goods.length + 3).fill('---').join(' | ')} |`,
  ...aims.measure.ships.flatMap((type) => crossings(aims).map((crossing) => {
    const best = results.find((result) => result.ship === type && between(result, crossing))!;
    return `| ${type} | ${port(best.a)} - ${port(best.b)} | ${Math.round(best.silverPerDay)} | `
      + `${world.goods.map((good) => Math.round(best.without![good.id]!)).join(' | ')} |`;
  })));
parts.push('', '## A full hold of the largest ship in one port and in three', '',
  '| Good | Units | Ports | All in the first | A third in each | Share |', '| --- | --- | --- | --- | --- | --- |',
  ...splitSales(world, aims).map((sale) =>
    `| ${sale.good} | ${sale.units} | ${sale.ports.map(port).join(', ')} | ${sale.one} | ${sale.split} | ${Math.round((100 * sale.one) / sale.split)}% |`));
const { starterShip, startingSilver } = world.config;
parts.push('', `## A new captain's first round trip: ${starterShip}, ${startingSilver} silver`, '',
  'To another coast and home, the one that earns most a day. Silver is after wages, port charges, food and water.', '',
  '| Start | To | Cargo out (units) | Silver | Days | Silver a day |', '| --- | --- | --- | --- | --- | --- |',
  ...firstTrips(world, aims, starterShip, startingSilver).map(({ from, best }) => (best === null
    ? `| ${port(from)} | - | no voyage can be made | - | - | - |`
    : `| ${port(from)} | ${port(best.to)} | ${Object.entries(best.cargo).map(([good, units]) => `${good} ${units}`).join(', ')} `
      + `| ${best.silver} | ${best.days} | ${Math.round(best.silverPerDay)} |`)));
const faults = aimFaults(world, aims, results);
parts.push('', '## Aims broken', '', faults.length === 0 ? 'None.' : faults.map((fault) => `- ${fault}`).join('\n'), '');

const path = fileURLToPath(new URL('../reports/trade-measure.md', import.meta.url));
mkdirSync(fileURLToPath(new URL('../reports', import.meta.url)), { recursive: true });
writeFileSync(path, parts.join('\n'));
console.log(`${faults.length} aims broken.${faults.slice(0, 40).map((fault) => `\n${fault}`).join('')}\nThe whole report: ${path}`);
