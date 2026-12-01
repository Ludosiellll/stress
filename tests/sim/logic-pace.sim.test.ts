import { describe, expect, it } from 'vitest';
import { expectedScore } from '../../src/engine/elo';
import { EXERCISE_D_RANGE, PACE_MIN, desiredPace } from '../../src/engine/logicPace';
import { SEEDS, playExercise, setsOf, type Run } from './models/logicLearner';

/** The run of logic-ladder: 40 sets of 20 tasks of «Устный счёт». */
const ITEMS = 800;
/** The inaccurate learner never solves more than 65 % of the tasks. */
const INACCURATE_CAP = 0.65;
/** From this task on the inaccurate learner plays below pace 0, mostly at PACE_MIN (0.5.1). */
const SETTLED_AFTER = 100;
/** The accurate learner leaves PACE_MIN and reaches pace 0 within his first 8 sets (160 tasks). */
const PACE_ZERO_BY_SET = 8;
/** §4.3: the window holds the successes since the last change of the pace, at most the last 20. */
const WINDOW = 20;

/** The limit as §4.3 writes it: max(4000, round100(baseLimitMs · 2^(−pace/4))). */
const specLimitMs = (baseLimitMs: number, pace: number): number => Math.max(4000, Math.round((baseLimitMs * 2 ** (-pace / 4)) / 100) * 100);
const share = (xs: readonly boolean[]): number => xs.filter(Boolean).length / xs.length;
const desiredAt = (rating: number): number => desiredPace(rating, EXERCISE_D_RANGE.mental);

const cache = new Map<'accurate' | 'inaccurate', Run[]>();
/** One run per seed and learner; each run is played once per file. */
function runs(learner: 'accurate' | 'inaccurate'): Run[] {
  let out = cache.get(learner);
  if (out === undefined) {
    out = SEEDS.map((seed) =>
      learner === 'accurate'
        ? playExercise('mental', seed, { items: ITEMS })
        : playExercise('mental', seed, { items: ITEMS, solve: (theta, d) => Math.min(INACCURATE_CAP, expectedScore(theta, d)) }),
    );
    cache.set(learner, out);
  }
  return out;
}

/**
 * Each set of a run with the window it was judged on, kept here on its own from the outcomes: the successes since the
 * last change of the pace, the last 20. With 20 tasks a set this is always that set's own 20 outcomes, whichever rule
 * moved the pace before it, so «at least 10 tasks in the window» always holds here (the rule below 10 is pinned by
 * logicPace.test.ts, «2: below 10 items in the window the pace stays»).
 */
function judged(run: Run): { pace: number; paceAfter: number; rating: number; set: number; window: boolean[]; engineWindow: boolean[] }[] {
  let sinceChange: boolean[] = [];
  return setsOf(run).flatMap((set) => {
    const first = set[0];
    if (first === undefined) return [];
    const outcomes = set.map((t) => t.success);
    sinceChange = [...sinceChange, ...outcomes].slice(-WINDOW);
    const window = sinceChange;
    if (first.paceAfter !== first.pace) sinceChange = [];
    const engineWindow = [...first.paceWindow, ...outcomes].slice(-WINDOW);
    return [{ pace: first.pace, paceAfter: first.paceAfter, rating: first.rating, set: first.set, window, engineWindow }];
  });
}

describe('logic pace on mental arithmetic: the limit shortens only at high accuracy (logic-pace, §4.10)', () => {
  // Seeds 1–10 (0.5.1, from pace −4): the pace rises 139 times and falls 58 times; it reaches 0 in set 5–8 and first
  // passes it at task 201–301; 50 sets (2–7 a seed) stand below the desired pace at a window accuracy under 0.85 and do
  // not rise; the highest pace 4–5, the shortest limit 4.2 s. The inaccurate learner's rating stays below 850; after task
  // 100 his pace is −4 on 91 % of his tasks and never above −1.
  it('every rise of the pace comes at window accuracy ≥ 0.85, and a set below the desired pace under 0.85 never rises', () => {
    let rises = 0;
    let blocked = 0;
    for (const [i, run] of runs('accurate').entries()) {
      for (const s of judged(run)) {
        const label = `seed ${String(SEEDS[i])}, set ${String(s.set)}, pace ${String(s.pace)}`;
        // The engine judged the same window: its window before the set and the set's outcomes.
        expect(s.engineWindow, label).toEqual(s.window);
        if (s.paceAfter > s.pace) {
          rises++;
          expect(s.window.length, label).toBeGreaterThanOrEqual(10);
          expect(share(s.window), label).toBeGreaterThanOrEqual(0.85);
        }
        // The gate held: the rating asked for a faster pace, the accuracy did not allow it.
        if (s.pace < desiredAt(s.rating) && share(s.window) < 0.85) {
          blocked++;
          expect(s.paceAfter, label).toBeLessThanOrEqual(s.pace);
        }
      }
    }
    // Neither check is empty: the pace does rise, and the gate was met and held.
    expect(rises).toBeGreaterThan(0);
    expect(blocked).toBeGreaterThan(0);
  });

  it('every fall of the pace comes at window accuracy < 0.70 or above the desired pace', () => {
    let falls = 0;
    for (const [i, run] of runs('accurate').entries()) {
      for (const s of judged(run).filter((x) => x.paceAfter < x.pace)) {
        falls++;
        expect(share(s.window) < 0.7 || s.pace > desiredAt(s.rating), `seed ${String(SEEDS[i])}, set ${String(s.set)}`).toBe(true);
      }
    }
    expect(falls).toBeGreaterThan(0);
  });

  it('every limit the session layer gives is max(4000, round100(base · 2^(−pace/4))) at the pace of its set', () => {
    for (const [i, run] of runs('accurate').entries()) {
      let pace = PACE_MIN;
      for (const set of setsOf(run)) {
        for (const t of set) {
          const label = `seed ${String(SEEDS[i])}, task ${String(t.n)}`;
          // The pace of the set is the pace the set before it left (PACE_MIN for the first set, 0.5.1).
          expect(t.pace, label).toBe(pace);
          expect(t.limitMs, label).toBe(specLimitMs(t.baseLimitMs, pace));
          // The stored row carries the same limit and the D_eff of §4.3: D + 200·log2(base / limit).
          const row = run.history[t.n - 1];
          expect(row?.timeLimitMs, label).toBe(t.limitMs);
          expect(row?.dEff ?? NaN, label).toBeCloseTo(t.difficulty + 200 * Math.log2(t.baseLimitMs / t.limitMs), 9);
          // The 4000 ms floor is never reached in these runs (the shortest limit is 4.2 s); it is pinned by
          // logicPace.test.ts («taskLimitMs(6000, 3) is 4000»).
          expect(t.limitMs, label).toBeGreaterThanOrEqual(4000);
        }
        pace = set[0]?.paceAfter ?? pace;
      }
    }
    // The check is not empty: some limits are shortened, and the first ones are twice the base.
    expect(runs('accurate').some((run) => run.tasks.some((t) => t.limitMs < t.baseLimitMs))).toBe(true);
    expect(runs('accurate').every((run) => run.tasks.filter((t) => t.set === 0).every((t) => t.limitMs === 2 * t.baseLimitMs))).toBe(true);
  });

  it('the accurate learner starts at twice the time, reaches pace 0 within his first 8 sets and later the desired pace of his rating (0.5.1)', () => {
    for (const [i, run] of runs('accurate').entries()) {
      const label = `seed ${String(SEEDS[i])}`;
      const sets = judged(run);
      expect(sets[0]?.pace, label).toBe(PACE_MIN);
      const zero = sets.findIndex((s) => s.pace >= 0);
      expect(zero, label).toBeGreaterThan(0);
      expect(zero, label).toBeLessThan(PACE_ZERO_BY_SET);
      // The gentle start does not hold him back: a set later on plays at the pace his rating asks for, above 0.
      expect(sets.some((s) => s.pace > 0 && s.pace >= desiredAt(s.rating)), label).toBe(true);
    }
  });

  it('an inaccurate learner (solves at most 65 %) stays below the rating where the pace could rise and keeps more than the base time after task 100', () => {
    // This shows the limits at a low rating, not the accuracy gate: below rating 1191 the desired pace is 0 whatever the
    // accuracy. The gate is the first test of this file. Below 70 % the pace falls to PACE_MIN, twice the base time
    // (0.5.1); a lucky window lifts it a step or two, the next falls back.
    let atMin = 0;
    let after = 0;
    for (const [i, run] of runs('inaccurate').entries()) {
      for (const t of run.tasks.filter((x) => x.n > SETTLED_AFTER)) {
        const label = `seed ${String(SEEDS[i])}, task ${String(t.n)}`;
        expect(desiredAt(t.rating), label).toBe(0);
        expect(t.pace, label).toBeLessThan(0);
        expect(t.limitMs, label).toBe(specLimitMs(t.baseLimitMs, t.pace));
        expect(t.limitMs, label).toBeGreaterThan(t.baseLimitMs);
        after++;
        if (t.pace === PACE_MIN) atMin++;
      }
    }
    expect(atMin / after).toBeGreaterThan(0.8);
  });
});
