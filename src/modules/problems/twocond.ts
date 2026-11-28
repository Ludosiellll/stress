/**
 * «Задачи» (spec §2.10): two conditions on a total (t_twocond) and equal pieces of a fractional length (t_peritem).
 * Every task is a sentence in `text` (Р20); every stage has three wordings with different things in them, drawn by the
 * rng (Р21). The solutions follow the templates of §2.10, every «=» chain a true equality (L-R34). Every answer is a
 * whole number of counted things, without a unit (Р5).
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratMul } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { PatternDef, Rational, TaskDraft } from '../tasks/types';
import { count, type Noun } from '../tasks/words';

const SECOND = 1000;
const WRAPS = 3;

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

function draftOf(row: Row, text: string, value: number, steps: readonly string[], params: Readonly<Record<string, number | string>>): TaskDraft {
  const answer = numberAnswer(rat(value));
  return {
    difficulty: row.d,
    prompt: textPrompt(text),
    answer,
    solution: [...steps, answerLine(answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...params, stage: row.stage },
  };
}

const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);
/** A sentence ends with one mark, also after «руб.»: «Не хватает 24 руб.», «вышло бы 180 банок.» */
const dot = (s: string): string => (s.endsWith('.') ? s : `${s}.`);

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'problems', ...names, source: 'generator', build };
}

// ---------------------------------------------------------------------------------------------------------------
// t_twocond — two conditions

const TWOCOND_ROWS: readonly Row[] = [
  { stage: 0, d: 1400, t: 90 },
  { stage: 1, d: 1500, t: 120 },
];

const COIN: Noun = { one: 'монета', few: 'монеты', many: 'монет' };
const PACK: Noun = { one: 'пакет', few: 'пакета', many: 'пакетов' };
const BOTTLE: Noun = { one: 'бутылка', few: 'бутылки', many: 'бутылок' };
const BOX: Noun = { one: 'ящик', few: 'ящика', many: 'ящиков' };
const CAN: Noun = { one: 'банка', few: 'банки', many: 'банок' };
const TICKET: Noun = { one: 'билет', few: 'билета', many: 'билетов' };
const BOAT: Noun = { one: 'лодка', few: 'лодки', many: 'лодок' };
const PLACE: Noun = { one: 'место', few: 'места', many: 'мест' };

/**
 * A wording of n things of two kinds, a and b each, that make a total: its text; what all n would be if they were of
 * the smaller kind («по 2 руб.», «малыми»); an amount of the total as counted («20 руб.», «180 банок»); the pairs (a; b)
 * it takes.
 */
interface SwapWording {
  text: (n: number, a: number, b: number, total: number) => string;
  all: (a: number) => string;
  amount: (x: number) => string;
  pairs: readonly (readonly [number, number])[];
}

const rub = (x: number): string => `${show(x)} руб.`;
const COINS_FLOUR_WATER: readonly (readonly [number, number])[] = [[2, 5]];

/** Stage 0: things of 2 and 5 (§2.10: coins; flour on a shop shelf and water for a camp are this task's own, Р21). */
const TWO_FIVE: readonly SwapWording[] = [
  {
    text: (n, a, b, S) => `В копилке ${count(n, COIN)} по ${show(a)} и по ${show(b)} руб. на сумму ${show(S)} руб. Сколько в ней пятирублёвых монет?`,
    all: (a) => `по ${rub(a)}`,
    amount: rub,
    pairs: COINS_FLOUR_WATER,
  },
  {
    text: (n, a, b, S) => `На полке в магазине ${count(n, PACK)} муки по ${show(a)} и по ${show(b)} кг, всего ${show(S)} кг. Сколько там пакетов по ${show(b)} кг?`,
    all: (a) => `по ${show(a)} кг`,
    amount: (x) => `${show(x)} кг`,
    pairs: COINS_FLOUR_WATER,
  },
  {
    text: (n, a, b, S) => `В лагерь привезли ${count(n, BOTTLE)} воды по ${show(a)} и по ${show(b)} л, всего ${show(S)} л. Сколько привезли пятилитровых бутылок?`,
    all: (a) => `по ${show(a)} л`,
    amount: (x) => `${show(x)} л`,
    pairs: COINS_FLOUR_WATER,
  },
];

/** Stage 1: the boxes, tickets and boats of §2.10 with their pairs (a; b). */
const TWO_KINDS: readonly SwapWording[] = [
  {
    text: (n, a, b, W) =>
      `На складе ${count(n, BOX)} двух видов: в малый помещается ${count(a, CAN)}, в большой — ${show(b)}. Всего в ящиках ${count(W, CAN)}. Сколько на складе больших ящиков?`,
    all: () => 'малыми',
    amount: (x) => count(x, CAN),
    pairs: [
      [6, 10],
      [8, 12],
      [12, 20],
      [15, 24],
    ],
  },
  {
    text: (n, a, b, W) => `Продали ${count(n, TICKET)} по ${show(a)} и по ${show(b)} руб. на ${show(W)} руб. Сколько продали дорогих билетов?`,
    all: (a) => `по ${rub(a)}`,
    amount: rub,
    pairs: [
      [50, 80],
      [100, 150],
      [120, 200],
    ],
  },
  {
    text: (n, _a, _b, W) => `У причала ${count(n, BOAT)}: двухместные и четырёхместные, всего ${count(W, PLACE)}. Сколько четырёхместных лодок?`,
    all: () => 'двухместными',
    amount: (x) => count(x, PLACE),
    pairs: [[2, 4]],
  },
];

/**
 * n things, x of the bigger kind: the total a · (n − x) + b · x. The solution of §2.10: all of the smaller kind, what
 * is missing, how much one swap adds — without letters.
 */
function swapTask(row: Row, w: SwapWording, n: number, x: number, ab: readonly [number, number], wrap: number, kind: string, totalKey: string): TaskDraft {
  const [a, b] = ab;
  const total = a * (n - x) + b * x;
  const missing = total - a * n;
  const steps = [
    `Если бы все ${show(n)} были ${w.all(a)}, вышло бы ${dot(w.amount(a * n))}`,
    `Не хватает ${dot(w.amount(missing))} Каждая замена добавляет ${dot(w.amount(b - a))}`,
    `${show(missing)} : ${show(b - a)} = ${show(x)}.`,
  ];
  return draftOf(row, w.text(n, a, b, total), x, steps, { kind, n, a, b, [totalKey]: total, wrap });
}

function twocondBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(TWOCOND_ROWS, targetD, rng);
  const wrap = rng.int(0, WRAPS - 1);
  if (row.stage === 0) {
    const n = rng.int(6, 14);
    const w = TWO_FIVE[wrap] as SwapWording;
    return swapTask(row, w, n, rng.int(1, n - 1), rng.pick(w.pairs), wrap, 'twoFive', 'S');
  }
  const w = TWO_KINDS[wrap] as SwapWording;
  const ab = rng.pick(w.pairs);
  const n = rng.int(8, 40);
  return swapTask(row, w, n, rng.int(2, n - 2), ab, wrap, 'twoKinds', 'W');
}

// ---------------------------------------------------------------------------------------------------------------
// t_peritem — equal pieces

const PIECE_ROWS: readonly Row[] = [
  { stage: 0, d: 1180, t: 60 },
  { stage: 1, d: 1250, t: 75 },
  { stage: 2, d: 1330, t: 75 },
];

/** Stage 0: the length of a piece as a decimal (shown) and as a fraction. */
const DECIMALS: readonly { m: number; f: Rational }[] = [
  { m: 0.25, f: rat(1, 4) },
  { m: 0.4, f: rat(2, 5) },
  { m: 0.75, f: rat(3, 4) },
  { m: 1.25, f: rat(5, 4) },
  { m: 1.5, f: rat(3, 2) },
  { m: 2.5, f: rat(5, 2) },
];
/** Stages 1 and 2: w k/n with n of the table (each equally likely) and k of 1 ≤ k < n coprime to it. */
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const FRACTIONS: readonly { n: number; ks: readonly number[] }[] = [2, 4, 5, 8].map((n) => ({
  n,
  ks: Array.from({ length: n - 1 }, (_, i) => i + 1).filter((k) => gcd(k, n) === 1),
}));

/**
 * The three wordings of §2.10: the question of stages 0 and 1, the question of stage 2 (whole pieces only), the line
 * on the remainder, the longest L the thing believably has (L-R43). L-R17: «{L} л сока разлили в бутылки …» starts with
 * a number, so the bottles come first. L-R43: a board is never 1…390 m long, a cable is; a roll of braid holds up to
 * 100 m, so a longer roll is rejected (stage 0 never reaches it: q · m ≤ 40 · 2,5).
 */
interface PieceWording {
  exact: (L: string, m: string) => string;
  whole: (L: string, m: string) => string;
  rest: (r: number) => string;
  longest: number;
}

const PIECE_WORDINGS: readonly PieceWording[] = [
  {
    exact: (L, m) => `Кабель длиной ${L} м разрезали на одинаковые куски по ${m} м. Сколько кусков получилось?`,
    whole: (L, m) => `Сколько целых кусков по ${m} м выйдет из кабеля длиной ${L} м?`,
    rest: (r) => `Остаток ${show(r)} м меньше одного куска — он не считается.`,
    longest: Infinity,
  },
  {
    exact: (L, m) => `В бутылки по ${m} л разлили ${L} л сока. Сколько бутылок наполнили?`,
    whole: (L, m) => `Сколько полных бутылок по ${m} л можно наполнить из ${L} л сока?`,
    rest: (r) => `Остаток ${show(r)} л меньше одной бутылки — он не считается.`,
    longest: Infinity,
  },
  {
    exact: (L, m) => `От мотка тесьмы длиной ${L} м отрезают куски по ${m} м. Сколько кусков получится?`,
    whole: (L, m) => `Сколько целых кусков по ${m} м можно отрезать от мотка тесьмы длиной ${L} м?`,
    rest: (r) => `Остаток ${show(r)} м меньше одного куска — он не считается.`,
    longest: 100,
  },
];

/** «18 : 3/4 = 18 × 4/3 = 24.»: dividing by the fraction is multiplying by it turned over. */
const divideLine = (L: number, f: Rational, q: number): string => `${show(L)} : ${fmt(f, 'fraction')} = ${show(L)} × ${fmt(rat(f.d, f.n), 'fraction')} = ${show(q)}.`;

/** Stage 0: m a decimal of the table, q of U[4..40]; L = q · m a whole number, else rejected. */
function decimalPieces(row: Row, rng: Rng, wrap: number): TaskDraft | null {
  const { m, f } = rng.pick(DECIMALS);
  const q = rng.int(4, 40);
  const length = ratMul(rat(q), f);
  if (length.d !== 1) return null;
  const L = length.n;
  const w = PIECE_WORDINGS[wrap] as PieceWording;
  // «0,75 = 3/4.»: fmt writes the finite decimal by default.
  const steps = [`${show(f)} = ${fmt(f, 'fraction')}.`, divideLine(L, f, q)];
  return draftOf(row, w.exact(show(L), show(f)), q, steps, { kind: 'decimal', L, m, wrap });
}

/**
 * Stages 1 and 2: m = w k/n, shown as a mixed number («1 3/4 м»); q = n · t, t of U[1..10]; L = t · (w · n + k). Stage
 * 2 adds a whole remainder r of U[1..w] (0 < r < m, as k ≥ 1) and asks for whole pieces only. An L longer than the
 * wording's thing holds is rejected.
 */
function mixedPieces(row: Row, rng: Rng, wrap: number): TaskDraft | null {
  const { n, ks } = rng.pick(FRACTIONS);
  const k = rng.pick(ks);
  const wh = rng.int(1, 4);
  const t = rng.int(1, 10);
  const f = rat(wh * n + k, n);
  const q = n * t;
  const exact = t * (wh * n + k);
  const w = PIECE_WORDINGS[wrap] as PieceWording;
  const m = fmt(f, 'mixed');
  const first = `${m} = ${fmt(f, 'fraction')}.`;
  const params = { w: wh, k, n, wrap };
  const r = row.stage === 1 ? 0 : rng.int(1, wh);
  const L = exact + r;
  if (L > w.longest) return null;
  if (r === 0) return draftOf(row, w.exact(show(L), m), q, [first, divideLine(L, f, q)], { kind: 'mixed', L, ...params });
  return draftOf(row, w.whole(show(L), m), q, [first, divideLine(exact, f, q), w.rest(r)], { kind: 'whole', L, ...params });
}

function peritemBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(PIECE_ROWS, targetD, rng);
  const wrap = rng.int(0, WRAPS - 1);
  return row.stage === 0 ? decimalPieces(row, rng, wrap) : mixedPieces(row, rng, wrap);
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  t_twocond: definition(
    't_twocond',
    {
      title: 'задачи с двумя условиями',
      tipName: 'с двумя условиями',
      advice: 'Представь, что все предметы одного вида, и посмотри, сколько не хватает.',
      lesson: null,
      dMin: 1400,
      dMax: 1500,
    },
    twocondBuild,
  ),
  t_peritem: definition(
    't_peritem',
    {
      title: 'деление на равные куски',
      tipName: 'на деление на равные куски',
      advice: 'Запиши длину куска дробью и умножь на перевёрнутую.',
      lesson: 'fraction_division',
      dMin: 1180,
      dMax: 1330,
    },
    peritemBuild,
  ),
} satisfies Record<'t_twocond' | 't_peritem', PatternDef>;
