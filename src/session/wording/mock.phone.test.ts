import { describe, expect, it } from 'vitest';
import type { MockTipId } from '../mockResult';
import type { MockResultModel } from '../mockResult';
import { findForbidden } from './glossary';
import { MOCK_TIPS, mockIntroLines, mockResultView } from './mock';
import { ALL_TASKS, LEVEL_RANGES_PHONE, MOCK_EMPTY_PHONE, legendLines, taskOf, toTask } from './phone';

/**
 * The words of «Как на тесте» on the phone (phone spec §4.12, §4.13): the third line of the start screen and the tip of
 * rule 1 name the button «Пропустить» instead of the space bar; the laptop's lines are those of 0.4.0, word for word.
 */

const KEYBOARD = /Enter|Пробел|Esc|клавиш/u;

/** A model with every tip, in order: the tips are the only thing the device changes in the view. */
function model(tips: readonly MockTipId[]): MockResultModel {
  return {
    at: '2026-11-28T10:00:00.000Z',
    score: 20,
    total: 50,
    level: 3,
    short: 5,
    previous: null,
    good: [],
    weak: [],
    blank: null,
    tips,
    wrong: 3,
    unanswered: 27,
    groups: [],
    usedMs: 600_000,
    limitMs: 900_000,
    items: [],
    mistakes: [],
  } as unknown as MockResultModel;
}

const ALL_TIPS: readonly MockTipId[] = [1, 2, 3, 4, 5, 6, 7, 8];

describe('the start screen of the test on the phone (§4.12, §4.13)', () => {
  it('four lines; the third names «Пропустить»', () => {
    const lines = mockIntroLines(50, 900_000, 'mobile');
    expect(lines).toHaveLength(4);
    expect(lines[2]).toBe('Отвечай в любом порядке: „Пропустить“ откладывает задание, к нему можно вернуться.');
    const laptop = mockIntroLines(50, 900_000);
    expect(lines.filter((_, i) => i !== 2)).toEqual(laptop.filter((_, i) => i !== 2));
  });

  it('the laptop: the same four lines as before, with or without the profile', () => {
    const before = [
      '50 заданий · 15 минут · без подсказок по ходу.',
      'Приготовь бумагу и ручку. Калькулятор не нужен.',
      'Отвечай в любом порядке: Пробел пропускает задание, к нему можно вернуться.',
      'Баллы дают только за верные ответы, за ошибки не снимают.',
    ];
    expect(mockIntroLines(50, 900_000)).toEqual(before);
    expect(mockIntroLines(50, 900_000, 'desktop')).toEqual(before);
  });
});

describe('the tips of the result on the phone (§4.12)', () => {
  it('rule 1 names «Пропустить»; the seven others are the laptop’s', () => {
    const phone = mockResultView(model(ALL_TIPS), { profile: 'mobile' }).tips;
    expect(phone[0]).toBe('Не задерживайся: если за полминуты решения нет — нажми „Пропустить“ и иди дальше. Вернёшься в конце.');
    expect(phone.slice(1)).toEqual(ALL_TIPS.slice(1).map((t) => MOCK_TIPS[t]));
  });

  it('the laptop, with and without the profile: every tip of MOCK_TIPS as before', () => {
    const expected = ALL_TIPS.map((t) => MOCK_TIPS[t]);
    expect(mockResultView(model(ALL_TIPS)).tips).toEqual(expected);
    expect(mockResultView(model(ALL_TIPS), { profile: 'desktop' }).tips).toEqual(expected);
    expect(MOCK_TIPS[1]).toBe('Не задерживайся: если за полминуты решения нет — нажми Пробел и иди дальше. Вернёшься в конце.');
  });

  it('the profile changes the tips and nothing else of the view; notSaved still goes through', () => {
    const laptop = mockResultView(model(ALL_TIPS), { notSaved: true });
    const phone = mockResultView(model(ALL_TIPS), { notSaved: true, profile: 'mobile' });
    expect({ ...phone, tips: [] }).toEqual({ ...laptop, tips: [] });
    expect(phone.notSaved).toBe(true);
  });
});

describe('the strings of the test screen on the phone (§4.12, §4.13)', () => {
  it('word for word', () => {
    expect(MOCK_EMPTY_PHONE).toBe('Введи ответ или нажми „Пропустить“.');
    expect(ALL_TASKS).toBe('Все задания');
    expect(toTask(18)).toBe('К заданию 18');
    expect(taskOf(18, 50)).toBe('Задание 18 из 50');
    expect(legendLines(14, 3)).toEqual(['есть ответ · 14', 'пропущено · 3', 'не открывал', 'сейчас']);
    expect(LEVEL_RANGES_PHONE).toEqual(['до 13', '14–18', '19–24', '25–29', '30+']);
  });

  it('none names a key of a keyboard or a word of the glossary', () => {
    const texts = [
      ...mockIntroLines(50, 900_000, 'mobile'),
      ...mockResultView(model(ALL_TIPS), { profile: 'mobile' }).tips,
      MOCK_EMPTY_PHONE,
      ALL_TASKS,
      toTask(7),
      taskOf(7, 12),
      ...legendLines(0, 0),
    ];
    for (const t of texts) {
      expect(findForbidden(t, { mock: true }), t).toEqual([]);
      expect(t, t).not.toMatch(KEYBOARD);
    }
  });
});
