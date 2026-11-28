import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BlockRow } from '../data/rows';
import { MOCK_E2E_SLOTS, MOCK_GOAL, MOCK_GROUPS, MOCK_SLOTS, mockLevelOf, type MockGroup } from '../engine/mockPlan';
import { hashString } from '../engine/rng';
import { buildMock } from '../modules/mock/compose';
import { checkAnswer, encodeAnswer } from '../modules/tasks/answer';
import type { TaskItem } from '../modules/tasks/types';
import { setActiveBanks } from '../modules/verbal/source';
import { mockAnswers as answersOf, wrongGiven, type MockKind as Kind } from '../testing/sessionPlayers';
import { FIXTURE_BANKS } from '../../tests/fixtures/banks';
import { mockParams, mockResult, mockRows, mockSlotsOf, mockSummary, previousMock, repairMockAnswers, repairUsedMs, storedMocks, type MockResultModel } from './mockResult';
import type { MockAnswer } from './steps';

/** The fifty tasks of the first test and the twelve of the e2e scale (banks of the fixtures). */
let TASKS: TaskItem[] = [];
let E2E: TaskItem[] = [];

beforeAll(() => {
  setActiveBanks(FIXTURE_BANKS);
  const o = { lastShown: () => new Map<number, string>(), flagged: [] };
  TASKS = buildMock(hashString('mock:1'), o);
  E2E = buildMock(hashString('mock:1'), { ...o, slots: MOCK_E2E_SLOTS });
});
afterAll(() => {
  setActiveBanks(null);
});

const AT = '2026-11-27T10:00:00';
const LIMIT = 900_000;

/** The group of place n. */
const groupOf = (n: number): MockGroup => (MOCK_SLOTS[n - 1] as (typeof MOCK_SLOTS)[number]).group;
/** Indices (from zero) of the places of a group among the fifty. */
const indicesOf = (g: MockGroup): number[] => MOCK_SLOTS.filter((s) => s.group === g).map((s) => s.slot - 1);

const result = (kinds: (i: number) => Kind, over: Partial<Parameters<typeof mockResult>[0]> = {}, timeMs?: (i: number) => number): MockResultModel =>
  mockResult({ items: TASKS, answers: answersOf(TASKS, kinds, timeMs), usedMs: 600_000, limitMs: LIMIT, previous: null, at: AT, ...over });

/** Answers group by group: `by[g]` right, then `wrong[g]` wrong, the rest of the group without an answer. */
function byGroup(right: Partial<Record<MockGroup, number>>, wrong: Partial<Record<MockGroup, number>> = {}): (i: number) => Kind {
  return (i) => {
    const g = groupOf(i + 1);
    const k = indicesOf(g).indexOf(i);
    const r = right[g] ?? 0;
    if (k < r) return 'right';
    return k < r + (wrong[g] ?? indicesOf(g).length - r) ? 'wrong' : 'none';
  };
}

describe('mockResult: the score and the level (spec §5.4)', () => {
  it('the score is the number of right answers by checkAnswer in «mock»; a wrong answer takes nothing off', () => {
    expect(result(() => 'right')).toMatchObject({ score: 50, total: 50, answered: 50, wrong: 0, unanswered: 0, level: 5, short: null });
    expect(result(() => 'wrong')).toMatchObject({ score: 0, total: 50, answered: 50, wrong: 50, unanswered: 0, level: 1, short: 25 });
    const m = result((i) => (i < 27 ? 'right' : i < 40 ? 'wrong' : 'none'));
    expect(m).toMatchObject({ score: 27, answered: 40, wrong: 13, unanswered: 10, level: 4, short: null });
    expect(m.items.map((r) => r.correct)).toEqual(TASKS.map((t, i) => i < 27 && checkAnswer(t.answer, encodeAnswer(t.answer), 'mock').result === 'correct'));
  });

  it('answers the training would have answered with a hint count as right: exact, thousands, the notation; an unreadable one is wrong', () => {
    const p25 = TASKS[24] as TaskItem;
    const s45 = TASKS[44] as TaskItem;
    expect(checkAnswer(p25.answer, '3.836', 'training')).toEqual({ result: 'hint', hint: 'thousands' });
    expect(checkAnswer(s45.answer, '0,0714', 'training')).toEqual({ result: 'hint', hint: 'exact' });
    expect(checkAnswer(s45.answer, '0 1/14', 'training')).toEqual({ result: 'hint', hint: 'form_fraction' });
    // «round»: a task that asks hundredths, typed with three places.
    const round: TaskItem = { ...(TASKS[9] as TaskItem), answer: { kind: 'number', value: { n: 1234, d: 100 }, forms: ['integer', 'decimal'], reduced: false, display: 'decimal', places: 2, unitLabel: null } };
    expect(checkAnswer(round.answer, '12,344', 'training')).toEqual({ result: 'hint', hint: 'round' });
    const items = TASKS.map((t, i) => (i === 9 ? round : t));
    const given: Record<number, string> = { 9: '12,344', 24: '3.836', 44: '0,0714', 14: 'три десятых' };
    const answers = items.map((t, i): MockAnswer => ({ itemId: t.id, given: given[i] ?? null, timeMs: 5000, visits: 1 }));
    const m = mockResult({ items, answers, usedMs: 300_000, limitMs: LIMIT, previous: null, at: AT });
    expect(m.items.filter((r) => r.correct).map((r) => r.slot)).toEqual([10, 25, 45]);
    // «три десятых» does not read: answered, and wrong.
    expect(m).toMatchObject({ score: 3, answered: 4, wrong: 1 });
    const s = mockResult({ items, answers: answers.map((a, i) => (i === 44 ? { ...a, given: '0 1/14' } : a)), usedMs: 300_000, limitMs: LIMIT, previous: null, at: AT });
    expect(s.items[44]?.correct).toBe(true);
  });

  it('an answer of spaces only is no answer', () => {
    const answers = answersOf(TASKS, () => 'right').map((a, i) => (i < 3 ? { ...a, given: i === 0 ? '' : '  ' } : a));
    const m = mockResult({ items: TASKS, answers, usedMs: 1, limitMs: LIMIT, previous: null, at: AT });
    expect(m).toMatchObject({ score: 47, answered: 47, unanswered: 3, wrong: 0 });
    expect(m.items.slice(0, 3).map((r) => r.given)).toEqual([null, null, null]);
  });

  it('the level is mockLevelOf(score, total) and the goal MOCK_GOAL: «до цели не хватает» what the level needs', () => {
    for (let score = 0; score <= 50; score++) {
      const m = result((i) => (i < score ? 'right' : 'wrong'));
      expect(m.level).toBe(mockLevelOf(score, 50));
      expect(m.short).toBe(score >= MOCK_GOAL ? null : MOCK_GOAL - score);
    }
  });

  it('under the e2e scale: the twelve places, the level of round(score · 50 / total), the goal on that scale', () => {
    const run = (score: number): MockResultModel => mockResult({ items: E2E, answers: answersOf(E2E, (i) => (i < score ? 'right' : 'none')), usedMs: 1000, limitMs: 60_000, previous: null, at: AT });
    expect(run(12)).toMatchObject({ score: 12, total: 12, level: 5, short: null });
    // round(6 · 50 / 12) = 25: «выше среднего», the goal reached; 5 → 21: «средний», one short.
    expect(run(6)).toMatchObject({ level: 4, short: null });
    expect(run(5)).toMatchObject({ level: 3, short: 1 });
    expect(run(0)).toMatchObject({ level: 1, short: 6 });
    expect(run(3).items.map((r) => r.slot)).toEqual(MOCK_E2E_SLOTS);
  });

  it('keeps the previous score and the date; the time used is at most the limit', () => {
    const prev = { score: 24, at: '2026-11-20T10:00:00' };
    expect(result(() => 'right', { previous: prev, usedMs: 912_000 })).toMatchObject({ previous: prev, at: AT, usedMs: LIMIT, limitMs: LIMIT });
    expect(result(() => 'right', { usedMs: 123_456 }).usedMs).toBe(123_456);
  });

  it('is a RangeError for answers that are not those of the tasks, a test of another size, a bad time or limit', () => {
    const ok = answersOf(TASKS, () => 'right');
    const run = (o: Partial<Parameters<typeof mockResult>[0]>) => () => mockResult({ items: TASKS, answers: ok, usedMs: 1, limitMs: LIMIT, previous: null, at: AT, ...o });
    expect(run({ answers: ok.slice(1) })).toThrow(RangeError);
    expect(run({ answers: [...ok.slice(1), ok[0] as MockAnswer] })).toThrow(RangeError);
    expect(run({ items: TASKS.slice(0, 20), answers: ok.slice(0, 20) })).toThrow(RangeError);
    for (const usedMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(run({ usedMs })).toThrow(RangeError);
    for (const limitMs of [0, Number.NaN]) expect(run({ limitMs })).toThrow(RangeError);
  });

  it('the places of a test by its size: the fifty, or the twelve of the e2e scale', () => {
    expect(mockSlotsOf(50)).toEqual(MOCK_SLOTS.map((s) => s.slot));
    expect(mockSlotsOf(12)).toEqual(MOCK_E2E_SLOTS);
    expect(() => mockSlotsOf(13)).toThrow(RangeError);
  });
});

describe('repairMockAnswers (U-R44 a)', () => {
  it('a time that is not a finite number or below 0 becomes 0, one above the limit the limit, visits that are not a number ≥ 0 become 0', () => {
    const fine = answersOf(TASKS, () => 'right', () => 5000);
    expect(repairMockAnswers(fine, LIMIT)).toEqual({ answers: fine, repairs: [] });
    const bad = fine.map((a, i) => (i === 0 ? { ...a, timeMs: Number.NaN } : i === 1 ? { ...a, timeMs: -1 } : i === 2 ? { ...a, timeMs: LIMIT + 1 } : i === 3 ? { ...a, visits: Number.POSITIVE_INFINITY } : i === 4 ? { ...a, visits: -2 } : a));
    const { answers, repairs } = repairMockAnswers(bad, LIMIT);
    expect(answers.slice(0, 6).map((a) => [a.timeMs, a.visits])).toEqual([
      [0, 1],
      [0, 1],
      [LIMIT, 1],
      [5000, 0],
      [5000, 0],
      [5000, 1],
    ]);
    expect(answers.slice(5)).toEqual(fine.slice(5));
    expect(repairs).toEqual([
      `${TASKS[0]?.id ?? ''}: timeMs NaN → 0`,
      `${TASKS[1]?.id ?? ''}: timeMs -1 → 0`,
      `${TASKS[2]?.id ?? ''}: timeMs 900001 → 900000`,
      `${TASKS[3]?.id ?? ''}: visits Infinity → 0`,
      `${TASKS[4]?.id ?? ''}: visits -2 → 0`,
    ]);
  });
});

describe('repairUsedMs (U-R44 a, U-R48)', () => {
  it('a time used that is a number ≥ 0 stays, without a repair line', () => {
    const answers = answersOf(TASKS, () => 'right', () => 5000);
    expect(repairUsedMs(0, answers, LIMIT)).toEqual({ usedMs: 0, repair: null });
    expect(repairUsedMs(123_456, answers, LIMIT)).toEqual({ usedMs: 123_456, repair: null });
  });

  it('one that is not a finite number, or below 0, is the sum of the times per task, at most the limit, with a line', () => {
    const answers = answersOf(TASKS, () => 'right', () => 5000);
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(repairUsedMs(bad, answers, LIMIT)).toEqual({ usedMs: 250_000, repair: `usedMs ${String(bad)} → 250000` });
    }
    const slow = answersOf(TASKS, () => 'right', () => 30_000);
    expect(repairUsedMs(-5, slow, LIMIT)).toEqual({ usedMs: LIMIT, repair: `usedMs -5 → ${String(LIMIT)}` });
  });
});

describe('mockResult: the groups (spec §5.5, «Строки по видам»)', () => {
  it('counts each group in the order of «Итого»: right, tasks, answered', () => {
    const m = result(byGroup({ problems: 9, words: 13, proverbs: 2 }, { problems: 3, proverbs: 1 }));
    expect(m.groups.map((g) => g.group)).toEqual(MOCK_GROUPS);
    expect(m.groups[0]).toEqual({ group: 'problems', correct: 9, total: 14, answered: 12 });
    expect(m.groups[1]).toEqual({ group: 'words', correct: 13, total: 13, answered: 13 });
    expect(m.groups[2]).toEqual({ group: 'proverbs', correct: 2, total: 6, answered: 3 });
    expect(m.groups.reduce((s, g) => s + g.total, 0)).toBe(50);
    // Under the e2e scale only the groups of its places, in the same order.
    const e = mockResult({ items: E2E, answers: answersOf(E2E, () => 'right'), usedMs: 1, limitMs: 60_000, previous: null, at: AT });
    expect(e.groups.map((g) => [g.group, g.total])).toEqual([
      ['problems', 2],
      ['words', 2],
      ['proverbs', 1],
      ['inference', 2],
      ['series', 2],
      ['details', 1],
      ['knowledge', 2],
    ]);
  });

  it('«Получается»: at most two groups with a share of 0,7 and more, the highest first, equal shares in the order of «Итого»', () => {
    // words 13/13, series 5/5, details 3/4, knowledge 3/3; problems 10/14 = 0,71.
    const m = result(byGroup({ words: 13, series: 5, details: 3, knowledge: 3, problems: 10, proverbs: 3, inference: 2 }));
    expect(m.good).toEqual(['words', 'series']);
    expect(result(byGroup({ details: 3, problems: 10, words: 6, proverbs: 3, inference: 2, series: 2, knowledge: 1 })).good).toEqual(['details', 'problems']);
    // Just above 0,7 is in (10 of 14), just below is not (9 of 14).
    expect(result(byGroup({ problems: 9, series: 4, inference: 3, words: 6, proverbs: 3, details: 2, knowledge: 1 })).good).toEqual(['series']);
    expect(result(byGroup({ problems: 9, series: 3, words: 6, proverbs: 3, inference: 3, details: 2, knowledge: 1 })).good).toEqual([]);
  });

  it('«Стоит подтянуть»: at most two groups with a share of 0,4 and less where half or more got an answer, the lowest first', () => {
    // problems 2/14 all answered, proverbs 0/6 with 3 answered, details 1/4 with 1 answered (below half): not that one.
    const m = result(byGroup({ problems: 2, proverbs: 0, details: 1, words: 7, series: 3, inference: 3, knowledge: 2 }, { proverbs: 3, details: 0 }));
    expect(m.weak).toEqual(['proverbs', 'problems']);
    // Equal shares: the order of «Итого».
    expect(result(byGroup({ problems: 0, words: 0, series: 3, proverbs: 3, inference: 3, details: 2, knowledge: 2 })).weak).toEqual(['problems', 'words']);
    // 0,4 exactly is in (series 2/5).
    expect(result(byGroup({ series: 2, problems: 7, words: 7, proverbs: 3, inference: 3, details: 2, knowledge: 2 })).weak).toEqual(['series']);
    // No group is ever in both lists.
    for (let k = 0; k < 50; k++) {
      const m2 = result((i) => (((i * 7 + k) % 5) < 2 ? 'right' : (i + k) % 3 === 0 ? 'none' : 'wrong'));
      expect(m2.good.filter((g) => m2.weak.includes(g))).toEqual([]);
    }
  });

  it('«Без ответа»: the group with the most tasks left without an answer when it has three or more; equal counts in the order of «Итого»', () => {
    expect(result(byGroup({ problems: 9, words: 10 }, { problems: 0, words: 3, proverbs: 6, inference: 5, series: 5, details: 4, knowledge: 3 })).blank).toBe('problems');
    expect(result(byGroup({ problems: 12, words: 10 }, { problems: 0, words: 0, proverbs: 6, inference: 5, series: 5, details: 4, knowledge: 3 })).blank).toBe('words');
    expect(result(byGroup({ problems: 11, words: 10 }, { problems: 0, words: 0, proverbs: 6, inference: 5, series: 5, details: 4, knowledge: 3 })).blank).toBe('problems');
    expect(result(byGroup({ problems: 12, words: 11 }, { problems: 0, words: 0, proverbs: 6, inference: 5, series: 5, details: 4, knowledge: 3 })).blank).toBeNull();
  });
});

describe('mockResult: the tips (spec §5.5, «Советы по темпу»)', () => {
  const tips = (kinds: (i: number) => Kind, over: Partial<Parameters<typeof mockResult>[0]> = {}, timeMs?: (i: number) => number) => result(kinds, over, timeMs).tips;

  it('1: eight tasks and more without an answer', () => {
    expect(tips((i) => (i >= 42 ? 'none' : 'right'))).toContain(1);
    expect(tips((i) => (i >= 43 ? 'none' : 'right'))).not.toContain(1);
  });

  it('2: more than 90 s on one task', () => {
    // «Темп хороший» never stands next to the long task (U-R44 b): the other spare tip.
    expect(tips(() => 'right', {}, (i) => (i === 5 ? 90_001 : 5000))).toEqual([2, 8]);
    expect(tips(() => 'right', {}, (i) => (i === 5 ? 90_000 : 5000))).toEqual([7, 8]);
  });

  it('3: three and more tasks of «слова», «пословицы», «общие вопросы» without an answer', () => {
    // Places 2 (слова), 21 (пословицы, two of five), 23 (общие вопросы): every one with options, so 5 holds too.
    expect(tips((i) => ([1, 20, 22].includes(i) ? 'none' : 'right'))).toEqual([3, 5]);
    expect(tips((i) => ([1, 20].includes(i) ? 'none' : 'right'))).toEqual([5, 7]);
  });

  it('4: wrong answers 30 % and more of those answered, and less than 12 s on an answered task on average', () => {
    const hasty = (i: number): Kind => (i % 10 < 3 ? 'wrong' : 'right');
    // «Темп хороший» never stands next to «Ты торопишься» (U-R44 b): the other spare tip.
    expect(tips(hasty, { usedMs: 890_000 }, () => 11_999)).toEqual([4, 8]);
    // Every answer wrong at 10 s: «Низкий», and no «Темп хороший».
    expect(tips(() => 'wrong', { usedMs: 890_000 }, () => 10_000)).toEqual([4, 8]);
    expect(tips(hasty, { usedMs: 890_000 }, () => 12_000)).toEqual([7, 8]);
    expect(tips((i) => (i % 10 < 2 ? 'wrong' : 'right'), { usedMs: 890_000 }, () => 5000)).toEqual([7, 8]);
    // Nothing answered: no rule 4.
    expect(tips(() => 'none', {}, () => 0)).not.toContain(4);
  });

  it('5: a task with options left without an answer', () => {
    // Place 1: four options.
    expect(tips((i) => (i === 0 ? 'none' : 'right'))).toEqual([5, 7]);
    // Place 10: a number.
    expect(tips((i) => (i === 9 ? 'none' : 'right'))).toEqual([7, 8]);
  });

  it('6: finished with two minutes and more left and five wrong answers and more', () => {
    const five = (i: number): Kind => (i < 5 ? 'wrong' : 'right');
    expect(tips(five, { usedMs: 780_000 }, () => 15_000)).toEqual([6, 7]);
    expect(tips(five, { usedMs: 780_001 }, () => 15_000)).toEqual([7, 8]);
    expect(tips((i) => (i < 4 ? 'wrong' : 'right'), { usedMs: 100_000 }, () => 15_000)).toEqual([7, 8]);
  });

  it('the rules in their order, the first three that hold', () => {
    // 1, 2, 3, 5 and 6 hold: 1, 2, 3.
    const m = tips((i) => (i < 5 ? 'wrong' : i >= 40 || i === 20 || i === 22 ? 'none' : 'right'), { usedMs: 300_000 }, (i) => (i === 6 ? 100_000 : 2000));
    expect(m).toEqual([1, 2, 3]);
  });

  it('fewer than two: the spare tips — «Темп хороший» with at most three left without an answer and neither the hurry nor the long task, «Считай на бумаге» otherwise and as the second', () => {
    expect(tips(() => 'right')).toEqual([7, 8]);
    // Three numbers left: still «Темп хороший».
    expect(tips((i) => ([9, 11, 14].includes(i) ? 'none' : 'right'))).toEqual([7, 8]);
    // One rule and four numbers left: «Считай на бумаге».
    expect(tips((i) => ([9, 11, 14, 17].includes(i) ? 'none' : 'right'), {}, (i) => (i === 0 ? 95_000 : 5000))).toEqual([2, 8]);
    // No rule and four numbers left: «Считай на бумаге», then 1 «Не задерживайся» (the one true tip left).
    expect(tips((i) => ([9, 11, 14, 17].includes(i) ? 'none' : 'right'))).toEqual([8, 1]);
  });

  it('«Темп хороший» never next to the hurry tip (4) or the long-task tip (2) (U-R44 b)', () => {
    for (let k = 0; k < 300; k++) {
      const t = tips(
        (i) => (((i * 7 + k * 3) % 10) < (k % 6) ? 'wrong' : ((i + k) * 11) % 13 < 1 ? 'none' : 'right'),
        { usedMs: 200_000 + ((k * 53_000) % 700_000) },
        (i) => (i === k % 50 && k % 4 === 0 ? 91_000 : 4000 + ((i * k) % 13) * 1000),
      );
      if (t.includes(2) || t.includes(4)) expect(t, String(k)).not.toContain(7);
    }
  });

  it('always two or three', () => {
    for (let k = 0; k < 200; k++) {
      const n = tips(
        (i) => (((i * 13 + k * 7) % 11) < 4 ? 'wrong' : ((i + k) * 5) % 9 < 2 ? 'none' : 'right'),
        { usedMs: (k * 37_000) % 900_000 },
        (i) => ((i * k) % 17) * 6000,
      ).length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(3);
    }
  });
});

describe('mockResult: the mistakes (spec §5.5, §8.8)', () => {
  it('the wrong answers by their numbers first, then the tasks without an answer', () => {
    const m = result((i) => ([3, 30, 41].includes(i) ? 'wrong' : [0, 17, 44].includes(i) ? 'none' : 'right'));
    expect(m.mistakes.map((r) => [r.slot, r.given === null])).toEqual([
      [4, false],
      [31, false],
      [42, false],
      [1, true],
      [18, true],
      [45, true],
    ]);
  });
});

describe('the stored test (spec §5.6)', () => {
  const block = (id: string, startedAt: string, summary: unknown, module: BlockRow['module'] = 'mock'): BlockRow => ({
    id,
    sessionId: 's',
    module,
    lBefore: 0,
    lAfter: 0,
    score: 0.5,
    flags: [],
    startedAt,
    paramsJson: '{}',
    summaryJson: JSON.stringify(summary),
  });

  it('paramsJson: the number of tasks, the limit and per place its kind, seed, target and the order of its options', () => {
    const p = mockParams(TASKS, LIMIT);
    expect(p.items).toBe(50);
    expect(p.limitMs).toBe(LIMIT);
    expect(p.slots).toHaveLength(50);
    const first = TASKS[0] as TaskItem;
    expect(first.prompt.kind).toBe('choice');
    expect(p.slots[0]).toEqual({ slot: 1, pattern: first.pattern, seed: first.seed, targetD: first.targetD, order: first.prompt.kind === 'choice' ? [...first.prompt.order] : null });
    expect(p.slots[9]).toMatchObject({ slot: 10, order: null });
    expect(mockParams(E2E, 60_000).slots.map((s) => s.slot)).toEqual(MOCK_E2E_SLOTS);
  });

  it('summaryJson: the score, the groups, the tips by number, the places «вместо фигур» and every task', () => {
    const m = result((i) => (i < 27 ? 'right' : i < 40 ? 'wrong' : 'none'), { usedMs: 812_345 }, (i) => 1000 + i);
    const s = mockSummary(m);
    expect(s).toMatchObject({ score: 27, total: 50, answered: 40, usedMs: 812_345, limitMs: LIMIT, substituted: 4, tips: [...m.tips] });
    expect(Object.keys(s.groups)).toEqual(MOCK_GROUPS);
    expect(s.groups.problems).toEqual({ correct: m.groups[0]?.correct, total: 14, answered: m.groups[0]?.answered });
    expect(s.items).toHaveLength(50);
    expect(s.items[0]).toEqual({ slot: 1, pattern: TASKS[0]?.pattern, seed: TASKS[0]?.seed, targetD: TASKS[0]?.targetD, d: TASKS[0]?.difficulty, correct: true, given: encodeAnswer((TASKS[0] as TaskItem).answer), timeMs: 1000, visits: 1 });
    expect(s.items[45]).toMatchObject({ slot: 46, correct: false, given: null, timeMs: 1045 });
    // The e2e scale has none of the places «вместо фигур».
    const e = mockResult({ items: E2E, answers: answersOf(E2E, () => 'right'), usedMs: 1, limitMs: 60_000, previous: null, at: AT });
    expect(mockSummary(e).substituted).toBe(0);
  });

  it('one logic_items row per task: its kind, seed, D and answer, the given answer, no limit, no D_eff, no review number', () => {
    const m = result((i) => (i < 30 ? 'right' : i < 45 ? 'wrong' : 'none'), {}, (i) => 2000 + i);
    const rows = mockRows('B', m, AT);
    expect(rows).toHaveLength(50);
    expect(new Set(rows.map((r) => r.id)).size).toBe(50);
    rows.forEach((r, i) => {
      const t = TASKS[i] as TaskItem;
      expect(r).toMatchObject({ blockId: 'B', family: t.pattern, seed: t.seed, difficulty: t.difficulty, correct: i < 30, timeMs: 2000 + i, at: AT, answerText: encodeAnswer(t.answer), timeLimitMs: null, dEff: null, reviewStage: null });
      expect(r.givenText).toBe(i < 30 ? encodeAnswer(t.answer) : i < 45 ? wrongGiven(t.answer) : null);
    });
    // A series family keeps its answer as a number (§10.3): place 22, «arith».
    expect(rows[21]).toMatchObject({ family: 'arith', answer: -9, given: -9 });
    expect(rows[0]).toMatchObject({ answer: 0, given: null });
  });

  it('previousMock: the last stored test by its start with a readable score; none without one', () => {
    expect(previousMock([])).toBeNull();
    const blocks = [
      block('a', '2026-11-10T10:00:00.000Z', { score: 20, total: 50 }),
      block('c', '2026-11-20T10:00:00.000Z', { score: 24, total: 50 }),
      block('b', '2026-11-15T10:00:00.000Z', { score: 31, total: 50 }),
      block('x', '2026-11-25T10:00:00.000Z', { correct: 9, total: 10 }, 'mental'),
      block('y', '2026-11-26T10:00:00.000Z', 'not a summary'),
      block('z', '2026-11-26T11:00:00.000Z', { score: 2.5 }),
    ];
    expect(previousMock(blocks)).toEqual({ score: 24, at: '2026-11-20T10:00:00.000Z' });
    expect(previousMock([{ ...block('w', '2026-11-01T10:00:00.000Z', {}), summaryJson: '{' }])).toBeNull();
  });
});

describe('storedMocks (spec §5.6, §7.11)', () => {
  const row = (id: string, startedAt: string, summaryJson: string, module: BlockRow['module'] = 'mock'): BlockRow => ({
    id,
    sessionId: `s-${id}`,
    module,
    lBefore: 0,
    lAfter: 0,
    paramsJson: '{}',
    score: 0,
    flags: [],
    startedAt,
    summaryJson,
  });
  it('the tests whose score and number of tasks read, in the order they were started; any other row is passed over', () => {
    const blocks = [
      row('b', '2026-11-20T10:00:00', JSON.stringify({ score: 24, total: 50 })),
      row('a', '2026-11-13T10:00:00', JSON.stringify({ score: 6, total: 12 })),
      row('x', '2026-11-14T10:00:00', 'not json'),
      row('y', '2026-11-15T10:00:00', JSON.stringify({ score: 51, total: 50 })),
      row('z', '2026-11-16T10:00:00', JSON.stringify({ score: 3 })),
      row('w', '2026-11-17T10:00:00', JSON.stringify({ score: 3, total: 50 }), 'mental'),
    ];
    expect(storedMocks(blocks)).toEqual([
      { sessionId: 's-a', at: '2026-11-13T10:00:00', score: 6, total: 12 },
      { sessionId: 's-b', at: '2026-11-20T10:00:00', score: 24, total: 50 },
    ]);
  });
});
