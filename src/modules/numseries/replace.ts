/**
 * Error in a series (spec §2.11, `s_replace`): one term of a series is spoiled; the task asks for the value that should
 * stand in its place. It never imports generate.ts or tasks.ts (Р9): the progressions of stage 3 come from
 * generateTerms of families.ts.
 */
import type { Rng } from '../../engine/rng';
import { ruInt } from '../../engine/text';
import { answerLine, numberAnswer } from '../tasks/draft';
import { fmt, rat, ratAdd, ratDiv, ratEq, ratMul, ratSub } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerForm, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { generateTerms } from './families';

/** The highest D of the pattern (stage 3): a set asks for s_replace at most this hard (§2.11). */
export const REPLACE_D_MAX = 1350;
/** The question of the task; the screen shows it above the terms of a «replace» series. */
export const REPLACE_QUESTION = 'В ряду одно число записано с ошибкой. Какое число должно стоять на его месте?';
const BASE_LIMIT_MS = 40_000;

// ---------------------------------------------------------------------------------------------------------------
// One place and one value (spec §2.11, «Единственность»)

/** Arithmetic on the terms: exact, or rough (floating point) to rule a class out fast; the exact one decides. */
interface Arithmetic<T> {
  /** n / d of two integers. */
  ratio: (n: number, d: number) => T;
  add: (a: T, b: T) => T;
  sub: (a: T, b: T) => T;
  mul: (a: T, b: T) => T;
  div: (a: T, b: T) => T;
  same: (a: T, b: T) => boolean;
  isZero: (a: T) => boolean;
}

const EXACT: Arithmetic<Rational> = {
  ratio: (n, d) => rat(n, d),
  add: ratAdd,
  sub: ratSub,
  mul: ratMul,
  div: ratDiv,
  same: ratEq,
  isZero: (a) => a.n === 0,
};

/**
 * A tolerance far above the rounding error of a few floating-point operations on terms below 10^6: a rule that fits
 * exactly always fits roughly, so a class that does not fit roughly does not fit at all.
 */
const ROUGH_TOLERANCE = 1e-6;
const ROUGH: Arithmetic<number> = {
  ratio: (n, d) => n / d,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  same: (a, b) => Math.abs(a - b) <= ROUGH_TOLERANCE * (1 + Math.abs(a) + Math.abs(b)),
  isZero: (a) => a === 0,
};

interface Point<T> {
  i: number;
  v: T;
}
/** A rule of one class that fits the points: its value at an index; null where it fixes no single value. */
type Rule<T> = (i: number) => T | null;
type RuleClass = <T>(A: Arithmetic<T>, points: readonly Point<T>[]) => Rule<T> | null;

/** `rule` when it gives every point its value. */
function fitting<T, R extends (i: number) => T>(A: Arithmetic<T>, points: readonly Point<T>[], rule: R): R | null {
  return points.every((p) => A.same(rule(p.i), p.v)) ? rule : null;
}

/** An arithmetic progression through the first two points (any rational step). */
function arithmetic<T>(A: Arithmetic<T>, points: readonly Point<T>[]): ((i: number) => T) | null {
  const [p, q] = points as readonly [Point<T>, Point<T>, ...Point<T>[]];
  const step = A.div(A.sub(q.v, p.v), A.ratio(q.i - p.i, 1));
  return fitting(A, points, (i) => A.add(p.v, A.mul(step, A.ratio(i - p.i, 1))));
}

/** Second differences: the parabola through the first three points (Lagrange). */
const secondOrder: RuleClass = (A, points) => {
  const base = points.slice(0, 3);
  const weight = (p: (typeof base)[number], i: number) => base.reduce((w, q) => (q === p ? w : A.mul(w, A.ratio(i - q.i, p.i - q.i))), A.ratio(1, 1));
  return fitting(A, points, (i) => base.reduce((sum, p) => A.add(sum, A.mul(p.v, weight(p, i))), A.ratio(0, 1)));
};

function power<T>(A: Arithmetic<T>, r: T, k: number): T {
  let x = A.ratio(1, 1);
  for (let m = 0; m < Math.abs(k); m++) x = k > 0 ? A.mul(x, r) : A.div(x, r);
  return x;
}

/** A geometric progression (any rational ratio but 0): the ratio of two neighbouring points. */
const geometric: RuleClass = (A, points) => {
  if (points.some((p) => A.isZero(p.v))) return null;
  const [a, b, c] = points as readonly [(typeof points)[number], (typeof points)[number], (typeof points)[number]];
  // With one place left out, two of the first three points are neighbours.
  const [p, q] = b.i - a.i === 1 ? [a, b] : [b, c];
  const ratio = A.div(q.v, p.v);
  return fitting(A, points, (i) => A.mul(p.v, power(A, ratio, i - p.i)));
};

/** Fractions 1/n with denominators in an arithmetic progression: 1/t on a line. At a pole the rule has no value. */
const reciprocal: RuleClass = (A, points) => {
  if (points.some((p) => A.isZero(p.v))) return null;
  const one = A.ratio(1, 1);
  const inverse = arithmetic(A, points.map((p) => ({ i: p.i, v: A.div(one, p.v) })));
  if (inverse === null) return null;
  return (i) => {
    const w = inverse(i);
    return A.isZero(w) ? null : A.div(one, w);
  };
};

/**
 * A repeating triple: every three places the same value. A place with no term three apart would be open (null), but
 * then the triple fits every term, and soleRepair rejects such a series first.
 */
const triple: RuleClass = (A, points) => {
  type V = (typeof points)[number]['v'];
  const byRest: [V | null, V | null, V | null] = [null, null, null];
  const rest = (i: number): 0 | 1 | 2 => (i % 3) as 0 | 1 | 2;
  for (const p of points) {
    const seen = byRest[rest(p.i)];
    if (seen === null) byRest[rest(p.i)] = p.v;
    else if (!A.same(seen, p.v)) return null;
  }
  return (i) => byRest[rest(i)];
};

type Row = readonly [number, number, number];

const det3 = ([a, b, c]: readonly [Row, Row, Row]): number =>
  a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);

/** The shortest and the longest series soleRepair takes. */
const MIN_TERMS = 5;
const MAX_TERMS = 15;

/** Positions a < b < c among the first nine points, in order: where threeTerm looks for an independent triple. */
const TRIPLES: readonly (readonly [number, number, number])[] = Array.from({ length: 9 }, (_, a) => a).flatMap((a) =>
  Array.from({ length: 8 - a }, (_, b) => a + 1 + b).flatMap((b) => Array.from({ length: 8 - b }, (_, c) => [a, b, b + 1 + c] as const)),
);

/**
 * A rule with three free numbers: t_i = α·f_i + β·g_i + γ·h_i for three fixed integer sequences, row(i) = [f_i, g_i, h_i].
 * It is pinned down by the first three points whose rows are independent (integers: the same choice in both arithmetics);
 * a value is then a sum of those three terms with exact weights (Cramer's rule). Four points of five places or more in
 * a row (one place left out at most) always hold such a triple: a nonzero series of either rule vanishes at no such set.
 */
function threeTerm(row: (i: number) => Row): RuleClass {
  return (A, points) => {
    const rowsOf = ([a, b, c]: readonly [number, number, number]): [Row, Row, Row] => [a, b, c].map((m) => row((points[m] as (typeof points)[number]).i)) as [Row, Row, Row];
    const triple = TRIPLES.find((t) => t[2] < points.length && det3(rowsOf(t)) !== 0) as readonly [number, number, number];
    const base = triple.map((m) => points[m] as (typeof points)[number]);
    const rows = rowsOf(triple);
    const d = det3(rows);
    // The weight of base point m at index i: the system with row m replaced by row(i), over the determinant.
    const weight = (m: number, i: number): number => det3(rows.map((r, k) => (k === m ? row(i) : r)) as [Row, Row, Row]);
    return fitting(A, points, (i) => base.reduce((sum, p, m) => A.add(sum, A.mul(p.v, A.ratio(weight(m, i), d))), A.ratio(0, 1)));
  };
}

/** Steps repeating in a cycle of two, any two steps: t_i − t_{i−1} = t_{i−2} − t_{i−3}, so t_i = α + β·i + γ·(−1)^i. */
const twoStepCycle = threeTerm((i) => [1, i, i % 2 === 0 ? 1 : -1]);

/** The terms 0…14 of the three series of t_i = t_{i−1} + k·t_{i−2} + c from (1, 0, c = 0), (0, 1, c = 0) and (0, 0, c = 1). */
function sumRows(k: number): readonly Row[] {
  const rows: Row[] = [
    [1, 0, 0],
    [0, 1, 0],
  ];
  for (let i = 2; i < MAX_TERMS; i++) {
    const [p, q] = [rows[i - 1] as Row, rows[i - 2] as Row];
    rows.push([p[0] + k * q[0], p[1] + k * q[1], p[2] + k * q[2] + 1]);
  }
  return rows;
}

/** t_i = t_{i−1} + k·t_{i−2} + c with any c: the rule of the family fib. */
const sumOfTwo = (k: number): RuleClass => {
  const rows = sumRows(k);
  return threeTerm((i) => rows[i] as Row);
};

/**
 * The four classes of the table (stage 3 has two: geometric, second differences), then two classes that never make a
 * task but that the user trains elsewhere, so a second repair under them counts too (L-R30): steps repeating in a
 * cycle of two and the sums t_{i−1} + k·t_{i−2} + c, k ∈ {1, 2}.
 */
const CLASSES: readonly RuleClass[] = [arithmetic, triple, reciprocal, geometric, secondOrder, twoStepCycle, sumOfTwo(1), sumOfTwo(2)];

/**
 * The one repair of a series of five terms or more (spec §2.11): the place where a rule of the classes above (the four
 * of the table and the two trained elsewhere), with any rational parameters, fits all the other terms and puts another
 * value, and that value. null when no place or more than one has such a rule, when two rules put two values at the
 * place, when a rule leaves a place open (a triple with no term three apart, a pole of 1/n), and when a rule fits every
 * term (nothing is wrong then). A class is looked for exactly only where it fits roughly. The rough screen is safe in
 * build's domain: integers up to about 12 505 or 1/n with n ≤ 32, at most 9 points and weights of at most 85, so its worst
 * error is about 10^−9 against the tolerance of 10^−6 — it only rules classes out, and the exact check decides.
 * RangeError for fewer than 5 or more than 15 terms. Exported for tests.
 */
export function soleRepair(terms: readonly Rational[]): { index: number; value: Rational } | null {
  if (terms.length < MIN_TERMS || terms.length > MAX_TERMS) {
    throw new RangeError(`soleRepair: ${String(terms.length)} terms, not ${String(MIN_TERMS)}–${String(MAX_TERMS)}`);
  }
  const all = { exact: terms.map((v, i) => ({ i, v })), rough: terms.map((v, i) => ({ i, v: v.n / v.d })) };
  /** The exact rule of the class through the points. */
  const fit = (c: RuleClass, points: typeof all): Rule<Rational> | null => (c(ROUGH, points.rough) === null ? null : c(EXACT, points.exact));
  if (CLASSES.some((c) => fit(c, all) !== null)) return null;
  let found: { index: number; value: Rational } | null = null;
  for (let j = 0; j < terms.length; j++) {
    const others = { exact: all.exact.filter((p) => p.i !== j), rough: all.rough.filter((p) => p.i !== j) };
    for (const c of CLASSES) {
      const rule = fit(c, others);
      if (rule === null) continue;
      // No rule fits every term, so a value a rule puts here is not the shown one.
      const value = rule(j);
      if (value === null || (found !== null && (found.index !== j || !ratEq(found.value, value)))) return null;
      found = { index: j, value };
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------------------------------
// The table of §2.11

type Kind = 'arith' | 'period' | 'fraction' | 'geom' | 'second';

interface Stage {
  stage: number;
  d: number;
  kind: Kind;
}

/** Stage 3 is a geometric progression or a series with second differences: two variants of one nominal D (Р3). */
const STAGES: readonly Stage[] = [
  { stage: 0, d: 1100, kind: 'arith' },
  { stage: 1, d: 1150, kind: 'period' },
  { stage: 2, d: 1300, kind: 'fraction' },
  { stage: 3, d: REPLACE_D_MAX, kind: 'geom' },
  { stage: 3, d: REPLACE_D_MAX, kind: 'second' },
];

/**
 * A series before its checks: the right terms (the denominators at stage 2), the place spoiled («место», from 1), the
 * spoiled term, the rule in words (the first line of the solution) and the params of the rule.
 */
interface Candidate {
  right: readonly number[];
  place: number;
  spoiled: number;
  rule: string;
  params: Readonly<Record<string, number>>;
}

const span = (min: number, max: number): number[] => Array.from({ length: max - min + 1 }, (_, i) => min + i);
const SIGNS = [1, -1];
const at = (xs: readonly number[], i: number): number => xs[i] as number;

const CANDIDATES: Readonly<Record<Kind, (rng: Rng) => Candidate>> = {
  arith: (rng) => {
    const a = rng.int(2, 90);
    const step = rng.int(2, 12);
    const d = step * rng.pick(SIGNS);
    const place = rng.int(2, 5);
    const delta = rng.pick(span(1, 2 * step).filter((x) => x !== step)) * rng.pick(SIGNS);
    const right = Array.from({ length: 6 }, (_, i) => a + i * d);
    const rule = `Ряд: каждое число на ${String(step)} ${d > 0 ? 'больше' : 'меньше'} предыдущего.`;
    return { right, place, spoiled: at(right, place - 1) + delta, rule, params: { a, d, delta } };
  },
  period: (rng) => {
    const x = rng.int(2, 30);
    const y = rng.pick(span(2, 30).filter((n) => n !== x));
    const z = rng.pick(span(2, 30).filter((n) => n !== x && n !== y));
    const place = rng.int(2, 8);
    const v = rng.pick(span(2, 30).filter((n) => n !== x && n !== y && n !== z));
    const right = Array.from({ length: 9 }, (_, i) => at([x, y, z], i % 3));
    const rule = `Ряд: числа ${String(x)}, ${String(y)}, ${String(z)} повторяются по кругу.`;
    return { right, place, spoiled: v, rule, params: { x, y, z, v } };
  },
  fraction: (rng) => {
    const first = rng.int(2, 6);
    const step = rng.int(3, 5);
    const place = rng.int(2, 5);
    const delta = rng.pick(SIGNS);
    const right = Array.from({ length: 6 }, (_, i) => first + i * step);
    const rule = `Ряд: у каждой дроби знаменатель на ${String(step)} больше, чем у предыдущей.`;
    return { right, place, spoiled: at(right, place - 1) + delta, rule, params: { first, step, delta } };
  },
  geom: (rng) => {
    // Five terms of a series of the family geom: its ranges (spec §2.11, «как у семейства geom»).
    const right = generateTerms('geom', rng).slice(0, 5);
    const [a, r] = [at(right, 0), at(right, 1) / at(right, 0)];
    const place = rng.int(2, 4);
    const delta = rng.int(1, 5) * rng.pick(SIGNS);
    const rule = `Ряд: каждое число получается из предыдущего умножением на ${ruInt(r)}.`;
    return { right, place, spoiled: at(right, place - 1) + delta, rule, params: { a, r, delta } };
  },
  second: (rng) => {
    // Six terms of a series of the family second.
    const right = generateTerms('second', rng).slice(0, 6);
    const d = right.slice(1).map((x, i) => x - at(right, i));
    const e = at(d, 1) - at(d, 0);
    const place = rng.int(2, 5);
    const delta = rng.int(1, 5) * rng.pick(SIGNS);
    const rule = `Ряд: разности соседних чисел ${e > 0 ? 'растут' : 'уменьшаются'} на ${String(Math.abs(e))}: ${d.map((x) => ruInt(x)).join(', ')}.`;
    return { right, place, spoiled: at(right, place - 1) + delta, rule, params: { a: at(right, 0), d0: at(d, 0), e, delta } };
  },
};

/**
 * A candidate near `targetD`, or null: the spoiled term repeats another shown term (the solution names it by its value),
 * or the series has not exactly one place and one value that a rule restores (soleRepair): a rule of the four classes of
 * the table or of the two classes trained elsewhere (L-R30) — steps repeating in a cycle of two and the sums
 * t_{i−1} + k·t_{i−2} + c, k ∈ {1, 2}.
 */
function build(rng: Rng, targetD: number): TaskDraft | null {
  const { stage, d, kind } = pickStage(STAGES, targetD, rng);
  const c = CANDIDATES[kind](rng);
  const index = c.place - 1;
  const shown = c.right.map((t, i) => (i === index ? c.spoiled : t));
  if (shown.some((t, i) => i !== index && t === c.spoiled)) return null;
  const value = (x: number): Rational => (kind === 'fraction' ? rat(1, x) : rat(x));
  // The right rule fits the other terms with the right value, so a sole repair is that one.
  if (soleRepair(shown.map(value)) === null) return null;
  const form: AnswerForm = kind === 'fraction' ? 'fraction' : 'integer';
  const right = value(at(c.right, index));
  // §2.4.3: the fractions of stage 2 only as a fraction (1/8, not 0,125), unreduced too.
  const answer = kind === 'fraction' ? numberAnswer(right, { forms: ['fraction'], reduced: false }) : numberAnswer(right);
  const key = kind === 'fraction' ? 'n' : 't';
  return {
    difficulty: d,
    prompt: { kind: 'series', terms: shown.map((x) => fmt(value(x), form)), mode: 'replace' },
    answer,
    solution: [c.rule, `Не подходит ${fmt(value(c.spoiled), form)}: на его месте должно быть ${fmt(right, form)}.`, answerLine(answer)],
    column: null,
    baseLimitMs: BASE_LIMIT_MS,
    params: { kind, stage, place: c.place, ...c.params, ...Object.fromEntries(shown.map((x, i) => [`${key}${String(i)}`, x])) },
  };
}

export const DEFS = {
  s_replace: {
    id: 's_replace',
    exercise: 'numseries',
    title: 'ошибка в ряду',
    tipName: 'на ошибку в ряду',
    advice: 'Найди правило по большинству чисел: ошибочное число выпадает из него одно.',
    lesson: null,
    dMin: 1100,
    dMax: REPLACE_D_MAX,
    source: 'generator',
    build,
  },
} satisfies Record<'s_replace', PatternDef>;
