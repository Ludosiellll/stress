/**
 * The state of each «Счёт и логика» exercise (spec §4.9): a pure function of the history. One set at a time (applySet)
 * is the only rule of the rating and the pace, both for the controller after a set and for the full rebuild (Р11).
 */
import { R0, TARGET_GAP, updateRating, type Rating } from './elo';
import { itemEffectiveDifficulty } from './itemLimit';
import { EXERCISE_D_RANGE, PACE_MAX, PACE_MAX_SERIES, PACE_MIN, desiredPace, paceAfterSet, type PaceState } from './logicPace';
import { LOGIC_EXERCISE_IDS, patternOwner, type LogicExerciseId, type PatternId, type SeriesRatingKey } from './types';

export interface ExerciseState {
  exercise: LogicExerciseId;
  /** Number series: the mean rating of their keys and the sum of n (only for the words about difficulty and the day plan). */
  rating: number;
  n: number;
  pace: number;
  paceWindow: readonly boolean[];
  /** startedAt of the last set in a counted session; null — none. */
  lastTrainedAt: string | null;
  sets: number;
}

/** An item of a counted session (training, free, logic); exercise — the module of its block. Callers pass only such items. */
export interface LogicDeriveItem {
  blockId: string;
  exercise: LogicExerciseId;
  family: PatternId;
  difficulty: number;
  dEff: number | null;
  correct: boolean;
  timeMs: number;
  timeLimitMs: number | null;
  at: string;
}

/** A set block of a counted session: the module of the block is the exercise. */
export interface SetBoundary {
  blockId: string;
  exercise: LogicExerciseId;
  startedAt: string;
}

/** The stats of a pattern look at its last 12 items. */
export const PATTERN_WINDOW = 12;

/** n, correct — over the last 12 items of the pattern; sinceLast — items of the exercise after its last item (null — never). */
export interface PatternStat {
  n: number;
  correct: number;
  sinceLast: number | null;
}

/** A series key enters the exercise's rating from this many items on (as meanFamilyRating). */
const MIN_RATED_ITEMS = 10;

/**
 * The state before the first set (0.5.1, G1–G2): pace PACE_MIN, twice the time; the rating min(R0, lowest D of the
 * exercise + TARGET_GAP), so the first target is the lowest D of the exercise when R0 would ask for more («Устный счёт»:
 * ≈ 890.85, target 700). Number series have no range and start at R0, as their rating without a kind of 10 tasks.
 */
export function defaultExerciseState(exercise: LogicExerciseId): ExerciseState {
  const rating = exercise === 'numseries' ? R0 : Math.min(R0, EXERCISE_D_RANGE[exercise].min + TARGET_GAP);
  return { exercise, rating, n: 0, pace: PACE_MIN, paceWindow: [], lastTrainedAt: null, sets: 0 };
}

/** Chronological order of ISO strings by instant; text order if either does not parse. */
function compareTime(a: string, b: string): number {
  const d = Date.parse(a) - Date.parse(b);
  return Number.isNaN(d) ? Number(a > b) - Number(a < b) : d;
}

/** A correct answer within the limit; without a limit, a correct answer (Р11). */
function isSuccess(item: LogicDeriveItem): boolean {
  return item.correct && (item.timeLimitMs === null || item.timeMs <= item.timeLimitMs);
}

/** The stored D_eff, or the one of the stored limit (40 s for rows before 0.2.0). */
function effectiveDOf(item: LogicDeriveItem): number {
  return item.dEff ?? itemEffectiveDifficulty(item);
}

function isSeriesKey(p: PatternId): p is SeriesRatingKey {
  return patternOwner(p) === 'numseries';
}

/** The mean rating of the keys with 10 items or more (R0 without them), and the sum of n over all keys (Р11). */
function seriesRating(ratings: ReadonlyMap<SeriesRatingKey, Rating>): { rating: number; n: number } {
  const rated = [...ratings.values()].filter((r) => r.n >= MIN_RATED_ITEMS);
  const n = [...ratings.values()].reduce((sum, r) => sum + r.n, 0);
  return { rating: rated.length === 0 ? R0 : rated.reduce((sum, r) => sum + r.rating, 0) / rated.length, n };
}

/**
 * One set over the state of its exercise (Р11): the items in order of their answers move the rating by updateRating
 * against their D_eff (number series: the rating of the item's family or s_replace); then the pace moves by paceAfterSet
 * with the desired pace of the rating after the set (number series: desired 8, maximum 8); a set without items keeps the
 * pace and its window (L-R6). The set counts and its start becomes lastTrainedAt. RangeError for a set of another
 * exercise and for a series set with an item that is not a series.
 */
export function applySet(
  prev: ExerciseState,
  seriesRatings: ReadonlyMap<SeriesRatingKey, Rating>,
  set: SetBoundary,
  items: readonly LogicDeriveItem[],
): { state: ExerciseState; seriesRatings: ReadonlyMap<SeriesRatingKey, Rating> } {
  if (prev.exercise !== set.exercise) {
    throw new RangeError(`applySet: a set of ${set.exercise} over the state of ${prev.exercise}`);
  }
  const ordered = [...items].sort((a, b) => compareTime(a.at, b.at));
  const successes = ordered.map(isSuccess);
  const paceState = { pace: prev.pace, window: prev.paceWindow };
  /** paceAfterSet with this desired pace and maximum; an empty set leaves the pace alone (L-R6). */
  const paceAfter = (desired: number, max: number): PaceState => (ordered.length === 0 ? paceState : paceAfterSet(paceState, successes, desired, max));
  const counted = { exercise: prev.exercise, lastTrainedAt: set.startedAt, sets: prev.sets + 1 };

  if (set.exercise === 'numseries') {
    const ratings = new Map(seriesRatings);
    for (const it of ordered) {
      const key = it.family;
      if (!isSeriesKey(key)) throw new RangeError(`applySet: ${key} is not a number-series pattern`);
      ratings.set(key, updateRating(ratings.get(key) ?? { rating: R0, n: 0 }, effectiveDOf(it), isSuccess(it)));
    }
    const pace = paceAfter(PACE_MAX_SERIES, PACE_MAX_SERIES);
    return { state: { ...counted, ...seriesRating(ratings), pace: pace.pace, paceWindow: pace.window }, seriesRatings: ratings };
  }

  let rating: Rating = { rating: prev.rating, n: prev.n };
  for (const it of ordered) rating = updateRating(rating, effectiveDOf(it), isSuccess(it));
  const pace = paceAfter(desiredPace(rating.rating, EXERCISE_D_RANGE[set.exercise]), PACE_MAX);
  return { state: { ...counted, rating: rating.rating, n: rating.n, pace: pace.pace, paceWindow: pace.window }, seriesRatings };
}

/**
 * The states of the nine exercises: applySet over the sets from the default states. Sets go by startedAt (equal ones in
 * input order), the items of a set by `at`; items whose block is not among the sets are left out.
 */
export function deriveExerciseStates(items: readonly LogicDeriveItem[], sets: readonly SetBoundary[]): Record<LogicExerciseId, ExerciseState> {
  const states = Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, defaultExerciseState(e)])) as Record<LogicExerciseId, ExerciseState>;
  const byBlock = new Map<string, LogicDeriveItem[]>();
  for (const it of items) {
    const rows = byBlock.get(it.blockId);
    if (rows === undefined) byBlock.set(it.blockId, [it]);
    else rows.push(it);
  }
  let seriesRatings: ReadonlyMap<SeriesRatingKey, Rating> = new Map();
  for (const set of [...sets].sort((a, b) => compareTime(a.startedAt, b.startedAt))) {
    const next = applySet(states[set.exercise], seriesRatings, set, byBlock.get(set.blockId) ?? []);
    states[set.exercise] = next.state;
    seriesRatings = next.seriesRatings;
  }
  return states;
}

/**
 * Per pattern of the history, by the time of the answer (Р22): n and correct (a success, Р11) over its last 12 items;
 * sinceLast — the items of the same exercise (the `exercise` field) after its last item. Patterns without items have no
 * entry.
 */
export function patternStats(items: readonly LogicDeriveItem[]): Map<PatternId, PatternStat> {
  const seen = Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, 0])) as Record<LogicExerciseId, number>;
  const byPattern = new Map<PatternId, { successes: boolean[]; exercise: LogicExerciseId; index: number }>();
  for (const it of [...items].sort((a, b) => compareTime(a.at, b.at))) {
    const index = seen[it.exercise]++;
    const entry = byPattern.get(it.family);
    if (entry === undefined) {
      byPattern.set(it.family, { successes: [isSuccess(it)], exercise: it.exercise, index });
    } else {
      entry.successes.push(isSuccess(it));
      entry.exercise = it.exercise;
      entry.index = index;
    }
  }
  const stats = new Map<PatternId, PatternStat>();
  for (const [pattern, { successes, exercise, index }] of byPattern) {
    const recent = successes.slice(-PATTERN_WINDOW);
    stats.set(pattern, { n: recent.length, correct: recent.filter(Boolean).length, sinceLast: seen[exercise] - index - 1 });
  }
  return stats;
}
