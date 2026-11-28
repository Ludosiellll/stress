import { describe, expect, it } from 'vitest';
import { expectedScore } from '../../src/engine/elo';
import { EXERCISE_D_RANGE, desiredPace } from '../../src/engine/logicPace';
import { SEEDS, playExercise, setsOf, type Run } from './models/logicLearner';

/** The run of logic-ladder: 40 sets of 20 tasks of «Устный счёт». */
const ITEMS = 800;
/** The inaccurate learner never solves more than 65 % of the tasks. */
const INACCURATE_CAP = 0.65;
/** From this task on the inaccurate learner plays at pace 0. */
const SETTLED_AFTER = 100;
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
  // Seeds 1–10: the pace rises 93 times and falls 52 times; 48 sets (1–11 a seed) stand below the desired pace at a window
  // accuracy under 0.85 and do not rise; the highest pace 4–5, the shortest limit 4.2 s. The inaccurate learner's rating
  // stays below 1030.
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
      let pace = 0;
      for (const set of setsOf(run)) {
        for (const t of set) {
          const label = `seed ${String(SEEDS[i])}, task ${String(t.n)}`;
          // The pace of the set is the pace the set before it left (0 for the first set).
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
    // The check is not empty: some limits are shortened.
    expect(runs('accurate').some((run) => run.tasks.some((t) => t.limitMs < t.baseLimitMs))).toBe(true);
  });

  it('an inaccurate learner (solves at most 65 %) stays below the rating where the pace could rise and keeps the full limits after task 100', () => {
    // This shows the limits at a low rating, not the accuracy gate: below rating 1191 the desired pace is 0 whatever the
    // accuracy. The gate is the first test of this file.
    for (const [i, run] of runs('inaccurate').entries()) {
      for (const t of run.tasks.filter((x) => x.n > SETTLED_AFTER)) {
        const label = `seed ${String(SEEDS[i])}, task ${String(t.n)}`;
        expect(desiredAt(t.rating), label).toBe(0);
        expect(t.pace, label).toBe(0);
        expect(t.limitMs, label).toBe(t.baseLimitMs);
      }
    }
  });
});
