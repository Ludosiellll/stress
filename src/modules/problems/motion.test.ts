/**
 * «Задачи», motion (spec §2.10): t_motion, t_towards, t_chase and t_river on the generator test kit (G1–G10), with the
 * references, conditions, D and times written anew from the spec's tables, the speeds that fit each participant (a
 * pedestrian never rides at 20 km/h, a motorcyclist never at 16), a pinned task for every kind in every wording, and the
 * solution lines the kit does not evaluate (a word inside a side) read back here.
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fDec, fDiv, fEq, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { DEFS } from './motion';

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
const fShow = (f: Frac): string => (f.d === 1n ? String(f.n) : `${String(f.n)}/${String(f.d)}`);
/** A param read exactly, decimal or not (S = 52,5 km, t = 1,5 h). */
const dec = (p: Params, key: string): Frac => fDec(num(p, key));
/** f is one of the values of the table (decimals as JS numbers: 0.5, 1.5). */
const fOneOf = (f: Frac, table: readonly number[]): boolean => table.some((x) => fEq(f, fDec(x)));

/** The stage's value from a table by params.kind; a kind the table has not is an error. */
function byKind<T>(table: Readonly<Record<string, T>>, p: Params): T {
  const kind = str(p, 'kind');
  if (!Object.hasOwn(table, kind)) throw new Error(`no kind ${kind}`);
  return table[kind] as T;
}

const SECOND = 1000;
/** Every notation with the same value is accepted (§2.4.3, the default row). */
const ANY_FORM = JSON.stringify(['integer', 'decimal', 'fraction', 'mixed']);

/** One text sentence, no monospace lines; the answer of the default row of §2.4.3 with the unit of the kind. */
function plainTask(item: TaskItem, unit: string, wraps: number): string {
  const { prompt, answer: a } = item;
  need(prompt.kind === 'text' && prompt.text !== '' && prompt.lines.length === 0, () => 'not a text prompt without lines');
  need(a.kind === 'number' && a.unitLabel === unit && a.places === null && !a.reduced, () => `not a plain number answer in «${unit}»`);
  need(JSON.stringify(a.forms) === ANY_FORM, () => `forms ${a.forms.join(', ')}`);
  need(inRange(num(item.params, 'wrap'), 0, wraps - 1), () => `wrap ${String(item.params['wrap'])}`);
  need((prompt.text.match(/\?/g) ?? []).length <= 1, () => `more than one question: «${prompt.text}»`);
  return prompt.text;
}

/**
 * A participant: the word of the text that names it and the speeds that fit it, km/h — the believable ranges of the
 * dispatch (a pedestrian 4–6, a cyclist 12–25 with the spec's own 10 of t_chase, a car 40–110, a train 50–120), and for
 * the others: a bus and a truck 30–90, a motorcyclist 40–110 like a car, a tractor 10–20.
 */
interface Who {
  name: string;
  word: RegExp;
  lo: number;
  hi: number;
}

const who = (name: string, word: RegExp, lo: number, hi: number): Who => ({ name, word, lo, hi });
const PEDESTRIAN = who('пешеход', /пешеход/iu, 4, 6);
const CYCLIST = who('велосипедист', /велосипедист/iu, 10, 25);
const TRACTOR = who('трактор', /трактор/iu, 10, 20);
const BUS = who('автобус', /автобус/iu, 30, 90);
const TRUCK = who('грузовик', /грузовик/iu, 30, 90);
const MOTO = who('мотоциклист', /мотоциклист/iu, 40, 110);
const CAR = who('легковая машина', /машин/iu, 40, 110);
const TRAIN = who('поезд', /поезд/iu, 50, 120);

/** The participant is named in the text and its speed v fits it. */
function fits(x: Who, v: Frac, text: string): void {
  need(fIn(v, x.lo, x.hi), () => `the ${x.name} at ${fShow(v)} km/h (believable: ${String(x.lo)}…${String(x.hi)})`);
  need(x.word.test(text), () => `«${text}» does not name the ${x.name}`);
}

const whoOf = (table: Readonly<Record<string, readonly Who[]>>, p: Params): Who => {
  const x = byKind(table, p)[num(p, 'wrap')];
  if (x === undefined) throw new Error(`no participant for wrap ${String(p['wrap'])}`);
  return x;
};

const pairOf = (pairs: readonly (readonly [Who, Who])[], p: Params): readonly [Who, Who] => {
  const pair = pairs[num(p, 'wrap')];
  if (pair === undefined) throw new Error(`no pair for wrap ${String(p['wrap'])}`);
  return pair;
};

// ---------------------------------------------------------------------------------------------------------------
// t_motion — speed, time and distance

const MOTION_STAGE: Readonly<Record<string, number>> = { distance: 0, speed: 0, time: 0, clock: 1, minutes: 2 };
const MOTION_D: Readonly<Record<string, number>> = { distance: 900, speed: 900, time: 900, clock: 1050, minutes: 1100 };
const MOTION_T: Readonly<Record<string, number>> = { distance: 30, speed: 30, time: 30, clock: 45, minutes: 45 };
const MOTION_UNIT: Readonly<Record<string, string>> = { distance: 'км', speed: 'км/ч', time: 'ч', clock: 'км', minutes: 'мин' };
/** What the question asks for, by kind. */
const MOTION_ASKS: Readonly<Record<string, RegExp>> = {
  distance: /расстояние|километров|путь/u,
  speed: /скорост/u,
  time: /часов/u,
  clock: /расстояние|километров/u,
  minutes: /минут/u,
};
/** The participant of each wording, by kind and wrap. */
const MOTION_WHO: Readonly<Record<string, readonly Who[]>> = {
  distance: [TRAIN, CAR, MOTO],
  speed: [BUS, TRAIN, CAR],
  time: [TRUCK, TRAIN, MOTO],
  clock: [BUS, CYCLIST, TRAIN],
  minutes: [TRAIN, CAR, BUS],
};
/** The times of stage 1 as the spec writes them, in minutes. */
const CLOCK: Readonly<Record<string, number>> = { '20 минут': 20, '45 минут': 45, '1 ч 15 мин': 75, '1,5 часа': 90, '2 ч 30 мин': 150 };
/** The spec's list without 20: no wording of stage 2 fits it (L-R50). */
const MINUTES_V = [30, 40, 45, 50, 60, 75, 80, 90, 100, 120];
const MINUTES_K = [10, 15, 20, 24, 36, 40, 45, 48, 75, 90, 100];

function clockMinutes(p: Params): number {
  const m = CLOCK[str(p, 'time')];
  if (m === undefined) throw new Error(`time «${str(p, 'time')}» is not one of the spec's`);
  return m;
}

/** v, t and S of stage 0, whichever two of them the kind shows. */
function trip(p: Params): { v: Frac; t: Frac; S: Frac } {
  switch (str(p, 'kind')) {
    case 'distance': {
      const [v, t] = [frac(num(p, 'v')), frac(num(p, 't'))];
      return { v, t, S: fMul(v, t) };
    }
    case 'speed': {
      const [S, t] = [frac(num(p, 'S')), frac(num(p, 't'))];
      return { v: fDiv(S, t), t, S };
    }
    default: {
      const [S, v] = [frac(num(p, 'S')), frac(num(p, 'v'))];
      return { v, t: fDiv(S, v), S };
    }
  }
}

const MOTION: PatternChecks = {
  stages: [
    { stage: 0, target: 900 },
    { stage: 1, target: 1050 },
    { stage: 2, target: 1100 },
  ],
  reference: {
    distance: (p) => fMul(frac(num(p, 'v')), frac(num(p, 't'))),
    speed: (p) => fDiv(frac(num(p, 'S')), frac(num(p, 't'))),
    time: (p) => fDiv(frac(num(p, 'S')), frac(num(p, 'v'))),
    clock: (p) => fDiv(fMul(frac(num(p, 'v')), frac(clockMinutes(p))), frac(60)),
    minutes: (p) => fMul(fDiv(frac(num(p, 'S')), frac(num(p, 'v'))), frac(60)),
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    need(num(p, 'stage') === byKind(MOTION_STAGE, p), () => `kind ${kind} at stage ${String(p['stage'])}`);
    const text = plainTask(item, byKind(MOTION_UNIT, p), 3);
    need(byKind(MOTION_ASKS, p).test(text), () => `the question does not name what it asks for: «${text}»`);
    const x = whoOf(MOTION_WHO, p);
    switch (kind) {
      case 'distance':
      case 'speed':
      case 'time': {
        const { v, t } = trip(p);
        need(fIn(v, 30, 120) && v.n % 5n === 0n && fIn(t, 2, 8), () => 'stage 0: v a multiple of 5 in 30…120, t in 2…8, S = v·t');
        fits(x, v, text);
        break;
      }
      case 'clock': {
        const v = num(p, 'v');
        need(v % 12 === 0 && inRange(v, 12, 120), () => 'stage 1: v a multiple of 12 in 12…120');
        need(fInt(fDiv(fMul(frac(v), frac(clockMinutes(p))), frac(60))), () => 'stage 1: the answer is whole');
        need(text.includes(str(p, 'time')), () => `the time «${str(p, 'time')}» is not in «${text}»`);
        fits(x, frac(v), text);
        break;
      }
      default: {
        const [S, v] = [num(p, 'S'), num(p, 'v')];
        need(MINUTES_V.includes(v) && Number.isInteger(S), () => 'stage 2: v of the table, S whole');
        const k = fDiv(fMul(frac(S), frac(60)), frac(v));
        need(fInt(k) && MINUTES_K.includes(Number(k.n)), () => `stage 2: the minutes ${fShow(k)} are not of the table`);
        fits(x, frac(v), text);
      }
    }
  },
  difficulty: (p) => byKind(MOTION_D, p),
  limitMs: (p) => byKind(MOTION_T, p) * SECOND,
  wraps: 3,
  mustSee: {
    ...Object.fromEntries(Object.keys(CLOCK).map((time) => [`stage 1 for ${time}`, (item: TaskItem) => item.params['time'] === time])),
    'stage 0 at 30 km/h': (item) => item.params['stage'] === 0 && fEq(trip(item.params).v, frac(30)),
    'stage 0 at 120 km/h': (item) => item.params['stage'] === 0 && fEq(trip(item.params).v, frac(120)),
    'stage 0 for 8 hours': (item) => item.params['stage'] === 0 && fEq(trip(item.params).t, frac(8)),
    'stage 2: 100 minutes (1 2/3 hours)': (item) => item.params['kind'] === 'minutes' && item.answer.kind === 'number' && item.answer.value.n === 100,
    'stage 2: 10 minutes (1/6 hour)': (item) => item.params['kind'] === 'minutes' && item.answer.kind === 'number' && item.answer.value.n === 10,
    'stage 1 at 12 km/h (the cyclist)': (item) => item.params['kind'] === 'clock' && item.params['v'] === 12,
    'stage 1 at 120 km/h (the train)': (item) => item.params['kind'] === 'clock' && item.params['v'] === 120,
    'stage 2: a car at 40 km/h': (item) => item.params['kind'] === 'minutes' && item.params['wrap'] === 1 && item.params['v'] === 40,
    'stage 2: a bus at 30 km/h': (item) => item.params['kind'] === 'minutes' && item.params['v'] === 30,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_towards — towards each other and apart

const TOWARDS_STAGE: Readonly<Record<string, number>> = { apart: 0, meet: 1, gap: 2 };
const TOWARDS_D: Readonly<Record<string, number>> = { apart: 1100, meet: 1150, gap: 1200 };
const TOWARDS_T: Readonly<Record<string, number>> = { apart: 45, meet: 60, gap: 60 };
const TOWARDS_UNIT: Readonly<Record<string, string>> = { apart: 'км', meet: 'ч', gap: 'км' };
const TOWARDS_ASKS: Readonly<Record<string, RegExp>> = { apart: /расстояние|километров/u, meet: /встретятся/u, gap: /расстояние|километров/u };
/**
 * The speeds of the kind (spec: пешеход 4–6, велосипедист 10–20, остальные 30–90 км/ч) within the believable ranges:
 * a car and a motorcyclist from 40, a train from 50.
 */
const T_PEDESTRIAN = who('пешеход', PEDESTRIAN.word, 4, 6);
const T_CYCLIST = who('велосипедист', CYCLIST.word, 10, 20);
const T_BUS = who('автобус', BUS.word, 30, 90);
const T_TRUCK = who('грузовик', TRUCK.word, 30, 90);
const T_MOTO = who('мотоциклист', MOTO.word, 40, 90);
const T_CAR = who('легковая машина', CAR.word, 40, 90);
const T_TRAIN = who('поезд', TRAIN.word, 50, 90);
/** The pair of each wording: stages 1–2 have the first four (no pedestrian, spec). */
const TOWARDS_PAIRS: readonly (readonly [Who, Who])[] = [
  [T_BUS, T_MOTO],
  [T_TRAIN, T_TRAIN],
  [T_TRUCK, T_CAR],
  [T_CYCLIST, T_CYCLIST],
  [T_PEDESTRIAN, T_CYCLIST],
];
const MEET_T = [1.5, 2, 2.5, 3, 4, 5];
/** A walker and a cyclist go at any whole speed of their range; motor transport at a multiple of 5 (stage 0). */
const BY_ONES = new Set([T_PEDESTRIAN, T_CYCLIST]);

const sumOf = (p: Params): Frac => fAdd(frac(num(p, 'v1')), frac(num(p, 'v2')));

const TOWARDS: PatternChecks = {
  stages: [
    { stage: 0, target: 1100 },
    { stage: 1, target: 1150 },
    { stage: 2, target: 1200 },
  ],
  reference: {
    apart: (p) => fMul(sumOf(p), frac(num(p, 't'))),
    meet: (p) => fDiv(dec(p, 'S'), sumOf(p)),
    gap: (p) => fSub(dec(p, 'S'), fMul(sumOf(p), dec(p, 't'))),
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    need(num(p, 'stage') === byKind(TOWARDS_STAGE, p), () => `kind ${kind} at stage ${String(p['stage'])}`);
    const text = plainTask(item, byKind(TOWARDS_UNIT, p), 5);
    need(byKind(TOWARDS_ASKS, p).test(text), () => `the question does not name what it asks for: «${text}»`);
    const [v1, v2] = [num(p, 'v1'), num(p, 'v2')];
    const [first, second] = pairOf(TOWARDS_PAIRS, p);
    fits(first, frac(v1), text);
    fits(second, frac(v2), text);
    need(v1 !== v2, () => 'the two speeds differ');
    if (kind === 'apart') {
      // A pedestrian walks 2–3 hours (L-R50), the others go 2–5.
      need(inRange(num(p, 't'), 2, num(p, 'wrap') === 4 ? 3 : 5), () => `stage 0: t ${String(p['t'])} (2…5, a pedestrian 2…3)`);
      need((BY_ONES.has(first) || v1 % 5 === 0) && (BY_ONES.has(second) || v2 % 5 === 0), () => 'stage 0: motor transport at a multiple of 5');
      return;
    }
    need(num(p, 'wrap') <= 3, () => 'stages 1–2: no pedestrian');
    need(v1 % 5 === 0 && v2 % 5 === 0 && inRange(v1, 10, 90) && inRange(v2, 10, 90), () => 'stages 1–2: v₁, v₂ multiples of 5 in 10…90');
    // The distance between two places is a whole number of kilometres (restriction, see the report).
    need(Number.isInteger(num(p, 'S')), () => `stages 1–2: S ${String(p['S'])} is not whole`);
    if (kind === 'meet') {
      need(fOneOf(fDiv(dec(p, 'S'), sumOf(p)), MEET_T), () => 'stage 1: S = (v₁ + v₂)·t, t of the table');
    } else {
      need(MEET_T.includes(num(p, 't')), () => 'stage 2: t of the table');
      const gap = fSub(dec(p, 'S'), fMul(sumOf(p), dec(p, 't')));
      need(fIn(gap, 5, 100) && gap.n % 5n === 0n, () => `stage 2: they have not met, the gap ${fShow(gap)} a multiple of 5 in 5…100`);
    }
  },
  difficulty: (p) => byKind(TOWARDS_D, p),
  limitMs: (p) => byKind(TOWARDS_T, p) * SECOND,
  wraps: 5,
  mustSee: {
    'they meet in 1,5 h': (item) => item.params['kind'] === 'meet' && item.answer.kind === 'number' && item.answer.value.d === 2 && item.answer.value.n === 3,
    'they meet in 5 h': (item) => item.params['kind'] === 'meet' && item.answer.kind === 'number' && item.answer.value.n === 5 && item.answer.value.d === 1,
    'a gap of 5 km': (item) => item.params['kind'] === 'gap' && item.answer.kind === 'number' && item.answer.value.n === 5,
    'a gap of 100 km': (item) => item.params['kind'] === 'gap' && item.answer.kind === 'number' && item.answer.value.n === 100,
    'a gap after 1,5 h': (item) => item.params['kind'] === 'gap' && item.params['t'] === 1.5,
    'a pedestrian at 4 km/h': (item) => item.params['wrap'] === 4 && item.params['v1'] === 4,
    'a pedestrian at 6 km/h': (item) => item.params['wrap'] === 4 && item.params['v1'] === 6,
    'a pedestrian for 3 hours': (item) => item.params['wrap'] === 4 && item.params['t'] === 3,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_chase — catching up

const AHEAD_DIFF = [10, 15, 20, 25, 30, 40];
const AHEAD_T = [0.5, 1, 1.5, 2, 3, 4];
const LATER_V1 = [10, 12, 15, 18, 20];
const LATER_D = [1, 2, 3];
const LATER_T = [0.5, 1, 1.5, 2, 3];
/** The one ahead and the one who catches up, by kind and wrap. */
const CHASE_WHO: Readonly<Record<string, readonly (readonly [Who, Who])[]>> = {
  ahead: [
    [TRUCK, CAR],
    [BUS, MOTO],
    [TRAIN, TRAIN],
  ],
  later: [
    [CYCLIST, MOTO],
    [CYCLIST, CAR],
    [TRACTOR, TRUCK],
  ],
};
/** «К выезду мотоциклиста …»: the one who sets off later, by wrap of stage 1. */
const LATER_CHASER = ['мотоциклиста', 'машины', 'грузовика'];
/** Where the chaser of stage 1 starts, by wrap: wording 0 is the spec's «вслед за ним» (L-R50). */
const LATER_FROM: readonly RegExp[] = [/вслед за ним/u, /из того же посёлка/u, /из той же деревни/u];

const CHASE: PatternChecks = {
  stages: [
    { stage: 0, target: 1200 },
    { stage: 1, target: 1280 },
  ],
  reference: {
    ahead: (p) => fDiv(dec(p, 'S'), fSub(frac(num(p, 'v2')), frac(num(p, 'v1')))),
    later: (p) => fDiv(fMul(frac(num(p, 'v1')), frac(num(p, 'd'))), fSub(frac(num(p, 'v2')), frac(num(p, 'v1')))),
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    need(num(p, 'stage') === (kind === 'ahead' ? 0 : 1) && (kind === 'ahead' || kind === 'later'), () => `kind ${kind} at stage ${String(p['stage'])}`);
    const text = plainTask(item, 'ч', 3);
    need(/догонит/u.test(text), () => `the question does not ask when one catches up: «${text}»`);
    const [v1, v2] = [num(p, 'v1'), num(p, 'v2')];
    need(inRange(v2, v1 + 1, 120), () => 'v₂ whole, above v₁ and not above 120');
    const pair = byKind(CHASE_WHO, p)[num(p, 'wrap')];
    if (pair === undefined) throw new Error(`no pair for wrap ${String(p['wrap'])}`);
    fits(pair[0], frac(v1), text);
    fits(pair[1], frac(v2), text);
    const diff = fSub(frac(v2), frac(v1));
    if (kind === 'ahead') {
      need(v1 % 5 === 0 && inRange(v1, 30, 70), () => 'stage 0: v₁ a multiple of 5 in 30…70');
      need(AHEAD_DIFF.includes(v2 - v1), () => `stage 0: v₂ − v₁ = ${String(v2 - v1)} is not of the table`);
      need(/в ту же сторону|в одну сторону/u.test(text), () => `stage 0: the direction of the chaser is not said: «${text}»`);
      need(fOneOf(fDiv(dec(p, 'S'), diff), AHEAD_T), () => 'stage 0: S = (v₂ − v₁)·t, t of the table');
    } else {
      need(LATER_V1.includes(v1) && LATER_D.includes(num(p, 'd')), () => 'stage 1: v₁ and d of the table');
      need(/после своего выезда/u.test(text), () => `stage 1: the question does not count from the chaser's start: «${text}»`);
      need((LATER_FROM[num(p, 'wrap')] as RegExp).test(text), () => `stage 1: where the chaser starts is not said: «${text}»`);
      need(fOneOf(fDiv(fMul(frac(v1), frac(num(p, 'd'))), diff), LATER_T), () => 'stage 1: v₂ = v₁ + v₁·d/t, t of the table');
    }
  },
  difficulty: (p) => (str(p, 'kind') === 'ahead' ? 1200 : 1280),
  limitMs: (p) => (str(p, 'kind') === 'ahead' ? 60 : 75) * SECOND,
  wraps: 3,
  mustSee: {
    'stage 0: half an hour': (item) => item.params['kind'] === 'ahead' && item.answer.kind === 'number' && item.answer.value.d === 2 && item.answer.value.n === 1,
    'stage 0: four hours': (item) => item.params['kind'] === 'ahead' && item.answer.kind === 'number' && item.answer.value.n === 4,
    'stage 0: a gap with a half (,5 km)': (item) => item.params['kind'] === 'ahead' && !Number.isInteger(item.params['S']),
    'stage 1: half an hour': (item) => item.params['kind'] === 'later' && item.answer.kind === 'number' && item.answer.value.d === 2 && item.answer.value.n === 1,
    'stage 1: three hours': (item) => item.params['kind'] === 'later' && item.answer.kind === 'number' && item.answer.value.n === 3,
    'stage 1: a start three hours later': (item) => item.params['kind'] === 'later' && item.params['d'] === 3,
    'stage 1: a chaser above 100 km/h': (item) => item.params['kind'] === 'later' && num(item.params, 'v2') > 100,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_river — downstream and upstream

const RIVER_STAGE: Readonly<Record<string, number>> = { downstream: 0, upstream: 0, current: 1, roundTrip: 2 };
const RIVER_D: Readonly<Record<string, number>> = { downstream: 1150, upstream: 1150, current: 1320, roundTrip: 1350 };
const RIVER_T: Readonly<Record<string, number>> = { downstream: 45, upstream: 45, current: 75, roundTrip: 75 };
const RIVER_UNIT: Readonly<Record<string, string>> = { downstream: 'км', upstream: 'км', current: 'км/ч', roundTrip: 'ч' };
const RIVER_ASKS: Readonly<Record<string, RegExp>> = {
  downstream: /по течению/u,
  upstream: /против течения/u,
  current: /скорость течения|течёт/u,
  roundTrip: /часов/u,
};
/** The boat of each wording. */
const BOATS: readonly RegExp[] = [/катер/iu, /лодк/iu, /теплоход/iu];

/** A boat's own speed well above the current's: at least three times it (and v in 8…30, c in 1…5). */
function boatOk(v: Frac, c: Frac): boolean {
  return fIn(v, 8, 30) && fIn(c, 1, 5) && v.n >= 3n * c.n;
}

const RIVER: PatternChecks = {
  stages: [
    { stage: 0, target: 1150 },
    { stage: 1, target: 1320 },
    { stage: 2, target: 1350 },
  ],
  reference: {
    downstream: (p) => fMul(fAdd(frac(num(p, 'v')), frac(num(p, 'c'))), frac(num(p, 't'))),
    upstream: (p) => fMul(fSub(frac(num(p, 'v')), frac(num(p, 'c'))), frac(num(p, 't'))),
    current: (p) => fDiv(fSub(fDiv(frac(num(p, 'S')), frac(num(p, 't1'))), fDiv(frac(num(p, 'S')), frac(num(p, 't2')))), frac(2)),
    roundTrip: (p) => {
      const [v, c, S] = [frac(num(p, 'v')), frac(num(p, 'c')), frac(num(p, 'S'))];
      return fAdd(fDiv(S, fAdd(v, c)), fDiv(S, fSub(v, c)));
    },
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    need(num(p, 'stage') === byKind(RIVER_STAGE, p), () => `kind ${kind} at stage ${String(p['stage'])}`);
    const text = plainTask(item, byKind(RIVER_UNIT, p), 3);
    need(byKind(RIVER_ASKS, p).test(text), () => `the text does not say what it asks for: «${text}»`);
    need((BOATS[num(p, 'wrap')] as RegExp).test(text), () => `«${text}» does not name the boat of wrap ${String(p['wrap'])}`);
    switch (kind) {
      case 'downstream':
      case 'upstream':
        need(boatOk(frac(num(p, 'v')), frac(num(p, 'c'))), () => 'stage 0: v in 8…30, c in 1…5, v at least 3c');
        need(inRange(num(p, 't'), 2, 6), () => 'stage 0: t in 2…6');
        need(!text.includes(kind === 'downstream' ? 'против течения' : 'по течению'), () => `both directions in «${text}»`);
        break;
      case 'current': {
        const S = frac(num(p, 'S'));
        const [down, up] = [fDiv(S, frac(num(p, 't1'))), fDiv(S, frac(num(p, 't2')))];
        const [v, c] = [fDiv(fAdd(down, up), frac(2)), fDiv(fSub(down, up), frac(2))];
        need(boatOk(v, c), () => `stage 1: v ${fShow(v)}, c ${fShow(c)} — v in 8…30, c in 1…5, v at least 3c`);
        need(inRange(num(p, 't1'), 2, 6) && inRange(num(p, 't2'), 1, 12 - num(p, 't1')), () => 'stage 1: t₁ in 2…6, t₂ whole, t₁ + t₂ not above 12');
        break;
      }
      default: {
        const [v, c, S] = [frac(num(p, 'v')), frac(num(p, 'c')), frac(num(p, 'S'))];
        need(boatOk(v, c), () => 'stage 2: v in 8…30, c in 1…5, v at least 3c');
        const [there, back] = [fDiv(S, fAdd(v, c)), fDiv(S, fSub(v, c))];
        need(fIn(there, 2, 6) && fIn(back, 1, 12) && fIn(fAdd(there, back), 3, 12), () => 'stage 2: S = (v + c)·t₁, t₁ in 2…6; t₂ = S/(v − c) whole; t₁ + t₂ not above 12');
      }
    }
  },
  difficulty: (p) => byKind(RIVER_D, p),
  limitMs: (p) => byKind(RIVER_T, p) * SECOND,
  wraps: 3,
  mustSee: {
    'stage 0: the current a third of the boat (v = 15, c = 5)': (item) => item.params['stage'] === 0 && item.params['v'] === 15 && item.params['c'] === 5,
    'stage 0: a current of 1 km/h': (item) => item.params['stage'] === 0 && item.params['c'] === 1,
    'stage 1: t₁ + t₂ = 12': (item) => item.params['kind'] === 'current' && num(item.params, 't1') + num(item.params, 't2') === 12,
    'stage 1: a current of 5 km/h': (item) => item.params['kind'] === 'current' && item.answer.kind === 'number' && item.answer.value.n === 5,
    'stage 2: t₁ + t₂ = 12': (item) => item.params['kind'] === 'roundTrip' && item.answer.kind === 'number' && item.answer.value.n === 12,
  },
};

describePattern('t_motion', MOTION);
describePattern('t_towards', TOWARDS);
describePattern('t_chase', CHASE);
describePattern('t_river', RIVER);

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
/** The wordings of a kind: five pairs at t_towards stage 0, four at its stages 1–2, three everywhere else. */
const wrapsOf = (id: string, kind: string): number => (id === 't_towards' ? (kind === 'apart' ? 5 : 4) : 3);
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
  pin('t_motion', 284, 1050, 1, 'clock', 0, 1050, 45, 'Автобус едет со скоростью 48 км/ч. Сколько километров он проедет за 1 ч 15 мин?', '60⍽км', ['1 ч 15 мин — это 1,25 часа.', '48 × 1,25 = 60 км.', 'Ответ: 60⍽км.']),
  pin('t_towards', 1227, 1150, 1, 'meet', 0, 1150, 60, 'Из двух посёлков, между которыми 195 км, одновременно навстречу друг другу выехали автобус (50 км/ч) и мотоциклист (80 км/ч). Через сколько часов они встретятся?', '1,5⍽ч', ['За час они сближаются на 50 + 80 = 130 км.', '195 : 130 = 1,5 ч.', 'Ответ: 1,5⍽ч.']),
  pin('t_chase', 92, 1280, 1, 'later', 0, 1280, 75, 'Велосипедист выехал со скоростью 15 км/ч. Через 2 ч вслед за ним выехал мотоциклист со скоростью 45 км/ч. Через сколько часов после своего выезда он догонит велосипедиста?', '1⍽ч', ['К выезду мотоциклиста между ними 15 × 2 = 30 км.', 'За час разрыв сокращается на 45 − 15 = 30 км.', '30 : 30 = 1 ч.', 'Ответ: 1⍽ч.']),
  pin('t_river', 364, 1320, 1, 'current', 0, 1320, 75, 'По течению катер проходит 36 км за 2 ч, против течения — за 3 ч. Найди скорость течения.', '3⍽км/ч', ['По течению: 36 : 2 = 18 км/ч, против: 36 : 3 = 12 км/ч.', 'Течение — половина разницы: (18 − 12) : 2 = 3.', 'Ответ: 3⍽км/ч.']),
  // One task of every kind in every wording.
  pin('t_motion', 1, 900, 0, 'distance', 0, 900, 30, 'Поезд шёл 2 ч со скоростью 65 км/ч. Какое расстояние он прошёл?', '130⍽км', ['65 × 2 = 130 км.', 'Ответ: 130⍽км.']),
  pin('t_motion', 5, 900, 0, 'distance', 1, 900, 30, 'Легковая машина ехала 7 ч со скоростью 60 км/ч. Сколько километров она проехала?', '420⍽км', ['60 × 7 = 420 км.', 'Ответ: 420⍽км.']),
  pin('t_motion', 16, 900, 0, 'distance', 2, 900, 30, 'Мотоциклист был в пути 6 ч и всё время ехал со скоростью 70 км/ч. Какой путь он проделал?', '420⍽км', ['70 × 6 = 420 км.', 'Ответ: 420⍽км.']),
  pin('t_motion', 13, 900, 0, 'speed', 0, 900, 30, 'Автобус проехал 240 км за 4 ч. С какой скоростью он ехал?', '60⍽км/ч', ['240 : 4 = 60 км/ч.', 'Ответ: 60⍽км/ч.']),
  pin('t_motion', 7, 900, 0, 'speed', 1, 900, 30, 'За 2 ч поезд без остановок прошёл 200 км. Какой была его скорость?', '100⍽км/ч', ['200 : 2 = 100 км/ч.', 'Ответ: 100⍽км/ч.']),
  pin('t_motion', 4, 900, 0, 'speed', 2, 900, 30, 'Чтобы проехать 480 км, легковой машине понадобилось 6 ч. С какой скоростью она ехала?', '80⍽км/ч', ['480 : 6 = 80 км/ч.', 'Ответ: 80⍽км/ч.']),
  pin('t_motion', 6, 900, 0, 'time', 0, 900, 30, 'Сколько часов нужно грузовику, чтобы проехать 135 км со скоростью 45 км/ч?', '3⍽ч', ['135 : 45 = 3 ч.', 'Ответ: 3⍽ч.']),
  pin('t_motion', 2, 900, 0, 'time', 1, 900, 30, 'Поезд идёт со скоростью 110 км/ч. За сколько часов он пройдёт 440 км?', '4⍽ч', ['440 : 110 = 4 ч.', 'Ответ: 4⍽ч.']),
  pin('t_motion', 52, 900, 0, 'time', 2, 900, 30, 'Мотоциклисту нужно проехать 475 км. Сколько часов займёт дорога, если ехать со скоростью 95 км/ч?', '5⍽ч', ['475 : 95 = 5 ч.', 'Ответ: 5⍽ч.']),
  pin('t_motion', 1, 1050, 1, 'clock', 0, 1050, 45, 'Автобус едет со скоростью 48 км/ч. Сколько километров он проедет за 20 минут?', '16⍽км', ['20 минут — это 1/3 часа.', '48 × 1/3 = 16 км.', 'Ответ: 16⍽км.']),
  pin('t_motion', 10, 1050, 1, 'clock', 1, 1050, 45, 'Велосипедист ехал 45 минут со скоростью 24 км/ч. Сколько километров он проехал?', '18⍽км', ['45 минут — это 0,75 часа.', '24 × 0,75 = 18 км.', 'Ответ: 18⍽км.']),
  pin('t_motion', 2, 1050, 1, 'clock', 2, 1050, 45, 'Скорость поезда 72 км/ч. Какое расстояние он пройдёт за 1,5 часа?', '108⍽км', ['72 × 1,5 = 108 км.', 'Ответ: 108⍽км.']),
  pin('t_motion', 7, 1100, 2, 'minutes', 0, 1100, 45, 'Поезд идёт со скоростью 60 км/ч. Сколько минут у него займёт путь 15 км?', '15⍽мин', ['15 : 60 = 0,25 часа.', '0,25 часа — это 15 мин.', 'Ответ: 15⍽мин.']),
  pin('t_motion', 2, 1100, 2, 'minutes', 1, 1100, 45, 'Легковая машина едет со скоростью 100 км/ч. За сколько минут она проедет 60 км?', '36⍽мин', ['60 : 100 = 0,6 часа.', '0,6 часа — это 36 мин.', 'Ответ: 36⍽мин.']),
  pin('t_motion', 1, 1100, 2, 'minutes', 2, 1100, 45, 'Сколько минут займёт путь 25 км на автобусе, который едет со скоростью 75 км/ч?', '20⍽мин', ['25 : 75 = 1/3 часа.', '1/3 часа — это 20 мин.', 'Ответ: 20⍽мин.']),
  pin('t_towards', 5, 1100, 0, 'apart', 0, 1100, 45, 'Из одного посёлка в противоположные стороны одновременно выехали автобус и мотоциклист со скоростями 85 и 75 км/ч. Какое расстояние будет между ними через 4 ч?', '640⍽км', ['За час они удаляются на 85 + 75 = 160 км.', '160 × 4 = 640 км.', 'Ответ: 640⍽км.']),
  pin('t_towards', 1, 1100, 0, 'apart', 1, 1100, 45, 'От станции в противоположные стороны одновременно отправились два поезда: один идёт со скоростью 50 км/ч, другой — 60 км/ч. Сколько километров будет между ними через 4 ч?', '440⍽км', ['За час они удаляются на 50 + 60 = 110 км.', '110 × 4 = 440 км.', 'Ответ: 440⍽км.']),
  pin('t_towards', 4, 1100, 0, 'apart', 2, 1100, 45, 'С одной заправки в противоположные стороны одновременно выехали грузовик со скоростью 70 км/ч и легковая машина со скоростью 85 км/ч. Какое расстояние будет между ними через 2 ч?', '310⍽км', ['За час они удаляются на 70 + 85 = 155 км.', '155 × 2 = 310 км.', 'Ответ: 310⍽км.']),
  pin('t_towards', 3, 1100, 0, 'apart', 3, 1100, 45, 'Два велосипедиста одновременно выехали от одного перекрёстка в противоположные стороны. Скорость одного 12 км/ч, другого — 10 км/ч. Сколько километров будет между ними через 3 ч?', '66⍽км', ['За час они удаляются на 12 + 10 = 22 км.', '22 × 3 = 66 км.', 'Ответ: 66⍽км.']),
  pin('t_towards', 2, 1100, 0, 'apart', 4, 1100, 45, 'Из деревни в противоположные стороны одновременно вышел пешеход и выехал велосипедист. Пешеход идёт со скоростью 5 км/ч, велосипедист едет со скоростью 13 км/ч. Какое расстояние будет между ними через 3 ч?', '54⍽км', ['За час они удаляются на 5 + 13 = 18 км.', '18 × 3 = 54 км.', 'Ответ: 54⍽км.']),
  pin('t_towards', 2, 1150, 1, 'meet', 0, 1150, 60, 'Из двух посёлков, между которыми 420 км, одновременно навстречу друг другу выехали автобус (55 км/ч) и мотоциклист (85 км/ч). Через сколько часов они встретятся?', '3⍽ч', ['За час они сближаются на 55 + 85 = 140 км.', '420 : 140 = 3 ч.', 'Ответ: 3⍽ч.']),
  pin('t_towards', 1, 1150, 1, 'meet', 1, 1150, 60, 'Между двумя станциями 440 км. С них одновременно навстречу друг другу вышли два поезда: один со скоростью 50 км/ч, другой — 60 км/ч. Через сколько часов поезда встретятся?', '4⍽ч', ['За час они сближаются на 50 + 60 = 110 км.', '440 : 110 = 4 ч.', 'Ответ: 4⍽ч.']),
  pin('t_towards', 6, 1150, 1, 'meet', 2, 1150, 60, 'Грузовик и легковая машина выехали одновременно навстречу друг другу из двух городов, между которыми 345 км. Грузовик едет со скоростью 60 км/ч, машина — 55 км/ч. Через сколько часов они встретятся?', '3⍽ч', ['За час они сближаются на 60 + 55 = 115 км.', '345 : 115 = 3 ч.', 'Ответ: 3⍽ч.']),
  pin('t_towards', 8, 1150, 1, 'meet', 3, 1150, 60, 'Расстояние между двумя деревнями 70 км. Из них одновременно навстречу друг другу выехали два велосипедиста со скоростями 15 и 20 км/ч. Через сколько часов велосипедисты встретятся?', '2⍽ч', ['За час они сближаются на 15 + 20 = 35 км.', '70 : 35 = 2 ч.', 'Ответ: 2⍽ч.']),
  pin('t_towards', 2, 1200, 2, 'gap', 0, 1200, 60, 'Из двух посёлков, между которыми 500 км, одновременно навстречу друг другу выехали автобус (55 км/ч) и мотоциклист (85 км/ч). Какое расстояние будет между ними через 3 ч?', '80⍽км', ['За час они сближаются на 55 + 85 = 140 км.', 'За 3 ч они сблизятся на 140 × 3 = 420 км.', '500 − 420 = 80 км.', 'Ответ: 80⍽км.']),
  pin('t_towards', 1, 1200, 2, 'gap', 1, 1200, 60, 'Между двумя станциями 445 км. С них одновременно навстречу друг другу вышли два поезда: один со скоростью 50 км/ч, другой — 60 км/ч. Сколько километров будет между поездами через 4 ч?', '5⍽км', ['За час они сближаются на 50 + 60 = 110 км.', 'За 4 ч они сблизятся на 110 × 4 = 440 км.', '445 − 440 = 5 км.', 'Ответ: 5⍽км.']),
  pin('t_towards', 6, 1200, 2, 'gap', 2, 1200, 60, 'Грузовик и легковая машина выехали одновременно навстречу друг другу из двух городов, между которыми 405 км. Грузовик едет со скоростью 60 км/ч, машина — 55 км/ч. Какое расстояние будет между ними через 3 ч?', '60⍽км', ['За час они сближаются на 60 + 55 = 115 км.', 'За 3 ч они сблизятся на 115 × 3 = 345 км.', '405 − 345 = 60 км.', 'Ответ: 60⍽км.']),
  pin('t_towards', 8, 1200, 2, 'gap', 3, 1200, 60, 'Расстояние между двумя деревнями 110 км. Из них одновременно навстречу друг другу выехали два велосипедиста со скоростями 15 и 20 км/ч. Сколько километров будет между велосипедистами через 2 ч?', '40⍽км', ['За час они сближаются на 15 + 20 = 35 км.', 'За 2 ч они сблизятся на 35 × 2 = 70 км.', '110 − 70 = 40 км.', 'Ответ: 40⍽км.']),
  pin('t_chase', 4, 1200, 0, 'ahead', 0, 1200, 60, 'Грузовик едет со скоростью 55 км/ч. В 120 км позади него в ту же сторону едет легковая машина со скоростью 85 км/ч. Через сколько часов она догонит грузовик?', '4⍽ч', ['За час разрыв сокращается на 85 − 55 = 30 км.', '120 : 30 = 4 ч.', 'Ответ: 4⍽ч.']),
  pin('t_chase', 3, 1200, 0, 'ahead', 1, 1200, 60, 'Автобус идёт со скоростью 55 км/ч, а в 7,5 км позади него в ту же сторону едет мотоциклист со скоростью 70 км/ч. Через сколько часов мотоциклист догонит автобус?', '0,5⍽ч', ['За час разрыв сокращается на 70 − 55 = 15 км.', '7,5 : 15 = 0,5 ч.', 'Ответ: 0,5⍽ч.']),
  pin('t_chase', 1, 1200, 0, 'ahead', 2, 1200, 60, 'По соседним путям в одну сторону идут два поезда. Товарный идёт со скоростью 65 км/ч, а пассажирский отстаёт от него на 45 км и идёт со скоростью 80 км/ч. Через сколько часов пассажирский поезд догонит товарный?', '3⍽ч', ['За час разрыв сокращается на 80 − 65 = 15 км.', '45 : 15 = 3 ч.', 'Ответ: 3⍽ч.']),
  pin('t_chase', 8, 1280, 1, 'later', 0, 1280, 75, 'Велосипедист выехал со скоростью 20 км/ч. Через 1 ч вслед за ним выехал мотоциклист со скоростью 60 км/ч. Через сколько часов после своего выезда он догонит велосипедиста?', '0,5⍽ч', ['К выезду мотоциклиста между ними 20 × 1 = 20 км.', 'За час разрыв сокращается на 60 − 20 = 40 км.', '20 : 40 = 0,5 ч.', 'Ответ: 0,5⍽ч.']),
  pin('t_chase', 3, 1280, 1, 'later', 1, 1280, 75, 'Из посёлка выехал велосипедист со скоростью 18 км/ч. Через 1 ч из того же посёлка по той же дороге за ним выехала легковая машина со скоростью 54 км/ч. Через сколько часов после своего выезда машина догонит велосипедиста?', '0,5⍽ч', ['К выезду машины между ними 18 × 1 = 18 км.', 'За час разрыв сокращается на 54 − 18 = 36 км.', '18 : 36 = 0,5 ч.', 'Ответ: 0,5⍽ч.']),
  pin('t_chase', 1, 1280, 1, 'later', 2, 1280, 75, 'Трактор выехал из деревни со скоростью 20 км/ч. Через 1 ч из той же деревни вслед за ним выехал грузовик со скоростью 30 км/ч. Через сколько часов после своего выезда грузовик догонит трактор?', '2⍽ч', ['К выезду грузовика между ними 20 × 1 = 20 км.', 'За час разрыв сокращается на 30 − 20 = 10 км.', '20 : 10 = 2 ч.', 'Ответ: 2⍽ч.']),
  pin('t_river', 4, 1150, 0, 'downstream', 0, 1150, 45, 'Скорость катера в стоячей воде 21 км/ч, скорость течения 4 км/ч. Сколько километров катер пройдёт за 6 ч по течению?', '150⍽км', ['По течению скорость 21 + 4 = 25 км/ч.', '25 × 6 = 150 км.', 'Ответ: 150⍽км.']),
  pin('t_river', 3, 1150, 0, 'downstream', 1, 1150, 45, 'Моторная лодка идёт в стоячей воде со скоростью 21 км/ч. Скорость течения реки 2 км/ч. Какое расстояние лодка пройдёт по течению за 2 ч?', '46⍽км', ['По течению скорость 21 + 2 = 23 км/ч.', '23 × 2 = 46 км.', 'Ответ: 46⍽км.']),
  pin('t_river', 1, 1150, 0, 'downstream', 2, 1150, 45, 'Собственная скорость теплохода 17 км/ч, а река течёт со скоростью 1 км/ч. Сколько километров теплоход пройдёт по течению за 3 ч?', '54⍽км', ['По течению скорость 17 + 1 = 18 км/ч.', '18 × 3 = 54 км.', 'Ответ: 54⍽км.']),
  pin('t_river', 6, 1150, 0, 'upstream', 0, 1150, 45, 'Скорость катера в стоячей воде 11 км/ч, скорость течения 1 км/ч. Сколько километров катер пройдёт за 2 ч против течения?', '20⍽км', ['Против течения скорость 11 − 1 = 10 км/ч.', '10 × 2 = 20 км.', 'Ответ: 20⍽км.']),
  pin('t_river', 10, 1150, 0, 'upstream', 1, 1150, 45, 'Моторная лодка идёт в стоячей воде со скоростью 10 км/ч. Скорость течения реки 2 км/ч. Какое расстояние лодка пройдёт против течения за 4 ч?', '32⍽км', ['Против течения скорость 10 − 2 = 8 км/ч.', '8 × 4 = 32 км.', 'Ответ: 32⍽км.']),
  pin('t_river', 2, 1150, 0, 'upstream', 2, 1150, 45, 'Собственная скорость теплохода 27 км/ч, а река течёт со скоростью 2 км/ч. Сколько километров теплоход пройдёт против течения за 3 ч?', '75⍽км', ['Против течения скорость 27 − 2 = 25 км/ч.', '25 × 3 = 75 км.', 'Ответ: 75⍽км.']),
  pin('t_river', 2, 1320, 1, 'current', 0, 1320, 75, 'По течению катер проходит 32 км за 2 ч, против течения — за 4 ч. Найди скорость течения.', '4⍽км/ч', ['По течению: 32 : 2 = 16 км/ч, против: 32 : 4 = 8 км/ч.', 'Течение — половина разницы: (16 − 8) : 2 = 4.', 'Ответ: 4⍽км/ч.']),
  pin('t_river', 1, 1320, 1, 'current', 1, 1320, 75, 'Моторная лодка прошла 120 км по течению реки за 5 ч, а обратно — за 6 ч. Какова скорость течения?', '2⍽км/ч', ['По течению: 120 : 5 = 24 км/ч, против: 120 : 6 = 20 км/ч.', 'Течение — половина разницы: (24 − 20) : 2 = 2.', 'Ответ: 2⍽км/ч.']),
  pin('t_river', 3, 1320, 1, 'current', 2, 1320, 75, 'Расстояние между двумя пристанями 60 км. Теплоход проходит его по течению за 3 ч, а против течения — за 5 ч. С какой скоростью течёт река?', '4⍽км/ч', ['По течению: 60 : 3 = 20 км/ч, против: 60 : 5 = 12 км/ч.', 'Течение — половина разницы: (20 − 12) : 2 = 4.', 'Ответ: 4⍽км/ч.']),
  pin('t_river', 2, 1350, 2, 'roundTrip', 0, 1350, 75, 'Скорость катера в стоячей воде 12 км/ч, скорость течения 4 км/ч. Сколько часов займёт путь на 32 км по течению и обратно?', '6⍽ч', ['По течению: 32 : 16 = 2 ч, обратно: 32 : 8 = 4 ч.', '2 + 4 = 6 ч.', 'Ответ: 6⍽ч.']),
  pin('t_river', 1, 1350, 2, 'roundTrip', 1, 1350, 75, 'Моторная лодка идёт в стоячей воде со скоростью 22 км/ч, течение реки — 2 км/ч. Лодка прошла 120 км по течению и сразу вернулась. Сколько часов она была в пути?', '11⍽ч', ['По течению: 120 : 24 = 5 ч, обратно: 120 : 20 = 6 ч.', '5 + 6 = 11 ч.', 'Ответ: 11⍽ч.']),
  pin('t_river', 3, 1350, 2, 'roundTrip', 2, 1350, 75, 'Теплоход прошёл 60 км вниз по реке и сразу вернулся к своей пристани. Его собственная скорость 16 км/ч, скорость течения 4 км/ч. Сколько часов занял весь путь?', '8⍽ч', ['По течению: 60 : 20 = 3 ч, обратно: 60 : 12 = 5 ч.', '3 + 5 = 8 ч.', 'Ответ: 8⍽ч.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every kind of every pattern in each of its wordings', () => {
    const kinds = { t_motion: MOTION, t_towards: TOWARDS, t_chase: CHASE, t_river: RIVER };
    const want = Object.entries(kinds).flatMap(([id, checks]) =>
      Object.keys(checks.reference).flatMap((kind) => Array.from({ length: wrapsOf(id, kind) }, (_, w) => `${id}:${kind}:${String(w)}`)),
    );
    const got = PINS.map(([id, , , p]) => `${id}:${p.kind}:${String(p.wrap)}`);
    expect([...new Set(got)].sort()).toEqual([...want].sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));
const shareOf = (items: readonly TaskItem[], ok: (t: TaskItem) => boolean): number => items.filter(ok).length / items.length;

/** A number of a solution line («52,5», «1/3», «1 2/3», «10 800»), read exactly. */
const NUM = '(\\d+ \\d+/\\d+|\\d+/\\d+|\\d[\\d\\u00A0]*(?:,\\d+)?)';
function valueOf(shown: string): Frac {
  const s = shown.replaceAll(NBSP, '');
  const mixed = /^(\d+) (\d+)\/(\d+)$/u.exec(s);
  if (mixed !== null) return fAdd(frac(BigInt(mixed[1] as string)), frac(BigInt(mixed[2] as string), BigInt(mixed[3] as string)));
  const fraction = /^(\d+)\/(\d+)$/u.exec(s);
  if (fraction !== null) return frac(BigInt(fraction[1] as string), BigInt(fraction[2] as string));
  return fDec(s.replace(',', '.'));
}
/** The numbers of a line that must match `pattern` (written with NUM for each number). */
function numbersOf(line: string | undefined, pattern: string): Frac[] {
  const m = new RegExp(`^${pattern}$`, 'u').exec(String(line));
  if (m === null) throw new Error(`«${String(line)}» does not read as «${pattern}»`);
  return m.slice(1).map(valueOf);
}
const ok = (cond: boolean, t: TaskItem): void => {
  expect(cond, `${t.id} at ${String(t.targetD)}: ${t.solution.join(' / ')}`).toBe(true);
};

describe('the solution lines the kit does not evaluate (a word inside a side) are true as well', () => {
  it('t_motion stage 1: «{время} — это {дробь} часа.», then «v × дробь = … км.» (one line for 1,5 часа)', () => {
    for (const t of tasksAt('t_motion', 1050)) {
      const [v, time] = [frac(num(t.params, 'v')), str(t.params, 'time')];
      const hours = fDiv(frac(clockMinutes(t.params)), frac(60));
      let product = t.solution[0];
      if (time === '1,5 часа') {
        ok(t.solution.length === 2, t);
      } else {
        const m = new RegExp(`^(.+) — это ${NUM} часа\\.$`, 'u').exec(String(t.solution[0]));
        ok(m !== null && m[1] === time && fEq(valueOf(m[2] as string), hours), t);
        product = t.solution[1];
      }
      const [v2, h, x] = numbersOf(product, `${NUM} × ${NUM} = ${NUM} км\\.`) as [Frac, Frac, Frac];
      ok(fEq(v2, v) && fEq(h, hours) && fEq(fMul(v, h), x), t);
    }
  });

  it('t_motion stage 2: «S : v = дробь часа.», «дробь часа — это … мин.»', () => {
    for (const t of tasksAt('t_motion', 1100)) {
      const [S, v, h] = numbersOf(t.solution[0], `${NUM} : ${NUM} = ${NUM} часа\\.`) as [Frac, Frac, Frac];
      const [h2, k] = numbersOf(t.solution[1], `${NUM} часа — это ${NUM} мин\\.`) as [Frac, Frac];
      ok(fEq(S, frac(num(t.params, 'S'))) && fEq(v, frac(num(t.params, 'v'))) && fEq(fDiv(S, v), h), t);
      ok(fEq(h, h2) && fEq(fMul(h, frac(60)), k), t);
    }
  });

  it('t_towards: «За час они удаляются | сближаются на v₁ + v₂ = x км.», «За t ч они сблизятся на x × t = y км.»', () => {
    for (const [target, verb] of [
      [1100, 'удаляются'],
      [1150, 'сближаются'],
      [1200, 'сближаются'],
    ] as const) {
      for (const t of tasksAt('t_towards', target)) {
        const [v1, v2, x] = numbersOf(t.solution[0], `За час они ${verb} на ${NUM} \\+ ${NUM} = ${NUM} км\\.`) as [Frac, Frac, Frac];
        ok(fEq(v1, frac(num(t.params, 'v1'))) && fEq(v2, frac(num(t.params, 'v2'))) && fEq(fAdd(v1, v2), x), t);
        if (target !== 1200) continue;
        const [hours, x2, hours2, y] = numbersOf(t.solution[1], `За ${NUM} ч они сблизятся на ${NUM} × ${NUM} = ${NUM} км\\.`) as [Frac, Frac, Frac, Frac];
        ok(fEq(hours, dec(t.params, 't')) && fEq(hours, hours2) && fEq(x, x2) && fEq(fMul(x, hours), y), t);
      }
    }
  });

  it('t_chase: «К выезду … между ними v₁ × d = S км.», «За час разрыв сокращается на v₂ − v₁ = x км.»', () => {
    for (const target of [1200, 1280]) {
      for (const t of tasksAt('t_chase', target)) {
        const later = t.params['kind'] === 'later';
        const [v1, v2] = [frac(num(t.params, 'v1')), frac(num(t.params, 'v2'))];
        if (later) {
          const chaser = LATER_CHASER[num(t.params, 'wrap')] as string;
          const [v, d, S] = numbersOf(t.solution[0], `К выезду ${chaser} между ними ${NUM} × ${NUM} = ${NUM} км\\.`) as [Frac, Frac, Frac];
          ok(fEq(v, v1) && fEq(d, frac(num(t.params, 'd'))) && fEq(fMul(v, d), S), t);
        }
        const [w2, w1, x] = numbersOf(t.solution[later ? 1 : 0], `За час разрыв сокращается на ${NUM} − ${NUM} = ${NUM} км\\.`) as [Frac, Frac, Frac];
        ok(fEq(w2, v2) && fEq(w1, v1) && fEq(fSub(v2, v1), x), t);
      }
    }
  });

  it('t_river stage 0: «По течению | Против течения скорость v ± c = x км/ч.»', () => {
    for (const t of tasksAt('t_river', 1150)) {
      const down = t.params['kind'] === 'downstream';
      const [v, c, x] = numbersOf(t.solution[0], `${down ? 'По течению' : 'Против течения'} скорость ${NUM} ${down ? '\\+' : '−'} ${NUM} = ${NUM} км/ч\\.`) as [Frac, Frac, Frac];
      ok(fEq(v, frac(num(t.params, 'v'))) && fEq(c, frac(num(t.params, 'c'))) && fEq(down ? fAdd(v, c) : fSub(v, c), x), t);
    }
  });
});

describe('the variants come in comparable shares (Р3)', () => {
  it('t_motion stage 0: the distance, the speed and the time each in a quarter to two fifths of the tasks', () => {
    const items = tasksAt('t_motion', 900);
    for (const kind of ['distance', 'speed', 'time']) {
      const share = shareOf(items, (t) => t.params['kind'] === kind);
      expect(share, kind).toBeGreaterThan(0.25);
      expect(share, kind).toBeLessThan(0.4);
    }
  });

  it('t_river stage 0: downstream and upstream about equally often', () => {
    const share = shareOf(tasksAt('t_river', 1150), (t) => t.params['kind'] === 'downstream');
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  // L-R50: no wording is rare or dominant, also where a rejection skews the shares (t_motion stages 1–2, t_chase stage 1).
  it.each([
    ['t_motion', 900],
    ['t_motion', 1050],
    ['t_motion', 1100],
    ['t_towards', 1100],
    ['t_towards', 1150],
    ['t_towards', 1200],
    ['t_chase', 1200],
    ['t_chase', 1280],
    ['t_river', 1150],
    ['t_river', 1320],
    ['t_river', 1350],
  ] as const)('%s at %i: every wording is 10–50 %% of the tasks of its kind at that stage', (id, target) => {
    const items = tasksAt(id, target);
    for (const kind of new Set(items.map((t) => str(t.params, 'kind')))) {
      const ofKind = items.filter((t) => t.params['kind'] === kind);
      for (let w = 0; w < wrapsOf(id, kind); w++) {
        const share = shareOf(ofKind, (t) => t.params['wrap'] === w);
        expect(share, `${kind}, wrap ${String(w)}`).toBeGreaterThanOrEqual(0.1);
        expect(share, `${kind}, wrap ${String(w)}`).toBeLessThanOrEqual(0.5);
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The definitions: names, lesson and D range verbatim from the spec (§2.10, §2.13, rule 5 of §2.6)

describe('the definitions', () => {
  it.each([
    ['t_motion', 'скорость, время, расстояние', 'на скорость, время и расстояние', 'Переведи минуты в часы, прежде чем умножать на скорость.', null, 900, 1100],
    ['t_towards', 'движение навстречу', 'на движение навстречу', 'Когда едут навстречу или в разные стороны, скорости складываются.', 'motion', 1100, 1200],
    ['t_chase', 'движение вдогонку', 'на движение вдогонку', 'Разрыв сокращается на разность скоростей.', 'motion', 1200, 1280],
    ['t_river', 'движение по реке', 'на движение по реке', 'По течению скорости складываются, против течения — вычитаются.', 'motion', 1150, 1350],
  ] as const)('%s', (id, title, tipName, advice, lesson, dMin, dMax) => {
    expect(DEFS[id]).toMatchObject({ id, exercise: 'problems', title, tipName, advice, lesson, dMin, dMax, source: 'generator' });
  });
});
