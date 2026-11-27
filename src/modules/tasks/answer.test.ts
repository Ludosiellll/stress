import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import {
  checkAnswer,
  encodeAnswer,
  encodeChoice,
  encodeGiven,
  HINT_TEXT,
  parseNumber,
  showAnswer,
  type Check,
  type HintId,
  type ParsedNumber,
} from './answer';
import { rat, ratAdd, ratOfDec } from './rational';
import type { AnswerForm, AnswerSpec, Rational } from './types';

const RUNS = { numRuns: 1000 };

type NumberSpec = Extract<AnswerSpec, { kind: 'number' }>;
const ALL_FORMS: readonly AnswerForm[] = ['integer', 'decimal', 'fraction', 'mixed'];

function num(value: Rational, o: Partial<Omit<NumberSpec, 'kind' | 'value'>> = {}): NumberSpec {
  return { kind: 'number', value, forms: ALL_FORMS, reduced: false, display: 'decimal', places: null, unitLabel: null, ...o };
}

const CORRECT: Check = { result: 'correct' };
const WRONG: Check = { result: 'wrong' };
const hint = (h: HintId): Check => ({ result: 'hint', hint: h });

/** The check in training and in «Как на тесте». */
function both(spec: AnswerSpec, given: string | null): [Check, Check] {
  return [checkAnswer(spec, given, 'training'), checkAnswer(spec, given, 'mock')];
}

const read = (raw: string, percent = false): ParsedNumber => parseNumber(raw, { percent });
const ok = (value: Rational, form: AnswerForm, reduced = true): ParsedNumber => ({ ok: true, value, form, reduced });

/** U+2212, U+2013, U+2014, U+2010, U+2011, U+FE63, U+FF0D (§2.4.1). */
const DASHES = ['−', '–', '—', '‐', '‑', '﹣', '－'];

describe('parseNumber: accepted (§2.4.1)', () => {
  it.each<[string, ParsedNumber]>([
    ['12', ok(rat(12), 'integer')],
    ['007', ok(rat(7), 'integer')],
    ['-3', ok(rat(-3), 'integer')],
    ['2,5', ok(rat(5, 2), 'decimal')],
    ['2.5', ok(rat(5, 2), 'decimal')],
    ['3,0', ok(rat(3), 'decimal')],
    ['0,50', ok(rat(1, 2), 'decimal')],
    ['2/5', ok(rat(2, 5), 'fraction')],
    ['2 / 5', ok(rat(2, 5), 'fraction')],
    ['2/ 5', ok(rat(2, 5), 'fraction')],
    ['2/4', ok(rat(1, 2), 'fraction', false)],
    ['1 3/4', ok(rat(7, 4), 'mixed')],
    ['1 3 / 4', ok(rat(7, 4), 'mixed')],
    ['−1 3/4', ok(rat(-7, 4), 'mixed')],
    ['1 6/8', ok(rat(7, 4), 'mixed', false)],
    ['12 500', ok(rat(12500), 'integer')],
    ['1 234 567', ok(rat(1234567), 'integer')],
    ['12 500,25', ok(rat(50001, 4), 'decimal')],
    ['½', ok(rat(1, 2), 'fraction')],
    ['−½', ok(rat(-1, 2), 'fraction')],
    ['1⅔', ok(rat(5, 3), 'mixed')],
    ['1 ⅔', ok(rat(5, 3), 'mixed')],
    ['¾', ok(rat(3, 4), 'fraction')],
    ['-0', ok(rat(0), 'integer')],
    ['  42  ', ok(rat(42), 'integer')],
    ['12 500', ok(rat(12500), 'integer')],
    ['12 500', ok(rat(12500), 'integer')],
    ['12 500', ok(rat(12500), 'integer')],
    ['1  3/4', ok(rat(7, 4), 'mixed')],
    [' -5 ', ok(rat(-5), 'integer')],
    ['-1 234 567 890,1', ok(ratOfDec(-12345678901, 1), 'decimal')],
    ['123456789012', ok(rat(123456789012), 'integer')],
  ])('reads %j', (raw, expected) => {
    expect(read(raw)).toEqual(expected);
  });

  it.each(['-', ...DASHES])('reads %j as a minus', (dash) => {
    expect(read(`${dash}3`)).toEqual(ok(rat(-3), 'integer'));
    expect(read(`${dash}2,5`)).toEqual(ok(rat(-5, 2), 'decimal'));
  });

  it('expands every single-character fraction', () => {
    const glyphs: ReadonlyArray<[string, number, number]> = [
      ['½', 1, 2],
      ['⅓', 1, 3],
      ['⅔', 2, 3],
      ['¼', 1, 4],
      ['¾', 3, 4],
      ['⅕', 1, 5],
      ['⅖', 2, 5],
      ['⅗', 3, 5],
      ['⅘', 4, 5],
      ['⅙', 1, 6],
      ['⅚', 5, 6],
      ['⅛', 1, 8],
      ['⅜', 3, 8],
      ['⅝', 5, 8],
      ['⅞', 7, 8],
    ];
    for (const [glyph, n, d] of glyphs) {
      expect(read(glyph)).toEqual(ok(rat(n, d), 'fraction'));
      expect(read(`2${glyph}`)).toEqual(ok(rat(2 * d + n, d), 'mixed'));
    }
  });

  it('drops one percent sign at the end when the answer is in percent', () => {
    expect(read('50 %', true)).toEqual(ok(rat(50), 'integer'));
    expect(read('50%', true)).toEqual(ok(rat(50), 'integer'));
    expect(read('12,5 %', true)).toEqual(ok(rat(25, 2), 'decimal'));
    expect(read('50', true)).toEqual(ok(rat(50), 'integer'));
  });
});

describe('parseNumber: rejected (§2.4.1)', () => {
  const syntax: ParsedNumber = { ok: false, reason: 'syntax' };

  it.each(['', '   ', ' '])('reads %j as empty', (raw) => {
    expect(read(raw)).toEqual({ ok: false, reason: 'empty' });
  });

  it.each([
    '+5',
    ',5',
    '5,',
    '.5',
    '12 50',
    '1 2 3/4',
    '1/2/3',
    'abc',
    '- 5',
    '--5',
    '5-',
    '1,2,3',
    '1 000 3/4',
    '12 500/3 1',
    '1e3',
    '٣',
    '50%%',
  ])('rejects %j as syntax', (raw) => {
    expect(read(raw, true)).toEqual(syntax);
  });

  it('rejects a percent sign when the answer is not in percent', () => {
    expect(read('50%')).toEqual(syntax);
    expect(read('50 %')).toEqual(syntax);
  });

  it('rejects more than 16 characters and more than 12 digits', () => {
    expect(read('1 234 567 890,12')).toEqual(ok(ratOfDec(123456789012, 2), 'decimal'));
    expect(read('-1 234 567 890,12')).toEqual(syntax);
    expect(read('1234567890123')).toEqual(syntax);
    expect(read('123456,789012')).toEqual(ok(ratOfDec(123456789012, 6), 'decimal'));
    expect(read('123456,7890123')).toEqual(syntax);
  });

  it('reports a zero denominator and an improper mixed number', () => {
    expect(read('3/0')).toEqual({ ok: false, reason: 'zero_denominator' });
    expect(read('1 3/0')).toEqual({ ok: false, reason: 'zero_denominator' });
    expect(read('1 7/4')).toEqual({ ok: false, reason: 'improper_mixed' });
    expect(read('1 4/4')).toEqual({ ok: false, reason: 'improper_mixed' });
  });
});

describe('parseNumber(encodeAnswer(spec)) returns the value (property)', () => {
  // Ranges keep the answer and the answer plus one within 12 digits and 16 characters.
  const integers = fc.integer({ min: -99_999_999_999, max: 99_999_999_999 }).map((n) => num(rat(n), { display: 'integer' }));
  const decimals = fc
    .tuple(fc.integer({ min: -99_999, max: 99_999 }), fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 6 }), fc.boolean())
    .map(([digits, scale, extra, fixed]) =>
      num(ratOfDec(digits, scale), { display: 'decimal', places: fixed ? Math.min(6, scale + extra) : null }),
    );
  const fractions = fc
    .tuple(fc.integer({ min: -99_999, max: 99_999 }), fc.integer({ min: 1, max: 99_999 }))
    .map(([n, d]) => num(rat(n, d), { display: 'fraction' }));
  const mixed = fc
    .tuple(fc.integer({ min: 0, max: 9999 }), fc.integer({ min: 2, max: 999 }), fc.nat(), fc.boolean())
    .map(([whole, d, k, negative]) => {
      const n = whole * d + 1 + (k % (d - 1));
      return num(rat(negative ? -n : n, d), { display: 'mixed' });
    });

  it.each([
    ['integers', integers],
    ['decimals', decimals],
    ['fractions', fractions],
    ['mixed numbers', mixed],
  ])('%s', (_name, specs) => {
    fc.assert(
      fc.property(specs, (spec) => {
        expect(read(encodeAnswer(spec))).toMatchObject({ ok: true, value: spec.value });
        expect(read(showAnswer(spec))).toMatchObject({ ok: true, value: spec.value });
        expect(checkAnswer(spec, encodeAnswer(spec), 'training')).toEqual(CORRECT);
        expect(checkAnswer(spec, showAnswer(spec), 'training')).toEqual(CORRECT);
        const plusOne = num(ratAdd(spec.value, rat(1)), { display: spec.display, places: spec.places });
        expect(checkAnswer(spec, encodeAnswer(plusOne), 'training')).toEqual(WRONG);
      }),
      RUNS,
    );
  });
});

describe('checkAnswer (§2.4.2)', () => {
  it('no answer is wrong for every kind of answer', () => {
    expect(both(num(rat(5)), null)).toEqual([WRONG, WRONG]);
    expect(both({ kind: 'choice', key: 2, options: 4 }, null)).toEqual([WRONG, WRONG]);
    expect(both({ kind: 'pick2', key: [1, 4] }, null)).toEqual([WRONG, WRONG]);
    expect(both({ kind: 'letter', position: 5 }, null)).toEqual([WRONG, WRONG]);
  });

  it('an unreadable answer gets the hint of its reason in both modes', () => {
    const spec = num(rat(5));
    expect(both(spec, 'abc')).toEqual([hint('syntax'), hint('syntax')]);
    expect(both(spec, '  ')).toEqual([hint('empty'), hint('empty')]);
    expect(both(spec, '3/0')).toEqual([hint('zero_denominator'), hint('zero_denominator')]);
    expect(both(spec, '1 7/4')).toEqual([hint('improper_mixed'), hint('improper_mixed')]);
  });

  it('a rounded or truncated decimal of an answer without a finite decimal gets exact (L-R7)', () => {
    const third = num(rat(100, 3), { display: 'mixed' });
    for (const given of ['33,3', '33,33', '33.333']) expect(both(third, given)).toEqual([hint('exact'), CORRECT]);
    for (const given of ['33,4', '33,34', '33', '−33,3', '33,2']) expect(both(third, given)).toEqual([WRONG, WRONG]);
    expect(both(third, '33 1/3')).toEqual([CORRECT, CORRECT]);
    const sixteenTwoThirds = num(rat(50, 3), { display: 'mixed' });
    for (const given of ['16,7', '16,6']) expect(both(sixteenTwoThirds, given)).toEqual([hint('exact'), CORRECT]);
    expect(both(sixteenTwoThirds, '16,5')).toEqual([WRONG, WRONG]);
    const twoThirds = num(rat(2, 3), { display: 'fraction' });
    for (const given of ['0,67', '0,66', '0,667', '0,666']) expect(both(twoThirds, given)).toEqual([hint('exact'), CORRECT]);
    for (const given of ['0,7', '0,6', '0,68', '0,65']) expect(both(twoThirds, given)).toEqual([WRONG, WRONG]);
    const seventh = num(rat(1, 7), { display: 'fraction' });
    expect(both(seventh, '0,14')).toEqual([hint('exact'), CORRECT]);
    for (const given of ['0,1', '0,15', '0,13']) expect(both(seventh, given)).toEqual([WRONG, WRONG]);
    // Fewer than 2 places and fewer than 3 significant digits: too rough even when correctly rounded.
    const tenThirds = num(rat(10, 3), { display: 'mixed' });
    expect(both(tenThirds, '3,3')).toEqual([WRONG, WRONG]);
    expect(both(tenThirds, '3,33')).toEqual([hint('exact'), CORRECT]);
    const minusTwoThirds = num(rat(-2, 3), { display: 'fraction' });
    for (const given of ['−0,67', '−0,66']) expect(both(minusTwoThirds, given)).toEqual([hint('exact'), CORRECT]);
    for (const given of ['0,67', '−0,68']) expect(both(minusTwoThirds, given)).toEqual([WRONG, WRONG]);
    expect(both(num(rat(5, 2)), '2,4')).toEqual([WRONG, WRONG]);
  });

  it('a zero is never an approximation of a non-zero answer (L-R7)', () => {
    expect(both(num(rat(1, 300), { display: 'fraction' }), '0,00')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(1, 300), { display: 'fraction' }), '0,003')).toEqual([hint('exact'), CORRECT]);
    expect(both(num(rat(-1, 3000), { display: 'fraction' }), '−0,000')).toEqual([WRONG, WRONG]);
  });

  describe('approximations of an answer without a finite decimal (property, L-R7)', () => {
    const repeating = fc
      .tuple(fc.integer({ min: -99_999, max: 99_999 }), fc.integer({ min: 1, max: 999 }), fc.constantFrom(3, 7, 9, 11, 13))
      .map(([p, q, f]) => rat(p, q * f))
      .filter((value) => value.n !== 0 && value.d % 2 !== 0 && value.d % 5 !== 0 && value.d > 1);
    /** value × 10^places truncated toward zero and rounded half away from zero, on BigInt. */
    const atPlaces = (value: Rational, places: number): { truncated: bigint; rounded: bigint } => {
      const sign = value.n < 0 ? -1n : 1n;
      const scaled = sign * BigInt(value.n) * 10n ** BigInt(places);
      const d = BigInt(value.d);
      return { truncated: (sign * scaled) / d, rounded: sign * ((2n * scaled + d) / (2n * d)) };
    };
    const typedDecimal = (digits: bigint, places: number): string =>
      encodeAnswer(num(ratOfDec(Number(digits), places), { display: 'decimal', places }));

    it('a decimal more than one unit of its last place away is never accepted', () => {
      fc.assert(
        fc.property(repeating, fc.integer({ min: 1, max: 4 }), fc.integer({ min: -5, max: 5 }), (value, places, k) => {
          const digits = atPlaces(value, places).truncated + BigInt(k);
          const gap = digits * BigInt(value.d) - BigInt(value.n) * 10n ** BigInt(places);
          fc.pre((gap < 0n ? -gap : gap) > BigInt(value.d));
          expect(both(num(value, { display: 'mixed' }), typedDecimal(digits, places))).toEqual([WRONG, WRONG]);
        }),
        RUNS,
      );
    });

    it('the value rounded or truncated at 2 to 4 places gets exact', () => {
      fc.assert(
        fc.property(repeating, fc.integer({ min: 2, max: 4 }), fc.boolean(), (value, places, round) => {
          const { truncated, rounded } = atPlaces(value, places);
          const digits = round ? rounded : truncated;
          // A zero is never accepted: a value below one unit of the place has no approximation there.
          fc.pre(digits !== 0n);
          const typed = typedDecimal(digits, places);
          expect(both(num(value, { display: 'mixed' }), typed)).toEqual([hint('exact'), CORRECT]);
        }),
        RUNS,
      );
    });
  });

  it('more places than asked, within half a unit of the last place, gets round (Р25)', () => {
    const spec = num(rat(1538, 100), { forms: ['integer', 'decimal'], places: 2 });
    for (const given of ['15,385', '15,384', '15,3846', '15,375']) expect(both(spec, given)).toEqual([hint('round'), CORRECT]);
    for (const given of ['15,386', '15,39', '15,3749', '15,37']) expect(both(spec, given)).toEqual([WRONG, WRONG]);
    for (const given of ['15,38', '15,380']) expect(both(spec, given)).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(1538, 100)), '15,384')).toEqual([WRONG, WRONG]);
  });

  it('a dot before three digits when the answer is a thousand times larger gets thousands', () => {
    expect(both(num(rat(1500)), '1.500')).toEqual([hint('thousands'), CORRECT]);
    expect(both(num(rat(12500)), '12.500')).toEqual([hint('thousands'), CORRECT]);
    expect(both(num(rat(-1500)), '−1.500')).toEqual([hint('thousands'), CORRECT]);
    expect(both(num(rat(1500)), '1500')).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(1500)), `1${NBSP}500`)).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(1500)), '1 500')).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(3, 2)), '1.500')).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(1500)), '1,500')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(15000)), '1.500')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(123456)), '123.456')).toEqual([WRONG, WRONG]);
  });

  it('a leading zero before the dot is never a thousands separator', () => {
    expect(both(num(rat(500)), '0.500')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(500)), '00.500')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(5000)), '05.000')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(-500)), '−0.500')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(1, 2)), '0.500')).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(1500)), '1.500')).toEqual([hint('thousands'), CORRECT]);
  });

  it('another value is wrong', () => {
    expect(both(num(rat(12)), '13')).toEqual([WRONG, WRONG]);
    expect(both(num(rat(12)), '-12')).toEqual([WRONG, WRONG]);
  });

  it('by default every notation of the value is correct: 0,5 = 1/2 = 2/4', () => {
    const half = num(rat(1, 2));
    for (const given of ['0,5', '1/2', '2/4', '0,50', '½', '0.5', '0 1/2']) expect(both(half, given)).toEqual([CORRECT, CORRECT]);
  });

  it('a notation outside forms gets the hint of the first non-integer form (Р7)', () => {
    const fraction = num(rat(3, 8), { forms: ['fraction'], reduced: true, display: 'fraction' });
    expect(both(fraction, '0,375')).toEqual([hint('form_fraction'), CORRECT]);
    expect(both(fraction, '0 3/8')).toEqual([hint('form_fraction'), CORRECT]);
    expect(both(fraction, '6/16')).toEqual([hint('reduce'), CORRECT]);
    expect(both(fraction, '3/8')).toEqual([CORRECT, CORRECT]);
    const decimal = num(rat(3, 8), { forms: ['integer', 'decimal'] });
    expect(both(decimal, '3/8')).toEqual([hint('form_decimal'), CORRECT]);
    expect(both(decimal, '0,375')).toEqual([CORRECT, CORRECT]);
    const mixed = num(rat(7, 4), { forms: ['integer', 'mixed'], reduced: true, display: 'mixed' });
    expect(both(mixed, '7/4')).toEqual([hint('form_mixed'), CORRECT]);
    expect(both(mixed, '1,75')).toEqual([hint('form_mixed'), CORRECT]);
    expect(both(mixed, '1 6/8')).toEqual([hint('reduce'), CORRECT]);
    expect(both(mixed, '1 3/4')).toEqual([CORRECT, CORRECT]);
    const fracMixed = num(rat(7, 4), { forms: ['integer', 'fraction', 'mixed'], reduced: true, display: 'mixed' });
    expect(both(fracMixed, '1,75')).toEqual([hint('form_fraction'), CORRECT]);
    expect(both(fracMixed, '7/4')).toEqual([CORRECT, CORRECT]);
  });

  it('checks the notation before the reduction (Р7)', () => {
    const mixed = num(rat(7, 4), { forms: ['integer', 'mixed'], reduced: true, display: 'mixed' });
    expect(both(mixed, '14/8')).toEqual([hint('form_mixed'), CORRECT]);
  });

  it('accepts an integer value written as an integer whatever the forms (Р7)', () => {
    const three = num(rat(3), { forms: ['fraction'], reduced: true, display: 'fraction' });
    expect(both(three, '3')).toEqual([CORRECT, CORRECT]);
    expect(both(three, '3/1')).toEqual([CORRECT, CORRECT]);
    expect(both(three, '6/2')).toEqual([hint('reduce'), CORRECT]);
    expect(both(three, '3,0')).toEqual([hint('form_fraction'), CORRECT]);
  });

  it('takes a proper fraction as the mixed notation of a value below one', () => {
    const spec = num(rat(3, 4), { forms: ['integer', 'mixed'], reduced: true, display: 'mixed' });
    expect(both(spec, '3/4')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, '6/8')).toEqual([hint('reduce'), CORRECT]);
    expect(both(spec, '0,75')).toEqual([hint('form_mixed'), CORRECT]);
  });

  it('accepts any notation of the value when forms name no form besides integer', () => {
    const spec = num(rat(3), { forms: ['integer'], reduced: true, display: 'integer' });
    expect(both(spec, '3,0')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, '6/2')).toEqual([hint('reduce'), CORRECT]);
  });

  it('reads a percent sign only when the unit is percent', () => {
    expect(both(num(rat(50), { unitLabel: '%' }), '50 %')).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(50), { unitLabel: '%' }), '50%')).toEqual([CORRECT, CORRECT]);
    expect(both(num(rat(50), { unitLabel: 'руб.' }), '50%')).toEqual([hint('syntax'), hint('syntax')]);
  });

  it('choice: the option number must equal the key', () => {
    const spec: AnswerSpec = { kind: 'choice', key: 2, options: 4 };
    expect(both(spec, '#3')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, '#1')).toEqual([WRONG, WRONG]);
    expect(both(spec, '3')).toEqual([WRONG, WRONG]);
    expect(both(spec, '#3+#1')).toEqual([WRONG, WRONG]);
  });

  it('pick2: both option numbers in any order', () => {
    const spec: AnswerSpec = { kind: 'pick2', key: [1, 4] };
    expect(both(spec, '#2+#5')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, '#5+#2')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, '#2+#4')).toEqual([WRONG, WRONG]);
    expect(both(spec, '#2+#2')).toEqual([WRONG, WRONG]);
    expect(both(spec, '#2')).toEqual([WRONG, WRONG]);
    expect(both(spec, '#2+5')).toEqual([WRONG, WRONG]);
  });

  it('letter: the position must be equal; anything but a letter gets the hint', () => {
    const spec: AnswerSpec = { kind: 'letter', position: 5 };
    expect(both(spec, 'Д')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, 'д')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, ' Д ')).toEqual([CORRECT, CORRECT]);
    expect(both(spec, 'Г')).toEqual([WRONG, WRONG]);
    expect(both(spec, '5')).toEqual([hint('letter'), hint('letter')]);
    expect(both(spec, '')).toEqual([hint('letter'), hint('letter')]);
    expect(both(spec, 'ДД')).toEqual([hint('letter'), hint('letter')]);
  });
});

describe('checkAnswer on any typed text (property)', () => {
  const typed = fc.oneof(
    fc.string({ unit: fc.constantFrom('0', '1', '5', '9', ' ', ',', '.', '/', '-', '−', '+', '%', '½', '⅔', ' ', 'а'), maxLength: 20 }),
    fc.string({ unit: 'grapheme', maxLength: 20 }),
  );
  const specs: AnswerSpec[] = [
    num(rat(100, 3), { display: 'mixed' }),
    num(rat(1538, 100), { forms: ['integer', 'decimal'], places: 2, unitLabel: '%' }),
    num(rat(3, 8), { forms: ['fraction'], reduced: true, display: 'fraction' }),
    num(rat(-1500), { display: 'integer' }),
    { kind: 'choice', key: 2, options: 4 },
    { kind: 'pick2', key: [1, 4] },
    { kind: 'letter', position: 5 },
  ];

  it('never throws, and in «Как на тесте» a hint is only about an unreadable answer', () => {
    fc.assert(
      fc.property(typed, fc.constantFrom(...specs), (given, spec) => {
        const mock = checkAnswer(spec, given, 'mock');
        const training = checkAnswer(spec, given, 'training');
        if (mock.result === 'hint') {
          expect(['syntax', 'empty', 'zero_denominator', 'improper_mixed', 'letter']).toContain(mock.hint);
          expect(training).toEqual(mock);
        } else if (training.result === 'hint') {
          expect(mock).toEqual(CORRECT);
        } else {
          expect(training).toEqual(mock);
        }
      }),
      RUNS,
    );
  });
});

describe('HINT_TEXT', () => {
  it('holds the texts of §2.4.2 word for word', () => {
    const example = 'Введи число. Примеры: 12 · −3 · 2,5 · 2/5 · 1 3/4';
    expect(HINT_TEXT).toEqual({
      syntax: example,
      empty: example,
      zero_denominator: 'В знаменателе не может быть нуля.',
      improper_mixed: 'Дробная часть должна быть меньше единицы: 1 3/4, а не 1 7/4.',
      form_decimal: 'Запиши ответ десятичной дробью, например 0,25.',
      form_fraction: 'Запиши ответ обыкновенной дробью, например 3/4.',
      form_mixed: 'Выдели целую часть, например 1 3/4.',
      reduce: 'Сократи дробь до конца.',
      exact: 'Это число не записывается конечной десятичной дробью. Запиши его дробью, например 33 1/3.',
      round: 'Округли до сотых.',
      thousands: 'Тысячи пиши без точки: 1500 или 1 500.',
      letter: 'Введи букву.',
    });
  });
});

describe('showAnswer (§2.4.4)', () => {
  const prompt = { options: ['синий', 'красный', 'белый', 'зелёный', 'чёрный'], order: [3, 0, 4, 1, 2] };

  it('writes a number in Russian notation with its unit after a no-break space', () => {
    expect(showAnswer(num(rat(-3), { display: 'integer' }))).toBe('−3');
    expect(showAnswer(num(rat(5, 2)))).toBe('2,5');
    expect(showAnswer(num(rat(3, 4), { display: 'fraction' }))).toBe('3/4');
    expect(showAnswer(num(rat(7, 4), { display: 'mixed' }))).toBe('1 3/4');
    expect(showAnswer(num(rat(12500), { display: 'integer' }))).toBe(`12${NBSP}500`);
    expect(showAnswer(num(rat(1429, 100), { places: 2 }))).toBe('14,29');
    expect(showAnswer(num(rat(4), { display: 'integer', unitLabel: 'ч' }))).toBe(`4${NBSP}ч`);
    expect(showAnswer(num(rat(768), { display: 'integer', unitLabel: 'руб.' }))).toBe(`768${NBSP}руб.`);
    expect(showAnswer(num(rat(25), { display: 'integer', unitLabel: '%' }))).toBe(`25${NBSP}%`);
  });

  it('writes the text of the option, taken from the prompt (Р6)', () => {
    // options[i] is the original option order[i]: key 2 is shown last, keys 1 and 4 fourth and third.
    expect(showAnswer({ kind: 'choice', key: 2, options: 5 }, prompt)).toBe('чёрный');
    expect(showAnswer({ kind: 'pick2', key: [1, 4] }, prompt)).toBe('зелёный и белый');
  });

  it('refuses options without a prompt or with a key the prompt does not have', () => {
    expect(() => showAnswer({ kind: 'choice', key: 2, options: 5 })).toThrow(RangeError);
    expect(() => showAnswer({ kind: 'pick2', key: [1, 4] })).toThrow(RangeError);
    expect(() => showAnswer({ kind: 'choice', key: 7, options: 8 }, prompt)).toThrow(RangeError);
  });

  it('writes the letter', () => {
    expect(showAnswer({ kind: 'letter', position: 5 })).toBe('Д');
    expect(showAnswer({ kind: 'letter', position: 32 })).toBe('Я');
    expect(() => showAnswer({ kind: 'letter', position: 33 })).toThrow(RangeError);
  });
});

describe('encodeAnswer, encodeGiven, encodeChoice (§2.4.4)', () => {
  it('encodes the answer for answer_text', () => {
    expect(encodeAnswer(num(rat(-3), { display: 'integer' }))).toBe('-3');
    expect(encodeAnswer(num(rat(5, 2)))).toBe('2,5');
    expect(encodeAnswer(num(rat(3, 4), { display: 'fraction' }))).toBe('3/4');
    expect(encodeAnswer(num(rat(7, 4), { display: 'mixed' }))).toBe('1 3/4');
    expect(encodeAnswer(num(rat(-7, 4), { display: 'mixed' }))).toBe('-1 3/4');
    expect(encodeAnswer(num(rat(1538, 100), { places: 2 }))).toBe('15,38');
    expect(encodeAnswer(num(rat(15), { places: 2 }))).toBe('15,00');
    expect(encodeAnswer(num(rat(12500), { display: 'integer', unitLabel: 'руб.' }))).toBe('12500');
    expect(encodeAnswer({ kind: 'choice', key: 2, options: 4 })).toBe('#3');
    expect(encodeAnswer({ kind: 'pick2', key: [1, 4] })).toBe('#2+#5');
    expect(encodeAnswer({ kind: 'letter', position: 5 })).toBe('Д');
    expect(() => encodeAnswer({ kind: 'letter', position: 0 })).toThrow(RangeError);
  });

  it('encodes the given answer for given_text', () => {
    expect(encodeGiven(num(rat(-7, 4)), ' −1  3/4 ')).toBe('-1 3/4');
    expect(encodeGiven(num(rat(12500)), `12${NBSP}500`)).toBe('12 500');
    expect(encodeGiven(num(rat(5, 3)), '1⅔')).toBe('1 2/3');
    expect(encodeGiven(num(rat(50), { unitLabel: '%' }), '50 %')).toBe('50');
    expect(encodeGiven(num(rat(50)), '50 %')).toBe('50 %');
    expect(encodeGiven(num(rat(5)), 'abc')).toBe('abc');
    expect(encodeGiven({ kind: 'choice', key: 2, options: 4 }, '#3')).toBe('#3');
    expect(encodeGiven({ kind: 'pick2', key: [1, 4] }, '#2+#5')).toBe('#2+#5');
    expect(encodeGiven({ kind: 'letter', position: 5 }, 'д')).toBe('д');
    expect(encodeGiven(num(rat(5)), null)).toBeNull();
    expect(encodeGiven({ kind: 'choice', key: 2, options: 4 }, null)).toBeNull();
  });

  it('encodes the chosen options in ascending order', () => {
    expect(encodeChoice([4, 1])).toBe('#2+#5');
    expect(encodeChoice([2])).toBe('#3');
    expect(checkAnswer({ kind: 'pick2', key: [1, 4] }, encodeChoice([4, 1]), 'training')).toEqual(CORRECT);
    expect(checkAnswer({ kind: 'choice', key: 0, options: 2 }, encodeChoice([0]), 'mock')).toEqual(CORRECT);
  });
});
