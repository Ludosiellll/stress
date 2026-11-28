import { describe, expect, it } from 'vitest';
import { findForbidden } from './glossary';
import { COPY_NOTE, PAPER_NOTE, dayWord, difficultyLine, mockLastLine } from './phone';

/** The strings of the phone (phone spec §4.3–§4.5), word for word; none names a key or a word of the glossary's left column. */

const KEYS = /Enter|Пробел|Esc|клавиш/iu;

describe('the words of the phone sections (phone spec §4.3–§4.5)', () => {
  it('«Упражнения»: the line after «Счёт на бумаге»', () => {
    expect(PAPER_NOTE).toBe('Нужны бумага и ручка.');
  });

  it('«Настройки»: the line under the copy of the data', () => {
    expect(COPY_NOTE).toBe('Копия — один файл. С ним результаты переходят между телефоном и ноутбуком.');
  });

  it('«Результаты»: «сложность {слово}» under the name; «мало данных» alone', () => {
    expect(difficultyLine('растёт')).toBe('сложность растёт');
    expect(difficultyLine('снижается')).toBe('сложность снижается');
    expect(difficultyLine('без изменений')).toBe('сложность без изменений');
    expect(difficultyLine('мало данных')).toBe('мало данных');
  });

  it('«Результаты», the test: «Цель — 25 и больше. Последний раз — {когда}.»', () => {
    expect(mockLastLine('сегодня')).toBe('Цель — 25 и больше. Последний раз — сегодня.');
    expect(mockLastLine('вчера')).toBe('Цель — 25 и больше. Последний раз — вчера.');
    expect(mockLastLine('24 ноября')).toBe('Цель — 25 и больше. Последний раз — 24 ноября.');
  });

  it('when: «сегодня», «вчера», «{число} {месяца}», the year when it is another one (local days)', () => {
    const now = new Date(2026, 10, 28, 0, 30);
    expect(dayWord(new Date(2026, 10, 28, 0, 5).toISOString(), now)).toBe('сегодня');
    expect(dayWord(new Date(2026, 10, 27, 23, 55).toISOString(), now)).toBe('вчера');
    expect(dayWord(new Date(2026, 10, 26, 12).toISOString(), now)).toBe('26 ноября');
    expect(dayWord(new Date(2025, 11, 30, 12).toISOString(), now)).toBe('30 декабря 2025');
    expect(dayWord(new Date(2027, 0, 2, 12).toISOString(), new Date(2027, 0, 3, 9))).toBe('вчера');
  });

  it('no word of the glossary, no key', () => {
    for (const text of [PAPER_NOTE, COPY_NOTE, difficultyLine('растёт'), difficultyLine('мало данных'), mockLastLine('сегодня')]) {
      expect(findForbidden(text), text).toEqual([]);
      expect(findForbidden(text, { mock: true }), text).toEqual([]);
      expect(text, text).not.toMatch(KEYS);
    }
  });
});
