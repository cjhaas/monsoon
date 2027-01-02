// Where a heading leads on the chart, which draws a degree of longitude as long as a degree
// of latitude. Pure, so that it can be tested without a screen; no rule is made here.

import { EARTH_RADIUS_KM, type Position } from '../sim/index.ts';

const RADIANS = Math.PI / 180;

/**
 * The heading to hold from `from` so that the ship's track, a straight line on the chart,
 * runs through `to`.
 */
export function headingTo(from: Position, to: Position): number {
  const east = (to.longitude - from.longitude) * Math.cos(from.latitude * RADIANS);
  const degrees = Math.atan2(east, to.latitude - from.latitude) / RADIANS;
  return ((degrees % 360) + 360) % 360;
}

/** A heading held, as the game keeps it: the latitude is where the ship lay when told. */
export interface Held {
  degrees: number;
  latitude: number;
}

/** The way a heading runs on the chart: degrees of longitude and of latitude, for each other. */
function run({ degrees, latitude }: Held): { east: number; north: number } {
  return { east: Math.sin(degrees * RADIANS) / Math.cos(latitude * RADIANS), north: Math.cos(degrees * RADIANS) };
}

/** The bearing on the chart, clockwise from straight up, at which a heading is drawn. */
export function chartBearing(degrees: number, latitude: number): number {
  const { east, north } = run({ degrees, latitude });
  return ((Math.atan2(east, north) / RADIANS) % 360 + 360) % 360;
}

/** The place `km` along a heading from `from`, as the simulation moves a ship. */
export function pointOnHeading(from: Position, held: Held, km: number): Position {
  const { east, north } = run(held);
  const kmPerUnit = EARTH_RADIUS_KM * RADIANS * Math.hypot(east * Math.cos(from.latitude * RADIANS), north);
  return { longitude: from.longitude + (east * km) / kmPerUnit, latitude: from.latitude + (north * km) / kmPerUnit };
}
