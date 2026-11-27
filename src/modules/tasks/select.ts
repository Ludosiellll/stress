/**
 * Choosing a task among candidates (spec §2.2, «Детерминизм»): attempt i builds a candidate from
 * createRng(deriveSeed(seed, 'attempt:' + i)), and selectCandidate takes one. Number series choose with selectCandidate
 * too: it moved here from numseries/generate.ts unchanged, and that file re-exports it.
 */
import { createRng, deriveSeed } from '../../engine/rng';
import type { PatternId } from '../../engine/types';
import { PATTERNS } from './registry';
import type { PatternDef, TaskItem } from './types';

/** Which candidates selectCandidate takes at once: D from targetD − below to targetD + above. */
export interface DWindow {
  below: number;
  above: number;
}

/** A candidate this close to the target difficulty is taken at once (the default window of number series). */
const D_TOLERANCE = 150;
const ANY_NEAR: DWindow = { below: D_TOLERANCE, above: D_TOLERANCE };
const PREFERRED_ATTEMPTS = 200;
const MAX_ATTEMPTS = 2000;

/** The window of a generated task (spec §2.2): from 150 below the target to 50 above it. */
export const TASK_WINDOW: DWindow = { below: 150, above: 50 };

/**
 * The first accepted candidate within `window` of `targetD` (default D_TOLERANCE either side); failing that, the
 * closest one accepted in the first 200 attempts (the earliest on ties). If none of those was accepted, the next
 * accepted candidate up to attempt 2000.
 */
export function selectCandidate<T extends { difficulty: number }>(
  attempt: (i: number) => T | null,
  targetD: number,
  window: DWindow = ANY_NEAR,
): T {
  let best: T | null = null;
  let bestGap = Infinity;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const candidate = attempt(i);
    if (candidate !== null) {
      const offset = candidate.difficulty - targetD;
      if (offset >= -window.below && offset <= window.above) return candidate;
      const gap = Math.abs(offset);
      if (gap < bestGap) {
        best = candidate;
        bestGap = gap;
      }
    }
    // From attempt 200 on, the best so far wins. If the first 200 accepted nothing, this is
    // the first accepted candidate of attempts 200..1999, however far its D is from targetD.
    if (best !== null && i + 1 >= PREFERRED_ATTEMPTS) return best;
  }
  throw new Error(`no acceptable candidate in ${String(MAX_ATTEMPTS)} attempts`);
}

/** Seeds are 32-bit unsigned integers: deriveSeed reads a seed modulo 2^32, so a larger one would repeat a smaller one. */
const MAX_SEED = 0xffffffff;

/**
 * The task of generator `def` for `seed` and `targetD`: attempt i builds from createRng(deriveSeed(seed, 'attempt:' + i)),
 * selectCandidate takes one within TASK_WINDOW. A pure function: the same three values give the same task. RangeError
 * for a bank pattern, a target that is not finite, or a seed that is not a 32-bit unsigned integer.
 */
export function generateFrom(def: PatternDef, seed: number, targetD: number): TaskItem {
  const build = def.build;
  if (build === null) throw new RangeError(`${def.id}: a bank pattern; bankTask builds its tasks`);
  if (!Number.isFinite(targetD)) throw new RangeError(`targetD must be finite, got ${String(targetD)}`);
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new RangeError(`seed must be an integer from 0 to 2^32 − 1, got ${String(seed)}`);
  }
  const draft = selectCandidate((i) => build(createRng(deriveSeed(seed, 'attempt:' + String(i))), targetD), targetD, TASK_WINDOW);
  return {
    id: `${def.id}:${String(seed)}`,
    exercise: def.exercise,
    pattern: def.id,
    seed,
    targetD,
    difficulty: draft.difficulty,
    prompt: draft.prompt,
    answer: draft.answer,
    solution: draft.solution,
    column: draft.column,
    baseLimitMs: draft.baseLimitMs,
    params: draft.params,
  };
}

const DEFINITIONS: Readonly<Partial<Record<PatternId, PatternDef>>> = PATTERNS;

/**
 * generateFrom(PATTERNS[pattern], seed, targetD). Only generators have tasks here (Р9): a number-series family
 * (seriesTask) and a bank pattern (bankTask) are a RangeError.
 */
export function generateTask(pattern: PatternId, seed: number, targetD: number): TaskItem {
  const def = DEFINITIONS[pattern];
  if (def === undefined) throw new RangeError(`${pattern}: a number-series family; seriesTask builds its tasks`);
  return generateFrom(def, seed, targetD);
}
