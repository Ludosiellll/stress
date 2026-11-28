/**
 * «Задачи» (spec §2.10): parts and shares (t_parts) and the proportional split (t_split). Every task is a sentence in
 * `text` (Р20); every stage has three wordings with different things in them, drawn by the rng (Р21). The solutions
 * follow the templates of §2.10, every «=» chain a true equality (L-R34). Every answer is a whole number.
 */
import type { Rng } from '../../engine/rng';
import { plural } from '../../engine/text';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { PatternDef, TaskDraft } from '../tasks/types';
import { UNITS, count, type Noun } from '../tasks/words';

const SECOND = 1000;
const WRAPS = 3;

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

/** What a stage builds: everything of the draft but the D and the time, which the row gives. */
interface Built {
  text: string;
  value: number;
  unit: string | null;
  /** The solution lines before the answer line. */
  steps: readonly string[];
  params: Readonly<Record<string, number | string>>;
}

function draftOf(row: Row, b: Built): TaskDraft {
  const answer = numberAnswer(rat(b.value), { unitLabel: b.unit });
  return {
    difficulty: row.d,
    prompt: textPrompt(b.text),
    answer,
    solution: [...b.steps, answerLine(answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...b.params, stage: row.stage },
  };
}

const show = (x: number): string => fmt(rat(x));
/** The value that ends a line, with its unit and one end mark: «12.», «12 кг.», «12 руб.» */
const end = (x: number, unit: string | null): string => (unit === null ? `${show(x)}.` : unit.endsWith('.') ? `${show(x)} ${unit}` : `${show(x)} ${unit}.`);

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'problems', ...names, source: 'generator', build };
}

const { part: PART, hour: HOUR } = UNITS;
const BOOK: Noun = { one: 'книга', few: 'книги', many: 'книг' };
const TIMES: Noun = { one: 'раз', few: 'раза', many: 'раз' };
const TREE: Noun = { one: 'дерево', few: 'дерева', many: 'деревьев' };
const TICKET: Noun = { one: 'билет', few: 'билета', many: 'билетов' };
const TONNE: Noun = { one: 'тонна', few: 'тонны', many: 'тонн' };
const STAMP: Noun = { one: 'марка', few: 'марки', many: 'марок' };
const NUT: Noun = { one: 'орех', few: 'ореха', many: 'орехов' };

// ---------------------------------------------------------------------------------------------------------------
// t_parts — parts and shares

const PARTS_ROWS: readonly Row[] = [
  { stage: 0, d: 1050, t: 45 },
  { stage: 1, d: 1100, t: 45 },
  { stage: 2, d: 1150, t: 50 },
  { stage: 3, d: 1280, t: 60 },
  { stage: 4, d: 1300, t: 60 },
];

/** «3 таких части», «5 таких частей». */
const suchParts = (k: number): string => `${String(k)} ${plural(k, 'такая часть', 'таких части', 'таких частей')}`;

/**
 * Stage 0, «в k раз больше» at a known sum: the text; the two things as the first solution line names them, the
 * smaller one first; the label of the bigger one in the last line.
 */
interface TimesWording {
  text: (N: number, k: number, big: boolean) => string;
  unit: string | null;
  small: string;
  big: string;
  bigLabel: string;
}

const TIMES_WORDINGS: readonly TimesWording[] = [
  {
    // L-R43: §2.10 put up to 280 books on one shelf; two bookcases hold 9…320 books.
    text: (N, k, big) =>
      `В двух шкафах ${count(N, BOOK)}, причём в маленьком их в ${count(k, TIMES)} меньше, чем в большом. Сколько книг в ${big ? 'большом' : 'маленьком'} шкафу?`,
    unit: null,
    small: 'В маленьком',
    big: 'в большом',
    bigLabel: 'В большом',
  },
  {
    // L-R43: §2.10's album at 3…40 руб.; an envelope is cheap by nature, a postcard costs 6…280 руб.
    text: (N, k, big) => `Конверт и открытка стоят вместе ${show(N)} руб.; конверт дешевле открытки в ${count(k, TIMES)}. Сколько стоит ${big ? 'открытка' : 'конверт'}?`,
    unit: 'руб.',
    small: 'Конверт',
    big: 'открытка',
    bigLabel: 'Открытка',
  },
  {
    text: (N, k, big) => `В саду ${count(N, TREE)}: яблони и груши, причём яблонь в ${count(k, TIMES)} больше, чем груш. Сколько в саду ${big ? 'яблонь' : 'груш'}?`,
    unit: null,
    small: 'Груши',
    big: 'яблони',
    bigLabel: 'Яблонь',
  },
];

/** Stage 0: N = x · (k + 1); the smaller is x, the bigger k · x. */
function times(rng: Rng): Built {
  const k = rng.int(2, 7);
  const x = rng.int(3, 40);
  const N = x * (k + 1);
  const big = rng.int(0, 1) === 1;
  const wrap = rng.int(0, WRAPS - 1);
  const w = TIMES_WORDINGS[wrap] as TimesWording;
  const steps = [`${w.small} — 1 часть, ${w.big} — ${suchParts(k)}, всего ${String(k + 1)}.`, `${show(N)} : ${String(k + 1)} = ${end(x, w.unit)}`];
  if (big) steps.push(`${w.bigLabel}: ${show(x)} × ${String(k)} = ${end(k * x, w.unit)}`);
  return { text: w.text(N, k, big), value: big ? k * x : x, unit: w.unit, steps, params: { kind: 'times', N, k, ask: big ? 'big' : 'small', wrap } };
}

/** Stage 1, «на d больше» at a known sum: the text and the label of the bigger one in the last line. */
interface DiffWording {
  text: (N: number, d: number, big: boolean) => string;
  unit: string | null;
  bigLabel: string;
}

const DIFF_WORDINGS: readonly DiffWording[] = [
  {
    // §2.10 writes «во {второй｜первый} день»: «в первый день» is the Russian.
    text: (N, d, big) =>
      `За два дня продали ${count(N, TICKET)}, во второй день — на ${show(d)} больше, чем в первый. Сколько билетов продали ${big ? 'во второй' : 'в первый'} день?`,
    unit: null,
    bigLabel: 'Во второй день',
  },
  {
    text: (N, d, big) => `Две бригады посадили вместе ${count(N, TREE)}, вторая — на ${show(d)} больше, чем первая. Сколько деревьев посадила ${big ? 'вторая' : 'первая'} бригада?`,
    unit: null,
    bigLabel: 'Вторая бригада',
  },
  {
    // Savings of 12…150 руб. read as absurd (L-R43): stamps of a collection.
    text: (N, d, big) => `У брата и сестры вместе ${count(N, STAMP)}, у брата на ${show(d)} больше, чем у сестры. Сколько марок у ${big ? 'брата' : 'сестры'}?`,
    unit: null,
    bigLabel: 'У брата',
  },
];

/** Stage 1: N = 2x + d, d even; the smaller is x, the bigger x + d. */
function diff(rng: Rng): Built {
  const x = rng.int(5, 60);
  const d = 2 * rng.int(1, 15);
  const N = 2 * x + d;
  const big = rng.int(0, 1) === 1;
  const wrap = rng.int(0, WRAPS - 1);
  const w = DIFF_WORDINGS[wrap] as DiffWording;
  const steps = [`Без лишних ${show(d)} было бы поровну: (${show(N)} − ${show(d)}) : 2 = ${end(x, w.unit)}`];
  if (big) steps.push(`${w.bigLabel}: ${show(x)} + ${show(d)} = ${end(x + d, w.unit)}`);
  return { text: w.text(N, d, big), value: big ? x + d : x, unit: w.unit, steps, params: { kind: 'diff', N, d, ask: big ? 'big' : 'small', wrap } };
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const ONE_TO_SEVEN = [1, 2, 3, 4, 5, 6, 7];
/** Stage 2: a ≠ b of U[1..7], coprime — the ordered pairs, each equally likely. */
const COPRIME_PAIRS: readonly (readonly [number, number])[] = ONE_TO_SEVEN.flatMap((a) =>
  ONE_TO_SEVEN.filter((b) => b !== a && gcd(a, b) === 1).map((b) => [a, b] as const),
);

/** Stage 2: the text and the label of the last step («Цемента: 4 × 5 = 20 кг.»). */
const TWO_WORDINGS: readonly { text: (a: number, b: number, M: number) => string; label: string }[] = [
  { text: (a, b, M) => `В смеси на ${count(a, PART)} песка приходится ${count(b, PART)} цемента. Сколько килограммов цемента в ${show(M)} кг смеси?`, label: 'Цемента' },
  // Mixtures of 12…520 kg (L-R43): feed and an alloy, heavy by nature.
  {
    text: (a, b, M) => `Корм для кур готовят так: на ${count(a, PART)} зерна — ${count(b, PART)} отрубей. Сколько килограммов отрубей в ${show(M)} кг такого корма?`,
    label: 'Отрубей',
  },
  { text: (a, b, M) => `Для сплава берут ${count(a, PART)} меди на ${count(b, PART)} олова. Сколько килограммов олова в ${show(M)} кг сплава?`, label: 'Олова' },
];

/**
 * Stages 2 and 4: «Всего частей: 7. Одна часть — 84 : 7 = 12 кг.», then the labelled last step «Цемента: 12 × 2 = 24 кг.»
 * When the asked share is one part, the first line already gives the answer: no «12 × 1 = 12 кг».
 */
function byParts(M: number, parts: number, m: number, asked: number, unit: string | null, label: string): string[] {
  const first = `Всего частей: ${String(parts)}. Одна часть — ${show(M)} : ${String(parts)} = ${end(m, unit)}`;
  return asked === 1 ? [first] : [first, `${label}: ${show(m)} × ${String(asked)} = ${end(asked * m, unit)}`];
}

/** Stage 2: a parts and b parts in M = (a + b) · m; the second has b · m. */
function two(rng: Rng): Built {
  const [a, b] = rng.pick(COPRIME_PAIRS);
  const m = rng.int(4, 40);
  const M = (a + b) * m;
  const wrap = rng.int(0, WRAPS - 1);
  const w = TWO_WORDINGS[wrap] as (typeof TWO_WORDINGS)[number];
  return { text: w.text(a, b, M), value: b * m, unit: 'кг', steps: byParts(M, a + b, m, b, 'кг', w.label), params: { kind: 'two', a, b, M, wrap } };
}

/** Stage 3: the first has k/n of what the second has. */
const SHARES: readonly (readonly [number, number])[] = [
  [1, 2],
  [1, 3],
  [1, 4],
  [3, 4],
  [2, 5],
  [3, 5],
];

/** The text, the unit, and the two as the solution names them: «у второго», «у первого». */
interface ShareWording {
  text: (L: number, share: string) => string;
  unit: string;
  second: string;
  first: string;
}

/** L-R43: §2.10's two pickers with up to 240 kg of berries dig potatoes; 6 m of road is no job for a brigade, of a fence it is. */
const SHARE_WORDINGS: readonly ShareWording[] = [
  {
    text: (L, s) => `Двое выкопали вместе ${show(L)} кг картофеля; первый выкопал ${s} того, что второй. Сколько килограммов выкопал второй?`,
    unit: 'кг',
    second: 'у второго',
    first: 'у первого',
  },
  { text: (L, s) => `Два маляра покрасили вместе ${show(L)} м забора; первый покрасил ${s} того, что второй. Сколько метров покрасил второй?`, unit: 'м', second: 'у второго', first: 'у первого' },
  { text: (L, s) => `В двух баках ${show(L)} л воды; в первом ${s} того, что во втором. Сколько литров во втором баке?`, unit: 'л', second: 'во втором', first: 'в первом' },
];

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Stage 3: L = x · (k + n); the second has x · n. */
function share(rng: Rng): Built {
  const [k, n] = rng.pick(SHARES);
  const x = rng.int(2, 30);
  const L = x * (k + n);
  const wrap = rng.int(0, WRAPS - 1);
  const w = SHARE_WORDINGS[wrap] as ShareWording;
  const steps = [
    `${capital(w.second)} ${count(n, PART)}, ${w.first} ${String(k)} ${plural(k, 'такая же', 'таких же', 'таких же')}, всего ${String(k + n)}.`,
    `${show(L)} : ${String(k + n)} = ${show(x)}; ${w.second} ${show(x)} × ${String(n)} = ${end(x * n, w.unit)}`,
  ];
  return { text: w.text(L, `${String(k)}/${String(n)}`), value: x * n, unit: w.unit, steps, params: { kind: 'share', k, n, L, wrap } };
}

/**
 * Stage 4: a < b < c of U[1..6] in lowest terms — the 19 triples, each equally likely (L-R49: 2 : 4 : 6 is not drawn;
 * a ratio in a text is in lowest terms, as at stage 2).
 */
const TRIPLES: readonly (readonly [number, number, number])[] = [1, 2, 3, 4, 5, 6].flatMap((a) =>
  [1, 2, 3, 4, 5, 6].flatMap((b) => [1, 2, 3, 4, 5, 6].filter((c) => a < b && b < c && gcd(gcd(a, b), c) === 1).map((c) => [a, b, c] as const)),
);

/**
 * L-R17: §2.10 «{M} кг {яблок} разложили в три ящика …» starts with a number; L-R43: a box of apples does not hold up to
 * 180 kg, a barrel of honey does — from m = 5 on, so that the lightest barrel holds at least 5 kg (L-R49). Sums of
 * 12…450 руб. shared by three read as absurd: nuts. The text, the unit, the least m, the labels of the last step.
 */
interface ThreeWording {
  text: (M: number, ratio: string, big: boolean) => string;
  unit: string | null;
  least: number;
  big: string;
  small: string;
}

const THREE_WORDINGS: readonly ThreeWording[] = [
  {
    text: (M, r, big) => `В три бочки разлили ${show(M)} кг мёда в отношении ${r}. Сколько килограммов мёда в самой ${big ? 'тяжёлой' : 'лёгкой'} бочке?`,
    unit: 'кг',
    least: 5,
    big: 'В самой тяжёлой бочке',
    small: 'В самой лёгкой бочке',
  },
  {
    text: (M, r, big) => `Проволоку длиной ${show(M)} м разрезали на три куска в отношении ${r}. Сколько метров в самом ${big ? 'длинном' : 'коротком'} куске?`,
    unit: 'м',
    least: 2,
    big: 'В самом длинном куске',
    small: 'В самом коротком куске',
  },
  {
    text: (M, r, big) => `Трое разделили ${count(M, NUT)} в отношении ${r}. Сколько орехов получил тот, кому досталось ${big ? 'больше' : 'меньше'} всех?`,
    unit: null,
    least: 2,
    big: 'Больше всех',
    small: 'Меньше всех',
  },
];

/** Stage 4: M = (a + b + c) · m, m of U[2..30] (honey U[5..30]); the biggest part is c · m, the smallest a · m. */
function three(rng: Rng): Built {
  const [a, b, c] = rng.pick(TRIPLES);
  const wrap = rng.int(0, WRAPS - 1);
  const w = THREE_WORDINGS[wrap] as ThreeWording;
  const m = rng.int(w.least, 30);
  const parts = a + b + c;
  const M = parts * m;
  const big = rng.int(0, 1) === 1;
  const asked = big ? c : a;
  return {
    text: w.text(M, `${String(a)} : ${String(b)} : ${String(c)}`, big),
    value: asked * m,
    unit: w.unit,
    steps: byParts(M, parts, m, asked, w.unit, big ? w.big : w.small),
    params: { kind: 'three', a, b, c, M, ask: big ? 'big' : 'small', wrap },
  };
}

const PARTS_STAGES: readonly ((rng: Rng) => Built)[] = [times, diff, two, share, three];

function partsBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(PARTS_ROWS, targetD, rng);
  return draftOf(row, (PARTS_STAGES[row.stage] as (typeof PARTS_STAGES)[number])(rng));
}

// ---------------------------------------------------------------------------------------------------------------
// t_split — the proportional split

const SPLIT_ROWS: readonly Row[] = [
  { stage: 0, d: 1250, t: 75 },
  { stage: 1, d: 1450, t: 90 },
];
/** The pay for a unit (an hour, a tonne, a kilometre), руб. */
const RATES: readonly number[] = [20, 25, 30, 40, 50, 60];
/** A, B and C: multiples of 5 from [10..80]. */
const AMOUNTS: readonly number[] = Array.from({ length: 15 }, (_, i) => 10 + 5 * i);

/**
 * The texts of both stages; the solution's words: the total, the money per unit, the first one's share by the amounts
 * (stage 0 and stage 1). L-R43: 20…60 руб. an hour of a brigade's work or a tonne of grain is no pay, but it is a bonus
 * shared by the hours and the tonnes; 20…60 руб. a kilometre is a driver's pay.
 */
interface SplitWording {
  byShare: (A: string, B: string, C: number, P: string) => string;
  gap: (A: string, B: string, C: number, P: string) => string;
  total: string;
  unitCosts: string;
  first: string;
  firstBy: string;
}

const SPLIT_WORDINGS: readonly SplitWording[] = [
  {
    byShare: (A, B, C, P) =>
      `Три бригады отработали ${A}, ${B} и ${count(C, HOUR)} и получили вместе премию ${P} руб. Премию делят по отработанным часам. Сколько получит первая бригада?`,
    gap: (A, B, C, P) =>
      `Три бригады получили вместе премию ${P} руб. и отработали ${A}, ${B} и ${count(C, HOUR)}. На сколько рублей меньше получит первая бригада, если разделить премию поровну, а не по часам?`,
    total: 'Всего часов',
    unitCosts: 'На час приходится',
    first: 'Первой бригаде',
    firstBy: 'по часам первой',
  },
  {
    byShare: (A, B, C, P) => `Три фермера сдали ${A}, ${B} и ${count(C, TONNE)} зерна и получили вместе премию ${P} руб. Премию делят по сданному зерну. Сколько получит первый фермер?`,
    gap: (A, B, C, P) =>
      `Три фермера сдали ${A}, ${B} и ${count(C, TONNE)} зерна и получили вместе премию ${P} руб. На сколько рублей меньше получит первый фермер, если разделить премию поровну, а не по тоннам?`,
    total: 'Всего тонн',
    unitCosts: 'На тонну приходится',
    first: 'Первому фермеру',
    firstBy: 'по тоннам первому',
  },
  {
    byShare: (A, B, C, P) => `Три водителя проехали ${A}, ${B} и ${show(C)} км и получили вместе ${P} руб. Деньги делят по числу километров. Сколько получит первый водитель?`,
    gap: (A, B, C, P) =>
      `Три водителя проехали ${A}, ${B} и ${show(C)} км и заработали вместе ${P} руб. На сколько рублей меньше получит первый водитель, если разделить деньги поровну, а не по километрам?`,
    total: 'Всего километров',
    unitCosts: 'Километр стоит',
    first: 'Первому водителю',
    firstBy: 'по километрам первому',
  },
];

/**
 * A > B > C, the rate r, P = r · (A + B + C) a multiple of 3 (else rejected). Stage 0 asks the first one's share by
 * the amounts, r · A; stage 1 how much less an equal third gives it, r · A − P / 3 (above zero, as A is the largest).
 */
function splitBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(SPLIT_ROWS, targetD, rng);
  const [A, B, C] = rng
    .shuffle(AMOUNTS)
    .slice(0, 3)
    .sort((x, y) => y - x) as [number, number, number];
  const r = rng.pick(RATES);
  const S = A + B + C;
  const P = r * S;
  if (P % 3 !== 0) return null;
  const wrap = rng.int(0, WRAPS - 1);
  const w = SPLIT_WORDINGS[wrap] as SplitWording;
  const [a, b, p] = [show(A), show(B), show(P)];
  // «Час стоит 3600 : 120 = 30 руб.»
  const unitCost = `${w.unitCosts} ${p} : ${show(S)} = ${end(r, 'руб.')}`;
  const params = { A, B, C, P, wrap };
  if (row.stage === 0) {
    return draftOf(row, {
      text: w.byShare(a, b, C, p),
      value: r * A,
      unit: 'руб.',
      steps: [`${w.total}: ${show(S)}. ${unitCost}`, `${w.first}: ${String(r)} × ${a} = ${end(r * A, 'руб.')}`],
      params: { kind: 'byShare', ...params },
    });
  }
  const [x, y] = [r * A, P / 3];
  return draftOf(row, {
    text: w.gap(a, b, C, p),
    value: x - y,
    unit: 'руб.',
    steps: [`${unitCost}; ${w.firstBy} — ${String(r)} × ${a} = ${end(x, 'руб.')}`, `Поровну: ${p} : 3 = ${end(y, 'руб.')}`, `Разница: ${show(x)} − ${show(y)} = ${end(x - y, 'руб.')}`],
    params: { kind: 'gap', ...params },
  });
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  t_parts: definition(
    't_parts',
    { title: 'части и доли', tipName: 'на части и доли', advice: 'Посчитай, сколько всего частей, и найди одну часть.', lesson: 'parts', dMin: 1050, dMax: 1300 },
    partsBuild,
  ),
  t_split: definition(
    't_split',
    {
      title: 'пропорциональное деление',
      tipName: 'на пропорциональное деление',
      advice: 'Найди, сколько приходится на одну единицу — час, тонну, километр, — и умножь.',
      lesson: 'parts',
      dMin: 1250,
      dMax: 1450,
    },
    splitBuild,
  ),
} satisfies Record<'t_parts' | 't_split', PatternDef>;
