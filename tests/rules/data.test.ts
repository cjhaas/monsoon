import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readWorld } from '../../src/shell/read-data';
import { buildWorld, checkReferences, DATA_FILES, type DataFile, type RawFiles } from '../../src/sim';
import { dataDir, rawData, testWorld } from './helpers';
import { readSettings } from '../../tools/career-runs/settings.ts';

type Row = Record<string, unknown>;

const adenAt = testWorld().ports.findIndex((port) => port.id === 'aden');

/** The real data with one change made to one row of one list file. */
function broken(file: DataFile, row: number, change: (values: Row) => void): RawFiles {
  const files = rawData();
  change((files[file] as Row[])[row] as Row);
  return files;
}

function problemsOf(files: RawFiles): string[] {
  const result = buildWorld(files);
  if (result.ok) throw new Error('the broken data was accepted');
  return result.problems;
}

describe('real data', () => {
  it('loads with the ports the design names, nine goods and three ships', () => {
    const world = testWorld();
    expect(world.ports.map((port) => port.id).sort()).toEqual([
      'kilwa', 'mombasa', 'malindi', 'mogadishu', 'aden', 'muscat', 'hormuz', 'cambay', 'goa', 'calicut', 'cochin',
      'colombo',
    ].sort());
    expect(world.goods.map((good) => good.id)).toEqual([
      'pepper', 'cinnamon', 'gold', 'ivory', 'horses', 'cotton-cloth', 'pearls', 'frankincense', 'rice',
    ]);
    expect(world.ships.map((ship) => ship.id)).toEqual(['sanbuq', 'mtepe', 'gujarati-merchantman']);
  });

  it('gives the scripted waiter a partner port for every port', () => {
    const ids = testWorld().ports.map((port) => port.id);
    const { partners } = readSettings().waiter;
    const faults = ids.filter((id) => !ids.includes(partners[id] ?? '') || partners[id] === id);
    expect(faults).toEqual([]);
  });

  it('has every good sold in two ports or more, and every port selling two goods or more', () => {
    const world = testWorld();
    const sold = world.economy.markets.filter((row) => row.sells);
    for (const { id } of world.goods) expect(sold.filter((row) => row.good === id).length, id).toBeGreaterThanOrEqual(2);
    for (const { id } of world.ports) expect(sold.filter((row) => row.port === id).length, id).toBeGreaterThanOrEqual(2);
  });

  it('sells each ship where the design says, with the right hulls', () => {
    const ships = testWorld().ships.map((ship) => [ship.id, ship.hull, ship.soldAt]);
    expect(ships).toEqual([
      ['sanbuq', 'sewn', ['aden', 'muscat', 'hormuz']],
      ['mtepe', 'sewn', ['kilwa', 'mombasa', 'malindi', 'mogadishu']],
      ['gujarati-merchantman', 'nailed', ['cambay']],
    ]);
  });
});

describe('broken data is refused, naming the file and field', () => {
  it.each([
    [
      'a missing field',
      broken('ports.json', 0, (port) => delete port.latitude),
      /^ports\.json, row 1 \(id "kilwa"\), field latitude: /,
    ],
    [
      'a wrong type',
      broken('goods.json', 2, (good) => (good.holdSpace = 'one')),
      /^goods\.json, row 3 \(id "gold"\), field holdSpace: /,
    ],
    [
      'a negative price',
      broken('ships.json', 0, (ship) => (ship.price = -5)),
      /^ships\.json, row 1 \(id "sanbuq"\), field price: /,
    ],
    [
      'an unknown port id',
      broken('ships.json', 1, (ship) => (ship.soldAt = ['kilwa', 'kilwaa'])),
      /^ships\.json, row 2 \(id "mtepe"\), field soldAt\[1\]: unknown port id "kilwaa"$/,
    ],
    [
      'an out-of-range latitude',
      broken('ports.json', adenAt, (port) => (port.latitude = 91)),
      new RegExp(`^ports\\.json, row ${adenAt + 1} \\(id "aden"\\), field latitude: `),
    ],
    [
      'an extra unknown field',
      broken('ships.json', 2, (ship) => (ship.oars = 4)),
      /^ships\.json, row 3 \(id "gujarati-merchantman"\), field oars: unknown field$/,
    ],
    [
      'more crew needed than the ship holds',
      broken('ships.json', 0, (ship) => (ship.crewNeeded = (ship.crewMaximum as number) + 1)),
      /^ships\.json, row 1 \(id "sanbuq"\), field crewNeeded: is more than crewMaximum$/,
    ],
  ])('%s', (_name, files, message) => {
    expect(problemsOf(files)).toEqual([expect.stringMatching(message)]);
  });

  // Not the only problem: what names the good that was renamed now names none.
  it('a duplicate id', () => {
    expect(problemsOf(broken('goods.json', 1, (good) => (good.id = 'pepper'))))
      .toContain('goods.json, row 2 (id "pepper"), field id: duplicate id "pepper"');
  });

  it('an unknown good id', () => {
    const goodIds = new Set(testWorld().goods.map((good) => good.id));
    const references = [
      { file: 'ports.json', row: 1, rowId: 'kilwa', field: 'makes[0]', id: 'gold' },
      { file: 'ports.json', row: 1, rowId: 'kilwa', field: 'makes[1]', id: 'silk' },
    ];
    expect(checkReferences(references, goodIds, 'good')).toEqual([
      'ports.json, row 1 (id "kilwa"), field makes[1]: unknown good id "silk"',
    ]);
  });

  it('a default start port that does not exist', () => {
    const files = rawData();
    (files['config.json'] as Row).defaultStartPort = 'lisbon';
    expect(problemsOf(files)).toEqual(['config.json, field defaultStartPort: unknown port id "lisbon"']);
  });

  it('a missing file', () => {
    const files = rawData();
    delete files['goods.json'];
    expect(problemsOf(files)).toEqual(['goods.json: file is missing']);
  });

  it('reports several problems at once', () => {
    const files = broken('ports.json', 0, (port) => (port.latitude = 200));
    (files['config.json'] as Row).stepsPerDay = 0;
    (files['goods.json'] as Row[])[0]!.holdSpace = -1;
    (files['ships.json'] as Row[])[0]!.soldAt = ['nowhere'];
    const problems = problemsOf(files);
    expect(problems).toHaveLength(4);
    for (const file of DATA_FILES.slice(0, 4)) expect(problems.some((problem) => problem.startsWith(file))).toBe(true);
  });
});

describe('reading from disk', () => {
  it('names the file that has a JSON syntax error', () => {
    const folder = mkdtempSync(join(tmpdir(), 'monsoon-data-'));
    try {
      mkdirSync(join(folder, 'map'));
      for (const file of DATA_FILES) copyFileSync(join(dataDir, file), join(folder, file));
      writeFileSync(join(folder, 'goods.json'), '[ { "id": "pepper", } ]');
      const result = readWorld(folder);
      expect(result).toEqual({
        ok: false,
        problems: [expect.stringMatching(/^goods\.json: not valid JSON \(/)],
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('wording', () => {
  it('never uses the banned ship word in data or source', () => {
    const roots = [dataDir, fileURLToPath(new URL('../../src', import.meta.url))];
    const files = roots.flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: 'utf8' })
        .map((entry) => join(root, entry))
        .filter((path) => statSync(path).isFile()),
    );
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter((path) => /dhow/i.test(path) || /dhow/i.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('patrons.json', () => {
  it('is refused if a house\u2019s goods need no paying port in reach', () => {
    const files = rawData();
    (files['patrons.json'] as Row)['minBuyersInReach'] = 0;
    expect(problemsOf(files)).toEqual([expect.stringMatching(/^patrons\.json, field minBuyersInReach: /)]);
  });
});

describe('the starter ship in config.json', () => {
  const holds = testWorld().ships.find((ship) => ship.id === testWorld().config.starterShip)!.crewMaximum;

  it.each([
    ['an unknown ship', { starterShip: 'galley' }, 'config.json, field starterShip: unknown ship id "galley"'],
    ['too many crew', { startingCrew: holds + 1 }, `config.json, field startingCrew: is more than the ${holds} the starter ship holds`],
  ])('refuses %s', (_name, change, problem) => {
    const files = rawData();
    Object.assign(files['config.json'] as Row, change);
    expect(problemsOf(files)).toEqual([problem]);
  });
});
