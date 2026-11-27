/** Numbers with nouns in task texts (spec §2.6, rule 1): «5 тетрадей», «1,5 часа», «33 1/3 процента». */
import { plural } from '../../engine/text';
import { fmt, ratOfDec } from './rational';
import type { Rational } from './types';

/** A noun in the forms for one, two and five: «час», «часа», «часов». */
export interface Noun {
  one: string;
  few: string;
  many: string;
}

type UnitKey =
  | 'hour'
  | 'minute'
  | 'second'
  | 'day'
  | 'year'
  | 'ruble'
  | 'kg'
  | 'gram'
  | 'litre'
  | 'km'
  | 'metre'
  | 'cm'
  | 'percent'
  | 'sign'
  | 'part'
  | 'piece';

/** Units and counted things shared by the generators; the nouns of one pattern's wrappers live in its own file. */
export const UNITS: Readonly<Record<UnitKey, Noun>> = {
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
};

/**
 * The exact value of a number by its shortest decimal notation (1.5 → 3/2). RangeError when that notation has an
 * exponent (1e-7) or is not digits / 10^k with both safe integers (more than 15 places, or too many digits).
 */
function exactOf(n: number): Rational {
  const m = /^(-?\d+)(?:\.(\d+))?$/.exec(String(n));
  if (m === null) throw new RangeError(`count: ${String(n)} has no short decimal notation`);
  const fraction = m[2] ?? '';
  return ratOfDec(Number((m[1] as string) + fraction), fraction.length);
}

/**
 * The number in Russian notation (fmt: «1,5», «33 1/3», «12 500» with a no-break space in the groups), a plain space
 * (Р19) and the noun agreed with it by plural: the «two» form after a fractional number. A JS number is read by its
 * shortest decimal notation; one without an exact short notation (0.1 + 0.2) is a RangeError: pass a Rational.
 */
export function count(n: number | Rational, noun: Noun): string {
  const value = typeof n === 'number' ? exactOf(n) : n;
  return `${fmt(value)} ${plural(Math.abs(value.n) / value.d, noun.one, noun.few, noun.many)}`;
}
