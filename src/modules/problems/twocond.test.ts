/**
 * «Задачи» (spec §2.10): two conditions on a total (t_twocond) and equal pieces of a fractional length (t_peritem) on
 * the generator test kit (G1–G10): the references, conditions, D and times written anew from the spec's tables, every
 * wording read back from the params, exactly one answer of a two-condition task, a pinned example per stage and
 * wording, and what the kit does not see by itself (every value of a finite table comes up).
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
import { DEFS } from './twocond';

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

const isInt = (x: number): boolean => Number.isInteger(x);
const inRange = (x: number, lo: number, hi: number): boolean => isInt(x) && x >= lo && x <= hi;
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** A number in Russian notation, written here apart from fmt: a comma, NBSP groups from 10 000. */
function ru(x: number): string {
  const [whole, fraction] = String(x).split('.') as [string, string | undefined];
  const grouped = whole.length >= 5 ? whole.replace(/\B(?=(\d{3})+$)/g, NBSP) : whole;
  return fraction === undefined ? grouped : `${grouped},${fraction}`;
}

/** The noun after n by the rule of the count, written here apart from plural. */
function form(n: number, noun: Noun): string {
  const [d, dd] = [n % 10, n % 100];
  if (d === 1 && dd !== 11) return noun.one;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? noun.few : noun.many;
}

const cnt = (n: number, noun: Noun): string => `${ru(n)} ${form(n, noun)}`;

/** The answer as a whole number: every answer of these patterns is one. */
function intAnswer(item: TaskItem): number {
  const a = item.answer;
  need(a.kind === 'number' && a.value.d === 1, () => 'the answer is not a whole number');
  return a.value.n;
}

/** Every notation with the same value is accepted (§2.4.3, the default row); counted things have no unit (Р5). */
const ANY_FORM = JSON.stringify(['integer', 'decimal', 'fraction', 'mixed']);

function countedAnswer(item: TaskItem): void {
  const a = item.answer;
  need(a.kind === 'number' && a.unitLabel === null && a.places === null && !a.reduced, () => 'not a number answer without a unit');
  need(JSON.stringify(a.forms) === ANY_FORM, () => `forms ${a.forms.join(', ')}`);
}

function text(item: TaskItem, want: string): void {
  const { prompt } = item;
  need(prompt.kind === 'text', () => `a ${prompt.kind} prompt`);
  need(prompt.text === want && prompt.lines.length === 0, () => `text «${prompt.text}» / ${String(prompt.lines.length)} lines, not «${want}»`);
}

function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

const SECOND = 1000;

// ---------------------------------------------------------------------------------------------------------------
// t_twocond — two conditions

const TWO_D = [1400, 1500];
const TWO_T = [90, 120];
const TWO_KIND = ['twoFive', 'twoKinds'];
/** Stage 1: the pairs (a; b) of each wording (§2.10): boxes, tickets, boats. */
const TWO_PAIRS: readonly (readonly (readonly [number, number])[])[] = [
  [[6, 10], [8, 12], [12, 20], [15, 24]],
  [[50, 80], [100, 150], [120, 200]],
  [[2, 4]],
];
const COIN: Noun = { one: 'монета', few: 'монеты', many: 'монет' };
const PACK: Noun = { one: 'пакет', few: 'пакета', many: 'пакетов' };
const BOTTLE: Noun = { one: 'бутылка', few: 'бутылки', many: 'бутылок' };
const BOX: Noun = { one: 'ящик', few: 'ящика', many: 'ящиков' };
const CAN: Noun = { one: 'банка', few: 'банки', many: 'банок' };
const TICKET: Noun = { one: 'билет', few: 'билета', many: 'билетов' };
const BOAT: Noun = { one: 'лодка', few: 'лодки', many: 'лодок' };
const PLACE: Noun = { one: 'место', few: 'места', many: 'мест' };

/** The wordings: coins, flour on a shop shelf, water for a camp of 2 and 5 (stage 0); boxes, tickets, boats of §2.10 (stage 1). */
function twoText(p: Params): string {
  const [stage, wrap, n, a, b] = [num(p, 'stage'), num(p, 'wrap'), num(p, 'n'), num(p, 'a'), num(p, 'b')];
  switch (`${String(stage)}:${String(wrap)}`) {
    case '0:0':
      return `В копилке ${cnt(n, COIN)} по ${ru(a)} и по ${ru(b)} руб. на сумму ${ru(num(p, 'S'))} руб. Сколько в ней пятирублёвых монет?`;
    case '0:1':
      return `На полке в магазине ${cnt(n, PACK)} муки по ${ru(a)} и по ${ru(b)} кг, всего ${ru(num(p, 'S'))} кг. Сколько там пакетов по ${ru(b)} кг?`;
    case '0:2':
      return `В лагерь привезли ${cnt(n, BOTTLE)} воды по ${ru(a)} и по ${ru(b)} л, всего ${ru(num(p, 'S'))} л. Сколько привезли пятилитровых бутылок?`;
    case '1:0':
      return `На складе ${cnt(n, BOX)} двух видов: в малый помещается ${cnt(a, CAN)}, в большой — ${ru(b)}. Всего в ящиках ${cnt(num(p, 'W'), CAN)}. Сколько на складе больших ящиков?`;
    case '1:1':
      return `Продали ${cnt(n, TICKET)} по ${ru(a)} и по ${ru(b)} руб. на ${ru(num(p, 'W'))} руб. Сколько продали дорогих билетов?`;
    case '1:2':
      return `У причала ${cnt(n, BOAT)}: двухместные и четырёхместные, всего ${cnt(num(p, 'W'), PLACE)}. Сколько четырёхместных лодок?`;
    default:
      throw new Error(`stage ${String(stage)}, wrap ${String(wrap)}`);
  }
}

/** The number of the bigger kind when n things of two kinds, a and b each, make the total. */
const bigger = (total: number) => (p: Params): Frac => fDiv(fSub(frac(total), fMul(frac(num(p, 'a')), frac(num(p, 'n')))), frac(num(p, 'b') - num(p, 'a')));

const TWOCOND: PatternChecks = {
  stages: TWO_D.map((target, stage) => ({ stage, target })),
  reference: {
    twoFive: (p) => bigger(num(p, 'S'))(p),
    twoKinds: (p) => bigger(num(p, 'W'))(p),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap, n, a, b] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap'), num(p, 'n'), num(p, 'a'), num(p, 'b')];
    need(kind === row(TWO_KIND, stage), () => `stage ${String(stage)}: kind ${kind}`);
    need(inRange(wrap, 0, 2), () => `wrap ${String(wrap)}`);
    const x = intAnswer(item);
    let total: number;
    if (stage === 0) {
      need(a === 2 && b === 5, () => `stage 0: ${String(a)} and ${String(b)}, not 2 and 5`);
      need(inRange(n, 6, 14) && inRange(x, 1, n - 1), () => `stage 0: n ${String(n)}, x ${String(x)}`);
      total = num(p, 'S');
    } else {
      need(stage === 1, () => `no stage ${String(stage)}`);
      need(row(TWO_PAIRS, wrap).some(([u, v]) => u === a && v === b), () => `stage 1, wrap ${String(wrap)}: (${String(a)}; ${String(b)}) is not a pair of the wording`);
      need(inRange(n, 8, 40) && inRange(x, 2, n - 2), () => `stage 1: n ${String(n)}, x ${String(x)}`);
      total = num(p, 'W');
    }
    need(total === a * (n - x) + b * x, () => `the total ${String(total)} is not ${String(a)} · ${String(n - x)} + ${String(b)} · ${String(x)}`);
    // Exactly one answer: one split of the n things into the two kinds gives the total.
    let splits = 0;
    for (let y = 0; y <= n; y++) if (a * (n - y) + b * y === total) splits += 1;
    need(splits === 1, () => `${String(splits)} splits give the total`);
    countedAnswer(item);
    text(item, twoText(p));
  },
  difficulty: (p) => row(TWO_D, num(p, 'stage')),
  limitMs: (p) => row(TWO_T, num(p, 'stage')) * SECOND,
  // Three wordings of each stage (Р21).
  wraps: 3,
  // The counted things of the wordings and their solutions.
  nouns: [COIN, PACK, BOTTLE, BOX, CAN, TICKET, BOAT, PLACE],
  mustSee: {
    'stage 0, one of the bigger kind': (item) => item.params['stage'] === 0 && intAnswer(item) === 1,
    'stage 0, all but one of the bigger kind': (item) => item.params['stage'] === 0 && intAnswer(item) === num(item.params, 'n') - 1,
    'stage 1, two of the bigger kind': (item) => item.params['stage'] === 1 && intAnswer(item) === 2,
    'stage 1, all but two of the bigger kind': (item) => item.params['stage'] === 1 && intAnswer(item) === num(item.params, 'n') - 2,
    'stage 1, n = 40': (item) => item.params['stage'] === 1 && item.params['n'] === 40,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_peritem — equal pieces

const PIECE_D = [1180, 1250, 1330];
const PIECE_T = [60, 75, 75];
const PIECE_KIND = ['decimal', 'mixed', 'whole'];
const DECIMALS = [0.25, 0.4, 0.75, 1.25, 1.5, 2.5];
const DENOMINATORS = [2, 4, 5, 8];

/** The length of a piece of stages 1 and 2, w + k/n. */
const mixedOf = (p: Params): Frac => fAdd(frac(num(p, 'w')), frac(num(p, 'k'), num(p, 'n')));

/**
 * The three wordings of §2.10 and the questions of stage 2 (L-R17: «{L} л сока разлили …» starts with a number; L-R43:
 * a cable instead of a board of up to 390 m).
 */
function pieceText(p: Params): string {
  const [stage, wrap, L] = [num(p, 'stage'), num(p, 'wrap'), ru(num(p, 'L'))];
  const m = stage === 0 ? ru(num(p, 'm')) : `${String(num(p, 'w'))} ${String(num(p, 'k'))}/${String(num(p, 'n'))}`;
  switch (`${stage === 2 ? 'whole' : 'exact'}:${String(wrap)}`) {
    case 'exact:0':
      return `Кабель длиной ${L} м разрезали на одинаковые куски по ${m} м. Сколько кусков получилось?`;
    case 'exact:1':
      return `В бутылки по ${m} л разлили ${L} л сока. Сколько бутылок наполнили?`;
    case 'exact:2':
      return `От мотка тесьмы длиной ${L} м отрезают куски по ${m} м. Сколько кусков получится?`;
    case 'whole:0':
      return `Сколько целых кусков по ${m} м выйдет из кабеля длиной ${L} м?`;
    case 'whole:1':
      return `Сколько полных бутылок по ${m} л можно наполнить из ${L} л сока?`;
    case 'whole:2':
      return `Сколько целых кусков по ${m} м можно отрезать от мотка тесьмы длиной ${L} м?`;
    default:
      throw new Error(`stage ${String(stage)}, wrap ${String(wrap)}`);
  }
}

/** The whole part of a positive fraction. */
const floorOf = (f: Frac): Frac => frac(f.n / f.d);
const fLess = (a: Frac, b: Frac): boolean => a.n * b.d < b.n * a.d;

const PERITEM: PatternChecks = {
  stages: PIECE_D.map((target, stage) => ({ stage, target })),
  reference: {
    decimal: (p) => fDiv(frac(num(p, 'L')), fDec(num(p, 'm'))),
    mixed: (p) => fDiv(frac(num(p, 'L')), mixedOf(p)),
    whole: (p) => floorOf(fDiv(frac(num(p, 'L')), mixedOf(p))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap, L] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap'), num(p, 'L')];
    need(kind === row(PIECE_KIND, stage), () => `stage ${String(stage)}: kind ${kind}`);
    need(inRange(wrap, 0, 2), () => `wrap ${String(wrap)}`);
    need(isInt(L) && L > 0, () => `L ${String(L)} is not a whole number`);
    // L-R43: a roll of braid holds up to 100 m.
    need(wrap !== 2 || L <= 100, () => `a roll of braid of ${String(L)} m`);
    const q = intAnswer(item);
    if (stage === 0) {
      const m = num(p, 'm');
      need(DECIMALS.includes(m), () => `stage 0: m ${String(m)}`);
      need(inRange(q, 4, 40) && fEq(fMul(frac(q), fDec(m)), frac(L)), () => `stage 0: L ${String(L)} is not ${String(q)} pieces of ${String(m)}`);
    } else {
      const [w, k, n] = [num(p, 'w'), num(p, 'k'), num(p, 'n')];
      need(DENOMINATORS.includes(n) && inRange(w, 1, 4) && inRange(k, 1, n - 1) && gcd(k, n) === 1, () => `stage ${String(stage)}: ${String(w)} ${String(k)}/${String(n)}`);
      const t = q / n;
      need(inRange(t, 1, 10), () => `stage ${String(stage)}: q ${String(q)} is not n · t, t of [1..10]`);
      const whole = t * (w * n + k);
      // Stage 2: what is left is a whole number of metres (litres) shorter than a piece; stage 1 leaves nothing.
      const r = L - whole;
      if (stage === 1) need(r === 0, () => `stage 1: L ${String(L)} is not ${String(whole)}`);
      else need(r > 0 && fLess(frac(r), mixedOf(p)), () => `stage 2: the remainder ${String(r)} is not in (0; m)`);
    }
    countedAnswer(item);
    text(item, pieceText(p));
  },
  difficulty: (p) => row(PIECE_D, num(p, 'stage')),
  limitMs: (p) => row(PIECE_T, num(p, 'stage')) * SECOND,
  // Bars from a board, bottles of juice, pieces of braid (§2.10).
  wraps: 3,
  mustSee: {
    'stage 0, m = 0,4': (item) => item.params['m'] === 0.4,
    'stage 0, m = 2,5': (item) => item.params['m'] === 2.5,
    'stage 1, eighths': (item) => item.params['stage'] === 1 && item.params['n'] === 8,
    'stage 2, the remainder equals the whole metres of a piece': (item) =>
      item.params['stage'] === 2 && num(item.params, 'L') - (intAnswer(item) / num(item.params, 'n')) * (num(item.params, 'w') * num(item.params, 'n') + num(item.params, 'k')) === num(item.params, 'w'),
    'stage 2, w = 4': (item) => item.params['stage'] === 2 && item.params['w'] === 4,
    'a cable longer than 100 m (the braid stops there)': (item) => item.params['wrap'] === 0 && num(item.params, 'L') > 100,
    'a roll of braid of 90 m or more': (item) => item.params['wrap'] === 2 && num(item.params, 'L') >= 90,
  },
};

// ---------------------------------------------------------------------------------------------------------------

describePattern('t_twocond', TWOCOND);
describePattern('t_peritem', PERITEM);

describe('the definitions (§2.10, §2.13)', () => {
  it('carry the names, ranges and lessons of the spec', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax, d.source]);
    expect(names).toEqual([
      [
        't_twocond',
        'problems',
        'задачи с двумя условиями',
        'с двумя условиями',
        'Представь, что все предметы одного вида, и посмотри, сколько не хватает.',
        null,
        1400,
        1500,
        'generator',
      ],
      [
        't_peritem',
        'problems',
        'деление на равные куски',
        'на деление на равные куски',
        'Запиши длину куска дробью и умножь на перевёрнутую.',
        'fraction_division',
        1180,
        1330,
        'generator',
      ],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: one task per stage and wording, every shown string verbatim.

/** A no-break space shown as «⍽», so that the expected strings say where it stands. */
const visible = (s: string): string => s.replaceAll(NBSP, '⍽');

interface Pinned {
  stage: number;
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
    wrap: num(t.params, 'wrap'),
    d: t.difficulty,
    seconds: t.baseLimitMs / SECOND,
    text: visible(t.prompt.text),
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (id: TaskPatternId, seed: number, target: number, stage: number, wrap: number, d: number, seconds: number, text: string, answer: string, solution: readonly string[]): Pin => [
  id,
  seed,
  target,
  { stage, wrap, d, seconds, text, answer, solution },
];

const PINS: readonly Pin[] = [
  pin('t_twocond', 5, 1400, 0, 0, 1400, 90, 'В копилке 14 монет по 2 и по 5 руб. на сумму 58 руб. Сколько в ней пятирублёвых монет?', '10', ['Если бы все 14 были по 2 руб., вышло бы 28 руб.', 'Не хватает 30 руб. Каждая замена добавляет 3 руб.', '30 : 3 = 10.', 'Ответ: 10.']),
  pin('t_twocond', 1, 1400, 0, 1, 1400, 90, 'На полке в магазине 6 пакетов муки по 2 и по 5 кг, всего 18 кг. Сколько там пакетов по 5 кг?', '2', ['Если бы все 6 были по 2 кг, вышло бы 12 кг.', 'Не хватает 6 кг. Каждая замена добавляет 3 кг.', '6 : 3 = 2.', 'Ответ: 2.']),
  pin('t_twocond', 2, 1400, 0, 2, 1400, 90, 'В лагерь привезли 9 бутылок воды по 2 и по 5 л, всего 27 л. Сколько привезли пятилитровых бутылок?', '3', ['Если бы все 9 были по 2 л, вышло бы 18 л.', 'Не хватает 9 л. Каждая замена добавляет 3 л.', '9 : 3 = 3.', 'Ответ: 3.']),
  pin('t_twocond', 5, 1500, 1, 0, 1500, 120, 'На складе 31 ящик двух видов: в малый помещается 15 банок, в большой — 24. Всего в ящиках 654 банки. Сколько на складе больших ящиков?', '21', ['Если бы все 31 были малыми, вышло бы 465 банок.', 'Не хватает 189 банок. Каждая замена добавляет 9 банок.', '189 : 9 = 21.', 'Ответ: 21.']),
  pin('t_twocond', 1, 1500, 1, 1, 1500, 120, 'Продали 16 билетов по 50 и по 80 руб. на 1100 руб. Сколько продали дорогих билетов?', '10', ['Если бы все 16 были по 50 руб., вышло бы 800 руб.', 'Не хватает 300 руб. Каждая замена добавляет 30 руб.', '300 : 30 = 10.', 'Ответ: 10.']),
  pin('t_twocond', 2, 1500, 1, 2, 1500, 120, 'У причала 19 лодок: двухместные и четырёхместные, всего 66 мест. Сколько четырёхместных лодок?', '14', ['Если бы все 19 были двухместными, вышло бы 38 мест.', 'Не хватает 28 мест. Каждая замена добавляет 2 места.', '28 : 2 = 14.', 'Ответ: 14.']),
  pin('t_peritem', 5, 1180, 0, 0, 1180, 60, 'Кабель длиной 75 м разрезали на одинаковые куски по 2,5 м. Сколько кусков получилось?', '30', ['2,5 = 5/2.', '75 : 5/2 = 75 × 2/5 = 30.', 'Ответ: 30.']),
  pin('t_peritem', 4, 1180, 0, 1, 1180, 60, 'В бутылки по 1,5 л разлили 54 л сока. Сколько бутылок наполнили?', '36', ['1,5 = 3/2.', '54 : 3/2 = 54 × 2/3 = 36.', 'Ответ: 36.']),
  pin('t_peritem', 1, 1180, 0, 2, 1180, 60, 'От мотка тесьмы длиной 12 м отрезают куски по 0,4 м. Сколько кусков получится?', '30', ['0,4 = 2/5.', '12 : 2/5 = 12 × 5/2 = 30.', 'Ответ: 30.']),
  pin('t_peritem', 5, 1250, 1, 0, 1250, 75, 'Кабель длиной 232 м разрезали на одинаковые куски по 3 5/8 м. Сколько кусков получилось?', '64', ['3 5/8 = 29/8.', '232 : 29/8 = 232 × 8/29 = 64.', 'Ответ: 64.']),
  pin('t_peritem', 1, 1250, 1, 1, 1250, 75, 'В бутылки по 3 1/2 л разлили 7 л сока. Сколько бутылок наполнили?', '2', ['3 1/2 = 7/2.', '7 : 7/2 = 7 × 2/7 = 2.', 'Ответ: 2.']),
  pin('t_peritem', 2, 1250, 1, 2, 1250, 75, 'От мотка тесьмы длиной 51 м отрезают куски по 4 1/4 м. Сколько кусков получится?', '12', ['4 1/4 = 17/4.', '51 : 17/4 = 51 × 4/17 = 12.', 'Ответ: 12.']),
  pin('t_peritem', 5, 1330, 2, 0, 1330, 75, 'Сколько целых кусков по 3 5/8 м выйдет из кабеля длиной 233 м?', '64', ['3 5/8 = 29/8.', '232 : 29/8 = 232 × 8/29 = 64.', 'Остаток 1 м меньше одного куска — он не считается.', 'Ответ: 64.']),
  pin('t_peritem', 1, 1330, 2, 1, 1330, 75, 'Сколько полных бутылок по 3 1/2 л можно наполнить из 9 л сока?', '2', ['3 1/2 = 7/2.', '7 : 7/2 = 7 × 2/7 = 2.', 'Остаток 2 л меньше одной бутылки — он не считается.', 'Ответ: 2.']),
  pin('t_peritem', 2, 1330, 2, 2, 1330, 75, 'Сколько целых кусков по 4 1/4 м можно отрезать от мотка тесьмы длиной 52 м?', '12', ['4 1/4 = 17/4.', '51 : 17/4 = 51 × 4/17 = 12.', 'Остаток 1 м меньше одного куска — он не считается.', 'Ответ: 12.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every wording of every stage of both patterns', () => {
    const all = { t_twocond: TWOCOND, t_peritem: PERITEM };
    const want = Object.entries(all).flatMap(([id, checks]) => checks.stages.flatMap(({ stage }) => [0, 1, 2].map((wrap) => `${id}:${String(stage)}:${String(wrap)}`)));
    const got = PINS.map(([id, , , p]) => `${id}:${String(p.stage)}:${String(p.wrap)}`);
    expect([...new Set(got)].sort()).toEqual([...want].sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));

describe('every value of a finite table comes up (Р10)', () => {
  it('t_twocond: every pair (a; b) of every wording of stage 1', () => {
    const seen = new Set(tasksAt('t_twocond', 1500).map((t) => `${String(num(t.params, 'wrap'))}:${String(num(t.params, 'a'))}:${String(num(t.params, 'b'))}`));
    const want = TWO_PAIRS.flatMap((pairs, wrap) => pairs.map(([a, b]) => `${String(wrap)}:${String(a)}:${String(b)}`));
    expect([...seen].sort()).toEqual([...want].sort());
  });

  it('t_peritem: every m of stage 0; every fraction k/n of stages 1 and 2', () => {
    const decimals = new Set(tasksAt('t_peritem', 1180).map((t) => num(t.params, 'm')));
    expect([...decimals].sort((a, b) => a - b)).toEqual(DECIMALS);
    const fractions = DENOMINATORS.flatMap((n) => Array.from({ length: n - 1 }, (_, i) => i + 1).filter((k) => gcd(k, n) === 1).map((k) => `${String(k)}/${String(n)}`));
    for (const target of [1250, 1330]) {
      const seen = new Set(tasksAt('t_peritem', target).map((t) => `${String(num(t.params, 'k'))}/${String(num(t.params, 'n'))}`));
      expect([...seen].sort(), `targetD ${String(target)}`).toEqual([...fractions].sort());
    }
  });
});
