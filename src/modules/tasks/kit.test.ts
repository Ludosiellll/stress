/**
 * The kit's own tests (tests/kit, task L2b): toy patterns stand in for registry entries. The good toys pass every check
 * of describePattern; for each check a deliberately broken toy shows that the check rejects it, so a generator task
 * cannot pass with a kit that asserts nothing.
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { fAdd, fCmp, fDec, fDiv, fEq, fMul, fSub, frac } from '../../../tests/kit/bigFrac';
import type { Params, PatternChecks } from '../../../tests/kit/patternKit';
import type { Rng } from '../../engine/rng';
import { NBSP } from '../../engine/text';
import { patternOwner, type PatternId } from '../../engine/types';
import type { ColumnLayout } from '../arith/column';
import { UNIT_LABELS, answerLine, numberAnswer, textPrompt } from './draft';
import { fmt, rat } from './rational';
import type { TaskPatternId } from './registry';
import { pickStage } from './stage';
import type { AnswerSpec, PatternDef, Prompt, TaskDraft, TaskItem } from './types';
import { UNITS, count, type Noun } from './words';

const RUNS = { numRuns: 1000 };

type Build = NonNullable<PatternDef['build']>;

/** A number param of a task (the toys keep every number in params). */
function num(p: Params, key: string): number {
  const v = p[key];
  if (typeof v !== 'number') throw new Error(`params.${key} is not a number`);
  return v;
}

const PAIR: Noun = { one: 'пара', few: 'пары', many: 'пар' };
const BOX: Noun = { one: 'коробка', few: 'коробки', many: 'коробок' };
const DETAIL: Noun = { one: 'деталь', few: 'детали', many: 'деталей' };

// ---------------------------------------------------------------------------------------------------------------
// Toy «сумма двух чисел»: three stages, an expression, a sentence, and a money wrap with «руб.» and groups of digits.

interface Row {
  d: number;
  lo: number;
  hi: number;
  t: number;
}
const ROWS: readonly Row[] = [
  { d: 700, lo: 2, hi: 9, t: 8_000 },
  { d: 800, lo: 11, hi: 99, t: 10_000 },
  { d: 900, lo: 1001, hi: 9999, t: 12_000 },
];
/** +20 when the units carry. */
const carries = (a: number, b: number): boolean => (a % 10) + (b % 10) >= 10;

function sumDraft(stage: number, a: number, b: number): TaskDraft {
  const row = ROWS[stage] as Row;
  const value = a + b;
  const answer = numberAnswer(rat(value), stage === 2 ? { unitLabel: 'руб.' } : {});
  const expression = `${String(a)} + ${String(b)}`;
  const prompts: readonly Prompt[] = [
    textPrompt('', [expression]),
    textPrompt('Сложи два числа.', [expression]),
    textPrompt(`Первая покупка стоила ${count(a, UNITS.ruble)}, вторая — ${count(b, UNITS.ruble)}. Сколько стоили обе покупки вместе?`),
  ];
  return {
    difficulty: row.d + (carries(a, b) ? 20 : 0),
    prompt: prompts[stage] as Prompt,
    answer,
    solution: [`Сложи по разрядам: ${fmt(rat(a))} + ${fmt(rat(b))} = ${fmt(rat(value))}.`, answerLine(answer)],
    column: null,
    baseLimitMs: row.t,
    params: { kind: 'sum', stage, a, b },
  };
}

/** The stage by pickStage, two different numbers from its range (equal ones are a rejected candidate). */
function sumBuild(rows: readonly Row[] = ROWS): Build {
  return (rng, targetD) => {
    const row = pickStage(rows, targetD, rng);
    const a = rng.int(row.lo, row.hi);
    const b = rng.int(row.lo, row.hi);
    return a === b ? null : sumDraft(rows.indexOf(row), a, b);
  };
}

/** The same build with its draft changed afterwards. */
function twist(build: Build, change: (draft: TaskDraft, rng: Rng, targetD: number) => TaskDraft | null): Build {
  return (rng, targetD) => {
    const draft = build(rng, targetD);
    return draft === null ? null : change(draft, rng, targetD);
  };
}

const withText = (draft: TaskDraft, text: string, lines: readonly string[] = []): TaskDraft => ({ ...draft, prompt: textPrompt(text, lines) });
const ab = (draft: TaskDraft): [number, number, number] => [num(draft.params, 'a'), num(draft.params, 'b'), num(draft.params, 'stage')];

/** Broken toys take m_mul by default: a mental kind outside Р21; each is installed for its own test only. */
function toy(build: Build, o: Partial<PatternDef> = {}): PatternDef {
  const id = o.id ?? 'm_mul';
  return {
    id,
    exercise: patternOwner(id),
    title: 'сумма двух чисел',
    tipName: 'на сумму двух чисел',
    advice: 'Складывай по разрядам: сначала единицы, потом десятки.',
    lesson: null,
    dMin: 700,
    dMax: 920,
    source: 'generator',
    build,
    ...o,
  };
}

const SUM_CHECKS: PatternChecks = {
  stages: [
    { stage: 0, target: 700 },
    { stage: 1, target: 800 },
    { stage: 2, target: 900 },
  ],
  reference: { sum: (p) => fAdd(frac(num(p, 'a')), frac(num(p, 'b'))) },
  conditions: (item) => {
    const stage = num(item.params, 'stage');
    const [a, b] = [num(item.params, 'a'), num(item.params, 'b')];
    const row = ROWS[stage] as Row;
    if (a < row.lo || a > row.hi || b < row.lo || b > row.hi) throw new Error(`${String(a)}, ${String(b)} outside ${String(row.lo)}…${String(row.hi)}`);
    if (a === b) throw new Error('equal numbers');
    expect(item.answer).toMatchObject({ kind: 'number', unitLabel: stage === 2 ? 'руб.' : null });
  },
  difficulty: (p) => (([700, 800, 900][num(p, 'stage')] as number) + (carries(num(p, 'a'), num(p, 'b')) ? 20 : 0)),
  limitMs: (p) => [8_000, 10_000, 12_000][num(p, 'stage')] as number,
  mustSee: { 'a carry in the units': (item) => carries(num(item.params, 'a'), num(item.params, 'b')) },
};

const SUM = toy(sumBuild(), { id: 'm_addsub' });

// ---------------------------------------------------------------------------------------------------------------
// Toy «какое число больше» (choice), toy «сколько пар совпадает» (pairs), toy «ошибка в ряду» (series),
// toy with three wrappers (a text kind of Р21), toy with D only 700 or 1000, toy with a written column.

function biggerBuild(near: boolean): Build {
  return (rng) => {
    const a = rng.int(10, near ? 12 : 99);
    const b = rng.int(10, near ? 12 : 99);
    if (!near && a === b) return null;
    const options = [String(a), String(b)];
    const order = rng.shuffle([0, 1]);
    const answer: AnswerSpec = { kind: 'choice', key: a >= b ? 0 : 1, options: 2 };
    const prompt = { kind: 'choice', stem: 'Какое число больше?', context: [], options: order.map((i) => options[i] as string), order } as const;
    return {
      difficulty: 1000,
      prompt,
      answer,
      solution: [`Сравни десятки, потом единицы: больше ${String(Math.max(a, b))}.`, answerLine(answer, prompt)],
      column: null,
      baseLimitMs: 10_000,
      params: { kind: 'bigger', stage: 0, a, b },
    };
  };
}
const BIGGER_CHECKS: PatternChecks = {
  stages: [{ stage: 0, target: 1000 }],
  reference: { bigger: (p) => ({ key: num(p, 'a') > num(p, 'b') ? 0 : 1 }) },
  conditions: (item) => {
    if (num(item.params, 'a') === num(item.params, 'b')) throw new Error('equal numbers');
  },
  difficulty: () => 1000,
  limitMs: () => 10_000,
};
const BIGGER = toy(biggerBuild(false), { id: 'l_cat', title: 'большее число', tipName: 'на сравнение чисел', advice: 'Сравни сначала десятки.', dMin: 1000, dMax: 1000 });

const pairsBuild: Build = (rng) => {
  const rows: Array<readonly [string, string]> = [];
  const params: Record<string, number | string> = { kind: 'same', stage: 0 };
  for (let i = 0; i < 4; i++) {
    // 5 to 7 digits, as d_numbers: the solution quotes them, and the group rules must not call them ungrouped numbers.
    const left = String(rng.int(10_000, 9_999_998));
    const right = rng.int(0, 1) === 0 ? left : left.slice(0, -1) + String((Number(left.slice(-1)) + 1) % 10);
    rows.push([left, right]);
    params[`left${String(i)}`] = left;
    params[`right${String(i)}`] = right;
  }
  // One number in two pairs would be a second chance to spot the same difference.
  if (new Set(rows.map(([left]) => left)).size < rows.length) return null;
  const same = rows.filter(([l, r]) => l === r).length;
  const answer = numberAnswer(rat(same));
  const differ = rows.flatMap(([l, r], i) => (l === r ? [] : [`Пара ${String(i + 1)}: ${l} и ${r} — другая последняя цифра.`]));
  const more = differ.length > 1 ? ` Ещё ${count(differ.length - 1, PAIR)} с отличием.` : '';
  return {
    difficulty: 850,
    prompt: { kind: 'pairs', stem: 'В скольких парах числа совпадают полностью?', rows },
    answer,
    solution: [differ[0] === undefined ? 'Все пары одинаковы.' : `${differ[0]}${more}`, answerLine(answer)],
    column: null,
    baseLimitMs: 20_000,
    params,
  };
};
const PAIRS_CHECKS: PatternChecks = {
  stages: [{ stage: 0, target: 850 }],
  reference: {
    same: (p) => frac([0, 1, 2, 3].filter((i) => p[`left${String(i)}`] === p[`right${String(i)}`]).length),
  },
  conditions: (item) => {
    if (item.prompt.kind !== 'pairs') throw new Error('not pairs');
  },
  difficulty: () => 850,
  limitMs: () => 20_000,
  solutionLines: [2, 3],
  nouns: [PAIR],
  // No equal pairs: the answer 0 (§2.12).
  answerRule: { min: 'zero' },
};
const PAIRS = toy(pairsBuild, { id: 'd_numbers', title: 'сверка чисел', tipName: 'на сверку чисел', advice: 'Сверяй числа по три цифры.', dMin: 850, dMax: 850 });

const seriesBuild: Build = (rng) => {
  const a = rng.int(2, 30);
  const step = rng.pick([-9, -7, -5, -3, 3, 5, 7, 9]);
  const place = rng.int(1, 4);
  const delta = rng.pick([-2, -1, 1, 2]);
  const terms = Array.from({ length: 6 }, (_, i) => a + i * step + (i === place ? delta : 0));
  const right = a + place * step;
  const answer = numberAnswer(rat(right));
  const shown = terms[place] as number;
  const direction = step > 0 ? 'больше' : 'меньше';
  const params: Record<string, number | string> = { kind: 'arith', stage: 0, a, step, place, delta };
  terms.forEach((t, i) => (params[`t${String(i)}`] = t));
  return {
    difficulty: 1100,
    prompt: { kind: 'series', terms: terms.map((t) => fmt(rat(t))), mode: 'replace' },
    answer,
    solution: [
      `Ряд: каждое число на ${String(Math.abs(step))} ${direction} предыдущего.`,
      `Не подходит ${fmt(rat(shown))}: на его месте должно быть ${fmt(rat(right))}.`,
      answerLine(answer),
    ],
    column: null,
    baseLimitMs: 40_000,
    params,
  };
};
const SERIES_CHECKS: PatternChecks = {
  stages: [{ stage: 0, target: 1100 }],
  reference: { arith: (p) => fAdd(frac(num(p, 'a')), fMul(frac(num(p, 'place')), frac(num(p, 'step')))) },
  conditions: (item) => {
    expect(item.prompt).toMatchObject({ kind: 'series', mode: 'replace' });
  },
  difficulty: () => 1100,
  limitMs: () => 40_000,
  // A falling series goes below zero.
  answerRule: { min: null },
};
const SERIES = toy(seriesBuild, { id: 's_replace', title: 'ошибка в ряду', tipName: 'на ошибку в ряду', advice: 'Найди правило по большинству чисел.', dMin: 1100, dMax: 1100 });

const WRAPS: ReadonlyArray<(a: number, b: number) => { text: string; unit: string | null }> = [
  (a, b) => ({ text: `Мастер сделал ${count(a, DETAIL)} утром и ${count(b, DETAIL)} вечером. Сколько деталей он сделал за день?`, unit: null }),
  (a, b) => ({ text: `В первом ящике ${count(a, UNITS.kg)} яблок, во втором — ${count(b, UNITS.kg)}. Сколько килограммов в двух ящиках?`, unit: 'кг' }),
  (a, b) => ({ text: `Поезд шёл ${count(a, UNITS.hour)} до остановки и ${count(b, UNITS.hour)} после неё. Сколько часов он был в пути?`, unit: 'ч' }),
];
function wrappedBuild(pick: (rng: Rng) => number): Build {
  return (rng) => {
    const [a, b, wrap] = [rng.int(1, 30), rng.int(1, 30), pick(rng)];
    const { text, unit } = (WRAPS[wrap] as (a: number, b: number) => { text: string; unit: string | null })(a, b);
    const answer = numberAnswer(rat(a + b), { unitLabel: unit });
    return {
      difficulty: 1000,
      prompt: textPrompt(text),
      answer,
      solution: [`${String(a)} + ${String(b)} = ${String(a + b)}.`, answerLine(answer)],
      column: null,
      baseLimitMs: 30_000,
      params: { kind: 'sum', stage: 0, wrap, a, b },
    };
  };
}
/** Without a pinned number of wrappers. */
const WRAPPED_FREE: PatternChecks = {
  stages: [{ stage: 0, target: 1000 }],
  reference: SUM_CHECKS.reference,
  conditions: () => undefined,
  difficulty: () => 1000,
  limitMs: () => 30_000,
  nouns: [DETAIL],
};
const WRAPPED_CHECKS: PatternChecks = { ...WRAPPED_FREE, wraps: 3 };
const WRAPPED = toy(wrappedBuild((rng) => rng.int(0, 2)), { id: 't_age', title: 'сумма в задаче', dMin: 1000, dMax: 1000 });

/** D is 700 or 1000 whatever the target: for targets between 850 and 950 no candidate is in the window. */
const GAPPY = toy(
  (rng) => {
    const stage = rng.int(0, 1);
    const [a, b] = [rng.int(2, 9), rng.int(2, 9)];
    return a === b ? null : { ...sumDraft(0, a, b), difficulty: stage === 0 ? 700 : 1000, params: { kind: 'sum', stage, a, b } };
  },
  { id: 'p_smallest', dMin: 700, dMax: 1000 },
);
const GAPPY_CHECKS: PatternChecks = {
  ...SUM_CHECKS,
  stages: [
    { stage: 0, target: 700 },
    { stage: 1, target: 1000 },
  ],
  conditions: () => undefined,
  difficulty: (p) => (num(p, 'stage') === 0 ? 700 : 1000),
  limitMs: () => 8_000,
};

/** «23 × 4» in a column: the product under a rule, right-aligned. */
function columnOf(a: number, b: number): ColumnLayout {
  const cells = (row: number, digits: string, role: 'given' | 'result') =>
    Array.from({ length: digits.length }, (_, i) => ({ row, col: 4 - digits.length + i, ch: digits.charAt(i), role, comma: false }) as const);
  return {
    kind: 'multiplication',
    rows: 3,
    cols: 4,
    cells: [...cells(0, String(a), 'given'), { row: 1, col: 0, ch: '×', role: 'sign', comma: false }, ...cells(1, String(b), 'given'), ...cells(2, String(a * b), 'result')],
    rules: [{ row: 1, colFrom: 0, colTo: 3 }],
    corner: null,
    notes: ['Умножь единицы, потом десятки.'],
  };
}
const COLUMN = toy(
  (rng) => {
    const [a, b] = [rng.int(12, 49), rng.int(2, 9)];
    const answer = numberAnswer(rat(a * b));
    return {
      difficulty: 1000,
      prompt: textPrompt('Умножь в столбик.', [`${String(a)} × ${String(b)}`]),
      answer,
      solution: [`${String(a)} × ${String(b)} = ${String(a * b)}.`, answerLine(answer)],
      column: columnOf(a, b),
      baseLimitMs: 60_000,
      params: { kind: 'product', stage: 0, a, b },
    };
  },
  { id: 'w_mul', title: 'умножение в столбик', dMin: 1000, dMax: 1000 },
);
const COLUMN_CHECKS: PatternChecks = {
  stages: [{ stage: 0, target: 1000 }],
  reference: { product: (p) => fMul(frac(num(p, 'a')), frac(num(p, 'b'))) },
  conditions: () => undefined,
  difficulty: () => 1000,
  limitMs: () => 60_000,
};

const GOOD: readonly PatternDef[] = [SUM, BIGGER, PAIRS, SERIES, WRAPPED, GAPPY, toy(sumBuild(), { id: 'k_fact', title: 'вопрос на знания', tipName: '', advice: '' })];

// ---------------------------------------------------------------------------------------------------------------
// The registry: the kit reads PATTERNS, generateTask reads definitionOf. Both see the good toys, and a broken toy only
// while its own test runs (withToy). Only this file sees any of it.

const patterns: Record<string, PatternDef> = {};
const runInstead: Partial<Record<string, PatternDef>> = {};
vi.doMock('./registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('./registry')>();
  Object.assign(patterns, real.PATTERNS, Object.fromEntries(GOOD.map((d) => [d.id, d])));
  return { ...real, PATTERNS: patterns, definitionOf: (p: PatternId) => runInstead[p] ?? patterns[p] };
});
const { checkItem, describePattern, patternCases } = await import('../../../tests/kit/patternKit');
const { generateTask } = await import('./select');

/** Runs `run` with `def` in the registry (and `instead` as what generateTask runs), then puts the registry back. */
function withToy<T>(def: PatternDef, run: () => T, instead?: PatternDef): T {
  const saved = patterns[def.id];
  patterns[def.id] = def;
  if (instead !== undefined) runInstead[def.id] = instead;
  try {
    return run();
  } finally {
    if (saved === undefined) Reflect.deleteProperty(patterns, def.id);
    else patterns[def.id] = saved;
    Reflect.deleteProperty(runInstead, def.id);
  }
}

/** The case of describePattern whose name starts with `prefix`, run on `def`. */
function runCase(def: PatternDef, checks: PatternChecks, prefix: string, instead?: PatternDef): void {
  withToy(
    def,
    () => {
      const found = patternCases(def.id as TaskPatternId, checks).find((c) => c.name.startsWith(prefix));
      if (found === undefined) throw new Error(`no case «${prefix}»`);
      found.run();
    },
    instead,
  );
}
const rejects = (def: PatternDef, checks: PatternChecks, prefix: string, message: RegExp, instead?: PatternDef): void => {
  expect(() => {
    runCase(def, checks, prefix, instead);
  }).toThrow(message);
};
const passes = (def: PatternDef, checks: PatternChecks, prefix: string): void => {
  expect(() => {
    runCase(def, checks, prefix);
  }).not.toThrow();
};

// ---------------------------------------------------------------------------------------------------------------
// Broken toys

/** G1: hidden state — every other call shifts a number. */
let calls = 0;
const IMPURE = toy(
  twist(sumBuild(), (draft) => {
    calls += 1;
    const [a, b, stage] = ab(draft);
    return a + (calls % 2) === b ? null : sumDraft(stage, a + (calls % 2), b);
  }),
);
/** G1: the text depends on the clock — the weekday's parity, the morning, the year's parity (each true at some start times). */
const byClock = (when: (now: Date) => boolean): PatternDef =>
  toy(
    twist(sumBuild(), (draft) => {
      const [a, b, stage] = ab(draft);
      return stage === 1 && when(new Date()) ? withText(draft, 'Найди сумму двух чисел.', [`${String(a)} + ${String(b)}`]) : draft;
    }),
  );
const LOADED = Date.now();
const BY_CLOCK: readonly (readonly [string, PatternDef])[] = [
  ['weekday parity', byClock((d) => d.getDay() % 2 === 0)],
  ['morning', byClock((d) => d.getHours() < 12)],
  ['year parity', byClock((d) => d.getFullYear() % 2 === 0)],
  ['month modulo 3', byClock((d) => d.getMonth() % 3 === 0)],
  ['working hours', byClock((d) => d.getHours() >= 9 && d.getHours() < 18)],
  ['time since the start', byClock((d) => d.getTime() - LOADED > 30 * 86_400_000)],
];
/** G1: performance.now (through an alias the lint rule does not see; the kit must). */
const clock: { now: () => number } = performance;
const BY_PERFORMANCE = toy(twist(sumBuild(), (draft) => (clock.now() < 0 ? null : draft)));
/** G1: Math.random (through an alias the lint rule does not see; the kit must). */
const math: { random: () => number } = Math;
const RANDOM = toy(twist(sumBuild(), (draft) => (math.random() < 2 ? draft : null)));
/** G1: state built up over many calls — after 2500 builds the text changes. */
let built = 0;
const STATEFUL = toy(
  twist(sumBuild(), (draft) => {
    built += 1;
    const [a, b, stage] = ab(draft);
    return stage === 1 && built > 2500 ? withText(draft, 'Найди сумму двух чисел.', [`${String(a)} + ${String(b)}`]) : draft;
  }),
);
/** G1: the same task for every seed. */
const FIXED = toy(() => sumDraft(1, 23, 45), { dMin: 800, dMax: 800 });
/** G1: ten tasks in all. */
const TEN_TASKS = toy((rng) => sumDraft(1, 20, rng.int(30, 39)), { dMin: 800, dMax: 800 });
/** G1 (variety inside a stage): stage 1 has ten tasks, the whole range still looks varied. */
const STAGE_TEN = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 1 ? sumDraft(1, 20, 30 + (ab(draft)[1] % 10)) : draft)));
/** G1 (the floor per entry): stage 1 has eight tasks at targets below 805 and thirty others above. */
const NEAR_EIGHT = toy(
  twist(sumBuild(), (draft, _rng, targetD) => {
    const [, b, stage] = ab(draft);
    if (stage !== 1) return draft;
    return targetD < 805 ? sumDraft(1, 20, 30 + (b % 8)) : sumDraft(1, 40, 50 + (b % 30));
  }),
);
/** G6: «Соли: 20 % от 5a = a г.», one more when a ends in 3 (the answer right). */
const PERCENT_STEP = (wrong: boolean): PatternDef =>
  toy(
    twist(sumBuild(), (draft) => {
      const [a] = ab(draft);
      const shown = a + (wrong && a % 10 === 3 ? 1 : 0);
      return { ...draft, solution: [`Соли: 20 % от ${fmt(rat(5 * a))} = ${fmt(rat(shown))} г.`, ...draft.solution.slice(1)] };
    }),
  );
/** G7: a bare expression line of 249 characters (an empty text: the shape of mental arithmetic). */
const LONG_EXPRESSION = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 0 ? withText(draft, '', [`${'1 + '.repeat(62)}1`]) : draft)));
const ONE_STAGE: PatternChecks = { ...SUM_CHECKS, stages: [{ stage: 0, target: 800 }] };

/** G2: the answer is one more than the sum. */
const OFF_BY_ONE = toy(
  twist(sumBuild(), (draft) => {
    const answer = numberAnswer(rat(ab(draft)[0] + ab(draft)[1] + 1));
    return { ...draft, answer, solution: [draft.solution[0] as string, answerLine(answer)] };
  }),
);
/** G2: shows a + 1 when the units of a are 9; params and the answer stay right. */
const SHOWN_WRONG = toy(
  twist(sumBuild(), (draft) => {
    const [a, b, stage] = ab(draft);
    return stage === 1 && a % 10 === 9 ? withText(draft, 'Сложи два числа.', [`${String(a + 1)} + ${String(b)}`]) : draft;
  }),
);
/** G2: params.total is the answer; a reference that reads it back passes every task. */
const ECHO = toy(twist(sumBuild(), (draft) => ({ ...draft, params: { ...draft.params, total: ab(draft)[0] + ab(draft)[1] } })));
const ECHO_CHECKS: PatternChecks = { ...SUM_CHECKS, reference: { sum: (p) => frac(num(p, 'total')) } };
/** G3: the numbers of stage 1 may leave its range. */
const SLIP = toy(sumBuild(ROWS.map((r, i) => (i === 1 ? { ...r, hi: r.hi + 20 } : r))));
/** G4: D in fives. */
const FIVES = toy(twist(sumBuild(), (draft) => ({ ...draft, difficulty: draft.difficulty + 5 })));
const FIVES_CHECKS: PatternChecks = { ...SUM_CHECKS, difficulty: (p) => SUM_CHECKS.difficulty(p) + 5 };
/** G4: D not by the formula of the checks. */
const OFF_FORMULA = toy(twist(sumBuild(), (draft) => ({ ...draft, difficulty: draft.difficulty + 10 })));
/** G4: generateTask runs another build than the registry entry (one extra draw first): another task is taken. */
const SHIFTED = toy((rng, targetD) => {
  rng.next();
  return sumBuild()(rng, targetD);
});
/** G4: D above dMax. */
const NARROW = toy(sumBuild(), { dMax: 900 });
/** §2.6 rule 5: dMax promises a surcharge of +40 that never happens. */
const UNREACHED = toy(sumBuild(), { dMax: 940 });
/** G4: the time is not the stage's. */
const SLOW = toy(twist(sumBuild(), (draft) => ({ ...draft, baseLimitMs: draft.baseLimitMs + 1000 })));
/** G5: two equal options. */
const TWINS = toy(biggerBuild(true), { dMin: 1000, dMax: 1000 });
/** G5: «7/2» and «3 1/2» — two notations of one value. */
const VALUE_TWINS = toy(
  (rng) => {
    const a = 2 * rng.int(1, 9) + 1;
    const options = [`${String(a)}/2`, fmt(rat(a, 2), 'mixed')];
    const order = rng.shuffle([0, 1]);
    const answer: AnswerSpec = { kind: 'choice', key: 0, options: 2 };
    const prompt = { kind: 'choice', stem: 'Какое число больше?', context: [], options: order.map((i) => options[i] as string), order } as const;
    return { difficulty: 1000, prompt, answer, solution: ['Сравни.', answerLine(answer, prompt)], column: null, baseLimitMs: 10_000, params: { kind: 'bigger', stage: 0, a } };
  },
  { dMin: 1000, dMax: 1000 },
);
/** G6: «Ответ — …» instead of the answer line. */
const BAD_LAST = toy(twist(sumBuild(), (draft) => ({ ...draft, solution: [draft.solution[0] as string, `Ответ — ${String(ab(draft)[0] + ab(draft)[1])}.`] })));
/** G6: a line of 95 characters. */
const LONG_LINE = toy(twist(sumBuild(), (draft) => ({ ...draft, solution: [`Сложи по разрядам: ${'и '.repeat(36)}всё.`, ...draft.solution.slice(1)] })));
/** G6: five lines. */
const FIVE_LINES = toy(twist(sumBuild(), (draft) => ({ ...draft, solution: ['Раз.', 'Два.', 'Три.', 'Четыре.', ...draft.solution.slice(1)] })));
/** G6: the shown answer (14 digits) does not read back. */
const HUGE: AnswerSpec = { kind: 'number', value: { n: 1234567, d: 1234568 }, forms: ['fraction'], reduced: false, display: 'fraction', places: null, unitLabel: null };
const UNREADABLE = toy(twist(sumBuild(), (draft) => ({ ...draft, answer: HUGE, solution: [draft.solution[0] as string, answerLine(HUGE)], params: { ...draft.params, kind: 'huge' } })));
const HUGE_CHECKS: PatternChecks = { ...SUM_CHECKS, reference: { ...SUM_CHECKS.reference, huge: () => frac(1234567, 1234568) }, answerRule: { maxPlaces: null } };
/** G7: a sentence that starts with a number. */
const DIGIT_FIRST = toy(twist(sumBuild(), (draft) => withText(draft, `${String(ab(draft)[0])} и ещё одно число сложи.`, ['…'])));
/** G7: «часов» after every number, «1 часов» and «21 часов» too. */
const HOURS = toy(
  twist(sumBuild(ROWS.map((r, i) => (i === 1 ? { ...r, lo: 1, hi: 30 } : r))), (draft) =>
    withText(draft, `Работа заняла ${String(ab(draft)[0])} часов, отдых — ${String(ab(draft)[1])} часов. Сколько всего?`),
  ),
);
const NO_CONDITIONS: PatternChecks = { ...SUM_CHECKS, conditions: () => undefined };
/** G7 (strict agreement): «дней» after every number — «3 дней» and «2 дней» are genitive forms in a nominative place. */
const DAYS = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 0 ? withText(draft, `Работа заняла ${String(ab(draft)[0])} дней, отдых — ${String(ab(draft)[1])} дней. Сколько дней всего?`) : draft)));
/** G7 (nouns of the pattern): «45 коробка». */
const BOXES = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 1 ? withText(draft, `В ящике ${String(ab(draft)[0])} коробка, в другом — ${String(ab(draft)[1])} коробка. Сколько всего?`) : draft)));
/** G7 (notation): a decimal point, «4.5». */
const DOT = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 1 ? withText(draft, `Сложи ${String(ab(draft)[0] / 10)} и ${String(ab(draft)[1] / 10)}.`) : draft)));
/** G7 (notation): «45000» without groups. */
const UNGROUPED = toy(
  twist(sumBuild(ROWS.map((r, i) => (i === 2 ? { ...r, lo: 10_001, hi: 99_999 } : r))), (draft) =>
    ab(draft)[2] === 2 ? withText(draft, '', [`${String(ab(draft)[0])} + ${String(ab(draft)[1])}`]) : draft,
  ),
);
const UNGROUPED_CHECKS: PatternChecks = { ...NO_CONDITIONS, answerRule: {} };
/** G7 (notation): an ASCII hyphen as the minus. */
const HYPHEN = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 1 ? withText(draft, 'Сложи два числа.', [`-${String(ab(draft)[0])} + ${String(ab(draft)[1])}`]) : draft)));
/** G8: shown as a decimal, while only fractions are accepted. */
const HALF: AnswerSpec = { kind: 'number', value: { n: 5, d: 2 }, forms: ['integer', 'fraction', 'mixed'], reduced: true, display: 'decimal', places: null, unitLabel: null };
const DECIMAL_SHOWN = toy(twist(sumBuild(), (draft) => ({ ...draft, answer: HALF, solution: [draft.solution[0] as string, answerLine(HALF)], params: { ...draft.params, kind: 'half' } })));
const HALF_CHECKS: PatternChecks = { ...SUM_CHECKS, reference: { ...SUM_CHECKS.reference, half: () => frac(5, 2) } };
/** G9: nothing is accepted above 1500. */
const NARROW_ROAD = toy(twist(sumBuild(), (draft, _rng, targetD) => (targetD > 1500 ? null : draft)));
/** G10: advice without the final dot. */
const NO_DOT = toy(sumBuild(), { advice: 'Складывай по разрядам' });

/** §2.6 rule 3: a difference that may be negative. */
const DIFFERENCE = toy(
  (rng) => {
    const [a, b] = [rng.int(11, 99), rng.int(11, 99)];
    if (a === b) return null;
    const answer = numberAnswer(rat(b - a));
    return {
      difficulty: 800,
      prompt: textPrompt('Вычти.', [`${String(b)} − ${String(a)}`]),
      answer,
      solution: [`${fmt(rat(b))} − ${fmt(rat(a))} = ${fmt(rat(b - a))}.`, answerLine(answer)],
      column: null,
      baseLimitMs: 10_000,
      params: { kind: 'difference', stage: 0, a, b },
    };
  },
  { dMin: 800, dMax: 800 },
);
const DIFFERENCE_CHECKS: PatternChecks = {
  stages: [{ stage: 0, target: 800 }],
  reference: { difference: (p) => fSub(frac(num(p, 'b')), frac(num(p, 'a'))) },
  conditions: () => undefined,
  difficulty: () => 800,
  limitMs: () => 10_000,
};
/** §2.6 rule 3: (a + b) : 16 — up to four decimal places (37/16 = 2,3125); «16» is a constant of the template. */
const SIXTEENTHS = toy(
  (rng) => {
    const [a, b] = [rng.int(11, 99), rng.int(11, 99)];
    const value = rat(a + b, 16);
    const answer = numberAnswer(value);
    return {
      difficulty: 800,
      prompt: textPrompt('Раздели сумму.', [`(${String(a)} + ${String(b)}) : 16`]),
      answer,
      solution: [`${String(a + b)} : 16 = ${fmt(value)}.`, answerLine(answer)],
      column: null,
      baseLimitMs: 10_000,
      params: { kind: 'sixteenths', stage: 0, a, b },
    };
  },
  { dMin: 800, dMax: 800 },
);
const SIXTEENTHS_BARE: PatternChecks = {
  stages: [{ stage: 0, target: 800 }],
  reference: { sixteenths: (p) => fDiv(fAdd(frac(num(p, 'a')), frac(num(p, 'b'))), frac(16)) },
  conditions: () => undefined,
  difficulty: () => 800,
  limitMs: () => 10_000,
};
const SIXTEENTHS_CHECKS: PatternChecks = { ...SIXTEENTHS_BARE, unlisted: ['16'] };

/** Р21: three wrappers written, two ever chosen. */
const TWO_OF_THREE = toy(wrappedBuild((rng) => rng.int(0, 1)), { id: 't_work', dMin: 1000, dMax: 1000 });
/** Р4: wrap 1 is never chosen. */
const SKIPPED = toy(wrappedBuild((rng) => rng.pick([0, 2])), { dMin: 1000, dMax: 1000 });

/** G7: «58 - 27», a hyphen as the binary minus. */
const SPACED_MINUS = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 1 ? withText(draft, 'Вычти.', [`${String(ab(draft)[0])} - ${String(ab(draft)[1])}`]) : draft)));
/** G7: «23 x 4», a Latin x for «×». */
const LATIN_TIMES = toy(twist(sumBuild(), (draft) => (ab(draft)[2] === 1 ? withText(draft, 'Сложи два числа.', [`${String(ab(draft)[0])} x ${String(ab(draft)[1])}`]) : draft)));
/** G6: a wrong intermediate step (one more when a ends in 3), the answer right. */
const WRONG_STEP = toy(
  twist(sumBuild(), (draft) => {
    const [a, b] = ab(draft);
    const step = a + b + (a % 10 === 3 ? 1 : 0);
    return { ...draft, solution: [`Сложи по разрядам: ${fmt(rat(a))} + ${fmt(rat(b))} = ${fmt(rat(step))}.`, ...draft.solution.slice(1)] };
  }),
);
/** G5: «a/2 | a : 2 as a decimal | нет ответа» — two options of one value beside a word. */
const HALVES = toy(
  (rng) => {
    const a = 2 * rng.int(1, 9) + 1;
    const options = [`${String(a)}/2`, fmt(rat(a, 2), 'decimal'), 'нет ответа'];
    const order = rng.shuffle([0, 1, 2]);
    const answer: AnswerSpec = { kind: 'choice', key: 0, options: 3 };
    const prompt = { kind: 'choice', stem: 'Какое число больше?', context: [], options: order.map((i) => options[i] as string), order } as const;
    return { difficulty: 1000, prompt, answer, solution: ['Сравни.', answerLine(answer, prompt)], column: null, baseLimitMs: 10_000, params: { kind: 'bigger', stage: 0, a } };
  },
  { dMin: 1000, dMax: 1000 },
);
/** G2: a string param holds the answer as shown. */
const SHOWN_ECHO = toy(twist(sumBuild(), (draft) => ({ ...draft, params: { ...draft.params, total: String(ab(draft)[0] + ab(draft)[1]) } })));
/** G2: a numeric param is the choice key, which changes from task to task. */
const KEY_ECHO = toy(twist(biggerBuild(false), (draft) => ({ ...draft, params: { ...draft.params, right: draft.answer.kind === 'choice' ? draft.answer.key : -1 } })), { dMin: 1000, dMax: 1000 });
/** A choice whose key is always 0, with a param that is always 0: nothing to read back. */
const STILL_KEY = toy(
  twist(biggerBuild(false), (draft) => {
    const [a, b] = [num(draft.params, 'a'), num(draft.params, 'b')];
    const options = [String(Math.max(a, b)), String(Math.min(a, b))];
    const prompt = { kind: 'choice', stem: 'Какое число больше?', context: [], options, order: [0, 1] } as const;
    const answer: AnswerSpec = { kind: 'choice', key: 0, options: 2 };
    return { ...draft, prompt, answer, solution: [draft.solution[0] as string, answerLine(answer, prompt)], params: { ...draft.params, first: 0 } };
  }),
  { dMin: 1000, dMax: 1000 },
);
/** A sentence of exactly n characters, ending with a dot (a context line of a choice). */
function sentenceOf(n: number, start: string): string {
  let text = start;
  while (text.length + 6 <= n - 1) text += ' слово';
  const rest = n - 1 - text.length;
  return `${text}${rest > 1 ? ` ${'а'.repeat(rest - 1)}` : 'а'.repeat(rest)}.`;
}
/** A choice whose stem and context together are exactly `total` characters (two context lines, each within 240). */
const longChoice = (total: number): PatternDef =>
  toy(
    twist(biggerBuild(false), (draft) => {
      if (draft.prompt.kind !== 'choice') return draft;
      const stem = draft.prompt.stem;
      const room = total - stem.length - 2;
      const first = Math.floor(room / 2);
      return { ...draft, prompt: { ...draft.prompt, context: [sentenceOf(first, '1. Это'), sentenceOf(room - first, '2. Это')] } };
    }),
    { dMin: 1000, dMax: 1000 },
  );
const AT_290 = longChoice(290);
const AT_291 = longChoice(291);

/** Stages 1 and 2 share nominal D 800: the listing gives each its own ten tasks. */
const SHARED_ROWS: readonly Row[] = [ROWS[0] as Row, ROWS[1] as Row, { ...(ROWS[2] as Row), d: 800 }];
const SHARED = toy(twist(sumBuild(SHARED_ROWS), (draft) => ({ ...draft, difficulty: ([700, 800, 800][ab(draft)[2]] as number) + (draft.difficulty % 100) })), { dMax: 820 });
const SHARED_CHECKS: PatternChecks = {
  ...SUM_CHECKS,
  stages: [
    { stage: 0, target: 700 },
    { stage: 1, target: 800 },
    { stage: 2, target: 800 },
  ],
  difficulty: (p) => (([700, 800, 800][num(p, 'stage')] as number) + (carries(num(p, 'a'), num(p, 'b')) ? 20 : 0)),
};

// ---------------------------------------------------------------------------------------------------------------

describe('bigFrac', () => {
  it('adds, subtracts, multiplies and divides exactly, in lowest terms with a positive denominator', () => {
    expect(fAdd(frac(1, 2), frac(1, 3))).toEqual(frac(5, 6));
    expect(fSub(frac(1, 2), frac(1, 3))).toEqual(frac(1, 6));
    expect(fMul(frac(2, 3), frac(9, 4))).toEqual(frac(3, 2));
    expect(fDiv(frac(2, 3), frac(-4, 9))).toEqual(frac(-3, 2));
    expect(frac(2, -4)).toEqual({ n: -1n, d: 2n });
    expect(frac(0, -7)).toEqual({ n: 0n, d: 1n });
    expect(frac(10n ** 30n, 10n ** 29n)).toEqual(frac(10));
  });

  it('compares by cross-multiplication', () => {
    expect(fCmp(frac(1, 3), frac(333, 1000))).toBe(1);
    expect(fCmp(frac(-1, 2), frac(1, 2))).toBe(-1);
    expect(fCmp(frac(2, 4), frac(1, 2))).toBe(0);
    expect(fEq(frac(6, 4), frac(3, 2))).toBe(true);
    expect(fEq(frac(1, 3), frac(1, 4))).toBe(false);
  });

  it('a zero denominator, a division by zero and a number that is not a safe integer are errors', () => {
    expect(() => frac(1, 0)).toThrow(RangeError);
    expect(() => fDiv(frac(1), frac(0))).toThrow(RangeError);
    expect(() => frac(1.5)).toThrow(RangeError);
    expect(() => frac(2 ** 53)).toThrow(RangeError);
  });

  it('fDec reads a decimal param exactly, from a number or a string; frac(1.25) still throws', () => {
    expect(fDec(1.25)).toEqual(frac(5, 4));
    expect(fDec(0.1)).toEqual(frac(1, 10));
    expect(fDec('1,25')).toEqual(frac(5, 4));
    expect(fDec('−0,5')).toEqual(frac(-1, 2));
    expect(fDec(-3)).toEqual(frac(-3));
    expect(fDec(' 12.500 ')).toEqual(frac(25, 2));
    expect(() => fDec(1e-7)).toThrow(RangeError);
    expect(() => fDec('1/2')).toThrow(RangeError);
    expect(() => fDec('')).toThrow(RangeError);
    expect(() => frac(1.25)).toThrow(RangeError);
  });

  it('obeys the field laws (property)', () => {
    const small = fc.integer({ min: -1000, max: 1000 });
    const positive = fc.integer({ min: 1, max: 1000 });
    const fraction = fc.tuple(small, positive).map(([n, d]) => frac(n, d));
    fc.assert(
      fc.property(fraction, fraction, fraction, (a, b, c) => {
        expect(fSub(fAdd(a, b), b)).toEqual(a);
        expect(fMul(a, fAdd(b, c))).toEqual(fAdd(fMul(a, b), fMul(a, c)));
        if (b.n !== 0n) expect(fMul(fDiv(a, b), b)).toEqual(a);
        expect(fCmp(a, b)).toBe(-fCmp(b, a) || 0);
        expect(fEq(a, b)).toBe(fCmp(a, b) === 0);
      }),
      RUNS,
    );
  });
});

describe('checkItem', () => {
  const item: TaskItem = generateTask('m_addsub', 7, 900);
  const money: TaskItem = { ...item, ...sumDraft(2, 5430, 7070), targetD: 900 };
  /** Stage 0: no unit. */
  const plain: TaskItem = { ...money, ...sumDraft(0, 3, 4) };
  const check = (broken: TaskItem, checks: PatternChecks = SUM_CHECKS): (() => void) => () => {
    checkItem(SUM, broken, checks);
  };
  const said = (text: string, lines: readonly string[] = []): TaskItem => ({ ...money, prompt: textPrompt(text, lines) });
  /** For texts whose numbers are not params: the numbers are declared as constants of the template. */
  const TEXT_CHECKS: PatternChecks = { ...SUM_CHECKS, unlisted: ['1', '2', '3', '5', '7', '12', '21', '33', '45', '50', '84', '12 500', '1,5', '2,5'] };

  it('passes a good task, a money task with «руб.» and 12 500 among them', () => {
    expect(check(item)).not.toThrow();
    expect(money.solution.at(-1)).toBe(`Ответ: 12${NBSP}500${NBSP}руб.`);
    expect(check(money)).not.toThrow();
  });

  it('G2: an answer one more than the reference, and a kind without a reference', () => {
    const answer = numberAnswer(rat(5430 + 7070 + 1), { unitLabel: 'руб.' });
    expect(check({ ...money, answer, solution: [money.solution[0] as string, answerLine(answer)] })).toThrow(/^G2 \[.*12501.*12500/);
    expect(check({ ...money, params: { ...money.params, kind: 'product' } })).toThrow(/^G2 \[.*no reference for kind «product»/);
    expect(check({ ...money, answer: { kind: 'choice', key: 0, options: 2 } })).toThrow(/^G2 \[/);
  });

  it('G2: every number shown is a param, a string param or a declared constant (§2.6 rule 8)', () => {
    expect(check(said('Первая покупка стоила 5430 рублей, вторая — 7071 рубль.'))).toThrow(/^G2 \[.*shown numbers that are not params: «7071»/);
    expect(check(said('Первая покупка стоила 5430 рублей, вторая — 7071 рубль.'), { ...SUM_CHECKS, unlisted: ['7071'] })).not.toThrow();
    expect(check({ ...said('Сложи 5430 и 7070 на 4552-й странице.'), params: { ...money.params, page: '4552' } })).not.toThrow();
    expect(check(said('Сложи 5430 и 7070.', [`5,25 и 12${NBSP}345`]))).toThrow(/«5,25», «12 345»/);
    // The number of a premise (Р8) is not a number of the task.
    const choice = generateTask('l_cat', 3, 1000);
    const numbered = { ...choice, prompt: { ...choice.prompt, context: ['1. Каждое из чисел больше нуля.'] } } as TaskItem;
    expect(() => {
      checkItem(BIGGER, numbered, BIGGER_CHECKS);
    }).not.toThrow();
  });

  it('G2: a declared drawn answer is hidden from the reference', () => {
    const echo = { ...money, params: { ...money.params, total: 12_500 } };
    expect(check(echo, ECHO_CHECKS)).not.toThrow();
    expect(check(echo, { ...ECHO_CHECKS, drawnAnswer: ['total'] })).toThrow(
      /^G2 \[m_addsub:7 · targetD 900\]: the reference threw: params\.total is not a number \(keys hidden by drawnAnswer: total\)/,
    );
    expect(check(echo, { ...SUM_CHECKS, reference: { sum: () => fDiv(frac(1), frac(0)) } })).toThrow(/^G2 \[.*the reference threw: fDiv: division by zero$/);
  });

  it('G3/G5: the conditions of the checks, with the task named', () => {
    expect(check({ ...money, params: { ...money.params, a: 999 } }, { ...SUM_CHECKS, reference: { sum: () => frac(12500) } })).toThrow(
      /^G3\/G5 \[m_addsub:7 · targetD 900\]: /,
    );
  });

  it('G4: D not by the formula, D not in tens, D outside [dMin; dMax], another time', () => {
    expect(check({ ...money, difficulty: money.difficulty + 10 })).toThrow(/^G4 \[.*D 910 is not 900/);
    expect(check({ ...money, difficulty: 905 }, { ...SUM_CHECKS, difficulty: () => 905 })).toThrow(/^G4 \[.*905 is not a multiple of 10/);
    expect(check({ ...money, difficulty: 930 }, { ...SUM_CHECKS, difficulty: () => 930 })).toThrow(/^G4 \[.*outside \[700; 920\]/);
    expect(check({ ...money, baseLimitMs: 11_000 })).toThrow(/^G4 \[.*11000/);
  });

  it('G5: equal options, equal values written differently, an order that is not a permutation', () => {
    const choice = generateTask('l_cat', 3, 1000);
    const options = (o: readonly string[]): TaskItem => ({ ...choice, prompt: { ...choice.prompt, options: o } }) as TaskItem;
    const run = (broken: TaskItem) => () => {
      checkItem(BIGGER, broken, BIGGER_CHECKS);
    };
    expect(run(options(['12', '12']))).toThrow(/^G5 \[.*twice/);
    expect(run(options(['7/2', '3 1/2']))).toThrow(/^G5 \[.*same value/);
    expect(run(options(['0,5', '1/2']))).toThrow(/^G5 \[.*same value/);
    // The options that are numbers are compared even when another is a word.
    expect(run({ ...choice, answer: { kind: 'choice', key: 0, options: 3 }, prompt: { ...choice.prompt, options: ['1/2', '0,5', '50 %'], order: [0, 1, 2] } } as TaskItem)).toThrow(/^G5 \[.*same value/);
    expect(run({ ...choice, prompt: { ...choice.prompt, order: [1, 1] } } as TaskItem)).toThrow(/^G5 \[/);
  });

  it('G6: the last line is not answerLine, a line longer than 90, too many or too few lines', () => {
    expect(check({ ...money, solution: [money.solution[0] as string, 'Ответ: 12 500 руб..'] })).toThrow(/^G6 \[.*answerLine/);
    expect(check({ ...money, solution: ['Сложи по разрядам, ' + 'а'.repeat(80) + '.', money.solution[1] as string] })).toThrow(/^G6 \[.*90/);
    expect(check({ ...money, solution: [money.solution[1] as string] })).toThrow(/^G6 \[.*1 lines/);
    expect(check({ ...money, solution: ['Раз.', 'Два.', 'Три.', 'Четыре.', money.solution[1] as string] })).toThrow(/^G6 \[.*5 lines/);
    expect(check({ ...money, solution: [money.solution[0] as string, money.solution[1] as string] }, { ...SUM_CHECKS, solutionLines: [3, 4] })).toThrow(
      /^G6 \[.*2 lines/,
    );
  });

  it('G6: every «=» chain of the solution is true; chains with words, units or times are skipped', () => {
    const solved = (line: string): TaskItem => ({ ...plain, solution: [line, plain.solution[1] as string] });
    const truths = [
      '58 + 27: 58 + 20 = 78, 78 + 7 = 85.',
      '67 × 8 = 60 × 8 + 7 × 8 = 480 + 56 = 536.',
      '96 : 8: 80 : 8 = 10, 16 : 8 = 2, вместе 12.',
      '9 : 8 = 9/8 = 1,125.',
      '1/8 = 0,125 = 12,5 %.',
      '25 % = 25/100 = 1/4.',
      '12 : 48 · 100 = 25 %.',
      '2 1/3 = 7/3, а 7/3 × 3 = 7.',
      '23 − 51 = −28.',
      '(23 + 45) : 16 = 4,25.',
      `5430 + 7070 = 12${NBSP}500.`,
      '7 × 6 = 42 → 42 − 12 = 30 → 30 : 5 = 6.',
      // Skipped: a time, a word, a unit, a lone side.
      'С 8:05 до 9:20 — это 9:20 − 8:05 = 1:15.',
      '1/3 = 0,333… = 33 1/3 %.',
      'Если x = 5, то 5 + 3 = 8.',
      'За 2 ч — 2 · 60 = 120 км.',
      'Всего: 3 + 5 = 8.',
      // Round 3: «N % от M», a label, a unit after the last number; a word inside a side skips the chain.
      '20 % от 300 = 60 г.',
      'Соли: 5 % от 400 = 20 г.',
      '15 % от 220 = 22 + 11 = 33.',
      '1) 47 × 3 = 141.',
      'Скорость: 120 : 2 = 60 км/ч.',
      '4 раза по 25 = 100.',
      'Половина от 80 = 40.',
      '60 км : 2 ч = 25 км/ч.',
      '50 % = 50.',
    ];
    for (const line of truths) expect(check(solved(line)), line).not.toThrow();
    const lies: readonly [string, string][] = [
      ['47 × 3 = 140.', '47 × 3 = 140'],
      ['58 + 27: 58 + 20 = 78, 78 + 7 = 86.', '78 + 7 = 86'],
      ['1/8 = 0,125 = 12 %.', '1/8 = 0,125 = 12 %'],
      ['2 + 2 = 4 = 5.', '2 + 2 = 4 = 5'],
      ['67 × 8 = 60 × 8 + 7 = 487.', '67 × 8 = 60 × 8 + 7 = 487'],
      ['200 · 15 % = 3000.', '200 · 15 % = 3000'],
      ['20 % от 300 = 70 г.', '20 % от 300 = 70 г'],
      ['1) 47 × 3 = 142.', '47 × 3 = 142'],
      ['Соли: 5 % от 400 = 25 г.', '5 % от 400 = 25 г'],
    ];
    for (const [line, chain] of lies) expect(check(solved(line)), line).toThrow(new RegExp(`^G6 \\[.*a false equality «${chain.replace(/[()+*/.]/g, '\\$&')}»`));
  });

  it('G6: a shown answer that does not read back', () => {
    const huge = { ...plain, answer: HUGE, solution: [plain.solution[0] as string, answerLine(HUGE)], params: { ...plain.params, kind: 'huge' } };
    expect(check(huge, HUGE_CHECKS)).toThrow(/^G6 \[.*does not read back/);
  });

  it('G7: a sentence that starts with a number, spacing, «undefined», «NaN», over 240', () => {
    expect(check(said('Сложи два числа. 12 из них — рубли.'))).toThrow(/^G7 \[.*starts with a number/);
    expect(check(said('5430 и 7070 — сколько вместе?'))).toThrow(/^G7 \[.*starts with a number/);
    expect(check(said('Сложи  два числа.'))).toThrow(/^G7 \[.*double space/);
    expect(check(said('Сложи undefined и 7070.'))).toThrow(/^G7 \[.*undefined/);
    expect(check(said('Сложи NaN и 7070.'))).toThrow(/^G7 \[.*NaN/);
    expect(check(said('Сложи 5430 , 7070.'))).toThrow(/^G7 \[.*space before a dot, a comma/);
    expect(check(said('Сложи 5430 и 7070 .'))).toThrow(/^G7 \[.*space before a dot, a comma/);
    expect(check(said('Сколько будет 5430 и 7070 ?'))).toThrow(/^G7 \[.*space before «\?»/);
    expect(check(said('Сложи (5430 и 7070 ).'))).toThrow(/^G7 \[.*space before «\?», «!» or «\)»/);
    expect(check(said('Сложи ( 5430 и 7070).'))).toThrow(/^G7 \[.*after «\(»/);
    // A placeholder after an operator keeps its spaces.
    expect(check(said('Найди пропуск.', ['5430 + 7070 = ?']))).not.toThrow();
    expect(check(said(`Сложи ${'много '.repeat(50)}чисел.`))).toThrow(/^G7 \[.*240/);
    expect(check({ ...money, prompt: textPrompt('', []) })).toThrow(/^G7 \[.*nothing/);
  });

  it('G7: no sentence break after «руб.», «коп.», «т. е.»', () => {
    expect(check(said('Цена 45 руб. 50 коп. за штуку.'), TEXT_CHECKS)).not.toThrow();
    expect(check(said('Числа разные, т. е. 84 и 33 не равны.'), TEXT_CHECKS)).not.toThrow();
    expect(check(said('Цена — 45 руб. 50 копеек отдали сдачей.'), TEXT_CHECKS)).not.toThrow();
    expect(check(said('Цена — 45 рублей. 50 копеек отдали сдачей.'), TEXT_CHECKS)).toThrow(/starts with a number/);
  });

  it('G7: number notation — a comma, «−», groups of three by NBSP from 10 000 and only there', () => {
    expect(check(said('Сложи 4.5 и 12.'))).toThrow(/^G7 \[.*decimal point/);
    expect(check(said('Сложи два числа.', ['-37 + 12']))).toThrow(/^G7 \[.*hyphen as a minus/);
    expect(check(said('Купили на 45000 рублей.'))).toThrow(/^G7 \[.*«45000» without groups/);
    expect(check(said('Купили на 12 500 рублей.'))).toThrow(/^G7 \[.*plain space inside a number/);
    expect(check(said(`Купили на 1${NBSP}000 рублей.`))).toThrow(/^G7 \[.*groups below 10 000 \(«1␣000»\)/);
    // A decimal part, the parts of a fraction and of a mixed number are not grouped.
    expect(check(said('Сложи 0,12345 и 12345/100000.'), { ...TEXT_CHECKS, unlisted: ['0,12345', '12345', '100000'] })).not.toThrow();
    expect(check(said(`Купили на 12${NBSP}500 рублей.`), TEXT_CHECKS)).not.toThrow();
    // The cells of pairs are digit strings, not numbers in text; the solution may quote them.
    const pairs: TaskItem = { ...plain, prompt: { kind: 'pairs', stem: 'В скольких парах числа совпадают полностью?', rows: [['123456789', '123456788']] } };
    expect(check(pairs)).not.toThrow();
    const quoting = (line: string): TaskItem => ({ ...pairs, solution: [line, plain.solution[1] as string] });
    expect(check(quoting('Пара 1: 123456789 и 123456788 — другая последняя цифра.'))).not.toThrow();
    expect(check(quoting('Пара 1: 123456789 и 12345678 — другая цифра.'))).toThrow(/^G7 \[.*«12345678» without groups/);
  });

  it('G7: ASCII look-alikes of the signs — a spaced hyphen, «x», «*», a Cyrillic «х», a spaced «/»', () => {
    for (const line of ['5430 - 7070', '5430 x 7070', '5430*7070', '5430 х 7070', '5430 / 7070']) {
      expect(check(said('Посчитай.', [line])), line).toThrow(/^G7 \[.*(spaced hyphen|«x» or «\*»|spaced «\/»)/);
    }
    expect(check(said('Сложи 5430 и 7070 - это просто.'))).toThrow(/^G7 \[.*spaced hyphen/);
    expect(check(said('Посчитай.', ['5430 × 7070']))).not.toThrow();
    expect(check(said('Посчитай.', ['5430 : 7070']))).not.toThrow();
    expect(check(said('Посчитай долю.', ['5430/7070']))).not.toThrow();
  });

  it('G7: strict agreement — exactly the plural form, the lenient rule only after a word that changes the case', () => {
    for (const text of ['Прошло 3 дней.', 'Прошло 2 часов.', 'Работа заняла 1 часов.', 'Работа заняла 21 часов.', 'Работа заняла 5 часа.', 'Работа заняла 3 час.', 'Работа заняла 1,5 часов.', 'Это 33 1/3 процентов.', `Купили на 12${NBSP}500 рубль.`]) {
      expect(check(said(text), TEXT_CHECKS), text).toThrow(/^G7 \[.*do not agree/);
    }
    for (const text of ['Работа заняла 1 час.', 'Каждая из 3 частей.', 'От 1 часа до 5 часов.', 'Больше 3 часов.', 'Прошло 1,5 часа.', 'Это 33 1/3 процента.', `Купили на 12${NBSP}500 рублей.`, 'Прошло 2 часа.', 'В течение 2 дней.']) {
      expect(check(said(text), TEXT_CHECKS), text).not.toThrow();
    }
    // The nouns of the pattern; agreement: 'lenient' lets the oblique forms through.
    expect(check(said('В ящике 45 коробка.'), TEXT_CHECKS)).not.toThrow();
    expect(check(said('В ящике 45 коробка.'), { ...TEXT_CHECKS, nouns: [BOX] })).toThrow(/«45 коробка»: the number and the noun do not agree/);
    expect(check(said('Масса 2 литров.'), TEXT_CHECKS)).toThrow(/do not agree/);
    expect(check(said('Масса 2 литров.'), { ...TEXT_CHECKS, agreement: 'lenient' })).not.toThrow();
    expect(check(said('Работа заняла 21 часов.'), { ...TEXT_CHECKS, agreement: 'lenient' })).toThrow(/do not agree/);
  });

  it('G7: the notes of a column are shown text too', () => {
    const task = withToy(COLUMN, () => generateTask('w_mul', 1, 1000));
    expect(() => {
      checkItem(COLUMN, task, COLUMN_CHECKS);
    }).not.toThrow();
    const column = { ...(task.column as ColumnLayout), notes: ['Умножь  единицы.'] };
    expect(() => {
      checkItem(COLUMN, { ...task, column }, COLUMN_CHECKS);
    }).toThrow(/^G7 \[.*double space in «Умножь {2}единицы\.»/);
  });

  it('G7: a choice prompt counts its stem and its context together against 240', () => {
    const choice = generateTask('l_cat', 3, 1000);
    const statement = `${'Слово '.repeat(20).trim()}.`;
    const context = [`1. ${statement}`, `2. ${statement}`];
    const long = { ...choice, prompt: { ...choice.prompt, context } } as TaskItem;
    expect(() => {
      checkItem(BIGGER, long, BIGGER_CHECKS);
    }).toThrow(/^G7 \[.*stem with its context is longer than 240/);
  });

  it('G7: promptLimit raises the limit of the prompt text alone; other strings stay within 240', () => {
    const text = `Сложи ${'много '.repeat(40)}чисел.`;
    expect(text.length).toBe(252);
    expect(check(said(text))).toThrow(/^G7 \[.*longer than 240 \(252\)/);
    expect(check(said(text), { ...SUM_CHECKS, promptLimit: 260 })).not.toThrow();
    expect(check(said(text), { ...SUM_CHECKS, promptLimit: 250 })).toThrow(/^G7 \[.*longer than 250 \(252\)/);
    expect(check(said('Сложи.', [`${'1 + '.repeat(62)}1`]), { ...SUM_CHECKS, promptLimit: 400, unlisted: ['1'] })).toThrow(/^G7 \[.*longer than 240 \(249\)/);
    // An empty text (a bare expression): its line is measured all the same.
    expect(check(said('', [`${'1 + '.repeat(62)}1`]), { ...SUM_CHECKS, unlisted: ['1'] })).toThrow(/^G7 \[.*longer than 240 \(249\)/);
  });

  it('§2.6 rule 3: a positive answer with at most three places by default; answerRule opts out', () => {
    const answer = (value: AnswerSpec): TaskItem => ({ ...plain, answer: value, solution: [plain.solution[0] as string, answerLine(value)], params: { ...plain.params, kind: 'any' } });
    const any = (want: ReturnType<typeof frac>, rule?: PatternChecks['answerRule']): PatternChecks => ({ ...SUM_CHECKS, reference: { any: () => want }, ...(rule === undefined ? {} : { answerRule: rule }) });
    expect(check(answer(numberAnswer(rat(-3))), any(frac(-3)))).toThrow(/^§2\.6 \[.*not positive/);
    expect(check(answer(numberAnswer(rat(0))), any(frac(0)))).toThrow(/^§2\.6 \[.*not positive/);
    expect(check(answer(numberAnswer(rat(0))), any(frac(0), { min: 'zero' }))).not.toThrow();
    expect(check(answer(numberAnswer(rat(-3))), any(frac(-3), { min: 'zero' }))).toThrow(/^§2\.6 \[.*negative/);
    expect(check(answer(numberAnswer(rat(-3))), any(frac(-3), { min: null }))).not.toThrow();
    expect(check(answer(numberAnswer(rat(37, 16))), any(frac(37, 16)))).toThrow(/^§2\.6 \[.*4 places, more than 3/);
    expect(check(answer(numberAnswer(rat(37, 16))), any(frac(37, 16), { maxPlaces: 4 }))).not.toThrow();
    expect(check(answer(numberAnswer(rat(1, 3))), any(frac(1, 3)))).toThrow(/^§2\.6 \[.*no finite decimal/);
    expect(check(answer(numberAnswer(rat(1, 3))), any(frac(1, 3), { maxPlaces: null }))).not.toThrow();
  });

  it('G8: the encoded answer is not accepted', () => {
    const half = { ...plain, answer: HALF, solution: [plain.solution[0] as string, answerLine(HALF)], params: { ...plain.params, kind: 'half' } };
    expect(check(half, HALF_CHECKS)).toThrow(/^G8 \[.*hint form_fraction/);
  });

  it('Р5: a unit outside UNIT_LABELS', () => {
    expect(UNIT_LABELS).not.toContain('рублей');
    const answer = { ...money.answer, unitLabel: 'рублей' } as AnswerSpec;
    expect(check({ ...money, answer })).toThrow(/^Р5 \[.*«рублей»/);
  });

  it('Р4: params without kind or stage, a wrap that is not a number; Р21: a text kind without a wrap', () => {
    const without = (key: string): Params => Object.fromEntries(Object.entries(money.params).filter(([k]) => k !== key));
    expect(check({ ...money, params: without('kind') })).toThrow(/^Р4 \[.*kind/);
    expect(check({ ...money, params: without('stage') })).toThrow(/^Р4 \[.*stage/);
    expect(check({ ...money, params: { ...money.params, stage: 1.5 } })).toThrow(/^Р4 \[.*stage/);
    expect(check({ ...money, params: { ...money.params, wrap: -1 } })).toThrow(/^Р4 \[.*wrap/);
    expect(check({ ...money, params: { ...money.params, a: Number.NaN } })).toThrow(/^Р4 \[.*params\.a/);
    const taskOf = (wrap: boolean): TaskItem => {
      const task = withToy(WRAPPED, () => generateTask('t_age', 2, 1000));
      return wrap ? task : { ...task, params: Object.fromEntries(Object.entries(task.params).filter(([k]) => k !== 'wrap')) };
    };
    expect(() => {
      checkItem(WRAPPED, taskOf(true), WRAPPED_CHECKS);
    }).not.toThrow();
    expect(() => {
      checkItem(WRAPPED, taskOf(false), WRAPPED_CHECKS);
    }).toThrow(/^Р21 \[t_age:2 · targetD 1000\]: a text kind of Р21 without params\.wrap/);
  });

  it('task: the fields generateTask fills, and a column outside «Счёт на бумаге»', () => {
    expect(check({ ...money, pattern: 'm_mul' })).toThrow(/^task \[/);
    expect(check({ ...money, id: 'm_addsub:8' })).toThrow(/^task \[/);
    expect(check({ ...money, column: columnOf(23, 4) })).toThrow(/^task \[.*column/);
  });

  it('a letter answer in a series passes; another letter would be wrong', () => {
    const letters: TaskItem = {
      ...item,
      prompt: { kind: 'series', terms: ['А', 'В', 'Д'], mode: 'next' },
      answer: { kind: 'letter', position: 7 },
      solution: ['Буквы идут через одну: после Д — Ж.', 'Ответ: Ж.'],
      params: { kind: 'letters', stage: 0, step: 2 },
    };
    const checks: PatternChecks = {
      ...SUM_CHECKS,
      reference: { letters: () => ({ letter: 7 }) },
      conditions: () => undefined,
      difficulty: () => item.difficulty,
      limitMs: () => item.baseLimitMs,
    };
    expect(() => {
      checkItem(SUM, letters, checks);
    }).not.toThrow();
    expect(() => {
      checkItem(SUM, letters, { ...checks, reference: { letters: () => ({ letter: 8 }) } });
    }).toThrow(/^G2 \[/);
  });
});

describe('describePattern on good toys', () => {
  describePattern('m_addsub', SUM_CHECKS);
  describePattern('l_cat', BIGGER_CHECKS);
  describePattern('d_numbers', PAIRS_CHECKS);
  describePattern('s_replace', SERIES_CHECKS);
  describePattern('t_age', WRAPPED_CHECKS);

  it('the G4 choice agrees with generateTask when no candidate is in the window and the closest one is taken', () => {
    // At 900 the window is [750; 950]: neither 700 nor 1000 is in it, and 1000 is closer.
    expect(generateTask('p_smallest', 1, 900).difficulty).toBe(1000);
    passes(GAPPY, GAPPY_CHECKS, 'G2–G8 and');
    passes(GAPPY, GAPPY_CHECKS, 'samples');
  });
});

describe('describePattern rejects a broken toy', () => {
  it('registers G1, a case per stage, the range, the samples, G9, G1 again and G10 (and the listing only with LIST)', () => {
    const names = patternCases('m_addsub', SUM_CHECKS).map((c) => c.name);
    expect(names.filter((n) => !n.startsWith('listing'))).toEqual([
      'G1: equal tasks for equal seeds, on the real clock and at two instants; different seeds, different tasks in ≥ 0.95 of 1000 pairs',
      'G2–G8, stage 0 at targetD 700: 1000 tasks, the stage comes up, different tasks ≥ 0.95, at least 30 of them',
      'G2–G8, stage 1 at targetD 800: 1000 tasks, the stage comes up, different tasks ≥ 0.95, at least 30 of them',
      'G2–G8, stage 2 at targetD 900: 1000 tasks, the stage comes up, different tasks ≥ 0.95, at least 30 of them',
      'G2–G8 and the G4 choice: 1000 targets in [dMin; dMax]',
      'samples: every reference kind, every wrap and mustSee case comes up, dMin and dMax are reached, no param repeats the answer',
      'G9: a candidate in the first 200 attempts, targetD 600…1800 by 50, seeds 1…40',
      'G1: the first tasks again after the samples (no state carried across calls)',
      'G10: names for the advice',
    ]);
  });

  it('G1: hidden state, a task that depends on the date, Math.random', () => {
    rejects(IMPURE, SUM_CHECKS, 'G1:', /G1 \[m_mul:\d+ · targetD \d+\]: the same seed and target gave another task/);
    // Three runs in a row each: the result must not depend on when the test runs.
    for (let run = 0; run < 3; run++) {
      for (const [, def] of BY_CLOCK) rejects(def, SUM_CHECKS, 'G1:', /G1 \[m_mul:\d+ · targetD \d+\]: .*at another instant/);
      rejects(BY_PERFORMANCE, SUM_CHECKS, 'G1:', /G1 \[m_mul:\d+ · targetD \d+\]: the generator called performance\.now/);
    }
    rejects(RANDOM, SUM_CHECKS, 'G1:', /G1 \[m_mul:\d+ · targetD \d+\]: the generator called Math\.random/);
    rejects(RANDOM, SUM_CHECKS, 'G9:', /G1 \[m_mul:1 · targetD 600\]: the generator called Math\.random/);
  });

  it('G1: state carried across calls shows when the first tasks are made again after the samples', () => {
    rejects(STATEFUL, SUM_CHECKS, 'G1: the first', /G1 \[m_mul:\d+ · targetD \d+\]: made again after the samples, the task changed/);
  });

  it('G1: one task for every seed, ten tasks in all; inside a stage, ten tasks of stage 1', () => {
    rejects(FIXED, ONE_STAGE, 'G1:', /G1 \[m_mul\]: different seeds gave different tasks in 0 of \d+ pairs/);
    rejects(TEN_TASKS, ONE_STAGE, 'G1:', /G1 \[m_mul\]: .* below 0\.95/);
    passes(TEN_TASKS, { ...ONE_STAGE, minDistinct: 0.85 }, 'G1:');
    passes(STAGE_TEN, SUM_CHECKS, 'G1:');
    rejects(STAGE_TEN, SUM_CHECKS, 'G2–G8, stage 1', /G1 \[m_mul\]: stage 1 at targetD 800: different tasks in a share of 0\.\d{3}, below 0\.95 \(10 tasks in 1000\)/);
    passes(STAGE_TEN, { ...SUM_CHECKS, stageMinDistinct: { 1: 0.85 }, smallStage: { 1: 10 } }, 'G2–G8, stage 1');
  });

  it('settings are checked at registration: Р10, solutionLines, stages 0…max, the optional fields', () => {
    const cases = (checks: PatternChecks) => () => patternCases('m_addsub', checks);
    expect(cases({ ...ONE_STAGE, minDistinct: 0.79 })).toThrow(/Р10/);
    expect(cases({ ...ONE_STAGE, minDistinct: 1.01 })).toThrow(/Р10/);
    expect(cases({ ...ONE_STAGE, solutionLines: [3, 2] })).toThrow(/solutionLines/);
    expect(cases({ ...ONE_STAGE, stages: [] })).toThrow(/stages/);
    expect(cases({ ...SUM_CHECKS, stages: [{ stage: 0, target: 700 }, { stage: 2, target: 900 }] })).toThrow(/Р3 \[m_addsub\]: checks\.stages lists stages 0, 2, not 0…max/);
    expect(cases({ ...SUM_CHECKS, stageMinDistinct: { 3: 0.5 } })).toThrow(/stageMinDistinct 3/);
    expect(cases({ ...SUM_CHECKS, answerRule: { maxPlaces: 1.5 } })).toThrow(/maxPlaces/);
    expect(cases({ ...SUM_CHECKS, wraps: 0 })).toThrow(/wraps/);
    expect(cases({ ...SUM_CHECKS, unlisted: ['сто'] })).toThrow(/unlisted «сто»/);
    expect(cases({ ...SUM_CHECKS, drawnAnswer: ['stage'] })).toThrow(/drawnAnswer/);
  });

  it('G2: an answer one more than the sum; a reference kind that never comes up', () => {
    rejects(OFF_BY_ONE, SUM_CHECKS, 'G2–G8, stage 1', /G2 \[m_mul:\d+ · targetD 800\]/);
    rejects(OFF_BY_ONE, SUM_CHECKS, 'G2–G8 and', /G2 \[m_mul:/);
    const extra: PatternChecks = { ...SUM_CHECKS, reference: { ...SUM_CHECKS.reference, difference: (p) => fSub(frac(num(p, 'a')), frac(num(p, 'b'))) } };
    rejects(SUM, extra, 'samples', /G2 \[m_addsub\]: .*reference kinds that never came up: difference/);
  });

  it('G2: a shown number that is not the param', () => {
    rejects(SHOWN_WRONG, SUM_CHECKS, 'G2–G8, stage 1', /G2 \[m_mul:\d+ · targetD 800\]: shown numbers that are not params: «\d0»/);
  });

  it('G2: a reference that reads the answer back from params', () => {
    rejects(ECHO, ECHO_CHECKS, 'samples', /G2 \[m_mul\]: .*kind sum: params\.total equal the answer on all \d+ tasks/);
    passes(ECHO, { ...SUM_CHECKS, drawnAnswer: ['total'] }, 'samples');
  });

  it('G3: a number outside its stage range', () => {
    rejects(SLIP, SUM_CHECKS, 'G2–G8, stage 1', /G3\/G5 \[m_mul:/);
  });

  it('G4: D in fives, D off the formula, D above dMax, another time, another choice than the rule', () => {
    rejects(FIVES, FIVES_CHECKS, 'G2–G8, stage 0', /G4 \[m_mul:.*not a multiple of 10/);
    rejects(OFF_FORMULA, SUM_CHECKS, 'G2–G8, stage 0', /G4 \[m_mul:.*is not/);
    rejects(NARROW, SUM_CHECKS, 'G2–G8, stage 2', /G4 \[m_mul:.*outside \[700; 900\]/);
    rejects(SLOW, SUM_CHECKS, 'G2–G8, stage 0', /G4 \[m_mul:.*9000/);
    rejects(toy(sumBuild()), SUM_CHECKS, 'G2–G8 and', /G4 \[m_mul:\d+ · targetD \d+\]: not the attempt the rule names/, SHIFTED);
  });

  it('§2.6 rule 5: dMax never reached; unreached opts out', () => {
    rejects(UNREACHED, SUM_CHECKS, 'samples', /§2\.6 \[m_mul\]: .*dMax 940 is never reached \(highest D 920; rule 5\)/);
    passes(UNREACHED, { ...SUM_CHECKS, unreached: ['dMax'] }, 'samples');
  });

  it('§2.6 rule 3: a negative answer, four decimal places', () => {
    rejects(DIFFERENCE, DIFFERENCE_CHECKS, 'G2–G8, stage 0', /§2\.6 \[m_mul:.*not positive/);
    passes(DIFFERENCE, { ...DIFFERENCE_CHECKS, answerRule: { min: null } }, 'G2–G8, stage 0');
    rejects(SIXTEENTHS, SIXTEENTHS_CHECKS, 'G2–G8, stage 0', /§2\.6 \[m_mul:.*4 places, more than 3/);
    passes(SIXTEENTHS, { ...SIXTEENTHS_CHECKS, answerRule: { maxPlaces: 4 } }, 'G2–G8, stage 0');
    rejects(SIXTEENTHS, { ...SIXTEENTHS_BARE, answerRule: { maxPlaces: 4 } }, 'G2–G8, stage 0', /G2 \[m_mul:.*«16»/);
  });

  it('G5: two equal options, two notations of one value', () => {
    rejects(TWINS, BIGGER_CHECKS, 'G2–G8, stage 0', /G5 \[m_mul:.*twice/);
    rejects(VALUE_TWINS, BIGGER_CHECKS, 'G2–G8, stage 0', /G5 \[m_mul:.*same value/);
  });

  it('G6: another last line, a long line, five lines, a shown answer that does not read back', () => {
    rejects(BAD_LAST, SUM_CHECKS, 'G2–G8, stage 0', /G6 \[m_mul:.*answerLine/);
    rejects(LONG_LINE, SUM_CHECKS, 'G2–G8, stage 0', /G6 \[m_mul:.*90/);
    rejects(FIVE_LINES, SUM_CHECKS, 'G2–G8, stage 0', /G6 \[m_mul:.*5 lines/);
    rejects(UNREADABLE, HUGE_CHECKS, 'G2–G8, stage 0', /G6 \[m_mul:.*does not read back/);
  });

  it('G7: a sentence that starts with a number; «1 часов», «3 дней», «45 коробка»', () => {
    rejects(DIGIT_FIRST, SUM_CHECKS, 'G2–G8, stage 0', /G7 \[m_mul:.*starts with a number/);
    rejects(HOURS, NO_CONDITIONS, 'G2–G8, stage 1', /G7 \[m_mul:.*do not agree/);
    rejects(DAYS, SUM_CHECKS, 'G2–G8, stage 0', /G7 \[m_mul:.*«[234] дней»: the number and the noun do not agree/);
    passes(DAYS, { ...SUM_CHECKS, agreement: 'lenient' }, 'G2–G8, stage 0');
    passes(BOXES, SUM_CHECKS, 'G2–G8, stage 1');
    rejects(BOXES, { ...SUM_CHECKS, nouns: [BOX] }, 'G2–G8, stage 1', /G7 \[m_mul:.*коробка»: the number and the noun do not agree/);
  });

  it('G7: «4.5», «45000», «-37»', () => {
    rejects(DOT, SUM_CHECKS, 'G2–G8, stage 1', /G7 \[m_mul:.*decimal point/);
    rejects(UNGROUPED, UNGROUPED_CHECKS, 'G2–G8, stage 2', /G7 \[m_mul:.*without groups of three/);
    rejects(HYPHEN, SUM_CHECKS, 'G2–G8, stage 1', /G7 \[m_mul:.*hyphen as a minus/);
  });

  it('G8: the encoded answer is not accepted', () => {
    rejects(DECIMAL_SHOWN, HALF_CHECKS, 'G2–G8, stage 0', /G8 \[m_mul:/);
  });

  it('G9: no candidate above 1500', () => {
    rejects(NARROW_ROAD, SUM_CHECKS, 'G9:', /G9 \[m_mul\]: no candidate in the first 200 attempts for 240 of 1000: targetD 1550, seed 1;/);
  });

  it('G10: advice without the final dot; k_fact needs a title and no tip', () => {
    rejects(NO_DOT, SUM_CHECKS, 'G10:', /G10 \[m_mul\]: .*dot/);
    expect(() => patternCases('k_fact', SUM_CHECKS).find((c) => c.name.startsWith('G10:'))?.run()).not.toThrow();
  });

  it('Р21 and Р4: two of three wrappers, a wrap skipped, a pinned count, a text kind without wraps', () => {
    rejects(TWO_OF_THREE, WRAPPED_FREE, 'samples', /Р21 \[t_work\]: .*2 wrappers came up; a text kind of Р21 has at least three/);
    rejects(SKIPPED, WRAPPED_FREE, 'samples', /Р21 \[m_mul\]: .*kind sum: wrap 1 never came up \(seen 0, 2\)/);
    rejects(toy(wrappedBuild((rng) => rng.int(0, 1)), { dMin: 1000, dMax: 1000 }), WRAPPED_CHECKS, 'samples', /Р21 \[m_mul\]: .*2 wrappers came up, checks\.wraps is 3/);
    rejects(toy(sumBuild(), { id: 't_work' }), SUM_CHECKS, 'G2–G8, stage 0', /Р21 \[t_work:\d+ · targetD 700\]: a text kind of Р21 without params\.wrap/);
  });

  it('mustSee: a named boundary case that never comes up', () => {
    rejects(SUM, { ...SUM_CHECKS, mustSee: { 'two nines': (item) => item.params['a'] === 9 && item.params['b'] === 9 } }, 'samples', /mustSee \[m_addsub\]: .*never came up: two nines/);
  });

  it('Р3: a stage at another stage\'s target, a listed stage that never comes up, a stage that comes up unlisted', () => {
    const wrongTarget: PatternChecks = { ...SUM_CHECKS, stages: [...SUM_CHECKS.stages, { stage: 3, target: 1000 }] };
    rejects(SUM, wrongTarget, 'G2–G8, stage 3', /Р3 \[m_addsub:\d+ · targetD 1000\]: stage 2 is not among the stages checks\.stages lists for this target \(3\)/);
    const never: PatternChecks = { ...SUM_CHECKS, stages: [...SUM_CHECKS.stages, { stage: 1, target: 1000 }, { stage: 2, target: 1000 }] };
    rejects(SUM, never, 'G2–G8, stage 1 at targetD 1000', /Р3 \[m_addsub\]: stage 1 never came up at targetD 1000 \(came up: 2\)/);
    rejects(SUM, { ...SUM_CHECKS, stages: SUM_CHECKS.stages.slice(0, 2) }, 'G2–G8 and', /Р3 \[m_addsub:.*stage 2 is not among the stages checks\.stages lists for this target \(0, 1\)/);
  });

  it('G7: a choice at 290 characters passes with promptLimit 290; at 291 it fails, and at 290 without it', () => {
    const task = withToy(AT_290, () => generateTask('m_mul', 1, 1000));
    expect(task.prompt.kind === 'choice' ? [task.prompt.stem, ...task.prompt.context].join(' ').length : 0).toBe(290);
    passes(AT_290, { ...BIGGER_CHECKS, promptLimit: 290 }, 'G2–G8, stage 0');
    rejects(AT_291, { ...BIGGER_CHECKS, promptLimit: 290 }, 'G2–G8, stage 0', /G7 \[m_mul:.*the stem with its context is longer than 290 \(291\)/);
    rejects(AT_290, BIGGER_CHECKS, 'G2–G8, stage 0', /G7 \[m_mul:.*the stem with its context is longer than 240 \(290\)/);
    for (const promptLimit of [239, 401, 250.5]) expect(() => patternCases('m_addsub', { ...SUM_CHECKS, promptLimit })).toThrow(/promptLimit/);
  });

  it('G7 (round 2): «58 - 27», «23 x 4»', () => {
    rejects(SPACED_MINUS, SUM_CHECKS, 'G2–G8, stage 1', /G7 \[m_mul:.*spaced hyphen/);
    rejects(LATIN_TIMES, SUM_CHECKS, 'G2–G8, stage 1', /G7 \[m_mul:.*«x» or «\*» between numbers/);
  });

  it('G6: «N % от M» in a solution is checked; a wrong one fails', () => {
    passes(PERCENT_STEP(false), SUM_CHECKS, 'G2–G8, stage 1');
    rejects(PERCENT_STEP(true), SUM_CHECKS, 'G2–G8, stage 1', /G6 \[m_mul:\d+ · targetD 800\]: a false equality «20 % от \d+ = \d+ г» in «Соли: /);
  });

  it('G7: an expression line over 240 with an empty text', () => {
    rejects(LONG_EXPRESSION, { ...SUM_CHECKS, unlisted: ['1'] }, 'G2–G8, stage 0', /G7 \[m_mul:.*longer than 240 \(249\)/);
  });

  it('G6: a wrong intermediate step in the solution', () => {
    rejects(WRONG_STEP, SUM_CHECKS, 'G2–G8, stage 1', /G6 \[m_mul:\d+ · targetD 800\]: a false equality «\d*3 \+ \d+ = \d+»/);
  });

  it('G5: two options of one value beside an option that is a word', () => {
    rejects(HALVES, BIGGER_CHECKS, 'G2–G8, stage 0', /G5 \[m_mul:.*same value/);
  });

  it('G2: a reference that throws is tagged in the stage case', () => {
    rejects(ECHO, { ...ECHO_CHECKS, drawnAnswer: ['total'] }, 'G2–G8, stage 0', /G2 \[m_mul:\d+ · targetD 700\]: the reference threw: params\.total is not a number \(keys hidden by drawnAnswer: total\)/);
  });

  it('G2: a string param that holds the shown answer; a numeric param that is a changing choice key', () => {
    rejects(SHOWN_ECHO, SUM_CHECKS, 'samples', /G2 \[m_mul\]: .*kind sum: params\.total equal the answer/);
    passes(SHOWN_ECHO, { ...SUM_CHECKS, drawnAnswer: ['total'] }, 'samples');
    rejects(KEY_ECHO, BIGGER_CHECKS, 'samples', /G2 \[m_mul\]: .*kind bigger: params\.right equal the answer/);
    // The bigger number stands first in the original order: the key is always 0, and so is params.first.
    passes(STILL_KEY, { ...BIGGER_CHECKS, reference: { bigger: () => ({ key: 0 }) } }, 'samples');
  });

  it('G1: fewer than 30 different tasks in the sample of an entry of checks.stages need smallStage, with that count', () => {
    const lowShare: PatternChecks = { ...SUM_CHECKS, stageMinDistinct: { 1: 0.85 } };
    rejects(STAGE_TEN, lowShare, 'G2–G8, stage 1', /G1 \[m_mul\]: stage 1 at targetD 800: only 10 different tasks of stage 1 in its sample, fewer than 30; a short table declares smallStage: \{ 1: 10 \}/);
    passes(STAGE_TEN, { ...lowShare, smallStage: { 1: 10 } }, 'G2–G8, stage 1');
    rejects(STAGE_TEN, { ...lowShare, smallStage: { 1: 12 } }, 'G2–G8, stage 1', /G1 \[m_mul\]: stage 1 at targetD 800: 10 different tasks of stage 1 in its sample, smallStage says 12/);
    rejects(SUM, { ...SUM_CHECKS, smallStage: { 0: 20 } }, 'G2–G8, stage 0', /G1 \[m_addsub\]: stage 0 at targetD 700: 56 different tasks of stage 0 in its sample, smallStage says 20/);
    // Eight tasks near the target, thirty others further up the band: the sample of the entry counts the eight alone.
    rejects(NEAR_EIGHT, lowShare, 'G2–G8, stage 1', /G1 \[m_mul\]: stage 1 at targetD 800: only 8 different tasks/);
    passes(NEAR_EIGHT, { ...lowShare, smallStage: { 1: 8 } }, 'G2–G8, stage 1');
    passes(NEAR_EIGHT, { ...lowShare, smallStage: { 1: 8 } }, 'samples');
    // A stage listed at two targets is declared per target.
    const twice: PatternChecks = { ...lowShare, stages: [...SUM_CHECKS.stages, { stage: 1, target: 820 }] };
    expect(() => patternCases('m_addsub', { ...twice, smallStage: { 1: 8 } })).toThrow(/smallStage «1» names no entry of checks\.stages \(keys: 0, 1@800, 2, 1@820\)/);
    passes(NEAR_EIGHT, { ...twice, smallStage: { '1@800': 8 } }, 'G2–G8, stage 1 at targetD 800');
    passes(NEAR_EIGHT, { ...twice, smallStage: { '1@800': 8 } }, 'G2–G8, stage 1 at targetD 820');
    rejects(NEAR_EIGHT, { ...twice, smallStage: { '1@800': 8, '1@820': 5 } }, 'G2–G8, stage 1 at targetD 820', /G1 \[m_mul\]: stage 1 at targetD 820: 30 different tasks of stage 1 in its sample, smallStage says 5/);
    rejects(NEAR_EIGHT, twice, 'G2–G8, stage 1 at targetD 800', /stage 1 at targetD 800: only 8 different tasks .* smallStage: \{ '1@800': 8 \}/);
    expect(() => patternCases('m_addsub', { ...SUM_CHECKS, smallStage: { 0: 30 } })).toThrow(/smallStage 0: 30/);
    expect(() => patternCases('m_addsub', { ...SUM_CHECKS, smallStage: { 5: 3 } })).toThrow(/smallStage «5»/);
  });

  it('the listing: stages that share a target each get ten tasks of their own; LIST picks a pattern and a stage', () => {
    const before = process.env.LIST;
    const printed = (list: string, def: PatternDef, checks: PatternChecks): string => {
      const out: string[] = [];
      const write = vi.spyOn(process.stdout, 'write').mockImplementation((s: string | Uint8Array) => {
        out.push(String(s));
        return true;
      });
      try {
        process.env.LIST = list;
        withToy(def, () => {
          for (const c of patternCases(def.id as TaskPatternId, checks)) if (c.name.startsWith('listing')) c.run();
        });
      } finally {
        write.mockRestore();
        if (before === undefined) delete process.env.LIST;
        else process.env.LIST = before;
      }
      return out.join('');
    };
    const all = printed('1', SHARED, SHARED_CHECKS);
    const blocks = all.split(/ступень \d+, targetD \d+:\n/).slice(1);
    expect(blocks).toHaveLength(3);
    blocks.forEach((block, stage) => {
      const heads = block.split('\n').filter((l) => l.startsWith('['));
      expect(heads).toHaveLength(10);
      for (const head of heads) expect(head).toContain(`[m_mul · ${String(stage)} · `);
    });
    const two = printed('m_mul:2', SHARED, SHARED_CHECKS);
    expect(two).toContain('ступень 2, targetD 800:');
    expect(two).not.toContain('ступень 1,');
    expect(printed(':0', SHARED, SHARED_CHECKS)).toContain('ступень 0, targetD 700:');
    expect(printed('m_mul', SHARED, SHARED_CHECKS).match(/ступень/g)).toHaveLength(3);
    expect(printed('m_div', SHARED, SHARED_CHECKS)).toBe('');
    for (const list of ['true', 'yes', 'TRUE']) expect(printed(list, SHARED, SHARED_CHECKS).match(/ступень/g), list).toHaveLength(3);
  });

  it('the listing: the seed on each line, NBSP as «␣», the notes and the grid of a column', () => {
    const before = process.env.LIST;
    const out: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((s: string | Uint8Array) => {
      out.push(String(s));
      return true;
    });
    try {
      process.env.LIST = '1';
      for (const [def, checks] of [[SUM, SUM_CHECKS], [COLUMN, COLUMN_CHECKS]] as const) runCase(def, checks, 'listing');
    } finally {
      write.mockRestore();
      if (before === undefined) delete process.env.LIST;
      else process.env.LIST = before;
    }
    const text = out.join('');
    expect(text).toContain('[m_addsub · 0 · 700 · 8 с · seed 1] ');
    expect(text).toContain('[m_addsub · 2 · 920 · 12 с · seed 2] ');
    expect(text).toMatch(/→ \d+␣\d{3}␣руб\. ｜/);
    expect(text).not.toContain(NBSP);
    expect(text).toContain('[w_mul · 0 · 1000 · 60 с · seed 1] Умножь в столбик. / ');
    expect(text).toContain('      (Умножь единицы, потом десятки.)');
    expect(text).toContain('×');
    expect(text).toContain('────────────');
  });
});
