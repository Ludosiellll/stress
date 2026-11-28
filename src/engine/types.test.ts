import { describe, expect, it } from 'vitest';
import {
  ALL_PATTERN_IDS,
  BAND_MODULES,
  BLOCK_MODULE_IDS,
  isBandModule,
  isLogicExerciseId,
  isModuleId,
  isModuleRow,
  isReactionCardModule,
  isReactionModule,
  isPatternId,
  LESSON_IDS,
  LOGIC_EXERCISE_IDS,
  MODULE_IDS,
  NUMERIC_EXERCISES,
  PATTERN_IDS,
  patternOwner,
  REACTION_CARD_MODULES,
  REACTION_MODULE_IDS,
  SET_SIZE,
  VERBAL_EXERCISES,
  type FamilyId,
  type PatternId,
} from './types';

// The compiler demands every family here and nothing else: the runtime list of the 14 FamilyId values.
const FAMILY_FLAGS: Record<FamilyId, true> = {
  arith: true,
  geom: true,
  second: true,
  alt: true,
  fib: true,
  linrec: true,
  powers: true,
  opcycle: true,
  letters: true,
  addsub: true,
  primes: true,
  powstep: true,
  twostep: true,
  digitsum: true,
};
const FAMILIES = Object.keys(FAMILY_FLAGS);

describe('logic exercise ids', () => {
  it('lists the nine exercises in the order of the spec', () => {
    expect(LOGIC_EXERCISE_IDS).toEqual(['mental', 'written', 'percent', 'problems', 'numseries', 'words', 'proverbs', 'inference', 'details']);
    expect(NUMERIC_EXERCISES).toEqual(['written', 'percent', 'problems', 'numseries']);
    expect(VERBAL_EXERCISES).toEqual(['words', 'proverbs', 'inference', 'details']);
  });

  it('tells module ids and exercise ids apart', () => {
    expect(isModuleId('numseries')).toBe(true);
    expect(isLogicExerciseId('numseries')).toBe(true);
    expect(isModuleId('mental')).toBe(false);
    expect(isLogicExerciseId('mental')).toBe(true);
    expect(isLogicExerciseId('pzmr')).toBe(false);
    expect(isLogicExerciseId('mock')).toBe(false);
    for (const m of MODULE_IDS) expect(isModuleId(m)).toBe(true);
  });

  it('lists every module of a block once: the 11 modules, the 8 new exercises and «Как на тесте» (spec §10.1)', () => {
    expect(BLOCK_MODULE_IDS).toEqual([...MODULE_IDS, 'mental', 'written', 'percent', 'problems', 'words', 'proverbs', 'inference', 'details', 'mock']);
    expect(new Set(BLOCK_MODULE_IDS).size).toBe(BLOCK_MODULE_IDS.length);
    expect(new Set(BLOCK_MODULE_IDS)).toEqual(new Set([...MODULE_IDS, ...LOGIC_EXERCISE_IDS, 'mock']));
  });

  it('tells rows of the 11 modules from the others; the new block modules are neither reaction nor band modules', () => {
    const rows = BLOCK_MODULE_IDS.map((module, i) => ({ module, i }));
    expect(rows.filter(isModuleRow).map((r) => r.module)).toEqual([...MODULE_IDS]);
    for (const m of BLOCK_MODULE_IDS) {
      expect(isReactionModule(m), m).toBe((REACTION_MODULE_IDS as readonly string[]).includes(m));
      expect(isBandModule(m), m).toBe((BAND_MODULES as readonly string[]).includes(m));
    }
  });

  it('the card «Реакция и внимание» holds every module but number series, which went to «Счёт и логика» (spec §6.3, §6.6)', () => {
    expect(REACTION_CARD_MODULES).toEqual(MODULE_IDS.filter((m) => m !== 'numseries'));
    for (const m of BLOCK_MODULE_IDS) expect(isReactionCardModule(m), m).toBe(isModuleId(m) && m !== 'numseries');
  });

  it('keeps the set sizes of the exercise table', () => {
    expect(SET_SIZE).toEqual({ mental: 20, written: 6, percent: 10, problems: 8, numseries: 10, words: 16, proverbs: 12, inference: 12, details: 8 });
  });

  it('has twelve lessons', () => {
    expect(LESSON_IDS).toHaveLength(12);
    expect(new Set(LESSON_IDS).size).toBe(12);
  });
});

describe('pattern ids', () => {
  it('has the list lengths of the spec', () => {
    expect(Object.keys(PATTERN_IDS)).toEqual([...LOGIC_EXERCISE_IDS, 'mock']);
    expect(Object.values(PATTERN_IDS).map((list) => list.length)).toEqual([6, 5, 15, 17, 15, 4, 2, 5, 2, 1]);
  });

  it('lists all 72 patterns once, the lists one after another, 14 of them series families', () => {
    expect(ALL_PATTERN_IDS).toEqual(Object.values(PATTERN_IDS).flat());
    expect(new Set(ALL_PATTERN_IDS).size).toBe(72);
    expect(ALL_PATTERN_IDS.filter((p) => FAMILIES.includes(p))).toHaveLength(14);
    for (const f of FAMILIES) expect(isPatternId(f)).toBe(true);
  });

  it('knows a pattern id from any other string', () => {
    for (const p of ALL_PATTERN_IDS) expect(isPatternId(p)).toBe(true);
    expect(isPatternId('mental')).toBe(false);
    expect(isPatternId('')).toBe(false);
  });

  it('gives each pattern the exercise of its list', () => {
    expect(patternOwner('arith')).toBe('numseries');
    expect(patternOwner('s_replace')).toBe('numseries');
    expect(patternOwner('k_fact')).toBe('mock');
    for (const [owner, list] of Object.entries(PATTERN_IDS)) {
      for (const p of list) expect(patternOwner(p)).toBe(owner);
    }
  });

  it('includes the series families in PatternId (type check)', () => {
    const p: PatternId = 'arith' satisfies FamilyId;
    const widen = (f: FamilyId): PatternId => f;
    expect(widen(p as FamilyId)).toBe('arith');
  });
});
