// Small inline SVG drawings. Their colors are classes in screens.css: the page's content
// security policy refuses style attributes.

export type Shape = readonly [tag: 'circle' | 'path' | 'polygon' | 'rect', className: string, attributes: Record<string, string | number>];

export function svgElement(tag: string, attributes: Record<string, string | number> = {}): SVGElement {
  const made = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, String(value));
  return made;
}

/**
 * A round drawing on dark blue inside a gold ring, `size` pixels across. With no label it is
 * decoration, and hidden from a screen reader.
 */
export function medallion(size: number, shapes: readonly Shape[], label?: string): SVGSVGElement {
  const made = svgElement('svg', { viewBox: '-50 -50 100 100', width: size, height: size, class: 'medallion' }) as SVGSVGElement;
  if (label === undefined) {
    made.setAttribute('aria-hidden', 'true');
  } else {
    made.setAttribute('role', 'img');
    made.setAttribute('aria-label', label);
  }
  const all: readonly Shape[] = [
    ['circle', 'draw-gold', { r: 48 }],
    ['circle', 'draw-field', { r: 43 }],
    ...shapes,
  ];
  made.append(...all.map(([tag, className, attributes]) => svgElement(tag, { ...attributes, class: className })));
  return made;
}
