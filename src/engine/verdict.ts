import { median } from './stats';

/**
 * The key number of a result against the user's own «обычно» (spec §7.2): how the number is rounded for the card, what
 * «обычно» is, the tolerance of «как обычно» and the verdict. The verdict compares the numbers as shown (rule 2 §7.12).
 */

/** «Обычно» is the median of at most this many earlier results… */
export const USUAL_UNITS = 8;
/** …started at most this many days before the current one. */
export const USUAL_DAYS = 60;

export type VerdictId = 'better' | 'usual' | 'worse' | 'first';
/**
 * speed_ms — a median RT (the six reaction exercises, their long runs and boosted ones); miss_ms — «Поймай момент», the
 * mean miss; table_s — a table time in seconds; memory_percent — positions right; set_correct — tasks right of a set.
 */
export type KeyKind = 'speed_ms' | 'miss_ms' | 'table_s' | 'memory_percent' | 'set_correct';

const DAY_MS = 86_400_000;
/** From a minute on a time is shown in whole seconds («1 мин 32 с»); below it to a tenth («38,4 с»). */
const MINUTE_S = 60;
const HIGHER_IS_BETTER: ReadonlySet<KeyKind> = new Set<KeyKind>(['memory_percent', 'set_correct']);

/** More is better for positions right and tasks right; less is better for times and misses. */
export function higherIsBetter(kind: KeyKind): boolean {
  return HIGHER_IS_BETTER.has(kind);
}

/**
 * Shown numbers are whole or tenths and levels move in halves: a difference a hair off in floating point is the exact
 * one when it is compared within EPS.
 */
export const EPS = 1e-9;

/** Rounded to a whole number (half up); never -0. */
export const whole = (x: number): number => Math.round(x) + 0;
/** Rounded to a tenth as a fixed one-decimal text shows it. */
const tenth = (x: number): number => Number(x.toFixed(1)) + 0;

/** The number as the card shows it (§7.2): whole ms, whole %, whole tasks; times to 0,1 s below a minute, whole seconds from it. */
export function shownValue(kind: KeyKind, value: number): number {
  if (kind !== 'table_s') return whole(value);
  const t = tenth(value);
  return t < MINUTE_S ? t : whole(value);
}

/**
 * «Обычно» at `at` (§7.2): the median of the last USUAL_UNITS values dated before `at` and not earlier than USUAL_DAYS
 * before it; values without a number are skipped. One is enough; none (or an unreadable `at`) — null. Earlier results of
 * the same day count. Not rounded: the caller rounds it as its number (shownValue).
 */
export function usualOf(past: readonly { at: string; value: number | null }[], at: string): number | null {
  const end = Date.parse(at);
  if (Number.isNaN(end)) return null;
  const start = end - USUAL_DAYS * DAY_MS;
  const inWindow = past
    .flatMap((p) => {
      const t = Date.parse(p.at);
      return p.value !== null && t >= start && t < end ? [{ t, value: p.value }] : [];
    })
    .sort((a, b) => a.t - b.t);
  const last = inWindow.slice(-USUAL_UNITS);
  return last.length === 0 ? null : median(last.map((p) => p.value));
}

/** How far from «обычно» is still «как обычно» (§7.2); `n` — the tasks of the current set (required for set_correct). */
export function toleranceOf(kind: KeyKind, usual: number, n?: number): number {
  switch (kind) {
    case 'speed_ms':
      return Math.max(10, 0.04 * usual);
    case 'miss_ms':
      return Math.max(5, 0.1 * usual);
    case 'table_s':
      return Math.max(2, 0.05 * usual);
    case 'memory_percent':
      return 5;
    case 'set_correct':
      if (n === undefined) throw new RangeError('toleranceOf: a set needs its number of tasks');
      return Math.max(1, Math.round(0.1 * n));
  }
}

/** The verdict (§7.2): `first` without «обычно»; otherwise the shown number against the shown «обычно» and its tolerance. */
export function verdictOf(kind: KeyKind, value: number, usual: number | null, n?: number): VerdictId {
  if (usual === null) return 'first';
  const v = shownValue(kind, value);
  const u = shownValue(kind, usual);
  const gain = higherIsBetter(kind) ? v - u : u - v;
  if (Math.abs(gain) <= toleranceOf(kind, u, n) + EPS) return 'usual';
  return gain > 0 ? 'better' : 'worse';
}
