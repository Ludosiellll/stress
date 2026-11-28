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
import { createRng, deriveSeed } from '../../engine/rng';
import { showAnswer } from '../tasks/answer';
import { generateTask } from '../tasks/select';
import type { PatternDef, TaskItem } from '../tasks/types';
import { HOBBY_NOUNS, ORDER_KINDS, REL_VERBS, type HobbyNoun, type OrderKind } from './nouns';
import {
  CAT_FORMS,
  DEFS,
  formChances,
  ORDER_FORMS,
  REL_FORMS,
  CAT_TEXT_LIMIT,
  catBuild,
  catFits,
  firstFitting,
  sameWords,
  verdictByModels,
  verdictByOrders,
  type CatStatement,
  type OrderStatement,
  type RelStatement,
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
/**
 * The table of L-R31 (review-L11-findings.md), in its order. The slots of the explanations take the case the sentence
 * needs («среди {B.genPl}», «входят в число {B.genPl}»); C1, C2, C9, C4, C8, U3 and U8 are worded shorter than in the
 * findings so that every explanation fits 90 characters with any three nouns of the list.
 */
const BOTH_IN_B = ({ B }: Nouns): string => `Обе группы входят в число ${B.genPl}, но друг о друге ничего не сказано.`;
const NONE_OF_C_IN_B = ({ A, B, C }: Nouns): string => `Все ${A.nomPl} — среди ${B.genPl}, а среди ${B.genPl} нет ${C.genPl}.`;
const REST_OF_A = ({ A, B }: Nouns): string => `Про ${A.genPl}, которые не ${B.nomPl}, ничего не сказано.`;
const ONLY_NO_B_IN_C = ({ B, C }: Nouns): string => `Про ${C.genPl} известно только, что среди них нет ${B.genPl}.`;
const ANY_A_AMONG_C = ({ A, B, C }: Nouns): string => `Неизвестно, есть ли ${A.nomPl} среди тех ${C.genPl}, что ${B.nomPl}.`;
const CHAIN_ABC = ({ A, B, C }: Nouns): string => `Все ${A.nomPl} — среди ${B.genPl}, а все ${B.nomPl} — среди ${C.genPl}.`;
const C_AMONG_B_NOT_A = ({ A, B, C }: Nouns): string => `${cap(C.nomPl)} могут оказаться среди тех ${B.genPl}, которые не ${A.nomPl}.`;
/** L-R39: the trap «все A — B, все C — B ⇒ некоторые A — C?», named plainly. */
const BOTH_INSIDE_B = ({ A, B, C }: Nouns): string => `И ${A.nomPl}, и ${C.nomPl} — ${B.nomPl}, но это могут быть совсем разные люди.`;
const NOT_ONLY_A_IN_B = ({ A, B, C }: Nouns): string => `Среди ${B.genPl} могут быть не только ${A.nomPl}, но и ${C.nomPl}.`;
const CAT: Readonly<Record<string, CatRow>> = {
  C1: { p: [ALL('A', 'B'), ALL('B', 'C')], c: ALL('A', 'C'), verdict: 'true', d: 1050, why: CHAIN_ABC },
  C2: { p: [ALL('A', 'B'), NO('B', 'C')], c: NO('A', 'C'), verdict: 'true', d: 1050, why: NONE_OF_C_IN_B },
  C3: { p: [SOME('A', 'B'), ALL('B', 'C')], c: SOME('A', 'C'), verdict: 'true', d: 1050, why: ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, входят и в число ${C.genPl}.` },
  C9: { p: [ALL('A', 'B'), NO('B', 'C')], c: NO('C', 'A'), verdict: 'true', d: 1100, why: NONE_OF_C_IN_B },
  C10: { p: [ALL('A', 'B'), NO('B', 'C')], c: SOME_NOT('C', 'A'), verdict: 'true', d: 1100, why: ({ A, C }) => `Ни один из ${C.genPl} не входит в число ${A.genPl}, а ${C.nomPl} в посёлке есть.` },
  C4: { p: [SOME('A', 'B'), NO('B', 'C')], c: SOME_NOT('A', 'C'), verdict: 'true', d: 1150, why: ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, не могут быть среди ${C.genPl}.` },
  C7: { p: [ALL('A', 'B'), NO('C', 'B')], c: NO('A', 'C'), verdict: 'true', d: 1150, why: ({ A, B, C }) => `Все ${A.nomPl} — среди ${B.genPl}, а из ${C.genPl} там никого нет.` },
  C6: { p: [ALL('A', 'B'), ALL('B', 'C')], c: SOME('A', 'C'), verdict: 'true', d: 1200, why: ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}, значит, некоторые — тем более.` },
  C11: { p: [ALL('B', 'C'), ALL('A', 'B')], c: ALL('A', 'C'), verdict: 'true', d: 1250, why: CHAIN_ABC },
  C5: { p: [ALL('B', 'A'), ALL('B', 'C')], c: SOME('A', 'C'), verdict: 'true', d: 1300, why: ({ A, B, C }) => `Каждый из ${B.genPl} — и ${A.nomSg}, и ${C.nomSg} сразу.` },
  C8: { p: [ALL('A', 'B'), ALL('B', 'C')], c: SOME('C', 'A'), verdict: 'true', d: 1350, why: ({ A, C }) => `Все ${A.nomPl} — ${C.nomPl}: эти люди и есть ${C.nomPl}, которые ${A.nomPl}.` },
  F1: { p: [ALL('A', 'B'), ALL('B', 'C')], c: NO('A', 'C'), verdict: 'false', d: 1050, why: ({ A, C }) => `Наоборот: все ${A.nomPl} входят в число ${C.genPl}.` },
  F4: { p: [ALL('A', 'B'), NO('B', 'C')], c: ALL('A', 'C'), verdict: 'false', d: 1050, why: ({ A, C }) => `Ни один из ${A.genPl} не входит в число ${C.genPl}.` },
  F11: { p: [ALL('B', 'A'), SOME('B', 'C')], c: NO('C', 'A'), verdict: 'false', d: 1050, why: ({ A, B, C }) => `Те ${B.nomPl}, что входят в число ${C.genPl}, входят и в число ${A.genPl}.` },
  F9: { p: [ALL('A', 'B'), NO('B', 'C')], c: SOME('C', 'A'), verdict: 'false', d: 1100, why: ({ A, C }) => `Ни один из ${C.genPl} не может входить в число ${A.genPl}.` },
  F2: { p: [ALL('A', 'B'), ALL('B', 'C')], c: SOME_NOT('A', 'C'), verdict: 'false', d: 1150, why: ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}, исключений нет.` },
  F3: { p: [ALL('A', 'B'), NO('B', 'C')], c: SOME('A', 'C'), verdict: 'false', d: 1150, why: ({ A, C }) => `Ни один из ${A.genPl} не может входить в число ${C.genPl}.` },
  F7: { p: [SOME('A', 'B'), NO('B', 'C')], c: ALL('A', 'C'), verdict: 'false', d: 1150, why: ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, в число ${C.genPl} не входят.` },
  F5: { p: [SOME('A', 'B'), ALL('B', 'C')], c: NO('A', 'C'), verdict: 'false', d: 1200, why: ({ A, C }) => `Некоторые ${A.nomPl} точно входят в число ${C.genPl}.` },
  F8: { p: [NO('A', 'B'), ALL('C', 'B')], c: SOME('A', 'C'), verdict: 'false', d: 1250, why: ({ A, B, C }) => `Все ${C.nomPl} — среди ${B.genPl}, а ${A.genPl} среди них нет.` },
  F10: { p: [ALL('B', 'A'), NO('B', 'C')], c: ALL('A', 'C'), verdict: 'false', d: 1300, why: ({ A, B, C }) => `Каждый из ${B.genPl} — ${A.nomSg}, но не ${C.nomSg}.` },
  F6: { p: [ALL('B', 'A'), ALL('B', 'C')], c: NO('A', 'C'), verdict: 'false', d: 1350, why: ({ A, B, C }) => `Каждый из ${B.genPl} — и ${A.nomSg}, и ${C.nomSg}.` },
  F12: { p: [ALL('B', 'A'), SOME_NOT('B', 'C')], c: ALL('A', 'C'), verdict: 'false', d: 1350, why: ({ A, B, C }) => `Те ${B.nomPl}, что не ${C.nomPl}, входят в число ${A.genPl}.` },
  F13: { p: [ALL('A', 'B'), SOME_NOT('C', 'B')], c: ALL('C', 'A'), verdict: 'false', d: 1350, why: ({ A, B, C }) => `Те ${C.nomPl}, что не ${B.nomPl}, не входят и в число ${A.genPl}.` },
  U10: { p: [ALL('A', 'B'), ALL('A', 'C')], c: ALL('B', 'C'), verdict: 'unknown', d: 1050, why: ({ A, B }) => `Про ${B.genPl}, которые не ${A.nomPl}, ничего не сказано.` },
  U12: { p: [ALL('B', 'A'), NO('C', 'B')], c: SOME('A', 'C'), verdict: 'unknown', d: 1050, why: REST_OF_A },
  U13: { p: [ALL('B', 'A'), NO('C', 'B')], c: ALL('C', 'A'), verdict: 'unknown', d: 1050, why: ONLY_NO_B_IN_C },
  U14: { p: [ALL('A', 'B'), ALL('C', 'B')], c: NO('A', 'C'), verdict: 'unknown', d: 1050, why: BOTH_IN_B },
  U7: { p: [SOME('A', 'B'), ALL('B', 'C')], c: ALL('A', 'C'), verdict: 'unknown', d: 1100, why: ({ A }) => `Про остальных ${A.genPl} ничего не известно.` },
  U15: { p: [ALL('B', 'A'), NO('B', 'C')], c: ALL('C', 'A'), verdict: 'unknown', d: 1100, why: ONLY_NO_B_IN_C },
  U16: { p: [ALL('B', 'A'), NO('C', 'B')], c: NO('A', 'C'), verdict: 'unknown', d: 1100, why: REST_OF_A },
  U27: { p: [ALL('A', 'B'), NO('C', 'A')], c: NO('B', 'C'), verdict: 'unknown', d: 1100, why: NOT_ONLY_A_IN_B },
  U17: { p: [ALL('A', 'B'), SOME('C', 'B')], c: NO('A', 'C'), verdict: 'unknown', d: 1150, why: ANY_A_AMONG_C },
  U1: { p: [ALL('A', 'B'), ALL('C', 'B')], c: ALL('A', 'C'), verdict: 'unknown', d: 1200, why: BOTH_IN_B },
  U3: { p: [ALL('A', 'B'), ALL('B', 'C')], c: ALL('C', 'A'), verdict: 'unknown', d: 1200, why: ({ A, C }) => `Все ${A.nomPl} — ${C.nomPl}, но среди ${C.genPl} могут быть и другие.` },
  U11: { p: [SOME('A', 'B'), NO('B', 'C')], c: SOME('A', 'C'), verdict: 'unknown', d: 1200, why: ({ A, B }) => `Про ${A.genPl}, которые не ${B.nomPl}, ничего не сказано.` },
  U18: { p: [ALL('A', 'B'), SOME('C', 'B')], c: SOME('A', 'C'), verdict: 'unknown', d: 1200, why: ANY_A_AMONG_C },
  U19: { p: [ALL('A', 'B'), SOME('C', 'B')], c: SOME('C', 'A'), verdict: 'unknown', d: 1200, why: ANY_A_AMONG_C },
  U21: { p: [ALL('A', 'B'), ALL('C', 'B')], c: SOME('C', 'A'), verdict: 'unknown', d: 1200, why: BOTH_INSIDE_B },
  U26: { p: [ALL('A', 'B'), SOME('B', 'C')], c: NO('C', 'A'), verdict: 'unknown', d: 1200, why: ANY_A_AMONG_C },
  U4: { p: [SOME('A', 'B'), SOME('B', 'C')], c: SOME('A', 'C'), verdict: 'unknown', d: 1250, why: ({ A, B, C }) => `Это могут быть разные ${B.nomPl}: одни — ${A.nomPl}, другие — ${C.nomPl}.` },
  U5: { p: [ALL('A', 'B'), SOME('B', 'C')], c: SOME('A', 'C'), verdict: 'unknown', d: 1250, why: C_AMONG_B_NOT_A },
  U20: { p: [ALL('A', 'B'), SOME('B', 'C')], c: NO('A', 'C'), verdict: 'unknown', d: 1250, why: ANY_A_AMONG_C },
  U22: { p: [ALL('C', 'B'), ALL('A', 'B')], c: SOME('A', 'C'), verdict: 'unknown', d: 1250, why: BOTH_INSIDE_B },
  U24: { p: [ALL('A', 'B'), SOME('B', 'C')], c: SOME('C', 'A'), verdict: 'unknown', d: 1250, why: C_AMONG_B_NOT_A },
  U25: { p: [ALL('A', 'C'), SOME('B', 'C')], c: SOME('A', 'B'), verdict: 'unknown', d: 1250, why: ({ A, B, C }) => `${cap(B.nomPl)} могут оказаться среди тех ${C.genPl}, которые не ${A.nomPl}.` },
  U2: { p: [ALL('A', 'B'), ALL('C', 'B')], c: SOME('A', 'C'), verdict: 'unknown', d: 1300, why: BOTH_IN_B },
  U23: { p: [ALL('C', 'B'), ALL('A', 'B')], c: SOME('C', 'A'), verdict: 'unknown', d: 1300, why: BOTH_INSIDE_B },
  U6: { p: [NO('A', 'B'), NO('B', 'C')], c: NO('A', 'C'), verdict: 'unknown', d: 1300, why: ({ A, C }) => `О связи ${A.genPl} и ${C.genPl} не сказано ничего.` },
  U9: { p: [SOME('A', 'B'), ALL('B', 'C')], c: SOME_NOT('A', 'C'), verdict: 'unknown', d: 1300, why: ({ A, C }) => `Остальные ${A.nomPl} могут тоже входить в число ${C.genPl}, а могут и нет.` },
  U28: { p: [ALL('A', 'B'), NO('A', 'C')], c: NO('C', 'B'), verdict: 'unknown', d: 1300, why: NOT_ONLY_A_IN_B },
  U8: { p: [ALL('A', 'B'), NO('C', 'A')], c: NO('C', 'B'), verdict: 'unknown', d: 1350, why: NOT_ONLY_A_IN_B },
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
// l_order: the table of L-R31, and places with ties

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
  O11: { p: [['X', '=', 'Y'], ['Z', '=', 'Y']], c: ['X', '=', 'Z'], verdict: 'true', d: 900 },
  O4: { p: [['X', '=', 'Y'], ['Y', '<', 'Z']], c: ['X', '<', 'Z'], verdict: 'true', d: 950 },
  O7: { p: [['X', '>', 'Y'], ['Z', '<', 'Y']], c: ['X', '>', 'Z'], verdict: 'true', d: 1000 },
  O8: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['Z', '>', 'W']], c: ['X', '>', 'W'], verdict: 'true', d: 1050 },
  O20: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['Z', '>', 'W']], c: ['Y', '>', 'W'], verdict: 'true', d: 1100 },
  O16: { p: [['X', '>', 'Y'], ['Y', '=', 'Z'], ['Z', '>', 'W']], c: ['X', '>', 'W'], verdict: 'true', d: 1150 },
  O19: { p: [['X', '>', 'Y'], ['Z', '<', 'Y'], ['Z', '>', 'W']], c: ['X', '>', 'W'], verdict: 'true', d: 1200 },
  O2: { p: [['X', '>', 'Y'], ['Y', '>', 'Z']], c: ['Z', '>', 'X'], verdict: 'false', d: 850 },
  O3: { p: [['X', '>', 'Y'], ['Y', '>', 'Z']], c: ['X', '=', 'Z'], verdict: 'false', d: 950 },
  O13: { p: [['X', '=', 'Y'], ['Y', '>', 'Z']], c: ['Z', '>', 'X'], verdict: 'false', d: 1000 },
  O9: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['Z', '>', 'W']], c: ['W', '>', 'Y'], verdict: 'false', d: 1100 },
  O21: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['Z', '>', 'W']], c: ['W', '>', 'X'], verdict: 'false', d: 1100 },
  O18: { p: [['X', '>', 'Y'], ['Z', '<', 'Y'], ['W', '<', 'Z']], c: ['W', '>', 'Y'], verdict: 'false', d: 1200 },
  O23: { p: [['X', '>', 'Y'], ['Y', '=', 'Z'], ['Z', '>', 'W']], c: ['W', '>', 'X'], verdict: 'false', d: 1200 },
  O12: { p: [['X', '>', 'Y'], ['Z', '>', 'W']], c: ['X', '>', 'Z'], verdict: 'unknown', d: 850 },
  O5: { p: [['X', '>', 'Y'], ['X', '>', 'Z']], c: ['Y', '>', 'Z'], verdict: 'unknown', d: 950 },
  O6: { p: [['X', '>', 'Y'], ['Z', '>', 'Y']], c: ['X', '>', 'Z'], verdict: 'unknown', d: 1050 },
  O14: { p: [['X', '>', 'Z'], ['Y', '>', 'Z']], c: ['X', '=', 'Y'], verdict: 'unknown', d: 1050 },
  O15: { p: [['X', '>', 'Y'], ['Y', '<', 'Z']], c: ['X', '<', 'Z'], verdict: 'unknown', d: 1100 },
  O17: { p: [['X', '=', 'Y'], ['Y', '>', 'Z'], ['W', '>', 'Z']], c: ['X', '>', 'W'], verdict: 'unknown', d: 1150 },
  O10: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['W', '>', 'Z']], c: ['X', '>', 'W'], verdict: 'unknown', d: 1200 },
  O22: { p: [['X', '>', 'Y'], ['Y', '>', 'Z'], ['W', '>', 'Z']], c: ['Y', '>', 'W'], verdict: 'unknown', d: 1200 },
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
// l_rel: the table of L-R31, and every relation between three neighbours

/** [who, to whom, done (false: «не …»), written with the words the other way round («Соседу Б позвонил сосед А.»)]. */
type RS = readonly [string, string, boolean, boolean];
interface RelRow {
  p: readonly RS[];
  c: RS;
  verdict: V;
  d: number;
}
/** P1: X R Y; Y R Z. P2: X R Y; Y не R Z. */
const P1: readonly RS[] = [
  ['X', 'Y', true, false],
  ['Y', 'Z', true, false],
];
const P2: readonly RS[] = [
  ['X', 'Y', true, false],
  ['Y', 'Z', false, false],
];
const REL: Readonly<Record<string, RelRow>> = {
  R5: { p: P1, c: ['X', 'Y', true, false], verdict: 'true', d: 900 },
  R7: { p: P1, c: ['X', 'Y', true, true], verdict: 'true', d: 1000 },
  R10: { p: P2, c: ['Y', 'Z', false, true], verdict: 'true', d: 1100 },
  R16: { p: P2, c: ['X', 'Y', true, true], verdict: 'true', d: 1100 },
  R4: { p: P1, c: ['Y', 'Z', false, false], verdict: 'false', d: 900 },
  R17: { p: P1, c: ['X', 'Y', false, false], verdict: 'false', d: 900 },
  R8: { p: P2, c: ['Y', 'Z', true, false], verdict: 'false', d: 1000 },
  R13: { p: P2, c: ['X', 'Y', false, false], verdict: 'false', d: 1000 },
  R11: { p: P2, c: ['X', 'Y', false, true], verdict: 'false', d: 1100 },
  R15: { p: P2, c: ['Y', 'Z', true, true], verdict: 'false', d: 1100 },
  R6: { p: P1, c: ['Z', 'X', true, false], verdict: 'unknown', d: 900 },
  R18: { p: P1, c: ['Y', 'X', false, false], verdict: 'unknown', d: 900 },
  R9: { p: P2, c: ['Z', 'X', false, false], verdict: 'unknown', d: 1000 },
  R14: { p: P1, c: ['Z', 'Y', true, true], verdict: 'unknown', d: 1000 },
  R19: { p: P1, c: ['Z', 'X', true, true], verdict: 'unknown', d: 1000 },
  R20: { p: P1, c: ['Y', 'X', true, true], verdict: 'unknown', d: 1000 },
  R21: { p: P1, c: ['X', 'Z', true, true], verdict: 'unknown', d: 1000 },
  R22: { p: P2, c: ['X', 'Z', true, false], verdict: 'unknown', d: 1000 },
  R23: { p: P2, c: ['X', 'Z', false, false], verdict: 'unknown', d: 1000 },
  R24: { p: P2, c: ['Z', 'X', true, false], verdict: 'unknown', d: 1000 },
  R1: { p: P1, c: ['X', 'Z', true, false], verdict: 'unknown', d: 1100 },
  R2: { p: P1, c: ['X', 'Z', false, false], verdict: 'unknown', d: 1100 },
  R3: { p: P1, c: ['Y', 'X', true, false], verdict: 'unknown', d: 1100 },
  R12: { p: P2, c: ['Y', 'X', true, true], verdict: 'unknown', d: 1100 },
  R25: { p: P2, c: ['Z', 'X', false, true], verdict: 'unknown', d: 1100 },
  R26: { p: P2, c: ['Z', 'Y', false, true], verdict: 'unknown', d: 1100 },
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

describe('the form tables of L-R31 (§3.6) are proved by enumeration', () => {
  it('l_cat: every one of the 52 verdicts holds in all 128 models with A, B, C non-empty and both statements true', () => {
    const wrong = CAT_NAMES.filter((name) => catVerdict(catRow(name).p, catRow(name).c) !== catRow(name).verdict);
    expect(wrong).toEqual([]);
    expect(CAT_NAMES).toHaveLength(52);
  });

  it('l_order: every one of the 23 verdicts holds over all placings with ties', () => {
    const wrong = ORDER_NAMES.filter((name) => orderVerdict(orderRow(name).p, orderRow(name).c) !== orderRow(name).verdict);
    expect(wrong).toEqual([]);
    expect(ORDER_NAMES).toHaveLength(23);
  });

  it('l_rel: every one of the 26 verdicts holds over all relations between three neighbours', () => {
    const wrong = REL_NAMES.filter((name) => relVerdict(relRow(name).p, relRow(name).c) !== relRow(name).verdict);
    expect(wrong).toEqual([]);
    expect(REL_NAMES).toHaveLength(26);
  });

  it('the forms «верно» and «неверно» of l_order leave exactly one order: the explanation can show it', () => {
    for (const name of ORDER_NAMES) {
      const row = orderRow(name);
      if (row.verdict !== 'unknown') expect(onlyOrder(row.p), name).not.toBeNull();
    }
  });

  it('follow the rule of the tables: every verdict has a form at dMin and at dMax, its forms at most 100 apart', () => {
    const tables: readonly (readonly { verdict: V; d: number }[])[] = [Object.values(CAT), Object.values(ORDER), Object.values(REL)];
    for (const table of tables) {
      const ds = table.map((r) => r.d);
      const [dMin, dMax] = [Math.min(...ds), Math.max(...ds)];
      for (const v of VERDICTS) {
        const own = [...new Set(table.filter((r) => r.verdict === v).map((r) => r.d))].sort((x, y) => x - y);
        expect(own[0], v).toBe(dMin);
        expect(own.at(-1), v).toBe(dMax);
        for (let i = 1; i < own.length; i++) expect((own[i] ?? 0) - (own[i - 1] ?? 0), v).toBeLessThanOrEqual(100);
      }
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

  it('the verdicts that rest on non-empty groups (§3.6.1 rule 5) are those of C5, C6, C8, C10, F1, F4, F6, F10', () => {
    const flips = CAT_NAMES.filter((name) => catVerdict(catRow(name).p, catRow(name).c, { emptyGroups: true, some: 'atLeastOne' }) !== catRow(name).verdict);
    expect([...flips].sort()).toEqual(['C10', 'C5', 'C6', 'C8', 'F1', 'F10', 'F4', 'F6']);
  });

  it('the verdicts that rest on «некоторые» being «maybe all» are those of C3, C4, C5, C6, C8, C10', () => {
    const flips = CAT_NAMES.filter((name) => catVerdict(catRow(name).p, catRow(name).c, { emptyGroups: false, some: 'notAll' }) !== catRow(name).verdict);
    expect([...flips].sort()).toEqual(['C10', 'C3', 'C4', 'C5', 'C6', 'C8']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The generator's tables and checkers against this file's

const asTriple = (s: CatStatement): S => [s.q, s.x, s.y];
const asOrder = (s: OrderStatement): OS => [s.a, s.rel, s.b];
const asRel = (s: RelStatement): RS => [s.a, s.b, s.holds, s.reversed];

describe('CAT_FORMS, ORDER_FORMS, REL_FORMS are the tables of L-R31', () => {
  it('CAT_FORMS: the 52 forms in the order of the table, with their statements, verdicts and D', () => {
    expect(CAT_FORMS.map((f) => [f.name, f.premises.map(asTriple), asTriple(f.conclusion), f.verdict, f.d])).toEqual(
      CAT_NAMES.map((name) => [name, [...catRow(name).p], catRow(name).c, catRow(name).verdict, catRow(name).d]),
    );
  });

  it('ORDER_FORMS: the 23 forms with their statements, verdicts and D', () => {
    expect(ORDER_FORMS.map((f) => [f.name, f.premises.map(asOrder), asOrder(f.conclusion), f.verdict, f.d])).toEqual(
      ORDER_NAMES.map((name) => [name, [...orderRow(name).p], orderRow(name).c, orderRow(name).verdict, orderRow(name).d]),
    );
  });

  it('REL_FORMS: the 26 forms on the statements P1 or P2, conclusions with the words in order or reversed', () => {
    expect(REL_FORMS.map((f) => [f.name, f.premises.map(asRel), asRel(f.conclusion), f.verdict, f.d])).toEqual(
      REL_NAMES.map((name) => [name, [...relRow(name).p], relRow(name).c, relRow(name).verdict, relRow(name).d]),
    );
  });

  it('the D ranges of the definitions are the lowest and the highest D of the tables (L-R31)', () => {
    const range = (ds: readonly number[]): [number, number] => [Math.min(...ds), Math.max(...ds)];
    expect([DEFS.l_cat.dMin, DEFS.l_cat.dMax]).toEqual([1050, 1350]);
    expect([DEFS.l_order.dMin, DEFS.l_order.dMax]).toEqual([850, 1200]);
    expect([DEFS.l_rel.dMin, DEFS.l_rel.dMax]).toEqual([900, 1100]);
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

  it('l_cat holds its limit as a guard: a build held to 100 characters gives null at any target', () => {
    for (const targetD of [850, 1100, 1350]) expect(catBuild(100, 1)(createRng(targetD), targetD)).toBeNull();
  });

  it.each(CAT_FORMS.map((form) => [form.name, form] as const))(
    'every ordered triple of the 44 nouns fits l_cat form %s: stem with context within 290, explanation within 90',
    (_, form) => {
      const misses: string[] = [];
      for (const A of HOBBY_NOUNS) {
        for (const B of HOBBY_NOUNS) {
          if (B === A) continue;
          for (const C of HOBBY_NOUNS) {
            if (C !== A && C !== B && !catFits(form, { A, B, C }, CAT_TEXT_LIMIT)) misses.push(`${A.nomPl}, ${B.nomPl}, ${C.nomPl}`);
          }
        }
      }
      expect(CAT_TEXT_LIMIT).toBe(290);
      expect(misses.slice(0, 5)).toEqual([]);
    },
  );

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
  const onlyWith = (x: string, y: string, hub: string): string => `${plural} ${pair(letter(x), letter(y))} сравнивали только с ${letter(hub)}, но не друг с другом.`;
  if (name === 'O5') return onlyWith('Y', 'Z', 'X');
  if (name === 'O6' || name === 'O15') return onlyWith('X', 'Z', 'Y');
  if (name === 'O14') return onlyWith('X', 'Y', 'Z');
  if (name === 'O12') {
    const [first, second] = [letter('Z'), letter('W')].sort();
    return `${plural} ${pair(letter('X'), letter('Y'))} не сравнивали ни с ${String(first)}, ни с ${String(second)}.`;
  }
  const other = name === 'O22' ? letter('Y') : letter('X');
  return `${plural} ${pair(other, letter('W'))} не сравнивали друг с другом, а ${letter('W')} сравнивали только с ${letter('Z')}.`;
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

/** «Сосед А (не) позвонил соседу Б.» and the same fact with the words reversed, «Соседу Б (не) позвонил сосед А.» */
function readRel(sentence: string, verb: string): RS {
  const plain = new RegExp(`^Сосед ([АБВ]) (не )?${verb} соседу ([АБВ])\\.$`).exec(sentence);
  if (plain !== null) return [plain[1] as string, plain[3] as string, plain[2] === undefined, false];
  const reversed = new RegExp(`^Соседу ([АБВ]) (не )?${verb} сосед ([АБВ])\\.$`).exec(sentence);
  if (reversed !== null) return [reversed[3] as string, reversed[1] as string, reversed[2] === undefined, true];
  throw new Error(`not «Сосед … ${verb} соседу …» nor «Соседу … ${verb} сосед …»: «${sentence}»`);
}
function relWhy(name: string, letter: (v: string) => string): string {
  const said = `Сказано только про соседей ${letter('X')} и ${letter('Y')} и про ${letter('Y')} и ${letter('Z')}.`;
  const lines: Readonly<Record<string, string>> = {
    R1: `${said} Про ${letter('X')} и ${letter('Z')} — ничего.`,
    R2: `${said} Про ${letter('X')} и ${letter('Z')} — ничего.`,
    R21: `${said} Про ${letter('X')} и ${letter('Z')} — ничего.`,
    R22: `${said} Про ${letter('X')} и ${letter('Z')} — ничего.`,
    R23: `${said} Про ${letter('X')} и ${letter('Z')} — ничего.`,
    R6: `${said} Про ${letter('Z')} и ${letter('X')} — ничего.`,
    R9: `${said} Про ${letter('Z')} и ${letter('X')} — ничего.`,
    R19: `${said} Про ${letter('Z')} и ${letter('X')} — ничего.`,
    R24: `${said} Про ${letter('Z')} и ${letter('X')} — ничего.`,
    R25: `${said} Про ${letter('Z')} и ${letter('X')} — ничего.`,
    R3: `${said} В обратную сторону, от ${letter('Y')} к ${letter('X')}, — ничего.`,
    R12: `${said} В обратную сторону, от ${letter('Y')} к ${letter('X')}, — ничего.`,
    R14: `${said} В обратную сторону, от ${letter('Z')} к ${letter('Y')}, — ничего.`,
    R18: `${said} В обратную сторону, от ${letter('Y')} к ${letter('X')}, — ничего.`,
    R20: `${said} В обратную сторону, от ${letter('Y')} к ${letter('X')}, — ничего.`,
    R26: `${said} В обратную сторону, от ${letter('Z')} к ${letter('Y')}, — ничего.`,
    R4: 'Это прямо противоречит второму утверждению.',
    R8: 'Это прямо противоречит второму утверждению.',
    R13: 'Это прямо противоречит первому утверждению.',
    R17: 'Это прямо противоречит первому утверждению.',
    R5: 'Это просто первое утверждение.',
    R7: 'Это первое утверждение, только слова переставлены.',
    R16: 'Это первое утверждение, только слова переставлены.',
    R10: 'Это второе утверждение, только слова переставлены.',
    R11: 'Это противоречит первому утверждению, слова только переставлены.',
    R15: 'Это противоречит второму утверждению, слова только переставлены.',
  };
  const line = lines[name];
  if (line === undefined) throw new Error(`no explanation for ${name}`);
  return line;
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
  // The statements are always written with the words in order; only a conclusion may reverse them.
  check(read.slice(0, 2).every(([, , , reversed]) => !reversed), () => 'a statement with the words reversed');
  const verdict = relVerdict(read.slice(0, 2), read[2] as RS);
  commonConditions(item, 2, relWhy(name, letter), verdict);
  const written = [...row.p, row.c].map(([a, b, yes, reversed]): RS => [letter(a), letter(b), yes, reversed]);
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
 * The stages a target selects (Р3 at the scale of a form, §3.6.1): at the D of each form, every verdict brings its
 * nearest forms (ties all of them). By the rule of the tables those lie within 50 of the target, inside the window
 * [targetD − 150; targetD + 50], so exactly they come up there; every form is listed at its own D at least.
 */
function stagesOf(table: readonly { verdict: V; d: number }[]): { stage: number; target: number }[] {
  const targets = [...new Set(table.map((r) => r.d))].sort((x, y) => x - y);
  return targets.flatMap((target) =>
    VERDICTS.flatMap((v) => {
      const gap = Math.min(...table.filter((r) => r.verdict === v).map((r) => Math.abs(r.d - target)));
      return table.flatMap((r, stage) => (r.verdict === v && Math.abs(r.d - target) === gap ? [{ stage, target }] : []));
    }),
  );
}

const CAT_CHECKS: PatternChecks = {
  stages: stagesOf(Object.values(CAT)),
  reference: { models: (p) => ({ key: KEY[catVerdict(catRow(str(p, 'form')).p, catRow(str(p, 'form')).c)] }) },
  conditions: catConditions,
  difficulty: (p) => catRow(str(p, 'form')).d,
  limitMs: () => 30_000,
  // L-R31: the frame, the note on «некоторые» and three statements need up to 288 characters with the longest nouns.
  promptLimit: 290,
  mustSee: {
    ...byForm(CAT_NAMES),
    ...byVerdict,
    'the two statements in the table order': (item) => item.params['swap'] === 0,
    'the two statements swapped': (item) => item.params['swap'] === 1,
    ...Object.fromEntries(FRAMES.map((f) => [`the frame names the groups ${f.join('')}`, (item: TaskItem) => frameOrder(item) === f.join('')])),
  },
};

const ORDER_CHECKS: PatternChecks = {
  stages: stagesOf(Object.values(ORDER)),
  reference: { orders: (p) => ({ key: KEY[orderVerdict(orderRow(str(p, 'form')).p, orderRow(str(p, 'form')).c)] }) },
  conditions: orderConditions,
  difficulty: (p) => orderRow(str(p, 'form')).d,
  limitMs: () => 25_000,
  // The eight objects of the table are the wrappers (params.wrap): all of them come up.
  wraps: 8,
  mustSee: {
    ...byForm(ORDER_NAMES),
    ...byVerdict,
    'the words «выше», «тяжелее» … with the objects in the order of the form': (item) => item.params['flip'] === 0,
    'the words «ниже», «легче» … with the objects the other way round': (item) => item.params['flip'] === 1,
  },
};

const REL_CHECKS: PatternChecks = {
  stages: stagesOf(Object.values(REL)),
  reference: { relations: (p) => ({ key: KEY[relVerdict(relRow(str(p, 'form')).p, relRow(str(p, 'form')).c)] }) },
  conditions: relConditions,
  difficulty: (p) => relRow(str(p, 'form')).d,
  limitMs: () => 25_000,
  // The eight verbs of REL_VERBS are the wrappers (params.wrap): all of them come up.
  wraps: 8,
  // L-R37: eight «неопределённо» forms share D 1000 (stages 12–19: R9, R14, R19–R24) and six share D 1100 (20–25: R1,
  // R2, R3, R12, R25, R26), so each gets about 42 or 55 of the 1000 tasks of its sample, drawn from 48 different tasks
  // (8 verbs × 6 letter orders): these samples see 21–29 of them. The forms themselves are not short of tasks.
  smallStage: { 12: 21, 13: 21, 14: 29, 15: 25, 16: 27, 17: 24, 18: 28, 19: 22, 21: 29, 22: 27 },
  mustSee: {
    ...byForm(REL_NAMES),
    ...byVerdict,
    'a conclusion with the words reversed': (item) => /^\d\. Соседу /.test(choiceOf(item).context[2] ?? ''),
    'a negative statement': (item) => (choiceOf(item).context[1] ?? '').includes(' не '),
  },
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

/** The targets of the inference exercise (§4.2: 850…1350), by 50: every kind at every one of them. */
const TARGETS: readonly number[] = Array.from({ length: 11 }, (_, i) => 850 + 50 * i);

describe('the verdict comes equally at every target (§3.6.1, L-R23, L-R31)', () => {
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

  it.each(IDS.flatMap((id) => TARGETS.map((targetD) => [id, targetD] as const)))(
    '%s at targetD %i: generateTask gives each verdict 28–39 % of 1000 tasks',
    (id, targetD) => {
      const counts = [0, 0, 0];
      for (let seed = 1; seed <= 1000; seed++) {
        const key = verdictKey(generateTask(id, seed, targetD).answer);
        counts[key] = (counts[key] ?? 0) + 1;
      }
      for (const c of counts) expect(c, counts.join(' / ')).toBeGreaterThanOrEqual(280);
      for (const c of counts) expect(c, counts.join(' / ')).toBeLessThanOrEqual(390);
    },
  );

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
// Surface cues (L-R37): no simple feature of the text gives the verdict away

/** The features are read from the shown text, as a user would see them. */
const shownStatements = (item: TaskItem): string[] => choiceOf(item).context.slice(item.pattern === 'l_cat' ? 1 : 0, -1).map((l) => l.replace(/^\d+\. /, ''));
const shownConclusion = (item: TaskItem): string => (choiceOf(item).context.at(-1) ?? '').replace(/^\d+\. /, '');
const lettersIn = (sentence: string): string[] => [...sentence.matchAll(/(?<=\s)[А-Г](?=[\s,.])/gu)].map((m) => m[0]);
const quantifierOf = (sentence: string): string =>
  sentence.startsWith('Все ') ? 'Все' : sentence.startsWith('Ни ') ? 'Ни' : sentence.includes(' — не ') ? 'НекНе' : 'Нек';

type Cue = readonly [string, (item: TaskItem) => string];
const CUES: Readonly<Record<Id, readonly Cue[]>> = {
  l_order: [
    ['the conclusion names an inner letter (one named twice in the statements)', (item) => {
      const named = shownStatements(item).flatMap(lettersIn);
      return lettersIn(shownConclusion(item)).some((x) => named.filter((y) => y === x).length >= 2) ? 'yes' : 'no';
    }],
    ['objects', (item) => String(new Set(shownStatements(item).flatMap(lettersIn)).size)],
    ['a statement with «=»', (item) => (shownStatements(item).some((l) => /такой же|столько же/.test(l)) ? 'yes' : 'no')],
    ['the conclusion’s two letters against statement 1', (item) => {
      const [c, s1] = [lettersIn(shownConclusion(item)), lettersIn(shownStatements(item)[0] ?? '')];
      if (c[0] === s1[0] && c[1] === s1[1]) return 'same order';
      return c[0] === s1[1] && c[1] === s1[0] ? 'reversed' : 'other';
    }],
  ],
  l_rel: [
    ['«не» in the statements × the conclusion’s polarity × its word order', (item) => {
      const c = shownConclusion(item);
      return [shownStatements(item).some((l) => l.includes(' не ')) ? 'statements with «не»' : 'statements without «не»', c.includes(' не ') ? 'negative' : 'positive', c.startsWith('Соседу ') ? 'reversed' : 'plain'].join(' · ');
    }],
    ['the conclusion starts with the letter statement 1 starts with', (item) => (lettersIn(shownConclusion(item))[0] === lettersIn(shownStatements(item)[0] ?? '')[0] ? 'yes' : 'no')],
  ],
  l_cat: [
    ['distinct quantifiers in the three statements', (item) => String(new Set([...shownStatements(item), shownConclusion(item)].map(quantifierOf)).size)],
    ['the conclusion’s quantifier × the two premises’ quantifiers', (item) => `${quantifierOf(shownConclusion(item))} | ${shownStatements(item).map(quantifierOf).sort().join(' + ')}`],
    ['the conclusion’s quantifier', (item) => quantifierOf(shownConclusion(item))],
  ],
};
/** No verdict above this exact share in a cell (design target 65 %; L-R37, L-R53). */
const CUE_LIMIT = 0.7;
/** A cell counts when it holds at least this share of a kind's tasks (100 of 3000; L-R53). */
const CUE_MIN_CELL = 1 / 30;
/** Shown tasks read of each form: every one must fall into the same cell of every feature (L-R53). */
const CUE_READS = 12;
/**
 * Cells logic limits to one verdict, with the proof; together at most 10 % of a kind's tasks (L-R37). None is needed:
 * every cell that counts holds two verdicts or more.
 */
const CUE_EXEMPT: Readonly<Record<Id, Readonly<Record<string, string>>>> = { l_cat: {}, l_order: {}, l_rel: {} };
/**
 * L-R41, L-R47: «Нек» after two «Все» may only be «верно» or «неопределённо» (no «все» premise refutes «некоторые»), and
 * «верно» is its natural answer in six of the eight variants (75 %); the trap rows hold it at 77.9 % exactly. The bound
 * 0.86 of L-R47 stays (L-R53).
 */
const CUE_TRAP: { id: Id; key: string; limit: number } = { id: 'l_cat', key: 'the conclusion’s quantifier × the two premises’ quantifiers = Нек | Все + Все', limit: 0.86 };

/** The integer targets of the model (L-R47): from the lowest dMin to the highest dMax of the three kinds, 850…1350. */
const CUE_TARGETS: readonly number[] = (() => {
  const [low, high] = [Math.min(...IDS.map((id) => DEFS[id].dMin)), Math.max(...IDS.map((id) => DEFS[id].dMax))];
  return Array.from({ length: high - low + 1 }, (_, i) => low + i);
})();
const FORMS: Readonly<Record<Id, readonly { name: string; verdict: V; d: number }[]>> = { l_cat: CAT_FORMS, l_order: ORDER_FORMS, l_rel: REL_FORMS };

/** The exact share of each form among a kind's tasks: the mean over the integer targets of its chance by the rule of pickForm. */
function exactWeights(id: Id): Map<string, number> {
  const weights = new Map<string, number>();
  for (const target of CUE_TARGETS) {
    for (const [name, chance] of formChances(FORMS[id], target)) weights.set(name, (weights.get(name) ?? 0) + chance / CUE_TARGETS.length);
  }
  return weights;
}

/** CUE_READS shown tasks of each form, generated at the form's D (seeds 1, 2, … until every form of that D has them). */
function readsOf(id: Id): Map<string, TaskItem[]> {
  const reads = new Map<string, TaskItem[]>(FORMS[id].map((f) => [f.name, []]));
  for (const d of new Set(FORMS[id].map((f) => f.d))) {
    const here = FORMS[id].filter((f) => f.d === d).map((f) => f.name);
    for (let seed = 1; seed <= 20_000 && here.some((name) => (reads.get(name)?.length ?? 0) < CUE_READS); seed++) {
      const item = generateTask(id, seed, d);
      const list = reads.get(str(item.params, 'form'));
      if (list !== undefined && list.length < CUE_READS) list.push(item);
    }
  }
  return reads;
}

/**
 * feature → cell → the exact share of each verdict's tasks in it. The cell of a form is read from its shown tasks; a
 * form with fewer than CUE_READS tasks, or whose tasks fall into two cells of a feature, is a problem.
 */
function exactCells(id: Id, problems: string[]): Map<string, Map<string, number[]>> {
  const [weights, reads] = [exactWeights(id), readsOf(id)];
  const out = new Map<string, Map<string, number[]>>();
  for (const [feature, of] of CUES[id]) {
    const cells = new Map<string, number[]>();
    for (const form of FORMS[id]) {
      const items = reads.get(form.name) ?? [];
      if (items.length < CUE_READS) problems.push(`${form.name}: only ${String(items.length)} shown tasks read`);
      const seen = [...new Set(items.map(of))];
      if (seen.length !== 1) problems.push(`${form.name}: its tasks fall into ${String(seen.length)} cells of «${feature}» (${seen.join('; ')})`);
      const row = cells.get(seen[0] ?? '') ?? [0, 0, 0];
      row[KEY[form.verdict]] = (row[KEY[form.verdict]] ?? 0) + (weights.get(form.name) ?? 0);
      cells.set(seen[0] ?? '', row);
    }
    out.set(feature, cells);
  }
  return out;
}

describe('surface cues (L-R37, L-R53): the exact share of each verdict, no verdict above 70 % in a cell of 1/30 of the tasks or more', () => {
  it.each(IDS)('%s', (id) => {
    const problems: string[] = [];
    let exempt = 0;
    for (const [feature, cells] of exactCells(id, problems)) {
      for (const [cell, weights] of cells) {
        const n = weights.reduce((a, b) => a + b, 0);
        if (n < CUE_MIN_CELL) continue;
        const top = Math.max(...weights) / n;
        const key = `${feature} = ${cell}`;
        if (Object.hasOwn(CUE_EXEMPT[id], key)) {
          exempt += n;
          if (weights.filter((w) => w > 0).length !== 1) problems.push(`${key}: exempt, but holds more than one verdict`);
          continue;
        }
        const limit = id === CUE_TRAP.id && key === CUE_TRAP.key ? CUE_TRAP.limit : CUE_LIMIT;
        if (top > limit) problems.push(`${key}: ${weights.map((w) => (100 * w / n).toFixed(1)).join(' / ')} % of ${(100 * n).toFixed(1)} % of the tasks, a verdict above ${String(Math.round(limit * 100))} %`);
      }
    }
    expect(problems).toEqual([]);
    expect(exempt).toBeLessThanOrEqual(0.1);
  });
});

if (process.env.LIST) {
  it.each(IDS)('%s: the exact cue cells for the report (LIST=1)', (id) => {
    const out = [`${id}: признаки L-R37, точные доли (цели — целые из 850…1350): доля заданий вида | верно / неверно / неопределённо`];
    for (const [feature, cells] of exactCells(id, [])) {
      for (const [cell, [t = 0, f = 0, u = 0]] of [...cells].sort(([x], [y]) => x.localeCompare(y))) {
        const n = t + f + u;
        const pct = (w: number): string => `${(100 * w / n).toFixed(1)} %`;
        out.push(`| ${feature} | ${cell} | ${(100 * n).toFixed(1)} % | ${pct(t)} / ${pct(f)} / ${pct(u)} |${n >= CUE_MIN_CELL && Math.max(t, f, u) / n > 0.65 ? ' ⚑' : ''}${n < CUE_MIN_CELL ? ' (not counted)' : ''}`);
      }
    }
    process.stdout.write(`${out.join('\n')}\n\n`);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// One task of each form, word for word (seed fixed, targetD = the D of the form): read and decided by hand

const D_OF: Readonly<Record<Id, (name: string) => number>> = { l_cat: (n) => catRow(n).d, l_order: (n) => orderRow(n).d, l_rel: (n) => relRow(n).d };
const EXAMPLES: readonly { id: Id; form: string; seed: number; text: readonly string[]; solution: readonly string[] }[] = [
  { id: 'l_cat', form: 'C1', seed: 28, text: ['В одном посёлке есть наездники, охотники и футболисты.', '1. Все наездники — футболисты.', '2. Все футболисты — охотники.', '3. Все наездники — охотники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все наездники — среди футболистов, а все футболисты — среди охотников.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C2', seed: 1, text: ['В одном посёлке есть каратисты, яхтсмены и пловцы.', '1. Все каратисты — пловцы.', '2. Ни один из пловцов не яхтсмен.', '3. Ни один из каратистов не яхтсмен.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все каратисты — среди пловцов, а среди пловцов нет яхтсменов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C3', seed: 33, text: ['В одном посёлке есть лучники, гребцы и садоводы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все лучники — садоводы.', '2. Некоторые гребцы — лучники.', '3. Некоторые гребцы — садоводы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те гребцы, что входят в число лучников, входят и в число садоводов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C9', seed: 1, text: ['В одном посёлке есть каратисты, яхтсмены и пловцы.', '1. Все каратисты — пловцы.', '2. Ни один из пловцов не яхтсмен.', '3. Ни один из яхтсменов не каратист.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все каратисты — среди пловцов, а среди пловцов нет яхтсменов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C10', seed: 3, text: ['В одном посёлке есть кофеманы, садоводы и барабанщики. „Некоторые“ — хотя бы один, а может, и все.', '1. Все кофеманы — садоводы.', '2. Ни один из садоводов не барабанщик.', '3. Некоторые барабанщики — не кофеманы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Ни один из барабанщиков не входит в число кофеманов, а барабанщики в посёлке есть.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C4', seed: 1, text: ['В одном посёлке есть каратисты, яхтсмены и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые каратисты — пловцы.', '2. Ни один из пловцов не яхтсмен.', '3. Некоторые каратисты — не яхтсмены.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те каратисты, что входят в число пловцов, не могут быть среди яхтсменов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C7', seed: 3, text: ['В одном посёлке есть кофеманы, садоводы и барабанщики.', '1. Все кофеманы — садоводы.', '2. Ни один из барабанщиков не садовод.', '3. Ни один из кофеманов не барабанщик.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все кофеманы — среди садоводов, а из барабанщиков там никого нет.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C6', seed: 1, text: ['В одном посёлке есть каратисты, яхтсмены и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все каратисты — пловцы.', '2. Все пловцы — яхтсмены.', '3. Некоторые каратисты — яхтсмены.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все каратисты входят в число яхтсменов, значит, некоторые — тем более.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C11', seed: 1, text: ['В одном посёлке есть каратисты, яхтсмены и пловцы.', '1. Все пловцы — яхтсмены.', '2. Все каратисты — пловцы.', '3. Все каратисты — яхтсмены.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все каратисты — среди пловцов, а все пловцы — среди яхтсменов.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C5', seed: 1, text: ['В одном посёлке есть каратисты, яхтсмены и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все пловцы — каратисты.', '2. Все пловцы — яхтсмены.', '3. Некоторые каратисты — яхтсмены.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Каждый из пловцов — и каратист, и яхтсмен сразу.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'C8', seed: 1, text: ['В одном посёлке есть каратисты, яхтсмены и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все каратисты — пловцы.', '2. Все пловцы — яхтсмены.', '3. Некоторые яхтсмены — каратисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все каратисты — яхтсмены: эти люди и есть яхтсмены, которые каратисты.', 'Ответ: верно.'] },
  { id: 'l_cat', form: 'F1', seed: 10, text: ['В одном посёлке есть парашютисты, каратисты и хоккеисты.', '1. Все хоккеисты — парашютисты.', '2. Все парашютисты — каратисты.', '3. Ни один из хоккеистов не каратист.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Наоборот: все хоккеисты входят в число каратистов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F4', seed: 4, text: ['В одном посёлке есть наездники, грибники и пловцы.', '1. Ни один из грибников не наездник.', '2. Все пловцы — грибники.', '3. Все пловцы — наездники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Ни один из пловцов не входит в число наездников.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F11', seed: 7, text: ['В одном посёлке есть лучники, хоккеисты и культуристы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все лучники — хоккеисты.', '2. Некоторые лучники — культуристы.', '3. Ни один из культуристов не хоккеист.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те лучники, что входят в число культуристов, входят и в число хоккеистов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F9', seed: 4, text: ['В одном посёлке есть наездники, грибники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Ни один из грибников не наездник.', '2. Все пловцы — грибники.', '3. Некоторые наездники — пловцы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Ни один из наездников не может входить в число пловцов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F2', seed: 10, text: ['В одном посёлке есть парашютисты, каратисты и хоккеисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Все хоккеисты — парашютисты.', '2. Все парашютисты — каратисты.', '3. Некоторые хоккеисты — не каратисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все хоккеисты входят в число каратистов, исключений нет.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F3', seed: 4, text: ['В одном посёлке есть наездники, грибники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Ни один из грибников не наездник.', '2. Все пловцы — грибники.', '3. Некоторые пловцы — наездники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Ни один из пловцов не может входить в число наездников.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F7', seed: 7, text: ['В одном посёлке есть лучники, хоккеисты и культуристы. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые хоккеисты — лучники.', '2. Ни один из лучников не культурист.', '3. Все хоккеисты — культуристы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те хоккеисты, что входят в число лучников, в число культуристов не входят.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F5', seed: 4, text: ['В одном посёлке есть наездники, грибники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все грибники — наездники.', '2. Некоторые пловцы — грибники.', '3. Ни один из пловцов не наездник.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Некоторые пловцы точно входят в число наездников.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F8', seed: 4, text: ['В одном посёлке есть наездники, грибники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все наездники — грибники.', '2. Ни один из пловцов не грибник.', '3. Некоторые пловцы — наездники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все наездники — среди грибников, а пловцов среди них нет.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F10', seed: 4, text: ['В одном посёлке есть наездники, грибники и пловцы.', '1. Ни один из грибников не наездник.', '2. Все грибники — пловцы.', '3. Все пловцы — наездники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Каждый из грибников — пловец, но не наездник.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F6', seed: 10, text: ['В одном посёлке есть парашютисты, каратисты и хоккеисты.', '1. Все парашютисты — хоккеисты.', '2. Все парашютисты — каратисты.', '3. Ни один из хоккеистов не каратист.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Каждый из парашютистов — и хоккеист, и каратист.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F12', seed: 4, text: ['В одном посёлке есть наездники, грибники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые грибники — не наездники.', '2. Все грибники — пловцы.', '3. Все пловцы — наездники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те грибники, что не наездники, входят в число пловцов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'F13', seed: 7, text: ['В одном посёлке есть лучники, хоккеисты и культуристы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все хоккеисты — лучники.', '2. Некоторые культуристы — не лучники.', '3. Все культуристы — хоккеисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Те культуристы, что не лучники, не входят и в число хоккеистов.', 'Ответ: неверно.'] },
  { id: 'l_cat', form: 'U10', seed: 5, text: ['В одном посёлке есть боксёры, шахматисты и собаководы.', '1. Все шахматисты — боксёры.', '2. Все шахматисты — собаководы.', '3. Все собаководы — боксёры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про собаководов, которые не шахматисты, ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U12', seed: 22, text: ['В одном посёлке есть книголюбы, киноманы и хоккеисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Все книголюбы — киноманы.', '2. Ни один из хоккеистов не книголюб.', '3. Некоторые киноманы — хоккеисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про киноманов, которые не книголюбы, ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U13', seed: 52, text: ['В одном посёлке есть гребцы, рыболовы и кофеманы.', '1. Ни один из гребцов не рыболов.', '2. Все рыболовы — кофеманы.', '3. Все гребцы — кофеманы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про гребцов известно только, что среди них нет рыболовов.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U14', seed: 2, text: ['В одном посёлке есть геймеры, филателисты и рыболовы.', '1. Все филателисты — геймеры.', '2. Все рыболовы — геймеры.', '3. Ни один из филателистов не рыболов.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Обе группы входят в число геймеров, но друг о друге ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U7', seed: 5, text: ['В одном посёлке есть боксёры, шахматисты и собаководы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все собаководы — боксёры.', '2. Некоторые шахматисты — собаководы.', '3. Все шахматисты — боксёры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про остальных шахматистов ничего не известно.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U15', seed: 62, text: ['В одном посёлке есть краеведы, хористы и полуночники.', '1. Все хористы — полуночники.', '2. Ни один из хористов не краевед.', '3. Все краеведы — полуночники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про краеведов известно только, что среди них нет хористов.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U16', seed: 52, text: ['В одном посёлке есть гребцы, рыболовы и кофеманы.', '1. Ни один из гребцов не рыболов.', '2. Все рыболовы — кофеманы.', '3. Ни один из кофеманов не гребец.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про кофеманов, которые не рыболовы, ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U27', seed: 2, text: ['В одном посёлке есть геймеры, филателисты и рыболовы.', '1. Все филателисты — геймеры.', '2. Ни один из рыболовов не филателист.', '3. Ни один из геймеров не рыболов.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Среди геймеров могут быть не только филателисты, но и рыболовы.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U17', seed: 2, text: ['В одном посёлке есть геймеры, филателисты и рыболовы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все филателисты — геймеры.', '2. Некоторые рыболовы — геймеры.', '3. Ни один из филателистов не рыболов.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Неизвестно, есть ли филателисты среди тех рыболовов, что геймеры.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U1', seed: 5, text: ['В одном посёлке есть боксёры, шахматисты и собаководы.', '1. Все боксёры — собаководы.', '2. Все шахматисты — собаководы.', '3. Все шахматисты — боксёры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Обе группы входят в число собаководов, но друг о друге ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U3', seed: 6, text: ['В одном посёлке есть охотники, полуночники и каратисты.', '1. Все охотники — полуночники.', '2. Все полуночники — каратисты.', '3. Все каратисты — охотники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Все охотники — каратисты, но среди каратистов могут быть и другие.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U11', seed: 22, text: ['В одном посёлке есть книголюбы, киноманы и хоккеисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые киноманы — книголюбы.', '2. Ни один из книголюбов не хоккеист.', '3. Некоторые киноманы — хоккеисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Про киноманов, которые не книголюбы, ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U18', seed: 138, text: ['В одном посёлке есть геймеры, футболисты и теннисисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые геймеры — футболисты.', '2. Все теннисисты — футболисты.', '3. Некоторые теннисисты — геймеры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Неизвестно, есть ли теннисисты среди тех геймеров, что футболисты.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U19', seed: 52, text: ['В одном посёлке есть гребцы, рыболовы и кофеманы. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые гребцы — рыболовы.', '2. Все кофеманы — рыболовы.', '3. Некоторые гребцы — кофеманы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Неизвестно, есть ли кофеманы среди тех гребцов, что рыболовы.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U21', seed: 31, text: ['В одном посёлке есть нумизматы, волейболисты и дзюдоисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Все дзюдоисты — нумизматы.', '2. Все волейболисты — нумизматы.', '3. Некоторые волейболисты — дзюдоисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['И дзюдоисты, и волейболисты — нумизматы, но это могут быть совсем разные люди.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U26', seed: 2, text: ['В одном посёлке есть геймеры, филателисты и рыболовы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все филателисты — геймеры.', '2. Некоторые геймеры — рыболовы.', '3. Ни один из рыболовов не филателист.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Неизвестно, есть ли филателисты среди тех рыболовов, что геймеры.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U4', seed: 5, text: ['В одном посёлке есть боксёры, шахматисты и собаководы. „Некоторые“ — хотя бы один, а может, и все.', '1. Некоторые собаководы — боксёры.', '2. Некоторые шахматисты — собаководы.', '3. Некоторые шахматисты — боксёры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это могут быть разные собаководы: одни — шахматисты, другие — боксёры.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U5', seed: 6, text: ['В одном посёлке есть охотники, полуночники и каратисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Все охотники — полуночники.', '2. Некоторые полуночники — каратисты.', '3. Некоторые охотники — каратисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Каратисты могут оказаться среди тех полуночников, которые не охотники.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U20', seed: 62, text: ['В одном посёлке есть краеведы, хористы и полуночники. „Некоторые“ — хотя бы один, а может, и все.', '1. Все полуночники — хористы.', '2. Некоторые хористы — краеведы.', '3. Ни один из полуночников не краевед.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Неизвестно, есть ли полуночники среди тех краеведов, что хористы.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U22', seed: 98, text: ['В одном посёлке есть кофеманы, наездники и пловцы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все пловцы — кофеманы.', '2. Все наездники — кофеманы.', '3. Некоторые пловцы — наездники.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['И пловцы, и наездники — кофеманы, но это могут быть совсем разные люди.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U24', seed: 31, text: ['В одном посёлке есть нумизматы, волейболисты и дзюдоисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Все дзюдоисты — нумизматы.', '2. Некоторые нумизматы — волейболисты.', '3. Некоторые волейболисты — дзюдоисты.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Волейболисты могут оказаться среди тех нумизматов, которые не дзюдоисты.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U25', seed: 2, text: ['В одном посёлке есть геймеры, филателисты и рыболовы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все филателисты — рыболовы.', '2. Некоторые геймеры — рыболовы.', '3. Некоторые филателисты — геймеры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Геймеры могут оказаться среди тех рыболовов, которые не филателисты.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U2', seed: 5, text: ['В одном посёлке есть боксёры, шахматисты и собаководы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все боксёры — собаководы.', '2. Все шахматисты — собаководы.', '3. Некоторые шахматисты — боксёры.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Обе группы входят в число собаководов, но друг о друге ничего не сказано.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U23', seed: 22, text: ['В одном посёлке есть книголюбы, киноманы и хоккеисты. „Некоторые“ — хотя бы один, а может, и все.', '1. Все хоккеисты — книголюбы.', '2. Все киноманы — книголюбы.', '3. Некоторые хоккеисты — киноманы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['И киноманы, и хоккеисты — книголюбы, но это могут быть совсем разные люди.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U6', seed: 138, text: ['В одном посёлке есть геймеры, футболисты и теннисисты.', '1. Ни один из футболистов не геймер.', '2. Ни один из теннисистов не футболист.', '3. Ни один из теннисистов не геймер.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['О связи теннисистов и геймеров не сказано ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U9', seed: 52, text: ['В одном посёлке есть гребцы, рыболовы и кофеманы. „Некоторые“ — хотя бы один, а может, и все.', '1. Все рыболовы — гребцы.', '2. Некоторые кофеманы — рыболовы.', '3. Некоторые кофеманы — не гребцы.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Остальные кофеманы могут тоже входить в число гребцов, а могут и нет.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U28', seed: 2, text: ['В одном посёлке есть геймеры, филателисты и рыболовы.', '1. Все филателисты — геймеры.', '2. Ни один из филателистов не рыболов.', '3. Ни один из рыболовов не геймер.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Среди геймеров могут быть не только филателисты, но и рыболовы.', 'Ответ: неопределённо.'] },
  { id: 'l_cat', form: 'U8', seed: 2, text: ['В одном посёлке есть геймеры, филателисты и рыболовы.', '1. Все филателисты — геймеры.', '2. Ни один из рыболовов не филателист.', '3. Ни один из рыболовов не геймер.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Среди геймеров могут быть не только филателисты, но и рыболовы.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O1', seed: 1, text: ['1. Башня В выше, чем башня Б.', '2. Башня Б выше, чем башня А.', '3. Башня В выше, чем башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: В > Б > А.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O11', seed: 1, text: ['1. Башня В такой же высоты, как башня Б.', '2. Башня А такой же высоты, как башня Б.', '3. Башня В такой же высоты, как башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: А = Б = В.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O4', seed: 1, text: ['1. Башня В такой же высоты, как башня Б.', '2. Башня Б ниже, чем башня А.', '3. Башня В ниже, чем башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: А > Б = В.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O7', seed: 1, text: ['1. Башня В выше, чем башня Б.', '2. Башня А ниже, чем башня Б.', '3. Башня В выше, чем башня А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Выстрой по порядку: В > Б > А.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O8', seed: 1, text: ['1. Башня Г выше, чем башня А.', '2. Башня А выше, чем башня В.', '3. Башня В выше, чем башня Б.', '4. Башня Г выше, чем башня Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Выстрой по порядку: Г > А > В > Б.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O20', seed: 1, text: ['1. Башня Г выше, чем башня А.', '2. Башня А выше, чем башня В.', '3. Башня В выше, чем башня Б.', '4. Башня А выше, чем башня Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Выстрой по порядку: Г > А > В > Б.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O16', seed: 1, text: ['1. Башня Г выше, чем башня А.', '2. Башня А такой же высоты, как башня В.', '3. Башня В выше, чем башня Б.', '4. Башня Г выше, чем башня Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Выстрой по порядку: Г > А = В > Б.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O19', seed: 1, text: ['1. Башня Г выше, чем башня А.', '2. Башня В ниже, чем башня А.', '3. Башня В выше, чем башня Б.', '4. Башня Г выше, чем башня Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Выстрой по порядку: Г > А > В > Б.', 'Ответ: верно.'] },
  { id: 'l_order', form: 'O2', seed: 4, text: ['1. Мешок Б тяжелее, чем мешок А.', '2. Мешок А тяжелее, чем мешок В.', '3. Мешок В тяжелее, чем мешок Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['По порядку выходит иначе: Б > А > В.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O3', seed: 4, text: ['1. Мешок Б тяжелее, чем мешок А.', '2. Мешок А тяжелее, чем мешок В.', '3. Мешок Б весит столько же, сколько мешок В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['По порядку выходит иначе: Б > А > В.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O13', seed: 4, text: ['1. Мешок Б весит столько же, сколько мешок А.', '2. Мешок А тяжелее, чем мешок В.', '3. Мешок В тяжелее, чем мешок Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['По порядку выходит иначе: А = Б > В.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O9', seed: 10, text: ['1. Ящик Г легче, чем ящик А.', '2. Ящик Б легче, чем ящик Г.', '3. Ящик В легче, чем ящик Б.', '4. Ящик Г легче, чем ящик В.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['По порядку выходит иначе: А > Г > Б > В.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O21', seed: 4, text: ['1. Мешок В легче, чем мешок Б.', '2. Мешок А легче, чем мешок В.', '3. Мешок Г легче, чем мешок А.', '4. Мешок Б легче, чем мешок Г.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['По порядку выходит иначе: Б > В > А > Г.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O18', seed: 10, text: ['1. Ящик Г легче, чем ящик А.', '2. Ящик Г тяжелее, чем ящик Б.', '3. Ящик Б тяжелее, чем ящик В.', '4. Ящик Г легче, чем ящик В.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['По порядку выходит иначе: А > Г > Б > В.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O23', seed: 4, text: ['1. Мешок В легче, чем мешок Б.', '2. Мешок А весит столько же, сколько мешок В.', '3. Мешок Г легче, чем мешок А.', '4. Мешок Б легче, чем мешок Г.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['По порядку выходит иначе: Б > А = В > Г.', 'Ответ: неверно.'] },
  { id: 'l_order', form: 'O12', seed: 2, text: ['1. Поезд Г быстрее, чем поезд А.', '2. Поезд В быстрее, чем поезд Б.', '3. Поезд Г быстрее, чем поезд В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Поезда А и Г не сравнивали ни с Б, ни с В.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O5', seed: 2, text: ['1. Поезд А быстрее, чем поезд В.', '2. Поезд А быстрее, чем поезд Б.', '3. Поезд В быстрее, чем поезд Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Поезда Б и В сравнивали только с А, но не друг с другом.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O6', seed: 5, text: ['1. Лодка Б медленнее, чем лодка А.', '2. Лодка Б медленнее, чем лодка В.', '3. Лодка В медленнее, чем лодка А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Лодки А и В сравнивали только с Б, но не друг с другом.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O14', seed: 2, text: ['1. Верёвка А длиннее, чем верёвка Б.', '2. Верёвка В длиннее, чем верёвка Б.', '3. Верёвка А такой же длины, как верёвка В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Верёвки А и В сравнивали только с Б, но не друг с другом.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O15', seed: 2, text: ['1. Поезд А быстрее, чем поезд В.', '2. Поезд В медленнее, чем поезд Б.', '3. Поезд А медленнее, чем поезд Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Поезда А и Б сравнивали только с В, но не друг с другом.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O17', seed: 2, text: ['1. Верёвка Г такой же длины, как верёвка А.', '2. Верёвка А длиннее, чем верёвка В.', '3. Верёвка Б длиннее, чем верёвка В.', '4. Верёвка Г длиннее, чем верёвка Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Верёвки Б и Г не сравнивали друг с другом, а Б сравнивали только с В.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O10', seed: 5, text: ['1. Лодка А быстрее, чем лодка Б.', '2. Лодка Б быстрее, чем лодка Г.', '3. Лодка В быстрее, чем лодка Г.', '4. Лодка А быстрее, чем лодка В.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Лодки А и В не сравнивали друг с другом, а В сравнивали только с Г.', 'Ответ: неопределённо.'] },
  { id: 'l_order', form: 'O22', seed: 2, text: ['1. Поезд Г быстрее, чем поезд А.', '2. Поезд А быстрее, чем поезд В.', '3. Поезд Б быстрее, чем поезд В.', '4. Поезд А быстрее, чем поезд Б.', 'Первые три утверждения верны. Верно ли четвёртое?'], solution: ['Поезда А и Б не сравнивали друг с другом, а Б сравнивали только с В.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R5', seed: 1, text: ['1. Сосед В позвонил соседу Б.', '2. Сосед Б позвонил соседу А.', '3. Сосед В позвонил соседу Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это просто первое утверждение.', 'Ответ: верно.'] },
  { id: 'l_rel', form: 'R7', seed: 1, text: ['1. Сосед В позвонил соседу Б.', '2. Сосед Б позвонил соседу А.', '3. Соседу Б позвонил сосед В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это первое утверждение, только слова переставлены.', 'Ответ: верно.'] },
  { id: 'l_rel', form: 'R10', seed: 1, text: ['1. Сосед В позвонил соседу Б.', '2. Сосед Б не позвонил соседу А.', '3. Соседу А не позвонил сосед Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это второе утверждение, только слова переставлены.', 'Ответ: верно.'] },
  { id: 'l_rel', form: 'R16', seed: 3, text: ['1. Сосед Б написал соседу В.', '2. Сосед В не написал соседу А.', '3. Соседу В написал сосед Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это первое утверждение, только слова переставлены.', 'Ответ: верно.'] },
  { id: 'l_rel', form: 'R4', seed: 10, text: ['1. Сосед В написал соседу А.', '2. Сосед А написал соседу Б.', '3. Сосед А не написал соседу Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это прямо противоречит второму утверждению.', 'Ответ: неверно.'] },
  { id: 'l_rel', form: 'R17', seed: 4, text: ['1. Сосед Б отказал соседу А.', '2. Сосед А отказал соседу В.', '3. Сосед Б не отказал соседу А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это прямо противоречит первому утверждению.', 'Ответ: неверно.'] },
  { id: 'l_rel', form: 'R8', seed: 10, text: ['1. Сосед В написал соседу А.', '2. Сосед А не написал соседу Б.', '3. Сосед А написал соседу Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это прямо противоречит второму утверждению.', 'Ответ: неверно.'] },
  { id: 'l_rel', form: 'R13', seed: 4, text: ['1. Сосед Б отказал соседу А.', '2. Сосед А не отказал соседу В.', '3. Сосед Б не отказал соседу А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это прямо противоречит первому утверждению.', 'Ответ: неверно.'] },
  { id: 'l_rel', form: 'R11', seed: 10, text: ['1. Сосед В написал соседу А.', '2. Сосед А не написал соседу Б.', '3. Соседу А не написал сосед В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это противоречит первому утверждению, слова только переставлены.', 'Ответ: неверно.'] },
  { id: 'l_rel', form: 'R15', seed: 4, text: ['1. Сосед Б отказал соседу А.', '2. Сосед А не отказал соседу В.', '3. Соседу В отказал сосед А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Это противоречит второму утверждению, слова только переставлены.', 'Ответ: неверно.'] },
  { id: 'l_rel', form: 'R6', seed: 5, text: ['1. Сосед А пожаловался соседу Б.', '2. Сосед Б пожаловался соседу В.', '3. Сосед В пожаловался соседу А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и Б и про Б и В. Про В и А — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R18', seed: 2, text: ['1. Сосед А посочувствовал соседу В.', '2. Сосед В посочувствовал соседу Б.', '3. Сосед В не посочувствовал соседу А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и В и про В и Б. В обратную сторону, от В к А, — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R9', seed: 5, text: ['1. Сосед А пожаловался соседу Б.', '2. Сосед Б не пожаловался соседу В.', '3. Сосед В не пожаловался соседу А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и Б и про Б и В. Про В и А — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R14', seed: 6, text: ['1. Сосед Б написал соседу В.', '2. Сосед В написал соседу А.', '3. Соседу В написал сосед А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей Б и В и про В и А. В обратную сторону, от А к В, — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R19', seed: 22, text: ['1. Сосед В помог соседу А.', '2. Сосед А помог соседу Б.', '3. Соседу В помог сосед Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и А и про А и Б. Про Б и В — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R20', seed: 86, text: ['1. Сосед В оставил записку соседу Б.', '2. Сосед Б оставил записку соседу А.', '3. Соседу В оставил записку сосед Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и Б и про Б и А. В обратную сторону, от Б к В, — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R21', seed: 191, text: ['1. Сосед А посочувствовал соседу В.', '2. Сосед В посочувствовал соседу Б.', '3. Соседу Б посочувствовал сосед А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и В и про В и Б. Про А и Б — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R22', seed: 52, text: ['1. Сосед Б открыл дверь соседу А.', '2. Сосед А не открыл дверь соседу В.', '3. Сосед Б открыл дверь соседу В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей Б и А и про А и В. Про Б и В — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R23', seed: 2, text: ['1. Сосед А посочувствовал соседу В.', '2. Сосед В не посочувствовал соседу Б.', '3. Сосед А не посочувствовал соседу Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и В и про В и Б. Про А и Б — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R24', seed: 36, text: ['1. Сосед В позвонил соседу А.', '2. Сосед А не позвонил соседу Б.', '3. Сосед Б позвонил соседу В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и А и про А и Б. Про Б и В — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R1', seed: 5, text: ['1. Сосед А пожаловался соседу Б.', '2. Сосед Б пожаловался соседу В.', '3. Сосед А пожаловался соседу В.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и Б и про Б и В. Про А и В — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R2', seed: 22, text: ['1. Сосед В помог соседу А.', '2. Сосед А помог соседу Б.', '3. Сосед В не помог соседу Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и А и про А и Б. Про В и Б — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R3', seed: 62, text: ['1. Сосед А посочувствовал соседу Б.', '2. Сосед Б посочувствовал соседу В.', '3. Сосед Б посочувствовал соседу А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и Б и про Б и В. В обратную сторону, от Б к А, — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R12', seed: 98, text: ['1. Сосед В оставил записку соседу А.', '2. Сосед А не оставил записку соседу Б.', '3. Соседу В оставил записку сосед А.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей В и А и про А и Б. В обратную сторону, от А к В, — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R25', seed: 31, text: ['1. Сосед А позвонил соседу В.', '2. Сосед В не позвонил соседу Б.', '3. Соседу А не позвонил сосед Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и В и про В и Б. Про Б и А — ничего.', 'Ответ: неопределённо.'] },
  { id: 'l_rel', form: 'R26', seed: 2, text: ['1. Сосед А посочувствовал соседу В.', '2. Сосед В не посочувствовал соседу Б.', '3. Соседу В не посочувствовал сосед Б.', 'Первые два утверждения верны. Верно ли третье?'], solution: ['Сказано только про соседей А и В и про В и Б. В обратную сторону, от Б к В, — ничего.', 'Ответ: неопределённо.'] },
];

describe('one task of each form, word for word', () => {
  it('covers the 101 forms', () => {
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

const premisesOf = (item: TaskItem): string[] => choiceOf(item).context.slice(item.pattern === 'l_cat' ? 1 : 0, -1).map((l) => l.replace(/^\d+\. /, ''));
const orderKindOf = (item: TaskItem): OrderKind => ORDER_KINDS[num(item.params, 'wrap')] ?? (ORDER_KINDS[0] as OrderKind);

const FEATURES: Readonly<Record<Id, readonly [string, (item: TaskItem) => string][]>> = {
  l_cat: [
    ['всего', () => 'все задания'],
    ['в выводе «некоторые»', (item) => (/некоторые/i.test(conclusionOf(item)) ? 'да' : 'нет')],
    ['вывод отрицательный («ни один», «— не»)', (item) => (/^Ни | — не /.test(conclusionOf(item)) ? 'да' : 'нет')],
    ['форма вывода', (item) => catShape(conclusionOf(item))],
    ['виды двух утверждений', (item) => premisesOf(item).map(catShape).sort().join(' + ')],
    ['«некоторые» в задании (пояснение в рамке)', (item) => (choiceOf(item).context[0]?.includes('„Некоторые“') === true ? 'да' : 'нет')],
    ['утверждения переставлены', (item) => String(item.params['swap'])],
    ['порядок групп в рамке', frameOrder],
    ['средняя длина трёх существительных', (item) => {
      const mean = (['a', 'b', 'c'] as const).reduce((sum, k) => sum + str(item.params, k).length, 0) / 3;
      return mean < 8 ? 'до 8' : mean < 9.5 ? '8–9,4' : 'от 9,5';
    }],
  ],
  l_order: [
    ['всего', () => 'все задания'],
    ['число утверждений', (item) => String(choiceOf(item).context.length - 1)],
    ['«=» в выводе', (item) => (/столько же|такой же/.test(conclusionOf(item)) ? 'да' : 'нет')],
    ['«=» в утверждениях', (item) => (premisesOf(item).some((l) => /столько же|такой же/.test(l)) ? 'да' : 'нет')],
    ['слова «выше» и «ниже» (и подобные) вперемешку', (item) => {
      const kind = orderKindOf(item);
      const lines = [...premisesOf(item), conclusionOf(item)];
      return lines.some((l) => l.includes(` ${kind.more},`)) && lines.some((l) => l.includes(` ${kind.less},`)) ? 'да' : 'нет';
    }],
    ['утверждения оставляют один порядок (логика)', (item) => {
      const kind = orderKindOf(item);
      return onlyOrder(premisesOf(item).map((l) => readOrder(l, kind))) === null ? 'нет' : 'да';
    }],
    ['предмет', (item) => orderKindOf(item).noun],
    ['переворот слов', (item) => String(item.params['flip'])],
  ],
  l_rel: [
    ['всего', () => 'все задания'],
    ['вывод отрицательный', (item) => (conclusionOf(item).includes(' не ') ? 'да' : 'нет')],
    ['в утверждениях есть «не»', (item) => (premisesOf(item).some((l) => l.includes(' не ')) ? 'да' : 'нет')],
    ['в выводе слова переставлены («Соседу … сосед …»)', (item) => (conclusionOf(item).startsWith('Соседу ') ? 'да' : 'нет')],
    ['вывод дословно повторяет утверждение (логика)', (item) => (premisesOf(item).includes(conclusionOf(item)) ? 'да' : 'нет')],
    ['пара соседей в выводе', (item) => {
      const verb = REL_VERBS[num(item.params, 'wrap')]?.yes ?? '';
      const [x, y] = readRel(conclusionOf(item), verb);
      const p = item.params;
      const pairOf = `${x}${y}`;
      if (pairOf === `${str(p, 'x')}${str(p, 'y')}` || pairOf === `${str(p, 'y')}${str(p, 'z')}`) return 'та же, что в утверждении';
      if (pairOf === `${str(p, 'y')}${str(p, 'x')}` || pairOf === `${str(p, 'z')}${str(p, 'y')}`) return 'обратная';
      return 'не названа в утверждениях (логика)';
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

    it.each(IDS)('%s: the verdict by surface features, 3000 tasks at targets 850…1350', (id) => {
      const items = Array.from({ length: 3000 }, (_, i) => generateTask(id, i + 1, createRng(deriveSeed(i + 1, 'cue-target')).pick(TARGETS)));
      const out = [`${id}: 3000 заданий, targetD равномерно из 850, 900, …, 1350`];
      for (const [title, feature] of FEATURES[id]) out.push('', table(title, items, feature));
      process.stdout.write(`${out.join('\n')}\n\n`);
    });

    it('the verdict by target: 600 tasks per target through generateTask', () => {
      const out = ['| targetD | l_cat в / н / ? | l_order в / н / ? | l_rel в / н / ? |', '|---|---|---|---|'];
      for (const targetD of TARGETS) {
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
