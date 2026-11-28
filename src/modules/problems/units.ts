/**
 * «Задачи», units and time (spec §2.10): t_units. Stage 0: hours and minutes; stage 1: the minutes between two clock
 * times of one day; stage 2: an area in сотки or hectares; stage 3: km/h and m/s; stage 4: a flow per minute over
 * hours. The definitions of the units (1 сотка = 100 м², 1 гектар = 10 000 м², 1 м³ = 1000 л) stand only in the
 * solution. Every kind has three wordings (Р21); an object takes only the numbers it fits (L-R43): a film lasts 1,25 h
 * or more, a shift at least 3 h, an excursion runs between 7:00 and 22:00, shifts and excursions keep to five-minute
 * marks, a train at 54 km/h or more, a car at 36…108 km/h, a wind up to 25 m/s, a fast train from 20 m/s.
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratMul } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { UNITS, count } from '../tasks/words';

const SECOND = 1000;

type UnitsKind = 'hToMin' | 'hmToMin' | 'minToH' | 'shift' | 'sotki' | 'hectares' | 'kmhToMs' | 'msToKmh' | 'flow';

interface Row {
  stage: number;
  d: number;
  t: number;
  kind: UnitsKind;
}

const ROWS: readonly Row[] = [
  { stage: 0, d: 900, t: 30, kind: 'hToMin' },
  { stage: 0, d: 900, t: 30, kind: 'hmToMin' },
  { stage: 0, d: 900, t: 30, kind: 'minToH' },
  { stage: 1, d: 1000, t: 45, kind: 'shift' },
  { stage: 2, d: 1050, t: 45, kind: 'sotki' },
  { stage: 2, d: 1100, t: 45, kind: 'hectares' },
  { stage: 3, d: 1150, t: 45, kind: 'kmhToMs' },
  { stage: 3, d: 1150, t: 45, kind: 'msToKmh' },
  { stage: 4, d: 1300, t: 75, kind: 'flow' },
];

/** x hours: 0,25; 0,75; 1,25; 1,5; 1,75; 2,25; 2,5. */
const X: readonly Rational[] = [rat(1, 4), rat(3, 4), rat(5, 4), rat(3, 2), rat(7, 4), rat(9, 4), rat(5, 2)];
const MINUTES: readonly number[] = [15, 45, 75, 90, 105, 135, 150, 210];
const KMH: readonly number[] = [18, 36, 54, 72, 90, 108, 126, 144];
const MS: readonly number[] = [5, 10, 15, 20, 25, 30, 35, 40];
const FLOW: readonly number[] = [25, 40, 50, 75, 100, 125, 150];
/** 1 м/с is 3,6 км/ч. */
const KMH_PER_MS = rat(18, 5);

const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);
/** «8:05»: the hour without a leading zero, the minutes with two digits. */
const clock = (h: number, m: number): string => `${String(h)}:${String(m).padStart(2, '0')}`;
const toNumber = (r: Rational): number => r.n / r.d;

interface Built {
  wrap: number;
  text: string;
  answer: AnswerSpec;
  steps: readonly string[];
  params: Readonly<Record<string, number>>;
}

const ONE_HOUR = '1 час — 60 минут';

// ---------------------------------------------------------------------------------------------------------------
// Stage 0: hours and minutes

/** A film lasts 1,25 h or more (L-R43); the other two take every x of the table. */
const H_TO_MIN: readonly { say: (x: string) => string; fits: (x: Rational) => boolean }[] = [
  { say: (x) => `Сколько минут в ${x}?`, fits: () => true },
  { say: (x) => `Фильм идёт ${x}. Сколько минут длится фильм?`, fits: (x) => 4 * x.n >= 5 * x.d },
  { say: (x) => `Электричка идёт до дачи ${x}. Сколько это минут?`, fits: () => true },
];
const HM_TO_MIN: readonly ((hm: string) => string)[] = [
  (hm) => `Сколько минут в ${hm}?`,
  (hm) => `Самолёт летел ${hm}. Сколько минут длился полёт?`,
  (hm) => `Поход по лесу занял ${hm}. Сколько это минут?`,
];
/** «Запиши десятичной дробью»: the answer takes an integer or a decimal (the p_convert row of §2.4.3). */
const MIN_TO_H: readonly ((M: number) => string)[] = [
  (M) => `Сколько часов в ${show(M)} минутах? Запиши десятичной дробью.`,
  (M) => `Тренировка длилась ${count(M, UNITS.minute)}. Сколько это часов? Запиши десятичной дробью.`,
  (M) => `Дорога до дачи заняла ${count(M, UNITS.minute)}. Сколько это часов? Запиши десятичной дробью.`,
];

function timeBuild(rng: Rng, kind: 'hToMin' | 'hmToMin' | 'minToH'): Built {
  const wrap = rng.int(0, 2);
  if (kind === 'hToMin') {
    const say = H_TO_MIN[wrap] as (typeof H_TO_MIN)[number];
    const x = rng.pick(X.filter(say.fits));
    const minutes = ratMul(x, rat(60));
    const text = say.say(count(x, UNITS.hour));
    return { wrap, text, answer: numberAnswer(minutes, { unitLabel: 'мин' }), steps: [`${ONE_HOUR}: 60 × ${show(x)} = ${show(minutes)}.`], params: { x: toNumber(x) } };
  }
  if (kind === 'hmToMin') {
    const [h, m] = [rng.int(1, 5), rng.int(5, 55)];
    const text = (HM_TO_MIN[wrap] as (hm: string) => string)(`${String(h)} ч ${String(m)} мин`);
    return { wrap, text, answer: numberAnswer(rat(60 * h + m), { unitLabel: 'мин' }), steps: [`${ONE_HOUR}: 60 × ${String(h)} + ${String(m)} = ${String(60 * h + m)}.`], params: { h, m } };
  }
  const M = rng.pick(MINUTES);
  const h = rat(M, 60);
  const answer = numberAnswer(h, { unitLabel: 'ч', forms: ['integer', 'decimal'] });
  return { wrap, text: (MIN_TO_H[wrap] as (M: number) => string)(M), answer, steps: [`${ONE_HOUR}: ${show(M)} : 60 = ${show(h)}.`], params: { M } };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 1: from h₁:m₁ to h₂:m₂ of one day, m₂ < m₁, 1–9 h

const SHIFT_SAY: readonly ((from: string, to: string) => string)[] = [
  (from, to) => `Смена началась в ${from} и закончилась в ${to}. Сколько минут она длилась?`,
  (from, to) => `Поезд отправился в ${from} и прибыл на конечную станцию в ${to}. Сколько минут он был в пути?`,
  (from, to) => `Автобус с экскурсией выехал в ${from} и вернулся в ${to}. Сколько минут длилась поездка?`,
];

function shiftBuild(rng: Rng): Built | null {
  const wrap = rng.int(0, 2);
  // A train keeps to any minute, a shift and an excursion to five-minute marks.
  const step = wrap === 1 ? 1 : 5;
  const [h1, hours] = [rng.int(0, 21), rng.int(2, 9)];
  const h2 = h1 + hours;
  const m1 = step * rng.int(1, Math.floor(59 / step));
  const m2 = step * rng.int(0, m1 / step - 1);
  // Whole hours from h₁:m₁ to h₂:m₁, then back to h₂:m₂: 61…539 minutes.
  const minutes = 60 * hours - (m1 - m2);
  if (h2 > 23 || (wrap === 0 && minutes < 180) || (wrap === 2 && (h1 < 7 || h2 > 21))) return null;
  const [from, to] = [clock(h1, m1), clock(h2, m2)];
  const back = m1 - m2;
  const steps = [`С ${from} до ${clock(h2, m1)} — ${String(hours)} ч, а до ${to} на ${String(back)} мин меньше: ${String(hours)} × 60 − ${String(back)} = ${String(minutes)}.`];
  return { wrap, text: (SHIFT_SAY[wrap] as (from: string, to: string) => string)(from, to), answer: numberAnswer(rat(minutes), { unitLabel: 'мин' }), steps, params: { h1, m1, h2, m2 } };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 2: a rectangle in сотки or hectares

const SOTKI_SAY: readonly ((a: number, b: number) => string)[] = [
  (a, b) => `Фермерская теплица занимает прямоугольник ${show(a)} × ${show(b)} м. Сколько это соток?`,
  (a, b) => `Огород — прямоугольник ${show(a)} × ${show(b)} м. Сколько соток он занимает?`,
  (a, b) => `Дачный участок имеет форму прямоугольника ${show(a)} × ${show(b)} м. Какова его площадь в сотках?`,
];
const HECTARES_SAY: readonly ((a: number, b: number) => string)[] = [
  (a, b) => `Поле ${show(a)} × ${show(b)} м — сколько это гектаров?`,
  (a, b) => `Парк занимает прямоугольник ${show(a)} × ${show(b)} м. Какова площадь парка в гектарах?`,
  (a, b) => `Яблоневый сад — прямоугольник ${show(a)} × ${show(b)} м. Сколько гектаров он занимает?`,
];

function areaBuild(rng: Rng, kind: 'sotki' | 'hectares'): Built | null {
  const sotki = kind === 'sotki';
  // сотки: a, b multiples of 5 in 10…60, a·b a multiple of 50; hectares: multiples of 50 in 100…1000, of 5000.
  const [a, b] = sotki ? [5 * rng.int(2, 12), 5 * rng.int(2, 12)] : [50 * rng.int(2, 20), 50 * rng.int(2, 20)];
  const S = a * b;
  const unit = sotki ? 100 : 10_000;
  if (S % (unit / 2) !== 0) return null;
  const wrap = rng.int(0, 2);
  const value = rat(S, unit);
  const say = (sotki ? SOTKI_SAY : HECTARES_SAY)[wrap] as (a: number, b: number) => string;
  const steps = [`Площадь: ${show(a)} × ${show(b)} = ${show(S)} м².`, `1 ${sotki ? 'сотка' : 'гектар'} — ${show(unit)} м²: ${show(S)} : ${show(unit)} = ${show(value)}.`];
  return { wrap, text: say(a, b), answer: numberAnswer(value, { unitLabel: sotki ? null : 'га' }), steps, params: { a, b } };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 3: km/h and m/s

interface SpeedSay {
  say: (x: number) => string;
  fits: (x: number) => boolean;
}

const KMH_SAY: readonly SpeedSay[] = [
  { say: (v) => `Скорость ${show(v)} км/ч — сколько это метров в секунду?`, fits: () => true },
  { say: (v) => `Поезд идёт со скоростью ${show(v)} км/ч. Сколько метров он проезжает за секунду?`, fits: (v) => v >= 54 },
  { say: (v) => `Машина едет со скоростью ${show(v)} км/ч. Сколько это метров в секунду?`, fits: (v) => v >= 36 && v <= 108 },
];
const MS_SAY: readonly SpeedSay[] = [
  { say: (u) => `Скорость ${show(u)} м/с — сколько это км/ч?`, fits: () => true },
  { say: (u) => `Ветер дует со скоростью ${show(u)} м/с. Сколько это километров в час?`, fits: (u) => u <= 25 },
  { say: (u) => `Скорый поезд идёт со скоростью ${show(u)} м/с. Сколько это километров в час?`, fits: (u) => u >= 20 },
];

function speedBuild(rng: Rng, kind: 'kmhToMs' | 'msToKmh'): Built {
  const wrap = rng.int(0, 2);
  const toMs = kind === 'kmhToMs';
  const say = (toMs ? KMH_SAY : MS_SAY)[wrap] as SpeedSay;
  // The wording first, then a speed it fits, each equally likely.
  const x = rng.pick((toMs ? KMH : MS).filter(say.fits));
  const value = toMs ? rat(5 * x, 18) : ratMul(rat(x), KMH_PER_MS);
  const step = `1 м/с — это 3,6 км/ч: ${show(x)} ${toMs ? ':' : '×'} 3,6 = ${show(value)}.`;
  return { wrap, text: say.say(x), answer: numberAnswer(value, { unitLabel: toMs ? 'м/с' : 'км/ч' }), steps: [step], params: toMs ? { v: x } : { u: x } };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 4: a litres (grams) a minute for T hours, in cubic metres (kilograms)

interface FlowSay {
  say: (a: number, T: number) => string;
  /** The small unit, the big one and the unit label of the answer. */
  small: string;
  big: string;
  unit: string;
}

const FLOW_SAY: readonly FlowSay[] = [
  { say: (a, T) => `Насос качает ${count(a, UNITS.litre)} в минуту. Сколько кубометров он накачает за ${String(T)} ч?`, small: 'л', big: '1 м³', unit: 'м³' },
  { say: (a, T) => `Дозатор на фабрике сыплет ${show(a)} г сахара в минуту. Сколько килограммов сахара он насыплет за ${String(T)} ч?`, small: 'г', big: '1 кг', unit: 'кг' },
  { say: (a, T) => `Фонтан расходует ${count(a, UNITS.litre)} воды в минуту. Сколько кубометров воды уйдёт за ${String(T)} ч?`, small: 'л', big: '1 м³', unit: 'м³' },
];

function flowBuild(rng: Rng): Built {
  const [a, T, wrap] = [rng.pick(FLOW), rng.int(2, 8), rng.int(0, 2)];
  const say = FLOW_SAY[wrap] as FlowSay;
  const [hour, all] = [60 * a, 60 * a * T];
  const value = rat(all, 1000);
  const steps = [
    `За час: ${show(a)} × 60 = ${show(hour)} ${say.small}, за ${String(T)} ч — ${show(hour)} × ${String(T)} = ${show(all)} ${say.small}.`,
    `${say.big} — 1000 ${say.small}: ${show(all)} : 1000 = ${show(value)}.`,
  ];
  return { wrap, text: say.say(a, T), answer: numberAnswer(value, { unitLabel: say.unit }), steps, params: { a, T } };
}

// ---------------------------------------------------------------------------------------------------------------

function built(rng: Rng, kind: UnitsKind): Built | null {
  switch (kind) {
    case 'hToMin':
    case 'hmToMin':
    case 'minToH':
      return timeBuild(rng, kind);
    case 'shift':
      return shiftBuild(rng);
    case 'sotki':
    case 'hectares':
      return areaBuild(rng, kind);
    case 'kmhToMs':
    case 'msToKmh':
      return speedBuild(rng, kind);
    case 'flow':
      return flowBuild(rng);
  }
}

function build(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(ROWS, targetD, rng);
  const b = built(rng, row.kind);
  if (b === null) return null;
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

export const DEFS = {
  t_units: {
    id: 't_units',
    exercise: 'problems',
    title: 'единицы и время',
    tipName: 'на единицы и время',
    advice: 'Сначала переведи всё в одни единицы, потом считай.',
    lesson: null,
    dMin: 900,
    dMax: 1300,
    source: 'generator',
    build,
  },
} satisfies Record<'t_units', PatternDef>;
