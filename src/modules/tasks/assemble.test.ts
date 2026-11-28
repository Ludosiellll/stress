import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { composeSet, type PatternMeta, type SetSlot } from '../../engine/logicSet';
import { createRng, deriveSeed, type Rng } from '../../engine/rng';
import type { FlaggedItem, LogicExerciseId, PatternId } from '../../engine/types';
import type { BankBase } from '../verbal/bankTypes';
import { bankDifficulty, bankTask } from '../verbal/build';
import { pickBankItem } from '../verbal/pick';
import { setActiveBanks, type BankSet } from '../verbal/source';
import { assembleSet } from './assemble';
import { definitionOf, patternsOf } from './registry';
import { generateTask } from './select';
import { stubPattern } from './stub';
import type { PatternDef, TaskItem } from './types';

// ---------------------------------------------------------------------------------------------------------------
// The registry: assembleSet and generateTask read definitionOf and patternsOf. They pass through to the real registry
// unless a test installs toy kinds (useToyInference): the fallback tests choose their own ranges and forms, so a change
// of a real generator's form table or D range cannot change what they pin. Only this file sees the toys.

const toys = vi.hoisted(() => new Map<string, PatternDef>());
vi.mock('./registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('./registry')>();
  return {
    ...real,
    definitionOf: (p: PatternId): PatternDef | undefined => toys.get(p) ?? real.definitionOf(p),
    patternsOf: (e: LogicExerciseId | 'mock'): readonly PatternDef[] => real.patternsOf(e).map((d) => toys.get(d.id) ?? d),
  };
});

/** How many tasks the toy l_rel built (one per attempt; a toy task is always taken at the first attempt). */
let relBuilds = 0;

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});

afterEach(() => {
  setActiveBanks(null);
  toys.clear();
  relBuilds = 0;
});

/** A toy kind of «Выводы»: a generator whose task has exactly the asked D and the drawn form, or (form null) a bank kind. */
function toyKind(id: PatternId, dMin: number, dMax: number, form: ((rng: Rng) => string) | null): PatternDef {
  return {
    id,
    exercise: 'inference',
    title: 'игрушка',
    tipName: 'на игрушку',
    advice: 'Совет.',
    lesson: null,
    dMin,
    dMax,
    source: form === null ? 'bank' : 'generator',
    build:
      form === null
        ? null
        : (rng, targetD) => ({
            difficulty: targetD,
            prompt: { kind: 'choice', stem: 'Верно ли третье?', context: [], options: ['верно', 'неверно', 'неопределённо'], order: [0, 1, 2] },
            answer: { kind: 'choice', key: 0, options: 3 },
            solution: ['Ответ: верно.'],
            column: null,
            baseLimitMs: 25_000,
            params: { kind: 'toy', stage: 0, form: form(rng) },
          }),
  };
}

/**
 * Toy «Выводы»: l_cat [1000; 1100], l_order [800; 900], l_rel [800; 900], the banks l_curated [850; 950] and l_wordorder
 * [800; 900] (their records stay the fixture's). l_rel draws R5 when `r5` says so (always by default), else R4.
 */
function useToyInference(r5: (rng: Rng) => boolean = () => true, over: Partial<Record<PatternId, PatternDef>> = {}): void {
  const rel = (rng: Rng): string => {
    relBuilds++;
    return r5(rng) ? 'R5' : 'R4';
  };
  for (const d of [
    toyKind('l_cat', 1000, 1100, () => 'T'),
    toyKind('l_order', 800, 900, () => 'T'),
    toyKind('l_rel', 800, 900, rel),
    toyKind('l_curated', 850, 950, null),
    toyKind('l_wordorder', 800, 900, null),
  ]) {
    toys.set(d.id, over[d.id] ?? d);
  }
}

// ---------------------------------------------------------------------------------------------------------------

const NEVER = (): ReadonlyMap<number, string> => new Map();
const O = { blockSeed: 1, lastShown: NEVER, flagged: [] as readonly FlaggedItem[] };

const slot = (pattern: PatternId, targetD: number, seed: number, over: Partial<SetSlot> = {}): SetSlot => ({ pattern, targetD, seed, review: null, bankSeed: null, ...over });

const flag = (pattern: PatternId, seed: number): FlaggedItem => ({ pattern, seed, targetD: 1000, given: null, at: '2026-11-20T10:00:00.000Z', appVersion: '0.4.0' });

const isR5 = (t: TaskItem): boolean => t.pattern === 'l_rel' && t.params.form === 'R5';
const kindsOf = (tasks: readonly TaskItem[]): PatternId[] => tasks.map((t) => t.pattern);
const idsOf = (records: readonly BankBase[]): number[] => records.map((r) => r.id);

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
 * options by deriveSeed(blockSeed, 'opt:' + i). Only for sets that need no fallback: it throws when one would.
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
      for (let k = 1; r5 && isR5(task); k++) {
        if (k > 32) throw new Error('expected(): this set needs a fallback');
        task = generateTask(s.pattern, deriveSeed(s.seed, 'r5:' + String(k)), s.targetD);
      }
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
    const [odd1, , , odd4] = idsOf(FIXTURE_BANKS.oddWords);
    const shown = new Map<PatternId, ReadonlyMap<number, string>>([
      ['v_odd', new Map([[odd1 ?? 0, '2026-11-01T10:00:00.000Z'], [odd4 ?? 0, '2026-11-02T10:00:00.000Z']])],
      ['v_antonym', new Map([[FIXTURE_BANKS.antonyms[1]?.id ?? 0, '2026-10-01T10:00:00.000Z']])],
    ]);
    const lastShown = (p: PatternId): ReadonlyMap<number, string> => shown.get(p) ?? new Map();
    const flagged = [flag('v_odd', FIXTURE_BANKS.oddWords[1]?.id ?? 0), flag('v_pair', FIXTURE_BANKS.wordPairs[0]?.id ?? 0), flag('m_mul', 5)];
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
    const low = bankDifficulty('v_odd', 1);
    const high = bankDifficulty('v_odd', 3);
    const [a, b] = assembleSet([slot('v_odd', low, 1), slot('v_odd', high, 2)], { blockSeed: 3, lastShown: NEVER, flagged: [] });
    expect([a?.difficulty, a?.targetD, b?.difficulty, b?.targetD]).toEqual([low, low, high, high]);
  });

  it('a review of a bank record is that record with options in a new order', () => {
    const id = FIXTURE_BANKS.oddWords[5]?.id ?? 0;
    const [a] = assembleSet([slot('v_odd', 1100, 5, { review: 1, bankSeed: id })], { blockSeed: 11, lastShown: NEVER, flagged: [] });
    const [b] = assembleSet([slot('v_odd', 1100, 5, { review: 1, bankSeed: id })], { blockSeed: 12, lastShown: NEVER, flagged: [] });
    expect(a).toEqual(bankTask('v_odd', id, deriveSeed(11, 'opt:0')));
    expect(b?.seed).toBe(id);
    expect(b?.params.shuffleSeed).toBe(deriveSeed(12, 'opt:0'));
  });

  it('a review of a generated kind is a new task of the kind at the D of the chain', () => {
    expect(assembleSet([slot('m_div', 870, 44, { review: 2 })], O)).toEqual([generateTask('m_div', 44, 870)]);
  });

  it('a mixed set of inference: generators, banks and the R5 rule', () => {
    for (let seed = 0; seed < 40; seed++) {
      const slots = composed('inference', 12, seed);
      const o = { blockSeed: seed, lastShown: NEVER, flagged: [flag('l_curated', FIXTURE_BANKS.syllogisms[2]?.id ?? 0)] };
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
    const flagged = [flag('v_odd', FIXTURE_BANKS.oddWords[0]?.id ?? 0), flag('v_odd', FIXTURE_BANKS.oddWords.at(-1)?.id ?? 0), flag('v_antonym', FIXTURE_BANKS.antonyms[2]?.id ?? 0)];
    for (let seed = 0; seed < 60; seed++) {
      const tasks = assembleSet(composed('words', 16, seed), { blockSeed: seed, lastShown: NEVER, flagged });
      const ids = tasks.map((t) => t.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const f of flagged) expect(ids).not.toContain(`${f.pattern}:${String(f.seed)}`);
    }
  });

  it('a review record that is flagged, already in the set or no longer in the bank gives way to a pick of the same kind', () => {
    const odd = FIXTURE_BANKS.oddWords[5]?.id ?? 0;
    const pair = FIXTURE_BANKS.wordPairs[3]?.id ?? 0;
    const gone = Math.max(...idsOf(FIXTURE_BANKS.oddWords)) + 100;
    const o = { blockSeed: 2, lastShown: NEVER, flagged: [flag('v_odd', odd)] };
    const slots = [slot('v_odd', 1100, 5, { review: 1, bankSeed: odd }), slot('v_pair', 1050, 6, { review: 1, bankSeed: pair }), slot('v_pair', 1050, 7, { bankSeed: pair }), slot('v_odd', 1100, 8, { review: 2, bankSeed: gone })];
    const tasks = assembleSet(slots, o);
    expect(kindsOf(tasks)).toEqual(['v_odd', 'v_pair', 'v_pair', 'v_odd']);
    expect(tasks[0]?.seed).toBe(pickBankItem('v_odd', 1100, { lastShown: new Map(), excluded: new Set([odd]), rng: createRng(5) }));
    expect(tasks[1]?.seed).toBe(pair);
    expect(tasks[2]?.seed).toBe(pickBankItem('v_pair', 1050, { lastShown: new Map(), excluded: new Set([pair]), rng: createRng(7) }));
    expect(tasks[3]?.seed).toBe(pickBankItem('v_odd', 1100, { lastShown: new Map(), excluded: new Set([odd, tasks[0]?.seed ?? -1]), rng: createRng(8) }));
  });
});

describe('assembleSet: the R5 form of l_rel (Р14)', () => {
  it('at most one l_rel task of the form R5 in a set: 200 sets of twelve l_rel places at the target 900 (the real tables)', () => {
    // How often the real tables give R5 is theirs to decide; the toy test below pins that the rule is exercised.
    for (let k = 0; k < 200; k++) {
      const rng = createRng(deriveSeed(k, 'r5-test'));
      const slots = Array.from({ length: 12 }, () => slot('l_rel', 900, rng.int(0, 2 ** 31 - 1)));
      const tasks = assembleSet(slots, { blockSeed: k, lastShown: NEVER, flagged: [] });
      expect(tasks.filter(isR5).length).toBeLessThanOrEqual(1);
      expect(tasks).toEqual(expected(slots, { blockSeed: k, lastShown: NEVER, flagged: [] }));
    }
  });

  it('a toy l_rel that draws R5 half of the time: one R5 a set, every second one drawn again from deriveSeed(seed, "r5:" + k)', () => {
    useToyInference((rng) => rng.next() < 0.5);
    let withR5 = 0;
    let redrawn = 0;
    for (let k = 0; k < 200; k++) {
      const rng = createRng(deriveSeed(k, 'r5-toy'));
      const slots = Array.from({ length: 12 }, () => slot('l_rel', 860, rng.int(0, 2 ** 31 - 1)));
      const tasks = assembleSet(slots, { blockSeed: k, lastShown: NEVER, flagged: [] });
      expect(tasks.filter(isR5).length).toBeLessThanOrEqual(1);
      expect(tasks).toEqual(expected(slots, { blockSeed: k, lastShown: NEVER, flagged: [] }));
      if (tasks.some(isR5)) withR5++;
      redrawn += tasks.filter((t, i) => t.seed !== slots[i]?.seed).length;
    }
    expect(withR5).toBeGreaterThan(190);
    expect(redrawn).toBeGreaterThan(500);
  });

  it('reads the form from params: other kinds and other forms are never redrawn', () => {
    const slots = Array.from({ length: 8 }, (_, k) => slot(k % 2 === 0 ? 'l_cat' : 'l_order', 1100, 100 + k));
    expect(assembleSet(slots, O)).toEqual(slots.map((s) => generateTask(s.pattern, s.seed, s.targetD)));
  });
});

describe('assembleSet: a place its kind cannot fill (L-R15, L-R35)', () => {
  it('a bank that ran out (flagged and taken records are never given back) yields the place to another kind of the exercise', () => {
    // Two «лишнее слово» records are flagged, so the rest of the fixture bank fills the first places. The places after go
    // to the nearest kind of «Слова» that is not the kind of the task before or of the place after: v_antonym, v_pair in turn.
    const [first, second] = idsOf(FIXTURE_BANKS.oddWords);
    const left = FIXTURE_BANKS.oddWords.length - 2;
    const slots = Array.from({ length: left + 4 }, (_, k) => slot('v_odd', 1000, 50 + k));
    const tasks = assembleSet(slots, { blockSeed: 4, lastShown: NEVER, flagged: [flag('v_odd', first ?? 0), flag('v_odd', second ?? 0)] });
    expect(kindsOf(tasks)).toEqual([...Array<PatternId>(left).fill('v_odd'), 'v_antonym', 'v_pair', 'v_antonym', 'v_pair']);
    const ids = tasks.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(`v_odd:${String(first)}`);
    expect(ids).not.toContain(`v_odd:${String(second)}`);
    // The replacement keeps the target, the seed and the option seed of its place.
    expect(tasks[left]).toEqual(bankTask('v_antonym', pickBankItem('v_antonym', 1000, { lastShown: new Map(), excluded: new Set(), rng: createRng(50 + left) }), deriveSeed(4, 'opt:' + String(left))));
  });

  it('a replacement bank kind keeps both exclusions: no record twice, no flagged record', () => {
    // «Противоположные слова» cut to three records, one flagged: two are left. Every «лишнее слово» record is flagged.
    const antonyms = FIXTURE_BANKS.antonyms.slice(0, 3);
    setActiveBanks({ ...FIXTURE_BANKS, antonyms });
    const flaggedAntonym = antonyms[0]?.id ?? 0;
    const flagged = [...idsOf(FIXTURE_BANKS.oddWords).map((id) => flag('v_odd', id)), flag('v_antonym', flaggedAntonym)];
    const tasks = assembleSet(Array.from({ length: 10 }, (_, k) => slot('v_odd', 1000, 300 + k)), { blockSeed: 8, lastShown: NEVER, flagged });
    const ids = tasks.map((t) => t.id);
    expect(new Set(ids).size).toBe(10);
    expect(ids).not.toContain(`v_antonym:${String(flaggedAntonym)}`);
    expect(tasks.filter((t) => t.pattern === 'v_antonym')).toHaveLength(2);
    // v_antonym takes its turns while it has a record; then v_analogy takes them, v_pair in between.
    expect(kindsOf(tasks)).toEqual(['v_antonym', 'v_pair', 'v_antonym', 'v_pair', 'v_analogy', 'v_pair', 'v_analogy', 'v_pair', 'v_analogy', 'v_pair']);
  });

  it('the order of the other kinds: not a neighbour, then the nearest range, then PATTERN_IDS (toy ranges)', () => {
    useToyInference();
    setActiveBanks({ ...FIXTURE_BANKS, syllogisms: [] });
    // l_curated has no record. l_cat [1000; 1100] holds 1000, l_rel is 100 away; l_order and l_wordorder are the neighbours.
    const near = assembleSet([slot('l_order', 1000, 1), slot('l_curated', 1000, 2), slot('l_wordorder', 1000, 3)], O);
    expect(kindsOf(near)).toEqual(['l_order', 'l_cat', 'l_wordorder']);
    expect(near[1]).toMatchObject({ pattern: 'l_cat', seed: 2, targetD: 1000 });
    // l_cat is the nearest but stands on both sides; l_order, l_rel and l_wordorder are 100 away: PATTERN_IDS gives l_order.
    const between = assembleSet([slot('l_cat', 1000, 1), slot('l_curated', 1000, 2), slot('l_cat', 1000, 3)], O);
    expect(kindsOf(between)).toEqual(['l_cat', 'l_order', 'l_cat']);
  });

  it('a second R5 that 32 redraws do not escape yields the place to the first kind of that order (toy l_rel always R5)', () => {
    useToyInference();
    const slots = [slot('l_rel', 860, 5), slot('l_rel', 860, 77), slot('l_curated', 860, 9)];
    const tasks = assembleSet(slots, O);
    // Place 2: l_curated is the next place; l_order and l_wordorder hold 860, l_order comes first in PATTERN_IDS.
    expect(kindsOf(tasks)).toEqual(['l_rel', 'l_order', 'l_curated']);
    expect(isR5(tasks[0] as TaskItem)).toBe(true);
    expect(tasks[1]).toMatchObject({ pattern: 'l_order', seed: 77, targetD: 860 });
    // One task for place 1, one for place 2, then exactly 32 redraws.
    expect(relBuilds).toBe(1 + 1 + 32);
    expect(assembleSet(slots, O)).toEqual(tasks);
  });

  it('a stub kind is never a replacement, while the stub of the place itself is not caught', () => {
    // The stub l_cat has the nearest range; it is passed over for l_rel (R4 here).
    const stub = Object.assign(stubPattern('l_cat', 'generator'), { dMin: 1000, dMax: 1100 });
    useToyInference(() => false, { l_cat: stub });
    setActiveBanks({ ...FIXTURE_BANKS, syllogisms: [] });
    const tasks = assembleSet([slot('l_order', 1000, 1), slot('l_curated', 1000, 2), slot('l_wordorder', 1000, 3)], O);
    expect(kindsOf(tasks)).toEqual(['l_order', 'l_rel', 'l_wordorder']);
    expect(() => assembleSet([slot('l_cat', 1000, 1)], O)).toThrow('не реализовано');
  });

  it('with no unflagged record left in the exercise, a record already in the set comes again: the least repeated, the oldest place first', () => {
    const pairs = FIXTURE_BANKS.proverbPairs.slice(0, 2);
    const twos = FIXTURE_BANKS.proverbTwos.slice(0, 1);
    setActiveBanks({ ...FIXTURE_BANKS, proverbPairs: pairs, proverbTwos: twos });
    const slots = Array.from({ length: 7 }, (_, k) => slot('pr_pair', 1100, 40 + k));
    const tasks = assembleSet(slots, { blockSeed: 6, lastShown: NEVER, flagged: [] });
    const [x, y, z] = tasks.map((t) => t.id);
    expect(new Set([x, y, z]).size).toBe(3);
    expect(tasks.map((t) => t.id)).toEqual([x, y, z, x, y, z, x]);
    expect(z).toBe(`pr_two:${String(twos[0]?.id)}`);
    // A repeat is the same record with the options of its own place.
    expect(tasks[3]).toEqual(bankTask('pr_pair', tasks[0]?.seed ?? -1, deriveSeed(6, 'opt:3')));
    expect(assembleSet(slots, { blockSeed: 6, lastShown: NEVER, flagged: [] })).toEqual(tasks);
  });

  it('a record of the set comes again before a flagged record does', () => {
    // «Пары пословиц»: one record free, one flagged; «Выбери две»: one record. The third place repeats the first record.
    const pairs = FIXTURE_BANKS.proverbPairs.slice(0, 2);
    const twos = FIXTURE_BANKS.proverbTwos.slice(0, 1);
    setActiveBanks({ ...FIXTURE_BANKS, proverbPairs: pairs, proverbTwos: twos });
    const flagged = [flag('pr_pair', pairs[1]?.id ?? 0)];
    const tasks = assembleSet(Array.from({ length: 3 }, (_, k) => slot('pr_pair', 1100, 80 + k)), { blockSeed: 2, lastShown: NEVER, flagged });
    expect(tasks.map((t) => t.id)).toEqual([`pr_pair:${String(pairs[0]?.id)}`, `pr_two:${String(twos[0]?.id)}`, `pr_pair:${String(pairs[0]?.id)}`]);
  });

  it('an exercise whose every record is flagged still gives a full set: the first flagged record in bank order, then repeats', () => {
    const pairs = FIXTURE_BANKS.proverbPairs.slice(0, 2);
    const twos = FIXTURE_BANKS.proverbTwos.slice(0, 1);
    setActiveBanks({ ...FIXTURE_BANKS, proverbPairs: pairs, proverbTwos: twos });
    const flagged = [...idsOf(pairs).map((id) => flag('pr_pair', id)), ...idsOf(twos).map((id) => flag('pr_two', id))];
    const slots = Array.from({ length: 4 }, (_, k) => slot('pr_two', 1100, 60 + k));
    const tasks = assembleSet(slots, { blockSeed: 7, lastShown: NEVER, flagged });
    expect(tasks).toHaveLength(4);
    // The kind of the place first: its bank's first flagged record.
    expect(tasks.map((t) => t.id)).toEqual(Array<string>(4).fill(`pr_two:${String(twos[0]?.id)}`));
    expect(assembleSet(slots, { blockSeed: 7, lastShown: NEVER, flagged })).toEqual(tasks);
  });

  it('RangeError only for an exercise with no record and no generator at all', () => {
    setActiveBanks({ ...FIXTURE_BANKS, proverbPairs: [], proverbTwos: [] });
    expect(() => assembleSet([slot('pr_pair', 1100, 1)], O)).toThrow(RangeError);
    setActiveBanks({ ...FIXTURE_BANKS, knowledge: [] });
    expect(() => assembleSet([slot('k_fact', 1000, 1)], O)).toThrow(RangeError);
  });
});

const WORDS = ['v_antonym', 'v_pair', 'v_odd', 'v_analogy'] as const;
type WordKind = (typeof WORDS)[number];
const WORD_BANK = { v_antonym: 'antonyms', v_pair: 'wordPairs', v_odd: 'oddWords', v_analogy: 'analogies' } as const satisfies Record<WordKind, keyof BankSet>;
const fixtureRecords = (p: WordKind): readonly BankBase[] => FIXTURE_BANKS[WORD_BANK[p]];

/** Per kind of «Слова»: which fixture records the bank keeps, and which of them are flagged. */
const wordBanksArb = fc.tuple(
  ...WORDS.map((p) => fc.subarray(idsOf(fixtureRecords(p))).chain((kept) => fc.record({ kept: fc.constant(kept), flagged: fc.subarray(kept) }))),
);

describe('assembleSet: property', () => {
  it('a flagged record never comes, and no record comes twice, while an unflagged record of the exercise is left; a repeat comes before a new flagged record', () => {
    fc.assert(
      fc.property(
        wordBanksArb,
        fc.array(fc.record({ pattern: fc.constantFrom(...WORDS), targetD: fc.integer({ min: 900, max: 1300 }), seed: fc.nat() }), { minLength: 1, maxLength: 16 }),
        (banks, places) => {
          const kept = (p: WordKind): ReadonlySet<number> => new Set(banks[WORDS.indexOf(p)]?.kept);
          const keep = <T extends BankBase>(records: readonly T[], p: WordKind): T[] => records.filter((r) => kept(p).has(r.id));
          setActiveBanks({
            ...FIXTURE_BANKS,
            antonyms: keep(FIXTURE_BANKS.antonyms, 'v_antonym'),
            wordPairs: keep(FIXTURE_BANKS.wordPairs, 'v_pair'),
            oddWords: keep(FIXTURE_BANKS.oddWords, 'v_odd'),
            analogies: keep(FIXTURE_BANKS.analogies, 'v_analogy'),
          });
          const flagged = WORDS.flatMap((p, k) => (banks[k]?.flagged ?? []).map((id) => flag(p, id)));
          const flaggedKeys = new Set(flagged.map((f) => `${f.pattern}:${String(f.seed)}`));
          const unflagged = WORDS.flatMap((p) => [...kept(p)].map((id) => `${p}:${String(id)}`)).filter((key) => !flaggedKeys.has(key));
          const slots = places.map((s) => slot(s.pattern, s.targetD, s.seed));
          const o = { blockSeed: 3, lastShown: NEVER, flagged };
          if (WORDS.every((p) => kept(p).size === 0)) {
            expect(() => assembleSet(slots, o)).toThrow(RangeError);
            return;
          }
          const tasks = assembleSet(slots, o);
          expect(tasks).toHaveLength(slots.length);
          for (const [i, t] of tasks.entries()) {
            const before = new Set(tasks.slice(0, i).map((x) => x.id));
            const free = unflagged.filter((key) => !before.has(key));
            if (flaggedKeys.has(t.id) || before.has(t.id)) expect(free).toEqual([]);
            // A flagged record new to the set comes only while the set has no record to repeat.
            if (flaggedKeys.has(t.id) && !before.has(t.id)) expect(before.size).toBe(0);
            const own = slots[i]?.pattern as WordKind;
            if (free.some((key) => key.startsWith(own + ':'))) expect(t.pattern).toBe(own);
          }
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('assembleSet: wrong places', () => {
  it('RangeError for a number-series family', () => {
    expect(() => assembleSet([slot('m_mul', 1000, 1), slot('arith', 1000, 2)], O)).toThrow(RangeError);
  });

  it('an empty list gives an empty set', () => {
    expect(assembleSet([], O)).toEqual([]);
  });
});
