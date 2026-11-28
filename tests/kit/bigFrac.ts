/**
 * Exact fractions on BigInt for the reference functions of generator tests (spec §12.2, G2). Written apart from
 * src/modules/tasks/rational.ts on purpose: a reference must not share arithmetic with the generator it checks.
 * Test-only: not part of the build or the coverage.
 */

/** n/d in lowest terms with d > 0; an integer has d = 1. */
export interface Frac {
  readonly n: bigint;
  readonly d: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  let [x, y] = [a < 0n ? -a : a, b < 0n ? -b : b];
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

function big(x: number | bigint, what: string): bigint {
  if (typeof x === 'bigint') return x;
  if (!Number.isSafeInteger(x)) throw new RangeError(`frac: the ${what} ${String(x)} is not a safe integer`);
  return BigInt(x);
}

function norm(n: bigint, d: bigint): Frac {
  if (d === 0n) throw new RangeError('frac: zero denominator');
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(n, d);
  return { n: (sign * n) / g, d: (sign * d) / g };
}

/** n/d reduced; RangeError for a zero denominator or a number that is not a safe integer. */
export function frac(n: number | bigint, d: number | bigint = 1n): Frac {
  return norm(big(n, 'numerator'), big(d, 'denominator'));
}

/**
 * A decimal read exactly: a number by its shortest decimal notation (1.25 → 5/4), a string with a dot or a comma and
 * «-» or «−» («1,25», «−0.5»). RangeError for a notation with an exponent (1e-7), more than 15 places or no number.
 * frac(1.25) still throws: a reference says when it reads a decimal.
 */
export function fDec(value: number | string): Frac {
  const text = typeof value === 'number' ? String(value) : value.trim().replace('−', '-').replace(',', '.');
  const m = /^(-?)(\d+)(?:\.(\d{1,15}))?$/.exec(text);
  if (m === null) throw new RangeError(`fDec: «${String(value)}» is not a plain decimal`);
  const places = (m[3] ?? '').length;
  const digits = BigInt((m[2] as string) + (m[3] ?? ''));
  return norm(m[1] === '-' ? -digits : digits, 10n ** BigInt(places));
}

export function fAdd(a: Frac, b: Frac): Frac {
  return norm(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function fSub(a: Frac, b: Frac): Frac {
  return norm(a.n * b.d - b.n * a.d, a.d * b.d);
}

export function fMul(a: Frac, b: Frac): Frac {
  return norm(a.n * b.n, a.d * b.d);
}

/** a / b; RangeError when b = 0. */
export function fDiv(a: Frac, b: Frac): Frac {
  if (b.n === 0n) throw new RangeError('fDiv: division by zero');
  return norm(a.n * b.d, a.d * b.n);
}

/** −1, 0 or 1 by cross-multiplication. */
export function fCmp(a: Frac, b: Frac): -1 | 0 | 1 {
  const left = a.n * b.d;
  const right = b.n * a.d;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function fEq(a: Frac, b: Frac): boolean {
  return fCmp(a, b) === 0;
}
