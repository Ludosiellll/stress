import { MINUS } from '../engine/text';

/**
 * The keypad of a number answer on the phone (phone spec §4.8, D4): one layout for every number, so it never tells the
 * form of the answer and the screen never jumps (the system keyboard does not open). Each key writes its sign at the end
 * of the field; «Стереть» takes the last one, its long press the whole field.
 */

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | ',' | '-' | '/' | ' ' | 'erase' | 'clear';

/** The rows of §4.8: «1 2 3 −», «4 5 6 /», «7 8 9 пробел», «, 0 Стереть» («Стереть» two keys wide; `clear` is its long press). */
export const KEYPAD_ROWS: readonly (readonly KeypadKey[])[] = [
  ['1', '2', '3', '-'],
  ['4', '5', '6', '/'],
  ['7', '8', '9', ' '],
  [',', '0', 'erase'],
];

/** The field takes no more than this (the stored answer is cut there too, U-R44). */
export const KEYPAD_MAX = 32;

/**
 * The text after a key: `erase` drops the last sign, `clear` everything; a space is not written into an empty field or
 * after a space; the minus is written as U+2212 (parseNumber reads it as a minus); a full field (32) takes nothing more.
 */
export function applyKey(text: string, key: KeypadKey): string {
  if (key === 'erase') return Array.from(text).slice(0, -1).join('');
  if (key === 'clear') return '';
  if (text.length >= KEYPAD_MAX) return text;
  if (key === ' ') return text === '' || /\s$/u.test(text) ? text : `${text} `;
  return text + (key === '-' ? MINUS : key);
}

const SIGN_KEYS: ReadonlyMap<string, KeypadKey> = new Map<string, KeypadKey>([
  ...'0123456789'.split('').map((d): [string, KeypadKey] => [d, d as KeypadKey]),
  [',', ','],
  ['/', '/'],
  [' ', ' '],
  ['-', '-'],
  [MINUS, '-'],
]);

/** The taps that write `answer` («-1 3/4», «12 500», «3,5»); RangeError for a sign the keypad does not have. */
export function keysFor(answer: string): KeypadKey[] {
  return Array.from(answer, (sign) => {
    const key = SIGN_KEYS.get(sign);
    if (key === undefined) throw new RangeError(`keysFor: «${sign}» of «${answer}» is not on the keypad`);
    return key;
  });
}
