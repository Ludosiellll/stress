/**
 * «Проценты и дроби», the price kinds (spec §2.9): p_discount, p_reverse, p_twice and p_rest on the generator test kit
 * (G1–G10). The references, conditions, D and times are written anew from the spec's tables; the conditions also
 * rebuild every wording and every solution line from params with their own arithmetic, so a wrong pronoun, a missing
 * word or a step out of order fails. Then a pinned example per stage and branch, and what the samples do not show by
 * themselves (every good, pair and fraction comes up; the halves of the drawn variants).
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fDec, fDiv, fEq, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import type { Noun } from '../tasks/words';
import { DEFS } from './price';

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

const MINUS = '−';
const SECOND = 1000;
const ONE = frac(1);
const HUNDRED = frac(100);

const inRange = (x: number, lo: number, hi: number): boolean => Number.isInteger(x) && x >= lo && x <= hi;

/** The stage's D or time from the table; a stage the table has not is an error. */
function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

/** A shown percent read exactly: «25», «12,5», «33 1/3». */
function percentOf(shown: string): Frac {
  const mixed = /^(\d+) (\d+)\/(\d+)$/.exec(shown);
  return mixed === null ? fDec(shown) : fAdd(frac(Number(mixed[1])), frac(Number(mixed[2]), Number(mixed[3])));
}

/** A share as a fraction of a whole: p % → p / 100. */
const shareOf = (shown: string): Frac => fDiv(percentOf(shown), HUNDRED);

/** A number in Russian notation, written here apart from fmt: NBSP groups from 10 000, a decimal comma, «33 1/3». */
function ru(f: Frac): string {
  const whole = f.n / f.d;
  const rest = f.n % f.d;
  const digits = whole.toString();
  const grouped = digits.length >= 5 ? digits.replace(/\B(?=(\d{3})+$)/g, NBSP) : digits;
  if (rest === 0n) return grouped;
  for (let k = 1; k <= 6; k++) {
    const scaled = rest * 10n ** BigInt(k);
    if (scaled % f.d === 0n) return `${grouped},${(scaled / f.d).toString().padStart(k, '0')}`;
  }
  return `${whole === 0n ? '' : `${grouped} `}${rest.toString()}/${f.d.toString()}`;
}

/** A common fraction «7/8», whatever its decimal. */
const fr = (f: Frac): string => `${f.n.toString()}/${f.d.toString()}`;

/** The value of the answer. */
function answerOf(item: TaskItem): Frac {
  need(item.answer.kind === 'number', () => 'not a number answer');
  return frac(item.answer.value.n, item.answer.value.d);
}

/** The default row of §2.4.3 with the unit next to the field: «руб.» for a price, «%» for a number of percents. */
function unitIs(item: TaskItem, unit: string): void {
  const a = item.answer;
  need(a.kind === 'number' && a.unitLabel === unit && a.places === null && !a.reduced, () => `not a number answer in «${unit}»`);
  need(a.forms.join() === 'integer,decimal,fraction,mixed', () => `forms ${a.forms.join(', ')}`);
}

/** The words of a text prompt (Р20: no monospace lines here). */
function textOf(item: TaskItem): string {
  const { prompt } = item;
  need(prompt.kind === 'text' && prompt.lines.length === 0, () => 'not a text prompt without lines');
  return prompt.text;
}

function textIs(item: TaskItem, want: string): void {
  const got = textOf(item);
  need(got === want, () => `the text «${got}», not «${want}»`);
}

/** The solution lines before the answer line, verbatim (the kit checks the answer line itself). */
function stepsAre(item: TaskItem, want: readonly string[]): void {
  const got = item.solution.slice(0, -1);
  need(got.length === want.length && got.every((line, i) => line === want[i]), () => `the solution «${got.join(' / ')}», not «${want.join(' / ')}»`);
}

// ---------------------------------------------------------------------------------------------------------------
// p_discount — «Цена {товара} — {X} руб. Сколько {он｜она} будет стоить после {скидки｜наценки} {p} %?»

type Gender = 'm' | 'f' | 'n';

/**
 * The goods (spec §2.9 and L-R44: cheap things for the home, at least five, each with the prices it is believable at),
 * with their genitive, gender and band in руб., written anew here.
 */
const GOODS: Readonly<Record<string, { gen: string; gender: Gender; band: readonly [number, number] }>> = {
  кружка: { gen: 'кружки', gender: 'f', band: [80, 800] },
  полотенце: { gen: 'полотенца', gender: 'n', band: [80, 1500] },
  фонарик: { gen: 'фонарика', gender: 'm', band: [80, 1500] },
  лампа: { gen: 'лампы', gender: 'f', band: [300, 4000] },
  зеркало: { gen: 'зеркала', gender: 'n', band: [300, 5000] },
  сковорода: { gen: 'сковороды', gender: 'f', band: [400, 4000] },
  чайник: { gen: 'чайника', gender: 'm', band: [600, 5000] },
  утюг: { gen: 'утюга', gender: 'm', band: [800, 5000] },
  одеяло: { gen: 'одеяла', gender: 'n', band: [800, 5000] },
  рюкзак: { gen: 'рюкзака', gender: 'm', band: [800, 5000] },
  куртка: { gen: 'куртки', gender: 'f', band: [2000, 5000] },
};
const HE: Readonly<Record<Gender, string>> = { m: 'он', f: 'она', n: 'оно' };
const HIM: Readonly<Record<Gender, string>> = { m: 'его', f: 'её', n: 'его' };
/** The past-tense ending: стоил, стоила, стоило. */
const PAST: Readonly<Record<Gender, string>> = { m: '', f: 'а', n: 'о' };

const DISCOUNT_D = [1050, 1150, 1250];
const DISCOUNT_T = [40, 45, 45];
/** The percents of each stage, with the step of the price X = step · m and the bounds of m. */
interface Variant {
  p: string;
  step: number;
  m: readonly [number, number];
}
const DISCOUNT_P: readonly (readonly Variant[])[] = [
  ['10', '20', '25', '50'].map((p) => ({ p, step: 20, m: [5, 250] as const })),
  ['5', '15', '30', '40', '75'].map((p) => ({ p, step: 20, m: [5, 250] as const })),
  [
    { p: '12,5', step: 8, m: [10, 500] },
    { p: '37,5', step: 8, m: [10, 500] },
    { p: '2,5', step: 40, m: [2, 100] },
    { p: '33 1/3', step: 3, m: [30, 600] },
    { p: '66 2/3', step: 3, m: [30, 600] },
  ],
];

function goodOf(p: Params): { nom: string; gen: string; gender: Gender; band: readonly [number, number] } {
  const nom = str(p, 'good');
  const good = Object.hasOwn(GOODS, nom) ? GOODS[nom] : undefined;
  need(good !== undefined, () => `«${nom}» is not one of the goods`);
  return { nom, ...good };
}

/** The three wordings (Р21): the spec's, a shop with its sale or its warehouse, and a price that went down or up. */
function discountText(p: Params): string {
  const { nom, gen, gender } = goodOf(p);
  const [x, pc, down] = [ru(frac(num(p, 'X'))), str(p, 'p'), str(p, 'kind') === 'discount'];
  const [he, him, past] = [HE[gender], HIM[gender], PAST[gender]];
  switch (num(p, 'wrap')) {
    case 0:
      return `Цена ${gen} — ${x} руб. Сколько ${he} будет стоить после ${down ? 'скидки' : 'наценки'} ${pc} %?`;
    case 1:
      return down
        ? `В магазине ${nom} стоит ${x} руб. На распродаже ${him} продают со скидкой ${pc} %. Сколько ${he} стоит со скидкой?`
        : `На складе ${nom} стоит ${x} руб. Магазин продаёт ${him} с наценкой ${pc} %. Сколько ${he} стоит в магазине?`;
    case 2:
      return `${nom.charAt(0).toUpperCase()}${nom.slice(1)} стоил${past} ${x} руб., а потом ${down ? 'подешевел' : 'подорожал'}${past} на ${pc} %. Сколько ${he} стоит теперь?`;
    default:
      throw new Error(`wrap ${String(num(p, 'wrap'))}`);
  }
}

/**
 * 5 % and 15 % through 10 % and its half («10 % — десятая часть: …; 5 % — половина от 10 %: …», for 15 % then «15 % от
 * {X} = …»); every other percent through its share «{p} % — это {дробь} цены: …»; then «{X} {−｜+} {d} = {ответ}.»
 */
function discountSteps(p: Params): string[] {
  const pc = str(p, 'p');
  const X = frac(num(p, 'X'));
  const share = shareOf(pc);
  const d = fMul(X, share);
  const down = str(p, 'kind') === 'discount';
  const result = `${ru(X)} ${down ? MINUS : '+'} ${ru(d)} = ${ru(down ? fSub(X, d) : fAdd(X, d))}.`;
  if (pc === '5' || pc === '15') {
    const tenth = fDiv(X, frac(10));
    const half = fDiv(tenth, frac(2));
    const through = `10 % — десятая часть: ${ru(X)} : 10 = ${ru(tenth)}; 5 % — половина от 10 %: ${ru(tenth)} : 2 = ${ru(half)}.`;
    return pc === '5' ? [through, result] : [through, `15 % от ${ru(X)} = ${ru(tenth)} + ${ru(half)} = ${ru(d)}.`, result];
  }
  const times = share.n === 1n ? '' : ` × ${share.n.toString()}`;
  return [`${pc} % — это ${fr(share)} цены: ${ru(X)} : ${share.d.toString()}${times} = ${ru(d)}.`, result];
}

const DISCOUNT: PatternChecks = {
  stages: [
    { stage: 0, target: 1050 },
    { stage: 1, target: 1150 },
    { stage: 2, target: 1250 },
  ],
  reference: {
    discount: (p) => fMul(frac(num(p, 'X')), fSub(ONE, shareOf(str(p, 'p')))),
    markup: (p) => fMul(frac(num(p, 'X')), fAdd(ONE, shareOf(str(p, 'p')))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, X, pc] = [str(p, 'kind'), num(p, 'stage'), num(p, 'X'), str(p, 'p')];
    need(kind === 'discount' || kind === 'markup', () => `kind ${kind}`);
    const variant = row(DISCOUNT_P, stage).find((v) => v.p === pc);
    need(variant !== undefined, () => `stage ${String(stage)}: p ${pc} is not in the table`);
    need(X % variant.step === 0 && inRange(X / variant.step, ...variant.m), () => `stage ${String(stage)}: X ${String(X)} is not ${String(variant.step)}·m, m in ${variant.m.join('…')}`);
    const { nom, band } = goodOf(p);
    need(band[0] <= X && X <= band[1], () => `«${nom}» for ${String(X)} руб., outside its prices ${band.join('–')}`);
    unitIs(item, 'руб.');
    need(answerOf(item).d === 1n, () => 'the price is not in whole rubles');
    textIs(item, discountText(p));
    stepsAre(item, discountSteps(p));
  },
  difficulty: (p) => row(DISCOUNT_D, num(p, 'stage')),
  limitMs: (p) => row(DISCOUNT_T, num(p, 'stage')) * SECOND,
  wraps: 3,
  mustSee: {
    'a discount of 75 %': (item) => item.params['kind'] === 'discount' && item.params['p'] === '75',
    'a markup of 75 %': (item) => item.params['kind'] === 'markup' && item.params['p'] === '75',
    'a discount of 66 2/3 %': (item) => item.params['kind'] === 'discount' && item.params['p'] === '66 2/3',
    'a markup of 2,5 %': (item) => item.params['kind'] === 'markup' && item.params['p'] === '2,5',
    'the lowest price of stages 0 and 1, 100 руб.': (item) => item.params['X'] === 100,
    'the highest price, 5000 руб.': (item) => item.params['X'] === 5000,
    'the lowest price of stage 2, 80 руб., with a cheap good': (item) => item.params['X'] === 80 && ['кружка', 'полотенце', 'фонарик'].includes(str(item.params, 'good')),
    'a discount of 5 %': (item) => item.params['kind'] === 'discount' && item.params['p'] === '5',
    'a markup of 15 %': (item) => item.params['kind'] === 'markup' && item.params['p'] === '15',
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_reverse — «После {скидки｜повышения на} {p} % товар стоит {Y} руб. Сколько он стоил до этого?»

const REVERSE_D = [1300, 1380];
const REVERSE_T = [50, 50];
const REVERSE_DOWN = ['10', '20', '25', '50', '75'];
const REVERSE_UP = ['10', '20', '25', '50', '100'];
/** Stage 1: the percent with the step of the old price X = step · m and the bounds of m. */
const REVERSE_SHARES: readonly Variant[] = [
  { p: '12,5', step: 8, m: [10, 300] },
  { p: '33 1/3', step: 3, m: [30, 600] },
];

/**
 * «После скидки {p} % осталось {100 − p} % цены.» (a rise: «… цена — это {100 + p} % прежней.»), then through a part
 * of the old price (L-R44): 10 % for p of 10, 20; 25 % for p of 25, 75; the half for p of 50; a discount of 75 % or
 * 50 % shows that part itself, a rise of 100 % halves 200 %. A fractional p through the share: «осталось 7/8 цены», «… значит 1/8 — Y : 7 =
 * …, а вся цена — … × 8 = X». Every part is whole: checked here for every task.
 */
function reverseSteps(p: Params, X: Frac): string[] {
  const pc = str(p, 'p');
  const Y = frac(num(p, 'Y'));
  const down = str(p, 'kind') === 'discount';
  const whole = down ? 'а вся цена' : 'а прежняя цена';
  if (percentOf(pc).d === 1n) {
    const left = down ? fSub(HUNDRED, percentOf(pc)) : fAdd(HUNDRED, percentOf(pc));
    const first = down ? `После скидки ${pc} % осталось ${ru(left)} % цены.` : `После повышения на ${pc} % цена — это ${ru(left)} % прежней.`;
    if (down && pc === '75') return [first, `25 % — это ${ru(Y)}, ${whole} — ${ru(Y)} × 4 = ${ru(X)}.`];
    if (down && pc === '50') return [first, `50 % — это ${ru(Y)}, ${whole} — ${ru(Y)} × 2 = ${ru(X)}.`];
    if (!down && pc === '100') return [first, `200 % — это ${ru(Y)}, ${whole} — ${ru(Y)} : 2 = ${ru(X)}.`];
    const s = pc === '50' ? 50 : pc === '25' || pc === '75' ? 25 : 10;
    const k = fDiv(left, frac(s));
    const part = fDiv(Y, k);
    need(k.d === 1n && part.d === 1n, () => `${pc} %: the part ${ru(part)} or the count ${ru(k)} is not whole`);
    return [first, `${ru(left)} % — это ${ru(Y)}, значит ${String(s)} % — ${ru(Y)} : ${ru(k)} = ${ru(part)}, ${whole} — ${ru(part)} × ${String(100 / s)} = ${ru(X)}.`];
  }
  const part = down ? fSub(ONE, shareOf(pc)) : fAdd(ONE, shareOf(pc));
  const one = fDiv(Y, frac(part.n));
  need(one.d === 1n, () => `${pc} %: 1/${part.d.toString()} of the old price is not whole`);
  const rest = `значит 1/${part.d.toString()} — ${ru(Y)} : ${part.n.toString()} = ${ru(one)}, ${whole} — ${ru(one)} × ${part.d.toString()} = ${ru(X)}.`;
  return down ? [`После скидки ${pc} % осталось ${fr(part)} цены.`, `${fr(part)} цены — это ${ru(Y)}, ${rest}`] : [`После повышения на ${pc} % цена — это ${fr(part)} прежней.`, `${fr(part)} прежней цены — это ${ru(Y)}, ${rest}`];
}

const REVERSE: PatternChecks = {
  stages: [
    { stage: 0, target: 1300 },
    { stage: 1, target: 1380 },
  ],
  reference: {
    discount: (p) => fDiv(frac(num(p, 'Y')), fSub(ONE, shareOf(str(p, 'p')))),
    increase: (p) => fDiv(frac(num(p, 'Y')), fAdd(ONE, shareOf(str(p, 'p')))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, Y, pc] = [str(p, 'kind'), num(p, 'stage'), num(p, 'Y'), str(p, 'p')];
    const down = kind === 'discount';
    need(down || kind === 'increase', () => `kind ${kind}`);
    need(Number.isInteger(Y), () => `Y ${String(Y)} is not whole rubles`);
    unitIs(item, 'руб.');
    const X = answerOf(item);
    need(X.d === 1n, () => 'the old price is not whole rubles');
    const x = Number(X.n);
    if (stage === 0) {
      need((down ? REVERSE_DOWN : REVERSE_UP).includes(pc), () => `stage 0: ${kind} of ${pc} %`);
      need(x % 20 === 0 && inRange(x / 20, 5, 200), () => `stage 0: X ${String(x)} is not 20·m, m in 5…200`);
    } else {
      need(stage === 1, () => `no stage ${String(stage)}`);
      const share = REVERSE_SHARES.find((s) => s.p === pc);
      need(share !== undefined, () => `stage 1: p ${pc}`);
      need(x % share.step === 0 && inRange(x / share.step, ...share.m), () => `stage 1: X ${String(x)} is not ${String(share.step)}·m, m in ${share.m.join('…')}`);
    }
    textIs(item, `После ${down ? 'скидки' : 'повышения на'} ${pc} % товар стоит ${ru(frac(Y))} руб. Сколько он стоил до этого?`);
    stepsAre(item, reverseSteps(p, X));
  },
  difficulty: (p) => row(REVERSE_D, num(p, 'stage')),
  limitMs: (p) => row(REVERSE_T, num(p, 'stage')) * SECOND,
  mustSee: {
    'a discount of 75 %': (item) => item.params['kind'] === 'discount' && item.params['p'] === '75',
    'a rise of 100 %': (item) => item.params['kind'] === 'increase' && item.params['p'] === '100',
    'a discount of 12,5 %': (item) => item.params['kind'] === 'discount' && item.params['p'] === '12,5',
    'a rise of 33 1/3 %': (item) => item.params['kind'] === 'increase' && item.params['p'] === '33 1/3',
    'the lowest old price, 100 руб.': (item) => item.params['stage'] === 0 && fEq(answerOf(item), frac(100)),
    'the highest old price, 4000 руб.': (item) => item.params['stage'] === 0 && fEq(answerOf(item), frac(4000)),
    'the highest new price, 8000 руб.': (item) => item.params['Y'] === 8000,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_twice — two changes in a row

/** The pairs of spec §2.9 (first +p %, then −q %) with the total in percent of the start, as the spec lists it. */
const PAIRS: readonly (readonly [number, number, string])[] = [
  [20, 20, '96'],
  [10, 10, '99'],
  [50, 50, '75'],
  [25, 25, '93,75'],
  [50, 20, '120'],
  [20, 50, '60'],
  [60, 25, '120'],
  [50, 40, '90'],
  [10, 20, '88'],
  [25, 40, '75'],
  [40, 25, '105'],
];
const TWICE_D = [1350, 1400];
const TWICE_T = [50, 60];

const rise = (value: Frac, pct: number): Frac => fMul(value, fAdd(ONE, frac(pct, 100)));
const fall = (value: Frac, pct: number): Frac => fMul(value, fSub(ONE, frac(pct, 100)));

function twiceText(p: Params): string {
  const [up, down] = [num(p, 'p'), num(p, 'q')];
  const order = str(p, 'first') === 'up' ? `повысили на ${String(up)} %, потом снизили на ${String(down)} %` : `снизили на ${String(down)} %, потом повысили на ${String(up)} %`;
  return num(p, 'stage') === 0
    ? `Цену ${order}. Сколько процентов от начальной цены составляет новая?`
    : `Товар стоил ${ru(frac(num(p, 'X')))} руб. Цену ${order}. Сколько он стоит теперь?`;
}

/** «Пусть было 100. После {+p｜−q} % стало …», «{−q｜+p} % считаем уже от …: это …. Получилось …» in the task's order. */
function twiceSteps(p: Params): string[] {
  const [up, down] = [num(p, 'p'), num(p, 'q')];
  const upFirst = str(p, 'first') === 'up';
  const first = upFirst ? rise(HUNDRED, up) : fall(HUNDRED, down);
  const second = upFirst ? fall(first, down) : rise(first, up);
  const [one, two] = upFirst ? [`+${String(up)}`, `${MINUS}${String(down)}`] : [`${MINUS}${String(down)}`, `+${String(up)}`];
  const delta = fMul(first, frac(upFirst ? down : up, 100));
  const lines = [`Пусть было 100. После ${one} % стало ${ru(first)}.`, `${two} % считаем уже от ${ru(first)}: это ${ru(delta)}. Получилось ${ru(second)}.`];
  if (num(p, 'stage') === 1) {
    const X = frac(num(p, 'X'));
    const one = fDiv(X, HUNDRED);
    lines.push(`1 % от ${ru(X)} — ${ru(one)}, а ${ru(second)} % — ${ru(one)} × ${ru(second)} = ${ru(fMul(one, second))} руб.`);
  }
  return lines;
}

const TWICE: PatternChecks = {
  stages: [
    { stage: 0, target: 1350 },
    { stage: 1, target: 1400 },
  ],
  reference: {
    percent: (p) => fall(rise(HUNDRED, num(p, 'p')), num(p, 'q')),
    rubles: (p) => fall(rise(frac(num(p, 'X')), num(p, 'p')), num(p, 'q')),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, up, down, first] = [str(p, 'kind'), num(p, 'stage'), num(p, 'p'), num(p, 'q'), str(p, 'first')];
    need(PAIRS.some(([a, b]) => a === up && b === down), () => `(${String(up)}; ${String(down)}) is not a pair of the table`);
    need(first === 'up' || first === 'down', () => `first ${first}`);
    if (stage === 0) {
      need(kind === 'percent' && !('X' in p), () => `stage 0: kind ${kind}`);
      unitIs(item, '%');
    } else {
      need(stage === 1 && kind === 'rubles', () => `stage ${String(stage)}: kind ${kind}`);
      const X = num(p, 'X');
      need(X % 400 === 0 && inRange(X / 400, 1, 25), () => `stage 1: X ${String(X)} is not 400·m, m in 1…25`);
      unitIs(item, 'руб.');
    }
    textIs(item, twiceText(p));
    stepsAre(item, twiceSteps(p));
  },
  difficulty: (p) => row(TWICE_D, num(p, 'stage')),
  limitMs: (p) => row(TWICE_T, num(p, 'stage')) * SECOND,
  // Р10: stage 0 is a finite table — 11 pairs in two orders, 22 equally likely tasks, whose share of different pairs is
  // 1 − 1/22 ≈ 0.955 at best (the fixed sample gives 0.953, a hair above 0.95). Every pair in both orders is checked below.
  stageMinDistinct: { 0: 0.9 },
  // Stage 0 has exactly those 22 tasks.
  smallStage: { 0: 22 },
  mustSee: {
    'the price of 10 000 руб.': (item) => item.params['X'] === 10_000,
    'a total of 93,75 %': (item) => item.params['p'] === 25 && item.params['q'] === 25,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_rest — what is left, in percent

const REST_FRACTIONS = ['1/2', '1/4', '1/5', '2/5', '3/5', '1/10', '3/10', '1/8', '3/8', '1/20'];
const REST_PERCENTS = [10, 20, 25, 30, 40, 50];
const STOCK: Noun = { one: 'запас', few: 'запаса', many: 'запасов' };
const ROUTE: Noun = { one: 'маршрут', few: 'маршрута', many: 'маршрутов' };
const BOOK: Noun = { one: 'книга', few: 'книги', many: 'книг' };
/** What is done in each wording: spent, walked, read. */
const DONE = ['Израсходовано', 'Пройдено', 'Прочитано'];

/** The first share as shown («3/10» or «30 %») and as a part of the whole. */
function firstShare(p: Params): { shown: string; value: Frac } {
  if (str(p, 'kind') === 'fractions') return { shown: `${String(num(p, 'a'))}/${String(num(p, 'b'))}`, value: frac(num(p, 'a'), num(p, 'b')) };
  return { shown: `${String(num(p, 'p'))} %`, value: frac(num(p, 'p'), 100) };
}

const secondShare = (p: Params): { shown: string; value: Frac } => ({ shown: `${String(num(p, 'c'))}/${String(num(p, 'd'))}`, value: frac(num(p, 'c'), num(p, 'd')) });

/** The spec's three wordings; the word after a fraction is always repeated («ещё 1/4 запаса»). */
function restText(p: Params): string {
  const [a, c] = [firstShare(p).shown, secondShare(p).shown];
  switch (num(p, 'wrap')) {
    case 0:
      return `Израсходовали ${a} запаса и ещё ${c} запаса. Сколько процентов запаса осталось?`;
    case 1:
      return `До обеда турист прошёл ${a} маршрута, после обеда — ещё ${c} маршрута. Сколько процентов маршрута ему осталось?`;
    case 2:
      return `В первый день прочитали ${a} книги, во второй — ${c} книги. Сколько процентов книги осталось прочитать?`;
    default:
      throw new Error(`wrap ${String(num(p, 'wrap'))}`);
  }
}

/** «{a/b} = {x} %, {c/d} = {y} %.» (only the fraction when the first share is a percent), «Израсходовано {x} + {y} = …». */
function restSteps(p: Params): string[] {
  const [a, c] = [firstShare(p), secondShare(p)];
  const [x, y] = [fMul(HUNDRED, a.value), fMul(HUNDRED, c.value)];
  const converted = `${c.shown} = ${ru(y)} %.`;
  const first = str(p, 'kind') === 'fractions' ? `${a.shown} = ${ru(x)} %, ${converted}` : converted;
  const sum = fAdd(x, y);
  return [first, `${row(DONE, num(p, 'wrap'))} ${ru(x)} + ${ru(y)} = ${ru(sum)} %, осталось 100 − ${ru(sum)} = ${ru(fSub(HUNDRED, sum))} %.`];
}

const REST: PatternChecks = {
  stages: [{ stage: 0, target: 1300 }],
  reference: {
    fractions: (p) => fMul(HUNDRED, fSub(fSub(ONE, frac(num(p, 'a'), num(p, 'b'))), frac(num(p, 'c'), num(p, 'd')))),
    percent: (p) => fSub(fSub(HUNDRED, frac(num(p, 'p'))), fMul(HUNDRED, frac(num(p, 'c'), num(p, 'd')))),
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    need(num(p, 'stage') === 0, () => `stage ${String(num(p, 'stage'))}`);
    need(kind === 'fractions' || kind === 'percent', () => `kind ${kind}`);
    const [a, c] = [firstShare(p), secondShare(p)];
    need(REST_FRACTIONS.includes(c.shown), () => `the second share ${c.shown} is not in the set`);
    need(kind === 'fractions' ? REST_FRACTIONS.includes(a.shown) : REST_PERCENTS.includes(num(p, 'p')), () => `the first share ${a.shown} is not in the set`);
    need(!fEq(a.value, c.value), () => `two equal shares ${a.shown} and ${c.shown}`);
    need(fAdd(a.value, c.value).n < fAdd(a.value, c.value).d, () => `the shares ${a.shown} and ${c.shown} make 1 or more`);
    unitIs(item, '%');
    textIs(item, restText(p));
    stepsAre(item, restSteps(p));
  },
  difficulty: () => 1300,
  limitMs: () => 50 * SECOND,
  wraps: 3,
  nouns: [STOCK, ROUTE, BOOK],
  mustSee: {
    'a half percent left': (item) => answerOf(item).d === 2n,
    'the first share 50 %': (item) => item.params['p'] === 50,
    'the second share 1/20': (item) => item.params['d'] === 20,
  },
};

describePattern('p_discount', DISCOUNT);
describePattern('p_reverse', REVERSE);
describePattern('p_twice', TWICE);
describePattern('p_rest', REST);

// ---------------------------------------------------------------------------------------------------------------
// The definitions, verbatim from §2.9 and §2.13

describe('the definitions', () => {
  it('have the names, lessons and D ranges of the spec (rule 5: dMin and dMax from the nominal D)', () => {
    const want = {
      p_discount: { title: 'скидка и наценка', tipName: 'на скидку и наценку', advice: 'Сначала найди, сколько рублей составляет процент, потом вычти или прибавь.', lesson: null, dMin: 1050, dMax: 1250 },
      p_reverse: { title: 'обратный процент', tipName: 'на обратный процент', advice: 'Цена после скидки — это не 100 %: сначала найди, сколько процентов осталось.', lesson: 'reverse_percent', dMin: 1300, dMax: 1380 },
      p_twice: { title: 'два изменения цены подряд', tipName: 'на два процента подряд', advice: 'Второй процент считай уже от нового числа.', lesson: 'percent_change', dMin: 1350, dMax: 1400 },
      p_rest: { title: 'сколько процентов осталось', tipName: 'на остаток в процентах', advice: 'Переведи обе доли в проценты, сложи и вычти из 100.', lesson: null, dMin: 1300, dMax: 1300 },
    };
    for (const [id, names] of Object.entries(want)) {
      expect(DEFS[id as keyof typeof DEFS]).toMatchObject({ id, exercise: 'percent', source: 'generator', ...names });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));
const shareWhere = (items: readonly TaskItem[], test: (item: TaskItem) => boolean): number => items.filter(test).length / items.length;

/** The tasks are made once, on first use inside a test (a failure stays with its test, not with the file). */
function lazy<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

describe('p_discount: goods, wordings and both directions', () => {
  const all = lazy(() => [1050, 1150, 1250].flatMap((target) => tasksAt('p_discount', target)));

  it('every price of the table has goods of all three genders (L-R44)', () => {
    const prices = new Set(DISCOUNT_P.flatMap((variants) => variants.flatMap((v) => Array.from({ length: v.m[1] - v.m[0] + 1 }, (_, i) => v.step * (v.m[0] + i)))));
    for (const X of prices) {
      const genders = new Set(Object.values(GOODS).filter(({ band }) => band[0] <= X && X <= band[1]).map((g) => g.gender));
      expect(genders.size, `${String(X)} руб.`).toBe(3);
    }
  });

  it('every good of at least five comes up in every wording, with all three genders', () => {
    expect(Object.keys(GOODS).length).toBeGreaterThanOrEqual(5);
    expect(new Set(Object.values(GOODS).map((g) => g.gender))).toEqual(new Set(['m', 'f', 'n']));
    const seen = new Set(all().map((t) => `${str(t.params, 'good')} ${String(num(t.params, 'wrap'))}`));
    expect(seen).toEqual(new Set(Object.keys(GOODS).flatMap((good) => [0, 1, 2].map((wrap) => `${good} ${String(wrap)}`))));
  });

  it('a discount and a markup about equally often at every stage, in every wording', () => {
    for (const target of [1050, 1150, 1250]) {
      const tasks = tasksAt('p_discount', target);
      const share = shareWhere(tasks, (t) => t.params['kind'] === 'discount');
      expect(share, `targetD ${String(target)}`).toBeGreaterThan(0.4);
      expect(share, `targetD ${String(target)}`).toBeLessThan(0.6);
    }
    expect(new Set(all().map((t) => `${str(t.params, 'kind')} ${String(num(t.params, 'wrap'))}`)).size).toBe(6);
  });

  it('every percent of the table comes up', () => {
    const seen = new Set(all().map((t) => `${String(num(t.params, 'stage'))} ${str(t.params, 'p')}`));
    expect(seen).toEqual(new Set(DISCOUNT_P.flatMap((variants, stage) => variants.map((v) => `${String(stage)} ${v.p}`))));
  });
});

describe('p_reverse: both directions with every percent of the table', () => {
  it('stage 0: a discount of 10, 20, 25, 50 or 75 % and a rise of 10, 20, 25, 50 or 100 %; stage 1: both, of 12,5 and 33 1/3 %', () => {
    const seen = new Set([1300, 1380].flatMap((target) => tasksAt('p_reverse', target)).map((t) => `${String(num(t.params, 'stage'))} ${str(t.params, 'kind')} ${str(t.params, 'p')}`));
    const want = [
      ...REVERSE_DOWN.map((p) => `0 discount ${p}`),
      ...REVERSE_UP.map((p) => `0 increase ${p}`),
      ...REVERSE_SHARES.flatMap((s) => [`1 discount ${s.p}`, `1 increase ${s.p}`]),
    ];
    expect(seen).toEqual(new Set(want));
  });

  it('a discount and a rise about equally often', () => {
    for (const target of [1300, 1380]) {
      const share = shareWhere(tasksAt('p_reverse', target), (t) => t.params['kind'] === 'discount');
      expect(share, `targetD ${String(target)}`).toBeGreaterThan(0.4);
      expect(share, `targetD ${String(target)}`).toBeLessThan(0.6);
    }
  });
});

describe('p_twice: the eleven pairs (Р10)', () => {
  it('the totals of the spec are the two changes applied one after the other, in either order', () => {
    for (const [up, down, total] of PAIRS) {
      expect(fEq(fall(rise(HUNDRED, up), down), fDec(total)), `(${String(up)}; ${String(down)})`).toBe(true);
      expect(fEq(rise(fall(HUNDRED, down), up), fDec(total)), `(${String(up)}; ${String(down)}) reversed`).toBe(true);
    }
  });

  it('every pair comes up in both orders at both stages', () => {
    const seen = new Set([1350, 1400].flatMap((target) => tasksAt('p_twice', target)).map((t) => `${String(num(t.params, 'stage'))} ${String(num(t.params, 'p'))};${String(num(t.params, 'q'))} ${str(t.params, 'first')}`));
    const want = [0, 1].flatMap((stage) => PAIRS.flatMap(([up, down]) => ['up', 'down'].map((first) => `${String(stage)} ${String(up)};${String(down)} ${first}`)));
    expect(seen).toEqual(new Set(want));
  });

  it('the reverse order (first down) in about half of the tasks', () => {
    for (const target of [1350, 1400]) {
      const share = shareWhere(tasksAt('p_twice', target), (t) => t.params['first'] === 'down');
      expect(share, `targetD ${String(target)}`).toBeGreaterThan(0.4);
      expect(share, `targetD ${String(target)}`).toBeLessThan(0.6);
    }
  });
});

describe('p_rest: the shares', () => {
  const all = lazy(() => tasksAt('p_rest', 1300));

  it('the first share is a percent in about half of the tasks', () => {
    const share = shareWhere(all(), (t) => t.params['kind'] === 'percent');
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it('every fraction of the set comes up first and second, every percent first, in every wording', () => {
    const first = new Set(all().filter((t) => t.params['kind'] === 'fractions').map((t) => firstShare(t.params).shown));
    const second = new Set(all().map((t) => secondShare(t.params).shown));
    const percents = new Set(all().filter((t) => t.params['kind'] === 'percent').map((t) => num(t.params, 'p')));
    expect(first).toEqual(new Set(REST_FRACTIONS));
    expect(second).toEqual(new Set(REST_FRACTIONS));
    expect(percents).toEqual(new Set(REST_PERCENTS));
    expect(new Set(all().map((t) => `${str(t.params, 'kind')} ${String(num(t.params, 'wrap'))}`)).size).toBe(6);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: one task per stage and per branch of a template, every shown string verbatim.

/** A no-break space shown as «⍽», so that the expected strings say where it stands. */
const visible = (s: string): string => s.replaceAll(NBSP, '⍽');

interface Pinned {
  stage: number;
  d: number;
  seconds: number;
  text: string;
  answer: string;
  solution: readonly string[];
}

function pinned(id: TaskPatternId, seed: number, target: number): Pinned {
  const t = generateTask(id, seed, target);
  return { stage: num(t.params, 'stage'), d: t.difficulty, seconds: t.baseLimitMs / SECOND, text: visible(textOf(t)), answer: visible(showAnswer(t.answer)), solution: t.solution.map(visible) };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (id: TaskPatternId, seed: number, target: number, stage: number, d: number, seconds: number, text: string, answer: string, solution: readonly string[]): Pin => [
  id,
  seed,
  target,
  { stage, d, seconds, text, answer, solution },
];

const PINS: readonly Pin[] = [
  // p_discount: every wording in both directions, all three genders, cheap goods at low prices, 5 % and 15 % through 10 %,
  // every fractional percent of stage 2, the lowest price 80.
  pin('p_discount', 4, 1050, 0, 1050, 40, 'Цена зеркала — 3480 руб. Сколько оно будет стоить после скидки 25 %?', '2610⍽руб.', ['25 % — это 1/4 цены: 3480 : 4 = 870.', '3480 − 870 = 2610.', 'Ответ: 2610⍽руб.']),
  pin('p_discount', 11, 1050, 0, 1050, 40, 'Цена фонарика — 1180 руб. Сколько он будет стоить после скидки 25 %?', '885⍽руб.', ['25 % — это 1/4 цены: 1180 : 4 = 295.', '1180 − 295 = 885.', 'Ответ: 885⍽руб.']),
  pin('p_discount', 6, 1050, 0, 1050, 40, 'Цена рюкзака — 880 руб. Сколько он будет стоить после наценки 10 %?', '968⍽руб.', ['10 % — это 1/10 цены: 880 : 10 = 88.', '880 + 88 = 968.', 'Ответ: 968⍽руб.']),
  pin('p_discount', 3, 1050, 0, 1050, 40, 'На складе лампа стоит 1260 руб. Магазин продаёт её с наценкой 25 %. Сколько она стоит в магазине?', '1575⍽руб.', ['25 % — это 1/4 цены: 1260 : 4 = 315.', '1260 + 315 = 1575.', 'Ответ: 1575⍽руб.']),
  pin('p_discount', 7, 1050, 0, 1050, 40, 'На складе полотенце стоит 700 руб. Магазин продаёт его с наценкой 25 %. Сколько оно стоит в магазине?', '875⍽руб.', ['25 % — это 1/4 цены: 700 : 4 = 175.', '700 + 175 = 875.', 'Ответ: 875⍽руб.']),
  pin('p_discount', 10, 1050, 0, 1050, 40, 'В магазине одеяло стоит 1140 руб. На распродаже его продают со скидкой 10 %. Сколько оно стоит со скидкой?', '1026⍽руб.', ['10 % — это 1/10 цены: 1140 : 10 = 114.', '1140 − 114 = 1026.', 'Ответ: 1026⍽руб.']),
  pin('p_discount', 1, 1050, 0, 1050, 40, 'Кружка стоила 120 руб., а потом подорожала на 20 %. Сколько она стоит теперь?', '144⍽руб.', ['20 % — это 1/5 цены: 120 : 5 = 24.', '120 + 24 = 144.', 'Ответ: 144⍽руб.']),
  pin('p_discount', 5, 1050, 0, 1050, 40, 'Рюкзак стоил 4560 руб., а потом подешевел на 10 %. Сколько он стоит теперь?', '4104⍽руб.', ['10 % — это 1/10 цены: 4560 : 10 = 456.', '4560 − 456 = 4104.', 'Ответ: 4104⍽руб.']),
  pin('p_discount', 8, 1150, 1, 1150, 45, 'Цена сковороды — 1820 руб. Сколько она будет стоить после скидки 75 %?', '455⍽руб.', ['75 % — это 3/4 цены: 1820 : 4 × 3 = 1365.', '1820 − 1365 = 455.', 'Ответ: 455⍽руб.']),
  pin('p_discount', 104, 1150, 1, 1150, 45, 'На складе чайник стоит 3540 руб. Магазин продаёт его с наценкой 40 %. Сколько он стоит в магазине?', '4956⍽руб.', ['40 % — это 2/5 цены: 3540 : 5 × 2 = 1416.', '3540 + 1416 = 4956.', 'Ответ: 4956⍽руб.']),
  pin('p_discount', 5, 1150, 1, 1150, 45, 'Рюкзак стоил 4560 руб., а потом подешевел на 5 %. Сколько он стоит теперь?', '4332⍽руб.', ['10 % — десятая часть: 4560 : 10 = 456; 5 % — половина от 10 %: 456 : 2 = 228.', '4560 − 228 = 4332.', 'Ответ: 4332⍽руб.']),
  pin('p_discount', 120, 1150, 1, 1150, 45, 'Сковорода стоила 520 руб., а потом подешевела на 15 %. Сколько она стоит теперь?', '442⍽руб.', ['10 % — десятая часть: 520 : 10 = 52; 5 % — половина от 10 %: 52 : 2 = 26.', '15 % от 520 = 52 + 26 = 78.', '520 − 78 = 442.', 'Ответ: 442⍽руб.']),
  pin('p_discount', 1, 1150, 1, 1150, 45, 'Кружка стоила 120 руб., а потом подорожала на 15 %. Сколько она стоит теперь?', '138⍽руб.', ['10 % — десятая часть: 120 : 10 = 12; 5 % — половина от 10 %: 12 : 2 = 6.', '15 % от 120 = 12 + 6 = 18.', '120 + 18 = 138.', 'Ответ: 138⍽руб.']),
  pin('p_discount', 5, 1250, 2, 1250, 45, 'Рюкзак стоил 3648 руб., а потом подешевел на 12,5 %. Сколько он стоит теперь?', '3192⍽руб.', ['12,5 % — это 1/8 цены: 3648 : 8 = 456.', '3648 − 456 = 3192.', 'Ответ: 3192⍽руб.']),
  pin('p_discount', 1, 1250, 2, 1250, 45, 'Кружка стоила 104 руб., а потом подорожала на 37,5 %. Сколько она стоит теперь?', '143⍽руб.', ['37,5 % — это 3/8 цены: 104 : 8 × 3 = 39.', '104 + 39 = 143.', 'Ответ: 143⍽руб.']),
  pin('p_discount', 175, 1250, 2, 1250, 45, 'Цена фонарика — 80 руб. Сколько он будет стоить после наценки 37,5 %?', '110⍽руб.', ['37,5 % — это 3/8 цены: 80 : 8 × 3 = 30.', '80 + 30 = 110.', 'Ответ: 110⍽руб.']),
  pin('p_discount', 4, 1250, 2, 1250, 45, 'Цена зеркала — 2800 руб. Сколько оно будет стоить после скидки 2,5 %?', '2730⍽руб.', ['2,5 % — это 1/40 цены: 2800 : 40 = 70.', '2800 − 70 = 2730.', 'Ответ: 2730⍽руб.']),
  pin('p_discount', 3, 1250, 2, 1250, 45, 'На складе полотенце стоит 495 руб. Магазин продаёт его с наценкой 33 1/3 %. Сколько оно стоит в магазине?', '660⍽руб.', ['33 1/3 % — это 1/3 цены: 495 : 3 = 165.', '495 + 165 = 660.', 'Ответ: 660⍽руб.']),
  pin('p_discount', 8, 1250, 2, 1250, 45, 'Цена фонарика — 687 руб. Сколько он будет стоить после скидки 66 2/3 %?', '229⍽руб.', ['66 2/3 % — это 2/3 цены: 687 : 3 × 2 = 458.', '687 − 458 = 229.', 'Ответ: 229⍽руб.']),
  pin('p_discount', 2, 1250, 2, 1250, 45, 'Полотенце стоило 750 руб., а потом подорожало на 66 2/3 %. Сколько оно стоит теперь?', '1250⍽руб.', ['66 2/3 % — это 2/3 цены: 750 : 3 × 2 = 500.', '750 + 500 = 1250.', 'Ответ: 1250⍽руб.']),

  // p_reverse: through 10 % or 25 % of the old price, the two short cases (a discount of 75 %, a rise of 100 %), every
  // fractional percent in both directions.
  pin('p_reverse', 2, 1300, 0, 1300, 50, 'После скидки 20 % товар стоит 1152 руб. Сколько он стоил до этого?', '1440⍽руб.', ['После скидки 20 % осталось 80 % цены.', '80 % — это 1152, значит 10 % — 1152 : 8 = 144, а вся цена — 144 × 10 = 1440.', 'Ответ: 1440⍽руб.']),
  pin('p_reverse', 4, 1300, 0, 1300, 50, 'После скидки 50 % товар стоит 1780 руб. Сколько он стоил до этого?', '3560⍽руб.', ['После скидки 50 % осталось 50 % цены.', '50 % — это 1780, а вся цена — 1780 × 2 = 3560.', 'Ответ: 3560⍽руб.']),
  pin('p_reverse', 33, 1300, 0, 1300, 50, 'После скидки 75 % товар стоит 505 руб. Сколько он стоил до этого?', '2020⍽руб.', ['После скидки 75 % осталось 25 % цены.', '25 % — это 505, а вся цена — 505 × 4 = 2020.', 'Ответ: 2020⍽руб.']),
  pin('p_reverse', 1, 1300, 0, 1300, 50, 'После повышения на 10 % товар стоит 1232 руб. Сколько он стоил до этого?', '1120⍽руб.', ['После повышения на 10 % цена — это 110 % прежней.', '110 % — это 1232, значит 10 % — 1232 : 11 = 112, а прежняя цена — 112 × 10 = 1120.', 'Ответ: 1120⍽руб.']),
  pin('p_reverse', 16, 1300, 0, 1300, 50, 'После повышения на 50 % товар стоит 4380 руб. Сколько он стоил до этого?', '2920⍽руб.', ['После повышения на 50 % цена — это 150 % прежней.', '150 % — это 4380, значит 50 % — 4380 : 3 = 1460, а прежняя цена — 1460 × 2 = 2920.', 'Ответ: 2920⍽руб.']),
  pin('p_reverse', 5, 1300, 0, 1300, 50, 'После повышения на 100 % товар стоит 5800 руб. Сколько он стоил до этого?', '2900⍽руб.', ['После повышения на 100 % цена — это 200 % прежней.', '200 % — это 5800, а прежняя цена — 5800 : 2 = 2900.', 'Ответ: 2900⍽руб.']),
  pin('p_reverse', 12, 1300, 0, 1300, 50, 'После повышения на 25 % товар стоит 2550 руб. Сколько он стоил до этого?', '2040⍽руб.', ['После повышения на 25 % цена — это 125 % прежней.', '125 % — это 2550, значит 25 % — 2550 : 5 = 510, а прежняя цена — 510 × 4 = 2040.', 'Ответ: 2040⍽руб.']),
  pin('p_reverse', 2, 1380, 1, 1380, 50, 'После скидки 12,5 % товар стоит 763 руб. Сколько он стоил до этого?', '872⍽руб.', ['После скидки 12,5 % осталось 7/8 цены.', '7/8 цены — это 763, значит 1/8 — 763 : 7 = 109, а вся цена — 109 × 8 = 872.', 'Ответ: 872⍽руб.']),
  pin('p_reverse', 4, 1380, 1, 1380, 50, 'После скидки 33 1/3 % товар стоит 1070 руб. Сколько он стоил до этого?', '1605⍽руб.', ['После скидки 33 1/3 % осталось 2/3 цены.', '2/3 цены — это 1070, значит 1/3 — 1070 : 2 = 535, а вся цена — 535 × 3 = 1605.', 'Ответ: 1605⍽руб.']),
  pin('p_reverse', 1, 1380, 1, 1380, 50, 'После повышения на 12,5 % товар стоит 774 руб. Сколько он стоил до этого?', '688⍽руб.', ['После повышения на 12,5 % цена — это 9/8 прежней.', '9/8 прежней цены — это 774, значит 1/8 — 774 : 9 = 86, а прежняя цена — 86 × 8 = 688.', 'Ответ: 688⍽руб.']),
  pin('p_reverse', 5, 1380, 1, 1380, 50, 'После повышения на 33 1/3 % товар стоит 1760 руб. Сколько он стоил до этого?', '1320⍽руб.', ['После повышения на 33 1/3 % цена — это 4/3 прежней.', '4/3 прежней цены — это 1760, значит 1/3 — 1760 : 4 = 440, а прежняя цена — 440 × 3 = 1320.', 'Ответ: 1320⍽руб.']),

  // p_twice: both orders at both stages; the total with two places; a price of 10 000.
  pin('p_twice', 5, 1350, 0, 1350, 50, 'Цену повысили на 20 %, потом снизили на 20 %. Сколько процентов от начальной цены составляет новая?', '96⍽%', ['Пусть было 100. После +20 % стало 120.', '−20 % считаем уже от 120: это 24. Получилось 96.', 'Ответ: 96⍽%.']),
  pin('p_twice', 1, 1350, 0, 1350, 50, 'Цену снизили на 20 %, потом повысили на 50 %. Сколько процентов от начальной цены составляет новая?', '120⍽%', ['Пусть было 100. После −20 % стало 80.', '+50 % считаем уже от 80: это 40. Получилось 120.', 'Ответ: 120⍽%.']),
  pin('p_twice', 40, 1350, 0, 1350, 50, 'Цену повысили на 25 %, потом снизили на 25 %. Сколько процентов от начальной цены составляет новая?', '93,75⍽%', ['Пусть было 100. После +25 % стало 125.', '−25 % считаем уже от 125: это 31,25. Получилось 93,75.', 'Ответ: 93,75⍽%.']),
  pin('p_twice', 13, 1350, 0, 1350, 50, 'Цену снизили на 25 %, потом повысили на 25 %. Сколько процентов от начальной цены составляет новая?', '93,75⍽%', ['Пусть было 100. После −25 % стало 75.', '+25 % считаем уже от 75: это 18,75. Получилось 93,75.', 'Ответ: 93,75⍽%.']),
  pin('p_twice', 4, 1400, 1, 1400, 60, 'Товар стоил 9200 руб. Цену повысили на 60 %, потом снизили на 25 %. Сколько он стоит теперь?', '11⍽040⍽руб.', ['Пусть было 100. После +60 % стало 160.', '−25 % считаем уже от 160: это 40. Получилось 120.', '1 % от 9200 — 92, а 120 % — 92 × 120 = 11⍽040 руб.', 'Ответ: 11⍽040⍽руб.']),
  pin('p_twice', 1, 1400, 1, 1400, 60, 'Товар стоил 2800 руб. Цену снизили на 20 %, потом повысили на 50 %. Сколько он стоит теперь?', '3360⍽руб.', ['Пусть было 100. После −20 % стало 80.', '+50 % считаем уже от 80: это 40. Получилось 120.', '1 % от 2800 — 28, а 120 % — 28 × 120 = 3360 руб.', 'Ответ: 3360⍽руб.']),
  pin('p_twice', 47, 1400, 1, 1400, 60, 'Товар стоил 10⍽000 руб. Цену повысили на 20 %, потом снизили на 20 %. Сколько он стоит теперь?', '9600⍽руб.', ['Пусть было 100. После +20 % стало 120.', '−20 % считаем уже от 120: это 24. Получилось 96.', '1 % от 10⍽000 — 100, а 96 % — 100 × 96 = 9600 руб.', 'Ответ: 9600⍽руб.']),

  // p_rest: every wording with two fractions and with the first share in percent.
  pin('p_rest', 4, 1300, 0, 1300, 50, 'Израсходовали 1/20 запаса и ещё 1/5 запаса. Сколько процентов запаса осталось?', '75⍽%', ['1/20 = 5 %, 1/5 = 20 %.', 'Израсходовано 5 + 20 = 25 %, осталось 100 − 25 = 75 %.', 'Ответ: 75⍽%.']),
  pin('p_rest', 5, 1300, 0, 1300, 50, 'Израсходовали 40 % запаса и ещё 1/8 запаса. Сколько процентов запаса осталось?', '47,5⍽%', ['1/8 = 12,5 %.', 'Израсходовано 40 + 12,5 = 52,5 %, осталось 100 − 52,5 = 47,5 %.', 'Ответ: 47,5⍽%.']),
  pin('p_rest', 1, 1300, 0, 1300, 50, 'До обеда турист прошёл 1/5 маршрута, после обеда — ещё 3/10 маршрута. Сколько процентов маршрута ему осталось?', '50⍽%', ['1/5 = 20 %, 3/10 = 30 %.', 'Пройдено 20 + 30 = 50 %, осталось 100 − 50 = 50 %.', 'Ответ: 50⍽%.']),
  pin('p_rest', 16, 1300, 0, 1300, 50, 'До обеда турист прошёл 40 % маршрута, после обеда — ещё 1/10 маршрута. Сколько процентов маршрута ему осталось?', '50⍽%', ['1/10 = 10 %.', 'Пройдено 40 + 10 = 50 %, осталось 100 − 50 = 50 %.', 'Ответ: 50⍽%.']),
  pin('p_rest', 2, 1300, 0, 1300, 50, 'В первый день прочитали 2/5 книги, во второй — 1/8 книги. Сколько процентов книги осталось прочитать?', '47,5⍽%', ['2/5 = 40 %, 1/8 = 12,5 %.', 'Прочитано 40 + 12,5 = 52,5 %, осталось 100 − 52,5 = 47,5 %.', 'Ответ: 47,5⍽%.']),
  pin('p_rest', 12, 1300, 0, 1300, 50, 'В первый день прочитали 30 % книги, во второй — 1/2 книги. Сколько процентов книги осталось прочитать?', '20⍽%', ['1/2 = 50 %.', 'Прочитано 30 + 50 = 80 %, осталось 100 − 80 = 20 %.', 'Ответ: 20⍽%.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every stage of every pattern', () => {
    const all = { p_discount: DISCOUNT, p_reverse: REVERSE, p_twice: TWICE, p_rest: REST };
    const want = Object.entries(all).flatMap(([id, checks]) => checks.stages.map(({ stage }) => `${id}:${String(stage)}`));
    const got = PINS.map(([id, , , p]) => `${id}:${String(p.stage)}`);
    expect([...new Set(got)].sort()).toEqual([...new Set(want)].sort());
  });
});
