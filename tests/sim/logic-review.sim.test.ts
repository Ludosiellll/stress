import { describe, expect, it } from 'vitest';
import { applySet, defaultExerciseState, deriveExerciseStates } from '../../src/engine/deriveLogic';
import type { Rating } from '../../src/engine/elo';
import type { PatternId, SeriesRatingKey } from '../../src/engine/types';
import { SEEDS, playExercise, setsOf, type PlayedTask, type Run } from './models/logicLearner';

/** 30 days, one set of 20 tasks of «Устный счёт» a day. */
const DAYS = 30;
const SET_TASKS = 20;
/** The learner gets a task wrong with probability 0.25 (and, rarely, runs out of time). */
const SOLVE = 0.75;
/** §4.6: review k is due OFFSETS[k − 1] days after the mistake; at most two reviews a set (§4.4, rule 1). */
const OFFSETS = [1, 3, 7];
const PER_SET = 2;

let cached: Run[] | null = null;
/** One run per seed; each run is played once per file. */
const allRuns = (): Run[] => (cached ??= SEEDS.map((seed) => playExercise('mental', seed, { items: DAYS * SET_TASKS, solve: () => SOLVE })));

/** The open chain of a generated kind, kept here on its own from the outcomes (§4.6 rules 1–3). */
interface Chain {
  pattern: PatternId;
  mistake: PlayedTask;
  done: number;
  lastReviewDay: number | null;
}

/** The chains after these tasks: a wrong answer (re)starts its kind's chain, a correct review moves it, the third closes it. */
function chainsAfter(tasks: readonly PlayedTask[]): Map<PatternId, Chain> {
  const chains = new Map<PatternId, Chain>();
  for (const t of tasks) {
    const chain = chains.get(t.pattern);
    if (!t.correct) chains.set(t.pattern, { pattern: t.pattern, mistake: t, done: 0, lastReviewDay: null });
    else if (t.review !== null && chain !== undefined) {
      if (chain.done === 2) chains.delete(t.pattern);
      else chains.set(t.pattern, { ...chain, done: chain.done + 1, lastReviewDay: t.day });
    }
  }
  return chains;
}

/** The day review done + 1 of a chain is due: the offset from the mistake, and never twice on one day. */
function dueDayOf(c: Chain): number {
  const byOffset = c.mistake.day + (OFFSETS[c.done] ?? Infinity);
  return c.lastReviewDay === null ? byOffset : Math.max(byOffset, c.lastReviewDay + 1);
}

describe('reviews of mistakes on mental arithmetic (logic-review, §4.10)', () => {
  // Seeds 1–10: 0.243–0.320 of the tasks wrong (timeouts included); from the second day every set opens with two reviews,
  // 41–50 first, 6–14 second and 1–3 third reviews a run. Days from the mistake: first reviews +1 (152), +2 (294), +3 (9);
  // second +3 (65), +4 (38), +5 (3); third +7 (16), +8 (3). A due review waits because a set takes two and 2–6 kinds are due.
  it('each set opens with the first two due reviews: due day, then the day of the mistake, then the kind', () => {
    for (const [i, run] of allRuns().entries()) {
      for (const set of setsOf(run)) {
        const first = set[0];
        if (first === undefined) continue;
        const label = `seed ${String(SEEDS[i])}, day ${String(first.day)}`;
        const due = [...chainsAfter(run.tasks.filter((t) => t.set < first.set)).values()]
          .filter((c) => dueDayOf(c) <= first.day)
          .sort((a, b) => dueDayOf(a) - dueDayOf(b) || a.mistake.day - b.mistake.day || (a.pattern < b.pattern ? -1 : a.pattern > b.pattern ? 1 : 0));
        const expected = due.slice(0, PER_SET);
        // So a due chain waits only behind reviews due before it; the reviews stand at the first places.
        expect(
          set.filter((t) => t.review !== null).map((t) => [t.pattern, t.review]),
          label,
        ).toEqual(expected.map((c) => [c.pattern, c.done + 1]));
        for (const [k, c] of expected.entries()) {
          const t = set[k];
          // A review is a task of its kind at the D of the mistake, with a new seed.
          expect(t?.review, label).not.toBeNull();
          expect(t?.targetD, label).toBe(c.mistake.difficulty);
          expect(t?.seed, label).not.toBe(c.mistake.seed);
        }
      }
    }
  });

  it('the shortest gap from a mistake to its review is exactly 1, 3 and 7 days for the three reviews', () => {
    // A gap of 0 days cannot occur at one set a day: the mistake is made after the day's set was composed. An offset 0
    // shows only in the order of the due reviews, which the test above checks.
    const shortest = [Infinity, Infinity, Infinity];
    for (const run of allRuns()) {
      for (const t of run.tasks.filter((x) => x.review !== null)) {
        const chain = chainsAfter(run.tasks.filter((x) => x.set < t.set)).get(t.pattern);
        const stage = (t.review ?? 0) - 1;
        expect(chain?.done).toBe(stage);
        shortest[stage] = Math.min(shortest[stage] ?? Infinity, t.day - (chain?.mistake.day ?? -Infinity));
      }
    }
    expect(shortest).toEqual([1, 3, 7]);
  });

  it('a set has at most two reviews', () => {
    for (const [i, run] of allRuns().entries()) {
      for (const set of setsOf(run)) {
        expect(set.filter((t) => t.review !== null).length, `seed ${String(SEEDS[i])}, day ${String(set[0]?.day)}`).toBeLessThanOrEqual(2);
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
