/**
 * Number series in the task framework (spec §2.11): the series generator of 0.1.0–0.3.0 stays as it is; its item becomes
 * a task here, and s_replace (replace.ts) joins the families as a rating key of its own.
 */
import { R0, familyWeights, pickWeighted, targetDifficulty, type Rating } from '../../engine/elo';
import { structTarget } from '../../engine/itemLimit';
import { seriesLimitMs } from '../../engine/logicPace';
import { REVIEW_PER_SET } from '../../engine/logicSet';
import type { ReviewDue } from '../../engine/review';
import type { Rng } from '../../engine/rng';
import { ruInt } from '../../engine/text';
import type { PatternId, SeriesRatingKey } from '../../engine/types';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { explainSeries, seriesAnswer } from './explain';
import { TRAINING_FAMILIES } from './families';
import { HELD_OUT_MIN_D, generateItem, generateTrainingItem, type SeriesItem } from './generate';
import { ALPHABET } from './letters';
import { REPLACE_D_MAX } from './replace';

/** The rating keys of the number series: the 11 training families, then s_replace (§2.11, §4.1). */
export const TRAINING_SERIES_PATTERNS: readonly SeriesRatingKey[] = [...TRAINING_FAMILIES, 's_replace'];

/**
 * The D of the easiest item the generator of each kind gives (0.5.1, G4): measured at target 0 over seeds 0–199 (each
 * item the easiest of up to 200 candidates); tasks.test.ts checks seeds 0–39 against it. A kind enters the ordinary
 * places of a set once this is at most the exercise target + KIND_ABOVE_TARGET. The three held-out families never come in
 * a set (they are not in TRAINING_SERIES_PATTERNS): their HELD_OUT_MIN_D, pinned in generate.test.ts, completes the table
 * for every rating key.
 */
export const SERIES_KIND_D_MIN: Readonly<Record<SeriesRatingKey, number>> = {
  arith: 800,
  geom: 950,
  second: 1150,
  alt: 1050,
  fib: 1250,
  linrec: 1350,
  powers: 1200,
  opcycle: 1400,
  letters: 1000,
  addsub: 1050,
  primes: 1150,
  s_replace: 1100,
  ...HELD_OUT_MIN_D,
};

/** A kind is allowed while its easiest item is at most this far above the exercise target (G4). */
const KIND_ABOVE_TARGET = 100;

/** The kinds an ordinary place may take at the exercise target: SERIES_KIND_D_MIN ≤ target + 100; none — the easiest. */
function allowedKinds(target: number): SeriesRatingKey[] {
  const fit = TRAINING_SERIES_PATTERNS.filter((k) => SERIES_KIND_D_MIN[k] <= target + KIND_ABOVE_TARGET);
  if (fit.length > 0) return fit;
  const lowest = Math.min(...TRAINING_SERIES_PATTERNS.map((k) => SERIES_KIND_D_MIN[k]));
  return TRAINING_SERIES_PATTERNS.filter((k) => SERIES_KIND_D_MIN[k] === lowest);
}

/** The base time of a series: the reference of D_eff of the series, 40 s as in 0.3.0 (§2.11, §4.3). */
const SERIES_BASE_LIMIT_MS = 40_000;

/**
 * The «next term» task of a series item: the terms as the user reads them (letters for a letter series, «−12»,
 * «12 500»), the answer a letter or an integer, the explanation of explainSeries. `targetD` is the D the item was asked
 * for (Р17): the target of generateTrainingItem in a set, the D of generateItem in a review or «Как на тесте». params
 * name the family and the shown terms t0, t1, …. RangeError for an item of a held-out family (it has no explanation).
 */
export function seriesTask(item: SeriesItem, targetD: number): TaskItem {
  const letters = item.family === 'letters';
  return {
    id: item.id,
    exercise: 'numseries',
    pattern: item.family,
    seed: item.seed,
    targetD,
    difficulty: item.difficulty,
    prompt: { kind: 'series', terms: item.shown.map((t) => (letters ? (ALPHABET[t - 1] as string) : ruInt(t))), mode: 'next' },
    answer: seriesAnswer(item.family, item.answer),
    solution: explainSeries(item.family, item.shown, item.answer),
    column: null,
    baseLimitMs: SERIES_BASE_LIMIT_MS,
    params: { kind: item.family, stage: 0, ...Object.fromEntries(item.shown.map((t, i) => [`t${String(i)}`, t])) },
  };
}

/** A place of a series set: its task, its time limit and, for a review, its number (equal by shape to SetItem of §11.4). */
export interface SeriesSetItem {
  task: TaskItem;
  timeLimitMs: number;
  review: 1 | 2 | 3 | null;
}

const MAX_SEED = 0x7fffffff;

const isSeriesKey = (p: PatternId): p is SeriesRatingKey => (TRAINING_SERIES_PATTERNS as readonly PatternId[]).includes(p);

/**
 * The daily set of «Числовые ряды» (§2.11, §4.3, §4.6 rules 4–5, Р17). The first places are reviews: the first due
 * reviews of different kinds, at most REVIEW_PER_SET (`due` is already sorted, dueReviews), each with new numbers at the
 * D of its chain — a family generateItem(family, difficulty, seed), s_replace generateTask('s_replace', seed,
 * difficulty) — and its review number; reviews of any kind come, whatever the target. Every other place takes its kind
 * by pickWeighted over the allowed kinds — SERIES_KIND_D_MIN ≤ `target` + 100, `target` the target of the exercise
 * (targetDifficulty of its rating); with none, the kinds of the lowest minimum (0.5.1, G4) — with the familyWeights of
 * their ratings (no alternation of kinds), and asks for targetDifficulty(R) of that kind: a family
 * generateTrainingItem(family, targetD, seed), s_replace generateTask('s_replace', seed, structTarget(targetD,
 * REPLACE_D_MAX)). A missing rating is R0. Every place, a review too, gets seriesLimitMs(targetDifficulty(R of its kind),
 * the task's D, pace). The rng is drawn in a fixed order — a seed per review, then per ordinary place one next() and a
 * seed — so a set is reproduced from its rng. RangeError for a size that is not a positive integer and for a due review
 * of a kind that is not a series kind (the caller gives dueReviews the series kinds only).
 */
export function composeSeriesSet(i: {
  size: number;
  rng: Rng;
  ratings: ReadonlyMap<SeriesRatingKey, Rating>;
  pace: number;
  due: readonly ReviewDue[];
  /** The target of the exercise: targetDifficulty of the rating of «Числовые ряды» (G4). */
  target: number;
}): SeriesSetItem[] {
  if (!Number.isInteger(i.size) || i.size < 1) throw new RangeError(`composeSeriesSet: size must be a positive integer, got ${String(i.size)}`);
  const ratingOf = (k: SeriesRatingKey): number => i.ratings.get(k)?.rating ?? R0;
  const placed = (task: TaskItem, kind: SeriesRatingKey, review: 1 | 2 | 3 | null): SeriesSetItem => ({
    task,
    timeLimitMs: seriesLimitMs(targetDifficulty(ratingOf(kind)), task.difficulty, i.pace),
    review,
  });

  const set: SeriesSetItem[] = [];
  const reviewKinds: SeriesRatingKey[] = [];
  const reviews = Math.min(REVIEW_PER_SET, i.size);
  for (const d of i.due) {
    const kind = d.pattern;
    // The caller filters `due` to the series kinds (dueReviews with TRAINING_SERIES_PATTERNS); another kind is its error.
    if (!isSeriesKey(kind)) throw new RangeError(`composeSeriesSet: a review of ${kind}, not a number-series kind`);
    if (set.length === reviews || reviewKinds.includes(kind)) continue;
    const seed = i.rng.int(0, MAX_SEED);
    const task = kind === 's_replace' ? generateTask(kind, seed, d.difficulty) : seriesTask(generateItem(kind, d.difficulty, seed), d.difficulty);
    reviewKinds.push(kind);
    set.push(placed(task, kind, d.stage));
  }

  const allowed = allowedKinds(i.target);
  const weights = familyWeights(allowed.map(ratingOf));
  while (set.length < i.size) {
    const kind = pickWeighted(allowed, weights, i.rng);
    const targetD = targetDifficulty(ratingOf(kind));
    const seed = i.rng.int(0, MAX_SEED);
    const task =
      kind === 's_replace'
        ? generateTask(kind, seed, structTarget(targetD, REPLACE_D_MAX))
        : seriesTask(generateTrainingItem(kind, targetD, seed), targetD);
    set.push(placed(task, kind, null));
  }
  return set;
}
