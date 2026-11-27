/**
 * Exact rational arithmetic for task answers. Every result is computed in BigInt and reduced; a numerator or a
 * denominator beyond ±(2^53 − 1) is a RangeError, never a rounded number.
 */
import { MINUS, ruInt } from '../../engine/text';
import type { AnswerForm, Rational } from './types';

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

/** n/d reduced, with the sign on the numerator; RangeError for a zero denominator or an unsafe result. */
function reduce(n: bigint, d: bigint): Rational {
  if (d === 0n) throw new RangeError('rational: zero denominator');
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(n < 0n ? -n : n, sign * d);
  const rn = Number((sign * n) / g);
  const rd = Number((sign * d) / g);
  if (!Number.isSafeInteger(rn) || !Number.isSafeInteger(rd)) {
    throw new RangeError(`rational: ${String(sign * n)}/${String(sign * d)} is beyond safe integers`);
  }
  return { n: rn, d: rd };
}

/** n/d in lowest terms with d > 0; RangeError when d = 0 or n, d are not safe integers. */
export function rat(n: number, d = 1): Rational {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) {
    throw new RangeError(`rat: ${String(n)}/${String(d)} needs safe integers`);
  }
  return reduce(BigInt(n), BigInt(d));
}

const big = (r: Rational): [bigint, bigint] => [BigInt(r.n), BigInt(r.d)];

export function ratAdd(a: Rational, b: Rational): Rational {
  const [an, ad] = big(a);
  const [bn, bd] = big(b);
  return reduce(an * bd + bn * ad, ad * bd);
}

export function ratSub(a: Rational, b: Rational): Rational {
  const [an, ad] = big(a);
  const [bn, bd] = big(b);
  return reduce(an * bd - bn * ad, ad * bd);
}

export function ratMul(a: Rational, b: Rational): Rational {
  const [an, ad] = big(a);
  const [bn, bd] = big(b);
  return reduce(an * bn, ad * bd);
}

/** a / b; RangeError when b = 0. */
export function ratDiv(a: Rational, b: Rational): Rational {
  const [an, ad] = big(a);
  const [bn, bd] = big(b);
  return reduce(an * bd, ad * bn);
}

/** −1, 0 or 1 by cross-multiplication in BigInt (exact for any safe numerators and denominators). */
export function ratCmp(a: Rational, b: Rational): -1 | 0 | 1 {
  const [an, ad] = big(a);
  const [bn, bd] = big(b);
  const left = an * bd;
  const right = bn * ad;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function ratEq(a: Rational, b: Rational): boolean {
  return ratCmp(a, b) === 0;
}

/** digits / 10^scale: ratOfDec(25, 1) is 2,5. RangeError when 10^scale is not a safe integer (scale < 0 or > 15). */
export function ratOfDec(digits: number, scale: number): Rational {
  return rat(digits, 10 ** scale);
}

/** The number of places of the finite decimal notation of r (0 for an integer); null when the decimal repeats. */
export function decPlaces(r: Rational): number | null {
  // A hand-made {n, d: 0} would loop forever below.
  if (r.d < 1) throw new RangeError(`decPlaces: denominator ${String(r.d)} is not positive`);
  let d = r.d;
  let twos = 0;
  let fives = 0;
  while (d % 2 === 0) {
    d /= 2;
    twos += 1;
  }
  while (d % 5 === 0) {
    d /= 5;
    fives += 1;
  }
  return d === 1 ? Math.max(twos, fives) : null;
}

function defaultForm(r: Rational): AnswerForm {
  if (r.d === 1) return 'integer';
  if (decPlaces(r) !== null) return 'decimal';
  return Math.abs(r.n) > r.d ? 'mixed' : 'fraction';
}

/** |r| as a decimal with exactly `places` places (the exact number of places when null). */
function decimalBody(r: Rational, places: number | null): string {
  const exact = decPlaces(r);
  if (exact === null || (places !== null && places < exact)) {
    throw new RangeError(`fmt: ${String(r.n)}/${String(r.d)} has no decimal notation with ${String(places)} places`);
  }
  const p = places ?? exact;
  const digits = ((BigInt(Math.abs(r.n)) * 10n ** BigInt(p)) / BigInt(r.d)).toString().padStart(p + 1, '0');
  const whole = ruInt(Number(digits.slice(0, digits.length - p)));
  return p === 0 ? whole : `${whole},${digits.slice(digits.length - p)}`;
}

/**
 * Russian notation for the screen and the task text: «−3», «2,5», «3/4», «1 3/4», «12 500». The default form: an
 * integer → 'integer', a finite decimal → 'decimal', otherwise |r| > 1 → 'mixed', else 'fraction'.
 * - An integer value is written as an integer in every form (as «15,00» in 'decimal' with 2 places); a mixed number
 *   below one is a plain fraction.
 * - `places` applies to 'decimal' only: exactly that many places («15,00»).
 * - Digits are grouped by three (NBSP) from 10 000 in integers and in the whole part of decimals only: the parts of
 *   fractions and mixed numbers stay ungrouped, so every result reads back with parseNumber — as long as it stays
 *   within the parser's limits of 12 digits and 16 characters. fmt does not enforce them: generators keep their
 *   answers inside, and their tests (G6, G8) catch a violation.
 * - A form the value cannot be written in exactly (2,5 as 'integer', 1/3 as 'decimal', 14,291 with 2 places) is a
 *   RangeError.
 */
export function fmt(r: Rational, form: AnswerForm = defaultForm(r), places: number | null = null): string {
  const sign = r.n < 0 ? MINUS : '';
  const abs = Math.abs(r.n);
  if (form === 'decimal') return sign + decimalBody(r, places);
  if (r.d === 1) return sign + ruInt(abs);
  if (form === 'integer') throw new RangeError(`fmt: ${String(r.n)}/${String(r.d)} is not an integer`);
  const rest = abs % r.d;
  const whole = (abs - rest) / r.d;
  if (form === 'mixed' && whole > 0) return `${sign}${String(whole)} ${String(rest)}/${String(r.d)}`;
  return `${sign}${String(abs)}/${String(r.d)}`;
}
