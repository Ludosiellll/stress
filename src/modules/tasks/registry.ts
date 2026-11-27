/**
 * The registry of task patterns (spec §2.3): the definitions of every pattern but the number-series families, which
 * enter the framework through their adapter (§2.11). The registry imports the pattern files; they never import it,
 * select.ts or numseries/generate.ts (Р9): the import back would be a cycle.
 */
import { PATTERN_IDS, type FamilyId, type LogicExerciseId, type PatternId } from '../../engine/types';
import { DEFS as MENTAL } from '../arith/mental';
import { DEFS as WRITTEN } from '../arith/written';
import { DEFS as PAIRS } from '../details/pairs';
import { DEFS as SYLLOGISMS } from '../logic/syllogism';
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
import { DEFS as BANKS } from '../verbal/patterns';
import type { PatternDef } from './types';

/** The patterns of the registry: every PatternId but the 14 number-series families. */
export type TaskPatternId = Exclude<PatternId, FamilyId>;

/** The type demands an entry for every TaskPatternId: a new pattern does not compile until its file defines it. */
export const PATTERNS: Readonly<Record<TaskPatternId, PatternDef>> = {
  ...MENTAL,
  ...WRITTEN,
  ...PERCENT,
  ...PERCENT_PRICE,
  ...FRACTIONS,
  ...PROPORTION,
  ...PROFIT,
  ...MOTION,
  ...WORK,
  ...PARTS,
  ...AGE,
  ...AVERAGE,
  ...MIXTURE,
  ...UNITS,
  ...TWO_CONDITIONS,
  ...REPLACE,
  ...PAIRS,
  ...SYLLOGISMS,
  ...BANKS,
};

/**
 * The definition of a pattern; undefined for a number-series family. It reads PATTERNS when called, never at load time,
 * so a module that imports the registry inside an import cycle does not see it half-built.
 */
export function definitionOf(pattern: PatternId): PatternDef | undefined {
  const definitions: Readonly<Partial<Record<PatternId, PatternDef>>> = PATTERNS;
  return definitions[pattern];
}

/** The definitions of an exercise in the order of PATTERN_IDS; of 'numseries' only s_replace (the families have none). */
export function patternsOf(exercise: LogicExerciseId | 'mock'): readonly PatternDef[] {
  const ids: readonly PatternId[] = PATTERN_IDS[exercise];
  return ids.flatMap((p) => {
    const def = definitionOf(p);
    return def === undefined ? [] : [def];
  });
}
