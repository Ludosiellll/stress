/**
 * «Задачи», mixtures (spec §2.10): t_mixture on the generator test kit (G1–G10), with the references, conditions, D
 * and times written anew from the spec's table, the everyday concentrations of L-R43 (salt in water up to 25 %, a sugar
 * syrup from 20 %, juice in a drink at any share of the table), a pinned task for every stage in every wording, and
 * the solution lines read back where the kit cannot evaluate them.
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fDiv, fMul, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { DEFS } from './mixture';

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
/** Three wordings (Р21): salt in water (the spec's), sugar in a syrup, juice in a drink. */
const WRAPS = 3;

const KIND_STAGE: Readonly<Record<string, number>> = { grams: 0, dilute: 1, mix: 2 };
const D = [1050, 1300, 1400];
const T = [40, 75, 90];
const P0 = [5, 10, 15, 20, 25, 30, 40];
const P1 = [4, 5, 8, 10, 12, 15, 16, 20, 25, 30, 40];
const P2 = [5, 10, 15, 20, 25, 30, 40, 50, 60];
/** L-R43: the shares a wording can have. Salt dissolves up to about 26 %; a syrup has at least 20 % sugar. */
const FITS: readonly ((p: number) => boolean)[] = [(p) => p <= 25, (p) => p >= 20, () => true];
/** The substance each wording names in its question. */
const SUBSTANCE = ['соли', 'сахара', 'сока'];

const percentOf = (p: number, M: number): Frac => fDiv(fMul(frac(p), frac(M)), frac(100));

const MIXTURE: PatternChecks = {
  stages: [
    { stage: 0, target: 1050 },
    { stage: 1, target: 1300 },
    { stage: 2, target: 1400 },
  ],
  reference: {
    grams: (p) => percentOf(num(p, 'p'), num(p, 'M')),
    dilute: (p) => fDiv(fMul(percentOf(num(p, 'p'), num(p, 'M')), frac(100)), frac(num(p, 'M') + num(p, 'W'))),
    mix: (p) => fDiv(fMul(fAdd(percentOf(num(p, 'p1'), num(p, 'M1')), percentOf(num(p, 'p2'), num(p, 'M2'))), frac(100)), frac(num(p, 'M1') + num(p, 'M2'))),
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    const [stage, wrap] = [num(p, 'stage'), num(p, 'wrap')];
    need(KIND_STAGE[kind] === stage, () => `kind ${kind} at stage ${String(stage)}`);
    need(inRange(wrap, 0, WRAPS - 1), () => `wrap ${String(wrap)}`);
    const fits = FITS[wrap] as (x: number) => boolean;
    const { prompt, answer } = item;
    need(prompt.kind === 'text' && prompt.lines.length === 0, () => 'a text prompt without lines');
    const substance = SUBSTANCE[wrap] as string;
    need(prompt.text.includes(`Сколько ${stage === 0 ? 'граммов' : 'процентов'} ${substance}`), () => `the question does not ask for the ${stage === 0 ? 'grams' : 'percent'} of «${substance}»: «${prompt.text}»`);
    need(answer.kind === 'number' && answer.unitLabel === (stage === 0 ? 'г' : '%') && JSON.stringify(answer.forms) === ANY_FORM, () => 'a plain number answer in г or %');
    const v = answer.value;
    switch (kind) {
      case 'grams': {
        const [M, pc] = [num(p, 'M'), num(p, 'p')];
        need(M % 20 === 0 && inRange(M / 20, 2, 50) && P0.includes(pc), () => 'stage 0: M = 20m, m in 2…50; p of the table');
        need(fits(pc), () => `stage 0: ${String(pc)} % in wording ${String(wrap)}`);
        break;
      }
      case 'dilute': {
        const [M, W, pc] = [num(p, 'M'), num(p, 'W'), num(p, 'p')];
        need(M % 100 === 0 && inRange(M, 100, 800) && P1.includes(pc) && inRange(W, 1, 1e6), () => 'stage 1: M a multiple of 100 in 100…800; p of the table; W > 0');
        // p' is the answer: one of the table, below p; M + W = M·p/p', a multiple of 10.
        need(v.d === 1 && P1.includes(v.n) && v.n < pc, () => `stage 1: p' = ${String(v.n)}/${String(v.d)} is not a share of the table below p`);
        need((M + W) % 10 === 0 && (M + W) * v.n === M * pc, () => "stage 1: M + W = M·p/p', a multiple of 10");
        need(fits(pc), () => `stage 1: ${String(pc)} % in wording ${String(wrap)}`);
        // L-R54: a jug holds at most two kilograms once the water is added.
        need(wrap !== 2 || M + W <= 2000, () => `stage 1: ${String(M + W)} g in a jug`);
        break;
      }
      case 'mix': {
        const [M1, M2, p1, p2] = [num(p, 'M1'), num(p, 'M2'), num(p, 'p1'), num(p, 'p2')];
        need([M1, M2].every((M) => M % 100 === 0 && inRange(M, 100, 600)), () => 'stage 2: M₁, M₂ multiples of 100 in 100…600');
        need(P2.includes(p1) && P2.includes(p2) && p1 !== p2, () => 'stage 2: p₁ ≠ p₂ of the table');
        need(v.d === 1 || v.d === 2 || v.d === 5 || v.d === 10, () => 'stage 2: the answer has at most one decimal place');
        need(fits(p1) && fits(p2), () => `stage 2: ${String(p1)} % and ${String(p2)} % in wording ${String(wrap)}`);
        break;
      }
      default:
        throw new Error(`no kind ${kind}`);
    }
  },
  difficulty: (p) => D[num(p, 'stage')] as number,
  limitMs: (p) => (T[num(p, 'stage')] as number) * SECOND,
  wraps: WRAPS,
  mustSee: {
    'stage 0: salt at 25 %': (item) => item.params['kind'] === 'grams' && item.params['wrap'] === 0 && item.params['p'] === 25,
    'stage 0: syrup at 40 %': (item) => item.params['kind'] === 'grams' && item.params['wrap'] === 1 && item.params['p'] === 40,
    'stage 0: juice at 5 %': (item) => item.params['kind'] === 'grams' && item.params['wrap'] === 2 && item.params['p'] === 5,
    'stage 1: down to 4 %': (item) => item.params['kind'] === 'dilute' && item.answer.kind === 'number' && item.answer.value.n === 4,
    'stage 1: from 40 % (juice or syrup)': (item) => item.params['kind'] === 'dilute' && item.params['p'] === 40,
    'stage 1: a full jug of 2000 g': (item) => item.params['kind'] === 'dilute' && item.params['wrap'] === 2 && num(item.params, 'M') + num(item.params, 'W') === 2000,
    'stage 2: a share with a decimal': (item) => item.params['kind'] === 'mix' && item.answer.kind === 'number' && item.answer.value.d !== 1,
    'stage 2: syrup at 60 %': (item) => item.params['kind'] === 'mix' && item.params['wrap'] === 1 && [item.params['p1'], item.params['p2']].includes(60),
  },
};

describePattern('t_mixture', MIXTURE);

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
const tasksAt = (target: number): TaskItem[] => SEEDS.map((seed) => generateTask('t_mixture', seed, target));
const shareOf = (items: readonly TaskItem[], ok: (t: TaskItem) => boolean): number => items.filter(ok).length / items.length;
const numbersIn = (line: string | undefined): number[] => [...String(line).matchAll(/\d+/g)].map((m) => Number(m[0]));

describe('the solution lines name the substance of the wording', () => {
  it.each([
    [1300, 0, 'Соли: ', ' Она вся осталась.', 'Раствора стало '],
    [1300, 1, 'Сахара: ', ' Он весь остался.', 'Сиропа стало '],
    [1300, 2, 'Сока: ', ' Он весь остался.', 'Напитка стало '],
  ] as const)('stage 1 at %i, wording %i', (target, wrap, head, tail, second) => {
    for (const t of tasksAt(target).filter((x) => x.params['wrap'] === wrap)) {
      expect(String(t.solution[0]).startsWith(head) && String(t.solution[0]).endsWith(tail), t.solution[0]).toBe(true);
      expect(String(t.solution[1]).startsWith(second), t.solution[1]).toBe(true);
      // «Раствора стало 500 г» is M + W of the task.
      expect(numbersIn(t.solution[1])[0]).toBe(num(t.params, 'M') + num(t.params, 'W'));
    }
  });

  it('stage 2: the substance of both parts, «вместе» their sum, then the mass of the mix', () => {
    for (const t of tasksAt(1400)) {
      const [p1, M1, s1, p2, M2, s2, s] = numbersIn(t.solution[0]);
      expect([p1, M1, p2, M2], t.solution[0]).toEqual([num(t.params, 'p1'), num(t.params, 'M1'), num(t.params, 'p2'), num(t.params, 'M2')]);
      expect(s, t.solution[0]).toBe(Number(s1) + Number(s2));
      expect(numbersIn(t.solution[1])[0], t.solution[1]).toBe(num(t.params, 'M1') + num(t.params, 'M2'));
    }
  });
});

describe('the wordings come in comparable shares (Р21)', () => {
  // At stage 1 the salt (few pairs of shares up to 25 %) and the jug (at most 2000 g) reject more candidates than the
  // syrup does: the syrup takes about 52 % there.
  it.each([1050, 1300, 1400])('at %i each wording in a sixth to 0,55 of the tasks', (target) => {
    const items = tasksAt(target);
    for (let w = 0; w < WRAPS; w++) {
      const share = shareOf(items, (t) => t.params['wrap'] === w);
      expect(share, `wrap ${String(w)}`).toBeGreaterThan(0.16);
      expect(share, `wrap ${String(w)}`).toBeLessThan(0.55);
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
  const t = generateTask('t_mixture', seed, target);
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
  // The spec's example (§2.10): salt 40 g, 40 : 500.
  pin(551, 1300, 1, 0, 1300, 75, 'К 200 г 20-процентного раствора соли добавили 300 г воды. Сколько процентов соли в новом растворе?', '8⍽%', ['Соли: 20 % от 200 = 40 г. Она вся осталась.', 'Раствора стало 500 г: 40 : 500 = 8 %.', 'Ответ: 8⍽%.']),
  // One task of every stage in every wording.
  pin(5, 1050, 0, 0, 1050, 40, 'В 920 г раствора 20 % соли. Сколько граммов соли в растворе?', '184⍽г', ['20 % от 920 = 184 г.', 'Ответ: 184⍽г.']),
  pin(1, 1050, 0, 1, 1050, 40, 'В 40 г сахарного сиропа 25 % сахара. Сколько граммов сахара в сиропе?', '10⍽г', ['25 % от 40 = 10 г.', 'Ответ: 10⍽г.']),
  pin(2, 1050, 0, 2, 1050, 40, 'В кувшине 400 г напитка, сока в нём 15 %. Сколько граммов сока в кувшине?', '60⍽г', ['15 % от 400 = 60 г.', 'Ответ: 60⍽г.']),
  pin(3, 1300, 1, 0, 1300, 75, 'К 300 г 16-процентного раствора соли добавили 300 г воды. Сколько процентов соли в новом растворе?', '8⍽%', ['Соли: 16 % от 300 = 48 г. Она вся осталась.', 'Раствора стало 600 г: 48 : 600 = 8 %.', 'Ответ: 8⍽%.']),
  pin(1, 1300, 1, 1, 1300, 75, 'В 500 г сиропа 30 % сахара. Сироп разбавили, добавив 2500 г воды. Сколько процентов сахара в разбавленном сиропе?', '5⍽%', ['Сахара: 30 % от 500 = 150 г. Он весь остался.', 'Сиропа стало 3000 г: 150 : 3000 = 5 %.', 'Ответ: 5⍽%.']),
  pin(7, 1300, 1, 2, 1300, 75, 'В кувшине 200 г напитка, в котором 15 % сока. В кувшин долили 400 г воды. Сколько процентов сока теперь в напитке?', '5⍽%', ['Сока: 15 % от 200 = 30 г. Он весь остался.', 'Напитка стало 600 г: 30 : 600 = 5 %.', 'Ответ: 5⍽%.']),
  pin(6, 1400, 2, 0, 1400, 90, 'Смешали 100 г 10-процентного и 100 г 25-процентного раствора соли. Сколько процентов соли в смеси?', '17,5⍽%', ['Соли: 10 % от 100 = 10 г, 25 % от 100 = 25 г, вместе 35 г.', 'Смеси 200 г: 35 : 200 = 17,5 %.', 'Ответ: 17,5⍽%.']),
  pin(1, 1400, 2, 1, 1400, 90, 'Смешали 100 г сиропа, в котором 50 % сахара, и 200 г сиропа, в котором 20 % сахара. Сколько процентов сахара в смеси?', '30⍽%', ['Сахара: 50 % от 100 = 50 г, 20 % от 200 = 40 г, вместе 90 г.', 'Смеси 300 г: 90 : 300 = 30 %.', 'Ответ: 30⍽%.']),
  pin(2, 1400, 2, 2, 1400, 90, 'В кувшин налили 300 г напитка, где 50 % сока, и 300 г напитка, где 15 % сока. Сколько процентов сока получилось в кувшине?', '32,5⍽%', ['Сока: 50 % от 300 = 150 г, 15 % от 300 = 45 г, вместе 195 г.', 'Смеси 600 г: 195 : 600 = 32,5 %.', 'Ответ: 32,5⍽%.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('seed %i at targetD %i', (seed, target, want) => {
    expect(pinned(seed, target)).toEqual(want);
  });

  it('pins every stage in each of its wordings', () => {
    const got = PINS.map(([, , p]) => `${String(p.stage)}:${String(p.wrap)}`);
    const want = [0, 1, 2].flatMap((s) => Array.from({ length: WRAPS }, (_, w) => `${String(s)}:${String(w)}`));
    expect([...new Set(got)].sort()).toEqual(want.sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('the definition', () => {
  it('t_mixture', () => {
    expect(DEFS.t_mixture).toMatchObject({
      id: 't_mixture',
      exercise: 'problems',
      title: 'смеси и растворы',
      tipName: 'на смеси и растворы',
      advice: 'Следи за количеством вещества: от добавленной воды оно не меняется.',
      lesson: 'mixtures',
      dMin: 1050,
      dMax: 1400,
      source: 'generator',
    });
  });
});
