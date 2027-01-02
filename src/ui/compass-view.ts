// The small compass of the rail: the heading held, where the wind blows, and the red arc of
// headings on which the ship makes poor way. Its colors are classes in screens.css.

import type { Arc, Wind } from '../sim/index.ts';
import { compassLabel } from './sailing-words.ts';
import { svgElement } from './svg.ts';

const RADIANS = Math.PI / 180;

export interface Compass {
  element: SVGSVGElement;
  show(heading: number | null, wind: Pick<Wind, 'name' | 'toward'>, arc: Arc | null): void;
}

/** A place on a circle of radius `r`, at a bearing from straight up. */
const at = (bearing: number, r: number) =>
  `${(Math.sin(bearing * RADIANS) * r).toFixed(2)},${(-Math.cos(bearing * RADIANS) * r).toFixed(2)}`;

export function compassView(size: number): Compass {
  const svg = svgElement('svg', { viewBox: '-116 -116 232 232', width: size, height: size, class: 'rail-compass' }) as SVGSVGElement;
  svg.setAttribute('role', 'img');
  const add = (tag: string, attributes: Record<string, string | number>, into: SVGElement = svg) => {
    const made = svgElement(tag, attributes);
    into.append(made);
    return made;
  };
  add('circle', { r: 112, class: 'compass-face' });
  const arc = add('path', { class: 'compass-arc' });
  for (let bearing = 0; bearing < 360; bearing += 45) {
    add('path', { d: `M${at(bearing, 80)} L${at(bearing, 102)}`, class: 'compass-tick' });
  }
  const wind = add('g', { class: 'compass-wind' });
  // From the side the wind comes, pointing in.
  // It keeps to the rim, beyond the needle's reach, so that both always show.
  add('path', { d: 'M0,-108 L0,-82', class: 'compass-wind-case' }, wind);
  add('path', { d: 'M0,-108 L0,-82', class: 'compass-wind-shaft' }, wind);
  add('path', { d: 'M-20,-87 L0,-55 L20,-87 Z', class: 'compass-wind-head' }, wind);
  const needle = add('g', { class: 'compass-needle' });
  add('path', { d: 'M-13,0 L0,-50 L13,0 Z', class: 'compass-north' }, needle);
  add('path', { d: 'M-13,0 L0,26 L13,0 Z', class: 'compass-tail' }, needle);
  add('circle', { r: 7, class: 'compass-pin' });

  return {
    element: svg,
    show(heading, blowing, slow) {
      svg.setAttribute('aria-label', compassLabel(heading, blowing));
      if (slow === null) arc.setAttribute('d', '');
      else {
        const [from, to] = [slow.middle - slow.half, slow.middle + slow.half];
        arc.setAttribute('d', `M${at(from, 100)} A100,100 0 ${slow.half > 90 ? 1 : 0} 1 ${at(to, 100)}`);
      }
      arc.dataset['middle'] = slow === null ? '' : String(slow.middle);
      arc.dataset['half'] = slow === null ? '' : String(slow.half);
      wind.setAttribute('transform', `rotate(${blowing.toward + 180})`);
      wind.style.display = blowing.name === 'calm' ? 'none' : '';
      needle.setAttribute('transform', `rotate(${heading ?? 0})`);
      needle.style.display = heading === null ? 'none' : '';
    },
  };
}
