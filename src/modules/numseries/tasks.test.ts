import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { R0, familyWeights, pickWeighted, targetDifficulty, type Rating } from '../../engine/elo';
import { itemTimeLimit, structTarget } from '../../engine/itemLimit';
import { PACE_MAX_SERIES, PACE_MIN, seriesLimitMs } from '../../engine/logicPace';
import { REVIEW_PER_SET } from '../../engine/logicSet';
import type { ReviewDue } from '../../engine/review';
import { createRng } from '../../engine/rng';
import { NBSP } from '../../engine/text';
import type { PatternId, SeriesRatingKey } from '../../engine/types';
import { checkAnswer, encodeAnswer } from '../tasks/answer';
import { answerLine } from '../tasks/draft';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { explainSeries } from './explain';
import { HELD_OUT_FAMILIES, TRAINING_FAMILIES, type FamilyId } from './families';
import { generateItem, generateTrainingItem, type SeriesItem } from './generate';
import { ALPHABET } from './letters';
import { REPLACE_D_MAX } from './replace';
import { SERIES_KIND_D_MIN, TRAINING_SERIES_PATTERNS, composeSeriesSet, seriesTask } from './tasks';

const RUNS = { numRuns: 1000 };
const SEED = fc.integer({ min: 0, max: 0x7fffffff });
const TARGET = fc.integer({ min: 600, max: 1800 });

/** A term as the user reads it, written apart from the adapter: «−12», «12 500» with a no-break space. */
function shownTerm(family: FamilyId, t: number): string {
  if (family === 'letters') return ALPHABET[t - 1] as string;
  const digits = String(Math.abs(t));
  const body = Math.abs(t) >= 10_000 ? digits.replace(/\B(?=(\d{3})+$)/g, NBSP) : digits;
  return t < 0 ? `−${body}` : body;
}

/** Everything §2.11 and Р17 say about the task of a series item asked for with `targetD`. */
function expectAdapted(task: TaskItem, item: SeriesItem, targetD: number): void {
  const f = item.family;
  expect(task).toMatchObject({
    id: item.id,
    exercise: 'numseries',
    pattern: f,
    seed: item.seed,
    targetD,
    difficulty: item.difficulty,
    column: null,
    baseLimitMs: 40_000,
  });
  expect(task.prompt).toEqual({ kind: 'series', terms: item.shown.map((t) => shownTerm(f, t)), mode: 'next' });
  if (f === 'letters') expect(task.answer).toEqual({ kind: 'letter', position: item.answer });
  else expect(task.answer).toMatchObject({ kind: 'number', value: { n: item.answer, d: 1 }, unitLabel: null });
  expect(task.solution).toEqual(explainSeries(f, item.shown, item.answer));
  expect(task.solution.at(-1)).toBe(answerLine(task.answer));
  for (const mode of ['training', 'mock'] as const) expect(checkAnswer(task.answer, encodeAnswer(task.answer), mode)).toEqual({ result: 'correct' });
  expect(task.params).toEqual({ kind: f, stage: 0, ...Object.fromEntries(item.shown.map((t, i) => [`t${String(i)}`, t])) });
}

describe('TRAINING_SERIES_PATTERNS', () => {
  it('lists the 11 training families and then s_replace: the rating keys of the number series', () => {
    expect(TRAINING_SERIES_PATTERNS).toHaveLength(12);
    expect(TRAINING_SERIES_PATTERNS).toEqual([...TRAINING_FAMILIES, 's_replace']);
    expect(TRAINING_SERIES_PATTERNS.at(-1)).toBe('s_replace');
  });
});

describe('SERIES_KIND_D_MIN (0.5.1, G4)', () => {
  /** The table was measured over seeds 0–199; seeds 0–39 check it here, each item already the easiest of up to 200 candidates. */
  const MEASURED_SEEDS = 40;
  /** A target below every kind: the generator gives its easiest item. */
  const LOWEST_TARGET = 0;

  it('holds the D of the easiest item of each kind, written out', () => {
    expect(SERIES_KIND_D_MIN).toEqual({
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
      // The held-out families never come in a set; their lowest D (HELD_OUT_MIN_D) is pinned in generate.test.ts.
      powstep: 1700,
      twostep: 1500,
      digitsum: 1350,
    });
    expect(Object.keys(SERIES_KIND_D_MIN).sort()).toEqual([...TRAINING_SERIES_PATTERNS, ...HELD_OUT_FAMILIES].sort());
  });

  it('is what the generator of each kind gives at a very low target: no item below it, and it is reached', () => {
    for (const kind of TRAINING_SERIES_PATTERNS) {
      const ds = Array.from({ length: MEASURED_SEEDS }, (_, seed) =>
        kind === 's_replace' ? generateTask(kind, seed, LOWEST_TARGET).difficulty : generateTrainingItem(kind, LOWEST_TARGET, seed).difficulty,
      );
      expect(Math.min(...ds), kind).toBe(SERIES_KIND_D_MIN[kind]);
    }
  });
});

describe('seriesTask', () => {
  for (const f of TRAINING_FAMILIES) {
    it(`${f}: a training item becomes a «next term» task with the item's id, seed and D and the target it was asked for`, () => {
      fc.assert(
        fc.property(SEED, TARGET, (seed, targetD) => {
          const item = generateTrainingItem(f, targetD, seed);
          expectAdapted(seriesTask(item, targetD), item, targetD);
        }),
        RUNS,
      );
    });
  }

  it('adapts an item of generateItem (reviews, «Как на тесте») the same way, with the D it was asked for', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TRAINING_FAMILIES), SEED, TARGET, (f, seed, targetD) => {
        const item = generateItem(f, targetD, seed);
        expectAdapted(seriesTask(item, targetD), item, targetD);
      }),
      RUNS,
    );
  });

  it('shows a letter series by its letters and a number series in Russian notation', () => {
    const letters: SeriesItem = { id: 'letters:7', family: 'letters', seed: 7, shown: [1, 3, 5, 7, 9], answer: 11, difficulty: 1000 };
    expect(seriesTask(letters, 900).prompt).toEqual({ kind: 'series', terms: ['А', 'В', 'Д', 'Ж', 'И'], mode: 'next' });
    expect(seriesTask(letters, 900).answer).toEqual({ kind: 'letter', position: 11 });
    const geom: SeriesItem = { id: 'geom:3', family: 'geom', seed: 3, shown: [-20, 100, -500, 2500, -12500], answer: 62500, difficulty: 1300 };
    const task = seriesTask(geom, 1250);
    expect(task.prompt).toEqual({ kind: 'series', terms: ['−20', '100', '−500', '2500', `−12${NBSP}500`], mode: 'next' });
    expect(task.solution).toEqual([`Каждое число получается из предыдущего умножением на −5: −12${NBSP}500 × (−5) = 62${NBSP}500.`, `Ответ: 62${NBSP}500.`]);
    expect(task.targetD).toBe(1250);
  });

  it('leaves the item as it was', () => {
    const item = generateTrainingItem('alt', 1000, 11);
    const copy = structuredClone(item);
    seriesTask(item, 1000);
    expect(item).toEqual(copy);
  });

  it('throws RangeError for an item of a held-out family: it has no explanation and no task', () => {
    for (const f of HELD_OUT_FAMILIES) expect(() => seriesTask(generateItem(f, 1700, 1), 1700)).toThrow(RangeError);
  });
});

/** A due review of a series kind, as dueReviews gives it (the order of the array is the order of choice). */
const DUE = fc
  .record({
    pattern: fc.constantFrom(...TRAINING_SERIES_PATTERNS),
    seed: SEED,
    difficulty: fc.integer({ min: 700, max: 1700 }),
    replaceD: fc.integer({ min: 1100, max: REPLACE_D_MAX }),
    errorDay: fc.integer({ min: 0, max: 400 }),
    stage: fc.constantFrom(1 as const, 2 as const, 3 as const),
  })
  .map(
    (r): ReviewDue => ({
      key: r.pattern,
      pattern: r.pattern,
      seed: r.seed,
      // the D of the wrong task: s_replace has no task below 1100 or above REPLACE_D_MAX
      difficulty: r.pattern === 's_replace' ? r.replaceD : r.difficulty,
      errorDay: r.errorDay,
      done: (r.stage - 1) as 0 | 1 | 2,
      lastReviewDay: r.stage === 1 ? null : r.errorDay + 1,
      stage: r.stage,
      dueDay: r.errorDay + 7,
    }),
  );
/** Ratings of some of the keys; the others are missing (R0). */
const RATINGS = fc
  .array(fc.tuple(fc.constantFrom(...TRAINING_SERIES_PATTERNS), fc.integer({ min: 700, max: 1800 }), fc.integer({ min: 0, max: 60 })), { maxLength: 12 })
  .map((xs) => new Map<SeriesRatingKey, Rating>(xs.map(([k, rating, n]) => [k, { rating, n }])));
const PACE = fc.integer({ min: PACE_MIN, max: PACE_MAX_SERIES });
/** The target of the exercise (targetDifficulty of its rating): from below every kind to above every kind. */
const EXERCISE_TARGET = fc.integer({ min: 600, max: 1500 });

/**
 * The kinds an ordinary place may take at the exercise target `target` (0.5.1, G4), written apart from the code: those
 * whose easiest item is at most target + 100; with none, those with the lowest minimum.
 */
function allowedKinds(target: number): SeriesRatingKey[] {
  const fit = TRAINING_SERIES_PATTERNS.filter((k) => SERIES_KIND_D_MIN[k] <= target + 100);
  if (fit.length > 0) return fit;
  const lowest = Math.min(...TRAINING_SERIES_PATTERNS.map((k) => SERIES_KIND_D_MIN[k]));
  return TRAINING_SERIES_PATTERNS.filter((k) => SERIES_KIND_D_MIN[k] === lowest);
}

/** The reviews that take the first places, written apart from the code: the first due ones of different kinds, at most two. */
function expectedReviews(due: readonly ReviewDue[], size: number): ReviewDue[] {
  const out: ReviewDue[] = [];
  for (const d of due) if (out.length < Math.min(REVIEW_PER_SET, size) && !out.some((o) => o.pattern === d.pattern)) out.push(d);
  return out;
}

const ratingOf = (ratings: ReadonlyMap<SeriesRatingKey, Rating>, k: SeriesRatingKey): number => ratings.get(k)?.rating ?? R0;

/** The task of a review place: new numbers at the D of the chain (§4.6 rule 5, Р17). */
function reviewTask(d: ReviewDue, seed: number): TaskItem {
  if (d.pattern === 's_replace') return generateTask('s_replace', seed, d.difficulty);
  return seriesTask(generateItem(d.pattern as FamilyId, d.difficulty, seed), d.difficulty);
}

/** The task of an ordinary place of kind `k` (§2.11): a family at the Elo target, s_replace at its structural target. */
function ordinaryTask(k: SeriesRatingKey, ratings: ReadonlyMap<SeriesRatingKey, Rating>, seed: number): TaskItem {
  const target = targetDifficulty(ratingOf(ratings, k));
  if (k === 's_replace') return generateTask('s_replace', seed, structTarget(target, REPLACE_D_MAX));
  return seriesTask(generateTrainingItem(k, target, seed), target);
}

/**
 * The kinds and seeds of the places replayed from the rng, written apart from the code: a seed per review, then per
 * ordinary place pickWeighted by familyWeights over the allowed kinds of the exercise target and a seed.
 */
function replayedPlaces(rngSeed: number, ratings: ReadonlyMap<SeriesRatingKey, Rating>, reviews: readonly ReviewDue[], size: number, target: number): [string, number][] {
  const rng = createRng(rngSeed);
  const out: [string, number][] = reviews.map((d) => [d.pattern, rng.int(0, 0x7fffffff)]);
  const allowed = allowedKinds(target);
  const weights = familyWeights(allowed.map((k) => ratingOf(ratings, k)));
  while (out.length < size) {
    const kind = pickWeighted(allowed, weights, rng);
    out.push([kind, rng.int(0, 0x7fffffff)]);
  }
  return out;
}

const sameRatings = (r: number): Map<SeriesRatingKey, Rating> => new Map(TRAINING_SERIES_PATTERNS.map((k) => [k, { rating: r, n: 30 }]));

describe('composeSeriesSet', () => {
  it('puts the due reviews first: new numbers at the D of the chain, the review number, the limit at the target of the kind', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }), SEED, RATINGS, PACE, fc.array(DUE, { minLength: 1, maxLength: 4 }), EXERCISE_TARGET, (size, rngSeed, ratings, pace, due, target) => {
        const set = composeSeriesSet({ size, rng: createRng(rngSeed), ratings, pace, due, target });
        expect(set).toHaveLength(size);
        const reviews = expectedReviews(due, size);
        expect(set.map((p) => p.review)).toEqual([...reviews.map((d) => d.stage), ...Array<null>(size - reviews.length).fill(null)]);
        expect(set.map((p) => [p.task.pattern, p.task.seed])).toEqual(replayedPlaces(rngSeed, ratings, reviews, size, target));
        for (const [k, place] of set.entries()) {
          const d = reviews[k];
          const kind = place.task.pattern as SeriesRatingKey;
          expect(place.task).toEqual(d === undefined ? ordinaryTask(kind, ratings, place.task.seed) : reviewTask(d, place.task.seed));
          expect(place.timeLimitMs).toBe(seriesLimitMs(targetDifficulty(ratingOf(ratings, kind)), place.task.difficulty, pace));
        }
      }),
      RUNS,
    );
  });

  it('at its real size (3–10 places, with and without reviews) every place asks for its own target and seed, and no task repeats', () => {
    fc.assert(
      fc.property(fc.integer({ min: 3, max: 10 }), SEED, RATINGS, PACE, fc.array(DUE, { maxLength: 4 }), EXERCISE_TARGET, (size, rngSeed, ratings, pace, due, target) => {
        const set = composeSeriesSet({ size, rng: createRng(rngSeed), ratings, pace, due, target });
        expect(set).toHaveLength(size);
        const reviews = expectedReviews(due, size);
        expect(set.map((p) => [p.task.pattern, p.task.seed])).toEqual(replayedPlaces(rngSeed, ratings, reviews, size, target));
        for (const [k, place] of set.entries()) {
          const d = reviews[k];
          const kind = place.task.pattern as SeriesRatingKey;
          const t = targetDifficulty(ratingOf(ratings, kind));
          expect(place.review).toBe(d?.stage ?? null);
          expect(place.task.targetD).toBe(d !== undefined ? d.difficulty : kind === 's_replace' ? structTarget(t, REPLACE_D_MAX) : t);
          expect(place.timeLimitMs).toBe(seriesLimitMs(t, place.task.difficulty, pace));
          // s_replace places are regenerated by the properties of sizes 1–3: here they would double the run time.
          if (d === undefined && kind !== 's_replace') expect(place.task).toEqual(ordinaryTask(kind, ratings, place.task.seed));
        }
        const triples = set.map((p) => `${p.task.pattern}:${String(p.task.seed)}:${String(p.task.difficulty)}`);
        expect(new Set(triples).size).toBe(size);
      }),
      { numRuns: 200 },
    );
    // 200 sets, not 1000: a set of 3–10 series costs about 30 ms to build, and both faults this property guards against
    // (a drifted target, a reused seed from the third ordinary place on) show on the first set that is long enough.
  });

  it('fills the other places with an allowed kind at the target of its rating, drawn in a fixed order from the rng', () => {
    fc.assert(
      // Sizes 1–2 only: each place is generated twice here, and an s_replace place below its dMin costs about 12 ms; the
      // sizes 3–10 are covered by the property of the real size above.
      fc.property(fc.integer({ min: 1, max: 2 }), SEED, RATINGS, PACE, EXERCISE_TARGET, (size, rngSeed, ratings, pace, target) => {
        const set = composeSeriesSet({ size, rng: createRng(rngSeed), ratings, pace, due: [], target });
        expect(set).toHaveLength(size);
        expect(set.map((p) => [p.task.pattern, p.task.seed])).toEqual(replayedPlaces(rngSeed, ratings, [], size, target));
        for (const place of set) {
          const kind = place.task.pattern as SeriesRatingKey;
          expect(allowedKinds(target)).toContain(kind);
          expect(place.review).toBeNull();
          expect(place.task).toEqual(ordinaryTask(kind, ratings, place.task.seed));
          expect(place.timeLimitMs).toBe(seriesLimitMs(targetDifficulty(ratingOf(ratings, kind)), place.task.difficulty, pace));
        }
      }),
      RUNS,
    );
  });

  it('is a pure function of its input: the same rng seed gives the same set', () => {
    const due: ReviewDue[] = [{ key: 'fib', pattern: 'fib', seed: 9, difficulty: 1200, errorDay: 3, done: 0, lastReviewDay: null, stage: 1, dueDay: 4 }];
    for (let s = 0; s < 5; s++) {
      const input = { size: 6, ratings: sameRatings(1300), pace: 3, due, target: targetDifficulty(1300) };
      expect(composeSeriesSet({ ...input, rng: createRng(s) })).toEqual(composeSeriesSet({ ...input, rng: createRng(s) }));
    }
  });

  it('takes at most two reviews, of different kinds, the first due ones', () => {
    const due = (pattern: SeriesRatingKey, seed: number): ReviewDue => ({
      key: pattern, pattern, seed, difficulty: 1100, errorDay: 10, done: 1, lastReviewDay: 11, stage: 2, dueDay: 13,
    });
    const set = composeSeriesSet({ size: 6, rng: createRng(5), ratings: new Map(), pace: 0, due: [due('geom', 1), due('geom', 2), due('s_replace', 3), due('arith', 4)], target: targetDifficulty(R0) });
    expect(set.map((p) => p.review)).toEqual([2, 2, null, null, null, null]);
    expect(set.slice(0, 2).map((p) => p.task.pattern)).toEqual(['geom', 's_replace']);
    expect(set[0]?.task.targetD).toBe(1100);
    expect(set[1]?.task.targetD).toBe(1100);
    const one = composeSeriesSet({ size: 1, rng: createRng(5), ratings: new Map(), pace: 0, due: [due('geom', 1), due('s_replace', 3)], target: targetDifficulty(R0) });
    expect(one.map((p) => [p.task.pattern, p.review])).toEqual([['geom', 2]]);
  });

  it('gives 30 s to every task at ratings 1000 (missing ratings are R0) and at rating 1500 with pace 0', () => {
    for (const [ratings, rating] of [[sameRatings(1000), 1000], [new Map<SeriesRatingKey, Rating>(), R0], [sameRatings(1500), 1500]] as const) {
      for (let s = 0; s < 8; s++) {
        const set = composeSeriesSet({ size: 10, rng: createRng(s), ratings, pace: 0, due: [], target: targetDifficulty(rating) });
        for (const p of set) expect(p.timeLimitMs).toBe(30_000);
      }
    }
  });

  it('at rating 1500 and pace 8 every limit is the 0.3.0 limit, but never below 7.5 s', () => {
    const ratings = sameRatings(1500);
    const target = targetDifficulty(1500);
    for (let s = 0; s < 8; s++) {
      const set = composeSeriesSet({ size: 10, rng: createRng(s), ratings, pace: 8, due: [], target });
      for (const p of set) {
        expect(p.timeLimitMs).toBeGreaterThanOrEqual(7500);
        expect(p.timeLimitMs).toBe(Math.max(itemTimeLimit(target, p.task.difficulty), 7500));
      }
    }
  });

  it('brings a weak kind more often than a strong one (familyWeights over the 12 keys, all allowed at the target 1400)', () => {
    const ratings = sameRatings(1400);
    ratings.set('arith', { rating: 800, n: 30 });
    ratings.set('s_replace', { rating: 1000, n: 30 });
    const count = new Map<string, number>();
    for (let s = 0; s < 40; s++) {
      for (const p of composeSeriesSet({ size: 10, rng: createRng(s), ratings, pace: 0, due: [], target: 1400 })) count.set(p.task.pattern, (count.get(p.task.pattern) ?? 0) + 1);
    }
    // weights: arith 4, s_replace 3, the others 1 (of 17): about 94, 71 and 24 of 400.
    expect(count.get('arith') ?? 0).toBeGreaterThan(2 * (count.get('geom') ?? 0));
    expect(count.get('s_replace') ?? 0).toBeGreaterThan(count.get('geom') ?? 0);
    expect(count.get('geom') ?? 0).toBeGreaterThan(0);
  });

  it('a new learner (no ratings, target 809) gets arith only, the one kind whose easiest item is within target + 100 (0.5.1, G4)', () => {
    for (let s = 0; s < 8; s++) {
      const set = composeSeriesSet({ size: 10, rng: createRng(s), ratings: new Map(), pace: PACE_MIN, due: [], target: targetDifficulty(R0) });
      expect(new Set(set.map((p) => p.task.pattern))).toEqual(new Set(['arith']));
      // At PACE_MIN the limit of a series is 60 s.
      for (const p of set) expect(p.timeLimitMs).toBe(60_000);
    }
  });

  it('the kinds come in one by one as the exercise target rises: at 850 geom joins, at 1299 all but opcycle (1400)', () => {
    const kindsAt = (target: number): Set<string> => {
      const kinds = new Set<string>();
      for (let s = 0; s < 12; s++) for (const p of composeSeriesSet({ size: 10, rng: createRng(s), ratings: new Map(), pace: 0, due: [], target })) kinds.add(p.task.pattern);
      return kinds;
    };
    expect(kindsAt(850)).toEqual(new Set(['arith', 'geom']));
    expect(kindsAt(900)).toEqual(new Set(['arith', 'geom', 'letters']));
    expect(kindsAt(1299)).toEqual(new Set(TRAINING_SERIES_PATTERNS.filter((k) => k !== 'opcycle')));
  });

  it('with no kind within target + 100 the kind with the lowest minimum (arith) fills the set', () => {
    const set = composeSeriesSet({ size: 10, rng: createRng(3), ratings: new Map(), pace: 0, due: [], target: 650 });
    expect(new Set(set.map((p) => p.task.pattern))).toEqual(new Set(['arith']));
  });

  it('reviews are not held back by the target: a review of opcycle comes in a set that is otherwise arith', () => {
    const review: ReviewDue = { key: 'opcycle', pattern: 'opcycle', seed: 4, difficulty: 1450, errorDay: 1, done: 0, lastReviewDay: null, stage: 1, dueDay: 2 };
    const set = composeSeriesSet({ size: 5, rng: createRng(2), ratings: new Map(), pace: 0, due: [review], target: targetDifficulty(R0) });
    expect(set.map((p) => p.task.pattern)).toEqual(['opcycle', 'arith', 'arith', 'arith', 'arith']);
    expect(set[0]?.review).toBe(1);
  });

  it('throws RangeError for a size that is not a positive integer and for a review of a kind that is not a series kind', () => {
    const base = { rng: createRng(1), ratings: new Map<SeriesRatingKey, Rating>(), pace: 0, due: [], target: targetDifficulty(R0) };
    for (const size of [0, -1, 1.5, Number.NaN]) expect(() => composeSeriesSet({ ...base, size })).toThrow(RangeError);
    const review = (pattern: PatternId): ReviewDue => ({ key: pattern, pattern, seed: 1, difficulty: 1000, errorDay: 0, done: 0, lastReviewDay: null, stage: 1, dueDay: 1 });
    for (const p of ['m_addsub', 'powstep'] as const) expect(() => composeSeriesSet({ ...base, size: 3, due: [review(p)] })).toThrow(RangeError);
  });
});
