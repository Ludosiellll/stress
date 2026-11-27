import { describe, expect, it } from 'vitest';
import type { RestPart } from '../resultModel';
import { restLine } from './rest';

const part = (over: Partial<RestPart> = {}): RestPart => ({
  penaltyErrors: 0,
  missed: 0,
  tableUnfinished: false,
  extraClicks: null,
  memoryPercent: null,
  clean: false,
  ...over,
});

describe('restLine (spec §7.8, the table of lines in its order)', () => {
  it('1: errors with a penalty ≥ 2', () => {
    expect(restLine(part({ penaltyErrors: 2 }))).toBe('Ошибок: 2. Точность важнее скорости.');
    expect(restLine(part({ penaltyErrors: 5, missed: 7 }))).toBe('Ошибок: 5. Точность важнее скорости.');
  });

  it('2: missed ≥ 3, «{N} {раз}»', () => {
    expect(restLine(part({ penaltyErrors: 1, missed: 3 }))).toBe('Не успел 3 раза. Смотри в центр экрана.');
    expect(restLine(part({ missed: 5 }))).toBe('Не успел 5 раз. Смотри в центр экрана.');
    expect(restLine(part({ missed: 21 }))).toBe('Не успел 21 раз. Смотри в центр экрана.');
  });

  it('3: a table not finished', () => {
    expect(restLine(part({ tableUnfinished: true, extraClicks: 6 }))).toBe('Время вышло раньше, чем закончилась таблица.');
  });

  it('4: extra clicks in a table ≥ 3', () => {
    expect(restLine(part({ extraClicks: 3 }))).toBe('Лишних нажатий: 3. Сначала найди — потом нажимай.');
  });

  it('5: «Память» with positions right below 60 %', () => {
    expect(restLine(part({ memoryPercent: 59 }))).toBe('Трудный ряд. Дели его на группы по три.');
  });

  it('6: no error', () => {
    expect(restLine(part({ clean: true }))).toBe('Без ошибок.');
    expect(restLine(part({ extraClicks: 0, clean: true }))).toBe('Без ошибок.');
    expect(restLine(part({ memoryPercent: 100, clean: true }))).toBe('Без ошибок.');
  });

  it('7: otherwise no line', () => {
    expect(restLine(part())).toBeNull();
    expect(restLine(part({ penaltyErrors: 1, missed: 2 }))).toBeNull();
    expect(restLine(part({ extraClicks: 2 }))).toBeNull();
    expect(restLine(part({ memoryPercent: 60 }))).toBeNull();
  });
});
