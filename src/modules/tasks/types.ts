/** The task framework of «Счёт и логика» (spec §2.2). */

export type AnswerForm = 'integer' | 'decimal' | 'fraction' | 'mixed';

/** An exact rational number: d > 0, gcd(|n|, d) = 1. An integer has d = 1. */
export interface Rational { n: number; d: number }

export type AnswerSpec =
  | {
      kind: 'number';
      value: Rational;
      /** The notations the answer is accepted in (§2.4.3). 'integer' is always implied when the value is an integer. */
      forms: readonly AnswerForm[];
      /** A common fraction and the fractional part of a mixed number must be in lowest terms. */
      reduced: boolean;
      /** How the correct answer is shown. */
      display: AnswerForm;
      /** Decimal places when shown (tasks «round to hundredths»); null — no trailing zeros. */
      places: number | null;
      /** The unit next to the answer field and the correct answer («ч», «руб.», «км», «%»); it is not typed. null — no unit. With '%' the field accepts a % sign at the end. */
      unitLabel: string | null;
    }
  /** One option of `options`; `key` is the option's number in the original (unshuffled) order, from zero. */
  | { kind: 'choice'; key: number; options: number }
  /** Two options of five; both numbers in the original order, ascending. */
  | { kind: 'pick2'; key: readonly [number, number] }
  /** A letter series: the letter's position 1…32 (the alphabet without Ё). */
  | { kind: 'letter'; position: number };
