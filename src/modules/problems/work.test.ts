/**
 * «Задачи», joint work (spec §2.10): t_work on the generator test kit (G1–G10), with the reference, conditions, D and
 * times written anew from the spec's table, every triple of the three tables seen (Р10), a pinned task for every stage
 * in every wording, and the solution lines the kit cannot evaluate (a word inside a side) checked here.
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fDiv, fEq, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { DEFS } from './work';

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

/** A cheap check for `conditions` (a vitest expect costs about 10 µs, these run some 5000 times). */
function need(ok: boolean, what: () => string): asserts ok {
  if (!ok) throw new Error(what());
}

const SECOND = 1000;
const ANY_FORM = JSON.stringify(['integer', 'decimal', 'fraction', 'mixed']);
/** Three wordings (Р21, §2.10): masters and an order, pumps and a pool, tractors and a field; three fill-and-drain pairs. */
const WRAPS = 3;

/** 1/x, exactly. */
const inv = (x: Frac): Frac => fDiv(frac(1), x);

// ---------------------------------------------------------------------------------------------------------------
// The spec's tables (§2.10), (a; b; answer), written here apart from the generator

const TOGETHER: readonly (readonly [number, number, number])[] = [
  [3, 6, 2], [4, 12, 3], [6, 12, 4], [10, 15, 6], [12, 24, 8], [20, 30, 12], [15, 30, 10], [4, 6, 2.4],
  [2, 3, 1.2], [10, 40, 8], [30, 45, 18], [6, 30, 5], [5, 20, 4], [9, 18, 6], [8, 24, 6],
];
const FILL_DRAIN: readonly (readonly [number, number, number])[] = [
  [3, 6, 6], [4, 12, 6], [6, 12, 12], [4, 6, 12], [2, 6, 3], [6, 9, 18], [3, 4, 12], [8, 24, 12], [10, 15, 30],
  [6, 8, 24], [9, 12, 36], [2, 3, 6],
];
/** Stage 2: the triples of stage 0 with a whole answer; the time together is given, one of a and b, the other asked. */
const SECOND_TRIPLES = TOGETHER.filter(([, , t]) => Number.isInteger(t));

const answerOf = (item: TaskItem): number => {
  const a = item.answer;
  if (a.kind !== 'number') throw new Error('not a number answer');
  return a.value.n / a.value.d;
};
const hasTriple = (table: readonly (readonly [number, number, number])[], a: number, b: number, t: number): boolean =>
  table.some(([x, y, z]) => x === a && y === b && z === t);

/** What each kind asks, by wrap: the unit of the question is named in it (§2.10). */
const ASKS = /За сколько часов/;

const WORK: PatternChecks = {
  stages: [
    { stage: 0, target: 1280 },
    { stage: 1, target: 1380 },
    { stage: 2, target: 1400 },
  ],
  reference: {
    together: (p) => inv(fAdd(inv(frac(num(p, 'a'))), inv(frac(num(p, 'b'))))),
    fillDrain: (p) => inv(fSub(inv(frac(num(p, 'a'))), inv(frac(num(p, 'b'))))),
    second: (p) => inv(fSub(inv(frac(num(p, 't'))), inv(frac(num(p, 'a'))))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap')];
    const { prompt, answer } = item;
    need(prompt.kind === 'text' && prompt.lines.length === 0 && ASKS.test(prompt.text), () => 'a text prompt that asks «За сколько часов»');
    need(answer.kind === 'number' && answer.unitLabel === 'ч' && JSON.stringify(answer.forms) === ANY_FORM && !answer.reduced, () => 'a plain number answer in hours');
    need(Number.isInteger(wrap) && wrap >= 0 && wrap < WRAPS, () => `wrap ${String(wrap)}`);
    const x = answerOf(item);
    switch (kind) {
      case 'together': {
        need(stage === 0, () => `together at stage ${String(stage)}`);
        const [a, b] = [num(p, 'a'), num(p, 'b')];
        need(hasTriple(TOGETHER, Math.min(a, b), Math.max(a, b), x), () => `(${String(a)}; ${String(b)}; ${String(x)}) is not a triple of stage 0`);
        break;
      }
      case 'fillDrain': {
        need(stage === 1, () => `fillDrain at stage ${String(stage)}`);
        const [a, b] = [num(p, 'a'), num(p, 'b')];
        // The roles are never swapped: a is the filling pipe, b the draining one, a < b.
        need(a < b && hasTriple(FILL_DRAIN, a, b, x), () => `(${String(a)}; ${String(b)}; ${String(x)}) is not a triple of stage 1 in its order`);
        break;
      }
      case 'second': {
        need(stage === 2, () => `second at stage ${String(stage)}`);
        const [t, a] = [num(p, 't'), num(p, 'a')];
        need(hasTriple(SECOND_TRIPLES, Math.min(a, x), Math.max(a, x), t), () => `(${String(a)}; ${String(x)}; ${String(t)}) is not a whole triple of stage 0`);
        break;
      }
      default:
        throw new Error(`no kind ${kind}`);
    }
  },
  difficulty: (p) => [1280, 1380, 1400][num(p, 'stage')] as number,
  limitMs: (p) => ([75, 90, 90][num(p, 'stage')] as number) * SECOND,
  wraps: WRAPS,
  mustSee: {
    // Р10: every triple of every table comes up.
    ...Object.fromEntries(
      TOGETHER.map(([a, b, t]) => [
        `stage 0: (${String(a)}; ${String(b)}; ${String(t)})`,
        (item: TaskItem) => item.params['kind'] === 'together' && Math.min(num(item.params, 'a'), num(item.params, 'b')) === a && Math.max(num(item.params, 'a'), num(item.params, 'b')) === b,
      ]),
    ),
    ...Object.fromEntries(
      FILL_DRAIN.map(([a, b, t]) => [`stage 1: (${String(a)}; ${String(b)}; ${String(t)})`, (item: TaskItem) => item.params['kind'] === 'fillDrain' && item.params['a'] === a && item.params['b'] === b]),
    ),
    ...Object.fromEntries(
      SECOND_TRIPLES.map(([a, b, t]) => [
        `stage 2: (${String(a)}; ${String(b)}; ${String(t)})`,
        (item: TaskItem) => item.params['kind'] === 'second' && item.params['t'] === t && [a, b].includes(num(item.params, 'a')),
      ]),
    ),
    // The order of the two workers is random on stages 0 and 2.
    'stage 0: the faster one first': (item) => item.params['kind'] === 'together' && num(item.params, 'a') < num(item.params, 'b'),
    'stage 0: the slower one first': (item) => item.params['kind'] === 'together' && num(item.params, 'a') > num(item.params, 'b'),
    'stage 2: the faster one given': (item) => item.params['kind'] === 'second' && num(item.params, 'a') < answerOf(item),
    'stage 2: the slower one given': (item) => item.params['kind'] === 'second' && num(item.params, 'a') > answerOf(item),
  },
};

describePattern('t_work', WORK);

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
const tasksAt = (target: number): TaskItem[] => SEEDS.map((seed) => generateTask('t_work', seed, target));
const shareOf = (items: readonly TaskItem[], ok: (t: TaskItem) => boolean): number => items.filter(ok).length / items.length;

/** A number of a solution line («1/12», «2,4»), read exactly. */
const NUM = '(\\d+(?:,\\d+|/\\d+)?)';
const valueOf = (shown: string | undefined): Frac => {
  const s = String(shown);
  if (s.includes('/')) {
    const [n, d] = s.split('/');
    return frac(Number(n), Number(d));
  }
  const [w, f = ''] = s.split(',');
  return frac(Number(String(w) + f), 10 ** f.length);
};
function numbersOf(line: string | undefined, pattern: string): Frac[] {
  const m = new RegExp(`^${pattern}$`, 'u').exec(String(line));
  if (m === null) throw new Error(`«${String(line)}» does not read as «${pattern}»`);
  return m.slice(1).map(valueOf);
}
const value = (item: TaskItem): Frac => {
  const a = item.answer;
  if (a.kind !== 'number') throw new Error('not a number answer');
  return frac(a.value.n, a.value.d);
};

describe('the solution lines the kit does not evaluate (a word inside a side) are true as well', () => {
  it('stage 0: «За час первый делает 1/a работы, второй — 1/b.» and «Вся работа — за … ч» (with hours and minutes) for the a and b of the task', () => {
    for (const t of tasksAt(1280)) {
      const [a, b] = numbersOf(t.solution[0], `За час первый делает 1/${NUM} работы, второй — 1/${NUM}\\.`) as [Frac, Frac];
      expect(fEq(a, frac(num(t.params, 'a'))) && fEq(b, frac(num(t.params, 'b'))), t.solution[0]).toBe(true);
      const [sum] = numbersOf(t.solution[1], `Вместе: 1/${NUM} \\+ 1/${NUM} = ${NUM} работы в час\\.`).slice(2) as [Frac];
      const last = String(t.solution[2]);
      if (value(t).d === 1n) {
        expect(last).toBe(`Вся работа — за ${String(value(t).n)} ч.`);
      } else {
        // L-R54: a fraction of an hour is also said in hours and minutes.
        const [flipped, x, h, m] = numbersOf(last, `Вся работа — за ${NUM} = ${NUM} ч, то есть ${NUM} ч ${NUM} мин\\.`) as [Frac, Frac, Frac, Frac];
        expect(fEq(flipped, inv(sum)) && fEq(x, value(t)), last).toBe(true);
        expect(fEq(fAdd(fMul(h, frac(60)), m), fMul(x, frac(60))) && m.n < 60n, last).toBe(true);
      }
    }
  });

  it('stage 1: «За час прибавляется 1/a − 1/b = 1/t …» is true, and the last line names the answer', () => {
    for (const t of tasksAt(1380)) {
      const [a, b, part] = numbersOf(t.solution[1], `За час прибавляется ${NUM} − ${NUM} = ${NUM} [а-яё]+\\.`) as [Frac, Frac, Frac];
      expect(fEq(a, inv(frac(num(t.params, 'a')))) && fEq(b, inv(frac(num(t.params, 'b')))) && fEq(fSub(a, b), part), t.solution[1]).toBe(true);
      expect(fEq(inv(part), value(t)), t.solution[1]).toBe(true);
      expect(String(t.solution[2]).endsWith(` наполнится за ${String(value(t).n)} ч.`), t.solution[2]).toBe(true);
    }
  });

  it('stage 2: the first line names the time together and the given one; the last names the answer', () => {
    for (const t of tasksAt(1400)) {
      const [together, given] = numbersOf(t.solution[0], `Вместе за час — 1/${NUM} работы, первый один — 1/${NUM}\\.`) as [Frac, Frac];
      expect(fEq(together, frac(num(t.params, 't'))) && fEq(given, frac(num(t.params, 'a'))), t.solution[0]).toBe(true);
      expect(t.solution[2]).toBe(`Один он справится за ${String(value(t).n)} ч.`);
    }
  });
});

describe('the wordings and the order of the workers come in comparable shares (Р21, §2.10)', () => {
  it.each([1280, 1380, 1400])('at %i each wording in a quarter to two fifths of the tasks', (target) => {
    const items = tasksAt(target);
    for (let w = 0; w < WRAPS; w++) {
      const share = shareOf(items, (t) => t.params['wrap'] === w);
      expect(share, `wrap ${String(w)}`).toBeGreaterThan(0.25);
      expect(share, `wrap ${String(w)}`).toBeLessThan(0.42);
    }
  });

  it('stage 0: the faster worker comes first in about half of the tasks', () => {
    const share = shareOf(tasksAt(1280), (t) => num(t.params, 'a') < num(t.params, 'b'));
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: one task of every stage in every wording, every shown string verbatim (checked by hand).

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
  const t = generateTask('t_work', seed, target);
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
  // The spec's example (§2.10), and the two triples of stage 0 whose answer is a decimal: «1/4 + 1/6 = 5/12», «12/5 = 2,4»,
  // said in hours and minutes too (L-R54).
  pin(3, 1280, 0, 1, 1280, 75, 'Один насос наполняет бассейн за 10 ч, другой — за 15 ч. За сколько часов они наполнят бассейн вместе?', '6⍽ч', ['За час первый делает 1/10 работы, второй — 1/15.', 'Вместе: 1/10 + 1/15 = 1/6 работы в час.', 'Вся работа — за 6 ч.', 'Ответ: 6⍽ч.']),
  pin(12, 1280, 0, 1, 1280, 75, 'Один насос наполняет бассейн за 4 ч, другой — за 6 ч. За сколько часов они наполнят бассейн вместе?', '2,4⍽ч', ['За час первый делает 1/4 работы, второй — 1/6.', 'Вместе: 1/4 + 1/6 = 5/12 работы в час.', 'Вся работа — за 12/5 = 2,4 ч, то есть 2 ч 24 мин.', 'Ответ: 2,4⍽ч.']),
  pin(40, 1280, 0, 1, 1280, 75, 'Один насос наполняет бассейн за 2 ч, другой — за 3 ч. За сколько часов они наполнят бассейн вместе?', '1,2⍽ч', ['За час первый делает 1/2 работы, второй — 1/3.', 'Вместе: 1/2 + 1/3 = 5/6 работы в час.', 'Вся работа — за 6/5 = 1,2 ч, то есть 1 ч 12 мин.', 'Ответ: 1,2⍽ч.']),
  // One task of every stage in every wording.
  pin(1, 1280, 0, 1, 1280, 75, 'Один насос наполняет бассейн за 3 ч, другой — за 6 ч. За сколько часов они наполнят бассейн вместе?', '2⍽ч', ['За час первый делает 1/3 работы, второй — 1/6.', 'Вместе: 1/3 + 1/6 = 1/2 работы в час.', 'Вся работа — за 2 ч.', 'Ответ: 2⍽ч.']),
  pin(2, 1280, 0, 2, 1280, 75, 'Первый трактор вспахивает поле за 20 ч, второй — за 30 ч. За сколько часов они вспашут поле, если будут работать вместе?', '12⍽ч', ['За час первый делает 1/20 работы, второй — 1/30.', 'Вместе: 1/20 + 1/30 = 1/12 работы в час.', 'Вся работа — за 12 ч.', 'Ответ: 12⍽ч.']),
  pin(5, 1280, 0, 0, 1280, 75, 'Один мастер выполняет заказ за 18 ч, другой — за 9 ч. За сколько часов они выполнят его вместе?', '6⍽ч', ['За час первый делает 1/18 работы, второй — 1/9.', 'Вместе: 1/18 + 1/9 = 1/6 работы в час.', 'Вся работа — за 6 ч.', 'Ответ: 6⍽ч.']),
  pin(1, 1380, 1, 1, 1380, 90, 'Насос накачивает воду в пустой бассейн за 3 ч, а через открытый слив вся вода уходит за 6 ч. Слив забыли закрыть. За сколько часов наполнится бассейн?', '6⍽ч', ['За час насос накачивает 1/3 бассейна, через слив уходит 1/6.', 'За час прибавляется 1/3 − 1/6 = 1/6 бассейна.', 'Бассейн наполнится за 6 ч.', 'Ответ: 6⍽ч.']),
  pin(2, 1380, 1, 2, 1380, 90, 'Насос заполняет водонапорную башню за 2 ч. Посёлок расходует всю воду башни за 6 ч. За сколько часов наполнится пустая башня, если воду всё время расходуют?', '3⍽ч', ['За час насос заполняет 1/2 башни, посёлок расходует 1/6.', 'За час прибавляется 1/2 − 1/6 = 1/3 башни.', 'Башня наполнится за 3 ч.', 'Ответ: 3⍽ч.']),
  pin(5, 1380, 1, 0, 1380, 90, 'Через одну трубу бак наполняется за 9 ч, через другую вся вода вытекает за 12 ч. За сколько часов наполнится пустой бак, если открыть обе трубы?', '36⍽ч', ['За час одна труба наливает 1/9 бака, через другую вытекает 1/12.', 'За час прибавляется 1/9 − 1/12 = 1/36 бака.', 'Бак наполнится за 36 ч.', 'Ответ: 36⍽ч.']),
  pin(1, 1400, 2, 1, 1400, 90, 'Два насоса вместе наполняют бассейн за 2 ч, а первый насос один — за 3 ч. За сколько часов наполнит бассейн один второй насос?', '6⍽ч', ['Вместе за час — 1/2 работы, первый один — 1/3.', 'Второй за час: 1/2 − 1/3 = 1/6.', 'Один он справится за 6 ч.', 'Ответ: 6⍽ч.']),
  pin(2, 1400, 2, 2, 1400, 90, 'Два трактора вместе вспахивают поле за 12 ч. Первый трактор один вспахал бы его за 20 ч. За сколько часов вспашет поле второй трактор один?', '30⍽ч', ['Вместе за час — 1/12 работы, первый один — 1/20.', 'Второй за час: 1/12 − 1/20 = 1/30.', 'Один он справится за 30 ч.', 'Ответ: 30⍽ч.']),
  pin(5, 1400, 2, 0, 1400, 90, 'Вместе два мастера выполняют заказ за 6 ч. Первый один — за 18 ч. За сколько часов выполнит заказ второй?', '9⍽ч', ['Вместе за час — 1/6 работы, первый один — 1/18.', 'Второй за час: 1/6 − 1/18 = 1/9.', 'Один он справится за 9 ч.', 'Ответ: 9⍽ч.']),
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
// The definition: names, lesson and D range verbatim from the spec (§2.10, §2.13, rule 5 of §2.6)

describe('the definition', () => {
  it('t_work', () => {
    expect(DEFS.t_work).toMatchObject({
      id: 't_work',
      exercise: 'problems',
      title: 'совместная работа',
      tipName: 'на совместную работу',
      advice: 'Складывай не часы, а доли работы за один час.',
      lesson: 'joint_work',
      dMin: 1280,
      dMax: 1400,
      source: 'generator',
    });
  });
});
