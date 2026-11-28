/**
 * Proportions of «Проценты и дроби» (spec §2.9): direct proportion, inverse proportion and work rate. Every task is a
 * short word problem in `text` (Р20) in one of the pattern's wordings, which the rng chooses (Р21); the answer is a
 * number with the unit of its wording (Р5). The nouns of the wordings live here (`tasks/words.ts` keeps the shared
 * units); a noun after «на» or a verb is listed in the case it takes there.
 */
import type { Rng } from '../../engine/rng';
import { plural } from '../../engine/text';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratDiv, ratEq, ratMul } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { PatternDef, Rational, TaskDraft } from '../tasks/types';
import { UNITS, count, type Noun } from '../tasks/words';

const SECOND = 1000;

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

/** What a stage builds: the draft without the time, which the row gives. */
interface Built {
  text: string;
  value: Rational;
  unitLabel: string | null;
  /** The solution lines before the answer line. */
  steps: readonly string[];
  params: Readonly<Record<string, number | string>>;
}

function draftOf(row: Row, b: Built): TaskDraft {
  const answer = numberAnswer(b.value, { unitLabel: b.unitLabel });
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

/** A number in Russian notation by fmt's default form: «2,5», «12 000», «1 1/3». */
const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);

/** The JS number of a finite decimal, for params: 3/4 → 0.75 (its shortest notation is the decimal itself). */
const toNumber = (r: Rational): number => r.n / r.d;

/** A word that agrees with the number before it: «21 такую тетрадь», «3 такие тетради», «5 таких тетрадей». */
const agree = (n: number | Rational, one: string, few: string, many: string): string => plural(typeof n === 'number' ? n : toNumber(n), one, few, many);

/** The noun alone in the form for n: «тетрадей» in «5 таких тетрадей». */
const nounFor = (n: number | Rational, noun: Noun): string => agree(n, noun.one, noun.few, noun.many);

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'percent', ...names, lesson: 'proportion', source: 'generator', build };
}

// ---------------------------------------------------------------------------------------------------------------
// p_direct — «На 1 {ед.} приходится …»

const DIRECT_ROWS: readonly Row[] = [
  { stage: 0, d: 1000, t: 40 },
  { stage: 1, d: 1080, t: 45 },
  { stage: 2, d: 1180, t: 60 },
  { stage: 3, d: 1250, t: 60 },
];

/** Stage 2: q₁ of the table; q₂ is another of them or an integer 2…9. */
const FRACTIONAL: readonly Rational[] = [rat(1, 2), rat(3, 4), rat(5, 4), rat(3, 2), rat(5, 2), rat(9, 2)];
/** Stage 3: the ratio of the new size to the old one. */
const RATIOS: readonly Rational[] = [rat(5, 4), rat(4, 3), rat(3, 2)];

const NOTEBOOK: Noun = { one: 'тетрадь', few: 'тетради', many: 'тетрадей' };
/** After «на» (the accusative): «на 21 клумбу», «на 3 клумбы», «на 5 клумб». */
const BED: Noun = { one: 'клумбу', few: 'клумбы', many: 'клумб' };
const BUN: Noun = { one: 'булка', few: 'булки', many: 'булок' };
const TIMES: Noun = { one: 'раз', few: 'раза', many: 'раз' };

/**
 * A wording with a quantity q and the amount c that goes with it. `u` is the believable part of the table's range of
 * the amount per unit for this object (L-R43); stage 2 takes its multiples of 4 there.
 */
interface UnitWording {
  text: (q1: Rational, c1: number, q2: Rational) => string;
  /** «тетрадь», «клумбу», «кг»: one unit of the quantity, after «На 1». */
  one: string;
  /** The quantity after «На»: «21 тетрадь», «4,5 кг». */
  of: (q: Rational) => string;
  unitLabel: string | null;
  u: readonly [number, number];
}

const inKg = (q: Rational): string => `${show(q)} кг`;

/**
 * 0 notebooks (10…60 руб.), 1 flower beds (3…60 л), 2 flour and buns (8…30 a kilogram): stages 0–1. 2 flour and buns,
 * 3 potatoes (16…60 руб. a kilogram), 4 salt for pickling (16…48 г a kilogram): stage 2, where the quantity is
 * fractional — beds and notebooks do not come in halves (Р21), and nails at 8…80 руб. a kilogram would be absurd.
 */
const UNIT_WORDINGS: readonly UnitWording[] = [
  {
    text: (q1, c1, q2) =>
      `За ${count(q1, NOTEBOOK)} заплатили ${show(c1)} руб. Сколько нужно заплатить за ${show(q2)} ${agree(q2, 'такую', 'такие', 'таких')} ${nounFor(q2, NOTEBOOK)}?`,
    one: NOTEBOOK.one,
    of: (q) => count(q, NOTEBOOK),
    unitLabel: 'руб.',
    u: [10, 60],
  },
  {
    text: (q1, c1, q2) => `На ${count(q1, BED)} уходит ${show(c1)} л воды. Сколько литров уйдёт на ${count(q2, BED)}?`,
    one: BED.one,
    of: (q) => count(q, BED),
    unitLabel: 'л',
    u: [3, 60],
  },
  {
    text: (q1, c1, q2) => `Из ${show(q1)} кг муки выходит ${count(c1, BUN)}. Сколько булок выйдет из ${show(q2)} кг?`,
    one: 'кг',
    of: inKg,
    unitLabel: null,
    u: [8, 30],
  },
  {
    text: (q1, c1, q2) => `За ${show(q1)} кг картошки заплатили ${show(c1)} руб. Сколько нужно заплатить за ${show(q2)} кг?`,
    one: 'кг',
    of: inKg,
    unitLabel: 'руб.',
    u: [16, 60],
  },
  {
    text: (q1, c1, q2) => `При засолке на ${show(q1)} кг огурцов кладут ${show(c1)} г соли. Сколько граммов соли нужно на ${show(q2)} кг огурцов?`,
    one: 'кг',
    of: inKg,
    unitLabel: 'г',
    u: [16, 48],
  },
];

/**
 * A wording of the scale (L-R43): `most` is the largest L₁ and L₃ that fits the object, `aspect` the most one side of
 * a photo may exceed the other (null: any).
 */
interface ScaleWording {
  text: (l1: number, l2: number, l3: number) => string;
  most: number;
  aspect: number | null;
}

/** A photo enlarged (up to 60 cm, sides at most 2 : 1); a plan (paths up to 40 m); a drawing on a copier (up to 24 cm). */
const SCALE_WORDINGS: readonly ScaleWording[] = [
  {
    text: (l1, l2, l3) => `Фотографию шириной ${show(l1)} см увеличили так, что ширина стала ${show(l2)} см. Какой стала её высота, если была ${show(l3)} см?`,
    most: 60,
    aspect: 2,
  },
  {
    text: (l1, l2, l3) => `На плане дорожка длиной ${show(l1)} м изображена отрезком ${show(l2)} см. Какой длины на этом плане отрезок для забора длиной ${show(l3)} м?`,
    most: 40,
    aspect: null,
  },
  {
    text: (l1, l2, l3) => `Чертёж увеличили на копировальном аппарате: линия длиной ${show(l1)} см стала ${show(l2)} см. Какой стала линия, которая была длиной ${show(l3)} см?`,
    most: 24,
    aspect: null,
  },
];
const PLAN = 1;
const LENGTH_MIN = 4;

/** Stages 0–2: q₁, the amount per unit u and q₂ of the stage, or null when stage 1 draws q₂ a multiple of q₁. */
function quantities(stage: number, rng: Rng): { q1: Rational; u: number; q2: Rational; wrap: number } | null {
  // The wording first: its object bounds the amount per unit.
  const wrap = stage === 2 ? rng.int(2, 4) : rng.int(0, 2);
  const [lo, hi] = (UNIT_WORDINGS[wrap] as UnitWording).u;
  switch (stage) {
    case 0: {
      const q1 = rng.int(2, 9);
      return { q1: rat(q1), u: rng.int(lo, hi), q2: rat(q1 * rng.int(2, 5)), wrap };
    }
    case 1: {
      const q1 = rng.int(2, 9);
      const q2 = rng.int(2, 30);
      // §2.9: q₂ is not a multiple of q₁ (a multiple is stage 0).
      if (q2 % q1 === 0) return null;
      return { q1: rat(q1), u: rng.int(lo, hi), q2: rat(q2), wrap };
    }
    default: {
      const q1 = rng.pick(FRACTIONAL);
      // u is a multiple of 4: with quarters and halves, c₁ and the answer are integers.
      const u = 4 * rng.int(Math.ceil(lo / 4), Math.floor(hi / 4));
      const q2 = rng.int(0, 1) === 0 ? rng.pick(FRACTIONAL.filter((q) => !ratEq(q, q1))) : rat(rng.int(2, 9));
      return { q1, u, q2, wrap };
    }
  }
}

/** A length from `from` to `to` that is a multiple of d. */
const lengthOf = (rng: Rng, d: number, from: number, to: number): number => d * rng.int(Math.ceil(from / d), Math.floor(to / d));

function directBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(DIRECT_ROWS, targetD, rng);
  if (row.stage === 3) {
    const k = rng.pick(RATIOS);
    const wrap = rng.int(0, 2);
    const wording = SCALE_WORDINGS[wrap] as ScaleWording;
    const l1 = lengthOf(rng, k.d, LENGTH_MIN, wording.most);
    // A photo keeps its sides within 2 : 1: L₃ is drawn from the lengths that allow (never a repair of L₃).
    const aspect = wording.aspect ?? Infinity;
    const l3 = lengthOf(rng, k.d, Math.max(LENGTH_MIN, l1 / aspect), Math.min(wording.most, l1 * aspect));
    if (l1 === l3) return null;
    const [l2, value] = [toNumber(ratMul(k, rat(l1))), ratMul(k, rat(l3))];
    const ratio = `${show(l2)} : ${show(l1)} = ${show(k)}`;
    return draftOf(row, {
      text: wording.text(l1, l2, l3),
      value,
      unitLabel: 'см',
      steps: [wrap === PLAN ? `На 1 м приходится ${ratio} см.` : `Все размеры изменились в ${ratio} ${nounFor(k, TIMES)}.`, `${show(l3)} × ${show(k)} = ${show(value)}.`],
      params: { kind: 'scale', wrap, L1: l1, L2: l2, L3: l3 },
    });
  }
  const drawn = quantities(row.stage, rng);
  if (drawn === null) return null;
  const { q1, u, q2, wrap } = drawn;
  const wording = UNIT_WORDINGS[wrap] as UnitWording;
  const c1 = toNumber(ratMul(rat(u), q1));
  const value = ratMul(rat(u), q2);
  return draftOf(row, {
    text: wording.text(q1, c1, q2),
    value,
    unitLabel: wording.unitLabel,
    steps: [`На 1 ${wording.one} приходится ${show(c1)} : ${show(q1)} = ${show(u)}.`, `На ${wording.of(q2)} — ${show(u)} × ${show(q2)} = ${show(value)}.`],
    params: { kind: 'unit', wrap, q1: toNumber(q1), c1, q2: toNumber(q2) },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_inverse — the whole work for one, then divide

const INVERSE_ROWS: readonly Row[] = [
  { stage: 0, d: 1200, t: 50 },
  { stage: 1, d: 1280, t: 60 },
  { stage: 2, d: 1350, t: 60 },
];

/** Stages 1–2: the whole work W = n₁·t₁. */
const WORKS: readonly number[] = [24, 36, 48, 60, 72, 96, 120, 144];
const COUNT_MIN = 2;
const COUNT_MAX = 24;

/** The counts n of stages 1–2: 2…24. */
const COUNTS: readonly number[] = Array.from({ length: COUNT_MAX - COUNT_MIN + 1 }, (_, i) => i + COUNT_MIN);
const unrelated = (a: number, b: number): boolean => a % b !== 0 && b % a !== 0;
const divisorsOf = (w: number): number[] => COUNTS.filter((d) => w % d === 0);

/** A whole work W with the pairs (n₁, n₂) a stage may take for it. */
interface Work {
  w: number;
  pairs: readonly (readonly [number, number])[];
}

/** The pairs of n₁ and n₂ for W: n₁ a divisor of W, n₂ one of `others`, neither of the two dividing the other. */
function pairsFor(w: number, others: readonly number[]): Work {
  return { w, pairs: divisorsOf(w).flatMap((n1) => others.filter((n2) => unrelated(n1, n2)).map((n2) => [n1, n2] as const)) };
}

/** Stage 1: n₁ and n₂ different divisors of W in 2…24, neither dividing the other (W is chosen first, as the table does). */
const STAGE1_WORKS: readonly Work[] = WORKS.map((w) => pairsFor(w, divisorsOf(w)));

/**
 * Stage 2, an answer x,5: n₂ in 2…24 with W : n₂ = x,5 (2W : n₂ odd), the rest as stage 1. The W of stage 1 allow only
 * n₂ 8, 16 or 24 and four answers, so this question draws W of its own (L-R48): 74 pairs, n₂ 4…24, answers 1,5…22,5.
 */
const HALF_WORKS: readonly Work[] = [30, 36, 42, 54, 60, 72, 90, 120].map((w) => pairsFor(w, COUNTS.filter((n) => (2 * w) % n === 0 && w % n !== 0)));

/** Stage 2, the count asked for: at most 48, the most n₂ of stage 0 (L-R48); t₁ at most 24, the most of stage 0. */
const COUNT_ANSWER_MAX = 48;
const T1_MAX = 24;

/**
 * Stage 2, the count asked for: t₂ of the table, and the W whose count W : t₂ is an integer 2…48 (1,5 days: W 24, 36,
 * 48, 60, 72; 2,5 days: W 60, 120) — 24 combinations with n₁, answers 16…48. t₂ is chosen first, as the table does.
 */
const COUNT_TIMES: readonly { t2: Rational; works: readonly number[] }[] = [rat(3, 2), rat(5, 2)].map((t2) => ({
  t2,
  works: WORKS.filter((w) => {
    const n2 = ratDiv(rat(w), t2);
    return n2.d === 1 && n2.n >= COUNT_MIN && n2.n <= COUNT_ANSWER_MAX;
  }),
}));

const COMBINE: Noun = { one: 'комбайн', few: 'комбайна', many: 'комбайнов' };
const TRUCK: Noun = { one: 'самосвал', few: 'самосвала', many: 'самосвалов' };
/** «2 лошадям», «5 лошадям»: the dative is right after every number but those ending in 1 (not 11): «21 лошади». */
const HORSES = 'лошадям';
const daysOf = (n: number): string => count(n, UNITS.day);
const hoursOf = (n: number): string => count(n, UNITS.hour);

/**
 * A wording of p_inverse: the first sentence, the two questions, the first line of the solution, the unit, and the
 * longest time that fits the object (L-R43, L-R48: a harvest is over within a month, the sand within two days; fodder
 * takes any time of the table).
 */
interface InverseWording {
  first: (n1: number, t1: number) => string;
  /** The question about the time for n₂. */
  time: (n2: number) => string;
  /** The question about the count for t₂ (stage 2). */
  count: (t2: Rational) => string;
  /** «Одному комбайну понадобилось бы 8 × 15 = 120 дней.» */
  whole: (n1: number, t1: number) => string;
  unitLabel: string;
  longest: number;
}

const needed = (w: number): string => agree(w, 'понадобился', 'понадобилось', 'понадобилось');

const INVERSE_WORDINGS: readonly InverseWording[] = [
  {
    // n₁ = 21 comes up with W = 42: «нужен 21 комбайн».
    first: (n1, t1) => `Чтобы убрать урожай за ${daysOf(t1)}, ${agree(n1, 'нужен', 'нужно', 'нужно')} ${count(n1, COMBINE)}.`,
    time: (n2) => `За сколько дней его ${agree(n2, 'уберёт', 'уберут', 'уберут')} ${show(n2)} ${agree(n2, 'такой', 'таких', 'таких')} ${nounFor(n2, COMBINE)}?`,
    count: (t2) => `Сколько таких комбайнов нужно, чтобы убрать его за ${count(t2, UNITS.day)}?`,
    whole: (n1, t1) => `Одному комбайну ${needed(n1 * t1)} бы ${show(n1)} × ${show(t1)} = ${daysOf(n1 * t1)}.`,
    unitLabel: 'дн.',
    longest: 30,
  },
  {
    first: (n1, t1) => `Запаса корма хватает ${show(n1)} ${HORSES} на ${daysOf(t1)}.`,
    time: (n2) => `На сколько дней его хватит ${show(n2)} ${HORSES}?`,
    count: (t2) => `Скольким лошадям его хватит на ${count(t2, UNITS.day)}?`,
    whole: (n1, t1) => `Одной лошади корма хватило бы на ${show(n1)} × ${show(t1)} = ${daysOf(n1 * t1)}.`,
    unitLabel: 'дн.',
    longest: Infinity,
  },
  {
    // The spec's pool does not take 12…48 pumps; dump trucks on a building site do (L-R43), within two days (L-R48).
    // n₁ = 21 comes up with W = 42: «привозит 21 одинаковый самосвал».
    first: (n1, t1) =>
      `Весь песок для стройки ${agree(n1, 'привозит', 'привозят', 'привозят')} ${show(n1)} ${agree(n1, 'одинаковый', 'одинаковых', 'одинаковых')} ${nounFor(n1, TRUCK)} за ${hoursOf(t1)}.`,
    time: (n2) => `За сколько часов его ${agree(n2, 'привезёт', 'привезут', 'привезут')} ${show(n2)} ${agree(n2, 'такой', 'таких', 'таких')} ${nounFor(n2, TRUCK)}?`,
    count: (t2) => `Сколько таких самосвалов нужно, чтобы привезти его за ${count(t2, UNITS.hour)}?`,
    whole: (n1, t1) => `Одному самосвалу ${needed(n1 * t1)} бы ${show(n1)} × ${show(t1)} = ${hoursOf(n1 * t1)}.`,
    unitLabel: 'ч',
    longest: 48,
  },
];
const FODDER = 1;

/** A number after which «лошадям» is wrong: …1, but not …11. */
const endsInOne = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;

/** Stage 0: n₂ = n₁·k or n₁ : k with an integer answer and n₂ ≥ 2; null otherwise. */
function stage0(rng: Rng): { n1: number; t1: number; n2: number } | null {
  const [n1, t1, k] = [rng.int(2, 12), rng.int(2, 24), rng.pick([2, 3, 4])];
  if (rng.int(0, 1) === 0) return t1 % k === 0 ? { n1, t1, n2: n1 * k } : null;
  // One combine (n₂ = 1) is not «combines»: such a task only repeats the first line of the solution.
  return n1 % k === 0 && n1 > k ? { n1, t1, n2: n1 / k } : null;
}

function inverseBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(INVERSE_ROWS, targetD, rng);
  const wrap = rng.int(0, 2);
  const wording = INVERSE_WORDINGS[wrap] as InverseWording;
  if (row.stage === 2 && rng.int(0, 1) === 1) {
    // The count asked for: t₂, then W, then n₁ unrelated to the count with t₁ = W : n₁ at most 24 — within the month of a
    // harvest and the two days of the sand.
    const { t2, works } = rng.pick(COUNT_TIMES);
    const w = rng.pick(works);
    const n2 = w / toNumber(t2);
    const n1 = rng.pick(divisorsOf(w).filter((n) => unrelated(n, n2) && w / n <= T1_MAX));
    return draftOf(row, {
      text: `${wording.first(n1, w / n1)} ${wording.count(t2)}`,
      value: rat(n2),
      unitLabel: null,
      steps: [wording.whole(n1, w / n1), `${show(w)} : ${show(t2)} = ${show(n2)}.`],
      params: { kind: 'count', wrap, n1, t1: w / n1, t2: toNumber(t2) },
    });
  }
  let drawn: { n1: number; t1: number; n2: number } | null;
  if (row.stage === 0) {
    drawn = stage0(rng);
  } else {
    const { w, pairs } = rng.pick(row.stage === 1 ? STAGE1_WORKS : HALF_WORKS);
    const [n1, n2] = rng.pick(pairs);
    drawn = { n1, t1: w / n1, n2 };
  }
  // The dative «лошадям» is wrong after 21: such a number is not drawn for the fodder (n₂ of stage 0, n₁ of W = 42).
  if (drawn === null || (wrap === FODDER && (endsInOne(drawn.n1) || endsInOne(drawn.n2)))) return null;
  const { n1, t1, n2 } = drawn;
  const value = rat(n1 * t1, n2);
  // A time the object does not take is not drawn for it (L-R43).
  if (Math.max(t1, toNumber(value)) > wording.longest) return null;
  return draftOf(row, {
    text: `${wording.first(n1, t1)} ${wording.time(n2)}`,
    value,
    unitLabel: wording.unitLabel,
    steps: [wording.whole(n1, t1), `${show(n1 * t1)} : ${show(n2)} = ${show(value)}.`],
    params: { kind: 'time', wrap, n1, t1, n2 },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_rate — the amount for one whole unit of time

const RATE_ROWS: readonly Row[] = [
  { stage: 0, d: 1100, t: 45 },
  { stage: 1, d: 1180, t: 50 },
  { stage: 2, d: 1280, t: 60 },
];

/** f as printed and its value. */
interface Part {
  text: string;
  value: Rational;
}

const part = (text: string, value: Rational): Part => ({ text, value });
const F_STAGE0: readonly Part[] = [part('1/2', rat(1, 2)), part('0,5', rat(1, 2))];
const F_STAGE1: readonly Part[] = [
  part('1/4', rat(1, 4)),
  part('1/5', rat(1, 5)),
  part('3/4', rat(3, 4)),
  part('0,2', rat(1, 5)),
  part('0,25', rat(1, 4)),
  part('1,5', rat(3, 2)),
  part('2,5', rat(5, 2)),
];
/** Minutes in an hour. */
const SIXTY = 60;

const DETAIL: Noun = { one: 'деталь', few: 'детали', many: 'деталей' };
const BAG: Noun = { one: 'пакет', few: 'пакета', many: 'пакетов' };
/** After «печатает» (the accusative): «21 страницу», «3 страницы», «5 страниц». */
const PAGE: Noun = { one: 'страницу', few: 'страницы', many: 'страниц' };

/** A unit of time and its form after «За 1»: «За 1 час», «За 1 минуту». */
interface TimeUnit {
  noun: Noun;
  one: string;
}

const HOUR: TimeUnit = { noun: UNITS.hour, one: 'час' };
const MINUTE: TimeUnit = { noun: UNITS.minute, one: 'минуту' };

/**
 * A wording of p_rate (§2.9: a machine and parts, a pump and litres, a packing machine and bags, a printer and pages;
 * no distances): the question comes first. At stages 0–1 `time` is the unit and `rate` the believable part of the
 * table's 20…600 for the device (L-R43): a machine 20…600 parts an hour, a pump 20…600 litres a minute, a packing
 * machine 100…600 bags an hour, a printer 20…60 pages a minute. `perMinute` is the part of stage 2's 2…40 a minute:
 * a machine 2…10 (it makes at most 600 an hour at stages 0–1, L-R48), the others the whole range.
 */
interface RateWording {
  things: string;
  will: string;
  device: string;
  does: string;
  amount: (a: number) => string;
  unitLabel: string | null;
  time: TimeUnit;
  rate: readonly [number, number];
  perMinute: readonly [number, number];
}

const RATE_WORDINGS: readonly RateWording[] = [
  { things: 'деталей', will: 'сделает', device: 'станок', does: 'делает', amount: (a) => count(a, DETAIL), unitLabel: null, time: HOUR, rate: [20, 600], perMinute: [2, 10] },
  { things: 'литров', will: 'перекачает', device: 'насос', does: 'перекачивает', amount: (a) => `${show(a)} л`, unitLabel: 'л', time: MINUTE, rate: [20, 600], perMinute: [2, 40] },
  { things: 'пакетов', will: 'наполнит', device: 'фасовочный автомат', does: 'наполняет', amount: (a) => count(a, BAG), unitLabel: null, time: HOUR, rate: [100, 600], perMinute: [2, 40] },
  { things: 'страниц', will: 'напечатает', device: 'принтер', does: 'печатает', amount: (a) => count(a, PAGE), unitLabel: null, time: MINUTE, rate: [20, 60], perMinute: [2, 40] },
];

/**
 * Stage 2 asks in hours about a rate of 2…40 a minute: §2.9 allows «часы и минуты» beside «минуты и секунды», and
 * none of the four devices is plausible at 2…40 a second, while each one is at 2…40 a minute.
 */
const STAGE2_BIG = HOUR;
const STAGE2_SMALL = MINUTE;

function rateBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(RATE_ROWS, targetD, rng);
  const convert = row.stage === 2;
  // The wording first: its device bounds the rate.
  const wrap = rng.int(0, 3);
  const wording = RATE_WORDINGS[wrap] as RateWording;
  const f = rng.pick(row.stage === 0 ? F_STAGE0 : F_STAGE1);
  const [lo, hi] = convert ? wording.perMinute : wording.rate;
  const r = rng.int(lo, hi);
  const t = convert ? rng.int(2, 5) : rng.int(2, 12);
  const a = ratMul(rat(r), f.value);
  // §2.9: r is not a multiple of 50 (none is in 2…40); the amount for f is a whole number.
  if (r % 50 === 0 || a.d !== 1) return null;
  const big = convert ? STAGE2_BIG : wording.time;
  const small = convert ? STAGE2_SMALL : big;
  const factor = convert ? SIXTY * t : t;
  const value = r * factor;
  const first = `За 1 ${small.one}: ${show(a.n)} : ${f.text} = ${show(r)}.`;
  const last = `За ${count(t, big.noun)}: ${show(r)} × ${show(factor)} = ${show(value)}.`;
  return draftOf(row, {
    text: `Сколько ${wording.things} ${wording.will} ${wording.device} за ${count(t, big.noun)}, если за ${f.text} ${small.noun.few} он ${wording.does} ${wording.amount(a.n)}?`,
    value: rat(value),
    unitLabel: wording.unitLabel,
    steps: convert ? [first, `${count(t, big.noun)} — это ${count(factor, small.noun)}.`, last] : [first, last],
    params: { kind: convert ? 'convert' : 'rate', wrap, a: a.n, f: toNumber(f.value), fText: f.text, T: t },
  });
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  p_direct: definition(
    'p_direct',
    { title: 'пропорция', tipName: 'на пропорцию', advice: 'Сначала найди, сколько приходится на одну единицу.', dMin: 1000, dMax: 1250 },
    directBuild,
  ),
  p_inverse: definition(
    'p_inverse',
    {
      title: 'обратная пропорция',
      tipName: 'на обратную пропорцию',
      advice: 'Чем больше работников, тем меньше времени: сначала найди всю работу для одного.',
      dMin: 1200,
      dMax: 1350,
    },
    inverseBuild,
  ),
  p_rate: definition(
    'p_rate',
    { title: 'производительность', tipName: 'на производительность', advice: 'Сначала найди, сколько получается за одну целую единицу времени.', dMin: 1100, dMax: 1280 },
    rateBuild,
  ),
} satisfies Record<'p_direct' | 'p_inverse' | 'p_rate', PatternDef>;
