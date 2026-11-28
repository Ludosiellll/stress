/**
 * The learner of the «Счёт и логика» simulations (spec §4.10) and the run that plays him through the session layer.
 * Strength θ(n) = 1000 + 500·(1 − e^(−n/400)) at the n-th task; a task is solved with probability expectedScore(θ, D) of
 * its structural D; the solving time is lognormal with median baseLimitMs·(0.30 + 0.35·e^(−n/300)) and σ = 0.35; a
 * success is a solved task within its limit. Parameters are those of the spec, expert judgement.
 */
import type { LogicItemRow } from '../../../src/data/rows';
import { localDayNumber } from '../../../src/engine/dates';
import { applySet, defaultExerciseState, type ExerciseState, type LogicDeriveItem, type SetBoundary } from '../../../src/engine/deriveLogic';
import { expectedScore } from '../../../src/engine/elo';
import { deriveSeed } from '../../../src/engine/rng';
import { SET_SIZE, type LessonId, type LogicExerciseId, type PatternId, type SessionKind } from '../../../src/engine/types';
import { encodeAnswer, encodeChoice } from '../../../src/modules/tasks/answer';
import { rat, ratAdd } from '../../../src/modules/tasks/rational';
import type { AnswerSpec } from '../../../src/modules/tasks/types';
import type { TaskAnswer } from '../../../src/session/steps';
import { buildSet, scoreSet, setDeriveItems, setRows } from '../../../src/session/taskSet';
import { Rand } from './learner';

/** The seeds of every logic simulation (§4.10). */
export const SEEDS: readonly number[] = Array.from({ length: 10 }, (_, i) => i + 1);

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

/** Set k is played at local noon of the (k + 1)-th day, so its day number is the same on any time zone. */
const setAt = (k: number): string => new Date(2026, 0, 5 + k, 12).toISOString();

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
  /** The limit, D_eff and review number the session layer gave the task (buildSet, scoreSet). */
  limitMs: number;
  dEff: number;
  review: 1 | 2 | 3 | null;
  /** The state the set was built from: rating, pace and window of accuracy. */
  ratingBefore: number;
  pace: number;
  paceWindow: readonly boolean[];
  /** The rating and the pace after the set (applySet). */
  rating: number;
  paceAfter: number;
  solved: boolean;
  /** The time of the answer: the solving time, or the limit when the time ran out. */
  timeMs: number;
  /** scoreSet: correct (solved within the limit; out of time the task is wrong) and success. */
  correct: boolean;
  success: boolean;
}

export interface Run {
  tasks: PlayedTask[];
  /** The rows setRows wrote, one per task in the order of `tasks`. */
  history: LogicItemRow[];
  /** The rows as applySet read them (setDeriveItems) and the set blocks. */
  items: LogicDeriveItem[];
  sets: SetBoundary[];
  /** The state after the last set. */
  state: ExerciseState;
}

/** The tasks of a run grouped by set, in order. */
export function setsOf(run: Run): PlayedTask[][] {
  const sets: PlayedTask[][] = [];
  for (const t of run.tasks) (sets[t.set] ??= []).push(t);
  return sets;
}

/** A wrong answer as the learner types it: the value plus one, or the next option. */
function wrongAnswer(spec: AnswerSpec): string {
  switch (spec.kind) {
    case 'number':
      return encodeAnswer({ ...spec, value: ratAdd(spec.value, rat(1)) });
    case 'choice':
      return encodeChoice([(spec.key + 1) % spec.options]);
    case 'pick2':
      return encodeChoice(spec.key[0] === 0 && spec.key[1] === 1 ? [0, 2] : [0, 1]);
    case 'letter':
      throw new RangeError('wrongAnswer: a letter answer belongs to a number series, not to a set of composeSet');
  }
}

/**
 * `items` tasks of an exercise, one set a day, played through the session chain of src/session/taskSet.ts: buildSet
 * over the stored rows (sessions of kind 'logic', no flagged tasks) → the learner's answers → scoreSet → setRows (one
 * timestamp a set) → setDeriveItems → applySet. The learner answers (`solve` gives the probability to solve, by default
 * expectedScore(θ, D)): a solved task within its limit gets encodeAnswer of the key, an unsolved one the value plus one,
 * a time over the limit is a timeout. The lessons buildSet shows are marked seen («Понятно»).
 */
export function playExercise(exercise: TaskExercise, seed: number, o: { items: number; solve?: (theta: number, d: number) => number }): Run {
  const size = SET_SIZE[exercise];
  if (!Number.isInteger(o.items / size) || o.items <= 0) throw new RangeError(`playExercise: ${String(o.items)} tasks are not whole sets of ${String(size)}`);
  const solve = o.solve ?? expectedScore;
  const rand = new Rand(deriveSeed(seed, 'learner'));
  const lessonsSeen = new Set<LessonId>();
  const sessionKinds = new Map<string, SessionKind>();
  const run: Run = { tasks: [], history: [], items: [], sets: [], state: defaultExerciseState(exercise) };

  for (let k = 0; k < o.items / size; k++) {
    const at = setAt(k);
    const before = run.state;
    const blockId = `set-${String(k)}`;
    const built = buildSet({
      exercise,
      size,
      state: before,
      ratings: new Map(),
      history: run.history,
      sessionKinds,
      lessonsSeen,
      flagged: [],
      today: localDayNumber(at),
      blockSeed: deriveSeed(seed, 'block:' + String(k)),
    });
    for (const lesson of built.lessons) lessonsSeen.add(lesson);

    const learner = built.items.map(({ task, timeLimitMs }, i) => {
      const n = k * size + i + 1;
      const solved = rand.next() < solve(learnerTheta(n), task.difficulty);
      const time = Math.round(solveTimeMs(task.baseLimitMs, n, rand));
      const answer: TaskAnswer =
        time > timeLimitMs
          ? { itemId: task.id, given: null, timeMs: timeLimitMs, reason: 'timeout' }
          : { itemId: task.id, given: solved ? encodeAnswer(task.answer) : wrongAnswer(task.answer), timeMs: time };
      return { n, solved, answer };
    });
    const results = scoreSet(built.items, learner.map((l) => l.answer));
    const rows = setRows(blockId, results, at);
    const set: SetBoundary = { blockId, exercise, startedAt: at };
    const items = setDeriveItems(blockId, exercise, rows);
    sessionKinds.set(blockId, 'logic');
    run.history.push(...rows);
    run.items.push(...items);
    run.sets.push(set);
    run.state = applySet(before, new Map(), set, items).state;

    for (const [i, r] of results.entries()) {
      const l = learner[i];
      if (l === undefined) throw new RangeError(`playExercise: no answer for task ${String(i)}`);
      // The session must read each answer as the learner meant it.
      if (r.correct !== (l.solved && r.answer.reason === undefined)) throw new Error(`playExercise: ${r.item.task.id} read as ${String(r.correct)}`);
      const { task } = r.item;
      run.tasks.push({
        n: l.n,
        set: k,
        day: k + 1,
        pattern: task.pattern,
        seed: task.seed,
        targetD: task.targetD,
        difficulty: task.difficulty,
        baseLimitMs: task.baseLimitMs,
        limitMs: r.item.timeLimitMs,
        dEff: r.dEff,
        review: r.item.review,
        ratingBefore: before.rating,
        pace: before.pace,
        paceWindow: before.paceWindow,
        rating: run.state.rating,
        paceAfter: run.state.pace,
        solved: l.solved,
        timeMs: r.answer.timeMs,
        correct: r.correct,
        success: r.success,
      });
    }
  }
  return run;
}
