import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fAdd, fDiv, fEq, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { parseNumber } from '../tasks/answer';
import { generateTask } from '../tasks/select';
import type { Rational, TaskItem } from '../tasks/types';
import { DEFS, REPLACE_D_MAX, REPLACE_QUESTION, soleRepair } from './replace';

const RUNS = { numRuns: 1000 };

function num(p: Params, key: string): number {
  const v = p[key];
  if (typeof v !== 'number') throw new Error(`params.${key} is not a number`);
  return v;
}

const pow = (x: Frac, k: number): Frac => Array.from({ length: k }, () => x).reduce(fMul, frac(1));

// ---------------------------------------------------------------------------------------------------------------
// The test's own exhaustive check (G5), on BigInt fractions: the four classes of the table of §2.11 — an arithmetic
// progression, a repeating triple, fractions 1/n with denominators in an arithmetic progression, a geometric
// progression or a series with second differences — and the two rejection-only classes the user trains elsewhere
// (L-R30): steps repeating in a cycle of two and t_i = t_{i−1} + k·t_{i−2} + c with k ∈ {1, 2} and any c; all with
// any rational parameters.

interface Pt {
  i: number;
  v: Frac;
}
/** A rule of a class that fits the points: its value at an index; null where it fixes no value (any or none would do). */
type Fitted = (i: number) => Frac | null;
type RuleClass = (pts: readonly Pt[]) => Fitted | null;

/** A polynomial of degree ≤ k by Newton's divided differences: it fits when the differences of order k + 1 are zero. */
function polynomial(k: number): RuleClass {
  return (pts) => {
    const xs = pts.map((p) => p.i);
    let column = pts.map((p) => p.v);
    const coefficients: Frac[] = [column[0] as Frac];
    for (let order = 1; order < pts.length; order++) {
      const prev = column;
      column = prev.slice(1).map((v, m) => fDiv(fSub(v, prev[m] as Frac), frac((xs[m + order] as number) - (xs[m] as number))));
      if (order <= k) coefficients.push(column[0] as Frac);
      else if (column.some((v) => v.n !== 0n)) return null;
    }
    return (i) => {
      let sum = frac(0);
      let product = frac(1);
      coefficients.forEach((c, m) => {
        sum = fAdd(sum, fMul(c, product));
        product = fMul(product, frac(i - (xs[m] as number)));
      });
      return sum;
    };
  };
}

/** v_i = v_anchor · r^(i − anchor): r from the last two neighbouring points, checked on every pair of successive points. */
const geometric: RuleClass = (pts) => {
  if (pts.some((p) => p.v.n === 0n)) return null;
  const pairs = pts.slice(1).map((q, m) => [pts[m] as Pt, q] as const);
  const last = [...pairs].reverse().find(([p, q]) => q.i - p.i === 1);
  if (last === undefined) return null;
  const r = fDiv(last[1].v, last[0].v);
  const power = (k: number): Frac => (k >= 0 ? pow(r, k) : fDiv(frac(1), pow(r, -k)));
  if (!pairs.every(([p, q]) => fEq(q.v, fMul(p.v, power(q.i - p.i))))) return null;
  const anchor = last[1];
  return (i) => fMul(anchor.v, power(i - anchor.i));
};

/** 1/v is a polynomial of degree ≤ 1; at a pole the rule has no value. */
const reciprocal: RuleClass = (pts) => {
  if (pts.some((p) => p.v.n === 0n)) return null;
  const line = polynomial(1)(pts.map((p) => ({ i: p.i, v: fDiv(frac(1), p.v) })));
  if (line === null) return null;
  return (i) => {
    const w = line(i);
    return w === null || w.n === 0n ? null : fDiv(frac(1), w);
  };
};

/** Every three places the same value; a place without a known neighbour three apart takes any value. */
const triple: RuleClass = (pts) => {
  if (!pts.every((p) => pts.every((q) => (p.i - q.i) % 3 !== 0 || fEq(p.v, q.v)))) return null;
  return (i) => pts.find((p) => (p.i - i) % 3 === 0)?.v ?? null;
};

/**
 * Steps repeating in a cycle of two (L-R30): t_i − t_{i−2} is one number S, so each parity is an arithmetic series
 * that moves by S every two places; a place takes its value from a known term of its parity.
 */
const twoStepCycle: RuleClass = (pts) => {
  let s: Frac | null = null;
  for (const parity of [0, 1]) {
    const same = pts.filter((p) => p.i % 2 === parity);
    for (let m = 1; m < same.length; m++) {
      const [p, q] = [same[m - 1] as Pt, same[m] as Pt];
      const step = fDiv(fSub(q.v, p.v), frac((q.i - p.i) / 2));
      if (s === null) s = step;
      else if (!fEq(s, step)) return null;
    }
  }
  const S = s;
  if (S === null) return null;
  return (i) => {
    const p = pts.find((q) => (q.i - i) % 2 === 0);
    return p === undefined ? null : fAdd(p.v, fMul(S, frac((i - p.i) / 2)));
  };
};

/**
 * t_i = t_{i−1} + k·t_{i−2} + c with any c (L-R30), solved for the term that is missing: each i of the range gives
 * a·x + K = c, x the missing term (a its weight in that equation, 0 when it is not in it). A place just outside the
 * range is continued by the rule.
 */
function sumOfTwo(k: number): RuleClass {
  return (pts) => {
    const known = new Map(pts.map((p) => [p.i, p.v]));
    const idx = pts.map((p) => p.i);
    const [lo, hi] = [Math.min(...idx), Math.max(...idx)];
    const hole = Array.from({ length: hi - lo + 1 }, (_, m) => lo + m).find((i) => !known.has(i));
    const eqs = Array.from({ length: hi - lo - 1 }, (_, m) => lo + 2 + m).map((i) => {
      const parts: ReadonlyArray<readonly [number, number]> = [
        [i, 1],
        [i - 1, -1],
        [i - 2, -k],
      ];
      let a = 0;
      let K = frac(0);
      for (const [j, w] of parts) {
        const v = known.get(j);
        if (v === undefined) a += w;
        else K = fAdd(K, fMul(frac(w), v));
      }
      return { a, K };
    });
    let c: Frac | null = null;
    for (const e of eqs.filter((q) => q.a === 0)) {
      if (c !== null && !fEq(c, e.K)) return null;
      c = e.K;
    }
    const withX = eqs.filter((q) => q.a !== 0);
    let x: Frac | null = null;
    if (withX.length > 0) {
      const [e1, e2] = withX as [{ a: number; K: Frac }, ...{ a: number; K: Frac }[]];
      if (c === null) {
        if (e2 === undefined || e1.a === e2.a) return null;
        x = fDiv(fSub(e2.K, e1.K), frac(e1.a - e2.a));
        c = fAdd(fMul(frac(e1.a), x), e1.K);
      } else x = fDiv(fSub(c, e1.K), frac(e1.a));
      const [cc, xx] = [c, x];
      if (!withX.every((e) => fEq(fAdd(fMul(frac(e.a), xx), e.K), cc))) return null;
    }
    const C = c;
    if (C === null) return null;
    const value = (i: number): Frac => known.get(i) as Frac;
    return (i) => {
      if (i === hole) return x;
      if (i === hi + 1) return fAdd(fAdd(value(hi), fMul(frac(k), value(hi - 1))), C);
      if (i === lo - 1) return fDiv(fSub(fSub(value(lo + 1), value(lo)), C), frac(k));
      return known.get(i) ?? null;
    };
  };
}

const CLASSES: ReadonlyArray<readonly [string, RuleClass]> = [
  ['arithmetic', polynomial(1)],
  ['second differences', polynomial(2)],
  ['geometric', geometric],
  ['fractions 1/n', reciprocal],
  ['repeating triple', triple],
  // Rejection only (L-R30): rules the user trains in other kinds.
  ['steps in a cycle of two', twoStepCycle],
  ['sum of the two before', sumOfTwo(1)],
  ['previous plus twice the one before', sumOfTwo(2)],
];

interface Verdict {
  /** Classes with a rule that fits every shown term: then nothing in the series is wrong. */
  whole: string[];
  /** Place → the values (other than the shown one) that a rule fitting the other terms puts there. */
  places: Map<number, Frac[]>;
  /** Places where a rule fits the other terms but leaves the place open. */
  open: number[];
}

function solve(terms: readonly Frac[]): Verdict {
  const pts = terms.map((v, i) => ({ i, v }));
  const whole = CLASSES.filter(([, rule]) => rule(pts) !== null).map(([name]) => name);
  const places = new Map<number, Frac[]>();
  const open: number[] = [];
  terms.forEach((shown, j) => {
    const others = pts.filter((p) => p.i !== j);
    const values: Frac[] = [];
    for (const [, rule] of CLASSES) {
      const fitted = rule(others);
      if (fitted === null) continue;
      const v = fitted(j);
      if (v === null) open.push(j);
      else if (!fEq(v, shown) && !values.some((w) => fEq(w, v))) values.push(v);
    }
    if (values.length > 0) places.set(j, values);
  });
  return { whole, places, open };
}

/** The one place and the one value, or null when the series has none or more than one. */
function soleOf(v: Verdict): { index: number; value: Frac } | null {
  const [first, ...rest] = [...v.places];
  if (v.whole.length > 0 || v.open.length > 0 || first === undefined || rest.length > 0 || first[1].length !== 1) return null;
  return { index: first[0], value: first[1][0] as Frac };
}

const show = (v: Verdict): string =>
  `whole: ${v.whole.join(', ') || '—'}; open: ${v.open.join(', ') || '—'}; places: ${[...v.places].map(([j, xs]) => `${String(j + 1)} → ${xs.map((x) => (x.d === 1n ? String(x.n) : `${String(x.n)}/${String(x.d)}`)).join(' | ')}`).join('; ')}`;

const toFrac = (r: Rational): Frac => frac(r.n, r.d);
const toRational = (f: Frac): Rational => ({ n: Number(f.n), d: Number(f.d) });

// ---------------------------------------------------------------------------------------------------------------
// The table of §2.11, written anew

type Kind = 'arith' | 'period' | 'fraction' | 'geom' | 'second';
const LENGTH: Readonly<Record<Kind, number>> = { arith: 6, period: 9, fraction: 6, geom: 5, second: 6 };
const STAGE: Readonly<Record<Kind, number>> = { arith: 0, period: 1, fraction: 2, geom: 3, second: 3 };
const D = [1100, 1150, 1300, 1350];
const GEOM_R = [2, 3, 4, 5, -2, -3];
const ALL_FORMS = ['integer', 'decimal', 'fraction', 'mixed'];

const between = (x: number, lo: number, hi: number): boolean => Number.isInteger(x) && x >= lo && x <= hi;

/** The right terms by the rule params of the task (numbers; the fraction stage by its denominators). */
function rightTerms(kind: Kind, p: Params): number[] {
  const n = LENGTH[kind];
  const at = (f: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => f(i));
  switch (kind) {
    case 'arith':
      return at((i) => num(p, 'a') + i * num(p, 'd'));
    case 'period':
      return at((i) => num(p, ['x', 'y', 'z'][i % 3] as string));
    case 'fraction':
      return at((i) => num(p, 'first') + i * num(p, 'step'));
    case 'geom':
      return at((i) => num(p, 'a') * num(p, 'r') ** i);
    case 'second':
      return at((i) => num(p, 'a') + i * num(p, 'd0') + (num(p, 'e') * i * (i - 1)) / 2);
  }
}

/** The ranges of the row: the rule params and how far the spoiled term may be from the right one. */
function rowProblems(kind: Kind, p: Params, right: number, shown: number): string[] {
  const out: string[] = [];
  const need = (ok: boolean, what: string): void => {
    if (!ok) out.push(what);
  };
  const delta = Math.abs(shown - right);
  switch (kind) {
    case 'arith': {
      const step = Math.abs(num(p, 'd'));
      need(between(num(p, 'a'), 2, 90), 'a ∉ [2; 90]');
      need(between(step, 2, 12), '|d| ∉ [2; 12]');
      need(between(delta, 1, 2 * step) && delta !== step, `δ = ${String(delta)}: not in [1; 2|d|] without |d|`);
      need(num(p, 'delta') === shown - right, 'params.delta is not the spoiling');
      break;
    }
    case 'period': {
      const xyz = [num(p, 'x'), num(p, 'y'), num(p, 'z')];
      need(xyz.every((x) => between(x, 2, 30)) && new Set(xyz).size === 3, 'x, y, z are not three different numbers of [2; 30]');
      need(between(shown, 2, 30) && !xyz.includes(shown), `the spoiled ${String(shown)} is not another number of [2; 30]`);
      need(num(p, 'v') === shown, 'params.v is not the spoiled term');
      break;
    }
    case 'fraction':
      need(between(num(p, 'first'), 2, 6), 'n₁ ∉ [2; 6]');
      need(between(num(p, 'step'), 3, 5), 'the step ∉ [3; 5]');
      need(delta === 1, 'the spoiled denominator is not the right one ± 1');
      need(num(p, 'delta') === shown - right, 'params.delta is not the spoiling');
      break;
    case 'geom':
      need(between(num(p, 'a'), 1, 20), 'a ∉ [1; 20] (geom)');
      need(GEOM_R.includes(num(p, 'r')), 'r is not a ratio of geom');
      need(between(delta, 1, 5), 'δ ∉ [1; 5]');
      need(num(p, 'delta') === shown - right, 'params.delta is not the spoiling');
      break;
    case 'second':
      need(between(num(p, 'a'), 0, 50), 'a ∉ [0; 50] (second)');
      need(between(num(p, 'd0'), -10, 20), 'd0 ∉ [−10; 20]');
      need(between(Math.abs(num(p, 'e')), 1, 6), 'e ∉ [−6; 6] without 0');
      need(between(delta, 1, 5), 'δ ∉ [1; 5]');
      need(num(p, 'delta') === shown - right, 'params.delta is not the spoiling');
  }
  return out;
}

/** A term as shown, read back: «−12», «12 500», «1/7». */
function readTerm(s: string): Frac {
  const parsed = parseNumber(s, { percent: false });
  if (!parsed.ok) throw new Error(`the term «${s}» is not a number`);
  return toFrac(parsed.value);
}

function conditions(item: TaskItem): void {
  const { prompt, answer, params: p } = item;
  if (prompt.kind !== 'series' || prompt.mode !== 'replace') throw new Error('not a «replace» series');
  if (answer.kind !== 'number') throw new Error('not a number answer');
  const kind = String(p['kind']) as Kind;
  const n = LENGTH[kind];
  expect(prompt.terms).toHaveLength(n);
  expect(num(p, 'stage')).toBe(STAGE[kind]);
  const place = num(p, 'place');
  // «место 2–5» of six terms, «2–8» of nine, «2–4» of five: never the first and never the last term.
  if (!between(place, 2, n - 1)) throw new Error(`place ${String(place)} ∉ [2; ${String(n - 1)}]`);
  const index = place - 1;
  const terms = prompt.terms.map(readTerm);
  const right = rightTerms(kind, p);
  const value = (x: number): Frac => (kind === 'fraction' ? frac(1, x) : frac(x));
  // The shown terms are the right ones but one, and the params name every shown number.
  const shownKey = kind === 'fraction' ? 'n' : 't';
  const shown = terms.map((_, i) => num(p, `${shownKey}${String(i)}`));
  expect(terms.map((t, i) => fEq(t, value(shown[i] as number)))).toEqual(terms.map(() => true));
  expect(shown.map((s, i) => i === index || s === right[i])).toEqual(shown.map(() => true));
  if (kind === 'fraction') expect(prompt.terms.every((s) => /^1\/\d+$/.test(s))).toBe(true);
  const problems = rowProblems(kind, p, right[index] as number, shown[index] as number);
  if (problems.length > 0) throw new Error(problems.join('; '));
  // The spoiled term repeats no other term: «Не подходит 23» names one term.
  if (terms.some((t, i) => i !== index && fEq(t, terms[index] as Frac))) throw new Error('the spoiled term repeats another one');
  // G5: exactly one place where a rule of the classes fits the other terms with another value, exactly one value there.
  const verdict = solve(terms);
  const sole = soleOf(verdict);
  if (sole === null) throw new Error(`G5: not one place and one value (${show(verdict)})`);
  expect(sole.index).toBe(index);
  expect(fEq(sole.value, toFrac(answer.value))).toBe(true);
  // §2.4.3: the fractions only as a fraction, unreduced too; the rest in any notation.
  if (kind === 'fraction') expect([answer.forms, answer.reduced]).toEqual([['fraction'], false]);
  else expect([answer.forms, answer.reduced]).toEqual([ALL_FORMS, false]);
}

const CHECKS: PatternChecks = {
  stages: [
    { stage: 0, target: 1100 },
    { stage: 1, target: 1150 },
    { stage: 2, target: 1300 },
    { stage: 3, target: 1350 },
  ],
  // The right value at the spoiled place, from the rule params.
  reference: {
    arith: (p) => fAdd(frac(num(p, 'a')), fMul(frac(num(p, 'place') - 1), frac(num(p, 'd')))),
    period: (p) => frac(num(p, ['x', 'y', 'z'][(num(p, 'place') - 1) % 3] as string)),
    fraction: (p) => frac(1, num(p, 'first') + (num(p, 'place') - 1) * num(p, 'step')),
    geom: (p) => fMul(frac(num(p, 'a')), pow(frac(num(p, 'r')), num(p, 'place') - 1)),
    second: (p) => {
      const j = num(p, 'place') - 1;
      return fAdd(fAdd(frac(num(p, 'a')), frac(j * num(p, 'd0'))), fMul(frac(num(p, 'e')), frac(j * (j - 1), 2)));
    },
  },
  conditions,
  difficulty: (p) => D[num(p, 'stage')] as number,
  limitMs: () => 40_000,
  // The numerator of the terms 1/n of stage 2 is the template's own.
  unlisted: ['1'],
  // Falling series give negative and zero answers; the answers of stage 2 are fractions 1/n (1/3, 1/7).
  answerRule: { min: null, maxPlaces: null },
  mustSee: {
    'arith: a falling series': (it) => it.params['kind'] === 'arith' && num(it.params, 'd') < 0,
    'arith: a term below zero': (it) => it.params['kind'] === 'arith' && [0, 1, 2, 3, 4, 5].some((i) => num(it.params, `t${String(i)}`) < 0),
    'arith: the spoiled term off by twice the step': (it) => it.params['kind'] === 'arith' && Math.abs(num(it.params, 'delta')) === 2 * Math.abs(num(it.params, 'd')),
    'arith: spoiled at place 2': (it) => it.params['kind'] === 'arith' && it.params['place'] === 2,
    'arith: spoiled at place 5': (it) => it.params['kind'] === 'arith' && it.params['place'] === 5,
    'period: spoiled at place 2': (it) => it.params['kind'] === 'period' && it.params['place'] === 2,
    'period: spoiled at place 8': (it) => it.params['kind'] === 'period' && it.params['place'] === 8,
    'fraction: the denominator one less': (it) => it.params['kind'] === 'fraction' && it.params['delta'] === -1,
    'fraction: the denominator one more': (it) => it.params['kind'] === 'fraction' && it.params['delta'] === 1,
    'geom: a negative ratio': (it) => it.params['kind'] === 'geom' && num(it.params, 'r') < 0,
    'geom: a term from 10 000': (it) => it.params['kind'] === 'geom' && [0, 1, 2, 3, 4].some((i) => Math.abs(num(it.params, `t${String(i)}`)) >= 10_000),
    'geom: spoiled at place 4': (it) => it.params['kind'] === 'geom' && it.params['place'] === 4,
    'second: falling differences': (it) => it.params['kind'] === 'second' && num(it.params, 'e') < 0,
    'second: spoiled at place 5': (it) => it.params['kind'] === 'second' && it.params['place'] === 5,
  },
};

describePattern('s_replace', CHECKS);

// ---------------------------------------------------------------------------------------------------------------

describe('s_replace: the definition', () => {
  it('has the names of §2.11 and §2.13, D from 1100 to REPLACE_D_MAX = 1350, no lesson', () => {
    expect(REPLACE_D_MAX).toBe(1350);
    expect(REPLACE_QUESTION).toBe('В ряду одно число записано с ошибкой. Какое число должно стоять на его месте?');
    expect(DEFS.s_replace).toMatchObject({
      id: 's_replace',
      exercise: 'numseries',
      title: 'ошибка в ряду',
      tipName: 'на ошибку в ряду',
      advice: 'Найди правило по большинству чисел: ошибочное число выпадает из него одно.',
      lesson: null,
      dMin: 1100,
      dMax: 1350,
      source: 'generator',
    });
  });

  // One task a stage with a fixed seed: the prompt, the answer and every solution line verbatim (worked by hand).
  const integer = (n: number) => ({ kind: 'number', value: { n, d: 1 }, forms: ALL_FORMS, reduced: false, display: 'integer', places: null, unitLabel: null });
  const examples: ReadonlyArray<readonly [number, number, readonly string[], object, readonly string[]]> = [
    [1100, 1, ['36', '38', '40', '43', '44', '46'], integer(42), ['Ряд: каждое число на 2 больше предыдущего.', 'Не подходит 43: на его месте должно быть 42.', 'Ответ: 42.']],
    [1150, 1, ['13', '2', '10', '13', '2', '3', '13', '2', '10'], integer(10), ['Ряд: числа 13, 2, 10 повторяются по кругу.', 'Не подходит 3: на его месте должно быть 10.', 'Ответ: 10.']],
    [
      1300,
      1,
      ['1/3', '1/6', '1/8', '1/12', '1/15', '1/18'],
      { kind: 'number', value: { n: 1, d: 9 }, forms: ['fraction'], reduced: false, display: 'fraction', places: null, unitLabel: null },
      ['Ряд: у каждой дроби знаменатель на 3 больше, чем у предыдущей.', 'Не подходит 1/8: на его месте должно быть 1/9.', 'Ответ: 1/9.'],
    ],
    [1350, 1, ['18', '54', '162', '481', '1458'], integer(486), ['Ряд: каждое число получается из предыдущего умножением на 3.', 'Не подходит 481: на его месте должно быть 486.', 'Ответ: 486.']],
    [1350, 2, ['44', '45', '44', '41', '38', '29'], integer(36), ['Ряд: разности соседних чисел уменьшаются на 2: 1, −1, −3, −5, −7.', 'Не подходит 38: на его месте должно быть 36.', 'Ответ: 36.']],
  ];
  for (const [target, seed, terms, answer, solution] of examples) {
    it(`works seed ${String(seed)} at targetD ${String(target)} through: terms, answer and solution as written by hand`, () => {
      const task = generateTask('s_replace', seed, target);
      expect(task.prompt).toEqual({ kind: 'series', terms, mode: 'replace' });
      expect(task.answer).toEqual(answer);
      expect(task.solution).toEqual(solution);
    });
  }

  it('imports neither generate.ts, tasks.ts, select.ts nor the registry (Р9)', () => {
    const source = readFileSync(new URL('./replace.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1] as string);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((s) => /\/(generate|tasks|select|registry)$/.test(s))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Trying to break the generator: raw candidates of every row, built here from the table, before any check.

interface Raw {
  shown: Frac[];
  index: number;
  right: Frac;
}

function spoil(right: readonly Frac[], place: number, spoiled: Frac): Raw {
  const index = place - 1;
  return { shown: right.map((t, i) => (i === index ? spoiled : t)), index, right: right[index] as Frac };
}

const SIGN = fc.constantFrom(1, -1);
const ints = (xs: readonly number[]): Frac[] => xs.map((x) => frac(x));
const span = (n: number, f: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => f(i));

const RAW: Readonly<Record<Kind, fc.Arbitrary<Raw>>> = {
  arith: fc
    .tuple(fc.integer({ min: 2, max: 90 }), fc.integer({ min: 2, max: 12 }), SIGN, fc.integer({ min: 2, max: 5 }), fc.integer({ min: 1, max: 23 }), SIGN)
    .filter(([, m, , , k]) => k < 2 * m)
    .map(([a, m, sign, place, k, dir]) => {
      // δ from [1; 2m] without m.
      const delta = k < m ? k : k + 1;
      const right = span(6, (i) => a + i * sign * m);
      return spoil(ints(right), place, frac((right[place - 1] as number) + dir * delta));
    }),
  period: fc
    .tuple(fc.uniqueArray(fc.integer({ min: 2, max: 30 }), { minLength: 3, maxLength: 3 }), fc.integer({ min: 2, max: 8 }), fc.integer({ min: 2, max: 30 }))
    .filter(([xyz, , v]) => !xyz.includes(v))
    .map(([xyz, place, v]) => spoil(ints(span(9, (i) => xyz[i % 3] as number)), place, frac(v))),
  fraction: fc.tuple(fc.integer({ min: 2, max: 6 }), fc.integer({ min: 3, max: 5 }), fc.integer({ min: 2, max: 5 }), SIGN).map(([first, step, place, dir]) => {
    const right = span(6, (i) => first + i * step);
    return spoil(
      right.map((n) => frac(1, n)),
      place,
      frac(1, (right[place - 1] as number) + dir),
    );
  }),
  geom: fc.tuple(fc.integer({ min: 1, max: 20 }), fc.constantFrom(...GEOM_R), fc.integer({ min: 2, max: 4 }), fc.integer({ min: 1, max: 5 }), SIGN).map(([a, r, place, delta, dir]) => {
    const right = span(5, (i) => a * r ** i);
    return spoil(ints(right), place, frac((right[place - 1] as number) + dir * delta));
  }),
  second: fc
    .tuple(fc.integer({ min: 0, max: 50 }), fc.integer({ min: -10, max: 20 }), fc.integer({ min: 1, max: 6 }), SIGN, fc.integer({ min: 2, max: 5 }), fc.integer({ min: 1, max: 5 }), SIGN)
    .map(([a, d0, m, sign, place, delta, dir]) => {
      const right = span(6, (i) => a + i * d0 + (sign * m * i * (i - 1)) / 2);
      return spoil(ints(right), place, frac((right[place - 1] as number) + dir * delta));
    }),
};

/**
 * The rows where some raw candidates have a second repair. A geometric series of five terms is short: a spoiled term
 * may also restore second differences, a ratio of another sign, a sum of the two before or steps in a cycle of two
 * elsewhere. A series with second differences may restore steps in a cycle of two by another change (L-R30). The
 * other rows rule out a second rule by themselves, unless the spoiled term repeats another one (the generator rejects
 * that: see «a repeated term» below).
 */
const AMBIGUOUS_ROWS: ReadonlySet<Kind> = new Set(['geom', 'second']);

describe('soleRepair (the generator’s own G5) against the test’s exhaustive check', () => {
  for (const kind of Object.keys(RAW) as Kind[]) {
    it(`${kind}: the two agree on 1000 raw candidates of the row${AMBIGUOUS_ROWS.has(kind) ? ', and some are ambiguous' : ', and every one whose spoiled term repeats no other is unique'}`, () => {
      let ambiguous = 0;
      fc.assert(
        fc.property(RAW[kind], (raw) => {
          const verdict = solve(raw.shown);
          const sole = soleOf(verdict);
          const generator = soleRepair(raw.shown.map(toRational));
          const repeats = raw.shown.some((t, i) => i !== raw.index && fEq(t, raw.shown[raw.index] as Frac));
          if (sole === null) {
            if (!repeats) ambiguous += 1;
            expect(generator, show(verdict)).toBeNull();
            return;
          }
          // When there is one place and one value, it is the spoiled place and the right value.
          expect([sole.index, fEq(sole.value, raw.right)]).toEqual([raw.index, true]);
          expect(generator).not.toBeNull();
          expect(generator?.index).toBe(raw.index);
          expect(fEq(toFrac(generator?.value ?? { n: 0, d: 1 }), raw.right)).toBe(true);
        }),
        // Fixed samples: the counts below never flicker.
        { ...RUNS, seed: 20_261_128 + Object.keys(RAW).indexOf(kind) },
      );
      if (AMBIGUOUS_ROWS.has(kind)) expect(ambiguous).toBeGreaterThan(0);
      else expect(ambiguous).toBe(0);
    });
  }

  const cases: ReadonlyArray<readonly [string, readonly Rational[], { index: number; value: Rational } | null]> = [
    ['the spec example: 24 instead of 23', [5, 11, 17, 24, 29, 35].map((n) => ({ n, d: 1 })), { index: 3, value: { n: 23, d: 1 } }],
    ['a zero term: geometric and fraction rules do not fit it', [8, 6, 5, 2, 0, -2].map((n) => ({ n, d: 1 })), { index: 2, value: { n: 4, d: 1 } }],
    ['a fraction series: 1/12 instead of 1/11', [2, 5, 8, 12, 14, 17].map((d) => ({ n: 1, d })), { index: 3, value: { n: 1, d: 11 } }],
    // 7 → 8 restores the ratio 2; 16 → 11 restores the differences 1, 2, 3, 4.
    ['two places: 1, 2, 4, 7, 16', [1, 2, 4, 7, 16].map((n) => ({ n, d: 1 })), null],
    // −2 → 2 restores the ratio 2, 8 → −8 the ratio −2.
    ['two places with two ratios: 1, −2, 4, 8, 16', [1, -2, 4, 8, 16].map((n) => ({ n, d: 1 })), null],
    // At place 4 the ratio −3 puts −27, second differences through 1, −3, 9, 81 put 37.
    ['one place, two values: 1, −3, 9, −26, 81', [1, -3, 9, -26, 81].map((n) => ({ n, d: 1 })), null],
    ['nothing wrong: the squares 1, 4, 9, 16, 25', [1, 4, 9, 16, 25].map((n) => ({ n, d: 1 })), null],
    // Second differences 0, −3, −5, −6, −6, −5 with −3 spoiled to −6: the triple −6, −5, −6 then fits at three places.
    ['a repeated term: 0, −6, −5, −6, −6, −5', [0, -6, -5, -6, -6, -5].map((n) => ({ n, d: 1 })), null],
    // «2, 5, ·, 2, 5» repeats every three terms whatever stands at place 3: nothing is wrong, and place 3 is open.
    ['nothing wrong, a place open: 2, 5, 9, 2, 5', [2, 5, 9, 2, 5].map((n) => ({ n, d: 1 })), null],
    // Without place 3, 1/v = −2, −1, ·, 1, 2 is a line through 0 there: the rule has no term at place 3.
    [
      'a pole: −1/2, −1, 5, 1, 1/2',
      [
        { n: -1, d: 2 },
        { n: -1, d: 1 },
        { n: 5, d: 1 },
        { n: 1, d: 1 },
        { n: 1, d: 2 },
      ],
      null,
    ],
    ['no rule at all: 3, 1, 4, 1, 5, 9', [3, 1, 4, 1, 5, 9].map((n) => ({ n, d: 1 })), null],
    // L-R30, the rules trained elsewhere. 20 → 16 restores the ratio 2; 4 → 8 restores 8 = 8 + 2 × 2 − 4, 20 = 8 + 2 × 8 − 4.
    ['a sum of the two before elsewhere: 2, 4, 8, 20, 32', [2, 4, 8, 20, 32].map((n) => ({ n, d: 1 })), null],
    // 5 → 2 restores the ratio 2; 16 → 7 restores the steps +4, −1, +4, −1.
    ['steps in a cycle of two elsewhere: 1, 5, 4, 8, 16', [1, 5, 4, 8, 16].map((n) => ({ n, d: 1 })), null],
    // 100 → 98 restores the differences 17, 18, 19, 20, 21; 44 → 40 restores the steps 21, 18, 21, 18, 21.
    ['steps in a cycle of two elsewhere: 44, 61, 79, 100, 118, 139', [44, 61, 79, 100, 118, 139].map((n) => ({ n, d: 1 })), null],
    // 8 → 68 at place 4 restores 32 = 20 + 2 × 8 − 4, 68 = 32 + 2 × 20 − 4, 128 = 68 + 2 × 32 − 4.
    ['a sum of the two before elsewhere: 8, 20, 32, 64, 128', [8, 20, 32, 64, 128].map((n) => ({ n, d: 1 })), null],
    // The ratio 2 is also t_i = t_{i−1} + 2·t_{i−2}: at the spoiled place both rules put 8, so the repair is one.
    ['two rules, one repair: 2, 4, 7, 16, 32', [2, 4, 7, 16, 32].map((n) => ({ n, d: 1 })), { index: 2, value: { n: 8, d: 1 } }],
  ];
  it('takes a series of 5 to 15 terms: RangeError otherwise', () => {
    const ones = (n: number): Rational[] => Array.from({ length: n }, (_, i) => ({ n: i * i + 1, d: 1 }));
    expect(() => soleRepair(ones(4))).toThrow(RangeError);
    expect(() => soleRepair(ones(16))).toThrow(RangeError);
    expect(() => soleRepair(ones(15))).not.toThrow();
  });

  for (const [name, terms, want] of cases) {
    it(`${name}: both checks give ${want === null ? 'no single repair' : `place ${String(want.index + 1)}`}`, () => {
      const verdict = solve(terms.map(toFrac));
      const sole = soleOf(verdict);
      expect(sole === null ? null : { index: sole.index, value: toRational(sole.value) }, show(verdict)).toEqual(want);
      expect(soleRepair(terms)).toEqual(want);
    });
  }
});
