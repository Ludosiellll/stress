/**
 * The test kit of task generators (spec §12.2, «Протокол генератора»): describePattern registers the checks G1–G10 of
 * one pattern, checkItem checks one task (G2–G8). Every failure starts with the check it breaks and the task or the
 * pattern it concerns — «G2 [m_addsub:42 · targetD 900]: …» — or with the plan decision behind it (Р3, Р4, Р5, Р10).
 * Test-only: not part of the build or the coverage.
 */
import { isDeepStrictEqual } from 'node:util';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRng, deriveSeed } from '../../src/engine/rng';
import { NBSP, plural } from '../../src/engine/text';
import { LESSON_IDS } from '../../src/engine/types';
import { checkAnswer, encodeAnswer, encodeChoice, parseNumber, showAnswer, type Check } from '../../src/modules/tasks/answer';
import { UNIT_LABELS, answerLine } from '../../src/modules/tasks/draft';
import { PATTERNS, type TaskPatternId } from '../../src/modules/tasks/registry';
import { TASK_WINDOW, generateTask } from '../../src/modules/tasks/select';
import type { AnswerSpec, PatternDef, Prompt, TaskDraft, TaskItem } from '../../src/modules/tasks/types';
import { UNITS } from '../../src/modules/tasks/words';
import type { Frac } from './bigFrac';

export type Params = TaskItem['params'];
export type Expected = Frac | { key: number } | { pair: readonly [number, number] } | { letter: number };

/** What a generator test writes for its pattern, anew from the spec's table (not from the generator). */
export interface PatternChecks {
  /** Every stage (variants a–e are stages 0–4) with a targetD that selects it (Р3). */
  stages: ReadonlyArray<{ stage: number; target: number }>;
  /** The answer from params, one function per params.kind, on tests/kit/bigFrac only (G2). */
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
  /** The least share of different tasks for different seeds (G1): 0.95 by default; a finite table sets 0.80 or more (Р10). */
  minDistinct?: number;
  /** The fewest and the most solution lines (G6): [2, 4] by default. */
  solutionLines?: readonly [number, number];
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
const MAX_TEXT = 240;
const MAX_SOLUTION_LINE = 90;
/** §2.6 rule 3: an answer is not above 1 000 000. */
const MAX_ANSWER = 1_000_000;
/** The attempts in which a candidate must be found (G4, G9). */
const FIRST_ATTEMPTS = 200;
const G9_FROM = 600;
const G9_TO = 1800;
const G9_STEP = 50;
const G9_SEEDS = 40;
/** G1 measures a share: a fixed sample keeps it from flickering around the threshold. */
const G1_SEED = 20_261_127;
const LISTED_PER_STAGE = 10;
const ALPHABET_SIZE = 32;

const SEED = fc.noShrink(fc.integer({ min: 0, max: 0xffffffff }));
const targets = (def: PatternDef): fc.Arbitrary<number> => fc.noShrink(fc.integer({ min: def.dMin, max: def.dMax }));

// ---------------------------------------------------------------------------------------------------------------
// Failures

type Where = TaskItem | TaskPatternId;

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

/** Р4: params.kind names the formula, params.stage the row of the table; every number is finite. */
function checkParams(item: TaskItem): void {
  const { kind, stage } = item.params;
  need(typeof kind === 'string' && kind !== '', 'Р4', item, () => 'params.kind is not a name');
  need(typeof stage === 'number' && Number.isInteger(stage) && stage >= 0, 'Р4', item, () => `params.stage ${String(stage)} is not a row number`);
  for (const [key, value] of Object.entries(item.params)) {
    need(typeof value === 'string' || Number.isFinite(value), 'Р4', item, () => `params.${key} is ${String(value)}`);
  }
}

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));

/** The answer fits its prompt and is well formed: a reduced value within §2.6 rule 3, a unit of UNIT_LABELS (Р5). */
function checkAnswerShape(item: TaskItem): void {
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
      need(Math.abs(n) <= MAX_ANSWER * d, '§2.6', item, () => `the answer ${ratio(n, d)} is beyond 1 000 000`);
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

/** G5 where it follows from the prompt: options are pairwise different and shown in a permutation of their order. */
function checkPromptShape(item: TaskItem): void {
  const { prompt, answer } = item;
  if (prompt.kind === 'choice' || prompt.kind === 'pick2') {
    const n = prompt.options.length;
    need(n >= 2, 'G5', item, () => `${String(n)} options`);
    need(prompt.options.every((o, i) => prompt.options.indexOf(o) === i), 'G5', item, () => `an option is there twice: ${prompt.options.join(' | ')}`);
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

function checkReference(item: TaskItem, checks: PatternChecks): void {
  const kind = String(item.params['kind']);
  const reference = Object.hasOwn(checks.reference, kind) ? checks.reference[kind] : undefined;
  if (reference === undefined) fail('G2', item, `no reference for kind «${kind}»`);
  const want = reference(item.params);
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
const SENTENCE_BREAK = /(?<=[.!?…])\s+/u;
const NUMBER_FIRST = /^[−-]?\d/;
/** Р8: the premises and the conclusion of a syllogism are numbered «1. », «2. », «3. ». */
const LINE_NUMBER = /^\d+\.\s/;

type Form = 'one' | 'few' | 'many';
/** The forms of the nouns of UNITS: «часов» → many. */
const NOUN_FORMS: ReadonlyMap<string, ReadonlySet<Form>> = (() => {
  const forms = new Map<string, Set<Form>>();
  for (const noun of Object.values(UNITS)) {
    for (const form of ['one', 'few', 'many'] as const) {
      const set = forms.get(noun[form]) ?? new Set<Form>();
      set.add(form);
      forms.set(noun[form], set);
    }
  }
  return forms;
})();
/**
 * A number and the word after it: an integer (groups of three by NBSP), then an optional decimal part, a fraction or
 * the fraction of a mixed number («33 1/3»).
 */
const NUMBER_WORD = /(?<![\d,./:\u00A0])(\d{1,3}(?:\u00A0\d{3})+|\d+)(,\d+| \d+\/\d+|\/\d+)?[ \u00A0]([а-яё]+)/gu;
/**
 * The noun forms that can follow a number in some case. Whatever the case, 21 never takes «часов», 3 never «час», 5
 * never «час» or «часа», 1,5 only «часа». «от 3 часов», «из 3 частей», «до 1 часа» are correct Russian (genitive), so
 * the kit lets them pass: agreement that depends on the case is for the pattern's own conditions.
 */
const CAN_FOLLOW: Readonly<Record<Form | 'fraction', ReadonlySet<Form>>> = {
  one: new Set(['one', 'few']),
  few: new Set(['few', 'many']),
  many: new Set(['many']),
  fraction: new Set(['few']),
};

function agreementProblems(s: string): string[] {
  const problems: string[] = [];
  for (const m of s.matchAll(NUMBER_WORD)) {
    const [whole, digits, fraction, word] = [m[0], m[1] as string, m[2], m[3] as string];
    const forms = NOUN_FORMS.get(word);
    if (forms === undefined) continue;
    const n = Number(digits.replaceAll(NBSP, ''));
    const kind = fraction === undefined ? (plural(n, 'one', 'few', 'many') as Form) : 'fraction';
    if (![...forms].some((f) => CAN_FOLLOW[kind].has(f))) problems.push(`«${whole}»: the number and the noun cannot agree`);
  }
  return problems;
}

/** The shown strings of a prompt and those of them that are sentences (Р20: text, stem, context after its number). */
function shownStrings(prompt: Prompt): { strings: readonly string[]; sentences: readonly string[] } {
  switch (prompt.kind) {
    case 'text':
      return prompt.text === '' ? { strings: prompt.lines, sentences: [] } : { strings: [prompt.text, ...prompt.lines], sentences: [prompt.text] };
    case 'series':
      return { strings: prompt.terms, sentences: [] };
    case 'choice':
      return { strings: [prompt.stem, ...prompt.context, ...prompt.options], sentences: [prompt.stem, ...prompt.context.map((c) => c.replace(LINE_NUMBER, ''))] };
    case 'pick2':
      return { strings: [prompt.stem, ...prompt.options], sentences: [prompt.stem] };
    case 'pairs':
      return { strings: [prompt.stem, ...prompt.rows.flat()], sentences: [prompt.stem] };
  }
}

/** What is wrong with the look of a shown string: a leaked word, spacing, punctuation, agreement. */
function hygiene(s: string): string[] {
  const problems: string[] = [];
  const leak = LEAK.exec(s);
  if (s === '') problems.push('an empty string');
  if (leak !== null) problems.push(`«${leak[0]}» in «${s}»`);
  if (/\s\s/.test(s)) problems.push(`a double space in «${s}»`);
  if (/[\n\r\t\v\f]/.test(s)) problems.push(`a line break or a tab in «${s}»`);
  if (s !== s.trim()) problems.push(`a space at the edge of «${s}»`);
  if (/\s[.,;]/.test(s)) problems.push(`a space before a dot, a comma or a semicolon in «${s}»`);
  if (s.includes('..')) problems.push(`two dots in «${s}»`);
  return [...problems, ...agreementProblems(s)];
}

function checkText(item: TaskItem): void {
  const { strings, sentences } = shownStrings(item.prompt);
  need(strings.length > 0, 'G7', item, () => 'the prompt shows nothing');
  const problems: string[] = [];
  for (const s of strings) {
    if (s.length > MAX_TEXT) problems.push(`longer than 240 (${String(s.length)}): «${s}»`);
    problems.push(...hygiene(s));
  }
  for (const text of sentences) {
    for (const sentence of text.split(SENTENCE_BREAK)) {
      if (NUMBER_FIRST.test(sentence)) problems.push(`a sentence starts with a number: «${sentence}»`);
    }
  }
  for (const line of item.solution) problems.push(...hygiene(line));
  need(problems.length === 0, 'G7', item, () => problems.join('; '));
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

/** G2–G8 for one task of `def`, in the order: task, params, answer, prompt, G2, G3/G5, G4, G6, G7, G8. */
export function checkItem(def: PatternDef, item: TaskItem, checks: PatternChecks): void {
  checkTask(def, item);
  checkParams(item);
  checkAnswerShape(item);
  checkPromptShape(item);
  checkReference(item, checks);
  checkConditions(item, checks);
  checkDifficulty(def, item, checks);
  checkSolution(item, checks);
  checkText(item);
  checkAccepted(item);
}

// ---------------------------------------------------------------------------------------------------------------
// The cases of a pattern

interface Seen {
  stages: Set<number>;
  kinds: Set<string>;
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
    const draft = build(attemptRng(item.seed, i), item.targetD);
    if (draft === null) continue;
    const offset = draft.difficulty - item.targetD;
    if (offset >= -TASK_WINDOW.below && offset <= TASK_WINDOW.above) named = draft;
    else if (Math.abs(offset) < gap) [closest, gap] = [draft, Math.abs(offset)];
  }
  const want = named ?? closest;
  if (want === null) fail('G9', item, 'no candidate in the first 200 attempts');
  same(draftOf(want), draftOf(item), 'G4', item, 'not the attempt the rule names');
}

/** G9: build accepts a candidate among the first 200 attempts. */
function acceptsEarly(build: NonNullable<PatternDef['build']>, seed: number, targetD: number): boolean {
  for (let i = 0; i < FIRST_ATTEMPTS; i++) if (build(attemptRng(seed, i), targetD) !== null) return true;
  return false;
}

function runG1(id: TaskPatternId, minDistinct: number): void {
  const def = PATTERNS[id];
  let pairs = 0;
  let distinct = 0;
  fc.assert(
    fc.property(SEED, SEED, targets(def), (a, b, targetD) => {
      fc.pre(a !== b);
      const first = generateTask(id, a, targetD);
      same(first, generateTask(id, a, targetD), 'G1', first, 'the same seed and target gave another task');
      pairs += 1;
      if (!isDeepStrictEqual(generateTask(id, b, targetD).prompt, first.prompt)) distinct += 1;
    }),
    { numRuns: RUNS, seed: G1_SEED, includeErrorInReport: true },
  );
  need(distinct / pairs >= minDistinct, 'G1', id, () => `different seeds gave different tasks in ${String(distinct)} of ${String(pairs)} pairs, below ${String(minDistinct)}`);
}

/** RUNS tasks of `id` at the targets drawn by `target`: checkItem on each, its stage listed, `also` on each. */
function sample(id: TaskPatternId, checks: PatternChecks, target: fc.Arbitrary<number>, also: (def: PatternDef, item: TaskItem) => void): Seen {
  const def = PATTERNS[id];
  const listed = new Set(checks.stages.map((s) => s.stage));
  const seen: Seen = { stages: new Set(), kinds: new Set() };
  fc.assert(
    fc.property(SEED, target, (seed, targetD) => {
      const item = generateTask(id, seed, targetD);
      checkItem(def, item, checks);
      const stage = Number(item.params['stage']);
      need(listed.has(stage), 'Р3', item, () => `stage ${String(stage)} is not in checks.stages`);
      also(def, item);
      seen.stages.add(stage);
      seen.kinds.add(String(item.params['kind']));
    }),
    { numRuns: RUNS, includeErrorInReport: true },
  );
  return seen;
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
      if (!acceptsEarly(build, seed, targetD)) misses.push(`targetD ${String(targetD)}, seed ${String(seed)}`);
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

/** «[вид · ступень · D · время] условие → ответ ｜ разбор» */
function listingLine(item: TaskItem): string {
  const seconds = String(item.baseLimitMs / 1000).replace('.', ',');
  const head = `[${item.pattern} · ${String(item.params['stage'])} · ${String(item.difficulty)} · ${seconds} с]`;
  return `${head} ${condition(item.prompt)} → ${showAnswer(item.answer, optionsOf(item.prompt))} ｜ ${item.solution.join(' / ')}`;
}

/** 10 tasks of each stage at its target, seeds 1…10: the same listing on every machine. */
function listing(id: TaskPatternId, checks: PatternChecks): string {
  const lines = [`${id} — ${PATTERNS[id].title}`];
  for (const { stage, target } of checks.stages) {
    lines.push(`ступень ${String(stage)}, targetD ${String(target)}:`);
    for (let seed = 1; seed <= LISTED_PER_STAGE; seed++) lines.push(listingLine(generateTask(id, seed, target)));
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------

/** The settings of the checks themselves; a mistake there is an error at registration. */
function validate(id: TaskPatternId, checks: PatternChecks): number {
  const minDistinct = checks.minDistinct ?? MIN_DISTINCT;
  need(minDistinct >= LOWEST_MIN_DISTINCT && minDistinct <= 1, 'Р10', id, () => `minDistinct ${String(minDistinct)} is outside [0.80; 1]`);
  const [fewest, most] = checks.solutionLines ?? SOLUTION_LINES;
  need(Number.isInteger(fewest) && Number.isInteger(most) && fewest >= 1 && fewest <= most, 'G6', id, () => `solutionLines [${String(fewest)}, ${String(most)}] is not a range`);
  need(checks.stages.length > 0, 'checks', id, () => 'checks.stages is empty');
  return minDistinct;
}

/**
 * The tests describePattern registers, in its order. Exported for the kit's own tests, which run them on broken toys;
 * a generator test calls describePattern. The samples of the stage and range cases are kept for the case of the kinds,
 * which runs one itself only when its own case did not (a filtered run).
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
  const stageSample = (stage: number, target: number): Seen =>
    once(`stage ${String(stage)} at ${String(target)}`, () => sample(id, checks, fc.constant(target), () => undefined));
  const rangeSample = (): Seen => once('range', () => sample(id, checks, targets(PATTERNS[id]), checkChoice));

  const cases: PatternCase[] = [
    {
      name: `G1: equal tasks for equal seeds; different seeds, different tasks in ≥ ${String(minDistinct)} of 1000 pairs`,
      run: () => {
        runG1(id, minDistinct);
      },
    },
    ...checks.stages.map(({ stage, target }) => ({
      name: `G2–G8, stage ${String(stage)} at targetD ${String(target)}: 1000 tasks, the stage comes up`,
      run: () => {
        const seen = stageSample(stage, target);
        need(seen.stages.has(stage), 'Р3', id, () => `stage ${String(stage)} never came up at targetD ${String(target)} (came up: ${[...seen.stages].join(', ')})`);
      },
    })),
    {
      name: 'G2–G8 and the G4 choice: 1000 targets in [dMin; dMax]',
      run: () => {
        rangeSample();
      },
    },
    {
      name: 'G2: every reference kind comes up',
      run: () => {
        const kinds = new Set([...checks.stages.flatMap(({ stage, target }) => [...stageSample(stage, target).kinds]), ...rangeSample().kinds]);
        const never = Object.keys(checks.reference).filter((k) => !kinds.has(k));
        need(never.length === 0, 'G2', id, () => `reference kinds that never came up: ${never.join(', ')}`);
      },
    },
    {
      name: 'G9: a candidate in the first 200 attempts, targetD 600…1800 by 50, seeds 1…40',
      run: () => {
        runG9(id);
      },
    },
    {
      name: 'G10: names for the advice',
      run: () => {
        runG10(id);
      },
    },
  ];
  if (process.env.LIST) {
    cases.push({
      name: 'listing: 10 tasks per stage',
      run: () => {
        // Straight to stdout: a reporter may hide the console output of passing tests (vitest's agent reporter does).
        process.stdout.write(`${listing(id, checks)}\n`);
      },
    });
  }
  return cases;
}

/**
 * Registers the checks of one pattern (spec §12.2): G1 on 1000 pairs of seeds; for each stage 1000 seeds at its target
 * (checkItem on every task, the stage comes up); every reference kind comes up; 1000 targets in [dMin; dMax] with
 * checkItem and the G4 choice; G9; G10. With LIST set, also a listing of 10 tasks per stage. Each test may run 60 s.
 */
export function describePattern(id: TaskPatternId, checks: PatternChecks): void {
  describe(`${id}: G1–G10`, () => {
    for (const c of patternCases(id, checks)) it(c.name, { timeout: TIMEOUT_MS }, c.run);
  });
}
