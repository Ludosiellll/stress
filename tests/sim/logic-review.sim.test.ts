import { describe, expect, it } from 'vitest';
import type { Rating } from '../../src/engine/elo';
import { applySet, defaultExerciseState, deriveExerciseStates } from '../../src/engine/deriveLogic';
import { REVIEW_PER_SET } from '../../src/engine/logicSet';
import type { SeriesRatingKey } from '../../src/engine/types';
import { playExercise, type PlayedTask, type Run } from './models/logicLearner';

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);
/** 30 days, one set of 20 tasks of «Устный счёт» a day. */
const DAYS = 30;
const SET_TASKS = 20;
/** The learner gets a task wrong with probability 0.25 (and, rarely, runs out of time). */
const SOLVE = 0.75;
/** Review k comes no earlier than this many days after its mistake (§4.6). */
const OFFSETS = [1, 3, 7];

let cached: Run[] | null = null;
/** One run per seed; each run is played once per file. */
const allRuns = (): Run[] => (cached ??= SEEDS.map((seed) => playExercise('mental', seed, { items: DAYS * SET_TASKS, solve: () => SOLVE })));

/** The tasks of a run grouped by set, in order. */
function setsOf(run: Run): PlayedTask[][] {
  const sets: PlayedTask[][] = [];
  for (const t of run.tasks) (sets[t.set] ??= []).push(t);
  return sets;
}

describe('reviews of mistakes on mental arithmetic (logic-review, §4.10)', () => {
  // Seeds 1–10: 0.243–0.320 of the tasks wrong (timeouts included); from the second day every set opens with two reviews,
  // 41–50 first, 6–14 second and 1–3 third reviews a run. A first review mostly waits one day more than it must: a set
  // takes two reviews, and 2–6 kinds (5.2 on average) are due.
  it('a review comes no earlier than day 1, 3 and 7 after its mistake, as a task of its kind with a new seed at the D of the mistake', () => {
    const stages = new Set<number>();
    for (const [i, run] of allRuns().entries()) {
      for (const t of run.tasks.filter((x) => x.review !== null)) {
        const label = `seed ${String(SEEDS[i])}, day ${String(t.day)}, ${t.pattern}`;
        const stage = t.review ?? 0;
        stages.add(stage);
        // The mistake is the last wrong answer of the kind before the set: any wrong answer starts the chain again.
        const before = run.tasks.filter((x) => x.set < t.set && x.pattern === t.pattern);
        const mistakeAt = before.map((x) => x.correct).lastIndexOf(false);
        const mistake = before[mistakeAt];
        expect(mistake, label).toBeDefined();
        if (mistake === undefined) continue;
        // Review k follows k − 1 correct reviews of that chain.
        expect(before.slice(mistakeAt + 1).filter((x) => x.review !== null && x.correct).length, label).toBe(stage - 1);
        expect(t.day - mistake.day, label).toBeGreaterThanOrEqual(OFFSETS[stage - 1] ?? Infinity);
        expect(t.targetD, label).toBe(mistake.difficulty);
        expect(t.seed, label).not.toBe(mistake.seed);
      }
    }
    // The check is not empty: all three reviews come.
    expect([...stages].sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it('a set has at most two reviews', () => {
    for (const [i, run] of allRuns().entries()) {
      for (const set of setsOf(run)) {
        expect(set.filter((t) => t.review !== null).length, `seed ${String(SEEDS[i])}, day ${String(set[0]?.day)}`).toBeLessThanOrEqual(REVIEW_PER_SET);
      }
    }
  });

  it('at the end of each run applySet set by set gives the state deriveExerciseStates gives', () => {
    for (const run of allRuns()) {
      let state = defaultExerciseState('mental');
      let seriesRatings: ReadonlyMap<SeriesRatingKey, Rating> = new Map();
      for (const set of run.sets) {
        ({ state, seriesRatings } = applySet(state, seriesRatings, set, run.items.filter((it) => it.blockId === set.blockId)));
      }
      expect(state).toEqual(deriveExerciseStates(run.items, run.sets).mental);
      expect(state).toEqual(run.state);
    }
  });
});
