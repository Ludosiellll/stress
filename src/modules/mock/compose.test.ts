import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { MOCK_E2E_SLOTS, MOCK_SLOTS, type MockSlot } from '../../engine/mockPlan';
import { createRng, deriveSeed, hashString } from '../../engine/rng';
import { PATTERN_IDS, patternOwner, type FamilyId, type FlaggedItem, type PatternId } from '../../engine/types';
import { generateItem } from '../numseries/generate';
import { seriesTask } from '../numseries/tasks';
import { definitionOf, patternsOf } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import type { BankBase } from '../verbal/bankTypes';
import { bankDifficulty, bankTask } from '../verbal/build';
import { pickBankItem } from '../verbal/pick';
import { BANK_OF, activeBanks, bankPatternOf, setActiveBanks } from '../verbal/source';
import { buildMock } from './compose';

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});

afterEach(() => {
  setActiveBanks(null);
  vi.restoreAllMocks();
});

type LastShown = (pattern: PatternId) => ReadonlyMap<number, string>;
const NEVER: LastShown = () => new Map();
const O = { lastShown: NEVER, flagged: [] as readonly FlaggedItem[] };

/** The seed of the k-th test (§5.2): hashString('mock:' + k). */
const mockSeedOf = (k: number): number => hashString('mock:' + String(k));
const slotSeedOf = (mockSeed: number, n: number): number => deriveSeed(mockSeed, 'slot:' + String(n));
const ALL = MOCK_SLOTS.map((s) => s.slot);

const slotOf = (n: number): MockSlot => {
  const s = MOCK_SLOTS.find((x) => x.slot === n);
  if (s === undefined) throw new Error(`no place ${String(n)}`);
  return s;
};

const flag = (pattern: PatternId, seed: number): FlaggedItem => ({ pattern, seed, targetD: 1000, given: null, at: '2026-11-20T10:00:00.000Z', appVersion: '0.4.0' });
const recordsOf = (pattern: PatternId): readonly BankBase[] => activeBanks()[BANK_OF[bankPatternOf(pattern)]];
const flagAll = (pattern: PatternId, keep: (r: BankBase) => boolean = () => false): FlaggedItem[] =>
  recordsOf(pattern)
    .filter((r) => !keep(r))
    .map((r) => flag(pattern, r.id));
const isBank = (p: PatternId): boolean => definitionOf(p)?.source === 'bank';
const isFamily = (p: PatternId): p is FamilyId => definitionOf(p) === undefined;
const optionsOf = (t: TaskItem): number => (t.answer.kind === 'choice' ? t.answer.options : -1);
const WORDS: readonly PatternId[] = PATTERN_IDS.words;

// ---------------------------------------------------------------------------------------------------------------
// The rules of the brief written again (Р16): the kind of a place, and the test of a seed while no fallback is needed.

/** The kind of a place: createRng(deriveSeed(slotSeed, 'pattern')); a family uniformly, else the main kind with p = 0.6. */
function kindRule(s: MockSlot, slotSeed: number): PatternId {
  const rng = createRng(deriveSeed(slotSeed, 'pattern'));
  const [main, ...rest] = s.patterns as readonly [PatternId, ...PatternId[]];
  if (s.pick === 'uniform') return rng.pick(s.patterns);
  if (rest.length === 0) return main;
  return rng.next() < 0.6 ? main : rng.pick(rest);
}

/**
 * The test without fallbacks: a generated kind generateTask(kind, slotSeed, targetD), a family seriesTask(generateItem(
 * family, targetD, slotSeed), targetD), a bank kind pickBankItem at the place's targetD with rng createRng(deriveSeed(
 * slotSeed, 'pick')), the flagged records, the records of earlier places and (k_fact) the records with another number
 * of options excluded, options by bankTask(kind, id, slotSeed). It throws where a fallback would be needed.
 */
function expected(mockSeed: number, o: { lastShown: LastShown; flagged: readonly FlaggedItem[]; slots?: readonly number[] }): TaskItem[] {
  const taken = new Set<string>();
  return (o.slots ?? ALL).map((n) => {
    const s = slotOf(n);
    const seed = slotSeedOf(mockSeed, n);
    const kind = kindRule(s, seed);
    if (isFamily(kind)) return seriesTask(generateItem(kind, s.targetD, seed), s.targetD);
    if (!isBank(kind)) return generateTask(kind, seed, s.targetD);
    const blocked = (r: BankBase): boolean =>
      taken.has(`${kind}:${String(r.id)}`) ||
      o.flagged.some((f) => f.pattern === kind && f.seed === r.id) ||
      (s.options !== null && (r as BankBase & { options: readonly string[] }).options.length !== s.options);
    const excluded = new Set(recordsOf(kind).filter(blocked).map((r) => r.id));
    const id = pickBankItem(kind, s.targetD, { lastShown: o.lastShown(kind), excluded, rng: createRng(deriveSeed(seed, 'pick')) });
    const task = bankTask(kind, id, seed);
    taken.add(task.id);
    return task;
  });
}

/** The order the fallback tries the other kinds of the exercise in: the nearest D range to the target, then PATTERN_IDS. */
function othersOf(s: MockSlot): PatternId[] {
  const main = s.patterns[0] as PatternId;
  const gap = (p: PatternId): number => {
    const d = definitionOf(p);
    if (d === undefined) throw new Error(p);
    return Math.max(d.dMin - s.targetD, s.targetD - d.dMax, 0);
  };
  return patternsOf(patternOwner(main))
    .map((d) => d.id)
    .filter((p) => !s.patterns.includes(p))
    .sort((a, b) => gap(a) - gap(b));
}

// ---------------------------------------------------------------------------------------------------------------

describe('buildMock: the fifty tasks', () => {
  it('gives the same tasks for the same seed and options, and other tasks for another seed', () => {
    const a = buildMock(mockSeedOf(1), O);
    expect(buildMock(mockSeedOf(1), { lastShown: NEVER, flagged: [] })).toEqual(a);
    expect(buildMock(mockSeedOf(2), O)).not.toEqual(a);
  });

  it('never reads Math.random', () => {
    const before = buildMock(mockSeedOf(3), O);
    vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random');
    });
    expect(buildMock(mockSeedOf(3), O)).toEqual(before);
  });

  it('builds fifty tasks, the kind of the i-th from the list of the i-th place, as the rules of the brief say', () => {
    for (let k = 1; k <= 40; k++) {
      const tasks = buildMock(mockSeedOf(k), O);
      expect(tasks).toHaveLength(50);
      tasks.forEach((t, i) => {
        expect((MOCK_SLOTS[i] as MockSlot).patterns).toContain(t.pattern);
      });
      expect(tasks).toEqual(expected(mockSeedOf(k), O));
    }
  });

  it('follows the rules under shown and flagged records too, as long as no fallback is needed', () => {
    for (let k = 1; k <= 30; k++) {
      // One record of every bank flagged and a third of the records shown: the small banks still fill every place.
      const flagged = Object.keys(BANK_OF).map((p) => flag(p as PatternId, 1 + (k % 8)));
      const lastShown: LastShown = (p) => new Map(recordsOf(p).filter((r) => r.id % 3 === k % 3).map((r) => [r.id, `2026-11-${String(10 + (r.id % 9))}T08:00:00.000Z`]));
      expect(buildMock(mockSeedOf(k), { lastShown, flagged })).toEqual(expected(mockSeedOf(k), { lastShown, flagged }));
    }
  });

  it('builds a generated task as generateTask(kind, place seed, target D) and a series as seriesTask(generateItem(…))', () => {
    for (let k = 1; k <= 10; k++) {
      const seed = mockSeedOf(k);
      buildMock(seed, O).forEach((t, i) => {
        const s = MOCK_SLOTS[i] as MockSlot;
        const slotSeed = slotSeedOf(seed, s.slot);
        const p = t.pattern;
        if (isFamily(p)) expect(t).toEqual(seriesTask(generateItem(p, s.targetD, slotSeed), s.targetD));
        else if (!isBank(p)) expect(t).toEqual(generateTask(p, slotSeed, s.targetD));
      });
    }
  });

  it('returns plain TaskItems: no limit of their own, no review mark (the test has one common limit, mockLimitMs)', () => {
    const keys = ['answer', 'baseLimitMs', 'column', 'difficulty', 'exercise', 'id', 'params', 'pattern', 'prompt', 'seed', 'solution', 'targetD'];
    for (const t of buildMock(mockSeedOf(4), O)) {
      expect(Object.keys(t).sort()).toEqual(keys);
      expect(t).not.toHaveProperty('timeLimitMs');
      expect(t).not.toHaveProperty('review');
    }
  });
});

describe('buildMock: the kind of a place', () => {
  /** The places with more than one kind: the substitutes and the families. */
  const MIXED = MOCK_SLOTS.filter((s) => s.patterns.length > 1);
  const SEEDS = 1000;
  const counts = new Map<number, Map<PatternId, number>>();

  // These places hold generated kinds and families only: the banks play no part.
  beforeAll(() => {
    for (let k = 1; k <= SEEDS; k++) {
      buildMock(mockSeedOf(k), { ...O, slots: MIXED.map((s) => s.slot) }).forEach((t, i) => {
        const n = (MIXED[i] as MockSlot).slot;
        const byKind = counts.get(n) ?? new Map<PatternId, number>();
        byKind.set(t.pattern, (byKind.get(t.pattern) ?? 0) + 1);
        counts.set(n, byKind);
      });
    }
  });

  const share = (n: number, p: PatternId): number => (counts.get(n)?.get(p) ?? 0) / SEEDS;

  it('takes the main kind in 55–65 % of 1000 tests and the substitutes equally', () => {
    for (const s of MIXED.filter((x) => x.pick === 'main')) {
      const [main, ...rest] = s.patterns as readonly [PatternId, ...PatternId[]];
      expect(share(s.slot, main), `place ${String(s.slot)}`).toBeGreaterThanOrEqual(0.55);
      expect(share(s.slot, main), `place ${String(s.slot)}`).toBeLessThanOrEqual(0.65);
      for (const p of rest) expect(Math.abs(share(s.slot, p) - (1 - share(s.slot, main)) / rest.length), `place ${String(s.slot)}, ${p}`).toBeLessThanOrEqual(0.05);
    }
  });

  it('draws the families of a series place equally', () => {
    const uniform = MIXED.filter((x) => x.pick === 'uniform');
    expect(uniform.map((s) => s.slot)).toEqual([22, 29, 49]);
    for (const s of uniform) for (const p of s.patterns) expect(Math.abs(share(s.slot, p) - 1 / 3), `place ${String(s.slot)}, ${p}`).toBeLessThanOrEqual(0.05);
  });
});

describe('buildMock: the bank records', () => {
  it('never repeats a record in one test; four options at places 1 and 23, two at place 4', () => {
    for (let k = 1; k <= 200; k++) {
      const tasks = buildMock(mockSeedOf(k), O);
      const bank = tasks.filter((t) => isBank(t.pattern)).map((t) => t.id);
      expect(new Set(bank).size).toBe(bank.length);
      expect([1, 4, 23].map((n) => optionsOf(tasks[n - 1] as TaskItem))).toEqual([4, 2, 4]);
      for (const n of [1, 4, 23]) {
        const t = tasks[n - 1] as TaskItem;
        expect(t.prompt.kind === 'choice' ? t.prompt.options.length : -1).toBe(optionsOf(t));
      }
    }
  });

  it('never takes a flagged record (the same pattern and seed); a flag of another pattern excludes nothing', () => {
    for (let k = 1; k <= 20; k++) {
      const first = buildMock(mockSeedOf(k), O);
      const banked = first.filter((t) => isBank(t.pattern));
      const flagged = banked.filter((_, j) => j % 2 === 0).map((t) => flag(t.pattern, t.seed));
      const again = buildMock(mockSeedOf(k), { lastShown: NEVER, flagged });
      for (const t of again) expect(flagged.some((f) => f.pattern === t.pattern && f.seed === t.seed)).toBe(false);
      expect(again.map((t) => t.pattern)).toEqual(first.map((t) => t.pattern));
      // The same numbers flagged under a generated kind: nothing changes.
      expect(buildMock(mockSeedOf(k), { lastShown: NEVER, flagged: banked.map((t) => flag('t_price', t.seed)) })).toEqual(first);
    }
  });

  it('takes the records never shown before the shown ones', () => {
    // Place 2 asks v_antonym at 900: the records of label 1 are 1, 2 and 3; 1 and 3 were shown.
    const seen: LastShown = (p) => (p === 'v_antonym' ? new Map([[1, '2026-11-20T10:00:00.000Z'], [3, '2026-11-01T10:00:00.000Z']]) : new Map());
    expect(buildMock(mockSeedOf(6), { lastShown: seen, flagged: [] })[1]).toMatchObject({ pattern: 'v_antonym', seed: 2 });
    // Every record shown: the one shown longest ago comes first.
    const all: LastShown = (p) => (p === 'v_antonym' ? new Map([[1, '2026-11-20T10:00:00.000Z'], [2, '2026-11-21T10:00:00.000Z'], [3, '2026-11-01T10:00:00.000Z']]) : new Map());
    expect(buildMock(mockSeedOf(6), { lastShown: all, flagged: [] })[1]).toMatchObject({ pattern: 'v_antonym', seed: 3 });
  });

  it('never takes a shown record while a record never shown, as close to the target, is free', () => {
    for (let k = 1; k <= 30; k++) {
      const shown = (id: number): boolean => id % 2 === k % 2;
      const lastShown: LastShown = (p) => new Map(recordsOf(p).filter((r) => shown(r.id)).map((r) => [r.id, `2026-11-${String(10 + r.id)}T08:00:00.000Z`]));
      const taken = new Set<string>();
      buildMock(mockSeedOf(k), { lastShown, flagged: [] }).forEach((t, i) => {
        if (!isBank(t.pattern)) return;
        const s = MOCK_SLOTS[i] as MockSlot;
        const p = bankPatternOf(t.pattern);
        const gap = (r: BankBase): number => Math.abs(bankDifficulty(p, r.d) - s.targetD);
        const mine = recordsOf(p).find((r) => r.id === t.seed) as BankBase;
        const fits = (r: BankBase): boolean => s.options === null || (r as BankBase & { options: readonly string[] }).options.length === s.options;
        if (shown(mine.id)) {
          const better = recordsOf(p).filter((r) => fits(r) && !shown(r.id) && !taken.has(`${p}:${String(r.id)}`) && gap(r) <= gap(mine));
          expect(better, `place ${String(s.slot)}`).toEqual([]);
        }
        taken.add(t.id);
      });
    }
  });
});

describe('buildMock: the e2e scale and the list of places', () => {
  it('builds the twelve e2e places in the order of the list, in every answer format', () => {
    for (let k = 1; k <= 10; k++) {
      const tasks = buildMock(mockSeedOf(k), { ...O, slots: MOCK_E2E_SLOTS });
      expect(tasks).toHaveLength(12);
      tasks.forEach((t, i) => {
        expect(slotOf(MOCK_E2E_SLOTS[i] as number).patterns).toContain(t.pattern);
      });
      expect(new Set(tasks.map((t) => t.prompt.kind))).toEqual(new Set(['text', 'series', 'choice', 'pick2', 'pairs']));
      const at = (n: number): TaskItem => tasks[MOCK_E2E_SLOTS.indexOf(n)] as TaskItem;
      // Four options, five options, «да / нет», three options.
      expect([1, 2, 4, 11].map((n) => optionsOf(at(n)))).toEqual([4, 5, 2, 3]);
      // A number, pairs, two phrases of five, a series, a fraction.
      expect([10, 15].map((n) => [at(n).prompt.kind, at(n).answer.kind])).toEqual([
        ['text', 'number'],
        ['text', 'number'],
      ]);
      expect(at(13).prompt.kind).toBe('pairs');
      expect(at(21).prompt.kind).toBe('pick2');
      expect(at(22).prompt).toMatchObject({ kind: 'series', mode: 'next' });
      expect(at(45).prompt).toMatchObject({ kind: 'series', mode: 'replace' });
      expect(at(45).answer).toMatchObject({ kind: 'number', forms: ['fraction'] });
      expect(tasks).toEqual(expected(mockSeedOf(k), { ...O, slots: MOCK_E2E_SLOTS }));
    }
  });

  it('builds any list of places in its order', () => {
    const seed = mockSeedOf(7);
    expect(buildMock(seed, { ...O, slots: [45, 1] }).map((t) => t.pattern)).toEqual(['s_replace', 'k_fact']);
    expect(buildMock(seed, { ...O, slots: [] })).toEqual([]);
  });

  it('is a RangeError for a place that is not 1…50 and for a place named twice', () => {
    for (const slots of [[0], [51], [2.5], [3, 3]]) expect(() => buildMock(1, { ...O, slots })).toThrow(RangeError);
  });
});

describe('buildMock: a place its kinds cannot fill (L-R15, L-R35)', () => {
  const seed = mockSeedOf(8);
  const slotSeed = (n: number): number => slotSeedOf(seed, n);
  const kFact = (tasks: readonly TaskItem[]): TaskItem[] => [1, 4, 23].map((n) => tasks[n - 1] as TaskItem);

  it('(1) takes another kind of the exercise — nearest D range, then PATTERN_IDS order — under the same rules', () => {
    // No antonym left: the antonym places take the other kinds of «Слова» in the order of othersOf.
    const flagged = flagAll('v_antonym');
    const tasks = buildMock(seed, { lastShown: NEVER, flagged });
    for (const n of [2, 6, 9, 14]) {
      const t = tasks[n - 1] as TaskItem;
      expect(t.pattern, `place ${String(n)}`).toBe(othersOf(slotOf(n))[0]);
      expect(t.params.shuffleSeed).toBe(slotSeed(n));
    }
    const words = tasks.filter((t) => WORDS.includes(t.pattern));
    expect(words).toHaveLength(13);
    expect(new Set(words.map((t) => t.id)).size).toBe(13);
    expect(words.some((t) => t.pattern === 'v_antonym')).toBe(false);
    // Place 2 is the first of «Слова»: its record is the first choice of its replacement kind.
    const two = othersOf(slotOf(2))[0] as PatternId;
    const id = pickBankItem(two, 900, { lastShown: new Map(), excluded: new Set(), rng: createRng(deriveSeed(slotSeed(2), 'pick')) });
    expect(tasks[1]).toEqual(bankTask(two, id, slotSeed(2)));
  });

  it('(1) a generated kind of the exercise fills a bank place: generateTask with the place seed and target', () => {
    const tasks = buildMock(seed, { lastShown: NEVER, flagged: flagAll('l_wordorder') });
    for (const n of [16, 20]) {
      const s = slotOf(n);
      // With the D ranges of the syllogism generators a generated kind comes first at both places (l_order, l_cat).
      const first = othersOf(s)[0] as PatternId;
      expect(isBank(first)).toBe(false);
      expect(tasks[n - 1]).toEqual(generateTask(first, slotSeed(n), s.targetD));
    }
  });

  it('(2) lets the number of options go: no «да / нет» left — place 4 takes a four-option question not yet in the test', () => {
    const flagged = flagAll('k_fact', (r) => (r as BankBase & { options: readonly string[] }).options.length === 4);
    const tasks = buildMock(seed, { lastShown: NEVER, flagged });
    const [one, four, twentyThree] = kFact(tasks) as [TaskItem, TaskItem, TaskItem];
    expect([one, four, twentyThree].map(optionsOf)).toEqual([4, 4, 4]);
    expect(new Set([one.id, four.id, twentyThree.id]).size).toBe(3);
    const excluded = new Set([...flagged.map((f) => f.seed), one.seed]);
    const id = pickBankItem('k_fact', 850, { lastShown: new Map(), excluded, rng: createRng(deriveSeed(slotSeed(4), 'pick')) });
    expect(four).toEqual(bankTask('k_fact', id, slotSeed(4)));
  });

  it('(3) repeats a record of the test: the one repeated least, then the one of the oldest place', () => {
    // Of «Слова» only the antonyms 1 and 2 are left: the thirteen places of the group take them in turn.
    const flagged = WORDS.flatMap((p) => flagAll(p, (r) => p === 'v_antonym' && r.id <= 2));
    const tasks = buildMock(seed, { lastShown: NEVER, flagged });
    const words = tasks.filter((_, i) => (MOCK_SLOTS[i] as MockSlot).group === 'words');
    const [a, b] = [words[0] as TaskItem, words[1] as TaskItem];
    expect(new Set([a.id, b.id])).toEqual(new Set(['v_antonym:1', 'v_antonym:2']));
    expect(words.map((t) => t.id)).toEqual(words.map((_, j) => (j % 2 === 0 ? a.id : b.id)));
    // Each place keeps its own order of options.
    words.forEach((t, j) => {
      const n = (MOCK_SLOTS.filter((s) => s.group === 'words')[j] as MockSlot).slot;
      expect(t.params.shuffleSeed).toBe(slotSeed(n));
    });
  });

  it('(3) repeats the one free «общий вопрос» at all three places, whatever its number of options', () => {
    const flagged = flagAll('k_fact', (r) => r.id === 2);
    expect(kFact(buildMock(seed, { lastShown: NEVER, flagged })).map((t) => t.id)).toEqual(['k_fact:2', 'k_fact:2', 'k_fact:2']);
  });

  it('(4) takes a flagged record, in bank order, only when the kinds of the place have no other', () => {
    const flagged = flagAll('k_fact');
    const tasks = buildMock(seed, { lastShown: NEVER, flagged });
    // Place 1 takes the first record of the bank; places 4 and 23 then repeat it (step 3 comes before step 4).
    expect(kFact(tasks).map((t) => t.id)).toEqual(['k_fact:1', 'k_fact:1', 'k_fact:1']);
    // Every bank of «Слова» flagged: the first flagged record of the kind of place 2.
    const words = buildMock(seed, { lastShown: NEVER, flagged: WORDS.flatMap((p) => flagAll(p)) });
    expect(words[1]?.id).toBe(`v_antonym:${String((recordsOf('v_antonym')[0] as BankBase).id)}`);
  });

  it('(5) is a RangeError only when the kinds of a place have no record and no generator at all', () => {
    setActiveBanks({ ...FIXTURE_BANKS, knowledge: [] });
    expect(() => buildMock(seed, O)).toThrow(/place 1/);
    expect(() => buildMock(seed, O)).toThrow(RangeError);
  });
});
