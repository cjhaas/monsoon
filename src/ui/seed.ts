/** The seed in `?seed=N`, which the tests use, or else one drawn at random. */
export function chooseSeed(search: string): number {
  const asked = new URLSearchParams(search).get('seed');
  if (asked !== null && /^\d+$/.test(asked) && Number(asked) <= 0xffff_ffff) return Number(asked);
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
