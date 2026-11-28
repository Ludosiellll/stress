/**
 * «Проценты и дроби» (spec §2.9): the price kinds — a discount or a markup, the price before a change, two changes in a
 * row, and what is left in percent. Every task is a text (Р20: the words in `prompt.text`, no monospace lines); a price
 * is answered in «руб.», a number of percents in «%». A fractional percent is solved through its share: 12,5 % is 1/8.
 */
import type { Rng } from '../../engine/rng';
import { MINUS } from '../../engine/text';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratAdd, ratDiv, ratEq, ratMul, ratSub } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';

const SECOND = 1000;
const ONE = rat(1);
const HUNDRED = rat(100);

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

/** What a stage builds: the text, the answer, the solution lines before the answer line, the params. */
interface Built {
  text: string;
  answer: AnswerSpec;
  steps: readonly string[];
  params: Readonly<Record<string, number | string>>;
}

function draftOf(row: Row, b: Built): TaskDraft {
  return {
    difficulty: row.d,
    prompt: textPrompt(b.text),
    answer: b.answer,
    solution: [...b.steps, answerLine(b.answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...b.params, stage: row.stage },
  };
}

/** A number in Russian notation by fmt's default form: «2,5», «12 500», «33 1/3». */
const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);

/** The JS number of an exact value, for params: whole by the tables here, and the tests check that it is. */
const toNumber = (r: Rational): number => r.n / r.d;

/** A common fraction whatever its decimal: «7/8». */
const fraction = (r: Rational): string => fmt(r, 'fraction');

/** p % as a part of the whole: 25 → 1/4, 12,5 → 1/8, 33 1/3 → 1/3. */
const shareOf = (p: Rational): Rational => ratDiv(p, HUNDRED);

const rubles = (value: Rational): AnswerSpec => numberAnswer(value, { unitLabel: 'руб.' });

/** Equally likely true or false. */
const coin = (rng: Rng): boolean => rng.int(0, 1) === 1;

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'percent', ...names, source: 'generator', build };
}

/** A percent of the table with the step of the price drawn as step · m, m from the bounds. */
interface PriceVariant {
  p: Rational;
  step: number;
  m: readonly [number, number];
}

const variants = (ps: readonly Rational[], step: number, m: readonly [number, number]): PriceVariant[] => ps.map((p) => ({ p, step, m }));

// ---------------------------------------------------------------------------------------------------------------
// p_discount — «Цена {товара} — {X} руб. Сколько {он｜она} будет стоить после {скидки｜наценки} {p} %?»

type Gender = 'm' | 'f' | 'n';

/** A thing for the home in the nominative and the genitive, with its gender. */
interface Good {
  nom: string;
  gen: string;
  gender: Gender;
}

/** Cheap things for the home (§2.9: at least five), three of each gender. */
const GOODS: readonly Good[] = [
  { nom: 'чайник', gen: 'чайника', gender: 'm' },
  { nom: 'лампа', gen: 'лампы', gender: 'f' },
  { nom: 'рюкзак', gen: 'рюкзака', gender: 'm' },
  { nom: 'кресло', gen: 'кресла', gender: 'n' },
  { nom: 'куртка', gen: 'куртки', gender: 'f' },
  { nom: 'утюг', gen: 'утюга', gender: 'm' },
  { nom: 'сковорода', gen: 'сковороды', gender: 'f' },
  { nom: 'одеяло', gen: 'одеяла', gender: 'n' },
  { nom: 'зеркало', gen: 'зеркала', gender: 'n' },
];

/** The words that follow the gender: «он стоил», «она стоила», «оно стоило»; «его», «её». */
const BY_GENDER: Readonly<Record<Gender, { he: string; him: string; past: string }>> = {
  m: { he: 'он', him: 'его', past: '' },
  f: { he: 'она', him: 'её', past: 'а' },
  n: { he: 'оно', him: 'его', past: 'о' },
};

/** The three wordings (Р21): the spec's; a shop with its sale or its warehouse; a price that went down or up. */
const DISCOUNT_WRAPS: readonly ((good: Good, x: string, p: string, down: boolean) => string)[] = [
  (good, x, p, down) => `Цена ${good.gen} — ${x} руб. Сколько ${BY_GENDER[good.gender].he} будет стоить после ${down ? 'скидки' : 'наценки'} ${p} %?`,
  (good, x, p, down) => {
    const { he, him } = BY_GENDER[good.gender];
    return down
      ? `В магазине ${good.nom} стоит ${x} руб. На распродаже ${him} продают со скидкой ${p} %. Сколько ${he} стоит со скидкой?`
      : `На складе ${good.nom} стоит ${x} руб. Магазин продаёт ${him} с наценкой ${p} %. Сколько ${he} стоит в магазине?`;
  },
  (good, x, p, down) => {
    const { he, past } = BY_GENDER[good.gender];
    const name = good.nom.charAt(0).toUpperCase() + good.nom.slice(1);
    return `${name} стоил${past} ${x} руб., а потом ${down ? 'подешевел' : 'подорожал'}${past} на ${p} %. Сколько ${he} стоит теперь?`;
  },
];

interface DiscountRow extends Row {
  variants: readonly PriceVariant[];
}

const DISCOUNT_ROWS: readonly DiscountRow[] = [
  { stage: 0, d: 1050, t: 40, variants: variants([10, 20, 25, 50].map((p) => rat(p)), 20, [5, 250]) },
  { stage: 1, d: 1150, t: 45, variants: variants([5, 15, 30, 40, 75].map((p) => rat(p)), 20, [5, 250]) },
  {
    stage: 2,
    d: 1250,
    t: 45,
    variants: [...variants([rat(25, 2), rat(75, 2)], 8, [10, 500]), ...variants([rat(5, 2)], 40, [2, 100]), ...variants([rat(100, 3), rat(200, 3)], 3, [30, 600])],
  },
];

/**
 * The part of the price through its share, so that the line says how it is found: «25 % — это 1/4 цены: 1840 : 4 =
 * 460.», «15 % — это 3/20 цены: 520 : 20 × 3 = 78.», «12,5 % — это 1/8 цены: 1840 : 8 = 230.»
 */
function partLine(p: Rational, X: number, d: Rational): string {
  const share = shareOf(p);
  const times = share.n === 1 ? '' : ` × ${show(share.n)}`;
  return `${show(p)} % — это ${fraction(share)} цены: ${show(X)} : ${show(share.d)}${times} = ${show(d)}.`;
}

function discountBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(DISCOUNT_ROWS, targetD, rng);
  const { p, step, m } = rng.pick(row.variants);
  const X = step * rng.int(...m);
  const down = coin(rng);
  const wrap = rng.int(0, DISCOUNT_WRAPS.length - 1);
  const good = rng.pick(GOODS);
  const d = ratMul(rat(X), shareOf(p));
  const price = down ? ratSub(rat(X), d) : ratAdd(rat(X), d);
  const text = (DISCOUNT_WRAPS[wrap] as (typeof DISCOUNT_WRAPS)[number])(good, show(X), show(p), down);
  const steps = [partLine(p, X, d), `${show(X)} ${down ? MINUS : '+'} ${show(d)} = ${show(price)}.`];
  return draftOf(row, { text, answer: rubles(price), steps, params: { kind: down ? 'discount' : 'markup', wrap, good: good.nom, X, p: show(p) } });
}

// ---------------------------------------------------------------------------------------------------------------
// p_reverse — «После {скидки｜повышения на} {p} % товар стоит {Y} руб. Сколько он стоил до этого?»

interface ReverseRow extends Row {
  /** The percents of a discount and of a rise. */
  down: readonly PriceVariant[];
  up: readonly PriceVariant[];
}

const THIRD_AND_EIGHTH: readonly PriceVariant[] = [...variants([rat(25, 2)], 8, [10, 300]), ...variants([rat(100, 3)], 3, [30, 600])];

const REVERSE_ROWS: readonly ReverseRow[] = [
  { stage: 0, d: 1300, t: 50, down: variants([10, 20, 25, 50, 75].map((p) => rat(p)), 20, [5, 200]), up: variants([10, 20, 25, 50, 100].map((p) => rat(p)), 20, [5, 200]) },
  { stage: 1, d: 1380, t: 50, down: THIRD_AND_EIGHTH, up: THIRD_AND_EIGHTH },
];

/**
 * «После скидки 25 % осталось 75 % цены.», «75 % — это 1350, значит 1 % — 18, а вся цена — 1800.» and the same for a
 * rise; a fractional p through the share: «осталось 7/8 цены», «цена — это 4/3 прежней».
 */
function reverseSteps(p: Rational, down: boolean, Y: Rational, X: number): string[] {
  if (p.d === 1) {
    const left = down ? ratSub(HUNDRED, p) : ratAdd(HUNDRED, p);
    const one = `${show(left)} % — это ${show(Y)}, значит 1 % — ${show(ratDiv(Y, left))}`;
    return down
      ? [`После скидки ${show(p)} % осталось ${show(left)} % цены.`, `${one}, а вся цена — ${show(X)}.`]
      : [`После повышения на ${show(p)} % цена — это ${show(left)} % прежней.`, `${one}, а прежняя цена — ${show(X)}.`];
  }
  const part = down ? ratSub(ONE, shareOf(p)) : ratAdd(ONE, shareOf(p));
  const one = `значит 1/${show(part.d)} — ${show(ratDiv(Y, rat(part.n)))}`;
  return down
    ? [`После скидки ${show(p)} % осталось ${fraction(part)} цены.`, `${fraction(part)} цены — это ${show(Y)}, ${one}, а вся цена — ${show(X)}.`]
    : [`После повышения на ${show(p)} % цена — это ${fraction(part)} прежней.`, `${fraction(part)} прежней цены — это ${show(Y)}, ${one}, а прежняя цена — ${show(X)}.`];
}

function reverseBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(REVERSE_ROWS, targetD, rng);
  const down = coin(rng);
  const { p, step, m } = rng.pick(down ? row.down : row.up);
  const X = step * rng.int(...m);
  // Whole rubles by the table (X is a multiple of the share's denominator); params carry the exact value all the same.
  const Y = ratMul(rat(X), down ? ratSub(ONE, shareOf(p)) : ratAdd(ONE, shareOf(p)));
  const text = `После ${down ? 'скидки' : 'повышения на'} ${show(p)} % товар стоит ${show(Y)} руб. Сколько он стоил до этого?`;
  return draftOf(row, { text, answer: rubles(rat(X)), steps: reverseSteps(p, down, Y, X), params: { kind: down ? 'discount' : 'increase', p: show(p), Y: toNumber(Y) } });
}

// ---------------------------------------------------------------------------------------------------------------
// p_twice — «Цену повысили на {p} %, потом снизили на {q} %.»; in half of the tasks the other way round

/** The pairs of §2.9: a rise of p %, a fall of q %; the total does not depend on their order. */
const PAIRS: readonly (readonly [number, number])[] = [
  [20, 20],
  [10, 10],
  [50, 50],
  [25, 25],
  [50, 20],
  [20, 50],
  [60, 25],
  [50, 40],
  [10, 20],
  [25, 40],
  [40, 25],
];

const TWICE_ROWS: readonly Row[] = [
  { stage: 0, d: 1350, t: 50 },
  { stage: 1, d: 1400, t: 60 },
];

/** One change of the two: its sign as shown («+20», «−20») and what it does to a value. */
interface Change {
  sign: string;
  apply: (value: Rational) => Rational;
  /** The change itself, taken from the value it starts from. */
  delta: (value: Rational) => Rational;
}

const changeOf = (pct: number, up: boolean): Change => ({
  sign: `${up ? '+' : MINUS}${show(pct)}`,
  apply: (value) => ratMul(value, up ? ratAdd(ONE, shareOf(rat(pct))) : ratSub(ONE, shareOf(rat(pct)))),
  delta: (value) => ratMul(value, shareOf(rat(pct))),
});

function twiceBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(TWICE_ROWS, targetD, rng);
  const [p, q] = rng.pick(PAIRS);
  const upFirst = coin(rng);
  const [rise, fall] = [changeOf(p, true), changeOf(q, false)];
  const [first, second] = upFirst ? [rise, fall] : [fall, rise];
  const middle = first.apply(HUNDRED);
  const total = second.apply(middle);
  const order = upFirst ? `повысили на ${show(p)} %, потом снизили на ${show(q)} %` : `снизили на ${show(q)} %, потом повысили на ${show(p)} %`;
  const steps = [
    `Пусть было 100. После ${first.sign} % стало ${show(middle)}.`,
    `${second.sign} % считаем уже от ${show(middle)}: это ${show(second.delta(middle))}. Получилось ${show(total)}.`,
  ];
  const params = { first: upFirst ? 'up' : 'down', p, q };
  if (row.stage === 0) {
    const text = `Цену ${order}. Сколько процентов от начальной цены составляет новая?`;
    return draftOf(row, { text, answer: numberAnswer(total, { unitLabel: '%' }), steps, params: { kind: 'percent', ...params } });
  }
  const X = 400 * rng.int(1, 25);
  const price = ratMul(rat(X), shareOf(total));
  const text = `Товар стоил ${show(X)} руб. Цену ${order}. Сколько он стоит теперь?`;
  return draftOf(row, { text, answer: rubles(price), steps: [...steps, `${show(total)} % от ${show(X)} — это ${show(price)} руб.`], params: { kind: 'rubles', ...params, X } });
}

// ---------------------------------------------------------------------------------------------------------------
// p_rest — «Израсходовали {a/b} запаса и ещё {c/d} запаса. Сколько процентов запаса осталось?»

const REST_ROW: Row = { stage: 0, d: 1300, t: 50 };
const REST_FRACTIONS: readonly Rational[] = [rat(1, 2), rat(1, 4), rat(1, 5), rat(2, 5), rat(3, 5), rat(1, 10), rat(3, 10), rat(1, 8), rat(3, 8), rat(1, 20)];
const REST_PERCENTS: readonly number[] = [10, 20, 25, 30, 40, 50];

/** The spec's three wordings, each with the word of its solution: spent, walked, read. */
const REST_WRAPS: readonly { text: (a: string, c: string) => string; done: string }[] = [
  { text: (a, c) => `Израсходовали ${a} запаса и ещё ${c} запаса. Сколько процентов запаса осталось?`, done: 'Израсходовано' },
  { text: (a, c) => `До обеда турист прошёл ${a} маршрута, после обеда — ещё ${c} маршрута. Сколько процентов маршрута ему осталось?`, done: 'Пройдено' },
  { text: (a, c) => `В первый день прочитали ${a} книги, во второй — ${c} книги. Сколько процентов книги осталось прочитать?`, done: 'Прочитано' },
];

/** Two different shares that make less than the whole; the first is given in percent in half of the tasks. */
function restBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage([REST_ROW], targetD, rng);
  const wrap = rng.int(0, REST_WRAPS.length - 1);
  const percentFirst = coin(rng);
  const first = percentFirst ? shareOf(rat(rng.pick(REST_PERCENTS))) : rng.pick(REST_FRACTIONS);
  const second = rng.pick(REST_FRACTIONS);
  const used = ratAdd(first, second);
  if (ratEq(first, second) || used.n >= used.d) return null;
  const [x, y] = [ratMul(first, HUNDRED), ratMul(second, HUNDRED)];
  const answer = numberAnswer(ratMul(ratSub(ONE, used), HUNDRED), { unitLabel: '%' });
  const { text, done } = REST_WRAPS[wrap] as (typeof REST_WRAPS)[number];
  const converted = `${fraction(second)} = ${show(y)} %.`;
  const steps = [percentFirst ? converted : `${fraction(first)} = ${show(x)} %, ${converted}`, `${done} ${show(ratAdd(x, y))} %, осталось ${show(ratSub(HUNDRED, ratAdd(x, y)))} %.`];
  const shares = percentFirst ? { kind: 'percent', p: toNumber(x) } : { kind: 'fractions', a: first.n, b: first.d };
  return draftOf(row, { text: text(percentFirst ? `${show(x)} %` : fraction(first), fraction(second)), answer, steps, params: { ...shares, wrap, c: second.n, d: second.d } });
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  p_discount: definition(
    'p_discount',
    { title: 'скидка и наценка', tipName: 'на скидку и наценку', advice: 'Сначала найди, сколько рублей составляет процент, потом вычти или прибавь.', lesson: null, dMin: 1050, dMax: 1250 },
    discountBuild,
  ),
  p_reverse: definition(
    'p_reverse',
    { title: 'обратный процент', tipName: 'на обратный процент', advice: 'Цена после скидки — это не 100 %: сначала найди, сколько процентов осталось.', lesson: 'reverse_percent', dMin: 1300, dMax: 1380 },
    reverseBuild,
  ),
  p_twice: definition(
    'p_twice',
    { title: 'два изменения цены подряд', tipName: 'на два процента подряд', advice: 'Второй процент считай уже от нового числа.', lesson: 'percent_change', dMin: 1350, dMax: 1400 },
    twiceBuild,
  ),
  p_rest: definition(
    'p_rest',
    { title: 'сколько процентов осталось', tipName: 'на остаток в процентах', advice: 'Переведи обе доли в проценты, сложи и вычти из 100.', lesson: null, dMin: 1300, dMax: 1300 },
    restBuild,
  ),
} satisfies Record<'p_discount' | 'p_reverse' | 'p_twice' | 'p_rest', PatternDef>;
