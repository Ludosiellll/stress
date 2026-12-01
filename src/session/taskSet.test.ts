import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertBlockPayload } from '../data/repository';
import { block as contractBlock, item as contractItem } from '../data/repository.contract';
import type { LogicItemRow } from '../data/rows';
import { localDayNumber } from '../engine/dates';
import { applySet, defaultExerciseState, deriveExerciseStates, patternStats, type ExerciseState, type LogicDeriveItem, type SetBoundary } from '../engine/deriveLogic';
import { R0, targetDifficulty, updateRating, type Rating } from '../engine/elo';
import { EXERCISE_D_RANGE, PACE_MAX, PACE_MAX_SERIES, PACE_MIN, desiredPace, paceAfterSet, structTargetFor, taskEffectiveDifficulty, taskLimitMs } from '../engine/logicPace';
import { composeSet } from '../engine/logicSet';
import { dueReviews, reviewChains } from '../engine/review';
import { createRng, deriveSeed } from '../engine/rng';
import { patternOwner, type FlaggedItem, type LessonId, type LogicExerciseId, type PatternId, type SeriesRatingKey, type SessionKind } from '../engine/types';
import { composeSeriesSet, TRAINING_SERIES_PATTERNS } from '../modules/numseries/tasks';
import { encodeAnswer, encodeChoice, encodeGiven } from '../modules/tasks/answer';
import { assembleSet } from '../modules/tasks/assemble';
import { definitionOf, patternsOf } from '../modules/tasks/registry';
import { generateTask } from '../modules/tasks/select';
import type { AnswerSpec, TaskItem } from '../modules/tasks/types';
import { bankTask } from '../modules/verbal/build';
import { setActiveBanks } from '../modules/verbal/source';
import { FIXTURE_BANKS } from '../../tests/fixtures/banks';
import type { SetItem, TaskAnswer } from './steps';
import { trainingBlockSeed } from './blocks';
import { buildSet, flagKey, repairTaskAnswers, reviewInputs, scoreSet, setBlockSeed, setDeriveItems, setParams, setRows, setSummary, type SetContext } from './taskSet';

// assembleSet as it is, wrapped so that a test can make one place fall back (U-R32 c, the lesson cap).
vi.mock('../modules/tasks/assemble', async (importOriginal) => {
  const real = await importOriginal<typeof import('../modules/tasks/assemble')>();
  return { ...real, assembleSet: vi.fn(real.assembleSet) };
});
const { assembleSet: realAssembleSet } = await vi.importActual<typeof import('../modules/tasks/assemble')>('../modules/tasks/assemble');

/** The next buildSet gets the tasks of assembleSet with its first ones replaced, as a fallback of L-R35 would give them. */
function fallBack(first: readonly TaskItem[]): void {
  vi.mocked(assembleSet).mockImplementationOnce((slots, o) => {
    const tasks = realAssembleSet(slots, o);
    return [...first, ...tasks.slice(first.length)];
  });
}

const DAY_MS = 86_400_000;
const T0 = Date.parse('2026-11-10T09:00:00.000Z');
/** ISO time: `day` days and `minute` minutes after T0. */
const t = (day: number, minute = 0): string => new Date(T0 + day * DAY_MS + minute * 60_000).toISOString();
const TODAY = localDayNumber(t(10));

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterEach(() => {
  setActiveBanks(null);
});

/** A context of `exercise` with no history: its start state (pace −4; rating 1000, «Устный счёт» ≈ 891), nothing seen, nothing flagged. */
function ctxOf(exercise: LogicExerciseId, over: Partial<SetContext> = {}): SetContext {
  return {
    exercise,
    size: 12,
    state: defaultExerciseState(exercise),
    ratings: new Map(),
    history: [],
    sessionKinds: new Map(),
    lessonsSeen: new Set(),
    flagged: [],
    today: TODAY,
    blockSeed: 1234,
    ...over,
  };
}

let nextRow = 0;
/** A stored 0.4.0 row of block `blockId` (answer_text filled unless `over` says otherwise). */
function stored(family: PatternId, blockId: string, at: string, over: Partial<LogicItemRow> = {}): LogicItemRow {
  nextRow++;
  return contractItem(`r${String(nextRow)}`, blockId, at, {
    family,
    seed: 7,
    difficulty: 900,
    answer: 0,
    given: null,
    correct: true,
    timeMs: 5000,
    timeLimitMs: 20_000,
    answerText: '12',
    givenText: '12',
    dEff: 900,
    reviewStage: null,
    ...over,
  });
}

const kinds = (entries: ReadonlyArray<readonly [string, SessionKind]>): Map<string, SessionKind> => new Map(entries);

// ---------- synthetic tasks for scoring, rows and the derivation ----------

const INTEGER: Extract<AnswerSpec, { kind: 'number' }> = { kind: 'number', value: { n: 12, d: 1 }, forms: ['integer', 'decimal', 'fraction', 'mixed'], reduced: false, display: 'integer', places: null, unitLabel: null };

/** A task of `pattern` with a numeric answer `answer` (a letter series: a letter answer). */
function fakeTask(pattern: PatternId, seed: number, o: { answer?: number; difficulty?: number; baseLimitMs?: number; spec?: AnswerSpec } = {}): TaskItem {
  const answer = o.answer ?? 12;
  const spec: AnswerSpec = o.spec ?? (pattern === 'letters' ? { kind: 'letter', position: answer } : { ...INTEGER, value: { n: answer, d: 1 } });
  return {
    id: `${pattern}:${String(seed)}`,
    exercise: patternOwner(pattern),
    pattern,
    seed,
    targetD: 950,
    difficulty: o.difficulty ?? 960,
    prompt: { kind: 'text', text: 'Сколько будет?', lines: [] },
    answer: spec,
    solution: ['Шаг.', 'Ответ: 12.'],
    column: null,
    baseLimitMs: o.baseLimitMs ?? 20_000,
    params: {},
  };
}

const setItem = (task: TaskItem, timeLimitMs = 20_000, review: 1 | 2 | 3 | null = null): SetItem => ({ task, timeLimitMs, review });
const answerOf = (item: SetItem, given: string | null, timeMs = 5000, reason?: 'timeout' | 'skipped'): TaskAnswer => ({
  itemId: item.task.id,
  given,
  timeMs,
  ...(reason === undefined ? {} : { reason }),
});

describe('reviewInputs (Р12, U-R32)', () => {
  it('maps every row of a known block to its ReviewInput, in the order of the answers', () => {
    const later = stored('v_antonym', 'B2', t(3), { seed: 4, correct: false, givenText: null, answerText: '#2', reviewStage: 2 });
    const earlier = stored('m_mul', 'B1', t(2), { seed: 99, difficulty: 870, correct: true });
    const old = stored('arith', 'B3', t(1), { answerText: null, givenText: null, answer: 5, given: 5 });
    const inputs = reviewInputs([later, earlier, old], kinds([['B1', 'logic'], ['B2', 'mock'], ['B3', 'training']]), []);
    expect(inputs).toEqual([
      { pattern: 'arith', seed: 7, difficulty: 900, correct: true, answered: false, day: localDayNumber(t(1)), kind: 'training', reviewStage: null, modern: false, flagged: false, bank: false },
      { pattern: 'm_mul', seed: 99, difficulty: 870, correct: true, answered: true, day: localDayNumber(t(2)), kind: 'logic', reviewStage: null, modern: true, flagged: false, bank: false },
      { pattern: 'v_antonym', seed: 4, difficulty: 900, correct: false, answered: false, day: localDayNumber(t(3)), kind: 'mock', reviewStage: 2, modern: true, flagged: false, bank: true },
    ]);
  });

  it('flagged comes from the current flagged list by pattern and seed (U-R32 a); rows of an unknown block are left out', () => {
    const a = stored('v_antonym', 'B1', t(1), { seed: 4 });
    const b = stored('v_antonym', 'B1', t(1), { seed: 5 });
    const c = stored('v_pair', 'B1', t(1), { seed: 4 });
    const lost = stored('m_mul', 'gone', t(1));
    const flagged: FlaggedItem[] = [{ pattern: 'v_antonym', seed: 4, targetD: 900, given: null, at: t(2), appVersion: '0.4.0' }];
    expect(reviewInputs([a, b, c, lost], kinds([['B1', 'free']]), flagged).map((r) => [r.pattern, r.seed, r.flagged])).toEqual([
      ['v_antonym', 4, true],
      ['v_antonym', 5, false],
      ['v_pair', 4, false],
    ]);
  });
});

describe('flagged tasks (spec §3.9, §4.6 rule 1)', () => {
  const flag = (pattern: PatternId, seed: number): FlaggedItem => ({ pattern, seed, targetD: 900, given: null, at: t(9), appVersion: '0.4.0' });

  it('flagKey: a task is one flag by its kind and seed, whatever its target, answer or date', () => {
    expect(flagKey({ pattern: 'v_antonym', seed: 4 })).toBe('v_antonym:4');
    const other: FlaggedItem = { ...flag('v_antonym', 4), targetD: 1300, given: '#2', at: t(3) };
    expect(flagKey(other)).toBe(flagKey(flag('v_antonym', 4)));
    expect(flagKey(flag('v_antonym', 4))).not.toBe(flagKey(flag('v_antonym', 5)));
    expect(flagKey(flag('v_antonym', 4))).not.toBe(flagKey(flag('v_pair', 4)));
  });

  it('a mistake in a flagged bank record starts no review, and the record does not come back (§3.9)', () => {
    const history = [stored('v_antonym', 'B1', t(8), { correct: false, seed: 3, answerText: '#1', givenText: '#2' })];
    for (let blockSeed = 1; blockSeed <= 10; blockSeed++) {
      const built = buildSet(ctxOf('words', { history, sessionKinds: kinds([['B1', 'logic']]), flagged: [flag('v_antonym', 3)], blockSeed }));
      expect(built.items.every((i) => i.review === null)).toBe(true);
      expect(built.items.filter((i) => flagKey(i.task) === 'v_antonym:3')).toEqual([]);
    }
  });

  it('a mistake in a flagged task does not start an open chain of its kind again: the next review keeps its number (§4.6 rule 1)', () => {
    // m_mul wrong on day 5, review 1 right on day 6 (next due day 8, review 2); a flagged m_mul wrong on day 9.
    const history = [
      stored('m_mul', 'B1', t(5), { correct: false, seed: 11 }),
      stored('m_mul', 'B2', t(6), { correct: true, seed: 13, reviewStage: 1 }),
      stored('m_mul', 'B3', t(9), { correct: false, seed: 12 }),
    ];
    const sessionKinds = kinds([['B1', 'logic'], ['B2', 'logic'], ['B3', 'logic']]);
    const reviewOfMul = (flagged: FlaggedItem[]): (1 | 2 | 3 | null)[] =>
      buildSet(ctxOf('mental', { history, sessionKinds, flagged })).items.filter((i) => i.review !== null).map((i) => i.review);
    expect(reviewOfMul([flag('m_mul', 12)])).toEqual([2]);
    // Without the flag the mistake of day 9 starts the chain again: review 1 tomorrow, so today.
    expect(reviewOfMul([])).toEqual([1]);
  });
});

describe('buildSet (spec §4.4, §4.6, U-R32)', () => {
  it('the target, the places of composeSet and the tasks of assembleSet, each with the limit of its pace', () => {
    const state: ExerciseState = { ...defaultExerciseState('mental'), rating: 1350, n: 60, pace: 2 };
    const history = [stored('m_mul', 'B1', t(2), { correct: false, seed: 31 }), stored('m_addsub', 'B1', t(2)), stored('m_chain', 'B2', t(5))];
    const sessionKinds = kinds([['B1', 'logic'], ['B2', 'free']]);
    const ctx = ctxOf('mental', { state, history, sessionKinds, size: 20, blockSeed: 77 });
    const built = buildSet(ctx);

    const structTarget = structTargetFor(1350, 2, EXERCISE_D_RANGE.mental);
    expect(built.structTarget).toBe(structTarget);
    const defs = patternsOf('mental');
    const due = dueReviews(reviewChains(reviewInputs(history, sessionKinds, [])), defs.map((d) => d.id), TODAY);
    const slots = composeSet({
      size: 20,
      structTarget,
      rng: createRng(deriveSeed(77, 'set')),
      patterns: defs.map((d) => ({ id: d.id, dMin: d.dMin, dMax: d.dMax, lesson: d.lesson })),
      stats: patternStats(
        history.map((r) => ({ blockId: r.blockId, exercise: 'mental', family: r.family, difficulty: r.difficulty, dEff: r.dEff, correct: r.correct, timeMs: r.timeMs, timeLimitMs: r.timeLimitMs, at: r.at })),
      ),
      due,
      lessonsSeen: new Set(),
    });
    const tasks = assembleSet(slots, { blockSeed: 77, lastShown: () => new Map(), flagged: [] });
    expect(built.items.map((i) => i.task)).toEqual(tasks);
    expect(built.items.map((i) => i.timeLimitMs)).toEqual(tasks.map((task) => taskLimitMs(task.baseLimitMs, 2)));
    expect(built.items.map((i) => i.review)).toEqual(slots.map((s) => s.review));
  });

  it('the same context gives the same set; another block seed another one', () => {
    const ctx = ctxOf('mental', { size: 20 });
    expect(buildSet(ctx)).toEqual(buildSet({ ...ctx }));
    expect(buildSet({ ...ctx, blockSeed: 1235 }).items.map((i) => i.task.id)).not.toEqual(buildSet(ctx).items.map((i) => i.task.id));
  });

  it('reviews come first: at most two, of different kinds, each with its number', () => {
    const history = [
      stored('m_mul', 'B1', t(8), { correct: false, seed: 11, difficulty: 880 }),
      stored('m_div', 'B1', t(8), { correct: false, seed: 12, difficulty: 910 }),
      stored('m_div', 'B1', t(8, 1), { correct: false, seed: 13, difficulty: 920 }),
      stored('m_addsub', 'B1', t(8, 2), { correct: false, seed: 14, difficulty: 840 }),
    ];
    const built = buildSet(ctxOf('mental', { history, sessionKinds: kinds([['B1', 'logic']]) }));
    const reviews = built.items.filter((i) => i.review !== null);
    expect(reviews).toHaveLength(2);
    expect(built.items.slice(0, 2).map((i) => [i.task.pattern, i.review])).toEqual([
      ['m_addsub', 1],
      ['m_div', 1],
    ]);
  });

  it('no review before its day, none from a «Проверка», none from a flagged task (U-R32 a)', () => {
    const wrong = (blockId: string, day: number): LogicItemRow => stored('m_mul', blockId, t(day), { correct: false, seed: 11 });
    const none = (history: LogicItemRow[], sessionKinds: Map<string, SessionKind>, flagged: FlaggedItem[] = []): void => {
      expect(buildSet(ctxOf('mental', { history, sessionKinds, flagged })).items.every((i) => i.review === null)).toBe(true);
    };
    none([wrong('B1', 10)], kinds([['B1', 'logic']]));
    none([wrong('B1', 8)], kinds([['B1', 'diagnostic']]));
    none([wrong('B1', 8)], kinds([['B1', 'logic']]), [{ pattern: 'm_mul', seed: 11, targetD: 900, given: '3', at: t(8), appVersion: '0.4.0' }]);
  });

  it('a bank review brings its own record back, with new options', () => {
    const history = [stored('v_antonym', 'B1', t(8), { correct: false, seed: 3, answerText: '#1', givenText: '#2' })];
    const built = buildSet(ctxOf('words', { history, sessionKinds: kinds([['B1', 'logic']]) }));
    expect(built.items[0]).toMatchObject({ review: 1, task: { pattern: 'v_antonym', seed: 3 } });
    expect(built.items.filter((i) => i.review !== null)).toHaveLength(1);
  });

  it('the chain of a bank record that no longer exists is dropped before the set (U-R32 b)', () => {
    // An answered task of «Как на тесте» starts a chain and moves no stats: without the chain the set is the one of an
    // empty history, place for place.
    const gone = [stored('v_antonym', 'M1', t(8), { correct: false, seed: 999, answerText: '#1', givenText: '#2' })];
    const built = buildSet(ctxOf('words', { history: gone, sessionKinds: kinds([['M1', 'mock']]) }));
    expect(built).toEqual(buildSet(ctxOf('words')));
    const kept = [stored('v_antonym', 'M1', t(8), { correct: false, seed: 5, answerText: '#1', givenText: '#2' })];
    expect(buildSet(ctxOf('words', { history: kept, sessionKinds: kinds([['M1', 'mock']]) })).items[0]).toMatchObject({ review: 1, task: { seed: 5 } });
  });

  it('a flagged bank record never enters the set', () => {
    const flagged: FlaggedItem[] = [1, 2, 3, 4].map((seed) => ({ pattern: 'v_antonym', seed, targetD: 900, given: null, at: t(1), appVersion: '0.4.0' }));
    for (let blockSeed = 1; blockSeed <= 20; blockSeed++) {
      const built = buildSet(ctxOf('words', { size: 16, flagged, blockSeed }));
      expect(built.items.filter((i) => i.task.pattern === 'v_antonym' && i.task.seed <= 4)).toEqual([]);
    }
  });

  it('lastShown(pattern) is built from the history of every session: never shown first, then the one shown longest ago', () => {
    // At rating 1000 every antonym place asks for D 900–950: records 1–3 (label 1, D 900) are the nearest. Records 1 and 2
    // were shown in «Как на тесте» and in a «Проверка», 1 before 2; record 2 was shown again in another task first.
    const history = [stored('v_antonym', 'M1', t(1, 0), { seed: 2 }), stored('v_antonym', 'M1', t(1, 1), { seed: 1 }), stored('v_antonym', 'D1', t(2), { seed: 2 })];
    const sessionKinds = kinds([['M1', 'mock'], ['D1', 'diagnostic']]);
    let checked = 0;
    for (let blockSeed = 1; blockSeed <= 10; blockSeed++) {
      const built = buildSet(ctxOf('words', { size: 16, history, sessionKinds, blockSeed }));
      const antonyms = built.items.filter((i) => i.task.pattern === 'v_antonym').map((i) => i.task.seed);
      expect(antonyms.slice(0, 3)).toEqual([3, 1, 2].slice(0, antonyms.length));
      checked += antonyms.length >= 3 ? 1 : 0;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a task dropped by an Esc (§8.7) is left out of the set as a flagged one is, and its review chain stays due', () => {
    // As above: records 1–3 are the nearest, record 3 (never shown) would come first; dropped, it does not come at all.
    const history = [stored('v_antonym', 'M1', t(1, 0), { seed: 2 }), stored('v_antonym', 'M1', t(1, 1), { seed: 1 })];
    const sessionKinds = kinds([['M1', 'mock']]);
    const shown = [{ pattern: 'v_antonym', seed: 3, targetD: 900, at: t(10) }] as const;
    let checked = 0;
    for (let blockSeed = 1; blockSeed <= 10; blockSeed++) {
      const ctx = ctxOf('words', { size: 16, history, sessionKinds, blockSeed, shown });
      const antonyms = buildSet(ctx).items.filter((i) => i.task.pattern === 'v_antonym').map((i) => i.task.seed);
      expect(antonyms).not.toContain(3);
      expect(antonyms.slice(0, 2)).toEqual([2, 1].slice(0, antonyms.length));
      checked += antonyms.length >= 2 ? 1 : 0;
      // Without it, the order of the test above.
      expect(buildSet({ ...ctx, shown: [] }).items.filter((i) => i.task.pattern === 'v_antonym')[0]?.task.seed).toBe(antonyms.length > 0 ? 3 : undefined);
    }
    expect(checked).toBeGreaterThan(0);

    // A review of record 3, due today: dropped, its place takes another record without a review number (U-R32 c); the
    // chain is not touched, so without the drop the review comes back.
    const mistake = [stored('v_antonym', 'L1', t(9), { seed: 3, correct: false, givenText: '#2', answerText: '#1' })];
    const due = ctxOf('words', { size: 16, history: mistake, sessionKinds: kinds([['L1', 'logic']]) });
    expect(buildSet(due).items[0]).toMatchObject({ review: 1, task: { pattern: 'v_antonym', seed: 3 } });
    const items = buildSet({ ...due, shown }).items;
    expect(items.filter((i) => i.task.pattern === 'v_antonym' && i.task.seed === 3)).toEqual([]);
    expect(items.every((i) => i.review === null)).toBe(true);
    expect(reviewChains(reviewInputs(mistake, kinds([['L1', 'logic']]), []))).toHaveLength(1);
  });

  it('lessons: the lessons of the kinds of the set not yet seen, in the order the kinds appear, at most two', () => {
    // m_chain (dMin 850) waits until the target of «Устный счёт» is 800 or more (G3, 0.5.1): from rating 1000 at pace 0
    // (target ≈ 809) it can come; a new learner (target 700) has no lesson yet.
    for (let blockSeed = 1; blockSeed <= 6; blockSeed++) expect(buildSet(ctxOf('mental', { size: 20, blockSeed })).lessons).toEqual([]);
    const state: ExerciseState = { ...defaultExerciseState('mental'), rating: 1000, pace: 0 };
    let found = false;
    for (let blockSeed = 1; blockSeed <= 30 && !found; blockSeed++) {
      const ctx = ctxOf('mental', { size: 20, blockSeed, state });
      const built = buildSet(ctx);
      const hasChain = built.items.some((i) => i.task.pattern === 'm_chain');
      expect(built.lessons).toEqual(hasChain ? ['chain'] : []);
      if (hasChain) {
        found = true;
        expect(buildSet({ ...ctx, lessonsSeen: new Set<LessonId>(['chain']) }).lessons).toEqual([]);
      }
    }
    expect(found).toBe(true);
  });

  it('a review answered right moves its chain on across sets; answered wrong starts it again (setRows → reviewInputs → buildSet)', () => {
    const sessionKinds = new Map<string, SessionKind>([['B0', 'logic']]);
    const history: LogicItemRow[] = [stored('m_mul', 'B0', t(8), { correct: false, seed: 11, difficulty: 880 })];
    /** The set of `day`, every task answered right but the review, which is skipped when `review` says so. */
    const play = (day: number, review: 'right' | 'skip'): SetItem[] => {
      const { items } = buildSet(ctxOf('mental', { size: 10, history: [...history], sessionKinds, today: localDayNumber(t(day)), blockSeed: day }));
      const answers = items.map((it) => (it.review !== null && review === 'skip' ? answerOf(it, null, 3000, 'skipped') : answerOf(it, encodeAnswer(it.task.answer), 3000)));
      const blockId = `B${String(day)}`;
      sessionKinds.set(blockId, 'logic');
      history.push(...setRows(blockId, scoreSet(items, answers), t(day, 5)));
      return items;
    };
    const reviewOf = (items: readonly SetItem[]): unknown[] => items.filter((i) => i.review !== null).map((i) => [i.task.pattern, i.review]);
    expect(reviewOf(play(9, 'right'))).toEqual([['m_mul', 1]]);
    expect(history.filter((r) => r.reviewStage !== null).map((r) => [r.family, r.reviewStage, r.correct])).toEqual([['m_mul', 1, true]]);
    // Review 2 is due 3 days after the mistake and not on the day after review 1.
    expect(reviewOf(play(10, 'right'))).toEqual([]);
    expect(reviewOf(play(11, 'skip'))).toEqual([['m_mul', 2]]);
    // The skipped review starts the chain again from day 11: review 1 on day 12.
    expect(reviewOf(play(12, 'right'))).toEqual([['m_mul', 1]]);
  });

  it('a task the place fell back to is no review of the place: another kind, another record (U-R32 c)', () => {
    const mental = ctxOf('mental', { history: [stored('m_mul', 'B1', t(8), { correct: false, seed: 11 })], sessionKinds: kinds([['B1', 'logic']]) });
    expect(buildSet(mental).items[0]).toMatchObject({ review: 1, task: { pattern: 'm_mul' } });
    fallBack([generateTask('m_div', 5, 900)]);
    expect(buildSet(mental).items[0]).toMatchObject({ review: null, task: { pattern: 'm_div' } });

    const words = ctxOf('words', { history: [stored('v_antonym', 'B1', t(8), { correct: false, seed: 3 })], sessionKinds: kinds([['B1', 'logic']]) });
    expect(buildSet(words).items[0]).toMatchObject({ review: 1, task: { pattern: 'v_antonym', seed: 3 } });
    fallBack([bankTask('v_antonym', 4, 1)]);
    expect(buildSet(words).items[0]).toMatchObject({ review: null, task: { pattern: 'v_antonym', seed: 4 } });
    fallBack([bankTask('v_pair', 3, 1)]);
    expect(buildSet(words).items[0]).toMatchObject({ review: null, task: { pattern: 'v_pair', seed: 3 } });
  });

  it('at most two lessons: the first two new ones in set order, also when a fallback kind brings a third (U-R32 d)', () => {
    const lessonOf = (p: PatternId): LessonId | null => definitionOf(p)?.lesson ?? null;
    for (let blockSeed = 1; blockSeed <= 20; blockSeed++) {
      const built = buildSet(ctxOf('written', { size: 6, blockSeed }));
      const expected = [...new Set(built.items.map((i) => lessonOf(i.task.pattern)).filter((l): l is LessonId => l !== null))].slice(0, 2);
      expect(built.lessons).toEqual(expected);
    }
    const third = ['w_mul', 'w_div', 'w_mixed'].map((p) => {
      const def = definitionOf(p as PatternId);
      return generateTask(p as PatternId, 7, def?.dMin ?? 900);
    });
    expect(third.map((task) => lessonOf(task.pattern))).toEqual(['long_multiplication', 'long_division', 'fraction_division']);
    fallBack(third);
    expect(buildSet(ctxOf('written', { size: 6 })).lessons).toEqual(['long_multiplication', 'long_division']);
    fallBack(third);
    expect(buildSet(ctxOf('written', { size: 6, lessonsSeen: new Set<LessonId>(['long_division']) })).lessons).toEqual(['long_multiplication', 'fraction_division']);
  });

  it('number series: composeSeriesSet as it is, with the due reviews of the series kinds', () => {
    const ratings = new Map<SeriesRatingKey, Rating>([
      ['geom', { rating: 1150, n: 30 }],
      ['arith', { rating: 1050, n: 12 }],
    ]);
    const state: ExerciseState = { ...defaultExerciseState('numseries'), rating: 1100, n: 42, pace: 3 };
    const history = [stored('geom', 'B1', t(8), { correct: false, seed: 5, difficulty: 1010, answer: 48, given: 47, answerText: '48', givenText: '47' })];
    const sessionKinds = kinds([['B1', 'logic']]);
    const ctx = ctxOf('numseries', { size: 10, ratings, state, history, sessionKinds, blockSeed: 9 });
    const due = dueReviews(reviewChains(reviewInputs(history, sessionKinds, [])), TRAINING_SERIES_PATTERNS, TODAY);
    expect(due).toHaveLength(1);
    // The exercise target of G4 (0.5.1) is targetDifficulty of the exercise's rating.
    const expected = composeSeriesSet({ size: 10, rng: createRng(deriveSeed(9, 'set')), ratings, pace: 3, due, target: targetDifficulty(1100) });
    const built = buildSet(ctx);
    expect(built.items).toEqual(expected);
    expect(built.items[0]).toMatchObject({ review: 1, task: { pattern: 'geom' } });
    expect(built.structTarget).toBe(targetDifficulty(1100));
    expect(built.lessons).toEqual([]);
  });
});

describe('buildSet for a new learner: the gentle start (0.5.1, G1–G4)', () => {
  /** The kinds of the first sets of a fresh exercise over a few block seeds. */
  const firstKinds = (exercise: LogicExerciseId, size: number): Set<PatternId> => {
    const seen = new Set<PatternId>();
    for (let seed = 1; seed <= 6; seed++) for (const item of buildSet(ctxOf(exercise, { size, blockSeed: seed })).items) seen.add(item.task.pattern);
    return seen;
  };

  it('«Устный счёт» starts at its lowest stage: target 700, addition and subtraction and multiplication only, twice the base time', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const built = buildSet(ctxOf('mental', { size: 20, blockSeed: seed }));
      expect(built.structTarget).toBeCloseTo(700, 9);
      for (const item of built.items) {
        // A place asks for at most 700 + 50 and a task is taken up to 50 above its place (TASK_WINDOW).
        expect(item.task.difficulty).toBeLessThanOrEqual(800);
        expect(item.timeLimitMs).toBe(taskLimitMs(item.task.baseLimitMs, -4));
        expect(item.timeLimitMs).toBe(2 * item.task.baseLimitMs);
      }
    }
    expect(firstKinds('mental', 20)).toEqual(new Set(['m_addsub', 'm_mul']));
  });

  it('«Проценты и дроби» start with «найди процент» and the smallest or largest; «Задачи» with price, motion and units', () => {
    expect(buildSet(ctxOf('percent', { size: 10 })).structTarget).toBe(850);
    expect(firstKinds('percent', 10)).toEqual(new Set(['p_of', 'p_smallest']));
    expect(buildSet(ctxOf('problems', { size: 8 })).structTarget).toBe(850);
    expect(firstKinds('problems', 8)).toEqual(new Set(['t_price', 't_motion', 't_units']));
  });

  it('«Числовые ряды» start with arith only, 60 s a series', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const built = buildSet(ctxOf('numseries', { size: 10, blockSeed: seed }));
      expect(built.structTarget).toBe(targetDifficulty(R0));
      expect(new Set(built.items.map((i) => i.task.pattern))).toEqual(new Set(['arith']));
      for (const item of built.items) expect(item.timeLimitMs).toBe(60_000);
    }
  });
});

describe('setBlockSeed (§4.4, U-R36 b)', () => {
  it('trainingBlockSeed of the plan, segment, block and attempt, made the session\'s own: no two sessions share a set by chance', () => {
    const seed = setBlockSeed(7, 'session-a', 0, 0, 0);
    expect(seed).toBe(deriveSeed(trainingBlockSeed(7, 0, 0, 0), 'session:session-a'));
    expect(setBlockSeed(7, 'session-a', 0, 0, 0)).toBe(seed);
    const others = [setBlockSeed(7, 'session-b', 0, 0, 0), setBlockSeed(7, 'session-a', 1, 0, 0), setBlockSeed(7, 'session-a', 0, 1, 0), setBlockSeed(7, 'session-a', 0, 0, 1), setBlockSeed(8, 'session-a', 0, 0, 0)];
    expect(new Set([seed, ...others]).size).toBe(6);
    // The same plan in two sessions (one day or two): different tasks.
    const a = buildSet(ctxOf('mental', { blockSeed: setBlockSeed(7, 'session-a', 0, 0, 0) })).items.map((i) => i.task.id);
    const b = buildSet(ctxOf('mental', { blockSeed: setBlockSeed(7, 'session-b', 0, 0, 0) })).items.map((i) => i.task.id);
    expect(a.filter((id) => b.includes(id))).toEqual([]);
  });
});

describe('scoreSet', () => {
  const a = setItem(fakeTask('m_mul', 1), 10_000);
  const b = setItem(fakeTask('m_div', 2, { answer: 7 }), 8000, 2);

  it('checkAnswer in training; a success is correct within the limit; dEff by the limit the task had', () => {
    const results = scoreSet([a, b], [answerOf(a, '12', 9000), answerOf(b, '7', 8100)]);
    expect(results.map((r) => [r.correct, r.success])).toEqual([
      [true, true],
      [true, false],
    ]);
    expect(results[0]?.dEff).toBe(taskEffectiveDifficulty(960, 20_000, 10_000));
    expect(results[1]?.dEff).toBe(taskEffectiveDifficulty(960, 20_000, 8000));
    expect(results[1]?.item).toBe(b);
  });

  it('no answer, a wrong one, an unreadable one and a skip are wrong; the reason is carried', () => {
    const results = scoreSet([a, b], [answerOf(a, null, 10_000, 'timeout'), answerOf(b, '7', 3000, 'skipped')]);
    expect(results.map((r) => r.correct)).toEqual([false, false]);
    expect(results.map((r) => r.answer.reason)).toEqual(['timeout', 'skipped']);
    expect(scoreSet([a, b], [answerOf(a, '13'), answerOf(b, 'семь')]).map((r) => r.correct)).toEqual([false, false]);
    expect(scoreSet([a], [answerOf(a, '12,0')]).map((r) => r.correct)).toEqual([true]);
  });

  it('answers that are not those of these tasks are a RangeError', () => {
    expect(() => scoreSet([a, b], [answerOf(a, '12')])).toThrow(RangeError);
    expect(() => scoreSet([a, b], [answerOf(b, '7'), answerOf(a, '12')])).toThrow(RangeError);
    expect(() => scoreSet([a], [answerOf(a, '12'), answerOf(b, '7')])).toThrow(RangeError);
  });
});

describe('setRows (spec §10.3)', () => {
  it('a task of a new kind: answer 0 and given null, the text fields, D_eff, the review number and the limit', () => {
    const item = setItem(fakeTask('m_mul', 41, { difficulty: 990 }), 12_000, 3);
    const [result] = scoreSet([item], [answerOf(item, ' 1 3 ', 6500)]);
    const rows = setRows('B9', result === undefined ? [] : [result], t(1));
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toEqual({
      id: row?.id,
      blockId: 'B9',
      family: 'm_mul',
      seed: 41,
      difficulty: 990,
      answer: 0,
      given: null,
      correct: false,
      timeMs: 6500,
      timeLimitMs: 12_000,
      at: t(1),
      answerText: '12',
      givenText: encodeGiven(item.task.answer, ' 1 3 '),
      dEff: taskEffectiveDifficulty(990, 20_000, 12_000),
      reviewStage: 3,
    });
    expect(row?.id).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it('a series: the answer and the given answer as numbers, a letter series by position; no answer is null', () => {
    const geom = setItem(fakeTask('geom', 1, { answer: -48 }), 30_000);
    const letters = setItem(fakeTask('letters', 2, { answer: 5 }), 30_000);
    const late = setItem(fakeTask('arith', 3, { answer: 9 }), 30_000);
    const results = scoreSet([geom, letters, late], [answerOf(geom, '−48'), answerOf(letters, 'г'), answerOf(late, null, 30_000, 'timeout')]);
    const rows = setRows('B1', results, t(1));
    expect(rows.map((r) => [r.family, r.answer, r.given, r.correct, r.answerText, r.givenText])).toEqual([
      ['geom', -48, -48, true, '-48', '-48'],
      ['letters', 5, 4, false, 'Д', 'г'],
      ['arith', 9, null, false, '9', null],
    ]);
  });

  it('the given text is stored trimmed and cut to 32 characters; right or wrong is judged on the full text first (U-R44 a)', () => {
    const num = setItem(fakeTask('m_mul', 1));
    const letter = setItem(fakeTask('letters', 2, { answer: 5 }), 30_000);
    const word = setItem(fakeTask('v_antonym', 3, { spec: { kind: 'choice', key: 2, options: 5 } }));
    const results = scoreSet([num, letter, word], [answerOf(num, '1'.repeat(33)), answerOf(letter, '   д   '), answerOf(word, `  ${'х'.repeat(40)}`)]);
    expect(results.map((r) => r.correct)).toEqual([false, true, false]);
    const rows = setRows('B1', results, t(1));
    expect(rows.map((r) => r.givenText)).toEqual(['1'.repeat(32), 'д', 'х'.repeat(32)]);
    expect(() => {
      assertBlockPayload(contractBlock('B1', 'S1', t(1), { module: 'mental' }), [], rows.slice(0, 1));
      assertBlockPayload(contractBlock('B1', 'S1', t(1), { module: 'words' }), [], rows.slice(2));
    }).not.toThrow();
  });

  it('repairTaskAnswers: a time that is not a finite number or below 0 becomes 0, one above the limit the limit; each repair named', () => {
    const a = setItem(fakeTask('m_mul', 1), 10_000);
    const b = setItem(fakeTask('m_div', 2), 8000);
    const fine = [answerOf(a, '12', 9000), answerOf(b, '7', 8000)];
    expect(repairTaskAnswers([a, b], fine)).toEqual({ answers: fine, repairs: [] });
    const { answers, repairs } = repairTaskAnswers([a, b], [answerOf(a, '12', Number.NaN), answerOf(b, '7', 8001)]);
    expect(answers.map((x) => x.timeMs)).toEqual([0, 8000]);
    expect(repairs).toEqual([`${a.task.id}: timeMs NaN → 0`, `${b.task.id}: timeMs 8001 → 8000`]);
    expect(repairTaskAnswers([a], [answerOf(a, '12', -1)]).answers[0]?.timeMs).toBe(0);
    // An answer with no task of its own is left to scoreSet, which refuses it.
    expect(repairTaskAnswers([a], [answerOf(a, '12', 5), answerOf(b, '7', Number.NaN)]).answers[1]?.timeMs).toBe(0);
  });

  it('every row passes the checks of the repository, ids are unique', () => {
    const items = [setItem(fakeTask('m_mul', 1)), setItem(fakeTask('m_div', 2)), setItem(fakeTask('v_antonym', 3, { spec: { kind: 'choice', key: 2, options: 5 } }))];
    const results = scoreSet(items, [answerOf(items[0] as SetItem, '12'), answerOf(items[1] as SetItem, null, 20_000, 'timeout'), answerOf(items[2] as SetItem, encodeChoice([2]))]);
    const rows = setRows('B1', results, t(1));
    // A block holds the kinds of its own exercise only (U-R34): the arithmetic rows in one, the word in another.
    expect(() => {
      assertBlockPayload(contractBlock('B1', 'S1', t(1), { module: 'mental' }), [], rows.slice(0, 2));
      assertBlockPayload(contractBlock('B1', 'S1', t(1), { module: 'words' }), [], rows.slice(2));
    }).not.toThrow();
    expect(new Set(rows.map((r) => r.id)).size).toBe(3);
    expect(rows[2]?.answerText).toBe('#3');
  });
});

describe('setDeriveItems and applySet (spec §4.9, §10.7, Р11)', () => {
  it('the rows of a set give applySet the rating, the pace, sets + 1', () => {
    const items = Array.from({ length: 10 }, (_, i) => setItem(fakeTask('m_mul', i, { difficulty: 900 + 20 * i }), 15_000));
    const answers = items.map((it, i) => answerOf(it, i % 3 === 0 ? '11' : '12', 4000 + 1000 * i));
    const results = scoreSet(items, answers);
    const rows = setRows('B1', results, t(1));
    const derive = setDeriveItems('B1', 'mental', rows);
    const prev = { ...defaultExerciseState('mental'), pace: 1, paceWindow: [true, true, true] };
    const after = applySet(prev, new Map(), { blockId: 'B1', exercise: 'mental', startedAt: t(1) }, derive);

    let rating: Rating = { rating: prev.rating, n: prev.n };
    for (const r of results) rating = updateRating(rating, r.dEff, r.success);
    const pace = paceAfterSet({ pace: 1, window: prev.paceWindow }, results.map((r) => r.success), desiredPace(rating.rating, EXERCISE_D_RANGE.mental), PACE_MAX);
    expect(after.state).toEqual({ exercise: 'mental', rating: rating.rating, n: 10, pace: pace.pace, paceWindow: pace.window, lastTrainedAt: t(1), sets: 1 });
    expect(derive[0]).toEqual({ blockId: 'B1', exercise: 'mental', family: 'm_mul', difficulty: 900, dEff: results[0]?.dEff, correct: false, timeMs: 4000, timeLimitMs: 15_000, at: t(1) });
  });

  it('number series: the ratings of the families move, the state takes their mean', () => {
    const items = [setItem(fakeTask('geom', 1, { baseLimitMs: 40_000 }), 25_000), setItem(fakeTask('arith', 2, { baseLimitMs: 40_000 }), 30_000)];
    const results = scoreSet(items, [answerOf(items[0] as SetItem, '12'), answerOf(items[1] as SetItem, '1')]);
    const after = applySet(defaultExerciseState('numseries'), new Map(), { blockId: 'B1', exercise: 'numseries', startedAt: t(1) }, setDeriveItems('B1', 'numseries', setRows('B1', results, t(1))));
    expect(after.seriesRatings.get('geom')).toEqual(updateRating({ rating: R0, n: 0 }, taskEffectiveDifficulty(960, 40_000, 25_000), true));
    expect(after.seriesRatings.get('arith')).toEqual(updateRating({ rating: R0, n: 0 }, taskEffectiveDifficulty(960, 40_000, 30_000), false));
    expect(after.state.sets).toBe(1);
    // A new exercise starts at PACE_MIN (0.5.1, G1).
    expect(after.state.pace).toBe(paceAfterSet({ pace: PACE_MIN, window: [] }, [true, false], PACE_MAX_SERIES, PACE_MAX_SERIES).pace);
    expect(after.state.pace).toBe(PACE_MIN);
  });

  it('a row of another block or of another exercise is a RangeError', () => {
    const item = setItem(fakeTask('m_mul', 1));
    const rows = setRows('B1', scoreSet([item], [answerOf(item, '12')]), t(1));
    expect(() => setDeriveItems('B2', 'mental', rows)).toThrow(RangeError);
    expect(() => setDeriveItems('B1', 'percent', rows)).toThrow(RangeError);
  });

  it('several sets one after another through applySet equal deriveExerciseStates of the same rows; each stored block is a set (two after an Esc)', () => {
    const mentalKinds: readonly PatternId[] = ['m_addsub', 'm_mul', 'm_div', 'm_chain'];
    const seriesKinds: readonly PatternId[] = ['arith', 'geom', 'letters', 's_replace'];
    const taskArb = fc.record({ difficulty: fc.integer({ min: 700, max: 1400 }), limitMs: fc.integer({ min: 40, max: 400 }).map((x) => 100 * x), right: fc.boolean(), timeMs: fc.integer({ min: 1000, max: 45_000 }), kind: fc.nat(3) });
    const setArb = fc.record({ exercise: fc.constantFrom<'mental' | 'numseries'>('mental', 'numseries'), tasks: fc.array(taskArb, { minLength: 1, maxLength: 12 }), esc: fc.option(fc.nat(11), { freq: 3 }) });
    fc.assert(
      fc.property(fc.array(setArb, { minLength: 1, maxLength: 6 }), (sets) => {
        let states: Record<'mental' | 'numseries', ExerciseState> = { mental: defaultExerciseState('mental'), numseries: defaultExerciseState('numseries') };
        let seriesRatings: ReadonlyMap<SeriesRatingKey, Rating> = new Map();
        const allItems: LogicDeriveItem[] = [];
        const boundaries: SetBoundary[] = [];
        let minute = 0;
        sets.forEach((s, k) => {
          const items = s.tasks.map((x, i) => {
            const pattern = (s.exercise === 'mental' ? mentalKinds : seriesKinds)[x.kind] as PatternId;
            const spec: AnswerSpec | undefined = pattern === 's_replace' ? { ...INTEGER, value: { n: 3, d: 4 }, display: 'fraction' } : undefined;
            return setItem(fakeTask(pattern, 100 * k + i, { difficulty: x.difficulty, baseLimitMs: 40_000, ...(spec === undefined ? {} : { spec }) }), x.limitMs);
          });
          const answers = items.map((it, i) => answerOf(it, s.tasks[i]?.right === true ? encodeAnswer(it.task.answer) : '0', s.tasks[i]?.timeMs ?? 0));
          const results = scoreSet(items, answers);
          // An Esc stores the solved tasks as one block and the rest as the next one.
          const cut = s.esc === null ? results.length : Math.min(results.length, s.esc + 1);
          for (const part of [results.slice(0, cut), results.slice(cut)]) {
            if (part.length === 0) continue;
            const blockId = `B${String(boundaries.length)}`;
            const startedAt = t(1, minute++);
            const set: SetBoundary = { blockId, exercise: s.exercise, startedAt };
            const derive = setDeriveItems(blockId, s.exercise, setRows(blockId, part, t(1, minute++)));
            const next = applySet(states[s.exercise], seriesRatings, set, derive);
            states = { ...states, [s.exercise]: next.state };
            seriesRatings = next.seriesRatings;
            allItems.push(...derive);
            boundaries.push(set);
          }
        });
        const rebuilt = deriveExerciseStates(allItems, boundaries);
        expect(rebuilt.mental).toEqual(states.mental);
        expect(rebuilt.numseries).toEqual(states.numseries);
        expect(rebuilt.mental.sets + rebuilt.numseries.sets).toBe(boundaries.length);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('setParams and setSummary (spec §10.3)', () => {
  it('paramsJson: exercise, items, structTarget, pace, limits', () => {
    const ctx = ctxOf('mental', { state: { ...defaultExerciseState('mental'), pace: 2 } });
    const items = [setItem(fakeTask('m_mul', 1), 9000), setItem(fakeTask('m_div', 2), 7000)];
    expect(setParams(ctx, items, 915)).toEqual({ exercise: 'mental', items: 2, structTarget: 915, pace: 2, limits: [9000, 7000] });
  });

  it('summaryJson: the counts, the rating and pace before and after, and every task field by field', () => {
    const choice = fakeTask('v_antonym', 3, { spec: { kind: 'choice', key: 1, options: 5 } });
    const shown: TaskItem = { ...choice, prompt: { kind: 'choice', stem: 'Какое?', context: [], options: ['а', 'б', 'в', 'г', 'д'], order: [4, 1, 0, 3, 2] } };
    const items = [setItem(fakeTask('m_mul', 1), 9000, 2), setItem(shown, 20_000), setItem(fakeTask('m_div', 2), 7000)];
    const results = scoreSet(items, [answerOf(items[0] as SetItem, ' 12', 4200), answerOf(items[1] as SetItem, null, 20_000, 'timeout'), answerOf(items[2] as SetItem, null, 900, 'skipped')]);
    const before = { ...defaultExerciseState('mental'), rating: 1010, pace: 1 };
    const after = { ...before, rating: 1003.5, pace: 0 };
    expect(setSummary(results, before, after)).toEqual({
      correct: 1,
      total: 3,
      timeouts: 1,
      skipped: 1,
      ratingBefore: 1010,
      ratingAfter: 1003.5,
      paceBefore: 1,
      paceAfter: 0,
      items: [
        { pattern: 'm_mul', seed: 1, targetD: 950, d: 960, dEff: results[0]?.dEff, limitMs: 9000, correct: true, given: '12', timeMs: 4200, review: 2 },
        { pattern: 'v_antonym', seed: 3, targetD: 950, d: 960, dEff: results[1]?.dEff, limitMs: 20_000, correct: false, given: null, timeMs: 20_000, reason: 'timeout', order: [4, 1, 0, 3, 2] },
        { pattern: 'm_div', seed: 2, targetD: 950, d: 960, dEff: results[2]?.dEff, limitMs: 7000, correct: false, given: null, timeMs: 900, reason: 'skipped' },
      ],
    });
  });
});
