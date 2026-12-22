// Where the chart is looked at from. Plain equal degrees: as many pixels to a degree
// east as to a degree north. Pixels here are stage pixels within the map area.

import type { Position } from '../sim/index.ts';

export const MAP_WIDTH = 1424;
export const MAP_HEIGHT = 1080;

export interface View {
  /** The longitude at the left edge and the latitude at the top. */
  lon0: number;
  latTop: number;
  ppd: number;
}

export interface Limits {
  bounds: { west: number; east: number; north: number; south: number };
  maxPixelsPerDegree: number;
}

export interface Pixel {
  x: number;
  y: number;
}

export function project(view: View, { longitude, latitude }: Position): Pixel {
  return { x: (longitude - view.lon0) * view.ppd, y: (view.latTop - latitude) * view.ppd };
}

export function unproject(view: View, { x, y }: Pixel): Position {
  return { longitude: view.lon0 + x / view.ppd, latitude: view.latTop - y / view.ppd };
}

/** The scale at which the map area just fits inside the bounds. */
export function minPixelsPerDegree({ bounds }: Limits): number {
  return Math.max(MAP_WIDTH / (bounds.east - bounds.west), MAP_HEIGHT / (bounds.north - bounds.south));
}

const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The nearest view that shows nothing outside the bounds. */
export function clampView(limits: Limits, view: View): View {
  const { bounds } = limits;
  const least = minPixelsPerDegree(limits);
  const ppd = between(view.ppd, least, Math.max(least, limits.maxPixelsPerDegree));
  return {
    ppd,
    lon0: between(view.lon0, bounds.west, bounds.east - MAP_WIDTH / ppd),
    latTop: between(view.latTop, bounds.south + MAP_HEIGHT / ppd, bounds.north),
  };
}

export function wholeView(limits: Limits): View {
  return clampView(limits, { lon0: limits.bounds.west, latTop: limits.bounds.north, ppd: 0 });
}

/** Zooms by `factor`, keeping the point under `at` where it is, as far as the bounds allow. */
export function zoomAt(limits: Limits, view: View, at: Pixel, factor: number): View {
  const held = unproject(view, at);
  const { ppd } = clampView(limits, { ...view, ppd: view.ppd * factor });
  return clampView(limits, { ppd, lon0: held.longitude - at.x / ppd, latTop: held.latitude + at.y / ppd });
}

/** Moves the picture by so many pixels, as a drag does: positive is right and down. */
export function panBy(limits: Limits, view: View, dx: number, dy: number): View {
  return clampView(limits, { ...view, lon0: view.lon0 - dx / view.ppd, latTop: view.latTop + dy / view.ppd });
}
