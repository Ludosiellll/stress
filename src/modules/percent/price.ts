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

/** A thing for the home in the nominative and the genitive, with its gender and the prices it is believable at. */
interface Good {
  nom: string;
  gen: string;
  gender: Gender;
  /** The lowest and the highest believable price, руб. */
  band: readonly [number, number];
}

/**
 * Cheap things for the home (§2.9: at least five; L-R44: each with its prices). Every price of the table, 80…5000 руб.,
 * has goods of all three genders.
 */
const GOODS: readonly Good[] = [
  { nom: 'кружка', gen: 'кружки', gender: 'f', band: [80, 800] },
  { nom: 'полотенце', gen: 'полотенца', gender: 'n', band: [80, 1500] },
  { nom: 'фонарик', gen: 'фонарика', gender: 'm', band: [80, 1500] },
  { nom: 'лампа', gen: 'лампы', gender: 'f', band: [300, 4000] },
  { nom: 'зеркало', gen: 'зеркала', gender: 'n', band: [300, 5000] },
  { nom: 'сковорода', gen: 'сковороды', gender: 'f', band: [400, 4000] },
  { nom: 'чайник', gen: 'чайника', gender: 'm', band: [600, 5000] },
  { nom: 'утюг', gen: 'утюга', gender: 'm', band: [800, 5000] },
  { nom: 'одеяло', gen: 'одеяла', gender: 'n', band: [800, 5000] },
  { nom: 'рюкзак', gen: 'рюкзака', gender: 'm', band: [800, 5000] },
  { nom: 'куртка', gen: 'куртки', gender: 'f', band: [2000, 5000] },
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
 * How the part d of the price is found, with the parts a person uses (L-R44). 5 % and 15 % through 10 % and its half:
 * «10 % — десятая часть: 520 : 10 = 52; 5 % — половина от 10 %: 52 : 2 = 26.», for 15 % then «15 % от 520 = 52 + 26 =
 * 78.»; every other percent through its share: «25 % — это 1/4 цены: 1840 : 4 = 460.», «12,5 % — это 1/8 цены: …».
 */
function partSteps(p: Rational, X: number, d: Rational): string[] {
  if (ratEq(p, rat(5)) || ratEq(p, rat(15))) {
    const tenth = ratDiv(rat(X), rat(10));
    const half = ratDiv(tenth, rat(2));
    const through = `10 % — десятая часть: ${show(X)} : 10 = ${show(tenth)}; 5 % — половина от 10 %: ${show(tenth)} : 2 = ${show(half)}.`;
    return ratEq(p, rat(5)) ? [through] : [through, `15 % от ${show(X)} = ${show(tenth)} + ${show(half)} = ${show(d)}.`];
  }
  const share = shareOf(p);
  const times = share.n === 1 ? '' : ` × ${show(share.n)}`;
  return [`${show(p)} % — это ${fraction(share)} цены: ${show(X)} : ${show(share.d)}${times} = ${show(d)}.`];
}

function discountBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(DISCOUNT_ROWS, targetD, rng);
  const { p, step, m } = rng.pick(row.variants);
  const X = step * rng.int(...m);
  const down = coin(rng);
  const wrap = rng.int(0, DISCOUNT_WRAPS.length - 1);
  // The good is drawn after the price, among those believable at it (L-R44): a draw, not a repair.
  const good = rng.pick(GOODS.filter(({ band }) => band[0] <= X && X <= band[1]));
  const d = ratMul(rat(X), shareOf(p));
  const price = down ? ratSub(rat(X), d) : ratAdd(rat(X), d);
  const text = (DISCOUNT_WRAPS[wrap] as (typeof DISCOUNT_WRAPS)[number])(good, show(X), show(p), down);
  const steps = [...partSteps(p, X, d), `${show(X)} ${down ? MINUS : '+'} ${show(d)} = ${show(price)}.`];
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
 * «После скидки 20 % осталось 80 % цены.», then through a convenient part of the old price, so that every number is
 * whole (L-R44): 10 % for p of 10, 20; 25 % for p of 25, 75; the half for p of 50 — «80 % — это 1152, значит 10 % —
 * 1152 : 8 = 144, а вся цена — 144 × 10 = 1440.», «150 % — это 4380, значит 50 % — 4380 : 3 = 1460, а прежняя цена —
 * 1460 × 2 = 2920.»; a discount of 75 % or 50 % leaves that part itself («25 % — это 505, а вся цена — 505 × 4 =
 * 2020.»), a rise of 100 % doubles the price («200 % — это 5800, а прежняя цена — 5800 : 2 = 2900.»). A fractional p
 * through the share: «7/8 цены — это 763, значит 1/8 — 763 : 7 = 109, а вся цена — 109 × 8 = 872.»
 */
function reverseSteps(p: Rational, down: boolean, Y: Rational, X: number): string[] {
  const whole = down ? 'а вся цена' : 'а прежняя цена';
  if (p.d === 1) {
    const left = down ? ratSub(HUNDRED, p) : ratAdd(HUNDRED, p);
    const first = down ? `После скидки ${show(p)} % осталось ${show(left)} % цены.` : `После повышения на ${show(p)} % цена — это ${show(left)} % прежней.`;
    const s = p.n === 50 ? 50 : p.n % 50 === 25 ? 25 : 10;
    const times = ratDiv(HUNDRED, rat(s));
    if (left.n === s) return [first, `${show(left)} % — это ${show(Y)}, ${whole} — ${show(Y)} × ${show(times)} = ${show(X)}.`];
    if (left.n === 200) return [first, `${show(left)} % — это ${show(Y)}, ${whole} — ${show(Y)} : 2 = ${show(X)}.`];
    const k = ratDiv(left, rat(s));
    const part = ratDiv(Y, k);
    return [first, `${show(left)} % — это ${show(Y)}, значит ${show(s)} % — ${show(Y)} : ${show(k)} = ${show(part)}, ${whole} — ${show(part)} × ${show(times)} = ${show(X)}.`];
  }
  const part = down ? ratSub(ONE, shareOf(p)) : ratAdd(ONE, shareOf(p));
  const one = ratDiv(Y, rat(part.n));
  const rest = `значит 1/${show(part.d)} — ${show(Y)} : ${show(part.n)} = ${show(one)}, ${whole} — ${show(one)} × ${show(part.d)} = ${show(X)}.`;
  return down
    ? [`После скидки ${show(p)} % осталось ${fraction(part)} цены.`, `${fraction(part)} цены — это ${show(Y)}, ${rest}`]
    : [`После повышения на ${show(p)} % цена — это ${fraction(part)} прежней.`, `${fraction(part)} прежней цены — это ${show(Y)}, ${rest}`];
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
  const onePercent = ratDiv(rat(X), HUNDRED);
  const last = `1 % от ${show(X)} — ${show(onePercent)}, а ${show(total)} % — ${show(onePercent)} × ${show(total)} = ${show(price)} руб.`;
  return draftOf(row, { text, answer: rubles(price), steps: [...steps, last], params: { kind: 'rubles', ...params, X } });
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
  const sum = ratAdd(x, y);
  const steps = [
    percentFirst ? converted : `${fraction(first)} = ${show(x)} %, ${converted}`,
    `${done} ${show(x)} + ${show(y)} = ${show(sum)} %, осталось 100 − ${show(sum)} = ${show(ratSub(HUNDRED, sum))} %.`,
  ];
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
