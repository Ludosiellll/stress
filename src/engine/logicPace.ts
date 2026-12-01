/**
 * Adaptation of «Счёт и логика» (spec §4.2–§4.3): the difficulty the items of a set are asked at and the per-item time
 * limit. The limit shortens only while recent accuracy is 85 % or higher: the pace is a whole number of steps, each
 * multiplies the time by 2^(−1/4) and adds 50 to D_eff. A new exercise starts at PACE_MIN, twice the time, and an
 * accuracy below 70 % takes the pace down to it again (0.5.1, G1).
 */
import { targetDifficulty } from './elo';
import { ITEM_LIMIT_START_MS, itemTimeLimit } from './itemLimit';
import type { LogicExerciseId } from './types';

/** One pace step: time × 2^(−1/4), D_eff + 50. */
export const PACE_STEP_D = 50;
/** The time is never below 0.354 of the base. */
export const PACE_MAX = 6;
/** The start of every exercise and the lowest pace: twice the base time (0.5.1, G1). */
export const PACE_MIN = -4;
/** From this target on the desired pace grows. */
export const PACE_FROM_D = 900;
/** One pace step per 100 of the target: half of the rise goes into the time. */
export const PACE_D_PER_STEP = 100;
export const MIN_TASK_LIMIT_MS = 4000;
/** The window of accuracy: successes since the last change of the pace, at most the last 20. */
export const PACE_WINDOW = 20;
/** With fewer items in the window the pace stays. */
export const PACE_MIN_ITEMS = 10;
/** Number series: pace 0…8, the desired pace always 8 (§4.3). */
export const PACE_MAX_SERIES = 8;

/** The lowest dMin and the highest dMax of the patterns of each exercise (§4.2). */
export const EXERCISE_D_RANGE: Readonly<Record<Exclude<LogicExerciseId, 'numseries'>, { min: number; max: number }>> = {
  mental: { min: 700, max: 1260 },
  written: { min: 850, max: 1450 },
  percent: { min: 850, max: 1400 },
  problems: { min: 850, max: 1500 },
  words: { min: 900, max: 1300 },
  proverbs: { min: 1000, max: 1400 },
  inference: { min: 850, max: 1350 },
  details: { min: 850, max: 1300 },
};

/** Pace steps per halving of the time: 2^(−pace/4). */
const STEPS_PER_HALVING = 4;
/** Each halving of the limit adds this much difficulty: 4 steps of PACE_STEP_D. */
const D_PER_HALVING = STEPS_PER_HALVING * PACE_STEP_D;
/** The pace rises at this accuracy of the window and above, falls below DOWN_PERCENT (in percent: exact for any size). */
const UP_PERCENT = 85;
const DOWN_PERCENT = 70;

/** To 100 ms, as the limits of number series (itemLimit.ts). */
const round100 = (ms: number): number => Math.round(ms / 100) * 100;

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function checkPositive(name: string, ...xs: number[]): void {
  if (!xs.every((x) => Number.isFinite(x) && x > 0)) {
    throw new RangeError(`${name}: limits must be finite and positive, got ${xs.map(String).join(', ')}`);
  }
}

function checkPace(name: string, pace: number): void {
  if (!Number.isFinite(pace)) throw new RangeError(`${name}: pace must be finite, got ${String(pace)}`);
}

/**
 * The D the items of a set are asked at: targetDifficulty(rating) − 50·max(pace, 0), within the range of the exercise.
 * A pace below zero gives time only, never a harder task: the first set of an exercise is asked at its target (0.5.1, G2).
 */
export function structTargetFor(rating: number, pace: number, range: { min: number; max: number }): number {
  return clamp(targetDifficulty(rating) - PACE_STEP_D * Math.max(pace, 0), range.min, range.max);
}

/**
 * clamp(max(⌊(targetD − 900)/100⌋, ⌈(targetD − range.max)/50⌉), 0, 6): the first term gives the time half of the rise of
 * the target above 900; the second takes over once the structure of the exercise is used up.
 */
export function desiredPace(rating: number, range: { min: number; max: number }): number {
  const targetD = targetDifficulty(rating);
  const byTarget = Math.floor((targetD - PACE_FROM_D) / PACE_D_PER_STEP);
  const byRange = Math.ceil((targetD - range.max) / PACE_STEP_D);
  return clamp(Math.max(byTarget, byRange), 0, PACE_MAX);
}

/** max(4000, round100(baseLimitMs · 2^(−pace/4))): a pace below zero lengthens it, up to twice the base at PACE_MIN. */
export function taskLimitMs(baseLimitMs: number, pace: number): number {
  checkPositive('taskLimitMs', baseLimitMs);
  checkPace('taskLimitMs', pace);
  return Math.max(MIN_TASK_LIMIT_MS, round100(baseLimitMs * 2 ** (-pace / STEPS_PER_HALVING)));
}

/**
 * The phone (phone spec §6, M-R7): a task answered on a keyboard — the app's keypad or the system one for a letter —
 * gets a quarter more time than on the laptop; a choice, the row «0…N» and «Как на тесте» do not.
 */
export const PHONE_TYPED_LIMIT_FACTOR = 1.25;

/** round100(limitMs · 1.25): the limit of a typed answer on the phone; RangeError for a limit that is not finite and positive. */
export function phoneLimitMs(limitMs: number): number {
  checkPositive('phoneLimitMs', limitMs);
  return round100(limitMs * PHONE_TYPED_LIMIT_FACTOR);
}

/** difficulty + 200·log2(baseLimitMs / limitMs): half the time, plus 200, as in number series. */
export function taskEffectiveDifficulty(difficulty: number, baseLimitMs: number, limitMs: number): number {
  checkPositive('taskEffectiveDifficulty', baseLimitMs, limitMs);
  return difficulty + D_PER_HALVING * Math.log2(baseLimitMs / limitMs);
}

/**
 * max(itemTimeLimit(targetD, dStruct), round100(30 000 · 2^(−pace/4))): the limit of number series shortens by the rule of
 * 0.3.0, but not faster than accuracy allowed (§4.3). From pace 0 the floor is at most 30 s, as min(30 000, …) of 0.4.0;
 * below pace 0 it passes 30 s, up to 60 s at PACE_MIN (0.5.1, G1).
 */
export function seriesLimitMs(targetD: number, dStruct: number, pace: number): number {
  checkPace('seriesLimitMs', pace);
  return Math.max(itemTimeLimit(targetD, dStruct), round100(ITEM_LIMIT_START_MS * 2 ** (-pace / STEPS_PER_HALVING)));
}

export interface PaceState {
  pace: number;
  window: readonly boolean[];
}

/**
 * The pace after a set (§4.3): (1) the successes of the set join the window, which keeps its last 20; (2) below 10 items
 * the pace stays; (3) A is the share of successes; (4) A ≥ 0.85 and pace < desired: pace + 1, the window empties;
 * (5) else A < 0.70 and pace > PACE_MIN: pace − 1, the window empties; (6) else pace > desired: pace − 1, the window
 * stays; (7) else nothing changes. `desired` is taken within [0; max], so a pace in [PACE_MIN; max] stays within it.
 */
export function paceAfterSet(s: PaceState, successes: readonly boolean[], desired: number, max: number = PACE_MAX): PaceState {
  const window = [...s.window, ...successes].slice(-PACE_WINDOW);
  if (window.length < PACE_MIN_ITEMS) return { pace: s.pace, window };
  const goal = clamp(desired, 0, max);
  const hits = window.filter(Boolean).length;
  if (hits * 100 >= UP_PERCENT * window.length && s.pace < goal) return { pace: s.pace + 1, window: [] };
  if (hits * 100 < DOWN_PERCENT * window.length && s.pace > PACE_MIN) return { pace: s.pace - 1, window: [] };
  if (s.pace > goal) return { pace: s.pace - 1, window };
  return { pace: s.pace, window };
}
