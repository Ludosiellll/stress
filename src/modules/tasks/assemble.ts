/**
 * The tasks of a set from its places (spec §4.4, the line after rule 7; Р13, Р14, L-R15, L-R35): one implementation for
 * the controller and the simulations. A generated kind is generateTask of its place; a bank kind is a record of the
 * active banks. A set is always completed: a place its kind cannot fill falls back step by step (assembleSet).
 */
import type { SetSlot } from '../../engine/logicSet';
import { createRng, deriveSeed } from '../../engine/rng';
import { patternOwner, type FlaggedItem, type PatternId } from '../../engine/types';
import type { BankBase } from '../verbal/bankTypes';
import { bankTask } from '../verbal/build';
import { pickBankItem } from '../verbal/pick';
import { BANK_OF, activeBanks, bankPatternOf } from '../verbal/source';
import { definitionOf, patternsOf } from './registry';
import { generateTask } from './select';
import { isStub } from './stub';
import type { PatternDef, TaskItem } from './types';

/**
 * A second l_rel task of the form R5 is drawn again at most this many times (Р14): a bound, so that a form table in which
 * R5 is the only form near some target cannot loop for ever. After the last draw the place falls back like any other.
 */
const R5_REDRAWS = 32;

const isR5 = (task: TaskItem): boolean => task.pattern === 'l_rel' && task.params.form === 'R5';

/**
 * The other kinds of the exercise of `slot`, in the order they are tried when the place cannot be filled by its own
 * kind: first the kinds that are neither the kind of the task before nor the kind of the place after (no two tasks of
 * one kind in a row), then the nearest D range to the target of the place (0 inside it), then the order of PATTERN_IDS.
 * Stub kinds are left out: their generator is not written yet (task L22 removes this filter with stub.ts).
 */
function replacementsFor(slot: SetSlot, prev: PatternId | null, next: PatternId | null): PatternDef[] {
  const neighbour = (d: PatternDef): number => (d.id === prev || d.id === next ? 1 : 0);
  const gap = (d: PatternDef): number => Math.max(d.dMin - slot.targetD, slot.targetD - d.dMax, 0);
  return patternsOf(patternOwner(slot.pattern))
    .filter((d) => d.id !== slot.pattern && !isStub(d))
    .sort((a, b) => neighbour(a) - neighbour(b) || gap(a) - gap(b));
}

/**
 * The tasks of the places, in their order. A generated kind: generateTask(slot.pattern, slot.seed, slot.targetD); a
 * second l_rel task whose params.form is 'R5' is drawn again with deriveSeed(slot.seed, 'r5:' + k), k = 1 … 32 (Р14).
 * A bank kind: bankTask(pattern, id, deriveSeed(blockSeed, 'opt:' + i)), where id is slot.bankSeed (the record of a
 * review) when that record is still in the bank, not flagged and not yet in the set, and otherwise pickBankItem at the
 * place's own targetD with rng = createRng(slot.seed), lastShown(pattern), and the flagged records and the records
 * already in the set excluded; lastShown only orders the records and excludes nothing. A place its kind cannot fill —
 * its bank has no such record left, or 32 redraws stay R5 — is completed in this order (L-R35): (1) the first other kind
 * of its exercise that can fill it by the same rules (replacementsFor: no stub kinds), with the same targetD, seed and
 * option seed; (2) a bank record already in this set, the one repeated least so far and then the one of the oldest
 * place; (3) a flagged record, in bank order, of the kind of the place first and then of the other kinds in the order of
 * (1). So a set is never short and never crashes for want of records: RangeError only for an exercise with no record
 * and no generator at all, and for a number-series family (their sets are composeSeriesSet). It never catches an error
 * of the place's own generator (a stub in a set is a programming error), never reads a task's own targetD back as a
 * target, and never changes the order or the number of places.
 */
export function assembleSet(
  slots: readonly SetSlot[],
  o: { blockSeed: number; lastShown: (pattern: PatternId) => ReadonlyMap<number, string>; flagged: readonly FlaggedItem[] },
): TaskItem[] {
  const tasks: TaskItem[] = [];
  /** The bank records of the set, in the order of their places (a repeated record once per place). */
  const placed: { pattern: PatternId; id: number }[] = [];
  let r5Taken = false;

  const recordsOf = (def: PatternDef): readonly BankBase[] => activeBanks()[BANK_OF[bankPatternOf(def.id)]];
  const flaggedOf = (def: PatternDef): Set<number> => new Set(o.flagged.filter((f) => f.pattern === def.id).map((f) => f.seed));
  /** The task of record `id` at place i; it joins the set. */
  const recordTask = (pattern: PatternId, id: number, i: number): TaskItem => {
    placed.push({ pattern, id });
    return bankTask(pattern, id, deriveSeed(o.blockSeed, 'opt:' + String(i)));
  };

  /** The task `def` gives place i by its own rules, or null when it cannot fill the place. */
  const fill = (def: PatternDef, slot: SetSlot, i: number, bankSeed: number | null): TaskItem | null => {
    if (def.source === 'bank') {
      const records = recordsOf(def);
      const excluded = flaggedOf(def);
      for (const p of placed) if (p.pattern === def.id) excluded.add(p.id);
      if (records.every((r) => excluded.has(r.id))) return null;
      const keep = bankSeed !== null && !excluded.has(bankSeed) && records.some((r) => r.id === bankSeed);
      const id = keep ? bankSeed : pickBankItem(def.id, slot.targetD, { lastShown: o.lastShown(def.id), excluded, rng: createRng(slot.seed) });
      return recordTask(def.id, id, i);
    }
    let task = generateTask(def.id, slot.seed, slot.targetD);
    for (let k = 1; r5Taken && isR5(task); k++) {
      if (k > R5_REDRAWS) return null;
      task = generateTask(def.id, deriveSeed(slot.seed, 'r5:' + String(k)), slot.targetD);
    }
    if (isR5(task)) r5Taken = true;
    return task;
  };

  /** Step 2: the bank record of the set repeated least so far, the oldest place first; null — the set has none. */
  const repeat = (i: number): TaskItem | null => {
    const times = (p: { pattern: PatternId; id: number }): number => placed.filter((q) => q.pattern === p.pattern && q.id === p.id).length;
    const first = placed.reduce<{ pattern: PatternId; id: number } | null>((best, p) => (best === null || times(p) < times(best) ? p : best), null);
    return first === null ? null : recordTask(first.pattern, first.id, i);
  };

  /** Step 3: the first flagged record in bank order, of these kinds in this order; null — no flagged record. */
  const flaggedRecord = (kinds: readonly PatternDef[], i: number): TaskItem | null => {
    for (const def of kinds.filter((d) => d.source === 'bank')) {
      const flagged = flaggedOf(def);
      const record = recordsOf(def).find((r) => flagged.has(r.id));
      if (record !== undefined) return recordTask(def.id, record.id, i);
    }
    return null;
  };

  for (const [i, slot] of slots.entries()) {
    const def = definitionOf(slot.pattern);
    if (def === undefined) throw new RangeError(`assembleSet: ${slot.pattern} is a number-series family; composeSeriesSet builds those sets`);
    let task = fill(def, slot, i, slot.bankSeed);
    if (task === null) {
      const others = replacementsFor(slot, tasks.at(-1)?.pattern ?? null, slots[i + 1]?.pattern ?? null);
      for (const other of others) {
        task = fill(other, slot, i, null);
        if (task !== null) break;
      }
      task ??= repeat(i) ?? flaggedRecord([def, ...others], i);
    }
    if (task === null) throw new RangeError(`assembleSet: place ${String(i)} (${slot.pattern}) — its exercise has no record and no generator`);
    tasks.push(task);
  }
  return tasks;
}
