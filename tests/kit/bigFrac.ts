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
