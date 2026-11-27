/**
 * The kit's own tests (tests/kit, task L2b): toy patterns stand in for registry entries, the good ones pass every check
 * of describePattern, and for each check G1–G10 a deliberately broken toy shows that the check rejects it.
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { fAdd, fCmp, fDiv, fEq, fMul, fSub, frac } from '../../../tests/kit/bigFrac';
import type { Params, PatternChecks } from '../../../tests/kit/patternKit';
import type { Rng } from '../../engine/rng';
import { NBSP } from '../../engine/text';
import { patternOwner, type PatternId } from '../../engine/types';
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

function toy(id: TaskPatternId, build: Build, o: Partial<PatternDef> = {}): PatternDef {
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
    for (const x of [a, b]) {
      expect(x).toBeGreaterThanOrEqual(row.lo);
      expect(x).toBeLessThanOrEqual(row.hi);
    }
    expect(a).not.toBe(b);
    expect(item.answer).toMatchObject({ kind: 'number', unitLabel: stage === 2 ? 'руб.' : null });
  },
  difficulty: (p) => [700, 800, 900][num(p, 'stage')] as number + (carries(num(p, 'a'), num(p, 'b')) ? 20 : 0),
  limitMs: (p) => [8_000, 10_000, 12_000][num(p, 'stage')] as number,
};

const SUM = toy('m_addsub', sumBuild());

// ---------------------------------------------------------------------------------------------------------------
// Toy «какое число больше» (choice), toy «сколько пар совпадает» (pairs), toy «ошибка в ряду» (series).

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
    expect(item.prompt.kind).toBe('choice');
    expect(num(item.params, 'a')).not.toBe(num(item.params, 'b'));
  },
  difficulty: () => 1000,
  limitMs: () => 10_000,
};
const BIGGER = toy('l_cat', biggerBuild(false), { title: 'большее число', tipName: 'на сравнение чисел', advice: 'Сравни сначала десятки.', dMin: 1000, dMax: 1000 });

const PAIR: Noun = { one: 'пара', few: 'пары', many: 'пар' };
const pairsBuild: Build = (rng) => {
  const rows: Array<readonly [string, string]> = [];
  const params: Record<string, number | string> = { kind: 'same', stage: 0 };
  for (let i = 0; i < 4; i++) {
    const left = String(rng.int(1000, 9998));
    const right = rng.int(0, 1) === 0 ? left : left.slice(0, 3) + String((Number(left.slice(3)) + 1) % 10);
    rows.push([left, right]);
    params[`left${String(i)}`] = left;
    params[`right${String(i)}`] = right;
  }
  // One number in two pairs would be a second chance to spot the same difference.
  if (new Set(rows.map(([left]) => left)).size < rows.length) return null;
  const same = rows.filter(([l, r]) => l === r).length;
  const answer = numberAnswer(rat(same));
  return {
    difficulty: 850,
    prompt: { kind: 'pairs', stem: 'В скольких парах числа совпадают полностью?', rows },
    answer,
    solution: [same === 0 ? 'Одинаковых пар нет.' : `Совпадают полностью ${count(same, PAIR)}.`, answerLine(answer)],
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
    expect(item.prompt.kind).toBe('pairs');
  },
  difficulty: () => 850,
  limitMs: () => 20_000,
  solutionLines: [2, 3],
};
const PAIRS = toy('d_numbers', pairsBuild, { title: 'сверка чисел', tipName: 'на сверку чисел', advice: 'Сверяй числа по три цифры.', dMin: 850, dMax: 850 });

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
    params: { kind: 'arith', stage: 0, a, step, place, delta },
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
};
const SERIES = toy('s_replace', seriesBuild, { title: 'ошибка в ряду', tipName: 'на ошибку в ряду', advice: 'Найди правило по большинству чисел.', dMin: 1100, dMax: 1100 });

/** D is 700 or 1000 whatever the target: for targets between 850 and 950 no candidate is in the window. */
const GAPPY = toy(
  't_price',
  (rng) => {
    const stage = rng.int(0, 1);
    const [a, b] = [rng.int(2, 9), rng.int(2, 9)];
    return a === b ? null : { ...sumDraft(0, a, b), difficulty: stage === 0 ? 700 : 1000, params: { kind: 'sum', stage, a, b } };
  },
  { dMin: 700, dMax: 1000 },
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

// ---------------------------------------------------------------------------------------------------------------
// Broken toys, one or more per check.

let calls = 0;
/** G1: hidden state — every other call adds one to the first number. */
const IMPURE = toy(
  'm_mul',
  twist(sumBuild(), (draft) => {
    calls += 1;
    const [a, b, stage] = [num(draft.params, 'a') + (calls % 2), num(draft.params, 'b'), num(draft.params, 'stage')];
    return a === b ? null : sumDraft(stage, a, b);
  }),
);
/** G1: the same task for every seed. */
const FIXED = toy('m_div', () => sumDraft(1, 23, 45), { dMin: 800, dMax: 800 });
/** G1: ten tasks in all. */
const TEN_TASKS = toy('m_chain', (rng) => sumDraft(1, 20, rng.int(30, 39)), { dMin: 800, dMax: 800 });
const ONE_STAGE: PatternChecks = { ...SUM_CHECKS, stages: [{ stage: 1, target: 800 }] };
/** G2: the answer is one more than the sum. */
const OFF_BY_ONE = toy(
  'm_fact',
  twist(sumBuild(), (draft) => {
    const answer = numberAnswer(rat(num(draft.params, 'a') + num(draft.params, 'b') + 1));
    return { ...draft, answer, solution: [draft.solution[0] as string, answerLine(answer)] };
  }),
);
/** G3: the numbers of stage 1 may leave its range. */
const SLIP = toy('m_fracof', sumBuild(ROWS.map((r, i) => (i === 1 ? { ...r, hi: r.hi + 20 } : r))));
/** G4: D in fives. */
const FIVES = toy('w_mul', twist(sumBuild(), (draft) => ({ ...draft, difficulty: draft.difficulty + 5 })));
const FIVES_CHECKS: PatternChecks = { ...SUM_CHECKS, difficulty: (p) => SUM_CHECKS.difficulty(p) + 5 };
/** G4: D not by the formula of the checks. */
const OFF_FORMULA = toy('w_muldec', twist(sumBuild(), (draft) => ({ ...draft, difficulty: draft.difficulty + 10 })));
/** G4: generateTask runs another build than the registry entry (one extra draw first): another task is taken. */
const SHIFTED = toy(
  'w_div',
  (rng, targetD) => {
    rng.next();
    return sumBuild()(rng, targetD);
  },
);
const SHIFTED_ENTRY = toy('w_div', sumBuild());
/** G4: D above dMax. */
const NARROW = toy('w_divdec', sumBuild(), { dMax: 900 });
/** G4: the time is not the stage's. */
const SLOW = toy('w_mixed', twist(sumBuild(), (draft) => ({ ...draft, baseLimitMs: draft.baseLimitMs + 1000 })));
/** G5: two equal options. */
const TWINS = toy('p_of', biggerBuild(true), { dMin: 1000, dMax: 1000 });
/** G6: «Ответ — …» instead of the answer line. */
const BAD_LAST = toy('p_whole', twist(sumBuild(), (draft) => ({ ...draft, solution: [draft.solution[0] as string, `Ответ — ${showSum(draft)}.`] })));
/** G6: a line of 95 characters. */
const LONG_LINE = toy('p_what', twist(sumBuild(), (draft) => ({ ...draft, solution: [`Сложи по разрядам: ${'и '.repeat(36)}всё.`, ...draft.solution.slice(1)] })));
/** G6: five lines. */
const FIVE_LINES = toy('p_change', twist(sumBuild(), (draft) => ({ ...draft, solution: ['Раз.', 'Два.', 'Три.', 'Четыре.', ...draft.solution.slice(1)] })));
/** G6: the shown answer (14 digits) does not read back. */
const HUGE: AnswerSpec = { kind: 'number', value: { n: 1234567, d: 1234568 }, forms: ['fraction'], reduced: false, display: 'fraction', places: null, unitLabel: null };
const UNREADABLE = toy('p_discount', twist(sumBuild(), (draft) => ({ ...draft, answer: HUGE, solution: [draft.solution[0] as string, answerLine(HUGE)], params: { ...draft.params, kind: 'huge' } })));
const HUGE_CHECKS: PatternChecks = { ...SUM_CHECKS, reference: { ...SUM_CHECKS.reference, huge: () => frac(1234567, 1234568) } };
/** G7: a sentence that starts with a number. */
const DIGIT_FIRST = toy('p_reverse', twist(sumBuild(), (draft) => ({ ...draft, prompt: textPrompt(`${String(draft.params['a'])} и ещё одно число сложи.`, ['…']) })));
/** G7: «часов» after every number, «1 часов» and «21 часов» too. */
const HOURS = toy(
  'p_twice',
  twist(sumBuild(ROWS.map((r, i) => (i === 1 ? { ...r, lo: 1, hi: 30 } : r))), (draft) => ({
    ...draft,
    prompt: textPrompt(`Работа заняла ${String(draft.params['a'])} часов, отдых — ${String(draft.params['b'])} часов. Сколько всего?`),
  })),
);
const HOURS_CHECKS: PatternChecks = { ...SUM_CHECKS, conditions: () => undefined };
/** G8: shown as a decimal, while only fractions are accepted. */
const HALF: AnswerSpec = { kind: 'number', value: { n: 5, d: 2 }, forms: ['integer', 'fraction', 'mixed'], reduced: true, display: 'decimal', places: null, unitLabel: null };
const DECIMAL_SHOWN = toy('p_direct', twist(sumBuild(), (draft) => ({ ...draft, answer: HALF, solution: [draft.solution[0] as string, answerLine(HALF)], params: { ...draft.params, kind: 'half' } })));
const HALF_CHECKS: PatternChecks = { ...SUM_CHECKS, reference: { ...SUM_CHECKS.reference, half: () => frac(5, 2) } };
/** G9: nothing is accepted above 1500. */
const NARROW_ROAD = toy('p_inverse', twist(sumBuild(), (draft, _rng, targetD) => (targetD > 1500 ? null : draft)));
/** G10: advice without the final dot. */
const NO_DOT = toy('p_rate', sumBuild(), { advice: 'Складывай по разрядам' });
/** Stages: stage 3 is listed, but the toy has none. */
const STAGE_THREE: PatternChecks = { ...SUM_CHECKS, stages: [...SUM_CHECKS.stages, { stage: 3, target: 1000 }] };
/** Stages: stage 2 comes up but is not listed. */
const TWO_LISTED: PatternChecks = { ...SUM_CHECKS, stages: SUM_CHECKS.stages.slice(0, 2) };
/** Kinds: a reference for a kind that never comes up. */
const EXTRA_KIND: PatternChecks = { ...SUM_CHECKS, reference: { ...SUM_CHECKS.reference, difference: (p) => fSub(frac(num(p, 'a')), frac(num(p, 'b'))) } };

function showSum(draft: TaskDraft): string {
  return String(num(draft.params, 'a') + num(draft.params, 'b'));
}

const TOYS: Readonly<Partial<Record<TaskPatternId, PatternDef>>> = {
  m_addsub: SUM,
  t_price: GAPPY,
  l_cat: BIGGER,
  d_numbers: PAIRS,
  s_replace: SERIES,
  m_mul: IMPURE,
  m_div: FIXED,
  m_chain: TEN_TASKS,
  m_fact: OFF_BY_ONE,
  m_fracof: SLIP,
  w_mul: FIVES,
  w_muldec: OFF_FORMULA,
  w_div: SHIFTED_ENTRY,
  w_divdec: NARROW,
  w_mixed: SLOW,
  p_of: TWINS,
  p_whole: BAD_LAST,
  p_what: LONG_LINE,
  p_change: FIVE_LINES,
  p_discount: UNREADABLE,
  p_reverse: DIGIT_FIRST,
  p_twice: HOURS,
  p_direct: DECIMAL_SHOWN,
  p_inverse: NARROW_ROAD,
  p_rate: NO_DOT,
  k_fact: toy('k_fact', sumBuild(), { title: 'вопрос на знания', tipName: '', advice: '' }),
};
/** generateTask runs these instead of the registry entry (a registry out of step with the definition the kit reads). */
const RUN_INSTEAD: Readonly<Partial<Record<PatternId, PatternDef>>> = { w_div: SHIFTED };

// The kit reads PATTERNS and generateTask reads definitionOf: both see the toys in this file only.
vi.doMock('./registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('./registry')>();
  const patterns = { ...real.PATTERNS, ...TOYS };
  const definitions: Readonly<Partial<Record<PatternId, PatternDef>>> = patterns;
  return { ...real, PATTERNS: patterns, definitionOf: (p: PatternId) => RUN_INSTEAD[p] ?? definitions[p] };
});
const { checkItem, describePattern, patternCases } = await import('../../../tests/kit/patternKit');
const { generateTask } = await import('./select');

/** Runs the case of describePattern whose name starts with `prefix`. */
function runCase(id: TaskPatternId, checks: PatternChecks, prefix: string): void {
  const found = patternCases(id, checks).find((c) => c.name.startsWith(prefix));
  if (found === undefined) throw new Error(`no case «${prefix}»`);
  found.run();
}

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
  const withText = (text: string): TaskItem => ({ ...money, prompt: textPrompt(text) });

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

  it('G5: equal options and an order that is not a permutation', () => {
    const choice = generateTask('l_cat', 3, 1000);
    const twins = { ...choice, prompt: { ...choice.prompt, options: ['12', '12'] } } as TaskItem;
    expect(() => {
      checkItem(BIGGER, twins, BIGGER_CHECKS);
    }).toThrow(/^G5 \[.*twice/);
    const order = { ...choice, prompt: { ...choice.prompt, order: [1, 1] } } as TaskItem;
    expect(() => {
      checkItem(BIGGER, order, BIGGER_CHECKS);
    }).toThrow(/^G5 \[/);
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

  it('G7: a sentence that starts with a number, a double space, «undefined», «NaN», a space before a comma, over 240', () => {
    expect(check(withText('Сложи два числа. 12 из них — рубли.'))).toThrow(/^G7 \[.*starts with a number/);
    expect(check(withText('5430 и 7070 — сколько вместе?'))).toThrow(/^G7 \[.*starts with a number/);
    expect(check(withText('Сложи  два числа.'))).toThrow(/^G7 \[.*double space/);
    expect(check(withText('Сложи undefined и 7070.'))).toThrow(/^G7 \[.*undefined/);
    expect(check(withText('Сложи NaN и 7070.'))).toThrow(/^G7 \[.*NaN/);
    expect(check(withText('Сложи 5430 , 7070.'))).toThrow(/^G7 \[.*space before/);
    expect(check(withText('Сложи 5430 и 7070 .'))).toThrow(/^G7 \[.*space before/);
    expect(check(withText(`Сложи ${'много '.repeat(50)}чисел.`))).toThrow(/^G7 \[.*240/);
    expect(check({ ...money, prompt: textPrompt('', []) })).toThrow(/^G7 \[.*nothing/);
  });

  it('G7: a number and a noun that cannot agree in any case', () => {
    for (const text of ['Работа заняла 1 часов.', 'Работа заняла 21 часов.', 'Работа заняла 5 часа.', 'Работа заняла 3 час.', 'Работа заняла 1,5 часов.', 'Работа заняла 33 1/3 процентов.', `Купили 12${NBSP}500 рубль.`]) {
      expect(check(withText(text)), text).toThrow(/^G7 \[.*agree/);
    }
    // Genitive after «от», «из»: correct Russian, never flagged.
    for (const text of ['Работа заняла 1 час.', 'Каждая из 3 частей.', 'От 1 часа до 5 часов.', 'Прошло 1,5 часа.', 'Это 33 1/3 процента.', `Купили 12${NBSP}500 рублей.`, 'Прошло 2 часа.']) {
      expect(check(withText(text)), text).not.toThrow();
    }
  });

  it('G8: the encoded answer is not accepted', () => {
    const half = { ...plain, answer: HALF, solution: [plain.solution[0] as string, answerLine(HALF)], params: { ...plain.params, kind: 'half' } };
    expect(check(half, HALF_CHECKS)).toThrow(/^G8 \[.*hint form_fraction/);
  });

  it('G6: a shown answer that does not read back', () => {
    const huge = { ...plain, answer: HUGE, solution: [plain.solution[0] as string, answerLine(HUGE)], params: { ...plain.params, kind: 'huge' } };
    expect(check(huge, HUGE_CHECKS)).toThrow(/^G6 \[.*does not read back/);
  });

  it('Р5: a unit outside UNIT_LABELS', () => {
    expect(UNIT_LABELS).not.toContain('рублей');
    const answer = { ...money.answer, unitLabel: 'рублей' } as AnswerSpec;
    expect(check({ ...money, answer })).toThrow(/^Р5 \[.*«рублей»/);
  });

  it('Р4: params without kind or stage', () => {
    const without = (key: string): Params => Object.fromEntries(Object.entries(money.params).filter(([k]) => k !== key));
    expect(check({ ...money, params: without('kind') })).toThrow(/^Р4 \[.*kind/);
    expect(check({ ...money, params: without('stage') })).toThrow(/^Р4 \[.*stage/);
    expect(check({ ...money, params: { ...money.params, stage: 1.5 } })).toThrow(/^Р4 \[.*stage/);
    expect(check({ ...money, params: { ...money.params, a: Number.NaN } })).toThrow(/^Р4 \[.*params\.a/);
  });

  it('task: the fields generateTask fills, and a column outside «Счёт на бумаге»', () => {
    expect(check({ ...money, pattern: 'm_mul' })).toThrow(/^task \[/);
    expect(check({ ...money, id: 'm_addsub:8' })).toThrow(/^task \[/);
    const column = { kind: 'multiplication', rows: 1, cols: 1, cells: [], rules: [], corner: null, notes: [] } as const;
    expect(check({ ...money, column })).toThrow(/^task \[.*column/);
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

  it('the G4 choice agrees with generateTask when no candidate is in the window and the closest one is taken', () => {
    // At 900 the window is [750; 950]: neither 700 nor 1000 is in it, and 1000 is closer.
    expect(generateTask('t_price', 1, 900).difficulty).toBe(1000);
    expect(() => {
      runCase('t_price', GAPPY_CHECKS, 'G2–G8 and');
    }).not.toThrow();
  });
});

describe('describePattern rejects a broken toy', () => {
  it('registers G1, a case per stage, the range, the kinds, G9 and G10 (and the listing only with LIST)', () => {
    const names = patternCases('m_addsub', SUM_CHECKS).map((c) => c.name);
    expect(names.filter((n) => !n.startsWith('listing'))).toEqual([
      'G1: equal tasks for equal seeds; different seeds, different tasks in ≥ 0.95 of 1000 pairs',
      'G2–G8, stage 0 at targetD 700: 1000 tasks, the stage comes up',
      'G2–G8, stage 1 at targetD 800: 1000 tasks, the stage comes up',
      'G2–G8, stage 2 at targetD 900: 1000 tasks, the stage comes up',
      'G2–G8 and the G4 choice: 1000 targets in [dMin; dMax]',
      'G2: every reference kind comes up',
      'G9: a candidate in the first 200 attempts, targetD 600…1800 by 50, seeds 1…40',
      'G10: names for the advice',
    ]);
  });

  it('G1: hidden state, one task for every seed, ten tasks in all', () => {
    expect(() => {
      runCase('m_mul', SUM_CHECKS, 'G1:');
    }).toThrow(/G1 \[m_mul:\d+ · targetD \d+\]: the same seed and target gave another task/);
    expect(() => {
      runCase('m_div', ONE_STAGE, 'G1:');
    }).toThrow(/G1 \[m_div\]: different seeds gave different tasks in 0 of 1000 pairs/);
    expect(() => {
      runCase('m_chain', ONE_STAGE, 'G1:');
    }).toThrow(/G1 \[m_chain\]: .* below 0\.95/);
    expect(() => {
      runCase('m_chain', { ...ONE_STAGE, minDistinct: 0.85 }, 'G1:');
    }).not.toThrow();
  });

  it('Р10: minDistinct below 0.80 or above 1, and a bad solutionLines, at registration', () => {
    expect(() => patternCases('m_chain', { ...ONE_STAGE, minDistinct: 0.79 })).toThrow(/Р10/);
    expect(() => patternCases('m_chain', { ...ONE_STAGE, minDistinct: 1.01 })).toThrow(/Р10/);
    expect(() => patternCases('m_chain', { ...ONE_STAGE, solutionLines: [3, 2] })).toThrow(/solutionLines/);
    expect(() => patternCases('m_chain', { ...ONE_STAGE, stages: [] })).toThrow(/stages/);
  });

  it('G2: an answer one more than the sum, in the stage cases and in the range', () => {
    expect(() => {
      runCase('m_fact', SUM_CHECKS, 'G2–G8, stage 1');
    }).toThrow(/G2 \[m_fact:\d+ · targetD 800\]/);
    expect(() => {
      runCase('m_fact', SUM_CHECKS, 'G2–G8 and');
    }).toThrow(/G2 \[m_fact:/);
  });

  it('G2: a reference kind that never comes up', () => {
    expect(() => {
      runCase('m_addsub', EXTRA_KIND, 'G2: every');
    }).toThrow(/G2 \[m_addsub\]: .*difference/);
  });

  it('G3: a number outside its stage range', () => {
    expect(() => {
      runCase('m_fracof', SUM_CHECKS, 'G2–G8, stage 1');
    }).toThrow(/G3\/G5 \[m_fracof:/);
  });

  it('G4: D in fives, D not by the formula, D above dMax, another time, another choice than the rule', () => {
    expect(() => {
      runCase('w_mul', FIVES_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G4 \[w_mul:.*not a multiple of 10/);
    expect(() => {
      runCase('w_muldec', SUM_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G4 \[w_muldec:.*is not/);
    expect(() => {
      runCase('w_divdec', SUM_CHECKS, 'G2–G8, stage 2');
    }).toThrow(/G4 \[w_divdec:.*outside \[700; 900\]/);
    expect(() => {
      runCase('w_mixed', SUM_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G4 \[w_mixed:.*9000/);
    expect(() => {
      runCase('w_div', SUM_CHECKS, 'G2–G8 and');
    }).toThrow(/G4 \[w_div:\d+ · targetD \d+\]: not the attempt the rule names/);
  });

  it('G5: two equal options', () => {
    expect(() => {
      runCase('p_of', BIGGER_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G5 \[p_of:/);
  });

  it('G6: another last line, a long line, five lines, a shown answer that does not read back', () => {
    expect(() => {
      runCase('p_whole', SUM_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G6 \[p_whole:.*answerLine/);
    expect(() => {
      runCase('p_what', SUM_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G6 \[p_what:.*90/);
    expect(() => {
      runCase('p_change', SUM_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G6 \[p_change:.*5 lines/);
    expect(() => {
      runCase('p_discount', HUGE_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G6 \[p_discount:.*does not read back/);
  });

  it('G7: a sentence that starts with a number, «1 часов»', () => {
    expect(() => {
      runCase('p_reverse', SUM_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G7 \[p_reverse:.*starts with a number/);
    expect(() => {
      runCase('p_twice', HOURS_CHECKS, 'G2–G8, stage 1');
    }).toThrow(/G7 \[p_twice:.*agree/);
  });

  it('G8: the encoded answer is not accepted', () => {
    expect(() => {
      runCase('p_direct', HALF_CHECKS, 'G2–G8, stage 0');
    }).toThrow(/G8 \[p_direct:/);
  });

  it('G9: no candidate above 1500', () => {
    expect(() => {
      runCase('p_inverse', SUM_CHECKS, 'G9:');
    }).toThrow(/G9 \[p_inverse\]: no candidate in the first 200 attempts for 240 of 1000: targetD 1550, seed 1;/);
  });

  it('G10: advice without the final dot; k_fact needs a title and no tip', () => {
    expect(() => {
      runCase('p_rate', SUM_CHECKS, 'G10:');
    }).toThrow(/G10 \[p_rate\]: .*dot/);
    expect(() => {
      runCase('k_fact', SUM_CHECKS, 'G10:');
    }).not.toThrow();
  });

  it('stages: a listed stage that never comes up, a stage that comes up unlisted', () => {
    expect(() => {
      runCase('m_addsub', STAGE_THREE, 'G2–G8, stage 3');
    }).toThrow(/stage 3 never came up/);
    expect(() => {
      runCase('m_addsub', TWO_LISTED, 'G2–G8 and');
    }).toThrow(/stage 2 is not in checks\.stages/);
  });
});
