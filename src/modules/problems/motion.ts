/**
 * «Задачи», motion (spec §2.10): t_motion, t_towards, t_chase and t_river. A task is one short everyday situation in
 * `prompt.text` (Р20: no lines); the unit of the answer is named in the question or follows from it and is shown next
 * to the field (Р5). Every kind has three wordings or more (Р21): wrap 0 is the spec's own template, the others are
 * written by the definition of the kind — another participant, another setting, another build of the phrase.
 *
 * Every participant moves at a speed that fits it: a candidate whose drawn speed does not fit the participant of its
 * wording is rejected (§2.6 rule 7), never repaired; the ranges are those of SPEEDS (t_towards: the spec's own, within
 * them).
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratAdd, ratDiv, ratMul } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { count, UNITS } from '../tasks/words';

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

/** A number in Russian notation: «2,5», «1/3», «1 2/3» (Р19: a plain space follows it in the text). */
const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);
const km = (x: number | Rational): string => `${show(x)} км`;
const kmh = (x: number | Rational): string => `${show(x)} км/ч`;
const hours = (x: number | Rational): string => `${show(x)} ч`;
/** The JS number of a finite decimal, for params: 105/2 → 52.5. */
const toNumber = (r: Rational): number => r.n / r.d;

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

/** Speeds in km/h that fit a participant: from lo to hi, both included. */
interface Speeds {
  lo: number;
  hi: number;
}

/**
 * Believable speeds: a pedestrian 4–6, a cyclist 10–25, a tractor 10–20, a bus and a truck 30–90, a motorcyclist and
 * a car 40–110, a train 50–120 km/h.
 */
const SPEEDS = {
  pedestrian: { lo: 4, hi: 6 },
  cyclist: { lo: 10, hi: 25 },
  tractor: { lo: 10, hi: 20 },
  bus: { lo: 30, hi: 90 },
  truck: { lo: 30, hi: 90 },
  moto: { lo: 40, hi: 110 },
  car: { lo: 40, hi: 110 },
  train: { lo: 50, hi: 120 },
} as const satisfies Record<string, Speeds>;

const fits = (s: Speeds, v: number): boolean => v >= s.lo && v <= s.hi;

// ---------------------------------------------------------------------------------------------------------------
// t_motion — speed, time and distance: one action; a time in hours and minutes; the minutes of a trip

type MotionKind = 'distance' | 'speed' | 'time' | 'clock' | 'minutes';

const MOTION_ROWS: readonly Row<MotionKind>[] = [
  { stage: 0, d: 900, t: 30, kind: 'distance' },
  { stage: 0, d: 900, t: 30, kind: 'speed' },
  { stage: 0, d: 900, t: 30, kind: 'time' },
  { stage: 1, d: 1050, t: 45, kind: 'clock' },
  { stage: 2, d: 1100, t: 45, kind: 'minutes' },
];

/** A wording of one participant: its speeds and the text from the two numbers the task shows. */
interface Say2 {
  who: Speeds;
  say: (a: string, b: string) => string;
}

/** Stage 0, from v and t. */
const DISTANCE_SAY: readonly Say2[] = [
  { who: SPEEDS.train, say: (v, t) => `Поезд шёл ${t} со скоростью ${v}. Какое расстояние он прошёл?` },
  { who: SPEEDS.car, say: (v, t) => `Легковая машина ехала ${t} со скоростью ${v}. Сколько километров она проехала?` },
  { who: SPEEDS.moto, say: (v, t) => `Мотоциклист был в пути ${t} и всё время ехал со скоростью ${v}. Какой путь он проделал?` },
];

/** Stage 0, from S and t. */
const SPEED_SAY: readonly Say2[] = [
  { who: SPEEDS.bus, say: (S, t) => `Автобус проехал ${S} за ${t}. С какой скоростью он ехал?` },
  { who: SPEEDS.train, say: (S, t) => `За ${t} поезд без остановок прошёл ${S}. Какой была его скорость?` },
  { who: SPEEDS.car, say: (S, t) => `Чтобы проехать ${S}, легковой машине понадобилось ${t}. С какой скоростью она ехала?` },
];

/** Stage 0, from S and v. */
const TIME_SAY: readonly Say2[] = [
  { who: SPEEDS.truck, say: (S, v) => `Сколько часов нужно грузовику, чтобы проехать ${S} со скоростью ${v}?` },
  { who: SPEEDS.train, say: (S, v) => `Поезд идёт со скоростью ${v}. За сколько часов он пройдёт ${S}?` },
  { who: SPEEDS.moto, say: (S, v) => `Мотоциклисту нужно проехать ${S}. Сколько часов займёт дорога, если ехать со скоростью ${v}?` },
];

/** Stage 1, from v and the time. */
const CLOCK_SAY: readonly Say2[] = [
  { who: SPEEDS.bus, say: (v, time) => `Автобус едет со скоростью ${v}. Сколько километров он проедет за ${time}?` },
  { who: SPEEDS.cyclist, say: (v, time) => `Велосипедист ехал ${time} со скоростью ${v}. Сколько километров он проехал?` },
  { who: SPEEDS.train, say: (v, time) => `Скорость поезда ${v}. Какое расстояние он пройдёт за ${time}?` },
];

/** Stage 2, from S and v. */
const MINUTES_SAY: readonly Say2[] = [
  { who: SPEEDS.train, say: (S, v) => `Поезд идёт со скоростью ${v}. Сколько минут у него займёт путь ${S}?` },
  { who: SPEEDS.car, say: (S, v) => `Легковая машина едет со скоростью ${v}. За сколько минут она проедет ${S}?` },
  { who: SPEEDS.bus, say: (S, v) => `Сколько минут займёт путь ${S} на автобусе, который едет со скоростью ${v}?` },
];

/** The times of stage 1, written as the spec writes them, and their minutes. */
const CLOCK: readonly { say: string; minutes: number }[] = [
  { say: count(20, UNITS.minute), minutes: 20 },
  { say: count(45, UNITS.minute), minutes: 45 },
  { say: '1 ч 15 мин', minutes: 75 },
  { say: count(rat(3, 2), UNITS.hour), minutes: 90 },
  { say: '2 ч 30 мин', minutes: 150 },
];

/** No wording fits 20 km/h (a cyclist would make 6 % of the stage): the list of the spec starts at 30. */
const MINUTES_V: readonly number[] = [30, 40, 45, 50, 60, 75, 80, 90, 100, 120];
const MINUTES_K: readonly number[] = [10, 15, 20, 24, 36, 40, 45, 48, 75, 90, 100];

/** Stage 0: v a multiple of 5 in 30…120, t in 2…8, S = v·t; the kind asks for one of them. */
function oneAction(rng: Rng, kind: 'distance' | 'speed' | 'time'): Built | null {
  const [v, t] = [5 * rng.int(6, 24), rng.int(2, 8)];
  const S = v * t;
  switch (kind) {
    case 'distance': {
      const { wrap, say } = wording(rng, DISTANCE_SAY);
      if (!fits(say.who, v)) return null;
      return { wrap, text: say.say(kmh(v), hours(t)), answer: numberAnswer(rat(S), { unitLabel: 'км' }), steps: [`${show(v)} × ${show(t)} = ${km(S)}.`], params: { v, t } };
    }
    case 'speed': {
      const { wrap, say } = wording(rng, SPEED_SAY);
      if (!fits(say.who, v)) return null;
      return { wrap, text: say.say(km(S), hours(t)), answer: numberAnswer(rat(v), { unitLabel: 'км/ч' }), steps: [`${show(S)} : ${show(t)} = ${kmh(v)}.`], params: { S, t } };
    }
    default: {
      const { wrap, say } = wording(rng, TIME_SAY);
      if (!fits(say.who, v)) return null;
      return { wrap, text: say.say(km(S), kmh(v)), answer: numberAnswer(rat(t), { unitLabel: 'ч' }), steps: [`${show(S)} : ${show(v)} = ${hours(t)}.`], params: { S, v } };
    }
  }
}

/** Stage 1: v a multiple of 12 in 12…120, the time one of five; the minutes become a share of an hour first. */
function clock(rng: Rng): Built | null {
  const [v, time] = [12 * rng.int(1, 10), rng.pick(CLOCK)];
  const { wrap, say } = wording(rng, CLOCK_SAY);
  if (!fits(say.who, v)) return null;
  const share = rat(time.minutes, 60);
  const x = ratMul(rat(v), share);
  const inHours = count(share, UNITS.hour);
  // «1,5 часа» is already in hours: the product is the whole solution.
  const convert = time.say === inHours ? [] : [`${time.say} — это ${inHours}.`];
  const steps = [...convert, `${show(v)} × ${show(share)} = ${km(x)}.`];
  return { wrap, text: say.say(kmh(v), time.say), answer: numberAnswer(x, { unitLabel: 'км' }), steps, params: { v, time: time.say } };
}

/** Stage 2: v and the minutes k of their tables, S = v·k/60 whole; the hours of the trip become minutes. */
function minutes(rng: Rng): Built | null {
  const [v, k] = [rng.pick(MINUTES_V), rng.pick(MINUTES_K)];
  if ((v * k) % 60 !== 0) return null;
  const S = (v * k) / 60;
  const { wrap, say } = wording(rng, MINUTES_SAY);
  if (!fits(say.who, v)) return null;
  const inHours = count(rat(k, 60), UNITS.hour);
  const steps = [`${show(S)} : ${show(v)} = ${inHours}.`, `${inHours} — это ${show(k)} мин.`];
  return { wrap, text: say.say(km(S), kmh(v)), answer: numberAnswer(rat(k), { unitLabel: 'мин' }), steps, params: { S, v } };
}

function motionBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(MOTION_ROWS, targetD, rng);
  const built = row.kind === 'clock' ? clock(rng) : row.kind === 'minutes' ? minutes(rng) : oneAction(rng, row.kind);
  return built === null ? null : draftOf(row, built);
}

// ---------------------------------------------------------------------------------------------------------------
// t_towards — apart from one place; towards each other: when they meet, how far apart they still are

type TowardsKind = 'apart' | 'meet' | 'gap';

const TOWARDS_ROWS: readonly Row<TowardsKind>[] = [
  { stage: 0, d: 1100, t: 45, kind: 'apart' },
  { stage: 1, d: 1150, t: 60, kind: 'meet' },
  { stage: 2, d: 1200, t: 60, kind: 'gap' },
];

/** A participant of t_towards: its speeds, and at stage 0 the step of its speed. */
interface Mover extends Speeds {
  step: 1 | 5;
}

/** The speeds of the kind by the spec: пешеход 4–6, велосипедист 10–20, остальные 30–90 км/ч. */
const TOWARDS_SPEEDS = { pedestrian: { lo: 4, hi: 6 }, cyclist: { lo: 10, hi: 20 }, other: { lo: 30, hi: 90 } } as const satisfies Record<string, Speeds>;

/** The believable speeds of SPEEDS within the spec's speeds of the kind; a walker or a cyclist by 1 km/h, motor transport by 5. */
const within = (believable: Speeds, kind: Speeds, step: 1 | 5): Mover => ({ lo: Math.max(believable.lo, kind.lo), hi: Math.min(believable.hi, kind.hi), step });

const MOVER = {
  pedestrian: within(SPEEDS.pedestrian, TOWARDS_SPEEDS.pedestrian, 1),
  cyclist: within(SPEEDS.cyclist, TOWARDS_SPEEDS.cyclist, 1),
  bus: within(SPEEDS.bus, TOWARDS_SPEEDS.other, 5),
  truck: within(SPEEDS.truck, TOWARDS_SPEEDS.other, 5),
  moto: within(SPEEDS.moto, TOWARDS_SPEEDS.other, 5),
  car: within(SPEEDS.car, TOWARDS_SPEEDS.other, 5),
  train: within(SPEEDS.train, TOWARDS_SPEEDS.other, 5),
} as const satisfies Record<string, Mover>;

/** The speed of a participant: at stage 0 by its step; at stages 1–2 a multiple of 5 from 10…90 (spec) in its range. */
function speedOf(rng: Rng, m: Mover, stage: number): number {
  const step = stage === 0 ? m.step : 5;
  const [lo, hi] = stage === 0 ? [m.lo, m.hi] : [Math.max(m.lo, 10), Math.min(m.hi, 90)];
  return step * rng.int(Math.ceil(lo / step), Math.floor(hi / step));
}

/** Stage 0: the pair, the most hours of the trip, and the text from v₁, v₂ (with «км/ч» where the wording puts it) and t. */
interface ApartSay {
  first: Mover;
  second: Mover;
  longest: number;
  say: (v1: number, v2: number, t: string) => string;
}

const APART_SAY: readonly ApartSay[] = [
  {
    first: MOVER.bus,
    second: MOVER.moto,
    longest: 5,
    say: (v1, v2, t) =>
      `Из одного посёлка в противоположные стороны одновременно выехали автобус и мотоциклист со скоростями ${show(v1)} и ${kmh(v2)}. Какое расстояние будет между ними через ${t}?`,
  },
  {
    first: MOVER.train,
    second: MOVER.train,
    longest: 5,
    say: (v1, v2, t) =>
      `От станции в противоположные стороны одновременно отправились два поезда: один идёт со скоростью ${kmh(v1)}, другой — ${kmh(v2)}. Сколько километров будет между ними через ${t}?`,
  },
  {
    first: MOVER.truck,
    second: MOVER.car,
    longest: 5,
    say: (v1, v2, t) =>
      `С одной заправки в противоположные стороны одновременно выехали грузовик со скоростью ${kmh(v1)} и легковая машина со скоростью ${kmh(v2)}. Какое расстояние будет между ними через ${t}?`,
  },
  {
    first: MOVER.cyclist,
    second: MOVER.cyclist,
    longest: 5,
    say: (v1, v2, t) =>
      `Два велосипедиста одновременно выехали от одного перекрёстка в противоположные стороны. Скорость одного ${kmh(v1)}, другого — ${kmh(v2)}. Сколько километров будет между ними через ${t}?`,
  },
  {
    first: MOVER.pedestrian,
    second: MOVER.cyclist,
    // A pedestrian walks 2–3 hours, not 20–30 km without a stop (drawn so, the pair keeps its share).
    longest: 3,
    say: (v1, v2, t) =>
      `Из деревни в противоположные стороны одновременно вышел пешеход и выехал велосипедист. Пешеход идёт со скоростью ${kmh(v1)}, велосипедист едет со скоростью ${kmh(v2)}. Какое расстояние будет между ними через ${t}?`,
  },
];

/** Stages 1–2: the pair (no pedestrian), the start of the text from S, v₁, v₂, and the two questions. */
interface TowardsSay {
  first: Mover;
  second: Mover;
  start: (S: string, v1: number, v2: number) => string;
  meet: string;
  gap: (t: string) => string;
}

const TOWARDS_SAY: readonly TowardsSay[] = [
  {
    first: MOVER.bus,
    second: MOVER.moto,
    start: (S, v1, v2) => `Из двух посёлков, между которыми ${S}, одновременно навстречу друг другу выехали автобус (${kmh(v1)}) и мотоциклист (${kmh(v2)}).`,
    meet: 'Через сколько часов они встретятся?',
    gap: (t) => `Какое расстояние будет между ними через ${t}?`,
  },
  {
    first: MOVER.train,
    second: MOVER.train,
    start: (S, v1, v2) => `Между двумя станциями ${S}. С них одновременно навстречу друг другу вышли два поезда: один со скоростью ${kmh(v1)}, другой — ${kmh(v2)}.`,
    meet: 'Через сколько часов поезда встретятся?',
    gap: (t) => `Сколько километров будет между поездами через ${t}?`,
  },
  {
    first: MOVER.truck,
    second: MOVER.car,
    start: (S, v1, v2) =>
      `Грузовик и легковая машина выехали одновременно навстречу друг другу из двух городов, между которыми ${S}. Грузовик едет со скоростью ${kmh(v1)}, машина — ${kmh(v2)}.`,
    meet: 'Через сколько часов они встретятся?',
    gap: (t) => `Какое расстояние будет между ними через ${t}?`,
  },
  {
    first: MOVER.cyclist,
    second: MOVER.cyclist,
    start: (S, v1, v2) => `Расстояние между двумя деревнями ${S}. Из них одновременно навстречу друг другу выехали два велосипедиста со скоростями ${show(v1)} и ${kmh(v2)}.`,
    meet: 'Через сколько часов велосипедисты встретятся?',
    gap: (t) => `Сколько километров будет между велосипедистами через ${t}?`,
  },
];

const MEET_T: readonly Rational[] = [rat(3, 2), rat(2), rat(5, 2), rat(3), rat(4), rat(5)];

function apart(rng: Rng): Built | null {
  const { wrap, say } = wording(rng, APART_SAY);
  const [v1, v2, t] = [speedOf(rng, say.first, 0), speedOf(rng, say.second, 0), rng.int(2, say.longest)];
  if (v1 === v2) return null;
  const x = v1 + v2;
  const steps = [`За час они удаляются на ${show(v1)} + ${show(v2)} = ${km(x)}.`, `${show(x)} × ${show(t)} = ${km(x * t)}.`];
  return { wrap, text: say.say(v1, v2, hours(t)), answer: numberAnswer(rat(x * t), { unitLabel: 'км' }), steps, params: { v1, v2, t } };
}

function towards(rng: Rng, kind: 'meet' | 'gap'): Built | null {
  const { wrap, say } = wording(rng, TOWARDS_SAY);
  const [v1, v2, t] = [speedOf(rng, say.first, 1), speedOf(rng, say.second, 1), rng.pick(MEET_T)];
  if (v1 === v2) return null;
  const x = rat(v1 + v2);
  const y = ratMul(x, t);
  // The distance between two places is a whole number of kilometres (S = 217,5 км looks made up).
  if (y.d !== 1) return null;
  const closer = `За час они сближаются на ${show(v1)} + ${show(v2)} = ${km(x)}.`;
  if (kind === 'meet') {
    const steps = [closer, `${show(y)} : ${show(x)} = ${hours(t)}.`];
    return { wrap, text: `${say.start(km(y), v1, v2)} ${say.meet}`, answer: numberAnswer(t, { unitLabel: 'ч' }), steps, params: { S: toNumber(y), v1, v2 } };
  }
  // They have not met yet: S is above the distance they close by a multiple of 5 from 5…100.
  const gap = rat(5 * rng.int(1, 20));
  const S = ratAdd(y, gap);
  const steps = [closer, `За ${hours(t)} они сблизятся на ${show(x)} × ${show(t)} = ${km(y)}.`, `${show(S)} − ${show(y)} = ${km(gap)}.`];
  const params = { S: toNumber(S), v1, v2, t: toNumber(t) };
  return { wrap, text: `${say.start(km(S), v1, v2)} ${say.gap(hours(t))}`, answer: numberAnswer(gap, { unitLabel: 'км' }), steps, params };
}

function towardsBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(TOWARDS_ROWS, targetD, rng);
  const built = row.kind === 'apart' ? apart(rng) : towards(rng, row.kind);
  return built === null ? null : draftOf(row, built);
}

// ---------------------------------------------------------------------------------------------------------------
// t_chase — catching up: from a gap; from a later start

type ChaseKind = 'ahead' | 'later';

const CHASE_ROWS: readonly Row<ChaseKind>[] = [
  { stage: 0, d: 1200, t: 60, kind: 'ahead' },
  { stage: 1, d: 1280, t: 75, kind: 'later' },
];

/** The one ahead, the one who catches up, and the text from the numbers of the stage. */
interface ChaseSay {
  lead: Speeds;
  chaser: Speeds;
  say: (v1: number, x: string, v2: number) => string;
}

/** Stage 0: x is the gap S. */
const AHEAD_SAY: readonly ChaseSay[] = [
  {
    lead: SPEEDS.truck,
    chaser: SPEEDS.car,
    say: (v1, S, v2) => `Грузовик едет со скоростью ${kmh(v1)}. В ${S} позади него в ту же сторону едет легковая машина со скоростью ${kmh(v2)}. Через сколько часов она догонит грузовик?`,
  },
  {
    lead: SPEEDS.bus,
    chaser: SPEEDS.moto,
    say: (v1, S, v2) =>
      `Автобус идёт со скоростью ${kmh(v1)}, а в ${S} позади него в ту же сторону едет мотоциклист со скоростью ${kmh(v2)}. Через сколько часов мотоциклист догонит автобус?`,
  },
  {
    lead: SPEEDS.train,
    chaser: SPEEDS.train,
    say: (v1, S, v2) =>
      `По соседним путям в одну сторону идут два поезда. Товарный идёт со скоростью ${kmh(v1)}, а пассажирский отстаёт от него на ${S} и идёт со скоростью ${kmh(v2)}. Через сколько часов пассажирский поезд догонит товарный?`,
  },
];

/** Stage 1: x is the head start d; `who` names the one who sets off later in the solution («К выезду мотоциклиста»). */
const LATER_SAY: readonly (ChaseSay & { who: string })[] = [
  {
    lead: SPEEDS.cyclist,
    chaser: SPEEDS.moto,
    who: 'мотоциклиста',
    say: (v1, d, v2) =>
      `Велосипедист выехал со скоростью ${kmh(v1)}. Через ${d} вслед за ним выехал мотоциклист со скоростью ${kmh(v2)}. Через сколько часов после своего выезда он догонит велосипедиста?`,
  },
  {
    lead: SPEEDS.cyclist,
    chaser: SPEEDS.car,
    who: 'машины',
    say: (v1, d, v2) =>
      `Из посёлка выехал велосипедист со скоростью ${kmh(v1)}. Через ${d} из того же посёлка по той же дороге за ним выехала легковая машина со скоростью ${kmh(v2)}. Через сколько часов после своего выезда машина догонит велосипедиста?`,
  },
  {
    lead: SPEEDS.tractor,
    chaser: SPEEDS.truck,
    who: 'грузовика',
    say: (v1, d, v2) =>
      `Трактор выехал из деревни со скоростью ${kmh(v1)}. Через ${d} из той же деревни вслед за ним выехал грузовик со скоростью ${kmh(v2)}. Через сколько часов после своего выезда грузовик догонит трактор?`,
  },
];

const AHEAD_DIFF: readonly number[] = [10, 15, 20, 25, 30, 40];
const AHEAD_T: readonly Rational[] = [rat(1, 2), rat(1), rat(3, 2), rat(2), rat(3), rat(4)];
const LATER_V1: readonly number[] = [10, 12, 15, 18, 20];
const LATER_D: readonly number[] = [1, 2, 3];
const LATER_T: readonly Rational[] = [rat(1, 2), rat(1), rat(3, 2), rat(2), rat(3)];
const MAX_CHASER = 120;

const closing = (v1: number, v2: number): string => `За час разрыв сокращается на ${show(v2)} − ${show(v1)} = ${km(v2 - v1)}.`;

function ahead(rng: Rng): Built | null {
  const [v1, diff, t] = [5 * rng.int(6, 14), rng.pick(AHEAD_DIFF), rng.pick(AHEAD_T)];
  const v2 = v1 + diff;
  const S = ratMul(rat(diff), t);
  const { wrap, say } = wording(rng, AHEAD_SAY);
  if (!fits(say.lead, v1) || !fits(say.chaser, v2)) return null;
  const steps = [closing(v1, v2), `${show(S)} : ${show(diff)} = ${hours(t)}.`];
  return { wrap, text: say.say(v1, km(S), v2), answer: numberAnswer(t, { unitLabel: 'ч' }), steps, params: { v1, S: toNumber(S), v2 } };
}

function later(rng: Rng): Built | null {
  const [v1, d, t] = [rng.pick(LATER_V1), rng.pick(LATER_D), rng.pick(LATER_T)];
  // v₂ = v₁ + v₁·d/t: whole and not above 120 (spec).
  const fast = ratAdd(rat(v1), ratDiv(rat(v1 * d), t));
  if (fast.d !== 1 || fast.n > MAX_CHASER) return null;
  const v2 = fast.n;
  const { wrap, say } = wording(rng, LATER_SAY);
  if (!fits(say.lead, v1) || !fits(say.chaser, v2)) return null;
  const S = v1 * d;
  const steps = [`К выезду ${say.who} между ними ${show(v1)} × ${show(d)} = ${km(S)}.`, closing(v1, v2), `${show(S)} : ${show(v2 - v1)} = ${hours(t)}.`];
  return { wrap, text: say.say(v1, hours(d), v2), answer: numberAnswer(t, { unitLabel: 'ч' }), steps, params: { v1, d, v2 } };
}

function chaseBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(CHASE_ROWS, targetD, rng);
  const built = row.kind === 'ahead' ? ahead(rng) : later(rng);
  return built === null ? null : draftOf(row, built);
}

// ---------------------------------------------------------------------------------------------------------------
// t_river — downstream and upstream: the distance; the current from two times; the time there and back

type RiverKind = 'downstream' | 'upstream' | 'current' | 'roundTrip';

const RIVER_ROWS: readonly Row<RiverKind>[] = [
  { stage: 0, d: 1150, t: 45, kind: 'downstream' },
  { stage: 0, d: 1150, t: 45, kind: 'upstream' },
  { stage: 1, d: 1320, t: 75, kind: 'current' },
  { stage: 2, d: 1350, t: 75, kind: 'roundTrip' },
];

/** A boat's own speed well above the current's: at least three times it. */
const CURRENT_SHARE = 3;
/** A trip there and back within a day: at most 12 hours. */
const LONGEST_TRIP = 12;

/** Stage 0: the text from v, c, t and the direction («по течению», «против течения»). */
const TRIP_SAY: readonly ((v: number, c: number, t: number, dir: string) => string)[] = [
  (v, c, t, dir) => `Скорость катера в стоячей воде ${kmh(v)}, скорость течения ${kmh(c)}. Сколько километров катер пройдёт за ${hours(t)} ${dir}?`,
  (v, c, t, dir) => `Моторная лодка идёт в стоячей воде со скоростью ${kmh(v)}. Скорость течения реки ${kmh(c)}. Какое расстояние лодка пройдёт ${dir} за ${hours(t)}?`,
  (v, c, t, dir) => `Собственная скорость теплохода ${kmh(v)}, а река течёт со скоростью ${kmh(c)}. Сколько километров теплоход пройдёт ${dir} за ${hours(t)}?`,
];

/** Stage 1: the text from S, t₁ and t₂. */
const CURRENT_SAY: readonly ((S: number, t1: number, t2: number) => string)[] = [
  (S, t1, t2) => `По течению катер проходит ${km(S)} за ${hours(t1)}, против течения — за ${hours(t2)}. Найди скорость течения.`,
  (S, t1, t2) => `Моторная лодка прошла ${km(S)} по течению реки за ${hours(t1)}, а обратно — за ${hours(t2)}. Какова скорость течения?`,
  (S, t1, t2) => `Расстояние между двумя пристанями ${km(S)}. Теплоход проходит его по течению за ${hours(t1)}, а против течения — за ${hours(t2)}. С какой скоростью течёт река?`,
];

/** Stage 2: the text from v, c and S. */
const ROUND_SAY: readonly ((v: number, c: number, S: number) => string)[] = [
  (v, c, S) => `Скорость катера в стоячей воде ${kmh(v)}, скорость течения ${kmh(c)}. Сколько часов займёт путь на ${km(S)} по течению и обратно?`,
  (v, c, S) =>
    `Моторная лодка идёт в стоячей воде со скоростью ${kmh(v)}, течение реки — ${kmh(c)}. Лодка прошла ${km(S)} по течению и сразу вернулась. Сколько часов она была в пути?`,
  (v, c, S) => `Теплоход прошёл ${km(S)} вниз по реке и сразу вернулся к своей пристани. Его собственная скорость ${kmh(v)}, скорость течения ${kmh(c)}. Сколько часов занял весь путь?`,
];

/** v in 8…30, c in 1…5 (spec), the own speed at least three times the current; null when it is not. */
function boat(rng: Rng): { v: number; c: number } | null {
  const [v, c] = [rng.int(8, 30), rng.int(1, 5)];
  return v >= CURRENT_SHARE * c ? { v, c } : null;
}

function trip(rng: Rng, kind: 'downstream' | 'upstream'): Built | null {
  const b = boat(rng);
  const t = rng.int(2, 6);
  if (b === null) return null;
  const { v, c } = b;
  const down = kind === 'downstream';
  const x = down ? v + c : v - c;
  const { wrap, say } = wording(rng, TRIP_SAY);
  const steps = [`${down ? 'По течению' : 'Против течения'} скорость ${show(v)} ${down ? '+' : '−'} ${show(c)} = ${kmh(x)}.`, `${show(x)} × ${show(t)} = ${km(x * t)}.`];
  return { wrap, text: say(v, c, t, down ? 'по течению' : 'против течения'), answer: numberAnswer(rat(x * t), { unitLabel: 'км' }), steps, params: { v, c, t } };
}

/** Stages 1–2: t₁ in 2…6, S = (v + c)·t₁, t₂ = S/(v − c) whole, t₁ + t₂ not above 12. */
function thereAndBack(rng: Rng, kind: 'current' | 'roundTrip'): Built | null {
  const b = boat(rng);
  const t1 = rng.int(2, 6);
  if (b === null) return null;
  const { v, c } = b;
  const [down, up] = [v + c, v - c];
  const S = down * t1;
  if (S % up !== 0 || t1 + S / up > LONGEST_TRIP) return null;
  const t2 = S / up;
  if (kind === 'current') {
    const { wrap, say } = wording(rng, CURRENT_SAY);
    const steps = [
      `По течению: ${show(S)} : ${show(t1)} = ${kmh(down)}, против: ${show(S)} : ${show(t2)} = ${kmh(up)}.`,
      `Течение — половина разницы: (${show(down)} − ${show(up)}) : 2 = ${show(c)}.`,
    ];
    return { wrap, text: say(S, t1, t2), answer: numberAnswer(rat(c), { unitLabel: 'км/ч' }), steps, params: { S, t1, t2 } };
  }
  const { wrap, say } = wording(rng, ROUND_SAY);
  const steps = [`По течению: ${show(S)} : ${show(down)} = ${hours(t1)}, обратно: ${show(S)} : ${show(up)} = ${hours(t2)}.`, `${show(t1)} + ${show(t2)} = ${hours(t1 + t2)}.`];
  return { wrap, text: say(v, c, S), answer: numberAnswer(rat(t1 + t2), { unitLabel: 'ч' }), steps, params: { v, c, S } };
}

function riverBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(RIVER_ROWS, targetD, rng);
  const built = row.kind === 'downstream' || row.kind === 'upstream' ? trip(rng, row.kind) : thereAndBack(rng, row.kind);
  return built === null ? null : draftOf(row, built);
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  t_motion: definition(
    't_motion',
    {
      title: 'скорость, время, расстояние',
      tipName: 'на скорость, время и расстояние',
      advice: 'Переведи минуты в часы, прежде чем умножать на скорость.',
      lesson: null,
      dMin: 900,
      dMax: 1100,
    },
    motionBuild,
  ),
  t_towards: definition(
    't_towards',
    {
      title: 'движение навстречу',
      tipName: 'на движение навстречу',
      advice: 'Когда едут навстречу или в разные стороны, скорости складываются.',
      lesson: 'motion',
      dMin: 1100,
      dMax: 1200,
    },
    towardsBuild,
  ),
  t_chase: definition(
    't_chase',
    { title: 'движение вдогонку', tipName: 'на движение вдогонку', advice: 'Разрыв сокращается на разность скоростей.', lesson: 'motion', dMin: 1200, dMax: 1280 },
    chaseBuild,
  ),
  t_river: definition(
    't_river',
    {
      title: 'движение по реке',
      tipName: 'на движение по реке',
      advice: 'По течению скорости складываются, против течения — вычитаются.',
      lesson: 'motion',
      dMin: 1150,
      dMax: 1350,
    },
    riverBuild,
  ),
} satisfies Record<'t_motion' | 't_towards' | 't_chase' | 't_river', PatternDef>;
