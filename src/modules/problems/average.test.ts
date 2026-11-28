/**
 * «Задачи», the average (spec §2.10): t_average on the generator test kit (G1–G10), with the references, conditions,
 * D and times written anew from the spec's table, every speed pair of stage 3 seen (Р10), the object of stage 3 chosen
 * by its speeds (L-R43), a pinned task for every stage in every wording, and the solution lines the kit cannot
 * evaluate (a word inside a side) read back here.
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fDiv, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import type { Noun } from '../tasks/words';
import { DEFS } from './average';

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
const WRAPS = 3;

const noun = (one: string, few: string, many: string): Noun => ({ one, few, many });
/** «прочитал 21 страницу» (the accusative after the verb), «2 коробки», «5 мешков», «3 ящика». */
const NOUNS: readonly Noun[] = [
  noun('страницу', 'страницы', 'страниц'),
  noun('коробка', 'коробки', 'коробок'),
  noun('мешок', 'мешка', 'мешков'),
  noun('ящик', 'ящика', 'ящиков'),
];

const KIND_STAGE: Readonly<Record<string, number>> = { mean: 0, missing: 1, weighted: 2, speed: 3 };
const D = [950, 1200, 1300, 1380];
const T = [40, 60, 75, 90];
/** The unit of the answer by stage and wrap: the unit named in the question (§2.10). */
const UNIT: readonly (readonly (string | null)[])[] = [
  [null, null, null],
  ['м', 'км', null],
  ['кг', 'кг', 'кг'],
  ['км/ч', 'км/ч', 'км/ч'],
];
/** Stage 3, (v₁; v₂; answer) of the spec, and the wording that fits the speeds (L-R43): 0 a car, 1 a cyclist, 2 a skier. */
const SPEEDS: readonly (readonly [number, number, number, number])[] = [
  [40, 60, 48, 0], [30, 60, 40, 0], [20, 30, 24, 1], [60, 90, 72, 0], [40, 120, 60, 0], [4, 12, 6, 2], [3, 6, 4, 2], [10, 15, 12, 1],
];

/** The values listed in the task: x1, x2, … in order. */
function listed(p: Params): number[] {
  const out: number[] = [];
  for (let i = 1; Object.hasOwn(p, `x${String(i)}`); i++) out.push(num(p, `x${String(i)}`));
  return out;
}
const total = (xs: readonly number[]): Frac => xs.reduce((s, x) => fAdd(s, frac(x)), frac(0));

const AVERAGE: PatternChecks = {
  stages: [
    { stage: 0, target: 950 },
    { stage: 1, target: 1200 },
    { stage: 2, target: 1300 },
    { stage: 3, target: 1380 },
  ],
  reference: {
    mean: (p) => {
      const xs = listed(p);
      return fDiv(total(xs), frac(xs.length));
    },
    missing: (p) => fSub(fMul(frac(num(p, 'M')), frac(num(p, 'n'))), total(listed(p))),
    weighted: (p) =>
      fDiv(fAdd(fMul(frac(num(p, 'n1')), frac(num(p, 'm1'))), fMul(frac(num(p, 'n2')), frac(num(p, 'm2')))), frac(num(p, 'n1') + num(p, 'n2'))),
    speed: (p) => {
      const [v1, v2] = [frac(num(p, 'v1')), frac(num(p, 'v2'))];
      return fDiv(fMul(frac(2), fMul(v1, v2)), fAdd(v1, v2));
    },
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    const [stage, wrap] = [num(p, 'stage'), num(p, 'wrap')];
    need(KIND_STAGE[kind] === stage, () => `kind ${kind} at stage ${String(stage)}`);
    need(inRange(wrap, 0, WRAPS - 1), () => `wrap ${String(wrap)}`);
    const { prompt, answer } = item;
    need(prompt.kind === 'text' && prompt.lines.length === 0, () => 'a text prompt without lines');
    const unit = UNIT[stage]?.[wrap];
    need(answer.kind === 'number' && answer.unitLabel === unit && JSON.stringify(answer.forms) === ANY_FORM, () => `a plain number answer in «${String(unit)}»`);
    const v = answer.value;
    const xs = listed(p);
    switch (kind) {
      case 'mean':
        need(inRange(xs.length, 3, 5) && xs.every((x) => inRange(x, 4, 60)), () => 'stage 0: 3–5 numbers in 4…60');
        // The mean is whole or ends in ,5.
        need(v.d === 1 || v.d === 2, () => `stage 0: the mean ${String(v.n)}/${String(v.d)} is neither whole nor x,5`);
        break;
      case 'missing': {
        const [n, M] = [num(p, 'n'), num(p, 'M')];
        need([4, 5].includes(n) && inRange(M, 10, 60) && xs.length === n - 1, () => 'stage 1: n of 4, 5; M in 10…60; n − 1 values');
        need(xs.every((x) => inRange(x - M, -8, 8)), () => 'stage 1: the values are M + δ, δ in −8…8');
        need(new Set(xs).size > 1, () => 'stage 1: the values are not all equal');
        need(v.d === 1 && v.n >= 1 && v.n <= 2 * M, () => 'stage 1: the last value is in 1…2M');
        break;
      }
      case 'weighted': {
        const [n1, n2, m1, m2] = [num(p, 'n1'), num(p, 'n2'), num(p, 'm1'), num(p, 'm2')];
        need(inRange(n1, 2, 8) && inRange(n2, 2, 8) && inRange(m1, 5, 40) && inRange(m2, 5, 40) && m1 !== m2, () => 'stage 2: n in 2…8, m₁ ≠ m₂ in 5…40');
        need(v.d === 1 || v.d === 2 || v.d === 5 || v.d === 10, () => 'stage 2: at most one decimal place');
        break;
      }
      case 'speed': {
        const [v1, v2] = [num(p, 'v1'), num(p, 'v2')];
        const row = SPEEDS.find(([a, b]) => (a === v1 && b === v2) || (a === v2 && b === v1));
        need(row !== undefined && v.d === 1 && v.n === row[2], () => `stage 3: (${String(v1)}; ${String(v2)}) is not a pair of the table`);
        need(wrap === row[3], () => `stage 3: the speeds ${String(v1)} and ${String(v2)} in wording ${String(wrap)}`);
        // The skier goes up slower than down: only the car and the cyclist come in either order.
        need(wrap !== 2 || v1 < v2, () => 'stage 3: the skier climbs slower than he comes down');
        break;
      }
      default:
        throw new Error(`no kind ${kind}`);
    }
  },
  difficulty: (p) => D[num(p, 'stage')] as number,
  limitMs: (p) => (T[num(p, 'stage')] as number) * SECOND,
  // Р10: stage 3 is the table of 8 speed pairs: the car's and the cyclist's in either order, the skier's in one — 14
  // tasks, two of them twice as likely, so two seeds differ in 0.92 of the pairs.
  stageMinDistinct: { 3: 0.9 },
  smallStage: { 3: 14 },
  wraps: WRAPS,
  nouns: NOUNS,
  mustSee: {
    ...Object.fromEntries(SPEEDS.map(([a, b, x]) => [`stage 3: (${String(a)}; ${String(b)}; ${String(x)})`, (item: TaskItem) => item.params['kind'] === 'speed' && [a, b].includes(num(item.params, 'v1')) && [a, b].includes(num(item.params, 'v2'))])),
    'stage 3: the faster way first': (item) => item.params['kind'] === 'speed' && num(item.params, 'v1') > num(item.params, 'v2'),
    'stage 0: three numbers': (item) => item.params['kind'] === 'mean' && listed(item.params).length === 3,
    'stage 0: five numbers': (item) => item.params['kind'] === 'mean' && listed(item.params).length === 5,
    'stage 0: a mean of x,5': (item) => item.params['kind'] === 'mean' && item.answer.kind === 'number' && item.answer.value.d === 2,
    'stage 1: five days': (item) => item.params['kind'] === 'missing' && item.params['n'] === 5,
    'stage 1: the last day of 1': (item) => item.params['kind'] === 'missing' && item.answer.kind === 'number' && item.answer.value.n <= 3,
    'stage 1: 21 pages a day («21 страницу»)': (item) => item.params['kind'] === 'missing' && item.params['M'] === 21 && item.params['wrap'] === 2,
    'stage 2: a mean with a decimal': (item) => item.params['kind'] === 'weighted' && item.answer.kind === 'number' && item.answer.value.d !== 1,
  },
};

describePattern('t_average', AVERAGE);

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
const tasksAt = (target: number): TaskItem[] => SEEDS.map((seed) => generateTask('t_average', seed, target));
const shareOf = (items: readonly TaskItem[], ok: (t: TaskItem) => boolean): number => items.filter(ok).length / items.length;
const numbersIn = (line: string | undefined): number[] => [...String(line).matchAll(/\d+/g)].map((m) => Number(m[0]));
const sumOf = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0);
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

describe('the solution lines the kit does not evaluate are true as well', () => {
  it('stage 0: «Сумма: T. Чисел: n.» names the sum and the count of the task', () => {
    for (const t of tasksAt(950)) {
      const xs = listed(t.params);
      expect(numbersIn(t.solution[0]), t.solution[0]).toEqual([sumOf(xs), xs.length]);
    }
  });

  it('stage 1: «За первые дни: …» is the sum of the listed values', () => {
    for (const t of tasksAt(1200)) {
      expect(numbersIn(t.solution[1]), t.solution[1]).toEqual([sumOf(listed(t.params))]);
    }
  });

  it('stage 3: one way of L = the least common multiple of the speeds, its hours, then the whole way and time', () => {
    for (const t of tasksAt(1380)) {
      const [v1, v2] = [num(t.params, 'v1'), num(t.params, 'v2')];
      const [L, t1, t2] = numbersIn(t.solution[0]) as [number, number, number];
      expect(L, t.solution[0]).toBe((v1 * v2) / gcd(v1, v2));
      expect(t1 * v1 === L && t2 * v2 === L, t.solution[0]).toBe(true);
      const [way, hours] = numbersIn(t.solution[1]) as [number, number];
      expect(way === 2 * L && hours === t1 + t2, t.solution[1]).toBe(true);
    }
  });

  it('stage 3: the skier climbs «в гору» and comes back «с горы»; the others «туда» and «обратно»', () => {
    for (const t of tasksAt(1380)) {
      expect(String(t.solution[0]), t.solution[0]).toMatch(t.params['wrap'] === 2 ? /: в гору \d+ ч, с горы \d+ ч\.$/ : /: туда \d+ ч, обратно \d+ ч\.$/);
    }
  });
});

describe('the wordings come in comparable shares (Р21)', () => {
  it.each([950, 1200, 1300])('at %i each wording in a quarter to two fifths of the tasks', (target) => {
    const items = tasksAt(target);
    for (let w = 0; w < WRAPS; w++) {
      const share = shareOf(items, (t) => t.params['wrap'] === w);
      expect(share, `wrap ${String(w)}`).toBeGreaterThan(0.25);
      expect(share, `wrap ${String(w)}`).toBeLessThan(0.42);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: the spec's own, and one task of every stage in every wording, every shown string verbatim.

const visible = (x: string): string => x.replaceAll(NBSP, '⍽');

interface Pinned {
  stage: number;
  wrap: number;
  d: number;
  seconds: number;
  text: string;
  answer: string;
  solution: readonly string[];
}

function pinned(seed: number, target: number): Pinned {
  const t = generateTask('t_average', seed, target);
  if (t.prompt.kind !== 'text') throw new Error('not a text prompt');
  return {
    stage: num(t.params, 'stage'),
    wrap: num(t.params, 'wrap'),
    d: t.difficulty,
    seconds: t.baseLimitMs / SECOND,
    text: visible(t.prompt.text),
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [number, number, Pinned];
const pin = (seed: number, target: number, stage: number, wrap: number, d: number, seconds: number, text: string, answer: string, solution: readonly string[]): Pin => [
  seed,
  target,
  { stage, wrap, d, seconds, text, answer, solution },
];

const PINS: readonly Pin[] = [
  // The spec's example (§2.10, L-R54): the pinned task itself.
  pin(38, 1200, 1, 0, 1200, 60, 'За четыре дня бригада выложила плиткой в среднем по 45 м дорожки в день. За первые три дня — 42, 50 и 44 м. Сколько метров дорожки бригада выложила в четвёртый день?', '44⍽м', ['Всего за 4 дня: 45 × 4 = 180.', 'За первые дни: 136.', '180 − 136 = 44.', 'Ответ: 44⍽м.']),
  // One task of every stage in every wording.
  pin(8, 950, 0, 0, 950, 40, 'Найди среднее арифметическое чисел: 56, 8, 32, 37 и 47.', '36', ['Сумма: 180. Чисел: 5.', '180 : 5 = 36.', 'Ответ: 36.']),
  pin(1, 950, 0, 1, 950, 40, 'Сельский магазин работал 4 дня. Покупателей по дням было: 4, 18, 42 и 4. Сколько покупателей в среднем приходило за день?', '17', ['Сумма: 68. Дней: 4.', '68 : 4 = 17.', 'Ответ: 17.']),
  pin(3, 950, 0, 2, 950, 40, 'Ученик читал книгу 4 дня. По дням он прочитал страниц: 17, 4, 25 и 20. Сколько страниц в среднем он читал за день?', '16,5', ['Сумма: 66. Дней: 4.', '66 : 4 = 16,5.', 'Ответ: 16,5.']),
  pin(3, 1200, 1, 0, 1200, 60, 'За пять дней бригада выложила плиткой в среднем по 22 м дорожки в день. За первые четыре дня — 14, 20, 18 и 28 м. Сколько метров дорожки бригада выложила в пятый день?', '30⍽м', ['Всего за 5 дней: 22 × 5 = 110.', 'За первые дни: 80.', '110 − 80 = 30.', 'Ответ: 30⍽м.']),
  pin(1, 1200, 1, 1, 1200, 60, 'За четыре дня велосипедист проезжал в среднем по 10 км в день. За первые три дня он проехал 6, 13 и 2 км. Сколько километров он проехал в четвёртый день?', '19⍽км', ['Всего за 4 дня: 10 × 4 = 40.', 'За первые дни: 21.', '40 − 21 = 19.', 'Ответ: 19⍽км.']),
  pin(4, 1200, 1, 2, 1200, 60, 'Ученик читал книгу пять дней и прочитывал в среднем 45 страниц в день. За первые четыре дня он прочитал 52, 37, 40 и 47 страниц. Сколько страниц он прочитал в пятый день?', '49', ['Всего за 5 дней: 45 × 5 = 225.', 'За первые дни: 176.', '225 − 176 = 49.', 'Ответ: 49.']),
  pin(1, 1300, 2, 0, 1300, 75, 'Привезли 4 коробки по 14 кг и 2 коробки по 29 кг. Какова средняя масса коробки?', '19⍽кг', ['Общая масса: 4 × 14 + 2 × 29 = 114 кг.', 'Коробок 6: 114 : 6 = 19 кг.', 'Ответ: 19⍽кг.']),
  pin(11, 1300, 2, 1, 1300, 75, 'На складе 3 мешка картофеля по 29 кг и 5 мешков по 17 кг. Какова средняя масса одного мешка?', '21,5⍽кг', ['Общая масса: 3 × 29 + 5 × 17 = 172 кг.', 'Мешков 8: 172 : 8 = 21,5 кг.', 'Ответ: 21,5⍽кг.']),
  pin(2, 1300, 2, 2, 1300, 75, 'В машину погрузили 3 ящика гвоздей по 35 кг и 5 ящиков по 27 кг. Сколько в среднем весит один ящик?', '30⍽кг', ['Общая масса: 3 × 35 + 5 × 27 = 240 кг.', 'Ящиков 8: 240 : 8 = 30 кг.', 'Ответ: 30⍽кг.']),
  pin(1, 1380, 3, 0, 1380, 90, 'Туда машина ехала со скоростью 60 км/ч, обратно по той же дороге — 90 км/ч. Какова средняя скорость на всём пути?', '72⍽км/ч', ['Возьми путь в одну сторону 180 км: туда 3 ч, обратно 2 ч.', 'Весь путь 360 км за 5 ч: 360 : 5 = 72 км/ч.', 'Ответ: 72⍽км/ч.']),
  pin(8, 1380, 3, 1, 1380, 90, 'Велосипедист ехал до озера со скоростью 10 км/ч, а обратно по той же дороге — со скоростью 15 км/ч. Какова его средняя скорость на всём пути?', '12⍽км/ч', ['Возьми путь в одну сторону 30 км: туда 3 ч, обратно 2 ч.', 'Весь путь 60 км за 5 ч: 60 : 5 = 12 км/ч.', 'Ответ: 12⍽км/ч.']),
  pin(2, 1380, 3, 2, 1380, 90, 'Лыжник поднимался в гору со скоростью 3 км/ч, а спускался по той же лыжне со скоростью 6 км/ч. Какова его средняя скорость на всём пути?', '4⍽км/ч', ['Возьми путь в одну сторону 6 км: в гору 2 ч, с горы 1 ч.', 'Весь путь 12 км за 3 ч: 12 : 3 = 4 км/ч.', 'Ответ: 4⍽км/ч.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('seed %i at targetD %i', (seed, target, want) => {
    expect(pinned(seed, target)).toEqual(want);
  });

  it('pins every stage in each of its wordings', () => {
    const got = PINS.map(([, , p]) => `${String(p.stage)}:${String(p.wrap)}`);
    const want = [0, 1, 2, 3].flatMap((s) => Array.from({ length: WRAPS }, (_, w) => `${String(s)}:${String(w)}`));
    expect([...new Set(got)].sort()).toEqual(want.sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('the definition', () => {
  it('t_average', () => {
    expect(DEFS.t_average).toMatchObject({
      id: 't_average',
      exercise: 'problems',
      title: 'среднее арифметическое',
      tipName: 'на среднее',
      advice: 'Среднее, умноженное на количество, даёт сумму — работай с суммой.',
      lesson: 'average',
      dMin: 950,
      dMax: 1380,
      source: 'generator',
    });
  });
});
