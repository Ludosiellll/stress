import { describe, expect, it } from 'vitest';
import { expectedScore } from '../../src/engine/elo';
import { MIN_TASK_LIMIT_MS, PACE_WINDOW, taskLimitMs } from '../../src/engine/logicPace';
import { playExercise, type PlayedTask, type Run } from './models/logicLearner';

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);
/** The run of logic-ladder: 40 sets of 20 tasks of «Устный счёт». */
const ITEMS = 800;
/** The inaccurate learner never solves more than 65 % of the tasks. */
const INACCURATE_CAP = 0.65;
/** From this task on the inaccurate learner plays at pace 0. */
const SETTLED_AFTER = 100;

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

/** The tasks of a run grouped by set, in order. */
function setsOf(run: Run): PlayedTask[][] {
  const sets: PlayedTask[][] = [];
  for (const t of run.tasks) (sets[t.set] ??= []).push(t);
  return sets;
}

describe('logic pace on mental arithmetic: the limit shortens only at high accuracy (logic-pace, §4.10)', () => {
  // Seeds 1–10: the pace rises 93 times and falls 52 times, the highest pace 4–5, the shortest limit 4.2 s. The inaccurate
  // learner's rating stays below 1030, so his desired pace is 0 throughout and his pace never leaves 0.
  it('every rise of the pace comes at window accuracy ≥ 0.85 over at least 10 tasks', () => {
    let rises = 0;
    for (const [i, run] of runs('accurate').entries()) {
      // The window, kept here on its own from the outcomes: the successes since the last change of the pace, the last 20.
      // A set has 20 tasks, so the window a set is judged on is that set's own 20 outcomes, whichever rule moved the pace
      // before it (a fall by the desired pace keeps the window, but the next set fills it anew).
      let sinceChange: boolean[] = [];
      for (const set of setsOf(run)) {
        const first = set[0];
        if (first === undefined) continue;
        sinceChange = [...sinceChange, ...set.map((t) => t.correct)];
        if (first.paceAfter > first.pace) {
          rises++;
          const window = sinceChange.slice(-PACE_WINDOW);
          const label = `seed ${String(SEEDS[i])}, set ${String(first.set)}, pace ${String(first.pace)}`;
          expect(window.length, label).toBeGreaterThanOrEqual(10);
          expect(window.filter(Boolean).length / window.length, label).toBeGreaterThanOrEqual(0.85);
          // The engine judged the same window: its window before the set and the set's outcomes.
          expect([...first.paceWindow, ...set.map((t) => t.correct)].slice(-PACE_WINDOW), label).toEqual(window);
        }
        if (first.paceAfter !== first.pace) sinceChange = [];
      }
    }
    // The check is not empty: the pace does rise.
    expect(rises).toBeGreaterThan(0);
  });

  it('every limit is taskLimitMs of its base at the pace of its set, and none is below 4000 ms', () => {
    for (const [i, run] of runs('accurate').entries()) {
      let pace = 0;
      for (const set of setsOf(run)) {
        for (const t of set) {
          const label = `seed ${String(SEEDS[i])}, task ${String(t.n)}`;
          // The pace of the set is the pace the set before it left (0 for the first set).
          expect(t.pace, label).toBe(pace);
          expect(t.limitMs, label).toBe(taskLimitMs(t.baseLimitMs, pace));
          expect(t.limitMs, label).toBeGreaterThanOrEqual(MIN_TASK_LIMIT_MS);
        }
        pace = set[0]?.paceAfter ?? pace;
      }
    }
    // The check is not empty: some limits are shortened.
    expect(runs('accurate').some((run) => run.tasks.some((t) => t.limitMs < t.baseLimitMs))).toBe(true);
  });

  it('an inaccurate learner (solves at most 65 %) plays at pace 0 with the base limits after task 100', () => {
    for (const [i, run] of runs('inaccurate').entries()) {
      for (const t of run.tasks.filter((x) => x.n > SETTLED_AFTER)) {
        const label = `seed ${String(SEEDS[i])}, task ${String(t.n)}`;
        expect(t.pace, label).toBe(0);
        expect(t.limitMs, label).toBe(t.baseLimitMs);
      }
    }
  });
});
