/** Russian text helpers shared by the session, the UI and the task generators (the modules do not import ui). */

export const NBSP = ' ';
export const MINUS = '−';

/**
 * Russian noun form for n: plural(n, 'задача', 'задачи', 'задач'). After a fractional number the noun takes the «two»
 * form: «1,5 дюжины», «2,5 часа», «33 1/3 процента».
 */
export function plural(n: number, one: string, few: string, many: string): string {
  if (!Number.isInteger(n)) return few;
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}

/** An integer in Russian notation: the sign «−», digits in groups of three joined by NBSP from 10 000 on. */
export function ruInt(n: number): string {
  if (!Number.isSafeInteger(n)) throw new RangeError(`ruInt: ${String(n)} is not a safe integer`);
  const abs = Math.abs(n);
  const digits = String(abs);
  const body = abs >= 10_000 ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP) : digits;
  return n < 0 ? MINUS + body : body;
}

/**
 * A number keeps its unit on its line: the space between a number and «мс», «с», «%» or «мин» becomes a no-break
 * space, and so do the spaces around an arrow before a number («39 → 29 с»). For rendering only (A-R22): the strings
 * the session builds keep plain spaces.
 */
export function noBreakUnits(text: string): string {
  return text.replace(/(\d) (?=(?:мс|с|%|мин)(?!\p{L}))/gu, `$1${NBSP}`).replace(/ → (?=[+−]?\d)/g, `${NBSP}→${NBSP}`);
}
