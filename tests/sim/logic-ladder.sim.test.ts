import { describe, expect, it } from 'vitest';
import { mean } from '../../src/engine/stats';
import { SEEDS, learnerTheta, playExercise, type PlayedTask, type Run } from './models/logicLearner';

/** 40 sets of 20 tasks of «Устный счёт», one a day. */
const ITEMS = 800;

let cached: Run[] | null = null;
/** One run per seed; each run is played once per file. */
const allRuns = (): Run[] => (cached ??= SEEDS.map((seed) => playExercise('mental', seed, { items: ITEMS })));

/** Tasks from..to of a run, numbered from 1. */
const tasksOf = (run: Run, from: number, to: number): PlayedTask[] => run.tasks.filter((t) => t.n >= from && t.n <= to);
const successShare = (tasks: readonly PlayedTask[]): number => mean(tasks.map((t) => (t.success ? 1 : 0)));
/** The rating of a task: the rating of its exercise once the task's set is counted. */
const meanRating = (tasks: readonly PlayedTask[]): number => mean(tasks.map((t) => t.rating));

describe('logic ladder on mental arithmetic (logic-ladder, §4.10)', () => {
  // Seeds 1–10 (0.5.1: «Устный счёт» from 700 + TARGET_GAP at pace −4): success over tasks 201–800 0.780–0.810 (mean
  // 0.791); mean rating of tasks 201–400 1225–1307, of tasks 601–800 1449–1539, against the learner's mean θ of 1412
  // there; the pace climbs from −4 to 0 in the first 5–8 sets, first passes 0 at task 201–301 and reaches 4–5.
  it('success over tasks 201–800 averages 0.70–0.85 over seeds 1–10 and stays within 0.66–0.88 for each seed', () => {
    const shares = allRuns().map((run) => successShare(tasksOf(run, 201, 800)));
    shares.forEach((share, i) => {
      const label = `seed ${String(SEEDS[i])}`;
      expect(share, label).toBeGreaterThanOrEqual(0.66);
      expect(share, label).toBeLessThanOrEqual(0.88);
    });
    expect(mean(shares)).toBeGreaterThanOrEqual(0.7);
    expect(mean(shares)).toBeLessThanOrEqual(0.85);
  });

  it('in each run the mean rating of tasks 601–800 is above that of tasks 201–400 and at least 1300', () => {
    for (const [i, run] of allRuns().entries()) {
      const label = `seed ${String(SEEDS[i])}`;
      const late = meanRating(tasksOf(run, 601, 800));
      expect(late, label).toBeGreaterThan(meanRating(tasksOf(run, 201, 400)));
      expect(late, label).toBeGreaterThanOrEqual(1300);
    }
  });

  it("the rating is in units of D_eff: over tasks 601–800 it is above the learner's strength θ", () => {
    // The rating moves by D_eff, which counts the shortened limit (L-R51), and this learner becomes fast. A rating moved
    // by the structural D could not pass θ: at the structural D the time limit can only lower his success.
    for (const [i, run] of allRuns().entries()) {
      const late = tasksOf(run, 601, 800);
      expect(meanRating(late), `seed ${String(SEEDS[i])}`).toBeGreaterThan(mean(late.map((t) => learnerTheta(t.n))));
    }
  });
});
