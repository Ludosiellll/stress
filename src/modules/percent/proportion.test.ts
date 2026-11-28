/**
 * Proportions of «Проценты и дроби» (spec §2.9): p_direct, p_inverse and p_rate on the generator test kit (G1–G10).
 * The references, conditions, D, times, task texts and solution lines are written anew from the spec's tables and
 * templates; the nouns of the wrappers are declared here for the kit's agreement check (G7). Then a pinned example per
 * stage and per wording, and the definitions.
 */
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { fDec, fDiv, fMul, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP, plural } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import type { Noun } from '../tasks/words';
import { DEFS } from './proportion';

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

const isInt = (f: Frac): boolean => f.d === 1n;
const inRange = (x: number, lo: number, hi: number): boolean => Number.isInteger(x) && x >= lo && x <= hi;
/** Neither of two integers divides the other. */
const unrelated = (a: number, b: number): boolean => a % b !== 0 && b % a !== 0;
/** A whole number as a JS number (the values here are small). */
const whole = (f: Frac): number => Number(f.n / f.d);

/** The stage's value from a table; a stage the table has not is an error. */
function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

const SECOND = 1000;
/** Every notation with the same value is accepted (§2.4.3, the default row). */
const ANY_FORM = ['integer', 'decimal', 'fraction', 'mixed'];

function answerOf(item: TaskItem): Frac {
  need(item.answer.kind === 'number', () => 'not a number answer');
  return frac(item.answer.value.n, item.answer.value.d);
}

/** The answer spec: every form, not reduced, no places, and the unit of the wording (Р5). */
function answerIs(item: TaskItem, unit: string | null): void {
  const a = item.answer;
  need(a.kind === 'number' && !a.reduced && a.places === null && isDeepStrictEqual(a.forms, ANY_FORM), () => 'not a plain number answer');
  need(a.unitLabel === unit, () => `unit «${String(a.unitLabel)}», not «${String(unit)}»`);
}

/** The words of the task in `text`, no monospace lines (Р20). */
function textIs(item: TaskItem, want: string): void {
  const { prompt } = item;
  need(prompt.kind === 'text', () => `a ${prompt.kind} prompt`);
  need(prompt.text === want && prompt.lines.length === 0, () => `text «${prompt.text}» (${String(prompt.lines.length)} lines), not «${want}»`);
}

function solutionIs(item: TaskItem, want: readonly string[]): void {
  need(isDeepStrictEqual(item.solution, want), () => `solution «${item.solution.join(' / ')}», not «${want.join(' / ')}»`);
}

// ---------------------------------------------------------------------------------------------------------------
// Russian notation and agreement, written here apart from fmt and count

/** Whole-number digits with NBSP groups of three from 10 000 on. */
function group(digits: string): string {
  return digits.length >= 5 ? digits.replace(/\B(?=(\d{3})+$)/g, NBSP) : digits;
}

/** A finite decimal by its shortest notation: «2,5», «0,75», «12 000». */
function ru(x: number): string {
  const [w, part] = String(x).split('.');
  const body = group(w as string);
  return part === undefined ? body : `${body},${part}`;
}

/** The places of the finite decimal of f; null when it repeats. */
function fPlaces(f: Frac): number | null {
  let rest = f.d;
  while (rest % 2n === 0n) rest /= 2n;
  while (rest % 5n === 0n) rest /= 5n;
  if (rest !== 1n) return null;
  let k = 0;
  while ((f.n * 10n ** BigInt(k)) % f.d !== 0n) k += 1;
  return k;
}

/** A positive value: an integer or a finite decimal as ru; a repeating one as a mixed number «1 1/3». */
function ruFrac(f: Frac): string {
  if (fPlaces(f) !== null) return ru(Number(f.n) / Number(f.d));
  return `${String(f.n / f.d)} ${String(f.n % f.d)}/${String(f.d)}`;
}

/** The noun form for n (the «two» form after a fraction): plural of the engine, the rule the kit checks too. */
const form = (n: number, noun: Noun): string => plural(n, noun.one, noun.few, noun.many);
const said = (n: number, noun: Noun): string => `${ru(n)} ${form(n, noun)}`;
/** An adjective or a verb that agrees with n: «21 такую тетрадь», «5 таких тетрадей». */
const agree = (n: number, one: string, few: string, many: string): string => plural(n, one, few, many);

const DAY: Noun = { one: 'день', few: 'дня', many: 'дней' };
const HOUR: Noun = { one: 'час', few: 'часа', many: 'часов' };
const MINUTE: Noun = { one: 'минута', few: 'минуты', many: 'минут' };

// ---------------------------------------------------------------------------------------------------------------
// p_direct

const DIRECT_D = [1000, 1080, 1180, 1250];
const DIRECT_T = [40, 45, 60, 60];
/** Stage 2: q₁ of the table; q₂ is another of them or an integer 2…9. */
const FRACTIONAL = [0.5, 0.75, 1.25, 1.5, 2.5, 4.5];
const RATIOS = [frac(5, 4), frac(4, 3), frac(3, 2)];

const NOTEBOOK: Noun = { one: 'тетрадь', few: 'тетради', many: 'тетрадей' };
/** After «на» (the accusative): «на 21 клумбу», «на 3 клумбы», «на 5 клумб». */
const BED: Noun = { one: 'клумбу', few: 'клумбы', many: 'клумб' };
const BUN: Noun = { one: 'булка', few: 'булки', many: 'булок' };
const TIMES: Noun = { one: 'раз', few: 'раза', many: 'раз' };

/**
 * The wordings with a counted quantity: 0 notebooks, 1 flower beds, 2 flour and buns (stages 0–1); with a fractional
 * one: 2 flour and buns, 3 potatoes, 4 salt for pickling (Р21: the beds and the notebooks do not come in halves). The
 * unit of the answer by wording, and the amount per unit that fits the object (L-R43): a notebook 10…60 руб., a bed
 * 3…60 л, 8…30 buns or 16…60 руб. of potatoes or 16…48 г of salt a kilogram.
 */
const DIRECT_UNITS: readonly (string | null)[] = ['руб.', 'л', null, 'руб.', 'г'];
const DIRECT_PER_UNIT: readonly (readonly [number, number])[] = [
  [10, 60],
  [3, 60],
  [8, 30],
  [16, 60],
  [16, 48],
];
/** Stage 3 (L-R43): the largest L₁ and L₃ of the photo, the plan and the copier; a photo is at most 2 : 1. */
const SCALE_MOST = [60, 40, 24];

function directText(wrap: number, q1: number, c1: number, q2: number): string {
  switch (wrap) {
    case 0:
      return `За ${said(q1, NOTEBOOK)} заплатили ${ru(c1)} руб. Сколько нужно заплатить за ${ru(q2)} ${agree(q2, 'такую', 'такие', 'таких')} ${form(q2, NOTEBOOK)}?`;
    case 1:
      return `На ${said(q1, BED)} уходит ${ru(c1)} л воды. Сколько литров уйдёт на ${said(q2, BED)}?`;
    case 2:
      return `Из ${ru(q1)} кг муки выходит ${said(c1, BUN)}. Сколько булок выйдет из ${ru(q2)} кг?`;
    case 3:
      return `За ${ru(q1)} кг картошки заплатили ${ru(c1)} руб. Сколько нужно заплатить за ${ru(q2)} кг?`;
    case 4:
      return `При засолке на ${ru(q1)} кг огурцов кладут ${ru(c1)} г соли. Сколько граммов соли нужно на ${ru(q2)} кг огурцов?`;
    default:
      throw new Error(`no wrap ${String(wrap)}`);
  }
}

/** §2.9: «На 1 {ед.} приходится {c₁} : {q₁} = {u}.», «На {q₂} {ед.} — {u} × {q₂} = {ответ}.» */
function directSolution(wrap: number, q1: number, c1: number, q2: number, u: number, answer: string): string[] {
  const noun = wrap === 0 ? NOTEBOOK : wrap === 1 ? BED : null;
  const one = noun === null ? 'кг' : noun.one;
  const many = noun === null ? `${ru(q2)} кг` : said(q2, noun);
  return [`На 1 ${one} приходится ${ru(c1)} : ${ru(q1)} = ${ru(u)}.`, `На ${many} — ${ru(u)} × ${ru(q2)} = ${ru(u * q2)}.`, answer];
}

function scaleText(wrap: number, l1: number, l2: number, l3: number): string {
  switch (wrap) {
    case 0:
      return `Фотографию шириной ${ru(l1)} см увеличили так, что ширина стала ${ru(l2)} см. Какой стала её высота, если была ${ru(l3)} см?`;
    case 1:
      return `На плане дорожка длиной ${ru(l1)} м изображена отрезком ${ru(l2)} см. Какой длины на этом плане отрезок для забора длиной ${ru(l3)} м?`;
    case 2:
      return `Чертёж увеличили на копировальном аппарате: линия длиной ${ru(l1)} см стала ${ru(l2)} см. Какой стала линия, которая была длиной ${ru(l3)} см?`;
    default:
      throw new Error(`no wrap ${String(wrap)}`);
  }
}

/**
 * §2.9, stage 3: «Все размеры изменились в {L₂} : {L₁} = {k} раза.», «{L₃} × {k} = {ответ}.» On the plan the sizes
 * are in metres and in centimetres, so the first line says how much of the plan one metre takes.
 */
function scaleSolution(wrap: number, l1: number, l2: number, l3: number, k: Frac, answer: string): string[] {
  const first = wrap === 1 ? `На 1 м приходится ${ru(l2)} : ${ru(l1)} = ${ruFrac(k)} см.` : `Все размеры изменились в ${ru(l2)} : ${ru(l1)} = ${ruFrac(k)} ${form(Number(k.n) / Number(k.d), TIMES)}.`;
  return [first, `${ru(l3)} × ${ruFrac(k)} = ${ruFrac(fMul(k, frac(l3)))}.`, answer];
}

/** «Ответ: 252 руб.»: the shown answer with its unit after a no-break space, one end mark. */
function answerLineOf(value: Frac, unit: string | null): string {
  return unit === null ? `Ответ: ${ruFrac(value)}.` : `Ответ: ${ruFrac(value)}${NBSP}${unit}${unit.endsWith('.') ? '' : '.'}`;
}

/** A task of the quantity kind in wording `wrap`. */
const isUnit = (item: TaskItem, wrap: number): boolean => item.params['kind'] === 'unit' && item.params['wrap'] === wrap;

const P_DIRECT: PatternChecks = {
  stages: DIRECT_D.map((target, stage) => ({ stage, target })),
  reference: {
    unit: (p) => fMul(fDiv(frac(num(p, 'c1')), fDec(num(p, 'q1'))), fDec(num(p, 'q2'))),
    scale: (p) => fMul(fDiv(frac(num(p, 'L2')), frac(num(p, 'L1'))), frac(num(p, 'L3'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap')];
    const answer = answerOf(item);
    need(isInt(answer), () => 'the answer is not an integer');
    if (kind === 'unit') {
      const [q1, c1, q2] = [num(p, 'q1'), num(p, 'c1'), num(p, 'q2')];
      const u = fDiv(frac(c1), fDec(q1));
      need(Number.isInteger(c1), () => 'c₁ is not an integer');
      need(isInt(u), () => 'the price of one is not an integer');
      const [lo, hi] = row(DIRECT_PER_UNIT, wrap);
      need(whole(u) >= lo && whole(u) <= hi, () => `wrap ${String(wrap)}: u = ${String(whole(u))} outside ${String(lo)}…${String(hi)}, where the object fits`);
      switch (stage) {
        case 0:
          need(inRange(q1, 2, 9) && inRange(whole(u), 3, 60) && inRange(q2 / q1, 2, 5), () => 'stage 0: q₁ 2…9, u 3…60, q₂ = k·q₁ with k 2…5');
          need(inRange(wrap, 0, 2), () => `stage 0: wrap ${String(wrap)}`);
          break;
        case 1:
          need(inRange(q1, 2, 9) && inRange(whole(u), 3, 60) && inRange(q2, 2, 30), () => 'stage 1: q₁ 2…9, u 3…60, q₂ 2…30');
          need(q2 % q1 !== 0, () => 'stage 1: q₂ is a multiple of q₁');
          need(inRange(wrap, 0, 2), () => `stage 1: wrap ${String(wrap)}`);
          break;
        case 2:
          need(FRACTIONAL.includes(q1), () => `stage 2: q₁ ${String(q1)} is not of the table`);
          need(whole(u) % 4 === 0 && inRange(whole(u), 8, 80), () => 'stage 2: u is not a multiple of 4 in 8…80');
          need((FRACTIONAL.includes(q2) && q2 !== q1) || inRange(q2, 2, 9), () => `stage 2: q₂ ${String(q2)}`);
          need(inRange(wrap, 2, 4), () => `stage 2: wrap ${String(wrap)}`);
          break;
        default:
          throw new Error(`kind unit at stage ${String(stage)}`);
      }
      answerIs(item, row(DIRECT_UNITS, wrap));
      textIs(item, directText(wrap, q1, c1, q2));
      solutionIs(item, directSolution(wrap, q1, c1, q2, whole(u), answerLineOf(answer, row(DIRECT_UNITS, wrap))));
    } else {
      need(kind === 'scale' && stage === 3, () => `kind ${kind} at stage ${String(stage)}`);
      const [l1, l2, l3] = [num(p, 'L1'), num(p, 'L2'), num(p, 'L3')];
      const k = fDiv(frac(l2), frac(l1));
      need(
        RATIOS.some((r) => r.n === k.n && r.d === k.d),
        () => `k = ${String(k.n)}/${String(k.d)} is not of the table`,
      );
      const d = Number(k.d);
      need(inRange(l1, 4, 60) && inRange(l3, 4, 60) && l1 % d === 0 && l3 % d === 0, () => 'L₁ and L₃ are not multiples of the denominator of k in 4…60');
      need(l3 !== l1, () => 'L₃ = L₁');
      need(inRange(wrap, 0, 2), () => `stage 3: wrap ${String(wrap)}`);
      need(Math.max(l1, l3) <= row(SCALE_MOST, wrap), () => `wrap ${String(wrap)}: a length above ${String(row(SCALE_MOST, wrap))}`);
      need(wrap !== 0 || Math.max(l1, l3) <= 2 * Math.min(l1, l3), () => 'a photo longer than 2 : 1');
      answerIs(item, 'см');
      textIs(item, scaleText(wrap, l1, l2, l3));
      solutionIs(item, scaleSolution(wrap, l1, l2, l3, k, answerLineOf(answer, 'см')));
    }
  },
  difficulty: (p) => row(DIRECT_D, num(p, 'stage')),
  limitMs: (p) => row(DIRECT_T, num(p, 'stage')) * SECOND,
  // Five wordings of the quantity (three at stages 0–1, three at stage 2, the flour in both), three of the scale.
  wraps: 5,
  nouns: [NOTEBOOK, BED, BUN, TIMES],
  mustSee: {
    'stage 2: flour and buns': (item) => item.params['stage'] === 2 && item.params['wrap'] === 2,
    'stage 2: q₂ another of the table': (item) => item.params['stage'] === 2 && !Number.isInteger(item.params['q2']),
    'stage 2: q₂ an integer': (item) => item.params['stage'] === 2 && Number.isInteger(item.params['q2']),
    'stage 1: q₂ below q₁': (item) => item.params['stage'] === 1 && num(item.params, 'q2') < num(item.params, 'q1'),
    'notebooks: «21 такую тетрадь»': (item) => isUnit(item, 0) && item.params['q2'] === 21,
    'notebooks: «2 такие тетради»': (item) => isUnit(item, 0) && [2, 3, 4, 22, 23, 24].includes(num(item.params, 'q2')),
    'flower beds: «на 21 клумбу»': (item) => isUnit(item, 1) && item.params['q2'] === 21,
    'buns: «21 булка»': (item) => isUnit(item, 2) && num(item.params, 'c1') % 10 === 1 && num(item.params, 'c1') % 100 !== 11,
    ...Object.fromEntries(
      [
        ['notebooks', 0, 10],
        ['notebooks', 0, 60],
        ['flower beds', 1, 3],
        ['salt', 4, 16],
        ['salt', 4, 48],
      ].map(([name, wrap, u]) => [`${String(name)}: u = ${String(u)}`, (item: TaskItem) => isUnit(item, Number(wrap)) && num(item.params, 'c1') === Number(u) * num(item.params, 'q1')]),
    ),
    'stage 0: q₁ = 2': (item) => item.params['stage'] === 0 && item.params['q1'] === 2,
    'stage 0: q₁ = 9': (item) => item.params['stage'] === 0 && item.params['q1'] === 9,
    'stage 0: k = 5': (item) => item.params['stage'] === 0 && num(item.params, 'q2') === 5 * num(item.params, 'q1'),
    'a photo 2 : 1': (item) => item.params['kind'] === 'scale' && item.params['wrap'] === 0 && Math.max(num(item.params, 'L1'), num(item.params, 'L3')) === 2 * Math.min(num(item.params, 'L1'), num(item.params, 'L3')),
    'a copier line of 24 cm': (item) => item.params['kind'] === 'scale' && item.params['wrap'] === 2 && Math.max(num(item.params, 'L1'), num(item.params, 'L3')) === 24,
    ...Object.fromEntries(FRACTIONAL.map((q) => [`stage 2: q₁ = ${ru(q)}`, (item: TaskItem) => item.params['stage'] === 2 && item.params['q1'] === q])),
    ...Object.fromEntries(
      RATIOS.map((k) => [`stage 3: k = ${String(k.n)}/${String(k.d)}`, (item: TaskItem) => item.params['kind'] === 'scale' && fDiv(frac(num(item.params, 'L2')), frac(num(item.params, 'L1'))).d === k.d]),
    ),
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_inverse

const INVERSE_D = [1200, 1280, 1350];
const INVERSE_T = [50, 60, 60];
const WORKS = [24, 36, 48, 60, 72, 96, 120, 144];

const COMBINE: Noun = { one: 'комбайн', few: 'комбайна', many: 'комбайнов' };
/** The dative after a number: «21 лошади», «2 лошадям», «5 лошадям» (the generator never writes the first). */
const HORSES: Noun = { one: 'лошади', few: 'лошадям', many: 'лошадям' };
const TRUCK: Noun = { one: 'самосвал', few: 'самосвала', many: 'самосвалов' };

/** The units of the answer: days for the harvest and the fodder, hours for the sand; a count has none. */
const INVERSE_UNITS: readonly string[] = ['дн.', 'дн.', 'ч'];
/** L-R43, L-R48: a harvest takes at most a month, the sand at most two days. */
const HARVEST_DAYS = 30;
const SAND_HOURS = 48;
/** L-R48: the W of the «x,5» question of stage 2; the count question answers 2…48 with t₁ at most 24. */
const HALF_WORKS = [30, 36, 42, 54, 60, 72, 90, 120];

/** «…1» but «…11»: the numbers after which the dative is «лошади», not «лошадям». */
const endsInOne = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;

function inverseText(kind: string, wrap: number, n1: number, t1: number, other: number): string {
  const time = kind === 'time';
  switch (wrap) {
    case 0: {
      const first = `Чтобы убрать урожай за ${said(t1, DAY)}, ${agree(n1, 'нужен', 'нужно', 'нужно')} ${said(n1, COMBINE)}.`;
      return time
        ? `${first} За сколько дней его ${agree(other, 'уберёт', 'уберут', 'уберут')} ${ru(other)} ${agree(other, 'такой', 'таких', 'таких')} ${form(other, COMBINE)}?`
        : `${first} Сколько таких комбайнов нужно, чтобы убрать его за ${ru(other)} ${form(other, DAY)}?`;
    }
    case 1: {
      const first = `Запаса корма хватает ${said(n1, HORSES)} на ${said(t1, DAY)}.`;
      return time ? `${first} На сколько дней его хватит ${said(other, HORSES)}?` : `${first} Скольким лошадям его хватит на ${ru(other)} ${form(other, DAY)}?`;
    }
    case 2: {
      const first = `Весь песок для стройки ${agree(n1, 'привозит', 'привозят', 'привозят')} ${ru(n1)} ${agree(n1, 'одинаковый', 'одинаковых', 'одинаковых')} ${form(n1, TRUCK)} за ${said(t1, HOUR)}.`;
      return time
        ? `${first} За сколько часов его ${agree(other, 'привезёт', 'привезут', 'привезут')} ${ru(other)} ${agree(other, 'такой', 'таких', 'таких')} ${form(other, TRUCK)}?`
        : `${first} Сколько таких самосвалов нужно, чтобы привезти его за ${ru(other)} ${form(other, HOUR)}?`;
    }
    default:
      throw new Error(`no wrap ${String(wrap)}`);
  }
}

/** §2.9: «Одному комбайну понадобилось бы {n₁} × {t₁} = {W} дней.», «{W} : {n₂} = {ответ}.» (the fodder: «хватило бы на»). */
function inverseSolution(wrap: number, n1: number, t1: number, other: number, answer: Frac, line: string): string[] {
  const w = n1 * t1;
  const needed = agree(w, 'понадобился', 'понадобилось', 'понадобилось');
  const first = [
    `Одному комбайну ${needed} бы ${ru(n1)} × ${ru(t1)} = ${said(w, DAY)}.`,
    `Одной лошади корма хватило бы на ${ru(n1)} × ${ru(t1)} = ${said(w, DAY)}.`,
    `Одному самосвалу ${needed} бы ${ru(n1)} × ${ru(t1)} = ${said(w, HOUR)}.`,
  ];
  return [row(first, wrap), `${ru(w)} : ${ru(other)} = ${ruFrac(answer)}.`, line];
}

/** The divisors of w from 2 to 24. */
const divisorsOf = (w: number): number[] => Array.from({ length: 23 }, (_, i) => i + 2).filter((d) => w % d === 0);

const P_INVERSE: PatternChecks = {
  stages: INVERSE_D.map((target, stage) => ({ stage, target })),
  reference: {
    time: (p) => fDiv(fMul(frac(num(p, 'n1')), frac(num(p, 't1'))), frac(num(p, 'n2'))),
    count: (p) => fDiv(fMul(frac(num(p, 'n1')), frac(num(p, 't1'))), fDec(num(p, 't2'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap, n1, t1] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap'), num(p, 'n1'), num(p, 't1')];
    const answer = answerOf(item);
    const w = n1 * t1;
    need(inRange(wrap, 0, 2), () => `wrap ${String(wrap)}`);
    const other = kind === 'time' ? num(p, 'n2') : num(p, 't2');
    if (kind === 'time') {
      const n2 = other;
      need(n2 !== n1 && n2 >= 2, () => `n₂ = ${String(n2)}`);
      if (stage === 0) {
        need(inRange(n1, 2, 12) && inRange(t1, 2, 24), () => 'stage 0: n₁ 2…12, t₁ 2…24');
        need([2, 3, 4].some((k) => n2 === n1 * k || n2 * k === n1), () => 'stage 0: n₂ is not n₁·k or n₁ : k');
        need(isInt(answer), () => 'stage 0: the answer is not an integer');
      } else {
        need((stage === 1 ? WORKS : HALF_WORKS).includes(w), () => `stage ${String(stage)}: W = ${String(w)} is not of the table`);
        need(divisorsOf(w).includes(n1) && inRange(n2, 2, 24), () => `W = ${String(w)}, n₁ ${String(n1)}, n₂ ${String(n2)}`);
        need(unrelated(n1, n2), () => 'one of n₁, n₂ divides the other');
        if (stage === 1) need(divisorsOf(w).includes(n2), () => 'stage 1: n₂ does not divide W');
        else need(stage === 2 && answer.d === 2n, () => `stage ${String(stage)}: the answer is not of the form x,5`);
      }
      if (wrap === 1) need(!endsInOne(n1) && !endsInOne(n2), () => 'the dative «лошадям» after a number ending in 1');
      answerIs(item, row(INVERSE_UNITS, wrap));
    } else {
      const t2 = other;
      need(stage === 2 && [1.5, 2.5].includes(t2), () => `kind count at stage ${String(stage)}, t₂ ${String(t2)}`);
      need(WORKS.includes(w) && divisorsOf(w).includes(n1) && t1 <= 24, () => `W = ${String(w)}, n₁ ${String(n1)}, t₁ ${String(t1)}`);
      // The count asked for: an integer 2…48 that neither divides n₁ nor is divided by it (L-R48).
      need(isInt(answer) && inRange(whole(answer), 2, 48) && unrelated(n1, whole(answer)), () => 'the count is not an integer 2…48 unrelated to n₁');
      if (wrap === 1) need(!endsInOne(n1), () => 'the dative «лошадям» after a number ending in 1');
      answerIs(item, null);
    }
    const longest = [HARVEST_DAYS, Infinity, SAND_HOURS][wrap] as number;
    need(t1 <= longest && (kind === 'count' || Number(answer.n) <= longest * Number(answer.d)), () => `wrap ${String(wrap)}: a time above ${String(longest)}`);
    textIs(item, inverseText(kind, wrap, n1, t1, other));
    solutionIs(item, inverseSolution(wrap, n1, t1, other, answer, answerLineOf(answer, kind === 'time' ? row(INVERSE_UNITS, wrap) : null)));
  },
  difficulty: (p) => row(INVERSE_D, num(p, 'stage')),
  limitMs: (p) => row(INVERSE_T, num(p, 'stage')) * SECOND,
  wraps: 3,
  nouns: [COMBINE, HORSES, TRUCK],
  mustSee: {
    'stage 0: n₂ = n₁·k': (item) => item.params['stage'] === 0 && num(item.params, 'n2') > num(item.params, 'n1'),
    'stage 0: n₂ = n₁ : k': (item) => item.params['stage'] === 0 && num(item.params, 'n2') < num(item.params, 'n1'),
    'combines: «уберёт 21 такой комбайн»': (item) => item.params['wrap'] === 0 && item.params['n2'] === 21,
    'trucks: «привезёт 21 такой самосвал»': (item) => item.params['wrap'] === 2 && item.params['n2'] === 21,
    'a harvest of 30 days': (item) => item.params['wrap'] === 0 && item.params['kind'] === 'time' && answerOf(item).n === BigInt(HARVEST_DAYS) && answerOf(item).d === 1n,
    'one combine: «понадобился бы 21 день»': (item) => item.params['wrap'] === 0 && endsInOne(num(item.params, 'n1') * num(item.params, 't1')),
    'stage 2: an answer x,5': (item) => item.params['kind'] === 'time' && item.params['stage'] === 2,
    'stage 2: the count for 1,5 days': (item) => item.params['t2'] === 1.5,
    'stage 2: the count for 2,5 days': (item) => item.params['t2'] === 2.5,
    'stage 0: n₂ = 48': (item) => item.params['stage'] === 0 && item.params['n2'] === 48,
    'stage 0: W = 288': (item) => item.params['stage'] === 0 && num(item.params, 'n1') * num(item.params, 't1') === 288,
    'trucks: «привозит 21 одинаковый самосвал»': (item) => item.params['wrap'] === 2 && item.params['n1'] === 21,
    'combines: «нужен 21 комбайн»': (item) => item.params['wrap'] === 0 && item.params['n1'] === 21,
    'sand for 48 hours': (item) => item.params['wrap'] === 2 && item.params['kind'] === 'time' && answerOf(item).n === 48n && answerOf(item).d === 1n,
    ...Object.fromEntries(HALF_WORKS.map((w) => [`stage 2, x,5: W = ${String(w)}`, (item: TaskItem) => item.params['kind'] === 'time' && item.params['stage'] === 2 && num(item.params, 'n1') * num(item.params, 't1') === w])),
    ...Object.fromEntries([16, 24, 32, 40, 48].map((c) => [`stage 2: a count of ${String(c)}`, (item: TaskItem) => item.params['kind'] === 'count' && answerOf(item).n === BigInt(c)])),
    ...Object.fromEntries(WORKS.map((w) => [`stage 1: W = ${String(w)}`, (item: TaskItem) => item.params['stage'] === 1 && num(item.params, 'n1') * num(item.params, 't1') === w])),
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_rate

const RATE_D = [1100, 1180, 1280];
const RATE_T = [45, 50, 60];
const F_STAGE0 = ['1/2', '0,5'];
const F_STAGE1 = ['1/4', '1/5', '3/4', '0,2', '0,25', '1,5', '2,5'];

const DETAIL: Noun = { one: 'деталь', few: 'детали', many: 'деталей' };
const BAG: Noun = { one: 'пакет', few: 'пакета', many: 'пакетов' };
/** After «печатает» (the accusative): «21 страницу», «3 страницы», «5 страниц». */
const PAGE: Noun = { one: 'страницу', few: 'страницы', many: 'страниц' };

/** A wording of p_rate: what is counted, the future and the present verb, the device, the amount as said. */
interface RateWording {
  things: string;
  will: string;
  device: string;
  does: string;
  amount: (a: number) => string;
  unit: string | null;
  /** The unit of time at stages 0–1; stage 2 asks in hours about a rate per minute (§2.9, «или часы и минуты»). */
  time: Noun;
  /** L-R43: the rate of stages 0–1 that fits the device, inside the table's 20…600. */
  rate: readonly [number, number];
}

const RATE_WORDINGS: readonly RateWording[] = [
  { things: 'деталей', will: 'сделает', device: 'станок', does: 'делает', amount: (a) => said(a, DETAIL), unit: null, time: HOUR, rate: [20, 600] },
  { things: 'литров', will: 'перекачает', device: 'насос', does: 'перекачивает', amount: (a) => `${ru(a)} л`, unit: 'л', time: MINUTE, rate: [20, 600] },
  { things: 'пакетов', will: 'наполнит', device: 'фасовочный автомат', does: 'наполняет', amount: (a) => said(a, BAG), unit: null, time: HOUR, rate: [100, 600] },
  { things: 'страниц', will: 'напечатает', device: 'принтер', does: 'печатает', amount: (a) => said(a, PAGE), unit: null, time: MINUTE, rate: [20, 60] },
];

/** «За 1 час», «За 1 минуту». */
const ONE_OF = new Map<Noun, string>([
  [HOUR, 'час'],
  [MINUTE, 'минуту'],
]);

/** The value of f as printed: «1/4» or «0,25». */
function fValue(text: string): Frac {
  const [n, d] = text.split('/');
  return d === undefined ? fDec(text) : frac(Number(n), Number(d));
}

/** r = a : f of a task. */
const rateOf = (item: TaskItem): number => whole(fDiv(frac(num(item.params, 'a')), fDec(num(item.params, 'f'))));

const P_RATE: PatternChecks = {
  stages: RATE_D.map((target, stage) => ({ stage, target })),
  reference: {
    rate: (p) => fMul(fDiv(frac(num(p, 'a')), fDec(num(p, 'f'))), frac(num(p, 'T'))),
    convert: (p) => fMul(fMul(fDiv(frac(num(p, 'a')), fDec(num(p, 'f'))), frac(60)), frac(num(p, 'T'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap, a, f, fText, t] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap'), num(p, 'a'), num(p, 'f'), str(p, 'fText'), num(p, 'T')];
    const wording = row(RATE_WORDINGS, wrap);
    const fv = fValue(fText);
    need(isDeepStrictEqual(fv, fDec(f)), () => `f ${String(f)} is printed «${fText}»`);
    need((stage === 0 ? F_STAGE0 : F_STAGE1).includes(fText), () => `stage ${String(stage)}: f «${fText}» is not of the table`);
    need(kind === (stage === 2 ? 'convert' : 'rate'), () => `kind ${kind} at stage ${String(stage)}`);
    const r = fDiv(frac(a), fv);
    need(Number.isInteger(a) && a >= 1 && isInt(r), () => `a = ${String(a)}, r = a : f is not an integer`);
    const rate = whole(r);
    if (stage === 2) {
      need(inRange(rate, 2, 40) && inRange(t, 2, 5), () => 'stage 2: r 2…40, T 2…5');
      // L-R48: a machine makes at most 600 an hour at stages 0–1, so at most 10 a minute here.
      need(wrap !== 0 || rate <= 10, () => `stage 2: a machine at ${String(rate)} a minute`);
    } else {
      need(inRange(rate, 20, 600) && rate % 50 !== 0 && inRange(t, 2, 12), () => 'r 20…600 and not a multiple of 50, T 2…12');
      need(inRange(rate, wording.rate[0], wording.rate[1]), () => `wrap ${String(wrap)}: r = ${String(rate)} does not fit the device`);
    }
    const answer = answerOf(item);
    need(isInt(answer), () => 'the answer is not an integer');
    answerIs(item, wording.unit);
    const big = stage === 2 ? HOUR : wording.time;
    const small = stage === 2 ? MINUTE : wording.time;
    textIs(item, `Сколько ${wording.things} ${wording.will} ${wording.device} за ${said(t, big)}, если за ${fText} ${small.few} он ${wording.does} ${wording.amount(a)}?`);
    const first = `За 1 ${String(ONE_OF.get(small))}: ${ru(a)} : ${fText} = ${ru(rate)}.`;
    const factor = stage === 2 ? 60 * t : t;
    const last = `За ${said(t, big)}: ${ru(rate)} × ${ru(factor)} = ${ruFrac(answer)}.`;
    const lines = stage === 2 ? [first, `${said(t, big)} — это ${said(60 * t, small)}.`, last] : [first, last];
    solutionIs(item, [...lines, answerLineOf(answer, wording.unit)]);
  },
  difficulty: (p) => row(RATE_D, num(p, 'stage')),
  limitMs: (p) => row(RATE_T, num(p, 'stage')) * SECOND,
  // Four wordings, none with a distance (§2.9).
  wraps: 4,
  nouns: [DETAIL, BAG, PAGE],
  mustSee: {
    ...Object.fromEntries([...F_STAGE0, ...F_STAGE1].map((f) => [`f «${f}»`, (item: TaskItem) => item.params['fText'] === f])),
    'stage 2: the pump, in hours': (item) => item.params['stage'] === 2 && item.params['wrap'] === 1,
    'stage 2: an answer of five digits («12 000»)': (item) => item.params['stage'] === 2 && answerOf(item).n >= 10_000n,
    'a = 1: «1 деталь»': (item) => item.params['a'] === 1,
    'T = 12': (item) => item.params['T'] === 12,
    'r = 598, the largest the table allows (600 is a multiple of 50)': (item) => rateOf(item) === 598,
    'stage 2: a machine at 10 parts a minute': (item) => item.params['stage'] === 2 && item.params['wrap'] === 0 && rateOf(item) === 10,
    'a printer at 60 pages a minute': (item) => item.params['wrap'] === 3 && item.params['stage'] !== 2 && fDiv(frac(num(item.params, 'a')), fDec(num(item.params, 'f'))).n === 60n,
    'a packing machine at 100…104 bags an hour': (item) => item.params['wrap'] === 2 && item.params['stage'] !== 2 && fDiv(frac(num(item.params, 'a')), fDec(num(item.params, 'f'))).n <= 104n,
  },
};

// ---------------------------------------------------------------------------------------------------------------

describePattern('p_direct', P_DIRECT);
describePattern('p_inverse', P_INVERSE);
describePattern('p_rate', P_RATE);

describe('the definitions (§2.9, §2.13)', () => {
  it('carry the names, ranges and lesson of the spec', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax, d.source]);
    expect(names).toEqual([
      ['p_direct', 'percent', 'пропорция', 'на пропорцию', 'Сначала найди, сколько приходится на одну единицу.', 'proportion', 1000, 1250, 'generator'],
      ['p_inverse', 'percent', 'обратная пропорция', 'на обратную пропорцию', 'Чем больше работников, тем меньше времени: сначала найди всю работу для одного.', 'proportion', 1200, 1350, 'generator'],
      ['p_rate', 'percent', 'производительность', 'на производительность', 'Сначала найди, сколько получается за одну целую единицу времени.', 'proportion', 1100, 1280, 'generator'],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: one task per stage and per wording, every shown string verbatim.

/** A no-break space shown as «⍽», so that the expected strings say where it stands. */
const visible = (s: string): string => s.replaceAll(NBSP, '⍽');

interface Pinned {
  stage: number;
  kind: string;
  wrap: number;
  d: number;
  seconds: number;
  text: string;
  answer: string;
  solution: readonly string[];
}

function pinned(id: TaskPatternId, seed: number, target: number): Pinned {
  const t = generateTask(id, seed, target);
  if (t.prompt.kind !== 'text') throw new Error('not a text prompt');
  return {
    stage: num(t.params, 'stage'),
    kind: str(t.params, 'kind'),
    wrap: num(t.params, 'wrap'),
    d: t.difficulty,
    seconds: t.baseLimitMs / SECOND,
    text: t.prompt.text,
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (id: TaskPatternId, seed: number, target: number, p: Pinned): Pin => [id, seed, target, p];

/** One task per stage, kind and wording; then the agreement cases: «21 такую тетрадь», «уберёт 21 такой комбайн» … */
const PINS: readonly Pin[] = [
  // p_direct:0:unit:1
  pin('p_direct', 1, 1000, { stage: 0, kind: 'unit', wrap: 1, d: 1000, seconds: 40, text: 'На 2 клумбы уходит 36 л воды. Сколько литров уйдёт на 8 клумб?', answer: '144⍽л', solution: ['На 1 клумбу приходится 36 : 2 = 18.', 'На 8 клумб — 18 × 8 = 144.', 'Ответ: 144⍽л.'] }),
  // p_direct:0:unit:2
  pin('p_direct', 2, 1000, { stage: 0, kind: 'unit', wrap: 2, d: 1000, seconds: 40, text: 'Из 5 кг муки выходит 75 булок. Сколько булок выйдет из 25 кг?', answer: '375', solution: ['На 1 кг приходится 75 : 5 = 15.', 'На 25 кг — 15 × 25 = 375.', 'Ответ: 375.'] }),
  // p_direct:0:unit:0
  pin('p_direct', 5, 1000, { stage: 0, kind: 'unit', wrap: 0, d: 1000, seconds: 40, text: 'За 9 тетрадей заплатили 414 руб. Сколько нужно заплатить за 36 таких тетрадей?', answer: '1656⍽руб.', solution: ['На 1 тетрадь приходится 414 : 9 = 46.', 'На 36 тетрадей — 46 × 36 = 1656.', 'Ответ: 1656⍽руб.'] }),
  // p_direct:0:unit:2 — bun21
  pin('p_direct', 7, 1000, { stage: 0, kind: 'unit', wrap: 2, d: 1000, seconds: 40, text: 'Из 3 кг муки выходит 51 булка. Сколько булок выйдет из 9 кг?', answer: '153', solution: ['На 1 кг приходится 51 : 3 = 17.', 'На 9 кг — 17 × 9 = 153.', 'Ответ: 153.'] }),
  // p_direct:0:unit:0 — note2
  pin('p_direct', 27, 1000, { stage: 0, kind: 'unit', wrap: 0, d: 1000, seconds: 40, text: 'За 2 тетради заплатили 64 руб. Сколько нужно заплатить за 4 такие тетради?', answer: '128⍽руб.', solution: ['На 1 тетрадь приходится 64 : 2 = 32.', 'На 4 тетради — 32 × 4 = 128.', 'Ответ: 128⍽руб.'] }),
  // p_direct:0:unit:1 — bed21
  pin('p_direct', 104, 1000, { stage: 0, kind: 'unit', wrap: 1, d: 1000, seconds: 40, text: 'На 7 клумб уходит 91 л воды. Сколько литров уйдёт на 21 клумбу?', answer: '273⍽л', solution: ['На 1 клумбу приходится 91 : 7 = 13.', 'На 21 клумбу — 13 × 21 = 273.', 'Ответ: 273⍽л.'] }),
  // p_direct:0:unit:0 — note21
  pin('p_direct', 270, 1000, { stage: 0, kind: 'unit', wrap: 0, d: 1000, seconds: 40, text: 'За 7 тетрадей заплатили 378 руб. Сколько нужно заплатить за 21 такую тетрадь?', answer: '1134⍽руб.', solution: ['На 1 тетрадь приходится 378 : 7 = 54.', 'На 21 тетрадь — 54 × 21 = 1134.', 'Ответ: 1134⍽руб.'] }),
  // p_direct:1:unit:1
  pin('p_direct', 1, 1080, { stage: 1, kind: 'unit', wrap: 1, d: 1080, seconds: 45, text: 'На 2 клумбы уходит 84 л воды. Сколько литров уйдёт на 9 клумб?', answer: '378⍽л', solution: ['На 1 клумбу приходится 84 : 2 = 42.', 'На 9 клумб — 42 × 9 = 378.', 'Ответ: 378⍽л.'] }),
  // p_direct:1:unit:2
  pin('p_direct', 2, 1080, { stage: 1, kind: 'unit', wrap: 2, d: 1080, seconds: 45, text: 'Из 5 кг муки выходит 130 булок. Сколько булок выйдет из 11 кг?', answer: '286', solution: ['На 1 кг приходится 130 : 5 = 26.', 'На 11 кг — 26 × 11 = 286.', 'Ответ: 286.'] }),
  // p_direct:1:unit:0
  pin('p_direct', 5, 1080, { stage: 1, kind: 'unit', wrap: 0, d: 1080, seconds: 45, text: 'За 9 тетрадей заплатили 414 руб. Сколько нужно заплатить за 22 такие тетради?', answer: '1012⍽руб.', solution: ['На 1 тетрадь приходится 414 : 9 = 46.', 'На 22 тетради — 46 × 22 = 1012.', 'Ответ: 1012⍽руб.'] }),
  // p_direct:2:unit:3
  pin('p_direct', 1, 1180, { stage: 2, kind: 'unit', wrap: 3, d: 1180, seconds: 60, text: 'За 0,5 кг картошки заплатили 14 руб. Сколько нужно заплатить за 2 кг?', answer: '56⍽руб.', solution: ['На 1 кг приходится 14 : 0,5 = 28.', 'На 2 кг — 28 × 2 = 56.', 'Ответ: 56⍽руб.'] }),
  // p_direct:2:unit:4
  pin('p_direct', 2, 1180, { stage: 2, kind: 'unit', wrap: 4, d: 1180, seconds: 60, text: 'При засолке на 1,25 кг огурцов кладут 35 г соли. Сколько граммов соли нужно на 3 кг огурцов?', answer: '84⍽г', solution: ['На 1 кг приходится 35 : 1,25 = 28.', 'На 3 кг — 28 × 3 = 84.', 'Ответ: 84⍽г.'] }),
  // p_direct:2:unit:2
  pin('p_direct', 5, 1180, { stage: 2, kind: 'unit', wrap: 2, d: 1180, seconds: 60, text: 'Из 4,5 кг муки выходит 108 булок. Сколько булок выйдет из 8 кг?', answer: '192', solution: ['На 1 кг приходится 108 : 4,5 = 24.', 'На 8 кг — 24 × 8 = 192.', 'Ответ: 192.'] }),
  // p_direct:3:scale:0 — k43
  pin('p_direct', 1, 1250, { stage: 3, kind: 'scale', wrap: 0, d: 1250, seconds: 60, text: 'Фотографию шириной 18 см увеличили так, что ширина стала 24 см. Какой стала её высота, если была 27 см?', answer: '36⍽см', solution: ['Все размеры изменились в 24 : 18 = 1 1/3 раза.', '27 × 1 1/3 = 36.', 'Ответ: 36⍽см.'] }),
  // p_direct:3:scale:1
  pin('p_direct', 2, 1250, { stage: 3, kind: 'scale', wrap: 1, d: 1250, seconds: 60, text: 'На плане дорожка длиной 16 м изображена отрезком 24 см. Какой длины на этом плане отрезок для забора длиной 34 м?', answer: '51⍽см', solution: ['На 1 м приходится 24 : 16 = 1,5 см.', '34 × 1,5 = 51.', 'Ответ: 51⍽см.'] }),
  // p_direct:3:scale:2
  pin('p_direct', 4, 1250, { stage: 3, kind: 'scale', wrap: 2, d: 1250, seconds: 60, text: 'Чертёж увеличили на копировальном аппарате: линия длиной 24 см стала 32 см. Какой стала линия, которая была длиной 6 см?', answer: '8⍽см', solution: ['Все размеры изменились в 32 : 24 = 1 1/3 раза.', '6 × 1 1/3 = 8.', 'Ответ: 8⍽см.'] }),
  // p_inverse:0:time:1
  pin('p_inverse', 1, 1200, { stage: 0, kind: 'time', wrap: 1, d: 1200, seconds: 50, text: 'Запаса корма хватает 2 лошадям на 8 дней. На сколько дней его хватит 8 лошадям?', answer: '2⍽дн.', solution: ['Одной лошади корма хватило бы на 2 × 8 = 16 дней.', '16 : 8 = 2.', 'Ответ: 2⍽дн.'] }),
  // p_inverse:0:time:0
  pin('p_inverse', 2, 1200, { stage: 0, kind: 'time', wrap: 0, d: 1200, seconds: 50, text: 'Чтобы убрать урожай за 3 дня, нужно 10 комбайнов. За сколько дней его уберут 5 таких комбайнов?', answer: '6⍽дн.', solution: ['Одному комбайну понадобилось бы 10 × 3 = 30 дней.', '30 : 5 = 6.', 'Ответ: 6⍽дн.'] }),
  // p_inverse:0:time:2
  pin('p_inverse', 5, 1200, { stage: 0, kind: 'time', wrap: 2, d: 1200, seconds: 50, text: 'Весь песок для стройки привозят 12 одинаковых самосвалов за 5 часов. За сколько часов его привезут 3 таких самосвала?', answer: '20⍽ч', solution: ['Одному самосвалу понадобилось бы 12 × 5 = 60 часов.', '60 : 3 = 20.', 'Ответ: 20⍽ч.'] }),
  // p_inverse:0:time:2 — truck21
  pin('p_inverse', 151, 1200, { stage: 0, kind: 'time', wrap: 2, d: 1200, seconds: 50, text: 'Весь песок для стройки привозят 7 одинаковых самосвалов за 9 часов. За сколько часов его привезёт 21 такой самосвал?', answer: '3⍽ч', solution: ['Одному самосвалу понадобилось бы 7 × 9 = 63 часа.', '63 : 21 = 3.', 'Ответ: 3⍽ч.'] }),
  // p_inverse:0:time:0 — w21
  pin('p_inverse', 193, 1200, { stage: 0, kind: 'time', wrap: 0, d: 1200, seconds: 50, text: 'Чтобы убрать урожай за 9 дней, нужно 9 комбайнов. За сколько дней его уберут 3 таких комбайна?', answer: '27⍽дн.', solution: ['Одному комбайну понадобился бы 9 × 9 = 81 день.', '81 : 3 = 27.', 'Ответ: 27⍽дн.'] }),
  // p_inverse:0:time:0 — comb21
  pin('p_inverse', 194, 1200, { stage: 0, kind: 'time', wrap: 0, d: 1200, seconds: 50, text: 'Чтобы убрать урожай за 24 дня, нужно 7 комбайнов. За сколько дней его уберёт 21 такой комбайн?', answer: '8⍽дн.', solution: ['Одному комбайну понадобилось бы 7 × 24 = 168 дней.', '168 : 21 = 8.', 'Ответ: 8⍽дн.'] }),
  // p_inverse:0:time:2 — w21truck
  pin('p_inverse', 308, 1200, { stage: 0, kind: 'time', wrap: 2, d: 1200, seconds: 50, text: 'Весь песок для стройки привозят 7 одинаковых самосвалов за 3 часа. За сколько часов его привезёт 21 такой самосвал?', answer: '1⍽ч', solution: ['Одному самосвалу понадобился бы 7 × 3 = 21 час.', '21 : 21 = 1.', 'Ответ: 1⍽ч.'] }),
  // p_inverse:1:time:1
  pin('p_inverse', 1, 1280, { stage: 1, kind: 'time', wrap: 1, d: 1280, seconds: 60, text: 'Запаса корма хватает 3 лошадям на 8 дней. На сколько дней его хватит 8 лошадям?', answer: '3⍽дн.', solution: ['Одной лошади корма хватило бы на 3 × 8 = 24 дня.', '24 : 8 = 3.', 'Ответ: 3⍽дн.'] }),
  // p_inverse:1:time:2
  pin('p_inverse', 2, 1280, { stage: 1, kind: 'time', wrap: 2, d: 1280, seconds: 60, text: 'Весь песок для стройки привозят 5 одинаковых самосвалов за 12 часов. За сколько часов его привезут 3 таких самосвала?', answer: '20⍽ч', solution: ['Одному самосвалу понадобилось бы 5 × 12 = 60 часов.', '60 : 3 = 20.', 'Ответ: 20⍽ч.'] }),
  // p_inverse:1:time:0
  pin('p_inverse', 5, 1280, { stage: 1, kind: 'time', wrap: 0, d: 1280, seconds: 60, text: 'Чтобы убрать урожай за 9 дней, нужно 16 комбайнов. За сколько дней его уберут 6 таких комбайнов?', answer: '24⍽дн.', solution: ['Одному комбайну понадобилось бы 16 × 9 = 144 дня.', '144 : 6 = 24.', 'Ответ: 24⍽дн.'] }),
  // p_inverse:2:time:1 — half42
  pin('p_inverse', 1, 1350, { stage: 2, kind: 'time', wrap: 1, d: 1350, seconds: 60, text: 'Запаса корма хватает 14 лошадям на 3 дня. На сколько дней его хватит 12 лошадям?', answer: '3,5⍽дн.', solution: ['Одной лошади корма хватило бы на 14 × 3 = 42 дня.', '42 : 12 = 3,5.', 'Ответ: 3,5⍽дн.'] }),
  // p_inverse:2:time:2 — truckN1_21
  pin('p_inverse', 2, 1350, { stage: 2, kind: 'time', wrap: 2, d: 1350, seconds: 60, text: 'Весь песок для стройки привозит 21 одинаковый самосвал за 2 часа. За сколько часов его привезут 4 таких самосвала?', answer: '10,5⍽ч', solution: ['Одному самосвалу понадобилось бы 21 × 2 = 42 часа.', '42 : 4 = 10,5.', 'Ответ: 10,5⍽ч.'] }),
  // p_inverse:2:count:1
  pin('p_inverse', 4, 1350, { stage: 2, kind: 'count', wrap: 1, d: 1350, seconds: 60, text: 'Запаса корма хватает 5 лошадям на 12 дней. Скольким лошадям его хватит на 2,5 дня?', answer: '24', solution: ['Одной лошади корма хватило бы на 5 × 12 = 60 дней.', '60 : 2,5 = 24.', 'Ответ: 24.'] }),
  // p_inverse:2:count:0 — count48
  pin('p_inverse', 5, 1350, { stage: 2, kind: 'count', wrap: 0, d: 1350, seconds: 60, text: 'Чтобы убрать урожай за 6 дней, нужно 20 комбайнов. Сколько таких комбайнов нужно, чтобы убрать его за 2,5 дня?', answer: '48', solution: ['Одному комбайну понадобилось бы 20 × 6 = 120 дней.', '120 : 2,5 = 48.', 'Ответ: 48.'] }),
  // p_inverse:2:time:0
  pin('p_inverse', 6, 1350, { stage: 2, kind: 'time', wrap: 0, d: 1350, seconds: 60, text: 'Чтобы убрать урожай за 6 дней, нужно 5 комбайнов. За сколько дней его уберут 12 таких комбайнов?', answer: '2,5⍽дн.', solution: ['Одному комбайну понадобилось бы 5 × 6 = 30 дней.', '30 : 12 = 2,5.', 'Ответ: 2,5⍽дн.'] }),
  // p_inverse:2:time:0 — «нужен 21 комбайн» (W = 42)
  pin('p_inverse', 271, 1350, { stage: 2, kind: 'time', wrap: 0, d: 1350, seconds: 60, text: 'Чтобы убрать урожай за 2 дня, нужен 21 комбайн. За сколько дней его уберут 12 таких комбайнов?', answer: '3,5⍽дн.', solution: ['Одному комбайну понадобилось бы 21 × 2 = 42 дня.', '42 : 12 = 3,5.', 'Ответ: 3,5⍽дн.'] }),
  // p_inverse:2:time:0 — half225
  pin('p_inverse', 14, 1350, { stage: 2, kind: 'time', wrap: 0, d: 1350, seconds: 60, text: 'Чтобы убрать урожай за 5 дней, нужно 18 комбайнов. За сколько дней его уберут 4 таких комбайна?', answer: '22,5⍽дн.', solution: ['Одному комбайну понадобилось бы 18 × 5 = 90 дней.', '90 : 4 = 22,5.', 'Ответ: 22,5⍽дн.'] }),
  // p_inverse:2:count:0 — count15, count32
  pin('p_inverse', 18, 1350, { stage: 2, kind: 'count', wrap: 0, d: 1350, seconds: 60, text: 'Чтобы убрать урожай за 2 дня, нужно 24 комбайна. Сколько таких комбайнов нужно, чтобы убрать его за 1,5 дня?', answer: '32', solution: ['Одному комбайну понадобилось бы 24 × 2 = 48 дней.', '48 : 1,5 = 32.', 'Ответ: 32.'] }),
  // p_inverse:2:count:2
  pin('p_inverse', 21, 1350, { stage: 2, kind: 'count', wrap: 2, d: 1350, seconds: 60, text: 'Весь песок для стройки привозят 15 одинаковых самосвалов за 4 часа. Сколько таких самосвалов нужно, чтобы привезти его за 2,5 часа?', answer: '24', solution: ['Одному самосвалу понадобилось бы 15 × 4 = 60 часов.', '60 : 2,5 = 24.', 'Ответ: 24.'] }),
  // p_inverse:2:count:0 — count40
  pin('p_inverse', 38, 1350, { stage: 2, kind: 'count', wrap: 0, d: 1350, seconds: 60, text: 'Чтобы убрать урожай за 10 дней, нужно 6 комбайнов. Сколько таких комбайнов нужно, чтобы убрать его за 1,5 дня?', answer: '40', solution: ['Одному комбайну понадобилось бы 6 × 10 = 60 дней.', '60 : 1,5 = 40.', 'Ответ: 40.'] }),
  // p_rate:0:rate:1
  pin('p_rate', 1, 1100, { stage: 0, kind: 'rate', wrap: 1, d: 1100, seconds: 45, text: 'Сколько литров перекачает насос за 9 минут, если за 1/2 минуты он перекачивает 86 л?', answer: '1548⍽л', solution: ['За 1 минуту: 86 : 1/2 = 172.', 'За 9 минут: 172 × 9 = 1548.', 'Ответ: 1548⍽л.'] }),
  // p_rate:0:rate:3
  pin('p_rate', 2, 1100, { stage: 0, kind: 'rate', wrap: 3, d: 1100, seconds: 45, text: 'Сколько страниц напечатает принтер за 10 минут, если за 1/2 минуты он печатает 17 страниц?', answer: '340', solution: ['За 1 минуту: 17 : 1/2 = 34.', 'За 10 минут: 34 × 10 = 340.', 'Ответ: 340.'] }),
  // p_rate:0:rate:0
  pin('p_rate', 3, 1100, { stage: 0, kind: 'rate', wrap: 0, d: 1100, seconds: 45, text: 'Сколько деталей сделает станок за 4 часа, если за 1/2 часа он делает 216 деталей?', answer: '1728', solution: ['За 1 час: 216 : 1/2 = 432.', 'За 4 часа: 432 × 4 = 1728.', 'Ответ: 1728.'] }),
  // p_rate:0:rate:2
  pin('p_rate', 6, 1100, { stage: 0, kind: 'rate', wrap: 2, d: 1100, seconds: 45, text: 'Сколько пакетов наполнит фасовочный автомат за 8 часов, если за 1/2 часа он наполняет 137 пакетов?', answer: '2192', solution: ['За 1 час: 137 : 1/2 = 274.', 'За 8 часов: 274 × 8 = 2192.', 'Ответ: 2192.'] }),
  // p_rate:0:rate:3 — a21page
  pin('p_rate', 41, 1100, { stage: 0, kind: 'rate', wrap: 3, d: 1100, seconds: 45, text: 'Сколько страниц напечатает принтер за 5 минут, если за 0,5 минуты он печатает 21 страницу?', answer: '210', solution: ['За 1 минуту: 21 : 0,5 = 42.', 'За 5 минут: 42 × 5 = 210.', 'Ответ: 210.'] }),
  // p_rate:1:rate:1
  pin('p_rate', 1, 1180, { stage: 1, kind: 'rate', wrap: 1, d: 1180, seconds: 50, text: 'Сколько литров перекачает насос за 9 минут, если за 1/4 минуты он перекачивает 43 л?', answer: '1548⍽л', solution: ['За 1 минуту: 43 : 1/4 = 172.', 'За 9 минут: 172 × 9 = 1548.', 'Ответ: 1548⍽л.'] }),
  // p_rate:1:rate:3
  pin('p_rate', 2, 1180, { stage: 1, kind: 'rate', wrap: 3, d: 1180, seconds: 50, text: 'Сколько страниц напечатает принтер за 10 минут, если за 0,25 минуты он печатает 11 страниц?', answer: '440', solution: ['За 1 минуту: 11 : 0,25 = 44.', 'За 10 минут: 44 × 10 = 440.', 'Ответ: 440.'] }),
  // p_rate:1:rate:0
  pin('p_rate', 3, 1180, { stage: 1, kind: 'rate', wrap: 0, d: 1180, seconds: 50, text: 'Сколько деталей сделает станок за 4 часа, если за 3/4 часа он делает 324 детали?', answer: '1728', solution: ['За 1 час: 324 : 3/4 = 432.', 'За 4 часа: 432 × 4 = 1728.', 'Ответ: 1728.'] }),
  // p_rate:1:rate:2
  pin('p_rate', 7, 1180, { stage: 1, kind: 'rate', wrap: 2, d: 1180, seconds: 50, text: 'Сколько пакетов наполнит фасовочный автомат за 7 часов, если за 1/4 часа он наполняет 77 пакетов?', answer: '2156', solution: ['За 1 час: 77 : 1/4 = 308.', 'За 7 часов: 308 × 7 = 2156.', 'Ответ: 2156.'] }),
  // p_rate:2:convert:1
  pin('p_rate', 1, 1280, { stage: 2, kind: 'convert', wrap: 1, d: 1280, seconds: 60, text: 'Сколько литров перекачает насос за 4 часа, если за 1/4 минуты он перекачивает 3 л?', answer: '2880⍽л', solution: ['За 1 минуту: 3 : 1/4 = 12.', '4 часа — это 240 минут.', 'За 4 часа: 12 × 240 = 2880.', 'Ответ: 2880⍽л.'] }),
  // p_rate:2:convert:2
  pin('p_rate', 2, 1280, { stage: 2, kind: 'convert', wrap: 2, d: 1280, seconds: 60, text: 'Сколько пакетов наполнит фасовочный автомат за 4 часа, если за 0,2 минуты он наполняет 4 пакета?', answer: '4800', solution: ['За 1 минуту: 4 : 0,2 = 20.', '4 часа — это 240 минут.', 'За 4 часа: 20 × 240 = 4800.', 'Ответ: 4800.'] }),
  // p_rate:2:convert:0
  pin('p_rate', 3, 1280, { stage: 2, kind: 'convert', wrap: 0, d: 1280, seconds: 60, text: 'Сколько деталей сделает станок за 3 часа, если за 3/4 минуты он делает 6 деталей?', answer: '1440', solution: ['За 1 минуту: 6 : 3/4 = 8.', '3 часа — это 180 минут.', 'За 3 часа: 8 × 180 = 1440.', 'Ответ: 1440.'] }),
  // p_rate:2:convert:3
  pin('p_rate', 7, 1280, { stage: 2, kind: 'convert', wrap: 3, d: 1280, seconds: 60, text: 'Сколько страниц напечатает принтер за 2 часа, если за 3/4 минуты он печатает 21 страницу?', answer: '3360', solution: ['За 1 минуту: 21 : 3/4 = 28.', '2 часа — это 120 минут.', 'За 2 часа: 28 × 120 = 3360.', 'Ответ: 3360.'] }),
  // p_rate:2:convert:1 — big
  pin('p_rate', 18, 1280, { stage: 2, kind: 'convert', wrap: 1, d: 1280, seconds: 60, text: 'Сколько литров перекачает насос за 5 часов, если за 3/4 минуты он перекачивает 27 л?', answer: '10⍽800⍽л', solution: ['За 1 минуту: 27 : 3/4 = 36.', '5 часов — это 300 минут.', 'За 5 часов: 36 × 300 = 10⍽800.', 'Ответ: 10⍽800⍽л.'] }),
  // p_rate:2:convert:0 — a1
  pin('p_rate', 28, 1280, { stage: 2, kind: 'convert', wrap: 0, d: 1280, seconds: 60, text: 'Сколько деталей сделает станок за 4 часа, если за 1/4 минуты он делает 1 деталь?', answer: '960', solution: ['За 1 минуту: 1 : 1/4 = 4.', '4 часа — это 240 минут.', 'За 4 часа: 4 × 240 = 960.', 'Ответ: 960.'] }),
];

describe('pinned examples: the text, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every stage and every wording of every pattern', () => {
    const keys = (id: string, stages: readonly number[], kind: string, wraps: readonly number[]): string[] =>
      stages.flatMap((s) => wraps.map((w) => `${id}:${String(s)}:${kind}:${String(w)}`));
    const want = [
      ...keys('p_direct', [0, 1], 'unit', [0, 1, 2]),
      ...keys('p_direct', [2], 'unit', [2, 3, 4]),
      ...keys('p_direct', [3], 'scale', [0, 1, 2]),
      ...keys('p_inverse', [0, 1, 2], 'time', [0, 1, 2]),
      ...keys('p_inverse', [2], 'count', [0, 1, 2]),
      ...keys('p_rate', [0, 1], 'rate', [0, 1, 2, 3]),
      ...keys('p_rate', [2], 'convert', [0, 1, 2, 3]),
    ];
    const got = PINS.map(([id, , , p]) => `${id}:${String(p.stage)}:${p.kind}:${String(p.wrap)}`);
    expect([...new Set(got)].sort()).toEqual([...new Set(want)].sort());
  });
});
