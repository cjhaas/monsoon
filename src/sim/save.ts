// The save format: a game to text and back. No files here: see src/shell/save-store.ts.
//
// The text is JSON: { format, version, summary, state, checksum }. The checksum covers
// version, summary and state as written, so it is checked before any migration.

import { z } from 'zod';
import { calendarYear } from './career.ts';
import { UNKNOWN_ORIGIN } from './cargo.ts';
import type { SimEvent } from './events.ts';
import { canStillDeliver, offerFault } from './favours.ts';
import { canonicalJson, hashState } from './hash.ts';
import { checkInvariants } from './invariants.ts';
import { freshMeetings } from './meetings.ts';
import { newStandings, raiseHighestBands } from './patrons.ts';
import { anchorageOf } from './sailing.ts';
import { fitSettlements, freshSettlements } from './settlements.ts';
import { see, unseenSea } from './sight.ts';
import { gameStateSchema, summarySchema, type SaveSummary } from './save-schema.ts';
import { dayNumber, type GameState } from './state.ts';
import { restingMarkets, sellsGood } from './trade.ts';
import type { World } from './world.ts';

export const SAVE_FORMAT = 'monsoon-save';
/** Raise this, and add a step to MIGRATIONS, whenever the shape of a save changes. */
export const SAVE_VERSION = 12;

/** Steps to a day in every save before version 12. */
const OLD_STEPS_PER_DAY = 4;

/** The parts of a save that a step between versions may change. */
export interface SaveBody {
  summary: unknown;
  state: unknown;
}

/**
 * By the version a step upgrades from. The world is null when only the summary is being
 * read, so a step that needs the fixed data then leaves the game as it is.
 */
export type Migrations = Readonly<Record<number, (body: SaveBody, world: World | null) => SaveBody>>;

/** The ports that version 3 added. */
const PORTS_ADDED_IN_3 = ['malindi', 'cochin'];

export const MIGRATIONS: Migrations = {
  // 2: the ledger notes the day each visit began. The nearest a version 1 save holds is
  // the day the port was last seen.
  1: ({ summary, state }) => {
    const old = state as { ledger: Record<string, { day: number }> };
    const ledger = Object.fromEntries(Object.entries(old.ledger).map(([port, entry]) => [port, { ...entry, arrived: entry.day }]));
    return { summary, state: { ...old, ledger } };
  },
  // 3: Malindi and Cochin. An older game finds their markets at their resting stocks.
  2: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { markets: GameState['markets'] };
    const resting = restingMarkets(world);
    const added = Object.fromEntries(PORTS_ADDED_IN_3.map((port) => [port, resting[port]]));
    return { summary, state: { ...old, markets: { ...added, ...old.markets } } };
  },
  // 4: patrons. An older game stands as a stranger to all of them. Each was last called on
  // when the ledger last saw its port, or else it has never been called on.
  3: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { step: number; ledger: Partial<Record<string, { day: number }>> };
    const patrons = newStandings(world, Math.floor(old.step / OLD_STEPS_PER_DAY));
    for (const { id, port } of world.patrons.patrons) {
      const seen = old.ledger[port];
      if (seen !== undefined) patrons[id]!.lastCallDay = seen.day;
    }
    return { summary, state: { ...old, patrons } };
  },
  // 5: favours. None is held or on offer. Version 4 could not say "never called", so a
  // patron whose port the ledger has never seen was never called on.
  4: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { patrons: Record<string, object>; ledger: Partial<Record<string, object>> };
    const none = { offer: null, offerUntil: null, favoursDone: 0, greatFavoursDone: 0, favoursFailed: 0 };
    const unseen = new Set(world.patrons.patrons.filter((patron) => old.ledger[patron.port] === undefined).map((patron) => patron.id));
    const patrons = Object.fromEntries(
      Object.entries(old.patrons).map(([id, entry]) => [id, { ...entry, ...(unseen.has(id) ? { lastCallDay: null } : {}), ...none }]),
    );
    return { summary, state: { ...old, patrons, favours: [], nextFavourId: 1 } };
  },
  // 6: cargo remembers where it was bought, which for cargo already aboard is not known. An
  // offer standing in an older game was drawn by looser rules: it is withdrawn, and the next
  // audience draws afresh.
  5: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { cargo: Record<string, number>; patrons: Record<string, { offer: unknown }> };
    const cargoFrom = Object.fromEntries(
      Object.entries(old.cargo).map(([good, units]) => [good, units > 0 ? { [UNKNOWN_ORIGIN]: units } : {}]),
    );
    const patrons = Object.fromEntries(
      Object.entries(old.patrons).map(([id, entry]) => [id, entry.offer ? { ...entry, offer: null, offerUntil: null } : entry]),
    );
    return { summary, state: { ...old, cargoFrom, patrons } };
  },
  // 7: the other favours. No house is owed anything, and no trade is remembered: the ledger
  // says where the ship has been, not what was bought or sold there.
  6: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { patrons: Record<string, object> };
    const patrons = Object.fromEntries(Object.entries(old.patrons).map(([id, entry]) => [id, { ...entry, debt: 0 }]));
    const lastTradeDay = Object.fromEntries(world.ports.map((port) => [port.id, null]));
    return { summary, state: { ...old, patrons, lastTradeDay } };
  },
  // 8: grants. No title is yet given and no property held. A house's goods already held may
  // be paid for as they could when they were taken on.
  7: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { patrons: Record<string, object>; favours: { kind: string }[] };
    const patrons = Object.fromEntries(
      Object.entries(old.patrons).map(([id, entry]) => [id, { ...entry, title: false, property: [] }]),
    );
    const favours = old.favours.map((favour) =>
      favour.kind === 'houseGoods' ? { ...favour, calledElsewhere: true } : favour);
    return { summary, state: { ...old, patrons, favours } };
  },
  // 9: retirement and the counts of a life. The ledger holds every port ever called at. The
  // voyages made are not known: at least one for each of those ports but the first, and one
  // more for each the ledger has seen on two visits.
  8: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { ledger: Partial<Record<string, { before: unknown }>> };
    const portsCalled = world.ports.map((port) => port.id).filter((id) => old.ledger[id] !== undefined);
    const visits = portsCalled.reduce((sum, id) => sum + (old.ledger[id]!.before === null ? 1 : 2), 0);
    return { summary, state: { ...old, portsCalled, voyages: Math.max(0, visits - 1), retired: null } };
  },
  // 10: steering and sight. No heading is held, and when a ship at sea left port is not
  // known. Seen is what is in sight from where the ship lies and from each port called at.
  9: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { place: GameState['place']; portsCalled: string[] };
    const seen = unseenSea(world.grid);
    if (old.place.kind === 'sea') see(world, seen, old.place.position);
    for (const port of [...old.portsCalled, ...(old.place.kind === 'port' ? [old.place.port] : [])]) {
      see(world, seen, anchorageOf(world, port));
    }
    const departureUnknown = old.place.kind === 'sea';
    return { summary, state: { ...old, heading: null, departed: null, departureUnknown, seen } };
  },
  // 11: settlements. Each has its full stock and wants all it ever takes. Those whose anchorage
  // the seen sea holds are known from it.
  10: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    return { summary, state: { ...(state as object), settlements: freshSettlements(world) } };
  },
  // 12: finer steps and things at sea. The same moment in the same day; nothing is near.
  11: ({ summary, state }, world) => {
    if (world === null) return { summary, state };
    const old = state as { step: number };
    const step = old.step * (world.config.stepsPerDay / OLD_STEPS_PER_DAY);
    return { summary, state: { ...old, step, meetings: freshMeetings() } };
  },
};

type Refusal = { ok: false; reason: string };

const refuse = (reason: string): Refusal => ({ ok: false, reason });

const UNREADABLE = 'This save cannot be read: the file is damaged or cut short.';

const envelopeSchema = z.strictObject({
  format: z.literal(SAVE_FORMAT),
  version: z.int().positive(),
  summary: z.unknown(),
  state: z.unknown(),
  /** Written by a game in which goods have sources. A save without it has its favours looked over. */
  goodsSources: z.literal(true).optional(),
  checksum: z.string(),
});

export function toSave(world: World, state: GameState): string {
  const summary: SaveSummary = {
    port: state.place.kind === 'port' ? state.place.port : null,
    day: dayNumber(state, world),
    silver: state.silver,
    ...(state.retired === null ? {} : { retired: calendarYear(world, state.retired.day) }),
  };
  const body = { version: SAVE_VERSION, summary, state };
  // Not canonicalJson for the file itself: it would reorder the keys of the loaded game.
  // The mark is no part of what the checksum covers: it says which rules wrote the game.
  return JSON.stringify({ format: SAVE_FORMAT, ...body, goodsSources: true, checksum: hashState(body) });
}

/** The checks that need no world: the text, the format, the version and the checksum. */
function openSave(
  world: World | null,
  text: string,
  migrations: Migrations,
  currentVersion: number,
): { ok: true; body: SaveBody; goodsSources: boolean } | Refusal {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return refuse(UNREADABLE);
  }
  const fields = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (fields.format !== SAVE_FORMAT) return refuse('This file is not a Monsoon save.');
  if (typeof fields.version === 'number' && fields.version > currentVersion) {
    return refuse(
      `This save was made by a newer version of the game (save version ${fields.version}; this game reads up to ${currentVersion}).`,
    );
  }
  const envelope = envelopeSchema.safeParse(raw);
  if (!envelope.success) return refuse('This save is damaged: its parts are not those of a save.');
  const { version, summary, state, checksum, goodsSources = false } = envelope.data;
  // canonicalJson throws on a number too large to hold, which JSON.parse lets through.
  if (hashState({ version, summary, state }) !== checksum) {
    return refuse('This save is damaged: its contents do not match its checksum.');
  }
  let body: SaveBody = { summary, state };
  for (let from = version; from < currentVersion; from += 1) {
    const step = migrations[from];
    if (step === undefined) return refuse(`This game can no longer read a save of version ${version}.`);
    body = step(body, world);
  }
  return { ok: true, body, goodsSources };
}

/** Runs `read`, turning anything it throws into a refusal. */
function guarded<T>(read: () => T | Refusal): T | Refusal {
  try {
    return read();
  } catch {
    return refuse(UNREADABLE);
  }
}

function firstIssue(error: z.ZodError, root: string): string {
  const issue = error.issues[0];
  if (issue === undefined) return root;
  const path = [root, ...issue.path.map(String)].join('.');
  return `${path}: ${issue.message}`;
}

/** What a save screen shows of a slot. The checksum is verified; the game itself is not. */
export function readSummary(
  text: string,
  migrations: Migrations = MIGRATIONS,
  currentVersion: number = SAVE_VERSION,
): { ok: true; summary: SaveSummary } | Refusal {
  return guarded(() => {
    const opened = openSave(null, text, migrations, currentVersion);
    if (!opened.ok) return opened;
    const summary = summarySchema.safeParse(opened.body.summary);
    if (!summary.success) return refuse(`This save is damaged (${firstIssue(summary.error, 'summary')}).`);
    return { ok: true as const, summary: summary.data };
  });
}

/**
 * For a game saved before goods had sources. Drops the deliveries held that the rules would not
 * now give, or that can no longer be done in time: nothing is lost or owed by it. Withdraws the
 * offers standing that the rules would not now make, so that the next audience draws afresh. A
 * house\u2019s goods already aboard stay owed. A retired career is only read, and left as it was.
 * One event for each favour held that was dropped.
 */
function withdrawLapsed(world: World, state: GameState): SimEvent[] {
  if (state.retired !== null) return [];
  const patronOf = (id: string) => world.patrons.patrons.find((patron) => patron.id === id)!;
  const events: SimEvent[] = [];
  state.favours = state.favours.filter((favour) => {
    if (favour.kind !== 'deliver') return true;
    const { id, port, shownAs } = patronOf(favour.patron);
    const soldSomewhere = world.ports.some((each) => sellsGood(world, each.id, favour.good));
    if (soldSomewhere && !sellsGood(world, port, favour.good) && canStillDeliver(world, state, favour)) return true;
    events.push({ type: 'favourWithdrawn', patron: id, shownAs });
    return false;
  });
  for (const [id, entry] of Object.entries(state.patrons)) {
    if (entry.offer === null) continue;
    // An offer is taken up in its patron\u2019s port, so it is judged from there.
    const there: GameState = { ...state, place: { kind: 'port', port: patronOf(id).port }, course: null, heading: null };
    if (offerFault(world, there, entry.offer) !== null) Object.assign(entry, { offer: null, offerUntil: null });
  }
  return events;
}

/** Never throws. */
export function fromSave(
  world: World,
  text: string,
  migrations: Migrations = MIGRATIONS,
  currentVersion: number = SAVE_VERSION,
): { ok: true; state: GameState; events: SimEvent[] } | Refusal {
  return guarded(() => {
    const opened = openSave(world, text, migrations, currentVersion);
    if (!opened.ok) return opened;
    const parsed = gameStateSchema.safeParse(opened.body.state);
    if (!parsed.success) {
      return refuse(`This save holds a game that cannot be used (${firstIssue(parsed.error, 'state')}).`);
    }
    const state: GameState = parsed.data;
    raiseHighestBands(world, state);
    fitSettlements(world, state);
    const problems = checkInvariants(world, state);
    if (problems.length > 0) return refuse(`This save holds a game that breaks the rules. ${problems[0]}`);
    if (opened.goodsSources) return { ok: true as const, state, events: [] };
    // A game saved before goods had sources holds stocks of markets tuned otherwise, which
    // today\u2019s prices would read as a shortage or a glut: every market starts again at rest.
    state.markets = restingMarkets(world);
    return { ok: true as const, state, events: withdrawLapsed(world, state) };
  });
}
