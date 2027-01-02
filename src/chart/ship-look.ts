// Which of a ship's drawings is shown, and to which side her sails belly. Reckoned from what
// the rules say of the ship and the wind; nothing of it is saved.

import { slowArc, type GameState, type Wind, type World } from '../sim/index.ts';
import { SHIP_ART, type ShipArt, type ShipShape } from './ship-art.ts';

export type Sails = keyof ShipArt['sails'];
export type Side = 'port' | 'starboard';

export interface ShipLook { type: string; sails: Sails; side: Side }

const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * Furled when hove to, lying in a port or settlement, or caught; slack when under way on a
 * heading inside the red arc; full otherwise.
 */
export function sailsOf(world: World, state: GameState, heading: number, wind: Wind): Sails {
  if (state.meetings.caughtBy !== null || (state.course === null && state.heading === null)) return 'furled';
  const arc = slowArc(world, state.ship, wind, world.chart.sailingView.slowArcShare);
  return arc !== null && apart(heading, arc.middle) <= arc.half ? 'slack' : 'full';
}

/**
 * The side the sails belly to: away from the wind. With the wind within the margin of dead
 * astern or dead ahead, or calm, they stay where they were; with no side yet, the plain rule.
 */
export function sideOf(heading: number, wind: Wind, margin: number, last: Side | undefined): Side {
  if (wind.name === 'calm') return last ?? 'starboard';
  // Where the wind comes from, clockwise from the bow: under 180 it is on the starboard side.
  const from = (((wind.toward + 180 - heading) % 360) + 360) % 360;
  const nearly = Math.min(from, 360 - from) < margin || Math.abs(from - 180) < margin;
  if (nearly && last !== undefined) return last;
  return from > 0 && from < 180 ? 'port' : 'starboard';
}

/** What is drawn, from the bottom up; the sails alone are turned over for the port side. */
export function shipLayers(look: ShipLook): { shapes: readonly ShipShape[]; mirrored: boolean }[] {
  const art = SHIP_ART[look.type]!;
  return [
    ...(look.sails === 'furled' ? [] : [{ shapes: art.wake, mirrored: false }]),
    { shapes: art.hull, mirrored: false },
    { shapes: art.sails[look.sails], mirrored: look.side === 'port' },
  ];
}

/** The largest reach of any ship, which what lies alongside must stand clear of. */
export const LARGEST_REACH = Math.max(...Object.values(SHIP_ART).map((art) => art.reach));
