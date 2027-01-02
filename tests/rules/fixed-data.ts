/**
 * A world for rule tests: the real chart and wind, with these figures in
 * place of the ones the game is tuned by (the markets' prices and resting stocks among them), so that tuning a data file fails no rule
 * test. History checks and tests of the data itself use testWorld() instead.
 */
import { buildWorld, type World } from '../../src/sim';
import { calm, rawData } from './helpers';
import fixedMarkets from './fixtures/fixed-markets.json' with { type: 'json' };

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
    estimateWarnDays: 5,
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

/** Where each good is sold. */
const SOURCES: Record<string, string> = {
  pepper: 'goa calicut cochin',
  cinnamon: 'calicut cochin colombo',
  gold: 'kilwa mombasa malindi',
  ivory: 'kilwa mombasa malindi mogadishu',
  horses: 'aden muscat hormuz',
  'cotton-cloth': 'cambay goa',
  pearls: 'aden muscat hormuz',
  frankincense: 'mogadishu aden muscat',
  rice: 'cambay goa calicut cochin colombo',
};

/** The nine patrons' ties as the design has them; every one with the same plain figures. */
export function fixedPatrons() {
  interface Row { kind: string; good?: string; to?: string[]; port?: string; deadline: string; follows?: string; maxUnits?: number }
  const row = (good: string, deadline: string, follows?: string): Row =>
    ({ kind: 'deliver', good, deadline, ...(follows === undefined ? {} : { follows }) });
  const house = (good: string, deadline: string): Row => ({ kind: 'houseGoods', good, deadline });
  const envoy = (deadline: string, ...to: string[]): Row => ({ kind: 'envoy', to, deadline });
  const stay = (port: string): Row => ({ kind: 'stayAway', port, deadline: 'thisSeason' });
  const patron = (
    id: string, shownAs: string, hardRivals: string[], softRivals: string[], allies: string[], favours: Row[],
  ) => ({
    id,
    port: id,
    shownAs,
    title: { name: `Title at ${id}`, prestige: 3 },
    hardRivals,
    softRivals,
    allies,
    favours,
    properties: (['house', 'compound', 'land'] as const).map((tier, index) => ({
      tier,
      name: `the ${tier} at ${id}`,
      price: [1000, 5000, 20000][index]!,
      yield: [100, 500, 2000][index]!,
      prestige: [2, 5, 10][index]!,
      exposure: 'town',
      tenure: 'heritable',
    })),
  });
  return {
    bands: [
      { id: 'stranger', name: 'Stranger', from: 0 },
      { id: 'known', name: 'Known', from: 20 },
      { id: 'trusted', name: 'Trusted', from: 40 },
      { id: 'favoured', name: 'Favored', from: 60 },
      { id: 'house', name: 'Of the house', from: 80 },
    ],
    startStandingAtHomePort: 20,
    giftSilver: 500,
    giftStanding: 2,
    giftsPerYear: 2,
    giftCeilingBand: 'trusted',
    absenceGraceDays: 365,
    absenceDaysPerPoint: 30,
    hardRivalShare: 0.5,
    softRivalShare: 0.2,
    allyShare: 0.2,
    failStanding: 3,
    offerStandsDays: 30,
    maxFavoursHeld: 3,
    minDaysToOffer: 20,
    firstArrivalDays: 25,
    voyageTightDays: 10,
    fitShare: 0.8,
    minHoldShare: 0.25,
    maxHoldShare: 0.6,
    greatHoldShare: 0.75,
    supplyMarginDays: 5,
    silverShare: 0.7,
    acceptMarginDays: 10,
    greatFavourChance: 0.3,
    greatFavourFromBand: 'favoured',
    greatStandingFactor: 2,
    stockShare: 0.6,
    minSuppliersInReach: 2,
    minBuyersInReach: 2,
    minUnits: 2,
    deliverPremium: 1.25,
    deliverStanding: 6,
    houseGoodsFromBand: 'trusted',
    houseFloorFactor: 1.15,
    houseGoodsStanding: 8,
    houseGoodsFailStanding: 15,
    envoyFromBand: 'known',
    envoyHoldUnits: 4,
    envoyPartySize: 3,
    envoyFee: 400,
    envoyStanding: 7,
    stayAwayOnlyIfTradedWithinDays: 365,
    stayAwayStanding: 4,
    tradePrivilegeFromBand: 'trusted',
    tradeGapFactor: 0.5,
    favouredFromBand: 'favoured',
    favouredDiscount: 0.2,
    propertyBands: { house: 'trusted', compound: 'favoured', land: 'house' },
    landGreatFavours: 1,
    patrons: [
      patron('kilwa', 'the Emir of Kilwa', [], ['malindi'], [],
        [row('cotton-cloth', 'thisSeason'), row('rice', 'thisSeason'),
          house('ivory', 'roundTrip'), envoy('thisSeason', 'mombasa', 'malindi'), stay('malindi')]),
      patron('malindi', 'the Sheikh of Malindi', ['mombasa'], ['kilwa'], ['cochin'],
        [row('rice', 'thisSeason'), row('cotton-cloth', 'firstArrivals', 'autumn-turn'),
          house('ivory', 'thisSeason'), envoy('roundTrip', 'cochin'), stay('mombasa')]),
      patron('mombasa', 'the Sultan of Mombasa', ['malindi'], [], [],
        [row('cotton-cloth', 'thisSeason'), row('pepper', 'firstArrivals', 'autumn-turn'),
          house('ivory', 'thisSeason'), envoy('thisSeason', 'kilwa'), stay('malindi')]),
      patron('aden', 'the Emir of Aden', [], ['hormuz'], ['cambay'],
        [row('pepper', 'firstArrivals', 'autumn-turn'), row('cotton-cloth', 'firstArrivals', 'autumn-turn'), row('rice', 'thisSeason'),
          house('frankincense', 'thisSeason'), envoy('roundTrip', 'cambay'), stay('hormuz')]),
      patron('hormuz', 'the Vizier of Hormuz', [], ['aden'], [],
        [row('rice', 'thisSeason'), row('pepper', 'thisSeason'), row('ivory', 'roundTrip'),
          house('horses', 'roundTrip'), envoy('roundTrip', 'cambay'), stay('aden')]),
      patron('cambay', 'the Malik of Cambay', [], [], ['calicut', 'aden'],
        [row('horses', 'thisSeason'), row('pepper', 'firstArrivals', 'opens:west-india'), row('ivory', 'roundTrip'),
          house('cotton-cloth', 'thisSeason'), envoy('roundTrip', 'calicut', 'aden')]),
      patron('calicut', 'the Shahbandar of Calicut', ['cochin'], [], ['cambay'],
        [row('cotton-cloth', 'beforeClose'), row('horses', 'thisSeason'), { ...row('gold', 'roundTrip'), maxUnits: 8 },
          house('pepper', 'thisSeason'), envoy('roundTrip', 'cambay'), stay('cochin')]),
      patron('cochin', 'the Raja of Cochin', ['calicut'], [], ['malindi'],
        [row('cotton-cloth', 'beforeClose'), row('horses', 'thisSeason'), row('ivory', 'roundTrip'),
          house('pepper', 'thisSeason'), envoy('roundTrip', 'malindi'), stay('calicut')]),
      patron('colombo', 'the King of Kotte', [], [], [],
        [row('horses', 'thisSeason'), row('cotton-cloth', 'thisSeason'), row('pepper', 'thisSeason'),
          house('cinnamon', 'roundTrip'), envoy('thisSeason', 'cochin')]),
    ],
  };
}

export function fixedCareer() {
  return {
    startAge: 20,
    careerLastYear: 1520,
    silverPerPoint: 50000,
    silverPointsMax: 10,
    closingLines: [0, 2, 8, 20, 40, 70].map((fromScore) => ({ fromScore, line: `the line from ${fromScore}` })),
  };
}

/**
 * The world with every good sold everywhere, save where a patron asks for it to be delivered:
 * for tests of holds, silver and time, which the sources of goods would only get in the way
 * of. The rules of the sources are held in goods-sources.test.ts.
 *
 * The patrons named in `supplying` are not asked for deliveries by the tests that name them,
 * so their ports sell even what their rows ask for, and can supply it to others.
 */
export function everywhereSold(world: World, supplying: readonly string[] = []): World {
  const delivered = new Set(world.patrons.patrons.filter((patron) => !supplying.includes(patron.id)).flatMap((patron) =>
    patron.favours.flatMap((row) => (row.kind === 'deliver' ? [`${patron.port} ${row.good}`] : []))));
  const markets = world.economy.markets.map((row) => ({ ...row, sells: !delivered.has(`${row.port} ${row.good}`) }));
  return { ...world, economy: { ...world.economy, markets } };
}

/** The world with only these kinds of favour to be asked, for tests of one kind. */
export function onlyKinds(world: World, ...kinds: string[]): World {
  const patrons = world.patrons.patrons.map((patron) => ({ ...patron, favours: patron.favours.filter((row) => kinds.includes(row.kind)) }));
  return { ...world, patrons: { ...world.patrons, patrons } };
}

export function fixedWorld(): World {
  const files = rawData();
  for (const file of ['config.json', 'upkeep.json', 'harbour.json', 'economy.json'] as const) {
    Object.assign(files[file] as Row, FIXED[file]);
  }
  for (const market of (files['economy.json'] as { markets: Row[] }).markets) {
    market['sells'] = SOURCES[market['good'] as string]!.split(' ').includes(market['port'] as string);
    const fixed = fixedMarkets.find((row) => row.port === market['port'] && row.good === market['good'])!;
    [market['price'], market['stock']] = [fixed.price, fixed.stock];
  }
  files['patrons.json'] = fixedPatrons();
  files['career.json'] = fixedCareer();
  for (const ship of files['ships.json'] as Row[]) Object.assign(ship, FIXED.ships[ship['id'] as string]);
  const result = buildWorld(files);
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return calm(result.world);
}
