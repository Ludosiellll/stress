/**
 * «Устный счёт» (spec §2.7): the six patterns on the generator test kit (G1–G10), with the references, conditions, D
 * and times written anew from the spec's tables, a pinned example per stage, and the checks the kit cannot make by
 * itself (every element of a finite table comes up, both branches of a surcharge come up).
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fCmp, fDiv, fEq, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { DEFS } from './mental';

// ---------------------------------------------------------------------------------------------------------------
// Reading params

function num(p: Params, key: string): number {
  const v = p[key];
  if (typeof v !== 'number') throw new Error(`params.${key} is not a number: ${String(v)}`);
  return v;
}

function str(p: Params, key: string): string {
  const v = p[key];
  if (typeof v !== 'string') throw new Error(`params.${key} is not a string: ${String(v)}`);
  return v;
}

/** A cheap check for `conditions` (a vitest expect costs about 10 µs, these run some 5000 times a pattern). */
function need(ok: boolean, what: () => string): asserts ok {
  if (!ok) throw new Error(what());
}

/** The places of a JS number by its shortest decimal notation: 0,375 → 3. */
function placesOf(x: number): number {
  return (String(x).split('.')[1] ?? '').length;
}

/** The exact value of a JS number by its shortest decimal notation (0.375 → 3/8), on BigInt. */
function dec(x: number): Frac {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(x));
  if (m === null) throw new Error(`${String(x)} is not a plain non-negative decimal`);
  const fraction = m[2] ?? '';
  return frac(BigInt((m[1] as string) + fraction), 10n ** BigInt(fraction.length));
}

const isInt = (x: number): boolean => Number.isInteger(x);
const inRange = (x: number, lo: number, hi: number): boolean => isInt(x) && x >= lo && x <= hi;
const fInt = (f: Frac): boolean => f.d === 1n;

/** The places of a fraction's finite decimal notation; null when it repeats. */
function fPlaces(f: Frac): number | null {
  for (let k = 0; k <= 6; k++) if ((f.n * 10n ** BigInt(k)) % f.d === 0n) return k;
  return null;
}

/** A number in Russian notation, written here apart from fmt: «−», comma, NBSP groups from 10 000. */
function ru(x: number): string {
  const [whole, fraction] = String(x).split('.') as [string, string | undefined];
  const grouped = whole.length >= 5 ? whole.replace(/\B(?=(\d{3})+$)/g, NBSP) : whole;
  return fraction === undefined ? grouped : `${grouped},${fraction}`;
}

const MINUS = '−';
const SECOND = 1000;
/** Every notation with the same value is accepted (§2.4.3, the default row). */
const ANY_FORM = ['integer', 'decimal', 'fraction', 'mixed'];

/** The answer spec of the default row of §2.4.3 without a unit. */
function plainAnswer(item: TaskItem): void {
  const a = item.answer;
  need(a.kind === 'number' && a.unitLabel === null && a.places === null && !a.reduced, () => 'not a plain number answer');
  need(JSON.stringify(a.forms) === JSON.stringify(ANY_FORM), () => `forms ${a.forms.join(', ')}`);
}

function expression(item: TaskItem, want: string, text = ''): void {
  const { prompt } = item;
  need(prompt.kind === 'text', () => `a ${prompt.kind} prompt`);
  need(prompt.text === text, () => `text «${prompt.text}», not «${text}»`);
  need(prompt.lines.length === 1 && prompt.lines[0] === want, () => `lines «${prompt.lines.join(' | ')}», not «${want}»`);
}

/** The stage's D and time from the table; a stage the table has not is an error. */
function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

/** The value of the answer, for conditions on its size. */
function answerOf(item: TaskItem): Frac {
  need(item.answer.kind === 'number', () => 'not a number answer');
  return frac(item.answer.value.n, item.answer.value.d);
}

// ---------------------------------------------------------------------------------------------------------------
// m_addsub

/** Digit sum: carries of a + b are (S(a) + S(b) − S(a + b)) / 9, borrows of a − b are (S(a − b) + S(b) − S(a)) / 9. */
function digitSum(n: number): number {
  return n < 10 ? n : (n % 10) + digitSum(Math.floor(n / 10));
}

function transitions(kind: string, a: number, b: number): number {
  return kind === 'add' ? (digitSum(a) + digitSum(b) - digitSum(a + b)) / 9 : (digitSum(a - b) + digitSum(b) - digitSum(a)) / 9;
}

const ADDSUB_D = [700, 760, 850, 930, 1010, 0, 0, 1220];
const ADDSUB_T = [8, 8, 10, 12, 15, 12, 15, 20];

const ADDSUB: PatternChecks = {
  stages: [
    { stage: 0, target: 700 },
    { stage: 1, target: 760 },
    { stage: 2, target: 850 },
    { stage: 3, target: 930 },
    { stage: 4, target: 1010 },
    { stage: 5, target: 1060 },
    { stage: 6, target: 1120 },
    { stage: 6, target: 1180 },
    { stage: 7, target: 1220 },
  ],
  reference: {
    add: (p) => fAdd(dec(num(p, 'a')), dec(num(p, 'b'))),
    sub: (p) => fSub(dec(num(p, 'a')), dec(num(p, 'b'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, a, b] = [str(p, 'kind'), num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    const ua = a % 10;
    const ub = b % 10;
    const add = kind === 'add';
    need(add || kind === 'sub', () => `kind ${kind}`);
    switch (stage) {
      case 0:
        need(inRange(a, 2, 9) && inRange(b, 2, 9), () => 'stage 0: a, b in 2…9');
        break;
      case 1:
        need(inRange(a, 11, 89) && inRange(b, 2, 9), () => 'stage 1: a in 11…89, b in 2…9');
        need(add ? ua + b <= 9 : ua >= b, () => 'stage 1: no crossing of a ten');
        // Not the table's: a round a (30 + 5) is easier than stage 0.
        need(ua !== 0, () => 'stage 1: a is not a multiple of 10');
        break;
      case 2:
        need(inRange(a, 12, 89) && inRange(b, 12, 89), () => 'stage 2: a, b in 12…89');
        need(add ? ua + ub >= 10 : ua < ub, () => 'stage 2: crossing of a ten in the units');
        break;
      case 3:
        need(inRange(a, 101, 999) && inRange(b, 12, 99), () => 'stage 3: a in 101…999, b in 12…99');
        break;
      case 4:
        need(inRange(a, 101, 999) && inRange(b, 101, 999) && a !== b, () => 'stage 4: a ≠ b in 101…999');
        break;
      case 5:
        need(!add && [100, 1000, 10_000].includes(a), () => 'stage 5: only a − b, a of 100, 1000, 10 000');
        need(inRange(b, a / 10 + 1, a - 1) && ub !== 0, () => 'stage 5: b in a/10 + 1 … a − 1, not a multiple of 10');
        break;
      case 6: {
        const k = Math.max(placesOf(a), placesOf(b));
        need(k === 1 || k === 2, () => `stage 6: k ${String(k)}`);
        const [x, y] = [a * 10 ** k, b * 10 ** k].map((v) => Math.round(v)) as [number, number];
        need(fEq(dec(a), frac(x, 10 ** k)) && fEq(dec(b), frac(y, 10 ** k)), () => 'stage 6: a, b are x, y / 10^k');
        need(inRange(x, 11, 999) && inRange(y, 11, 999), () => 'stage 6: x, y in 11…999');
        // The table asks for one of x, y not a multiple of 10^k; here k is also the places shown (Р of the report).
        need(x % 10 !== 0 || y % 10 !== 0, () => 'stage 6: one of x, y not a multiple of 10');
        break;
      }
      case 7:
        need(inRange(a, 1001, 9999) && inRange(b, 1001, 9999) && a !== b, () => 'stage 7: a ≠ b in 1001…9999');
        break;
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    // Not the table's: a round second number (347 + 50) leaves the solution line «+ 0».
    if (stage === 3 || stage === 4 || stage === 7) need(ub !== 0, () => `stage ${String(stage)}: b is not a multiple of 10`);
    need(add || fCmp(dec(a), dec(b)) > 0, () => 'a − b with a > b');
    plainAnswer(item);
    expression(item, `${ru(a)} ${add ? '+' : MINUS} ${ru(b)}`);
  },
  difficulty: (p) => {
    const [kind, stage, a, b] = [str(p, 'kind'), num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    if (stage === 5) return a === 100 ? 980 : a === 1000 ? 1060 : 1140;
    if (stage === 6) return Math.max(placesOf(a), placesOf(b)) === 1 ? 1120 : 1180;
    const bonus = (stage === 3 || stage === 4 || stage === 7) && transitions(kind, a, b) >= 2 ? 40 : 0;
    return row(ADDSUB_D, stage) + bonus;
  },
  limitMs: (p) => row(ADDSUB_T, num(p, 'stage')) * SECOND,
  mustSee: {
    'two or more carries or borrows (+40)': (item) => [970, 1050, 1260].includes(item.difficulty),
    'fewer carries at a stage with the surcharge': (item) => [930, 1010, 1220].includes(item.difficulty),
    'a complement from 100': (item) => item.params['a'] === 100,
    'a complement from 1000': (item) => item.params['a'] === 1000,
    'a decimal difference': (item) => item.params['stage'] === 6 && item.params['kind'] === 'sub',
  },
};

// ---------------------------------------------------------------------------------------------------------------
// m_mul

const MUL_D = [720, 800, 850, 900, 980, 1060, 1100, 1150, 1200];
const MUL_T = [6, 6, 8, 10, 12, 15, 15, 15, 20];

const MUL: PatternChecks = {
  stages: MUL_D.map((target, stage) => ({ stage, target })),
  reference: { mul: (p) => fMul(dec(num(p, 'a')), dec(num(p, 'b'))) },
  conditions: (item) => {
    const p = item.params;
    const [stage, a, b] = [num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    const ua = a % 10;
    const ta = Math.floor(a / 10);
    switch (stage) {
      case 0:
        need(inRange(a, 2, 5) && inRange(b, 2, 5), () => 'stage 0: a, b in 2…5');
        break;
      case 1:
        need(inRange(a, 2, 9) && inRange(b, 2, 9) && Math.max(a, b) >= 6, () => 'stage 1: a, b in 2…9, the larger ≥ 6');
        break;
      case 2:
        need(inRange(a, 12, 990) && ua !== 0, () => 'stage 2: a in 12…990, not a multiple of 10');
        need([10, 100, 1000, 0.1, 0.01].includes(b), () => 'stage 2: b of 10, 100, 1000, 0,1, 0,01');
        break;
      case 3:
        need(inRange(a, 11, 49) && inRange(b, 2, 4), () => 'stage 3: a in 11…49, b in 2…4');
        need(ta * b <= 9 && ua * b <= 9, () => 'stage 3: each digit of a times b is at most 9');
        // Not the table's: 20 × 3 is easier than stage 1, and its line would have «+ 0 × 3».
        need(ua !== 0, () => 'stage 3: a is not a multiple of 10');
        break;
      case 4:
        need(inRange(a, 13, 99) && ua !== 0 && inRange(b, 3, 9), () => 'stage 4: a in 13…99 not round, b in 3…9');
        need(ua * b >= 10, () => 'stage 4: the units of a times b carry');
        break;
      case 5:
        need([25, 50, 15, 12, 11].includes(b) && inRange(a, 12, 88), () => 'stage 5: b of 25, 50, 15, 12, 11; a in 12…88');
        need(b !== 25 || a % 4 === 0, () => 'stage 5: a multiple of 4 for × 25');
        need((b !== 50 && b !== 15) || a % 2 === 0, () => 'stage 5: an even a for × 50 and × 15');
        // Not the table's: 40 × 25 and 20 × 11 are round; the line of × 11 would have «+ 0 × 11».
        need(ua !== 0, () => 'stage 5: a is not a multiple of 10');
        break;
      case 6:
        need(inRange(a, 101, 999) && ua !== 0 && inRange(b, 3, 9), () => 'stage 6: a in 101…999 not round, b in 3…9');
        break;
      case 7: {
        const k = placesOf(a);
        const x = Math.round(a * 10 ** k);
        need(k >= 1 && k <= 3 && fEq(dec(a), frac(x, 10 ** k)), () => 'stage 7: a = x / 10^k, k in 1…3');
        need(inRange(x, 11, 999) && x % 10 !== 0, () => 'stage 7: x in 11…999, not a multiple of 10');
        need([2, 3, 4, 5, 6, 8, 12, 20, 40, 80].includes(b), () => 'stage 7: b of the list');
        break;
      }
      case 8:
        need(inRange(a, 12, 49) && inRange(b, 12, 29) && ua !== 0 && b % 10 !== 0, () => 'stage 8: a in 12…49, b in 12…29, not round');
        break;
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    const places = fPlaces(answerOf(item));
    need(places !== null && places <= 3, () => 'the answer has at most three places');
    plainAnswer(item);
    expression(item, `${ru(a)} × ${ru(b)}`);
  },
  difficulty: (p) => row(MUL_D, num(p, 'stage')),
  limitMs: (p) => row(MUL_T, num(p, 'stage')) * SECOND,
  // Р10: stage 0 is the 16 products of 2…5, which give 0.94 at best.
  stageMinDistinct: { 0: 0.9 },
  // Short tables (§2.7): stage 0 is the 16 products of 2…5, stage 3 has 29 pairs (each digit of a times b is at most 9).
  smallStage: { 0: 16, 3: 29 },
  mustSee: {
    '× 25': (item) => item.params['b'] === 25,
    '× 15': (item) => item.params['b'] === 15,
    '× 0,01': (item) => item.params['b'] === 0.01,
    'three places at stage 7': (item) => item.params['stage'] === 7 && placesOf(num(item.params, 'a')) === 3,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// m_div

const DIV_D = [760, 880, 900, 980, 1080, 1200, 1250];
const DIV_T = [6, 10, 8, 12, 15, 15, 20];

const DIV: PatternChecks = {
  stages: DIV_D.map((target, stage) => ({ stage, target })),
  reference: { div: (p) => fDiv(dec(num(p, 'a')), dec(num(p, 'b'))) },
  conditions: (item) => {
    const p = item.params;
    const [stage, a, b] = [num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    const q = fDiv(dec(a), dec(b));
    const qInt = (lo: number, hi: number): boolean => fInt(q) && q.n >= BigInt(lo) && q.n <= BigInt(hi);
    switch (stage) {
      case 0:
        need(inRange(b, 2, 9) && qInt(2, 9), () => 'stage 0: b, q in 2…9');
        break;
      case 1:
        need(inRange(b, 2, 9) && qInt(11, 49) && a <= 99, () => 'stage 1: b in 2…9, q in 11…49, a ≤ 99');
        // Not the table's: 60 : 3 is easier than stage 0, and the split would have a zero part.
        need(q.n % 10n !== 0n, () => 'stage 1: q is not a multiple of 10');
        break;
      case 2:
        need(
          (inRange(a, 12, 9900) && [10, 100, 1000].includes(b)) || (inRange(a, 2, 990) && [0.1, 0.01].includes(b)),
          () => 'stage 2: a in 12…9900 by 10, 100, 1000, or a in 2…990 by 0,1, 0,01',
        );
        break;
      case 3:
        need(inRange(b, 3, 9) && qInt(12, 99) && inRange(a, 100, 999), () => 'stage 3: b in 3…9, q in 12…99, a in 100…999');
        need(q.n % 10n !== 0n, () => 'stage 3: q is not a multiple of 10');
        break;
      case 4:
        need([12, 15, 20, 25, 40, 50, 60, 75, 125].includes(b) && qInt(4, 96) && a <= 9000, () => 'stage 4: b of the list, q in 4…96, a ≤ 9000');
        break;
      case 5:
        need([2, 4, 5, 8, 20, 25].includes(b) && inRange(a, 1, 49) && a % b !== 0, () => 'stage 5: b of the list, a in 1…49 not a multiple of b');
        break;
      case 6:
        need([0.5, 0.25, 0.125, 0.2, 0.4, 0.8, 0.12, 0.15, 1.5, 2.5].includes(b), () => 'stage 6: b of the list');
        need(qInt(2, 40) && a < 100 && placesOf(a) <= 2, () => 'stage 6: q in 2…40, a < 100 with at most two places');
        break;
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    const places = fPlaces(q);
    need(places !== null && places <= 3, () => 'the quotient is an integer or a decimal of at most three places');
    plainAnswer(item);
    expression(item, `${ru(a)} : ${ru(b)}`);
  },
  difficulty: (p) => row(DIV_D, num(p, 'stage')),
  limitMs: (p) => row(DIV_T, num(p, 'stage')) * SECOND,
  mustSee: {
    'a quotient of three places': (item) => fPlaces(answerOf(item)) === 3,
    'a one-digit quotient at stage 4': (item) => item.params['stage'] === 4 && fCmp(answerOf(item), frac(10)) < 0,
    'a divisor of 0,125': (item) => item.params['b'] === 0.125,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// m_chain

type ChainOp = '+' | '−' | '×' | ':';
interface Step {
  op: ChainOp;
  x: number;
}

/** «×6 −12 :5 +19» → the steps. */
function parseOps(ops: string): Step[] {
  return ops.split(' ').map((s) => {
    const m = /^([+−×:])(\d+)$/.exec(s);
    if (m === null) throw new Error(`a step «${s}» in «${ops}»`);
    return { op: m[1] as ChainOp, x: Number(m[2]) };
  });
}

function applyStep(v: Frac, { op, x }: Step): Frac {
  const f = frac(x);
  if (op === '+') return fAdd(v, f);
  if (op === '−') return fSub(v, f);
  if (op === '×') return fMul(v, f);
  return fDiv(v, f);
}

/** The values after each step, counted in order, left to right. */
function leftToRight(a: number, steps: readonly Step[]): Frac[] {
  const values: Frac[] = [];
  let v = frac(a);
  for (const s of steps) {
    v = applyStep(v, s);
    values.push(v);
  }
  return values;
}

/** The value by the school order: × and : first, then + and −, each left to right. */
function schoolOrder(a: number, steps: readonly Step[]): Frac {
  let sum = frac(0);
  let sign: '+' | '−' = '+';
  let term = frac(a);
  for (const s of steps) {
    if (s.op === '×' || s.op === ':') {
      term = applyStep(term, s);
    } else {
      sum = sign === '+' ? fAdd(sum, term) : fSub(sum, term);
      sign = s.op;
      term = frac(s.x);
    }
  }
  return sign === '+' ? fAdd(sum, term) : fSub(sum, term);
}

const INVERSE: Readonly<Record<ChainOp, ChainOp>> = { '+': '−', '−': '+', '×': ':', ':': '×' };
const CHAIN_D = [850, 950, 1050, 1150];
/** L-R27: the D a stage is selected by, that of its trap. */
const CHAIN_PICK = [850, 1010, 1110, 1210];
const CHAIN_T = [12, 15, 20, 25];
const CHAIN_STEPS = [2, 3, 4, 5];
const CHAIN_MULDIV: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 1],
  [1, 2],
  [2, 3],
];
const CHAIN_TEXT = 'Считай по порядку, слева направо.';

function chainOf(p: Params): { a: number; steps: Step[] } {
  return { a: num(p, 'a'), steps: parseOps(str(p, 'ops')) };
}

const CHAIN: PatternChecks = {
  // L-R27: each stage at the D it is selected by, its trap's; there both variants are inside the window.
  stages: CHAIN_PICK.map((target, stage) => ({ stage, target })),
  reference: {
    chain: (p) => {
      const { a, steps } = chainOf(p);
      return leftToRight(a, steps).at(-1) ?? frac(a);
    },
  },
  conditions: (item) => {
    const stage = num(item.params, 'stage');
    const { a, steps } = chainOf(item.params);
    need(inRange(a, 2, 60), () => 'the first number in 2…60');
    need(steps.length === row(CHAIN_STEPS, stage), () => `${String(steps.length)} steps at stage ${String(stage)}`);
    const muldiv = steps.filter((s) => s.op === '×' || s.op === ':').length;
    const [lo, hi] = row(CHAIN_MULDIV, stage);
    need(muldiv >= lo && muldiv <= hi, () => `${String(muldiv)} of × and : at stage ${String(stage)}`);
    let v = frac(a);
    steps.forEach((s, i) => {
      const additive = s.op === '+' || s.op === '−';
      need(additive ? inRange(s.x, 2, 60) : inRange(s.x, 2, 9), () => `step ${String(i + 1)}: the number ${String(s.x)}`);
      need(s.op !== '×' || v.n !== 0n, () => 'zero is multiplied');
      need(s.op !== ':' || v.n >= 2n, () => 'division of a value below 2');
      // §2.6 rule 3: the numbers a task subtracts differ, so no step makes a zero.
      need(s.op !== '−' || v.n > BigInt(s.x), () => 'a subtraction of a value from itself or more');
      const prev = steps[i - 1];
      need(prev === undefined || prev.x !== s.x || INVERSE[prev.op] !== s.op, () => `«${prev?.op ?? ''} ${String(s.x)} ${s.op} ${String(s.x)}»`);
      v = applyStep(v, s);
      // G5: every value in order is an integer in [0; 100].
      need(fInt(v) && v.n >= 0n && v.n <= 100n, () => `step ${String(i + 1)} gives ${String(v.n)}/${String(v.d)}`);
    });
    need(v.n > 0n, () => 'the answer is not positive');
    // L-R27: the × and : lead the chain (no trap) exactly when both orders give one number.
    const places = steps.flatMap((s, i) => (s.op === '×' || s.op === ':' ? [i] : []));
    const leading = places.every((place, i) => place === i);
    need(leading === fEq(v, schoolOrder(a, steps)), () => (leading ? 'the × and : lead, yet the orders differ' : 'a trap whose orders agree'));
    plainAnswer(item);
    expression(item, [String(a), ...steps.map((s) => `${s.op} ${String(s.x)}`)].join(' '), CHAIN_TEXT);
  },
  difficulty: (p) => {
    const { a, steps } = chainOf(p);
    const inOrder = leftToRight(a, steps).at(-1) ?? frac(a);
    return row(CHAIN_D, num(p, 'stage')) + (fEq(inOrder, schoolOrder(a, steps)) ? 0 : 60);
  },
  limitMs: (p) => row(CHAIN_T, num(p, 'stage')) * SECOND,
  mustSee: {
    ...Object.fromEntries(
      [1, 2, 3].flatMap((stage) => [
        [`stage ${String(stage)}: the trap (+60)`, (item: TaskItem) => item.params['stage'] === stage && item.difficulty === row(CHAIN_D, stage) + 60],
        [`stage ${String(stage)}: no trap`, (item: TaskItem) => item.params['stage'] === stage && item.difficulty === row(CHAIN_D, stage)],
      ]),
    ) as Record<string, (item: TaskItem) => boolean>,
    'three of × and : at stage 3': (item) => (str(item.params, 'ops').match(/[×:]/g) ?? []).length === 3,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// m_fact

/** The table of §2.7 written out again (the test must not read the generator's sets). */
const FRACTIONS_EASY = ['1/2', '1/4', '3/4', '1/5', '2/5', '3/5', '4/5', '1/10', '3/10'];
const FRACTIONS_HARD = ['1/8', '3/8', '5/8', '7/8', '1/20', '1/25', '1/50'];
const THIRDS = ['1/3', '2/3'];
const PERCENTS_EASY = ['50', '25', '75', '20', '40', '60', '80', '10', '5'];
const PERCENTS_HARD = ['12,5', '37,5', '62,5', '87,5', '33 1/3', '66 2/3'];
const SQUARES_EASY = [11, 12, 13, 14, 15];
const SQUARES_HARD = [16, 17, 18, 19, 21, 22, 23, 24, 25];
const PART_NAMES: Readonly<Record<number, string>> = { 2: 'Половина', 4: 'Четверть', 3: 'Треть' };
const DOZENS = [1.5, 2.5, 3.5];

/** «33 1/3», «12,5», «50» → the value. */
function percentValue(p: string): Frac {
  const mixed = /^(\d+) (\d+)\/(\d+)$/.exec(p);
  if (mixed !== null) return fAdd(frac(Number(mixed[1])), frac(Number(mixed[2]), Number(mixed[3])));
  return dec(Number(p.replace(',', '.')));
}

const fractionOf = (p: Params): string => `${String(num(p, 'k'))}/${String(num(p, 'n'))}`;

const FACT: PatternChecks = {
  stages: [
    { stage: 0, target: 900 },
    { stage: 0, target: 1000 },
    { stage: 1, target: 950 },
    { stage: 1, target: 1050 },
    { stage: 2, target: 950 },
    { stage: 2, target: 1050 },
    { stage: 3, target: 950 },
    { stage: 3, target: 1050 },
    { stage: 4, target: 850 },
    { stage: 4, target: 950 },
  ],
  reference: {
    decimal: (p) => frac(num(p, 'k'), num(p, 'n')),
    percent: (p) => fMul(frac(num(p, 'k'), num(p, 'n')), frac(100)),
    fraction: (p) => fDiv(percentValue(str(p, 'p')), frac(100)),
    square: (p) => fMul(frac(num(p, 'n')), frac(num(p, 'n'))),
    part: (p) => fDiv(frac(num(p, 'N')), frac(num(p, 'by'))),
    dozen: (p) => fMul(frac(12), dec(num(p, 'k'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage] = [str(p, 'kind'), num(p, 'stage')];
    const a = item.answer;
    need(a.kind === 'number' && a.places === null, () => 'not a number answer');
    const third = (kind === 'percent' && num(p, 'n') === 3) || (kind === 'fraction' && str(p, 'p').includes('/'));
    const places = fPlaces(answerOf(item));
    // The default answer rule (§2.6 rule 3), which answerRule lifts for the thirds only.
    need(third || (places !== null && places <= 3), () => 'an answer of more than three places that is not a third');
    switch (kind) {
      case 'decimal':
        need(stage === 0 && [...FRACTIONS_EASY, ...FRACTIONS_HARD].includes(fractionOf(p)), () => `variant a: ${fractionOf(p)}`);
        need(JSON.stringify(a.forms) === '["integer","decimal"]' && !a.reduced && a.unitLabel === null, () => 'variant a: integer, decimal');
        need(item.prompt.kind === 'text' && item.prompt.text === `Запиши десятичной дробью: ${fractionOf(p)}` && item.prompt.lines.length === 0, () => 'variant a: the text');
        break;
      case 'percent':
        need(stage === 1 && [...FRACTIONS_EASY, ...FRACTIONS_HARD, ...THIRDS].includes(fractionOf(p)), () => `variant b: ${fractionOf(p)}`);
        plainAnswerWithUnit(item, '%');
        need(!THIRDS.includes(fractionOf(p)) || a.display === 'mixed', () => 'variant b: a third is shown as a mixed number');
        need(item.prompt.kind === 'text' && item.prompt.text === `Сколько процентов составляет ${fractionOf(p)}?` && item.prompt.lines.length === 0, () => 'variant b: the text');
        break;
      case 'fraction':
        need(stage === 2 && [...PERCENTS_EASY, ...PERCENTS_HARD].includes(str(p, 'p')), () => `variant c: ${str(p, 'p')}`);
        need(JSON.stringify(a.forms) === '["fraction"]' && a.reduced && a.unitLabel === null, () => 'variant c: fraction, reduced');
        need(item.prompt.kind === 'text' && item.prompt.text === `Какую часть составляют ${str(p, 'p')} %? Запиши дробью.` && item.prompt.lines.length === 0, () => 'variant c: the text');
        break;
      case 'square': {
        const n = num(p, 'n');
        need(stage === 3 && [...SQUARES_EASY, ...SQUARES_HARD].includes(n), () => `variant d: ${String(n)}`);
        plainAnswer(item);
        expression(item, `${String(n)} × ${String(n)}`);
        break;
      }
      case 'part': {
        const [N, by] = [num(p, 'N'), num(p, 'by')];
        need(stage === 4 && [2, 4, 3].includes(by), () => `variant e: by ${String(by)}`);
        need(inRange(N, 110, 990) && N % by === 0 && N % 100 !== 0, () => `variant e: N ${String(N)}`);
        plainAnswer(item);
        need(item.prompt.kind === 'text' && item.prompt.text === `${PART_NAMES[by] ?? ''} от ${String(N)}` && item.prompt.lines.length === 0, () => 'variant e: the text');
        break;
      }
      case 'dozen': {
        const k = num(p, 'k');
        need(stage === 4 && DOZENS.includes(k), () => `variant e: ${String(k)} dozens`);
        plainAnswer(item);
        need(item.prompt.kind === 'text' && item.prompt.text === `Сколько штук в ${ru(k)} дюжины?` && item.prompt.lines.length === 0, () => 'variant e: the text');
        break;
      }
      default:
        throw new Error(`kind ${kind}`);
    }
  },
  difficulty: (p) => {
    switch (str(p, 'kind')) {
      case 'decimal':
        return FRACTIONS_EASY.includes(fractionOf(p)) ? 900 : 1000;
      case 'percent':
        return [2, 4, 5, 10].includes(num(p, 'n')) ? 950 : 1050;
      case 'fraction':
        return PERCENTS_EASY.includes(str(p, 'p')) ? 950 : 1050;
      case 'square':
        return num(p, 'n') <= 15 ? 950 : 1050;
      case 'part':
        return num(p, 'by') === 2 ? 850 : 950;
      default:
        return 950;
    }
  },
  limitMs: () => 10 * SECOND,
  // Р10: a finite table (14 squares, 9 + 7 fractions, 15 percents). G1 compares two seeds at one target: at
  // 876…925 only the nine easy fractions of variant a are drawn, at 976…1025 only its seven hard ones, so some 7 % of
  // the pairs repeat by the table alone (937 of 1000 differ in the kit's fixed sample).
  minDistinct: 0.9,
  // Р10: the sample of variant a at D 1000 is its seven hard fractions alone, which give 0.86 at best.
  stageMinDistinct: { 0: 0.8 },
  // Short tables (§2.7), per target: a 9 easy and 7 hard fractions; b 9 and 7 + two thirds; c 9 and 6 percents; d 5 and 9 squares.
  smallStage: { '0@900': 9, '0@1000': 7, '1@950': 9, '1@1050': 9, '2@950': 9, '2@1050': 6, '3@950': 5, '3@1050': 9 },
  // The thirds: variant b of 1/3, 2/3 is 33 1/3 %, 66 2/3 %; variant c of 33 1/3 %, 66 2/3 % is 1/3, 2/3. The rest
  // keeps the default rule in conditions.
  answerRule: { maxPlaces: null },
  // «Сколько штук в 1,5 дюжины?»: the few form after a fractional number.
  nouns: [{ one: 'дюжина', few: 'дюжины', many: 'дюжин' }],
  mustSee: {
    'a third in percent': (item) => item.params['kind'] === 'percent' && item.params['n'] === 3,
    'a percent of a third': (item) => item.params['kind'] === 'fraction' && str(item.params, 'p').includes('/'),
    'a dozen': (item) => item.params['kind'] === 'dozen',
  },
};

function plainAnswerWithUnit(item: TaskItem, unit: string): void {
  const a = item.answer;
  need(a.kind === 'number' && a.unitLabel === unit && !a.reduced, () => `not a number answer in «${unit}»`);
  need(JSON.stringify(a.forms) === JSON.stringify(ANY_FORM), () => `forms ${a.forms.join(', ')}`);
}

// ---------------------------------------------------------------------------------------------------------------
// m_fracof

const FRACOF_D = [900, 980, 1060, 1150];
const FRACOF_T = [12, 12, 15, 15];

function gcdOf(a: number, b: number): number {
  return b === 0 ? a : gcdOf(b, a % b);
}

const FRACOF: PatternChecks = {
  stages: FRACOF_D.map((target, stage) => ({ stage, target })),
  reference: {
    fracof: (p) => fMul(fAdd(frac(num(p, 'w')), frac(num(p, 'k'), num(p, 'n'))), frac(num(p, 'N'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [stage, w, k, n, N] = [num(p, 'stage'), num(p, 'w'), num(p, 'k'), num(p, 'n'), num(p, 'N')];
    need(isInt(N) && N % n === 0, () => 'N is a multiple of n');
    need(gcdOf(k, n) === 1 && k >= 1 && k < n, () => 'k/n is a proper fraction in lowest terms');
    const m = N / n;
    switch (stage) {
      case 0:
        need(w === 0 && k === 1 && [2, 3, 4, 5, 6, 8, 10].includes(n) && inRange(m, 2, 60), () => 'stage 0: 1/n of n·m, m in 2…60');
        break;
      case 1:
        need(w === 0 && k > 1 && [3, 4, 5, 6, 8, 10].includes(n) && inRange(m, 2, 40) && N <= 120, () => 'stage 1: k/n of n·m ≤ 120');
        break;
      case 2:
        need(w === 0 && k > 1 && [3, 4, 5, 6, 8, 10].includes(n) && inRange(m, 13, 200) && N > 120 && N <= 600, () => 'stage 2: k/n of n·m in 121…600');
        break;
      case 3:
        need(inRange(w, 1, 3) && [2, 3, 4, 5].includes(n) && inRange(m, 2, 20), () => 'stage 3: w k/n of n·m, m in 2…20');
        break;
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    plainAnswer(item);
    const shown = w === 0 ? `${String(k)}/${String(n)}` : `${String(w)} ${String(k)}/${String(n)}`;
    expression(item, `${shown} от ${ru(N)}`);
  },
  difficulty: (p) => row(FRACOF_D, num(p, 'stage')),
  limitMs: (p) => row(FRACOF_T, num(p, 'stage')) * SECOND,
};

// ---------------------------------------------------------------------------------------------------------------

describePattern('m_addsub', ADDSUB);
describePattern('m_mul', MUL);
describePattern('m_div', DIV);
describePattern('m_chain', CHAIN);
describePattern('m_fact', FACT);
describePattern('m_fracof', FRACOF);

describe('the definitions (§2.7, §2.13)', () => {
  it('carry the names, ranges and lesson of the spec', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax]);
    expect(names).toEqual([
      ['m_addsub', 'mental', 'сложение и вычитание', 'на сложение и вычитание', 'Считай по частям: сначала десятки, потом единицы.', null, 700, 1260],
      ['m_mul', 'mental', 'умножение', 'на умножение', 'Разбей число на десятки и единицы и умножай по частям.', null, 720, 1200],
      ['m_div', 'mental', 'деление', 'на деление', 'Разбей делимое на удобные части, которые делятся нацело.', null, 760, 1250],
      ['m_chain', 'mental', 'счёт цепочкой', 'на счёт цепочкой', 'Считай строго слева направо и держи в уме только последний результат.', 'chain', 850, 1210],
      ['m_fact', 'mental', 'дроби, проценты и квадраты наизусть', 'на дроби, проценты и квадраты наизусть', 'Эти числа стоит помнить: 1/8 — это 0,125 и 12,5 %.', null, 850, 1050],
      ['m_fracof', 'mental', 'дробь от числа', 'на дробь от числа', 'Сначала раздели на знаменатель, потом умножь на числитель.', null, 900, 1150],
    ]);
  });
});

describe('m_chain: in order against the school order', () => {
  it('counts hand-made chains both ways', () => {
    const spec = parseOps('×6 −12 :5 +19');
    expect(leftToRight(7, spec).map((f) => Number(f.n))).toEqual([42, 30, 6, 25]);
    // 42 − 2,4 + 19 = 58,6: the example of §2.7 gets the surcharge.
    expect(schoolOrder(7, spec)).toEqual(frac(293, 5));
    // × first: both orders agree.
    expect(schoolOrder(6, parseOps('×3 +10 −4'))).toEqual(frac(24));
    expect(leftToRight(6, parseOps('×3 +10 −4')).at(-1)).toEqual(frac(24));
    // × after + and still the same number: (3 + 2) × 6 − 8 = 22, 22 : 2 = 11; 3 + 12 − 4 = 11.
    expect(leftToRight(3, parseOps('+2 ×6 −8 :2')).at(-1)).toEqual(frac(11));
    expect(schoolOrder(3, parseOps('+2 ×6 −8 :2'))).toEqual(frac(11));
    // : after +: 20 : 4 = 5 in order, 12 + 2 = 14 by the school order.
    expect(leftToRight(12, parseOps('+8 :4')).at(-1)).toEqual(frac(5));
    expect(schoolOrder(12, parseOps('+8 :4'))).toEqual(frac(14));
  });

  it('gives the surcharge by the comparison, on hand-made params', () => {
    const d = (stage: number, a: number, ops: string): number => CHAIN.difficulty({ kind: 'chain', stage, a, ops });
    expect(d(2, 7, '×6 −12 :5 +19')).toBe(1110);
    expect(d(1, 6, '×3 +10 −4')).toBe(950);
    expect(d(2, 3, '+2 ×6 −8 :2')).toBe(1050);
    expect(d(1, 12, '+8 :4 +30')).toBe(1010);
    expect(d(0, 40, '+12 −30')).toBe(850);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: one task per stage and per branch of a solution template, every shown string verbatim.

/** A no-break space shown as «⍽», so that the expected strings say where it stands. */
const visible = (s: string): string => s.replaceAll(NBSP, '⍽');

interface Pinned {
  stage: number;
  d: number;
  seconds: number;
  text: string;
  lines: readonly string[];
  answer: string;
  solution: readonly string[];
}

function pinned(id: TaskPatternId, seed: number, target: number): Pinned {
  const t = generateTask(id, seed, target);
  if (t.prompt.kind !== 'text') throw new Error('not a text prompt');
  return {
    stage: num(t.params, 'stage'),
    d: t.difficulty,
    seconds: t.baseLimitMs / SECOND,
    text: t.prompt.text,
    lines: t.prompt.lines.map(visible),
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (id: TaskPatternId, seed: number, target: number, stage: number, d: number, seconds: number, text: string, lines: readonly string[], answer: string, solution: readonly string[]): Pin => [
  id,
  seed,
  target,
  { stage, d, seconds, text, lines, answer, solution },
];

const PINS: readonly Pin[] = [
  pin('m_addsub', 1, 700, 0, 700, 8, '', ['2 + 4'], '6', ['Проверка: 6 − 4 = 2.', 'Ответ: 6.']),
  pin('m_addsub', 5, 700, 0, 700, 8, '', ['9 + 7'], '16', ['9 + 7: 9 + 1 = 10, 10 + 6 = 16.', 'Ответ: 16.']),
  pin('m_addsub', 2, 700, 0, 700, 8, '', ['5 − 4'], '1', ['Проверка: 1 + 4 = 5.', 'Ответ: 1.']),
  pin('m_addsub', 1, 760, 1, 760, 8, '', ['11 + 3'], '14', ['11 + 3: 1 + 3 = 4, десятки те же — 14.', 'Ответ: 14.']),
  pin('m_addsub', 2, 760, 1, 760, 8, '', ['44 − 2'], '42', ['44 − 2: 4 − 2 = 2, десятки те же — 42.', 'Ответ: 42.']),
  pin('m_addsub', 1, 850, 2, 850, 10, '', ['26 + 36'], '62', ['26 + 36: 26 + 30 = 56, 56 + 6 = 62.', 'Ответ: 62.']),
  pin('m_addsub', 2, 850, 2, 850, 10, '', ['42 − 38'], '4', ['42 − 38: 42 − 30 = 12, 12 − 8 = 4.', 'Ответ: 4.']),
  pin('m_addsub', 1, 930, 3, 930, 12, '', ['106 + 35'], '141', ['106 + 35: 106 + 30 = 136, 136 + 5 = 141.', 'Ответ: 141.']),
  pin('m_addsub', 4, 930, 3, 970, 12, '', ['718 − 89'], '629', ['718 − 89: 718 − 80 = 638, 638 − 9 = 629.', 'Ответ: 629.']),
  pin('m_addsub', 1, 1010, 4, 1010, 15, '', ['106 + 336'], '442', ['106 + 336: 106 + 330 = 436, 436 + 6 = 442.', 'Ответ: 442.']),
  pin('m_addsub', 8, 1010, 4, 1050, 15, '', ['901 − 415'], '486', ['901 − 415: 901 − 410 = 491, 491 − 5 = 486.', 'Ответ: 486.']),
  pin('m_addsub', 5, 1060, 5, 980, 12, '', ['100 − 91'], '9', ['100 − 91: 99 − 91 = 8, и ещё 1 — 9.', 'Ответ: 9.']),
  pin('m_addsub', 1, 1060, 5, 1060, 12, '', ['1000 − 106'], '894', ['1000 − 106: 999 − 106 = 893, и ещё 1 — 894.', 'Ответ: 894.']),
  pin('m_addsub', 2, 1090, 5, 1140, 12, '', ['10⍽000 − 4477'], '5523', ['10⍽000 − 4477: 9999 − 4477 = 5522, и ещё 1 — 5523.', 'Ответ: 5523.']),
  pin('m_addsub', 1, 1120, 6, 1120, 15, '', ['1,7 + 26,9'], '28,6', ['Уравняй число знаков после запятой: 1,7 + 26,9 = 28,6.', 'Ответ: 28,6.']),
  pin('m_addsub', 2, 1180, 6, 1180, 15, '', ['3,93 − 3,5'], '0,43', ['Уравняй число знаков после запятой: 3,93 − 3,50 = 0,43.', 'Ответ: 0,43.']),
  pin('m_addsub', 1, 1220, 7, 1260, 20, '', ['1058 + 3355'], '4413', ['1058 + 3355: 1058 + 3350 = 4408, 4408 + 5 = 4413.', 'Ответ: 4413.']),
  pin('m_addsub', 2, 1220, 7, 1220, 20, '', ['4477 − 4087'], '390', ['4477 − 4087: 4477 − 4080 = 397, 397 − 7 = 390.', 'Ответ: 390.']),

  pin('m_mul', 1, 720, 0, 720, 6, '', ['3 × 2'], '6', ['3 × 2 = 3 + 3 = 6.', 'Ответ: 6.']),
  pin('m_mul', 5, 720, 0, 720, 6, '', ['2 × 5'], '10', ['2 × 5 = 5 + 5 = 10.', 'Ответ: 10.']),
  pin('m_mul', 1, 800, 1, 800, 6, '', ['8 × 4'], '32', ['8 × 4 = 5 × 4 + 3 × 4 = 20 + 12 = 32.', 'Ответ: 32.']),
  pin('m_mul', 4, 800, 1, 800, 6, '', ['6 × 7'], '42', ['6 × 7 = 6 × 5 + 6 × 2 = 30 + 12 = 42.', 'Ответ: 42.']),
  pin('m_mul', 12, 850, 2, 850, 8, '', ['392 × 1000'], '392⍽000', ['Умножить на 1000 — значит приписать три нуля: 392 × 1000 = 392⍽000.', 'Ответ: 392⍽000.']),
  pin('m_mul', 5, 850, 2, 850, 8, '', ['98 × 0,01'], '0,98', ['Умножить на 0,01 — то же, что разделить на 100: 98 : 100 = 0,98.', 'Ответ: 0,98.']),
  pin('m_mul', 1, 900, 3, 900, 10, '', ['44 × 2'], '88', ['44 × 2 = 40 × 2 + 4 × 2 = 80 + 8 = 88.', 'Ответ: 88.']),
  pin('m_mul', 1, 980, 4, 980, 12, '', ['47 × 3'], '141', ['47 × 3 = 40 × 3 + 7 × 3 = 120 + 21 = 141.', 'Ответ: 141.']),
  pin('m_mul', 5, 1060, 5, 1060, 15, '', ['84 × 25'], '2100', ['84 × 25 = 84 × 100 : 4 = 2100.', 'Ответ: 2100.']),
  pin('m_mul', 1, 1060, 5, 1060, 15, '', ['12 × 50'], '600', ['12 × 50 = 12 × 100 : 2 = 600.', 'Ответ: 600.']),
  pin('m_mul', 4, 1060, 5, 1060, 15, '', ['64 × 15'], '960', ['64 × 10 + половина от этого = 960.', 'Ответ: 960.']),
  pin('m_mul', 2, 1060, 5, 1060, 15, '', ['42 × 11'], '462', ['42 × 11 = 40 × 11 + 2 × 11 = 440 + 22 = 462.', 'Ответ: 462.']),
  pin('m_mul', 1, 1100, 6, 1100, 15, '', ['454 × 3'], '1362', ['454 × 3 = 400 × 3 + 54 × 3 = 1200 + 162 = 1362.', 'Ответ: 1362.']),
  pin('m_mul', 8, 1100, 6, 1100, 15, '', ['909 × 5'], '4545', ['909 × 5 = 900 × 5 + 9 × 5 = 4500 + 45 = 4545.', 'Ответ: 4545.']),
  pin('m_mul', 2, 1150, 7, 1150, 15, '', ['0,393 × 5'], '1,965', ['Умножь как целые: 393 × 5 = 1965. Отдели 3 знака запятой: 1,965.', 'Ответ: 1,965.']),
  pin('m_mul', 1, 1150, 7, 1150, 15, '', ['0,17 × 4'], '0,68', ['Умножь как целые: 17 × 4 = 68. Отдели 2 знака запятой: 0,68.', 'Ответ: 0,68.']),
  pin('m_mul', 1, 1200, 8, 1200, 20, '', ['26 × 12'], '312', ['26 × 12 = 20 × 12 + 6 × 12 = 240 + 72 = 312.', 'Ответ: 312.']),

  pin('m_div', 1, 760, 0, 760, 6, '', ['10 : 5'], '2', ['10 : 5 = 2, потому что 2 × 5 = 10.', 'Ответ: 2.']),
  pin('m_div', 1, 880, 1, 880, 10, '', ['55 : 5'], '11', ['55 : 5: 50 : 5 = 10, 5 : 5 = 1, вместе 11.', 'Ответ: 11.']),
  pin('m_div', 1, 900, 2, 900, 8, '', ['75 : 10'], '7,5', ['Разделить на 10 — значит перенести запятую на 1 знак влево: 75 : 10 = 7,5.', 'Ответ: 7,5.']),
  pin('m_div', 5, 900, 2, 900, 8, '', ['9005 : 1000'], '9,005', ['Разделить на 1000 — значит перенести запятую на 3 знака влево: 9005 : 1000 = 9,005.', 'Ответ: 9,005.']),
  pin('m_div', 4, 900, 2, 900, 8, '', ['681 : 0,01'], '68⍽100', ['Разделить на 0,01 — то же, что умножить на 100: 681 × 100 = 68⍽100.', 'Ответ: 68⍽100.']),
  pin('m_div', 1, 980, 3, 980, 12, '', ['280 : 8'], '35', ['280 : 8: 240 : 8 = 30, 40 : 8 = 5, вместе 35.', 'Ответ: 35.']),
  pin('m_div', 1, 1080, 4, 1080, 15, '', ['100 : 25'], '4', ['100 : 25 = 4, потому что 4 × 25 = 100.', 'Ответ: 4.']),
  pin('m_div', 2, 1080, 4, 1080, 15, '', ['2925 : 75'], '39', ['2925 : 75: 2250 : 75 = 30, 675 : 75 = 9, вместе 39.', 'Ответ: 39.']),
  pin('m_div', 29, 1080, 4, 1080, 15, '', ['600 : 20'], '30', ['600 : 20 = 30, потому что 30 × 20 = 600.', 'Ответ: 30.']),
  pin('m_div', 1, 1200, 5, 1200, 15, '', ['1 : 5'], '0,2', ['1 : 5 = 1/5 = 0,2.', 'Ответ: 0,2.']),
  pin('m_div', 1, 1250, 6, 1250, 20, '', ['0,4 : 0,2'], '2', ['Умножь оба числа на 10: 4 : 2 = 2.', 'Ответ: 2.']),
  pin('m_div', 7, 1250, 6, 1250, 20, '', ['0,9 : 0,15'], '6', ['Умножь оба числа на 100: 90 : 15 = 6.', 'Ответ: 6.']),
  pin('m_div', 48, 1250, 6, 1250, 20, '', ['1 : 0,125'], '8', ['Умножь оба числа на 1000: 1000 : 125 = 8.', 'Ответ: 8.']),

  pin('m_chain', 1, 850, 0, 850, 12, CHAIN_TEXT, ['2 + 42 + 23'], '67', ['2 + 42 = 44 → 44 + 23 = 67.', 'Ответ: 67.']),
  pin('m_chain', 1, 1010, 1, 950, 15, CHAIN_TEXT, ['17 × 2 + 31 − 14'], '51', ['17 × 2 = 34 → 34 + 31 = 65 → 65 − 14 = 51.', 'Ответ: 51.']),
  pin('m_chain', 4, 1010, 1, 1010, 15, CHAIN_TEXT, ['2 + 36 − 22 × 6'], '96', ['2 + 36 = 38 → 38 − 22 = 16 → 16 × 6 = 96.', 'Ответ: 96.']),
  pin('m_chain', 1, 1110, 2, 1050, 20, CHAIN_TEXT, ['17 × 2 + 31 − 14 − 31'], '20', ['17 × 2 = 34 → 34 + 31 = 65 → 65 − 14 = 51 → 51 − 31 = 20.', 'Ответ: 20.']),
  pin('m_chain', 4, 1110, 2, 1110, 20, CHAIN_TEXT, ['2 + 36 − 22 × 6 : 3'], '32', ['2 + 36 = 38 → 38 − 22 = 16 → 16 × 6 = 96 → 96 : 3 = 32.', 'Ответ: 32.']),
  pin('m_chain', 1, 1210, 3, 1150, 25, CHAIN_TEXT, ['17 × 2 × 2 − 15 − 32 + 45'], '66', ['17 × 2 = 34 → 34 × 2 = 68 → 68 − 15 = 53 → 53 − 32 = 21 → 21 + 45 = 66.', 'Ответ: 66.']),
  pin('m_chain', 2, 1210, 3, 1210, 25, CHAIN_TEXT, ['46 : 2 − 17 : 6 + 57 : 2'], '29', ['46 : 2 = 23 → 23 − 17 = 6 → 6 : 6 = 1 → 1 + 57 = 58 → 58 : 2 = 29.', 'Ответ: 29.']),

  pin('m_fact', 1, 900, 0, 900, 10, 'Запиши десятичной дробью: 1/5', [], '0,2', ['1/5 = 1 : 5 = 0,2.', 'Ответ: 0,2.']),
  pin('m_fact', 1, 1000, 0, 1000, 10, 'Запиши десятичной дробью: 5/8', [], '0,625', ['5/8 = 5 : 8 = 0,625.', 'Ответ: 0,625.']),
  pin('m_fact', 1, 950, 1, 950, 10, 'Сколько процентов составляет 1/5?', [], '20⍽%', ['1/5 = 0,2 = 20 %.', 'Ответ: 20⍽%.']),
  pin('m_fact', 1, 1050, 1, 1050, 10, 'Сколько процентов составляет 7/8?', [], '87,5⍽%', ['7/8 = 0,875 = 87,5 %.', 'Ответ: 87,5⍽%.']),
  pin('m_fact', 33, 1050, 1, 1050, 10, 'Сколько процентов составляет 1/3?', [], '33 1/3⍽%', ['1/3 = 0,333… = 33 1/3 %.', 'Ответ: 33 1/3⍽%.']),
  pin('m_fact', 4, 950, 2, 950, 10, 'Какую часть составляют 60 %? Запиши дробью.', [], '3/5', ['60 % = 60/100 = 3/5.', 'Ответ: 3/5.']),
  pin('m_fact', 4, 1050, 2, 1050, 10, 'Какую часть составляют 87,5 %? Запиши дробью.', [], '7/8', ['87,5 % = 87,5/100 = 7/8.', 'Ответ: 7/8.']),
  pin('m_fact', 7, 1050, 2, 1050, 10, 'Какую часть составляют 33 1/3 %? Запиши дробью.', [], '1/3', ['33 1/3 % = 33 1/3 : 100 = 1/3.', 'Ответ: 1/3.']),
  pin('m_fact', 9, 950, 3, 950, 10, '', ['13 × 13'], '169', ['13 × 13 = 13 × 10 + 13 × 3 = 169.', 'Ответ: 169.']),
  pin('m_fact', 2, 1050, 3, 1050, 10, '', ['24 × 24'], '576', ['24 × 24 = 24 × 20 + 24 × 4 = 576.', 'Ответ: 576.']),
  pin('m_fact', 1, 850, 4, 850, 10, 'Половина от 456', [], '228', ['456 : 2 = 228.', 'Ответ: 228.']),
  pin('m_fact', 5, 950, 4, 950, 10, 'Четверть от 912', [], '228', ['912 : 4 = 228.', 'Ответ: 228.']),
  pin('m_fact', 62, 950, 4, 950, 10, 'Треть от 483', [], '161', ['483 : 3 = 161.', 'Ответ: 161.']),
  pin('m_fact', 2, 950, 4, 950, 10, 'Сколько штук в 2,5 дюжины?', [], '30', ['Дюжина — 12 штук: 12 × 2,5 = 30.', 'Ответ: 30.']),

  pin('m_fracof', 1, 900, 0, 900, 12, '', ['1/4 от 168'], '42', ['Одна 4-я от 168 — 42.', 'Ответ: 42.']),
  pin('m_fracof', 1, 980, 1, 980, 12, '', ['2/5 от 85'], '34', ['Одна 5-я от 85 — 17. 2 таких — 17 × 2 = 34.', 'Ответ: 34.']),
  pin('m_fracof', 1, 1060, 2, 1060, 15, '', ['2/5 от 450'], '180', ['Одна 5-я от 450 — 90. 2 таких — 90 × 2 = 180.', 'Ответ: 180.']),
  pin('m_fracof', 1, 1150, 3, 1150, 15, '', ['1 1/3 от 42'], '56', ['1 1/3 = 4/3. 42 : 3 × 4 = 56.', 'Ответ: 56.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every stage of every pattern', () => {
    const all = { m_addsub: ADDSUB, m_mul: MUL, m_div: DIV, m_chain: CHAIN, m_fact: FACT, m_fracof: FRACOF };
    const want = Object.entries(all).flatMap(([id, checks]) => checks.stages.map(({ stage }) => `${id}:${String(stage)}`));
    const got = PINS.map(([id, , , p]) => `${id}:${String(p.stage)}`);
    expect([...new Set(got)].sort()).toEqual([...new Set(want)].sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));
const dOf = (items: readonly TaskItem[]): Set<number> => new Set(items.map((t) => t.difficulty));

describe('both branches of every surcharge come up', () => {
  it('m_addsub: two or more carries and fewer, at stages 3, 4 and 7', () => {
    expect(dOf(tasksAt('m_addsub', 930))).toEqual(new Set([930, 970]));
    expect(dOf(tasksAt('m_addsub', 1010))).toEqual(new Set([1010, 1050]));
    expect(dOf(tasksAt('m_addsub', 1220))).toEqual(new Set([1220, 1260]));
  });

  it('m_addsub: sums and differences about equally often where both are drawn', () => {
    for (const target of [700, 760, 850, 930, 1010, 1120, 1180, 1220]) {
      const share = tasksAt('m_addsub', target).filter((t) => t.params['kind'] === 'add').length / SEEDS.length;
      expect(share, `targetD ${String(target)}`).toBeGreaterThan(0.4);
      expect(share, `targetD ${String(target)}`).toBeLessThan(0.6);
    }
  });

  it('m_addsub stage 5: a = 10 000 (D 1140) only where the window reaches it, at targetD 1090', () => {
    const a = (target: number): Set<number> => new Set(tasksAt('m_addsub', target).map((t) => num(t.params, 'a')));
    expect(a(1090)).toEqual(new Set([100, 1000, 10_000]));
    expect(a(1060)).toEqual(new Set([100, 1000]));
  });

  it('m_chain (L-R27): no trap at stage 0; both variants at the D each stage is selected by, and from 960 on', () => {
    expect(dOf(tasksAt('m_chain', 850))).toEqual(new Set([850]));
    for (const [stage, pick] of CHAIN_PICK.entries()) {
      if (stage > 0) expect(dOf(tasksAt('m_chain', pick))).toEqual(new Set([row(CHAIN_D, stage), row(CHAIN_D, stage) + 60]));
    }
    expect(dOf(tasksAt('m_chain', 960))).toEqual(new Set([950, 1010]));
    expect(dOf(tasksAt('m_chain', 1061))).toEqual(new Set([1050, 1110]));
  });

  it('m_chain (L-R27): the trap in 35–65 % of 1000 tasks at 1010, 1110 and 1210', () => {
    for (const [stage, pick] of CHAIN_PICK.entries()) {
      if (stage === 0) continue;
      const traps = Array.from({ length: 1000 }, (_, i) => generateTask('m_chain', i + 1, pick)).filter((t) => t.difficulty === row(CHAIN_D, stage) + 60).length;
      expect(traps, `targetD ${String(pick)}`).toBeGreaterThanOrEqual(350);
      expect(traps, `targetD ${String(pick)}`).toBeLessThanOrEqual(650);
    }
  });
});

describe('every element of a finite table comes up (Р10)', () => {
  it('m_fact: the sets of variants a–e', () => {
    const seen = new Set(
      [850, 900, 950, 1000, 1050].flatMap((target) =>
        tasksAt('m_fact', target).map((t) => {
          const p = t.params;
          switch (p['kind']) {
            case 'decimal':
              return `a ${fractionOf(p)}`;
            case 'percent':
              return `b ${fractionOf(p)}`;
            case 'fraction':
              return `c ${str(p, 'p')}`;
            case 'square':
              return `d ${String(num(p, 'n'))}`;
            case 'part':
              return `e ${PART_NAMES[num(p, 'by')] ?? ''}`;
            default:
              return `e ${ru(num(p, 'k'))} дюжины`;
          }
        }),
      ),
    );
    const want = [
      ...[...FRACTIONS_EASY, ...FRACTIONS_HARD].map((f) => `a ${f}`),
      ...[...FRACTIONS_EASY, ...FRACTIONS_HARD, ...THIRDS].map((f) => `b ${f}`),
      ...[...PERCENTS_EASY, ...PERCENTS_HARD].map((p) => `c ${p}`),
      ...[...SQUARES_EASY, ...SQUARES_HARD].map((n) => `d ${String(n)}`),
      'e Половина',
      'e Четверть',
      'e Треть',
      ...DOZENS.map((k) => `e ${ru(k)} дюжины`),
    ];
    expect([...seen].sort()).toEqual([...want].sort());
  });

  it('m_mul stage 0: all 16 products of 2…5', () => {
    const seen = new Set(tasksAt('m_mul', 720).map((t) => `${String(num(t.params, 'a'))}×${String(num(t.params, 'b'))}`));
    expect(seen.size).toBe(16);
  });
});
