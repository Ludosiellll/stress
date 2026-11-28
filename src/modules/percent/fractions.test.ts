/**
 * «Проценты и дроби» (spec §2.9, §2.4.3): comparison, fraction arithmetic and conversion — p_smallest, p_fracadd,
 * p_fracmul, p_convert — on the generator test kit (G1–G10), with the references, conditions, D and times written anew
 * from the spec's tables, a pinned example per stage and branch, and the shares the kit does not measure by itself.
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fCmp, fDec, fDiv, fEq, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { DEFS } from './fractions';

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

/** The stage's D or time from the table; a stage the table has not is an error. */
function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

const SECOND = 1000;
const MINUS = '−';
const isInt = (x: number): boolean => Number.isInteger(x);
const inRange = (x: number, lo: number, hi: number): boolean => isInt(x) && x >= lo && x <= hi;
const gcdOf = (a: number, b: number): number => (b === 0 ? a : gcdOf(b, a % b));
const lcmOf = (a: number, b: number): number => (a * b) / gcdOf(a, b);
/** A proper fraction a/b in lowest terms. */
const proper = (a: number, b: number): boolean => isInt(a) && isInt(b) && a >= 1 && a < b && gcdOf(a, b) === 1;

const fNeg = (f: Frac): Frac => fSub(frac(0), f);
const fAbs = (f: Frac): Frac => (f.n < 0n ? fNeg(f) : f);
/** w + a/b. */
const fMixed = (w: number, a: number, b: number): Frac => fAdd(frac(w), frac(a, b));

/** «3/4», or «2 3/4» with a whole part, as the prompt writes it. */
const written = (w: number, a: number, b: number): string => (w === 0 ? `${String(a)}/${String(b)}` : `${String(w)} ${String(a)}/${String(b)}`);

/** The notation the fractions-only forms show (§2.4.3): an integer, a fraction below one, a mixed number above it. */
const fractionDisplay = (v: Frac): string => (v.d === 1n ? 'integer' : fCmp(fAbs(v), frac(1)) > 0 ? 'mixed' : 'fraction');

const ANY_FORM = ['integer', 'decimal', 'fraction', 'mixed'];
const FRACTION_FORMS = ['integer', 'fraction', 'mixed'];

/** The answer of a number kind: its forms, reduced, display, no places; unit when given. */
function numberSpec(item: TaskItem, forms: readonly string[], reduced: boolean, display: string, unit: string | null = null): void {
  const a = item.answer;
  need(a.kind === 'number', () => 'not a number answer');
  need(JSON.stringify(a.forms) === JSON.stringify(forms), () => `forms ${a.forms.join(', ')}, not ${forms.join(', ')}`);
  need(a.reduced === reduced, () => `reduced ${String(a.reduced)}`);
  need(a.display === display, () => `display ${a.display}, not ${display}`);
  need(a.places === null && a.unitLabel === unit, () => `places ${String(a.places)}, unit ${String(a.unitLabel)}`);
}

function answerOf(item: TaskItem): Frac {
  need(item.answer.kind === 'number', () => 'not a number answer');
  return frac(item.answer.value.n, item.answer.value.d);
}

function textOf(item: TaskItem, text: string, lines: readonly string[]): void {
  const { prompt } = item;
  need(prompt.kind === 'text', () => `a ${prompt.kind} prompt`);
  need(prompt.text === text, () => `text «${prompt.text}», not «${text}»`);
  need(JSON.stringify(prompt.lines) === JSON.stringify(lines), () => `lines «${prompt.lines.join(' | ')}», not «${lines.join(' | ')}»`);
}

// ---------------------------------------------------------------------------------------------------------------
// p_smallest — the smallest (or the largest) of five numbers

const SMALLEST_D = [850, 950, 1050, 1150, 1250];
const SMALLEST_T = [15, 20, 20, 30, 30];
const NEGATIVE_BONUS = 50;
const ASK: Readonly<Record<string, string>> = { min: 'Найди наименьшее из чисел:', max: 'Найди наибольшее из чисел:' };
/** The fractions of stage 3 (§2.9), and the fractional parts of stage 4. */
const FRACTION_SET = ['1/3', '2/3', '1/4', '3/4', '2/5', '3/5', '3/8', '5/8', '1/6', '5/6', '2/7', '3/7', '4/9'];
const LIST_KEYS = ['x0', 'x1', 'x2', 'x3', 'x4'];
const listOf = (p: Params): string[] => LIST_KEYS.map((k) => str(p, k));

/** A number as the list shows it — «12», «−0,35», «3/12», «1 3/4», «7/4» — read here on BigInt. */
function readShown(s: string): Frac {
  const negative = s.startsWith(MINUS);
  const body = negative ? s.slice(1) : s;
  const mixed = /^(\d+) (\d+)\/(\d+)$/.exec(body);
  const fraction = /^(\d+)\/(\d+)$/.exec(body);
  const v =
    mixed !== null
      ? fMixed(Number(mixed[1]), Number(mixed[2]), Number(mixed[3]))
      : fraction !== null
        ? frac(Number(fraction[1]), Number(fraction[2]))
        : fDec(body);
  return negative ? fNeg(v) : v;
}

/** The notation of a shown number: «3/12» a fraction, «1 3/4» mixed, «0,35» decimal, «12» an integer. */
const formOf = (s: string): string => (s.includes(' ') ? 'mixed' : s.includes('/') ? 'fraction' : s.includes(',') ? 'decimal' : 'integer');

const ONE_PLACE = /^0,[1-9]$/;
/** A decimal of (0; 1) with 1–3 places, its last digit not 0. */
const SHORT_DECIMAL = /^0,\d{0,2}[1-9]$/;
const between = (v: Frac, lo: number, hi: number): boolean => fCmp(v, frac(lo)) > 0 && fCmp(v, frac(hi)) < 0;

function smallestStage(stage: number, list: readonly string[]): void {
  const bodies = list.map((s) => s.replace(MINUS, ''));
  const values = bodies.map(readShown);
  switch (stage) {
    case 0: {
      const integers = bodies.filter((s) => /^\d+$/.test(s));
      need(integers.length === 2 || integers.length === 3, () => `stage 0: ${String(integers.length)} integers`);
      need(
        integers.every((s) => inRange(Number(s), 2, 60)),
        () => 'stage 0: integers in 2…60',
      );
      need(
        bodies.filter((s) => !integers.includes(s)).every((s) => ONE_PLACE.test(s)),
        () => 'stage 0: the rest are tenths of (0; 1)',
      );
      break;
    }
    case 1:
      need(
        bodies.every((s) => SHORT_DECIMAL.test(s)),
        () => 'stage 1: decimals of (0; 1) with 1–3 places',
      );
      need(new Set(bodies.map((s) => s.length)).size > 1, () => 'stage 1: the notations are all of one length');
      break;
    case 2: {
      const parts = bodies.map((s) => /^(\d+)\/(\d+)$/.exec(s)).map((m) => (m === null ? null : [Number(m[1]), Number(m[2])] as const));
      need(
        parts.every((m) => m !== null),
        () => 'stage 2: fractions only',
      );
      const units = parts.every(([k, n]) => k === 1 && inRange(n, 2, 15));
      const n = parts[0]?.[1] ?? 0;
      const shared = [7, 9, 11, 12, 15].includes(n) && parts.every(([k, m]) => m === n && inRange(k, 1, n - 1));
      need(units || shared, () => 'stage 2: five 1/n, n in 2…15, or five k/n with one n of 7, 9, 11, 12, 15');
      break;
    }
    case 3: {
      const fractions = bodies.filter((s) => s.includes('/'));
      need(fractions.length === 2 || fractions.length === 3, () => `stage 3: ${String(fractions.length)} fractions`);
      need(
        fractions.every((s) => FRACTION_SET.includes(s)),
        () => 'stage 3: fractions of the set',
      );
      need(
        bodies.filter((s) => !s.includes('/')).every((s) => /^0,\d?[1-9]$/.test(s)),
        () => 'stage 3: the rest are decimals with 1–2 places',
      );
      break;
    }
    case 4: {
      const kinds = new Set(bodies.map(formOf));
      need(kinds.size === 3 && !kinds.has('integer'), () => `stage 4: notations ${[...kinds].join(', ')}`);
      for (const s of bodies) {
        const mixed = /^1 (\d\/\d)$/.exec(s);
        const improper = /^(\d+)\/(\d)$/.exec(s);
        if (mixed !== null) need(FRACTION_SET.includes(mixed[1] as string), () => `stage 4: «${s}»`);
        else if (improper !== null) need(FRACTION_SET.includes(`${String(Number(improper[1]) - Number(improper[2]))}/${improper[2] as string}`), () => `stage 4: «${s}»`);
        else need(/^1,\d?[1-9]$/.test(s), () => `stage 4: «${s}»`);
      }
      need(
        values.every((v) => between(v, 1, 2)),
        () => 'stage 4: numbers of (1; 2)',
      );
      break;
    }
    default:
      throw new Error(`no stage ${String(stage)}`);
  }
  if (stage <= 3) need(values.every((v) => between(v, 0, stage === 0 ? 61 : 1)), () => `stage ${String(stage)}: the numbers are out of range`);
}

/** The places of a terminating fraction, null when it repeats (written here apart from the generator). */
function placesOfFrac(v: Frac): number | null {
  let d = v.d;
  let [twos, fives] = [0, 0];
  while (d % 2n === 0n) [d, twos] = [d / 2n, twos + 1];
  while (d % 5n === 0n) [d, fives] = [d / 5n, fives + 1];
  return d === 1n ? Math.max(twos, fives) : null;
}

/** A value as the solution's list writes it: finite ones with `width` places, repeating ones cut at three with «…». */
function decimalText(v: Frac, width: number): string {
  const sign = v.n < 0n ? MINUS : '';
  const abs = fAbs(v);
  const repeating = placesOfFrac(v) === null;
  const places = abs.d === 1n ? 0 : repeating ? 3 : width;
  const digits = ((abs.n * 10n ** BigInt(places)) / abs.d).toString().padStart(places + 1, '0');
  const whole = digits.slice(0, digits.length - places);
  return `${sign}${places === 0 ? whole : `${whole},${digits.slice(digits.length - places)}`}${repeating ? '…' : ''}`;
}

/**
 * L-R46, G5: the hundredths (×100) a learner may type for a number — both the rounding and the truncation of a
 * repeating value, a value of at most two places itself, nothing for more places (only the exact value is accepted).
 */
function typedHundredths(v: Frac): bigint[] {
  const places = placesOfFrac(v);
  if (places !== null) return places <= 2 ? [(v.n * 100n) / v.d] : [];
  return [(v.n * 100n) / v.d, (v.n * 200n + v.d) / (2n * v.d)];
}

const withDot = (s: string): string => (s.endsWith('…') ? s : `${s}.`);

/** The solution of p_smallest, written anew: the rule line where one decides, the list or the stage-0 rule, the deciding line. */
function smallestSolution(stage: number, kind: string, list: readonly string[], best: Frac, next: Frac, shown: string): string[] {
  const values = list.map(readShown);
  const negatives = list.filter((s) => s.startsWith(MINUS)).length;
  const largest = kind === 'max';
  const hint =
    stage <= 1
      ? largest || negatives === 0
        ? []
        : [negatives === 1 ? 'Отрицательное число меньше любого положительного.' : 'Из двух отрицательных чисел меньше то, что дальше от нуля.']
      : stage === 2
        ? list.every((s) => s.startsWith('1/'))
          ? [largest ? 'Из дробей с числителем 1 больше та, у которой знаменатель меньше.' : 'Из дробей с числителем 1 меньше та, у которой знаменатель больше.']
          : [largest ? 'Знаменатели одинаковые: больше та дробь, у которой больше числитель.' : 'Знаменатели одинаковые: меньше та дробь, у которой меньше числитель.']
        : [];
  const width = Math.max(...values.map((v) => (v.d === 1n ? 0 : (placesOfFrac(v) ?? 3))));
  const middle = stage === 0 && negatives === 0 ? 'Десятичные здесь меньше 1, целые — не меньше 2.' : withDot(`Приведи к десятичным: ${values.map((v) => decimalText(v, width)).join('; ')}`);
  const decide = withDot(`${largest ? 'Наибольшее' : 'Наименьшее'} — ${shown}: ${decimalText(best, width)} ${largest ? '>' : '<'} ${decimalText(next, width)}`);
  return [...hint, middle, decide, `Ответ: ${shown}.`];
}

const SMALLEST: PatternChecks = {
  stages: SMALLEST_D.map((target, stage) => ({ stage, target })),
  reference: {
    min: (p) => listOf(p).map(readShown).reduce((a, b) => (fCmp(b, a) < 0 ? b : a)),
    max: (p) => listOf(p).map(readShown).reduce((a, b) => (fCmp(b, a) > 0 ? b : a)),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage] = [str(p, 'kind'), num(p, 'stage')];
    const ask = ASK[kind];
    need(ask !== undefined, () => `kind ${kind}`);
    const list = listOf(p);
    textOf(item, ask, [list.join('; ')]);
    const values = list.map(readShown);
    const sorted = [...values].sort(fCmp);
    need(
      sorted.every((v, i) => i === 0 || fCmp(sorted[i - 1] as Frac, v) < 0),
      () => 'G5: two numbers of the list are equal as values',
    );
    const [best, next] = kind === 'min' ? [sorted[0], sorted[1]] : [sorted[4], sorted[3]];
    need(best !== undefined && next !== undefined, () => 'five numbers');
    need(fCmp(fAbs(fSub(best, next)), frac(1, 200)) >= 0, () => 'G5: the answer is closer than 1/200 to the nearest number');
    const negatives = list.filter((s) => s.startsWith(MINUS)).length;
    need(negatives === 0 || (stage <= 1 && negatives <= 2), () => `${String(negatives)} negative numbers at stage ${String(stage)}`);
    smallestStage(stage, list);
    const shown = list[values.findIndex((v) => fEq(v, best))] as string;
    numberSpec(item, ANY_FORM, false, formOf(shown.replace(MINUS, '')));
    need(showAnswer(item.answer) === shown, () => `the answer is shown «${showAnswer(item.answer)}», the list has «${shown}»`);
    // L-R46: hundredths accepted for the answer are never another number of the list rounded or cut, nor the reverse.
    const typed = typedHundredths(best);
    const clash = values.find((v) => !fEq(v, best) && typedHundredths(v).some((h) => typed.includes(h)));
    need(clash === undefined, () => 'G5: hundredths typed for the answer are also another number of the list rounded or cut');
    // The «<» / «>» of the deciding line is no «=» chain: the kit does not read it, so the whole solution is checked here.
    const want = smallestSolution(stage, kind, list, best, next, shown);
    need(JSON.stringify(item.solution) === JSON.stringify(want), () => `solution «${item.solution.join(' / ')}», not «${want.join(' / ')}»`);
  },
  difficulty: (p) => {
    const stage = num(p, 'stage');
    return row(SMALLEST_D, stage) + (stage <= 1 && listOf(p).some((s) => s.startsWith(MINUS)) ? NEGATIVE_BONUS : 0);
  },
  limitMs: (p) => row(SMALLEST_T, num(p, 'stage')) * SECOND,
  // The answer is a number of the list: negative at stages 0–1, a fraction such as 1/7 at stages 2–4.
  answerRule: { min: null, maxPlaces: null },
  mustSee: {
    'one negative number at stage 0': (item) => item.params['stage'] === 0 && listOf(item.params).filter((s) => s.startsWith(MINUS)).length === 1,
    'two negative numbers at stage 1': (item) => item.params['stage'] === 1 && listOf(item.params).filter((s) => s.startsWith(MINUS)).length === 2,
    'the smallest is negative': (item) => item.answer.kind === 'number' && item.answer.value.n < 0,
    'three integers at stage 0': (item) => item.params['stage'] === 0 && listOf(item.params).filter((s) => /^−?\d+$/.test(s)).length === 3,
    'unit fractions': (item) => listOf(item.params).every((s) => s.startsWith('1/')),
    'a reducible fraction of one denominator': (item) => item.params['stage'] === 2 && listOf(item.params).some((s) => s !== showFraction(readShown(s))),
    'three fractions at stage 3': (item) => item.params['stage'] === 3 && listOf(item.params).filter((s) => s.includes('/')).length === 3,
    'the answer a mixed number': (item) => item.answer.kind === 'number' && item.answer.display === 'mixed',
    'the answer an improper fraction': (item) => item.params['stage'] === 4 && item.answer.kind === 'number' && item.answer.display === 'fraction',
    'the answer a decimal at stage 4': (item) => item.params['stage'] === 4 && item.answer.kind === 'number' && item.answer.display === 'decimal',
  },
};

/** The lowest-terms notation of a fraction, for the mustSee above. */
function showFraction(v: Frac): string {
  return `${String(v.n)}/${String(v.d)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// p_fracadd — «a/b ± c/d»

const ADD_D = [1050, 1150, 1220, 1300];
const ADD_T = [40, 50, 60, 75];
const SHARED = [4, 6, 8, 9, 10, 12];
/** Stage 0: d = b × 2 or b × 3. */
const multipleRule = (b: number, d: number): boolean => [2, 3, 4, 5].includes(b) && (d === 2 * b || d === 3 * b);
/** Stage 1: b, d of 2, 3, 4, 5, 7, coprime. */
const coprimeRule = (b: number, d: number): boolean => [2, 3, 4, 5, 7].includes(b) && [2, 3, 4, 5, 7].includes(d) && gcdOf(b, d) === 1;
/** Stage 2: b ≠ d of 4, 6, 8, 9, 10, 12, a common factor, the common denominator at most 36. */
const sharedRule = (b: number, d: number): boolean => SHARED.includes(b) && SHARED.includes(d) && b !== d && gcdOf(b, d) > 1 && lcmOf(b, d) <= 36;

const FRACADD: PatternChecks = {
  stages: ADD_D.map((target, stage) => ({ stage, target })),
  reference: {
    add: (p) => fAdd(fMixed(num(p, 'w1'), num(p, 'a'), num(p, 'b')), fMixed(num(p, 'w2'), num(p, 'c'), num(p, 'd'))),
    sub: (p) => fSub(fMixed(num(p, 'w1'), num(p, 'a'), num(p, 'b')), fMixed(num(p, 'w2'), num(p, 'c'), num(p, 'd'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, w1, a, b, w2, c, d] = [str(p, 'kind'), num(p, 'stage'), num(p, 'w1'), num(p, 'a'), num(p, 'b'), num(p, 'w2'), num(p, 'c'), num(p, 'd')];
    need(kind === 'add' || kind === 'sub', () => `kind ${kind}`);
    need(proper(a, b) && proper(c, d), () => 'the fractions are proper and in lowest terms');
    switch (stage) {
      case 0:
        // L-R46: the expression is drawn whole, the two fractions in either order.
        need(w1 === 0 && w2 === 0 && (multipleRule(b, d) || multipleRule(d, b)), () => 'stage 0: one denominator is the other × 2 or × 3');
        break;
      case 1:
        need(w1 === 0 && w2 === 0 && coprimeRule(b, d), () => 'stage 1: coprime b, d of 2, 3, 4, 5, 7');
        break;
      case 2:
        need(w1 === 0 && w2 === 0 && sharedRule(b, d), () => 'stage 2: b ≠ d with a common factor, common denominator ≤ 36');
        break;
      case 3:
        need(inRange(w1, 1, 5) && inRange(w2, 1, 5), () => 'stage 3: whole parts in 1…5');
        need(multipleRule(b, d) || coprimeRule(b, d), () => 'stage 3: the fractional parts as at stages 0–1');
        break;
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    const value = answerOf(item);
    need(value.n > 0n, () => 'the result is above zero');
    textOf(item, '', [`${written(w1, a, b)} ${kind === 'add' ? '+' : MINUS} ${written(w2, c, d)}`]);
    numberSpec(item, FRACTION_FORMS, true, fractionDisplay(value));
  },
  difficulty: (p) => row(ADD_D, num(p, 'stage')),
  limitMs: (p) => row(ADD_T, num(p, 'stage')) * SECOND,
  // A fraction answer: 11/12, 1 5/12.
  answerRule: { maxPlaces: null },
  mustSee: {
    'a difference at stage 0': (item) => item.params['stage'] === 0 && item.params['kind'] === 'sub',
    'the larger denominator first at stage 0': (item) => item.params['stage'] === 0 && num(item.params, 'b') > num(item.params, 'd'),
    'a sum above one': (item) => item.answer.kind === 'number' && item.answer.value.n > item.answer.value.d && item.params['stage'] !== 3,
    'a sum that reduces': (item) => item.params['stage'] === 2 && item.answer.kind === 'number' && lcmOf(num(item.params, 'b'), num(item.params, 'd')) !== item.answer.value.d,
    'mixed numbers with a multiple denominator': (item) => item.params['stage'] === 3 && multipleRule(num(item.params, 'b'), num(item.params, 'd')),
    'mixed numbers with coprime denominators': (item) => item.params['stage'] === 3 && coprimeRule(num(item.params, 'b'), num(item.params, 'd')),
    'a borrow in a mixed difference': (item) =>
      item.params['stage'] === 3 && item.params['kind'] === 'sub' && fCmp(frac(num(item.params, 'a'), num(item.params, 'b')), frac(num(item.params, 'c'), num(item.params, 'd'))) < 0,
    'a mixed difference below one': (item) => item.params['stage'] === 3 && item.answer.kind === 'number' && item.answer.value.n < item.answer.value.d,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_fracmul — «a/b × N», «a/b × c/d», «N : a/b», «a/b : c/d», with one mixed number at stage 3

const MUL_D = [1050, 1120, 1200, 1280];
const MUL_T = [30, 40, 45, 60];
/** The numerator and the denominator of the answer are at most 100 (§2.9). */
const MAX_TERM = 100n;

/** A factor as the solution writes it: «7/24», «8» for 8/1. */
const factorText = (p: number, q: number): string => (q === 1 ? String(p) : `${String(p)}/${String(q)}`);

/**
 * The division lines of p_fracmul, written anew from the template of L-R46: the improper fraction of a mixed number, the
 * rule with the product x × y, then «Сокращаем и перемножаем: x × y[ = x' × y'] = n/d[ = смешанное].»
 */
function divisionLines(x: readonly [number, number], y: readonly [number, number], mixed: readonly string[]): string[] {
  const [[p, q], [r, s]] = [x, y];
  const [g1, g2] = [gcdOf(p, s), gcdOf(r, q)];
  const product = `${factorText(p, q)} × ${factorText(r, s)}`;
  const chain = [product];
  const [n, d] = [(p / g1) * (r / g2), (q / g2) * (s / g1)];
  // After the cancellation a factor 1 is not written, and a step equal to the product is not written twice.
  const cancelled = [[p / g1, q / g2], [r / g2, s / g1]].filter(([u, v]) => !(u === 1 && v === 1)).map(([u, v]) => factorText(u as number, v as number));
  if (g1 * g2 > 1 && cancelled.join(' × ') !== factorText(n, d)) chain.push(cancelled.join(' × '));
  chain.push(factorText(n, d));
  if (d > 1 && n > d) chain.push(`${String(Math.floor(n / d))} ${String(n % d)}/${String(d)}`);
  return [...mixed, `Делить на дробь — значит умножить на перевёрнутую: ${product}.`, `Сокращаем и перемножаем: ${chain.join(' = ')}.`];
}

/** «2 1/4 = 9/4.» before the division, when the number has a whole part. */
const improperLine = (w: number, a: number, b: number): string[] => (w === 0 ? [] : [`${written(w, a, b)} = ${String(w * b + a)}/${String(b)}.`]);

const FRACMUL: PatternChecks = {
  stages: MUL_D.map((target, stage) => ({ stage, target })),
  reference: {
    mul_n: (p) => fMul(frac(num(p, 'a'), num(p, 'b')), frac(num(p, 'N'))),
    mul: (p) => fMul(frac(num(p, 'a'), num(p, 'b')), frac(num(p, 'c'), num(p, 'd'))),
    n_div: (p) => fDiv(frac(num(p, 'N')), fMixed(num(p, 'w'), num(p, 'a'), num(p, 'b'))),
    div: (p) => fDiv(fMixed(num(p, 'w1'), num(p, 'a'), num(p, 'b')), fMixed(num(p, 'w2'), num(p, 'c'), num(p, 'd'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage] = [str(p, 'kind'), num(p, 'stage')];
    const [a, b] = [num(p, 'a'), num(p, 'b')];
    need(proper(a, b), () => 'a/b is proper and in lowest terms');
    let line: string;
    // The solution before the answer line; the multiplications are left to the kit's chains and the pins.
    let steps: string[] | null = null;
    switch (kind) {
      case 'mul_n': {
        const N = num(p, 'N');
        need(stage === 0 && [2, 3, 4, 5, 6, 8].includes(b) && inRange(N, 2, 40), () => 'stage 0: b of 2, 3, 4, 5, 6, 8; N in 2…40');
        line = `${written(0, a, b)} × ${String(N)}`;
        break;
      }
      case 'mul': {
        const [c, d] = [num(p, 'c'), num(p, 'd')];
        need(stage === 1 && proper(c, d) && inRange(b, 2, 10) && inRange(d, 2, 10), () => 'stage 1: proper fractions, b, d in 2…10');
        line = `${written(0, a, b)} × ${written(0, c, d)}`;
        break;
      }
      case 'n_div': {
        const [N, w] = [num(p, 'N'), num(p, 'w')];
        need(inRange(N, 2, 40) && inRange(b, 2, 10), () => 'N in 2…40, b in 2…10');
        need((stage === 2 && w === 0) || (stage === 3 && inRange(w, 1, 3)), () => `stage ${String(stage)}: whole part ${String(w)}`);
        line = `${String(N)} : ${written(w, a, b)}`;
        steps = divisionLines([N, 1], [b, w * b + a], improperLine(w, a, b));
        break;
      }
      case 'div': {
        const [w1, w2, c, d] = [num(p, 'w1'), num(p, 'w2'), num(p, 'c'), num(p, 'd')];
        need(proper(c, d) && inRange(b, 2, 10) && inRange(d, 2, 10), () => 'proper fractions, b, d in 2…10');
        const one = (w1 === 0 && inRange(w2, 1, 3)) || (w2 === 0 && inRange(w1, 1, 3));
        need((stage === 2 && w1 === 0 && w2 === 0) || (stage === 3 && one), () => `stage ${String(stage)}: whole parts ${String(w1)}, ${String(w2)}`);
        need(!fEq(fMixed(w1, a, b), fMixed(w2, c, d)), () => 'a number divided by itself');
        line = `${written(w1, a, b)} : ${written(w2, c, d)}`;
        steps = divisionLines([w1 * b + a, b], [d, w2 * d + c], [...improperLine(w1, a, b), ...improperLine(w2, c, d)]);
        break;
      }
      default:
        throw new Error(`kind ${kind}`);
    }
    const value = answerOf(item);
    need(value.n <= MAX_TERM && value.d <= MAX_TERM, () => `the answer ${String(value.n)}/${String(value.d)}: numerator or denominator above 100`);
    textOf(item, '', [line]);
    numberSpec(item, FRACTION_FORMS, true, fractionDisplay(value));
    if (steps !== null) {
      const want = [...steps, `Ответ: ${showAnswer(item.answer)}.`];
      need(JSON.stringify(item.solution) === JSON.stringify(want), () => `solution «${item.solution.join(' / ')}», not «${want.join(' / ')}»`);
    }
  },
  difficulty: (p) => row(MUL_D, num(p, 'stage')),
  limitMs: (p) => row(MUL_T, num(p, 'stage')) * SECOND,
  // A fraction answer: 7 1/2, 3/8.
  answerRule: { maxPlaces: null },
  mustSee: {
    'a whole product': (item) => item.params['kind'] === 'mul_n' && item.answer.kind === 'number' && item.answer.value.d === 1,
    'a number divided by a fraction': (item) => item.params['kind'] === 'n_div' && item.params['stage'] === 2,
    'a fraction divided by a fraction': (item) => item.params['kind'] === 'div' && item.params['stage'] === 2,
    'a number divided by a mixed number': (item) => item.params['kind'] === 'n_div' && item.params['stage'] === 3,
    'a mixed number divided by a fraction': (item) => item.params['kind'] === 'div' && item.params['w1'] !== 0,
    'a fraction divided by a mixed number': (item) => item.params['kind'] === 'div' && item.params['w2'] !== 0,
    'a divisor with the numerator 1': (item) => (item.params['kind'] === 'div' && item.params['c'] === 1 && item.params['w2'] === 0) || (item.params['kind'] === 'n_div' && item.params['a'] === 1 && item.params['w'] === 0),
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_convert — five variants a–e (stages 0–4)

/** Variant a: these denominators give D 950, the others (8, 16, 40, 125) D 1050. */
const EASY_DECIMAL = [2, 4, 5, 10, 20, 25, 50];
const HARD_DECIMAL = [8, 16, 40, 125];
const PERCENT_N = [2, 4, 5, 8, 10, 20, 25, 40, 50];
const REDUCE_K = [2, 3, 4, 5, 6, 8, 9, 12];
const CONVERT_STAGE: Readonly<Record<string, number>> = { decimal: 0, fraction: 1, improper: 2, whole: 2, reduce: 3, percent: 4 };

const CONVERT: PatternChecks = {
  stages: [
    { stage: 0, target: 950 },
    { stage: 0, target: 1050 },
    { stage: 1, target: 1050 },
    { stage: 2, target: 950 },
    { stage: 3, target: 1000 },
    { stage: 4, target: 1050 },
  ],
  reference: {
    decimal: (p) => frac(num(p, 'k'), num(p, 'n')),
    fraction: (p) => fDec(str(p, 'x')),
    improper: (p) => fMixed(num(p, 'w'), num(p, 'a'), num(p, 'b')),
    whole: (p) => frac(num(p, 'n'), num(p, 'b')),
    reduce: (p) => frac(num(p, 'p'), num(p, 'q')),
    percent: (p) => fMul(frac(num(p, 'k'), num(p, 'n')), frac(100)),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage] = [str(p, 'kind'), num(p, 'stage')];
    need(CONVERT_STAGE[kind] === stage, () => `kind ${kind} at stage ${String(stage)}`);
    const value = answerOf(item);
    switch (kind) {
      case 'decimal': {
        const [k, n] = [num(p, 'k'), num(p, 'n')];
        need([...EASY_DECIMAL, ...HARD_DECIMAL].includes(n) && proper(k, n), () => 'a: k/n with n of the table, k coprime');
        textOf(item, `Запиши десятичной дробью: ${String(k)}/${String(n)}`, []);
        numberSpec(item, ['integer', 'decimal'], false, 'decimal');
        break;
      }
      case 'fraction': {
        const x = str(p, 'x');
        need(/^0,\d{0,2}[1-9]$/.test(x), () => `b: «${x}» is not a decimal of (0; 1) with 1–3 places`);
        need(value.d <= 200n, () => `b: the denominator ${String(value.d)} is above 200`);
        // Not the table's: the fraction reduces (0,7 = 7/10 or 0,37 = 37/100 asks nothing of the stage).
        need(value.d !== 10n ** BigInt(x.length - 2), () => 'b: the fraction does not reduce');
        textOf(item, `Запиши обыкновенной несократимой дробью: ${x}`, []);
        numberSpec(item, ['fraction'], true, 'fraction');
        break;
      }
      case 'improper': {
        const [w, a, b] = [num(p, 'w'), num(p, 'a'), num(p, 'b')];
        need(inRange(b, 2, 9) && inRange(w, 1, 9) && proper(a, b), () => 'c: b in 2…9, w in 1…9, a/b proper');
        textOf(item, `Запиши неправильной дробью: ${written(w, a, b)}`, []);
        numberSpec(item, ['fraction'], true, 'fraction');
        break;
      }
      case 'whole': {
        const [n, b] = [num(p, 'n'), num(p, 'b')];
        need(inRange(b, 2, 9) && inRange(Math.floor(n / b), 1, 9) && proper(n % b, b), () => 'c: n = w·b + a with b in 2…9, w in 1…9, a/b proper');
        textOf(item, `Выдели целую часть: ${String(n)}/${String(b)}`, []);
        numberSpec(item, ['integer', 'mixed'], true, 'mixed');
        break;
      }
      case 'reduce': {
        const [top, bottom] = [num(p, 'p'), num(p, 'q')];
        const k = gcdOf(top, bottom);
        need(REDUCE_K.includes(k) && proper(top / k, bottom / k) && bottom / k <= 12, () => `d: ${String(top)}/${String(bottom)} is not k·a/k·b of the table`);
        textOf(item, `Сократи дробь: ${String(top)}/${String(bottom)}`, []);
        numberSpec(item, ['fraction'], true, 'fraction');
        break;
      }
      case 'percent': {
        const [k, n] = [num(p, 'k'), num(p, 'n')];
        need(PERCENT_N.includes(n) && proper(k, n), () => 'e: k/n with n of the table, k coprime');
        textOf(item, `Запиши в процентах: ${String(k)}/${String(n)}`, []);
        numberSpec(item, ANY_FORM, false, value.d === 1n ? 'integer' : 'decimal', '%');
        break;
      }
      default:
        throw new Error(`kind ${kind}`);
    }
  },
  difficulty: (p) => {
    switch (str(p, 'kind')) {
      case 'decimal':
        return EASY_DECIMAL.includes(num(p, 'n')) ? 950 : 1050;
      case 'improper':
      case 'whole':
        return 950;
      case 'reduce':
        return 1000;
      default:
        return 1050;
    }
  },
  limitMs: (p) => (str(p, 'kind') === 'fraction' ? 40 : 30) * SECOND,
  // Fraction answers (3/8, 2 3/4), and k/16 has four places (0,0625).
  answerRule: { maxPlaces: null },
  mustSee: {
    'sixteenths: four places': (item) => item.params['kind'] === 'decimal' && item.params['n'] === 16,
    'a decimal with three places to a fraction': (item) => item.params['kind'] === 'fraction' && str(item.params, 'x').length === 5,
    'a decimal with one place to a fraction': (item) => item.params['kind'] === 'fraction' && str(item.params, 'x').length === 3,
    'an improper fraction': (item) => item.params['kind'] === 'improper',
    'the whole part': (item) => item.params['kind'] === 'whole',
    'a percent with a decimal part': (item) => item.params['kind'] === 'percent' && item.answer.kind === 'number' && item.answer.value.d !== 1,
    'a percent of a denominator of 100': (item) => item.params['kind'] === 'percent' && item.params['n'] === 10,
    'a tenth to a decimal': (item) => item.params['kind'] === 'decimal' && item.params['n'] === 10,
  },
};

// ---------------------------------------------------------------------------------------------------------------

describePattern('p_smallest', SMALLEST);
describePattern('p_fracadd', FRACADD);
describePattern('p_fracmul', FRACMUL);
describePattern('p_convert', CONVERT);

describe('the definitions (§2.9, §2.13)', () => {
  it('carry the names, ranges and lesson of the spec', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax]);
    expect(names).toEqual([
      ['p_smallest', 'percent', 'сравнение чисел', 'на сравнение чисел', 'Переведи все числа в десятичные дроби и сравни по разрядам.', null, 850, 1250],
      ['p_fracadd', 'percent', 'сложение дробей', 'на сложение дробей', 'Приведи дроби к общему знаменателю и только потом складывай числители.', null, 1050, 1300],
      ['p_fracmul', 'percent', 'умножение и деление дробей', 'на умножение и деление дробей', 'Делить на дробь — значит умножить на перевёрнутую.', 'fraction_division', 1050, 1280],
      ['p_convert', 'percent', 'перевод дробей', 'на перевод дробей', 'Дробь — это деление: числитель раздели на знаменатель.', null, 950, 1050],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 1000 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));

describe('p_smallest: the shares of the table', () => {
  it('asks for the smallest about three times in four, at every stage', () => {
    for (const target of SMALLEST_D) {
      const share = tasksAt('p_smallest', target).filter((t) => t.params['kind'] === 'min').length / SEEDS.length;
      expect(share, `targetD ${String(target)}`).toBeGreaterThan(0.7);
      expect(share, `targetD ${String(target)}`).toBeLessThan(0.8);
    }
  });

  it('takes 1–2 negative numbers in about a quarter of the lists at stages 0–1, both counts, and +50 only then', () => {
    for (const target of [850, 950]) {
      const tasks = tasksAt('p_smallest', target);
      const counts = tasks.map((t) => listOf(t.params).filter((s) => s.startsWith(MINUS)).length);
      const share = counts.filter((c) => c > 0).length / tasks.length;
      expect(share, `targetD ${String(target)}`).toBeGreaterThan(0.18);
      expect(share, `targetD ${String(target)}`).toBeLessThan(0.32);
      expect(new Set(counts)).toEqual(new Set([0, 1, 2]));
      expect(new Set(tasks.map((t) => t.difficulty - target))).toEqual(new Set([0, NEGATIVE_BONUS]));
    }
  });

  it('draws both lists of stage 2: unit fractions and one denominator', () => {
    const units = tasksAt('p_smallest', 1050).filter((t) => listOf(t.params).every((s) => s.startsWith('1/'))).length / SEEDS.length;
    expect(units).toBeGreaterThan(0.35);
    expect(units).toBeLessThan(0.65);
  });
});

/** How often each prompt line or text comes up among `tasks`, most frequent first. */
function promptCounts(tasks: readonly TaskItem[]): number[] {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const key = t.prompt.kind === 'text' ? `${t.prompt.text}|${t.prompt.lines.join('')}` : '';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.values()].sort((a, b) => b - a);
}

describe('small pools are drawn uniformly (L-R46)', () => {
  const many = (id: TaskPatternId, target: number, n: number): TaskItem[] => Array.from({ length: n }, (_, i) => generateTask(id, i + 1, target));

  it('p_fracadd stage 0: all 252 expressions (84 pairs: the sum in both orders, the difference larger first), none above 1 %', () => {
    const tasks = many('p_fracadd', 1050, 5000);
    const counts = promptCounts(tasks);
    expect(counts).toHaveLength(252);
    expect((counts[0] ?? 0) / tasks.length).toBeLessThan(0.01);
  });

  it('p_convert b: all 155 decimals, e: all 79 fractions, none above 2 % of its variant', () => {
    const tasks = many('p_convert', 1050, 6000);
    for (const [kind, size] of [['fraction', 155], ['percent', 79]] as const) {
      const ofKind = tasks.filter((t) => t.params['kind'] === kind);
      const counts = promptCounts(ofKind);
      expect(counts, kind).toHaveLength(size);
      expect((counts[0] ?? 0) / ofKind.length, kind).toBeLessThan(0.02);
    }
  });
});

describe('the shares of the variants drawn half and half', () => {
  it('p_fracmul stage 2: a number divided by a fraction in about 38 %, a fraction by a fraction in 62 %', () => {
    // Drawn half and half; the limit of 100 on the answer rejects more of «N : a/b» (N up to 40), hence 38 / 62.
    const share = tasksAt('p_fracmul', 1200).filter((t) => t.params['kind'] === 'n_div').length / SEEDS.length;
    expect(share).toBeGreaterThan(0.33);
    expect(share).toBeLessThan(0.43);
  });

  it('p_convert variant c: both directions', () => {
    const c = tasksAt('p_convert', 950).filter((t) => t.params['stage'] === 2);
    const share = c.filter((t) => t.params['kind'] === 'whole').length / c.length;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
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
  pin('p_smallest', 1, 850, 0, 850, 15, 'Найди наименьшее из чисел:', ['0,3; 0,1; 52; 0,4; 50'], '0,1', ['Десятичные здесь меньше 1, целые — не меньше 2.', 'Наименьшее — 0,1: 0,1 < 0,3.', 'Ответ: 0,1.']),
  pin('p_smallest', 3, 850, 0, 900, 15, 'Найди наименьшее из чисел:', ['0,2; 56; 14; −41; 0,4'], '−41', ['Отрицательное число меньше любого положительного.', 'Приведи к десятичным: 0,2; 56; 14; −41; 0,4.', 'Наименьшее — −41: −41 < 0,2.', 'Ответ: −41.']),
  pin('p_smallest', 5, 850, 0, 900, 15, 'Найди наименьшее из чисел:', ['38; −0,2; −14; 0,5; 0,7'], '−14', ['Из двух отрицательных чисел меньше то, что дальше от нуля.', 'Приведи к десятичным: 38; −0,2; −14; 0,5; 0,7.', 'Наименьшее — −14: −14 < −0,2.', 'Ответ: −14.']),
  pin('p_smallest', 2, 850, 0, 850, 15, 'Найди наибольшее из чисел:', ['36; 0,4; 16; 0,5; 10'], '36', ['Десятичные здесь меньше 1, целые — не меньше 2.', 'Наибольшее — 36: 36 > 16.', 'Ответ: 36.']),
  pin('p_smallest', 1, 950, 1, 950, 20, 'Найди наибольшее из чисел:', ['0,4; 0,5; 0,43; 0,435; 0,456'], '0,5', ['Приведи к десятичным: 0,400; 0,500; 0,430; 0,435; 0,456.', 'Наибольшее — 0,5: 0,500 > 0,456.', 'Ответ: 0,5.']),
  pin('p_smallest', 6, 950, 1, 1000, 20, 'Найди наименьшее из чисел:', ['0,3; −0,4; 0,37; 0,4; 0,31'], '−0,4', ['Отрицательное число меньше любого положительного.', 'Приведи к десятичным: 0,30; −0,40; 0,37; 0,40; 0,31.', 'Наименьшее — −0,4: −0,40 < 0,30.', 'Ответ: −0,4.']),
  pin('p_smallest', 8, 950, 1, 1000, 20, 'Найди наибольшее из чисел:', ['0,8; 0,9; 0,82; −0,824; 0,93'], '0,93', ['Приведи к десятичным: 0,800; 0,900; 0,820; −0,824; 0,930.', 'Наибольшее — 0,93: 0,930 > 0,900.', 'Ответ: 0,93.']),
  pin('p_smallest', 1, 1050, 2, 1050, 20, 'Найди наибольшее из чисел:', ['1/9; 2/9; 8/9; 3/9; 4/9'], '8/9', ['Знаменатели одинаковые: больше та дробь, у которой больше числитель.', 'Приведи к десятичным: 0,111…; 0,222…; 0,888…; 0,333…; 0,444…', 'Наибольшее — 8/9: 0,888… > 0,444…', 'Ответ: 8/9.']),
  pin('p_smallest', 2, 1050, 2, 1050, 20, 'Найди наибольшее из чисел:', ['4/9; 7/9; 5/9; 1/9; 8/9'], '8/9', ['Знаменатели одинаковые: больше та дробь, у которой больше числитель.', 'Приведи к десятичным: 0,444…; 0,777…; 0,555…; 0,111…; 0,888…', 'Наибольшее — 8/9: 0,888… > 0,777…', 'Ответ: 8/9.']),
  pin('p_smallest', 3, 1050, 2, 1050, 20, 'Найди наименьшее из чисел:', ['7/9; 5/9; 6/9; 8/9; 4/9'], '4/9', ['Знаменатели одинаковые: меньше та дробь, у которой меньше числитель.', 'Приведи к десятичным: 0,777…; 0,555…; 0,666…; 0,888…; 0,444…', 'Наименьшее — 4/9: 0,444… < 0,555…', 'Ответ: 4/9.']),
  pin('p_smallest', 21, 1050, 2, 1050, 20, 'Найди наименьшее из чисел:', ['6/12; 10/12; 5/12; 1/12; 2/12'], '1/12', ['Знаменатели одинаковые: меньше та дробь, у которой меньше числитель.', 'Приведи к десятичным: 0,500; 0,833…; 0,416…; 0,083…; 0,166…', 'Наименьшее — 1/12: 0,083… < 0,166…', 'Ответ: 1/12.']),
  pin('p_smallest', 1, 1150, 3, 1150, 30, 'Найди наименьшее из чисел:', ['4/9; 3/8; 0,3; 0,45; 1/4'], '1/4', ['Приведи к десятичным: 0,444…; 0,375; 0,300; 0,450; 0,250.', 'Наименьшее — 1/4: 0,250 < 0,300.', 'Ответ: 1/4.']),
  pin('p_smallest', 2, 1150, 3, 1150, 30, 'Найди наибольшее из чисел:', ['3/8; 0,36; 0,5; 3/7; 2/3'], '2/3', ['Приведи к десятичным: 0,375; 0,360; 0,500; 0,428…; 0,666…', 'Наибольшее — 2/3: 0,666… > 0,500.', 'Ответ: 2/3.']),
  pin('p_smallest', 1, 1250, 4, 1250, 30, 'Найди наименьшее из чисел:', ['1,5; 1,4; 1,3; 7/6; 1 3/8'], '7/6', ['Приведи к десятичным: 1,500; 1,400; 1,300; 1,166…; 1,375.', 'Наименьшее — 7/6: 1,166… < 1,300.', 'Ответ: 7/6.']),
  pin('p_smallest', 2, 1250, 4, 1250, 30, 'Найди наименьшее из чисел:', ['1 3/8; 5/3; 1,6; 1,3; 1 3/7'], '1,3', ['Приведи к десятичным: 1,375; 1,666…; 1,600; 1,300; 1,428…', 'Наименьшее — 1,3: 1,300 < 1,375.', 'Ответ: 1,3.']),
  pin('p_smallest', 9, 1250, 4, 1250, 30, 'Найди наименьшее из чисел:', ['1,19; 1,25; 1 1/6; 4/3; 11/6'], '1 1/6', ['Приведи к десятичным: 1,190; 1,250; 1,166…; 1,333…; 1,833…', 'Наименьшее — 1 1/6: 1,166… < 1,190.', 'Ответ: 1 1/6.']),

  pin('p_fracadd', 1, 1050, 0, 1050, 40, '', ['3/4 + 5/12'], '1 1/6', ['Общий знаменатель 12: 3/4 = 9/12.', '9/12 + 5/12 = 14/12 = 7/6 = 1 1/6.', 'Ответ: 1 1/6.']),
  pin('p_fracadd', 4, 1050, 0, 1050, 40, '', ['4/5 + 1/10'], '9/10', ['Общий знаменатель 10: 4/5 = 8/10.', '8/10 + 1/10 = 9/10.', 'Ответ: 9/10.']),
  pin('p_fracadd', 9, 1050, 0, 1050, 40, '', ['4/5 + 7/10'], '1 1/2', ['Общий знаменатель 10: 4/5 = 8/10.', '8/10 + 7/10 = 15/10 = 3/2 = 1 1/2.', 'Ответ: 1 1/2.']),
  pin('p_fracadd', 3, 1050, 0, 1050, 40, '', ['7/10 + 4/5'], '1 1/2', ['Общий знаменатель 10: 4/5 = 8/10.', '7/10 + 8/10 = 15/10 = 3/2 = 1 1/2.', 'Ответ: 1 1/2.']),
  pin('p_fracadd', 19, 1050, 0, 1050, 40, '', ['5/6 − 2/3'], '1/6', ['Общий знаменатель 6: 2/3 = 4/6.', '5/6 − 4/6 = 1/6.', 'Ответ: 1/6.']),
  pin('p_fracadd', 2, 1150, 1, 1150, 50, '', ['3/7 + 2/3'], '1 2/21', ['Общий знаменатель 21: 3/7 = 9/21, 2/3 = 14/21.', '9/21 + 14/21 = 23/21 = 1 2/21.', 'Ответ: 1 2/21.']),
  pin('p_fracadd', 6, 1150, 1, 1150, 50, '', ['2/3 − 3/7'], '5/21', ['Общий знаменатель 21: 2/3 = 14/21, 3/7 = 9/21.', '14/21 − 9/21 = 5/21.', 'Ответ: 5/21.']),
  pin('p_fracadd', 1, 1220, 2, 1220, 60, '', ['3/8 + 3/4'], '1 1/8', ['Общий знаменатель 8: 3/4 = 6/8.', '3/8 + 6/8 = 9/8 = 1 1/8.', 'Ответ: 1 1/8.']),
  pin('p_fracadd', 5, 1220, 2, 1220, 60, '', ['3/4 − 7/12'], '1/6', ['Общий знаменатель 12: 3/4 = 9/12.', '9/12 − 7/12 = 2/12 = 1/6.', 'Ответ: 1/6.']),
  pin('p_fracadd', 1, 1300, 3, 1300, 75, '', ['5 2/3 − 1 4/5'], '3 13/15', ['Общий знаменатель 15: 2/3 = 10/15, 4/5 = 12/15.', '5 10/15 − 1 12/15 = 4 25/15 − 1 12/15 = 3 13/15.', 'Ответ: 3 13/15.']),
  pin('p_fracadd', 2, 1300, 3, 1300, 75, '', ['3 2/3 + 1 7/9'], '5 4/9', ['Общий знаменатель 9: 2/3 = 6/9.', '3 6/9 + 1 7/9 = 4 13/9 = 5 4/9.', 'Ответ: 5 4/9.']),
  pin('p_fracadd', 3, 1300, 3, 1300, 75, '', ['5 1/3 + 2 1/2'], '7 5/6', ['Общий знаменатель 6: 1/3 = 2/6, 1/2 = 3/6.', '5 2/6 + 2 3/6 = 7 5/6.', 'Ответ: 7 5/6.']),
  pin('p_fracadd', 4, 1300, 3, 1300, 75, '', ['2 1/3 − 1 8/9'], '4/9', ['Общий знаменатель 9: 1/3 = 3/9.', '2 3/9 − 1 8/9 = 1 12/9 − 1 8/9 = 4/9.', 'Ответ: 4/9.']),
  pin('p_fracadd', 10, 1300, 3, 1300, 75, '', ['4 1/2 − 1 5/6'], '2 2/3', ['Общий знаменатель 6: 1/2 = 3/6.', '4 3/6 − 1 5/6 = 3 9/6 − 1 5/6 = 2 4/6 = 2 2/3.', 'Ответ: 2 2/3.']),

  pin('p_fracmul', 1, 1050, 0, 1050, 30, '', ['1/4 × 12'], '3', ['Умножаем числитель на 12, знаменатель не меняется.', '1/4 × 12 = 12/4 = 3.', 'Ответ: 3.']),
  pin('p_fracmul', 3, 1050, 0, 1050, 30, '', ['1/5 × 2'], '2/5', ['Умножаем числитель на 2, знаменатель не меняется.', '1/5 × 2 = 2/5.', 'Ответ: 2/5.']),
  pin('p_fracmul', 8, 1050, 0, 1050, 30, '', ['3/8 × 36'], '13 1/2', ['Умножаем числитель на 36, знаменатель не меняется.', '3/8 × 36 = 108/8 = 27/2 = 13 1/2.', 'Ответ: 13 1/2.']),
  pin('p_fracmul', 1, 1120, 1, 1120, 40, '', ['1/5 × 3/4'], '3/20', ['Числитель умножаем на числитель, знаменатель — на знаменатель.', '1/5 × 3/4 = 3/20.', 'Ответ: 3/20.']),
  pin('p_fracmul', 3, 1120, 1, 1120, 40, '', ['2/7 × 1/2'], '1/7', ['Числитель умножаем на числитель, знаменатель — на знаменатель.', '2/7 × 1/2 = 2/14 = 1/7.', 'Ответ: 1/7.']),
  pin('p_fracmul', 1, 1200, 2, 1200, 45, '', ['2 : 3/4'], '2 2/3', ['Делить на дробь — значит умножить на перевёрнутую: 2 × 4/3.', 'Сокращаем и перемножаем: 2 × 4/3 = 8/3 = 2 2/3.', 'Ответ: 2 2/3.']),
  pin('p_fracmul', 4, 1200, 2, 1200, 45, '', ['7/8 : 1/2'], '1 3/4', ['Делить на дробь — значит умножить на перевёрнутую: 7/8 × 2.', 'Сокращаем и перемножаем: 7/8 × 2 = 7/4 = 1 3/4.', 'Ответ: 1 3/4.']),
  pin('p_fracmul', 6, 1200, 2, 1200, 45, '', ['8 : 1/2'], '16', ['Делить на дробь — значит умножить на перевёрнутую: 8 × 2.', 'Сокращаем и перемножаем: 8 × 2 = 16.', 'Ответ: 16.']),
  pin('p_fracmul', 3, 1200, 2, 1200, 45, '', ['1/4 : 2/5'], '5/8', ['Делить на дробь — значит умножить на перевёрнутую: 1/4 × 5/2.', 'Сокращаем и перемножаем: 1/4 × 5/2 = 5/8.', 'Ответ: 5/8.']),
  pin('p_fracmul', 7, 1200, 2, 1200, 45, '', ['1/3 : 1/6'], '2', ['Делить на дробь — значит умножить на перевёрнутую: 1/3 × 6.', 'Сокращаем и перемножаем: 1/3 × 6 = 2.', 'Ответ: 2.']),
  pin('p_fracmul', 1, 1280, 3, 1280, 60, '', ['2 : 1 3/4'], '1 1/7', ['1 3/4 = 7/4.', 'Делить на дробь — значит умножить на перевёрнутую: 2 × 4/7.', 'Сокращаем и перемножаем: 2 × 4/7 = 8/7 = 1 1/7.', 'Ответ: 1 1/7.']),
  pin('p_fracmul', 2, 1280, 3, 1280, 60, '', ['1 2/5 : 2/9'], '6 3/10', ['1 2/5 = 7/5.', 'Делить на дробь — значит умножить на перевёрнутую: 7/5 × 9/2.', 'Сокращаем и перемножаем: 7/5 × 9/2 = 63/10 = 6 3/10.', 'Ответ: 6 3/10.']),
  pin('p_fracmul', 4, 1280, 3, 1280, 60, '', ['7/8 : 2 1/2'], '7/20', ['2 1/2 = 5/2.', 'Делить на дробь — значит умножить на перевёрнутую: 7/8 × 2/5.', 'Сокращаем и перемножаем: 7/8 × 2/5 = 7/4 × 1/5 = 7/20.', 'Ответ: 7/20.']),
  pin('p_fracmul', 10, 1280, 3, 1280, 60, '', ['10 : 3 3/7'], '2 11/12', ['3 3/7 = 24/7.', 'Делить на дробь — значит умножить на перевёрнутую: 10 × 7/24.', 'Сокращаем и перемножаем: 10 × 7/24 = 5 × 7/12 = 35/12 = 2 11/12.', 'Ответ: 2 11/12.']),

  pin('p_convert', 1, 950, 0, 950, 30, 'Запиши десятичной дробью: 1/5', [], '0,2', ['Умножь числитель и знаменатель на 2: 1/5 = 2/10 = 0,2.', 'Ответ: 0,2.']),
  pin('p_convert', 16, 950, 0, 950, 30, 'Запиши десятичной дробью: 7/10', [], '0,7', ['Знаменатель 10 — это один знак после запятой: 7/10 = 0,7.', 'Ответ: 0,7.']),
  pin('p_convert', 1, 1050, 0, 1050, 30, 'Запиши десятичной дробью: 1/16', [], '0,0625', ['Раздели числитель на знаменатель: 1 : 16 = 0,0625.', 'Ответ: 0,0625.']),
  pin('p_convert', 28, 1050, 0, 1050, 30, 'Запиши десятичной дробью: 1/8', [], '0,125', ['Умножь числитель и знаменатель на 125: 1/8 = 125/1000 = 0,125.', 'Ответ: 0,125.']),
  pin('p_convert', 4, 1050, 1, 1050, 40, 'Запиши обыкновенной несократимой дробью: 0,345', [], '69/200', ['0,345 = 345/1000, сокращаем на 5: 69/200.', 'Ответ: 69/200.']),
  pin('p_convert', 7, 1050, 1, 1050, 40, 'Запиши обыкновенной несократимой дробью: 0,605', [], '121/200', ['0,605 = 605/1000, сокращаем на 5: 121/200.', 'Ответ: 121/200.']),
  pin('p_convert', 10, 1050, 1, 1050, 40, 'Запиши обыкновенной несократимой дробью: 0,24', [], '6/25', ['0,24 = 24/100, сокращаем на 4: 6/25.', 'Ответ: 6/25.']),
  pin('p_convert', 2, 950, 2, 950, 30, 'Выдели целую часть: 35/8', [], '4 3/8', ['Раздели с остатком: 35 = 4 × 8 + 3.', 'Ответ: 4 3/8.']),
  pin('p_convert', 6, 950, 2, 950, 30, 'Запиши неправильной дробью: 2 1/3', [], '7/3', ['Умножь целую часть на знаменатель и прибавь числитель: 2 × 3 + 1 = 7.', 'Ответ: 7/3.']),
  pin('p_convert', 2, 1000, 3, 1000, 30, 'Сократи дробь: 9/54', [], '1/6', ['Числитель и знаменатель делим на 9: 9/54 = 1/6.', 'Ответ: 1/6.']),
  pin('p_convert', 2, 1050, 4, 1050, 30, 'Запиши в процентах: 23/50', [], '46⍽%', ['23/50 = 46/100 = 46 %.', 'Ответ: 46⍽%.']),
  pin('p_convert', 5, 1050, 4, 1050, 30, 'Запиши в процентах: 4/5', [], '80⍽%', ['4/5 = 80/100 = 80 %.', 'Ответ: 80⍽%.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every stage of every pattern', () => {
    const all = { p_smallest: SMALLEST, p_fracadd: FRACADD, p_fracmul: FRACMUL, p_convert: CONVERT };
    const want = Object.entries(all).flatMap(([id, checks]) => checks.stages.map(({ stage }) => `${id}:${String(stage)}`));
    const got = PINS.map(([id, , , p]) => `${id}:${String(p.stage)}`);
    expect([...new Set(got)].sort()).toEqual([...new Set(want)].sort());
  });
});
