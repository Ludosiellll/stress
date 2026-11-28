import { describe, expect, it } from 'vitest';
import { LOGIC_EXERCISE_IDS } from '../../engine/types';
import { findForbidden } from './glossary';
import { KEY_CAPS, KEY_NAMES, LETTER_HINT_PHONE, PAUSE_LABELS, RULE_KEYS, SET_BUTTONS, SKIP_NOTE, taskCount, timeLeftParts } from './phone';

/** The strings of a set by touch (phone spec §4.6–§4.12), word for word; none names a key of a keyboard or a word of the glossary. */

const KEYBOARD = /Enter|Пробел|Esc|клавиш/u;

describe('the words of a set on the phone (phone spec §4.6–§4.12)', () => {
  it('the rule: the skip, the letter', () => {
    expect(SKIP_NOTE).toBe('„Пропустить“ засчитывается как ошибка.');
    expect(LETTER_HINT_PHONE).toBe('Ответ — русская буква. Алфавит без Ё.');
  });

  it('the keys of each rule (§4.6): the comma for a number (not the row «0…N»), the slash and the space where the rule speaks of fractions; none for options', () => {
    const comma = { key: ',', meaning: 'запятая: 2,5' };
    const fractions = [comma, { key: '/', meaning: 'дробь: 2/5' }, { key: ' ', meaning: 'смешанное число: 1 3/4' }];
    expect(RULE_KEYS).toEqual({
      mental: [comma],
      written: fractions,
      percent: fractions,
      problems: fractions,
      numseries: fractions,
      words: [],
      proverbs: [],
      inference: [],
      details: [],
    });
    expect(Object.keys(RULE_KEYS).sort()).toEqual([...LOGIC_EXERCISE_IDS].sort());
  });

  it('the pause and the buttons of a set', () => {
    expect(PAUSE_LABELS).toEqual({ title: 'Пауза', resume: 'Продолжить', exit: 'Закончить на сегодня' });
    expect(SET_BUTTONS).toEqual({ pause: 'Пауза', skip: 'Пропустить', answer: 'Ответить', next: 'Дальше' });
  });

  it('the keypad: digits as they are, the minus «−», «пробел», «Стереть»', () => {
    expect(KEY_CAPS['-']).toBe('−');
    expect(KEY_CAPS[' ']).toBe('пробел');
    expect(KEY_CAPS.erase).toBe('Стереть');
    expect(KEY_CAPS['7']).toBe('7');
    expect(KEY_NAMES).toEqual({ ',': 'запятая', '-': 'минус', '/': 'дробь' });
  });

  it('«3 из 8»; «Осталось: 48 с» in two parts, the seconds and their unit kept together', () => {
    expect(taskCount(3, 8)).toBe('3 из 8');
    expect(timeLeftParts(47_200)).toEqual({ word: 'Осталось:', value: '48 с' });
    expect(timeLeftParts(0)).toEqual({ word: 'Осталось:', value: '0 с' });
  });

  it('no word of the glossary, no key of a keyboard', () => {
    const texts = [
      SKIP_NOTE,
      LETTER_HINT_PHONE,
      ...Object.values(RULE_KEYS).flatMap((keys) => keys.map((k) => k.meaning)),
      ...Object.values(PAUSE_LABELS),
      ...Object.values(SET_BUTTONS),
      ...Object.values(KEY_CAPS),
      ...Object.values(KEY_NAMES),
      taskCount(3, 8),
    ];
    for (const text of texts) {
      expect(findForbidden(text), text).toEqual([]);
      expect(text, text).not.toMatch(KEYBOARD);
    }
  });
});
