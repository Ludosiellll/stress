/**
 * «Задачи», age (spec §2.10): t_age on the generator test kit (G1–G10), with the references, conditions, D and times
 * written anew from the spec's table, the plausibility rule of L-R43 (a parent 20–40 years older than the child, as
 * the table of stage 1 says), a pinned task for every kind in every wording, and the solution lines the kit cannot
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
import { DEFS } from './age';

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
const fInt = (f: Frac): boolean => f.d === 1n;
const fIn = (f: Frac, lo: number, hi: number): boolean => fInt(f) && f.n >= BigInt(lo) && f.n <= BigInt(hi);

const SECOND = 1000;
const ANY_FORM = JSON.stringify(['integer', 'decimal', 'fraction', 'mixed']);
/** Three wordings for every kind (Р21): wrap 0 is the spec's own, wraps 1 and 2 are written by the definition. */
const WRAPS = 3;

const noun = (one: string, few: string, many: string): Noun => ({ one, few, many });
/** «в 3 раза», «в 5 раз»; «2 возраста сына». */
const TIMES = noun('раз', 'раза', 'раз');
const AGE = noun('возраст', 'возраста', 'возрастов');

const STAGE: Readonly<Record<string, number>> = { sum: 0, elder: 0, ahead: 1, ago: 1, parts: 2 };
const D: Readonly<Record<string, number>> = { sum: 1000, elder: 1100, ahead: 1300, ago: 1300, parts: 1400 };
const T: Readonly<Record<string, number>> = { sum: 45, elder: 45, ahead: 75, ago: 75, parts: 90 };

function byKind<V>(table: Readonly<Record<string, V>>, p: Params): V {
  const kind = str(p, 'kind');
  if (!Object.hasOwn(table, kind)) throw new Error(`no kind ${kind}`);
  return table[kind] as V;
}

/** Stage 1: the years x until (ahead) or since (ago) the elder is k times as old: F ± x = k·(S ± x). */
const yearsAhead = (p: Params): Frac => fDiv(fSub(frac(num(p, 'F')), fMul(frac(num(p, 'k')), frac(num(p, 'S')))), frac(num(p, 'k') - 1));
const yearsAgo = (p: Params): Frac => fDiv(fSub(fMul(frac(num(p, 'k')), frac(num(p, 'S'))), frac(num(p, 'F'))), frac(num(p, 'k') - 1));
/** Stage 2: now the elder is k·d, in y years m·(d + y): k·d + y = m·d + m·y, so d = y·(m − 1)/(k − m). */
const childNow = (p: Params): Frac => fDiv(fMul(frac(num(p, 'y')), frac(num(p, 'm') - 1)), frac(num(p, 'k') - num(p, 'm')));

const AGE_CHECKS: PatternChecks = {
  stages: [
    { stage: 0, target: 1000 },
    { stage: 0, target: 1100 },
    { stage: 1, target: 1300 },
    { stage: 2, target: 1400 },
  ],
  reference: {
    sum: (p) => fSub(fMul(frac(2), frac(num(p, 'b'))), frac(num(p, 'd'))),
    elder: (p) => fDiv(fAdd(frac(num(p, 'S')), frac(num(p, 'd'))), frac(2)),
    ahead: yearsAhead,
    ago: yearsAgo,
    parts: childNow,
  },
  conditions: (item) => {
    const p = item.params;
    const kind = str(p, 'kind');
    need(num(p, 'stage') === byKind(STAGE, p), () => `kind ${kind} at stage ${String(p['stage'])}`);
    const { prompt, answer } = item;
    need(prompt.kind === 'text' && prompt.lines.length === 0 && /Сколько лет|Через сколько лет/.test(prompt.text), () => 'a text prompt that asks about years');
    // Р5: age has no unit label («лет» would give «2 лет»).
    need(answer.kind === 'number' && answer.unitLabel === null && JSON.stringify(answer.forms) === ANY_FORM, () => 'a plain number answer without a unit');
    need(inRange(num(p, 'wrap'), 0, WRAPS - 1), () => `wrap ${String(p['wrap'])}`);
    // No calendar years: «сейчас», «через 5 лет», never a year.
    need(!/\d{4}/.test(prompt.text), () => `a four-digit number in «${prompt.text}»`);
    switch (kind) {
      case 'sum':
        need(inRange(num(p, 'b'), 8, 30) && inRange(num(p, 'd'), 2, 7), () => 'stage 0: b in 8…30, d in 2…7');
        break;
      case 'elder': {
        const [S, d] = [num(p, 'S'), num(p, 'd')];
        need(inRange(d, 2, 7) && fIn(fDiv(frac(S + d), frac(2)), 8, 30), () => 'stage 0: S = 2b − d, b in 8…30, d in 2…7');
        break;
      }
      case 'ahead':
      case 'ago': {
        const [F, S, k] = [num(p, 'F'), num(p, 'S'), num(p, 'k')];
        // The table's rule, and L-R43: a parent 20–40 years older than the child.
        need(inRange(F - S, 20, 40), () => `stage 1: F − S = ${String(F - S)} is outside 20…40`);
        if (kind === 'ahead') {
          need([2, 3].includes(k) && inRange(S, 4, 16) && fIn(yearsAhead(p), 2, 15), () => 'stage 1 ahead: k of 2, 3; S in 4…16; x in 2…15');
        } else {
          const x = yearsAgo(p);
          need([3, 4, 5].includes(k) && fIn(x, 2, 10) && S >= Number(x.n) + 2 && S <= 20, () => 'stage 1 ago: k of 3, 4, 5; x in 2…10; S in x + 2…20');
        }
        break;
      }
      case 'parts': {
        const [k, m, y] = [num(p, 'k'), num(p, 'm'), num(p, 'y')];
        need([2, 3].includes(m) && [3, 4, 5, 7].includes(k) && k > m && inRange(y, 2, 40), () => 'stage 2: m of 2, 3; k of 3, 4, 5, 7; k > m; y in 2…40');
        const d = childNow(p);
        need(fIn(d, 4, 20), () => 'stage 2: the answer d is whole, in 4…20');
        const dn = Number(d.n);
        need(inRange(k * dn, 24, 60), () => `stage 2: the elder's age ${String(k * dn)} is outside 24…60`);
        // L-R43: the gap of a parent and a child, as at stage 1.
        need(inRange((k - 1) * dn, 20, 40), () => `stage 2: the gap ${String((k - 1) * dn)} is outside 20…40`);
        break;
      }
      default:
        throw new Error(`no kind ${kind}`);
    }
  },
  difficulty: (p) => byKind(D, p),
  limitMs: (p) => byKind(T, p) * SECOND,
  wraps: WRAPS,
  nouns: [TIMES, AGE],
  mustSee: {
    'stage 0: a sister of one year': (item) => item.params['kind'] === 'sum' && num(item.params, 'b') - num(item.params, 'd') === 1,
    'stage 0: «21 год» together': (item) => item.params['kind'] === 'elder' && item.params['S'] === 21,
    'stage 1 ahead: twice as old': (item) => item.params['kind'] === 'ahead' && item.params['k'] === 2,
    'stage 1 ahead: three times as old': (item) => item.params['kind'] === 'ahead' && item.params['k'] === 3,
    'stage 1 ago: three times': (item) => item.params['kind'] === 'ago' && item.params['k'] === 3,
    'stage 1 ago: four times': (item) => item.params['kind'] === 'ago' && item.params['k'] === 4,
    'stage 1 ago: five times («в 5 раз»)': (item) => item.params['kind'] === 'ago' && item.params['k'] === 5,
    'stage 1: a gap of 21 years («21 год»)': (item) => ['ahead', 'ago'].includes(String(item.params['kind'])) && num(item.params, 'F') - num(item.params, 'S') === 21,
    'stage 2: m = 2': (item) => item.params['kind'] === 'parts' && item.params['m'] === 2,
    'stage 2: m = 3': (item) => item.params['kind'] === 'parts' && item.params['m'] === 3,
    'stage 2: one part left (k − m = 1)': (item) => item.params['kind'] === 'parts' && num(item.params, 'k') - num(item.params, 'm') === 1,
    'stage 2: k = 7 («в 7 раз»)': (item) => item.params['kind'] === 'parts' && item.params['k'] === 7,
  },
};

describePattern('t_age', AGE_CHECKS);

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
const tasksAt = (target: number): TaskItem[] => SEEDS.map((seed) => generateTask('t_age', seed, target));
const shareOf = (items: readonly TaskItem[], ok: (t: TaskItem) => boolean): number => items.filter(ok).length / items.length;
const value = (item: TaskItem): number => {
  const a = item.answer;
  if (a.kind !== 'number') throw new Error('not a number answer');
  return a.value.n / a.value.d;
};
/** The numbers of a line, in order. */
const numbersIn = (line: string | undefined): number[] => [...String(line).matchAll(/\d+/g)].map((m) => Number(m[0]));

describe('the solution lines the kit does not evaluate (a word inside a side) are true as well', () => {
  it('stage 0, the sum: the younger is b − d, and the sum is b + (b − d)', () => {
    for (const t of tasksAt(1000)) {
      const [b, d, s] = numbersIn(t.solution[0]) as [number, number, number];
      expect(b === num(t.params, 'b') && d === num(t.params, 'd') && s === b - d, t.solution[0]).toBe(true);
      expect(numbersIn(t.solution[1]), t.solution[1]).toEqual([b, s, b + s]);
    }
  });

  it('stage 1: the gap, the child at the moment, and the years from now to it', () => {
    for (const t of tasksAt(1300)) {
      const [F, S, k] = [num(t.params, 'F'), num(t.params, 'S'), num(t.params, 'k')];
      const gap = F - S;
      expect(numbersIn(t.solution[0]), t.solution[0]).toEqual([gap]);
      const child = gap / (k - 1);
      expect(numbersIn(t.solution[1]), t.solution[1]).toEqual(k === 2 ? [2, gap] : [k, k - 1, gap, k - 1, child]);
      const x = value(t);
      const ahead = t.params['kind'] === 'ahead';
      expect(numbersIn(t.solution[2]), t.solution[2]).toEqual(ahead ? [child, S, child, S, x] : [child, S, S, child, x]);
      expect(ahead ? child - S : S - child).toBe(x);
      expect(String(t.solution[2]), t.solution[2]).toMatch(ahead ? /: это через \d+ − \d+ = \d+ (год|года|лет)\.$/ : /: это было \d+ − \d+ = \d+ (год|года|лет) назад\.$/);
    }
  });

  it('stage 2: «… = 1 часть + y» or «… = 2 части + 2 × y» holds for the parts of the task', () => {
    for (const t of tasksAt(1400)) {
      const [k, m, y] = [num(t.params, 'k'), num(t.params, 'm'), num(t.params, 'y')];
      expect(numbersIn(t.solution[0]), t.solution[0]).toEqual([1, k, k - 1]);
      expect(numbersIn(t.solution[1]), t.solution[1]).toEqual(m === 2 ? [y, k - 1, 1, y] : [y, 2, k - 1, 2, 2, y]);
      // (k − 1) parts = (m − 1) parts + (m − 1)·y at the part of the answer.
      expect((k - 1) * value(t)).toBe((m - 1) * value(t) + (m - 1) * y);
    }
  });
});

describe('the variants and wordings come in comparable shares (Р3, Р21)', () => {
  it('stage 1: ahead and ago about half each', () => {
    const share = shareOf(tasksAt(1300), (t) => t.params['kind'] === 'ahead');
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it.each([1000, 1100, 1300, 1400])('at %i each wording in a quarter to two fifths of the tasks', (target) => {
    const items = tasksAt(target);
    for (let w = 0; w < WRAPS; w++) {
      const share = shareOf(items, (t) => t.params['wrap'] === w);
      expect(share, `wrap ${String(w)}`).toBeGreaterThan(0.25);
      expect(share, `wrap ${String(w)}`).toBeLessThan(0.42);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: the spec's own, and one task of every kind in every wording, every shown string verbatim (checked
// by hand: each line recomputed).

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
  const t = generateTask('t_age', seed, target);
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
  // The spec's example (§2.10): the gap 30 is two ages of the son, the son is then 15.
  pin(168, 1300, 'ahead', 0, 1300, 75, 'Отцу 38 лет, сыну 8 лет. Через сколько лет отец будет в 3 раза старше сына?', '7', ['Разница в возрасте всегда 30 лет.', 'Когда отец в 3 раза старше, разница — 2 возраста сына: 30 : 2 = 15 лет.', 'Сыну тогда будет 15, а сейчас 8: это через 15 − 8 = 7 лет.', 'Ответ: 7.']),
  // One task of every kind in every wording.
  pin(1, 1000, 'sum', 0, 1000, 45, 'Брату 17 лет, сестра на 2 года младше. Сколько лет им вместе?', '32', ['Сестре 17 − 2 = 15 лет.', 'Вместе: 17 + 15 = 32.', 'Ответ: 32.']),
  pin(2, 1000, 'sum', 1, 1000, 45, 'Старшей сестре 27 лет, младшая на 4 года моложе. Сколько лет обеим сёстрам вместе?', '50', ['Младшей 27 − 4 = 23 года.', 'Вместе: 27 + 23 = 50.', 'Ответ: 50.']),
  pin(4, 1000, 'sum', 2, 1000, 45, 'Сыну 21 год, а дочь на 6 лет младше. Сколько лет детям вместе?', '36', ['Дочери 21 − 6 = 15 лет.', 'Вместе: 21 + 15 = 36.', 'Ответ: 36.']),
  pin(1, 1100, 'elder', 0, 1100, 45, 'Вместе брату и сестре 32 года, брат на 2 года старше. Сколько лет брату?', '17', ['Без разницы в 2 года было бы поровну: (32 − 2) : 2 = 15.', 'Брату: 15 + 2 = 17.', 'Ответ: 17.']),
  pin(2, 1100, 'elder', 1, 1100, 45, 'Двум сёстрам вместе 50 лет, старшая на 4 года старше младшей. Сколько лет старшей сестре?', '27', ['Без разницы в 4 года было бы поровну: (50 − 4) : 2 = 23.', 'Старшей: 23 + 4 = 27.', 'Ответ: 27.']),
  pin(4, 1100, 'elder', 2, 1100, 45, 'Сыну и дочери вместе 36 лет. Сын старше дочери на 6 лет. Сколько лет сыну?', '21', ['Без разницы в 6 лет было бы поровну: (36 − 6) : 2 = 15.', 'Сыну: 15 + 6 = 21.', 'Ответ: 21.']),
  pin(3, 1300, 'ahead', 0, 1300, 75, 'Отцу 33 года, сыну 13 лет. Через сколько лет отец будет в 2 раза старше сына?', '7', ['Разница в возрасте всегда 20 лет.', 'Когда отец в 2 раза старше, разница равна возрасту сына: 20 лет.', 'Сыну тогда будет 20, а сейчас 13: это через 20 − 13 = 7 лет.', 'Ответ: 7.']),
  pin(7, 1300, 'ahead', 1, 1300, 75, 'Матери 33 года, а дочери 9 лет. Через сколько лет мать будет старше дочери в 3 раза?', '3', ['Разница в возрасте всегда 24 года.', 'Когда мать в 3 раза старше, разница — 2 возраста дочери: 24 : 2 = 12 лет.', 'Дочери тогда будет 12, а сейчас 9: это через 12 − 9 = 3 года.', 'Ответ: 3.']),
  pin(1, 1300, 'ahead', 2, 1300, 75, 'Сейчас дяде 49 лет, а его племяннику 13 лет. Через сколько лет дядя будет в 3 раза старше племянника?', '5', ['Разница в возрасте всегда 36 лет.', 'Когда дядя в 3 раза старше, разница — 2 возраста племянника: 36 : 2 = 18 лет.', 'Племяннику тогда будет 18, а сейчас 13: это через 18 − 13 = 5 лет.', 'Ответ: 5.']),
  pin(8, 1300, 'ago', 0, 1300, 75, 'Отцу 46 лет, сыну 18 лет. Сколько лет назад отец был в 3 раза старше сына?', '4', ['Разница в возрасте всегда 28 лет.', 'Когда отец был в 3 раза старше, разница — 2 возраста сына: 28 : 2 = 14 лет.', 'Сыну тогда было 14, а сейчас 18: это было 18 − 14 = 4 года назад.', 'Ответ: 4.']),
  pin(6, 1300, 'ago', 1, 1300, 75, 'Матери 34 года, а дочери 10 лет. Сколько лет назад мать была старше дочери в 4 раза?', '2', ['Разница в возрасте всегда 24 года.', 'Когда мать была в 4 раза старше, разница — 3 возраста дочери: 24 : 3 = 8 лет.', 'Дочери тогда было 8, а сейчас 10: это было 10 − 8 = 2 года назад.', 'Ответ: 2.']),
  pin(2, 1300, 'ago', 2, 1300, 75, 'Сейчас дяде 35 лет, а его племяннику 11 лет. Сколько лет назад дядя был в 5 раз старше племянника?', '5', ['Разница в возрасте всегда 24 года.', 'Когда дядя был в 5 раз старше, разница — 4 возраста племянника: 24 : 4 = 6 лет.', 'Племяннику тогда было 6, а сейчас 11: это было 11 − 6 = 5 лет назад.', 'Ответ: 5.']),
  pin(2, 1400, 'parts', 0, 1400, 90, 'Мать в 4 раза старше дочери, а через 18 лет будет старше в 2 раза. Сколько лет дочери сейчас?', '9', ['Сейчас дочери 1 часть, матери 4 таких части, разница — 3 части.', 'Через 18 лет разница — это возраст дочери: 3 части = 1 часть + 18.', 'Значит, 2 части — 18 лет, 1 часть — 18 : 2 = 9.', 'Ответ: 9.']),
  pin(6, 1400, 'parts', 1, 1400, 90, 'Отец сейчас в 3 раза старше сына. Через 16 лет он будет старше сына в 2 раза. Сколько лет сыну сейчас?', '16', ['Сейчас сыну 1 часть, отцу 3 таких части, разница — 2 части.', 'Через 16 лет разница — это возраст сына: 2 части = 1 часть + 16.', 'Значит, 1 часть — 16 лет.', 'Ответ: 16.']),
  pin(1, 1400, 'parts', 2, 1400, 90, 'Сейчас дядя в 3 раза старше племянника, а через 12 лет будет старше его в 2 раза. Сколько лет племяннику сейчас?', '12', ['Сейчас племяннику 1 часть, дяде 3 таких части, разница — 2 части.', 'Через 12 лет разница — это возраст племянника: 2 части = 1 часть + 12.', 'Значит, 1 часть — 12 лет.', 'Ответ: 12.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('seed %i at targetD %i', (seed, target, want) => {
    expect(pinned(seed, target)).toEqual(want);
  });

  it('pins every kind in each of its wordings', () => {
    const got = PINS.map(([, , p]) => `${p.kind}:${String(p.wrap)}`);
    const want = Object.keys(AGE_CHECKS.reference).flatMap((kind) => Array.from({ length: WRAPS }, (_, w) => `${kind}:${String(w)}`));
    expect([...new Set(got)].sort()).toEqual(want.sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('the definition', () => {
  it('t_age', () => {
    expect(DEFS.t_age).toMatchObject({
      id: 't_age',
      exercise: 'problems',
      title: 'задачи на возраст',
      tipName: 'на возраст',
      advice: 'Разница в возрасте не меняется — начни с неё.',
      lesson: null,
      dMin: 1000,
      dMax: 1400,
      source: 'generator',
    });
  });
});
