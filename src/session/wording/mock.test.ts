import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MOCK_E2E_SLOTS, MOCK_GROUPS, MOCK_SLOTS, mockLevelOf, type MockGroup } from '../../engine/mockPlan';
import { hashString } from '../../engine/rng';
import { buildMock } from '../../modules/mock/compose';
import type { TaskItem } from '../../modules/tasks/types';
import { setActiveBanks } from '../../modules/verbal/source';
import { mockAnswers, wrongGiven, type MockKind } from '../../testing/sessionPlayers';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { mockResult, type MockResultModel } from '../mockResult';
import { findForbidden } from './glossary';
import {
  ABORT_QUESTION,
  EMPTY_ANSWER_HINT,
  FIGURES_NOTE,
  GOAL_LABEL,
  GROUP_NAMES,
  LEVEL_SCALE,
  LEVEL_WORDS,
  MINUTE_LEFT_LINE,
  MOCK_CARD_NOTES,
  MOCK_FIRST_LINE,
  MOCK_GOAL_LINE,
  MOCK_INTRO,
  MOCK_LABELS,
  MOCK_SCREEN_STRINGS,
  MOCK_TIPS,
  NOT_SAVED_LINE,
  allAnsweredLine,
  finishQuestion,
  levelScaleName,
  mockCellName,
  mockChartLabel,
  mockIntroLines,
  mockLastLine,
  mockResultView,
  mockTaskHeader,
  mockTimeLeft,
  scoreLine,
  type MockResultView,
} from './mock';
import { givenText, rightText } from './task';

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

/** Local noon of 27 November: the date of the test in any time zone. */
const AT = new Date(2026, 10, 27, 12, 0).toISOString();
const LIMIT = 900_000;

const groupOf = (i: number): MockGroup => (MOCK_SLOTS[i] as (typeof MOCK_SLOTS)[number]).group;
/** The places of the group of task i, and the number of task i among them (from zero). */
const placesOf = (i: number) => MOCK_SLOTS.filter((s) => s.group === groupOf(i));
const kIn = (i: number): number => placesOf(i).findIndex((s) => s.slot === i + 1);
/** The first half of each group (rounded up) right, the rest wrong: every share above 0,4 and below 0,7. */
const half = (i: number): MockKind => (kIn(i) < Math.ceil(placesOf(i).length / 2) ? 'right' : 'wrong');

function model(kinds: (i: number) => MockKind, over: Partial<Parameters<typeof mockResult>[0]> = {}, timeMs?: (i: number) => number): MockResultModel {
  return mockResult({ items: TASKS, answers: mockAnswers(TASKS, kinds, timeMs), usedMs: 754_000, limitMs: LIMIT, previous: null, at: AT, ...over });
}
const view = (kinds: (i: number) => MockKind, over: Partial<Parameters<typeof mockResult>[0]> = {}, timeMs?: (i: number) => number): MockResultView =>
  mockResultView(model(kinds, over, timeMs));

/** The first `n` tasks right, the next `w` wrong, the rest without an answer. */
const firsts = (n: number, w = 50 - n) => (i: number): MockKind => (i < n ? 'right' : i < n + w ? 'wrong' : 'none');

/** Every string of a view, as the screen shows them. */
function strings(v: MockResultView): string[] {
  return [
    v.title,
    v.levelText,
    scoreLine(v),
    levelScaleName(v),
    ...(v.goalLine === null ? [] : [v.goalLine]),
    ...v.typeRows.flatMap((r) => (r.label === null ? [r.text] : [r.label, r.text])),
    ...v.tips,
    ...(v.countsLine === null ? [] : [v.countsLine]),
    v.figuresNote,
    ...v.details.flatMap((d) => [d.label, d.value]),
  ];
}

describe('mockResultView: the head of the result (spec §5.5)', () => {
  it('«Как на тесте · {дата}», the level as a word with a capital letter, the score and the scale', () => {
    const v = view(firsts(27, 13));
    expect(v.title).toBe('Как на тесте · 27 ноября');
    expect(v).toMatchObject({ score: 27, total: 50, previous: null, level: 4, levelText: 'Выше среднего' });
    expect(view(firsts(13)).levelText).toBe('Низкий');
    expect(view(firsts(14)).levelText).toBe('Ниже среднего');
    expect(view(firsts(24)).levelText).toBe('Средний');
    expect(view(firsts(30)).levelText).toBe('Высокий');
  });

  it('the number: «27 из 50 · в прошлый раз 24»; on the first test «27 из 50»', () => {
    expect(scoreLine(view(firsts(27), { previous: { score: 24, at: '2026-11-20T10:00:00' } }))).toBe('27 из 50 · в прошлый раз 24');
    expect(scoreLine(view(firsts(27)))).toBe('27 из 50');
    expect(scoreLine(view(firsts(0), { previous: { score: 0, at: '2026-11-20T10:00:00' } }))).toBe('0 из 50 · в прошлый раз 0');
    const e2e = mockResultView(mockResult({ items: E2E, answers: mockAnswers(E2E, (i) => (i < 6 ? 'right' : 'none')), usedMs: 1000, limitMs: 60_000, previous: null, at: AT }));
    expect(scoreLine(e2e)).toBe('6 из 12');
    expect(e2e).toMatchObject({ level: 4, levelText: 'Выше среднего', goalLine: null });
  });

  it('the scale: five parts with their labels, the bracket «цель — 25 и больше» and the accessible name', () => {
    expect(LEVEL_SCALE).toEqual(['низкий · до 13', 'ниже среднего · 14–18', 'средний · 19–24', 'выше среднего · 25–29', 'высокий · 30 и больше']);
    expect(GOAL_LABEL).toBe('цель — 25 и больше');
    expect(levelScaleName(view(firsts(27)))).toBe('Уровень: выше среднего, 27 баллов. Цель — 25 и больше.');
    expect(levelScaleName(view(firsts(21)))).toBe('Уровень: средний, 21 балл. Цель — 25 и больше.');
    expect(levelScaleName(view(firsts(24)))).toBe('Уровень: средний, 24 балла. Цель — 25 и больше.');
    expect(levelScaleName(view(firsts(0)))).toBe('Уровень: низкий, 0 баллов. Цель — 25 и больше.');
  });

  it('«До цели не хватает {k}.» below the goal; nothing from it on', () => {
    expect(view(firsts(22)).goalLine).toBe('До цели не хватает 3.');
    expect(view(firsts(24)).goalLine).toBe('До цели не хватает 1.');
    expect(view(firsts(25)).goalLine).toBeNull();
    expect(view(firsts(40)).goalLine).toBeNull();
  });
});

describe('mockResultView: a result that was not saved (U-R44 c)', () => {
  it('notSaved is false unless the write was given up on; the line the screen shows then', () => {
    expect(view(firsts(27)).notSaved).toBe(false);
    expect(mockResultView(model(firsts(27)), { notSaved: true })).toEqual({ ...view(firsts(27)), notSaved: true });
    expect(NOT_SAVED_LINE).toBe('Результат не сохранён: в «Результатах» его не будет.');
    expect(findForbidden(NOT_SAVED_LINE, { mock: true })).toEqual([]);
  });
});

describe('mockResultView: the lines by kind of task (spec §5.5)', () => {
  it('the names of the groups are those of §5.1', () => {
    expect(GROUP_NAMES).toEqual({
      problems: 'задачи на счёт',
      words: 'слова',
      proverbs: 'пословицы',
      inference: 'логические выводы',
      series: 'числовые ряды',
      details: 'внимание к деталям',
      knowledge: 'общие вопросы',
    });
    expect(Object.keys(GROUP_NAMES)).toEqual(MOCK_GROUPS);
  });

  it('«Получается», «Стоит подтянуть» and «Без ответа», as the example of §5.5', () => {
    // Words and series right; problems: 2 right, 7 wrong, 5 without an answer; the rest half right.
    const kinds = (i: number): MockKind => {
      const g = groupOf(i);
      if (g === 'words' || g === 'series') return 'right';
      if (g === 'problems') return kIn(i) < 2 ? 'right' : kIn(i) < 9 ? 'wrong' : 'none';
      return half(i);
    };
    expect(view(kinds).typeRows).toEqual([
      { label: 'Получается', text: 'слова и числовые ряды' },
      { label: 'Стоит подтянуть', text: 'задачи на счёт' },
      { label: 'Без ответа', text: 'в основном задачи на счёт' },
    ]);
  });

  it('one group in a line has no «и»; neither line: «Результат ровный по всем видам заданий.»', () => {
    const only = view((i) => (groupOf(i) === 'details' ? 'right' : half(i)));
    expect(only.typeRows).toEqual([{ label: 'Получается', text: 'внимание к деталям' }]);
    // Every group a little above 0,4 and below 0,7.
    const even = view(half);
    expect(even.typeRows).toEqual([{ label: null, text: 'Результат ровный по всем видам заданий.' }]);
    // Even, and many without an answer in one group.
    const blank = view((i) => (groupOf(i) === 'problems' && i > 40 ? 'none' : half(i)));
    expect(blank.typeRows).toEqual([
      { label: null, text: 'Результат ровный по всем видам заданий.' },
      { label: 'Без ответа', text: 'в основном задачи на счёт' },
    ]);
  });
});

describe('mockResultView: the tips (spec §5.5)', () => {
  it('the texts of the six rules and the two fallbacks', () => {
    expect(MOCK_TIPS).toEqual({
      1: 'Не задерживайся: если за полминуты решения нет — нажми Пробел и иди дальше. Вернёшься в конце.',
      2: 'На одно задание ушло больше полутора минут. За это время можно решить три лёгких.',
      3: 'Сначала пройди быстрые задания: слова и пословицы. Задачи на счёт оставь на второй круг.',
      4: 'Ты торопишься: много ошибок. Дочитывай вопрос до конца и смотри, в чём нужен ответ: в минутах, рублях или процентах.',
      5: 'В заданиях с вариантами отвечай всегда: за неверный ответ баллы не снимают.',
      6: 'Время осталось — потрать его на проверку задач на счёт.',
      7: 'Темп хороший: держи такой же на тесте.',
      8: 'Считай на бумаге: записывай промежуточные числа.',
    });
  });

  it('the tips of the model in its order', () => {
    expect(view(() => 'right').tips).toEqual([MOCK_TIPS[7], MOCK_TIPS[8]]);
    expect(view((i) => (i === 0 ? 'none' : 'right')).tips).toEqual([MOCK_TIPS[5], MOCK_TIPS[7]]);
    expect(view(firsts(30, 10), { usedMs: 300_000 }).tips).toEqual([MOCK_TIPS[1], MOCK_TIPS[3], MOCK_TIPS[5]]);
  });
});

describe('mockResultView: next to the button, the figures, «Подробнее» (spec §5.5)', () => {
  it('next to the button: four variants', () => {
    expect(view(firsts(27, 14)).countsLine).toBe('14 неверных, 9 без ответа');
    expect(view(firsts(41, 0)).countsLine).toBe('9 без ответа');
    expect(view(firsts(36, 14)).countsLine).toBe('14 неверных');
    expect(view(firsts(50)).countsLine).toBeNull();
    expect(view(firsts(48, 1)).countsLine).toBe('1 неверный, 1 без ответа');
    expect(view(firsts(46, 3)).countsLine).toBe('3 неверных, 1 без ответа');
    expect(view(firsts(29, 21)).countsLine).toBe('21 неверный');
  });

  it('the line about the figures, always, word for word', () => {
    expect(FIGURES_NOTE).toBe('В настоящем тесте есть 4 задания с фигурами. Здесь вместо них 2 задания на внимание и 2 ряда.');
    expect(view(firsts(50)).figuresNote).toBe(FIGURES_NOTE);
  });

  it('«Подробнее»: each group «верно x из n», the time, the previous test with its date, the goal', () => {
    const v = view(firsts(22, 20), { previous: { score: 24, at: new Date(2026, 10, 20, 9).toISOString() } });
    const m = model(firsts(22, 20));
    expect(v.details).toEqual([
      ...m.groups.map((g) => ({ label: GROUP_NAMES[g.group].charAt(0).toUpperCase() + GROUP_NAMES[g.group].slice(1), value: `верно ${String(g.correct)} из ${String(g.total)}` })),
      { label: 'Время', value: '12:34 из 15:00' },
      { label: 'Прошлый раз', value: '24 (20 ноября)' },
      { label: 'Цель — 25 и больше', value: 'не хватает 3.' },
    ]);
    // Places 1–22 right: four of them are problems (10, 12, 15, 18).
    expect(v.details[0]).toEqual({ label: 'Задачи на счёт', value: 'верно 4 из 14' });
    const first = view(firsts(30), { usedMs: 900_000 });
    expect(first.details.slice(-2)).toEqual([
      { label: 'Время', value: '15:00 из 15:00' },
      { label: 'Цель — 25 и больше', value: 'достигнута.' },
    ]);
    // A previous test of another year carries the year; the seconds are whole, rounded down.
    const old = view(firsts(30), { usedMs: 59_999, previous: { score: 31, at: new Date(2025, 11, 30, 9).toISOString() } });
    expect(old.details.slice(-3)).toEqual([
      { label: 'Время', value: '00:59 из 15:00' },
      { label: 'Прошлый раз', value: '31 (30 декабря 2025)' },
      { label: 'Цель — 25 и больше', value: 'достигнута.' },
    ]);
    const e2e = mockResultView(mockResult({ items: E2E, answers: mockAnswers(E2E, () => 'right'), usedMs: 31_000, limitMs: 60_000, previous: null, at: AT }));
    expect(e2e.details.find((d) => d.label === 'Время')).toEqual({ label: 'Время', value: '00:31 из 01:00' });
    // A previous test whose date does not read: the score alone.
    expect(view(firsts(30), { previous: { score: 18, at: 'вчера' } }).details.find((d) => d.label === 'Прошлый раз')).toEqual({ label: 'Прошлый раз', value: '18' });
  });

  it('the mistakes: the wrong answers by their numbers, then those without an answer («Твой ответ: —»)', () => {
    const v = view((i) => ([3, 30].includes(i) ? 'wrong' : [0, 44].includes(i) ? 'none' : 'right'));
    const t = (i: number): TaskItem => TASKS[i] as TaskItem;
    expect(v.mistakes.map((x) => x.prompt)).toEqual([t(3).prompt, t(30).prompt, t(0).prompt, t(44).prompt]);
    // «Задание {номер}»: the number of the task in the test.
    expect(v.mistakes.map((x) => x.number)).toEqual([4, 31, 1, 45]);
    expect(v.mistakes.map((x) => x.given)).toEqual([givenText(t(3), wrongGiven(t(3).answer)), givenText(t(30), wrongGiven(t(30).answer)), '—', '—']);
    expect(v.mistakes.map((x) => x.right)).toEqual([3, 30, 0, 44].map((i) => rightText(t(i))));
    expect(v.mistakes[2]?.flagRef).toEqual({ pattern: t(0).pattern, seed: t(0).seed, targetD: t(0).targetD, given: null });
    expect(view(() => 'right').mistakes).toEqual([]);
  });
});

describe('mockResultView: one list of tasks, one score (Review Focus 2, spec §7.12 rule 11; §12.4)', () => {
  const kindsOf = (...kinds: MockKind[]) => fc.array(fc.constantFrom<MockKind>(...kinds), { minLength: 50, maxLength: 50 });
  // Mixed tests, and the tests that need a spare tip: (nearly) all answered, mostly right or one wrong in three.
  const kindArb = fc.oneof(kindsOf('right', 'right', 'wrong', 'none'), kindsOf('right', 'right', 'right', 'right', 'right', 'wrong'), kindsOf('right', 'right', 'wrong'));
  const timesOf = (max: number) => fc.array(fc.integer({ min: 0, max }), { minLength: 50, maxLength: 50 });
  // Any times; quick ones (the hurry); quick ones with one long task.
  const timeArb = fc.oneof(
    timesOf(100_000),
    timesOf(11_000),
    fc.tuple(timesOf(11_000), fc.nat(49)).map(([t, k]) => t.map((x, i) => (i === k ? 95_000 : x))),
  );
  const prevArb = fc.option(fc.integer({ min: 0, max: 50 }), { nil: null });

  it('the level is a function of the score; the score, the lines, the counts and the tips come from the same tasks; no forbidden word', () => {
    const NAME_OF = new Map(Object.entries(GROUP_NAMES).map(([g, name]) => [name, g as MockGroup]));
    fc.assert(
      fc.property(kindArb, timeArb, fc.integer({ min: 0, max: 900_000 }), prevArb, (kinds, times, usedMs, prev) => {
        const m = mockResult({
          items: TASKS,
          answers: mockAnswers(TASKS, (i) => kinds[i] as MockKind, (i) => times[i] as number),
          usedMs,
          limitMs: LIMIT,
          previous: prev === null ? null : { score: prev, at: '2026-11-20T10:00:00' },
          at: AT,
        });
        const v = mockResultView(m);
        const right = kinds.filter((k) => k === 'right').length;
        const none = kinds.filter((k) => k === 'none').length;
        // The score: the right answers; the level and the goal: functions of it.
        expect(v.score).toBe(right);
        expect(v.level).toBe(mockLevelOf(v.score, v.total));
        expect(v.levelText.toLowerCase()).toBe(LEVEL_WORDS[v.level]);
        expect(v.goalLine === null).toBe(v.level >= 4);
        // «Подробнее» adds up to the score and the tasks.
        const rows = v.details.slice(0, m.groups.length).map((d) => d.value.match(/^верно (\d+) из (\d+)$/u)?.slice(1).map(Number) as [number, number]);
        expect(rows.reduce((s, [x]) => s + x, 0)).toBe(v.score);
        expect(rows.reduce((s, [, n]) => s + n, 0)).toBe(v.total);
        // Next to the button and the mistakes: the same wrong and unanswered tasks.
        const counts = v.countsLine ?? '';
        const w = Number(/^(\d+) невер/u.exec(counts)?.[1] ?? 0);
        const b = Number(/(\d+) без ответа$/u.exec(counts)?.[1] ?? 0);
        expect([w, b]).toEqual([v.total - v.score - none, none]);
        expect(v.mistakes).toHaveLength(w + b);
        // The lines by kind: from the shares of the groups in «Подробнее».
        const share = new Map(m.groups.map((g, k) => [g.group, (rows[k] as [number, number])[0] / g.total]));
        for (const r of v.typeRows) {
          const named = r.text.split(' и ').map((s) => NAME_OF.get(s));
          if (r.label === 'Получается') for (const g of named) expect(share.get(g as MockGroup)).toBeGreaterThanOrEqual(0.7);
          if (r.label === 'Стоит подтянуть') for (const g of named) expect(share.get(g as MockGroup)).toBeLessThanOrEqual(0.4);
        }
        expect(v.tips.length).toBeGreaterThanOrEqual(2);
        expect(v.tips.length).toBeLessThanOrEqual(3);
        // Two tips never contradict each other (U-R44 b): «Темп хороший» stands next to neither the hurry nor the long task.
        if (v.tips.includes(MOCK_TIPS[2]) || v.tips.includes(MOCK_TIPS[4])) expect(v.tips).not.toContain(MOCK_TIPS[7]);
        for (const s of strings(v)) expect(findForbidden(s, { mock: true }), s).toEqual([]);
      }),
      { numRuns: 1000 },
    );
  });

  it('every fixed string passes the word lint of «Как на тесте»', () => {
    for (const s of [
      ...Object.values(MOCK_TIPS),
      ...Object.values(GROUP_NAMES),
      ...Object.values(LEVEL_WORDS),
      ...LEVEL_SCALE,
      GOAL_LABEL,
      FIGURES_NOTE,
      ...MOCK_SCREEN_STRINGS,
      ...mockIntroLines(50, 900_000),
      mockTaskHeader(7, 50),
      mockTimeLeft(761_000),
      finishQuestion(9),
      allAnsweredLine(252_000),
      ...MOCK_CARD_NOTES,
      MOCK_GOAL_LINE,
      MOCK_FIRST_LINE,
      mockLastLine({ score: 27, total: 50, at: AT }, new Date(AT)),
      mockChartLabel([19, 22, 27]),
      ...(['blank', 'skipped', 'answered'] as const).map((s) => mockCellName(7, s)),
    ]) {
      expect(findForbidden(s, { mock: true }), s).toEqual([]);
    }
  });
});

describe('the test screen (spec §5.3)', () => {
  it('«Как на тесте · задание {i} из {n}» and «Осталось {мм:сс}», whole seconds rounded up', () => {
    expect(mockTaskHeader(7, 50)).toBe('Как на тесте · задание 7 из 50');
    expect(mockTaskHeader(1, 12)).toBe('Как на тесте · задание 1 из 12');
    expect(mockTimeLeft(900_000)).toBe('Осталось 15:00');
    expect(mockTimeLeft(899_001)).toBe('Осталось 15:00');
    expect(mockTimeLeft(899_000)).toBe('Осталось 14:59');
    expect(mockTimeLeft(61_000)).toBe('Осталось 01:01');
    expect(mockTimeLeft(400)).toBe('Осталось 00:01');
    expect(mockTimeLeft(0)).toBe('Осталось 00:00');
    expect(mockTimeLeft(-5)).toBe('Осталось 00:00');
  });

  it('the hint on an empty answer, the minute left, the keys, the questions of Esc and «Закончить»', () => {
    expect(EMPTY_ANSWER_HINT).toBe('Введи ответ или нажми Пробел, чтобы пропустить.');
    expect(MINUTE_LEFT_LINE).toBe('Осталась минута');
    expect(ABORT_QUESTION).toBe('Прервать? Результат не сохранится. Время идёт.');
    expect(MOCK_LABELS).toMatchObject({ stay: 'Продолжить', abort: 'Прервать', finish: 'Закончить', back: 'Вернуться', backToAnswers: 'Вернуться к ответам' });
    expect(finishQuestion(1)).toBe('Закончить? Без ответа осталось 1 задание.');
    expect(finishQuestion(3)).toBe('Закончить? Без ответа осталось 3 задания.');
    expect(finishQuestion(9)).toBe('Закончить? Без ответа осталось 9 заданий.');
    expect(finishQuestion(21)).toBe('Закончить? Без ответа осталось 21 задание.');
    expect(allAnsweredLine(252_000)).toBe('На все задания есть ответ. Осталось 04:12.');
  });

  it('a cell of the strip is named by its number and what it holds (the shape draws it, never the colour alone)', () => {
    expect(mockCellName(7, 'blank')).toBe('Задание 7: не открывалось');
    expect(mockCellName(7, 'skipped')).toBe('Задание 7: пропущено, вернуться');
    expect(mockCellName(7, 'answered')).toBe('Задание 7: есть ответ');
  });

  it('the start screen: the four lines of §8.9 with the numbers of the test played', () => {
    expect(MOCK_INTRO).toEqual({ title: 'Как на тесте', start: 'Начать', back: 'Назад' });
    expect(mockIntroLines(50, 900_000)).toEqual([
      '50 заданий · 15 минут · без подсказок по ходу.',
      'Приготовь бумагу и ручку. Калькулятор не нужен.',
      'Отвечай в любом порядке: Пробел пропускает задание, к нему можно вернуться.',
      'Баллы дают только за верные ответы, за ошибки не снимают.',
    ]);
    // The e2e scale: twelve tasks in a minute.
    expect(mockIntroLines(12, 60_000)[0]).toBe('12 заданий · 1 минута · без подсказок по ходу.');
  });

  it('the result: its buttons, the heading of the tips, «Подробнее»', () => {
    expect(MOCK_LABELS).toMatchObject({ mistakes: 'Разобрать ошибки', home: 'На главную', tips: 'Советы на следующий раз', details: 'Подробнее', detailsHint: 'по видам заданий, время, прошлый раз' });
  });
});

describe('«Как на тесте» on «Сегодня», «Упражнения» and «Результаты» (spec §8.2, §8.10, §7.11)', () => {
  it('the lines of the card of the day and the button of «Упражнения»', () => {
    expect(MOCK_CARD_NOTES).toEqual(['50 заданий за 15 минут, как на настоящем тесте.', 'Потом — разбор ошибок.']);
    expect(MOCK_LABELS.playNow).toBe('Пройти сейчас');
  });

  it('section 1: «Последний раз: {балл} из 50 — уровень {слово} ({дата})», the goal, the line without a test', () => {
    const today = new Date(2026, 10, 30, 15, 0);
    expect(mockLastLine({ score: 27, total: 50, at: AT }, today)).toBe('Последний раз: 27 из 50 — уровень выше среднего (27 ноября)');
    expect(mockLastLine({ score: 13, total: 50, at: new Date(2026, 10, 30, 9, 0).toISOString() }, today)).toBe('Последний раз: 13 из 50 — уровень низкий (сегодня)');
    // The level of the e2e scale is that of round(score · 50 / total).
    expect(mockLastLine({ score: 6, total: 12, at: AT }, today)).toBe('Последний раз: 6 из 12 — уровень выше среднего (27 ноября)');
    expect(MOCK_GOAL_LINE).toBe('Цель — 25 и больше');
    expect(MOCK_FIRST_LINE).toBe('Первый тест — на третий день тренировок.');
  });

  it('the name of the chart: the scores in order and the goal', () => {
    expect(mockChartLabel([27])).toBe('Баллы 1 теста: 27. Цель — 25 и больше.');
    expect(mockChartLabel([19, 22, 21, 24, 27])).toBe('Баллы 5 тестов: 19, 22, 21, 24, 27. Цель — 25 и больше.');
  });
});
