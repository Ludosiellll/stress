/**
 * The test kit of task generators (spec §12.2, «Протокол генератора»): describePattern registers the checks G1–G10 of
 * one pattern, checkItem checks one task (G2–G8). Every failure starts with the check it breaks and the task or the
 * pattern it concerns — «G2 [m_addsub:42 · targetD 900]: …» — or with the plan decision behind it (Р3, Р4, Р5, Р10, Р21,
 * §2.6). Test-only: not part of the build or the coverage.
 */
import { isDeepStrictEqual } from 'node:util';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { createRng, deriveSeed, hashString } from '../../src/engine/rng';
import { NBSP, plural } from '../../src/engine/text';
import { LESSON_IDS } from '../../src/engine/types';
import type { ColumnLayout } from '../../src/modules/arith/column';
import { checkAnswer, encodeAnswer, encodeChoice, parseNumber, showAnswer, type Check } from '../../src/modules/tasks/answer';
import { UNIT_LABELS, answerLine } from '../../src/modules/tasks/draft';
import { PATTERNS, type TaskPatternId } from '../../src/modules/tasks/registry';
import { TASK_WINDOW, generateTask } from '../../src/modules/tasks/select';
import type { AnswerSpec, PatternDef, Prompt, TaskDraft, TaskItem } from '../../src/modules/tasks/types';
import { UNITS, type Noun } from '../../src/modules/tasks/words';
import { fAdd, fDiv, fEq, fMul, fSub, frac, type Frac } from './bigFrac';

export type Params = TaskItem['params'];
export type Expected = Frac | { key: number } | { pair: readonly [number, number] } | { letter: number };

/** §2.6 rule 3 for a numeric answer. */
export interface AnswerRule {
  /** 'positive' (the default): above 0; 'zero': 0 or above; null: any sign. */
  min?: 'positive' | 'zero' | null;
  /** The most decimal places of the value: 3 by default; null — any value, a fraction like 33 1/3 included. */
  maxPlaces?: number | null;
}

/**
 * What a generator test writes for its pattern, anew from the spec's table (not from the generator). The first five
 * fields are required; every optional field has a strict default, and loosening one needs a comment in the test.
 */
export interface PatternChecks {
  /**
   * Every stage (variants a–e are stages 0–4) with a targetD that selects it (Р3). The stage numbers listed must be
   * exactly 0…max; a stage may be listed twice. At a target only the stages listed with that target may come up.
   */
  stages: ReadonlyArray<{ stage: number; target: number }>;
  /**
   * The answer from params, one function per params.kind, on tests/kit/bigFrac only (G2). The keys of drawnAnswer are
   * removed from the params it gets.
   */
  reference: Readonly<Record<string, (p: Params) => Expected>>;
  /**
   * The ranges and conditions of the table, uniqueness (G3, G5): throws when the task breaks one. It runs on every task
   * (some 5000 per pattern); a vitest expect costs about 10 µs, so for a cheap generator it is most of the test's time.
   */
  conditions: (item: TaskItem) => void;
  /** D by the formula of the pattern (G4). */
  difficulty: (p: Params) => number;
  /** baseLimitMs of the stage (G4). */
  limitMs: (p: Params) => number;
  /**
   * The least share of different tasks for two seeds at the same target (G1), over the whole range: 0.95 by default;
   * a finite table (Р10) sets 0.80 or more. It is also the default for each stage sample (see stageMinDistinct).
   */
  minDistinct?: number;
  /**
   * The least share of different tasks inside the sample of a stage, by stage number: minDistinct by default. A stage
   * with a short table sets its own (in (0; 1]), with a comment: 16 equally likely tasks give 0.94, 5 give 0.80.
   */
  stageMinDistinct?: Readonly<Record<number, number>>;
  /** The fewest and the most solution lines (G6): [2, 4] by default; d_* set [2, 3]. */
  solutionLines?: readonly [number, number];
  /**
   * The nouns of the pattern's wrappers («коробка», «коробки», «коробок») for the agreement check (G7), added to the
   * nouns of UNITS. A counted noun the kit does not know is not checked.
   */
  nouns?: readonly Noun[];
  /**
   * Agreement of a number and the noun after it (G7). 'strict' (the default): exactly the plural(n) form, the «few»
   * form after a fractional number; after a preposition or a comparison word that changes the case («из», «от», «до»,
   * «больше», «в течение» …, see CASE_WORDS) the forms correct in some case pass («из 3 частей»). 'lenient': only forms
   * wrong in every case fail; for a pattern whose texts put counted nouns in an oblique case without such a word
   * («масса 2 литров»), with a comment.
   */
  agreement?: 'strict' | 'lenient';
  /**
   * Numbers a template shows that are not params (G2, §2.6 rule 8), as shown: ['100', '12'] for «100 %» or a dozen.
   * Every other number of the text, stem, context, options, lines and terms must be a numeric param or occur in a
   * string param. The default is none.
   */
  unlisted?: readonly string[];
  /** §2.6 rule 3, by default { min: 'positive', maxPlaces: 3 }: kinds with zero, negative or fraction answers opt out. */
  answerRule?: AnswerRule;
  /**
   * Params that the generator draws as the answer (the table draws q first): a numeric param equal to the answer on
   * every sampled task of a kind is an error unless it is named here, and the reference never sees these keys. Default:
   * none.
   */
  drawnAnswer?: readonly string[];
  /**
   * The exact number of wrappers (params.wrap 0…wraps − 1) — a tightening, set it for every pattern with wordings.
   * Without it every wrap 0…max seen must come up (a wrapper never drawn above the last one seen goes unnoticed), and
   * the text kinds of Р21 (all t_*, p_rest, p_direct, p_inverse, p_rate, p_discount) need params.wrap and at least three.
   */
  wraps?: number;
  /**
   * Entries of `stages` whose sample has fewer than 30 different tasks of its stage, with that exact count (G1). Each
   * entry of `stages` is counted on its own: the tasks of its stage among the 1000 generated at its target. Key: the
   * stage number («3: 29») for a stage listed once, «stage@target» («'0@900': 9, '0@1000': 7») for a stage listed at
   * several targets. A sample below 30 fails unless declared, and a declared count must match (a stage that shrinks is
   * noticed). Default: none; each entry with a comment.
   */
  smallStage?: Readonly<Record<string, number>>;
  /** Named boundary cases that must occur in the samples: { 'one hour': (item) => item.params['t'] === 1 }. Default: none. */
  mustSee?: Readonly<Record<string, (item: TaskItem) => boolean>>;
  /**
   * The ends of [dMin; dMax] the samples need not reach (§2.6 rule 5: both are reached by default). For a dMax that
   * sums surcharges no task combines, with a comment.
   */
  unreached?: readonly ('dMin' | 'dMax')[];
  /**
   * The most characters of the prompt's text (G7, §2.6 rule 2): the text of a text prompt, the stem of pick2 and pairs,
   * the stem and the context together of a choice. 240 by default; a pattern whose texts need more raises it (an
   * integer up to 400) with a one-line comment, instead of redrawing words until a task fits (word length would become
   * a cue). Every other shown string — a line, an option, a context line, a term, a cell — stays within 240.
   */
  promptLimit?: number;
}

/** One test describePattern registers: the kit's own tests run them one by one on broken toys. */
export interface PatternCase {
  name: string;
  run: () => void;
}

const RUNS = 1000;
const TIMEOUT_MS = 60_000;
const MIN_DISTINCT = 0.95;
const LOWEST_MIN_DISTINCT = 0.8;
const SOLUTION_LINES: readonly [number, number] = [2, 4];
/** The spec's «текст задания»: the prompt's text (checks.promptLimit may raise it to PROMPT_LIMIT_MAX); any other shown string. */
const MAX_TEXT = 240;
const PROMPT_LIMIT_MAX = 400;
const MAX_SOLUTION_LINE = 90;
/** §2.6 rule 3: an answer is not above 1 000 000. */
const MAX_ANSWER = 1_000_000;
const DEFAULT_RULE: Required<AnswerRule> = { min: 'positive', maxPlaces: 3 };
/** The attempts in which a candidate must be found (G4, G9). */
const FIRST_ATTEMPTS = 200;
const G9_FROM = 600;
const G9_TO = 1800;
const G9_STEP = 50;
const G9_SEEDS = 40;
/** The samples are fixed per pattern: the same 1000 seeds on every machine, so a share never flickers. */
const G1_SEED = 20_261_127;
/** How many G1 tasks are made again after the samples (state carried across calls). */
const AGAIN = 20;
/**
 * G1 makes three passes: on the real clock (time since the start shows), and at two fixed instants (local time) that
 * differ from each other in weekday parity, weekend, AM/PM, working hours (9–18), hour, minute and day parity, month
 * modulo 2 and 3, quarter and year parity: Wednesday 9 April 2031, 10:17:23, and Sunday 14 November 2032, 21:42:50.
 */
const INSTANTS: readonly [number, number] = [new Date(2031, 3, 9, 10, 17, 23, 123).getTime(), new Date(2032, 10, 14, 21, 42, 50, 456).getTime()];
/** A stage sample with fewer different tasks needs checks.smallStage. */
const SMALL_STAGE = 30;
/** A numeric param that repeats the answer is suspect only over this many tasks of a kind. */
const ECHO_SAMPLES = 20;
const LISTED_PER_STAGE = 10;
const ALPHABET_SIZE = 32;
/** Р21: these text kinds have at least three wrappers. */
const WRAPPED = new Set<string>(['p_rest', 'p_direct', 'p_inverse', 'p_rate', 'p_discount']);
const needsWraps = (id: string): boolean => id.startsWith('t_') || WRAPPED.has(id);

const SEED = fc.noShrink(fc.integer({ min: 0, max: 0xffffffff }));
const targets = (def: PatternDef): fc.Arbitrary<number> => fc.noShrink(fc.integer({ min: def.dMin, max: def.dMax }));
const sampleSeed = (id: string, key: string): number => hashString(`${id}:${key}`) | 0;

// ---------------------------------------------------------------------------------------------------------------
// Failures

type Where = TaskItem | string;

const at = (where: Where): string => (typeof where === 'string' ? where : `${where.id} · targetD ${String(where.targetD)}`);

function fail(tag: string, where: Where, what: string): never {
  throw new Error(`${tag} [${at(where)}]: ${what}`);
}

function need(ok: boolean, tag: string, where: Where, what: () => string): asserts ok {
  if (!ok) fail(tag, where, what());
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Deep equality; on a difference, vitest's message with both values, then the failure itself. */
function same(want: unknown, got: unknown, tag: string, where: Where, what: string): void {
  if (isDeepStrictEqual(got, want)) return;
  expect(got, `${tag} [${at(where)}]: ${what}`).toStrictEqual(want);
  fail(tag, where, what);
}

const ratio = (n: number | bigint, d: number | bigint): string => (BigInt(d) === 1n ? String(n) : `${String(n)}/${String(d)}`);
const verdict = (c: Check): string => (c.result === 'hint' ? `hint ${c.hint}` : c.result);

// ---------------------------------------------------------------------------------------------------------------
// Generation: Math.random throws, and the clock can be moved

const FORBIDDEN_CALL = new Error('a forbidden call');

/**
 * Runs a generator with Math.random and performance.now throwing (§11.1: randomness only from the seeded Rng, no
 * clock); a generator that swallows the error is caught all the same.
 */
function guarded<T>(where: string, run: () => T): T {
  const random = Math.random;
  const now = performance.now.bind(performance);
  // An object, not a let: the name is set inside the replacements, out of the compiler's sight.
  const called = { name: '' };
  const forbid = (name: string) => (): never => {
    called.name ||= name;
    throw FORBIDDEN_CALL;
  };
  Math.random = forbid('Math.random');
  performance.now = forbid('performance.now');
  try {
    const result = run();
    if (called.name !== '') fail('G1', where, `the generator called ${called.name}`);
    return result;
  } catch (e) {
    if (e === FORBIDDEN_CALL || called.name !== '') fail('G1', where, `the generator called ${called.name}`);
    throw e;
  } finally {
    Math.random = random;
    performance.now = now;
  }
}

const generate = (id: TaskPatternId, seed: number, targetD: number): TaskItem =>
  guarded(`${id}:${String(seed)} · targetD ${String(targetD)}`, () => generateTask(id, seed, targetD));

/** Runs `run` with the clock (Date, timers) at a fixed instant: a task must not depend on when it is made. */
function atInstant<T>(instant: number, run: () => T): T {
  vi.useFakeTimers({ now: instant });
  try {
    return run();
  } finally {
    vi.useRealTimers();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The task and its params

const optionsOf = (prompt: Prompt): { options: readonly string[]; order: readonly number[] } | undefined =>
  prompt.kind === 'choice' || prompt.kind === 'pick2' ? { options: prompt.options, order: prompt.order } : undefined;

/** The fields generateTask fills and the column, which only «Счёт на бумаге» has (§2.2). */
function checkTask(def: PatternDef, item: TaskItem): void {
  need(item.pattern === def.id, 'task', item, () => `pattern ${item.pattern} is not ${def.id}`);
  need(item.exercise === def.exercise, 'task', item, () => `exercise ${item.exercise} is not ${def.exercise}`);
  need(item.id === `${def.id}:${String(item.seed)}`, 'task', item, () => `id ${item.id} is not pattern:seed`);
  need(item.column === null || def.exercise === 'written', 'task', item, () => 'a column outside «Счёт на бумаге»');
}

/** Р4: params.kind names the formula, params.stage the row of the table, params.wrap the wrapper; numbers are finite. */
function checkParams(item: TaskItem): void {
  const { kind, stage, wrap } = item.params;
  need(typeof kind === 'string' && kind !== '', 'Р4', item, () => 'params.kind is not a name');
  need(typeof stage === 'number' && Number.isInteger(stage) && stage >= 0, 'Р4', item, () => `params.stage ${String(stage)} is not a row number`);
  need(wrap === undefined || (typeof wrap === 'number' && Number.isInteger(wrap) && wrap >= 0), 'Р4', item, () => `params.wrap ${String(wrap)} is not a wrapper number`);
  if (needsWraps(item.pattern)) need(wrap !== undefined, 'Р21', item, () => 'a text kind of Р21 without params.wrap');
  for (const [key, value] of Object.entries(item.params)) {
    need(typeof value === 'string' || Number.isFinite(value), 'Р4', item, () => `params.${key} is ${String(value)}`);
  }
}

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));

/** The places of the finite decimal of n/d (reduced, d > 0); null when it repeats. */
function placesOf(d: number): number | null {
  let rest = d;
  let twos = 0;
  let fives = 0;
  while (rest % 2 === 0) [rest, twos] = [rest / 2, twos + 1];
  while (rest % 5 === 0) [rest, fives] = [rest / 5, fives + 1];
  return rest === 1 ? Math.max(twos, fives) : null;
}

/** The answer fits its prompt and is well formed: a reduced value by §2.6 rule 3, a unit of UNIT_LABELS (Р5). */
function checkAnswerShape(item: TaskItem, checks: PatternChecks): void {
  const { answer, prompt } = item;
  const fits =
    answer.kind === 'number'
      ? prompt.kind === 'text' || prompt.kind === 'series' || prompt.kind === 'pairs'
      : answer.kind === 'letter'
        ? prompt.kind === 'series'
        : answer.kind === prompt.kind;
  need(fits, 'G2', item, () => `a ${answer.kind} answer to a ${prompt.kind} prompt`);
  switch (answer.kind) {
    case 'number': {
      const { n, d } = answer.value;
      const exact = Number.isSafeInteger(n) && Number.isSafeInteger(d) && d >= 1 && gcd(BigInt(n), BigInt(d)) === 1n;
      need(exact, 'G2', item, () => `the answer ${ratio(n, d)} is not a reduced fraction`);
      const rule = { ...DEFAULT_RULE, ...checks.answerRule };
      need(Math.abs(n) <= MAX_ANSWER * d, '§2.6', item, () => `the answer ${ratio(n, d)} is beyond 1 000 000`);
      need(rule.min !== 'positive' || n > 0, '§2.6', item, () => `the answer ${ratio(n, d)} is not positive (answerRule.min)`);
      need(rule.min !== 'zero' || n >= 0, '§2.6', item, () => `the answer ${ratio(n, d)} is negative (answerRule.min)`);
      const places = placesOf(d);
      need(
        rule.maxPlaces === null || (places !== null && places <= rule.maxPlaces),
        '§2.6',
        item,
        () => `the answer ${ratio(n, d)} has ${places === null ? 'no finite decimal' : `${String(places)} places`}, more than ${String(rule.maxPlaces)} (answerRule.maxPlaces)`,
      );
      const unit = answer.unitLabel;
      need(unit === null || UNIT_LABELS.includes(unit), 'Р5', item, () => `the unit «${String(unit)}» is not one of UNIT_LABELS`);
      return;
    }
    case 'choice':
      need(Number.isInteger(answer.key) && answer.key >= 0 && answer.key < answer.options, 'G2', item, () => `key ${String(answer.key)} of ${String(answer.options)}`);
      return;
    case 'pick2': {
      const [a, b] = answer.key;
      need(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && a < b, 'G2', item, () => `keys ${String(a)}, ${String(b)} are not ascending`);
      return;
    }
    case 'letter':
      need(Number.isInteger(answer.position) && answer.position >= 1 && answer.position <= ALPHABET_SIZE, 'G2', item, () => `letter ${String(answer.position)}`);
  }
}

/** n/d of a shown number, or null when it is not one («7/2» and «3 1/2» are numbers; «45 %», «12 км» are not). */
function valueOf(text: string): { n: bigint; d: bigint } | null {
  const parsed = parseNumber(text, { percent: false });
  return parsed.ok ? { n: BigInt(parsed.value.n), d: BigInt(parsed.value.d) } : null;
}

/** G5 where it follows from the prompt: different options (as values too, when they are numbers), shown in a permutation. */
function checkPromptShape(item: TaskItem): void {
  const { prompt, answer } = item;
  if (prompt.kind === 'choice' || prompt.kind === 'pick2') {
    const n = prompt.options.length;
    need(n >= 2, 'G5', item, () => `${String(n)} options`);
    need(prompt.options.every((o, i) => prompt.options.indexOf(o) === i), 'G5', item, () => `an option is there twice: ${prompt.options.join(' | ')}`);
    // The options that are numbers are compared as values, whatever the others are.
    const values = prompt.options.map(valueOf).filter((v) => v !== null);
    const twice = values.some((v, i) => values.slice(0, i).some((w) => v.n * w.d === w.n * v.d));
    need(!twice, 'G5', item, () => `two options have the same value: ${prompt.options.join(' | ')}`);
    const sorted = [...prompt.order].sort((a, b) => a - b);
    need(isDeepStrictEqual(sorted, Array.from({ length: n }, (_, i) => i)), 'G5', item, () => `order ${prompt.order.join(', ')} is not a permutation`);
    if (answer.kind === 'choice') need(answer.options === n, 'G5', item, () => `the answer counts ${String(answer.options)} options, the prompt ${String(n)}`);
    if (answer.kind === 'pick2') need(answer.key[1] < n, 'G5', item, () => `key ${String(answer.key[1])} of ${String(n)} options`);
  }
  if (prompt.kind === 'pairs') need(prompt.rows.length > 0, 'G5', item, () => 'no pairs');
  if (prompt.kind === 'series') need(prompt.terms.length > 0, 'G5', item, () => 'no terms');
}

// ---------------------------------------------------------------------------------------------------------------
// G2, G3, G4

/** The params the reference sees: without the drawn answer. */
function referenceParams(item: TaskItem, checks: PatternChecks): Params {
  const drawn = checks.drawnAnswer ?? [];
  return drawn.length === 0 ? item.params : Object.fromEntries(Object.entries(item.params).filter(([k]) => !drawn.includes(k)));
}

function checkReference(item: TaskItem, checks: PatternChecks): void {
  const kind = String(item.params['kind']);
  const reference = Object.hasOwn(checks.reference, kind) ? checks.reference[kind] : undefined;
  if (reference === undefined) fail('G2', item, `no reference for kind «${kind}»`);
  let want: Expected;
  try {
    want = reference(referenceParams(item, checks));
  } catch (e) {
    const hidden = checks.drawnAnswer ?? [];
    fail('G2', item, `the reference threw: ${messageOf(e)}${hidden.length > 0 ? ` (keys hidden by drawnAnswer: ${hidden.join(', ')})` : ''}`);
  }
  const got = item.answer;
  if ('key' in want) {
    need(got.kind === 'choice' && got.key === want.key, 'G2', item, () => `the answer is not option ${String(want.key)}`);
  } else if ('pair' in want) {
    need(got.kind === 'pick2' && got.key[0] === want.pair[0] && got.key[1] === want.pair[1], 'G2', item, () => `the answer is not options ${want.pair.join(' and ')}`);
  } else if ('letter' in want) {
    need(got.kind === 'letter' && got.position === want.letter, 'G2', item, () => `the answer is not letter ${String(want.letter)}`);
  } else {
    need(got.kind === 'number', 'G2', item, () => `a ${got.kind} answer, the reference is a number`);
    const { n, d } = got.value;
    // Cross-multiplication in BigInt: exact for any reference.
    need(BigInt(n) * want.d === want.n * BigInt(d), 'G2', item, () => `the answer ${ratio(n, d)} is not the reference ${ratio(want.n, want.d)}`);
  }
}

function checkConditions(item: TaskItem, checks: PatternChecks): void {
  try {
    checks.conditions(item);
  } catch (e) {
    fail('G3/G5', item, messageOf(e));
  }
}

function checkDifficulty(def: PatternDef, item: TaskItem, checks: PatternChecks): void {
  const d = item.difficulty;
  need(Number.isInteger(d) && d % 10 === 0, 'G4', item, () => `D ${String(d)} is not a multiple of 10`);
  const formula = checks.difficulty(item.params);
  need(d === formula, 'G4', item, () => `D ${String(d)} is not ${String(formula)}, the formula's`);
  need(def.dMin <= d && d <= def.dMax, 'G4', item, () => `D ${String(d)} is outside [${String(def.dMin)}; ${String(def.dMax)}]`);
  const limit = checks.limitMs(item.params);
  need(item.baseLimitMs === limit, 'G4', item, () => `baseLimitMs ${String(item.baseLimitMs)} is not ${String(limit)}`);
}

// ---------------------------------------------------------------------------------------------------------------
// G6: the solution

function checkSolution(item: TaskItem, checks: PatternChecks): void {
  const [fewest, most] = checks.solutionLines ?? SOLUTION_LINES;
  const lines = item.solution;
  need(lines.length >= fewest && lines.length <= most, 'G6', item, () => `the solution has ${String(lines.length)} lines, not ${String(fewest)}–${String(most)}`);
  for (const line of lines) {
    need(line.length <= MAX_SOLUTION_LINE, 'G6', item, () => `a solution line is longer than 90 (${String(line.length)}): «${line}»`);
  }
  const want = answerLine(item.answer, optionsOf(item.prompt));
  const last = lines.at(-1);
  need(last === want, 'G6', item, () => `the last line «${String(last)}» is not answerLine «${want}»`);
  if (item.answer.kind === 'number') readsBack(item, item.answer);
  const wrong = lines.flatMap(falseEqualities);
  need(wrong.length === 0, 'G6', item, () => wrong.join('; '));
}

// ---------------------------------------------------------------------------------------------------------------
// G6: every «=» chain of the solution is true

type Token = { kind: 'number'; value: Frac } | { kind: 'sign'; sign: string };

/**
 * A solution line falls into clauses at «. », «; », «, », « → », « — », «?» and «!»; each clause holds at most one
 * chain. A label before a colon («Соли: », «58 + 27: ») and a step number («1) ») stand before the chain.
 */
const CLAUSE_BREAK = /\.(?:\s|$)|;\s|,\s|\s→\s|\s—\s|[?!](?:\s|$)/;
const LABEL = /^[^=]*?\S:\s+/;
const STEP = /^\d+\)\s+/;
/** A unit after the last number of the chain: «… = 60 г», «… = 50 км/ч», «… = 12 500 руб». */
const UNIT_TAIL = /^(.*[\d%)])\s+(\p{L}[^\d]*)$/u;
const NUMBER_AT = /^(\d{1,3}(?:\u00A0\d{3})+|\d+)(?:,(\d+)|\/(\d+)|( \d+\/\d+))?/;

/**
 * The tokens of one side, or null when the side is not a pure numeric expression: a letter (but «от» right after «%»,
 * read as «×»: «5 % от 400»), a time «8:05», an approximation «0,333…». «:» is division only with spaces on both sides.
 */
function tokenize(text: string): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === ' ' || c === NBSP) {
      i += 1;
      continue;
    }
    const m = NUMBER_AT.exec(text.slice(i));
    if (m !== null) {
      const whole = BigInt((m[1] as string).replaceAll(NBSP, ''));
      let value = frac(whole);
      if (m[2] !== undefined) value = frac(BigInt((m[1] as string).replaceAll(NBSP, '') + m[2]), 10n ** BigInt(m[2].length));
      if (m[3] !== undefined) value = frac(whole, BigInt(m[3]));
      if (m[4] !== undefined) {
        const [a, b] = m[4].trim().split('/');
        value = fAdd(value, frac(BigInt(a as string), BigInt(b as string)));
      }
      out.push({ kind: 'number', value });
      i += m[0].length;
      if ((text.charAt(i) === ':' && /\d/.test(text.charAt(i + 1))) || text.charAt(i) === '…') return null;
      continue;
    }
    const last = out.at(-1);
    if (text.startsWith('от', i) && last?.kind === 'sign' && last.sign === '%' && /[\s(\d]/.test(text.charAt(i + 2))) {
      out.push({ kind: 'sign', sign: '×' });
      i += 2;
      continue;
    }
    if (c === ':' && (text.charAt(i - 1) !== ' ' || text.charAt(i + 1) !== ' ')) return null;
    if (!'+−-×·:()%'.includes(c)) return null;
    out.push({ kind: 'sign', sign: c === '-' ? '−' : c });
    i += 1;
  }
  return out;
}

/** The value of a side by school precedence, «%» read as nothing or as a hundredth; null when it is not one. */
function evaluate(tokens: readonly Token[], percent: 'ignore' | 'hundredth'): Frac | null {
  let at = 0;
  const peek = (): Token | undefined => tokens[at];
  const isSign = (t: Token | undefined, signs: string): t is { kind: 'sign'; sign: string } => t?.kind === 'sign' && signs.includes(t.sign);
  const primary = (): Frac | null => {
    const t = peek();
    let value: Frac | null;
    if (isSign(t, '−')) {
      at += 1;
      const inner = primary();
      return inner === null ? null : fSub(frac(0), inner);
    }
    if (isSign(t, '(')) {
      at += 1;
      value = sum();
      if (value === null || !isSign(peek(), ')')) return null;
      at += 1;
    } else if (t?.kind === 'number') {
      at += 1;
      value = t.value;
    } else {
      return null;
    }
    while (isSign(peek(), '%')) {
      at += 1;
      if (percent === 'hundredth') value = fDiv(value, frac(100));
    }
    return value;
  };
  const product = (): Frac | null => {
    let value = primary();
    while (value !== null && isSign(peek(), '×·:')) {
      const sign = (peek() as { sign: string }).sign;
      at += 1;
      const right = primary();
      if (right === null || (sign === ':' && right.n === 0n)) return null;
      value = sign === ':' ? fDiv(value, right) : fMul(value, right);
    }
    return value;
  };
  const sum = (): Frac | null => {
    let value = product();
    while (value !== null && isSign(peek(), '+−')) {
      const sign = (peek() as { sign: string }).sign;
      at += 1;
      const right = product();
      if (right === null) return null;
      value = sign === '+' ? fAdd(value, right) : fSub(value, right);
    }
    return value;
  };
  const value = sum();
  return value !== null && at === tokens.length ? value : null;
}

/**
 * The values a side may mean: on a side with an operator «%» is a hundredth («200 · 15 % = 30», «5 % от 400 = 20»);
 * a bare «N %» is N or N / 100 («1/8 = 0,125 = 12,5 %», «12 : 48 · 100 = 25 %»). null: not a value.
 */
function sideValues(tokens: readonly Token[]): Frac[] | null {
  const signs = tokens.flatMap((t) => (t.kind === 'sign' ? [t.sign] : []));
  if (!signs.includes('%')) {
    const v = evaluate(tokens, 'ignore');
    return v === null ? null : [v];
  }
  const bare = signs.every((sign) => sign === '%');
  const values = (bare ? (['ignore', 'hundredth'] as const) : (['hundredth'] as const)).map((mode) => evaluate(tokens, mode));
  return values.every((v) => v !== null) ? values : null;
}

/**
 * The «=» chains of a solution line that are false. A chain is checked only when every side is a pure numeric
 * expression — numbers (comma decimals, fractions, mixed numbers, NBSP groups), + − × · : and brackets, «%», «N % от M»
 * — except a unit after its last number and a label before it («Соли: 5 % от 400 = 20 г», «1) 47 × 3 = 141»). A chain
 * with a word, a unit or a time inside a side, or with «…», is skipped as a whole, never judged on a part.
 */
function falseEqualities(line: string): string[] {
  const wrong: string[] = [];
  for (const clause of line.split(CLAUSE_BREAK)) {
    const chain = clause.trim().replace(LABEL, '').replace(STEP, '');
    if (!chain.includes('=') || chain.includes('…')) continue;
    const parts = chain.split('=').map((part) => part.trim());
    const tail = UNIT_TAIL.exec(parts[parts.length - 1] ?? '');
    if (tail !== null) parts[parts.length - 1] = tail[1] as string;
    const sides = parts.map((part) => (part === '' ? null : tokenize(part)));
    const tokens = sides.filter((t): t is Token[] => t !== null && t.length > 0);
    if (tokens.length !== sides.length) continue;
    const values = tokens.map(sideValues);
    const known = values.filter((v): v is Frac[] => v !== null);
    if (known.length !== values.length) continue;
    const [first, ...rest] = known;
    const holds = (first ?? []).some((v) => rest.every((side) => side.some((w) => fEq(v, w))));
    if (!holds) wrong.push(`a false equality «${chain.replaceAll(NBSP, ' ')}» in «${line.replaceAll(NBSP, ' ')}»`);
  }
  return wrong;
}

/** parseNumber of the shown answer gives its value; a unit («768 руб.», «4 ч», «25 %») is stripped first. */
function readsBack(item: TaskItem, answer: Extract<AnswerSpec, { kind: 'number' }>): void {
  let shown: string;
  try {
    shown = showAnswer(answer);
  } catch (e) {
    fail('G6', item, `showAnswer throws: ${messageOf(e)}`);
  }
  const unit = answer.unitLabel === null ? '' : NBSP + answer.unitLabel;
  need(shown.endsWith(unit), 'G6', item, () => `the shown answer «${shown}» does not end with its unit`);
  const parsed = parseNumber(shown.slice(0, shown.length - unit.length), { percent: false });
  const { n, d } = answer.value;
  const back = parsed.ok && BigInt(parsed.value.n) * BigInt(d) === BigInt(n) * BigInt(parsed.value.d);
  need(back, 'G6', item, () => `the shown answer «${shown}» does not read back to ${ratio(n, d)}`);
}

// ---------------------------------------------------------------------------------------------------------------
// G7: the text

/** A word that only a bug writes into a task. */
const LEAK = /undefined|NaN|null|Infinity|\[object/;
/**
 * A sentence ends at «.», «!», «?» or «…» and a space — but not after «руб.», «коп.», «дн.», «тыс.», «т. е.», «т. д.»,
 * where a number may follow inside the sentence («Цена 45 руб. 50 коп.»).
 */
const SENTENCE_BREAK = /(?<=[.!?…])(?<!(?:^|[^а-яё])(?:руб|коп|дн|тыс)\.)(?<!(?:^|[^а-яё])т\. [ед]\.)\s+/iu;
const NUMBER_FIRST = /^[−-]?\d/;
/** Р8: the premises and the conclusion of a syllogism are numbered «1. », «2. », «3. ». */
const LINE_NUMBER = /^\d+\.\s/;

/** Number notation (§2.6 rule 1): a comma, «−», groups of three by NBSP from 10 000 on and only there. */
const DECIMAL_POINT = /\d\.\d/;
const HYPHEN_MINUS = /(?:^|[\s(])-(?=\d)/;
const PLAIN_GROUP = /\d \d{3}(?![\d/])/;
/** A run of five or more digits that is a whole number (not a decimal part, not a part of a fraction or a mixed number). */
const LONG_RUN = /(?<![\d,./\u00A0])\d{5,}(?![\d/]|\u00A0\d| \d+\/)/g;
const NBSP_GROUPED = /(?<![\d\u00A0])\d{1,3}(?:\u00A0\d{3})+(?![\d])/g;
/** «58 - 27»: an ASCII hyphen between spaces is never right in Russian text (it is «−» or «—»). */
const SPACED_HYPHEN = /\s-\s/;
/** «5 x 3», «5*3», «5 х 3» (a Cyrillic letter) instead of «×». */
const LOOK_ALIKE_TIMES = /\d\s*[x*хХX]\s*\d/;
/** «12 / 4» instead of «12 : 4»: a fraction is written without spaces («3/4»). */
const SPACED_SLASH = /\d\s+\/\s*\d|\d\s*\/\s+\d/;

/**
 * Number notation and signs. `groups` false skips the group rules (the cells of pairs); `exempt` lists digit runs the
 * group rules skip (the cells of a pairs prompt quoted in its solution).
 */
function notationProblems(s: string, groups: boolean, exempt?: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  if (DECIMAL_POINT.test(s)) problems.push(`a decimal point in «${s}» (write a comma)`);
  if (HYPHEN_MINUS.test(s)) problems.push(`a hyphen as a minus in «${s}» (write «−»)`);
  if (SPACED_HYPHEN.test(s)) problems.push(`a spaced hyphen in «${s}» (write «−» for minus, «—» for a dash)`);
  if (LOOK_ALIKE_TIMES.test(s)) problems.push(`«x» or «*» between numbers in «${s}» (write «×»)`);
  if (SPACED_SLASH.test(s)) problems.push(`a spaced «/» between numbers in «${s}» (write «:»; a fraction has no spaces)`);
  if (!groups) return problems;
  if (PLAIN_GROUP.test(s)) problems.push(`a plain space inside a number in «${s}» (groups take a no-break space, from 10 000)`);
  for (const m of s.matchAll(LONG_RUN)) {
    if (Number(m[0]) >= 10_000 && exempt?.has(m[0]) !== true) problems.push(`«${m[0]}» without groups of three in «${s}»`);
  }
  for (const m of s.matchAll(NBSP_GROUPED)) {
    if (Number(m[0].replaceAll(NBSP, '')) < 10_000) problems.push(`groups below 10 000 («${m[0].replaceAll(NBSP, '␣')}») in «${s}»`);
  }
  return problems;
}

type Form = 'one' | 'few' | 'many';
const formsOf = (nouns: readonly Noun[]): ReadonlyMap<string, ReadonlySet<Form>> => {
  const forms = new Map<string, Set<Form>>();
  for (const noun of nouns) {
    for (const form of ['one', 'few', 'many'] as const) {
      const set = forms.get(noun[form]) ?? new Set<Form>();
      set.add(form);
      forms.set(noun[form], set);
    }
  }
  return forms;
};
const UNIT_NOUNS: readonly Noun[] = Object.values(UNITS);
const NOUN_FORMS = new WeakMap<PatternChecks, ReadonlyMap<string, ReadonlySet<Form>>>();
function nounForms(checks: PatternChecks): ReadonlyMap<string, ReadonlySet<Form>> {
  let forms = NOUN_FORMS.get(checks);
  if (forms === undefined) {
    forms = formsOf([...UNIT_NOUNS, ...(checks.nouns ?? [])]);
    NOUN_FORMS.set(checks, forms);
  }
  return forms;
}
/**
 * A number and the word after it: an integer (groups of three by NBSP), then an optional decimal part, a fraction or
 * the fraction of a mixed number («33 1/3»).
 */
const NUMBER_WORD = /(?<![\d,./:\u00A0])(\d{1,3}(?:\u00A0\d{3})+|\d+)(,\d+| \d+\/\d+|\/\d+)?[ \u00A0]([а-яё]+)/giu;
/** The word right before a number, if any. */
const WORD_BEFORE = /([а-яё]+)[^а-яё\d]*$/iu;
/**
 * Prepositions and comparison words after which the counted noun takes an oblique case: there the strict rule gives
 * way to the lenient one («из 3 частей», «от 1 часа», «больше 3 часов», «в течение 2 дней»).
 */
const CASE_WORDS = new Set([
  'из', 'от', 'до', 'около', 'после', 'для', 'без', 'у', 'с', 'со', 'к', 'по', 'более', 'менее', 'свыше', 'кроме', 'вместо',
  'течение', 'протяжении', 'больше', 'меньше', 'дольше', 'старше', 'младше', 'моложе', 'дороже', 'дешевле',
]);
/**
 * The lenient rule: forms that can follow a number in some case. Whatever the case, 21 never takes «часов», 3 never
 * «час», 5 never «час» or «часа», 1,5 only «часа».
 */
const CAN_FOLLOW: Readonly<Record<Form | 'fraction', ReadonlySet<Form>>> = {
  one: new Set(['one', 'few']),
  few: new Set(['few', 'many']),
  many: new Set(['many']),
  fraction: new Set(['few']),
};

function agreementProblems(s: string, checks: PatternChecks): string[] {
  const forms = nounForms(checks);
  const problems: string[] = [];
  for (const m of s.matchAll(NUMBER_WORD)) {
    const [whole, digits, fraction, word] = [m[0], m[1] as string, m[2], (m[3] as string).toLowerCase()];
    const known = forms.get(word);
    if (known === undefined) continue;
    const kind = fraction === undefined ? (plural(Number(digits.replaceAll(NBSP, '')), 'one', 'few', 'many') as Form) : 'fraction';
    const before = WORD_BEFORE.exec(s.slice(0, m.index))?.[1]?.toLowerCase();
    const lenient = checks.agreement === 'lenient' || (before !== undefined && CASE_WORDS.has(before));
    const allowed = lenient ? CAN_FOLLOW[kind] : new Set<Form>([kind === 'fraction' ? 'few' : kind]);
    if (![...known].some((f) => allowed.has(f))) problems.push(`«${whole.replaceAll(NBSP, ' ')}»: the number and the noun do not agree`);
  }
  return problems;
}

/** The shown strings of a prompt, those of them that are sentences (Р20) and those whose numbers must be params. */
function shownStrings(prompt: Prompt): { strings: readonly string[]; cells: readonly string[]; sentences: readonly string[]; counted: readonly string[] } {
  const none: readonly string[] = [];
  switch (prompt.kind) {
    case 'text': {
      const text = prompt.text === '' ? none : [prompt.text];
      return { strings: [...text, ...prompt.lines], cells: none, sentences: text, counted: [...text, ...prompt.lines] };
    }
    case 'series':
      return { strings: prompt.terms, cells: none, sentences: none, counted: prompt.terms };
    case 'choice': {
      const context = prompt.context.map((c) => c.replace(LINE_NUMBER, ''));
      return { strings: [prompt.stem, ...prompt.context, ...prompt.options], cells: none, sentences: [prompt.stem, ...context], counted: [prompt.stem, ...context, ...prompt.options] };
    }
    case 'pick2':
      return { strings: [prompt.stem, ...prompt.options], cells: none, sentences: [prompt.stem], counted: [prompt.stem, ...prompt.options] };
    case 'pairs':
      return { strings: [prompt.stem], cells: prompt.rows.flat(), sentences: [prompt.stem], counted: [prompt.stem] };
  }
}

/** What is wrong with the look of a shown string: a leaked word, spacing, punctuation, notation, agreement. */
function hygiene(s: string, checks: PatternChecks, groups = true, exempt?: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const leak = LEAK.exec(s);
  if (s === '') problems.push('an empty string');
  if (leak !== null) problems.push(`«${leak[0]}» in «${s}»`);
  if (/\s\s/.test(s)) problems.push(`a double space in «${s}»`);
  if (/[\n\r\t\v\f]/.test(s)) problems.push(`a line break or a tab in «${s}»`);
  if (s !== s.trim()) problems.push(`a space at the edge of «${s}»`);
  if (/\s[.,;]/.test(s)) problems.push(`a space before a dot, a comma or a semicolon in «${s}»`);
  // «12 + ? = 20» keeps its placeholder: only a space after a letter, a digit or «»» before «?», «!» or «)» is wrong.
  if (/[\p{L}\d»]\s[?!)]/u.test(s) || /\(\s/.test(s)) problems.push(`a space before «?», «!» or «)», or after «(», in «${s}»`);
  if (s.includes('..')) problems.push(`two dots in «${s}»`);
  return [...problems, ...notationProblems(s, groups, exempt), ...agreementProblems(s, checks)];
}

function checkText(item: TaskItem, checks: PatternChecks): void {
  const { strings, cells, sentences } = shownStrings(item.prompt);
  need(strings.length + cells.length > 0, 'G7', item, () => 'the prompt shows nothing');
  const problems: string[] = [];
  const limit = checks.promptLimit ?? MAX_TEXT;
  const { prompt } = item;
  // The prompt's own text takes promptLimit; a choice measures its stem with its context instead.
  const main = prompt.kind === 'text' ? prompt.text : prompt.kind === 'pick2' || prompt.kind === 'pairs' ? prompt.stem : null;
  if (main !== null && main.length > limit) problems.push(`longer than ${String(limit)} (${String(main.length)}): «${main}»`);
  if (prompt.kind === 'choice') {
    const words = [prompt.stem, ...prompt.context].join(' ');
    if (words.length > limit) problems.push(`the stem with its context is longer than ${String(limit)} (${String(words.length)})`);
  }
  const others = [...strings, ...cells];
  // An empty text is not among the shown strings: nothing to take out then.
  const at = main === null || main === '' ? -1 : others.indexOf(main);
  if (at >= 0) others.splice(at, 1);
  for (const s of others) {
    if (s.length > MAX_TEXT) problems.push(`longer than ${String(MAX_TEXT)} (${String(s.length)}): «${s}»`);
  }
  for (const s of strings) problems.push(...hygiene(s, checks));
  // The digit strings of d_numbers are not numbers in text: the group rules skip the cells of pairs.
  for (const s of cells) problems.push(...hygiene(s, checks, false));
  for (const text of sentences) {
    for (const sentence of text.split(SENTENCE_BREAK)) {
      if (NUMBER_FIRST.test(sentence)) problems.push(`a sentence starts with a number: «${sentence}»`);
    }
  }
  // «Пара 2: 40718536 и 40178536 — …» quotes the cells: those digit runs keep the exemption in the solution.
  const quoted = item.prompt.kind === 'pairs' ? new Set(item.prompt.rows.flat()) : undefined;
  for (const line of [...item.solution, ...(item.column?.notes ?? [])]) problems.push(...hygiene(line, checks, true, quoted));
  need(problems.length === 0, 'G7', item, () => problems.join('; '));
}

// ---------------------------------------------------------------------------------------------------------------
// G2: every shown number is a param (§2.6 rule 8)

/** A number as shown: an integer (NBSP groups) with an optional decimal part; the parts of a fraction come one by one. */
const NUMERAL = /(?<![\d,])(\d{1,3}(?:\u00A0\d{3})+|\d+)(?:,(\d+))?/g;

/** The canonical form of |number|: «12500», «2.5», «0.125» — no leading or trailing zeros, a dot. */
function canonical(whole: string, part = ''): string {
  const w = whole.replace(/^0+(?=\d)/, '');
  const p = part.replace(/0+$/, '');
  return p === '' ? w : `${w}.${p}`;
}

function numeralsOf(s: string): { shown: string; value: string }[] {
  return [...s.matchAll(NUMERAL)].map((m) => {
    const whole = (m[1] as string).replaceAll(NBSP, '');
    return { shown: m[0].replaceAll(NBSP, ' '), value: canonical(whole, m[2]) };
  });
}

/** The canonical |value| of a numeric param by its shortest decimal; null for a notation with an exponent. */
function paramValue(x: number): string | null {
  const m = /^-?(\d+)(?:\.(\d+))?$/.exec(String(x));
  return m === null ? null : canonical(m[1] as string, m[2]);
}

const UNLISTED = new WeakMap<PatternChecks, ReadonlySet<string>>();
function unlistedOf(checks: PatternChecks): ReadonlySet<string> {
  let set = UNLISTED.get(checks);
  if (set === undefined) {
    set = new Set((checks.unlisted ?? []).flatMap((u) => numeralsOf(u.replace(/[ \u00A0]/g, '')).map((n) => n.value)));
    UNLISTED.set(checks, set);
  }
  return set;
}

function checkShownNumbers(item: TaskItem, checks: PatternChecks): void {
  const values = new Set<string>();
  const texts: string[] = [];
  for (const v of Object.values(item.params)) {
    if (typeof v === 'number') {
      const value = paramValue(Math.abs(v));
      if (value !== null) values.add(value);
    } else {
      texts.push(v);
    }
  }
  const unlisted = unlistedOf(checks);
  const missing: string[] = [];
  for (const s of shownStrings(item.prompt).counted) {
    for (const { shown, value } of numeralsOf(s)) {
      const compact = shown.replaceAll(' ', '');
      const inText = texts.some((t) => t.includes(compact) || t.includes(compact.replace(',', '.')));
      if (!values.has(value) && !unlisted.has(value) && !inText) missing.push(`«${shown}»`);
    }
  }
  need(missing.length === 0, 'G2', item, () => `shown numbers that are not params: ${missing.join(', ')} (§2.6 rule 8; a template constant goes to checks.unlisted)`);
}

// ---------------------------------------------------------------------------------------------------------------
// G8: the answer is accepted

/** An answer of another value in the same notation: one more, the next option, the next letter. */
function anotherAnswer(answer: AnswerSpec, prompt: Prompt): string {
  switch (answer.kind) {
    case 'number':
      return encodeAnswer({ ...answer, value: { n: answer.value.n + answer.value.d, d: answer.value.d } });
    case 'choice':
      return encodeChoice([(answer.key + 1) % answer.options]);
    case 'pick2': {
      const count = prompt.kind === 'pick2' ? prompt.options.length : 0;
      const free = Array.from({ length: count }, (_, i) => i).find((i) => !answer.key.includes(i)) ?? count;
      return encodeChoice([answer.key[0], free]);
    }
    case 'letter':
      return encodeAnswer({ kind: 'letter', position: (answer.position % ALPHABET_SIZE) + 1 });
  }
}

function checkAccepted(item: TaskItem): void {
  const encoded = encodeAnswer(item.answer);
  for (const mode of ['training', 'mock'] as const) {
    const got = checkAnswer(item.answer, encoded, mode);
    need(got.result === 'correct', 'G8', item, () => `«${encoded}» gets ${verdict(got)} in ${mode}`);
  }
  const other = anotherAnswer(item.answer, item.prompt);
  const got = checkAnswer(item.answer, other, 'training');
  need(got.result === 'wrong', 'G8', item, () => `another answer «${other}» gets ${verdict(got)}`);
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * G2–G8 for one task of `def`, in the order: task, params (Р4, Р21), answer (§2.6 rule 3, Р5), prompt (G5), G2,
 * G3/G5, G4, G6, G7, G8, and last the shown numbers (G2, §2.6 rule 8).
 */
export function checkItem(def: PatternDef, item: TaskItem, checks: PatternChecks): void {
  checkTask(def, item);
  checkParams(item);
  checkAnswerShape(item, checks);
  checkPromptShape(item);
  checkReference(item, checks);
  checkConditions(item, checks);
  checkDifficulty(def, item, checks);
  checkSolution(item, checks);
  checkText(item, checks);
  checkAccepted(item);
  checkShownNumbers(item, checks);
}

// ---------------------------------------------------------------------------------------------------------------
// Samples

/** What a sample of tasks showed: their stages, kinds, wrappers, D, boundary cases, prompts, and params like the answer. */
interface Seen {
  stages: Set<number>;
  kinds: Set<string>;
  /** kind → the wrap values seen. */
  wraps: Map<string, Set<number>>;
  /** kind → how many tasks, the params equal to the answer on every one of them, the answers, whether numeric. */
  echoes: Map<string, { count: number; keys: Set<string>; answers: Set<string>; numeric: boolean }>;
  minD: number;
  maxD: number;
  cases: Set<string>;
  /** JSON of the prompt → how many times. */
  prompts: Map<string, number>;
  /** stage → the different prompts of its tasks. */
  stagePrompts: Map<number, Set<string>>;
}

const emptySeen = (): Seen => ({
  stages: new Set(),
  kinds: new Set(),
  wraps: new Map(),
  echoes: new Map(),
  minD: Infinity,
  maxD: -Infinity,
  cases: new Set(),
  prompts: new Map(),
  stagePrompts: new Map(),
});

/**
 * The params that equal the answer, except kind, the row, the wrapper and the declared drawn answer: a numeric param
 * equal to a numeric answer, a choice key or a letter position; a string param equal to the shown or the encoded answer.
 */
function echoKeys(item: TaskItem, checks: PatternChecks): Set<string> {
  const keys = new Set<string>();
  const { answer } = item;
  const shown = new Set([showAnswer(answer, optionsOf(item.prompt)), encodeAnswer(answer)]);
  const equals = (v: number): boolean => {
    if (answer.kind === 'choice') return v === answer.key;
    if (answer.kind === 'letter') return v === answer.position;
    if (answer.kind !== 'number') return false;
    const m = /^(-?\d+)(?:\.(\d+))?$/.exec(String(v));
    if (m === null) return false;
    const digits = BigInt((m[1] as string) + (m[2] ?? ''));
    return digits * BigInt(answer.value.d) === BigInt(answer.value.n) * 10n ** BigInt((m[2] ?? '').length);
  };
  for (const [key, v] of Object.entries(item.params)) {
    if (key === 'kind' || key === 'stage' || key === 'wrap' || (checks.drawnAnswer ?? []).includes(key)) continue;
    if (typeof v === 'string' ? shown.has(v) : equals(v)) keys.add(key);
  }
  return keys;
}

function record(seen: Seen, item: TaskItem, checks: PatternChecks): void {
  const kind = String(item.params['kind']);
  seen.stages.add(Number(item.params['stage']));
  seen.kinds.add(kind);
  const wrap = item.params['wrap'];
  if (typeof wrap === 'number') {
    const set = seen.wraps.get(kind) ?? new Set<number>();
    set.add(wrap);
    seen.wraps.set(kind, set);
  }
  const keys = echoKeys(item, checks);
  const echo = seen.echoes.get(kind) ?? { count: 0, keys, answers: new Set<string>(), numeric: item.answer.kind === 'number' };
  echo.answers.add(encodeAnswer(item.answer));
  seen.echoes.set(kind, { ...echo, count: echo.count + 1, keys: new Set([...echo.keys].filter((k) => keys.has(k))) });
  const stage = Number(item.params['stage']);
  seen.minD = Math.min(seen.minD, item.difficulty);
  seen.maxD = Math.max(seen.maxD, item.difficulty);
  for (const [name, happens] of Object.entries(checks.mustSee ?? {})) if (!seen.cases.has(name) && happens(item)) seen.cases.add(name);
  const key = JSON.stringify(item.prompt);
  seen.prompts.set(key, (seen.prompts.get(key) ?? 0) + 1);
  const ofStage = seen.stagePrompts.get(stage) ?? new Set<string>();
  ofStage.add(key);
  seen.stagePrompts.set(stage, ofStage);
}

function merge(all: readonly Seen[]): Seen {
  const out = emptySeen();
  for (const s of all) {
    for (const x of s.stages) out.stages.add(x);
    for (const x of s.kinds) out.kinds.add(x);
    for (const [k, w] of s.wraps) out.wraps.set(k, new Set([...(out.wraps.get(k) ?? []), ...w]));
    for (const [k, e] of s.echoes) {
      const o = out.echoes.get(k);
      out.echoes.set(
        k,
        o === undefined
          ? { ...e, keys: new Set(e.keys), answers: new Set(e.answers) }
          : { count: o.count + e.count, keys: new Set([...o.keys].filter((x) => e.keys.has(x))), answers: new Set([...o.answers, ...e.answers]), numeric: o.numeric || e.numeric },
      );
    }
    out.minD = Math.min(out.minD, s.minD);
    out.maxD = Math.max(out.maxD, s.maxD);
    for (const x of s.cases) out.cases.add(x);
  }
  return out;
}

/** The share of different tasks for two tasks of the sample (unbiased: pairs of different tasks over all pairs). */
function distinctShare(prompts: ReadonlyMap<string, number>): number {
  let total = 0;
  let same = 0;
  for (const c of prompts.values()) {
    total += c;
    same += c * (c - 1);
  }
  return total < 2 ? 1 : 1 - same / (total * (total - 1));
}

const draftOf = (t: TaskDraft): TaskDraft => ({
  difficulty: t.difficulty,
  prompt: t.prompt,
  answer: t.answer,
  solution: t.solution,
  column: t.column,
  baseLimitMs: t.baseLimitMs,
  params: t.params,
});

const attemptRng = (seed: number, i: number) => createRng(deriveSeed(seed, 'attempt:' + String(i)));

/**
 * G4: the task is the attempt the rule names (spec §2.2), found here apart from select.ts: among the first 200 attempts
 * the first with D in [targetD − 150; targetD + 50], else the closest one (the earliest on ties).
 */
function checkChoice(def: PatternDef, item: TaskItem): void {
  const build = def.build;
  if (build === null) fail('G4', item, 'the pattern has no build');
  let named: TaskDraft | null = null;
  let closest: TaskDraft | null = null;
  let gap = Infinity;
  for (let i = 0; i < FIRST_ATTEMPTS && named === null; i++) {
    const draft = guarded(at(item), () => build(attemptRng(item.seed, i), item.targetD));
    if (draft === null) continue;
    const offset = draft.difficulty - item.targetD;
    if (offset >= -TASK_WINDOW.below && offset <= TASK_WINDOW.above) named = draft;
    else if (Math.abs(offset) < gap) [closest, gap] = [draft, Math.abs(offset)];
  }
  const want = named ?? closest;
  if (want === null) fail('G9', item, 'no candidate in the first 200 attempts');
  same(draftOf(want), draftOf(item), 'G4', item, 'not the attempt the rule names');
}

/** RUNS tasks of `id` at the targets drawn by `target` (a fixed sample): checkItem, the stage among `allowed`, `also`. */
function sample(
  id: TaskPatternId,
  checks: PatternChecks,
  key: string,
  target: fc.Arbitrary<number>,
  allowed: ReadonlySet<number>,
  also: (def: PatternDef, item: TaskItem) => void,
): Seen {
  const def = PATTERNS[id];
  const seen = emptySeen();
  fc.assert(
    fc.property(SEED, target, (seed, targetD) => {
      const item = generate(id, seed, targetD);
      checkItem(def, item, checks);
      const stage = Number(item.params['stage']);
      need(allowed.has(stage), 'Р3', item, () => `stage ${String(stage)} is not among the stages checks.stages lists for this target (${[...allowed].join(', ')})`);
      also(def, item);
      record(seen, item, checks);
    }),
    { numRuns: RUNS, seed: sampleSeed(id, key), includeErrorInReport: true },
  );
  return seen;
}

/** The checks on all samples together: kinds, wrappers, D range, boundary cases, params repeating the answer. */
function checkSamples(id: TaskPatternId, checks: PatternChecks, all: Seen): void {
  const def = PATTERNS[id];
  const problems: [string, string][] = [];
  const never = Object.keys(checks.reference).filter((k) => !all.kinds.has(k));
  if (never.length > 0) problems.push(['G2', `reference kinds that never came up: ${never.join(', ')}`]);
  let wrapCount = 0;
  for (const [kind, wraps] of all.wraps) {
    const max = Math.max(...wraps);
    wrapCount = Math.max(wrapCount, max + 1);
    const missing = Array.from({ length: max + 1 }, (_, i) => i).filter((w) => !wraps.has(w));
    if (missing.length > 0) problems.push(['Р21', `kind ${kind}: wrap ${missing.join(', ')} never came up (seen ${[...wraps].sort((a, b) => a - b).join(', ')})`]);
  }
  if (checks.wraps !== undefined && wrapCount !== checks.wraps) problems.push(['Р21', `${String(wrapCount)} wrappers came up, checks.wraps is ${String(checks.wraps)}`]);
  if (needsWraps(id) && wrapCount < 3) problems.push(['Р21', `${String(wrapCount)} wrappers came up; a text kind of Р21 has at least three`]);
  const unreached = checks.unreached ?? [];
  if (!unreached.includes('dMin') && all.minD !== def.dMin) problems.push(['§2.6', `dMin ${String(def.dMin)} is never reached (lowest D ${String(all.minD)}; rule 5)`]);
  if (!unreached.includes('dMax') && all.maxD !== def.dMax) problems.push(['§2.6', `dMax ${String(def.dMax)} is never reached (highest D ${String(all.maxD)}; rule 5)`]);
  const unseen = Object.keys(checks.mustSee ?? {}).filter((name) => !all.cases.has(name));
  if (unseen.length > 0) problems.push(['mustSee', `never came up: ${unseen.join(', ')}`]);
  for (const [kind, { count, keys, answers, numeric }] of all.echoes) {
    // A choice key or a letter that never changes says nothing: an option first in the original order is common.
    if (count >= ECHO_SAMPLES && keys.size > 0 && (numeric || answers.size >= 2)) {
      problems.push(['G2', `kind ${kind}: params.${[...keys].join(', params.')} equal the answer on all ${String(count)} tasks; a reference could read the answer back (declare it in checks.drawnAnswer)`]);
    }
  }
  const first = problems[0];
  if (first !== undefined) fail(first[0], id, problems.map(([tag, what]) => `${tag} ${what}`).join('; '));
}

/** G9: build accepts a candidate among the first 200 attempts. */
function acceptsEarly(build: NonNullable<PatternDef['build']>, where: string, seed: number, targetD: number): boolean {
  for (let i = 0; i < FIRST_ATTEMPTS; i++) if (guarded(where, () => build(attemptRng(seed, i), targetD)) !== null) return true;
  return false;
}

function runG9(id: TaskPatternId): void {
  const def = PATTERNS[id];
  const build = def.build;
  if (build === null) fail('G9', id, 'the pattern has no build');
  const misses: string[] = [];
  let total = 0;
  for (let targetD = G9_FROM; targetD <= G9_TO; targetD += G9_STEP) {
    for (let seed = 1; seed <= G9_SEEDS; seed++) {
      total += 1;
      if (!acceptsEarly(build, `${id}:${String(seed)} · targetD ${String(targetD)}`, seed, targetD)) misses.push(`targetD ${String(targetD)}, seed ${String(seed)}`);
    }
  }
  need(misses.length === 0, 'G9', id, () => `no candidate in the first 200 attempts for ${String(misses.length)} of ${String(total)}: ${misses.slice(0, 5).join('; ')}`);
}

/** G10 and the definition itself (§2.6 rule 5, §2.13); k_fact has a title but no tip (§7.4). */
function runG10(id: TaskPatternId): void {
  const def = PATTERNS[id];
  const problems: string[] = [];
  const want = (ok: boolean, what: string): void => {
    if (!ok) problems.push(what);
  };
  want(def.id === id, `the definition is of ${def.id}`);
  want(def.source === 'generator' && typeof def.build === 'function', 'not a generator');
  want(def.title !== '', 'title is empty');
  want(def.dMin <= def.dMax && def.dMin % 10 === 0 && def.dMax % 10 === 0, `[${String(def.dMin)}; ${String(def.dMax)}] is not a range in tens`);
  want(def.lesson === null || (LESSON_IDS as readonly string[]).includes(def.lesson), `unknown lesson ${String(def.lesson)}`);
  if (id === 'k_fact') {
    want(def.tipName === '' && def.advice === '', 'k_fact has no tipName and no advice');
  } else {
    want(def.tipName !== '', 'tipName is empty');
    want(def.advice !== '', 'advice is empty');
    want(def.advice.length <= 100, `advice is longer than 100 (${String(def.advice.length)})`);
    want(def.advice.endsWith('.'), 'advice does not end with a dot');
    const tip = `Чаще всего ошибался в заданиях ${def.tipName}. ${def.advice}`;
    want(tip.length <= 180, `the tip is longer than 180 (${String(tip.length)})`);
  }
  need(problems.length === 0, 'G10', id, () => problems.join('; '));
}

// ---------------------------------------------------------------------------------------------------------------
// The listing for a human reviewer

function condition(prompt: Prompt): string {
  const numbered = (options: readonly string[]): string => options.map((o, i) => `${String(i + 1)}) ${o}`).join(' ');
  switch (prompt.kind) {
    case 'text':
      return [prompt.text, ...prompt.lines].filter((s) => s !== '').join(' / ');
    case 'series':
      return `${prompt.terms.join(', ')} (${prompt.mode})`;
    case 'choice':
      return [...prompt.context, prompt.stem, numbered(prompt.options)].join(' / ');
    case 'pick2':
      return [prompt.stem, numbered(prompt.options)].join(' / ');
    case 'pairs':
      return `${prompt.stem} ${prompt.rows.map(([l, r]) => `${l} — ${r}`).join('; ')}`;
  }
}

/** The written work as text: three characters a cell (corner, character, comma), the rules as «───». */
function grid(layout: ColumnLayout): string[] {
  const lines: string[] = [];
  for (let row = 0; row < layout.rows; row++) {
    let line = '';
    let rule = '';
    for (let col = 0; col < layout.cols; col++) {
      const cell = layout.cells.find((c) => c.row === row && c.col === col);
      const corner = layout.corner !== null && layout.corner.col === col && row >= layout.corner.rowFrom && row <= layout.corner.rowTo;
      line += `${corner ? '│' : ' '}${cell?.ch ?? ' '}${cell?.comma === true ? ',' : ' '}`;
      rule += layout.rules.some((r) => r.row === row && col >= r.colFrom && col <= r.colTo) ? '───' : '   ';
    }
    lines.push(`      ${line.trimEnd()}`);
    if (rule.trim() !== '') lines.push(`      ${rule.trimEnd()}`);
  }
  return lines;
}

/** «[вид · ступень · D · время · seed] условие → ответ ｜ разбор», NBSP as «␣»; then the column notes and the grid. */
function listingLines(item: TaskItem): string[] {
  const seconds = String(item.baseLimitMs / 1000).replace('.', ',');
  const head = `[${item.pattern} · ${String(item.params['stage'])} · ${String(item.difficulty)} · ${seconds} с · seed ${String(item.seed)}]`;
  const line = `${head} ${condition(item.prompt)} → ${showAnswer(item.answer, optionsOf(item.prompt))} ｜ ${item.solution.join(' / ')}`;
  const column = item.column === null ? [] : [...item.column.notes.map((n) => `      (${n})`), ...grid(item.column)];
  return [line, ...column].map((l) => l.replaceAll(NBSP, '␣'));
}

/** Seeds tried at a target to find 10 tasks of one stage when several stages share the target. */
const LISTING_SEEDS = 2000;

/**
 * 10 tasks of each listed stage at its target (or of `only`), the first seeds from 1 on whose task is of that stage:
 * stages that share a target each get their own tasks. The same listing on every machine.
 */
function listing(id: TaskPatternId, checks: PatternChecks, only: number | null): string {
  const lines = [`${id} — ${PATTERNS[id].title}`];
  for (const { stage, target } of checks.stages) {
    if (only !== null && stage !== only) continue;
    lines.push(`ступень ${String(stage)}, targetD ${String(target)}:`);
    let found = 0;
    for (let seed = 1; seed <= LISTING_SEEDS && found < LISTED_PER_STAGE; seed++) {
      const task = generate(id, seed, target);
      if (task.params['stage'] !== stage) continue;
      lines.push(...listingLines(task));
      found += 1;
    }
    if (found < LISTED_PER_STAGE) lines.push(`(${String(found)} tasks of this stage in ${String(LISTING_SEEDS)} seeds)`);
  }
  return lines.join('\n');
}

/**
 * What LIST asks for: «1», «true», «yes» — everything; «m_mul:3» — stage 3 of m_mul; «m_mul» — every stage of m_mul;
 * «:3» — stage 3 of every pattern; any other value — everything. null: no listing for this pattern.
 */
function listingRequest(id: TaskPatternId, list: string | undefined): { only: number | null } | null {
  if (list === undefined || list === '') return null;
  if (['1', 'true', 'yes'].includes(list.toLowerCase())) return { only: null };
  const m = /^([a-z_]*)(?::(\d+))?$/.exec(list);
  if (m === null || (m[1] === '' && m[2] === undefined)) return { only: null };
  const pattern = m[1] as string;
  if (pattern !== '' && pattern !== id && /[a-z]/.test(pattern)) return null;
  return { only: m[2] === undefined ? null : Number(m[2]) };
}

// ---------------------------------------------------------------------------------------------------------------

/** The smallStage key of an entry of checks.stages: «3» for a stage listed once, «0@900» for a stage listed at several targets. */
function smallKey(checks: PatternChecks, stage: number, target: number): string {
  return checks.stages.filter((s) => s.stage === stage).length > 1 ? `${String(stage)}@${String(target)}` : String(stage);
}

/** The settings of the checks themselves; a mistake there is an error at registration. */
function validate(id: TaskPatternId, checks: PatternChecks): number {
  const minDistinct = checks.minDistinct ?? MIN_DISTINCT;
  need(minDistinct >= LOWEST_MIN_DISTINCT && minDistinct <= 1, 'Р10', id, () => `minDistinct ${String(minDistinct)} is outside [0.80; 1]`);
  const [fewest, most] = checks.solutionLines ?? SOLUTION_LINES;
  need(Number.isInteger(fewest) && Number.isInteger(most) && fewest >= 1 && fewest <= most, 'G6', id, () => `solutionLines [${String(fewest)}, ${String(most)}] is not a range`);
  need(checks.stages.length > 0, 'checks', id, () => 'checks.stages is empty');
  const listed = [...new Set(checks.stages.map((s) => s.stage))].sort((a, b) => a - b);
  need(isDeepStrictEqual(listed, Array.from({ length: listed.length }, (_, i) => i)), 'Р3', id, () => `checks.stages lists stages ${listed.join(', ')}, not 0…max`);
  for (const [stage, share] of Object.entries(checks.stageMinDistinct ?? {})) {
    need(listed.includes(Number(stage)) && share > 0 && share <= 1, 'checks', id, () => `stageMinDistinct ${stage}: ${String(share)}`);
  }
  const keys = new Set(checks.stages.map(({ stage, target }) => smallKey(checks, stage, target)));
  for (const [key, count] of Object.entries(checks.smallStage ?? {})) {
    need(keys.has(key), 'checks', id, () => `smallStage «${key}» names no entry of checks.stages (keys: ${[...keys].join(', ')})`);
    need(Number.isInteger(count) && count >= 1 && count < SMALL_STAGE, 'checks', id, () => `smallStage ${key}: ${String(count)} (1…${String(SMALL_STAGE - 1)})`);
  }
  const places = checks.answerRule?.maxPlaces;
  need(places === undefined || places === null || (Number.isInteger(places) && places >= 0), 'checks', id, () => `answerRule.maxPlaces ${String(places)}`);
  need(checks.wraps === undefined || (Number.isInteger(checks.wraps) && checks.wraps >= 1), 'checks', id, () => `wraps ${String(checks.wraps)}`);
  for (const u of checks.unlisted ?? []) need(/^[−-]?[\d \u00A0]+(?:,\d+)?$/.test(u), 'checks', id, () => `unlisted «${u}» is not a number`);
  for (const k of checks.drawnAnswer ?? []) need(k !== 'kind' && k !== 'stage' && k !== '', 'checks', id, () => `drawnAnswer «${k}»`);
  const limit = checks.promptLimit;
  need(limit === undefined || (Number.isInteger(limit) && limit >= MAX_TEXT && limit <= PROMPT_LIMIT_MAX), 'checks', id, () => `promptLimit ${String(limit)} (an integer from ${String(MAX_TEXT)} to ${String(PROMPT_LIMIT_MAX)})`);
  return minDistinct;
}

/**
 * The tests describePattern registers, in its order. Exported for the kit's own tests, which run them on broken toys
 * (L-R18); a generator test calls describePattern. Samples are made once and shared: a case that needs one its own
 * case did not make (a filtered run) makes it.
 */
export function patternCases(id: TaskPatternId, checks: PatternChecks): readonly PatternCase[] {
  const minDistinct = validate(id, checks);
  const samples = new Map<string, Seen>();
  const once = (key: string, run: () => Seen): Seen => {
    const known = samples.get(key);
    if (known !== undefined) return known;
    const seen = run();
    samples.set(key, seen);
    return seen;
  };
  const listedAt = (target: number): ReadonlySet<number> => new Set(checks.stages.filter((s) => s.target === target).map((s) => s.stage));
  const stageSample = (stage: number, target: number): Seen => {
    const key = `stage ${String(stage)} at ${String(target)}`;
    return once(key, () => sample(id, checks, key, fc.constant(target), listedAt(target), () => undefined));
  };
  const allListed = new Set(checks.stages.map((s) => s.stage));
  const rangeSample = (): Seen => once('range', () => sample(id, checks, 'range', targets(PATTERNS[id]), allListed, checkChoice));
  const allSamples = (): Seen[] => [...checks.stages.map(({ stage, target }) => stageSample(stage, target)), rangeSample()];

  // G1: 1000 triples (seed a, seed b, target), the same on every machine; the first tasks are kept for the case «again».
  const triples = (): [number, number, number][] =>
    fc.sample(fc.tuple(SEED, SEED, targets(PATTERNS[id])), { seed: G1_SEED, numRuns: RUNS }).filter(([a, b]) => a !== b);
  let firstTasks: TaskItem[] | null = null;
  const [early, late] = INSTANTS;
  const firstOf = (all: readonly [number, number, number][]): TaskItem[] => {
    firstTasks ??= all.slice(0, AGAIN).map(([a, , t]) => generate(id, a, t));
    return firstTasks;
  };

  const cases: PatternCase[] = [
    {
      name: `G1: equal tasks for equal seeds, on the real clock and at two instants; different seeds, different tasks in ≥ ${String(minDistinct)} of 1000 pairs`,
      run: () => {
        const all = triples();
        const first = all.map(([a, , t]) => generate(id, a, t));
        firstTasks ??= first.slice(0, AGAIN);
        // The second pass runs backwards, so that state carried from call to call cannot line up with the first.
        const second = atInstant(early, () => [...all].reverse().map(([a, , t]) => generate(id, a, t))).reverse();
        const third = atInstant(late, () => all.map(([a, , t]) => generate(id, a, t)));
        first.forEach((task, i) => {
          same(task, second[i], 'G1', task, 'the same seed and target gave another task (the second time at another instant, in another order)');
          same(task, third[i], 'G1', task, 'the same seed and target gave another task (the third time at another instant)');
        });
        const others = all.map(([, b, t]) => generate(id, b, t));
        const distinct = others.filter((task, i) => !isDeepStrictEqual(task.prompt, first[i]?.prompt)).length;
        need(distinct / all.length >= minDistinct, 'G1', id, () => `different seeds gave different tasks in ${String(distinct)} of ${String(all.length)} pairs, below ${String(minDistinct)}`);
      },
    },
    ...checks.stages.map(({ stage, target }) => {
      const share = checks.stageMinDistinct?.[stage] ?? minDistinct;
      const key = smallKey(checks, stage, target);
      const small = checks.smallStage?.[key];
      return {
        name: `G2–G8, stage ${String(stage)} at targetD ${String(target)}: 1000 tasks, the stage comes up, different tasks ≥ ${String(share)}, ${small === undefined ? `at least ${String(SMALL_STAGE)} of them` : `exactly ${String(small)}`}`,
        run: () => {
          const seen = stageSample(stage, target);
          const where = `stage ${String(stage)} at targetD ${String(target)}`;
          need(seen.stages.has(stage), 'Р3', id, () => `stage ${String(stage)} never came up at targetD ${String(target)} (came up: ${[...seen.stages].join(', ')})`);
          const got = distinctShare(seen.prompts);
          need(got >= share, 'G1', id, () => `${where}: different tasks in a share of ${got.toFixed(3)}, below ${String(share)} (${String(seen.prompts.size)} tasks in 1000)`);
          // The floor counts this sample alone: the tasks of its stage at its target, not other targets or the range.
          const count = seen.stagePrompts.get(stage)?.size ?? 0;
          if (small === undefined) {
            need(count >= SMALL_STAGE, 'G1', id, () => `${where}: only ${String(count)} different tasks of stage ${String(stage)} in its sample, fewer than ${String(SMALL_STAGE)}; a short table declares smallStage: { ${/^\d+$/.test(key) ? key : `'${key}'`}: ${String(count)} } with a comment`);
          } else {
            need(count === small, 'G1', id, () => `${where}: ${String(count)} different tasks of stage ${String(stage)} in its sample, smallStage says ${String(small)}`);
          }
        },
      };
    }),
    {
      name: 'G2–G8 and the G4 choice: 1000 targets in [dMin; dMax]',
      run: () => {
        rangeSample();
      },
    },
    {
      name: 'samples: every reference kind, every wrap and mustSee case comes up, dMin and dMax are reached, no param repeats the answer',
      run: () => {
        checkSamples(id, checks, merge(allSamples()));
      },
    },
    {
      name: 'G9: a candidate in the first 200 attempts, targetD 600…1800 by 50, seeds 1…40',
      run: () => {
        runG9(id);
      },
    },
    {
      name: 'G1: the first tasks again after the samples (no state carried across calls)',
      run: () => {
        const all = triples();
        const before = firstOf(all);
        allSamples();
        const again = before.map((task) => generate(id, task.seed, task.targetD));
        before.forEach((task, i) => {
          same(task, again[i], 'G1', task, 'made again after the samples, the task changed (state carried across calls)');
        });
      },
    },
    {
      name: 'G10: names for the advice',
      run: () => {
        runG10(id);
      },
    },
  ];
  const request = listingRequest(id, process.env.LIST);
  if (request !== null) {
    cases.push({
      name: request.only === null ? 'listing: 10 tasks per stage' : `listing: 10 tasks of stage ${String(request.only)}`,
      run: () => {
        // Straight to stdout: a reporter may hide the console output of passing tests (vitest's agent reporter does).
        process.stdout.write(`${listing(id, checks, request.only)}\n`);
      },
    });
  }
  return cases;
}

/**
 * Registers the checks of one pattern (spec §12.2), each test with 60 s: G1 on 1000 fixed pairs of seeds (the two
 * passes at two fixed instants, the second backwards, Math.random throwing in every generation); for each stage 1000
 * fixed seeds at its target (checkItem on every task, the stage comes up, variety and at least 30 different tasks inside
 * the stage); 1000 targets in [dMin; dMax] with checkItem and the G4 choice; the samples together (kinds, wrappers, dMin
 * and dMax, mustSee, params repeating the answer); G9; the first G1 tasks again after all that; G10. With LIST set
 * (see listingRequest), also a listing of 10 tasks per stage.
 */
export function describePattern(id: TaskPatternId, checks: PatternChecks): void {
  describe(`${id}: G1–G10`, () => {
    for (const c of patternCases(id, checks)) it(c.name, { timeout: TIMEOUT_MS }, c.run);
  });
}
