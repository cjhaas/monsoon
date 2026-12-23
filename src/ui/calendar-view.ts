// The wind calendar: the usual year, drawn from the wind data alone.

import {
  dayNumber, favoursByDeadline, fromDayNumber, MONTH_NAMES, shipPosition, windAt, type GameState, type World,
} from '../sim/index.ts';
import { dueWords } from './audience-words.ts';
import { dayOfYear, monthSpan, spans, STRIP, uncertainty, WIDTH, xOfDay, type Span } from './calendar-geometry.ts';
import { element } from './dom.ts';
import { dayWords } from './sailing-words.ts';
import { dateWords } from './words.ts';

const ROW = 56;
/** With a row for the favours due, every row is closer set, or the screen would not hold it all. */
const CLOSE_ROW = 46;
const HEAD = 104;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>, ...children: (Node | string)[]) {
  const made = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, String(value));
  made.append(...children);
  return made;
}

const label = (x: number, y: number, text: string, className = '', anchor = 'start') =>
  svg('text', { x, y, class: className, 'text-anchor': anchor, 'dominant-baseline': 'middle' }, text);

/** An arrow pointing where the wind blows, heavier the stronger; a calm is a dot. */
function arrow(x: number, y: number, toward: number, level: number): SVGElement {
  if (level === 0) return svg('circle', { cx: x, cy: y, r: 4, class: 'calm' });
  const length = 15 + level * 2;
  return svg(
    'g',
    { transform: `translate(${x} ${y}) rotate(${toward})` },
    svg('line', { x1: 0, y1: length, x2: 0, y2: -length + 8, class: 'arrow', 'stroke-width': level * 2 - 0.5 }),
    svg('path', { d: `M 0 ${-length - 2} L ${-5 - level} ${-length + 10} L ${5 + level} ${-length + 10} Z`, class: 'arrow-head' }),
  );
}

export function calendarView(world: World, state: GameState): HTMLElement {
  const { wind } = world;
  const day = dayNumber(state, world);
  const today = dayOfYear(fromDayNumber(day, world.config.startDate));
  const here = windAt(world, state.seed, shipPosition(world, state), day).region;
  // North-west first: further west and further north both count.
  const order = (polygon: readonly (readonly [number, number])[]) =>
    polygon.reduce((sum, [longitude, latitude]) => sum + longitude - latitude, 0) / polygon.length;
  const regions = [...wind.regions].sort((a, b) => order(a.polygon) - order(b.polygon));
  const due = favoursByDeadline(world, state);
  const rowHeight = due.length > 0 ? CLOSE_ROW : ROW;
  const rows = regions.length + wind.closedZones.length + (due.length > 0 ? 1 : 0);
  const height = HEAD + rows * rowHeight;

  const picture = svg('svg', { width: WIDTH, height, viewBox: `0 0 ${WIDTH} ${height}`, class: 'calendar', role: 'img', 'aria-label': 'The usual winds of the year' });
  picture.append(svg('defs', {}, svg(
    'pattern',
    { id: 'hatch', width: 10, height: 10, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    svg('line', { x1: 0, y1: 0, x2: 0, y2: 10, class: 'hatch' }),
  )));
  const bar = (span: Span, y: number, h: number, className: string, fill?: string) =>
    svg('rect', { x: span.x, y, width: span.width, height: h, class: className, ...(fill ? { fill } : {}) });

  MONTH_NAMES.forEach((name, i) => {
    const span = monthSpan(STRIP, i + 1);
    picture.append(
      label(span.x + span.width / 2, HEAD - 20, name.slice(0, 3), 'month', 'middle'),
      svg('line', { x1: span.x, y1: HEAD, x2: span.x, y2: height, class: 'rule' }),
    );
  });

  regions.forEach((region, row) => {
    const y = HEAD + row * rowHeight;
    const mine = region.id === here;
    const group = svg('g', { id: `region-${region.id}`, class: mine ? 'row here' : 'row' });
    group.append(
      svg('line', { x1: 0, y1: y, x2: WIDTH, y2: y, class: 'rule' }),
      label(8, y + rowHeight / 2, mine ? `▶ ${region.name} (you are here)` : region.name, mine ? 'strong' : ''),
    );
    region.months.forEach(({ toward, strength }, i) => {
      const span = monthSpan(STRIP, i + 1);
      const level = wind.levels.findLastIndex((entry) => strength >= entry.from);
      const mark = arrow(span.x + span.width / 2, y + rowHeight / 2, toward, level);
      mark.append(svg('title', {}, `${region.name}, ${MONTH_NAMES[i]}: ${wind.levels[level]!.name}`));
      group.append(mark);
    });
    picture.append(group);
  });

  wind.closedZones.forEach((zone, i) => {
    const y = HEAD + (regions.length + i) * rowHeight;
    picture.append(
      svg('line', { x1: 0, y1: y, x2: WIDTH, y2: y, class: 'rule' }),
      label(8, y + rowHeight / 2, `${zone.name}: closed`),
    );
    for (const span of spans(STRIP, dayOfYear(zone.closes), dayOfYear(zone.opens))) {
      picture.append(bar(span, y + 12, rowHeight - 24, 'closed'));
    }
    for (const end of [zone.closes, zone.opens]) {
      for (const span of uncertainty(STRIP, end, wind.maxShiftDays)) {
        picture.append(bar(span, y + 6, rowHeight - 12, 'maybe', 'url(#hatch)'));
      }
    }
  });

  // The last day of each favour held, numbered: a mark where the day is known, else hatching
  // over the days it may be. The numbers run above the hatching, so that a span of a day or
  // two is not hidden. Numbers too close to tell apart share a mark.
  const shownAs = (id: string) => world.patrons.patrons.find((patron) => patron.id === id)!.shownAs;
  const notes = due.map(({ favour, due: { last } }, i) => dueWords(world, i + 1, shownAs(favour.patron), last));
  if (due.length > 0) {
    const y = HEAD + (regions.length + wind.closedZones.length) * rowHeight;
    picture.append(svg('line', { x1: 0, y1: y, x2: WIDTH, y2: y, class: 'rule' }), label(8, y + rowHeight / 2, 'Favours due'));
    const ofYear = (at: number) => dayOfYear(fromDayNumber(at, world.config.startDate));
    due.forEach(({ due: { last } }, i) => {
      if (last.earliest === last.latest) return;
      // Each a little lower than the one before, so that where two overlap both ends show.
      for (const span of spans(STRIP, ofYear(last.earliest), ofYear(last.latest) + 1)) {
        const made = bar(span, y + 28 + i * 3, rowHeight - 36, 'maybe due-span', 'url(#hatch)');
        made.append(svg('title', {}, notes[i]!));
        picture.append(made);
      }
    });
    const marks: { x: number; held: number[] }[] = [];
    due.map(({ due: { last } }, i) => ({ i, x: xOfDay(STRIP, ofYear(Math.floor((last.earliest + last.latest) / 2))) }))
      .sort((a, b) => a.x - b.x)
      .forEach(({ i, x }) => {
        const last = marks.at(-1);
        if (last !== undefined && x - last.x < 44) last.held.push(i);
        else marks.push({ x, held: [i] });
      });
    for (const { x, held } of marks) {
      const width = 12 + held.length * 28;
      const left = Math.min(WIDTH - width, Math.max(STRIP.left, x - width / 2));
      // Solid where every day marked is known; outlined where any is not.
      const unsure = held.some((i) => due[i]!.due.last.earliest !== due[i]!.due.last.latest);
      picture.append(svg(
        'g',
        { class: unsure ? 'due unsure' : 'due' },
        svg('title', {}, held.map((i) => notes[i]!).join('; ')),
        svg('rect', { x: left, y: y + 2, width, height: 24, rx: 6 }),
        label(left + width / 2, y + 15, held.map((i) => i + 1).join(', '), 'strong', 'middle'),
      ));
    }
  }

  // The turns run down through the winds.
  for (const [name, date] of [['Spring turn', wind.turns.spring], ['Autumn turn', wind.turns.autumn]] as const) {
    const id = name.split(' ')[0]!.toLowerCase();
    for (const span of uncertainty(STRIP, date, wind.maxShiftDays)) {
      picture.append(svg('rect', { id: `turn-${id}`, x: span.x, y: HEAD, width: span.width, height: regions.length * rowHeight, class: 'turn', fill: 'url(#hatch)' }));
    }
    const x = xOfDay(STRIP, dayOfYear(date));
    picture.append(label(x, 16, name, 'strong', 'middle'), label(x, 46, 'may come early or late', '', 'middle'));
  }

  const x = xOfDay(STRIP, today);
  picture.append(
    svg('line', { id: 'today', x1: x, y1: HEAD - 4, x2: x, y2: height, class: 'today' }),
    label(8, HEAD - 20, `Today: ${dateWords(world, day)}`, 'strong'),
  );

  const key = (level: number, text: string) =>
    element('span', { className: 'key' }, svg('svg', { width: 48, height: 48, class: 'calendar' }, arrow(24, 24, 90, level)), document.createTextNode(text));
  return element(
    'div',
    { className: 'calendar-view' },
    element('h2', { text: 'Wind calendar' }),
    element('p', {
      id: 'calendar-note',
      text: `The usual year. Each year the turns come up to ${dayWords(wind.maxShiftDays)} early or late.`,
    }),
    picture as unknown as HTMLElement,
    element('p', { className: 'legend', text: 'Arrows show where the wind blows, with north up:' },
      ...wind.levels.map((level, i) => key(i, level.name))),
    element('p', { className: 'legend', text: 'Solid bar: the coast is closed. Hatching: when a turn, or a closing or opening, may fall. Upright line: today.' }),
    ...(notes.length === 0 ? [] : [element('p', { id: 'due-list', className: 'legend', text: `Favours due, by number; hatched where the day is not yet known. ${notes.join('. ')}.` })]),
  );
}
