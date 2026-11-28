/**
 * Syllogisms from forms (spec §3.6, task L11). The three form tables are written here anew from the spec and proved by
 * this file's own enumeration (models of three sets, places with ties, relations between three neighbours). The
 * generator's tables and checkers are compared with them; each pattern runs on the test kit (G1–G10) with conditions
 * that read the statements back from the text and decide them again. The reading of «некоторые» and of the frame is
 * pinned on forms whose verdict would flip under another reading.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { createRng, deriveSeed, type Rng } from '../../engine/rng';
import { showAnswer } from '../tasks/answer';
import { generateTask } from '../tasks/select';
import type { PatternDef, TaskItem } from '../tasks/types';
import { HOBBY_NOUNS, ORDER_KINDS, REL_VERBS, type HobbyNoun, type OrderKind } from './nouns';
import {
  CAT_FORMS,
  DEFS,
  ORDER_FORMS,
  REL_FORMS,
  firstFitting,
  sameWords,
  verdictByModels,
  verdictByOrders,
  type CatStatement,
  type OrderStatement,
} from './syllogism';

type V = 'true' | 'false' | 'unknown';
const KEY: Readonly<Record<V, number>> = { true: 0, false: 1, unknown: 2 };
const VERDICTS: readonly V[] = ['true', 'false', 'unknown'];
const OPTIONS = ['верно', 'неверно', 'неопределённо'];
const STEM: Readonly<Record<number, string>> = {
  2: 'Первые два утверждения верны. Верно ли третье?',
  3: 'Первые три утверждения верны. Верно ли четвёртое?',
};

function check(ok: boolean, what: () => string): asserts ok {
  if (!ok) throw new Error(what());
}
function str(p: Params, key: string): string {
  const v = p[key];
  if (typeof v !== 'string') throw new Error(`params.${key} is not a string`);
  return v;
}
function num(p: Params, key: string): number {
  const v = p[key];
  if (typeof v !== 'number') throw new Error(`params.${key} is not a number`);
  return v;
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** «верно» in every allowed world, «неверно» in none, «неопределённо» when both occur; no world at all is an error. */
function verdictOf(outcomes: ReadonlySet<boolean>): V {
  if (outcomes.size === 0) throw new Error('no world satisfies the statements');
  return outcomes.size === 2 ? 'unknown' : outcomes.has(true) ? 'true' : 'false';
}

// ---------------------------------------------------------------------------------------------------------------
// l_cat: the table of §3.6.1, and models of three sets

type G = 'A' | 'B' | 'C';
type Q = 'all' | 'none' | 'some' | 'someNot';
type S = readonly [Q, G, G];
type Nouns = Readonly<Record<G, HobbyNoun>>;
interface CatRow {
  p: readonly [S, S];
  c: S;
  verdict: V;
  d: number;
  why: (n: Nouns) => string;
}
const ALL = (x: G, y: G): S => ['all', x, y];
const NO = (x: G, y: G): S => ['none', x, y];
const SOME = (x: G, y: G): S => ['some', x, y];
const SOME_NOT = (x: G, y: G): S => ['someNot', x, y];
/** The slots of the spec's explanations take the case the sentence needs: «входят в {B}» is «входят в число {B.genPl}». */
const BOTH_IN_B = ({ B }: Nouns): string => `Обе группы входят в число ${B.genPl}, но друг о друге ничего не сказано.`;
const CAT: Readonly<Record<string, CatRow>> = {
  C1: { p: [ALL('A', 'B'), ALL('B', 'C')], c: ALL('A', 'C'), verdict: 'true', d: 950, why: ({ A, B, C }) => `Все ${A.nomPl} входят в число ${B.genPl}, а все ${B.nomPl} — в число ${C.genPl}.` },
  C2: { p: [ALL('A', 'B'), NO('B', 'C')], c: NO('A', 'C'), verdict: 'true', d: 1050, why: ({ A, B, C }) => `Все ${A.nomPl} — среди ${B.genPl}, а среди ${B.genPl} нет ни одного из ${C.genPl}.` },
  C3: { p: [SOME('A', 'B'), ALL('B', 'C')], c: SOME('A', 'C'), verdict: 'true', d: 1050, why: ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, входят и в число ${C.genPl}.` },
  C4: { p: [SOME('A', 'B'), NO('B', 'C')], c: SOME_NOT('A', 'C'), verdict: 'true', d: 1150, why: ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, в число ${C.genPl} входить не могут.` },
  C5: { p: [ALL('B', 'A'), ALL('B', 'C')], c: SOME('A', 'C'), verdict: 'true', d: 1300, why: ({ A, B, C }) => `Каждый из ${B.genPl} — и ${A.nomSg}, и ${C.nomSg} сразу.` },
  C6: { p: [ALL('A', 'B'), ALL('B', 'C')], c: SOME('A', 'C'), verdict: 'true', d: 1200, why: ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}, значит, некоторые — тем более.` },
  C7: { p: [ALL('A', 'B'), NO('C', 'B')], c: NO('A', 'C'), verdict: 'true', d: 1150, why: ({ A, B, C }) => `Все ${A.nomPl} — среди ${B.genPl}, а из ${C.genPl} там никого нет.` },
  C8: { p: [ALL('A', 'B'), ALL('B', 'C')], c: SOME('C', 'A'), verdict: 'true', d: 1300, why: ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}: эти люди и есть ${C.nomPl}, которые ${A.nomPl}.` },
  F1: { p: [ALL('A', 'B'), ALL('B', 'C')], c: NO('A', 'C'), verdict: 'false', d: 1050, why: ({ A, C }) => `Наоборот: все ${A.nomPl} входят в число ${C.genPl}.` },
  F2: { p: [ALL('A', 'B'), ALL('B', 'C')], c: SOME_NOT('A', 'C'), verdict: 'false', d: 1150, why: ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}, исключений нет.` },
  F3: { p: [ALL('A', 'B'), NO('B', 'C')], c: SOME('A', 'C'), verdict: 'false', d: 1150, why: ({ A, C }) => `Ни один из ${A.genPl} не может входить в число ${C.genPl}.` },
  F4: { p: [ALL('A', 'B'), NO('B', 'C')], c: ALL('A', 'C'), verdict: 'false', d: 1100, why: ({ A, C }) => `Ни один из ${A.genPl} не входит в число ${C.genPl}.` },
  F5: { p: [SOME('A', 'B'), ALL('B', 'C')], c: NO('A', 'C'), verdict: 'false', d: 1200, why: ({ A, C }) => `Некоторые ${A.nomPl} точно входят в число ${C.genPl}.` },
  F6: { p: [ALL('B', 'A'), ALL('B', 'C')], c: NO('A', 'C'), verdict: 'false', d: 1300, why: ({ A, B, C }) => `Каждый из ${B.genPl} — и ${A.nomSg}, и ${C.nomSg}.` },
  U1: { p: [ALL('A', 'B'), ALL('C', 'B')], c: ALL('A', 'C'), verdict: 'unknown', d: 1200, why: BOTH_IN_B },
  U2: { p: [ALL('A', 'B'), ALL('C', 'B')], c: SOME('A', 'C'), verdict: 'unknown', d: 1300, why: BOTH_IN_B },
  U3: { p: [ALL('A', 'B'), ALL('B', 'C')], c: ALL('C', 'A'), verdict: 'unknown', d: 1200, why: ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}, но среди ${C.genPl} могут быть и другие.` },
  U4: { p: [SOME('A', 'B'), SOME('B', 'C')], c: SOME('A', 'C'), verdict: 'unknown', d: 1250, why: ({ B }) => `Это могут быть разные ${B.nomPl}.` },
  U5: { p: [ALL('A', 'B'), SOME('B', 'C')], c: SOME('A', 'C'), verdict: 'unknown', d: 1250, why: ({ A, B, C }) => `${cap(C.nomPl)} могут оказаться среди тех ${B.genPl}, которые не ${A.nomPl}.` },
  U6: { p: [NO('A', 'B'), NO('B', 'C')], c: NO('A', 'C'), verdict: 'unknown', d: 1300, why: ({ A, C }) => `О связи ${A.genPl} и ${C.genPl} не сказано ничего.` },
  U7: { p: [SOME('A', 'B'), ALL('B', 'C')], c: ALL('A', 'C'), verdict: 'unknown', d: 1200, why: ({ A }) => `Про остальных ${A.genPl} ничего не известно.` },
  U8: { p: [ALL('A', 'B'), NO('C', 'A')], c: NO('C', 'B'), verdict: 'unknown', d: 1350, why: ({ A, B, C }) => `Среди ${B.genPl} могут быть люди, которые не ${A.nomPl}; среди них могут быть ${C.nomPl}.` },
  U9: { p: [SOME('A', 'B'), ALL('B', 'C')], c: SOME_NOT('A', 'C'), verdict: 'unknown', d: 1300, why: ({ A, C }) => `Остальные ${A.nomPl} могут тоже входить в число ${C.genPl}, а могут и нет.` },
};
const CAT_NAMES = Object.keys(CAT);
const catRow = (name: string): CatRow => {
  const row = CAT[name];
  if (row === undefined) throw new Error(`no form ${name}`);
  return row;
};

/** How a statement is read: the spec's reading has every group non-empty and «некоторые» = at least one, maybe all. */
interface Reading {
  emptyGroups: boolean;
  some: 'atLeastOne' | 'notAll';
}
const SPEC_READING: Reading = { emptyGroups: false, some: 'atLeastOne' };
type Person = Readonly<Record<G, boolean>>;
/** The seven kinds of people by the groups they belong to (a person in no group is irrelevant). */
const KINDS_OF_PEOPLE: readonly Person[] = [
  { A: true, B: false, C: false },
  { A: false, B: true, C: false },
  { A: false, B: false, C: true },
  { A: true, B: true, C: false },
  { A: true, B: false, C: true },
  { A: false, B: true, C: true },
  { A: true, B: true, C: true },
];

function catHolds([q, x, y]: S, world: readonly Person[], r: Reading): boolean {
  const xs = world.filter((person) => person[x]);
  const inside = xs.some((person) => person[y]);
  const outside = xs.some((person) => !person[y]);
  switch (q) {
    case 'all':
      return !outside;
    case 'none':
      return !inside;
    case 'some':
      return r.some === 'atLeastOne' ? inside : inside && outside;
    case 'someNot':
      return r.some === 'atLeastOne' ? outside : outside && inside;
  }
}

/** Every world: each kind of people is there or not (128 worlds); the frame keeps only those where A, B, C are not empty. */
function catVerdict(premises: readonly S[], conclusion: S, r: Reading = SPEC_READING): V {
  const outcomes = new Set<boolean>();
  for (let mask = 0; mask < 2 ** KINDS_OF_PEOPLE.length; mask++) {
    const world = KINDS_OF_PEOPLE.filter((_, i) => Math.floor(mask / 2 ** i) % 2 === 1);
    if (!r.emptyGroups && !(['A', 'B', 'C'] as const).every((g) => world.some((person) => person[g]))) continue;
    if (premises.every((s) => catHolds(s, world, r))) outcomes.add(catHolds(conclusion, world, r));
  }
  return verdictOf(outcomes);
}

// ---------------------------------------------------------------------------------------------------------------
// l_order: the table of §3.6.2, and places with ties

type Rel = '>' | '<' | '=';
type OS = readonly [string, Rel, string];
interface OrderRow {
  p: readonly OS[];
  c: OS;
  verdict: V;
  d: number;
}
const ORDER: Readonly<Record<string, OrderRow>> = {
  O1: { p: [['X', '>', 'Y'], ['Y', '>', 'Z']], c: ['X', '>', 'Z'], verdict: 'true', d: 850 },
  O2: { p: [['X', '>', 'Y'], ['Y', '>', 'Z']], c: ['Z', '>', 'X'], verdict: 'false', d: 900 },
  O3: { p: [['X', '>', 'Y'], ['Y', '>', 'Z']], c: ['X', '=', 'Z'], verdict: 'false', d: 950 },
  O4: { p: [['X', '=', 'Y'], ['Y', '<', 'Z']], c: ['X', '<', 'Z'], verdict: 'true', d: 950 },
  O5: { p: [['X', '>', 'Y'], ['X', '>', 'Z']], c: ['Y', '>', 'Z'], verdict: 'unknown', d: 1050 },
  O6: { p: [['X', '>', 'Y'], ['Z', '>', 'Y']], c: ['X', '>', 'Z'], verdict: 'unknown', d: 1050 },
  O7: { p: [['X', '>', 'Y'], ['Z', '<', 'Y']], c: ['X', '>', 'Z'], verdict: 'true', d: 1000 },
  O8: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['Z', '>', 'W']], c: ['X', '>', 'W'], verdict: 'true', d: 1050 },
  O9: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['Z', '>', 'W']], c: ['W', '>', 'Y'], verdict: 'false', d: 1100 },
  O10: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['W', '>', 'Z']], c: ['X', '>', 'W'], verdict: 'unknown', d: 1200 },
  O11: { p: [['X', '=', 'Y'], ['Z', '=', 'Y']], c: ['X', '=', 'Z'], verdict: 'true', d: 900 },
};
const ORDER_NAMES = Object.keys(ORDER);
const orderRow = (name: string): OrderRow => {
  const row = ORDER[name];
  if (row === undefined) throw new Error(`no form ${name}`);
  return row;
};
const namesOf = (statements: readonly (readonly [string, unknown, string])[]): string[] => [...new Set(statements.flatMap(([a, , b]) => [a, b]))];

/** Every placing of the n objects on places 0…n − 1, ties allowed (n^n placings). */
function placings(names: readonly string[]): ReadonlyMap<string, number>[] {
  const n = names.length;
  return Array.from({ length: n ** n }, (_, code) => new Map(names.map((name, i) => [name, Math.floor(code / n ** i) % n])));
}
function orderHolds([a, rel, b]: OS, place: ReadonlyMap<string, number>): boolean {
  const [pa, pb] = [place.get(a) ?? Number.NaN, place.get(b) ?? Number.NaN];
  return rel === '>' ? pa > pb : rel === '<' ? pa < pb : pa === pb;
}
function orderVerdict(premises: readonly OS[], conclusion: OS): V {
  const outcomes = new Set<boolean>();
  for (const place of placings(namesOf([...premises, conclusion]))) {
    if (premises.every((s) => orderHolds(s, place))) outcomes.add(orderHolds(conclusion, place));
  }
  return verdictOf(outcomes);
}
/** The one order the statements leave, from the greatest, ties written «А = Б»; null when more than one is possible. */
function onlyOrder(premises: readonly OS[]): string | null {
  const shapes = new Set<string>();
  const names = namesOf(premises);
  for (const place of placings(names)) {
    if (!premises.every((s) => orderHolds(s, place))) continue;
    const levels = [...new Set(names.map((x) => place.get(x) ?? 0))].sort((p, q) => q - p);
    shapes.add(levels.map((level) => names.filter((x) => place.get(x) === level).sort().join(' = ')).join(' > '));
  }
  return shapes.size === 1 ? ([...shapes][0] ?? null) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// l_rel: the table of §3.6.3, and every relation between three neighbours

type RS = readonly [string, string, boolean];
interface RelRow {
  c: RS;
  verdict: V;
  d: number;
}
const REL_PREMISES: readonly RS[] = [
  ['X', 'Y', true],
  ['Y', 'Z', true],
];
const REL: Readonly<Record<string, RelRow>> = {
  R1: { c: ['X', 'Z', true], verdict: 'unknown', d: 1100 },
  R2: { c: ['X', 'Z', false], verdict: 'unknown', d: 1150 },
  R3: { c: ['Y', 'X', true], verdict: 'unknown', d: 1150 },
  R4: { c: ['Y', 'Z', false], verdict: 'false', d: 950 },
  R5: { c: ['X', 'Y', true], verdict: 'true', d: 900 },
};
const REL_NAMES = Object.keys(REL);
const relRow = (name: string): RelRow => {
  const row = REL[name];
  if (row === undefined) throw new Error(`no form ${name}`);
  return row;
};
/** A relation that does not pass along a chain: any set of ordered pairs of different neighbours (2^6 relations). */
function relVerdict(premises: readonly RS[], conclusion: RS): V {
  const names = [...new Set([...premises, conclusion].flatMap(([a, b]) => [a, b]))];
  const pairs = names.flatMap((a) => names.filter((b) => b !== a).map((b) => `${a}→${b}`));
  const outcomes = new Set<boolean>();
  for (let mask = 0; mask < 2 ** pairs.length; mask++) {
    const related = new Set(pairs.filter((_, i) => Math.floor(mask / 2 ** i) % 2 === 1));
    const holds = ([a, b, yes]: RS): boolean => related.has(`${a}→${b}`) === yes;
    if (premises.every(holds)) outcomes.add(holds(conclusion));
  }
  return verdictOf(outcomes);
}

// ---------------------------------------------------------------------------------------------------------------
// The tables of the spec are claims: proved here

describe('the form tables of §3.6 are proved by enumeration', () => {
  it('l_cat: every one of the 23 verdicts holds in all 128 models with A, B, C non-empty and both statements true', () => {
    const wrong = CAT_NAMES.filter((name) => catVerdict(catRow(name).p, catRow(name).c) !== catRow(name).verdict);
    expect(wrong).toEqual([]);
    expect(CAT_NAMES).toHaveLength(23);
  });

  it('l_order: every one of the 11 verdicts holds over all placings with ties', () => {
    const wrong = ORDER_NAMES.filter((name) => orderVerdict(orderRow(name).p, orderRow(name).c) !== orderRow(name).verdict);
    expect(wrong).toEqual([]);
    expect(ORDER_NAMES).toHaveLength(11);
  });

  it('l_rel: every one of the 5 verdicts holds over all relations between three neighbours', () => {
    const wrong = REL_NAMES.filter((name) => relVerdict(REL_PREMISES, relRow(name).c) !== relRow(name).verdict);
    expect(wrong).toEqual([]);
    expect(REL_NAMES).toHaveLength(5);
  });

  it('the forms «верно» and «неверно» of l_order leave exactly one order: the explanation can show it', () => {
    for (const name of ORDER_NAMES) {
      const row = orderRow(name);
      if (row.verdict !== 'unknown') expect(onlyOrder(row.p), name).not.toBeNull();
    }
  });
});

describe('the reading of §3.6.1 is pinned: groups are not empty, «некоторые» is at least one and maybe all', () => {
  it('C6 is «верно» only under that reading: «неверно» if «некоторые» meant «не все», «неопределённо» if a group could be empty', () => {
    const { p, c } = catRow('C6');
    expect(catVerdict(p, c)).toBe('true');
    expect(catVerdict(p, c, { emptyGroups: false, some: 'notAll' })).toBe('false');
    expect(catVerdict(p, c, { emptyGroups: true, some: 'atLeastOne' })).toBe('unknown');
    const c6 = CAT_FORMS.find((f) => f.name === 'C6');
    if (c6 === undefined) throw new Error('no C6');
    expect(verdictByModels(c6.premises, c6.conclusion)).toBe('true');
  });

  it('C5, C8, F1, F4, F6 rest on non-empty groups too (§3.6.1 rule 5): each flips when a group may be empty', () => {
    for (const name of ['C5', 'C8', 'F1', 'F4', 'F6']) {
      const { p, c, verdict } = catRow(name);
      expect(catVerdict(p, c, { emptyGroups: true, some: 'atLeastOne' }), name).not.toBe(verdict);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The generator's tables and checkers against this file's

const asTriple = (s: CatStatement): S => [s.q, s.x, s.y];
const asOrder = (s: OrderStatement): OS => [s.a, s.rel, s.b];

describe('CAT_FORMS, ORDER_FORMS, REL_FORMS are the tables of the spec', () => {
  it('CAT_FORMS: the 23 forms in the order of the table, with their statements, verdicts and D', () => {
    expect(CAT_FORMS.map((f) => [f.name, f.premises.map(asTriple), asTriple(f.conclusion), f.verdict, f.d])).toEqual(
      CAT_NAMES.map((name) => [name, [...catRow(name).p], catRow(name).c, catRow(name).verdict, catRow(name).d]),
    );
  });

  it('ORDER_FORMS: the 11 forms with their statements, verdicts and D', () => {
    expect(ORDER_FORMS.map((f) => [f.name, f.premises.map(asOrder), asOrder(f.conclusion), f.verdict, f.d])).toEqual(
      ORDER_NAMES.map((name) => [name, [...orderRow(name).p], orderRow(name).c, orderRow(name).verdict, orderRow(name).d]),
    );
  });

  it('REL_FORMS: the 5 forms, all on the statements «X R Y», «Y R Z»', () => {
    expect(REL_FORMS.map((f) => [f.name, f.premises.map((s) => [s.a, s.b, s.holds]), [f.conclusion.a, f.conclusion.b, f.conclusion.holds], f.verdict, f.d])).toEqual(
      REL_NAMES.map((name) => [name, [...REL_PREMISES], relRow(name).c, relRow(name).verdict, relRow(name).d]),
    );
  });

  it('the D ranges of the definitions are the lowest and the highest D of the tables (§3.6.1, §2.6 rule 5)', () => {
    const range = (ds: readonly number[]): [number, number] => [Math.min(...ds), Math.max(...ds)];
    expect([DEFS.l_cat.dMin, DEFS.l_cat.dMax]).toEqual([950, 1350]);
    expect([DEFS.l_cat.dMin, DEFS.l_cat.dMax]).toEqual(range(CAT_NAMES.map((n) => catRow(n).d)));
    expect([DEFS.l_order.dMin, DEFS.l_order.dMax]).toEqual(range(ORDER_NAMES.map((n) => orderRow(n).d)));
    expect([DEFS.l_rel.dMin, DEFS.l_rel.dMax]).toEqual(range(REL_NAMES.map((n) => relRow(n).d)));
  });
});

const GROUPS: readonly G[] = ['A', 'B', 'C'];
const ALL_STATEMENTS: readonly CatStatement[] = (['all', 'none', 'some', 'someNot'] as const).flatMap((q) =>
  GROUPS.flatMap((x) => GROUPS.filter((y) => y !== x).map((y) => ({ q, x, y }))),
);

describe('verdictByModels', () => {
  it('agrees with this file’s enumeration on every two premises and every conclusion (24 × 24 × 24)', () => {
    // The worlds of the frame and the truth of each of the 24 statements in each, once (catVerdict per triple is slow).
    const worlds = Array.from({ length: 2 ** KINDS_OF_PEOPLE.length }, (_, mask) => KINDS_OF_PEOPLE.filter((_, i) => Math.floor(mask / 2 ** i) % 2 === 1));
    const truth = worlds
      .filter((world) => GROUPS.every((g) => world.some((person) => person[g])))
      .map((world) => ALL_STATEMENTS.map((s) => catHolds(asTriple(s), world, SPEC_READING)));
    const disagree: string[] = [];
    for (const [i, p1] of ALL_STATEMENTS.entries()) {
      for (const [j, p2] of ALL_STATEMENTS.entries()) {
        const left = truth.filter((t) => t[i] === true && t[j] === true);
        for (const [k, c] of ALL_STATEMENTS.entries()) {
          const outcomes = new Set(left.map((t) => t[k] === true));
          const want: V | 'none' = outcomes.size === 0 ? 'none' : verdictOf(outcomes);
          let got: V | 'none';
          try {
            got = verdictByModels([p1, p2], c);
          } catch (e) {
            expect(e).toBeInstanceOf(RangeError);
            got = 'none';
          }
          if (got !== want) disagree.push(`${asTriple(p1).join()} ${asTriple(p2).join()} ⊢ ${asTriple(c).join()}: ${got}, not ${want}`);
        }
      }
    }
    expect(disagree.slice(0, 5)).toEqual([]);
  });

  it('throws RangeError when no model satisfies the statements', () => {
    expect(() => verdictByModels([{ q: 'all', x: 'A', y: 'B' }, { q: 'none', x: 'A', y: 'B' }], { q: 'some', x: 'A', y: 'C' })).toThrow(RangeError);
  });
});

const VARS4 = ['X', 'Y', 'Z', 'W'] as const;
const orderStatement = (vars: readonly (typeof VARS4)[number][]): fc.Arbitrary<OrderStatement> =>
  fc
    .tuple(fc.constantFrom(...vars), fc.constantFrom('>' as const, '<' as const, '=' as const), fc.constantFrom(...vars))
    .filter(([a, , b]) => a !== b)
    .map(([a, rel, b]) => ({ a, rel, b }));

describe('verdictByOrders', () => {
  it('agrees with this file’s enumeration on every two statements and every conclusion over three objects', () => {
    const three = VARS4.slice(0, 3);
    const statements = three.flatMap((a) => three.filter((b) => b !== a).flatMap((b) => (['>', '<', '='] as const).map((rel) => ({ a, rel, b }))));
    const disagree: string[] = [];
    for (const p1 of statements) {
      for (const p2 of statements) {
        for (const c of statements) {
          let want: V | 'none';
          try {
            // Three objects even when the statements name two: the third stands anywhere.
            want = orderVerdict([asOrder(p1), asOrder(p2), ['X', '=', 'X'], ['Y', '=', 'Y'], ['Z', '=', 'Z']], asOrder(c));
          } catch {
            want = 'none';
          }
          let got: V | 'none';
          try {
            got = verdictByOrders([p1, p2], c, 3);
          } catch (e) {
            expect(e).toBeInstanceOf(RangeError);
            got = 'none';
          }
          if (got !== want) disagree.push(`${asOrder(p1).join('')} ${asOrder(p2).join('')} ⊢ ${asOrder(c).join('')}: ${got}, not ${want}`);
        }
      }
    }
    expect(disagree.slice(0, 5)).toEqual([]);
  });

  it('agrees with it on three statements over four objects (1000 runs)', () => {
    fc.assert(
      fc.property(fc.array(orderStatement(VARS4), { minLength: 3, maxLength: 3 }), orderStatement(VARS4), (premises, c) => {
        const all = VARS4.map((x): OS => [x, '=', x]);
        let want: V | 'none';
        try {
          want = orderVerdict([...premises.map(asOrder), ...all], asOrder(c));
        } catch {
          want = 'none';
        }
        let got: V | 'none';
        try {
          got = verdictByOrders(premises, c, 4);
        } catch {
          got = 'none';
        }
        expect(got).toBe(want);
      }),
      { numRuns: 1000, seed: 20_261_128 },
    );
  });

  it('throws RangeError for statements no placing satisfies, for an object beyond n, and for n outside 2…4', () => {
    const gt = (a: OrderStatement['a'], b: OrderStatement['b']): OrderStatement => ({ a, rel: '>', b });
    expect(() => verdictByOrders([gt('X', 'Y'), gt('Y', 'X')], gt('X', 'Z'), 3)).toThrow(RangeError);
    expect(() => verdictByOrders([gt('X', 'Y')], gt('Z', 'W'), 3)).toThrow(RangeError);
    expect(() => verdictByOrders([gt('X', 'Y')], gt('X', 'Y'), 1)).toThrow(RangeError);
    expect(() => verdictByOrders([gt('X', 'Y')], gt('X', 'Y'), 5)).toThrow(RangeError);
    expect(() => verdictByOrders([gt('X', 'Y')], gt('X', 'Y'), 2.5)).toThrow(RangeError);
    expect(verdictByOrders([gt('X', 'Y')], gt('X', 'Y'), 2)).toBe('true');
  });
});

describe('helpers of the generator', () => {
  it('sameWords gives the «=» words of a kind and throws RangeError for the train, which has none', () => {
    expect(sameWords(ORDER_KINDS[1] as OrderKind)).toBe('весит столько же, сколько');
    expect(() => sameWords(ORDER_KINDS[3] as OrderKind)).toThrow(RangeError);
  });

  it('l_cat gives up (null) when no draw of three nouns fits 240 characters: an rng that always takes the last, longest nouns', () => {
    const last: Rng = { next: () => 0.999, int: (_min, max) => max, pick: (xs) => xs[xs.length - 1] as (typeof xs)[number], shuffle: (xs) => [...xs] };
    expect(HOBBY_NOUNS.slice(-3).map((n) => n.nomPl.length)).toEqual([13, 12, 12]);
    // The last verdict is «неопределённо»; at 1150 its nearest forms are U1, U3, U7, and the last of them, U7, has the note.
    expect(defOf('l_cat').build?.(last, 1150)).toBeNull();
  });

  it('firstFitting draws until a draw fits, at most `tries` times, and gives null when none did', () => {
    const rng = createRng(7);
    expect(firstFitting(rng, 50, (r) => r.int(1, 10), (x) => x === 10)).toBe(10);
    expect(firstFitting(rng, 5, (r) => r.int(1, 10), () => false)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The tasks: conditions read the text back

type Choice = Extract<TaskItem['prompt'], { kind: 'choice' }>;
function choiceOf(item: TaskItem): Choice {
  const { prompt } = item;
  if (prompt.kind !== 'choice') throw new Error(`a ${prompt.kind} prompt`);
  check(prompt.options.join('|') === OPTIONS.join('|'), () => `options ${prompt.options.join(' | ')}`);
  check(prompt.order.join() === '0,1,2', () => `order ${prompt.order.join()}: the three options are never shuffled`);
  return prompt;
}

/** The lines «1. …», «2. …»: numbered from 1 in order (Р8); the text after the number. */
function numbered(lines: readonly string[]): string[] {
  return lines.map((line, i) => {
    const prefix = `${String(i + 1)}. `;
    check(line.startsWith(prefix), () => `line ${String(i + 1)} is not numbered: «${line}»`);
    return line.slice(prefix.length);
  });
}

/** No word inside a sentence starts with a capital letter, except a single letter (А, Б, В, Г): no names (§12.2). */
function noCapitals(strings: readonly string[]): void {
  for (const s of strings) {
    for (const sentence of s.split(/(?<=[.!?])\s+/)) {
      for (const word of sentence.split(' ').slice(1)) {
        const bare = word.replace(/[^\p{L}-]/gu, '');
        check(!/^\p{Lu}/u.test(bare) || bare.length === 1, () => `a capitalised word «${word}» inside «${sentence}»`);
      }
    }
  }
}

/** Common to the three kinds: the prompt, the stem by the number of statements, the answer, the two solution lines. */
function commonConditions(item: TaskItem, statements: number, why: string, verdictFromText: V): string[] {
  const prompt = choiceOf(item);
  check(prompt.stem === STEM[statements], () => `stem «${prompt.stem}» for ${String(statements)} statements`);
  check(item.answer.kind === 'choice' && item.answer.options === 3, () => 'not a choice of three');
  check(item.answer.key === KEY[verdictFromText], () => `the key is not «${verdictFromText}», the verdict of the statements as written`);
  check(item.solution.length === 2, () => `${String(item.solution.length)} solution lines, not the explanation and the answer`);
  check(item.solution[0] === why, () => `the explanation «${String(item.solution[0])}» is not «${why}»`);
  check(item.solution[1] === `Ответ: ${showAnswer(item.answer, prompt)}.`, () => 'the answer line');
  noCapitals([prompt.stem, ...prompt.context, ...item.solution]);
  return [...prompt.context];
}

/** The form is the nearest to the target among the forms of its verdict (§3.6.1). */
function nearest(d: number, verdict: V, targetD: number, table: readonly { verdict: V; d: number }[]): void {
  const gap = Math.min(...table.filter((r) => r.verdict === verdict).map((r) => Math.abs(r.d - targetD)));
  check(Math.abs(d - targetD) === gap, () => `D ${String(d)} is not the nearest to ${String(targetD)} among the forms «${verdict}»`);
}

const nounOf = (nomPl: string): HobbyNoun => {
  const noun = HOBBY_NOUNS.find((n) => n.nomPl === nomPl);
  if (noun === undefined) throw new Error(`«${nomPl}» is not in HOBBY_NOUNS`);
  return noun;
};
/** The six orders of the groups in the frame, in this order: params.frame is the number of one. */
const FRAMES: readonly (readonly [G, G, G])[] = [
  ['A', 'B', 'C'],
  ['A', 'C', 'B'],
  ['B', 'A', 'C'],
  ['B', 'C', 'A'],
  ['C', 'A', 'B'],
  ['C', 'B', 'A'],
];
const NOTE = '„Некоторые“ — хотя бы один, а может, и все.';
const CAT_LINE: readonly [RegExp, Q, keyof HobbyNoun, keyof HobbyNoun][] = [
  [/^Все (\S+) — (\S+)\.$/, 'all', 'nomPl', 'nomPl'],
  [/^Ни один из (\S+) не (\S+)\.$/, 'none', 'genPl', 'nomSg'],
  [/^Некоторые (\S+) — не (\S+)\.$/, 'someNot', 'nomPl', 'nomPl'],
  [/^Некоторые (\S+) — (\S+)\.$/, 'some', 'nomPl', 'nomPl'],
];
/** A statement read back from its sentence: which template, which groups in which forms (the agreement too). */
function readCat(sentence: string, nouns: Nouns): S {
  for (const [pattern, q, xForm, yForm] of CAT_LINE) {
    const m = pattern.exec(sentence);
    if (m === null) continue;
    const role = (form: keyof HobbyNoun, word: string | undefined): G => {
      const g = GROUPS.find((k) => nouns[k][form] === word);
      if (g === undefined) throw new Error(`«${String(word)}» is not the ${form} of a group in «${sentence}»`);
      return g;
    };
    return [q, role(xForm, m[1]), role(yForm, m[2])];
  }
  throw new Error(`not a statement of §3.6.1: «${sentence}»`);
}

function catConditions(item: TaskItem): void {
  const p = item.params;
  const name = str(p, 'form');
  const row = catRow(name);
  check(num(p, 'stage') === CAT_NAMES.indexOf(name), () => `stage ${String(p['stage'])} is not the row of ${name}`);
  const nouns: Nouns = { A: nounOf(str(p, 'a')), B: nounOf(str(p, 'b')), C: nounOf(str(p, 'c')) };
  check(new Set(Object.values(nouns)).size === 3, () => 'the three nouns are not different');
  const swap = num(p, 'swap');
  check(swap === 0 || swap === 1, () => `swap ${String(swap)}`);
  const order = FRAMES[num(p, 'frame')];
  if (order === undefined) throw new Error(`frame ${String(p['frame'])}`);
  nearest(row.d, row.verdict, item.targetD, Object.values(CAT));
  const lines = numbered(choiceOf(item).context.slice(1));
  check(lines.length === 3, () => `${String(lines.length)} numbered lines`);
  const read = lines.map((line) => readCat(line, nouns));
  const verdict = catVerdict(read.slice(0, 2), read[2] as S);
  const context = commonConditions(item, 2, row.why(nouns), verdict);
  const premises = swap === 1 ? [row.p[1], row.p[0]] : [...row.p];
  check(JSON.stringify(read) === JSON.stringify([...premises, row.c]), () => `the statements read ${JSON.stringify(read)}, not form ${name}`);
  const some = lines.some((line) => /некоторые/i.test(line));
  const frame = `В одном посёлке есть ${nouns[order[0]].nomPl}, ${nouns[order[1]].nomPl} и ${nouns[order[2]].nomPl}.${some ? ` ${NOTE}` : ''}`;
  check(context[0] === frame, () => `the frame «${String(context[0])}» is not «${frame}»`);
  check(!lines.slice(0, 2).includes(lines[2] as string), () => 'the conclusion repeats a statement');
}

/** «Башня А выше, чем башня Б.», «Башня Б ниже, чем башня А.», «Ящик А весит столько же, сколько ящик Б.» */
function readOrder(sentence: string, kind: OrderKind): OS {
  const strict = new RegExp(`^${cap(kind.noun)} ([А-Г]) (${kind.more}|${kind.less}), чем ${kind.noun} ([А-Г])\\.$`).exec(sentence);
  if (strict !== null) return [strict[1] as string, strict[2] === kind.more ? '>' : '<', strict[3] as string];
  const same = kind.same === null ? null : new RegExp(`^${cap(kind.noun)} ([А-Г]) ${kind.same} ${kind.noun} ([А-Г])\\.$`).exec(sentence);
  if (same !== null) return [same[1] as string, '=', same[2] as string];
  throw new Error(`not a comparison of ${kind.plural}: «${sentence}»`);
}
const flipped = ([a, rel, b]: OS): OS => [b, rel === '>' ? '<' : rel === '<' ? '>' : '=', a];
const pair = (x: string, y: string): string => [x, y].sort().join(' и ');

function orderWhy(name: string, row: OrderRow, letter: (v: string) => string, kind: OrderKind): string {
  const lettered = row.p.map(([a, rel, b]): OS => [letter(a), rel, letter(b)]);
  if (row.verdict === 'true') return `Выстрой по порядку: ${String(onlyOrder(lettered))}.`;
  if (row.verdict === 'false') return `По порядку выходит иначе: ${String(onlyOrder(lettered))}.`;
  const plural = cap(kind.plural);
  if (name === 'O5') return `${plural} ${pair(letter('Y'), letter('Z'))} сравнивали только с ${letter('X')}, но не друг с другом.`;
  if (name === 'O6') return `${plural} ${pair(letter('X'), letter('Z'))} сравнивали только с ${letter('Y')}, но не друг с другом.`;
  return `${plural} ${pair(letter('X'), letter('W'))} не сравнивали друг с другом, а ${letter('W')} сравнивали только с ${letter('Z')}.`;
}

function orderConditions(item: TaskItem): void {
  const p = item.params;
  const name = str(p, 'form');
  const row = orderRow(name);
  check(num(p, 'stage') === ORDER_NAMES.indexOf(name), () => `stage ${String(p['stage'])} is not the row of ${name}`);
  const kind = ORDER_KINDS[num(p, 'wrap')];
  if (kind === undefined) throw new Error(`wrap ${String(p['wrap'])}`);
  const withEqual = [...row.p, row.c].some(([, rel]) => rel === '=');
  check(!withEqual || kind.noun !== 'поезд', () => `«поезд» in form ${name} with «=»`);
  const vars = namesOf([...row.p, row.c]);
  const letters = vars.map((v) => str(p, v.toLowerCase()));
  check([...letters].sort().join('') === 'АБВГ'.slice(0, vars.length), () => `letters ${letters.join()} are not ${'АБВГ'.slice(0, vars.length)}`);
  const letter = (v: string): string => str(p, v.toLowerCase());
  const flip = num(p, 'flip');
  check(flip === 0 || flip === 1, () => `flip ${String(flip)}`);
  nearest(row.d, row.verdict, item.targetD, Object.values(ORDER));
  const lines = numbered(choiceOf(item).context);
  const read = lines.map((line) => readOrder(line, kind));
  const verdict = orderVerdict(read.slice(0, -1), read.at(-1) as OS);
  commonConditions(item, row.p.length, orderWhy(name, row, letter, kind), verdict);
  const written = [...row.p, row.c].map(([a, rel, b]): OS => [letter(a), rel, letter(b)]).map((s) => (flip === 1 ? flipped(s) : s));
  check(JSON.stringify(read) === JSON.stringify(written), () => `the statements read ${JSON.stringify(read)}, not form ${name} written with flip ${String(flip)}`);
  check(!lines.slice(0, -1).includes(lines.at(-1) as string), () => 'the conclusion repeats a statement');
}

function readRel(sentence: string, verb: string): RS {
  const m = new RegExp(`^Сосед ([АБВ]) (не )?${verb} соседу ([АБВ])\\.$`).exec(sentence);
  if (m === null) throw new Error(`not «Сосед … ${verb} соседу …»: «${sentence}»`);
  return [m[1] as string, m[3] as string, m[2] === undefined];
}
function relWhy(name: string, letter: (v: string) => string): string {
  const said = `Сказано только про соседей ${letter('X')} и ${letter('Y')} и про ${letter('Y')} и ${letter('Z')}.`;
  if (name === 'R1' || name === 'R2') return `${said} Про ${letter('X')} и ${letter('Z')} — ничего.`;
  if (name === 'R3') return `${said} Обратного не сказано.`;
  return name === 'R4' ? 'Это прямо противоречит второму утверждению.' : 'Это просто первое утверждение.';
}

function relConditions(item: TaskItem): void {
  const p = item.params;
  const name = str(p, 'form');
  const row = relRow(name);
  check(num(p, 'stage') === REL_NAMES.indexOf(name), () => `stage ${String(p['stage'])} is not the row of ${name}`);
  const verb = REL_VERBS[num(p, 'wrap')];
  if (verb === undefined) throw new Error(`wrap ${String(p['wrap'])}`);
  const letter = (v: string): string => str(p, v.toLowerCase());
  check([letter('X'), letter('Y'), letter('Z')].sort().join('') === 'АБВ', () => 'the letters are not А, Б, В');
  nearest(row.d, row.verdict, item.targetD, Object.values(REL));
  const lines = numbered(choiceOf(item).context);
  const read = lines.map((line) => readRel(line, verb.yes));
  check(lines.every((line) => line.includes(` ${verb.no} `) || !line.includes(' не ')), () => 'a negation that is not the verb’s');
  const verdict = relVerdict(read.slice(0, 2), read[2] as RS);
  commonConditions(item, 2, relWhy(name, letter), verdict);
  const written = [...REL_PREMISES, row.c].map(([a, b, yes]): RS => [letter(a), letter(b), yes]);
  check(JSON.stringify(read) === JSON.stringify(written), () => `the statements read ${JSON.stringify(read)}, not form ${name}`);
  const repeats = lines.slice(0, 2).includes(lines[2] as string);
  check(repeats === (name === 'R5'), () => (repeats ? 'the conclusion repeats a statement outside R5' : 'R5 does not repeat the first statement'));
}

// ---------------------------------------------------------------------------------------------------------------
// The patterns on the kit

const byForm = (names: readonly string[]): Record<string, (item: TaskItem) => boolean> =>
  Object.fromEntries(names.map((name) => [`form ${name}`, (item: TaskItem) => item.params['form'] === name]));
const byVerdict: Record<string, (item: TaskItem) => boolean> = Object.fromEntries(
  VERDICTS.map((v) => [`verdict «${v}»`, (item: TaskItem) => item.answer.kind === 'choice' && item.answer.key === KEY[v]]),
);
const frameOrder = (item: TaskItem): string => {
  const prompt = item.prompt;
  if (prompt.kind !== 'choice') return '';
  const frame = prompt.context[0] ?? '';
  const at = (key: string): number => frame.indexOf(` ${str(item.params, key)}`);
  return ['a', 'b', 'c'].sort((x, y) => at(x) - at(y)).join('').toUpperCase();
};

/**
 * The stages a target selects (Р3 at the scale of a form, §3.6.1): each verdict brings its nearest forms, and
 * generateTask keeps only candidates with D in [targetD − 150; targetD + 50] (TASK_WINDOW). Every form appears at some
 * target; at each target listed, every form that can come up there is listed.
 */
const CAT_CHECKS: PatternChecks = {
  stages: [
    { stage: 0, target: 950 }, // C1 only: the forms «неверно» and «неопределённо» are above the window
    ...[1, 2, 8].map((stage) => ({ stage, target: 1050 })), // C2, C3, F1
    ...[1, 2, 3, 6, 11].map((stage) => ({ stage, target: 1100 })), // C2, C3 and C4, C7 at equal distance; F4
    ...[3, 6, 9, 10, 14, 16, 20].map((stage) => ({ stage, target: 1150 })), // C4, C7; F2, F3; U1, U3, U7
    ...[4, 5, 7, 12, 13, 17, 18].map((stage) => ({ stage, target: 1250 })), // C6 and C5, C8; F5 and F6; U4, U5
    ...[4, 7, 13, 15, 19, 22].map((stage) => ({ stage, target: 1300 })), // C5, C8; F6; U2, U6, U9
    ...[4, 7, 13, 21].map((stage) => ({ stage, target: 1350 })), // C5, C8; F6; U8
  ],
  reference: { models: (p) => ({ key: KEY[catVerdict(catRow(str(p, 'form')).p, catRow(str(p, 'form')).c)] }) },
  conditions: catConditions,
  difficulty: (p) => catRow(str(p, 'form')).d,
  limitMs: () => 30_000,
  mustSee: {
    ...byForm(CAT_NAMES),
    ...byVerdict,
    'the two statements in the table order': (item) => item.params['swap'] === 0,
    'the two statements swapped': (item) => item.params['swap'] === 1,
    ...Object.fromEntries(FRAMES.map((f) => [`the frame names the groups ${f.join('')}`, (item: TaskItem) => frameOrder(item) === f.join('')])),
  },
};

const ORDER_CHECKS: PatternChecks = {
  stages: [
    ...[0, 1].map((stage) => ({ stage, target: 850 })), // O1; O2 (the forms «неопределённо» are above the window)
    ...[10, 1].map((stage) => ({ stage, target: 900 })), // O11; O2
    ...[3, 2].map((stage) => ({ stage, target: 950 })), // O4; O3
    ...[6, 2, 4, 5].map((stage) => ({ stage, target: 1000 })), // O7; O3; O5, O6
    ...[7, 8, 4, 5].map((stage) => ({ stage, target: 1050 })), // O8; O9; O5, O6
    ...[7, 8, 9].map((stage) => ({ stage, target: 1200 })), // O8; O9; O10
  ],
  reference: { orders: (p) => ({ key: KEY[orderVerdict(orderRow(str(p, 'form')).p, orderRow(str(p, 'form')).c)] }) },
  conditions: orderConditions,
  difficulty: (p) => orderRow(str(p, 'form')).d,
  limitMs: () => 25_000,
  // The four objects of the table are the wrappers (params.wrap): all of them come up.
  wraps: 4,
  mustSee: {
    ...byForm(ORDER_NAMES),
    ...byVerdict,
    'the words «выше», «тяжелее» … with the objects in the order of the form': (item) => item.params['flip'] === 0,
    'the words «ниже», «легче» … with the objects the other way round': (item) => item.params['flip'] === 1,
  },
};

const REL_CHECKS: PatternChecks = {
  stages: [
    ...[4, 3, 0].map((stage) => ({ stage, target: 1050 })), // R5, R4, R1: the only target with all three verdicts
    ...[1, 2].map((stage) => ({ stage, target: 1150 })), // R2, R3: R5 and R4 are below the window
  ],
  reference: { relations: (p) => ({ key: KEY[relVerdict(REL_PREMISES, relRow(str(p, 'form')).c)] }) },
  conditions: relConditions,
  difficulty: (p) => relRow(str(p, 'form')).d,
  limitMs: () => 25_000,
  // The four verbs of REL_VERBS are the wrappers (params.wrap): all of them come up.
  wraps: 4,
  // Each form has 24 tasks: 4 verbs × 6 orders of the letters А, Б, В (§3.6.3).
  smallStage: { 0: 24, 1: 24, 2: 24, 3: 24, 4: 24 },
  mustSee: { ...byForm(REL_NAMES), ...byVerdict },
};

describePattern('l_cat', CAT_CHECKS);
describePattern('l_order', ORDER_CHECKS);
describePattern('l_rel', REL_CHECKS);

// ---------------------------------------------------------------------------------------------------------------
// The verdict is drawn equally

const IDS = ['l_cat', 'l_order', 'l_rel'] as const;
type Id = (typeof IDS)[number];
const defOf = (id: Id): PatternDef => DEFS[id];
const verdictKey = (answer: TaskItem['answer']): number => (answer.kind === 'choice' ? answer.key : -1);

/** The targets where every verdict has its nearest form inside the window, so generateTask keeps the draw. */
const BALANCED: Readonly<Record<Id, readonly number[]>> = { l_cat: [1150, 1200, 1250, 1300, 1350], l_order: [1000, 1050, 1100, 1150, 1200], l_rel: [1050] };

describe('the verdict is drawn equally (§3.6.1, L-R23)', () => {
  it.each(IDS)('%s: build draws each verdict in 28–39 % of 1000 drafts at targets over [dMin; dMax]', (id) => {
    const def = defOf(id);
    const build = def.build;
    if (build === null) throw new Error('no build');
    const counts = [0, 0, 0];
    for (let i = 0; i < 1000; i++) {
      const targetD = createRng(deriveSeed(i, 'target')).int(def.dMin, def.dMax);
      const draft = build(createRng(deriveSeed(i, `balance:${id}`)), targetD);
      if (draft === null) throw new Error('a draft was rejected');
      counts[verdictKey(draft.answer)] = (counts[verdictKey(draft.answer)] ?? 0) + 1;
    }
    for (const c of counts) expect(c).toBeGreaterThanOrEqual(280);
    for (const c of counts) expect(c).toBeLessThanOrEqual(390);
  });

  it.each(IDS)('%s: generateTask keeps the draw where every verdict has a form in the window: 28–39 % of 1000 tasks each', (id) => {
    for (const targetD of BALANCED[id]) {
      const counts = [0, 0, 0];
      for (let seed = 1; seed <= 1000; seed++) {
        const key = verdictKey(generateTask(id, seed, targetD).answer);
        counts[key] = (counts[key] ?? 0) + 1;
      }
      for (const c of counts) expect(c, `${id} at ${String(targetD)}: ${counts.join(' / ')}`).toBeGreaterThanOrEqual(280);
      for (const c of counts) expect(c, `${id} at ${String(targetD)}: ${counts.join(' / ')}`).toBeLessThanOrEqual(390);
    }
  });

  it('l_cat: the swap of the statements and the order of the frame do not depend on the verdict', () => {
    const swaps = new Map<number, number[]>();
    for (let seed = 1; seed <= 3000; seed++) {
      const item = generateTask('l_cat', seed, 1250);
      const key = verdictKey(item.answer);
      const row = swaps.get(key) ?? [0, 0];
      row[num(item.params, 'swap')] = (row[num(item.params, 'swap')] ?? 0) + 1;
      swaps.set(key, row);
    }
    for (const [, [kept = 0, swapped = 0]] of swaps) expect(Math.abs(kept - swapped) / (kept + swapped)).toBeLessThan(0.1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// One task of each form, word for word (seed fixed, targetD = the D of the form): read and decided by hand

const D_OF: Readonly<Record<Id, (name: string) => number>> = { l_cat: (n) => catRow(n).d, l_order: (n) => orderRow(n).d, l_rel: (n) => relRow(n).d };
const EXAMPLES: readonly { id: Id; form: string; seed: number; text: readonly string[]; solution: readonly string[] }[] = [
  { id: 'l_cat', form: 'C1', seed: 1, text: ['В одном посёлке есть дзюдоисты, краеведы и пловцы.', '1. Все дзюдоисты — пловцы.', '2. Все пловцы — краеведы.', '3. Все дзюдоисты — краеведы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все дзюдоисты входят в число пловцов, а все пловцы — в число краеведов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C2', seed: 1, text: ['В одном посёлке есть дзюдоисты, краеведы и пловцы.', '1. Все дзюдоисты — пловцы.', '2. Ни один из пловцов не краевед.', '3. Ни один из дзюдоистов не краевед.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все дзюдоисты — среди пловцов, а среди пловцов нет ни одного из краеведов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C3', seed: 2, text: ['В одном посёлке есть бегуны, киноманы и самбисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Все бегуны — самбисты.', '2. Некоторые киноманы — бегуны.', '3. Некоторые киноманы — самбисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те киноманы, что входят в число бегунов, входят и в число самбистов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C4', seed: 1, text: ['В одном посёлке есть охотники, геймеры и бегуны. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые охотники — бегуны.', '2. Ни один из бегунов не геймер.', '3. Некоторые охотники — не геймеры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те охотники, что входят в число бегунов, в число геймеров входить не могут.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C5', seed: 1, text: ['В одном посёлке есть дзюдоисты, краеведы и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все пловцы — дзюдоисты.', '2. Все пловцы — краеведы.', '3. Некоторые дзюдоисты — краеведы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Каждый из пловцов — и дзюдоист, и краевед сразу.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C6', seed: 1, text: ['В одном посёлке есть дзюдоисты, краеведы и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все дзюдоисты — пловцы.', '2. Все пловцы — краеведы.', '3. Некоторые дзюдоисты — краеведы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все дзюдоисты входят в число краеведов, значит, некоторые — тем более.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C7', seed: 3, text: ['В одном посёлке есть яхтсмены, садоводы и барабанщики.', '1. Все яхтсмены — садоводы.', '2. Ни один из барабанщиков не садовод.', '3. Ни один из яхтсменов не барабанщик.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все яхтсмены — среди садоводов, а из барабанщиков там никого нет.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C8', seed: 3, text: ['В одном посёлке есть баянисты, пловцы и гребцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все баянисты — пловцы.', '2. Все пловцы — гребцы.', '3. Некоторые гребцы — баянисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все баянисты входят в число гребцов: эти люди и есть гребцы, которые баянисты.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'F1', seed: 4, text: ['В одном посёлке есть скалолазы, грибники и пловцы.', '1. Все грибники — скалолазы.', '2. Все пловцы — грибники.', '3. Ни один из пловцов не скалолаз.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Наоборот: все пловцы входят в число скалолазов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F2', seed: 10, text: ['В одном посёлке есть кофеманы, самбисты и фигуристы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все фигуристы — кофеманы.', '2. Все кофеманы — самбисты.', '3. Некоторые фигуристы — не самбисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все фигуристы входят в число самбистов, исключений нет.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F3', seed: 4, text: ['В одном посёлке есть скалолазы, грибники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Ни один из грибников не скалолаз.', '2. Все пловцы — грибники.', '3. Некоторые пловцы — скалолазы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Ни один из пловцов не может входить в число скалолазов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F4', seed: 4, text: ['В одном посёлке есть скалолазы, грибники и пловцы.', '1. Ни один из грибников не скалолаз.', '2. Все пловцы — грибники.', '3. Все пловцы — скалолазы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Ни один из пловцов не входит в число скалолазов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F5', seed: 4, text: ['В одном посёлке есть скалолазы, грибники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все грибники — скалолазы.', '2. Некоторые пловцы — грибники.', '3. Ни один из пловцов не скалолаз.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Некоторые пловцы точно входят в число скалолазов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F6', seed: 4, text: ['В одном посёлке есть скалолазы, грибники и пловцы.', '1. Все грибники — скалолазы.', '2. Все грибники — пловцы.', '3. Ни один из пловцов не скалолаз.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Каждый из грибников — и пловец, и скалолаз.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'U1', seed: 5, text: ['В одном посёлке есть боксёры, шахматисты и собаководы.', '1. Все боксёры — собаководы.', '2. Все шахматисты — собаководы.', '3. Все шахматисты — боксёры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Обе группы входят в число собаководов, но друг о друге ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U2', seed: 5, text: ['В одном посёлке есть парашютисты, охотники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все парашютисты — пловцы.', '2. Все охотники — пловцы.', '3. Некоторые охотники — парашютисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Обе группы входят в число пловцов, но друг о друге ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U3', seed: 62, text: ['В одном посёлке есть самбисты, хористы и полуночники.', '1. Все полуночники — хористы.', '2. Все хористы — самбисты.', '3. Все самбисты — полуночники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все полуночники входят в число самбистов, но среди самбистов могут быть и другие.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U4', seed: 5, text: ['В одном посёлке есть бегуны, дзюдоисты и лыжники. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые лыжники — бегуны.', '2. Некоторые дзюдоисты — лыжники.', '3. Некоторые дзюдоисты — бегуны.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это могут быть разные лыжники.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U5', seed: 2, text: ['В одном посёлке есть пловцы, книголюбы и рыболовы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все книголюбы — пловцы.', '2. Некоторые пловцы — рыболовы.', '3. Некоторые книголюбы — рыболовы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Рыболовы могут оказаться среди тех пловцов, которые не книголюбы.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U6', seed: 62, text: ['В одном посёлке есть самбисты, хористы и полуночники.', '1. Ни один из полуночников не хорист.', '2. Ни один из хористов не самбист.', '3. Ни один из полуночников не самбист.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['О связи полуночников и самбистов не сказано ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U7', seed: 2, text: ['В одном посёлке есть рыболовы, собаководы и геймеры. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые собаководы — рыболовы.', '2. Все рыболовы — геймеры.', '3. Все собаководы — геймеры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про остальных собаководов ничего не известно.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U8', seed: 2, text: ['В одном посёлке есть рыболовы, собаководы и геймеры.', '1. Все собаководы — рыболовы.', '2. Ни один из геймеров не собаковод.', '3. Ни один из геймеров не рыболов.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Среди рыболовов могут быть люди, которые не собаководы; среди них могут быть геймеры.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U9', seed: 2, text: ['В одном посёлке есть пловцы, книголюбы и рыболовы. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые книголюбы — пловцы.', '2. Все пловцы — рыболовы.', '3. Некоторые книголюбы — не рыболовы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Остальные книголюбы могут тоже входить в число рыболовов, а могут и нет.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O1', seed: 1, text: ['1. Башня В выше, чем башня Б.', '2. Башня Б выше, чем башня А.', '3. Башня В выше, чем башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: В > Б > А.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O2', seed: 4, text: ['1. Верёвка Б длиннее, чем верёвка А.', '2. Верёвка А длиннее, чем верёвка В.', '3. Верёвка В длиннее, чем верёвка Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['По порядку выходит иначе: Б > А > В.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O3', seed: 4, text: ['1. Верёвка Б длиннее, чем верёвка А.', '2. Верёвка А длиннее, чем верёвка В.', '3. Верёвка Б такой же длины, как верёвка В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['По порядку выходит иначе: Б > А > В.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O4', seed: 1, text: ['1. Башня В такой же высоты, как башня Б.', '2. Башня Б ниже, чем башня А.', '3. Башня В ниже, чем башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: А > Б = В.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O5', seed: 5, text: ['1. Поезд Б медленнее, чем поезд А.', '2. Поезд В медленнее, чем поезд А.', '3. Поезд В медленнее, чем поезд Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Поезда Б и В сравнивали только с А, но не друг с другом.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O6', seed: 2, text: ['1. Ящик А тяжелее, чем ящик В.', '2. Ящик Б тяжелее, чем ящик В.', '3. Ящик А тяжелее, чем ящик Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Ящики А и Б сравнивали только с В, но не друг с другом.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O7', seed: 1, text: ['1. Башня В выше, чем башня Б.', '2. Башня А ниже, чем башня Б.', '3. Башня В выше, чем башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: В > Б > А.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O8', seed: 1, text: ['1. Башня Г выше, чем башня А.', '2. Башня А выше, чем башня В.', '3. Башня В выше, чем башня Б.', '4. Башня Г выше, чем башня Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Выстрой по порядку: Г > А > В > Б.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O9', seed: 4, text: ['1. Верёвка В короче, чем верёвка Б.', '2. Верёвка А короче, чем верёвка В.', '3. Верёвка Г короче, чем верёвка А.', '4. Верёвка В короче, чем верёвка Г.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['По порядку выходит иначе: Б > В > А > Г.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O10', seed: 2, text: ['1. Ящик Г тяжелее, чем ящик А.', '2. Ящик А тяжелее, чем ящик В.', '3. Ящик Б тяжелее, чем ящик В.', '4. Ящик Г тяжелее, чем ящик Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Ящики Б и Г не сравнивали друг с другом, а Б сравнивали только с В.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O11', seed: 1, text: ['1. Башня В такой же высоты, как башня Б.', '2. Башня А такой же высоты, как башня Б.', '3. Башня В такой же высоты, как башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: А = Б = В.', 'Ответ: верно.'] },
  { id: 'l_rel', form: 'R1', seed: 1, text: ['1. Сосед В одолжил книгу соседу Б.', '2. Сосед Б одолжил книгу соседу А.', '3. Сосед В одолжил книгу соседу А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и Б и про Б и А. Про В и А — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R2', seed: 3, text: ['1. Сосед В написал соседу А.', '2. Сосед А написал соседу Б.', '3. Сосед В не написал соседу Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и А и про А и Б. Про В и Б — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R3', seed: 1, text: ['1. Сосед В одолжил книгу соседу Б.', '2. Сосед Б одолжил книгу соседу А.', '3. Сосед Б одолжил книгу соседу В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и Б и про Б и А. Обратного не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R4', seed: 4, text: ['1. Сосед Б помог соседу А.', '2. Сосед А помог соседу В.', '3. Сосед А не помог соседу В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это прямо противоречит второму утверждению.', 'Ответ: неверно.'] },
  { id: 'l_rel', form: 'R5', seed: 1, text: ['1. Сосед В позвонил соседу Б.', '2. Сосед Б позвонил соседу А.', '3. Сосед В позвонил соседу Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это просто первое утверждение.', 'Ответ: верно.'] },
];

describe('one task of each form, word for word', () => {
  it('covers the 39 forms', () => {
    expect(EXAMPLES.map((e) => e.form)).toEqual([...CAT_NAMES, ...ORDER_NAMES, ...REL_NAMES]);
  });

  it.each(EXAMPLES)('$id $form, seed $seed: the lines, the question and the solution', ({ id, form, seed, text, solution }) => {
    const item = generateTask(id, seed, D_OF[id](form));
    expect(item.params['form']).toBe(form);
    const prompt = choiceOf(item);
    expect([...prompt.context, prompt.stem]).toEqual(text);
    expect(item.solution).toEqual(solution);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// For the report (LIST=1): 10 tasks per form, the verdict by surface features and by target

const FORMS_OF: Readonly<Record<Id, readonly string[]>> = { l_cat: CAT_NAMES, l_order: ORDER_NAMES, l_rel: REL_NAMES };
const lineOf = (item: TaskItem): string => {
  const prompt = choiceOf(item);
  const head = `[${item.pattern} · ${String(item.params['form'])} · D ${String(item.difficulty)} · ${String(item.baseLimitMs / 1000)} с · seed ${String(item.seed)}]`;
  return `${head} ${[...prompt.context, prompt.stem].join(' / ')} → ${showAnswer(item.answer, prompt)} ｜ ${item.solution.join(' / ')}`;
};
const conclusionOf = (item: TaskItem): string => (choiceOf(item).context.at(-1) ?? '').replace(/^\d+\. /, '');
const catShape = (sentence: string): string =>
  sentence.startsWith('Все ') ? 'Все' : sentence.startsWith('Ни ') ? 'Ни' : sentence.includes(' — не ') ? 'НекНе' : 'Нек';
const share = (n: number, total: number): string => (total === 0 ? '—' : `${String(Math.round((100 * n) / total))} %`);

function table(title: string, items: readonly TaskItem[], feature: (item: TaskItem) => string): string {
  const rows = new Map<string, number[]>();
  for (const item of items) {
    const row = rows.get(feature(item)) ?? [0, 0, 0];
    row[verdictKey(item.answer)] = (row[verdictKey(item.answer)] ?? 0) + 1;
    rows.set(feature(item), row);
  }
  const lines = [`| ${title} | n | верно | неверно | неопределённо |`, '|---|---|---|---|---|'];
  for (const [value, [t = 0, f = 0, u = 0]] of [...rows].sort(([a], [b]) => a.localeCompare(b))) {
    const n = t + f + u;
    lines.push(`| ${value} | ${String(n)} | ${String(t)} (${share(t, n)}) | ${String(f)} (${share(f, n)}) | ${String(u)} (${share(u, n)}) |`);
  }
  return lines.join('\n');
}

const FEATURES: Readonly<Record<Id, readonly [string, (item: TaskItem) => string][]>> = {
  l_cat: [
    ['всего', () => 'все задания'],
    ['в выводе «некоторые»', (item) => (/некоторые/i.test(conclusionOf(item)) ? 'да' : 'нет')],
    ['вывод отрицательный («ни один», «— не»)', (item) => (/^Ни | — не /.test(conclusionOf(item)) ? 'да' : 'нет')],
    ['число утверждений', () => '2'],
    ['форма вывода', (item) => catShape(conclusionOf(item))],
    ['«некоторые» в задании (пояснение в рамке)', (item) => (choiceOf(item).context[0]?.includes('„Некоторые“') === true ? 'да' : 'нет')],
    ['утверждения переставлены', (item) => String(item.params['swap'])],
    ['порядок групп в рамке', frameOrder],
    ['средняя длина трёх существительных', (item) => {
      const mean = (['a', 'b', 'c'] as const).reduce((s, k) => s + str(item.params, k).length, 0) / 3;
      return mean < 8 ? 'до 8' : mean < 9.5 ? '8–9,4' : 'от 9,5';
    }],
  ],
  l_order: [
    ['всего', () => 'все задания'],
    ['число утверждений', (item) => String(choiceOf(item).context.length - 1)],
    ['«=» в выводе', (item) => (/столько же|такой же/.test(conclusionOf(item)) ? 'да' : 'нет')],
    ['«=» в утверждениях', (item) => (choiceOf(item).context.slice(0, -1).some((l) => /столько же|такой же/.test(l)) ? 'да' : 'нет')],
    ['предмет', (item) => ORDER_KINDS[num(item.params, 'wrap')]?.noun ?? '?'],
    ['слова «ниже, легче…» (переворот)', (item) => String(item.params['flip'])],
  ],
  l_rel: [
    ['всего', () => 'все задания'],
    ['вывод отрицательный', (item) => (conclusionOf(item).includes(' не ') ? 'да' : 'нет')],
    ['вывод дословно повторяет утверждение', (item) => (choiceOf(item).context.slice(0, 2).some((l) => l.slice(3) === conclusionOf(item)) ? 'да' : 'нет')],
    ['пара соседей в выводе', (item) => {
      const [, x = '', y = ''] = /Сосед (\S) .* соседу (\S)\./.exec(conclusionOf(item)) ?? [];
      const p = item.params;
      const pairOf = `${x}${y}`;
      if (pairOf === `${str(p, 'x')}${str(p, 'y')}` || pairOf === `${str(p, 'y')}${str(p, 'z')}`) return 'та же, что в утверждении';
      if (pairOf === `${str(p, 'y')}${str(p, 'x')}`) return 'обратная';
      return 'новая (X и Z)';
    }],
    ['глагол', (item) => REL_VERBS[num(item.params, 'wrap')]?.yes ?? '?'],
  ],
};

if (process.env.LIST) {
  describe('for the report (LIST=1)', () => {
    it.each(IDS)('%s: 10 tasks per form, at the D of the form', (id) => {
      const out: string[] = [`${id}: 10 заданий на форму, targetD = D формы`];
      for (const name of FORMS_OF[id]) {
        out.push(`${name}:`);
        let found = 0;
        for (let seed = 1; found < 10 && seed < 5000; seed++) {
          const item = generateTask(id, seed, D_OF[id](name));
          if (item.params['form'] !== name) continue;
          out.push(lineOf(item));
          found += 1;
        }
      }
      process.stdout.write(`${out.join('\n')}\n\n`);
    });

    it.each(IDS)('%s: the verdict by surface features, 3000 tasks at targets over [dMin; dMax]', (id) => {
      const def = defOf(id);
      const items = Array.from({ length: 3000 }, (_, i) => generateTask(id, i + 1, createRng(deriveSeed(i + 1, 'cue-target')).int(def.dMin, def.dMax)));
      const out = [`${id}: 3000 заданий, targetD равномерно в [${String(def.dMin)}; ${String(def.dMax)}]`];
      for (const [title, feature] of FEATURES[id]) out.push('', table(title, items, feature));
      process.stdout.write(`${out.join('\n')}\n\n`);
    });

    it.each(IDS)('%s: the same, 3000 tasks at the targets where the three verdicts come equally', (id) => {
      const items = Array.from({ length: 3000 }, (_, i) => generateTask(id, i + 1, createRng(deriveSeed(i + 1, 'cue-target')).pick(BALANCED[id])));
      const out = [`${id}: 3000 заданий, targetD из ${BALANCED[id].join(', ')}`];
      for (const [title, feature] of FEATURES[id]) out.push('', table(title, items, feature));
      process.stdout.write(`${out.join('\n')}\n\n`);
    });

    it('the verdict by target: 600 tasks per target through generateTask', () => {
      const out = ['| targetD | l_cat в / н / ? | l_order в / н / ? | l_rel в / н / ? |', '|---|---|---|---|'];
      for (let targetD = 800; targetD <= 1400; targetD += 50) {
        const cells = IDS.map((id) => {
          const counts = [0, 0, 0];
          for (let seed = 1; seed <= 600; seed++) {
            const key = verdictKey(generateTask(id, seed, targetD).answer);
            counts[key] = (counts[key] ?? 0) + 1;
          }
          return counts.map((c) => share(c, 600)).join(' / ');
        });
        out.push(`| ${String(targetD)} | ${cells.join(' | ')} |`);
      }
      process.stdout.write(`${out.join('\n')}\n\n`);
    });
  });
}
