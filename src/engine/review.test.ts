import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { REVIEW_OFFSETS, dueReviews, reviewChains, type ReviewChain, type ReviewInput, type ReviewSessionKind } from './review';
import type { PatternId } from './types';

const RUNS = { numRuns: 1000 };

/** A correct ordinary answer of a 0.4.0 set on day 10, unless overridden. */
function row(over: Partial<ReviewInput> = {}): ReviewInput {
  return {
    pattern: 'm_mul',
    seed: 1,
    difficulty: 1000,
    correct: true,
    answered: true,
    day: 10,
    kind: 'logic',
    reviewStage: null,
    modern: true,
    flagged: false,
    bank: false,
    ...over,
  };
}

const wrong = (day: number, over: Partial<ReviewInput> = {}): ReviewInput => row({ correct: false, day, ...over });
const reviewed = (day: number, stage: 1 | 2 | 3, over: Partial<ReviewInput> = {}): ReviewInput => row({ day, reviewStage: stage, ...over });

/** The one chain of a history; fails the test when there is not exactly one. */
function onlyChain(items: readonly ReviewInput[]): ReviewChain {
  const chains = reviewChains(items);
  expect(chains).toHaveLength(1);
  return chains[0] as ReviewChain;
}

describe('REVIEW_OFFSETS', () => {
  it('brings a mistake back on day +1, +3 and +7', () => {
    expect(REVIEW_OFFSETS).toEqual([1, 3, 7]);
  });
});

describe('reviewChains and dueReviews: the days of a chain', () => {
  it('a mistake on day 10 opens a chain with the seed and D of that task, due on day 11', () => {
    const chain = onlyChain([wrong(10, { seed: 77, difficulty: 1040 })]);
    expect(chain).toEqual({ key: 'm_mul', pattern: 'm_mul', seed: 77, difficulty: 1040, errorDay: 10, done: 0, lastReviewDay: null });
    expect(dueReviews([chain], ['m_mul'], 10)).toEqual([]);
    expect(dueReviews([chain], ['m_mul'], 11)).toEqual([{ ...chain, stage: 1, dueDay: 11 }]);
    // The review waits for the exercise: a later day still has it due.
    expect(dueReviews([chain], ['m_mul'], 15)).toEqual([{ ...chain, stage: 1, dueDay: 11 }]);
  });

  it('a correct review on day 11 makes the second one due on day 13', () => {
    const chain = onlyChain([wrong(10), reviewed(11, 1)]);
    expect(chain).toMatchObject({ errorDay: 10, done: 1, lastReviewDay: 11 });
    expect(dueReviews([chain], ['m_mul'], 12)).toEqual([]);
    expect(dueReviews([chain], ['m_mul'], 13)).toEqual([{ ...chain, stage: 2, dueDay: 13 }]);
  });

  it('a second correct review on day 14 makes the third one due on max(10 + 7, 14 + 1) = 17', () => {
    const chain = onlyChain([wrong(10), reviewed(11, 1), reviewed(14, 2)]);
    expect(chain).toMatchObject({ done: 2, lastReviewDay: 14 });
    expect(dueReviews([chain], ['m_mul'], 16)).toEqual([]);
    expect(dueReviews([chain], ['m_mul'], 17)).toEqual([{ ...chain, stage: 3, dueDay: 17 }]);
  });

  it('a late review moves the next one to the day after it: max(10 + 3, 16 + 1) = 17', () => {
    const late = onlyChain([wrong(10), reviewed(16, 1)]);
    expect(dueReviews([late], ['m_mul'], 16)).toEqual([]);
    expect(dueReviews([late], ['m_mul'], 17)).toEqual([{ ...late, stage: 2, dueDay: 17 }]);
  });

  it('the third correct review closes the chain', () => {
    expect(reviewChains([wrong(10), reviewed(11, 1), reviewed(13, 2), reviewed(17, 3)])).toEqual([]);
  });

  it('a wrong review on day 13 starts the chain again from that day, with the seed and D of the review task', () => {
    const chain = onlyChain([wrong(10, { seed: 5 }), reviewed(11, 1), wrong(13, { reviewStage: 2, seed: 6, difficulty: 990 })]);
    expect(chain).toEqual({ key: 'm_mul', pattern: 'm_mul', seed: 6, difficulty: 990, errorDay: 13, done: 0, lastReviewDay: null });
    expect(dueReviews([chain], ['m_mul'], 14)).toEqual([{ ...chain, stage: 1, dueDay: 14 }]);
  });

  it('a wrong ordinary answer of the same kind starts an open chain again', () => {
    const chain = onlyChain([wrong(10, { seed: 5 }), reviewed(11, 1), wrong(12, { seed: 8 })]);
    expect(chain).toMatchObject({ seed: 8, errorDay: 12, done: 0, lastReviewDay: null });
  });

  it('a correct ordinary answer of the same kind leaves the chain as it is', () => {
    const chain = onlyChain([wrong(10, { seed: 5 }), row({ day: 11, seed: 9 }), reviewed(11, 1), row({ day: 12, seed: 10 })]);
    expect(chain).toEqual({ key: 'm_mul', pattern: 'm_mul', seed: 5, difficulty: 1000, errorDay: 10, done: 1, lastReviewDay: 11 });
  });

  it('a correct review answer without an open chain changes nothing', () => {
    expect(reviewChains([reviewed(11, 1), row({ day: 12 })])).toEqual([]);
  });

  it('a timed-out or skipped task of a set (correct false, no answer) starts a chain', () => {
    expect(onlyChain([wrong(10, { answered: false })])).toMatchObject({ errorDay: 10 });
    expect(onlyChain([wrong(10, { answered: false, kind: 'free' })])).toMatchObject({ errorDay: 10 });
  });

  it('a wrong answer given in «Как на тесте» starts a chain', () => {
    expect(onlyChain([wrong(10, { kind: 'mock', answered: true, pattern: 'p_of' })])).toMatchObject({ pattern: 'p_of', errorDay: 10 });
  });

  it.each<[string, Partial<ReviewInput>]>([
    ['a row of a version before 0.4.0 (answer_text empty)', { modern: false }],
    ['a task of the «Проверка»', { kind: 'diagnostic' }],
    ['a task of «Как на тесте» left without an answer', { kind: 'mock', answered: false }],
    ['a task marked «Задание с ошибкой?»', { flagged: true }],
    ['a kind of «Как на тесте» only (k_fact)', { pattern: 'k_fact', bank: true, kind: 'mock' }],
  ])('does not count %s: it neither starts a chain nor touches an open one', (_name, over) => {
    expect(reviewChains([wrong(10, over)])).toEqual([]);
    const open = [wrong(10, { pattern: over.pattern ?? 'm_mul', bank: over.bank ?? false, seed: 3 })];
    const before = reviewChains(open);
    expect(reviewChains([...open, wrong(12, { ...over, seed: 3 })])).toEqual(before);
    expect(reviewChains([...open, reviewed(11, 1, { ...over, seed: 3 })])).toEqual(before);
  });

  it('every other session kind starts a chain', () => {
    for (const kind of ['logic', 'free', 'training', 'mock'] as const satisfies readonly ReviewSessionKind[]) {
      expect(reviewChains([wrong(10, { kind })])).toHaveLength(1);
    }
  });

  it('a bank chain belongs to its record (two records of one kind — two chains), a generated one to its kind', () => {
    const chains = reviewChains([
      wrong(10, { pattern: 'v_odd', bank: true, seed: 4, difficulty: 950 }),
      wrong(10, { pattern: 'v_odd', bank: true, seed: 7, difficulty: 1250 }),
      wrong(10, { pattern: 'm_div', seed: 100 }),
      wrong(11, { pattern: 'm_div', seed: 200 }),
    ]);
    expect(chains.map((c) => [c.key, c.pattern, c.seed, c.difficulty, c.errorDay])).toEqual([
      ['v_odd:4', 'v_odd', 4, 950, 10],
      ['v_odd:7', 'v_odd', 7, 1250, 10],
      ['m_div', 'm_div', 200, 1000, 11],
    ]);
    // A correct review of record 7 does not move the chain of record 4.
    const after = reviewChains([wrong(10, { pattern: 'v_odd', bank: true, seed: 4 }), wrong(10, { pattern: 'v_odd', bank: true, seed: 7 }), reviewed(11, 1, { pattern: 'v_odd', bank: true, seed: 7 })]);
    expect(after.map((c) => [c.key, c.done])).toEqual([
      ['v_odd:4', 0],
      ['v_odd:7', 1],
    ]);
  });

  it('lists the open chains in the order of their last mistakes', () => {
    const chains = reviewChains([wrong(10, { pattern: 'm_div' }), wrong(11, { pattern: 'm_mul' }), wrong(12, { pattern: 'm_div' })]);
    expect(chains.map((c) => [c.pattern, c.errorDay])).toEqual([
      ['m_mul', 11],
      ['m_div', 12],
    ]);
  });
});

describe('dueReviews: the list and its order', () => {
  const chain = (pattern: PatternId, seed: number, errorDay: number, done: 0 | 1 | 2 = 0, lastReviewDay: number | null = null): ReviewChain => ({
    key: `${pattern}:${String(seed)}`,
    pattern,
    seed,
    difficulty: 1000,
    errorDay,
    done,
    lastReviewDay,
  });

  it('keeps only the kinds of the list and only the reviews due on `today` or earlier', () => {
    const chains = [chain('v_odd', 1, 10), chain('m_mul', 1, 10), chain('v_pair', 1, 12)];
    expect(dueReviews(chains, ['v_odd', 'v_pair'], 11).map((d) => d.key)).toEqual(['v_odd:1']);
    expect(dueReviews(chains, ['v_odd', 'v_pair'], 13).map((d) => d.key)).toEqual(['v_odd:1', 'v_pair:1']);
    expect(dueReviews(chains, [], 30)).toEqual([]);
  });

  it('orders by the due day, then the day of the mistake, then the kind as strings, then the seed', () => {
    const chains = [
      chain('v_pair', 1, 12), // due 13
      chain('v_odd', 9, 8, 1, 9), // due max(11, 10) = 11, error 8
      chain('v_odd', 2, 10), // due 11, error 10
      chain('v_antonym', 5, 10), // due 11, error 10, 'v_antonym' < 'v_odd'
      chain('v_odd', 1, 10), // due 11, error 10, seed 1 < 2
      chain('v_analogy', 3, 4, 2, 9), // due max(11, 10) = 11, error 4
    ];
    expect(dueReviews(chains, ['v_odd', 'v_pair', 'v_antonym', 'v_analogy'], 20).map((d) => [d.key, d.dueDay, d.stage])).toEqual([
      ['v_analogy:3', 11, 3],
      ['v_odd:9', 11, 2],
      ['v_antonym:5', 11, 1],
      ['v_odd:1', 11, 1],
      ['v_odd:2', 11, 1],
      ['v_pair:1', 13, 1],
    ]);
  });
});

/** The patterns of the property: two generated kinds and one bank kind whose records collide often. */
const KINDS = ['m_mul', 'm_div', 'v_odd'] as const satisfies readonly PatternId[];
const isBank = (p: PatternId): boolean => p === 'v_odd';
const keyOf = (r: ReviewInput): string => (r.bank ? `${r.pattern}:${String(r.seed)}` : r.pattern);

const ordinaryArb = fc.record({
  pattern: fc.constantFrom(...KINDS),
  seed: fc.integer({ min: 1, max: 3 }),
  correct: fc.boolean(),
  answered: fc.boolean(),
  kind: fc.constantFrom<ReviewSessionKind>('logic', 'free', 'training', 'mock', 'diagnostic'),
  modern: fc.oneof({ weight: 9, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
  flagged: fc.oneof({ weight: 9, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
});
const setArb = fc.record({
  reviewsCorrect: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
  ordinary: fc.array(ordinaryArb, { maxLength: 4 }),
});
/** A day with one or two sets: a second set the same day must not bring a chain back again. */
const dayArb = fc.record({ gap: fc.integer({ min: 1, max: 3 }), sets: fc.array(setArb, { minLength: 1, maxLength: 2 }) });

/** Counted by the rules (Р12): written independently of review.ts. */
const counted = (r: ReviewInput): boolean =>
  r.modern && r.kind !== 'diagnostic' && !(r.kind === 'mock' && !r.answered) && !r.flagged && r.pattern !== 'k_fact';

describe('reviewChains and dueReviews: property', () => {
  it('review number k comes no earlier than errorDay + REVIEW_OFFSETS[k − 1] and no earlier than the day after the last review', () => {
    const stages = [0, 0, 0];
    fc.assert(
      fc.property(fc.array(dayArb, { minLength: 1, maxLength: 30 }), (days) => {
        // Each set: the due reviews are answered first, then its ordinary tasks.
        const history: ReviewInput[] = [];
        let day = 0;
        for (const d of days) {
          day += d.gap;
          for (const s of d.sets) {
            for (const [j, due] of dueReviews(reviewChains(history), KINDS, day).entries()) {
              history.push(row({ pattern: due.pattern, seed: due.seed, bank: due.key !== due.pattern, day, reviewStage: due.stage, correct: s.reviewsCorrect[j % 3] ?? true }));
            }
            for (const o of s.ordinary) history.push(row({ ...o, day, bank: isBank(o.pattern) }));
          }
        }
        // An independent tracker over the history.
        const open = new Map<string, { errorDay: number; done: number; last: number | null }>();
        for (const r of history) {
          if (!counted(r)) continue;
          const key = keyOf(r);
          const chain = open.get(key);
          if (r.reviewStage !== null) {
            expect(chain).toBeDefined();
            if (chain === undefined) return;
            expect(r.reviewStage).toBe(chain.done + 1);
            stages[r.reviewStage - 1] = (stages[r.reviewStage - 1] ?? 0) + 1;
            expect(r.day).toBeGreaterThanOrEqual(chain.errorDay + (REVIEW_OFFSETS[r.reviewStage - 1] ?? Infinity));
            if (chain.last !== null) expect(r.day).toBeGreaterThanOrEqual(chain.last + 1);
          }
          if (!r.correct) open.set(key, { errorDay: r.day, done: 0, last: null });
          else if (r.reviewStage !== null && chain !== undefined) {
            if (chain.done === 2) open.delete(key);
            else open.set(key, { ...chain, done: chain.done + 1, last: r.day });
          }
        }
        expect(new Set(reviewChains(history).map((c) => c.key))).toEqual(new Set(open.keys()));
      }),
      RUNS,
    );
    // The runs reach every review number.
    for (const n of stages) expect(n).toBeGreaterThan(100);
  });
});
