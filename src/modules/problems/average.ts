/**
 * «Задачи», the average (spec §2.10): t_average. Stage 0: the mean of 3–5 numbers; stage 1: the missing value of a
 * known mean; stage 2: the mean mass of two kinds of boxes; stage 3: the mean speed there and back, from the spec's
 * table of eight speed pairs. Every stage has three wordings (Р21). At stage 3 the object is the one the speeds fit
 * (L-R43): a car for 30…120 km/h, a cyclist for 10…30, a skier for 3…12 (uphill the slower one); the car and the cyclist
 * come in either order.
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratDiv } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { UNITS, count, type Noun } from '../tasks/words';

const SECOND = 1000;

type AverageKind = 'mean' | 'missing' | 'weighted' | 'speed';

interface Row {
  stage: number;
  d: number;
  t: number;
  kind: AverageKind;
}

const ROWS: readonly Row[] = [
  { stage: 0, d: 950, t: 40, kind: 'mean' },
  { stage: 1, d: 1200, t: 60, kind: 'missing' },
  { stage: 2, d: 1300, t: 75, kind: 'weighted' },
  { stage: 3, d: 1380, t: 90, kind: 'speed' },
];

const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);
const sumOf = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0);
/** «40, 52 и 38». */
const listOf = (xs: readonly string[]): string => `${xs.slice(0, -1).join(', ')} и ${String(xs.at(-1))}`;
const days = (n: number): string => count(n, UNITS.day);

/** «прочитал 21 страницу»: the accusative after the verb. */
const PAGE: Noun = { one: 'страницу', few: 'страницы', many: 'страниц' };

/** What a stage builds: the wording, the answer, the solution lines before the answer line, the numbers of the task. */
interface Built {
  wrap: number;
  text: string;
  answer: AnswerSpec;
  steps: readonly string[];
  params: Readonly<Record<string, number>>;
}

/** The listed values as params x1, x2, … */
const listed = (xs: readonly number[]): Record<string, number> => Object.fromEntries(xs.map((x, i) => [`x${String(i + 1)}`, x]));

// ---------------------------------------------------------------------------------------------------------------
// Stage 0: the mean of 3–5 numbers from 4…60, whole or x,5

interface MeanSay {
  say: (n: number, list: string) => string;
  /** «Чисел: 3.», «Дней: 3.» */
  counted: string;
}

const MEAN_SAY: readonly MeanSay[] = [
  { say: (_n, list) => `Найди среднее арифметическое чисел: ${list}.`, counted: 'Чисел' },
  { say: (n, list) => `Сельский магазин работал ${days(n)}. Покупателей по дням было: ${list}. Сколько покупателей в среднем приходило за день?`, counted: 'Дней' },
  { say: (n, list) => `Ученик читал книгу ${days(n)}. По дням он прочитал страниц: ${list}. Сколько страниц в среднем он читал за день?`, counted: 'Дней' },
];

function meanBuild(rng: Rng): Built | null {
  const n = rng.int(3, 5);
  const xs = Array.from({ length: n }, () => rng.int(4, 60));
  const T = sumOf(xs);
  // Whole or x,5: twice the mean is whole.
  if ((2 * T) % n !== 0) return null;
  const wrap = rng.int(0, 2);
  const say = MEAN_SAY[wrap] as MeanSay;
  const mean = rat(T, n);
  const steps = [`Сумма: ${show(T)}. ${say.counted}: ${String(n)}.`, `${show(T)} : ${String(n)} = ${show(mean)}.`];
  return { wrap, text: say.say(n, listOf(xs.map(show))), answer: numberAnswer(mean), steps, params: { n, ...listed(xs) } };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 1: n days at a mean M, the first n − 1 given, the last asked

/** The days said in words, as the spec's example does: «За четыре дня … За первые три дня … в четвёртый день». */
const DAY_WORDS: Readonly<Record<4 | 5, { all: string; first: string; last: string }>> = {
  4: { all: 'четыре дня', first: 'три дня', last: 'четвёртый' },
  5: { all: 'пять дней', first: 'четыре дня', last: 'пятый' },
};

interface MissingSay {
  say: (w: { all: string; first: string; last: string }, M: number, xs: readonly number[]) => string;
  unit: string | null;
}

const MISSING_SAY: readonly MissingSay[] = [
  {
    say: (w, M, xs) => `За ${w.all} бригада выложила плиткой в среднем по ${show(M)} м дорожки в день. За первые ${w.first} — ${listOf(xs.map(show))} м. Сколько метров дорожки бригада выложила в ${w.last} день?`,
    unit: 'м',
  },
  {
    say: (w, M, xs) => `За ${w.all} велосипедист проезжал в среднем по ${show(M)} км в день. За первые ${w.first} он проехал ${listOf(xs.map(show))} км. Сколько километров он проехал в ${w.last} день?`,
    unit: 'км',
  },
  {
    say: (w, M, xs) =>
      `Ученик читал книгу ${w.all} и прочитывал в среднем ${count(M, PAGE)} в день. За первые ${w.first} он прочитал ${listOf([...xs.slice(0, -1).map(show), count(xs.at(-1) as number, PAGE)])}. Сколько страниц он прочитал в ${w.last} день?`,
    unit: null,
  },
];

function missingBuild(rng: Rng): Built | null {
  const [n, M] = [rng.pick([4, 5] as const), rng.int(10, 60)];
  const xs = Array.from({ length: n - 1 }, () => M + rng.int(-8, 8));
  const T = n * M;
  const known = sumOf(xs);
  const last = T - known;
  if (new Set(xs).size === 1 || last < 1 || last > 2 * M) return null;
  const wrap = rng.int(0, 2);
  const say = MISSING_SAY[wrap] as MissingSay;
  const steps = [`Всего за ${days(n)}: ${show(M)} × ${String(n)} = ${show(T)}.`, `За первые дни: ${show(known)}.`, `${show(T)} − ${show(known)} = ${show(last)}.`];
  return { wrap, text: say.say(DAY_WORDS[n], M, xs), answer: numberAnswer(rat(last), { unitLabel: say.unit }), steps, params: { n, M, ...listed(xs) } };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 2: n₁ boxes of m₁ kg and n₂ of m₂ kg, the mean mass, at most one decimal place

interface WeightedSay {
  say: (n1: number, m1: number, n2: number, m2: number) => string;
  /** «Коробок 8: …» */
  counted: string;
}

const BOX: Noun = { one: 'коробка', few: 'коробки', many: 'коробок' };
const SACK: Noun = { one: 'мешок', few: 'мешка', many: 'мешков' };
const CRATE: Noun = { one: 'ящик', few: 'ящика', many: 'ящиков' };

const WEIGHTED_SAY: readonly WeightedSay[] = [
  { say: (n1, m1, n2, m2) => `Привезли ${count(n1, BOX)} по ${show(m1)} кг и ${count(n2, BOX)} по ${show(m2)} кг. Какова средняя масса коробки?`, counted: 'Коробок' },
  { say: (n1, m1, n2, m2) => `На складе ${count(n1, SACK)} картофеля по ${show(m1)} кг и ${count(n2, SACK)} по ${show(m2)} кг. Какова средняя масса одного мешка?`, counted: 'Мешков' },
  {
    say: (n1, m1, n2, m2) => `В машину погрузили ${count(n1, CRATE)} гвоздей по ${show(m1)} кг и ${count(n2, CRATE)} по ${show(m2)} кг. Сколько в среднем весит один ящик?`,
    counted: 'Ящиков',
  },
];

function weightedBuild(rng: Rng): Built | null {
  const [n1, n2, m1, m2] = [rng.int(2, 8), rng.int(2, 8), rng.int(5, 40), rng.int(5, 40)];
  if (m1 === m2) return null;
  const T = n1 * m1 + n2 * m2;
  const N = n1 + n2;
  const mean = rat(T, N);
  // At most one decimal place: ten times the mean is whole.
  if ((10 * T) % N !== 0) return null;
  const wrap = rng.int(0, 2);
  const say = WEIGHTED_SAY[wrap] as WeightedSay;
  const steps = [`Общая масса: ${String(n1)} × ${show(m1)} + ${String(n2)} × ${show(m2)} = ${show(T)} кг.`, `${say.counted} ${String(N)}: ${show(T)} : ${String(N)} = ${show(mean)} кг.`];
  return { wrap, text: say.say(n1, m1, n2, m2), answer: numberAnswer(mean, { unitLabel: 'кг' }), steps, params: { n1, m1, n2, m2 } };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 3: there at v₁, back at v₂ — the mean speed 2·v₁·v₂ / (v₁ + v₂)

/** (v₁; v₂) of the spec's table with the wording the speeds fit: 0 a car, 1 a cyclist, 2 a skier. */
const SPEEDS: readonly (readonly [number, number, 0 | 1 | 2])[] = [
  [40, 60, 0], [30, 60, 0], [20, 30, 1], [60, 90, 0], [40, 120, 0], [4, 12, 2], [3, 6, 2], [10, 15, 1],
];

const SPEED_SAY: readonly ((v1: number, v2: number) => string)[] = [
  (v1, v2) => `Туда машина ехала со скоростью ${show(v1)} км/ч, обратно по той же дороге — ${show(v2)} км/ч. Какова средняя скорость на всём пути?`,
  (v1, v2) => `Велосипедист ехал до озера со скоростью ${show(v1)} км/ч, а обратно по той же дороге — со скоростью ${show(v2)} км/ч. Какова его средняя скорость на всём пути?`,
  (v1, v2) => `Лыжник поднимался в гору со скоростью ${show(v1)} км/ч, а спускался по той же лыжне со скоростью ${show(v2)} км/ч. Какова его средняя скорость на всём пути?`,
];

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

function speedBuild(rng: Rng): Built {
  const [a, b, wrap] = rng.pick(SPEEDS);
  // The skier climbs at the lower speed; the car and the cyclist go either way first.
  const [v1, v2] = wrap === 2 || rng.int(0, 1) === 0 ? [a, b] : [b, a];
  // One way of L km, L the least common multiple of the speeds: both times are whole hours.
  const L = (v1 * v2) / gcd(v1, v2);
  const [t1, t2] = [L / v1, L / v2];
  const mean = ratDiv(rat(2 * L), rat(t1 + t2));
  const legs = wrap === 2 ? `в гору ${show(t1)} ч, с горы ${show(t2)} ч` : `туда ${show(t1)} ч, обратно ${show(t2)} ч`;
  const steps = [`Возьми путь в одну сторону ${show(L)} км: ${legs}.`, `Весь путь ${show(2 * L)} км за ${show(t1 + t2)} ч: ${show(2 * L)} : ${show(t1 + t2)} = ${show(mean)} км/ч.`];
  return { wrap, text: (SPEED_SAY[wrap] as (v1: number, v2: number) => string)(v1, v2), answer: numberAnswer(mean, { unitLabel: 'км/ч' }), steps, params: { v1, v2 } };
}

// ---------------------------------------------------------------------------------------------------------------

function build(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(ROWS, targetD, rng);
  const built = row.kind === 'mean' ? meanBuild(rng) : row.kind === 'missing' ? missingBuild(rng) : row.kind === 'weighted' ? weightedBuild(rng) : speedBuild(rng);
  if (built === null) return null;
  return {
    difficulty: row.d,
    prompt: textPrompt(built.text),
    answer: built.answer,
    solution: [...built.steps, answerLine(built.answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...built.params, kind: row.kind, stage: row.stage, wrap: built.wrap },
  };
}

export const DEFS = {
  t_average: {
    id: 't_average',
    exercise: 'problems',
    title: 'среднее арифметическое',
    tipName: 'на среднее',
    advice: 'Среднее, умноженное на количество, даёт сумму — работай с суммой.',
    lesson: 'average',
    dMin: 950,
    dMax: 1380,
    source: 'generator',
    build,
  },
} satisfies Record<'t_average', PatternDef>;
