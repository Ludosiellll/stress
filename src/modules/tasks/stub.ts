/**
 * Stub definitions (spec §13.2, «Заготовки»): every pattern file starts with them, so that each pattern task fills only
 * its own file while the registry stays as it is. Temporary: task L22 deletes this file once no stub is left.
 */
import { patternOwner } from '../../engine/types';
import type { TaskPatternId } from './registry';
import type { PatternDef } from './types';

const STUBS = new WeakSet<PatternDef>();

function notImplemented(): never {
  throw new Error('не реализовано');
}

/** A definition with empty names, D 0 and no lesson; a generator's build throws «не реализовано», a bank's is null. */
export function stubPattern(id: TaskPatternId, source: 'generator' | 'bank'): PatternDef {
  const def: PatternDef = {
    id,
    exercise: patternOwner(id),
    title: '',
    tipName: '',
    advice: '',
    lesson: null,
    dMin: 0,
    dMax: 0,
    source,
    build: source === 'generator' ? notImplemented : null,
  };
  STUBS.add(def);
  return def;
}

/** Whether stubPattern made this very definition. */
export function isStub(def: PatternDef): boolean {
  return STUBS.has(def);
}
