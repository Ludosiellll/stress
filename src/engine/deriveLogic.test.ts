import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { R0, TARGET_GAP, targetDifficulty, type Rating } from './elo';
import { EXERCISE_D_RANGE, PACE_MIN } from './logicPace';
import {
  PATTERN_WINDOW,
  applySet,
  defaultExerciseState,
  deriveExerciseStates,
  patternStats,
  type ExerciseState,
  type LogicDeriveItem,
  type SetBoundary,
} from './deriveLogic';
import { LOGIC_EXERCISE_IDS, PATTERN_IDS, type LogicExerciseId, type PatternId, type SeriesRatingKey } from './types';

const RUNS = { numRuns: 1000 };
const BASE = Date.UTC(2026, 10, 1);
/** An ISO time `minute` minutes after the base. */
const iso = (minute: number): string => new Date(BASE + minute * 60_000).toISOString();

const set = (blockId: string, exercise: LogicExerciseId, minute: number): SetBoundary => ({ blockId, exercise, startedAt: iso(minute) });

/** A correct answer of 5 s with a 20 s limit and an explicit D_eff of 1000, unless overridden. */
function item(blockId: string, minute: number, over: Partial<LogicDeriveItem> = {}): LogicDeriveItem {
  return {
    blockId,
    exercise: 'mental',
    family: 'm_addsub',
    difficulty: 1000,
    dEff: 1000,
    correct: true,
    timeMs: 5000,
    timeLimitMs: 20000,
    at: iso(minute),
    ...over,
  };
}

const defaults = (): Record<LogicExerciseId, ExerciseState> =>
  Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, defaultExerciseState(e)])) as Record<LogicExerciseId, ExerciseState>;

/** n successes followed by m failures. */
const outcomes = (n: number, m = 0): boolean[] => [...Array<boolean>(n).fill(true), ...Array<boolean>(m).fill(false)];

describe('defaultExerciseState (0.5.1, G1–G2)', () => {
  it('starts at rating 1000, no items, pace −4 (twice the time), an empty window, never trained, no sets', () => {
    expect(defaultExerciseState('percent')).toEqual({
      exercise: 'percent',
      rating: 1000,
      n: 0,
      pace: -4,
      paceWindow: [],
      lastTrainedAt: null,
      sets: 0,
    });
  });

  it('every exercise, number series too, starts at PACE_MIN', () => {
    for (const e of LOGIC_EXERCISE_IDS) expect(defaultExerciseState(e).pace, e).toBe(PACE_MIN);
  });

  it('the start rating is min(R0, the lowest D of the exercise + TARGET_GAP): the first target is the lowest D or below R0 − TARGET_GAP', () => {
    // «Устный счёт» starts at 700 + 190.85 ≈ 890.85: its first target is 700, not 809.
    expect(defaultExerciseState('mental').rating).toBeCloseTo(890.85, 2);
    expect(targetDifficulty(defaultExerciseState('mental').rating)).toBeCloseTo(700, 9);
    // The other seven have their lowest D at 850 and above: min + TARGET_GAP passes R0, so they keep R0.
    for (const e of ['written', 'percent', 'problems', 'words', 'proverbs', 'inference', 'details'] as const) {
      expect(EXERCISE_D_RANGE[e].min + TARGET_GAP, e).toBeGreaterThan(R0);
      expect(defaultExerciseState(e).rating, e).toBe(R0);
    }
    // Number series have no range: R0, as their rating with no kind of 10 tasks (seriesRating).
    expect(defaultExerciseState('numseries').rating).toBe(R0);
  });
});

describe('deriveExerciseStates', () => {
  it('an empty history gives the nine default states', () => {
    const states = deriveExerciseStates([], []);
    expect(Object.keys(states)).toEqual([...LOGIC_EXERCISE_IDS]);
    expect(states).toEqual(defaults());
  });

  it('a success is a correct answer within the limit; without a limit, a correct answer (Р11)', () => {
    const items = [
      item('a', 1, { timeMs: 20000 }),
      item('a', 2, { timeMs: 20001 }),
      item('a', 3, { timeLimitMs: null, timeMs: 600_000 }),
      item('a', 4, { correct: false }),
    ];
    const state = deriveExerciseStates(items, [set('a', 'mental', 0)]).mental;
    expect(state.paceWindow).toEqual([true, false, true, false]);
    // A correct answer after the limit moves the rating as a wrong one does.
    const asWrong = items.map((it, i) => (i === 1 ? { ...it, correct: false } : it));
    expect(deriveExerciseStates(asWrong, [set('a', 'mental', 0)]).mental.rating).toBe(state.rating);
  });

  it('a row without dEff gets itemEffectiveDifficulty of its stored limit; a stored dEff is taken as it is', () => {
    const run = (over: Partial<LogicDeriveItem>): number =>
      deriveExerciseStates([item('a', 1, { difficulty: 1000, timeLimitMs: 20000, ...over })], [set('a', 'mental', 0)]).mental.rating;
    // 20 s against the 40 s reference: D_eff = 1000 + 200.
    expect(run({ dEff: null })).toBe(run({ dEff: 1200 }));
    // A row stored before 0.2.0 had 40 s: D_eff = difficulty.
    expect(run({ dEff: null, timeLimitMs: null })).toBe(run({ dEff: 1000 }));
    expect(run({ dEff: 900 })).not.toBe(run({ dEff: null }));
  });

  it('rows whose block is not among the sets are left out', () => {
    const sets = [set('a', 'mental', 0)];
    const counted = [item('a', 1), item('a', 2, { correct: false })];
    const strays = [item('esc', 3), item('mock', 4, { exercise: 'percent', family: 'p_of' })];
    expect(deriveExerciseStates([...counted, ...strays], sets)).toEqual(deriveExerciseStates(counted, sets));
  });

  it('a set moves the state of its exercise, whatever exercise owns the pattern of its items', () => {
    // The exercise of an item is its `exercise` field (the module of its block), not patternOwner(family).
    const states = deriveExerciseStates([item('p', 1, { exercise: 'percent', family: 'm_addsub', dEff: 1000 })], [set('p', 'percent', 0)]);
    expect(states.percent.rating).toBe(1024);
    expect(states.percent.n).toBe(1);
    expect(states.mental).toEqual(defaultExerciseState('mental'));
  });

  it('every recorded block is a set: sets and lastTrainedAt follow the blocks, a block without items included', () => {
    const sets = [set('m2', 'mental', 30), set('p1', 'percent', 20), set('m1', 'mental', 10)];
    const states = deriveExerciseStates([item('m1', 11), item('p1', 21, { exercise: 'percent', family: 'p_of' })], sets);
    expect(states.mental.sets).toBe(2);
    expect(states.mental.lastTrainedAt).toBe(iso(30));
    expect(states.mental.n).toBe(1);
    expect(states.percent.sets).toBe(1);
    expect(states.percent.lastTrainedAt).toBe(iso(20));
    expect(states.words.lastTrainedAt).toBeNull();
  });

  it('sets go by startedAt, equal ones in input order; the items of a set go by their time', () => {
    const a = set('a', 'mental', 5);
    const b = set('b', 'mental', 5);
    const items = [item('b', 7, { correct: false }), item('a', 9, { correct: false }), item('a', 6)];
    expect(deriveExerciseStates(items, [a, b]).mental.paceWindow).toEqual([true, false, false]);
    expect(deriveExerciseStates(items, [b, a]).mental.paceWindow).toEqual([false, true, false]);
  });

  it('times that do not parse go in text order', () => {
    const items = [item('a', 0, { at: 'b', correct: false }), item('a', 0, { at: 'a' })];
    expect(deriveExerciseStates(items, [set('a', 'mental', 0)]).mental.paceWindow).toEqual([true, false]);
  });

  it('K = 48 on the first 20 items of the exercise, across its sets, then 32', () => {
    // Each item is a success at D_eff equal to the rating: P = 0.5, so the step is K/2. «Устный счёт» starts at
    // 700 + TARGET_GAP (0.5.1, G2).
    const start = 700 + TARGET_GAP;
    const first = Array.from({ length: 20 }, (_, k) => item('a', k + 1, { dEff: start + 24 * k }));
    const sets = [set('a', 'mental', 0), set('b', 'mental', 100)];
    const afterFirst = deriveExerciseStates(first, sets).mental;
    expect(afterFirst.rating).toBeCloseTo(start + 480, 9);
    expect(afterFirst.n).toBe(20);
    const after = deriveExerciseStates([...first, item('b', 101, { dEff: afterFirst.rating })], sets).mental;
    expect(after.rating).toBeCloseTo(start + 496, 9);
    expect(after.n).toBe(21);
  });

  it('number series: rating per family and s_replace; the exercise gets their mean over keys with n ≥ 10 and the sum of n', () => {
    const series = (k: number, family: PatternId, over: Partial<LogicDeriveItem> = {}): LogicDeriveItem =>
      item('s', k, { exercise: 'numseries', family, dEff: null, timeLimitMs: 40000, difficulty: 1000, ...over });
    // 10 successes of arith at D_eff 1000 and 9 of geom.
    const items = [
      ...Array.from({ length: 10 }, (_, k) => series(k + 1, 'arith')),
      ...Array.from({ length: 9 }, (_, k) => series(k + 11, 'geom', { correct: false })),
    ];
    const one = deriveExerciseStates(items, [set('s', 'numseries', 0)]).numseries;
    const arith = deriveExerciseStates(items.slice(0, 10), [set('s', 'numseries', 0)]).numseries.rating;
    // geom has 9 items: it does not enter the mean.
    expect(one.rating).toBe(arith);
    expect(one.n).toBe(19);
    // The tenth geom item brings it in.
    const ten = deriveExerciseStates([...items, series(20, 'geom', { correct: false })], [set('s', 'numseries', 0)]).numseries;
    expect(ten.rating).toBeLessThan(arith);
    expect(ten.n).toBe(20);
  });
});

describe('applySet', () => {
  const ratings = (entries: readonly [SeriesRatingKey, number, number][]): ReadonlyMap<SeriesRatingKey, Rating> =>
    new Map(entries.map(([k, rating, n]) => [k, { rating, n }]));

  it('the series rating repeats meanFamilyRating: the cases of its tests give the same means', () => {
    // src/session/assessment.test.ts, «meanFamilyRating»: the same maps, the same means.
    const empty = defaultExerciseState('numseries');
    const s = set('s', 'numseries', 0);
    expect(applySet(empty, new Map(), s, []).state.rating).toBe(1000);
    expect(applySet(empty, ratings([['arith', 1400, 30]]), s, []).state.rating).toBe(1400);
    expect(applySet(empty, ratings([['arith', 1400, 9]]), s, []).state.rating).toBe(1000);
    const old: [SeriesRatingKey, number, number][] = [
      ['arith', 1300, 40],
      ['geom', 1100, 12],
      ['second', 1150, 10],
    ];
    const updated: [SeriesRatingKey, number, number][] = [...old, ['letters', 980, 3], ['addsub', 1000, 0], ['primes', 990, 9]];
    expect(applySet(empty, ratings(old), s, []).state.rating).toBe(1183.3333333333333);
    const next = applySet(empty, ratings(updated), s, []).state;
    expect(next.rating).toBe(1183.3333333333333);
    expect(next.n).toBe(74);
    expect(applySet(empty, ratings([...updated, ['letters', 1250, 10]]), s, []).state.rating).toBe(1200);
    // s_replace has its own key and counts like a family.
    expect(applySet(empty, ratings([...old, ['s_replace', 1250, 10]]), s, []).state.rating).toBe(1200);
  });

  it('a series item moves the rating of its own key; the map passed in stays as it was', () => {
    const before = ratings([['primes', 990, 9]]);
    const { state, seriesRatings } = applySet(
      defaultExerciseState('numseries'),
      before,
      set('s', 'numseries', 0),
      [item('s', 1, { exercise: 'numseries', family: 'primes', dEff: 990 })],
    );
    expect(seriesRatings.get('primes')).toEqual({ rating: 1014, n: 10 });
    expect(state.rating).toBe(1014);
    expect(state.n).toBe(10);
    expect(before.get('primes')).toEqual({ rating: 990, n: 9 });
  });

  it('other exercises leave the series ratings alone', () => {
    const before = ratings([['arith', 1300, 40]]);
    expect(applySet(defaultExerciseState('mental'), before, set('a', 'mental', 0), [item('a', 1)]).seriesRatings).toBe(before);
  });

  it('the desired pace comes from the rating after the set', () => {
    // Rating 1170: targetD ≈ 979, desired pace 0. One success at D_eff 2000 lifts it to ≈ 1202: desired 1. Pace 0 is
    // named: a new exercise starts at PACE_MIN.
    const prev: ExerciseState = { ...defaultExerciseState('mental'), rating: 1170, n: 100, pace: 0, paceWindow: outcomes(9) };
    const up = applySet(prev, new Map(), set('a', 'mental', 0), [item('a', 1, { dEff: 2000 })]).state;
    expect(up.rating).toBeGreaterThan(1191);
    expect(up.pace).toBe(1);
    expect(up.paceWindow).toEqual([]);
    const stay = applySet(prev, new Map(), set('a', 'mental', 0), [item('a', 1, { dEff: 2000, correct: false })]).state;
    expect(stay.pace).toBe(0);
    expect(stay.paceWindow).toEqual([...outcomes(9), false]);
  });

  it('number series go up to pace 8 whatever the rating; other exercises stop at 6', () => {
    const series: ExerciseState = { ...defaultExerciseState('numseries'), pace: 7, paceWindow: outcomes(9) };
    const seriesItem = item('s', 1, { exercise: 'numseries', family: 'geom' });
    expect(applySet(series, new Map(), set('s', 'numseries', 0), [seriesItem]).state.pace).toBe(8);
    const mental: ExerciseState = { ...defaultExerciseState('mental'), rating: 2500, n: 500, pace: 6, paceWindow: outcomes(9) };
    expect(applySet(mental, new Map(), set('a', 'mental', 0), [item('a', 1)]).state.pace).toBe(6);
  });

  it('counts the set and takes its start as lastTrainedAt', () => {
    const prev: ExerciseState = { ...defaultExerciseState('words'), sets: 4, lastTrainedAt: iso(0) };
    const { state } = applySet(prev, new Map(), set('w', 'words', 50), []);
    expect(state.sets).toBe(5);
    expect(state.lastTrainedAt).toBe(iso(50));
  });

  it('a set without items keeps the pace and its window (L-R6), yet counts and sets lastTrainedAt', () => {
    // With these windows paceAfterSet would move the pace: up for rating 2500 and the series, down for the start rating.
    const window = outcomes(10);
    const up: ExerciseState = { ...defaultExerciseState('mental'), rating: 2500, n: 500, pace: 0, paceWindow: window, sets: 2 };
    const down: ExerciseState = { ...defaultExerciseState('mental'), pace: 3, paceWindow: window };
    const series: ExerciseState = { ...defaultExerciseState('numseries'), pace: 7, paceWindow: window };
    for (const prev of [up, down, series]) {
      const { state } = applySet(prev, new Map(), set('e', prev.exercise, 30), []);
      expect(state).toEqual({ ...prev, sets: prev.sets + 1, lastTrainedAt: iso(30) });
    }
  });

  it('rejects a set of another exercise and a series set with an item that is not a series', () => {
    expect(() => applySet(defaultExerciseState('mental'), new Map(), set('a', 'percent', 0), [])).toThrow(RangeError);
    expect(() =>
      applySet(defaultExerciseState('numseries'), new Map(), set('s', 'numseries', 0), [item('s', 1, { exercise: 'numseries' })]),
    ).toThrow(RangeError);
  });
});

describe('deriveExerciseStates equals applySet set by set (full rebuild = step by step)', () => {
  const EXERCISES = ['mental', 'percent', 'numseries'] as const;
  const SERIES_KEYS: readonly SeriesRatingKey[] = ['arith', 'geom', 's_replace'];

  const genItem = (exercise: (typeof EXERCISES)[number]) =>
    fc.record({
      family: exercise === 'numseries' ? fc.constantFrom(...SERIES_KEYS) : fc.constantFrom(...PATTERN_IDS[exercise]),
      difficulty: fc.integer({ min: 600, max: 1800 }),
      dEff: fc.option(fc.integer({ min: 600, max: 2000 }), { nil: null }),
      correct: fc.boolean(),
      timeMs: fc.integer({ min: 1000, max: 30000 }),
      timeLimitMs: fc.option(fc.integer({ min: 4000, max: 30000 }), { nil: null }),
      order: fc.integer(),
    });
  const genSet = fc
    .constantFrom(...EXERCISES)
    .chain((exercise) => fc.record({ exercise: fc.constant(exercise), items: fc.array(genItem(exercise), { maxLength: 12 }), order: fc.integer() }));
  const history = fc.record({ sets: fc.array(genSet, { maxLength: 10 }), strays: fc.array(genItem('mental'), { maxLength: 3 }) });

  it('holds on random histories of several exercises, given in any order', () => {
    fc.assert(
      fc.property(history, ({ sets: played, strays }) => {
        // The order played: set k starts at minute 100·k, its j-th item is answered at minute 100·k + j + 1.
        const rounds = played.map((s, k) => {
          const blockId = `b${String(k)}`;
          return {
            boundary: { order: s.order, value: set(blockId, s.exercise, 100 * k) },
            rows: s.items.map(({ order, ...it }, j) => ({ order, value: { ...it, blockId, exercise: s.exercise, at: iso(100 * k + j + 1) } })),
          };
        });

        // Step by step, as the controller applies each set when it ends.
        let states = defaults();
        let seriesRatings: ReadonlyMap<SeriesRatingKey, Rating> = new Map();
        for (const { boundary, rows } of rounds) {
          const next = applySet(states[boundary.value.exercise], seriesRatings, boundary.value, rows.map((r) => r.value));
          states = { ...states, [boundary.value.exercise]: next.state };
          seriesRatings = next.seriesRatings;
        }

        // The full rebuild gets the sets and the rows in a random order, and rows of blocks that are not sets.
        const strayRows = strays.map(({ order, ...it }) => ({ order, value: { ...it, blockId: 'none', exercise: 'mental' as const, at: iso(7) } }));
        const shuffled = <T,>(xs: readonly { order: number; value: T }[]): T[] => [...xs].sort((a, b) => a.order - b.order).map((x) => x.value);
        const items = shuffled([...rounds.flatMap((r) => r.rows), ...strayRows]);
        const sets = shuffled(rounds.map((r) => r.boundary));
        expect(deriveExerciseStates(items, sets)).toEqual(states);
      }),
      RUNS,
    );
  });
});

describe('patternStats', () => {
  it('n and correct over the last 12 items of the pattern; correct is a success within the limit (Р22)', () => {
    const items = [
      ...Array.from({ length: 3 }, (_, k) => item('a', k, { correct: false })),
      item('a', 3, { timeMs: 25000 }),
      ...Array.from({ length: 11 }, (_, k) => item('a', 4 + k, { correct: k % 2 === 0 })),
    ];
    expect(PATTERN_WINDOW).toBe(12);
    // The last 12: the late answer (not a success) and 11 items with 6 correct.
    expect(patternStats(items).get('m_addsub')).toEqual({ n: 12, correct: 6, sinceLast: 0 });
    expect(patternStats(items.slice(0, 5)).get('m_addsub')).toEqual({ n: 5, correct: 1, sinceLast: 0 });
  });

  it('sinceLast is the number of items of the same exercise after the last item of the pattern', () => {
    const items = [
      item('a', 1, { family: 'm_addsub' }),
      item('a', 2, { family: 'm_mul' }),
      item('p', 3, { exercise: 'percent', family: 'p_of' }),
      item('a', 4, { family: 'm_mul' }),
      item('a', 5, { family: 'm_div' }),
    ];
    const stats = patternStats(items);
    expect(stats.get('m_addsub')?.sinceLast).toBe(3);
    expect(stats.get('m_mul')?.sinceLast).toBe(1);
    expect(stats.get('m_div')?.sinceLast).toBe(0);
    expect(stats.get('p_of')?.sinceLast).toBe(0);
    // A pattern missing from the history has no entry.
    expect(stats.has('m_chain')).toBe(false);
    expect([...stats.keys()].sort()).toEqual(['m_addsub', 'm_div', 'm_mul', 'p_of']);
  });

  it('the exercise of an item is its `exercise` field', () => {
    const items = [
      item('p', 1, { exercise: 'percent', family: 'm_addsub' }),
      item('a', 2, { exercise: 'mental', family: 'm_mul' }),
      item('p', 3, { exercise: 'percent', family: 'p_of' }),
    ];
    expect(patternStats(items).get('m_addsub')?.sinceLast).toBe(1);
  });

  it('goes by the time of the answer, not the input order', () => {
    const items = [item('a', 1, { family: 'm_addsub' }), item('a', 2, { family: 'm_mul' }), item('a', 3, { family: 'm_mul', correct: false })];
    expect(patternStats([...items].reverse())).toEqual(patternStats(items));
    expect(patternStats(items).get('m_addsub')?.sinceLast).toBe(2);
  });

  it('an empty history gives no entries', () => {
    expect(patternStats([]).size).toBe(0);
  });
});
