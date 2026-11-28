/**
 * Syllogisms from forms (spec §3.6): l_cat — statements about groups of people, l_order — comparisons of objects,
 * l_rel — relations that do not pass along a chain. A task is a form of its table filled with the words of nouns.ts.
 * The verdict is drawn equally, then the form of that verdict nearest to the target D (ties by the rng). The verdict of
 * every form is proved by enumeration: verdictByModels and verdictByOrders here, the relations in the test.
 */
import type { Rng } from '../../engine/rng';
import { patternOwner } from '../../engine/types';
import { answerLine } from '../tasks/draft';
import type { AnswerSpec, PatternDef, TaskDraft } from '../tasks/types';
import type { Verdict3 } from '../verbal/bankTypes';
import { HOBBY_NOUNS, ORDER_KINDS, REL_VERBS, type HobbyNoun, type OrderKind, type RelVerb } from './nouns';

// ---------------------------------------------------------------------------------------------------------------
// Common to the three patterns

/** The options of fixed meaning (§3.1): never shuffled, always in this order. */
const OPTIONS: readonly string[] = ['верно', 'неверно', 'неопределённо'];
const KEY: Readonly<Record<Verdict3, number>> = { true: 0, false: 1, unknown: 2 };
const VERDICTS: readonly Verdict3[] = ['true', 'false', 'unknown'];
/** The question by the number of statements (§3.6). */
const STEMS: Readonly<Record<2 | 3, string>> = {
  2: 'Первые два утверждения верны. Верно ли третье?',
  3: 'Первые три утверждения верны. Верно ли четвёртое?',
};
/** §2.6 rule 4: a line of the solution. */
const MAX_LINE = 90;

interface Form {
  /** «C1», «O7», «R5»: the row of the spec's table. */
  name: string;
  verdict: Verdict3;
  d: number;
}

/** «верно» when the conclusion holds in every model left, «неверно» when in none; RangeError when no model is left. */
function verdictOf(outcomes: ReadonlySet<boolean>, who: string): Verdict3 {
  if (outcomes.size === 0) throw new RangeError(`${who}: no model satisfies the statements`);
  if (outcomes.size === 2) return 'unknown';
  return outcomes.has(true) ? 'true' : 'false';
}

/** The forms of a verdict nearest to targetD (all of them at equal distance). */
function nearestOf<F extends Form>(forms: readonly F[], verdict: Verdict3, targetD: number): F[] {
  const own = forms.filter((f) => f.verdict === verdict);
  const gap = Math.min(...own.map((f) => Math.abs(f.d - targetD)));
  return own.filter((f) => Math.abs(f.d - targetD) === gap);
}

/** The verdict equally likely, then the form of that verdict nearest to targetD; at equal distance — by the rng (§3.6.1). */
function pickForm<F extends Form>(forms: readonly F[], targetD: number, rng: Rng): F {
  return rng.pick(nearestOf(forms, rng.pick(VERDICTS), targetD));
}

/** The chance of each form at targetD, by the rule of pickForm: each verdict 1/3, shared equally by its nearest forms. */
export function formChances(forms: readonly Form[], targetD: number): Map<string, number> {
  const chances = new Map<string, number>();
  for (const verdict of VERDICTS) {
    const near = nearestOf(forms, verdict, targetD);
    for (const f of near) chances.set(f.name, (chances.get(f.name) ?? 0) + 1 / VERDICTS.length / near.length);
  }
  return chances;
}

/** The first of at most `tries` draws that fits, or null: build then gives up, and the next attempt starts anew. */
export function firstFitting<T>(rng: Rng, tries: number, draw: (rng: Rng) => T, fits: (t: T) => boolean): T | null {
  for (let i = 0; i < tries; i++) {
    const t = draw(rng);
    if (fits(t)) return t;
  }
  return null;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Letters for the variables of a form, in order: «X» gets the first letter, «Y» the second; a variable left over gets ''. */
function lettersOf<K extends string>(names: readonly K[], letters: readonly string[]): Readonly<Record<K, string>> {
  return Object.fromEntries(names.map((name, i) => [name, letters.at(i) ?? ''])) as Record<K, string>;
}

interface Lines {
  /** The lines above the question: the frame of l_cat, then the statements and the conclusion, numbered (Р8). */
  context: readonly string[];
  /** How many statements come before the conclusion. */
  statements: 2 | 3;
  /** The explanation: the first line of the solution. */
  why: string;
}

/** The task of a form: the three options in their fixed order, the explanation and the answer line (§3.6). */
function draftOf(form: Form, stage: number, lines: Lines, baseLimitMs: number, params: Readonly<Record<string, number | string>>): TaskDraft {
  const prompt = { kind: 'choice' as const, stem: STEMS[lines.statements], context: [...lines.context], options: [...OPTIONS], order: [0, 1, 2] };
  const answer: AnswerSpec = { kind: 'choice', key: KEY[form.verdict], options: OPTIONS.length };
  return {
    difficulty: form.d,
    prompt,
    answer,
    solution: [lines.why, answerLine(answer, prompt)],
    column: null,
    baseLimitMs,
    params: { ...params, stage, form: form.name },
  };
}

const numbered = (sentences: readonly string[]): string[] => sentences.map((s, i) => `${String(i + 1)}. ${s}`);

// ---------------------------------------------------------------------------------------------------------------
// l_cat: statements about groups (§3.6.1)

export type Group = 'A' | 'B' | 'C';
/** Все, Ни, Нек, НекНе of the spec. */
export type Quantifier = 'all' | 'none' | 'some' | 'someNot';
export interface CatStatement {
  q: Quantifier;
  x: Group;
  y: Group;
}
export type GroupNouns = Readonly<Record<Group, HobbyNoun>>;
export interface CatForm extends Form {
  premises: readonly [CatStatement, CatStatement];
  conclusion: CatStatement;
  why: (g: GroupNouns) => string;
}

const statement =
  (q: Quantifier) =>
  (x: Group, y: Group): CatStatement => ({ q, x, y });
const all = statement('all');
const none = statement('none');
const some = statement('some');
const someNot = statement('someNot');

function catForm(name: string, premises: readonly [CatStatement, CatStatement], conclusion: CatStatement, verdict: Verdict3, d: number, why: (g: GroupNouns) => string): CatForm {
  return { name, premises, conclusion, verdict, d, why };
}

/**
 * The explanations of the table, their slots in the case the sentence needs («входят в число {B.genPl}», «среди
 * {B.genPl}»). C1, C2, C9, C4, C8, U3 and U8 are worded shorter than in the review's table so that every explanation
 * fits 90 characters with any three nouns of the list.
 */
const bothInB = ({ B }: GroupNouns): string => `Обе группы входят в число ${B.genPl}, но друг о друге ничего не сказано.`;
const noneOfCInB = ({ A, B, C }: GroupNouns): string => `Все ${A.nomPl} — среди ${B.genPl}, а среди ${B.genPl} нет ${C.genPl}.`;
const restOfA = ({ A, B }: GroupNouns): string => `Про ${A.genPl}, которые не ${B.nomPl}, ничего не сказано.`;
const onlyNoBInC = ({ B, C }: GroupNouns): string => `Про ${C.genPl} известно только, что среди них нет ${B.genPl}.`;
const anyAAmongC = ({ A, B, C }: GroupNouns): string => `Неизвестно, есть ли ${A.nomPl} среди тех ${C.genPl}, что ${B.nomPl}.`;
const chainABC = ({ A, B, C }: GroupNouns): string => `Все ${A.nomPl} — среди ${B.genPl}, а все ${B.nomPl} — среди ${C.genPl}.`;
const cAmongBNotA = ({ A, B, C }: GroupNouns): string => `${cap(C.nomPl)} могут оказаться среди тех ${B.genPl}, которые не ${A.nomPl}.`;
/** U8, U27, U28: the middle group may hold more than A, and C may be among the rest of it. */
const notOnlyAInB = ({ A, B, C }: GroupNouns): string => `Среди ${B.genPl} могут быть не только ${A.nomPl}, но и ${C.nomPl}.`;
/** The trap of L-R39 (U21–U23): two groups inside the middle one say nothing about each other. */
const bothInsideB = ({ A, B, C }: GroupNouns): string => `И ${A.nomPl}, и ${C.nomPl} — ${B.nomPl}, но это могут быть совсем разные люди.`;

/**
 * The table of L-R31 with the forms of L-R37 (C10, F11–F13, U12–U20: every quantifier combination that can hold two
 * verdicts holds both) and of L-R41 (C11, U21–U26: the trap «все A — B, все C — B ⇒ некоторые A — C?» at 1200, 1250
 * and 1300 — the «верно» forms of its cell stand at 1200 and 1300 (C6, C5) and both come at the targets between; C8
 * stands alone at 1350 —, and the rows that keep the cells it shares a D with) and of L-R47 (U27, U28:
 * «неопределённо» rows of «Ни | Все + Ни», which held «верно» 75 % at integer targets), in its order (stage = the row
 * number): every verdict has a form at dMin 1050 and at dMax 1350, its forms at most 100 apart, so each verdict comes
 * equally at every target.
 */
export const CAT_FORMS: readonly CatForm[] = [
  catForm('C1', [all('A', 'B'), all('B', 'C')], all('A', 'C'), 'true', 1050, chainABC),
  catForm('C2', [all('A', 'B'), none('B', 'C')], none('A', 'C'), 'true', 1050, noneOfCInB),
  catForm('C3', [some('A', 'B'), all('B', 'C')], some('A', 'C'), 'true', 1050, ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, входят и в число ${C.genPl}.`),
  catForm('C9', [all('A', 'B'), none('B', 'C')], none('C', 'A'), 'true', 1100, noneOfCInB),
  catForm('C10', [all('A', 'B'), none('B', 'C')], someNot('C', 'A'), 'true', 1100, ({ A, C }) => `Ни один из ${C.genPl} не входит в число ${A.genPl}, а ${C.nomPl} в посёлке есть.`),
  catForm('C4', [some('A', 'B'), none('B', 'C')], someNot('A', 'C'), 'true', 1150, ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, не могут быть среди ${C.genPl}.`),
  catForm('C7', [all('A', 'B'), none('C', 'B')], none('A', 'C'), 'true', 1150, ({ A, B, C }) => `Все ${A.nomPl} — среди ${B.genPl}, а из ${C.genPl} там никого нет.`),
  catForm('C6', [all('A', 'B'), all('B', 'C')], some('A', 'C'), 'true', 1200, ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}, значит, некоторые — тем более.`),
  catForm('C11', [all('B', 'C'), all('A', 'B')], all('A', 'C'), 'true', 1250, chainABC),
  catForm('C5', [all('B', 'A'), all('B', 'C')], some('A', 'C'), 'true', 1300, ({ A, B, C }) => `Каждый из ${B.genPl} — и ${A.nomSg}, и ${C.nomSg} сразу.`),
  catForm('C8', [all('A', 'B'), all('B', 'C')], some('C', 'A'), 'true', 1350, ({ A, C }) => `Все ${A.nomPl} — ${C.nomPl}: эти люди и есть ${C.nomPl}, которые ${A.nomPl}.`),
  catForm('F1', [all('A', 'B'), all('B', 'C')], none('A', 'C'), 'false', 1050, ({ A, C }) => `Наоборот: все ${A.nomPl} входят в число ${C.genPl}.`),
  catForm('F4', [all('A', 'B'), none('B', 'C')], all('A', 'C'), 'false', 1050, ({ A, C }) => `Ни один из ${A.genPl} не входит в число ${C.genPl}.`),
  catForm('F11', [all('B', 'A'), some('B', 'C')], none('C', 'A'), 'false', 1050, ({ A, B, C }) => `Те ${B.nomPl}, что входят в число ${C.genPl}, входят и в число ${A.genPl}.`),
  catForm('F9', [all('A', 'B'), none('B', 'C')], some('C', 'A'), 'false', 1100, ({ A, C }) => `Ни один из ${C.genPl} не может входить в число ${A.genPl}.`),
  catForm('F2', [all('A', 'B'), all('B', 'C')], someNot('A', 'C'), 'false', 1150, ({ A, C }) => `Все ${A.nomPl} входят в число ${C.genPl}, исключений нет.`),
  catForm('F3', [all('A', 'B'), none('B', 'C')], some('A', 'C'), 'false', 1150, ({ A, C }) => `Ни один из ${A.genPl} не может входить в число ${C.genPl}.`),
  catForm('F7', [some('A', 'B'), none('B', 'C')], all('A', 'C'), 'false', 1150, ({ A, B, C }) => `Те ${A.nomPl}, что входят в число ${B.genPl}, в число ${C.genPl} не входят.`),
  catForm('F5', [some('A', 'B'), all('B', 'C')], none('A', 'C'), 'false', 1200, ({ A, C }) => `Некоторые ${A.nomPl} точно входят в число ${C.genPl}.`),
  catForm('F8', [none('A', 'B'), all('C', 'B')], some('A', 'C'), 'false', 1250, ({ A, B, C }) => `Все ${C.nomPl} — среди ${B.genPl}, а ${A.genPl} среди них нет.`),
  catForm('F10', [all('B', 'A'), none('B', 'C')], all('A', 'C'), 'false', 1300, ({ A, B, C }) => `Каждый из ${B.genPl} — ${A.nomSg}, но не ${C.nomSg}.`),
  catForm('F6', [all('B', 'A'), all('B', 'C')], none('A', 'C'), 'false', 1350, ({ A, B, C }) => `Каждый из ${B.genPl} — и ${A.nomSg}, и ${C.nomSg}.`),
  catForm('F12', [all('B', 'A'), someNot('B', 'C')], all('A', 'C'), 'false', 1350, ({ A, B, C }) => `Те ${B.nomPl}, что не ${C.nomPl}, входят в число ${A.genPl}.`),
  catForm('F13', [all('A', 'B'), someNot('C', 'B')], all('C', 'A'), 'false', 1350, ({ A, B, C }) => `Те ${C.nomPl}, что не ${B.nomPl}, не входят и в число ${A.genPl}.`),
  catForm('U10', [all('A', 'B'), all('A', 'C')], all('B', 'C'), 'unknown', 1050, ({ A, B }) => `Про ${B.genPl}, которые не ${A.nomPl}, ничего не сказано.`),
  catForm('U12', [all('B', 'A'), none('C', 'B')], some('A', 'C'), 'unknown', 1050, restOfA),
  catForm('U13', [all('B', 'A'), none('C', 'B')], all('C', 'A'), 'unknown', 1050, onlyNoBInC),
  catForm('U14', [all('A', 'B'), all('C', 'B')], none('A', 'C'), 'unknown', 1050, bothInB),
  catForm('U7', [some('A', 'B'), all('B', 'C')], all('A', 'C'), 'unknown', 1100, ({ A }) => `Про остальных ${A.genPl} ничего не известно.`),
  catForm('U15', [all('B', 'A'), none('B', 'C')], all('C', 'A'), 'unknown', 1100, onlyNoBInC),
  catForm('U16', [all('B', 'A'), none('C', 'B')], none('A', 'C'), 'unknown', 1100, restOfA),
  catForm('U27', [all('A', 'B'), none('C', 'A')], none('B', 'C'), 'unknown', 1100, notOnlyAInB),
  catForm('U17', [all('A', 'B'), some('C', 'B')], none('A', 'C'), 'unknown', 1150, anyAAmongC),
  catForm('U1', [all('A', 'B'), all('C', 'B')], all('A', 'C'), 'unknown', 1200, bothInB),
  catForm('U3', [all('A', 'B'), all('B', 'C')], all('C', 'A'), 'unknown', 1200, ({ A, C }) => `Все ${A.nomPl} — ${C.nomPl}, но среди ${C.genPl} могут быть и другие.`),
  catForm('U11', [some('A', 'B'), none('B', 'C')], some('A', 'C'), 'unknown', 1200, ({ A, B }) => `Про ${A.genPl}, которые не ${B.nomPl}, ничего не сказано.`),
  catForm('U18', [all('A', 'B'), some('C', 'B')], some('A', 'C'), 'unknown', 1200, anyAAmongC),
  catForm('U19', [all('A', 'B'), some('C', 'B')], some('C', 'A'), 'unknown', 1200, anyAAmongC),
  catForm('U21', [all('A', 'B'), all('C', 'B')], some('C', 'A'), 'unknown', 1200, bothInsideB),
  catForm('U26', [all('A', 'B'), some('B', 'C')], none('C', 'A'), 'unknown', 1200, anyAAmongC),
  catForm('U4', [some('A', 'B'), some('B', 'C')], some('A', 'C'), 'unknown', 1250, ({ A, B, C }) => `Это могут быть разные ${B.nomPl}: одни — ${A.nomPl}, другие — ${C.nomPl}.`),
  catForm('U5', [all('A', 'B'), some('B', 'C')], some('A', 'C'), 'unknown', 1250, cAmongBNotA),
  catForm('U20', [all('A', 'B'), some('B', 'C')], none('A', 'C'), 'unknown', 1250, anyAAmongC),
  catForm('U22', [all('C', 'B'), all('A', 'B')], some('A', 'C'), 'unknown', 1250, bothInsideB),
  catForm('U24', [all('A', 'B'), some('B', 'C')], some('C', 'A'), 'unknown', 1250, cAmongBNotA),
  catForm('U25', [all('A', 'C'), some('B', 'C')], some('A', 'B'), 'unknown', 1250, ({ A, B, C }) => `${cap(B.nomPl)} могут оказаться среди тех ${C.genPl}, которые не ${A.nomPl}.`),
  catForm('U2', [all('A', 'B'), all('C', 'B')], some('A', 'C'), 'unknown', 1300, bothInB),
  catForm('U23', [all('C', 'B'), all('A', 'B')], some('C', 'A'), 'unknown', 1300, bothInsideB),
  catForm('U6', [none('A', 'B'), none('B', 'C')], none('A', 'C'), 'unknown', 1300, ({ A, C }) => `О связи ${A.genPl} и ${C.genPl} не сказано ничего.`),
  catForm('U9', [some('A', 'B'), all('B', 'C')], someNot('A', 'C'), 'unknown', 1300, ({ A, C }) => `Остальные ${A.nomPl} могут тоже входить в число ${C.genPl}, а могут и нет.`),
  catForm('U28', [all('A', 'B'), none('A', 'C')], none('C', 'B'), 'unknown', 1300, notOnlyAInB),
  catForm('U8', [all('A', 'B'), none('C', 'A')], none('C', 'B'), 'unknown', 1350, notOnlyAInB),
];

/** Region r (1…7) of the diagram of three sets: its people are in A when r & 1, in B when r & 2, in C when r & 4. */
const GROUP_BIT: Readonly<Record<Group, number>> = { A: 1, B: 2, C: 4 };
const REGIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
/** The regions where `test` holds, as bits of a model: bit r − 1 stands for region r. */
const regionsWhere = (test: (r: number) => boolean): number => REGIONS.reduce((bits, r) => (test(r) ? bits | (1 << (r - 1)) : bits), 0);

/**
 * The test of a statement on a model (the bits of the regions that have people): «все X — Y» — no one in X outside Y;
 * «ни один из X не Y» — no one in both; «некоторые X — Y» — someone in both; «некоторые X — не Y» — someone in X
 * outside Y.
 */
function holdsOn(s: CatStatement): (model: number) => boolean {
  const [x, y] = [GROUP_BIT[s.x], GROUP_BIT[s.y]];
  const both = regionsWhere((r) => (r & x) !== 0 && (r & y) !== 0);
  const onlyX = regionsWhere((r) => (r & x) !== 0 && (r & y) === 0);
  switch (s.q) {
    case 'all':
      return (model) => (model & onlyX) === 0;
    case 'none':
      return (model) => (model & both) === 0;
    case 'some':
      return (model) => (model & both) !== 0;
    case 'someNot':
      return (model) => (model & onlyX) !== 0;
  }
}

/**
 * The verdict by models (§3.6.1): each of the 7 regions of the diagram of A, B, C is empty or not (128 models); those
 * where A, B and C have people (the frame says so) and every premise holds are left. «Некоторые» is at least one, maybe
 * all. RangeError when no model is left.
 */
export function verdictByModels(premises: readonly CatStatement[], conclusion: CatStatement): Verdict3 {
  const groups = (['A', 'B', 'C'] as const).map((g) => regionsWhere((r) => (r & GROUP_BIT[g]) !== 0));
  const [given, claimed] = [premises.map(holdsOn), holdsOn(conclusion)];
  const outcomes = new Set<boolean>();
  for (let model = 0; model < 2 ** REGIONS.length; model++) {
    if (groups.some((g) => (model & g) === 0)) continue;
    if (given.every((holds) => holds(model))) outcomes.add(claimed(model));
  }
  return verdictOf(outcomes, 'verdictByModels');
}

/** The templates of §3.6.1. */
function catSentence(s: CatStatement, g: GroupNouns): string {
  const [x, y] = [g[s.x], g[s.y]];
  switch (s.q) {
    case 'all':
      return `Все ${x.nomPl} — ${y.nomPl}.`;
    case 'none':
      return `Ни один из ${x.genPl} не ${y.nomSg}.`;
    case 'some':
      return `Некоторые ${x.nomPl} — ${y.nomPl}.`;
    case 'someNot':
      return `Некоторые ${x.nomPl} — не ${y.nomPl}.`;
  }
}

const SOME_NOTE = '„Некоторые“ — хотя бы один, а может, и все.';
/** The six orders of the groups in the frame (params.frame is the number of one); 0 is the spec's A, B, C. */
const FRAME_ORDERS: readonly (readonly [Group, Group, Group])[] = [
  ['A', 'B', 'C'],
  ['A', 'C', 'B'],
  ['B', 'A', 'C'],
  ['B', 'C', 'A'],
  ['C', 'A', 'B'],
  ['C', 'B', 'A'],
];
/**
 * The limit of the stem with the context of l_cat (L-R31): with the spec's frame, the note on «некоторые» and three
 * numbered statements, any three nouns of the list fit every form (the test checks every ordered triple; C4 reaches 288).
 */
export const CAT_TEXT_LIMIT = 290;

function threeNouns(rng: Rng): GroupNouns {
  const A = rng.pick(HOBBY_NOUNS);
  const B = rng.pick(HOBBY_NOUNS.filter((n) => n !== A));
  const C = rng.pick(HOBBY_NOUNS.filter((n) => n !== A && n !== B));
  return { A, B, C };
}

/** The frame, with the note on «некоторые» when the word is there (§3.6.1); the statements, the conclusion; the explanation. */
function catLines(form: CatForm, g: GroupNouns, swap: boolean, frame: readonly [Group, Group, Group]): Lines {
  const statements = [...(swap ? [form.premises[1], form.premises[0]] : form.premises), form.conclusion];
  const note = statements.some((s) => s.q === 'some' || s.q === 'someNot') ? ` ${SOME_NOTE}` : '';
  const [first, second, third] = frame;
  const frameLine = `В одном посёлке есть ${g[first].nomPl}, ${g[second].nomPl} и ${g[third].nomPl}.${note}`;
  return { context: [frameLine, ...numbered(statements.map((s) => catSentence(s, g)))], statements: 2, why: form.why(g) };
}

/** The task keeps within `limit` (the stem with the context) and its explanation within 90 (§2.6 rule 4). */
const fitsLimits = ({ context, statements, why }: Lines, limit: number): boolean => [STEMS[statements], ...context].join(' ').length <= limit && why.length <= MAX_LINE;

/**
 * Whether the task of `form` with these three nouns keeps within `limit` and 90. The order of the statements and of
 * the groups in the frame changes no length, so they are left as in the table.
 */
export function catFits(form: CatForm, g: GroupNouns, limit: number): boolean {
  return fitsLimits(catLines(form, g, false, ['A', 'B', 'C']), limit);
}

/**
 * l_cat within a text limit: the form, the order of the two statements (swapped with probability 1/2) and the order
 * of the groups in the frame are drawn first, then three different nouns, at most `tries` times until the task keeps
 * within `limit` and 90; null when no draw did. With tries = 1 the limit is only a guard.
 */
export function catBuild(limit: number, tries: number): (rng: Rng, targetD: number) => TaskDraft | null {
  return (rng, targetD) => {
    const form = pickForm(CAT_FORMS, targetD, rng);
    const swap = rng.int(0, 1);
    const frame = rng.pick(FRAME_ORDERS);
    const drawn = firstFitting(
      rng,
      tries,
      (r) => {
        const g = threeNouns(r);
        return { g, lines: catLines(form, g, swap === 1, frame) };
      },
      ({ lines }) => fitsLimits(lines, limit),
    );
    if (drawn === null) return null;
    const { g, lines } = drawn;
    const params = { kind: 'models', a: g.A.nomPl, b: g.B.nomPl, c: g.C.nomPl, swap, frame: FRAME_ORDERS.indexOf(frame) };
    return draftOf(form, CAT_FORMS.indexOf(form), lines, 30_000, params);
  };
}

// ---------------------------------------------------------------------------------------------------------------
// l_order: order (§3.6.2)

export type OrderVar = 'X' | 'Y' | 'Z' | 'W';
export type OrderRel = '>' | '<' | '=';
export interface OrderStatement {
  a: OrderVar;
  rel: OrderRel;
  b: OrderVar;
}
export type OrderLetters = Readonly<Record<OrderVar, string>>;
export interface OrderForm extends Form {
  premises: readonly OrderStatement[];
  conclusion: OrderStatement;
  /** How many objects the form compares: 3 or 4. */
  objects: number;
  why: (v: OrderLetters, kind: OrderKind) => string;
}

const ORDER_VARS: readonly OrderVar[] = ['X', 'Y', 'Z', 'W'];
const ORDER_LETTERS: readonly string[] = ['А', 'Б', 'В', 'Г'];
const gt = (a: OrderVar, b: OrderVar): OrderStatement => ({ a, rel: '>', b });
const lt = (a: OrderVar, b: OrderVar): OrderStatement => ({ a, rel: '<', b });
const eq = (a: OrderVar, b: OrderVar): OrderStatement => ({ a, rel: '=', b });

function orderForm(name: string, premises: readonly OrderStatement[], conclusion: OrderStatement, verdict: Verdict3, d: number, why: OrderForm['why']): OrderForm {
  const objects = new Set([...premises, conclusion].flatMap((s) => [s.a, s.b])).size;
  return { name, premises, conclusion, objects, verdict, d, why };
}

const alphabetical = (letters: readonly string[]): string[] => [...letters].sort((p, q) => p.localeCompare(q, 'ru'));
/** The order from the greatest, «Б > А > В»; letters of equal objects «А = Б», in alphabetical order. */
const chain = (v: OrderLetters, levels: readonly (readonly OrderVar[])[]): string => levels.map((level) => alphabetical(level.map((x) => v[x])).join(' = ')).join(' > ');
const lineUp = (v: OrderLetters, levels: readonly (readonly OrderVar[])[]): string => `Выстрой по порядку: ${chain(v, levels)}.`;
const otherwise = (v: OrderLetters, levels: readonly (readonly OrderVar[])[]): string => `По порядку выходит иначе: ${chain(v, levels)}.`;
const twoOf = (x: string, y: string): string => alphabetical([x, y]).join(' и ');
const THREE: readonly (readonly OrderVar[])[] = [['X'], ['Y'], ['Z']];
const FOUR: readonly (readonly OrderVar[])[] = [['X'], ['Y'], ['Z'], ['W']];
/** «Башни Б и В сравнивали только с А, но не друг с другом.» */
const onlyWith = (k: OrderKind, x: string, y: string, hub: string): string => `${cap(k.plural)} ${twoOf(x, y)} сравнивали только с ${hub}, но не друг с другом.`;
/** «Башни А и Г не сравнивали друг с другом, а Г сравнивали только с В.» (O10, O17 with X and W; O22 with Y and W) */
const neverCompared = (k: OrderKind, x: string, w: string, z: string): string => `${cap(k.plural)} ${twoOf(x, w)} не сравнивали друг с другом, а ${w} сравнивали только с ${z}.`;

/**
 * The table of L-R31 with the forms of L-R37 (O20–O23: conclusions on an inner letter, and «неверно» on the outer
 * ones), in its order: every verdict has a form at dMin 850 and at dMax 1200, its forms at most 100 apart. The forms «верно» and «неверно» each leave one order, which their explanation prints.
 */
export const ORDER_FORMS: readonly OrderForm[] = [
  orderForm('O1', [gt('X', 'Y'), gt('Y', 'Z')], gt('X', 'Z'), 'true', 850, (v) => lineUp(v, THREE)),
  orderForm('O11', [eq('X', 'Y'), eq('Z', 'Y')], eq('X', 'Z'), 'true', 900, (v) => lineUp(v, [['X', 'Y', 'Z']])),
  orderForm('O4', [eq('X', 'Y'), lt('Y', 'Z')], lt('X', 'Z'), 'true', 950, (v) => lineUp(v, [['Z'], ['X', 'Y']])),
  orderForm('O7', [gt('X', 'Y'), lt('Z', 'Y')], gt('X', 'Z'), 'true', 1000, (v) => lineUp(v, THREE)),
  orderForm('O8', [gt('X', 'Y'), gt('Y', 'Z'), gt('Z', 'W')], gt('X', 'W'), 'true', 1050, (v) => lineUp(v, FOUR)),
  orderForm('O20', [gt('X', 'Y'), gt('Y', 'Z'), gt('Z', 'W')], gt('Y', 'W'), 'true', 1100, (v) => lineUp(v, FOUR)),
  orderForm('O16', [gt('X', 'Y'), eq('Y', 'Z'), gt('Z', 'W')], gt('X', 'W'), 'true', 1150, (v) => lineUp(v, [['X'], ['Y', 'Z'], ['W']])),
  orderForm('O19', [gt('X', 'Y'), lt('Z', 'Y'), gt('Z', 'W')], gt('X', 'W'), 'true', 1200, (v) => lineUp(v, FOUR)),
  orderForm('O2', [gt('X', 'Y'), gt('Y', 'Z')], gt('Z', 'X'), 'false', 850, (v) => otherwise(v, THREE)),
  orderForm('O3', [gt('X', 'Y'), gt('Y', 'Z')], eq('X', 'Z'), 'false', 950, (v) => otherwise(v, THREE)),
  orderForm('O13', [eq('X', 'Y'), gt('Y', 'Z')], gt('Z', 'X'), 'false', 1000, (v) => otherwise(v, [['X', 'Y'], ['Z']])),
  orderForm('O9', [gt('X', 'Y'), gt('Y', 'Z'), gt('Z', 'W')], gt('W', 'Y'), 'false', 1100, (v) => otherwise(v, FOUR)),
  orderForm('O21', [gt('X', 'Y'), gt('Y', 'Z'), gt('Z', 'W')], gt('W', 'X'), 'false', 1100, (v) => otherwise(v, FOUR)),
  orderForm('O18', [gt('X', 'Y'), lt('Z', 'Y'), lt('W', 'Z')], gt('W', 'Y'), 'false', 1200, (v) => otherwise(v, FOUR)),
  orderForm('O23', [gt('X', 'Y'), eq('Y', 'Z'), gt('Z', 'W')], gt('W', 'X'), 'false', 1200, (v) => otherwise(v, [['X'], ['Y', 'Z'], ['W']])),
  orderForm('O12', [gt('X', 'Y'), gt('Z', 'W')], gt('X', 'Z'), 'unknown', 850, (v, k) => {
    const [first, second] = alphabetical([v.Z, v.W]);
    return `${cap(k.plural)} ${twoOf(v.X, v.Y)} не сравнивали ни с ${String(first)}, ни с ${String(second)}.`;
  }),
  orderForm('O5', [gt('X', 'Y'), gt('X', 'Z')], gt('Y', 'Z'), 'unknown', 950, (v, k) => onlyWith(k, v.Y, v.Z, v.X)),
  orderForm('O6', [gt('X', 'Y'), gt('Z', 'Y')], gt('X', 'Z'), 'unknown', 1050, (v, k) => onlyWith(k, v.X, v.Z, v.Y)),
  orderForm('O14', [gt('X', 'Z'), gt('Y', 'Z')], eq('X', 'Y'), 'unknown', 1050, (v, k) => onlyWith(k, v.X, v.Y, v.Z)),
  orderForm('O15', [gt('X', 'Y'), lt('Y', 'Z')], lt('X', 'Z'), 'unknown', 1100, (v, k) => onlyWith(k, v.X, v.Z, v.Y)),
  orderForm('O17', [eq('X', 'Y'), gt('Y', 'Z'), gt('W', 'Z')], gt('X', 'W'), 'unknown', 1150, (v, k) => neverCompared(k, v.X, v.W, v.Z)),
  orderForm('O10', [gt('X', 'Y'), gt('Y', 'Z'), gt('W', 'Z')], gt('X', 'W'), 'unknown', 1200, (v, k) => neverCompared(k, v.X, v.W, v.Z)),
  orderForm('O22', [gt('X', 'Y'), gt('Y', 'Z'), gt('W', 'Z')], gt('Y', 'W'), 'unknown', 1200, (v, k) => neverCompared(k, v.Y, v.W, v.Z)),
];

function compare(p: number, rel: OrderRel, q: number): boolean {
  switch (rel) {
    case '>':
      return p > q;
    case '<':
      return p < q;
    case '=':
      return p === q;
  }
}

/**
 * The verdict by placings (§3.6.2): the n objects X, Y, Z (, W) take places 0…n − 1, ties allowed (n^n placings);
 * those where every premise holds are left. RangeError for n outside 2…4, for an object beyond the first n, and when
 * no placing is left.
 */
export function verdictByOrders(premises: readonly OrderStatement[], conclusion: OrderStatement, n: number): Verdict3 {
  if (!Number.isInteger(n) || n < 2 || n > ORDER_VARS.length) throw new RangeError(`verdictByOrders: n must be 2…4, got ${String(n)}`);
  const used = ORDER_VARS.slice(0, n);
  if ([...premises, conclusion].some((s) => !used.includes(s.a) || !used.includes(s.b))) {
    throw new RangeError(`verdictByOrders: a statement names an object beyond the first ${String(n)}`);
  }
  const outcomes = new Set<boolean>();
  for (let code = 0; code < n ** n; code++) {
    const place = (x: OrderVar): number => Math.floor(code / n ** used.indexOf(x)) % n;
    const holdsHere = (s: OrderStatement): boolean => compare(place(s.a), s.rel, place(s.b));
    if (premises.every(holdsHere)) outcomes.add(holdsHere(conclusion));
  }
  return verdictOf(outcomes, 'verdictByOrders');
}

/** The «=» words of a kind (§3.6.2); RangeError for the train, which is not used in the forms with «=». */
export function sameWords(kind: OrderKind): string {
  if (kind.same === null) throw new RangeError(`«${kind.noun}» has no words for «=» (§3.6.2)`);
  return kind.same;
}

const REVERSE: Readonly<Record<OrderRel, OrderRel>> = { '>': '<', '<': '>', '=': '=' };

/**
 * «Башня А выше, чем башня Б.»; flipped, the same fact with the objects the other way round and the other word: «Башня
 * Б ниже, чем башня А.» The flip is one for the whole task, so «X > Y; Z < Y» (O7) never reads as the plain chain O1.
 */
function orderSentence(s: OrderStatement, v: OrderLetters, kind: OrderKind, flip: boolean): string {
  const [first, second, rel] = flip ? [s.b, s.a, REVERSE[s.rel]] : [s.a, s.b, s.rel];
  const [subject, object] = [`${cap(kind.noun)} ${v[first]}`, `${kind.noun} ${v[second]}`];
  if (rel === '=') return `${subject} ${sameWords(kind)} ${object}.`;
  return `${subject} ${rel === '>' ? kind.more : kind.less}, чем ${object}.`;
}

/** l_order: the form, the kind of objects (not the train with «=»), the letters for X, Y, Z, W, the flip. */
function buildOrder(rng: Rng, targetD: number): TaskDraft {
  const form = pickForm(ORDER_FORMS, targetD, rng);
  const statements = [...form.premises, form.conclusion];
  const withSame = statements.some((s) => s.rel === '=');
  const kind = rng.pick(ORDER_KINDS.filter((k) => !withSame || k.same !== null));
  const v = lettersOf(ORDER_VARS, rng.shuffle(ORDER_LETTERS.slice(0, form.objects)));
  const flip = rng.int(0, 1);
  const lines: Lines = {
    context: numbered(statements.map((s) => orderSentence(s, v, kind, flip === 1))),
    statements: form.premises.length === 3 ? 3 : 2,
    why: form.why(v, kind),
  };
  const params = { kind: 'orders', wrap: ORDER_KINDS.indexOf(kind), flip, x: v.X, y: v.Y, z: v.Z, ...(form.objects === 4 ? { w: v.W } : {}) };
  return draftOf(form, ORDER_FORMS.indexOf(form), lines, 25_000, params);
}

// ---------------------------------------------------------------------------------------------------------------
// l_rel: relations that do not pass along a chain (§3.6.3)

export type RelVar = 'X' | 'Y' | 'Z';
export interface RelStatement {
  a: RelVar;
  b: RelVar;
  /** false: «не позвонил». */
  holds: boolean;
  /** The same fact with the words the other way round: «Соседу Б позвонил сосед А.» (only conclusions). */
  reversed: boolean;
}
export type RelLetters = Readonly<Record<RelVar, string>>;
export interface RelForm extends Form {
  premises: readonly [RelStatement, RelStatement];
  conclusion: RelStatement;
  why: (v: RelLetters) => string;
}

const REL_VARS: readonly RelVar[] = ['X', 'Y', 'Z'];
const rel = (a: RelVar, b: RelVar, yes: boolean): RelStatement => ({ a, b, holds: yes, reversed: false });
const relReversed = (a: RelVar, b: RelVar, yes: boolean): RelStatement => ({ a, b, holds: yes, reversed: true });
/** P1: «X R Y», «Y R Z». P2: «X R Y», «Y не R Z». */
const P1: readonly [RelStatement, RelStatement] = [rel('X', 'Y', true), rel('Y', 'Z', true)];
const P2: readonly [RelStatement, RelStatement] = [rel('X', 'Y', true), rel('Y', 'Z', false)];
const relForm = (name: string, premises: RelForm['premises'], conclusion: RelStatement, verdict: Verdict3, d: number, why: RelForm['why']): RelForm => ({
  name,
  premises,
  conclusion,
  verdict,
  d,
  why,
});
const said = (v: RelLetters): string => `Сказано только про соседей ${v.X} и ${v.Y} и про ${v.Y} и ${v.Z}.`;
const nothingOfXZ = (v: RelLetters): string => `${said(v)} Про ${v.X} и ${v.Z} — ничего.`;
const nothingOfZX = (v: RelLetters): string => `${said(v)} Про ${v.Z} и ${v.X} — ничего.`;
/** The conclusion runs the other way of a stated pair: «В обратную сторону, от Б к А, — ничего.» */
const notTheOtherWay = (a: RelVar, b: RelVar) => (v: RelLetters): string => `${said(v)} В обратную сторону, от ${v[a]} к ${v[b]}, — ничего.`;
const againstTheFirst = (): string => 'Это прямо противоречит первому утверждению.';
const againstTheSecond = (): string => 'Это прямо противоречит второму утверждению.';
const againstTheFirstReversed = (): string => 'Это противоречит первому утверждению, слова только переставлены.';
const theFirstReversed = (): string => 'Это первое утверждение, только слова переставлены.';
const theSecondReversed = (): string => 'Это второе утверждение, только слова переставлены.';

/**
 * The table of L-R31 with the forms of L-R37 (R13–R26: every combination of «не» in the statements, the conclusion's
 * polarity and its word order holds two verdicts or more), in its order: every verdict has a form at dMin 900 and at
 * dMax 1100, 100 apart. D: 900 for P1 in plain order, 1000 for P1 with the words reversed or P2 in plain order, 1100
 * for P2 with the words reversed (and the unstated pairs R1–R3, R12).
 */
export const REL_FORMS: readonly RelForm[] = [
  relForm('R5', P1, rel('X', 'Y', true), 'true', 900, () => 'Это просто первое утверждение.'),
  relForm('R7', P1, relReversed('X', 'Y', true), 'true', 1000, theFirstReversed),
  relForm('R10', P2, relReversed('Y', 'Z', false), 'true', 1100, theSecondReversed),
  relForm('R16', P2, relReversed('X', 'Y', true), 'true', 1100, theFirstReversed),
  relForm('R4', P1, rel('Y', 'Z', false), 'false', 900, againstTheSecond),
  relForm('R17', P1, rel('X', 'Y', false), 'false', 900, againstTheFirst),
  relForm('R8', P2, rel('Y', 'Z', true), 'false', 1000, againstTheSecond),
  relForm('R13', P2, rel('X', 'Y', false), 'false', 1000, againstTheFirst),
  relForm('R11', P2, relReversed('X', 'Y', false), 'false', 1100, againstTheFirstReversed),
  relForm('R15', P2, relReversed('Y', 'Z', true), 'false', 1100, () => 'Это противоречит второму утверждению, слова только переставлены.'),
  relForm('R6', P1, rel('Z', 'X', true), 'unknown', 900, nothingOfZX),
  relForm('R18', P1, rel('Y', 'X', false), 'unknown', 900, notTheOtherWay('Y', 'X')),
  relForm('R9', P2, rel('Z', 'X', false), 'unknown', 1000, nothingOfZX),
  relForm('R14', P1, relReversed('Z', 'Y', true), 'unknown', 1000, notTheOtherWay('Z', 'Y')),
  relForm('R19', P1, relReversed('Z', 'X', true), 'unknown', 1000, nothingOfZX),
  relForm('R20', P1, relReversed('Y', 'X', true), 'unknown', 1000, notTheOtherWay('Y', 'X')),
  relForm('R21', P1, relReversed('X', 'Z', true), 'unknown', 1000, nothingOfXZ),
  relForm('R22', P2, rel('X', 'Z', true), 'unknown', 1000, nothingOfXZ),
  relForm('R23', P2, rel('X', 'Z', false), 'unknown', 1000, nothingOfXZ),
  relForm('R24', P2, rel('Z', 'X', true), 'unknown', 1000, nothingOfZX),
  relForm('R1', P1, rel('X', 'Z', true), 'unknown', 1100, nothingOfXZ),
  relForm('R2', P1, rel('X', 'Z', false), 'unknown', 1100, nothingOfXZ),
  relForm('R3', P1, rel('Y', 'X', true), 'unknown', 1100, notTheOtherWay('Y', 'X')),
  relForm('R12', P2, relReversed('Y', 'X', true), 'unknown', 1100, notTheOtherWay('Y', 'X')),
  relForm('R25', P2, relReversed('Z', 'X', false), 'unknown', 1100, nothingOfZX),
  relForm('R26', P2, relReversed('Z', 'Y', false), 'unknown', 1100, notTheOtherWay('Z', 'Y')),
];

/** «Сосед А (не) позвонил соседу Б.»; reversed, «Соседу Б (не) позвонил сосед А.» */
function relSentence(s: RelStatement, v: RelLetters, verb: RelVerb): string {
  const done = s.holds ? verb.yes : verb.no;
  return s.reversed ? `Соседу ${v[s.b]} ${done} сосед ${v[s.a]}.` : `Сосед ${v[s.a]} ${done} соседу ${v[s.b]}.`;
}

/** l_rel: the form, the verb, the letters А, Б, В for X, Y, Z. */
function buildRel(rng: Rng, targetD: number): TaskDraft {
  const form = pickForm(REL_FORMS, targetD, rng);
  const verb = rng.pick(REL_VERBS);
  const v = lettersOf(REL_VARS, rng.shuffle(ORDER_LETTERS.slice(0, REL_VARS.length)));
  const lines: Lines = { context: numbered([...form.premises, form.conclusion].map((s) => relSentence(s, v, verb))), statements: 2, why: form.why(v) };
  const params = { kind: 'relations', wrap: REL_VERBS.indexOf(verb), x: v.X, y: v.Y, z: v.Z };
  return draftOf(form, REL_FORMS.indexOf(form), lines, 25_000, params);
}

// ---------------------------------------------------------------------------------------------------------------

/** The definitions: names from §2.13, D from the tables, time from §3.1. */
export const DEFS = {
  l_cat: {
    id: 'l_cat',
    exercise: patternOwner('l_cat'),
    title: 'выводы про группы',
    tipName: 'с выводом про группы',
    advice: 'Нарисуй круги: «все А — Б» значит, что круг А целиком внутри Б.',
    lesson: null,
    dMin: 1050,
    dMax: 1350,
    source: 'generator',
    // One draw of the nouns: every triple fits (the test checks all of them), so the limit is only a guard.
    build: catBuild(CAT_TEXT_LIMIT, 1),
  },
  l_order: {
    id: 'l_order',
    exercise: patternOwner('l_order'),
    title: 'сравнение по порядку',
    tipName: 'на сравнение по порядку',
    advice: 'Расставь буквы на линии по условиям и посмотри, где оказались нужные две.',
    lesson: null,
    dMin: 850,
    dMax: 1200,
    source: 'generator',
    build: buildOrder,
  },
  l_rel: {
    id: 'l_rel',
    exercise: patternOwner('l_rel'),
    title: 'отношения без переноса',
    tipName: 'на отношения, которые не передаются дальше',
    advice: 'Если про двоих прямо не сказано, ответ — «неопределённо».',
    lesson: null,
    dMin: 900,
    dMax: 1100,
    source: 'generator',
    build: buildRel,
  },
} satisfies Record<'l_cat' | 'l_order' | 'l_rel', PatternDef>;
