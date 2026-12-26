// Every pair of text colour and background colour the screens use, by token name.

/** The least contrast a pair may have (WCAG 2, ordinary text). */
export const LEAST_CONTRAST = 4.5;

export const TEXT_PAIRS: readonly (readonly [text: string, background: string])[] = [
  ['ink', 'background'],
  ['ink', 'panel'],
  ['secondary', 'background'],
  ['secondary', 'panel'],
  ['secondary', 'disabled'],
  ['lapis', 'panel'],
  ['lapis', 'background'],
  ['panel', 'lapis'],
  ['warning', 'background'],
  ['warning', 'panel'],
  ['profit', 'background'],
  ['profit', 'panel'],
  ['loss', 'background'],
  ['loss', 'panel'],
  // On the chart: name plates, and the sea names on the water.
  ['panel', 'deep-sea'],
  // On the lapis side panel and the solid place card.
  ['pale-blue', 'lapis'],
  ['bright-gold', 'lapis'],
  // In the box of the large count, and in the row chosen in the market.
  ['ink', 'white'],
  ['lapis', 'white'],
  ['profit', 'white'],
  ['loss', 'white'],
];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
