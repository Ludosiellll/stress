/**
 * The composition of a «Счёт и логика» set (spec §4.4, Р13): which kind of task fills each place, and the target D and
 * seed of each place. The engine knows the kinds only through the PatternMeta it is given; the tasks themselves are
 * built by assembleSet (src/modules/tasks/assemble.ts).
 */
import type { PatternStat } from './deriveLogic';
import { pickWeighted } from './elo';
import type { ReviewDue } from './review';
import type { Rng } from './rng';
import { ALL_PATTERN_IDS, type LessonId, type PatternId } from './types';

export type { PatternStat } from './deriveLogic';

/** At most this many reviews in a set (rule 1). */
export const REVIEW_PER_SET = 2;
/** A kind not seen in the last 40 items of its exercise is forced into the set (rule 4). */
export const STARVE_AFTER = 40;

export interface PatternMeta {
  id: PatternId;
  dMin: number;
  dMax: number;
  lesson: LessonId | null;
}

export interface SetSlot {
  pattern: PatternId;
  targetD: number;
  seed: number;
  review: 1 | 2 | 3 | null;
  bankSeed: number | null;
}

/** Rule 2: a kind is available when dMin ≤ structTarget + 50 and dMax ≥ structTarget − 150 (0.5.1, G3: was + 100). */
const AVAILABLE_ABOVE = 50;
const AVAILABLE_BELOW = 150;
/** Rule 4: at most two forced kinds. */
const MAX_STARVING = 2;
/** Rule 6: at most two lessons not yet shown. */
const MAX_NEW_LESSONS = 2;
/** Rule 7: the target of a place is structTarget + U[−50..50]. */
const TARGET_SPREAD = 50;
const MAX_SEED = 2 ** 31 - 1;

/** A place before its target and seed: a review keeps its chain, an ordinary place its kind. */
type Place = { review: ReviewDue } | { meta: PatternMeta };

/**
 * Rule 3: w = 1 + 2·(1 − a), a = (correct + 1)/(n + 2); without history n = 0 and w = 2. A stat with correct > n is a
 * caller error: its weight would leave [1; 3] (and pickWeighted rejects a negative one).
 */
function weightOf(stat: PatternStat | undefined): number {
  const n = stat?.n ?? 0;
  const correct = stat?.correct ?? 0;
  return 1 + 2 * (1 - (correct + 1) / (n + 2));
}

/** Rule 2: the available kinds; when there are none, the kinds whose range ends nearest to the target. */
function availableOf(patterns: readonly PatternMeta[], target: number): PatternMeta[] {
  const fit = patterns.filter((m) => m.dMin <= target + AVAILABLE_ABOVE && m.dMax >= target - AVAILABLE_BELOW);
  if (fit.length > 0) return fit;
  const gap = (m: PatternMeta): number => Math.max(m.dMin - target, target - m.dMax);
  const nearest = Math.min(...patterns.map(gap));
  return patterns.filter((m) => gap(m) === nearest);
}

/** Rule 4: never seen, or not seen in the last STARVE_AFTER items of the exercise. */
const isStarving = (stat: PatternStat | undefined): boolean => stat === undefined || stat.sinceLast === null || stat.sinceLast >= STARVE_AFTER;

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * The places of a set, by the seven rules of §4.4 in their order. (1) The first places are reviews: the first due
 * reviews of different kinds, at most REVIEW_PER_SET (`due` is already sorted, dueReviews). (2) The available kinds:
 * dMin ≤ structTarget + 50 and dMax ≥ structTarget − 150; with none, the kinds whose range ends nearest to the target.
 * (4) Right after the reviews, at most two available kinds never seen or not seen in the last STARVE_AFTER items — never
 * seen first (in the order of PATTERN_IDS), then the longest ago, ties by PATTERN_IDS; not a kind a review took. (5) Every
 * other place is pickWeighted over the available kinds by the weights of rule 3, without the kind of the place before
 * and the kinds already taken ⌈size/3⌉ times (reviews count); (6) a kind that would bring a third lesson not yet shown
 * is left out of the choice. When these leave no kind they give way one by one: the limit, the neighbour, the lesson
 * (Р13); a forced kind of a third lesson is passed over. (7) An ordinary place asks for structTarget + U[−50..50] within
 * the range of its kind; a review asks for the D of its chain and carries its number and, for a bank chain, the record
 * (bankSeed). Every place gets a new seed from 0 to 2^31 − 1. The rng is drawn in a fixed order — first one next() per
 * weighted place, then per place the offset (not for a review) and the seed — so a set is reproduced from its rng.
 * RangeError for a size that is not a positive integer, a target that is not finite and an empty list of kinds. It
 * never builds a task, never reads a bank and never filters `due` by exercise: that is dueReviews and assembleSet.
 */
export function composeSet(i: {
  size: number;
  structTarget: number;
  rng: Rng;
  patterns: readonly PatternMeta[];
  stats: ReadonlyMap<PatternId, PatternStat>;
  due: readonly ReviewDue[];
  lessonsSeen: ReadonlySet<LessonId>;
}): SetSlot[] {
  if (!Number.isInteger(i.size) || i.size < 1) throw new RangeError(`composeSet: size must be a positive integer, got ${String(i.size)}`);
  if (!Number.isFinite(i.structTarget)) throw new RangeError(`composeSet: structTarget must be finite, got ${String(i.structTarget)}`);
  if (i.patterns.length === 0) throw new RangeError('composeSet: no patterns to choose from');

  const available = availableOf(i.patterns, i.structTarget);
  const lessonOf = new Map(i.patterns.map((m) => [m.id, m.lesson]));
  const places: Place[] = [];
  const kinds: PatternId[] = [];
  const counts = new Map<PatternId, number>();
  const newLessons = new Set<LessonId>();

  const take = (pattern: PatternId, place: Place): void => {
    places.push(place);
    kinds.push(pattern);
    counts.set(pattern, (counts.get(pattern) ?? 0) + 1);
    const lesson = lessonOf.get(pattern) ?? null;
    if (lesson !== null && !i.lessonsSeen.has(lesson)) newLessons.add(lesson);
  };
  const lessonFits = (m: PatternMeta): boolean =>
    m.lesson === null || i.lessonsSeen.has(m.lesson) || newLessons.has(m.lesson) || newLessons.size < MAX_NEW_LESSONS;

  // 1. Reviews.
  const reviews = Math.min(REVIEW_PER_SET, i.size);
  for (const review of i.due) {
    if (places.length === reviews) break;
    if (!kinds.includes(review.pattern)) take(review.pattern, { review });
  }

  // 4. Kinds not seen for long.
  const since = (m: PatternMeta): number => i.stats.get(m.id)?.sinceLast ?? Infinity;
  const order = (m: PatternMeta): number => ALL_PATTERN_IDS.indexOf(m.id);
  const starving = available
    .filter((m) => !kinds.includes(m.id) && isStarving(i.stats.get(m.id)))
    .sort((a, b) => (since(a) === since(b) ? order(a) - order(b) : since(b) - since(a)));
  const forcedUpTo = Math.min(places.length + MAX_STARVING, i.size);
  for (const meta of starving) {
    if (places.length === forcedUpTo) break;
    if (lessonFits(meta)) take(meta.id, { meta });
  }

  // 5–6. The weighted choice with its exclusions, which give way in the order: the limit, the neighbour, the lesson.
  const cap = Math.ceil(i.size / 3);
  const candidates = (): PatternMeta[] => {
    const prev = kinds.at(-1);
    const belowCap = (m: PatternMeta): boolean => (counts.get(m.id) ?? 0) < cap;
    const notPrev = (m: PatternMeta): boolean => m.id !== prev;
    for (const rules of [[belowCap, notPrev, lessonFits], [notPrev, lessonFits], [lessonFits]]) {
      const fit = available.filter((m) => rules.every((rule) => rule(m)));
      if (fit.length > 0) return fit;
    }
    return available;
  };
  while (places.length < i.size) {
    const fit = candidates();
    const meta = pickWeighted(
      fit,
      fit.map((m) => weightOf(i.stats.get(m.id))),
      i.rng,
    );
    take(meta.id, { meta });
  }

  // 7. Target and seed of each place.
  return places.map((place): SetSlot => {
    if ('review' in place) {
      const { review } = place;
      const seed = i.rng.int(0, MAX_SEED);
      return { pattern: review.pattern, targetD: review.difficulty, seed, review: review.stage, bankSeed: review.key !== review.pattern ? review.seed : null };
    }
    const { meta } = place;
    const targetD = clamp(i.structTarget + i.rng.int(-TARGET_SPREAD, TARGET_SPREAD), meta.dMin, meta.dMax);
    const seed = i.rng.int(0, MAX_SEED);
    return { pattern: meta.id, targetD, seed, review: null, bankSeed: null };
  });
}
