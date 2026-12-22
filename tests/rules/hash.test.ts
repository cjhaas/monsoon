import { describe, expect, it } from 'vitest';
import { assertPlain, hashState } from '../../src/sim';

describe('state hash', () => {
  it('does not depend on key order', () => {
    expect(hashState({ a: 1, b: { c: [1, 2], d: 'x' } })).toBe(hashState({ b: { d: 'x', c: [1, 2] }, a: 1 }));
  });

  it('does depend on values and array order', () => {
    expect(hashState({ a: [1, 2] })).not.toBe(hashState({ a: [2, 1] }));
    expect(hashState({ a: 1 })).not.toBe(hashState({ a: '1' }));
  });

  it('is 16 hex characters', () => {
    expect(hashState('')).toMatch(/^[0-9a-f]{16}$/);
  });

  it.each([
    ['undefined field', { a: undefined }],
    ['NaN', { a: Number.NaN }],
    ['Infinity', { a: Number.POSITIVE_INFINITY }],
    ['Map', { a: new Map() }],
    ['Set', { a: new Set() }],
    ['class instance', { a: new (class Ship {})() }],
    ['sparse array', { a: new Array(2) }],
  ])('refuses state holding %s', (_name, value) => {
    expect(() => hashState(value)).toThrow(TypeError);
    expect(() => assertPlain(value)).toThrow(TypeError);
  });

  it('passes plain data without building the text', () => {
    expect(() => assertPlain({ a: [1, 'x', true, null, { b: -2.5 }] })).not.toThrow();
    expect(() => assertPlain({ a: [{ b: undefined }] })).toThrow(TypeError);
  });
});
