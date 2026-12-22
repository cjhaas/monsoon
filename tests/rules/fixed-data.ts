/**
 * A world for rule tests: the real chart, wind and markets, with these figures in
 * place of the ones the game is tuned by, so that tuning a data file fails no rule
 * test. History checks and tests of the data itself use testWorld() instead.
 */
import { buildWorld, type World } from '../../src/sim';
import { rawData } from './helpers';

type Row = Record<string, unknown>;

const FIXED: Record<'config.json' | 'upkeep.json' | 'harbour.json' | 'economy.json', Row> & { ships: Record<string, Row> } = {
  'config.json': {
    defaultStartPort: 'calicut',
    starterShip: 'sanbuq',
    startingCrew: 12,
    startingSilver: 1500,
    startingSupplyDays: 30,
  },
  'upkeep.json': {
    foodPerCrewPerDay: 1,
    waterPerCrewPerDay: 1,
    foodRationsPerHoldUnit: 40,
    waterRationsPerHoldUnit: 25,
    deathsPerDayWithoutFood: 1,
    deathsPerDayWithoutWater: 2,
    minimumCrew: 2,
    portUpkeepPerCrewPerDay: 1,
    wagePerCrewPerDay: 1,
    crewLeavingPerDayWhenOwed: 1,
    hireCostPerCrew: 5,
    foodPricePer100: 50,
    waterPricePer100: 10,
  },
  'harbour.json': {
    repairSilverPerHullPoint: 4,
    repairHullPointsPerDay: 10,
    tradeInFraction: 0.5,
    stakeSilver: 200,
    stakeMinDaysApart: 60,
    rumourDays: 7,
  },
  'economy.json': {
    spread: 0.1,
    elasticity: 0.5,
    minPriceFactor: 0.4,
    maxPriceFactor: 2.5,
    recoveryPerDay: 0.03,
    dailyVariation: 0.02,
  },
  ships: {
    sanbuq: { holdSpace: 60, crewNeeded: 12, crewMaximum: 20, sturdiness: 100, price: 2000 },
    mtepe: { holdSpace: 30, crewNeeded: 6, crewMaximum: 12, sturdiness: 60, price: 800 },
    'gujarati-merchantman': { holdSpace: 200, crewNeeded: 30, crewMaximum: 50, sturdiness: 160, price: 9000 },
  },
};

export function fixedWorld(): World {
  const files = rawData();
  for (const file of ['config.json', 'upkeep.json', 'harbour.json', 'economy.json'] as const) {
    Object.assign(files[file] as Row, FIXED[file]);
  }
  for (const ship of files['ships.json'] as Row[]) Object.assign(ship, FIXED.ships[ship['id'] as string]);
  const result = buildWorld(files);
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.world;
}
