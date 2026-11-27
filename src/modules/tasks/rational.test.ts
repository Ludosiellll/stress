import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import { decPlaces, fmt, rat, ratAdd, ratCmp, ratDiv, ratEq, ratMul, ratOfDec, ratSub } from './rational';
import type { Rational } from './types';

const RUNS = { numRuns: 1000 };

const abs = (x: bigint): bigint => (x < 0n ? -x : x);
const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
const isSafe = (x: bigint): boolean => x >= BigInt(Number.MIN_SAFE_INTEGER) && x <= BigInt(Number.MAX_SAFE_INTEGER);

/** Reference on BigInt, written apart from rational.ts: the reduced fraction n/d, or null when rat() must throw. */
function reference(n: bigint, d: bigint): Rational | null {
  if (d === 0n) return null;
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(abs(n), abs(d));
  const rn = (sign * n) / g;
  const rd = abs(d) / g;
  return isSafe(rn) && isSafe(rd) ? { n: Number(rn), d: Number(rd) } : null;
}

function expectResult(compute: () => Rational, expected: Rational | null): void {
  if (expected === null) expect(compute).toThrow(RangeError);
  else expect(compute()).toEqual(expected);
}

const numerator = fc.oneof(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: -(2 ** 40), max: 2 ** 40 }));
const denominator = fc.oneof(fc.integer({ min: 1, max: 1000 }), fc.integer({ min: 1, max: 2 ** 40 }));
const rational = fc.tuple(numerator, denominator).map(([n, d]) => rat(n, d));

describe('rat', () => {
  it('reduces and puts the sign on the numerator', () => {
    expect(rat(2, 4)).toEqual({ n: 1, d: 2 });
    expect(rat(3, -6)).toEqual({ n: -1, d: 2 });
    expect(rat(-3, -6)).toEqual({ n: 1, d: 2 });
    expect(rat(7)).toEqual({ n: 7, d: 1 });
    expect(rat(12, 4)).toEqual({ n: 3, d: 1 });
  });

  it('writes zero as 0/1 without a negative zero', () => {
    expect(rat(0, -5)).toEqual({ n: 0, d: 1 });
    expect(Object.is(rat(-0).n, 0)).toBe(true);
  });

  it('rejects a zero denominator and numbers that are not safe integers', () => {
    expect(() => rat(1, 0)).toThrow(RangeError);
    expect(() => rat(1.5)).toThrow(RangeError);
    expect(() => rat(1, 0.5)).toThrow(RangeError);
    expect(() => rat(2 ** 53)).toThrow(RangeError);
    expect(() => rat(1, 2 ** 53)).toThrow(RangeError);
    expect(() => rat(Number.NaN)).toThrow(RangeError);
    expect(rat(Number.MAX_SAFE_INTEGER, -1)).toEqual({ n: -Number.MAX_SAFE_INTEGER, d: 1 });
  });

  it('keeps every result in lowest terms with a positive denominator (property)', () => {
    fc.assert(
      fc.property(numerator, denominator, fc.boolean(), (n, d, flip) => {
        expect(rat(n, flip ? -d : d)).toEqual(reference(BigInt(n), BigInt(flip ? -d : d)));
      }),
      RUNS,
    );
  });
});

describe('four operations', () => {
  it('match the BigInt reference, or throw RangeError when the result is not safe (property)', () => {
    fc.assert(
      fc.property(rational, rational, (a, b) => {
        const [an, ad, bn, bd] = [BigInt(a.n), BigInt(a.d), BigInt(b.n), BigInt(b.d)];
        expectResult(() => ratAdd(a, b), reference(an * bd + bn * ad, ad * bd));
        expectResult(() => ratSub(a, b), reference(an * bd - bn * ad, ad * bd));
        expectResult(() => ratMul(a, b), reference(an * bn, ad * bd));
        expectResult(() => ratDiv(a, b), reference(an * bd, ad * bn));
      }),
      RUNS,
    );
  });

  it('work on small examples', () => {
    expect(ratAdd(rat(1, 2), rat(1, 3))).toEqual({ n: 5, d: 6 });
    expect(ratSub(rat(1, 2), rat(1, 2))).toEqual({ n: 0, d: 1 });
    expect(ratMul(rat(-2, 3), rat(3, 4))).toEqual({ n: -1, d: 2 });
    expect(ratDiv(rat(1, 2), rat(-1, 4))).toEqual({ n: -2, d: 1 });
  });

  it('throw RangeError on division by zero and on an unsafe numerator or denominator', () => {
    expect(() => ratDiv(rat(1), rat(0))).toThrow(RangeError);
    expect(() => ratMul(rat(2 ** 30), rat(2 ** 30))).toThrow(RangeError);
    expect(() => ratMul(rat(-(2 ** 30)), rat(2 ** 30))).toThrow(RangeError);
    expect(() => ratMul(rat(1, 2 ** 30), rat(1, 2 ** 30))).toThrow(RangeError);
  });
});

describe('ratCmp and ratEq', () => {
  it('compare exactly, also where floating point cannot tell the numbers apart', () => {
    expect(ratCmp(rat(1, 3), rat(1, 2))).toBe(-1);
    expect(ratCmp(rat(2, 4), rat(1, 2))).toBe(0);
    expect(ratCmp(rat(-1, 3), rat(-1, 2))).toBe(1);
    const big = Number.MAX_SAFE_INTEGER;
    expect(big / (big - 1) === (big - 1) / (big - 2)).toBe(true);
    expect(ratCmp(rat(big, big - 1), rat(big - 1, big - 2))).toBe(-1);
    expect(ratEq(rat(big, big - 1), rat(big - 1, big - 2))).toBe(false);
    expect(ratEq(rat(6, 8), rat(3, 4))).toBe(true);
  });

  it('agree with the sign of the BigInt difference (property)', () => {
    fc.assert(
      fc.property(rational, rational, (a, b) => {
        const diff = BigInt(a.n) * BigInt(b.d) - BigInt(b.n) * BigInt(a.d);
        const sign = diff < 0n ? -1 : diff > 0n ? 1 : 0;
        expect(ratCmp(a, b)).toBe(sign);
        // Antisymmetry as a sum: -sign would be -0 for equal numbers, and toBe tells -0 from 0.
        expect(ratCmp(a, b) + ratCmp(b, a)).toBe(0);
        expect(ratEq(a, b)).toBe(sign === 0);
      }),
      RUNS,
    );
  });
});

describe('ratOfDec and decPlaces', () => {
  it('reads digits / 10^scale', () => {
    expect(ratOfDec(25, 1)).toEqual({ n: 5, d: 2 });
    expect(ratOfDec(-1500, 3)).toEqual({ n: -3, d: 2 });
    expect(ratOfDec(7, 0)).toEqual({ n: 7, d: 1 });
    expect(() => ratOfDec(1, 16)).toThrow(RangeError);
    expect(() => ratOfDec(1, -1)).toThrow(RangeError);
  });

  it('counts the places of a finite decimal and returns null for a repeating one', () => {
    expect(decPlaces(rat(3, 8))).toBe(3);
    expect(decPlaces(rat(1, 3))).toBeNull();
    expect(decPlaces(rat(7))).toBe(0);
    expect(decPlaces(rat(-1, 20))).toBe(2);
    expect(decPlaces(rat(1, 6))).toBeNull();
    expect(() => decPlaces({ n: 1, d: 0 })).toThrow(RangeError);
  });

  it('decPlaces of digits / 10^scale is at most scale (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: -(10 ** 9), max: 10 ** 9 }), fc.integer({ min: 0, max: 6 }), (digits, scale) => {
        const places = decPlaces(ratOfDec(digits, scale));
        expect(places).not.toBeNull();
        expect(places).toBeLessThanOrEqual(scale);
        expect(ratEq(ratOfDec(digits * 10, scale + 1), ratOfDec(digits, scale))).toBe(true);
      }),
      RUNS,
    );
  });
});

describe('fmt', () => {
  it('picks the form by the value', () => {
    expect(fmt(rat(-3))).toBe('−3');
    expect(fmt(rat(5, 2))).toBe('2,5');
    expect(fmt(rat(-1, 20))).toBe('−0,05');
    expect(fmt(rat(100, 3))).toBe('33 1/3');
    expect(fmt(rat(-7, 3))).toBe('−2 1/3');
    expect(fmt(rat(1, 3))).toBe('1/3');
    expect(fmt(rat(-2, 3))).toBe('−2/3');
    expect(fmt(rat(12500))).toBe(`12${NBSP}500`);
    expect(fmt(rat(0))).toBe('0');
  });

  it('writes the requested form', () => {
    expect(fmt(rat(3, 4), 'fraction')).toBe('3/4');
    expect(fmt(rat(7, 4), 'fraction')).toBe('7/4');
    expect(fmt(rat(7, 4), 'mixed')).toBe('1 3/4');
    expect(fmt(rat(-7, 4), 'mixed')).toBe('−1 3/4');
    expect(fmt(rat(3, 4), 'mixed')).toBe('3/4');
    expect(fmt(rat(3, 4), 'decimal')).toBe('0,75');
    expect(fmt(rat(25001, 2), 'decimal')).toBe(`12${NBSP}500,5`);
    expect(fmt(rat(25001, 2), 'mixed')).toBe('12500 1/2');
  });

  it('writes an integer value as an integer in every form', () => {
    expect(fmt(rat(3), 'fraction')).toBe('3');
    expect(fmt(rat(-3), 'mixed')).toBe('−3');
    expect(fmt(rat(3), 'decimal')).toBe('3');
    expect(fmt(rat(12500), 'integer')).toBe(`12${NBSP}500`);
  });

  it('writes exactly `places` decimals', () => {
    expect(fmt(rat(1429, 100), 'decimal', 2)).toBe('14,29');
    expect(fmt(rat(15), 'decimal', 2)).toBe('15,00');
    expect(fmt(rat(5, 2), 'decimal', 3)).toBe('2,500');
    expect(fmt(rat(-5, 2), 'decimal', 1)).toBe('−2,5');
    expect(fmt(rat(15), 'decimal', 0)).toBe('15');
    expect(fmt(rat(5, 2), 'decimal', null)).toBe('2,5');
    expect(fmt(rat(3, 4), 'fraction', 2)).toBe('3/4');
  });

  it('refuses a form the value cannot be written in exactly', () => {
    expect(() => fmt(rat(5, 2), 'integer')).toThrow(RangeError);
    expect(() => fmt(rat(1, 3), 'decimal')).toThrow(RangeError);
    expect(() => fmt(rat(1429, 1000), 'decimal', 2)).toThrow(RangeError);
  });
});
