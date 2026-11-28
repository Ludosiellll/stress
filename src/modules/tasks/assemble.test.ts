import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { composeSet, type PatternMeta, type SetSlot } from '../../engine/logicSet';
import { createRng, deriveSeed } from '../../engine/rng';
import type { FlaggedItem, LogicExerciseId, PatternId } from '../../engine/types';
import { bankTask } from '../verbal/build';
import { pickBankItem } from '../verbal/pick';
import { setActiveBanks } from '../verbal/source';
import { assembleSet } from './assemble';
import { definitionOf, patternsOf } from './registry';
import { generateTask } from './select';
import type { TaskItem } from './types';

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});

afterEach(() => {
  setActiveBanks(null);
});

const NEVER = (): ReadonlyMap<number, string> => new Map();

const slot = (pattern: PatternId, targetD: number, seed: number, over: Partial<SetSlot> = {}): SetSlot => ({ pattern, targetD, seed, review: null, bankSeed: null, ...over });

const flag = (pattern: PatternId, seed: number): FlaggedItem => ({ pattern, seed, targetD: 1000, given: null, at: '2026-11-20T10:00:00.000Z', appVersion: '0.4.0' });

const isR5 = (t: TaskItem): boolean => t.pattern === 'l_rel' && t.params.form === 'R5';

/** The kinds of an exercise as composeSet gets them. */
const metasOf = (exercise: LogicExerciseId): PatternMeta[] => patternsOf(exercise).map((d) => ({ id: d.id, dMin: d.dMin, dMax: d.dMax, lesson: d.lesson }));

/** A set of `exercise` composed by composeSet: no reviews, every kind seen just now, no lessons. */
function composed(exercise: LogicExerciseId, size: number, seed: number): SetSlot[] {
  const patterns = metasOf(exercise);
  const stats = new Map(patterns.map((m, k) => [m.id, { n: 6, correct: 3, sinceLast: k }]));
  return composeSet({ size, structTarget: 1050, rng: createRng(seed), patterns, stats, due: [], lessonsSeen: new Set() });
}

/**
 * The rule of the brief written again for the tests: a generated kind — generateTask(pattern, seed, targetD), a second R5
 * of l_rel redrawn with deriveSeed(seed, 'r5:' + k) (Р14); a bank kind — the record of the review if it may be taken,
 * else pickBankItem with rng = createRng(seed), lastShown of the kind and the flagged and taken records excluded; the
 * options by deriveSeed(blockSeed, 'opt:' + i). Valid for sets where no fallback is needed.
 */
function expected(slots: readonly SetSlot[], o: { blockSeed: number; lastShown: (p: PatternId) => ReadonlyMap<number, string>; flagged: readonly FlaggedItem[] }): TaskItem[] {
  const taken = new Set<string>();
  let r5 = false;
  return slots.map((s, i) => {
    let task: TaskItem;
    if (definitionOf(s.pattern)?.source === 'bank') {
      const mine = [...taken].filter((k) => k.startsWith(s.pattern + ':')).map((k) => Number(k.slice(s.pattern.length + 1)));
      const excluded = new Set([...o.flagged.filter((f) => f.pattern === s.pattern).map((f) => f.seed), ...mine]);
      const id = s.bankSeed !== null && !excluded.has(s.bankSeed) ? s.bankSeed : pickBankItem(s.pattern, s.targetD, { lastShown: o.lastShown(s.pattern), excluded, rng: createRng(s.seed) });
      task = bankTask(s.pattern, id, deriveSeed(o.blockSeed, 'opt:' + String(i)));
    } else {
      task = generateTask(s.pattern, s.seed, s.targetD);
      for (let k = 1; r5 && isR5(task); k++) task = generateTask(s.pattern, deriveSeed(s.seed, 'r5:' + String(k)), s.targetD);
    }
    if (isR5(task)) r5 = true;
    taken.add(task.id);
    return task;
  });
}

describe('assembleSet: the task of each place', () => {
  it('a generated kind is generateTask(pattern, seed, targetD) of its place', () => {
    for (let seed = 0; seed < 20; seed++) {
      const slots = composed('mental', 20, seed);
      const tasks = assembleSet(slots, { blockSeed: seed, lastShown: NEVER, flagged: [] });
      expect(tasks).toEqual(slots.map((s) => generateTask(s.pattern, s.seed, s.targetD)));
    }
  });

  it('a bank kind is bankTask(pattern, pickBankItem(…), deriveSeed(blockSeed, "opt:" + i)): the target of the place, its rng, lastShown and the exclusions', () => {
    const shown = new Map<PatternId, ReadonlyMap<number, string>>([
      ['v_odd', new Map([[1, '2026-11-01T10:00:00.000Z'], [4, '2026-11-02T10:00:00.000Z']])],
      ['v_antonym', new Map([[2, '2026-10-01T10:00:00.000Z']])],
    ]);
    const lastShown = (p: PatternId): ReadonlyMap<number, string> => shown.get(p) ?? new Map();
    const flagged = [flag('v_odd', 2), flag('v_pair', 1), flag('m_mul', 5)];
    let picked = 0;
    for (let seed = 0; seed < 40; seed++) {
      const slots = composed('words', 16, seed);
      const tasks = assembleSet(slots, { blockSeed: 1000 + seed, lastShown, flagged });
      expect(tasks).toEqual(expected(slots, { blockSeed: 1000 + seed, lastShown, flagged }));
      picked += tasks.length;
    }
    expect(picked).toBe(40 * 16);
  });

  it('the target of a bank place is the one of the place; the task keeps the D of its record', () => {
    const [low, high] = assembleSet([slot('v_odd', 950, 1), slot('v_odd', 1250, 2)], { blockSeed: 3, lastShown: NEVER, flagged: [] });
    expect([low?.difficulty, low?.targetD, high?.difficulty, high?.targetD]).toEqual([950, 950, 1250, 1250]);
  });

  it('a review of a bank record is that record with options in a new order', () => {
    const [a] = assembleSet([slot('v_odd', 1100, 5, { review: 1, bankSeed: 6 })], { blockSeed: 11, lastShown: NEVER, flagged: [] });
    const [b] = assembleSet([slot('v_odd', 1100, 5, { review: 1, bankSeed: 6 })], { blockSeed: 12, lastShown: NEVER, flagged: [] });
    expect(a).toEqual(bankTask('v_odd', 6, deriveSeed(11, 'opt:0')));
    expect(b?.seed).toBe(6);
    expect(b?.params.shuffleSeed).toBe(deriveSeed(12, 'opt:0'));
  });

  it('a review of a generated kind is a new task of the kind at the D of the chain', () => {
    expect(assembleSet([slot('m_div', 870, 44, { review: 2 })], { blockSeed: 1, lastShown: NEVER, flagged: [] })).toEqual([generateTask('m_div', 44, 870)]);
  });

  it('a mixed set of inference: generators, banks and the R5 rule', () => {
    for (let seed = 0; seed < 40; seed++) {
      const slots = composed('inference', 12, seed);
      const o = { blockSeed: seed, lastShown: NEVER, flagged: [flag('l_curated', 3)] };
      expect(assembleSet(slots, o)).toEqual(expected(slots, o));
    }
  });

  it('the same places give the same tasks', () => {
    const slots = composed('inference', 12, 7);
    const o = { blockSeed: 9, lastShown: NEVER, flagged: [] };
    expect(assembleSet(slots, o)).toEqual(assembleSet(slots, o));
  });
});

describe('assembleSet: bank records', () => {
  it('a record never comes twice in a set, a flagged record never', () => {
    const flagged = [flag('v_odd', 1), flag('v_odd', 9), flag('v_antonym', 3)];
    for (let seed = 0; seed < 60; seed++) {
      const tasks = assembleSet(composed('words', 16, seed), { blockSeed: seed, lastShown: NEVER, flagged });
      const ids = tasks.map((t) => t.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const f of flagged) expect(ids).not.toContain(`${f.pattern}:${String(f.seed)}`);
    }
  });

  it('a review record that is flagged, already in the set or no longer in the bank gives way to a pick of the same kind', () => {
    const o = { blockSeed: 2, lastShown: NEVER, flagged: [flag('v_odd', 6)] };
    const slots = [slot('v_odd', 1100, 5, { review: 1, bankSeed: 6 }), slot('v_pair', 1050, 6, { review: 1, bankSeed: 4 }), slot('v_pair', 1050, 7, { bankSeed: 4 }), slot('v_odd', 1100, 8, { review: 2, bankSeed: 404 })];
    const tasks = assembleSet(slots, o);
    expect(tasks.map((t) => t.pattern)).toEqual(['v_odd', 'v_pair', 'v_pair', 'v_odd']);
    expect(tasks[0]?.seed).toBe(pickBankItem('v_odd', 1100, { lastShown: new Map(), excluded: new Set([6]), rng: createRng(5) }));
    expect(tasks[1]?.seed).toBe(4);
    expect(tasks[2]?.seed).toBe(pickBankItem('v_pair', 1050, { lastShown: new Map(), excluded: new Set([4]), rng: createRng(7) }));
    expect(tasks[3]?.seed).toBe(pickBankItem('v_odd', 1100, { lastShown: new Map(), excluded: new Set([6, tasks[0]?.seed ?? -1]), rng: createRng(8) }));
  });
});

describe('assembleSet: the R5 form of l_rel (Р14)', () => {
  it('at most one l_rel task of the form R5 in a set: 200 sets of twelve l_rel places at the target 900', () => {
    let withR5 = 0;
    let redrawn = 0;
    for (let k = 0; k < 200; k++) {
      const rng = createRng(deriveSeed(k, 'r5-test'));
      const slots = Array.from({ length: 12 }, () => slot('l_rel', 900, rng.int(0, 2 ** 31 - 1)));
      const tasks = assembleSet(slots, { blockSeed: k, lastShown: NEVER, flagged: [] });
      expect(tasks.filter(isR5).length).toBeLessThanOrEqual(1);
      expect(tasks).toEqual(expected(slots, { blockSeed: k, lastShown: NEVER, flagged: [] }));
      if (tasks.some(isR5)) withR5++;
      redrawn += tasks.filter((t, i) => t.seed !== slots[i]?.seed).length;
    }
    // The rule is exercised: most sets have their one R5, and many second R5 were drawn again.
    expect(withR5).toBeGreaterThan(150);
    expect(redrawn).toBeGreaterThan(200);
  });

  it('reads the form from params: other kinds and other forms are never redrawn', () => {
    const slots = Array.from({ length: 8 }, (_, k) => slot(k % 2 === 0 ? 'l_cat' : 'l_order', 1000, 100 + k));
    expect(assembleSet(slots, { blockSeed: 1, lastShown: NEVER, flagged: [] })).toEqual(slots.map((s) => generateTask(s.pattern, s.seed, s.targetD)));
  });
});

describe('assembleSet: fallback when a place cannot be filled', () => {
  it('a bank that ran out (flagged and taken records are never given back) yields the place to another kind of the exercise', () => {
    // The fixture «лишнее слово» has 8 records; two are flagged, so six places get one. The rest go to the nearest kind of
    // «Слова» that is not the kind of the task before or of the place after: v_antonym, then v_pair, in turn.
    const slots = Array.from({ length: 10 }, (_, k) => slot('v_odd', 1000, 50 + k));
    const flagged = [flag('v_odd', 1), flag('v_odd', 2)];
    const tasks = assembleSet(slots, { blockSeed: 4, lastShown: NEVER, flagged });
    expect(tasks.map((t) => t.pattern)).toEqual(['v_odd', 'v_odd', 'v_odd', 'v_odd', 'v_odd', 'v_odd', 'v_antonym', 'v_pair', 'v_antonym', 'v_pair']);
    const ids = tasks.map((t) => t.id);
    expect(new Set(ids).size).toBe(10);
    expect(ids).not.toContain('v_odd:1');
    expect(ids).not.toContain('v_odd:2');
    // The replacement place keeps the target, the seed and the option seed of its place.
    expect(tasks[6]).toEqual(bankTask('v_antonym', pickBankItem('v_antonym', 1000, { lastShown: new Map(), excluded: new Set(), rng: createRng(56) }), deriveSeed(4, 'opt:6')));
  });

  it('a replacement prefers a kind other than its neighbours, then the nearest range, then the order of PATTERN_IDS; a generator takes the place as it is', () => {
    // «Вывод»: l_curated runs out at the target 1300; l_wordorder [950; 1250] and l_cat [950; 1350]: l_cat is nearer.
    setActiveBanks({ ...FIXTURE_BANKS, syllogisms: [] });
    const tasks = assembleSet([slot('l_order', 1100, 1), slot('l_curated', 1300, 2), slot('l_wordorder', 1100, 3)], { blockSeed: 5, lastShown: NEVER, flagged: [] });
    expect(tasks.map((t) => t.pattern)).toEqual(['l_order', 'l_cat', 'l_wordorder']);
    expect(tasks[1]).toEqual(generateTask('l_cat', 2, 1300));
    // With l_cat on both sides, l_wordorder takes it although l_cat is nearer.
    const between = assembleSet([slot('l_cat', 1100, 1), slot('l_curated', 1300, 2), slot('l_cat', 1100, 3)], { blockSeed: 5, lastShown: NEVER, flagged: [] });
    expect(between.map((t) => t.pattern)).toEqual(['l_cat', 'l_wordorder', 'l_cat']);
  });

  it('a second R5 that 32 redraws do not escape yields the place too', () => {
    // At the target 850 only R5 (D 900) is inside the window of selection, so every redraw is R5 again.
    let seed = 0;
    while (!isR5(generateTask('l_rel', seed, 900))) seed++;
    const tasks = assembleSet([slot('l_rel', 900, seed), slot('l_rel', 850, 77)], { blockSeed: 1, lastShown: NEVER, flagged: [] });
    expect(isR5(tasks[0] as TaskItem)).toBe(true);
    // l_order [850; 1200] holds the target; l_cat, l_wordorder and l_curated are farther.
    expect(tasks[1]).toEqual(generateTask('l_order', 77, 850));
  });

  it('RangeError when no kind of the exercise can fill the place', () => {
    setActiveBanks({ ...FIXTURE_BANKS, proverbPairs: [], proverbTwos: [] });
    expect(() => assembleSet([slot('pr_pair', 1100, 1)], { blockSeed: 1, lastShown: NEVER, flagged: [] })).toThrow(RangeError);
    setActiveBanks({ ...FIXTURE_BANKS, knowledge: [] });
    expect(() => assembleSet([slot('k_fact', 1000, 1)], { blockSeed: 1, lastShown: NEVER, flagged: [] })).toThrow(RangeError);
  });
});

describe('assembleSet: wrong places', () => {
  it('RangeError for a number-series family', () => {
    expect(() => assembleSet([slot('m_mul', 1000, 1), slot('arith', 1000, 2)], { blockSeed: 1, lastShown: NEVER, flagged: [] })).toThrow(RangeError);
  });

  it('an empty list gives an empty set', () => {
    expect(assembleSet([], { blockSeed: 1, lastShown: NEVER, flagged: [] })).toEqual([]);
  });
});
