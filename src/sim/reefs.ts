// Reefs: fixed shoals in data/reefs.json. Each is known once the sea at its middle has been
// within sight, which the seen sea records, so nothing more is kept for it. A course the game
// plots keeps out of every tile a reef touches (routes.ts); a ship holding a heading strikes.

import type { Position } from './grid.ts';
import type { Reef } from './meetings-schema.ts';
import { EARTH_RADIUS_KM } from './routes.ts';
import { positionSeen } from './sight.ts';
import type { GameState } from './state.ts';
import type { World } from './world.ts';

const KM_PER_DEGREE = (EARTH_RADIUS_KM * Math.PI) / 180;
/** A ship stopped at a reef lies this far outside it. */
export const REEF_STANDOFF_KM = 0.05;

export const reefPosition = (reef: Reef): Position => ({ longitude: reef.longitude, latitude: reef.latitude });

export function reefKnown(world: World, state: Pick<GameState, 'seen'>, reef: Reef): boolean {
  return positionSeen(world, state, reefPosition(reef));
}

export function knownReefs(world: World, state: Pick<GameState, 'seen'>): Reef[] {
  return world.reefs.filter((reef) => reefKnown(world, state, reef));
}

/** East and north of the reef's middle, in km, by a flat reckoning good over a reef's width. */
function offset(reef: Reef, at: Position): [number, number] {
  const east = (at.longitude - reef.longitude) * KM_PER_DEGREE * Math.cos((reef.latitude * Math.PI) / 180);
  return [east, (at.latitude - reef.latitude) * KM_PER_DEGREE];
}

export function reefDistanceKm(reef: Reef, at: Position): number {
  return Math.hypot(...offset(reef, at));
}

export interface ReefMet {
  reef: Reef;
  /** The share of the way from `from` to `to` at which the ship stops. */
  share: number;
  /** False when the ship already lay at its edge and only turned toward it: nothing is struck. */
  struck: boolean;
}

/**
 * The first reef a straight run from `from` to `to` runs onto, or null. A ship at a reef's edge
 * may sail any way that takes it no nearer the middle.
 */
export function reefAhead(world: World, from: Position, to: Position): ReefMet | null {
  let first: ReefMet | null = null;
  for (const reef of world.reefs) {
    const [ax, ay] = offset(reef, from);
    const [bx, by] = offset(reef, to);
    const [dx, dy] = [bx - ax, by - ay];
    const edge = reef.radiusKm + REEF_STANDOFF_KM;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    // Nearer the middle at first: the run leads inward.
    const inward = ax * dx + ay * dy < 0;
    let met: ReefMet | null = null;
    if (Math.hypot(ax, ay) <= edge + 1e-6) {
      if (inward) met = { reef, share: 0, struck: false };
    } else if (inward) {
      const a = length * length;
      const b = 2 * (ax * dx + ay * dy);
      const c = ax * ax + ay * ay - edge * edge;
      const inside = b * b - 4 * a * c;
      const share = inside < 0 ? Infinity : (-b - Math.sqrt(inside)) / (2 * a);
      if (share <= 1) met = { reef, share: Math.max(0, share), struck: true };
    }
    if (met !== null && (first === null || met.share < first.share)) first = met;
  }
  return first;
}
