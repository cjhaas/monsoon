// The parts the port's screens are built from. Each returns elements and changes nothing.

import { barGeometry, coveredEnds } from './bar-geometry.ts';
import { button, element } from './dom.ts';
import { emblem, type EmblemName } from './emblems.ts';

// --- Tile ---

export type TileOptions = {
  label: string;
  figure: string;
  note?: string;
  /** The id of the figure. */
  id?: string;
} & (
  /** A ⚠ sign and the warning color. Light tiles only: the color cannot be read on lapis. */
  | { onLapis?: false; warning?: boolean }
  /** For use on the lapis side panel. */
  | { onLapis: true; warning?: never }
);

export function tile(options: TileOptions): HTMLDivElement {
  const classes = ['tile', ...(options.onLapis ? ['on-lapis'] : []), ...(options.warning ? ['warns'] : [])];
  const figure = { className: 'tile-figure', text: options.warning ? `⚠ ${options.figure}` : options.figure };
  return element(
    'div',
    { className: classes.join(' ') },
    element('p', { className: 'caps-label', text: options.label }),
    element('p', options.id === undefined ? figure : { ...figure, id: options.id }),
    ...(options.note === undefined ? [] : [element('p', { className: 'tile-note', text: options.note })]),
  );
}

// --- Bar ---

/** The least room between two labels under a bar, in stage pixels. */
const LABEL_GAP = 12;

/** Leaves out an end label that the mark's label would lie on, once the labels have a size. */
function keepLabelsApart(row: HTMLElement, mark: HTMLElement, fraction: number, start?: HTMLElement, end?: HTMLElement): void {
  new ResizeObserver(() => {
    const whole = row.offsetWidth;
    if (whole === 0) return;
    // Shown again first: a label left out has no width to measure.
    if (start) start.hidden = false;
    if (end) end.hidden = false;
    const share = (label?: HTMLElement) => (label ? label.offsetWidth / whole : 0);
    const covered = coveredEnds(fraction, { start: share(start), mark: share(mark), end: share(end) }, LABEL_GAP / whole);
    if (start) start.hidden = covered.start;
    if (end) end.hidden = covered.end;
  }).observe(mark);
}

export type BarFill = 'lapis' | 'gold' | 'hull' | 'sea' | 'secondary';

export interface BarOptions {
  /** What the bar is, for a screen reader. */
  name: string;
  whole: number;
  parts: readonly { name: string; value: number; fill: BarFill }[];
  /** With `unseen`, the label is not written under the bar: a screen reader still hears it. */
  mark?: { value: number; label: string; unseen?: boolean };
  ends?: { start: string; end: string };
  /** Names each part with its number under the bar; `rest` names what is not filled. */
  legend?: { rest?: string };
  /**
   * A hatched stretch for what a trade being considered would do: `buy` takes `units` of the
   * room after the parts, `sell` frees them from the end of the part numbered `part`. `after`
   * is said in the legend behind what is now free.
   */
  preview?: { way: 'buy' | 'sell'; units: number; part: number; after: string };
}

export function bar(options: BarOptions): HTMLDivElement {
  const { whole, parts, mark, ends, legend, preview } = options;
  const geometry = barGeometry(whole, parts.map((part) => part.value), mark?.value);
  const percent = (fraction: number) => `${fraction * 100}%`;

  const track = element('div', { className: 'bar-track' });
  parts.forEach((part, i) => {
    const drawn = element('span', { className: `bar-part fill-${part.fill}` });
    drawn.dataset['part'] = part.name;
    drawn.style.left = percent(geometry.parts[i]!.start);
    drawn.style.width = percent(geometry.parts[i]!.width);
    track.append(drawn);
  });
  if (preview !== undefined) {
    const drawn = element('span', { className: `bar-preview preview-${preview.way}` });
    const width = preview.units / whole;
    const own = geometry.parts[preview.part]!;
    drawn.style.left = percent(preview.way === 'sell'
      ? own.start + own.width - width
      : Math.max(0, ...geometry.parts.map((each) => each.start + each.width)));
    drawn.style.width = percent(width);
    track.append(drawn);
  }
  const rest = Math.max(0, whole - parts.reduce((sum, part) => sum + part.value, 0));
  const strip = element('div', { className: 'bar-strip' }, track);
  strip.setAttribute('role', 'img');
  const said = [
    ...parts.map((part) => `${part.name} ${part.value}`),
    ...(preview === undefined || legend?.rest === undefined ? [] : [`${legend.rest} ${rest}${preview.after}`]),
    ...(mark === undefined ? [] : [mark.label]),
  ];
  strip.setAttribute('aria-label', `${options.name}: ${said.join(', ')}, of ${whole}`);

  /** Held inside the bar: the further along, the more of it lies to the left of its place. */
  const place = (made: HTMLElement, fraction: number) => {
    made.style.left = percent(fraction);
    made.style.transform = `translateX(-${percent(fraction)})`;
    return made;
  };
  const made = element('div', { className: 'bar' }, strip);
  if (geometry.mark !== null) strip.append(place(element('span', { className: 'bar-mark' }), geometry.mark));
  if ((mark !== undefined && !mark.unseen) || ends !== undefined) {
    const labels = element('div', { className: 'bar-labels' });
    const start = ends && element('span', { className: 'bar-start', text: ends.start });
    const end = ends && element('span', { className: 'bar-end', text: ends.end });
    if (start && end) labels.append(start, end);
    if (mark && !mark.unseen) {
      const label = place(element('span', { className: 'bar-mark-label', text: mark.label }), geometry.mark!);
      labels.append(label);
      if (ends) keepLabelsApart(labels, label, geometry.mark!, start, end);
    }
    made.append(labels);
  }
  if (legend) {
    const entry = (name: string, value: number, fill: string) => element(
      'li',
      {},
      element('span', { className: `bar-swatch ${fill}` }),
      element('span', { text: `${name} ` }),
      element('span', { className: 'bar-number', text: String(value) }),
    );
    const list = element('ul', { className: 'bar-legend' }, ...parts.map((part) => entry(part.name, part.value, `fill-${part.fill}`)));
    if (legend.rest !== undefined) {
      const free = entry(legend.rest, rest, 'fill-none');
      if (preview !== undefined) free.append(element('span', { className: 'bar-after', text: preview.after }));
      list.append(free);
    }
    made.append(list);
  }
  return made;
}

// --- Side panel ---

export interface SidePanelOptions {
  /** An emblem, or a patron's seal. */
  emblem: SVGSVGElement;
  port: string;
  screen: string;
  /** Left out where nothing done on the screen spends a day. */
  date?: string;
  /** Left out where the screen shows the silver beside its business. */
  silver?: string;
  /** More of the place, under the rule. */
  below?: readonly Node[];
}

/**
 * The lapis panel at the left of the stage. A screen mounts it first and then one element of
 * class `side-content`, which takes the room to its right.
 */
export function sidePanel(options: SidePanelOptions): HTMLElement {
  return element(
    'aside',
    { className: 'side-panel' },
    element(
      'div',
      { className: 'side-frame' },
      element(
        'div',
        { className: 'side-inner' },
        options.emblem,
        element('p', { className: 'side-port', text: options.port }),
        element('h2', { text: options.screen }),
        ...(options.date === undefined ? [] : [element('p', { className: 'side-date', id: 'date', text: options.date })]),
        element('div', { className: 'side-rule' }),
        ...(options.silver === undefined ? [] : [tile({ label: 'Silver in hand', figure: options.silver, id: 'silver', onLapis: true })]),
        ...(options.below ?? []),
      ),
    ),
  );
}

// --- Place card ---

export interface PlaceCardOptions {
  name: string;
  emblem: EmblemName;
  note?: string;
  /** Solid lapis, as "Set sail" has. */
  solid?: boolean;
  /** The smaller form, as "Sleep one day" has: the name on one line in the body font. */
  small?: boolean;
}

export function placeCard(options: PlaceCardOptions, onClick: () => void): HTMLButtonElement {
  const classes = ['place', ...(options.solid ? ['solid'] : []), ...(options.small ? ['small-form'] : [])];
  const made = button('', onClick, classes.join(' '));
  made.append(
    emblem(options.emblem, options.small ? 80 : 112),
    element('span', { className: 'place-name', text: options.name }),
    ...(options.note === undefined ? [] : [element('span', { className: 'place-note', text: options.note })]),
  );
  return made;
}

// --- Lines ---

/** A warning. */
export const noticeLine = (text: string) => element('p', { className: 'notice-line', text: `⚠ ${text}` });

/** Why a button is refused. */
export const reasonLine = (text: string) => element('p', { className: 'why-line', text });

/** What a command just did; said aloud by a screen reader when it changes. */
export function resultLine(text: string): HTMLParagraphElement {
  const made = element('p', { className: 'result-line', text });
  made.setAttribute('role', 'status');
  return made;
}

export const quotation = (text: string) => element('blockquote', { className: 'quotation', text: `“${text}”` });
