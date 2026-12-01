import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localDayNumber } from '../engine/dates';
import { applySet, defaultExerciseState, deriveExerciseStates, type ExerciseState, type LogicDeriveItem, type SetBoundary } from '../engine/deriveLogic';
import { targetDifficulty, type Rating } from '../engine/elo';
import { itemEffectiveDifficulty } from '../engine/itemLimit';
import { PACE_MIN, PHONE_TYPED_LIMIT_FACTOR, phoneLimitMs, taskEffectiveDifficulty, taskLimitMs } from '../engine/logicPace';
import { createRng, deriveSeed } from '../engine/rng';
import { LOGIC_EXERCISE_IDS, patternOwner, type LogicExerciseId, type SeriesRatingKey } from '../engine/types';
import { composeSeriesSet } from '../modules/numseries/tasks';
import { encodeAnswer } from '../modules/tasks/answer';
import { generateTask } from '../modules/tasks/select';
import type { TaskItem } from '../modules/tasks/types';
import { bankTask } from '../modules/verbal/build';
import { setActiveBanks } from '../modules/verbal/source';
import { FIXTURE_BANKS } from '../../tests/fixtures/banks';
import type { SetItem, TaskAnswer } from './steps';
import { buildSet, phoneInput, scoreSet, setDeriveItems, setRows, type SetContext } from './taskSet';

/**
 * The time of a set played on the phone (phone spec §6, D6; plan Review Focus 2): the limit of a task answered on a
 * keyboard (the keypad, a letter) is phoneLimitMs of the laptop's, once, set by buildSet; the options and the row «0…N»
 * keep the laptop's; the stored limit and D_eff agree, so the state rebuilt from the stored rows is the state of each
 * step; a context without a profile, or the laptop's, builds the set it built before.
 */

const DAY_MS = 86_400_000;
const T0 = Date.parse('2026-11-10T09:00:00.000Z');
const t = (day: number, minute = 0): string => new Date(T0 + day * DAY_MS + minute * 60_000).toISOString();

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterEach(() => {
  setActiveBanks(null);
});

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
    today: localDayNumber(t(10)),
    blockSeed: 1234,
    ...over,
  };
}

/** A context of any exercise: its seed, rating, pace and (number series) the ratings of its kinds. */
const ctxArb = fc
  .record({
    exercise: fc.constantFrom(...LOGIC_EXERCISE_IDS),
    blockSeed: fc.nat(),
    rating: fc.integer({ min: 700, max: 1500 }),
    // From PACE_MIN (0.5.1): the start of every exercise.
    pace: fc.integer({ min: PACE_MIN, max: 6 }),
    size: fc.integer({ min: 1, max: 16 }),
  })
  .map(({ exercise, blockSeed, rating, pace, size }) =>
    ctxOf(exercise, {
      blockSeed,
      size,
      state: { ...defaultExerciseState(exercise), rating, pace },
      ratings: new Map<SeriesRatingKey, Rating>([
        ['arith', { rating, n: 20 }],
        ['letters', { rating, n: 20 }],
        ['s_replace', { rating, n: 20 }],
      ]),
    }),
  );

const typed = (task: TaskItem): boolean => phoneInput(task) === 'keypad' || phoneInput(task) === 'letter';

describe('phoneInput: how a task is answered on the phone (phone spec §4.7, §4.8)', () => {
  it('a number — the keypad; a letter — the system keyboard; pairs — the row «0…N»; options — tapped', () => {
    expect(phoneInput(generateTask('t_towards', 1, 1100))).toBe('keypad');
    expect(phoneInput(generateTask('p_fracadd', 1, 1100))).toBe('keypad');
    expect(phoneInput(generateTask('s_replace', 1, 1100))).toBe('keypad');
    expect(phoneInput(generateTask('d_numbers', 1, 1100))).toBe('count');
    expect(phoneInput(generateTask('d_names', 1, 1100))).toBe('count');
    expect(phoneInput(generateTask('l_cat', 1, 1100))).toBe('options');
    expect(phoneInput(bankTask('v_antonym', 4, 1))).toBe('options');
    expect(phoneInput(bankTask('pr_two', 1, 1))).toBe('options');
  });

  it('every task of every set: options for a choice, the row for the two kinds of pairs, a letter for a letter, else the keypad', () => {
    fc.assert(
      fc.property(ctxArb, (ctx) => {
        for (const { task } of buildSet(ctx).items) {
          const want =
            task.answer.kind === 'choice' || task.answer.kind === 'pick2'
              ? 'options'
              : task.pattern === 'd_numbers' || task.pattern === 'd_names'
                ? 'count'
                : task.answer.kind === 'letter'
                  ? 'letter'
                  : 'keypad';
          expect(phoneInput(task)).toBe(want);
        }
      }),
      { numRuns: 1000 },
    );
  });
});

describe('buildSet on the phone (phone spec §6, Review Focus 2)', () => {
  it('a typed answer: phoneLimitMs of the laptop’s limit, once; the options and the row: the laptop’s limit; the tasks the same', () => {
    fc.assert(
      fc.property(ctxArb, (ctx) => {
        const laptop = buildSet(ctx);
        const phone = buildSet({ ...ctx, profile: 'mobile' });
        expect(phone.structTarget).toBe(laptop.structTarget);
        expect(phone.lessons).toEqual(laptop.lessons);
        expect(phone.items.map((i) => i.task)).toEqual(laptop.items.map((i) => i.task));
        expect(phone.items.map((i) => i.review)).toEqual(laptop.items.map((i) => i.review));
        phone.items.forEach((item, i) => {
          const before = laptop.items[i]?.timeLimitMs ?? Number.NaN;
          expect(item.timeLimitMs).toBe(typed(item.task) ? phoneLimitMs(before) : before);
          // Never twice: at most a quarter and the rounding above the laptop's.
          expect(item.timeLimitMs).toBeLessThanOrEqual(before * PHONE_TYPED_LIMIT_FACTOR + 50);
        });
      }),
      { numRuns: 1000 },
    );
  });

  it('each of the nine exercises: the typed tasks get more time on the phone, the others do not', () => {
    const typedSeen = new Set<LogicExerciseId>();
    const untypedSeen = new Set<LogicExerciseId>();
    for (const exercise of LOGIC_EXERCISE_IDS) {
      for (let seed = 1; seed <= 6; seed++) {
        const ctx = ctxOf(exercise, { blockSeed: seed });
        const laptop = buildSet(ctx).items;
        buildSet({ ...ctx, profile: 'mobile' }).items.forEach((item, i) => {
          const before = laptop[i]?.timeLimitMs ?? 0;
          if (typed(item.task)) {
            typedSeen.add(exercise);
            expect(item.timeLimitMs, item.task.id).toBeGreaterThan(before);
          } else {
            untypedSeen.add(exercise);
            expect(item.timeLimitMs, item.task.id).toBe(before);
          }
        });
      }
    }
    expect([...typedSeen].sort()).toEqual(['mental', 'numseries', 'percent', 'problems', 'written']);
    expect([...untypedSeen].sort()).toEqual(['details', 'inference', 'proverbs', 'words']);
  });

  it('a series of letters gets the quarter too (the system keyboard)', () => {
    let letters = 0;
    for (let seed = 1; seed <= 40; seed++) {
      // Letter series come in once the target of the exercise is 900 or more (G4, 0.5.1): rating 1100, target ≈ 909.
      const ctx = ctxOf('numseries', { blockSeed: seed, state: { ...defaultExerciseState('numseries'), rating: 1100 }, ratings: new Map([['letters', { rating: 1000, n: 30 }]]) });
      const laptop = buildSet(ctx).items;
      buildSet({ ...ctx, profile: 'mobile' }).items.forEach((item, i) => {
        if (item.task.answer.kind !== 'letter') return;
        letters++;
        expect(item.timeLimitMs).toBe(phoneLimitMs(laptop[i]?.timeLimitMs ?? 0));
      });
    }
    expect(letters).toBeGreaterThan(0);
  });

  it('without a profile and with the laptop’s, the set of 0.4.0: the same object, each limit by the formula of 0.4.0', () => {
    fc.assert(
      fc.property(ctxArb, (ctx) => {
        const none = buildSet(ctx);
        expect(buildSet({ ...ctx, profile: 'desktop' })).toEqual(none);
        if (ctx.exercise === 'numseries') {
          const rng = createRng(deriveSeed(ctx.blockSeed, 'set'));
          expect(none.items).toEqual(composeSeriesSet({ size: ctx.size, rng, ratings: ctx.ratings, pace: ctx.state.pace, due: [], target: targetDifficulty(ctx.state.rating) }));
        } else {
          for (const item of none.items) expect(item.timeLimitMs).toBe(taskLimitMs(item.task.baseLimitMs, ctx.state.pace));
        }
      }),
      { numRuns: 1000 },
    );
  });
});

/** Answers to a set: right or wrong by `right`, each within its limit at `share` of it. */
function answersOf(items: readonly SetItem[], right: readonly boolean[], share: readonly number[]): TaskAnswer[] {
  return items.map((item, i) => ({
    itemId: item.task.id,
    given: right[i % right.length] === true ? encodeAnswer(item.task.answer) : '#99',
    timeMs: Math.round(item.timeLimitMs * (share[i % share.length] ?? 0.5)),
  }));
}

describe('scoreSet and the stored rows of a set played on the phone (phone spec §6, Review Focus 2)', () => {
  it('D_eff is that of the stored limit; for a series it is itemEffectiveDifficulty of the stored row, the rule of 0.3.0', () => {
    for (const exercise of ['mental', 'problems', 'numseries', 'details'] as const) {
      const { items } = buildSet(ctxOf(exercise, { profile: 'mobile', blockSeed: 77 }));
      const results = scoreSet(items, answersOf(items, [true], [0.5]));
      const rows = setRows('B1', results, t(1));
      results.forEach((r, i) => {
        const row = rows[i];
        expect(row?.timeLimitMs).toBe(r.item.timeLimitMs);
        expect(r.dEff).toBe(taskEffectiveDifficulty(r.item.task.difficulty, r.item.task.baseLimitMs, r.item.timeLimitMs));
        expect(row?.dEff).toBe(r.dEff);
        if (patternOwner(r.item.task.pattern) === 'numseries' && row !== undefined) {
          expect(r.dEff).toBeCloseTo(itemEffectiveDifficulty(row), 9);
        }
      });
    }
  });

  it('a quarter more time is about 64 less D_eff for a typed task', () => {
    const { items } = buildSet(ctxOf('mental', { blockSeed: 5 }));
    const phone = buildSet(ctxOf('mental', { blockSeed: 5, profile: 'mobile' })).items;
    const answers = answersOf(items, [true], [0.5]);
    const laptopD = scoreSet(items, answers).map((r) => r.dEff);
    const phoneD = scoreSet(phone, answersOf(phone, [true], [0.5])).map((r) => r.dEff);
    phoneD.forEach((d, i) => {
      // 200·log2(phone limit / laptop limit): log2 1.25 ≈ 0.32, give or take the rounding to 100 ms.
      expect((laptopD[i] ?? 0) - d).toBeGreaterThan(55);
      expect((laptopD[i] ?? 0) - d).toBeLessThan(72);
    });
  });

  it('the states rebuilt from the stored rows of the phone’s sets equal the state after each set', () => {
    const exerciseArb = fc.constantFrom<LogicExerciseId>('mental', 'percent', 'numseries', 'details', 'words');
    const setArb = fc.record({ exercise: exerciseArb, seed: fc.nat(), right: fc.array(fc.boolean(), { minLength: 1, maxLength: 6 }), share: fc.array(fc.double({ min: 0.05, max: 1, noNaN: true }), { minLength: 1, maxLength: 6 }) });
    fc.assert(
      fc.property(fc.array(setArb, { minLength: 1, maxLength: 5 }), (sets) => {
        const states = Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, defaultExerciseState(e)])) as Record<LogicExerciseId, ExerciseState>;
        let seriesRatings: ReadonlyMap<SeriesRatingKey, Rating> = new Map();
        const all: LogicDeriveItem[] = [];
        const boundaries: SetBoundary[] = [];
        sets.forEach((s, k) => {
          const ctx = ctxOf(s.exercise, { profile: 'mobile', blockSeed: s.seed, size: 6, state: states[s.exercise], ratings: seriesRatings });
          const { items } = buildSet(ctx);
          const results = scoreSet(items, answersOf(items, s.right, s.share));
          const blockId = `B${String(k)}`;
          const set: SetBoundary = { blockId, exercise: s.exercise, startedAt: t(1, 2 * k) };
          const derive = setDeriveItems(blockId, s.exercise, setRows(blockId, results, t(1, 2 * k + 1)));
          const next = applySet(states[s.exercise], seriesRatings, set, derive);
          states[s.exercise] = next.state;
          seriesRatings = next.seriesRatings;
          all.push(...derive);
          boundaries.push(set);
        });
        const rebuilt = deriveExerciseStates(all, boundaries);
        for (const e of LOGIC_EXERCISE_IDS) expect(rebuilt[e]).toEqual(states[e]);
      }),
      { numRuns: 1000 },
    );
  });
});
