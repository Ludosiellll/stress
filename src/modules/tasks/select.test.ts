import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRng, deriveSeed, type Rng } from '../../engine/rng';
import { selectCandidate as seriesSelectCandidate } from '../numseries/generate';
import { numberAnswer, textPrompt } from './draft';
import { rat } from './rational';
import { PATTERNS } from './registry';
import { D_TOLERANCE, TASK_WINDOW, generateFrom, generateTask, selectCandidate } from './select';
import type { PatternDef, TaskDraft, TaskItem } from './types';

const RUNS = { numRuns: 1000 };

/** A draft of difficulty `difficulty`; params keep the first draw of the attempt's rng. */
function draft(difficulty: number, first: number): TaskDraft {
  return {
    difficulty,
    prompt: textPrompt('', ['2 + 2']),
    answer: numberAnswer(rat(4)),
    solution: ['Два и два — четыре.', 'Ответ: 4.'],
    column: null,
    baseLimitMs: 20_000,
    params: { kind: 'sum', stage: 0, first },
  };
}

function fakeDef(build: PatternDef['build'], source: PatternDef['source'] = 'generator'): PatternDef {
  return {
    id: 'm_addsub',
    exercise: 'mental',
    title: 'сложение и вычитание',
    tipName: 'на сложение и вычитание',
    advice: 'Считай по разрядам.',
    lesson: null,
    dMin: 600,
    dMax: 1990,
    source,
    build,
  };
}

/** A stateless fake: 30 % of the attempts are rejected, the rest take D 600…1990 from the attempt's first draw. */
function roll(rng: Rng): TaskDraft | null {
  const x = rng.next();
  return x < 0.3 ? null : draft(10 * Math.floor(x * 200), x);
}

/** A fake whose attempt i has D table[i] (rejected when missing); it counts the attempts it was asked for. */
function tableDef(table: Readonly<Record<number, number>>): { def: PatternDef; calls: () => number } {
  let n = 0;
  const def = fakeDef((rng) => {
    const d = table[n];
    n += 1;
    return d === undefined ? null : draft(d, rng.next());
  });
  return { def, calls: () => n };
}

const attemptRng = (seed: number, i: number): Rng => createRng(deriveSeed(seed, 'attempt:' + String(i)));

/**
 * The attempt the selection must take, written apart from selectCandidate: among the first 200 attempts the first with
 * D in [targetD − 150; targetD + 50], else the closest accepted one (the earliest on ties); with none accepted there, the
 * first accepted one of attempts 200…1999.
 */
function expectedAttempt(build: (rng: Rng) => TaskDraft | null, seed: number, targetD: number): number {
  const first = Array.from({ length: 200 }, (_, i) => build(attemptRng(seed, i))?.difficulty ?? null);
  const inWindow = first.findIndex((d) => d !== null && d >= targetD - 150 && d <= targetD + 50);
  if (inWindow >= 0) return inWindow;
  const gaps = first.map((d) => (d === null ? Infinity : Math.abs(d - targetD)));
  const best = Math.min(...gaps);
  if (best < Infinity) return gaps.indexOf(best);
  for (let i = 200; i < 2000; i++) if (build(attemptRng(seed, i)) !== null) return i;
  throw new Error('no accepted attempt');
}

const TASK_KEYS = ['answer', 'baseLimitMs', 'column', 'difficulty', 'exercise', 'id', 'params', 'pattern', 'prompt', 'seed', 'solution', 'targetD'];

type Outcome = { item: TaskItem } | { error: string };
function outcome(run: () => TaskItem): Outcome {
  try {
    return { item: run() };
  } catch (e) {
    return { error: String(e) };
  }
}

describe('TASK_WINDOW', () => {
  it('takes a task from 150 below the target to 50 above it (spec §2.2)', () => {
    expect(TASK_WINDOW).toEqual({ below: 150, above: 50 });
  });
});

describe('selectCandidate', () => {
  it('is the very function numseries/generate exports', () => {
    expect(seriesSelectCandidate).toBe(selectCandidate);
  });

  it('keeps the 0.3.0 default window of 150 either side', () => {
    expect(D_TOLERANCE).toBe(150);
    const d = [1300, 1151, 1150];
    expect(selectCandidate((i) => ({ attempt: i, difficulty: d[i] ?? 1000 }), 1000)).toEqual({ attempt: 2, difficulty: 1150 });
  });
});

describe('generateFrom', () => {
  it('gives equal tasks for the same pattern, seed and target', () => {
    const def = fakeDef(roll);
    expect(generateFrom(def, 42, 1000)).toEqual(generateFrom(def, 42, 1000));
  });

  it('builds attempt 0 from createRng(deriveSeed(seed, «attempt:0»))', () => {
    const def = fakeDef((rng) => draft(1000, rng.next()));
    expect(generateFrom(def, 42, 1000).params['first']).toBe(attemptRng(42, 0).next());
    expect(generateFrom(def, 7, 1000).params['first']).toBe(attemptRng(7, 0).next());
  });

  it('fills the task fields: id is pattern:seed, then exercise, pattern, seed and targetD; the rest is the draft', () => {
    const item = generateFrom(fakeDef((rng) => draft(1030, rng.next())), 42, 1000);
    expect(Object.keys(item).sort()).toEqual(TASK_KEYS);
    expect(item).toEqual({
      ...draft(1030, attemptRng(42, 0).next()),
      id: 'm_addsub:42',
      exercise: 'mental',
      pattern: 'm_addsub',
      seed: 42,
      targetD: 1000,
    });
  });

  it('skips rejected candidates and takes the first with D in [targetD − 150; targetD + 50], both ends included', () => {
    // 1051 is above 1000 + 50, attempt 1 is rejected, 849 is below 1000 − 150.
    const run = tableDef({ 0: 1051, 2: 849, 3: 1050, 4: 1000 });
    expect(generateFrom(run.def, 1, 1000).difficulty).toBe(1050);
    expect(run.calls()).toBe(4);
    const low = tableDef({ 0: 850, 1: 1000 });
    expect(generateFrom(low.def, 1, 1000).difficulty).toBe(850);
    expect(low.calls()).toBe(1);
  });

  it('otherwise takes the closest of the first 200 attempts, the earliest on ties', () => {
    const run = tableDef({ 0: 1300, 5: 760, 9: 1240, 150: 1251, 250: 1000 });
    const item = generateFrom(run.def, 1, 1000);
    expect(item.difficulty).toBe(760);
    expect(item.params['first']).toBe(attemptRng(1, 5).next());
    expect(run.calls()).toBe(200);
  });

  it('after 200 attempts with nothing accepted, takes the next accepted one; after 2000, throws', () => {
    const late = tableDef({ 500: 2000, 501: 1000 });
    expect(generateFrom(late.def, 1, 1000).difficulty).toBe(2000);
    expect(late.calls()).toBe(501);
    const never = tableDef({ 2000: 1000 });
    expect(() => generateFrom(never.def, 1, 1000)).toThrow(Error);
    expect(never.calls()).toBe(2000);
  });

  it('takes the attempt the selection rule names (property)', () => {
    const def = fakeDef(roll);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), fc.integer({ min: 0, max: 3000 }), (seed, targetD) => {
        const i = expectedAttempt(roll, seed, targetD);
        const item = generateFrom(def, seed, targetD);
        expect(item.params['first']).toBe(attemptRng(seed, i).next());
        expect(item.difficulty).toBe(roll(attemptRng(seed, i))?.difficulty);
        expect(item.id).toBe(`m_addsub:${String(seed)}`);
        expect(item.targetD).toBe(targetD);
      }),
      RUNS,
    );
  });

  it('rejects a bank pattern, a target that is not finite and a seed that is not a 32-bit unsigned integer', () => {
    expect(() => generateFrom(fakeDef(null, 'bank'), 1, 1000)).toThrow(RangeError);
    const run = tableDef({ 0: 1000 });
    for (const targetD of [Number.NaN, Infinity, -Infinity]) expect(() => generateFrom(run.def, 1, targetD)).toThrow(RangeError);
    for (const seed of [-1, 1.5, 2 ** 32, Number.NaN]) expect(() => generateFrom(run.def, seed, 1000)).toThrow(RangeError);
    expect(run.calls()).toBe(0);
    expect(generateFrom(run.def, 0, 1000).seed).toBe(0);
    expect(generateFrom(fakeDef(roll), 0xffffffff, 1000).id).toBe('m_addsub:4294967295');
  });
});

describe('generateTask', () => {
  it('has no generator for a number-series family or a bank pattern (Р9)', () => {
    expect(() => generateTask('arith', 1, 1000)).toThrow(RangeError);
    expect(() => generateTask('powstep', 1, 1000)).toThrow(RangeError);
    expect(() => generateTask('v_antonym', 1, 1000)).toThrow(RangeError);
    expect(() => generateTask('k_fact', 1, 1000)).toThrow(RangeError);
  });

  it('rejects a target that is not finite', () => {
    expect(() => generateTask('m_addsub', 1, Number.NaN)).toThrow(RangeError);
  });

  it('is generateFrom on the registry definition of the pattern', () => {
    for (const def of Object.values(PATTERNS).filter((d) => d.source === 'generator')) {
      expect(outcome(() => generateTask(def.id, 7, 1000))).toEqual(outcome(() => generateFrom(def, 7, 1000)));
    }
  });
});
