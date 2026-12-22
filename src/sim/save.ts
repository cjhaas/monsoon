// The save format: a game to text and back. No files here: see src/shell/save-store.ts.
//
// The text is JSON: { format, version, summary, state, checksum }. The checksum covers
// version, summary and state as written, so it is checked before any migration.

import { z } from 'zod';
import { canonicalJson, hashState } from './hash.ts';
import { checkInvariants } from './invariants.ts';
import { gameStateSchema, summarySchema, type SaveSummary } from './save-schema.ts';
import { dayNumber, type GameState } from './state.ts';
import type { World } from './world.ts';

export const SAVE_FORMAT = 'monsoon-save';
/** Raise this, and add a step to MIGRATIONS, whenever the shape of a save changes. */
export const SAVE_VERSION = 2;

/** The parts of a save that a step between versions may change. */
export interface SaveBody {
  summary: unknown;
  state: unknown;
}

/** By the version a step upgrades from. */
export type Migrations = Readonly<Record<number, (body: SaveBody) => SaveBody>>;

export const MIGRATIONS: Migrations = {
  // 2: the ledger notes the day each visit began. The nearest a version 1 save holds is
  // the day the port was last seen.
  1: ({ summary, state }) => {
    const old = state as { ledger: Record<string, { day: number }> };
    const ledger = Object.fromEntries(Object.entries(old.ledger).map(([port, entry]) => [port, { ...entry, arrived: entry.day }]));
    return { summary, state: { ...old, ledger } };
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
  checksum: z.string(),
});

export function toSave(world: World, state: GameState): string {
  const summary: SaveSummary = {
    port: state.place.kind === 'port' ? state.place.port : null,
    day: dayNumber(state, world),
    silver: state.silver,
  };
  const body = { version: SAVE_VERSION, summary, state };
  // Not canonicalJson for the file itself: it would reorder the keys of the loaded game.
  return JSON.stringify({ format: SAVE_FORMAT, ...body, checksum: hashState(body) });
}

/** The checks that need no world: the text, the format, the version and the checksum. */
function openSave(text: string, migrations: Migrations, currentVersion: number): { ok: true; body: SaveBody } | Refusal {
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
  const { version, summary, state, checksum } = envelope.data;
  // canonicalJson throws on a number too large to hold, which JSON.parse lets through.
  if (hashState({ version, summary, state }) !== checksum) {
    return refuse('This save is damaged: its contents do not match its checksum.');
  }
  let body: SaveBody = { summary, state };
  for (let from = version; from < currentVersion; from += 1) {
    const step = migrations[from];
    if (step === undefined) return refuse(`This game can no longer read a save of version ${version}.`);
    body = step(body);
  }
  return { ok: true, body };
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
    const opened = openSave(text, migrations, currentVersion);
    if (!opened.ok) return opened;
    const summary = summarySchema.safeParse(opened.body.summary);
    if (!summary.success) return refuse(`This save is damaged (${firstIssue(summary.error, 'summary')}).`);
    return { ok: true as const, summary: summary.data };
  });
}

/** Never throws. */
export function fromSave(
  world: World,
  text: string,
  migrations: Migrations = MIGRATIONS,
  currentVersion: number = SAVE_VERSION,
): { ok: true; state: GameState } | Refusal {
  return guarded(() => {
    const opened = openSave(text, migrations, currentVersion);
    if (!opened.ok) return opened;
    const parsed = gameStateSchema.safeParse(opened.body.state);
    if (!parsed.success) {
      return refuse(`This save holds a game that cannot be used (${firstIssue(parsed.error, 'state')}).`);
    }
    const state: GameState = parsed.data;
    const problems = checkInvariants(world, state);
    if (problems.length > 0) return refuse(`This save holds a game that breaks the rules. ${problems[0]}`);
    return { ok: true as const, state };
  });
}
