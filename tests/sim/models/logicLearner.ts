/**
 * The learner of the «Счёт и логика» simulations (spec §4.10) and the run that plays him through the app's own rules.
 * Strength θ(n) = 1000 + 500·(1 − e^(−n/400)) at the n-th task; a task is solved with probability expectedScore(θ, D) of
 * its structural D; the solving time is lognormal with median baseLimitMs·(0.30 + 0.35·e^(−n/300)) and σ = 0.35; a
 * success is a solved task within its limit. Parameters are those of the spec, expert judgement.
 */
import { deriveExerciseStates, patternStats, type ExerciseState, type LogicDeriveItem, type SetBoundary } from '../../../src/engine/deriveLogic';
import { expectedScore } from '../../../src/engine/elo';
import { EXERCISE_D_RANGE, structTargetFor, taskEffectiveDifficulty, taskLimitMs } from '../../../src/engine/logicPace';
import { composeSet, type PatternMeta, type SetSlot } from '../../../src/engine/logicSet';
import { dueReviews, reviewChains, type ReviewInput } from '../../../src/engine/review';
import { createRng, deriveSeed } from '../../../src/engine/rng';
import { SET_SIZE, type LessonId, type LogicExerciseId, type PatternId } from '../../../src/engine/types';
import { assembleSet } from '../../../src/modules/tasks/assemble';
import { definitionOf, patternsOf } from '../../../src/modules/tasks/registry';
import type { TaskItem } from '../../../src/modules/tasks/types';
import { Rand } from './learner';

/** The exercises whose sets are composeSet and assembleSet (number series have composeSeriesSet). */
export type TaskExercise = Exclude<LogicExerciseId, 'numseries'>;

/** θ(n) = 1000 + 500·(1 − e^(−n/400)). */
const THETA_START = 1000;
const THETA_GAIN = 500;
const THETA_ITEMS = 400;
/** Median solving time: baseLimitMs·(0.30 + 0.35·e^(−n/300)), lognormal with σ 0.35. */
const SOLVE_FLOOR = 0.3;
const SOLVE_GAIN = 0.35;
const SOLVE_ITEMS = 300;
const SOLVE_SIGMA = 0.35;
/** At most two lessons before a set (§4.8), as buildSet (src/session/taskSet.ts) shows them. */
const MAX_LESSONS = 2;

/** The simulated calendar: set k is played on day k + 1, its tasks one minute apart. */
const START_MS = Date.UTC(2026, 0, 5, 9);
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const at = (day: number, minute: number): string => new Date(START_MS + day * DAY_MS + minute * MINUTE_MS).toISOString();

/** The strength of the learner at his n-th task. */
export function learnerTheta(n: number): number {
  return THETA_START + THETA_GAIN * (1 - Math.exp(-n / THETA_ITEMS));
}

/** The time the learner needs for his n-th task. */
export function solveTimeMs(baseLimitMs: number, n: number, rand: Rand): number {
  return baseLimitMs * (SOLVE_FLOOR + SOLVE_GAIN * Math.exp(-n / SOLVE_ITEMS)) * Math.exp(SOLVE_SIGMA * rand.normal());
}

/** A task as the learner played it. */
export interface PlayedTask {
  /** The number of the task in the run, from 1 (the n of the learner). */
  n: number;
  /** The set, from 0, and the day of the simulation it was played on (one set a day, from day 1). */
  set: number;
  day: number;
  pattern: PatternId;
  seed: number;
  /** The D the place asked for (a review: the D of its mistake) and the D of the task. */
  targetD: number;
  difficulty: number;
  baseLimitMs: number;
  limitMs: number;
  dEff: number;
  review: 1 | 2 | 3 | null;
  /** The state the set was built from (deriveExerciseStates): rating, pace and window of accuracy. */
  ratingBefore: number;
  pace: number;
  paceWindow: readonly boolean[];
  /** The rating and the pace after the set. */
  rating: number;
  paceAfter: number;
  solved: boolean;
  /** The time of the answer: the solving time, or the limit when the time ran out. */
  timeMs: number;
  /** Solved within the limit — a success; out of time the task is wrong. */
  correct: boolean;
}

export interface Run {
  tasks: PlayedTask[];
  /** The history as the app stores it for the state (counted sessions) and for the reviews. */
  items: LogicDeriveItem[];
  sets: SetBoundary[];
  reviews: ReviewInput[];
  /** The state after the last set. */
  state: ExerciseState;
}

/** The review number of a place for the task that filled it: only a task of the place's kind (and record) carries it. */
function reviewOf(slot: SetSlot | undefined, task: TaskItem): 1 | 2 | 3 | null {
  if (slot?.review == null || task.pattern !== slot.pattern) return null;
  return slot.bankSeed === null || task.seed === slot.bankSeed ? slot.review : null;
}

/**
 * `items` tasks of an exercise, one set a day, the sets strung as buildSet strings them (src/session/taskSet.ts): the
 * state is deriveExerciseStates of the history so far; the places are composeSet with SET_SIZE, structTargetFor within
 * EXERCISE_D_RANGE, the kinds of patternsOf, patternStats of the history, dueReviews of reviewChains on the day, the
 * lessons seen and rng = createRng(deriveSeed(blockSeed, 'set')); the tasks are assembleSet (no flagged tasks); each
 * task's limit is taskLimitMs at the pace of the state and its D_eff taskEffectiveDifficulty at that limit. The learner
 * answers (`solve` gives the probability to solve, by default expectedScore(θ, D)); a time over the limit is a timeout.
 * The rows are a logic session's: modern, unflagged, answered unless the time ran out.
 */
export function playExercise(exercise: TaskExercise, seed: number, o: { items: number; solve?: (theta: number, d: number) => number }): Run {
  const size = SET_SIZE[exercise];
  if (!Number.isInteger(o.items / size) || o.items <= 0) throw new RangeError(`playExercise: ${String(o.items)} tasks are not whole sets of ${String(size)}`);
  const solve = o.solve ?? expectedScore;
  const defs = patternsOf(exercise);
  const patterns: PatternMeta[] = defs.map((d) => ({ id: d.id, dMin: d.dMin, dMax: d.dMax, lesson: d.lesson }));
  const ids = defs.map((d) => d.id);
  const rand = new Rand(deriveSeed(seed, 'learner'));
  const lessonsSeen = new Set<LessonId>();
  const run: Run = { tasks: [], items: [], sets: [], reviews: [], state: deriveExerciseStates([], [])[exercise] };

  for (let k = 0; k < o.items / size; k++) {
    const day = k + 1;
    const before = run.state;
    const blockSeed = deriveSeed(seed, 'block:' + String(k));
    const blockId = `set-${String(k)}`;
    const structTarget = structTargetFor(before.rating, before.pace, EXERCISE_D_RANGE[exercise]);
    const due = dueReviews(reviewChains(run.reviews), ids, day);
    const rng = createRng(deriveSeed(blockSeed, 'set'));
    const slots = composeSet({ size, structTarget, rng, patterns, stats: patternStats(run.items), due, lessonsSeen });
    const tasks = assembleSet(slots, { blockSeed, lastShown: () => new Map(), flagged: [] });

    const played = tasks.map((task, i) => {
      const n = k * size + i + 1;
      const limitMs = taskLimitMs(task.baseLimitMs, before.pace);
      const solved = rand.next() < solve(learnerTheta(n), task.difficulty);
      const time = solveTimeMs(task.baseLimitMs, n, rand);
      const correct = solved && time <= limitMs;
      const timeMs = Math.min(time, limitMs);
      const dEff = taskEffectiveDifficulty(task.difficulty, task.baseLimitMs, limitMs);
      const review = reviewOf(slots[i], task);
      const answeredAt = at(day, i + 1);
      run.items.push({ blockId, exercise, family: task.pattern, difficulty: task.difficulty, dEff, correct, timeMs, timeLimitMs: limitMs, at: answeredAt });
      run.reviews.push({
        pattern: task.pattern,
        seed: task.seed,
        difficulty: task.difficulty,
        correct,
        answered: time <= limitMs,
        day,
        kind: 'logic',
        reviewStage: review,
        modern: true,
        flagged: false,
        bank: definitionOf(task.pattern)?.source === 'bank',
      });
      return { n, day, task, limitMs, dEff, review, solved, timeMs, correct };
    });
    run.sets.push({ blockId, exercise, startedAt: at(day, 0) });
    run.state = deriveExerciseStates(run.items, run.sets)[exercise];

    for (const p of played) {
      run.tasks.push({
        n: p.n,
        set: k,
        day: p.day,
        pattern: p.task.pattern,
        seed: p.task.seed,
        targetD: p.task.targetD,
        difficulty: p.task.difficulty,
        baseLimitMs: p.task.baseLimitMs,
        limitMs: p.limitMs,
        dEff: p.dEff,
        review: p.review,
        ratingBefore: before.rating,
        pace: before.pace,
        paceWindow: before.paceWindow,
        rating: run.state.rating,
        paceAfter: run.state.pace,
        solved: p.solved,
        timeMs: p.timeMs,
        correct: p.correct,
      });
    }
    // The lessons shown before the set are marked seen («Понятно»): those of its kinds not seen yet, at most two.
    const fresh = [...new Set(tasks.map((t) => definitionOf(t.pattern)?.lesson ?? null))].filter((l): l is LessonId => l !== null && !lessonsSeen.has(l));
    for (const lesson of fresh.slice(0, MAX_LESSONS)) lessonsSeen.add(lesson);
  }
  return run;
}
