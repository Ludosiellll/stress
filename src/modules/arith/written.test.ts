/**
 * «Счёт на бумаге» (spec §2.8): the five patterns on the generator test kit (G1–G10). The references, conditions, D,
 * times and solution lines are written anew from the spec's tables. The column work of every task is the layout of
 * column.ts for the task's own numbers (§2.5), and the number its last line shows is the answer; w_mixed has none.
 * Then a pinned example per stage and per branch of a solution template, and the checks the kit cannot make by itself
 * (both branches of a surcharge, every element of a short table).
 */
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { fDec, fDiv, fEq, fMul, frac, type Frac } from '../../../tests/kit/bigFrac';
import { checkItem, describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { longDivision, longMultiplication, type ColumnLayout, type Dec } from './column';
import { DEFS } from './written';

// ---------------------------------------------------------------------------------------------------------------
// Reading params and tasks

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

/** A cheap check for `conditions` (a vitest expect costs about 10 µs, these run some 7000 times a pattern). */
function need(ok: boolean, what: () => string): asserts ok {
  if (!ok) throw new Error(what());
}

const isInt = (x: number): boolean => Number.isInteger(x);
const inRange = (x: number, lo: number, hi: number): boolean => isInt(x) && x >= lo && x <= hi;

function gcdOf(a: number, b: number): number {
  return b === 0 ? a : gcdOf(b, a % b);
}

/** The stage's value from a table; a stage the table has not is an error. */
function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

/** The places of a JS number by its shortest decimal notation: 7,36 → 2. */
const placesOf = (x: number): number => (String(x).split('.')[1] ?? '').length;

/** A positive decimal param as digits and scale by its shortest notation: 7,36 → 736 / 10^2, 0,06 → 6 / 10^2. */
function decOf(x: number): Dec {
  return { digits: Number(String(x).replace('.', '')), scale: placesOf(x) };
}

/** The places of the finite decimal of f; null when it repeats (the denominator has a prime factor but 2 and 5). */
function fPlaces(f: Frac): number | null {
  let rest = f.d;
  while (rest % 2n === 0n) rest /= 2n;
  while (rest % 5n === 0n) rest /= 5n;
  if (rest !== 1n) return null;
  let k = 0;
  while ((f.n * 10n ** BigInt(k)) % f.d !== 0n) k += 1;
  return k;
}

const SECOND = 1000;
const TEXT = 'Вычисли на бумаге:';
const ROUND_TEXT = 'Вычисли на бумаге. Округли до сотых:';
/** Every notation with the same value is accepted (§2.4.3, the default row). */
const ANY_FORM = ['integer', 'decimal', 'fraction', 'mixed'];

/** The value of the answer. */
function answerOf(item: TaskItem): Frac {
  need(item.answer.kind === 'number', () => 'not a number answer');
  return frac(item.answer.value.n, item.answer.value.d);
}

/** The answer spec: no unit, not reduced, and the given forms, places and display. */
function answerIs(item: TaskItem, forms: readonly string[], places: number | null, display?: string): void {
  const a = item.answer;
  need(a.kind === 'number' && a.unitLabel === null && !a.reduced && a.places === places, () => 'not a plain number answer');
  need(JSON.stringify(a.forms) === JSON.stringify(forms), () => `forms ${a.forms.join(', ')}`);
  need(display === undefined || a.display === display, () => `display ${a.display}, not ${String(display)}`);
}

/** «Вычисли на бумаге:» and the expression as the one monospace line (Р20). */
function expression(item: TaskItem, want: string, text = TEXT): void {
  const { prompt } = item;
  need(prompt.kind === 'text', () => `a ${prompt.kind} prompt`);
  need(prompt.text === text, () => `text «${prompt.text}», not «${text}»`);
  need(prompt.lines.length === 1 && prompt.lines[0] === want, () => `lines «${prompt.lines.join(' | ')}», not «${want}»`);
}

/** The solution lines, every one of them as the template of §2.8 gives it for these numbers. */
function solution(item: TaskItem, want: readonly string[]): void {
  need(isDeepStrictEqual(item.solution, want), () => `solution «${item.solution.join(' / ')}», not «${want.join(' / ')}»`);
}

// ---------------------------------------------------------------------------------------------------------------
// Russian notation, written here apart from fmt

/** Whole-number digits with NBSP groups of three from 10 000 on. */
function group(digits: string): string {
  return digits.length >= 5 ? digits.replace(/\B(?=(\d{3})+$)/g, NBSP) : digits;
}

/** A non-negative f with exactly `places` decimals, cut (not rounded) there: «184,00», «15,384», «0,144». */
function fixed(f: Frac, places: number): string {
  const text = ((f.n * 10n ** BigInt(places)) / f.d).toString().padStart(places + 1, '0');
  const whole = group(text.slice(0, text.length - places));
  return places === 0 ? whole : `${whole},${text.slice(text.length - places)}`;
}

/** A finite decimal without trailing zeros: «103,04», «15 022». */
function ru(f: Frac): string {
  const places = fPlaces(f);
  if (places === null) throw new Error(`${String(f.n)}/${String(f.d)} has no finite decimal`);
  return fixed(f, places);
}

const ruN = (x: number): string => ru(fDec(x));

/** «знак», «знака» after 1…3 places (§2.5 counts 1–3 here). */
function signWord(k: number): string {
  need(k >= 1 && k <= 3, () => `${String(k)} places`);
  return k === 1 ? 'знак' : 'знака';
}

// ---------------------------------------------------------------------------------------------------------------
// The column work (§2.5)

function columnOf(item: TaskItem): ColumnLayout {
  const layout = item.column;
  need(layout !== null, () => 'no column work');
  return layout;
}

/** The number a row of the layout shows in its result cells: the digits, and the comma after a flagged cell. */
function rowNumber(layout: ColumnLayout, row: number): Frac {
  const text = layout.cells
    .filter((c) => c.row === row && c.role === 'result')
    .sort((x, y) => x.col - y.col)
    .map((c) => c.ch + (c.comma ? ',' : ''))
    .join('');
  return fDec(text);
}

// ---------------------------------------------------------------------------------------------------------------
// w_mul

const MUL_D = [850, 920, 1020, 1120, 1220, 1320];
const MUL_T = [45, 60, 90, 120, 150, 180];
/** §2.8: a from … to, b from … to, by stage. */
const MUL_RANGES: readonly (readonly [number, number, number, number])[] = [
  [12, 99, 3, 9],
  [101, 999, 3, 9],
  [12, 99, 12, 99],
  [101, 999, 12, 99],
  [1001, 9999, 12, 99],
  [101, 999, 101, 999],
];

/**
 * §2.8, w_mul: a times each digit of b from the right; the place where each partial product ends (L-R29: «конец под
 * цифрой …», not «со сдвигом на разряд»); a zero digit of b gets no row, and the line says so.
 */
function mulSolution(a: number, b: number): string[] {
  const total = ruN(a * b);
  const answer = `Ответ: ${total}.`;
  if (b < 10) return [`${ruN(a)} × ${String(b)} = ${total}.`, answer];
  const digits = String(b).split('').reverse().map(Number);
  const times = (place: number): string => {
    const d = row(digits, place);
    return `${ruN(a)} × ${String(d)} = ${ruN(a * d)}`;
  };
  let others: string;
  if (digits.length === 2) others = `${times(1)} — сдвигаем влево: конец под цифрой десятков.`;
  else if (row(digits, 1) !== 0) others = `${times(1)} — конец под цифрой десятков, ${times(2)} — под цифрой сотен.`;
  else others = `Цифра десятков в ${String(b)} — 0: строку не пишем; ${times(2)} — конец под цифрой сотен.`;
  return [`${times(0)}.`, others, `Складываем: ${total}.`, answer];
}

/** A zero among the inner digits of a (the first is never 0, the last is not by the conditions). */
const zeroInside = (a: number): boolean => String(a).slice(1, -1).includes('0');

const W_MUL: PatternChecks = {
  stages: MUL_D.map((target, stage) => ({ stage, target })),
  reference: { mul: (p) => fMul(frac(num(p, 'a')), frac(num(p, 'b'))) },
  conditions: (item) => {
    const p = item.params;
    const [stage, a, b] = [num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    const [aLo, aHi, bLo, bHi] = row(MUL_RANGES, stage);
    need(inRange(a, aLo, aHi) && inRange(b, bLo, bHi), () => `stage ${String(stage)}: a in ${String(aLo)}…${String(aHi)}, b in ${String(bLo)}…${String(bHi)}`);
    need(a % 10 !== 0 && b % 10 !== 0, () => 'a factor ends in 0');
    answerIs(item, ANY_FORM, null);
    expression(item, `${ruN(a)} × ${ruN(b)}`);
    const layout = columnOf(item);
    need(isDeepStrictEqual(layout, longMultiplication({ digits: a, scale: 0 }, { digits: b, scale: 0 })), () => 'the column is not the layout of a × b');
    need(fEq(rowNumber(layout, layout.rows - 1), answerOf(item)), () => 'the total of the column is not the answer');
    solution(item, mulSolution(a, b));
  },
  difficulty: (p) => row(MUL_D, num(p, 'stage')) + (zeroInside(num(p, 'a')) ? 40 : 0),
  limitMs: (p) => row(MUL_T, num(p, 'stage')) * SECOND,
  mustSee: {
    'a zero inside a (+40)': (item) => item.difficulty === row(MUL_D, num(item.params, 'stage')) + 40,
    'a zero tens digit of a three-digit b': (item) => String(item.params['b']).length === 3 && String(item.params['b']).charAt(1) === '0',
    'a product of five digits': (item) => num(item.params, 'a') * num(item.params, 'b') >= 10_000,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// w_muldec

const MULDEC_D = [1050, 1200, 1320];
const MULDEC_T = [75, 120, 150];

/** §2.8, w_muldec: the product of the digits, then as many places as the factors have together. */
function mulDecSolution(a: number, b: number): string[] {
  const [x, y] = [decOf(a), decOf(b)];
  const places = x.scale + y.scale;
  const digits = x.digits * y.digits;
  // The column writes the total in full (184,00); the answer drops the zeros at the end (184).
  const written = fixed(frac(digits, 10 ** places), places);
  const shown = ru(fMul(fDec(a), fDec(b)));
  const separated = written === shown ? shown : `${written} = ${shown}`;
  return [
    `Умножь как целые: ${group(String(x.digits))} × ${group(String(y.digits))} = ${group(String(digits))}.`,
    `В множителях вместе ${String(places)} ${signWord(places)} после запятой — отделяем столько же: ${separated}.`,
    `Ответ: ${shown}.`,
  ];
}

const W_MULDEC: PatternChecks = {
  stages: MULDEC_D.map((target, stage) => ({ stage, target })),
  reference: { mul: (p) => fMul(fDec(num(p, 'a')), fDec(num(p, 'b'))) },
  conditions: (item) => {
    const p = item.params;
    const [stage, a, b] = [num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    const [x, y] = [decOf(a), decOf(b)];
    const [k, m] = [x.scale, y.scale];
    switch (stage) {
      case 0:
        need((k === 1 || k === 2) && inRange(x.digits, 101, 999) && m === 0 && inRange(b, 2, 9), () => 'stage 0: a = x / 10^k, x in 101…999, k 1 or 2; b in 2…9');
        break;
      case 1:
        need(k === 2 && inRange(x.digits, 101, 999) && m === 0 && inRange(b, 11, 49), () => 'stage 1: a = x / 100, x in 101…999; b in 11…49');
        break;
      case 2:
        need((k === 1 || k === 2) && (m === 1 || m === 2) && k + m <= 3, () => 'stage 2: k, m of 1, 2 with k + m ≤ 3');
        need(inRange(x.digits, 12, 999) && inRange(y.digits, 12, 99), () => 'stage 2: x in 12…999, y in 12…99');
        break;
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    // §2.8: x and y are not multiples of 10, an integer b neither (the shortest notation of a decimal ends in a nonzero digit).
    need(x.digits % 10 !== 0 && y.digits % 10 !== 0, () => 'x or y is a multiple of 10');
    const places = fPlaces(answerOf(item));
    need(places !== null && places <= 3, () => 'the answer has more than three places');
    answerIs(item, ANY_FORM, null);
    expression(item, `${ruN(a)} × ${ruN(b)}`);
    const layout = columnOf(item);
    need(isDeepStrictEqual(layout, longMultiplication(x, y)), () => 'the column is not the layout of a × b');
    need(fEq(rowNumber(layout, layout.rows - 1), answerOf(item)), () => 'the total of the column is not the answer');
    solution(item, mulDecSolution(a, b));
  },
  difficulty: (p) => row(MULDEC_D, num(p, 'stage')),
  limitMs: (p) => row(MULDEC_T, num(p, 'stage')) * SECOND,
  mustSee: {
    'zeros at the end of the written product': (item) => {
      const [a, b] = [num(item.params, 'a'), num(item.params, 'b')];
      return (decOf(a).digits * decOf(b).digits) % 10 === 0;
    },
    'one place in the factors': (item) => placesOf(num(item.params, 'a')) + placesOf(num(item.params, 'b')) === 1,
    'three places in the factors': (item) => placesOf(num(item.params, 'a')) + placesOf(num(item.params, 'b')) === 3,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// w_div

const DIV_D = [900, 1020, 1150, 1260, 1400];
const DIV_T = [60, 75, 120, 150, 180];
/** §2.8: b from … to, q from … to, a = b·q from … to, by stage. */
const DIV_RANGES: readonly (readonly [number, number, number, number, number, number])[] = [
  [3, 9, 34, 199, 100, 999],
  [3, 9, 201, 1999, 1000, 9999],
  [12, 49, 23, 199, 1000, 9999],
  [12, 99, 101, 999, 10_000, 99_999],
  [101, 250, 23, 199, 10_000, 99_999],
];

/** The first partial dividend: the shortest beginning of a that is not below b. */
function firstPartial(a: number, b: number): number {
  const digits = String(a);
  let n = 0;
  for (let i = 0; n < b; i++) n = n * 10 + Number(digits.charAt(i));
  return n;
}

/**
 * §2.8, w_div. The first line of the spec («{n₁} : {b} = {q₁}, остаток {r₁}») is not an equality when r₁ > 0; it
 * names the digit of the quotient and the product it subtracts instead, as the column shows them.
 */
function divSolution(a: number, b: number): string[] {
  const n = firstPartial(a, b);
  const q = Math.floor(n / b);
  return [
    `Первое неполное делимое — ${String(n)}: в частном ${String(q)}, ${String(b)} × ${String(q)} = ${String(b * q)}, остаток ${String(n - b * q)}.`,
    'Сносим цифры по одной; если число меньше делителя — в частном 0.',
    `Ответ: ${ruN(a / b)}.`,
  ];
}

const W_DIV: PatternChecks = {
  stages: DIV_D.map((target, stage) => ({ stage, target })),
  reference: { div: (p) => fDiv(frac(num(p, 'a')), frac(num(p, 'b'))) },
  conditions: (item) => {
    const p = item.params;
    const [stage, a, b] = [num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    const [bLo, bHi, qLo, qHi, aLo, aHi] = row(DIV_RANGES, stage);
    const q = a / b;
    need(inRange(b, bLo, bHi) && inRange(q, qLo, qHi) && inRange(a, aLo, aHi), () => `stage ${String(stage)}: b, q, a = b·q outside the table`);
    need(b % 10 !== 0, () => 'the divisor is a multiple of 10');
    need(stage !== 1 || String(q).includes('0'), () => 'stage 1: no 0 in the quotient');
    answerIs(item, ANY_FORM, null);
    expression(item, `${ruN(a)} : ${ruN(b)}`);
    const layout = columnOf(item);
    need(isDeepStrictEqual(layout, longDivision({ digits: a, scale: 0 }, { digits: b, scale: 0 }, { places: null })), () => 'the column is not the layout of a : b');
    need(fEq(rowNumber(layout, 1), answerOf(item)), () => 'the quotient of the column is not the answer');
    solution(item, divSolution(a, b));
  },
  difficulty: (p) => {
    const stage = num(p, 'stage');
    return row(DIV_D, stage) + (stage >= 2 && String(num(p, 'a') / num(p, 'b')).includes('0') ? 40 : 0);
  },
  limitMs: (p) => row(DIV_T, num(p, 'stage')) * SECOND,
  mustSee: {
    'stage 0: a quotient ending in 0': (item) => item.params['stage'] === 0 && (num(item.params, 'a') / num(item.params, 'b')) % 10 === 0,
    'stage 1: a 0 inside the quotient': (item) => item.params['stage'] === 1 && String(num(item.params, 'a') / num(item.params, 'b')).slice(0, -1).includes('0'),
    'stage 1: a quotient ending in 0': (item) => item.params['stage'] === 1 && (num(item.params, 'a') / num(item.params, 'b')) % 10 === 0,
    'stage 2: a 0 in the quotient (+40)': (item) => item.difficulty === 1190,
    'stage 3: a 0 in the quotient (+40)': (item) => item.difficulty === 1300,
    'stage 4: a 0 in the quotient (+40)': (item) => item.difficulty === 1440,
    'a first step without a remainder': (item) => {
      const [a, b] = [num(item.params, 'a'), num(item.params, 'b')];
      return firstPartial(a, b) % b === 0;
    },
    'a first partial dividend of four digits': (item) => firstPartial(num(item.params, 'a'), num(item.params, 'b')) >= 1000,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// w_divdec

const DIVDEC_D = [1100, 1200, 1300, 1400, 1450];
const DIVDEC_T = [90, 120, 120, 150, 150];
const STAGE1_DIVISORS = [4, 8, 16, 25, 40, 125];
const STAGE2_DIGITS = [2, 4, 5, 8, 12, 15, 25, 35, 125];
const STAGE4_DIVISORS = [3, 6, 7, 9, 11, 12, 13];

/** The exact value «half up» at hundredths: ⌊100·q + 1/2⌋ / 100. */
function hundredths(q: Frac): Frac {
  return frac((200n * q.n + q.d) / (2n * q.d), 100n);
}

/** §2.8, w_divdec, by stage (the cells of L-R40). */
function divDecSolution(stage: number, a: number, b: number): string[] {
  const q = fDiv(fDec(a), fDec(b));
  if (stage === 4) {
    const cut = fixed(q, 3);
    const rounded = fixed(hundredths(q), 2);
    return [`${ruN(a)} : ${ruN(b)} = ${cut}…`, `Следующая цифра — ${cut.charAt(cut.length - 1)}: округляем до сотых — ${rounded}.`, `Ответ: ${rounded}.`];
  }
  const answer = `Ответ: ${ru(q)}.`;
  if (stage === 0) return ['Дели как целые; запятую в частном ставь, когда кончилась целая часть делимого.', answer];
  if (stage === 1) {
    const step = a < b ? `${ruN(a)} меньше ${ruN(b)}: пиши в частном 0 и запятую, потом сноси нули.` : 'Когда цифры делимого кончатся, поставь в частном запятую и сноси нули.';
    return [step, 'Если после сноса число меньше делителя — в частном 0.', answer];
  }
  const k = placesOf(b);
  const shift = frac(10 ** k);
  const [moved, divisor] = [ru(fMul(fDec(a), shift)), ru(fMul(fDec(b), shift))];
  return [`Перенеси запятую в обоих числах на ${String(k)} ${signWord(k)} вправо: ${moved} : ${divisor}.`, `${moved} : ${divisor} = ${ru(q)}.`, answer];
}

const W_DIVDEC: PatternChecks = {
  stages: DIVDEC_D.map((target, stage) => ({ stage, target })),
  reference: {
    div: (p) => fDiv(fDec(num(p, 'a')), fDec(num(p, 'b'))),
    round: (p) => hundredths(fDiv(fDec(num(p, 'a')), fDec(num(p, 'b')))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, a, b] = [str(p, 'kind'), num(p, 'stage'), num(p, 'a'), num(p, 'b')];
    const q = fDiv(fDec(a), fDec(b));
    const places = fPlaces(q);
    need(kind === (stage === 4 ? 'round' : 'div'), () => `kind ${kind} at stage ${String(stage)}`);
    switch (stage) {
      case 0: {
        // Not the table's: 10 is in U[2..12], and a division by 10 is a move of the comma, not a written division.
        need(inRange(b, 2, 12) && b !== 10, () => 'stage 0: b in 2…12 but 10');
        need(places === 1 || places === 2, () => 'stage 0: q = y / 10^k with k of 1, 2');
        need(inRange(Number(fMul(q, frac(10 ** places)).n), 2, 999), () => 'stage 0: y in 2…999');
        need(!isInt(a), () => 'stage 0: the dividend is not fractional');
        break;
      }
      case 1:
        need(STAGE1_DIVISORS.includes(b) && inRange(a, 3, 999) && a % b !== 0, () => 'stage 1: b of the list, a in 3…999 not a multiple of b');
        need(places !== null && places <= 3, () => 'stage 1: the quotient has more than three places');
        break;
      case 2: {
        const k = placesOf(b);
        need(k >= 1 && k <= 3 && STAGE2_DIGITS.includes(decOf(b).digits), () => 'stage 2: b = y / 10^k, y of the list, k of 1…3');
        // L-R40: the quotient from 12 on (the table's U[2..400] gave «3 : 1,5» at D 1300).
        need(q.d === 1n && q.n >= 12n && q.n <= 400n, () => 'stage 2: q in 12…400');
        need(placesOf(a) <= 3, () => 'stage 2: a has more than three places');
        break;
      }
      case 3: {
        const y = decOf(b);
        need(y.scale === 1 && inRange(y.digits, 12, 99) && y.digits % 10 !== 0, () => 'stage 3: b = y / 10, y in 12…99 not a multiple of 10');
        const z = Number(fMul(q, frac(10)).n);
        need(places === 1 && inRange(z, 12, 199) && z % 10 !== 0, () => 'stage 3: q = z / 10, z in 12…199 not a multiple of 10');
        need(!isInt(a), () => 'stage 3: the dividend is not fractional');
        break;
      }
      case 4:
        need(inRange(a, 10, 999) && STAGE4_DIVISORS.includes(b), () => 'stage 4: a in 10…999, b of the list');
        need(places === null, () => 'stage 4: the quotient is finite');
        break;
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    if (stage === 4) answerIs(item, ['integer', 'decimal'], 2);
    else answerIs(item, ANY_FORM, null);
    expression(item, `${ruN(a)} : ${ruN(b)}`, stage === 4 ? ROUND_TEXT : TEXT);
    const layout = columnOf(item);
    need(isDeepStrictEqual(layout, longDivision(decOf(a), decOf(b), { places: stage === 4 ? 2 : null })), () => 'the column is not the layout of a : b');
    const quotient = rowNumber(layout, 1);
    if (stage === 4) {
      // The column stops at the third place (§2.5); the note rounds it, and it is the second line of the solution.
      need(fEq(quotient, frac((q.n * 1000n) / q.d, 1000n)), () => 'the quotient of the column is not cut at the third place');
      need(fEq(hundredths(quotient), answerOf(item)), () => 'the quotient of the column does not round to the answer');
      need(item.solution[1] === layout.notes.at(-1), () => 'the second solution line is not the note of the column');
    } else {
      need(fEq(quotient, answerOf(item)), () => 'the quotient of the column is not the answer');
    }
    solution(item, divDecSolution(stage, a, b));
  },
  difficulty: (p) => row(DIVDEC_D, num(p, 'stage')),
  limitMs: (p) => row(DIVDEC_T, num(p, 'stage')) * SECOND,
  mustSee: {
    'stage 0: a quotient below 0,1': (item) => item.params['stage'] === 0 && num(item.params, 'a') < 0.1 * num(item.params, 'b'),
    'stage 1: a dividend below the divisor': (item) => item.params['stage'] === 1 && num(item.params, 'a') < num(item.params, 'b'),
    'stage 4: a dividend below the divisor': (item) => item.params['stage'] === 4 && num(item.params, 'a') < num(item.params, 'b'),
    ...Object.fromEntries(
      [0, 1, 2, 3, 4].map((stage) => [`stage ${String(stage)}: a 0 in the quotient after a bring-down`, (item: TaskItem) => item.params['stage'] === stage && zeroBroughtDown(item)]),
    ) as Record<string, (item: TaskItem) => boolean>,
    'stage 1: a dividend above the divisor': (item) => item.params['stage'] === 1 && num(item.params, 'a') > num(item.params, 'b'),
    'stage 2: an integer dividend': (item) => item.params['stage'] === 2 && isInt(num(item.params, 'a')),
    'stage 2: a divisor of three places': (item) => item.params['stage'] === 2 && placesOf(num(item.params, 'b')) === 3,
    'stage 4: rounded up': (item) => item.params['kind'] === 'round' && thirdPlace(item) >= 5,
    'stage 4: rounded down': (item) => item.params['kind'] === 'round' && thirdPlace(item) <= 4,
  },
};

/**
 * A 0 in the quotient that a bring-down below the divisor puts there: any 0 digit of the quotient as the column
 * writes it (three places at stage 4), but the leading «0» of «0,…».
 */
function zeroBroughtDown(item: TaskItem): boolean {
  const q = fDiv(fDec(num(item.params, 'a')), fDec(num(item.params, 'b')));
  const written = item.params['stage'] === 4 ? fixed(q, 3) : ru(q);
  return written.replace(/^0,/, '').includes('0');
}

/** The digit at the third place of a : b, which decides the rounding to hundredths. */
function thirdPlace(item: TaskItem): number {
  const cut = fixed(fDiv(fDec(num(item.params, 'a')), fDec(num(item.params, 'b'))), 3);
  return Number(cut.charAt(cut.length - 1));
}

// ---------------------------------------------------------------------------------------------------------------
// w_mixed

const MIXED_D = [1150, 1250, 1350, 1350];
const MIXED_T = [90, 120, 150, 150];
const MIXED_KINDS = ['mul_int', 'div_int', 'div_mixed', 'mul_mixed'];
/** §2.8 stage 2: the quotients r. */
const RATIOS: readonly Frac[] = [frac(2), frac(3), frac(4), frac(5), frac(6), frac(8), frac(3, 2), frac(5, 2)];

interface Mixed {
  w: number;
  k: number;
  n: number;
}

const mixedAt = (p: Params, suffix: string): Mixed => ({ w: num(p, `w${suffix}`), k: num(p, `k${suffix}`), n: num(p, `n${suffix}`) });
const mixedValue = (m: Mixed): Frac => frac(m.w * m.n + m.k, m.n);
const mixedText = (m: Mixed): string => `${String(m.w)} ${String(m.k)}/${String(m.n)}`;
const improperText = (m: Mixed): string => `${String(m.w * m.n + m.k)}/${String(m.n)}`;
/** m = w k/n of the table (stage 0): n of 2…5, w of 1…4, 1 ≤ k < n, k and n coprime. */
const ofTable = (m: Mixed): boolean => [2, 3, 4, 5].includes(m.n) && inRange(m.w, 1, 4) && inRange(m.k, 1, m.n - 1) && gcdOf(m.k, m.n) === 1;

/** The answer of w_mixed as shown: an integer, or the whole part and the proper fraction («3 1/3»). */
function shownMixed(f: Frac): string {
  const rest = f.n % f.d;
  return rest === 0n ? group(String(f.n / f.d)) : `${String((f.n - rest) / f.d)} ${String(rest)}/${String(f.d)}`;
}

/** «P/Q», then its lowest terms when they differ and the value is not an integer, then the answer. */
function reduction(numerator: number, denominator: number): string {
  const value = frac(numerator, denominator);
  const lowest = value.d !== 1n && value.d !== BigInt(denominator) ? ` = ${String(value.n)}/${String(value.d)}` : '';
  return `${String(numerator)}/${String(denominator)}${lowest} = ${shownMixed(value)}`;
}

/** §2.8, w_mixed: the mixed numbers as improper fractions, then the action and the reduction. */
function mixedSolution(p: Params): string[] {
  const kind = str(p, 'kind');
  if (kind === 'mul_int' || kind === 'div_int') {
    const m = mixedAt(p, '');
    const N = num(p, 'N');
    const top = m.w * m.n + m.k;
    const result = kind === 'mul_int' ? fMul(mixedValue(m), frac(N)) : fDiv(frac(N), mixedValue(m));
    const step =
      kind === 'mul_int'
        ? `${improperText(m)} × ${String(N)} = ${String(top)} × (${String(N)} : ${String(m.n)}) = ${String(top)} × ${String(N / m.n)} = ${shownMixed(result)}.`
        : `${String(N)} : ${improperText(m)} = ${String(N)} × ${String(m.n)}/${String(top)} = ${shownMixed(result)}.`;
    return [`${mixedText(m)} = ${improperText(m)}.`, step, `Ответ: ${shownMixed(result)}.`];
  }
  const [m1, m2] = [mixedAt(p, '1'), mixedAt(p, '2')];
  const [top1, top2] = [m1.w * m1.n + m1.k, m2.w * m2.n + m2.k];
  const result = kind === 'div_mixed' ? fDiv(mixedValue(m1), mixedValue(m2)) : fMul(mixedValue(m1), mixedValue(m2));
  const step =
    kind === 'div_mixed'
      ? `${improperText(m1)} : ${improperText(m2)} = ${improperText(m1)} × ${String(m2.n)}/${String(top2)} = ${reduction(top1 * m2.n, m1.n * top2)}.`
      : `${improperText(m1)} × ${improperText(m2)} = ${reduction(top1 * top2, m1.n * m2.n)}.`;
  return [`${mixedText(m1)} = ${improperText(m1)}, ${mixedText(m2)} = ${improperText(m2)}.`, step, `Ответ: ${shownMixed(result)}.`];
}

const W_MIXED: PatternChecks = {
  stages: MIXED_D.map((target, stage) => ({ stage, target })),
  reference: {
    mul_int: (p) => fMul(mixedValue(mixedAt(p, '')), frac(num(p, 'N'))),
    div_int: (p) => fDiv(frac(num(p, 'N')), mixedValue(mixedAt(p, ''))),
    div_mixed: (p) => fDiv(mixedValue(mixedAt(p, '1')), mixedValue(mixedAt(p, '2'))),
    mul_mixed: (p) => fMul(mixedValue(mixedAt(p, '1')), mixedValue(mixedAt(p, '2'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage] = [str(p, 'kind'), num(p, 'stage')];
    need(kind === row(MIXED_KINDS, stage), () => `kind ${kind} at stage ${String(stage)}`);
    let line: string;
    switch (stage) {
      case 0: {
        const [m, N] = [mixedAt(p, ''), num(p, 'N')];
        need(ofTable(m), () => 'stage 0: m is not of the table');
        need(N % m.n === 0 && inRange(N / m.n, 1, 12), () => 'stage 0: N = n·t, t in 1…12');
        line = `${mixedText(m)} × ${String(N)}`;
        break;
      }
      case 1: {
        const [m, N] = [mixedAt(p, ''), num(p, 'N')];
        const top = m.w * m.n + m.k;
        need(ofTable(m), () => 'stage 1: m is not of the table');
        need(N % top === 0 && inRange(N / top, 2, 5), () => 'stage 1: N = t·(wn + k), t in 2…5');
        line = `${String(N)} : ${mixedText(m)}`;
        break;
      }
      case 2: {
        const [m1, m2] = [mixedAt(p, '1'), mixedAt(p, '2')];
        need(ofTable(m2), () => 'stage 2: m₂ is not of the table');
        // §2.8: m₁ = r·m₂ is a mixed number with a denominator of at most 8.
        need(m1.w >= 1 && inRange(m1.n, 2, 8) && inRange(m1.k, 1, m1.n - 1) && gcdOf(m1.k, m1.n) === 1, () => 'stage 2: m₁ is not a mixed number with a denominator of at most 8');
        const r = fDiv(mixedValue(m1), mixedValue(m2));
        need(RATIOS.some((x) => fEq(x, r)), () => `stage 2: the quotient ${String(r.n)}/${String(r.d)} is not of the table`);
        line = `${mixedText(m1)} : ${mixedText(m2)}`;
        break;
      }
      case 3: {
        const [m1, m2] = [mixedAt(p, '1'), mixedAt(p, '2')];
        need(ofTable(m1) && ofTable(m2), () => 'stage 3: a factor is not of the table');
        const product = fMul(mixedValue(m1), mixedValue(m2));
        need(product.d <= 12n, () => 'stage 3: the product is not an integer or a mixed number with a denominator of at most 12');
        line = `${mixedText(m1)} × ${mixedText(m2)}`;
        break;
      }
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    // §2.8: no column work; the answer is an integer or a mixed number, every notation of it accepted.
    need(item.column === null, () => 'w_mixed has a column');
    answerIs(item, ANY_FORM, null, 'mixed');
    expression(item, line);
    solution(item, mixedSolution(p));
  },
  difficulty: (p) => row(MIXED_D, num(p, 'stage')),
  limitMs: (p) => row(MIXED_T, num(p, 'stage')) * SECOND,
  // A product of stage 3 such as 3 1/3 has no finite decimal (§2.8: an integer or a mixed number).
  answerRule: { maxPlaces: null },
  mustSee: {
    'stage 0: t = 1': (item) => item.params['kind'] === 'mul_int' && item.params['N'] === item.params['n'],
    'stage 2: a quotient of 1 1/2 or 2 1/2': (item) => item.params['kind'] === 'div_mixed' && answerOf(item).d === 2n,
    'stage 2: m₁ with a denominator of 8': (item) => item.params['kind'] === 'div_mixed' && item.params['n1'] === 8,
    'stage 3: an integer product': (item) => item.params['kind'] === 'mul_mixed' && answerOf(item).d === 1n,
    'stage 3: a product with a denominator of 12': (item) => item.params['kind'] === 'mul_mixed' && answerOf(item).d === 12n,
    'stage 3: a product with no finite decimal': (item) => item.params['kind'] === 'mul_mixed' && fPlaces(answerOf(item)) === null,
  },
};

// ---------------------------------------------------------------------------------------------------------------

describePattern('w_mul', W_MUL);
describePattern('w_muldec', W_MULDEC);
describePattern('w_div', W_DIV);
describePattern('w_divdec', W_DIVDEC);
describePattern('w_mixed', W_MIXED);

describe('the definitions (§2.8, §2.13)', () => {
  it('carry the names, ranges and lessons of the spec', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax, d.source]);
    expect(names).toEqual([
      ['w_mul', 'written', 'умножение в столбик', 'на умножение в столбик', 'Сдвигай каждое неполное произведение влево: его конец — под цифрой, на которую умножаешь.', 'long_multiplication', 850, 1360, 'generator'],
      ['w_muldec', 'written', 'умножение десятичных дробей', 'на умножение десятичных дробей', 'Умножь как целые и отдели столько знаков, сколько их в обоих множителях вместе.', 'long_multiplication', 1050, 1320, 'generator'],
      ['w_div', 'written', 'деление в столбик', 'на деление в столбик', 'Если после сноса цифры число меньше делителя, ставь в частное 0.', 'long_division', 900, 1440, 'generator'],
      ['w_divdec', 'written', 'деление десятичных дробей', 'на деление десятичных дробей', 'Перенеси запятую в обоих числах вправо на столько знаков, сколько их у делителя после запятой.', 'long_division', 1100, 1450, 'generator'],
      ['w_mixed', 'written', 'действия со смешанными числами', 'со смешанными числами', 'Сначала запиши смешанное число неправильной дробью.', 'fraction_division', 1150, 1350, 'generator'],
    ]);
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
  notes: readonly string[];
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
    notes: (t.column?.notes ?? []).map(visible),
  };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (id: TaskPatternId, seed: number, target: number, p: Omit<Pinned, 'text' | 'notes'> & { text?: string; notes?: readonly string[] }): Pin => [
  id,
  seed,
  target,
  { stage: p.stage, d: p.d, seconds: p.seconds, text: p.text ?? TEXT, lines: p.lines, answer: p.answer, solution: p.solution, notes: p.notes ?? [] },
];

const PINS: readonly Pin[] = [
  pin('w_mul', 1, 850, { stage: 0, d: 850, seconds: 45, lines: ['46 × 3'], answer: '138', solution: ['46 × 3 = 138.', 'Ответ: 138.'] }),
  pin('w_mul', 8, 920, { stage: 1, d: 960, seconds: 60, lines: ['909 × 5'], answer: '4545', solution: ['909 × 5 = 4545.', 'Ответ: 4545.'] }),
  pin('w_mul', 1, 1020, { stage: 2, d: 1020, seconds: 90, lines: ['46 × 12'], answer: '552', solution: ['46 × 2 = 92.', '46 × 1 = 46 — сдвигаем влево: конец под цифрой десятков.', 'Складываем: 552.', 'Ответ: 552.'] }),
  pin('w_mul', 67317, 1120, { stage: 3, d: 1160, seconds: 120, lines: ['406 × 37'], answer: '15⍽022', solution: ['406 × 7 = 2842.', '406 × 3 = 1218 — сдвигаем влево: конец под цифрой десятков.', 'Складываем: 15⍽022.', 'Ответ: 15⍽022.'] }),
  pin('w_mul', 8, 1120, { stage: 3, d: 1160, seconds: 120, lines: ['909 × 42'], answer: '38⍽178', solution: ['909 × 2 = 1818.', '909 × 4 = 3636 — сдвигаем влево: конец под цифрой десятков.', 'Складываем: 38⍽178.', 'Ответ: 38⍽178.'] }),
  pin('w_mul', 2, 1220, { stage: 4, d: 1220, seconds: 150, lines: ['8825 × 45'], answer: '397⍽125', solution: ['8825 × 5 = 44⍽125.', '8825 × 4 = 35⍽300 — сдвигаем влево: конец под цифрой десятков.', 'Складываем: 397⍽125.', 'Ответ: 397⍽125.'] }),
  pin('w_mul', 1, 1320, { stage: 5, d: 1320, seconds: 180, lines: ['454 × 106'], answer: '48⍽124', solution: ['454 × 6 = 2724.', 'Цифра десятков в 106 — 0: строку не пишем; 454 × 1 = 454 — конец под цифрой сотен.', 'Складываем: 48⍽124.', 'Ответ: 48⍽124.'] }),
  pin('w_mul', 2, 1320, { stage: 5, d: 1320, seconds: 180, lines: ['882 × 448'], answer: '395⍽136', solution: ['882 × 8 = 7056.', '882 × 4 = 3528 — конец под цифрой десятков, 882 × 4 = 3528 — под цифрой сотен.', 'Складываем: 395⍽136.', 'Ответ: 395⍽136.'] }),
  pin('w_mul', 8, 1320, { stage: 5, d: 1360, seconds: 180, lines: ['909 × 415'], answer: '377⍽235', solution: ['909 × 5 = 4545.', '909 × 1 = 909 — конец под цифрой десятков, 909 × 4 = 3636 — под цифрой сотен.', 'Складываем: 377⍽235.', 'Ответ: 377⍽235.'] }),

  pin('w_muldec', 1, 1050, { stage: 0, d: 1050, seconds: 75, lines: ['45,4 × 4'], answer: '181,6', solution: ['Умножь как целые: 454 × 4 = 1816.', 'В множителях вместе 1 знак после запятой — отделяем столько же: 181,6.', 'Ответ: 181,6.'], notes: ['В множителях вместе 1 знак после запятой — столько же отделяем в ответе.'] }),
  pin('w_muldec', 4, 1050, { stage: 0, d: 1050, seconds: 75, lines: ['6,17 × 9'], answer: '55,53', solution: ['Умножь как целые: 617 × 9 = 5553.', 'В множителях вместе 2 знака после запятой — отделяем столько же: 55,53.', 'Ответ: 55,53.'], notes: ['В множителях вместе 2 знака после запятой — столько же отделяем в ответе.'] }),
  pin('w_muldec', 28164, 1200, { stage: 1, d: 1200, seconds: 120, lines: ['7,36 × 14'], answer: '103,04', solution: ['Умножь как целые: 736 × 14 = 10⍽304.', 'В множителях вместе 2 знака после запятой — отделяем столько же: 103,04.', 'Ответ: 103,04.'], notes: ['В множителях вместе 2 знака после запятой — столько же отделяем в ответе.'] }),
  pin('w_muldec', 1, 1320, { stage: 2, d: 1320, seconds: 150, lines: ['7,21 × 9,8'], answer: '70,658', solution: ['Умножь как целые: 721 × 98 = 70⍽658.', 'В множителях вместе 3 знака после запятой — отделяем столько же: 70,658.', 'Ответ: 70,658.'], notes: ['В множителях вместе 3 знака после запятой — столько же отделяем в ответе.'] }),
  pin('w_muldec', 3, 1320, { stage: 2, d: 1320, seconds: 150, lines: ['0,12 × 4,5'], answer: '0,54', solution: ['Умножь как целые: 12 × 45 = 540.', 'В множителях вместе 3 знака после запятой — отделяем столько же: 0,540 = 0,54.', 'Ответ: 0,54.'], notes: ['В множителях вместе 3 знака после запятой — столько же отделяем в ответе.'] }),

  pin('w_div', 5, 900, { stage: 0, d: 900, seconds: 60, lines: ['552 : 3'], answer: '184', solution: ['Первое неполное делимое — 5: в частном 1, 3 × 1 = 3, остаток 2.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 184.'] }),
  pin('w_div', 6, 900, { stage: 0, d: 900, seconds: 60, lines: ['240 : 4'], answer: '60', solution: ['Первое неполное делимое — 24: в частном 6, 4 × 6 = 24, остаток 0.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 60.'] }),
  pin('w_div', 2, 1020, { stage: 1, d: 1020, seconds: 75, lines: ['6424 : 4'], answer: '1606', solution: ['Первое неполное делимое — 6: в частном 1, 4 × 1 = 4, остаток 2.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 1606.'] }),
  pin('w_div', 77, 1150, { stage: 2, d: 1190, seconds: 120, lines: ['2484 : 23'], answer: '108', solution: ['Первое неполное делимое — 24: в частном 1, 23 × 1 = 23, остаток 1.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 108.'] }),
  pin('w_div', 1, 1150, { stage: 2, d: 1190, seconds: 120, lines: ['3080 : 44'], answer: '70', solution: ['Первое неполное делимое — 308: в частном 7, 44 × 7 = 308, остаток 0.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 70.'] }),
  pin('w_div', 1, 1260, { stage: 3, d: 1260, seconds: 150, lines: ['29⍽326 : 86'], answer: '341', solution: ['Первое неполное делимое — 293: в частном 3, 86 × 3 = 258, остаток 35.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 341.'] }),
  pin('w_div', 8, 1400, { stage: 4, d: 1400, seconds: 180, lines: ['19⍽740 : 235'], answer: '84', solution: ['Первое неполное делимое — 1974: в частном 8, 235 × 8 = 1880, остаток 94.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 84.'] }),
  pin('w_div', 1, 1400, { stage: 4, d: 1440, seconds: 180, lines: ['15⍽960 : 228'], answer: '70', solution: ['Первое неполное делимое — 1596: в частном 7, 228 × 7 = 1596, остаток 0.', 'Сносим цифры по одной; если число меньше делителя — в частном 0.', 'Ответ: 70.'] }),

  pin('w_divdec', 1, 1100, { stage: 0, d: 1100, seconds: 90, lines: ['157,6 : 4'], answer: '39,4', solution: ['Дели как целые; запятую в частном ставь, когда кончилась целая часть делимого.', 'Ответ: 39,4.'] }),
  pin('w_divdec', 41, 1100, { stage: 0, d: 1100, seconds: 90, lines: ['0,28 : 4'], answer: '0,07', solution: ['Дели как целые; запятую в частном ставь, когда кончилась целая часть делимого.', 'Ответ: 0,07.'] }),
  pin('w_divdec', 1, 1200, { stage: 1, d: 1200, seconds: 120, lines: ['269 : 125'], answer: '2,152', solution: ['Когда цифры делимого кончатся, поставь в частном запятую и сноси нули.', 'Если после сноса число меньше делителя — в частном 0.', 'Ответ: 2,152.'] }),
  pin('w_divdec', 36, 1200, { stage: 1, d: 1200, seconds: 120, lines: ['10 : 125'], answer: '0,08', solution: ['10 меньше 125: пиши в частном 0 и запятую, потом сноси нули.', 'Если после сноса число меньше делителя — в частном 0.', 'Ответ: 0,08.'] }),
  pin('w_divdec', 31592, 1300, { stage: 2, d: 1300, seconds: 120, lines: ['1,26 : 0,035'], answer: '36', solution: ['Перенеси запятую в обоих числах на 3 знака вправо: 1260 : 35.', '1260 : 35 = 36.', 'Ответ: 36.'], notes: ['Перенеси запятую в обоих числах на 3 знака вправо: 1260 : 35.'] }),
  pin('w_divdec', 3, 1300, { stage: 2, d: 1300, seconds: 120, lines: ['18 : 1,5'], answer: '12', solution: ['Перенеси запятую в обоих числах на 1 знак вправо: 180 : 15.', '180 : 15 = 12.', 'Ответ: 12.'], notes: ['Перенеси запятую в обоих числах на 1 знак вправо: 180 : 15.'] }),
  pin('w_divdec', 5, 1300, { stage: 2, d: 1300, seconds: 120, lines: ['0,582 : 0,002'], answer: '291', solution: ['Перенеси запятую в обоих числах на 3 знака вправо: 582 : 2.', '582 : 2 = 291.', 'Ответ: 291.'], notes: ['Перенеси запятую в обоих числах на 3 знака вправо: 582 : 2.'] }),
  pin('w_divdec', 8, 1300, { stage: 2, d: 1300, seconds: 120, lines: ['447,5 : 1,25'], answer: '358', solution: ['Перенеси запятую в обоих числах на 2 знака вправо: 44⍽750 : 125.', '44⍽750 : 125 = 358.', 'Ответ: 358.'], notes: ['Перенеси запятую в обоих числах на 2 знака вправо: 44⍽750 : 125.'] }),
  pin('w_divdec', 12, 1300, { stage: 2, d: 1300, seconds: 120, lines: ['16,4 : 0,08'], answer: '205', solution: ['Перенеси запятую в обоих числах на 2 знака вправо: 1640 : 8.', '1640 : 8 = 205.', 'Ответ: 205.'], notes: ['Перенеси запятую в обоих числах на 2 знака вправо: 1640 : 8.'] }),
  pin('w_divdec', 2, 1400, { stage: 3, d: 1400, seconds: 150, lines: ['73,92 : 8,8'], answer: '8,4', solution: ['Перенеси запятую в обоих числах на 1 знак вправо: 739,2 : 88.', '739,2 : 88 = 8,4.', 'Ответ: 8,4.'], notes: ['Перенеси запятую в обоих числах на 1 знак вправо: 739,2 : 88.'] }),
  pin('w_divdec', 2140, 1450, { stage: 4, d: 1450, seconds: 150, text: 'Вычисли на бумаге. Округли до сотых:', lines: ['200 : 13'], answer: '15,38', solution: ['200 : 13 = 15,384…', 'Следующая цифра — 4: округляем до сотых — 15,38.', 'Ответ: 15,38.'], notes: ['Следующая цифра — 4: округляем до сотых — 15,38.'] }),
  pin('w_divdec', 5, 1450, { stage: 4, d: 1450, seconds: 150, text: 'Вычисли на бумаге. Округли до сотых:', lines: ['97 : 13'], answer: '7,46', solution: ['97 : 13 = 7,461…', 'Следующая цифра — 1: округляем до сотых — 7,46.', 'Ответ: 7,46.'], notes: ['Следующая цифра — 1: округляем до сотых — 7,46.'] }),

  pin('w_mixed', 2, 1150, { stage: 0, d: 1150, seconds: 90, lines: ['2 2/5 × 50'], answer: '120', solution: ['2 2/5 = 12/5.', '12/5 × 50 = 12 × (50 : 5) = 12 × 10 = 120.', 'Ответ: 120.'] }),
  pin('w_mixed', 4, 1150, { stage: 0, d: 1150, seconds: 90, lines: ['3 3/4 × 4'], answer: '15', solution: ['3 3/4 = 15/4.', '15/4 × 4 = 15 × (4 : 4) = 15 × 1 = 15.', 'Ответ: 15.'] }),
  pin('w_mixed', 262, 1250, { stage: 1, d: 1250, seconds: 120, lines: ['36 : 1 4/5'], answer: '20', solution: ['1 4/5 = 9/5.', '36 : 9/5 = 36 × 5/9 = 20.', 'Ответ: 20.'] }),
  pin('w_mixed', 1, 1350, { stage: 2, d: 1350, seconds: 150, lines: ['10 2/3 : 1 1/3'], answer: '8', solution: ['10 2/3 = 32/3, 1 1/3 = 4/3.', '32/3 : 4/3 = 32/3 × 3/4 = 96/12 = 8.', 'Ответ: 8.'] }),
  pin('w_mixed', 18, 1350, { stage: 2, d: 1350, seconds: 150, lines: ['6 2/3 : 2 2/3'], answer: '2 1/2', solution: ['6 2/3 = 20/3, 2 2/3 = 8/3.', '20/3 : 8/3 = 20/3 × 3/8 = 60/24 = 5/2 = 2 1/2.', 'Ответ: 2 1/2.'] }),
  pin('w_mixed', 7, 1350, { stage: 3, d: 1350, seconds: 150, lines: ['1 1/3 × 4 4/5'], answer: '6 2/5', solution: ['1 1/3 = 4/3, 4 4/5 = 24/5.', '4/3 × 24/5 = 96/15 = 32/5 = 6 2/5.', 'Ответ: 6 2/5.'] }),
  pin('w_mixed', 5, 1350, { stage: 3, d: 1350, seconds: 150, lines: ['4 1/2 × 4 1/4'], answer: '19 1/8', solution: ['4 1/2 = 9/2, 4 1/4 = 17/4.', '9/2 × 17/4 = 153/8 = 19 1/8.', 'Ответ: 19 1/8.'] }),
  pin('w_mixed', 6, 1350, { stage: 3, d: 1350, seconds: 150, lines: ['1 1/2 × 4 2/3'], answer: '7', solution: ['1 1/2 = 3/2, 4 2/3 = 14/3.', '3/2 × 14/3 = 42/6 = 7.', 'Ответ: 7.'] }),
];

describe('pinned examples: the prompt, the answer, every solution line and the notes of the column', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every stage of every pattern', () => {
    const all = { w_mul: W_MUL, w_muldec: W_MULDEC, w_div: W_DIV, w_divdec: W_DIVDEC, w_mixed: W_MIXED };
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
  it('w_mul: a zero inside a (+40) at the stages where a has three or four digits, never with two', () => {
    const want: readonly (readonly number[])[] = [[850], [920, 960], [1020], [1120, 1160], [1220, 1260], [1320, 1360]];
    MUL_D.forEach((target, stage) => {
      expect(dOf(tasksAt('w_mul', target)), `stage ${String(stage)}`).toEqual(new Set(row(want, stage)));
    });
  });

  it('w_div: a zero in the quotient (+40) at stages 2–4 only', () => {
    const want: readonly (readonly number[])[] = [[900], [1020], [1150, 1190], [1260, 1300], [1400, 1440]];
    DIV_D.forEach((target, stage) => {
      expect(dOf(tasksAt('w_div', target)), `stage ${String(stage)}`).toEqual(new Set(row(want, stage)));
    });
  });
});

describe('a rare case the samples of the kit miss', () => {
  it('w_divdec stage 1: a dividend below a tenth of the divisor (10 : 125 = 0,08), every check of the kit on each', () => {
    // Only 3 : 40 and 3…12 : 125 give 10a < b: some 1 in 400 tasks of the stage, none in the kit's fixed samples.
    const rare = Array.from({ length: 5000 }, (_, i) => generateTask('w_divdec', i + 1, 1200)).filter(
      (t) => t.params['stage'] === 1 && 10 * num(t.params, 'a') < num(t.params, 'b'),
    );
    expect(rare.length).toBeGreaterThanOrEqual(10);
    for (const t of rare) checkItem(DEFS.w_divdec, t, W_DIVDEC);
    expect(new Set(rare.map((t) => t.solution[1]))).toEqual(new Set(['Если после сноса число меньше делителя — в частном 0.']));
  });
});

describe('every element of a short table comes up', () => {
  const values = (id: TaskPatternId, target: number, stage: number, read: (t: TaskItem) => string): string[] => [
    ...new Set(tasksAt(id, target).filter((t) => t.params['stage'] === stage).map(read)),
  ].sort();

  it('w_divdec: the divisors of stages 1 and 4, the digits and places of the divisor of stage 2', () => {
    expect(values('w_divdec', 1200, 1, (t) => String(t.params['b']))).toEqual(STAGE1_DIVISORS.map(String).sort());
    expect(values('w_divdec', 1450, 4, (t) => String(t.params['b']))).toEqual(STAGE4_DIVISORS.map(String).sort());
    expect(values('w_divdec', 1300, 2, (t) => String(decOf(num(t.params, 'b')).digits))).toEqual(STAGE2_DIGITS.map(String).sort());
    expect(values('w_divdec', 1300, 2, (t) => String(placesOf(num(t.params, 'b'))))).toEqual(['1', '2', '3']);
  });

  it('w_mixed: every quotient r of stage 2, every denominator of the table', () => {
    const r = values('w_mixed', 1350, 2, (t) => {
      const v = answerOf(t);
      return `${String(v.n)}/${String(v.d)}`;
    });
    expect(r).toEqual(RATIOS.map((x) => `${String(x.n)}/${String(x.d)}`).sort());
    expect(values('w_mixed', 1150, 0, (t) => String(t.params['n']))).toEqual(['2', '3', '4', '5']);
  });
});
