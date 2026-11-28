/**
 * «Задачи», units and time (spec §2.10): t_units on the generator test kit (G1–G10), with the references, conditions,
 * D and times written anew from the spec's table, the objects of L-R43 restricted to the numbers they fit, a pinned task
 * for every kind in every wording, and the solution lines read back where the kit cannot evaluate them.
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fDec, fDiv, fMul, fSub, frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import type { Noun } from '../tasks/words';
import { DEFS } from './units';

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

function need(ok: boolean, what: () => string): asserts ok {
  if (!ok) throw new Error(what());
}

const inRange = (x: number, lo: number, hi: number): boolean => Number.isInteger(x) && x >= lo && x <= hi;

const SECOND = 1000;
const ANY_FORM = JSON.stringify(['integer', 'decimal', 'fraction', 'mixed']);
/** «Запиши десятичной дробью»: an integer or a decimal, as the p_convert row of §2.4.3 has it. */
const DECIMAL_FORM = JSON.stringify(['integer', 'decimal']);
const WRAPS = 3;

const noun = (one: string, few: string, many: string): Noun => ({ one, few, many });
const NOUNS: readonly Noun[] = [noun('сотка', 'сотки', 'соток'), noun('гектар', 'гектара', 'гектаров')];

interface KindRow {
  stage: number;
  d: number;
  t: number;
  unit: string | null;
}
const KINDS: Readonly<Record<string, KindRow>> = {
  hToMin: { stage: 0, d: 900, t: 30, unit: 'мин' },
  hmToMin: { stage: 0, d: 900, t: 30, unit: 'мин' },
  minToH: { stage: 0, d: 900, t: 30, unit: 'ч' },
  shift: { stage: 1, d: 1000, t: 45, unit: 'мин' },
  sotki: { stage: 2, d: 1050, t: 45, unit: null },
  hectares: { stage: 2, d: 1100, t: 45, unit: 'га' },
  kmhToMs: { stage: 3, d: 1150, t: 45, unit: 'м/с' },
  msToKmh: { stage: 3, d: 1150, t: 45, unit: 'км/ч' },
  flow: { stage: 4, d: 1300, t: 75, unit: 'м³' },
};
function kindRow(p: Params): KindRow {
  const kind = str(p, 'kind');
  const row = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined;
  if (row === undefined) throw new Error(`no kind ${kind}`);
  return row;
}

const X = [0.25, 0.75, 1.25, 1.5, 1.75, 2.25, 2.5];
const MINUTES = [15, 45, 75, 90, 105, 135, 150, 210];
const KMH = [18, 36, 54, 72, 90, 108, 126, 144];
const MS = [5, 10, 15, 20, 25, 30, 35, 40];
const FLOW = [25, 40, 50, 75, 100, 125, 150];
/** «8:05»: hours without a leading zero, minutes with two digits. */
const CLOCK = /(?:^|\s)(\d{1,2}):(\d{2})(?=[\s.,]|$)/g;
/** The definitions of the units are said only in the solution (§2.10). */
const DEFINITION = /100 м²|10\u00A0000 м²|1000 л|1000 г|3,6/;

const minutesOf = (h: number, m: number): number => 60 * h + m;

const UNITS_CHECKS: PatternChecks = {
  stages: [
    { stage: 0, target: 900 },
    { stage: 1, target: 1000 },
    { stage: 2, target: 1050 },
    { stage: 2, target: 1100 },
    { stage: 3, target: 1150 },
    { stage: 4, target: 1300 },
  ],
  reference: {
    hToMin: (p) => fMul(fDec(num(p, 'x')), frac(60)),
    hmToMin: (p) => fAdd(fMul(frac(num(p, 'h')), frac(60)), frac(num(p, 'm'))),
    minToH: (p) => fDiv(frac(num(p, 'M')), frac(60)),
    shift: (p) => fSub(frac(minutesOf(num(p, 'h2'), num(p, 'm2'))), frac(minutesOf(num(p, 'h1'), num(p, 'm1')))),
    sotki: (p) => fDiv(fMul(frac(num(p, 'a')), frac(num(p, 'b'))), frac(100)),
    hectares: (p) => fDiv(fMul(frac(num(p, 'a')), frac(num(p, 'b'))), frac(10_000)),
    kmhToMs: (p) => fDiv(fMul(frac(num(p, 'v')), frac(1000)), frac(3600)),
    msToKmh: (p) => fDiv(fMul(frac(num(p, 'u')), frac(3600)), frac(1000)),
    flow: (p) => fDiv(fMul(fMul(frac(num(p, 'a')), frac(60)), frac(num(p, 'T'))), frac(1000)),
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    const row = kindRow(p);
    const wrap = num(p, 'wrap');
    need(num(p, 'stage') === row.stage, () => `kind ${kind} at stage ${String(p['stage'])}`);
    need(inRange(wrap, 0, WRAPS - 1), () => `wrap ${String(wrap)}`);
    const { prompt, answer } = item;
    need(prompt.kind === 'text' && prompt.lines.length === 0, () => 'a text prompt without lines');
    const text = prompt.text;
    // The flow wording of grams asks for kilograms; the other two for cubic metres.
    const unit = kind === 'flow' && wrap === 1 ? 'кг' : row.unit;
    const forms = kind === 'minToH' ? DECIMAL_FORM : ANY_FORM;
    need(answer.kind === 'number' && answer.unitLabel === unit && JSON.stringify(answer.forms) === forms, () => `a number answer in «${String(unit)}» with forms ${forms}`);
    need(!DEFINITION.test(text), () => `a unit is defined in the prompt: «${text}»`);
    switch (kind) {
      case 'hToMin':
        need(X.includes(num(p, 'x')), () => `stage 0: x ${String(p['x'])}`);
        // L-R43: a film lasts 1,25 h or more.
        if (wrap === 1) need(num(p, 'x') >= 1.25, () => 'stage 0: a film of under 1,25 h');
        break;
      case 'hmToMin':
        need(inRange(num(p, 'h'), 1, 5) && inRange(num(p, 'm'), 5, 55), () => 'stage 0: h in 1…5, m in 5…55');
        break;
      case 'minToH':
        need(MINUTES.includes(num(p, 'M')) && text.includes('Запиши десятичной дробью.'), () => 'stage 0: M of the table, «Запиши десятичной дробью.»');
        break;
      case 'shift': {
        const [h1, m1, h2, m2] = [num(p, 'h1'), num(p, 'm1'), num(p, 'h2'), num(p, 'm2')];
        need(inRange(h1, 0, 23) && inRange(h2, 0, 23) && inRange(m1, 0, 59) && inRange(m2, 0, 59), () => 'stage 1: within one day');
        need(m2 < m1, () => 'stage 1: m₂ < m₁');
        const minutes = minutesOf(h2, m2) - minutesOf(h1, m1);
        need(inRange(minutes, 60, 540), () => `stage 1: ${String(minutes)} min is not 1–9 h`);
        const clocks = [...text.matchAll(CLOCK)].map((c) => [Number(c[1]), Number(c[2])]);
        need(JSON.stringify(clocks) === JSON.stringify([[h1, m1], [h2, m2]]) && !/(?:^|\s)0\d:/.test(text), () => `stage 1: the times are not «8:05» in «${text}»`);
        // L-R43: a shift is at least 3 h; an excursion bus leaves after 7:00 and is back by 22:00; shifts and excursions
        // start and end on a multiple of 5 minutes, a train on any minute.
        if (wrap === 0) need(minutes >= 180, () => 'stage 1: a shift of under 3 h');
        if (wrap === 2) need(h1 >= 7 && h2 <= 21, () => 'stage 1: an excursion at night');
        if (wrap !== 1) need(m1 % 5 === 0 && m2 % 5 === 0, () => 'stage 1: a shift or an excursion on an odd minute');
        break;
      }
      case 'sotki': {
        const [a, b] = [num(p, 'a'), num(p, 'b')];
        need([a, b].every((x) => x % 5 === 0 && inRange(x, 10, 60)) && (a * b) % 50 === 0, () => 'stage 2: a, b multiples of 5 in 10…60, a·b a multiple of 50');
        break;
      }
      case 'hectares': {
        const [a, b] = [num(p, 'a'), num(p, 'b')];
        need([a, b].every((x) => x % 50 === 0 && inRange(x, 100, 1000)) && (a * b) % 5000 === 0, () => 'stage 2: a, b multiples of 50 in 100…1000, a·b a multiple of 5000');
        break;
      }
      case 'kmhToMs': {
        const v = num(p, 'v');
        need(KMH.includes(v), () => `stage 3: v ${String(v)}`);
        // L-R43: a train from 54 km/h, a car at 36…108 km/h.
        if (wrap === 1) need(v >= 54, () => 'stage 3: a slow train');
        if (wrap === 2) need(v >= 36 && v <= 108, () => 'stage 3: a car too slow or too fast');
        break;
      }
      case 'msToKmh': {
        const u = num(p, 'u');
        need(MS.includes(u), () => `stage 3: u ${String(u)}`);
        // L-R43: a wind up to 25 m/s, a fast train from 20 m/s.
        if (wrap === 1) need(u <= 25, () => 'stage 3: a wind above a storm');
        if (wrap === 2) need(u >= 20, () => 'stage 3: a slow fast train');
        break;
      }
      case 'flow':
        need(FLOW.includes(num(p, 'a')) && inRange(num(p, 'T'), 2, 8), () => 'stage 4: a of the table, T in 2…8');
        break;
      default:
        throw new Error(`no kind ${kind}`);
    }
  },
  difficulty: (p) => kindRow(p).d,
  limitMs: (p) => kindRow(p).t * SECOND,
  wraps: WRAPS,
  nouns: NOUNS,
  mustSee: {
    ...Object.fromEntries(X.map((x) => [`stage 0: ${String(x)} h`, (item: TaskItem) => item.params['kind'] === 'hToMin' && item.params['x'] === x])),
    ...Object.fromEntries(MINUTES.map((M) => [`stage 0: ${String(M)} min`, (item: TaskItem) => item.params['kind'] === 'minToH' && item.params['M'] === M])),
    'stage 1: from a night hour': (item) => item.params['kind'] === 'shift' && num(item.params, 'h1') < 5,
    'stage 1: a train on an odd minute': (item) => item.params['kind'] === 'shift' && num(item.params, 'm1') % 5 !== 0,
    'stage 1: ending on the hour («16:00»)': (item) => item.params['kind'] === 'shift' && item.params['m2'] === 0,
    'stage 1: almost 9 h': (item) => item.params['kind'] === 'shift' && num(item.params, 'h2') - num(item.params, 'h1') === 9,
    'stage 2: 1,5 сотки': (item) => item.params['kind'] === 'sotki' && num(item.params, 'a') * num(item.params, 'b') === 150,
    'stage 2: 100 га': (item) => item.params['kind'] === 'hectares' && num(item.params, 'a') * num(item.params, 'b') === 1_000_000,
    'stage 2: half a hectare left over': (item) => item.params['kind'] === 'hectares' && (num(item.params, 'a') * num(item.params, 'b')) % 10_000 !== 0,
    ...Object.fromEntries(KMH.map((v) => [`stage 3: ${String(v)} km/h`, (item: TaskItem) => item.params['kind'] === 'kmhToMs' && item.params['v'] === v])),
    ...Object.fromEntries(MS.map((u) => [`stage 3: ${String(u)} m/s`, (item: TaskItem) => item.params['kind'] === 'msToKmh' && item.params['u'] === u])),
    ...Object.fromEntries(FLOW.map((a) => [`stage 4: ${String(a)} a minute`, (item: TaskItem) => item.params['kind'] === 'flow' && item.params['a'] === a])),
  },
};

describePattern('t_units', UNITS_CHECKS);

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
const tasksAt = (target: number): TaskItem[] => SEEDS.map((seed) => generateTask('t_units', seed, target));
const shareOf = (items: readonly TaskItem[], ok: (t: TaskItem) => boolean): number => items.filter(ok).length / items.length;
/** The numbers of a line in order; «10 000» is one number, «8:05» is two. */
const numbersIn = (line: string | undefined): number[] => [...String(line).replaceAll(NBSP, '').matchAll(/\d+(?:,\d+)?/g)].map((m) => Number(m[0].replace(',', '.')));

describe('the solution lines the kit does not evaluate, and the definitions said there', () => {
  it('stage 1: whole hours from the start, then the minutes back: «С 8:50 до 15:50 — 7 ч, а до 15:20 на 30 мин меньше»', () => {
    for (const t of tasksAt(1000)) {
      const [h1, m1, h2, m2] = [num(t.params, 'h1'), num(t.params, 'm1'), num(t.params, 'h2'), num(t.params, 'm2')];
      const hours = h2 - h1;
      expect(numbersIn(t.solution[0]), t.solution[0]).toEqual([h1, m1, h2, m1, hours, h2, m2, m1 - m2, hours, 60, m1 - m2, 60 * hours - (m1 - m2)]);
    }
  });

  it.each([
    [1050, 'sotki', '1 сотка — 100 м²: '],
    [1100, 'hectares', `1 гектар — 10${NBSP}000 м²: `],
  ] as const)('stage 2 at %i (%s): the area of the task and the definition of the unit', (target, kind, definition) => {
    for (const t of tasksAt(target)) {
      expect(t.params['kind']).toBe(kind);
      const [a, b] = [num(t.params, 'a'), num(t.params, 'b')];
      expect(numbersIn(t.solution[0]), t.solution[0]).toEqual([a, b, a * b]);
      expect(String(t.solution[1]).startsWith(definition), t.solution[1]).toBe(true);
    }
  });

  it('stage 4: the hour and the hours of the task, then the definition of the unit', () => {
    for (const t of tasksAt(1300)) {
      const [a, T] = [num(t.params, 'a'), num(t.params, 'T')];
      expect(numbersIn(t.solution[0]), t.solution[0]).toEqual([a, 60, 60 * a, T, 60 * a, T, 60 * a * T]);
      expect(String(t.solution[1]), t.solution[1]).toMatch(t.params['wrap'] === 1 ? /^1 кг — 1000 г: / : /^1 м³ — 1000 л: /);
    }
  });
});

describe('the variants and wordings come in comparable shares (Р3, Р21)', () => {
  it('stage 0: the three conversions about a third each', () => {
    const items = tasksAt(900);
    for (const kind of ['hToMin', 'hmToMin', 'minToH']) {
      const share = shareOf(items, (t) => t.params['kind'] === kind);
      expect(share, kind).toBeGreaterThan(0.25);
      expect(share, kind).toBeLessThan(0.42);
    }
  });

  it.each([900, 1000, 1050, 1100, 1150, 1300])('at %i each wording in a sixth to a half of the tasks', (target) => {
    const items = tasksAt(target);
    for (let w = 0; w < WRAPS; w++) {
      const share = shareOf(items, (t) => t.params['wrap'] === w);
      expect(share, `wrap ${String(w)}`).toBeGreaterThan(0.16);
      expect(share, `wrap ${String(w)}`).toBeLessThan(0.5);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: the spec's own, and one task of every kind in every wording, every shown string verbatim.

const visible = (x: string): string => x.replaceAll(NBSP, '⍽');

interface Pinned {
  kind: string;
  wrap: number;
  d: number;
  seconds: number;
  text: string;
  answer: string;
  solution: readonly string[];
}

function pinned(seed: number, target: number): Pinned {
  const t = generateTask('t_units', seed, target);
  if (t.prompt.kind !== 'text') throw new Error('not a text prompt');
  return {
    kind: str(t.params, 'kind'),
    wrap: num(t.params, 'wrap'),
    d: t.difficulty,
    seconds: t.baseLimitMs / SECOND,
    text: visible(t.prompt.text),
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [number, number, Pinned];
const pin = (seed: number, target: number, kind: string, wrap: number, d: number, seconds: number, text: string, answer: string, solution: readonly string[]): Pin => [
  seed,
  target,
  { kind, wrap, d, seconds, text, answer, solution },
];

const PINS: readonly Pin[] = [
  // The spec's example (§2.10): 100 000 м², a hectare is 10 000 м².
  pin(397, 1100, 'hectares', 0, 1100, 45, 'Поле 400 × 250 м — сколько это гектаров?', '10⍽га', ['Площадь: 400 × 250 = 100⍽000 м².', '1 гектар — 10⍽000 м²: 100⍽000 : 10⍽000 = 10.', 'Ответ: 10⍽га.']),
  // One task of every kind in every wording.
  pin(28, 900, 'hToMin', 0, 900, 30, 'Сколько минут в 0,25 часа?', '15⍽мин', ['1 час — 60 минут: 60 × 0,25 = 15.', 'Ответ: 15⍽мин.']),
  pin(1, 900, 'hToMin', 1, 900, 30, 'Фильм идёт 1,25 часа. Сколько минут длится фильм?', '75⍽мин', ['1 час — 60 минут: 60 × 1,25 = 75.', 'Ответ: 75⍽мин.']),
  pin(33, 900, 'hToMin', 2, 900, 30, 'Электричка идёт до дачи 2,5 часа. Сколько это минут?', '150⍽мин', ['1 час — 60 минут: 60 × 2,5 = 150.', 'Ответ: 150⍽мин.']),
  pin(10, 900, 'hmToMin', 0, 900, 30, 'Сколько минут в 2 ч 33 мин?', '153⍽мин', ['1 час — 60 минут: 60 × 2 + 33 = 153.', 'Ответ: 153⍽мин.']),
  pin(4, 900, 'hmToMin', 1, 900, 30, 'Самолёт летел 4 ч 50 мин. Сколько минут длился полёт?', '290⍽мин', ['1 час — 60 минут: 60 × 4 + 50 = 290.', 'Ответ: 290⍽мин.']),
  pin(7, 900, 'hmToMin', 2, 900, 30, 'Поход по лесу занял 1 ч 26 мин. Сколько это минут?', '86⍽мин', ['1 час — 60 минут: 60 × 1 + 26 = 86.', 'Ответ: 86⍽мин.']),
  pin(5, 900, 'minToH', 0, 900, 30, 'Сколько часов в 210 минутах? Запиши десятичной дробью.', '3,5⍽ч', ['1 час — 60 минут: 210 : 60 = 3,5.', 'Ответ: 3,5⍽ч.']),
  pin(62, 900, 'minToH', 1, 900, 30, 'Тренировка длилась 90 минут. Сколько это часов? Запиши десятичной дробью.', '1,5⍽ч', ['1 час — 60 минут: 90 : 60 = 1,5.', 'Ответ: 1,5⍽ч.']),
  pin(2, 900, 'minToH', 2, 900, 30, 'Дорога до дачи заняла 90 минут. Сколько это часов? Запиши десятичной дробью.', '1,5⍽ч', ['1 час — 60 минут: 90 : 60 = 1,5.', 'Ответ: 1,5⍽ч.']),
  pin(4, 1000, 'shift', 0, 1000, 45, 'Смена началась в 5:15 и закончилась в 14:10. Сколько минут она длилась?', '535⍽мин', ['С 5:15 до 14:15 — 9 ч, а до 14:10 на 5 мин меньше: 9 × 60 − 5 = 535.', 'Ответ: 535⍽мин.']),
  pin(1, 1000, 'shift', 1, 1000, 45, 'Поезд отправился в 0:41 и прибыл на конечную станцию в 4:00. Сколько минут он был в пути?', '199⍽мин', ['С 0:41 до 4:41 — 4 ч, а до 4:00 на 41 мин меньше: 4 × 60 − 41 = 199.', 'Ответ: 199⍽мин.']),
  pin(2, 1000, 'shift', 2, 1000, 45, 'Автобус с экскурсией выехал в 8:45 и вернулся в 12:10. Сколько минут длилась поездка?', '205⍽мин', ['С 8:45 до 12:45 — 4 ч, а до 12:10 на 35 мин меньше: 4 × 60 − 35 = 205.', 'Ответ: 205⍽мин.']),
  pin(1, 1050, 'sotki', 0, 1050, 45, 'Фермерская теплица занимает прямоугольник 30 × 10 м. Сколько это соток?', '3', ['Площадь: 30 × 10 = 300 м².', '1 сотка — 100 м²: 300 : 100 = 3.', 'Ответ: 3.']),
  pin(2, 1050, 'sotki', 1, 1050, 45, 'Огород — прямоугольник 55 × 30 м. Сколько соток он занимает?', '16,5', ['Площадь: 55 × 30 = 1650 м².', '1 сотка — 100 м²: 1650 : 100 = 16,5.', 'Ответ: 16,5.']),
  pin(4, 1050, 'sotki', 2, 1050, 45, 'Дачный участок имеет форму прямоугольника 40 × 45 м. Какова его площадь в сотках?', '18', ['Площадь: 40 × 45 = 1800 м².', '1 сотка — 100 м²: 1800 : 100 = 18.', 'Ответ: 18.']),
  pin(1, 1100, 'hectares', 0, 1100, 45, 'Поле 450 × 100 м — сколько это гектаров?', '4,5⍽га', ['Площадь: 450 × 100 = 45⍽000 м².', '1 гектар — 10⍽000 м²: 45⍽000 : 10⍽000 = 4,5.', 'Ответ: 4,5⍽га.']),
  pin(2, 1100, 'hectares', 1, 1100, 45, 'Парк занимает прямоугольник 900 × 450 м. Какова площадь парка в гектарах?', '40,5⍽га', ['Площадь: 900 × 450 = 405⍽000 м².', '1 гектар — 10⍽000 м²: 405⍽000 : 10⍽000 = 40,5.', 'Ответ: 40,5⍽га.']),
  pin(4, 1100, 'hectares', 2, 1100, 45, 'Яблоневый сад — прямоугольник 600 × 750 м. Сколько гектаров он занимает?', '45⍽га', ['Площадь: 600 × 750 = 450⍽000 м².', '1 гектар — 10⍽000 м²: 450⍽000 : 10⍽000 = 45.', 'Ответ: 45⍽га.']),
  pin(28, 1150, 'kmhToMs', 0, 1150, 45, 'Скорость 18 км/ч — сколько это метров в секунду?', '5⍽м/с', ['1 м/с — это 3,6 км/ч: 18 : 3,6 = 5.', 'Ответ: 5⍽м/с.']),
  pin(1, 1150, 'kmhToMs', 1, 1150, 45, 'Поезд идёт со скоростью 54 км/ч. Сколько метров он проезжает за секунду?', '15⍽м/с', ['1 м/с — это 3,6 км/ч: 54 : 3,6 = 15.', 'Ответ: 15⍽м/с.']),
  pin(7, 1150, 'kmhToMs', 2, 1150, 45, 'Машина едет со скоростью 36 км/ч. Сколько это метров в секунду?', '10⍽м/с', ['1 м/с — это 3,6 км/ч: 36 : 3,6 = 10.', 'Ответ: 10⍽м/с.']),
  pin(5, 1150, 'msToKmh', 0, 1150, 45, 'Скорость 40 м/с — сколько это км/ч?', '144⍽км/ч', ['1 м/с — это 3,6 км/ч: 40 × 3,6 = 144.', 'Ответ: 144⍽км/ч.']),
  pin(9, 1150, 'msToKmh', 1, 1150, 45, 'Ветер дует со скоростью 10 м/с. Сколько это километров в час?', '36⍽км/ч', ['1 м/с — это 3,6 км/ч: 10 × 3,6 = 36.', 'Ответ: 36⍽км/ч.']),
  pin(2, 1150, 'msToKmh', 2, 1150, 45, 'Скорый поезд идёт со скоростью 25 м/с. Сколько это километров в час?', '90⍽км/ч', ['1 м/с — это 3,6 км/ч: 25 × 3,6 = 90.', 'Ответ: 90⍽км/ч.']),
  pin(1, 1300, 'flow', 0, 1300, 75, 'Насос качает 50 литров в минуту. Сколько кубометров он накачает за 2 ч?', '6⍽м³', ['За час: 50 × 60 = 3000 л, за 2 ч — 3000 × 2 = 6000 л.', '1 м³ — 1000 л: 6000 : 1000 = 6.', 'Ответ: 6⍽м³.']),
  pin(2, 1300, 'flow', 1, 1300, 75, 'Дозатор на фабрике сыплет 150 г сахара в минуту. Сколько килограммов сахара он насыплет за 4 ч?', '36⍽кг', ['За час: 150 × 60 = 9000 г, за 4 ч — 9000 × 4 = 36⍽000 г.', '1 кг — 1000 г: 36⍽000 : 1000 = 36.', 'Ответ: 36⍽кг.']),
  pin(4, 1300, 'flow', 2, 1300, 75, 'Фонтан расходует 100 литров воды в минуту. Сколько кубометров воды уйдёт за 6 ч?', '36⍽м³', ['За час: 100 × 60 = 6000 л, за 6 ч — 6000 × 6 = 36⍽000 л.', '1 м³ — 1000 л: 36⍽000 : 1000 = 36.', 'Ответ: 36⍽м³.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('seed %i at targetD %i', (seed, target, want) => {
    expect(pinned(seed, target)).toEqual(want);
  });

  it('pins every kind in each of its wordings', () => {
    const got = PINS.map(([, , p]) => `${p.kind}:${String(p.wrap)}`);
    const want = Object.keys(KINDS).flatMap((kind) => Array.from({ length: WRAPS }, (_, w) => `${kind}:${String(w)}`));
    expect([...new Set(got)].sort()).toEqual(want.sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('the definition', () => {
  it('t_units', () => {
    expect(DEFS.t_units).toMatchObject({
      id: 't_units',
      exercise: 'problems',
      title: 'единицы и время',
      tipName: 'на единицы и время',
      advice: 'Сначала переведи всё в одни единицы, потом считай.',
      lesson: null,
      dMin: 900,
      dMax: 1300,
      source: 'generator',
    });
  });
});
