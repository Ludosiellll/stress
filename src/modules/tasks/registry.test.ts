import { describe, expect, it } from 'vitest';
import { EXERCISE_D_RANGE } from '../../engine/logicPace';
import { ALL_PATTERN_IDS, LESSON_IDS, LOGIC_EXERCISE_IDS, PATTERN_IDS, patternOwner, type LessonId, type PatternId } from '../../engine/types';
import { DEFS as MENTAL } from '../arith/mental';
import { DEFS as WRITTEN } from '../arith/written';
import { DEFS as PAIRS } from '../details/pairs';
import { DEFS as SYLLOGISMS } from '../logic/syllogism';
import { ALL_FAMILIES } from '../numseries/families';
import { DEFS as REPLACE } from '../numseries/replace';
import { DEFS as PERCENT } from '../percent/basic';
import { DEFS as FRACTIONS } from '../percent/fractions';
import { DEFS as PERCENT_PRICE } from '../percent/price';
import { DEFS as PROPORTION } from '../percent/proportion';
import { DEFS as AGE } from '../problems/age';
import { DEFS as AVERAGE } from '../problems/average';
import { DEFS as MIXTURE } from '../problems/mixture';
import { DEFS as MOTION } from '../problems/motion';
import { DEFS as PARTS } from '../problems/parts';
import { DEFS as PROFIT } from '../problems/price';
import { DEFS as TWO_CONDITIONS } from '../problems/twocond';
import { DEFS as UNITS } from '../problems/units';
import { DEFS as WORK } from '../problems/work';
import { LESSONS } from '../lessons';
import { DEFS as BANKS } from '../verbal/patterns';
import { PATTERNS, definitionOf, patternsOf } from './registry';
import type { PatternDef } from './types';

const FAMILIES: ReadonlySet<string> = new Set(ALL_FAMILIES);
/** The 58 patterns of the registry: every pattern but the 14 number-series families. */
const TASK_PATTERNS: readonly PatternId[] = ALL_PATTERN_IDS.filter((p) => !FAMILIES.has(p));
/** The nine patterns whose tasks come from banks (spec §3.1). */
const BANK_PATTERNS: ReadonlySet<string> = new Set(['v_antonym', 'v_pair', 'v_odd', 'v_analogy', 'pr_pair', 'pr_two', 'l_curated', 'l_wordorder', 'k_fact']);
const LESSON_SET: ReadonlySet<string> = new Set(LESSON_IDS);
const DEFS: readonly PatternDef[] = Object.values(PATTERNS);

/**
 * What is wrong with the names, D range and lesson of a finished definition (G10, §2.6 rule 5): an empty list when
 * nothing. k_fact has a title but no tip: it appears only in «Как на тесте».
 */
function definitionProblems(def: PatternDef): string[] {
  const problems: string[] = [];
  const need = (ok: boolean, what: string): void => {
    if (!ok) problems.push(`${def.id}: ${what}`);
  };
  need(def.title !== '', 'title is empty');
  if (def.id === 'k_fact') {
    need(def.tipName === '' && def.advice === '', 'tipName and advice must be empty');
  } else {
    need(def.tipName !== '', 'tipName is empty');
    need(def.advice !== '', 'advice is empty');
    need(def.advice.length <= 100, 'advice is longer than 100');
    need(def.advice.endsWith('.'), 'advice does not end with a dot');
    need(`Чаще всего ошибался в заданиях ${def.tipName}. ${def.advice}`.length <= 180, 'the tip is longer than 180');
  }
  need(def.dMin <= def.dMax, 'dMin is above dMax');
  need(def.dMin % 10 === 0 && def.dMax % 10 === 0, 'dMin and dMax must be multiples of 10');
  need(def.lesson === null || LESSON_SET.has(def.lesson), 'unknown lesson');
  return problems;
}

describe('PATTERNS', () => {
  it('holds the 58 patterns: all but the 14 number-series families', () => {
    expect(TASK_PATTERNS).toHaveLength(58);
    expect(Object.keys(PATTERNS).sort()).toEqual([...TASK_PATTERNS].sort());
  });

  it('takes each id from exactly one pattern file: the 19 files define disjoint key sets, 58 keys in all', () => {
    const files: readonly object[] = [
      MENTAL, WRITTEN, PERCENT, PERCENT_PRICE, FRACTIONS, PROPORTION, PROFIT, MOTION, WORK, PARTS,
      AGE, AVERAGE, MIXTURE, UNITS, TWO_CONDITIONS, REPLACE, PAIRS, SYLLOGISMS, BANKS,
    ];
    const keys = files.flatMap((defs) => Object.keys(defs));
    expect(files).toHaveLength(19);
    // A file that defined another file's id would silently override it in the spread of PATTERNS.
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(58);
    expect([...keys].sort()).toEqual([...TASK_PATTERNS].sort());
  });

  it('keys each definition by its id, owned by the exercise of its pattern', () => {
    for (const [key, def] of Object.entries(PATTERNS)) {
      expect(def.id).toBe(key);
      expect(def.exercise).toBe(patternOwner(def.id));
    }
  });

  it('gives a generator a build and a bank pattern none', () => {
    for (const def of DEFS) {
      expect(def.source).toBe(BANK_PATTERNS.has(def.id) ? 'bank' : 'generator');
      if (def.source === 'generator') expect(def.build).toBeTypeOf('function');
      else expect(def.build).toBeNull();
    }
  });

  it('no definition is a stub: all 58 have their names, a D range in tens and a known lesson (G10)', () => {
    expect(DEFS).toHaveLength(58);
    expect(DEFS.flatMap(definitionProblems)).toEqual([]);
  });

  it('the check of a definition catches what it should', () => {
    const good: PatternDef = {
      id: 'p_reverse',
      exercise: 'percent',
      source: 'generator',
      build: () => null,
      title: 'обратный процент',
      tipName: 'на обратный процент',
      advice: 'Новая цена — это 100 % минус скидка; дели на эту долю.',
      lesson: 'reverse_percent',
      dMin: 1300,
      dMax: 1380,
    };
    expect(definitionProblems(good)).toEqual([]);
    expect(definitionProblems({ ...good, id: 'k_fact', tipName: '', advice: '', lesson: null })).toEqual([]);
    expect(definitionProblems({ ...good, title: '', advice: 'x'.repeat(101), dMin: 1385 })).toEqual([
      'p_reverse: title is empty',
      'p_reverse: advice is longer than 100',
      'p_reverse: advice does not end with a dot',
      'p_reverse: dMin is above dMax',
      'p_reverse: dMin and dMax must be multiples of 10',
    ]);
    expect(definitionProblems({ ...good, tipName: 'я'.repeat(120) })).toEqual(['p_reverse: the tip is longer than 180']);
    expect(definitionProblems({ ...good, tipName: '', advice: '' })).toEqual([
      'p_reverse: tipName is empty',
      'p_reverse: advice is empty',
      'p_reverse: advice does not end with a dot',
    ]);
    expect(definitionProblems({ ...good, id: 'k_fact' })).toEqual(['k_fact: tipName and advice must be empty']);
    expect(definitionProblems({ ...good, lesson: 'chains' as unknown as PatternDef['lesson'] })).toEqual(['p_reverse: unknown lesson']);
  });
});

describe('definitionOf', () => {
  it('gives the registry definition of a pattern, read when called; none for a number-series family', () => {
    for (const p of TASK_PATTERNS) expect(definitionOf(p)).toBe(PATTERNS[p as keyof typeof PATTERNS]);
    for (const f of ALL_FAMILIES) expect(definitionOf(f)).toBeUndefined();
  });
});

describe('patternsOf', () => {
  it('lists the patterns of an exercise in the order of PATTERN_IDS', () => {
    expect(patternsOf('mental').map((d) => d.id)).toEqual(['m_addsub', 'm_mul', 'm_div', 'm_chain', 'm_fact', 'm_fracof']);
    expect(patternsOf('numseries').map((d) => d.id)).toEqual(['s_replace']);
    expect(patternsOf('mock').map((d) => d.id)).toEqual(['k_fact']);
  });

  it('gives the registry definitions, every pattern exactly once over the exercises', () => {
    const all = [...LOGIC_EXERCISE_IDS, 'mock' as const].flatMap((e) => {
      const defs = patternsOf(e);
      const ids: readonly PatternId[] = PATTERN_IDS[e];
      expect(defs.map((d) => d.id)).toEqual(ids.filter((p) => !FAMILIES.has(p)));
      for (const def of defs) expect(PATTERNS[def.id as keyof typeof PATTERNS]).toBe(def);
      return defs.map((d) => d.id);
    });
    expect(all).toEqual(TASK_PATTERNS);
  });
});

describe('EXERCISE_D_RANGE', () => {
  it('is the lowest dMin and the highest dMax of the kinds of patternsOf for each of the eight exercises (§4.2)', () => {
    const exercises = LOGIC_EXERCISE_IDS.filter((e) => e !== 'numseries');
    expect(Object.keys(EXERCISE_D_RANGE).sort()).toEqual([...exercises].sort());
    const fromRegistry = Object.fromEntries(
      exercises.map((e) => {
        const defs = patternsOf(e);
        return [e, { min: Math.min(...defs.map((d) => d.dMin)), max: Math.max(...defs.map((d) => d.dMax)) }];
      }),
    );
    expect(fromRegistry).toEqual(EXERCISE_D_RANGE);
  });
});

describe('LESSONS against the registry', () => {
  it('has the lesson of every kind that names one, and each lesson lists exactly the kinds that name it (§4.8)', () => {
    for (const def of DEFS) if (def.lesson !== null) expect(Object.keys(LESSONS)).toContain(def.lesson);
    const byKind = (id: LessonId): PatternId[] => DEFS.filter((d) => d.lesson === id).map((d) => d.id).sort();
    const listed = Object.fromEntries(LESSON_IDS.map((id) => [id, [...LESSONS[id].patterns].sort()]));
    expect(Object.fromEntries(LESSON_IDS.map((id) => [id, byKind(id)]))).toEqual(listed);
  });
});
