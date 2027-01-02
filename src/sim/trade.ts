// Prices, buying and selling, how port stocks change from day to day, and the price ledger.
//
// A port's price for a good depends only on its stock. A quantity is priced unit by unit:
// buying at stock s costs buyPrice(s) and leaves s - 1; selling at stock s pays
// sellPrice(s + 1) and leaves s + 1. So buying and then selling back never gains silver.

import { addCargo, takeCargo } from './cargo.ts';
import type { EconomyData, Market } from './economy-schema.ts';
import { standsAt } from './patrons.ts';
import { nextInt } from './random.ts';
import { settlementBuy, settlementBuyRefusal, settlementMostBuyable, settlementSell, settlementSellRefusal } from './settlements.ts';
import type { GameState, PortPrices } from './state.ts';
import { holdFree } from './upkeep.ts';
import type { World } from './world.ts';

// --- The price rule ---

// Drops the binary-fraction error of a product, so that 100 * 1.1 rounds up to 110, not 111.
const exact = (value: number) => Math.round(value * 1e9) / 1e9;

/** The price a port pays at this stock, which must be a whole number of at least 1. */
export function midPrice(rules: EconomyData, market: Pick<Market, 'price' | 'stock'>, stock: number): number {
  const price = Math.round(market.price * (market.stock / stock) ** rules.elasticity);
  const lowest = Math.ceil(exact(market.price * rules.minPriceFactor));
  const highest = Math.floor(exact(market.price * rules.maxPriceFactor));
  return Math.min(highest, Math.max(lowest, price));
}

/** The price a port asks at a stock where it pays `mid`: always more than `mid`. */
export function askingPrice(rules: EconomyData, mid: number): number {
  return Math.max(mid + 1, Math.ceil(exact(mid * (1 + rules.spread))));
}

/**
 * What the captain pays for a unit and is paid for one, at a stock where the port pays `mid`.
 * Trusted by the port's patron, the gap between them is narrowed about its middle: half of
 * what is taken off it goes to each side, an odd silver to the buying side, and what is left
 * is never less than the share set nor less than 1. So the privileged selling price is never
 * above either buying price at the same stock, and no trade and its reverse gains silver,
 * even when the standing changes between them.
 */
export function captainPrices(world: World, mid: number, trusted: boolean): { buy: number; sell: number } {
  const ask = askingPrice(world.economy, mid);
  if (!trusted) return { buy: ask, sell: mid };
  const cut = Math.floor(exact((ask - mid) * (1 - world.patrons.tradeGapFactor)));
  const toSell = Math.floor(cut / 2);
  return { buy: ask - (cut - toSell), sell: mid + toSell };
}

/** Whether the patron of a port trusts the captain enough to narrow the gap there. */
const trustedAt = (world: World, state: GameState, port: string) =>
  standsAt(world, state, port, world.patrons.tradePrivilegeFromBand);

// --- Markets ---

// By port, then good: asked for many times a day, so no key is built to ask.
const tables = new WeakMap<World, Map<string, Map<string, Market>>>();

export function marketOf(world: World, port: string, good: string): Market {
  let table = tables.get(world);
  if (table === undefined) {
    table = new Map();
    for (const market of world.economy.markets) {
      let goods = table.get(market.port);
      if (goods === undefined) table.set(market.port, (goods = new Map()));
      goods.set(market.good, market);
    }
    tables.set(world, table);
  }
  const market = table.get(port)?.get(good);
  if (market === undefined) throw new RangeError(`No market for "${good}" at "${port}"`);
  return market;
}

/** Whether the port sells the good. Every port buys every good. */
export const sellsGood = (world: World, port: string, good: string): boolean => marketOf(world, port, good).sells;

export function stockOf(state: GameState, port: string, good: string): number {
  const stock = state.markets[port]?.[good];
  if (stock === undefined) throw new RangeError(`No stock of "${good}" at "${port}"`);
  return stock;
}

/** Every port's stock at its resting level. */
export function restingMarkets(world: World): GameState['markets'] {
  return Object.fromEntries(
    world.ports.map((port) => [
      port.id,
      Object.fromEntries(world.goods.map((good) => [good.id, marketOf(world, port.id, good.id).stock])),
    ]),
  );
}

function pricesNow(world: World, state: GameState, port: string, good: string): { buy: number; sell: number } {
  const mid = midPrice(world.economy, marketOf(world, port, good), stockOf(state, port, good));
  return captainPrices(world, mid, trustedAt(world, state, port));
}

export function sellPrice(world: World, state: GameState, port: string, good: string): number {
  return pricesNow(world, state, port, good).sell;
}

export function buyPrice(world: World, state: GameState, port: string, good: string): number {
  return pricesNow(world, state, port, good).buy;
}

/** Silver for `quantity` units, leaving at least 1 in the market. */
export function buyCost(world: World, state: GameState, port: string, good: string, quantity: number): number {
  const market = marketOf(world, port, good);
  const stock = stockOf(state, port, good);
  if (quantity >= stock) throw new RangeError(`The market has only ${stock - 1} to sell`);
  const trusted = trustedAt(world, state, port);
  let total = 0;
  for (let unit = 0; unit < quantity; unit += 1) {
    total += captainPrices(world, midPrice(world.economy, market, stock - unit), trusted).buy;
  }
  return total;
}

export function sellIncome(world: World, state: GameState, port: string, good: string, quantity: number): number {
  const market = marketOf(world, port, good);
  const stock = stockOf(state, port, good);
  const trusted = trustedAt(world, state, port);
  let total = 0;
  for (let unit = 1; unit <= quantity; unit += 1) {
    total += captainPrices(world, midPrice(world.economy, market, stock + unit), trusted).sell;
  }
  return total;
}

// --- Commands ---

const knownGood = (world: World, good: string) => world.goods.find((entry) => entry.id === good);

/** The most units `buyRefusal` would let through; 0 when not even one. */
export function mostBuyable(world: World, state: GameState, good: string): number {
  if (state.place.kind === 'settlement') return settlementMostBuyable(world, state, good);
  if (state.place.kind !== 'port' || knownGood(world, good) === undefined) return 0;
  const { port } = state.place;
  const market = marketOf(world, port, good);
  if (!market.sells) return 0;
  const stock = stockOf(state, port, good);
  const space = knownGood(world, good)!.holdSpace;
  const free = holdFree(world, state);
  const trusted = trustedAt(world, state, port);
  let cost = 0;
  let units = 0;
  while (units + 1 < stock && (units + 1) * space <= free) {
    cost += captainPrices(world, midPrice(world.economy, market, stock - units), trusted).buy;
    if (cost > state.silver) break;
    units += 1;
  }
  return units;
}

/** Why buying would be refused, or null if it would be done. */
export function buyRefusal(world: World, state: GameState, good: string, quantity: number): string | null {
  if (state.place.kind === 'settlement') return settlementBuyRefusal(world, state, good, quantity);
  if (state.place.kind !== 'port') return 'The ship is at sea: goods can be bought only in port.';
  const entry = knownGood(world, good);
  if (entry === undefined) return `There is no good called "${good}".`;
  const { port } = state.place;
  if (!sellsGood(world, port, good)) return `This port does not sell ${entry.name.toLowerCase()}.`;
  const onSale = stockOf(state, port, good) - 1;
  if (quantity > onSale) return `The market has only ${onSale} to sell.`;
  if (buyCost(world, state, port, good, quantity) > state.silver) return 'There is not enough silver to buy that.';
  if (quantity * entry.holdSpace > holdFree(world, state)) return 'There is not room in the hold for that.';
  return null;
}

export function sellRefusal(world: World, state: GameState, good: string, quantity: number): string | null {
  if (state.place.kind === 'settlement') return settlementSellRefusal(world, state, good, quantity);
  if (state.place.kind !== 'port') return 'The ship is at sea: goods can be sold only in port.';
  if (knownGood(world, good) === undefined) return `There is no good called "${good}".`;
  const aboard = state.cargo[good] ?? 0;
  if (quantity <= aboard) return null;
  if (aboard === 0) return 'There is none aboard to sell.';
  return aboard === 1 ? 'There is only 1 aboard to sell.' : `There are only ${aboard} aboard to sell.`;
}

/** Takes `quantity` units out of the market (negative: puts them into it). */
function takeStock(state: GameState, port: string, good: string, quantity: number): void {
  const stocks = state.markets[port] as Record<string, number>;
  stocks[good] = stockOf(state, port, good) - quantity;
}

/** Call only when `buyRefusal` gives null. */
export function buyGoods(world: World, state: GameState, good: string, quantity: number): void {
  // No ledger entry and no trade noted: a settlement is no city.
  if (state.place.kind === 'settlement') return settlementBuy(world, state, good, quantity);
  if (state.place.kind !== 'port') return;
  const { port } = state.place;
  state.silver -= buyCost(world, state, port, good, quantity);
  takeStock(state, port, good, quantity);
  addCargo(state, good, port, quantity);
  state.lastTradeDay[port] = today(world, state);
  recordPrices(world, state);
}

/** Call only when `sellRefusal` gives null. */
export function sellGoods(world: World, state: GameState, good: string, quantity: number): void {
  if (state.place.kind === 'settlement') return settlementSell(world, state, good, quantity);
  if (state.place.kind !== 'port') return;
  const { port } = state.place;
  state.silver += sellIncome(world, state, port, good, quantity);
  takeStock(state, port, good, -quantity);
  takeCargo(world, state, good, quantity, { first: port });
  state.lastTradeDay[port] = today(world, state);
  recordPrices(world, state);
}

// --- Day by day ---

/** One day of a stock returning toward its resting level. */
export function recoveredStock(rules: EconomyData, stock: number, resting: number): number {
  const gap = resting - stock;
  if (gap === 0) return stock;
  return stock + Math.sign(gap) * Math.max(1, Math.round(Math.abs(gap) * rules.recoveryPerDay));
}

/** Every port's stocks recover and are then nudged at random. The order of draws is fixed. */
export function marketDayEnd(world: World, state: GameState): void {
  for (const port of world.ports) {
    const stocks = state.markets[port.id] as Record<string, number>;
    for (const good of world.goods) {
      const resting = marketOf(world, port.id, good.id).stock;
      const largest = Math.max(1, Math.round(resting * world.economy.dailyVariation));
      const recovered = recoveredStock(world.economy, stockOf(state, port.id, good.id), resting);
      stocks[good.id] = Math.max(1, recovered + nextInt(state.random, -largest, largest));
    }
  }
}

// --- The ledger ---

function pricesAt(world: World, state: GameState, port: string): PortPrices {
  return Object.fromEntries(
    world.goods.map((good) => {
      // What one unit would fetch is less than the price at this stock: see sellIncome.
      const buy = buyPrice(world, state, port, good.id);
      return [good.id, { buy, sell: sellIncome(world, state, port, good.id, 1) }];
    }),
  );
}

const today = (world: World, state: GameState) => Math.floor(state.step / world.config.stepsPerDay);

/** On reaching a port: what was last seen there becomes `before`, and today's prices are noted. */
export function recordArrival(world: World, state: GameState): void {
  if (state.place.kind !== 'port') return;
  const { port } = state.place;
  const last = state.ledger[port];
  state.ledger[port] = {
    arrived: today(world, state),
    day: today(world, state),
    prices: pricesAt(world, state, port),
    before: last === undefined ? null : { day: last.day, prices: last.prices },
  };
}

/** While in port: brings the present entry up to date and leaves `before` alone. */
export function recordPrices(world: World, state: GameState): void {
  if (state.place.kind !== 'port') return;
  const entry = state.ledger[state.place.port];
  if (entry === undefined) {
    recordArrival(world, state);
    return;
  }
  entry.day = today(world, state);
  entry.prices = pricesAt(world, state, state.place.port);
}
