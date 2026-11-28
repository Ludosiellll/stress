/**
 * The tasks of a set from its places (spec §4.4, the line after rule 7; Р13, Р14): one implementation for the controller
 * and the simulations. A generated kind is generateTask of its place; a bank kind is a record of the active banks.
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
import type { PatternDef, TaskItem } from './types';

/**
 * A second l_rel task of the form R5 is drawn again at most this many times (Р14). Each draw is R5 again with
 * probability ½ at the target 900 and almost surely below it, where R5 is the only form inside the window of selection;
 * after the last one the place goes to another kind.
 */
const R5_REDRAWS = 32;

const isR5 = (task: TaskItem): boolean => task.pattern === 'l_rel' && task.params.form === 'R5';

/**
 * The other kinds of the exercise of `slot`, in the order they are tried when the place cannot be filled by its own
 * kind: first the kinds that are neither the kind of the task before nor the kind of the place after (no two tasks of
 * one kind in a row), then the nearest D range to the target of the place (0 inside it), then the order of PATTERN_IDS.
 */
function replacementsFor(slot: SetSlot, prev: PatternId | null, next: PatternId | null): PatternDef[] {
  const neighbour = (d: PatternDef): number => (d.id === prev || d.id === next ? 1 : 0);
  const gap = (d: PatternDef): number => Math.max(d.dMin - slot.targetD, slot.targetD - d.dMax, 0);
  return patternsOf(patternOwner(slot.pattern))
    .filter((d) => d.id !== slot.pattern)
    .sort((a, b) => neighbour(a) - neighbour(b) || gap(a) - gap(b));
}

/**
 * The tasks of the places, in their order. A generated kind: generateTask(slot.pattern, slot.seed, slot.targetD); a
 * second l_rel task whose params.form is 'R5' is drawn again with deriveSeed(slot.seed, 'r5:' + k), k = 1, 2, … (Р14).
 * A bank kind: bankTask(pattern, id, deriveSeed(blockSeed, 'opt:' + i)), where id is slot.bankSeed (the record of a
 * review) when that record is still in the bank, not flagged and not yet in the set, and otherwise pickBankItem at the
 * place's own targetD with rng = createRng(slot.seed), lastShown(pattern), and the flagged records and the records
 * already in the set excluded. These two exclusions are never given back; lastShown only orders the records and
 * excludes nothing (L-R15). A place its kind cannot fill — the bank has no record left, or 32 redraws stay R5 — goes to
 * the first of the other kinds of its exercise that can fill it (replacementsFor), with the same targetD, seed and
 * option seed. It never catches an error of a generator (a stub in a set is a programming error), never reads a task's
 * own targetD back as a target, and never changes the order or the number of places. RangeError for a number-series
 * family (their sets are composeSeriesSet) and for a place no kind of its exercise can fill.
 */
export function assembleSet(
  slots: readonly SetSlot[],
  o: { blockSeed: number; lastShown: (pattern: PatternId) => ReadonlyMap<number, string>; flagged: readonly FlaggedItem[] },
): TaskItem[] {
  const tasks: TaskItem[] = [];
  /** The bank records already in the set, by kind. */
  const taken = new Map<PatternId, number[]>();
  let r5Taken = false;

  /** The task `def` gives place i, or null when it cannot fill the place; a task returned is a task of the set. */
  const fill = (def: PatternDef, slot: SetSlot, i: number, bankSeed: number | null): TaskItem | null => {
    if (def.source === 'bank') {
      const records: readonly BankBase[] = activeBanks()[BANK_OF[bankPatternOf(def.id)]];
      const mine = taken.get(def.id) ?? [];
      const excluded = new Set([...o.flagged.filter((f) => f.pattern === def.id).map((f) => f.seed), ...mine]);
      if (records.every((r) => excluded.has(r.id))) return null;
      const keep = bankSeed !== null && !excluded.has(bankSeed) && records.some((r) => r.id === bankSeed);
      const id = keep ? bankSeed : pickBankItem(def.id, slot.targetD, { lastShown: o.lastShown(def.id), excluded, rng: createRng(slot.seed) });
      taken.set(def.id, [...mine, id]);
      return bankTask(def.id, id, deriveSeed(o.blockSeed, 'opt:' + String(i)));
    }
    let task = generateTask(def.id, slot.seed, slot.targetD);
    for (let k = 1; r5Taken && isR5(task); k++) {
      if (k > R5_REDRAWS) return null;
      task = generateTask(def.id, deriveSeed(slot.seed, 'r5:' + String(k)), slot.targetD);
    }
    if (isR5(task)) r5Taken = true;
    return task;
  };

  for (const [i, slot] of slots.entries()) {
    const def = definitionOf(slot.pattern);
    if (def === undefined) throw new RangeError(`assembleSet: ${slot.pattern} is a number-series family; composeSeriesSet builds those sets`);
    let task = fill(def, slot, i, slot.bankSeed);
    if (task === null) {
      for (const other of replacementsFor(slot, tasks.at(-1)?.pattern ?? null, slots[i + 1]?.pattern ?? null)) {
        task = fill(other, slot, i, null);
        if (task !== null) break;
      }
    }
    if (task === null) throw new RangeError(`assembleSet: place ${String(i)} (${slot.pattern}) — no kind of its exercise has a task left`);
    tasks.push(task);
  }
  return tasks;
}
