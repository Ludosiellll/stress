import { describe, expect, it } from 'vitest';
import { MINUS, NBSP } from '../../engine/text';
import { HINT_TEXT } from '../../modules/tasks/answer';
import type { AnswerSpec, TaskItem } from '../../modules/tasks/types';
import { findForbidden } from './glossary';
import {
  ANSWER_BUTTON,
  ANSWER_LABEL,
  CHOOSE_OPTION_HINT,
  FEEDBACK_TITLES,
  LETTER_HINT,
  NEXT_LABEL,
  PICK_TWO_HINT,
  givenLine,
  givenText,
  hintText,
  rightLine,
  rightText,
  solutionSteps,
  taskHeader,
  timeLeftLine,
} from './task';

const nb = (s: string): string => s.replaceAll('~', NBSP);

const NUMBER: AnswerSpec = { kind: 'number', value: { n: 4, d: 1 }, forms: ['integer', 'decimal', 'fraction', 'mixed'], reduced: false, display: 'integer', places: null, unitLabel: 'ч' };

function task(over: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 't_towards:1',
    exercise: 'problems',
    pattern: 't_towards',
    seed: 1,
    targetD: 1000,
    difficulty: 1010,
    prompt: { kind: 'text', text: 'Через сколько часов они встретятся?', lines: [] },
    answer: NUMBER,
    solution: ['Скорости складываем: 64 + 56 = 120 км/ч.', 'Делим расстояние на общую скорость: 480 : 120 = 4.', 'Ответ: 4 ч.'],
    column: null,
    baseLimitMs: 90_000,
    params: {},
    ...over,
  };
}

const choice = task({
  pattern: 'v_odd',
  prompt: { kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['ель', 'сосна', 'берёза', 'кедр', 'пихта'], order: [2, 0, 4, 1, 3] },
  answer: { kind: 'choice', key: 4, options: 5 },
  solution: ['Берёза — лиственное дерево, остальные — хвойные.'],
});
const pick2 = task({
  pattern: 'pr_two',
  prompt: { kind: 'pick2', stem: 'Какие две фразы близки по смыслу?', options: ['первая', 'вторая', 'третья', 'четвёртая', 'пятая'], order: [0, 1, 2, 3, 4] },
  answer: { kind: 'pick2', key: [1, 3] },
  solution: ['Обе — о терпении.'],
});
const letter = task({ pattern: 'letters', prompt: { kind: 'series', terms: ['А', 'В', 'Д'], mode: 'next' }, answer: { kind: 'letter', position: 7 }, solution: ['Через одну букву.', 'Ответ: Ж.'] });

describe('the words of the set screen (spec §8.6)', () => {
  it('the header, the time left, the field, the buttons, the hints of the options', () => {
    expect(taskHeader('problems', 3, 8)).toBe('Задачи · задание 3 из 8');
    expect(taskHeader('mental', 1, 20)).toBe('Устный счёт · задание 1 из 20');
    expect(timeLeftLine(12_000)).toBe(nb('Осталось: 12~с'));
    expect(timeLeftLine(11_001)).toBe(nb('Осталось: 12~с'));
    expect(timeLeftLine(0)).toBe(nb('Осталось: 0~с'));
    expect([ANSWER_LABEL, ANSWER_BUTTON, NEXT_LABEL, CHOOSE_OPTION_HINT, PICK_TWO_HINT, LETTER_HINT]).toEqual([
      'Ответ',
      'Ответить',
      'Дальше',
      'Выбери вариант.',
      'Отметь две фразы.',
      // §8.4 writes «Раскладку переключать не нужно.»: «раскладк» is a word of the lint (§12.4).
      'Ответ — буква. Алфавит без Ё. Язык клавиатуры переключать не нужно.',
    ]);
  });

  it('the hints of a typed answer are those of §2.4.2', () => {
    expect(hintText('form_fraction')).toBe(HINT_TEXT.form_fraction);
    expect(hintText('empty')).toBe('Введи число. Примеры: 12 · −3 · 2,5 · 2/5 · 1 3/4');
  });

  it('the feedback: the four headings, «Твой ответ», «Верный ответ»', () => {
    expect(FEEDBACK_TITLES).toEqual({ correct: 'Верно', wrong: 'Неверно', timeout: 'Время вышло', skipped: 'Пропущено' });
    expect(givenLine('7,5')).toBe('Твой ответ: 7,5');
    expect(rightLine(nb('4~ч'))).toBe(nb('Верный ответ: 4~ч'));
  });
});

describe('givenText, rightText, solutionSteps (spec §2.4.4, §8.6, §8.8)', () => {
  it('a typed number in the notation of the screen: «−», a comma, groups from 10 000; a fraction as typed', () => {
    expect(givenText(task(), '7.5')).toBe('7,5');
    expect(givenText(task(), '7,50')).toBe('7,50');
    expect(givenText(task(), '-3')).toBe(`${MINUS}3`);
    expect(givenText(task(), '48000')).toBe(nb('48~000'));
    expect(givenText(task(), '2/4')).toBe('2/4');
    expect(givenText(task(), '-1 3/4')).toBe(`${MINUS}1 3/4`);
    expect(givenText(task(), 'abc')).toBe('abc');
    expect(givenText(task({ answer: { ...NUMBER, unitLabel: '%' } }), '15%')).toBe('15');
  });

  it('the answer is normalised once (encodeGiven): spaces around it, a percent sign, spaces inside never break the card', () => {
    expect(givenText(task(), ' 2,5')).toBe('2,5');
    expect(givenText(task(), '2,5 ')).toBe('2,5');
    expect(givenText(task(), '  12500  ')).toBe(nb('12~500'));
    expect(givenText(task({ answer: { ...NUMBER, unitLabel: '%' } }), '12,5 %')).toBe('12,5');
    expect(givenText(task({ answer: { ...NUMBER, unitLabel: '%' } }), ' 12,5% ')).toBe('12,5');
    expect(givenText(task(), ' 1  3 ')).toBe('1 3');
    expect(givenText(task(), '12 500,25')).toBe(nb('12~500,25'));
  });

  it('options: the text of the chosen one (both of two); a letter in capitals; no answer «—»', () => {
    expect(givenText(choice, '#1')).toBe('сосна');
    expect(givenText(choice, '#5')).toBe('берёза');
    expect(givenText(pick2, '#1+#3')).toBe('первая и третья');
    expect(givenText(choice, '#9')).toBe('—');
    expect(givenText(choice, 'текст')).toBe('—');
    expect(givenText(letter, 'г')).toBe('Г');
    expect(givenText(task(), null)).toBe('—');
  });

  it('the right answer by showAnswer, with its unit; the options by their text', () => {
    expect(rightText(task())).toBe(nb('4~ч'));
    expect(rightText(choice)).toBe('берёза');
    expect(rightText(pick2)).toBe('вторая и четвёртая');
    expect(rightText(letter)).toBe('Ж');
  });

  it('the steps: the solution without its last line «Ответ: …»; a bank explanation stays', () => {
    expect(solutionSteps(task())).toEqual(['Скорости складываем: 64 + 56 = 120 км/ч.', 'Делим расстояние на общую скорость: 480 : 120 = 4.']);
    expect(solutionSteps(choice)).toEqual(['Берёза — лиственное дерево, остальные — хвойные.']);
    expect(solutionSteps(letter)).toEqual(['Через одну букву.']);
  });

  it('every word of the screen is clean (§12.4)', () => {
    const strings = [taskHeader('details', 2, 8), timeLeftLine(5000), ANSWER_LABEL, ANSWER_BUTTON, NEXT_LABEL, CHOOSE_OPTION_HINT, PICK_TWO_HINT, LETTER_HINT, ...Object.values(FEEDBACK_TITLES), givenLine('1'), rightLine('2')];
    expect(strings.filter((x) => findForbidden(x).length > 0)).toEqual([]);
  });
});
