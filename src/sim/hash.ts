// A stable hash of plain data: canonical JSON (object keys sorted), then 64-bit FNV-1a
// over the UTF-16 code units, low byte first. Throws on anything that JSON would not
// keep exactly, so it also guards the "game state is plain data" rule.

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`Not plain data: ${value}`);
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    // Array.from visits holes too, so a sparse array is refused.
    return `[${Array.from(value, canonicalJson).join(',')}]`;
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  throw new TypeError(`Not plain data: ${Object.prototype.toString.call(value)}`);
}

/** Throws where `canonicalJson` would, without building the text. */
export function assertPlain(value: unknown): void {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`Not plain data: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) assertPlain(value[i]);
    return;
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const record = value as Record<string, unknown>;
    for (const key in record) assertPlain(record[key]);
    return;
  }
  throw new TypeError(`Not plain data: ${Object.prototype.toString.call(value)}`);
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;

export function hashState(value: unknown): string {
  const text = canonicalJson(value);
  let hash = FNV_OFFSET;
  const addByte = (byte: number): void => {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV_PRIME);
  };
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    addByte(code & 0xff);
    addByte(code >>> 8);
  }
  return hash.toString(16).padStart(16, '0');
}
