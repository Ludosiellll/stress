import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MINUS } from '../engine/text';
import { TRAINING_FAMILIES } from '../modules/numseries/families';
import { generateItem } from '../modules/numseries/generate';
import { seriesTask } from '../modules/numseries/tasks';
import { checkAnswer, encodeAnswer } from '../modules/tasks/answer';
import { PATTERNS, type TaskPatternId } from '../modules/tasks/registry';
import { generateTask } from '../modules/tasks/select';
import type { AnswerSpec, TaskItem } from '../modules/tasks/types';
import { phoneInput } from '../session/taskSet';
import { KEYPAD_ROWS, applyKey, keysFor, type KeypadKey } from './keypad';

/**
 * The keypad of a number answer (phone spec §4.8, D4; plan Review Focus 3): one layout for every number; each key writes
 * its sign at the end of the field; the taps of keysFor(encodeAnswer(spec)) give a text that checkAnswer takes as right,
 * for every task of every kind that the keypad answers.
 */

const typeKeys = (keys: readonly KeypadKey[], from = ''): string => keys.reduce(applyKey, from);

/** The generators whose tasks the keypad answers — the sums, the percents, the problems, s_replace, the test's own — with their D range. */
const KEYPAD_KINDS = (Object.keys(PATTERNS) as TaskPatternId[])
  .map((id) => PATTERNS[id])
  .filter((def) => def.build !== null && ['mental', 'written', 'percent', 'problems', 'numseries', 'mock'].includes(def.exercise));

describe('the layout (phone spec §4.8)', () => {
  it('four rows: 1 2 3 −, 4 5 6 /, 7 8 9 space, «,» 0 «Стереть»', () => {
    expect(KEYPAD_ROWS).toEqual([
      ['1', '2', '3', '-'],
      ['4', '5', '6', '/'],
      ['7', '8', '9', ' '],
      [',', '0', 'erase'],
    ]);
  });
});

describe('applyKey (phone spec §4.8)', () => {
  it('each key writes its sign at the end; the minus is U+2212', () => {
    expect(typeKeys(['1', '2', '5'])).toBe('125');
    expect(typeKeys(['-', '4'])).toBe(`${MINUS}4`);
    expect(typeKeys(['3', ',', '5'])).toBe('3,5');
    expect(typeKeys(['7', '/', '1', '2'])).toBe('7/12');
    expect(typeKeys(['2', ' ', '1', '/', '3'])).toBe('2 1/3');
    expect(applyKey('12', '-')).toBe(`12${MINUS}`);
  });

  it('a space never into an empty field and never a second one in a row', () => {
    expect(applyKey('', ' ')).toBe('');
    expect(applyKey('2 ', ' ')).toBe('2 ');
    expect(typeKeys(['1', ' ', ' ', '2'])).toBe('1 2');
  });

  it('«Стереть» takes the last sign, its long press the whole field; both on an empty field leave it empty', () => {
    expect(applyKey('2 1/3', 'erase')).toBe('2 1/');
    expect(applyKey(MINUS, 'erase')).toBe('');
    expect(applyKey('', 'erase')).toBe('');
    expect(applyKey('2 1/3', 'clear')).toBe('');
    expect(applyKey('', 'clear')).toBe('');
  });

  it('no more than 32 signs: the 33rd is not taken (U-R44)', () => {
    const full = '1'.repeat(32);
    expect(applyKey('1'.repeat(31), '2')).toHaveLength(32);
    expect(applyKey(full, '2')).toBe(full);
    expect(applyKey(full, '-')).toBe(full);
    expect(applyKey(full, ' ')).toBe(full);
    expect(applyKey(full, 'erase')).toHaveLength(31);
  });

  it('the field of an outer keyboard may hold more than the keypad writes: the keys still work at its end', () => {
    expect(applyKey('1 ', ' ')).toBe('1 ');
    expect(applyKey('a😀', 'erase')).toBe('a');
  });
});

/** The table of §4.8: the answer, the taps, the text in the field. */
const TABLE: ReadonlyArray<readonly [AnswerSpec, string, string]> = [
  [{ kind: 'number', value: { n: 125, d: 1 }, forms: ['integer'], reduced: false, display: 'integer', places: null, unitLabel: null }, '125', '125'],
  [{ kind: 'number', value: { n: 12_500, d: 1 }, forms: ['integer'], reduced: false, display: 'integer', places: null, unitLabel: 'руб.' }, '12 500', '12 500'],
  [{ kind: 'number', value: { n: 7, d: 2 }, forms: ['integer', 'decimal'], reduced: false, display: 'decimal', places: null, unitLabel: null }, '3,5', '3,5'],
  [{ kind: 'number', value: { n: -4, d: 1 }, forms: ['integer'], reduced: false, display: 'integer', places: null, unitLabel: null }, '-4', `${MINUS}4`],
  [{ kind: 'number', value: { n: 7, d: 12 }, forms: ['fraction'], reduced: true, display: 'fraction', places: null, unitLabel: null }, '7/12', '7/12'],
  [{ kind: 'number', value: { n: 7, d: 3 }, forms: ['mixed'], reduced: true, display: 'mixed', places: null, unitLabel: null }, '2 1/3', '2 1/3'],
  [{ kind: 'number', value: { n: -7, d: 4 }, forms: ['mixed'], reduced: true, display: 'mixed', places: null, unitLabel: null }, '-1 3/4', `${MINUS}1 3/4`],
  [{ kind: 'number', value: { n: 35, d: 1 }, forms: ['integer'], reduced: false, display: 'integer', places: null, unitLabel: '%' }, '35', '35'],
];

describe('every kind of answer of §4.8 by its taps', () => {
  it.each(TABLE)('%#: %s', (spec, answer, field) => {
    const keys = keysFor(answer);
    expect(typeKeys(keys)).toBe(field);
    expect(checkAnswer(spec, field, 'training')).toEqual({ result: 'correct' });
  });

  it('keysFor reads the minus in either spelling and nothing that is not on the keypad', () => {
    expect(keysFor(`${MINUS}4`)).toEqual(['-', '4']);
    expect(keysFor('-4')).toEqual(['-', '4']);
    expect(() => keysFor('4%')).toThrow(RangeError);
    expect(() => keysFor('4.5')).toThrow(RangeError);
    expect(() => keysFor('Ж')).toThrow(RangeError);
  });
});

describe('the taps of the right answer are right, for every task the keypad answers (Review Focus 3)', () => {
  const right = (task: TaskItem): void => {
    expect(phoneInput(task)).toBe('keypad');
    const text = typeKeys(keysFor(encodeAnswer(task.answer)));
    expect(checkAnswer(task.answer, text, 'training'), `${task.id}: «${text}»`).toEqual({ result: 'correct' });
  };

  it('every generator of PATTERNS with a number answer (not the pairs), any seed, any target in its range', () => {
    expect(KEYPAD_KINDS.length).toBeGreaterThan(40);
    fc.assert(
      fc.property(
        fc.constantFrom(...KEYPAD_KINDS),
        fc.nat({ max: 0x7fffffff }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (def, seed, at) => {
          right(generateTask(def.id, seed, def.dMin + at * (def.dMax - def.dMin)));
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('every family of number series with a number answer, any seed and target', () => {
    const families = TRAINING_FAMILIES.filter((f) => f !== 'letters');
    fc.assert(
      fc.property(fc.constantFrom(...families), fc.nat({ max: 0x7fffffff }), fc.integer({ min: 700, max: 1500 }), (family, seed, targetD) => {
        right(seriesTask(generateItem(family, targetD, seed), targetD));
      }),
      { numRuns: 1000 },
    );
  });
});
