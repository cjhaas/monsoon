// Seeded random numbers: the sfc32 generator, seeded through splitmix32.
// The whole generator state is four unsigned 32-bit integers kept in the game state;
// drawing a number changes them in place.

export interface RandomState {
  a: number;
  b: number;
  c: number;
  d: number;
}

const TWO_TO_32 = 0x1_0000_0000;
const WARM_UP_DRAWS = 12;

export function seedRandom(seed: number): RandomState {
  if (!Number.isInteger(seed) || seed < 0 || seed >= TWO_TO_32) {
    throw new RangeError(`Seed must be a whole number from 0 to ${TWO_TO_32 - 1}: ${seed}`);
  }
  let x = seed;
  const splitmix32 = (): number => {
    x = (x + 0x9e3779b9) | 0;
    let z = x ^ (x >>> 16);
    z = Math.imul(z, 0x21f0aaad);
    z ^= z >>> 15;
    z = Math.imul(z, 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };
  const random = { a: splitmix32(), b: splitmix32(), c: splitmix32(), d: splitmix32() };
  for (let i = 0; i < WARM_UP_DRAWS; i += 1) nextUint32(random);
  return random;
}

/** A whole number from 0 to 2^32 - 1. */
export function nextUint32(random: RandomState): number {
  const { a, b, c, d } = random;
  const result = (a + b + d) >>> 0;
  random.d = (d + 1) >>> 0;
  random.a = (b ^ (b >>> 9)) >>> 0;
  random.b = (c + (c << 3)) >>> 0;
  random.c = (((c << 21) | (c >>> 11)) + result) >>> 0;
  return result;
}

/** A number from 0 up to, but not including, 1. */
export function nextFraction(random: RandomState): number {
  return nextUint32(random) / TWO_TO_32;
}

/** A whole number from `min` to `max`, both included, without modulo bias. */
export function nextInt(random: RandomState, min: number, max: number): number {
  const count = max - min + 1;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || count < 1 || count > TWO_TO_32) {
    throw new RangeError(`Bad range for a random whole number: ${min} to ${max}`);
  }
  const limit = TWO_TO_32 - (TWO_TO_32 % count);
  let value = nextUint32(random);
  while (value >= limit) value = nextUint32(random);
  return min + (value % count);
}
