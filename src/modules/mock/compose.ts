/**
 * The tasks of «Как на тесте» (spec §5.2, Р16, L-R15, L-R35): the places of MOCK_SLOTS become tasks, one place after
 * another, the bank records taken so far kept aside so that a record never comes twice in a test. The tasks are plain
 * TaskItems: the test has one common limit (mockLimitMs) and no reviews.
 */
import { MOCK_SLOTS, type MockSlot } from '../../engine/mockPlan';
import { createRng, deriveSeed } from '../../engine/rng';
import { patternOwner, type FamilyId, type FlaggedItem, type PatternId } from '../../engine/types';
import { generateItem } from '../numseries/generate';
import { seriesTask } from '../numseries/tasks';
import { definitionOf, patternsOf } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { PatternDef, TaskItem } from '../tasks/types';
import type { BankBase } from '../verbal/bankTypes';
import { bankTask } from '../verbal/build';
import { pickBankItem } from '../verbal/pick';
import { BANK_OF, activeBanks, bankPatternOf } from '../verbal/source';

/** The chance of the main kind of a place with substitutes (§5.2). */
const MAIN_SHARE = 0.6;

const SLOT_OF: ReadonlyMap<number, MockSlot> = new Map(MOCK_SLOTS.map((s) => [s.slot, s]));
const ALL_SLOTS: readonly number[] = MOCK_SLOTS.map((s) => s.slot);

/** A bank record: the kind and the number, as in TaskItem.id. */
const recordKey = (pattern: PatternId, id: number): string => `${pattern}:${String(id)}`;

interface Placed {
  pattern: PatternId;
  id: number;
}

/**
 * The kind of a place (Р16), from createRng(deriveSeed(slotSeed, 'pattern')): a series family with equal chances; the
 * main kind with probability 0.6 and the substitutes equally; the only kind of a place without substitutes.
 */
function kindOf(slot: MockSlot, slotSeed: number): PatternId {
  const [main, ...substitutes] = slot.patterns as readonly [PatternId, ...PatternId[]];
  const rng = createRng(deriveSeed(slotSeed, 'pattern'));
  if (slot.pick === 'uniform') return rng.pick(slot.patterns);
  if (substitutes.length === 0) return main;
  return rng.next() < MAIN_SHARE ? main : rng.pick(substitutes);
}

/**
 * The kinds a place tries, in order: its own kind, the rest of its list in the order of the table, then the other kinds
 * of the exercise of its main kind — the nearest D range to the place's target first (0 inside it), then the order of
 * PATTERN_IDS (L-R35). The rule «no two tasks of one kind in a row» of a set (§4.4) is not used: the table of the test
 * has its own order of kinds.
 */
function kindsFor(slot: MockSlot, kind: PatternId): PatternId[] {
  const listed = [kind, ...slot.patterns.filter((p) => p !== kind)];
  const gap = (d: PatternDef): number => Math.max(d.dMin - slot.targetD, slot.targetD - d.dMax, 0);
  const others = patternsOf(patternOwner(slot.patterns[0] as PatternId))
    .filter((d) => !listed.includes(d.id))
    .sort((a, b) => gap(a) - gap(b));
  return [...listed, ...others.map((d) => d.id)];
}

/**
 * The tasks of a test (§5.2): `slots` are the numbers of the places (all fifty by default; MOCK_E2E_SLOTS under the e2e
 * scale, Р16), and the i-th task is the i-th place of the list. A place's seed is deriveSeed(mockSeed, 'slot:' + №) and
 * its kind is drawn by kindOf. A generated kind is generateTask(kind, place seed, target D) — a target outside the
 * kind's range gets its nearest task, as the generator's own choice does; a series family is seriesTask(generateItem(
 * family, target D, place seed), target D); a bank kind is bankTask(kind, id, place seed), where id is pickBankItem at the
 * place's target D with rng createRng(deriveSeed(place seed, 'pick')) and lastShown(kind) (records never shown first),
 * excluding the flagged records (§3.9), the records of the earlier places and, at a place that asks a number of options,
 * the «общие вопросы» with another number. A place its kind cannot fill is completed in this order: (1) the other kinds
 * of kindsFor under the same rules; (2) the same kinds with the number of options let go; (3) a record already in this
 * test, of these kinds: the one repeated least, then the one of the oldest place; (4) a flagged record of these kinds,
 * the kinds in their order and the records in bank order. Only a bank kind can fail, so a place with a generated kind
 * or a family is always filled at once. RangeError for a place that is not in MOCK_SLOTS or is named twice, and for a
 * place whose kinds have no record and no generator at all (an empty bank). Deterministic: the same seed and options
 * give the same tasks.
 */
export function buildMock(
  mockSeed: number,
  o: { lastShown: (pattern: PatternId) => ReadonlyMap<number, string>; flagged: readonly FlaggedItem[]; slots?: readonly number[] },
): TaskItem[] {
  const numbers = o.slots ?? ALL_SLOTS;
  if (new Set(numbers).size !== numbers.length) throw new RangeError(`buildMock: a place named twice in ${numbers.join(', ')}`);
  const flagged = new Set(o.flagged.map((f) => recordKey(f.pattern, f.seed)));
  /** The bank records of the test in the order of their places (a repeated record once per place). */
  const placed: Placed[] = [];

  const recordsOf = (pattern: PatternId): readonly BankBase[] => activeBanks()[BANK_OF[bankPatternOf(pattern)]];
  /** The task of record `id` at a place with this seed; it joins the test. */
  const recordTask = (pattern: PatternId, id: number, slotSeed: number): TaskItem => {
    placed.push({ pattern, id });
    return bankTask(pattern, id, slotSeed);
  };

  /** The task `kind` gives the place by its own rules, the records of `blocked` excluded; null — it cannot fill it. */
  const fill = (kind: PatternId, slot: MockSlot, slotSeed: number, blocked: ReadonlySet<string>): TaskItem | null => {
    const def = definitionOf(kind);
    // The registry has no definition for a series family (§2.11).
    if (def === undefined) return seriesTask(generateItem(kind as FamilyId, slot.targetD, slotSeed), slot.targetD);
    if (def.source === 'generator') return generateTask(kind, slotSeed, slot.targetD);
    const records = recordsOf(kind);
    const excluded = new Set(records.filter((r) => blocked.has(recordKey(kind, r.id))).map((r) => r.id));
    if (excluded.size === records.length) return null;
    const id = pickBankItem(kind, slot.targetD, { lastShown: o.lastShown(kind), excluded, rng: createRng(deriveSeed(slotSeed, 'pick')) });
    return recordTask(kind, id, slotSeed);
  };

  /** Step 3: the record of these kinds repeated least in the test so far, the oldest place first; null — none. */
  const repeat = (kinds: readonly PatternId[], slotSeed: number): TaskItem | null => {
    const mine = placed.filter((p) => kinds.includes(p.pattern));
    const times = (p: Placed): number => mine.filter((q) => q.pattern === p.pattern && q.id === p.id).length;
    const first = mine.reduce<Placed | null>((best, p) => (best === null || times(p) < times(best) ? p : best), null);
    return first === null ? null : recordTask(first.pattern, first.id, slotSeed);
  };

  /** Step 4: the first flagged record of these kinds; they are bank kinds only, since a generated kind fills step 1. */
  const flaggedRecord = (kinds: readonly PatternId[], slotSeed: number): TaskItem | null => {
    for (const kind of kinds) {
      const record = recordsOf(kind).find((r) => flagged.has(recordKey(kind, r.id)));
      if (record !== undefined) return recordTask(kind, record.id, slotSeed);
    }
    return null;
  };

  return numbers.map((n) => {
    const slot = SLOT_OF.get(n);
    if (slot === undefined) throw new RangeError(`buildMock: no place ${String(n)} in the test`);
    const slotSeed = deriveSeed(mockSeed, 'slot:' + String(n));
    const kinds = kindsFor(slot, kindOf(slot, slotSeed));
    const taken = placed.map((p) => recordKey(p.pattern, p.id));
    const misfits = slot.options === null ? [] : activeBanks().knowledge.filter((r) => r.options.length !== slot.options).map((r) => recordKey('k_fact', r.id));
    const passes = [new Set([...flagged, ...taken, ...misfits]), new Set([...flagged, ...taken])];
    const filled = (): TaskItem | null => {
      for (const blocked of passes) {
        for (const kind of kinds) {
          const task = fill(kind, slot, slotSeed, blocked);
          if (task !== null) return task;
        }
      }
      return null;
    };
    const task = filled() ?? repeat(kinds, slotSeed) ?? flaggedRecord(kinds, slotSeed);
    if (task === null) throw new RangeError(`buildMock: place ${String(n)} (${kinds.join(', ')}) — no record and no generator`);
    return task;
  });
}
