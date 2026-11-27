import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NBSP, plural } from '../../engine/text';
import { fmt, rat, ratOfDec } from './rational';
import { UNITS, count } from './words';

const RUNS = { numRuns: 1000 };

describe('count', () => {
  it('agrees the noun with an integer', () => {
    expect(count(1, UNITS.hour)).toBe('1 час');
    expect(count(2, UNITS.hour)).toBe('2 часа');
    expect(count(5, UNITS.hour)).toBe('5 часов');
    expect(count(21, UNITS.hour)).toBe('21 час');
    expect(count(11, UNITS.hour)).toBe('11 часов');
    expect(count(0, UNITS.piece)).toBe('0 штук');
    expect(count(3, UNITS.day)).toBe('3 дня');
    expect(count(5, UNITS.year)).toBe('5 лет');
  });

  it('takes the «two» form after a fractional number (spec §2.6, rule 1)', () => {
    expect(count(1.5, UNITS.hour)).toBe('1,5 часа');
    expect(count(0.25, UNITS.litre)).toBe('0,25 литра');
    expect(count(rat(100, 3), UNITS.percent)).toBe('33 1/3 процента');
    expect(count(rat(5, 2), UNITS.kg)).toBe('2,5 килограмма');
    expect(count(rat(21), UNITS.ruble)).toBe('21 рубль');
  });

  it('groups digits from 10 000 with a no-break space and keeps a plain space before the noun (Р19)', () => {
    expect(count(12500, UNITS.ruble)).toBe(`12${NBSP}500 рублей`);
    expect(count(1000, UNITS.ruble)).toBe('1000 рублей');
  });

  it('writes a negative number with «−» and agrees the noun with its size', () => {
    expect(count(-1, UNITS.metre)).toBe('−1 метр');
    expect(count(rat(-3, 2), UNITS.metre)).toBe('−1,5 метра');
  });

  it('rejects a number without a short exact decimal notation', () => {
    for (const n of [Number.NaN, Infinity, 0.1 + 0.2, 1e-7, 2 ** 53]) expect(() => count(n, UNITS.hour)).toThrow(RangeError);
  });

  it('is the number by fmt and the noun by plural (property)', () => {
    const decimal = fc
      .tuple(fc.integer({ min: 0, max: 10_000_000 }), fc.integer({ min: 0, max: 3 }))
      .map(([digits, scale]) => ({ value: digits / 10 ** scale, exact: ratOfDec(digits, scale) }));
    fc.assert(
      fc.property(decimal, fc.constantFrom(...Object.values(UNITS)), ({ value, exact }, noun) => {
        expect(count(value, noun)).toBe(`${fmt(exact)} ${plural(value, noun.one, noun.few, noun.many)}`);
        expect(count(exact, noun)).toBe(count(value, noun));
      }),
      RUNS,
    );
  });
});

describe('UNITS', () => {
  it('holds the sixteen nouns in the forms for one, two and five', () => {
    expect(UNITS).toEqual({
      hour: { one: 'час', few: 'часа', many: 'часов' },
      minute: { one: 'минута', few: 'минуты', many: 'минут' },
      second: { one: 'секунда', few: 'секунды', many: 'секунд' },
      day: { one: 'день', few: 'дня', many: 'дней' },
      year: { one: 'год', few: 'года', many: 'лет' },
      ruble: { one: 'рубль', few: 'рубля', many: 'рублей' },
      kg: { one: 'килограмм', few: 'килограмма', many: 'килограммов' },
      gram: { one: 'грамм', few: 'грамма', many: 'граммов' },
      litre: { one: 'литр', few: 'литра', many: 'литров' },
      km: { one: 'километр', few: 'километра', many: 'километров' },
      metre: { one: 'метр', few: 'метра', many: 'метров' },
      cm: { one: 'сантиметр', few: 'сантиметра', many: 'сантиметров' },
      percent: { one: 'процент', few: 'процента', many: 'процентов' },
      sign: { one: 'знак', few: 'знака', many: 'знаков' },
      part: { one: 'часть', few: 'части', many: 'частей' },
      piece: { one: 'штука', few: 'штуки', many: 'штук' },
    });
  });
});
