/**
 * «Задачи», price and profit (spec §2.10): t_price, t_profitcount, t_margin and t_profitpct. A task is one short
 * everyday situation in `prompt.text` (Р20: no lines); the unit of the answer is named in the question and shown next to
 * the field (Р5). Every kind has three wordings (Р21): wrap 0 is the spec's own template, wraps 1 and 2 are written by
 * the definition of the kind — another object, another setting, another build of the phrase.
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratAdd, ratCmp, ratDiv, ratMul, ratOfDec } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { count, type Noun } from '../tasks/words';

const SECOND = 1000;

/** A row of a pattern's table: its number, nominal D (Р3), base time in seconds and the formula of the answer. */
interface Row<K extends string> {
  stage: number;
  d: number;
  t: number;
  kind: K;
}

/** What a kind builds: the wording, the answer, the solution lines before the answer line, the numbers of the task. */
interface Built {
  wrap: number;
  text: string;
  answer: AnswerSpec;
  steps: readonly string[];
  params: Readonly<Record<string, number | string>>;
}

function draftOf(row: Row<string>, b: Built): TaskDraft {
  return {
    difficulty: row.d,
    prompt: textPrompt(b.text),
    answer: b.answer,
    solution: [...b.steps, answerLine(b.answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...b.params, kind: row.kind, stage: row.stage, wrap: b.wrap },
  };
}

/** A number in Russian notation: «2,5», «10 800» (Р19: a plain space follows it in the text). */
const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);
/** «45 руб.» — the end of a sentence too: no second dot follows. */
const rub = (x: number | Rational): string => `${show(x)} руб.`;
/** The JS number of a finite decimal, for params: 3/4 → 0.75. */
const toNumber = (r: Rational): number => r.n / r.d;

const noun = (one: string, few: string, many: string): Noun => ({ one, few, many });

/** The counted nouns of the wordings («за 3 тетради», «2,5 пачки»); after «купил» and «продать» the accusative («21 коробку»). */
const NOUN = {
  notebook: noun('тетрадь', 'тетради', 'тетрадей'),
  pie: noun('пирожок', 'пирожка', 'пирожков'),
  brush: noun('кисточка', 'кисточки', 'кисточек'),
  notepad: noun('блокнот', 'блокнота', 'блокнотов'),
  ticket: noun('билет', 'билета', 'билетов'),
  bandage: noun('упаковка', 'упаковки', 'упаковок'),
  pencil: noun('карандаш', 'карандаша', 'карандашей'),
  envelope: noun('конверт', 'конверта', 'конвертов'),
  button: noun('пуговица', 'пуговицы', 'пуговиц'),
  bag: noun('пакет', 'пакета', 'пакетов'),
  pack: noun('пачка', 'пачки', 'пачек'),
  box: noun('коробка', 'коробки', 'коробок'),
  roll: noun('рулон', 'рулона', 'рулонов'),
  sapling: noun('саженец', 'саженца', 'саженцев'),
  apron: noun('фартук', 'фартука', 'фартуков'),
  boxAcc: noun('коробку', 'коробки', 'коробок'),
  tulip: noun('тюльпан', 'тюльпана', 'тюльпанов'),
  melon: noun('арбуз', 'арбуза', 'арбузов'),
} as const satisfies Record<string, Noun>;

/** One of the wordings of a kind, with its number: the rng picks it. */
function wording<T>(rng: Rng, wraps: readonly T[]): { wrap: number; say: T } {
  const wrap = rng.int(0, wraps.length - 1);
  return { wrap, say: wraps[wrap] as T };
}

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'problems', ...names, source: 'generator', build };
}

// ---------------------------------------------------------------------------------------------------------------
// t_price — price and quantity: the cost and the change, dozens, packs and grams, a price per 100 g or 10 cm

type PriceKind = 'cost' | 'change' | 'dozen' | 'packs' | 'perKg' | 'per100g' | 'per10cm';

const PRICE_ROWS: readonly Row<PriceKind>[] = [
  { stage: 0, d: 850, t: 30, kind: 'cost' },
  { stage: 0, d: 950, t: 40, kind: 'change' },
  { stage: 1, d: 1050, t: 45, kind: 'dozen' },
  { stage: 2, d: 1180, t: 60, kind: 'packs' },
  { stage: 2, d: 1180, t: 60, kind: 'perKg' },
  { stage: 3, d: 1280, t: 60, kind: 'per100g' },
  { stage: 3, d: 1280, t: 60, kind: 'per10cm' },
];

const BILLS: readonly number[] = [500, 1000, 2000];
const DOZEN_M: readonly number[] = [5, 7, 8, 9, 15, 18, 20, 30];
const PACK_G: readonly number[] = [200, 250, 400, 500];
/** The price of 100 g or 10 cm: 0,75; 1,5; 2,5; 3,5; 4,5 руб. */
const STEP_P: readonly Rational[] = [ratOfDec(75, 2), ratOfDec(15, 1), ratOfDec(25, 1), ratOfDec(35, 1), ratOfDec(45, 1)];

type CountSay = (n: number, u: number) => string;

const COST_SAY: readonly CountSay[] = [
  (n, u) => `Сколько нужно заплатить за ${count(n, NOUN.notebook)} по ${rub(u)}?`,
  (n, u) => `В столовой взяли ${count(n, NOUN.pie)} по ${rub(u)} Сколько стоит вся покупка?`,
  (n, u) => `Для кружка рисования купили ${count(n, NOUN.brush)}, каждую по ${rub(u)} Сколько заплатили за всё?`,
];

const CHANGE_SAY: readonly ((n: number, u: number, B: number) => string)[] = [
  (n, u, B) => `Купили ${count(n, NOUN.notepad)} по ${rub(u)} Сколько сдачи дадут с ${rub(B)}?`,
  (n, u, B) => `Билет на автобус стоит ${rub(u)} За ${count(n, NOUN.ticket)} дали ${rub(B)} Сколько сдачи должны вернуть?`,
  (n, u, B) => `В аптеке взяли ${count(n, NOUN.bandage)} бинта по ${rub(u)} и заплатили купюрой в ${rub(B)} Сколько сдачи получили?`,
];

const DOZEN_SAY: readonly ((C: number, m: number) => string)[] = [
  (C, m) => `Дюжина карандашей стоит ${rub(C)} Сколько стоят ${count(m, NOUN.pencil)}?`,
  (C, m) => `В пачке дюжина конвертов, пачка стоит ${rub(C)} Сколько стоят ${count(m, NOUN.envelope)}?`,
  (C, m) => `Пуговицы продают по ${rub(C)} за дюжину. Сколько стоят ${count(m, NOUN.button)} по той же цене?`,
];

/** A pack of g grams at c rubles: the wording, and the pack as a counted noun of the solution. */
interface PackSay {
  say: (g: number, c: number, S: number) => string;
  pack: Noun;
}

const PACKS_SAY: readonly PackSay[] = [
  {
    say: (g, c, S) => `Пакет крупы весит ${String(g)} г и стоит ${rub(c)} На ${rub(S)} купили несколько таких пакетов. Сколько килограммов крупы купили?`,
    pack: NOUN.bag,
  },
  {
    say: (g, c, S) => `За ${rub(S)} купили несколько пачек гороха по ${rub(c)} В каждой пачке ${String(g)} г. Сколько килограммов гороха купили?`,
    pack: NOUN.pack,
  },
  {
    say: (g, c, S) => `Овсяные хлопья продают в коробках по ${String(g)} г, коробка стоит ${rub(c)} На ${rub(S)} купили несколько коробок. Сколько килограммов хлопьев купили?`,
    pack: NOUN.box,
  },
];

const PER_KG_SAY: readonly { say: (g: number, c: number) => string; pack: Noun }[] = [
  { say: (g, c) => `В пачке ${String(g)} г соды, пачка стоит ${rub(c)} Сколько стоит килограмм соды?`, pack: NOUN.pack },
  { say: (g, c) => `Макароны продают пачками по ${String(g)} г, пачка стоит ${rub(c)} Сколько стоит килограмм этих макарон?`, pack: NOUN.pack },
  { say: (g, c) => `Гречку фасуют в пакеты по ${String(g)} г, пакет стоит ${rub(c)} Какова цена килограмма такой гречки?`, pack: NOUN.bag },
];

type StepSay = (p: string, S: number) => string;

const PER_100G_SAY: readonly StepSay[] = [
  (p, S) => `Морковь продают по ${p} руб. за 100 г. На сколько килограммов моркови хватит ${rub(S)}?`,
  (p, S) => `Сто граммов картофеля стоят ${p} руб. Сколько килограммов картофеля можно купить на ${rub(S)}?`,
  (p, S) => `Капуста на рынке стоит ${p} руб. за 100 г. Сколько килограммов капусты купили на ${rub(S)}?`,
];

const PER_10CM_SAY: readonly StepSay[] = [
  (p, S) => `Ленту продают по ${p} руб. за 10 см. Сколько метров ленты можно купить на ${rub(S)}?`,
  (p, S) => `Десять сантиметров тесьмы стоят ${p} руб. Сколько метров тесьмы купили на ${rub(S)}?`,
  (p, S) => `Шнур стоит ${p} руб. за 10 см. На сколько метров шнура хватит ${rub(S)}?`,
];

/** Stage 3: what ten steps of the price make, and the unit of the answer. */
const STEP_KINDS: Readonly<Record<'per100g' | 'per10cm', { say: readonly StepSay[]; unit: string; whole: string }>> = {
  per100g: { say: PER_100G_SAY, unit: 'кг', whole: 'Килограмм — это 10 раз по 100 г' },
  per10cm: { say: PER_10CM_SAY, unit: 'м', whole: 'Метр — это 10 раз по 10 см' },
};

function priceKind(rng: Rng, kind: PriceKind): Built | null {
  switch (kind) {
    case 'cost':
    case 'change': {
      const [u, n] = [rng.int(12, 95), rng.int(3, 12)];
      const x = u * n;
      const pay = `${show(u)} × ${show(n)} = ${rub(x)}`;
      if (kind === 'cost') {
        const { wrap, say } = wording(rng, COST_SAY);
        return { wrap, text: say(n, u), answer: numberAnswer(rat(x), { unitLabel: 'руб.' }), steps: [pay], params: { u, n } };
      }
      // B is drawn among the bills above the cost: 2000 always is.
      const B = rng.pick(BILLS.filter((b) => b > x));
      const { wrap, say } = wording(rng, CHANGE_SAY);
      return { wrap, text: say(n, u, B), answer: numberAnswer(rat(B - x), { unitLabel: 'руб.' }), steps: [pay, `${show(B)} − ${show(x)} = ${rub(B - x)}`], params: { u, n, B } };
    }
    case 'dozen': {
      const [u, m] = [rng.int(3, 40), rng.pick(DOZEN_M)];
      const C = 12 * u;
      const { wrap, say } = wording(rng, DOZEN_SAY);
      const steps = [`Одна штука: ${show(C)} : 12 = ${rub(u)}`, `${show(u)} × ${show(m)} = ${rub(u * m)}`];
      return { wrap, text: say(C, m), answer: numberAnswer(rat(u * m), { unitLabel: 'руб.' }), steps, params: { C, m } };
    }
    case 'packs': {
      const [g, c, k] = [rng.pick(PACK_G), rng.int(8, 60), rng.int(2, 20)];
      if ((k * g) % 100 !== 0) return null;
      const S = c * k;
      const kg = rat(k * g, 1000);
      const { wrap, say } = wording(rng, PACKS_SAY);
      const steps = [`Купили ${show(S)} : ${show(c)} = ${count(k, say.pack)}.`, `${show(k)} × ${show(g)} г = ${show(k * g)} г = ${show(kg)} кг.`];
      return { wrap, text: say.say(g, c, S), answer: numberAnswer(kg, { unitLabel: 'кг' }), steps, params: { g, c, S } };
    }
    case 'perKg': {
      const [g, c] = [rng.pick(PACK_G), rng.int(8, 60)];
      if ((c * 1000) % g !== 0) return null;
      const packs = rat(1000, g);
      const price = ratMul(rat(c), packs);
      const { wrap, say } = wording(rng, PER_KG_SAY);
      const steps = [`Килограмм — это 1000 г: 1000 : ${show(g)} = ${count(packs, say.pack)}.`, `${show(c)} × ${show(packs)} = ${rub(price)}`];
      return { wrap, text: say.say(g, c), answer: numberAnswer(price, { unitLabel: 'руб.' }), steps, params: { g, c } };
    }
    default: {
      const [p, q] = [rng.pick(STEP_P), rng.int(2, 40)];
      const P = ratMul(p, rat(10));
      const S = ratMul(P, rat(q));
      if (S.d !== 1) return null;
      const step = STEP_KINDS[kind];
      const { wrap, say } = wording(rng, step.say);
      const steps = [`${step.whole}: ${show(p)} × 10 = ${rub(P)}`, `${show(S)} : ${show(P)} = ${show(q)}.`];
      return { wrap, text: say(show(p), S.n), answer: numberAnswer(rat(q), { unitLabel: step.unit }), steps, params: { p: toNumber(p), S: S.n } };
    }
  }
}

function priceBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(PRICE_ROWS, targetD, rng);
  const built = priceKind(rng, row.kind);
  return built === null ? null : draftOf(row, built);
}

// ---------------------------------------------------------------------------------------------------------------
// t_profitcount — the profit per item, and the number of items from the profit per item

type ProfitCountKind = 'perItem' | 'items';

const PROFIT_COUNT_ROWS: readonly Row<ProfitCountKind>[] = [
  { stage: 0, d: 950, t: 40, kind: 'perItem' },
  { stage: 1, d: 1000, t: 45, kind: 'items' },
];

const GAINS: readonly number[] = [5, 10, 15, 20, 25, 40];

type TradeSay = (x: number, A: number, B: number) => string;

/** x is the number of items. */
const PER_ITEM_SAY: readonly TradeSay[] = [
  (n, A, B) => `Магазин купил ${count(n, NOUN.roll)} бумажных полотенец за ${rub(A)} и продал все за ${rub(B)} Сколько рублей он заработал на каждом рулоне?`,
  (n, A, B) => `Фермер вырастил ${count(n, NOUN.sapling)}, потратив ${rub(A)}, и продал все за ${rub(B)} Сколько рублей прибыли принёс каждый саженец?`,
  (n, A, B) => `Ателье сшило ${count(n, NOUN.apron)}, потратив на ткань ${rub(A)} Все фартуки продали за ${rub(B)} Сколько рублей прибыли дал каждый фартук?`,
];

/** x is the profit per item. */
const ITEMS_SAY: readonly TradeSay[] = [
  (g, A, B) => `Мастерская продаёт рамки на ${rub(g)} дороже, чем покупает. Продав всю партию, она выручила ${rub(B)}, а потратила на неё ${rub(A)} Сколько рамок было в партии?`,
  (g, A, B) => `Киоск получает с каждого журнала ${rub(g)} прибыли. За партию журналов он заплатил ${rub(A)}, а продал её всю за ${rub(B)} Сколько журналов было в партии?`,
  (g, A, B) => `Продавец мороженого берёт за порцию на ${rub(g)} больше, чем платит сам. Мороженое он закупил на ${rub(A)}, а продал всё за ${rub(B)} Сколько порций он продал?`,
];

function profitCountBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(PROFIT_COUNT_ROWS, targetD, rng);
  const [c, n, g] = [5 * rng.int(4, 40), rng.int(12, 90), rng.pick(GAINS)];
  const A = n * c;
  const B = A + g * n;
  const x = B - A;
  const perItem = row.kind === 'perItem';
  const { wrap, say } = wording(rng, perItem ? PER_ITEM_SAY : ITEMS_SAY);
  const [by, answer] = perItem ? [n, numberAnswer(rat(g), { unitLabel: 'руб.' })] : [g, numberAnswer(rat(n))];
  const steps = [`Вся прибыль: ${show(B)} − ${show(A)} = ${rub(x)}`, `${show(x)} : ${show(by)} = ${show(x / by)}.`];
  const params = perItem ? { n, A, B } : { g, A, B };
  return draftOf(row, { wrap, text: say(by, A, B), answer, steps, params });
}

// ---------------------------------------------------------------------------------------------------------------
// t_margin — the price of the items left after a loss, for a revenue above the cost

const MARGIN_ROW: Row<'margin'> = { stage: 0, d: 1450, t: 90, kind: 'margin' };
/** The highest resale price of a tulip (wording 1), руб. */
const TULIP_MAX = 300;

/** m of the table with its preposition, as it is said before «больше» («на четверть», «в полтора раза»), and its share of the cost. */
const MARKUPS: readonly { say: string; share: Rational }[] = [
  { say: 'на четверть', share: rat(1, 4) },
  { say: 'в полтора раза', share: rat(1, 2) },
  { say: 'на 20 %', share: rat(1, 5) },
  { say: 'на 25 %', share: rat(1, 4) },
  { say: 'на 50 %', share: rat(1, 2) },
];

/**
 * The three wordings of the spec. The goods are counted in the accusative after «купил», «закупил» and «продать»
 * («21 коробку», «21 тюльпан»): `say` gets them counted. The verb after «{s} из них» agrees with s («1 из них завял»,
 * «3 из них завяли»).
 */
interface MarginSay {
  say: (goods: string, C: number, s: number, m: string) => string;
  goods: Noun;
}

const MARGIN_SAY: readonly MarginSay[] = [
  {
    say: (goods, C, s, m) =>
      `Магазин купил ${goods} печенья за ${rub(C)}; ${String(s)} из них пришлось списать. По какой цене продавать каждую из остальных, чтобы выручить ${m} больше, чем потрачено?`,
    goods: NOUN.boxAcc,
  },
  {
    say: (goods, C, s, m) =>
      `Цветочный киоск купил ${goods} за ${rub(C)}; ${String(s)} из них ${s === 1 ? 'завял' : 'завяли'}. По какой цене продавать каждый из остальных, чтобы выручить ${m} больше, чем потрачено?`,
    goods: NOUN.tulip,
  },
  {
    say: (goods, C, s, m) =>
      `Овощной ларёк закупил ${goods}, заплатив за них ${rub(C)}; ${String(s)} из них ${s === 1 ? 'оказался битым' : 'оказались битыми'}. По какой цене продавать каждый из остальных, чтобы выручить ${m} больше, чем заплачено?`,
    goods: NOUN.melon,
  },
];

function marginBuild(rng: Rng): TaskDraft | null {
  const [n, s, C, markup] = [rng.int(8, 24), rng.int(1, 4), 60 * rng.int(4, 50), rng.pick(MARKUPS)];
  const extra = ratMul(rat(C), markup.share);
  const R = ratAdd(rat(C), extra);
  const price = ratDiv(R, rat(n - s));
  // At most one decimal place: ten times the price is whole.
  if (ratMul(price, rat(10)).d !== 1) return null;
  const { wrap, say } = wording(rng, MARGIN_SAY);
  // A tulip is not resold for more than 300 руб.: such a task is rejected, never repaired.
  if (wrap === 1 && ratCmp(price, rat(TULIP_MAX)) > 0) return null;
  const steps = [
    `Нужно выручить ${show(C)} + ${show(extra)} = ${rub(R)}`,
    `Продать можно ${show(n)} − ${show(s)} = ${count(n - s, say.goods)}.`,
    `${show(R)} : ${show(n - s)} = ${rub(price)}`,
  ];
  return draftOf(MARGIN_ROW, { wrap, text: say.say(count(n, say.goods), C, s, markup.say), answer: numberAnswer(price, { unitLabel: 'руб.' }), steps, params: { n, s, C, m: markup.say } });
}

// ---------------------------------------------------------------------------------------------------------------
// t_profitpct — the profit in percent of the purchase price, and the purchase price from the sale and its percent

type ProfitPctKind = 'percent' | 'purchase';

const PROFIT_PCT_ROWS: readonly Row<ProfitPctKind>[] = [
  { stage: 0, d: 1150, t: 45, kind: 'percent' },
  { stage: 1, d: 1320, t: 60, kind: 'purchase' },
];

/** The item, one of five: the nominative for params, the accusative after a verb, the plural (a shop buys many), the pronoun for it. */
interface Item {
  name: string;
  acc: string;
  many: string;
  it: string;
}

const ITEMS: readonly Item[] = [
  { name: 'книга', acc: 'книгу', many: 'книги', it: 'её' },
  { name: 'зонт', acc: 'зонт', many: 'зонты', it: 'его' },
  { name: 'чайник', acc: 'чайник', many: 'чайники', it: 'его' },
  { name: 'рюкзак', acc: 'рюкзак', many: 'рюкзаки', it: 'его' },
  { name: 'настольная игра', acc: 'настольную игру', many: 'настольные игры', it: 'её' },
];

const PERCENT_P: readonly number[] = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75];
const PURCHASE_P: readonly number[] = [10, 20, 25, 50];

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const PERCENT_SAY: readonly ((x: Item, A: number, B: number) => string)[] = [
  (x, A, B) => `${capital(x.acc)} купили за ${rub(A)} и продали за ${rub(B)} Сколько процентов от закупочной цены составила прибыль?`,
  (x, A, B) => `Магазин закупает ${x.many} по ${rub(A)} за штуку, а продаёт по ${rub(B)} Какую прибыль в процентах от закупочной цены получает магазин?`,
  (x, A, B) => `За ${x.acc} заплатили ${rub(A)}, а потом продали ${x.it} за ${rub(B)} На сколько процентов от закупочной цены выросла цена?`,
];

const PURCHASE_SAY: readonly ((x: Item, B: number, p: number, profit: boolean) => string)[] = [
  (x, B, p, profit) => `${capital(x.acc)} продали за ${rub(B)} с ${profit ? 'прибылью' : 'убытком'} ${String(p)} % от закупочной цены. За сколько ${x.it} купили?`,
  (x, B, p, profit) =>
    `Магазин продал ${x.acc} за ${rub(B)} ${profit ? 'Прибыль составила' : 'Убыток составил'} ${String(p)} % от закупочной цены. Какой была закупочная цена?`,
  (x, B, p, profit) => `Продавец купил ${x.acc} и перепродал за ${rub(B)}, ${profit ? 'заработав' : 'потеряв'} ${String(p)} % от закупочной цены. За сколько он ${x.it} купил?`,
];

function profitPctBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(PROFIT_PCT_ROWS, targetD, rng);
  const [A, item] = [20 * rng.int(5, 100), rng.pick(ITEMS)];
  if (row.kind === 'percent') {
    const p = rng.pick(PERCENT_P);
    const B = (A * (100 + p)) / 100;
    const { wrap, say } = wording(rng, PERCENT_SAY);
    const steps = [`Прибыль: ${show(B)} − ${show(A)} = ${rub(B - A)}`, `${show(B - A)} : ${show(A)} = ${show(rat(p, 100))} = ${show(p)} %.`];
    return draftOf(row, { wrap, text: say(item, A, B), answer: numberAnswer(rat(p), { unitLabel: '%' }), steps, params: { A, B, item: item.name } });
  }
  const [p, profit] = [rng.pick(PURCHASE_P), rng.int(0, 1) === 1];
  const share = profit ? 100 + p : 100 - p;
  const B = (A * share) / 100;
  const { wrap, say } = wording(rng, PURCHASE_SAY);
  const steps = [`Цена продажи — это ${show(share)} % закупочной.`, `${show(share)} % — это ${show(B)}, значит 1 % — ${show(rat(B, share))}, а вся цена — ${rub(A)}`];
  const params = { B, p, sign: profit ? 'profit' : 'loss', item: item.name };
  return draftOf(row, { wrap, text: say(item, B, p, profit), answer: numberAnswer(rat(A), { unitLabel: 'руб.' }), steps, params });
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  t_price: definition(
    't_price',
    { title: 'цена и количество', tipName: 'на цену и количество', advice: 'Приведи всё к одной единице: к штуке или к килограмму.', lesson: null, dMin: 850, dMax: 1280 },
    priceBuild,
  ),
  t_profitcount: definition(
    't_profitcount',
    { title: 'прибыль с одной вещи', tipName: 'на прибыль с одной вещи', advice: 'Сначала найди всю прибыль: выручка минус затраты.', lesson: null, dMin: 950, dMax: 1000 },
    profitCountBuild,
  ),
  t_margin: definition(
    't_margin',
    {
      title: 'прибыль с потерями',
      tipName: 'на прибыль с потерями',
      advice: 'Затраты считай по всем вещам, а выручку — только по тем, что продаются.',
      lesson: null,
      dMin: 1450,
      dMax: 1450,
    },
    marginBuild,
  ),
  t_profitpct: definition(
    't_profitpct',
    {
      title: 'прибыль в процентах',
      tipName: 'на прибыль в процентах',
      advice: 'Процент прибыли считают от закупочной цены, а не от цены продажи.',
      lesson: 'reverse_percent',
      dMin: 1150,
      dMax: 1320,
    },
    profitPctBuild,
  ),
} satisfies Record<'t_price' | 't_profitcount' | 't_margin' | 't_profitpct', PatternDef>;
