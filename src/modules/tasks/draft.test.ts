import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import { checkAnswer, encodeAnswer } from './answer';
import { UNIT_LABELS, answerLine, numberAnswer, textPrompt } from './draft';
import { rat } from './rational';
import type { AnswerForm, AnswerSpec } from './types';

const RUNS = { numRuns: 1000 };

const ALL_FORMS: readonly AnswerForm[] = ['integer', 'decimal', 'fraction', 'mixed'];
/** The notations of p_fracadd and p_fracmul (§2.4.3). */
const FRACTION_FORMS: readonly AnswerForm[] = ['integer', 'fraction', 'mixed'];

const displayOf = (spec: AnswerSpec): AnswerForm | null => (spec.kind === 'number' ? spec.display : null);

describe('UNIT_LABELS', () => {
  it('lists the sixteen unit labels that never change with the number (Р5)', () => {
    expect(UNIT_LABELS).toEqual(['руб.', 'ч', 'мин', 'с', 'дн.', 'км', 'м', 'см', 'кг', 'г', 'л', 'м³', 'га', '%', 'км/ч', 'м/с']);
  });
});

describe('numberAnswer', () => {
  it('by default accepts every notation, does not ask to reduce and has no places and no unit (§2.4.3)', () => {
    expect(numberAnswer(rat(5, 2))).toEqual({
      kind: 'number',
      value: { n: 5, d: 2 },
      forms: ALL_FORMS,
      reduced: false,
      display: 'decimal',
      places: null,
      unitLabel: null,
    });
  });

  it('shows the answer by default in the notation fmt would choose, if the forms accept it', () => {
    expect(displayOf(numberAnswer(rat(12)))).toBe('integer');
    expect(displayOf(numberAnswer(rat(12), { forms: ['fraction'], reduced: true }))).toBe('integer');
    expect(displayOf(numberAnswer(rat(7, 4), { forms: FRACTION_FORMS, reduced: true }))).toBe('mixed');
    expect(displayOf(numberAnswer(rat(3, 4), { forms: FRACTION_FORMS, reduced: true }))).toBe('fraction');
    expect(displayOf(numberAnswer(rat(100, 3)))).toBe('mixed');
    expect(displayOf(numberAnswer(rat(1, 3)))).toBe('fraction');
    // A finite decimal under the default forms is shown as fmt shows it: 1,75.
    expect(displayOf(numberAnswer(rat(7, 4)))).toBe('decimal');
  });

  it('otherwise shows it in the first accepted notation: a fraction, then a mixed number, or the other way for |x| > 1', () => {
    expect(displayOf(numberAnswer(rat(7, 4), { forms: ['fraction'], reduced: true }))).toBe('fraction');
    expect(displayOf(numberAnswer(rat(7, 4), { forms: ['integer', 'mixed'], reduced: true }))).toBe('mixed');
    expect(displayOf(numberAnswer(rat(3, 8), { forms: ['integer', 'decimal'] }))).toBe('decimal');
    expect(displayOf(numberAnswer(rat(3, 8), { forms: ['mixed'] }))).toBe('mixed');
    expect(displayOf(numberAnswer(rat(-7, 3), { forms: ['fraction'] }))).toBe('fraction');
  });

  it('keeps the options it is given', () => {
    expect(numberAnswer(rat(1538, 100), { forms: ['integer', 'decimal'], places: 2 })).toEqual({
      kind: 'number',
      value: { n: 769, d: 50 },
      forms: ['integer', 'decimal'],
      reduced: false,
      display: 'decimal',
      places: 2,
      unitLabel: null,
    });
    expect(numberAnswer(rat(100, 3), { display: 'mixed', unitLabel: '%' })).toMatchObject({ display: 'mixed', unitLabel: '%' });
    expect(numberAnswer(rat(15), { forms: ['integer', 'decimal'], display: 'decimal', places: 2 })).toMatchObject({ display: 'decimal', places: 2 });
  });

  it('rejects a unit label outside UNIT_LABELS (Р5)', () => {
    for (const unitLabel of ['руб', 'дней', 'лет', 'часов', '', 'руб. ']) {
      expect(() => numberAnswer(rat(3), { unitLabel })).toThrow(RangeError);
    }
    for (const unitLabel of UNIT_LABELS) expect(numberAnswer(rat(3), { unitLabel }).kind).toBe('number');
  });

  it('rejects an answer that its own shown notation would not pass', () => {
    // fmt cannot write it so.
    expect(() => numberAnswer(rat(5, 2), { display: 'integer' })).toThrow(RangeError);
    expect(() => numberAnswer(rat(9, 4), { display: 'decimal', places: 1 })).toThrow(RangeError);
    expect(() => numberAnswer(rat(1, 3), { display: 'decimal' })).toThrow(RangeError);
    // The forms do not accept what is shown.
    expect(() => numberAnswer(rat(1, 3), { forms: ['integer', 'decimal'] })).toThrow(RangeError);
    expect(() => numberAnswer(rat(3, 4), { forms: ['fraction'], display: 'decimal' })).toThrow(RangeError);
  });

  it('every answer it builds is correct when typed as encodeAnswer writes it, or it throws a RangeError (property, G8)', () => {
    const value = fc.tuple(fc.integer({ min: -1_000_000, max: 1_000_000 }), fc.integer({ min: 1, max: 1000 })).map(([n, d]) => rat(n, d));
    fc.assert(
      fc.property(value, fc.subarray([...ALL_FORMS]), fc.boolean(), (v, forms, reduced) => {
        let spec: AnswerSpec;
        try {
          spec = numberAnswer(v, { forms, reduced });
        } catch (e) {
          expect(e).toBeInstanceOf(RangeError);
          return;
        }
        expect(checkAnswer(spec, encodeAnswer(spec), 'training')).toEqual({ result: 'correct' });
      }),
      RUNS,
    );
  });

  it('takes every answer of task size under the default forms: up to 1 000 000, three places or a denominator up to 12', () => {
    const denominator = fc.oneof(fc.integer({ min: 1, max: 12 }), fc.constantFrom(20, 25, 40, 50, 100, 125, 200, 250, 500, 1000));
    const value = fc.tuple(fc.integer({ min: -1_000_000, max: 1_000_000 }), denominator).map(([n, d]) => rat(n, d));
    fc.assert(
      fc.property(value, (v) => {
        const spec = numberAnswer(v);
        expect(checkAnswer(spec, encodeAnswer(spec), 'training')).toEqual({ result: 'correct' });
      }),
      RUNS,
    );
    // A decimal of 13 digits cannot be typed (§2.4.1): such an answer is a RangeError, not a task nobody can solve.
    expect(() => numberAnswer(rat(999_999, 512))).toThrow(RangeError);
  });
});

describe('answerLine', () => {
  it('is «Ответ: {showAnswer}.»', () => {
    expect(answerLine(numberAnswer(rat(5, 2)))).toBe('Ответ: 2,5.');
    expect(answerLine(numberAnswer(rat(4), { unitLabel: 'ч' }))).toBe(`Ответ: 4${NBSP}ч.`);
    expect(answerLine(numberAnswer(rat(25), { unitLabel: '%' }))).toBe(`Ответ: 25${NBSP}%.`);
    expect(answerLine(numberAnswer(rat(12500)))).toBe(`Ответ: 12${NBSP}500.`);
    expect(answerLine(numberAnswer(rat(100, 3)))).toBe('Ответ: 33 1/3.');
    expect(answerLine(numberAnswer(rat(1538, 100), { forms: ['integer', 'decimal'], places: 2 }))).toBe('Ответ: 15,38.');
    expect(answerLine({ kind: 'letter', position: 5 })).toBe('Ответ: Д.');
  });

  it('adds no second dot after «руб.» and «дн.» (Р5)', () => {
    expect(answerLine(numberAnswer(rat(768), { unitLabel: 'руб.' }))).toBe(`Ответ: 768${NBSP}руб.`);
    expect(answerLine(numberAnswer(rat(3), { unitLabel: 'дн.' }))).toBe(`Ответ: 3${NBSP}дн.`);
  });

  it('shows an option by its text from the prompt (Р6), without a dot after its own end mark', () => {
    const prompt = { options: ['неопределённо', 'верно', 'неверно'], order: [2, 0, 1] };
    expect(answerLine({ kind: 'choice', key: 1, options: 3 }, prompt)).toBe('Ответ: неверно.');
    expect(answerLine({ kind: 'choice', key: 2, options: 3 }, prompt)).toBe('Ответ: неопределённо.');
    expect(answerLine({ kind: 'pick2', key: [0, 2] }, prompt)).toBe('Ответ: верно и неопределённо.');
    const marks = { options: ['Так и есть!', 'Нет.', 'Кто знает?'], order: [0, 1, 2] };
    expect(answerLine({ kind: 'choice', key: 0, options: 3 }, marks)).toBe('Ответ: Так и есть!');
    expect(answerLine({ kind: 'choice', key: 1, options: 3 }, marks)).toBe('Ответ: Нет.');
    expect(answerLine({ kind: 'choice', key: 2, options: 3 }, marks)).toBe('Ответ: Кто знает?');
    expect(() => answerLine({ kind: 'choice', key: 1, options: 3 })).toThrow(RangeError);
  });
});

describe('textPrompt', () => {
  it('is a text prompt; the lines are empty unless given (Р20)', () => {
    expect(textPrompt('Найди 15 % от 240.')).toEqual({ kind: 'text', text: 'Найди 15 % от 240.', lines: [] });
    expect(textPrompt('', ['48 + 27'])).toEqual({ kind: 'text', text: '', lines: ['48 + 27'] });
  });

  it('keeps its own copy of the lines', () => {
    const lines = ['3/4 + 1/6'];
    const prompt = textPrompt('Вычисли:', lines);
    lines.push('5 + 5');
    expect(prompt).toEqual({ kind: 'text', text: 'Вычисли:', lines: ['3/4 + 1/6'] });
  });
});
