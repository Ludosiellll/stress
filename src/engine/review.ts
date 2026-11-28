/**
 * «Работа над ошибками» (spec §4.6, Р12): a mistake comes back as a new task of the same kind on day +1, +3 and +7. The
 * state is derived from the recorded history alone; there is no table of its own.
 */
import { patternOwner, type PatternId } from './types';

/** The session kinds a history row may come from; equals SessionKind once task I1a extends it. */
export type ReviewSessionKind = 'logic' | 'free' | 'training' | 'mock' | 'diagnostic';

/**
 * A task of the history, in the order of the answers. answered — given_text is not NULL; day — localDayNumber(at);
 * modern — answer_text is filled (0.4.0 and newer); flagged — marked «Задание с ошибкой?»; bank — the pattern is a bank
 * pattern (false for number-series families).
 */
export interface ReviewInput {
  pattern: PatternId;
  seed: number;
  difficulty: number;
  correct: boolean;
  answered: boolean;
  day: number;
  kind: ReviewSessionKind;
  reviewStage: 1 | 2 | 3 | null;
  modern: boolean;
  flagged: boolean;
  bank: boolean;
}

/** Review k is due REVIEW_OFFSETS[k − 1] days after the mistake. */
export const REVIEW_OFFSETS = [1, 3, 7] as const;

export interface ReviewChain {
  /** Generated kinds: the pattern; banks: `${pattern}:${seed}`. */
  key: string;
  pattern: PatternId;
  /** A bank: the record number (the same record comes back); a generator: the seed of the wrong task. */
  seed: number;
  /** D of the wrong task. */
  difficulty: number;
  /** localDayNumber of the mistake. */
  errorDay: number;
  /** How many reviews were already answered correctly. */
  done: 0 | 1 | 2;
  lastReviewDay: number | null;
}

export interface ReviewDue extends ReviewChain {
  stage: 1 | 2 | 3;
  dueDay: number;
}

/** The review number that follows `done` correct reviews. */
const STAGE_AFTER = [1, 2, 3] as const;

/**
 * Whether a row takes part in the chains at all (Р12): not a row before 0.4.0, not the «Проверка», not a task of «Как на
 * тесте» left without an answer, not a flagged task, not a kind of «Как на тесте» only.
 */
function counts(row: ReviewInput): boolean {
  if (!row.modern || row.flagged || row.kind === 'diagnostic') return false;
  if (row.kind === 'mock' && !row.answered) return false;
  return patternOwner(row.pattern) !== 'mock';
}

/**
 * The open chains of a history (§4.6 rules 1 and 3, Р12). The rows go in the order given (the order of the answers). A
 * wrong answer of a counted row (a timeout and a skip in a set are wrong too) starts the chain of its key, or starts it
 * again: the day of the answer, done 0, the seed and D of that task. A correct answer to a review task (reviewStage not
 * null) moves an open chain one review on and keeps its day; the third one closes it. A correct ordinary answer never
 * touches a chain, and rows that do not count (see `counts`) neither start, move nor restart one. The chains come in
 * the order of their last mistakes. It never decides when a review is due or which reviews enter a set.
 */
export function reviewChains(items: readonly ReviewInput[]): ReviewChain[] {
  const open = new Map<string, ReviewChain>();
  for (const row of items) {
    if (!counts(row)) continue;
    const key = row.bank ? `${row.pattern}:${String(row.seed)}` : row.pattern;
    if (!row.correct) {
      open.delete(key);
      open.set(key, { key, pattern: row.pattern, seed: row.seed, difficulty: row.difficulty, errorDay: row.day, done: 0, lastReviewDay: null });
      continue;
    }
    const chain = open.get(key);
    if (row.reviewStage === null || chain === undefined) continue;
    if (chain.done === 2) open.delete(key);
    else open.set(key, { ...chain, done: chain.done === 0 ? 1 : 2, lastReviewDay: row.day });
  }
  return [...open.values()];
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The reviews due on `today` (§4.6 rules 2 and 4, Р12): the chains of the kinds in `patterns` whose next review —
 * number done + 1 — is due on max(errorDay + REVIEW_OFFSETS[done], lastReviewDay + 1) or earlier, so a review waits for
 * the first set of its exercise on that day or later, and one chain gives at most one review a day. Ordered by the due
 * day, then the day of the mistake, then the pattern (as strings), then the seed. It returns every due review: which of
 * them enter a set (at most two, of different kinds) is decided by composeSet.
 */
export function dueReviews(chains: readonly ReviewChain[], patterns: readonly PatternId[], today: number): ReviewDue[] {
  const wanted = new Set(patterns);
  return chains
    .filter((c) => wanted.has(c.pattern))
    .map((c): ReviewDue => {
      const byOffset = c.errorDay + REVIEW_OFFSETS[c.done];
      const dueDay = c.lastReviewDay === null ? byOffset : Math.max(byOffset, c.lastReviewDay + 1);
      return { ...c, stage: STAGE_AFTER[c.done], dueDay };
    })
    .filter((d) => d.dueDay <= today)
    .sort((a, b) => a.dueDay - b.dueDay || a.errorDay - b.errorDay || byText(a.pattern, b.pattern) || a.seed - b.seed);
}
