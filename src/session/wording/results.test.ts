import { describe, expect, it } from 'vitest';
import { findForbidden } from './glossary';
import {
  bestLine,
  chartEmptyLine,
  checkTitle,
  rowLabel,
  keyText,
  RESULTS_EMPTY,
  RESULTS_TEXT,
  spanLine,
  thenText,
  trendWord,
  usualLine,
} from './results';

const NB = ' ';
const TODAY = new Date(2026, 10, 28, 12);
/** Local noon of a day of 2026 (month from 1). */
const day = (month: number, d: number, year = 2026): string => new Date(year, month - 1, d, 12).toISOString();

describe('the rows of «Реакция и внимание» and «Память» (spec §7.11)', () => {
  it('«обычно сейчас» as the card writes the number, without «обычно»', () => {
    expect(keyText('speed_ms', 231)).toBe(`231${NB}мс`);
    expect(keyText('miss_ms', 24)).toBe(`мимо на 24${NB}мс`);
    expect(keyText('table_s', 112)).toBe(`1${NB}мин 52${NB}с`);
    expect(keyText('table_s', 34)).toBe(`34,0${NB}с`);
    expect(keyText('memory_percent', 85)).toBe(`запоминаешь 85${NB}%`);
  });

  it('«две недели назад» short, as the examples of §7.11', () => {
    expect(thenText('speed_ms', 244)).toBe(`244${NB}мс`);
    expect(thenText('miss_ms', 31)).toBe(`на 31${NB}мс`);
    expect(thenText('table_s', 125)).toBe(`2${NB}мин 05${NB}с`);
    expect(thenText('table_s', 38.2)).toBe(`38,2${NB}с`);
    expect(thenText('memory_percent', 80)).toBe(`80${NB}%`);
  });

  it('the word of the row by the verdict of now against then', () => {
    expect(trendWord('better')).toBe('лучше');
    expect(trendWord('usual')).toBe('так же');
    expect(trendWord('worse')).toBe('слабее');
  });

  it('the name of a row for a screen reader', () => {
    expect(rowLabel({ title: 'Простая реакция', now: '231 мс', then: '244 мс', word: 'лучше' })).toBe('Простая реакция: обычно сейчас 231 мс, две недели назад 244 мс, лучше');
    expect(rowLabel({ title: 'Цвет и слово', now: '612 мс', then: null, word: 'сравнить пока не с чем' })).toBe('Цвет и слово: обычно сейчас 612 мс, сравнить пока не с чем');
    expect(rowLabel({ title: 'Память', now: null, then: null, word: null })).toBe('Память');
    expect(rowLabel({ title: 'Память', now: 'ещё не тренировал', then: null, word: null })).toBe('Память: ещё не тренировал');
  });

  it('the empty cases', () => {
    expect(RESULTS_EMPTY).toEqual({ never: 'ещё не тренировал', long: 'давно не тренировал', noData: 'нет данных', noCompare: 'сравнить пока не с чем' });
  });
});

describe('the exercise page (spec §7.11, «Страница упражнения»)', () => {
  it('«Обычно: …» and «Лучший: … ({дата})»', () => {
    expect(usualLine('speed_ms', 231)).toBe(`Обычно: 231${NB}мс`);
    expect(usualLine('miss_ms', 24)).toBe(`Обычно: мимо на 24${NB}мс`);
    expect(usualLine('table_s', 112)).toBe(`Обычно: 1${NB}мин 52${NB}с`);
    expect(usualLine('memory_percent', 85)).toBe(`Обычно: 85${NB}%`);
    expect(bestLine('speed_ms', 218, day(11, 12), TODAY)).toBe(`Лучший: 218${NB}мс (12 ноября)`);
    expect(bestLine('miss_ms', 18, day(11, 28), TODAY)).toBe(`Лучший: мимо на 18${NB}мс (сегодня)`);
    expect(bestLine('memory_percent', 92, day(12, 30, 2025), TODAY)).toBe(`Лучший: 92${NB}% (30 декабря 2025)`);
    expect(bestLine('table_s', 33.9, 'damaged', TODAY)).toBe(`Лучший: 33,9${NB}с`);
  });

  it('fewer than two points', () => {
    expect(chartEmptyLine).toBe('График появится после двух тренировок.');
  });
});

describe('«Проверки» and «Память»', () => {
  it('«Проверка {№} · {дата}»', () => {
    expect(checkTitle(2, day(11, 13), TODAY)).toBe('Проверка 2 · 13 ноября');
    expect(checkTitle(1, day(10, 30, 2025), TODAY)).toBe('Проверка 1 · 30 октября 2025');
    expect(checkTitle(3, 'damaged', TODAY)).toBe('Проверка 3');
  });

  it('«На последней проверке: {N} {цифр} подряд.»', () => {
    expect(spanLine(7)).toBe(`На последней проверке: 7${NB}цифр подряд.`);
    expect(spanLine(1)).toBe(`На последней проверке: 1${NB}цифра подряд.`);
    expect(spanLine(3)).toBe(`На последней проверке: 3${NB}цифры подряд.`);
  });
});

describe('the words of «Результаты»', () => {
  it('pass the glossary lint', () => {
    const texts = [
      ...Object.values(RESULTS_TEXT),
      ...Object.values(RESULTS_EMPTY),
      chartEmptyLine,
      keyText('miss_ms', 24),
      keyText('memory_percent', 85),
      usualLine('miss_ms', 24),
      bestLine('speed_ms', 218, day(11, 12), TODAY),
      checkTitle(2, day(11, 13), TODAY),
      spanLine(7),
      trendWord('better'),
      trendWord('usual'),
      trendWord('worse'),
    ];
    for (const text of texts) expect(findForbidden(text), text).toEqual([]);
  });
});
