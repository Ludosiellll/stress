import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PATTERN_WINDOW } from './deriveLogic';
import { REVIEW_PER_SET, STARVE_AFTER, composeSet, type PatternMeta, type PatternStat, type SetSlot } from './logicSet';
import type { ReviewDue } from './review';
import { createRng, type Rng } from './rng';
import { ALL_PATTERN_IDS, LESSON_IDS, type LessonId, type PatternId } from './types';

const RUNS = { numRuns: 1000 };
const MAX_SEED = 2 ** 31 - 1;

type Input = Parameters<typeof composeSet>[0];
type Plain = Omit<Input, 'rng'> & { seed: number };

const compose = (p: Plain): SetSlot[] => composeSet({ ...p, rng: createRng(p.seed) });

const meta = (id: PatternId, dMin: number, dMax: number, lesson: LessonId | null = null): PatternMeta => ({ id, dMin, dMax, lesson });
/** A stat of a kind seen `sinceLast` items ago, with `correct` of `n`. */
const stat = (sinceLast: number | null, n = 6, correct = 3): PatternStat => ({ n, correct, sinceLast });
/** Every kind seen just now: nothing is forced by «давно не было». */
const recent = (patterns: readonly PatternMeta[]): Map<PatternId, PatternStat> => new Map(patterns.map((m, k) => [m.id, stat(k)]));

function due(pattern: PatternId, over: Partial<ReviewDue> = {}): ReviewDue {
  return { key: pattern, pattern, seed: 1, difficulty: 1000, errorDay: 10, done: 0, lastReviewDay: null, stage: 1, dueDay: 11, ...over };
}

function plain(patterns: readonly PatternMeta[], over: Partial<Plain> = {}): Plain {
  return { size: 10, structTarget: 1000, seed: 1, patterns, stats: recent(patterns), due: [], lessonsSeen: new Set(), ...over };
}

// ---------------------------------------------------------------------------------------------------------------
// The rules, written again for the properties (independently of logicSet.ts)

/** 0.5.1 (G3): dMin ≤ T + 50 (was + 100), dMax ≥ T − 150. */
const isAvailable = (m: PatternMeta, t: number): boolean => m.dMin <= t + 50 && m.dMax >= t - 150;

/** Rule 2: the available kinds; none — the kinds with the nearest end of their range. */
function availableOf(p: Plain): PatternMeta[] {
  const fit = p.patterns.filter((m) => isAvailable(m, p.structTarget));
  if (fit.length > 0) return fit;
  const gap = (m: PatternMeta): number => Math.max(m.dMin - p.structTarget, p.structTarget - m.dMax, 0);
  const nearest = Math.min(...p.patterns.map(gap));
  return p.patterns.filter((m) => gap(m) === nearest);
}

/** Rule 1: the first due reviews of different kinds, at most two (and at most the size). */
function reviewsOf(p: Plain): ReviewDue[] {
  const out: ReviewDue[] = [];
  for (const d of p.due) if (out.length < Math.min(REVIEW_PER_SET, p.size) && !out.some((o) => o.pattern === d.pattern)) out.push(d);
  return out;
}

const lessonOf = (p: Plain, pattern: PatternId): LessonId | null => p.patterns.find((m) => m.id === pattern)?.lesson ?? null;

/** The lessons not yet shown that these places need. */
function newLessons(p: Plain, slots: readonly SetSlot[]): Set<LessonId> {
  const out = new Set<LessonId>();
  for (const s of slots) {
    const l = lessonOf(p, s.pattern);
    if (l !== null && !p.lessonsSeen.has(l)) out.add(l);
  }
  return out;
}

/** Rule 6: the kind does not need a third lesson not yet shown. */
const lessonFits = (p: Plain, m: PatternMeta, used: ReadonlySet<LessonId>): boolean =>
  m.lesson === null || p.lessonsSeen.has(m.lesson) || used.has(m.lesson) || used.size < 2;

const isStarving = (s: PatternStat | undefined): boolean => s === undefined || s.sinceLast === null || s.sinceLast >= STARVE_AFTER;

/** Rule 4: the kinds forced right after the reviews. */
function starvingOf(p: Plain): PatternId[] {
  const reviews = reviewsOf(p);
  const since = (m: PatternMeta): number => p.stats.get(m.id)?.sinceLast ?? Infinity;
  const order = (m: PatternMeta): number => ALL_PATTERN_IDS.indexOf(m.id);
  const sorted = availableOf(p)
    .filter((m) => !reviews.some((r) => r.pattern === m.id) && isStarving(p.stats.get(m.id)))
    .sort((a, b) => (since(a) === since(b) ? order(a) - order(b) : since(b) - since(a)));
  const used = newLessons(p, reviews.map((r) => ({ pattern: r.pattern, targetD: 0, seed: 0, review: null, bankSeed: null })));
  const out: PatternId[] = [];
  for (const m of sorted) {
    if (out.length === Math.min(2, p.size - reviews.length)) break;
    if (lessonFits(p, m, used)) {
      out.push(m.id);
      if (m.lesson !== null && !p.lessonsSeen.has(m.lesson)) used.add(m.lesson);
    }
  }
  return out;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const countOf = (slots: readonly SetSlot[], pattern: PatternId): number => slots.filter((s) => s.pattern === pattern).length;

// ---------------------------------------------------------------------------------------------------------------
// Random inputs: kinds with random ranges and lessons, random stats, due reviews and seen lessons

const SOME_LESSONS = LESSON_IDS.slice(0, 4);

const metaArb = (id: PatternId): fc.Arbitrary<PatternMeta> =>
  fc
    .record({
      dMin: fc.integer({ min: 600, max: 1500 }),
      width: fc.integer({ min: 0, max: 600 }),
      lesson: fc.option(fc.constantFrom(...SOME_LESSONS), { nil: null, freq: 2 }),
    })
    .map(({ dMin, width, lesson }) => meta(id, dMin, dMin + width, lesson));

const statArb: fc.Arbitrary<PatternStat> = fc.integer({ min: 0, max: PATTERN_WINDOW }).chain((n) =>
  fc.record({
    n: fc.constant(n),
    correct: fc.integer({ min: 0, max: n }),
    sinceLast: fc.option(fc.oneof(fc.integer({ min: 0, max: 60 }), fc.constantFrom(STARVE_AFTER - 1, STARVE_AFTER)), { nil: null, freq: 6 }),
  }),
);

const dueArb = (ids: readonly PatternId[]): fc.Arbitrary<ReviewDue> =>
  fc
    .record({
      pattern: fc.oneof({ weight: 4, arbitrary: fc.constantFrom(...ids) }, { weight: 1, arbitrary: fc.constantFrom(...ALL_PATTERN_IDS) }),
      bank: fc.boolean(),
      seed: fc.integer({ min: 0, max: 50 }),
      difficulty: fc.integer({ min: 600, max: 1800 }),
      done: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
    })
    .map(({ pattern, bank, seed, difficulty, done }) =>
      due(pattern, { key: bank ? `${pattern}:${String(seed)}` : pattern, seed, difficulty, done, stage: done === 0 ? 1 : done === 1 ? 2 : 3 }),
    );

const plainArb: fc.Arbitrary<Plain> = fc.uniqueArray(fc.constantFrom(...ALL_PATTERN_IDS), { minLength: 1, maxLength: 7 }).chain((ids) =>
  fc.record({
    size: fc.integer({ min: 1, max: 20 }),
    structTarget: fc.integer({ min: 6000, max: 18000 }).map((x) => x / 10),
    seed: fc.integer({ min: 0, max: MAX_SEED }),
    patterns: fc.tuple(...ids.map(metaArb)),
    stats: fc.tuple(...ids.map(() => fc.option(statArb, { nil: undefined, freq: 4 }))).map(
      (stats) => new Map(stats.flatMap((s, k) => (s === undefined ? [] : [[ids[k] as PatternId, s] as const]))),
    ),
    due: fc.array(dueArb(ids), { maxLength: 4 }),
    lessonsSeen: fc.subarray(SOME_LESSONS).map((ls) => new Set(ls)),
  }),
);

/** The index of the first place chosen by the weighted pick (rule 5). */
const firstWeighted = (p: Plain): number => reviewsOf(p).length + starvingOf(p).length;

describe('composeSet: properties', () => {
  it('gives `size` places', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        expect(compose(p)).toHaveLength(p.size);
      }),
      RUNS,
    );
  });

  it('the first places are the reviews of `due`: at most two, of different kinds, as Р13 builds them', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        const slots = compose(p);
        const reviews = reviewsOf(p);
        for (const [j, r] of reviews.entries()) {
          expect(slots[j]).toEqual({ pattern: r.pattern, targetD: r.difficulty, seed: slots[j]?.seed, review: r.stage, bankSeed: r.key !== r.pattern ? r.seed : null });
        }
        for (const s of slots.slice(reviews.length)) expect([s.review, s.bankSeed]).toEqual([null, null]);
      }),
      RUNS,
    );
  });

  it('every other place is of an available kind', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        const available = new Set(availableOf(p).map((m) => m.id));
        for (const s of compose(p).slice(reviewsOf(p).length)) expect(available.has(s.pattern)).toBe(true);
      }),
      RUNS,
    );
  });

  it('an available kind never seen or not seen for 40 items comes right after the reviews: at most two, never seen first', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        const r = reviewsOf(p).length;
        const forced = starvingOf(p);
        expect(compose(p).slice(r, r + forced.length).map((s) => s.pattern)).toEqual(forced);
      }),
      RUNS,
    );
  });

  it('no kind twice in a row while another available kind fits the lessons', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        const slots = compose(p);
        const available = availableOf(p);
        for (let k = 1; k < slots.length; k++) {
          const same = (slots[k] as SetSlot).pattern;
          if (same !== (slots[k - 1] as SetSlot).pattern) continue;
          const used = newLessons(p, slots.slice(0, k));
          expect(available.filter((m) => m.id !== same && lessonFits(p, m, used))).toEqual([]);
        }
      }),
      RUNS,
    );
  });

  it('a kind is taken ⌈size/3⌉ times at most while another kind can take the place', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        const slots = compose(p);
        const cap = Math.ceil(p.size / 3);
        const available = availableOf(p);
        for (let k = firstWeighted(p); k < slots.length; k++) {
          const before = slots.slice(0, k);
          if (countOf(before, (slots[k] as SetSlot).pattern) < cap) continue;
          const prev = before.at(-1)?.pattern;
          const used = newLessons(p, before);
          expect(available.filter((m) => m.id !== prev && countOf(before, m.id) < cap && lessonFits(p, m, used))).toEqual([]);
        }
      }),
      RUNS,
    );
  });

  it('at most two different lessons not yet shown, unless every available kind needs a third one', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        const slots = compose(p);
        const available = availableOf(p);
        for (let k = reviewsOf(p).length; k < slots.length; k++) {
          const before = slots.slice(0, k);
          const used = newLessons(p, before);
          const l = lessonOf(p, (slots[k] as SetSlot).pattern);
          if (l === null || p.lessonsSeen.has(l) || used.has(l) || used.size < 2) continue;
          expect(k).toBeGreaterThanOrEqual(firstWeighted(p));
          expect(available.filter((m) => lessonFits(p, m, used))).toEqual([]);
        }
        // With one available kind without a lesson the limit always holds.
        if (available.some((m) => m.lesson === null)) expect(newLessons(p, slots).size).toBeLessThanOrEqual(2);
      }),
      RUNS,
    );
  });

  it('the target of a place is structTarget ± 50 within the range of its kind; a review keeps the D of its chain', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        const slots = compose(p);
        for (const s of slots.slice(reviewsOf(p).length)) {
          const m = p.patterns.find((x) => x.id === s.pattern) as PatternMeta;
          expect(s.targetD).toBeGreaterThanOrEqual(m.dMin);
          expect(s.targetD).toBeLessThanOrEqual(m.dMax);
          expect(s.targetD).toBeGreaterThanOrEqual(clamp(p.structTarget - 50, m.dMin, m.dMax));
          expect(s.targetD).toBeLessThanOrEqual(clamp(p.structTarget + 50, m.dMin, m.dMax));
        }
      }),
      RUNS,
    );
  });

  it('every seed is an integer from 0 to 2^31 − 1', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        for (const s of compose(p)) {
          expect(Number.isInteger(s.seed)).toBe(true);
          expect(s.seed).toBeGreaterThanOrEqual(0);
          expect(s.seed).toBeLessThanOrEqual(MAX_SEED);
        }
      }),
      RUNS,
    );
  });

  it('the same input gives the same set', () => {
    fc.assert(
      fc.property(plainArb, (p) => {
        expect(compose(p)).toEqual(compose(p));
      }),
      RUNS,
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Examples

const kindsOf = (slots: readonly SetSlot[]): PatternId[] => slots.map((s) => s.pattern);

describe('composeSet: available kinds (rule 2)', () => {
  it('takes a kind with dMin ≤ T + 50 and dMax ≥ T − 150, not one a step further (0.5.1, G3: new kinds one by one)', () => {
    const patterns = [meta('t_price', 1050, 1300), meta('t_age', 700, 850), meta('t_units', 1051, 1300), meta('t_work', 700, 849)];
    const used = new Set(kindsOf(compose(plain(patterns, { size: 20 }))));
    expect(used).toEqual(new Set(['t_price', 't_age']));
    // A kind 51–100 above the target, available in 0.4.0, waits now.
    const waits = [meta('t_price', 900, 1100), meta('t_units', 1100, 1300)];
    expect(new Set(kindsOf(compose(plain(waits, { size: 20 }))))).toEqual(new Set(['t_price']));
  });

  it('with no available kind takes the kinds whose range ends nearest to the target', () => {
    const far = [meta('t_price', 1200, 1400), meta('t_age', 600, 790), meta('t_units', 1210, 1300)];
    expect(new Set(kindsOf(compose(plain(far))))).toEqual(new Set(['t_price']));
    const tie = [...far, meta('t_work', 600, 800)];
    expect(kindsOf(compose(plain(tie, { size: 6 })))).toEqual(expect.arrayContaining(['t_price', 't_work']));
    expect(new Set(kindsOf(compose(plain(tie))))).toEqual(new Set(['t_price', 't_work']));
  });
});

describe('composeSet: weights (rule 3)', () => {
  it('w = 1 + 2·(1 − (correct + 1)/(n + 2)): 2 without history, 8/7 at 12 of 12, 20/7 at 0 of 12 — the shares follow the weights', () => {
    // One place, no review and nothing forced: the place is the weighted pick alone. A kind without history is forced by
    // rule 4, so «without history» is n = 0 of a kind seen just now: the same weight, (0 + 1)/(0 + 2) = 1/2.
    const patterns = [meta('m_mul', 900, 1100), meta('m_div', 900, 1100), meta('m_fact', 900, 1100)];
    const stats = new Map<PatternId, PatternStat>([
      ['m_mul', stat(0, PATTERN_WINDOW, PATTERN_WINDOW)],
      ['m_div', stat(1, PATTERN_WINDOW, 0)],
      ['m_fact', stat(2, 0, 0)],
    ]);
    const counts = new Map<PatternId, number>();
    const runs = 12_000;
    for (let seed = 0; seed < runs; seed++) {
      const [s] = compose(plain(patterns, { size: 1, stats, seed }));
      const p = (s as SetSlot).pattern;
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    // Weights 8/7, 20/7 and 2 = 14/7 of 42/7: shares 8/42, 20/42 and 14/42.
    expect(Math.abs((counts.get('m_mul') ?? 0) / runs - 8 / 42)).toBeLessThan(0.015);
    expect(Math.abs((counts.get('m_div') ?? 0) / runs - 20 / 42)).toBeLessThan(0.015);
    expect(Math.abs((counts.get('m_fact') ?? 0) / runs - 14 / 42)).toBeLessThan(0.015);
  });

  it('a kind without a stat weighs 2 when rule 4 has no place left for it', () => {
    // Rule 4 forces two of the three never-seen kinds (m_mul, m_div: the order of PATTERN_IDS); the third, m_fact, then
    // meets m_chain (12 of 12, weight 8/7) in the weighted pick of the third place.
    const patterns = [meta('m_mul', 900, 1100), meta('m_div', 900, 1100), meta('m_fact', 900, 1100), meta('m_chain', 900, 1100)];
    const stats = new Map<PatternId, PatternStat>([['m_chain', stat(0, PATTERN_WINDOW, PATTERN_WINDOW)]]);
    const counts = new Map<PatternId, number>();
    const runs = 6000;
    for (let seed = 0; seed < runs; seed++) {
      const slots = compose(plain(patterns, { size: 3, stats, seed }));
      expect(kindsOf(slots).slice(0, 2)).toEqual(['m_mul', 'm_div']);
      const p = (slots[2] as SetSlot).pattern;
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    // The third place: m_fact (no stat, weight 2) against m_chain (12 of 12, 8/7); the kinds of places 1–2 are at the cap 1.
    expect(Math.abs((counts.get('m_fact') ?? 0) / runs - 2 / (2 + 8 / 7))).toBeLessThan(0.02);
    expect((counts.get('m_fact') ?? 0) + (counts.get('m_chain') ?? 0)).toBe(runs);
  });
});

describe('composeSet: reviews (rule 1, Р13)', () => {
  const patterns = [meta('v_odd', 950, 1250), meta('v_pair', 900, 1200), meta('v_antonym', 900, 1200), meta('v_analogy', 1000, 1300)];

  it('a review place: targetD — the D of the chain, its review number, bankSeed — the record of a bank chain, null for a generated kind', () => {
    const slots = compose(
      plain([...patterns, meta('m_mul', 720, 1200)], {
        due: [due('v_odd', { key: 'v_odd:7', seed: 7, difficulty: 1250, stage: 2, done: 1 }), due('m_mul', { seed: 99, difficulty: 830, stage: 3, done: 2 })],
      }),
    );
    expect(slots[0]).toEqual({ pattern: 'v_odd', targetD: 1250, seed: slots[0]?.seed, review: 2, bankSeed: 7 });
    expect(slots[1]).toEqual({ pattern: 'm_mul', targetD: 830, seed: slots[1]?.seed, review: 3, bankSeed: null });
    expect(slots[0]?.seed).not.toBe(7);
    expect(slots.slice(2).every((s) => s.review === null && s.bankSeed === null)).toBe(true);
  });

  it('takes the first two of different kinds, in the order of `due`', () => {
    const dues = [due('v_odd', { key: 'v_odd:1', seed: 1 }), due('v_odd', { key: 'v_odd:2', seed: 2 }), due('v_pair'), due('v_antonym')];
    const reviews = compose(plain(patterns, { due: dues })).filter((s) => s.review !== null);
    expect(reviews.map((s) => [s.pattern, s.bankSeed])).toEqual([
      ['v_odd', 1],
      ['v_pair', null],
    ]);
  });

  it('a set of one place takes one review', () => {
    expect(compose(plain(patterns, { size: 1, due: [due('v_odd'), due('v_pair')] }))).toEqual([expect.objectContaining({ pattern: 'v_odd', review: 1 })]);
  });

  it('a review of a kind outside the list or outside the target still comes first', () => {
    const slots = compose(plain(patterns, { structTarget: 1000, due: [due('l_cat', { difficulty: 1350, stage: 1 })] }));
    expect(slots[0]).toMatchObject({ pattern: 'l_cat', targetD: 1350, review: 1 });
  });
});

describe('composeSet: «давно не было» (rule 4)', () => {
  const ids: PatternId[] = ['m_addsub', 'm_mul', 'm_div', 'm_chain', 'm_fact'];
  const patterns = ids.map((id) => meta(id, 800, 1200));

  it('takes 40 items ago, not 39', () => {
    const stats = new Map<PatternId, PatternStat>([...recent(patterns), ['m_fact', stat(STARVE_AFTER)], ['m_mul', stat(STARVE_AFTER - 1)]]);
    for (let seed = 0; seed < 20; seed++) expect(compose(plain(patterns, { stats, seed }))[0]?.pattern).toBe('m_fact');
  });

  it('never seen first (in the order of PATTERN_IDS), then the longest ago; at most two', () => {
    const stats = new Map<PatternId, PatternStat>([
      ['m_addsub', stat(45)],
      ['m_mul', stat(60)],
      ['m_div', stat(3)],
    ]);
    // m_chain and m_fact were never seen; m_mul (60) is older than m_addsub (45).
    expect(kindsOf(compose(plain(patterns, { stats }))).slice(0, 2)).toEqual(['m_chain', 'm_fact']);
    const seenAll = new Map<PatternId, PatternStat>([...stats, ['m_chain', stat(1)], ['m_fact', stat(2)]]);
    expect(kindsOf(compose(plain(patterns, { stats: seenAll }))).slice(0, 2)).toEqual(['m_mul', 'm_addsub']);
    const tied = new Map<PatternId, PatternStat>([...seenAll, ['m_addsub', stat(60)]]);
    expect(kindsOf(compose(plain(patterns, { stats: tied }))).slice(0, 2)).toEqual(['m_addsub', 'm_mul']);
  });

  it('a kind of a review is not forced a second time, and the forced kinds come right after the reviews', () => {
    const stats = new Map<PatternId, PatternStat>([...recent(patterns), ['m_fact', stat(null)], ['m_chain', stat(50)]]);
    const slots = compose(plain(patterns, { stats, due: [due('m_fact')] }));
    expect(kindsOf(slots).slice(0, 2)).toEqual(['m_fact', 'm_chain']);
    expect(slots[1]?.review).toBeNull();
  });

  it('an unavailable kind is not forced', () => {
    const stats = new Map<PatternId, PatternStat>([...recent(patterns), ['m_fact', stat(null)]]);
    const slots = compose(plain([...patterns.slice(0, 4), meta('m_fact', 1300, 1400)], { stats }));
    expect(kindsOf(slots)).not.toContain('m_fact');
  });

  it('fills no more places than the set has', () => {
    const slots = compose(plain(patterns, { size: 1, stats: new Map(), due: [] }));
    expect(kindsOf(slots)).toEqual(['m_addsub']);
  });
});

describe('composeSet: alternation and the limit (rule 5, Р13)', () => {
  it('never the same kind twice in a row; with two kinds the limit ⌈10/3⌉ = 4 gives way before the neighbour rule', () => {
    const patterns = [meta('m_mul', 900, 1100), meta('m_div', 900, 1100)];
    for (let seed = 0; seed < 20; seed++) {
      const kinds = kindsOf(compose(plain(patterns, { seed })));
      for (let k = 1; k < kinds.length; k++) expect(kinds[k]).not.toBe(kinds[k - 1]);
    }
  });

  it('a weak kind is held at ⌈size/3⌉ = 2 of 6 places', () => {
    // Four kinds, six places: at most two kinds reach the limit, so another kind is always left and the limit holds.
    const patterns = [meta('m_mul', 900, 1100), meta('m_div', 900, 1100), meta('m_fact', 900, 1100), meta('m_chain', 900, 1100)];
    const stats = new Map<PatternId, PatternStat>([
      ['m_mul', stat(0, PATTERN_WINDOW, PATTERN_WINDOW)],
      ['m_div', stat(1, PATTERN_WINDOW, PATTERN_WINDOW)],
      ['m_chain', stat(2, PATTERN_WINDOW, PATTERN_WINDOW)],
      ['m_fact', stat(3, PATTERN_WINDOW, 0)],
    ]);
    let atLimit = 0;
    for (let seed = 0; seed < 50; seed++) {
      const slots = compose(plain(patterns, { size: 6, stats, seed }));
      for (const m of patterns) expect(countOf(slots, m.id)).toBeLessThanOrEqual(2);
      if (countOf(slots, 'm_fact') === 2) atLimit++;
    }
    expect(atLimit).toBeGreaterThan(25);
  });

  it('one available kind fills every place', () => {
    expect(new Set(kindsOf(compose(plain([meta('m_mul', 900, 1100), meta('m_div', 1300, 1400)]))))).toEqual(new Set(['m_mul']));
  });
});

describe('composeSet: lessons (rule 6)', () => {
  const patterns = [meta('p_whole', 900, 1100, 'reverse_percent'), meta('p_what', 900, 1100, 'percent_change'), meta('p_direct', 900, 1100, 'proportion'), meta('p_of', 900, 1100)];

  it('at most two lessons not yet shown: the kind of a third lesson is left out of the set', () => {
    for (let seed = 0; seed < 50; seed++) {
      const slots = compose(plain(patterns, { seed, size: 10 }));
      expect(newLessons(plain(patterns), slots).size).toBeLessThanOrEqual(2);
    }
    // A seen lesson does not count: all four kinds may come.
    const seen = new Set<LessonId>(['reverse_percent']);
    const union = new Set<PatternId>();
    for (let seed = 0; seed < 50; seed++) for (const p of kindsOf(compose(plain(patterns, { seed, lessonsSeen: seen })))) union.add(p);
    expect(union).toEqual(new Set(['p_whole', 'p_what', 'p_direct', 'p_of']));
  });

  it('the lessons of the reviews count; a forced kind of a third lesson is passed over for the next one', () => {
    const stats = new Map<PatternId, PatternStat>([...recent(patterns), ['p_direct', stat(null)], ['p_of', stat(50)]]);
    const slots = compose(plain(patterns, { stats, due: [due('p_whole'), due('p_what')] }));
    expect(kindsOf(slots).slice(0, 3)).toEqual(['p_whole', 'p_what', 'p_of']);
    expect(kindsOf(slots)).not.toContain('p_direct');
  });

  it('the lesson rule gives way last: a kind of a lesson already in the set repeats rather than a third lesson comes', () => {
    // The reviews bring two lessons; p_whole is available, p_what is not; p_direct needs a third lesson.
    const mixed = [meta('p_whole', 900, 1100, 'reverse_percent'), meta('p_what', 1400, 1500, 'percent_change'), meta('p_direct', 900, 1100, 'proportion')];
    const slots = compose(plain(mixed, { size: 4, due: [due('p_whole'), due('p_what')] }));
    // Place 3: the limit (2) and the neighbour give way before the lesson.
    expect(kindsOf(slots)).toEqual(['p_whole', 'p_what', 'p_whole', 'p_whole']);
  });

  it('when every available kind needs a third lesson, the lesson rule gives way too', () => {
    const only = [meta('p_whole', 1400, 1500, 'reverse_percent'), meta('p_what', 1400, 1500, 'percent_change'), meta('p_direct', 900, 1100, 'proportion'), meta('p_inverse', 900, 1100, 'proportion')];
    const slots = compose(plain(only, { size: 4, due: [due('p_whole'), due('p_what')] }));
    expect(kindsOf(slots).slice(0, 2)).toEqual(['p_whole', 'p_what']);
    // Once the third lesson is in the set, it fits the next place: the two kinds of that lesson alternate.
    expect(new Set(kindsOf(slots).slice(2))).toEqual(new Set(['p_direct', 'p_inverse']));
  });
});

describe('composeSet: target and seed (rule 7) and the order of rng calls', () => {
  it('draws the kinds first (one next() per weighted place), then per place the offset and the seed (a review: the seed only)', () => {
    const calls: string[] = [];
    const inner = createRng(5);
    const rng: Rng = {
      next: () => {
        calls.push('next');
        return inner.next();
      },
      int: (min, max) => {
        calls.push(`int(${String(min)}, ${String(max)})`);
        return inner.int(min, max);
      },
      pick: (xs) => {
        calls.push('pick');
        return inner.pick(xs);
      },
      shuffle: (xs) => {
        calls.push('shuffle');
        return inner.shuffle(xs);
      },
    };
    const patterns = [meta('m_mul', 900, 1100), meta('m_div', 900, 1100), meta('m_fact', 900, 1100)];
    const stats = new Map<PatternId, PatternStat>([...recent(patterns), ['m_fact', stat(null)]]);
    composeSet({ size: 5, structTarget: 1000, rng, patterns, stats, due: [due('m_chain')], lessonsSeen: new Set() });
    const seed = `int(0, ${String(MAX_SEED)})`;
    const offset = 'int(-50, 50)';
    expect(calls).toEqual(['next', 'next', 'next', seed, offset, seed, offset, seed, offset, seed, offset, seed]);
  });

  it('the offset is a whole number from −50 to 50 and the target is clamped to the range of the kind', () => {
    const wide = compose(plain([meta('m_mul', 0, 3000)], { structTarget: 1000.5, size: 20 }));
    for (const s of wide) expect(Number.isInteger(s.targetD - 0.5) && Math.abs(s.targetD - 1000.5) <= 50).toBe(true);
    expect(new Set(wide.map((s) => s.targetD)).size).toBeGreaterThan(5);
    const above = compose(plain([meta('m_mul', 1100, 1200)], { structTarget: 1000.5, size: 20 }));
    expect(new Set(above.map((s) => s.targetD))).toEqual(new Set([1100]));
  });
});

describe('composeSet: wrong input', () => {
  const patterns = [meta('m_mul', 900, 1100)];

  it.each([0, -1, 2.5, Number.NaN])('RangeError for size %s', (size) => {
    expect(() => compose(plain(patterns, { size }))).toThrow(RangeError);
  });

  it.each([Number.NaN, Infinity])('RangeError for structTarget %s', (structTarget) => {
    expect(() => compose(plain(patterns, { structTarget }))).toThrow(RangeError);
  });

  it('RangeError without kinds', () => {
    expect(() => compose(plain([]))).toThrow(RangeError);
  });
});
