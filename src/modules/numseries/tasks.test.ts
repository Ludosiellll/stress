import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import { checkAnswer, encodeAnswer } from '../tasks/answer';
import { answerLine } from '../tasks/draft';
import type { TaskItem } from '../tasks/types';
import { explainSeries } from './explain';
import { HELD_OUT_FAMILIES, TRAINING_FAMILIES, type FamilyId } from './families';
import { generateItem, generateTrainingItem, type SeriesItem } from './generate';
import { ALPHABET } from './letters';
import { TRAINING_SERIES_PATTERNS, seriesTask } from './tasks';

const RUNS = { numRuns: 1000 };
/** generateTrainingItem takes up to ~4 ms an item (primes): 1000 of them need more than the root 20 s on a busy machine. */
const SLOW = { timeout: 60_000 };
const SEED = fc.integer({ min: 0, max: 0x7fffffff });
const TARGET = fc.integer({ min: 600, max: 1800 });

/** A term as the user reads it, written apart from the adapter: «−12», «12 500» with a no-break space. */
function shownTerm(family: FamilyId, t: number): string {
  if (family === 'letters') return ALPHABET[t - 1] as string;
  const digits = String(Math.abs(t));
  const body = Math.abs(t) >= 10_000 ? digits.replace(/\B(?=(\d{3})+$)/g, NBSP) : digits;
  return t < 0 ? `−${body}` : body;
}

/** Everything §2.11 and Р17 say about the task of a series item asked for with `targetD`. */
function expectAdapted(task: TaskItem, item: SeriesItem, targetD: number): void {
  const f = item.family;
  expect(task).toMatchObject({
    id: item.id,
    exercise: 'numseries',
    pattern: f,
    seed: item.seed,
    targetD,
    difficulty: item.difficulty,
    column: null,
    baseLimitMs: 40_000,
  });
  expect(task.prompt).toEqual({ kind: 'series', terms: item.shown.map((t) => shownTerm(f, t)), mode: 'next' });
  if (f === 'letters') expect(task.answer).toEqual({ kind: 'letter', position: item.answer });
  else expect(task.answer).toMatchObject({ kind: 'number', value: { n: item.answer, d: 1 }, unitLabel: null });
  expect(task.solution).toEqual(explainSeries(f, item.shown, item.answer));
  expect(task.solution.at(-1)).toBe(answerLine(task.answer));
  for (const mode of ['training', 'mock'] as const) expect(checkAnswer(task.answer, encodeAnswer(task.answer), mode)).toEqual({ result: 'correct' });
  expect(task.params).toEqual({ kind: f, stage: 0, ...Object.fromEntries(item.shown.map((t, i) => [`t${String(i)}`, t])) });
}

describe('TRAINING_SERIES_PATTERNS', () => {
  it('lists the 11 training families and then s_replace: the rating keys of the number series', () => {
    expect(TRAINING_SERIES_PATTERNS).toHaveLength(12);
    expect(TRAINING_SERIES_PATTERNS).toEqual([...TRAINING_FAMILIES, 's_replace']);
    expect(TRAINING_SERIES_PATTERNS.at(-1)).toBe('s_replace');
  });
});

describe('seriesTask', () => {
  for (const f of TRAINING_FAMILIES) {
    it(`${f}: a training item becomes a «next term» task with the item's id, seed and D and the target it was asked for`, SLOW, () => {
      fc.assert(
        fc.property(SEED, TARGET, (seed, targetD) => {
          const item = generateTrainingItem(f, targetD, seed);
          expectAdapted(seriesTask(item, targetD), item, targetD);
        }),
        RUNS,
      );
    });
  }

  it('adapts an item of generateItem (reviews, «Как на тесте») the same way, with the D it was asked for', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TRAINING_FAMILIES), SEED, TARGET, (f, seed, targetD) => {
        const item = generateItem(f, targetD, seed);
        expectAdapted(seriesTask(item, targetD), item, targetD);
      }),
      RUNS,
    );
  });

  it('shows a letter series by its letters and a number series in Russian notation', () => {
    const letters: SeriesItem = { id: 'letters:7', family: 'letters', seed: 7, shown: [1, 3, 5, 7, 9], answer: 11, difficulty: 1000 };
    expect(seriesTask(letters, 900).prompt).toEqual({ kind: 'series', terms: ['А', 'В', 'Д', 'Ж', 'И'], mode: 'next' });
    expect(seriesTask(letters, 900).answer).toEqual({ kind: 'letter', position: 11 });
    const geom: SeriesItem = { id: 'geom:3', family: 'geom', seed: 3, shown: [-20, 100, -500, 2500, -12500], answer: 62500, difficulty: 1300 };
    const task = seriesTask(geom, 1250);
    expect(task.prompt).toEqual({ kind: 'series', terms: ['−20', '100', '−500', '2500', `−12${NBSP}500`], mode: 'next' });
    expect(task.solution).toEqual([`Каждое число получается из предыдущего умножением на −5: −12${NBSP}500 × (−5) = 62${NBSP}500.`, `Ответ: 62${NBSP}500.`]);
    expect(task.targetD).toBe(1250);
  });

  it('leaves the item as it was', () => {
    const item = generateTrainingItem('alt', 1000, 11);
    const copy = structuredClone(item);
    seriesTask(item, 1000);
    expect(item).toEqual(copy);
  });

  it('throws RangeError for an item of a held-out family: it has no explanation and no task', () => {
    for (const f of HELD_OUT_FAMILIES) expect(() => seriesTask(generateItem(f, 1700, 1), 1700)).toThrow(RangeError);
  });
});
