/**
 * «Задачи», price and profit (spec §2.10): t_price, t_profitcount, t_margin and t_profitpct on the generator test kit
 * (G1–G10), with the references, conditions, D and times written anew from the spec's tables, a pinned task for every
 * wording, and the checks the kit cannot make by itself (the case of a noun after «купил», the verb after «1 из них»,
 * the gender of the item).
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

const inRange = (x: number, lo: number, hi: number): boolean => Number.isInteger(x) && x >= lo && x <= hi;
const fInt = (f: Frac): boolean => f.d === 1n;
const fIn = (f: Frac, lo: number, hi: number): boolean => fInt(f) && f.n >= BigInt(lo) && f.n <= BigInt(hi);

/** The stage's value from a table by params.kind; a kind the table has not is an error. */
function byKind<T>(table: Readonly<Record<string, T>>, p: Params): T {
  const kind = str(p, 'kind');
  if (!Object.hasOwn(table, kind)) throw new Error(`no kind ${kind}`);
  return table[kind] as T;
}

const SECOND = 1000;
/** Every notation with the same value is accepted (§2.4.3, the default row). */
const ANY_FORM = JSON.stringify(['integer', 'decimal', 'fraction', 'mixed']);
/** Three wordings for every kind (Р21): wrap 0 is the spec's own, wraps 1 and 2 are written by the definition. */
const WRAPS = 3;

/** One text sentence, no monospace lines; the answer of the default row of §2.4.3 with the unit of the kind. */
function plainTask(item: TaskItem, unit: string | null): string {
  const { prompt, answer: a } = item;
  need(prompt.kind === 'text' && prompt.text !== '' && prompt.lines.length === 0, () => 'not a text prompt without lines');
  need(a.kind === 'number' && a.unitLabel === unit && a.places === null && !a.reduced, () => `not a plain number answer in «${String(unit)}»`);
  need(JSON.stringify(a.forms) === ANY_FORM, () => `forms ${a.forms.join(', ')}`);
  need(inRange(num(item.params, 'wrap'), 0, WRAPS - 1), () => `wrap ${String(item.params['wrap'])}`);
  return prompt.text;
}

/** A noun in the forms for one, two and five, for the kit's agreement check (written here apart from the generator). */
const noun = (one: string, few: string, many: string): Noun => ({ one, few, many });

/** The form of a noun after n (Russian rule for integers, written here apart from plural). */
function formAfter(n: number, x: Noun): string {
  const [d, dd] = [n % 10, n % 100];
  if (d === 1 && dd !== 11) return x.one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return x.few;
  return x.many;
}

// ---------------------------------------------------------------------------------------------------------------
// t_price — price and quantity

const PRICE_STAGE: Readonly<Record<string, number>> = { cost: 0, change: 0, dozen: 1, packs: 2, perKg: 2, per100g: 3, per10cm: 3 };
const PRICE_D: Readonly<Record<string, number>> = { cost: 850, change: 950, dozen: 1050, packs: 1180, perKg: 1180, per100g: 1280, per10cm: 1280 };
const PRICE_T: Readonly<Record<string, number>> = { cost: 30, change: 40, dozen: 45, packs: 60, perKg: 60, per100g: 60, per10cm: 60 };
const PRICE_UNIT: Readonly<Record<string, string>> = { cost: 'руб.', change: 'руб.', dozen: 'руб.', packs: 'кг', perKg: 'руб.', per100g: 'кг', per10cm: 'м' };
/** What the question asks for, by kind: the unit must be named in it (§2.10). */
const PRICE_ASKS: Readonly<Record<string, RegExp>> = {
  cost: /заплатить|стоит|заплатили/,
  change: /сдачи/,
  dozen: /стоят/,
  packs: /килограммов/,
  perKg: /килограмм/,
  per100g: /килограммов/,
  per10cm: /метров/,
};
const BILLS = [500, 1000, 2000];
const DOZEN_M = [5, 7, 8, 9, 15, 18, 20, 30];
const PACK_G = [200, 250, 400, 500];
const STEP_P = [0.75, 1.5, 2.5, 3.5, 4.5];

const PRICE_NOUNS: readonly Noun[] = [
  noun('тетрадь', 'тетради', 'тетрадей'),
  noun('пирожок', 'пирожка', 'пирожков'),
  noun('кисточка', 'кисточки', 'кисточек'),
  noun('блокнот', 'блокнота', 'блокнотов'),
  noun('билет', 'билета', 'билетов'),
  noun('упаковка', 'упаковки', 'упаковок'),
  noun('карандаш', 'карандаша', 'карандашей'),
  noun('конверт', 'конверта', 'конвертов'),
  noun('пуговица', 'пуговицы', 'пуговиц'),
  noun('пакет', 'пакета', 'пакетов'),
  noun('пачка', 'пачки', 'пачек'),
  noun('коробка', 'коробки', 'коробок'),
];

/** S rubles at p rubles a step (100 g or 10 cm): 10 steps make a kilogram or a metre. */
const steps = (p: Params): Frac => fDiv(frac(num(p, 'S')), fMul(fDec(num(p, 'p')), frac(10)));
/** The price of one thing at stage 0, the answer q of stage 3 and the number of packs k of stage 2, for mustSee. */
const unitPrice = (item: TaskItem): number | null => (['cost', 'change'].includes(String(item.params['kind'])) ? num(item.params, 'u') : null);
const stepsBought = (item: TaskItem): bigint | null => (item.params['stage'] === 3 ? steps(item.params).n : null);
const packsBought = (item: TaskItem): number | null => (item.params['kind'] === 'packs' ? num(item.params, 'S') / num(item.params, 'c') : null);

const PRICE: PatternChecks = {
  stages: [
    { stage: 0, target: 850 },
    { stage: 0, target: 950 },
    { stage: 1, target: 1050 },
    { stage: 2, target: 1180 },
    { stage: 3, target: 1280 },
  ],
  reference: {
    cost: (p) => fMul(frac(num(p, 'u')), frac(num(p, 'n'))),
    change: (p) => fSub(frac(num(p, 'B')), fMul(frac(num(p, 'u')), frac(num(p, 'n')))),
    dozen: (p) => fMul(fDiv(frac(num(p, 'C')), frac(12)), frac(num(p, 'm'))),
    packs: (p) => fDiv(fMul(fDiv(frac(num(p, 'S')), frac(num(p, 'c'))), frac(num(p, 'g'))), frac(1000)),
    perKg: (p) => fMul(frac(num(p, 'c')), fDiv(frac(1000), frac(num(p, 'g')))),
    per100g: steps,
    per10cm: steps,
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    need(num(p, 'stage') === byKind(PRICE_STAGE, p), () => `kind ${kind} at stage ${String(p['stage'])}`);
    const text = plainTask(item, byKind(PRICE_UNIT, p));
    need(byKind(PRICE_ASKS, p).test(text), () => `the question does not name what it asks for: «${text}»`);
    switch (kind) {
      case 'cost':
      case 'change': {
        const [n, u] = [num(p, 'n'), num(p, 'u')];
        need(inRange(u, 12, 95) && inRange(n, 3, 12), () => 'stage 0: u in 12…95, n in 3…12');
        if (kind === 'change') need(BILLS.includes(num(p, 'B')) && num(p, 'B') > n * u, () => 'stage 0: B of 500, 1000, 2000 above the cost');
        break;
      }
      case 'dozen':
        need(num(p, 'C') % 12 === 0 && inRange(num(p, 'C') / 12, 3, 40), () => 'stage 1: C = 12u, u in 3…40');
        need(DOZEN_M.includes(num(p, 'm')), () => `stage 1: m ${String(p['m'])}`);
        break;
      case 'packs':
      case 'perKg': {
        const [g, c] = [num(p, 'g'), num(p, 'c')];
        need(PACK_G.includes(g) && inRange(c, 8, 60), () => 'stage 2: g of 200, 250, 400, 500; c in 8…60');
        if (kind === 'packs') {
          const k = fDiv(frac(num(p, 'S')), frac(c));
          need(fIn(k, 2, 20), () => 'stage 2: S = c·k, k in 2…20');
          need((Number(k.n) * g) % 100 === 0, () => 'stage 2: k·g is a multiple of 100');
        } else {
          need((c * 1000) % g === 0, () => 'stage 2: the price of a kilogram is whole');
        }
        break;
      }
      default:
        need(STEP_P.includes(num(p, 'p')) && Number.isInteger(num(p, 'S')), () => 'stage 3: p of the table, S whole');
        need(fIn(steps(p), 2, 40), () => 'stage 3: the answer q in 2…40');
    }
  },
  difficulty: (p) => byKind(PRICE_D, p),
  limitMs: (p) => byKind(PRICE_T, p) * SECOND,
  wraps: WRAPS,
  nouns: PRICE_NOUNS,
  // «за 100 г», «за 10 см»: the step of the price is part of the template of stage 3.
  unlisted: ['100', '10'],
  mustSee: {
    'change from 500': (item) => item.params['B'] === 500,
    'change from 1000': (item) => item.params['B'] === 1000,
    'change from 2000': (item) => item.params['B'] === 2000,
    'packs of 250 g (k even)': (item) => item.params['kind'] === 'packs' && item.params['g'] === 250,
    'a kilogram of 2,5 packs (g = 400)': (item) => item.params['kind'] === 'perKg' && item.params['g'] === 400,
    'a price step of 0,75 руб.': (item) => item.params['p'] === 0.75,
    'u = 12': (item) => unitPrice(item) === 12,
    'u = 95': (item) => unitPrice(item) === 95,
    'q = 2': (item) => stepsBought(item) === 2n,
    'q = 40': (item) => stepsBought(item) === 40n,
    'k = 2': (item) => packsBought(item) === 2,
    'k = 20': (item) => packsBought(item) === 20,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_profitcount — profit per item and the number of items

const GAINS = [5, 10, 15, 20, 25, 40];

/** The purchase price of one item: a multiple of 5 in 20…200. */
function purchaseOk(A: number, n: number): boolean {
  if (A % n !== 0) return false;
  const c = A / n;
  return c % 5 === 0 && inRange(c, 20, 200);
}

/** The number of items n and the purchase price of one c, for mustSee (n is shown at stage 0, the answer at stage 1). */
const itemsOf = (p: Params): number => (str(p, 'kind') === 'perItem' ? num(p, 'n') : (num(p, 'B') - num(p, 'A')) / num(p, 'g'));
const priceOf = (p: Params): number => num(p, 'A') / itemsOf(p);

const PROFIT_COUNT: PatternChecks = {
  stages: [
    { stage: 0, target: 950 },
    { stage: 1, target: 1000 },
  ],
  reference: {
    perItem: (p) => fDiv(fSub(frac(num(p, 'B')), frac(num(p, 'A'))), frac(num(p, 'n'))),
    items: (p) => fDiv(fSub(frac(num(p, 'B')), frac(num(p, 'A'))), frac(num(p, 'g'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, A, B] = [str(p, 'kind'), num(p, 'A'), num(p, 'B')];
    need(num(p, 'stage') === (kind === 'perItem' ? 0 : 1) && (kind === 'perItem' || kind === 'items'), () => `kind ${kind} at stage ${String(p['stage'])}`);
    plainTask(item, kind === 'perItem' ? 'руб.' : null);
    need(B > A, () => 'the sale brings more than the purchase');
    if (kind === 'perItem') {
      const n = num(p, 'n');
      need(inRange(n, 12, 90), () => 'n in 12…90');
      need(purchaseOk(A, n), () => 'A = n·c, c a multiple of 5 in 20…200');
      need((B - A) % n === 0 && GAINS.includes((B - A) / n), () => 'B = A + g·n, g of the table');
    } else {
      const g = num(p, 'g');
      need(GAINS.includes(g) && (B - A) % g === 0, () => 'g of the table, B − A = g·n');
      const n = (B - A) / g;
      need(inRange(n, 12, 90) && purchaseOk(A, n), () => 'n in 12…90, A = n·c, c a multiple of 5 in 20…200');
    }
  },
  difficulty: (p) => (str(p, 'kind') === 'perItem' ? 950 : 1000),
  limitMs: (p) => (str(p, 'kind') === 'perItem' ? 40 : 45) * SECOND,
  wraps: WRAPS,
  nouns: [noun('рулон', 'рулона', 'рулонов'), noun('саженец', 'саженца', 'саженцев'), noun('фартук', 'фартука', 'фартуков')],
  mustSee: {
    'B from 10 000 (groups of three)': (item) => num(item.params, 'B') >= 10_000,
    'c = 20': (item) => priceOf(item.params) === 20,
    'c = 200': (item) => priceOf(item.params) === 200,
    'n = 12': (item) => itemsOf(item.params) === 12,
    'n = 90': (item) => itemsOf(item.params) === 90,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_margin — profit with losses

/** m of the table with its preposition (L-R43), and its share of C. */
const MARKUPS: Readonly<Record<string, Frac>> = {
  'на четверть': frac(1, 4),
  'в полтора раза': frac(1, 2),
  'на 20 %': frac(1, 5),
  'на 25 %': frac(1, 4),
  'на 50 %': frac(1, 2),
};

/** What is bought, by wrap: the noun after «купил», «закупил» and «продать» is in the accusative (21 коробку, 21 тюльпан). */
const MARGIN_GOODS: readonly Noun[] = [noun('коробку', 'коробки', 'коробок'), noun('тюльпан', 'тюльпана', 'тюльпанов'), noun('арбуз', 'арбуза', 'арбузов')];
/** The words after «{s} из них», by wrap, for one and for several (the verb agrees with s). */
const MARGIN_LOSS: readonly [string, string][] = [
  ['пришлось списать', 'пришлось списать'],
  ['завял', 'завяли'],
  ['оказался битым', 'оказались битыми'],
];

const MARGIN: PatternChecks = {
  stages: [{ stage: 0, target: 1450 }],
  reference: {
    margin: (p) => {
      const C = frac(num(p, 'C'));
      const m = MARKUPS[str(p, 'm')];
      if (m === undefined) throw new Error(`m ${str(p, 'm')}`);
      return fDiv(fAdd(C, fMul(C, m)), frac(num(p, 'n') - num(p, 's')));
    },
  },
  conditions: (item) => {
    const p = item.params;
    const [n, s, C, m, wrap] = [num(p, 'n'), num(p, 's'), num(p, 'C'), str(p, 'm'), num(p, 'wrap')];
    need(str(p, 'kind') === 'margin' && num(p, 'stage') === 0, () => 'kind margin at stage 0');
    const text = plainTask(item, 'руб.');
    need(inRange(n, 8, 24) && inRange(s, 1, 4), () => 'n in 8…24, s in 1…4');
    need(C % 60 === 0 && inRange(C, 240, 3000), () => 'C a multiple of 60 in 240…3000');
    const share = MARKUPS[m];
    need(share !== undefined, () => `m ${m} is not one of the five`);
    const price = fDiv(fMul(frac(C), fAdd(frac(1), share)), frac(n - s));
    need(fInt(fMul(price, frac(10))), () => 'the price has at most one decimal place');
    // A tulip is not resold for more than 300 руб. (review round 2).
    need(wrap !== 1 || price.n <= 300n * price.d, () => `a tulip at ${String(price.n)}/${String(price.d)} руб., above 300`);
    const goods = MARGIN_GOODS[wrap] as Noun;
    const loss = MARGIN_LOSS[wrap] as [string, string];
    need(text.includes(` ${String(n)} ${formAfter(n, goods)} `) || text.includes(` ${String(n)} ${formAfter(n, goods)},`), () => `«${String(n)} ${formAfter(n, goods)}» is not in «${text}»`);
    need(text.includes(`; ${String(s)} из них ${s === 1 ? loss[0] : loss[1]}.`), () => `«${String(s)} из них» with the wrong verb: «${text}»`);
    need(text.includes(`выручить ${m} больше`), () => `«выручить ${m} больше» is not in «${text}»`);
    const rest = n - s;
    need(item.solution[1] === `Продать можно ${String(n)} − ${String(s)} = ${String(rest)} ${formAfter(rest, goods)}.`, () => `line 2: «${String(item.solution[1])}»`);
  },
  difficulty: () => 1450,
  limitMs: () => 90 * SECOND,
  wraps: WRAPS,
  nouns: MARGIN_GOODS,
  mustSee: {
    ...Object.fromEntries(Object.keys(MARKUPS).map((m) => [`«${m}»`, (item: TaskItem) => item.params['m'] === m])),
    'one flower wilted (a singular verb)': (item) => item.params['s'] === 1 && item.params['wrap'] === 1,
    'one melon broken (a singular verb)': (item) => item.params['s'] === 1 && item.params['wrap'] === 2,
    'a price with a decimal': (item) => item.answer.kind === 'number' && item.answer.value.d !== 1,
    '21 коробку (the accusative)': (item) => item.params['n'] === 21 && item.params['wrap'] === 0,
    'sell 21 of them (the accusative)': (item) => num(item.params, 'n') - num(item.params, 's') === 21,
    'C = 240': (item) => item.params['C'] === 240,
    'C = 3000': (item) => item.params['C'] === 3000,
    'n − s = 4': (item) => num(item.params, 'n') - num(item.params, 's') === 4,
    'one box written off (wording 0)': (item) => item.params['s'] === 1 && item.params['wrap'] === 0,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_profitpct — profit and loss in percent

/**
 * The five items (L-R43), each with the form the wordings show it in (the accusative after a verb) and the forms they
 * may not show: the nominative of a feminine item, the pronoun of the other gender.
 */
const ITEM_FORMS: Readonly<Record<string, { shown: string; many: string; wrong: RegExp }>> = {
  книга: { shown: 'книгу', many: 'книги', wrong: /[Кк]нига(?![а-яё])|(?:^|\s)его(?![а-яё])/u },
  зонт: { shown: 'зонт', many: 'зонты', wrong: /(?:^|\s)её(?![а-яё])/u },
  чайник: { shown: 'чайник', many: 'чайники', wrong: /(?:^|\s)её(?![а-яё])/u },
  рюкзак: { shown: 'рюкзак', many: 'рюкзаки', wrong: /(?:^|\s)её(?![а-яё])/u },
  'настольная игра': { shown: 'настольную игру', many: 'настольные игры', wrong: /[Нн]астольная игра|(?:^|\s)его(?![а-яё])/u },
};
/** Stage 0, wording 1: a shop buys the item in the plural, at a price per piece. */
const buysMany = (item: TaskItem): boolean => item.params['kind'] === 'percent' && item.params['wrap'] === 1;
const ITEMS = Object.keys(ITEM_FORMS);
const PERCENT_P = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75];
const PURCHASE_P = [10, 20, 25, 50];
/** 100 ± p: the price of the sale in percent of the purchase. */
const saleShare = (p: Params): number => (str(p, 'sign') === 'profit' ? 100 + num(p, 'p') : 100 - num(p, 'p'));
/**
 * The item in the case and with the pronoun of its gender («Книгу купили …, её», «Зонт продали …, его»); in the plural
 * where a shop buys many («Магазин закупает книги по A руб. за штуку»).
 */
function itemCase(item: string, text: string, many: boolean): boolean {
  const forms = ITEM_FORMS[item];
  if (forms === undefined || forms.wrong.test(text)) return false;
  return many ? text.startsWith(`Магазин закупает ${forms.many} по `) && text.includes(' руб. за штуку, а продаёт по ') : text.toLowerCase().includes(forms.shown);
}
/** The purchase price A: shown at stage 0, the answer at stage 1. */
const purchaseOf = (p: Params): Frac => (str(p, 'kind') === 'percent' ? frac(num(p, 'A')) : fDiv(fMul(frac(num(p, 'B')), frac(100)), frac(saleShare(p))));

const PROFIT_PCT: PatternChecks = {
  stages: [
    { stage: 0, target: 1150 },
    { stage: 1, target: 1320 },
  ],
  reference: {
    percent: (p) => {
      const A = frac(num(p, 'A'));
      return fMul(fDiv(fSub(frac(num(p, 'B')), A), A), frac(100));
    },
    purchase: (p) => fDiv(fMul(frac(num(p, 'B')), frac(100)), frac(saleShare(p))),
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    const what = str(p, 'item');
    need(num(p, 'stage') === (kind === 'percent' ? 0 : 1) && (kind === 'percent' || kind === 'purchase'), () => `kind ${kind} at stage ${String(p['stage'])}`);
    const text = plainTask(item, kind === 'percent' ? '%' : 'руб.');
    need(ITEMS.includes(what), () => `the item ${what} is not one of the five`);
    need(itemCase(what, text, buysMany(item)), () => `the item «${what}» in the wrong case or with the wrong pronoun: «${text}»`);
    need(text.includes('от закупочной цены'), () => `the base of the percent is not said (L-R43): «${text}»`);
    let A: Frac;
    if (kind === 'percent') {
      A = frac(num(p, 'A'));
      const rise = fDiv(fMul(fSub(frac(num(p, 'B')), A), frac(100)), A);
      need(fInt(rise) && PERCENT_P.includes(Number(rise.n)), () => 'stage 0: B = A·(100 + p)/100, p of the table');
    } else {
      need(PURCHASE_P.includes(num(p, 'p')) && ['profit', 'loss'].includes(str(p, 'sign')), () => 'stage 1: p of 10, 20, 25, 50; a profit or a loss');
      A = fDiv(fMul(frac(num(p, 'B')), frac(100)), frac(saleShare(p)));
    }
    need(fInt(fDiv(A, frac(20))) && fIn(fDiv(A, frac(20)), 5, 100), () => 'A = 20m, m in 5…100');
  },
  difficulty: (p) => (str(p, 'kind') === 'percent' ? 1150 : 1320),
  limitMs: (p) => (str(p, 'kind') === 'percent' ? 45 : 60) * SECOND,
  wraps: WRAPS,
  mustSee: {
    ...Object.fromEntries(ITEMS.map((what) => [`the item ${what}`, (item: TaskItem) => item.params['item'] === what])),
    'a sale with a profit': (item) => item.params['sign'] === 'profit',
    'a sale with a loss': (item) => item.params['sign'] === 'loss',
    'a profit of 75 %': (item) => item.answer.kind === 'number' && item.answer.unitLabel === '%' && item.answer.value.n === 75,
    'A = 100': (item) => fEq(purchaseOf(item.params), frac(100)),
    'A = 2000': (item) => fEq(purchaseOf(item.params), frac(2000)),
  },
};

describePattern('t_price', PRICE);
describePattern('t_profitcount', PROFIT_COUNT);
describePattern('t_margin', MARGIN);
describePattern('t_profitpct', PROFIT_PCT);

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: the spec's own four, and one task of every kind in every wording, every shown string verbatim
// (checked by hand: each line recomputed).

/** A no-break space shown as «⍽», so that the expected strings say where it stands. */
const visible = (x: string): string => x.replaceAll(NBSP, '⍽');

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
    text: visible(t.prompt.text),
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (
  id: TaskPatternId,
  seed: number,
  target: number,
  stage: number,
  kind: string,
  wrap: number,
  d: number,
  seconds: number,
  text: string,
  answer: string,
  solution: readonly string[],
): Pin => [id, seed, target, { stage, kind, wrap, d, seconds, text, answer, solution }];

const PINS: readonly Pin[] = [
  // The four examples of the spec (§2.10), as the generator makes them.
  pin('t_price', 1644, 1280, 3, 'per100g', 0, 1280, 60, 'Морковь продают по 0,75 руб. за 100 г. На сколько килограммов моркови хватит 30 руб.?', '4⍽кг', ['Килограмм — это 10 раз по 100 г: 0,75 × 10 = 7,5 руб.', '30 : 7,5 = 4.', 'Ответ: 4⍽кг.']),
  pin('t_profitcount', 5811, 950, 0, 'perItem', 0, 950, 40, 'Магазин купил 48 рулонов бумажных полотенец за 9600 руб. и продал все за 10⍽800 руб. Сколько рублей он заработал на каждом рулоне?', '25⍽руб.', ['Вся прибыль: 10⍽800 − 9600 = 1200 руб.', '1200 : 48 = 25.', 'Ответ: 25⍽руб.']),
  pin('t_margin', 1518, 1450, 0, 'margin', 0, 1450, 90, 'Магазин купил 20 коробок печенья за 1200 руб.; 4 из них пришлось списать. По какой цене продавать каждую из остальных, чтобы выручить на 20 % больше, чем потрачено?', '90⍽руб.', ['Нужно выручить 1200 + 240 = 1440 руб.', 'Продать можно 20 − 4 = 16 коробок.', '1440 : 16 = 90 руб.', 'Ответ: 90⍽руб.']),
  pin('t_profitpct', 28884, 1320, 1, 'purchase', 0, 1320, 60, 'Чайник продали за 900 руб. с убытком 10 % от закупочной цены. За сколько его купили?', '1000⍽руб.', ['Цена продажи — это 90 % закупочной.', '90 % — это 900, значит 1 % — 10, а вся цена — 1000 руб.', 'Ответ: 1000⍽руб.']),
  // One task of every kind in every wording.
  pin('t_price', 1, 850, 0, 'cost', 0, 850, 30, 'Сколько нужно заплатить за 3 тетради по 45 руб.?', '135⍽руб.', ['45 × 3 = 135 руб.', 'Ответ: 135⍽руб.']),
  pin('t_price', 2, 850, 0, 'cost', 1, 850, 30, 'В столовой взяли 6 пирожков по 85 руб. Сколько стоит вся покупка?', '510⍽руб.', ['85 × 6 = 510 руб.', 'Ответ: 510⍽руб.']),
  pin('t_price', 4, 850, 0, 'cost', 2, 850, 30, 'Для кружка рисования купили 9 кисточек, каждую по 60 руб. Сколько заплатили за всё?', '540⍽руб.', ['60 × 9 = 540 руб.', 'Ответ: 540⍽руб.']),
  pin('t_price', 1, 950, 0, 'change', 2, 950, 40, 'В аптеке взяли 3 упаковки бинта по 45 руб. и заплатили купюрой в 500 руб. Сколько сдачи получили?', '365⍽руб.', ['45 × 3 = 135 руб.', '500 − 135 = 365 руб.', 'Ответ: 365⍽руб.']),
  pin('t_price', 3, 950, 0, 'change', 1, 950, 40, 'Билет на автобус стоит 62 руб. За 5 билетов дали 500 руб. Сколько сдачи должны вернуть?', '190⍽руб.', ['62 × 5 = 310 руб.', '500 − 310 = 190 руб.', 'Ответ: 190⍽руб.']),
  pin('t_price', 4, 950, 0, 'change', 0, 950, 40, 'Купили 9 блокнотов по 60 руб. Сколько сдачи дадут с 2000 руб.?', '1460⍽руб.', ['60 × 9 = 540 руб.', '2000 − 540 = 1460 руб.', 'Ответ: 1460⍽руб.']),
  pin('t_price', 1, 1050, 1, 'dozen', 0, 1050, 45, 'Дюжина карандашей стоит 204 руб. Сколько стоят 5 карандашей?', '85⍽руб.', ['Одна штука: 204 : 12 = 17 руб.', '17 × 5 = 85 руб.', 'Ответ: 85⍽руб.']),
  pin('t_price', 2, 1050, 1, 'dozen', 1, 1050, 45, 'В пачке дюжина конвертов, пачка стоит 432 руб. Сколько стоят 9 конвертов?', '324⍽руб.', ['Одна штука: 432 : 12 = 36 руб.', '36 × 9 = 324 руб.', 'Ответ: 324⍽руб.']),
  pin('t_price', 4, 1050, 1, 'dozen', 2, 1050, 45, 'Пуговицы продают по 288 руб. за дюжину. Сколько стоят 18 пуговиц по той же цене?', '432⍽руб.', ['Одна штука: 288 : 12 = 24 руб.', '24 × 18 = 432 руб.', 'Ответ: 432⍽руб.']),
  pin('t_price', 1, 1180, 2, 'packs', 2, 1180, 60, 'Овсяные хлопья продают в коробках по 250 г, коробка стоит 8 руб. На 48 руб. купили несколько коробок. Сколько килограммов хлопьев купили?', '1,5⍽кг', ['Купили 48 : 8 = 6 коробок.', '6 × 250 г = 1500 г = 1,5 кг.', 'Ответ: 1,5⍽кг.']),
  pin('t_price', 2, 1180, 2, 'perKg', 1, 1180, 60, 'Макароны продают пачками по 500 г, пачка стоит 28 руб. Сколько стоит килограмм этих макарон?', '56⍽руб.', ['Килограмм — это 1000 г: 1000 : 500 = 2 пачки.', '28 × 2 = 56 руб.', 'Ответ: 56⍽руб.']),
  pin('t_price', 3, 1180, 2, 'packs', 1, 1180, 60, 'За 40 руб. купили несколько пачек гороха по 20 руб. В каждой пачке 400 г. Сколько килограммов гороха купили?', '0,8⍽кг', ['Купили 40 : 20 = 2 пачки.', '2 × 400 г = 800 г = 0,8 кг.', 'Ответ: 0,8⍽кг.']),
  pin('t_price', 4, 1180, 2, 'packs', 0, 1180, 60, 'Пакет крупы весит 400 г и стоит 44 руб. На 792 руб. купили несколько таких пакетов. Сколько килограммов крупы купили?', '7,2⍽кг', ['Купили 792 : 44 = 18 пакетов.', '18 × 400 г = 7200 г = 7,2 кг.', 'Ответ: 7,2⍽кг.']),
  pin('t_price', 5, 1180, 2, 'perKg', 2, 1180, 60, 'Гречку фасуют в пакеты по 200 г, пакет стоит 56 руб. Какова цена килограмма такой гречки?', '280⍽руб.', ['Килограмм — это 1000 г: 1000 : 200 = 5 пакетов.', '56 × 5 = 280 руб.', 'Ответ: 280⍽руб.']),
  pin('t_price', 6, 1180, 2, 'perKg', 0, 1180, 60, 'В пачке 200 г соды, пачка стоит 16 руб. Сколько стоит килограмм соды?', '80⍽руб.', ['Килограмм — это 1000 г: 1000 : 200 = 5 пачек.', '16 × 5 = 80 руб.', 'Ответ: 80⍽руб.']),
  pin('t_price', 1, 1280, 3, 'per100g', 0, 1280, 60, 'Морковь продают по 1,5 руб. за 100 г. На сколько килограммов моркови хватит 30 руб.?', '2⍽кг', ['Килограмм — это 10 раз по 100 г: 1,5 × 10 = 15 руб.', '30 : 15 = 2.', 'Ответ: 2⍽кг.']),
  pin('t_price', 2, 1280, 3, 'per10cm', 1, 1280, 60, 'Десять сантиметров тесьмы стоят 4,5 руб. Сколько метров тесьмы купили на 765 руб.?', '17⍽м', ['Метр — это 10 раз по 10 см: 4,5 × 10 = 45 руб.', '765 : 45 = 17.', 'Ответ: 17⍽м.']),
  pin('t_price', 4, 1280, 3, 'per100g', 2, 1280, 60, 'Капуста на рынке стоит 2,5 руб. за 100 г. Сколько килограммов капусты купили на 700 руб.?', '28⍽кг', ['Килограмм — это 10 раз по 100 г: 2,5 × 10 = 25 руб.', '700 : 25 = 28.', 'Ответ: 28⍽кг.']),
  pin('t_price', 5, 1280, 3, 'per100g', 1, 1280, 60, 'Сто граммов картофеля стоят 1,5 руб. Сколько килограммов картофеля можно купить на 465 руб.?', '31⍽кг', ['Килограмм — это 10 раз по 100 г: 1,5 × 10 = 15 руб.', '465 : 15 = 31.', 'Ответ: 31⍽кг.']),
  pin('t_price', 6, 1280, 3, 'per10cm', 0, 1280, 60, 'Ленту продают по 0,75 руб. за 10 см. Сколько метров ленты можно купить на 60 руб.?', '8⍽м', ['Метр — это 10 раз по 10 см: 0,75 × 10 = 7,5 руб.', '60 : 7,5 = 8.', 'Ответ: 8⍽м.']),
  pin('t_price', 14, 1280, 3, 'per10cm', 2, 1280, 60, 'Шнур стоит 0,75 руб. за 10 см. На сколько метров шнура хватит 45 руб.?', '6⍽м', ['Метр — это 10 раз по 10 см: 0,75 × 10 = 7,5 руб.', '45 : 7,5 = 6.', 'Ответ: 6⍽м.']),
  pin('t_profitcount', 1, 950, 0, 'perItem', 2, 950, 40, 'Ателье сшило 12 фартуков, потратив на ткань 1080 руб. Все фартуки продали за 1200 руб. Сколько рублей прибыли дал каждый фартук?', '10⍽руб.', ['Вся прибыль: 1200 − 1080 = 120 руб.', '120 : 12 = 10.', 'Ответ: 10⍽руб.']),
  pin('t_profitcount', 3, 950, 0, 'perItem', 1, 950, 40, 'Фермер вырастил 30 саженцев, потратив 3900 руб., и продал все за 4050 руб. Сколько рублей прибыли принёс каждый саженец?', '5⍽руб.', ['Вся прибыль: 4050 − 3900 = 150 руб.', '150 : 30 = 5.', 'Ответ: 5⍽руб.']),
  pin('t_profitcount', 4, 950, 0, 'perItem', 0, 950, 40, 'Магазин купил 66 рулонов бумажных полотенец за 8250 руб. и продал все за 10⍽890 руб. Сколько рублей он заработал на каждом рулоне?', '40⍽руб.', ['Вся прибыль: 10⍽890 − 8250 = 2640 руб.', '2640 : 66 = 40.', 'Ответ: 40⍽руб.']),
  pin('t_profitcount', 1, 1000, 1, 'items', 2, 1000, 45, 'Продавец мороженого берёт за порцию на 10 руб. больше, чем платит сам. Мороженое он закупил на 1080 руб., а продал всё за 1200 руб. Сколько порций он продал?', '12', ['Вся прибыль: 1200 − 1080 = 120 руб.', '120 : 10 = 12.', 'Ответ: 12.']),
  pin('t_profitcount', 3, 1000, 1, 'items', 1, 1000, 45, 'Киоск получает с каждого журнала 5 руб. прибыли. За партию журналов он заплатил 3900 руб., а продал её всю за 4050 руб. Сколько журналов было в партии?', '30', ['Вся прибыль: 4050 − 3900 = 150 руб.', '150 : 5 = 30.', 'Ответ: 30.']),
  pin('t_profitcount', 4, 1000, 1, 'items', 0, 1000, 45, 'Мастерская продаёт рамки на 40 руб. дороже, чем покупает. Продав всю партию, она выручила 10⍽890 руб., а потратила на неё 8250 руб. Сколько рамок было в партии?', '66', ['Вся прибыль: 10⍽890 − 8250 = 2640 руб.', '2640 : 40 = 66.', 'Ответ: 66.']),
  pin('t_margin', 1, 1450, 0, 'margin', 2, 1450, 90, 'Овощной ларёк закупил 8 арбузов, заплатив за них 240 руб.; 2 из них оказались битыми. По какой цене продавать каждый из остальных, чтобы выручить в полтора раза больше, чем заплачено?', '60⍽руб.', ['Нужно выручить 240 + 120 = 360 руб.', 'Продать можно 8 − 2 = 6 арбузов.', '360 : 6 = 60 руб.', 'Ответ: 60⍽руб.']),
  pin('t_margin', 2, 1450, 0, 'margin', 1, 1450, 90, 'Цветочный киоск купил 16 тюльпанов за 1440 руб.; 1 из них завял. По какой цене продавать каждый из остальных, чтобы выручить на 50 % больше, чем потрачено?', '144⍽руб.', ['Нужно выручить 1440 + 720 = 2160 руб.', 'Продать можно 16 − 1 = 15 тюльпанов.', '2160 : 15 = 144 руб.', 'Ответ: 144⍽руб.']),
  pin('t_margin', 4, 1450, 0, 'margin', 0, 1450, 90, 'Магазин купил 15 коробок печенья за 2160 руб.; 3 из них пришлось списать. По какой цене продавать каждую из остальных, чтобы выручить на 50 % больше, чем потрачено?', '270⍽руб.', ['Нужно выручить 2160 + 1080 = 3240 руб.', 'Продать можно 15 − 3 = 12 коробок.', '3240 : 12 = 270 руб.', 'Ответ: 270⍽руб.']),
  pin('t_profitpct', 1, 1150, 0, 'percent', 2, 1150, 45, 'За книгу заплатили 840 руб., а потом продали её за 966 руб. На сколько процентов от закупочной цены выросла цена?', '15⍽%', ['Прибыль: 966 − 840 = 126 руб.', '126 : 840 = 0,15 = 15 %.', 'Ответ: 15⍽%.']),
  pin('t_profitpct', 3, 1150, 0, 'percent', 1, 1150, 45, 'Магазин закупает зонты по 1240 руб. за штуку, а продаёт по 1302 руб. Какую прибыль в процентах от закупочной цены получает магазин?', '5⍽%', ['Прибыль: 1302 − 1240 = 62 руб.', '62 : 1240 = 0,05 = 5 %.', 'Ответ: 5⍽%.']),
  pin('t_profitpct', 4, 1150, 0, 'percent', 0, 1150, 45, 'Рюкзак купили за 1200 руб. и продали за 1920 руб. Сколько процентов от закупочной цены составила прибыль?', '60⍽%', ['Прибыль: 1920 − 1200 = 720 руб.', '720 : 1200 = 0,6 = 60 %.', 'Ответ: 60⍽%.']),
  pin('t_profitpct', 1, 1320, 1, 'purchase', 0, 1320, 60, 'Книгу продали за 1008 руб. с прибылью 20 % от закупочной цены. За сколько её купили?', '840⍽руб.', ['Цена продажи — это 120 % закупочной.', '120 % — это 1008, значит 1 % — 8,4, а вся цена — 840 руб.', 'Ответ: 840⍽руб.']),
  pin('t_profitpct', 5, 1320, 1, 'purchase', 2, 1320, 60, 'Продавец купил настольную игру и перепродал за 325 руб., заработав 25 % от закупочной цены. За сколько он её купил?', '260⍽руб.', ['Цена продажи — это 125 % закупочной.', '125 % — это 325, значит 1 % — 2,6, а вся цена — 260 руб.', 'Ответ: 260⍽руб.']),
  pin('t_profitpct', 8, 1320, 1, 'purchase', 1, 1320, 60, 'Магазин продал зонт за 910 руб. Убыток составил 50 % от закупочной цены. Какой была закупочная цена?', '1820⍽руб.', ['Цена продажи — это 50 % закупочной.', '50 % — это 910, значит 1 % — 18,2, а вся цена — 1820 руб.', 'Ответ: 1820⍽руб.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every kind of every pattern in each of its wordings', () => {
    const kinds = { t_price: PRICE, t_profitcount: PROFIT_COUNT, t_margin: MARGIN, t_profitpct: PROFIT_PCT };
    const want = Object.entries(kinds).flatMap(([id, checks]) => Object.keys(checks.reference).flatMap((kind) => Array.from({ length: WRAPS }, (_, w) => `${id}:${kind}:${String(w)}`)));
    const got = PINS.map(([id, , , p]) => `${id}:${p.kind}:${String(p.wrap)}`);
    expect([...new Set(got)].sort()).toEqual([...want].sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));
const shareOf = (items: readonly TaskItem[], ok: (t: TaskItem) => boolean): number => items.filter(ok).length / items.length;

/** A number of a solution line («10 000», «2,5»), read exactly. */
const NUM = '(\\d[\\d\\u00A0]*(?:,\\d+)?)';
const valueOf = (shown: string | undefined): Frac => fDec(String(shown).replaceAll(NBSP, '').replace(',', '.'));
/** The numbers of a line that must match `pattern` (written with NUM for each number). */
function numbersOf(line: string | undefined, pattern: string): Frac[] {
  const m = new RegExp(`^${pattern}$`, 'u').exec(String(line));
  if (m === null) throw new Error(`«${String(line)}» does not read as «${pattern}»`);
  return m.slice(1).map(valueOf);
}

describe('the solution lines the kit does not evaluate (a word or a unit inside a side) are true as well', () => {
  it('t_price stage 2: «Купили S : c = k …» and «k × g г = k·g г = … кг»', () => {
    for (const t of tasksAt('t_price', 1180).filter((x) => x.params['kind'] === 'packs')) {
      const [S, c, k] = numbersOf(t.solution[0], `Купили ${NUM} : ${NUM} = ${NUM} [а-яё]+\\.`) as [Frac, Frac, Frac];
      const [k2, g, grams, kg] = numbersOf(t.solution[1], `${NUM} × ${NUM} г = ${NUM} г = ${NUM} кг\\.`) as [Frac, Frac, Frac, Frac];
      expect(fEq(fDiv(S, c), k) && fEq(k, k2) && fEq(fMul(k, g), grams) && fEq(fDiv(grams, frac(1000)), kg), t.solution.join(' / ')).toBe(true);
      expect(fEq(S, frac(num(t.params, 'S'))) && fEq(c, frac(num(t.params, 'c'))) && fEq(g, frac(num(t.params, 'g'))), t.id).toBe(true);
    }
  });

  it('t_margin: «Нужно выручить C + C·m = R руб.» with the share m of the task', () => {
    for (const t of tasksAt('t_margin', 1450)) {
      const [C, extra, R] = numbersOf(t.solution[0], `Нужно выручить ${NUM} \\+ ${NUM} = ${NUM} руб\\.`) as [Frac, Frac, Frac];
      const share = MARKUPS[str(t.params, 'm')] as Frac;
      expect(fEq(C, frac(num(t.params, 'C'))) && fEq(extra, fMul(C, share)) && fEq(fAdd(C, extra), R), t.solution[0]).toBe(true);
    }
  });

  it('t_profitpct stage 1: «100 ± p % — это B, значит 1 % — B/(100 ± p), а вся цена — A руб.»', () => {
    for (const t of tasksAt('t_profitpct', 1320)) {
      const [share] = numbersOf(t.solution[0], `Цена продажи — это ${NUM} % закупочной\\.`) as [Frac];
      const [share2, B, one, A] = numbersOf(t.solution[1], `${NUM} % — это ${NUM}, значит 1 % — ${NUM}, а вся цена — ${NUM} руб\\.`) as [Frac, Frac, Frac, Frac];
      expect(fEq(share, frac(saleShare(t.params))) && fEq(share, share2) && fEq(B, frac(num(t.params, 'B'))), t.solution.join(' / ')).toBe(true);
      expect(fEq(fMul(share, one), B) && fEq(fMul(one, frac(100)), A), t.solution[1]).toBe(true);
    }
  });
});

describe('the variants and wordings come in comparable shares (Р3, Р21)', () => {
  it('t_price: packs and the price of a kilogram at 1180, 100 g and 10 cm at 1280, about half each', () => {
    expect(shareOf(tasksAt('t_price', 1180), (t) => t.params['kind'] === 'packs')).toBeGreaterThan(0.4);
    expect(shareOf(tasksAt('t_price', 1180), (t) => t.params['kind'] === 'packs')).toBeLessThan(0.6);
    expect(shareOf(tasksAt('t_price', 1280), (t) => t.params['kind'] === 'per100g')).toBeGreaterThan(0.4);
    expect(shareOf(tasksAt('t_price', 1280), (t) => t.params['kind'] === 'per100g')).toBeLessThan(0.6);
  });

  it.each([
    ['t_price', 850],
    ['t_profitcount', 1000],
    ['t_margin', 1450],
    ['t_profitpct', 1320],
  ] as const)('%s at %i: each wording in a quarter to two fifths of the tasks (the tulips of t_margin from a fifth)', (id, target) => {
    const items = tasksAt(id, target);
    for (let w = 0; w < WRAPS; w++) {
      const share = shareOf(items, (t) => t.params['wrap'] === w);
      // Tulips above 300 руб. are rejected: the wording comes to 26,8 % of 6000 tasks, 24,7 % of these 600.
      expect(share, `wrap ${String(w)}`).toBeGreaterThan(id === 't_margin' && w === 1 ? 0.2 : 0.25);
      expect(share, `wrap ${String(w)}`).toBeLessThan(0.4);
    }
  });

  it('t_margin: no tulip is resold for more than 300 руб., and the cap is reached', () => {
    const tulips = tasksAt('t_margin', 1450).filter((t) => t.params['wrap'] === 1);
    const prices = tulips.map((t) => (t.answer.kind === 'number' ? t.answer.value.n / t.answer.value.d : NaN));
    expect(Math.max(...prices)).toBeLessThanOrEqual(300);
    expect(Math.max(...prices)).toBeGreaterThan(250);
  });

  it('t_profitpct stage 1: a profit and a loss about equally often', () => {
    const share = shareOf(tasksAt('t_profitpct', 1320), (t) => t.params['sign'] === 'profit');
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The definitions: names, lesson and D range verbatim from the spec (§2.10, §2.13, rule 5 of §2.6)

describe('the definitions', () => {
  it.each([
    ['t_price', 'цена и количество', 'на цену и количество', 'Приведи всё к одной единице: к штуке или к килограмму.', null, 850, 1280],
    ['t_profitcount', 'прибыль с одной вещи', 'на прибыль с одной вещи', 'Сначала найди всю прибыль: выручка минус затраты.', null, 950, 1000],
    ['t_margin', 'прибыль с потерями', 'на прибыль с потерями', 'Затраты считай по всем вещам, а выручку — только по тем, что продаются.', null, 1450, 1450],
    ['t_profitpct', 'прибыль в процентах', 'на прибыль в процентах', 'Процент прибыли считают от закупочной цены, а не от цены продажи.', 'reverse_percent', 1150, 1320],
  ] as const)('%s', (id, title, tipName, advice, lesson, dMin, dMax) => {
    expect(DEFS[id]).toMatchObject({ id, exercise: 'problems', title, tipName, advice, lesson, dMin, dMax, source: 'generator' });
  });
});
