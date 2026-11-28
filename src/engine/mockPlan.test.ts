import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MOCK_E2E_SLOTS,
  MOCK_GOAL,
  MOCK_GROUPS,
  MOCK_LIMIT_MS,
  MOCK_SLOTS,
  mockLevel,
  mockLevelOf,
  mockLimitMs,
  mockSlotNumbers,
  type MockGroup,
  type MockSlot,
} from './mockPlan';
import { patternOwner, type LogicExerciseId, type PatternId } from './types';

const RUNS = { numRuns: 1000 };

// ---------------------------------------------------------------------------------------------------------------
// The table of §5.1, written again: place, group, main kind and substitutes (or the families of a series), target D.

const TABLE: readonly (readonly [number, MockGroup, readonly PatternId[], number])[] = [
  [1, 'knowledge', ['k_fact'], 850],
  [2, 'words', ['v_antonym'], 900],
  [3, 'words', ['v_odd'], 950],
  [4, 'knowledge', ['k_fact'], 850],
  [5, 'words', ['v_odd'], 1100],
  [6, 'words', ['v_antonym'], 1050],
  [7, 'words', ['v_analogy'], 1000],
  [8, 'details', ['d_names'], 1000],
  [9, 'words', ['v_antonym'], 1050],
  [10, 'problems', ['t_profitcount', 't_price', 't_average'], 1000],
  [11, 'words', ['v_pair'], 900],
  [12, 'problems', ['t_price', 'p_direct'], 1050],
  [13, 'details', ['d_numbers'], 1050],
  [14, 'words', ['v_antonym'], 1200],
  [15, 'problems', ['p_smallest'], 950],
  [16, 'inference', ['l_wordorder'], 950],
  [17, 'details', ['d_numbers'], 1150],
  [18, 'problems', ['t_parts', 't_motion'], 1050],
  [19, 'words', ['v_pair'], 1050],
  [20, 'inference', ['l_wordorder'], 1100],
  [21, 'proverbs', ['pr_two'], 1100],
  [22, 'series', ['arith', 'addsub', 'alt'], 1000],
  [23, 'knowledge', ['k_fact'], 1000],
  [24, 'inference', ['l_cat'], 1100],
  [25, 'problems', ['p_rate', 't_motion', 't_towards'], 1150],
  [26, 'inference', ['l_order'], 950],
  [27, 'problems', ['t_price', 'p_direct', 't_units'], 1180],
  [28, 'words', ['v_pair'], 1050],
  [29, 'series', ['geom', 'second', 'fib'], 1200],
  [30, 'inference', ['l_rel'], 1150],
  [31, 'problems', ['p_discount', 'p_of', 'p_what'], 1250],
  [32, 'details', ['d_names'], 1200],
  [33, 'problems', ['t_peritem', 't_chase'], 1250],
  [34, 'proverbs', ['pr_pair'], 1000],
  [35, 'words', ['v_pair'], 1200],
  [36, 'proverbs', ['pr_pair'], 1150],
  [37, 'problems', ['t_margin', 't_work'], 1450],
  [38, 'words', ['v_pair'], 1200],
  [39, 'problems', ['t_price', 't_mixture'], 1280],
  [40, 'series', ['s_replace'], 1150],
  [41, 'words', ['v_pair'], 1200],
  [42, 'problems', ['t_units', 't_age'], 1100],
  [43, 'proverbs', ['pr_pair'], 1150],
  [44, 'problems', ['p_whole', 'p_reverse'], 1300],
  [45, 'series', ['s_replace'], 1300],
  [46, 'problems', ['t_split', 'p_inverse'], 1450],
  [47, 'proverbs', ['pr_two'], 1250],
  [48, 'proverbs', ['pr_pair'], 1300],
  [49, 'series', ['linrec', 'opcycle', 'powers'], 1400],
  [50, 'problems', ['t_twocond', 't_average'], 1500],
];

/** The places «вместо фигур» (§5.1): two of «внимание к деталям», two series. */
const SUBSTITUTE = [17, 29, 32, 49];
/** The series places whose kind is a family drawn uniformly (§5.2). */
const UNIFORM = [22, 29, 49];

const slotOf = (n: number): MockSlot => {
  const s = MOCK_SLOTS.find((x) => x.slot === n);
  if (s === undefined) throw new Error(`no place ${String(n)}`);
  return s;
};

describe('MOCK_SLOTS: the table of §5.1', () => {
  it('has fifty places numbered 1 to 50 in order', () => {
    expect(MOCK_SLOTS.map((s) => s.slot)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it('gives every place its group, main kind, substitutes and target D', () => {
    expect(MOCK_SLOTS.map((s) => [s.slot, s.group, s.patterns, s.targetD])).toEqual(TABLE);
  });

  it('counts 14, 13, 6, 5, 5, 4 and 3 places by group in the order of MOCK_GROUPS («Итого»)', () => {
    expect(MOCK_GROUPS).toEqual(['problems', 'words', 'proverbs', 'inference', 'series', 'details', 'knowledge']);
    expect(MOCK_GROUPS.map((g) => MOCK_SLOTS.filter((s) => s.group === g).length)).toEqual([14, 13, 6, 5, 5, 4, 3]);
  });

  it('marks the places 17, 29, 32 and 49 «вместо фигур»: two of «внимание к деталям», two series', () => {
    expect(MOCK_SLOTS.filter((s) => s.substitute).map((s) => s.slot)).toEqual(SUBSTITUTE);
    expect(SUBSTITUTE.map((n) => slotOf(n).group)).toEqual(['details', 'series', 'details', 'series']);
  });

  it('asks four options at places 1 and 23, two («да / нет») at place 4, and no number of options elsewhere', () => {
    expect(MOCK_SLOTS.filter((s) => s.options !== null).map((s) => [s.slot, s.options])).toEqual([
      [1, 4],
      [4, 2],
      [23, 4],
    ]);
  });

  it('draws the family of the series places 22, 29 and 49 uniformly; every other place has a main kind', () => {
    expect(MOCK_SLOTS.filter((s) => s.pick === 'uniform').map((s) => [s.slot, s.patterns])).toEqual([
      [22, ['arith', 'addsub', 'alt']],
      [29, ['geom', 'second', 'fib']],
      [49, ['linrec', 'opcycle', 'powers']],
    ]);
    expect(UNIFORM.every((n) => slotOf(n).pick === 'uniform')).toBe(true);
  });

  it('takes the kinds of a group from its exercises; no kind twice in a place', () => {
    const EXERCISES: Readonly<Record<MockGroup, readonly (LogicExerciseId | 'mock')[]>> = {
      problems: ['percent', 'problems'],
      words: ['words'],
      proverbs: ['proverbs'],
      inference: ['inference'],
      series: ['numseries'],
      details: ['details'],
      knowledge: ['mock'],
    };
    for (const s of MOCK_SLOTS) {
      expect(s.patterns.every((p) => EXERCISES[s.group].includes(patternOwner(p))), `place ${String(s.slot)}`).toBe(true);
      expect(new Set(s.patterns).size).toBe(s.patterns.length);
    }
  });
});

describe('the e2e scale', () => {
  it('names the twelve places of every answer format', () => {
    expect(MOCK_E2E_SLOTS).toEqual([1, 2, 4, 10, 11, 13, 15, 16, 21, 22, 24, 45]);
  });

  it('mockSlotNumbers: the fifty places at scale 1, the twelve e2e places below it', () => {
    expect(mockSlotNumbers(1)).toEqual(MOCK_SLOTS.map((s) => s.slot));
    expect(mockSlotNumbers(1)).toHaveLength(50);
    expect(mockSlotNumbers(0.02)).toEqual(MOCK_E2E_SLOTS);
    expect(mockSlotNumbers(0.02)).toHaveLength(12);
  });

  it('mockLimitMs: 15 minutes at scale 1, max(60 000, round(900 000 · scale)) below it', () => {
    expect(MOCK_LIMIT_MS).toBe(900_000);
    expect(mockLimitMs(1)).toBe(900000);
    expect(mockLimitMs(0.02)).toBe(60000);
    expect(mockLimitMs(0.5)).toBe(450000);
  });

  it('every scale below 1 gives the e2e places and the scaled limit, every scale from 1 the full test', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), (scale) => {
        expect(mockSlotNumbers(scale)).toEqual(MOCK_E2E_SLOTS);
        expect(mockLimitMs(scale)).toBe(Math.max(60_000, Math.round(900_000 * scale)));
      }),
      RUNS,
    );
    fc.assert(
      fc.property(fc.double({ min: 1, max: 100, noNaN: true }), (scale) => {
        expect(mockSlotNumbers(scale)).toHaveLength(50);
        expect(mockLimitMs(scale)).toBe(900_000);
      }),
      RUNS,
    );
  });
});

describe('the level of the score (§5.4)', () => {
  it('reads 13 and less low, 14–18, 19–24, 25–29, 30 and more high', () => {
    expect([13, 14, 18, 19, 24, 25, 29, 30].map(mockLevel)).toEqual([1, 2, 2, 3, 3, 4, 4, 5]);
    expect([0, 50].map(mockLevel)).toEqual([1, 5]);
  });

  it('places the goal 25 at the lowest score of «выше среднего»', () => {
    expect(MOCK_GOAL).toBe(25);
    expect(mockLevel(MOCK_GOAL)).toBe(4);
    expect(mockLevel(MOCK_GOAL - 1)).toBe(3);
  });

  it('never goes down as the score grows', () => {
    const levels = Array.from({ length: 51 }, (_, s) => mockLevel(s));
    expect(levels.every((l, s) => s === 0 || l >= (levels[s - 1] as number))).toBe(true);
  });

  it('is a RangeError for a score that is not a whole number from 0 to 50', () => {
    for (const bad of [-1, 51, 1.5, Number.NaN, Infinity]) expect(() => mockLevel(bad)).toThrow(RangeError);
  });

  it('mockLevelOf: the level of round(score · 50 / total)', () => {
    expect(mockLevelOf(6, 12)).toBe(4);
    expect(mockLevelOf(27, 50)).toBe(mockLevel(27));
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }).chain((total) => fc.tuple(fc.integer({ min: 0, max: total }), fc.constant(total))),
        ([score, total]) => {
          expect(mockLevelOf(score, total)).toBe(mockLevel(Math.round((score * 50) / total)));
        },
      ),
      RUNS,
    );
  });

  it('mockLevelOf: a RangeError for a total that is not a positive whole number, or a score outside 0…total', () => {
    for (const [score, total] of [
      [0, 0],
      [1, 1.5],
      [3, -2],
      [13, 12],
      [-1, 12],
      [2.5, 12],
    ] as const) {
      expect(() => mockLevelOf(score, total)).toThrow(RangeError);
    }
  });
});
