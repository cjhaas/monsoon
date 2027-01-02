// The sea chart on the page: three canvases over each other (the map, what moves, and the
// frame), the cached picture of the map, and the pointer and keys that move the view.
// It reads the world and never touches a game.

import type { World } from '../sim/index.ts';
import { loadCoasts, type Coasts } from './coast.ts';
import { MAP_KEYS } from './keys.ts';
import { paintFog, type Fog } from './fog.ts';
import { drawMap, type Picture } from './layers.ts';
import { makeMarks, marksShown, type Mark } from './marks.ts';
import { drawOverlay } from './overlay.ts';
import { CHART_COLOURS } from './palette.ts';
import { CHART_FONTS } from './scene.ts';
import { CACHE_MARGIN, SAILING_CACHE_MARGIN, SETTLE_MS } from './style.ts';
import { clampView, MAP_HEIGHT, MAP_WIDTH, panBy, wholeView, zoomAt, type Pixel, type View } from './view.ts';

const KEY_PAN = 120;
const KEY_ZOOM = 1.4;
const WHEEL_ZOOM = 0.0015;

let coasts: Coasts | undefined;
const marksOf = new WeakMap<World, Mark[]>();

export interface Timings {
  /** Milliseconds for the last drawing of the map layers. */
  build: number;
  /** Milliseconds of work in each frame. */
  frames: number[];
}

export interface Chart {
  view(): View;
  marks(): Mark[];
  timings(): Timings;
  /** True while the picture on screen is the cached one, moved or scaled. */
  settling(): boolean;
  /** Moves the view without stopping to redraw: the map is redrawn a part to a frame. */
  followTo(view: View): void;
  destroy(): void;
}

export interface ChartOptions {
  view?: View;
  onView?: (view: View) => void;
  /** Times each drawing to the end, which slows it; for tests. */
  measure?: boolean;
  /** Called first in every frame, with the milliseconds since the frame before. */
  onFrame?: (elapsed: number) => void;
  /** Draws what moves, over the map: the canvas is clear and scaled to map pixels. */
  paint?: (context: CanvasRenderingContext2D, view: View, coast: Coasts['detailed']) => void;
  /** The stage pixels the map takes; the planning chart's if not said. */
  size?: { width: number; height: number };
  /**
   * A map that only goes where it is told, at any zoom and past the chart's bounds: no drag,
   * wheel or keys, and no ruled frame.
   */
  fixed?: boolean;
  /** What has been seen and where the ship is, for the three looks of the sea. */
  fog?: () => Fog;
  /** Where the pointer is over the map, in map pixels, or null once it has left. */
  onHover?: (at: Pixel | null) => void;
  /** A pointer let go where it went down, in map pixels. */
  onClick?: (at: Pixel) => void;
  /** The pointer began to drag the map. */
  onDrag?: () => void;
}

export function createChart(host: HTMLElement, world: World, options: ChartOptions = {}): Chart {
  const data = world.chart;
  coasts ??= loadCoasts();
  const coast = coasts;
  let marks = marksOf.get(world);
  if (marks === undefined) {
    marks = makeMarks(data, coast.detailed, world.ports);
    marksOf.set(world, marks);
  }
  const allMarks = marks;
  const size = options.size ?? { width: MAP_WIDTH, height: MAP_HEIGHT };
  const fixed = options.fixed ?? false;
  const margins = fixed ? SAILING_CACHE_MARGIN : CACHE_MARGIN;

  const layer = (name: string) => {
    const canvas = document.createElement('canvas');
    canvas.className = 'chart-layer';
    canvas.dataset['layer'] = name;
    host.append(canvas);
    return canvas;
  };
  const map = layer('map');
  // Task 16 draws the ship, the course and the wind here, every frame.
  const moving = layer('moving');
  const top = layer('frame');
  const context = map.getContext('2d', { alpha: false })!;
  const movingContext = moving.getContext('2d')!;
  const picture = () => {
    const canvas = document.createElement('canvas');
    const cut = document.createElement('canvas');
    return { canvas, context: canvas.getContext('2d', { alpha: false })!, cut, cutContext: cut.getContext('2d')! };
  };
  // The map as drawn, and another on which the next is drawn while this one is shown.
  let shown = picture();
  let spare = picture();
  let next: { picture: Picture; parts: Generator<void> } | null = null;

  const held = (to: View) => (fixed ? to : clampView(data, to));
  let view = held(options.view ?? wholeView(data));
  let cached: Picture | undefined;
  let scale = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let last: number | undefined;
  let dirty = false;
  const timings: Timings = { build: 0, frames: [] };
  const finish = (on: CanvasRenderingContext2D) => {
    // Reading a pixel makes the browser finish drawing before the clock is read.
    if (options.measure) on.getImageData(0, 0, 1, 1);
  };

  /** Canvas pixels to a stage pixel, from the size the map has on screen. */
  function backingScale(): number {
    const onScreen = (host.getBoundingClientRect().width / size.width) * window.devicePixelRatio;
    return Math.min(onScreen || 1, data.maxBackingWidth / size.width);
  }

  /** Draws the cached picture where the view now is. */
  function compose(): void {
    dirty = false;
    if (cached === undefined) return;
    const ratio = view.ppd / cached.view.ppd;
    const x = (cached.view.lon0 - view.lon0) * view.ppd;
    const y = (view.latTop - cached.view.latTop) * view.ppd;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    const covers = x <= 0 && y <= 0 && x + cached.width * ratio >= size.width && y + cached.height * ratio >= size.height;
    if (!covers) {
      context.fillStyle = CHART_COLOURS.deepSea;
      context.fillRect(0, 0, size.width, size.height);
    }
    // A map that only follows is copied dot for dot, which costs far less than smoothing it.
    if (fixed && covers && ratio === 1) {
      context.imageSmoothingEnabled = false;
      context.drawImage(
        shown.canvas, Math.round(-x * cached.scale), Math.round(-y * cached.scale), size.width * cached.scale,
        size.height * cached.scale, 0, 0, size.width, size.height,
      );
    } else context.drawImage(shown.canvas, x, y, cached.width * ratio, cached.height * ratio);
  }

  /** The picture to draw for the view: it, and a margin round it for moving into. */
  function plan(): Picture {
    const margin = margins / view.ppd;
    const bounds = fixed ? { west: -Infinity, east: Infinity, north: Infinity, south: -Infinity } : data.bounds;
    const west = Math.max(bounds.west, view.lon0 - margin);
    const north = Math.min(bounds.north, view.latTop + margin);
    const east = Math.min(bounds.east, view.lon0 + size.width / view.ppd + margin);
    const south = Math.max(bounds.south, view.latTop - size.height / view.ppd - margin);
    return {
      view: { lon0: west, latTop: north, ppd: view.ppd },
      width: Math.max(size.width, (east - west) * view.ppd),
      height: Math.max(size.height, (north - south) * view.ppd),
      scale,
    };
  }

  function start(target: Picture, on: ReturnType<typeof picture>): Generator<void> {
    on.canvas.width = on.cut.width = Math.round(target.width * target.scale);
    on.canvas.height = on.cut.height = Math.round(target.height * target.scale);
    const detail = target.view.ppd >= data.detailedCoastFrom ? coast.detailed : coast.coarse;
    return drawMap(on.context, target, detail, marksShown(data, allMarks, target.view.ppd), data.bounds, on.cutContext);
  }

  /** Draws the map layers afresh for the view, all at once. */
  function build(): void {
    clearTimeout(settle);
    settle = undefined;
    next = null;
    const started = performance.now();
    const target = plan();
    const parts = start(target, shown);
    while (!parts.next().done);
    cached = target;
    finish(shown.context);
    timings.build = performance.now() - started;
    compose();
  }

  /** Stage pixels of drawn map left beyond the view on the nearest side that has more to draw. */
  function slack(): number {
    if (cached === undefined) return -1;
    const bounds = fixed ? { west: -Infinity, east: Infinity, north: Infinity, south: -Infinity } : data.bounds;
    const east = view.lon0 + size.width / view.ppd;
    const south = view.latTop - size.height / view.ppd;
    const cachedEast = cached.view.lon0 + cached.width / cached.view.ppd;
    const cachedSouth = cached.view.latTop - cached.height / cached.view.ppd;
    const sides = [
      cached.view.lon0 > bounds.west + 1e-6 ? view.lon0 - cached.view.lon0 : Infinity,
      cached.view.latTop < bounds.north - 1e-6 ? cached.view.latTop - view.latTop : Infinity,
      cachedEast < bounds.east - 1e-6 ? cachedEast - east : Infinity,
      cachedSouth > bounds.south + 1e-6 ? south - cachedSouth : Infinity,
    ];
    return Math.min(...sides) * view.ppd;
  }

  /** One part of the next picture, shown when the last part is done. */
  function prepare(): void {
    if (next === null) return;
    if (!next.parts.next().done) return;
    [shown, spare] = [spare, shown];
    cached = next.picture;
    next = null;
    dirty = true;
  }

  function followTo(to: View): void {
    const next_ = held(to);
    if (next_.lon0 === view.lon0 && next_.latTop === view.latTop && next_.ppd === view.ppd) return;
    view = next_;
    options.onView?.(view);
    dirty = true;
    // A change of zoom is waiting to be drawn sharp, and will draw this too.
    if (settle !== undefined) return;
    if (slack() < 0 && cached?.view.ppd === view.ppd) build();
    else if (next === null && slack() < margins * 0.7) {
      const target = plan();
      next = { picture: target, parts: start(target, spare) };
    }
  }

  function tick(time: number): void {
    frame = requestAnimationFrame(tick);
    const elapsed = last === undefined ? 0 : time - last;
    last = time;
    const started = performance.now();
    options.onFrame?.(elapsed);
    // The screen may have been left from inside its own frame.
    if (listening.signal.aborted) return;
    prepare();
    if (dirty) compose();
    movingContext.setTransform(1, 0, 0, 1, 0, 0);
    movingContext.clearRect(0, 0, moving.width, moving.height);
    movingContext.setTransform(scale, 0, 0, scale, 0, 0);
    if (options.fog && cached) {
      const drawn = cached;
      const ratio = view.ppd / drawn.view.ppd;
      paintFog(movingContext, world, view, size, options.fog(), (on) => {
        // Only the part of the land's picture that is on the map is asked for.
        const x = (view.lon0 - drawn.view.lon0) * view.ppd;
        const y = (drawn.view.latTop - view.latTop) * view.ppd;
        const backing = drawn.scale / ratio;
        on.imageSmoothingEnabled = ratio !== 1;
        on.drawImage(
          shown.cut, Math.round(x * backing), Math.round(y * backing), size.width * backing, size.height * backing,
          0, 0, size.width, size.height,
        );
      });
    }
    options.paint?.(movingContext, view, coast.detailed);
    finish(context);
    finish(movingContext);
    timings.frames.push(performance.now() - started);
    if (timings.frames.length > 600) timings.frames.shift();
  }

  function resize(): void {
    const next = backingScale();
    if (next === scale) return;
    scale = next;
    for (const canvas of [map, moving, top]) {
      canvas.width = Math.round(size.width * scale);
      canvas.height = Math.round(size.height * scale);
    }
    drawOverlay(top.getContext('2d')!, scale, size, !fixed);
    build();
  }

  function moveTo(to: View): void {
    if (to.lon0 === view.lon0 && to.latTop === view.latTop && to.ppd === view.ppd) return;
    view = to;
    options.onView?.(view);
    dirty = true;
    clearTimeout(settle);
    settle = setTimeout(build, SETTLE_MS);
  }

  /** A pointer position in map pixels, whatever the stage is scaled by. */
  function at(event: MouseEvent): Pixel {
    const box = host.getBoundingClientRect();
    return { x: ((event.clientX - box.left) * size.width) / box.width, y: ((event.clientY - box.top) * size.height) / box.height };
  }

  const listening = new AbortController();
  const { signal } = listening;
  // Where the pointer went down and where it last was; a drag once it has gone far enough.
  let drag: { from: Pixel; at: Pixel; moved: boolean } | null = null;
  host.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { from: at(event), at: at(event), moved: false };
    host.setPointerCapture(event.pointerId);
  }, { signal });
  host.addEventListener('pointerleave', () => options.onHover?.(null), { signal });
  host.addEventListener('pointermove', (event) => {
    options.onHover?.(at(event));
    if (drag === null) return;
    const now = at(event);
    if (!drag.moved) {
      if (Math.hypot(now.x - drag.from.x, now.y - drag.from.y) <= data.clickPixels) return;
      drag.moved = true;
      options.onDrag?.();
    }
    if (fixed) return;
    moveTo(panBy(data, view, now.x - drag.at.x, now.y - drag.at.y));
    drag.at = now;
  }, { signal });
  const release = (event: PointerEvent) => {
    if (drag === null) return;
    const { moved } = drag;
    drag = null;
    if (moved) {
      if (settle !== undefined) build();
    } else if (event.type === 'pointerup') options.onClick?.(at(event));
  };
  host.addEventListener('pointerup', release, { signal });
  host.addEventListener('pointercancel', release, { signal });
  if (!fixed) host.addEventListener('wheel', (event) => {
    event.preventDefault();
    moveTo(zoomAt(data, view, at(event), Math.exp(-event.deltaY * WHEEL_ZOOM)));
  }, { signal, passive: false });
  if (!fixed) window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const middle = { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 };
    const moves: Record<keyof typeof MAP_KEYS, () => View> = {
      zoomIn: () => zoomAt(data, view, middle, KEY_ZOOM),
      zoomOut: () => zoomAt(data, view, middle, 1 / KEY_ZOOM),
      left: () => panBy(data, view, KEY_PAN, 0),
      right: () => panBy(data, view, -KEY_PAN, 0),
      up: () => panBy(data, view, 0, KEY_PAN),
      down: () => panBy(data, view, 0, -KEY_PAN),
      whole: () => wholeView(data),
    };
    const asked = (Object.keys(MAP_KEYS) as (keyof typeof MAP_KEYS)[]).find((name) =>
      (MAP_KEYS[name] as readonly string[]).includes(event.key));
    if (asked === undefined) return;
    const move = moves[asked];
    event.preventDefault();
    moveTo(move());
  }, { signal });
  // After the page has scaled the stage to the new window.
  window.addEventListener('resize', () => requestAnimationFrame(resize), { signal });

  options.onView?.(view);
  resize();
  frame = requestAnimationFrame(tick);
  // The names on the chart are drawn right once their fonts have come.
  for (const font of CHART_FONTS) void document.fonts.load(font);

  return {
    view: () => ({ ...view }),
    marks: () => marksShown(data, allMarks, view.ppd),
    timings: () => timings,
    settling: () => settle !== undefined,
    followTo,
    destroy() {
      listening.abort();
      clearTimeout(settle);
      cancelAnimationFrame(frame);
      for (const canvas of [map, moving, top]) canvas.remove();
    },
  };
}
