import { describe, expect, it } from 'vitest';
import { MINUS, NBSP, noBreakUnits, plural, ruInt } from './text';

describe('plural', () => {
  it('keeps the forms of whole numbers', () => {
    const f = (n: number): string => plural(n, 'задача', 'задачи', 'задач');
    expect([1, 2, 5, 11, 21, 22, 25, 111, 112].map(f)).toEqual([
      'задача',
      'задачи',
      'задач',
      'задач',
      'задача',
      'задачи',
      'задач',
      'задач',
      'задач',
    ]);
  });

  it('takes the «two» form after a fractional number', () => {
    expect(`1,5 ${plural(1.5, 'дюжина', 'дюжины', 'дюжин')}`).toBe('1,5 дюжины');
    expect(`2,5 ${plural(2.5, 'час', 'часа', 'часов')}`).toBe('2,5 часа');
    expect(`33 1/3 ${plural(100 / 3, 'процент', 'процента', 'процентов')}`).toBe('33 1/3 процента');
    expect(plural(0.5, 'час', 'часа', 'часов')).toBe('часа');
  });
});

describe('ruInt', () => {
  it('groups digits by three from 10 000 and writes the minus sign', () => {
    expect(NBSP).toBe(' ');
    expect(MINUS).toBe('−');
    expect(ruInt(0)).toBe('0');
    expect(ruInt(-0)).toBe('0');
    expect(ruInt(9999)).toBe('9999');
    expect(ruInt(-9999)).toBe('−9999');
    expect(ruInt(10000)).toBe(`10${NBSP}000`);
    expect(ruInt(-12500)).toBe(`−12${NBSP}500`);
    expect(ruInt(1234567)).toBe(`1${NBSP}234${NBSP}567`);
  });

  it('refuses a number that is not a safe integer', () => {
    for (const n of [1.5, Number.NaN, Infinity, 2 ** 53]) expect(() => ruInt(n)).toThrow(RangeError);
  });
});

describe('noBreakUnits', () => {
  it('keeps a number with its unit and an arrow with the next number', () => {
    expect(noBreakUnits('67 % / 83 %')).toBe(`67${NBSP}% / 83${NBSP}%`);
    expect(noBreakUnits('окно ответа: 808 → 497 мс')).toBe(`окно ответа: 808${NBSP}→${NBSP}497${NBSP}мс`);
    expect(noBreakUnits('через 5 минут')).toBe('через 5 минут');
  });
});
