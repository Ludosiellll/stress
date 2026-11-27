/**
 * Typed answers (spec §2.4): reading a number in any of its notations, checking an answer against its AnswerSpec,
 * showing the correct answer and encoding both for the history. An answer of the right value in another notation is
 * never wrong: it is correct or gets a hint (in «Как на тесте» it is correct).
 */
import { MINUS, NBSP } from '../../engine/text';
import { ALPHABET, letterPosition } from '../numseries/letters';
import { decPlaces, fmt, rat, ratEq, ratOfDec } from './rational';
import type { AnswerForm, AnswerSpec, Rational } from './types';

export type ParsedNumber =
  | { ok: true; value: Rational; form: AnswerForm; reduced: boolean }
  | { ok: false; reason: 'empty' | 'syntax' | 'zero_denominator' | 'improper_mixed' };

export type HintId =
  | 'syntax'
  | 'empty'
  | 'zero_denominator'
  | 'improper_mixed'
  | 'form_decimal'
  | 'form_fraction'
  | 'form_mixed'
  | 'reduce'
  | 'exact'
  | 'round'
  | 'thousands'
  | 'letter';

export type Check = { result: 'correct' } | { result: 'wrong' } | { result: 'hint'; hint: HintId };

const NUMBER_EXAMPLE = 'Введи число. Примеры: 12 · −3 · 2,5 · 2/5 · 1 3/4';

/** The hint texts of §2.4.2. */
export const HINT_TEXT: Readonly<Record<HintId, string>> = Object.freeze({
  syntax: NUMBER_EXAMPLE,
  empty: NUMBER_EXAMPLE,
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

// ---------------------------------------------------------------------------------------------------------------
// Reading a number (§2.4.1)

/** U+2212, U+2013, U+2014, U+2010, U+2011, U+FE63, U+FF0D: each is a minus. */
const DASHES = /[−–—‐‑﹣－]/g;
/** Every space separator (no-break U+00A0, thin U+2009, narrow no-break U+202F …) becomes a plain space. */
const SPACES = /\p{Zs}/gu;
const VULGAR = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
} as const;
type Vulgar = keyof typeof VULGAR;
/** A single-character fraction, with the digit right before it (if any): «1⅔» → «1 2/3». */
const VULGAR_AFTER = new RegExp(`(\\d?)([${Object.keys(VULGAR).join('')}])`, 'gu');

const MAX_LENGTH = 16;
const MAX_DIGITS = 12;

/** целое: digits, or 1–3 digits and then blocks of a space and exactly three digits (12 500). */
const WHOLE = String.raw`(?:\d+|\d{1,3}(?: \d{3})+)`;
const MIXED = /^(\d+) (\d+) ?\/ ?(\d+)$/;
const FRACTION = /^(\d+) ?\/ ?(\d+)$/;
const DECIMAL = new RegExp(String.raw`^${WHOLE}[,.]\d+$`);
const INTEGER = new RegExp(`^${WHOLE}$`);

/** The normalization of §2.4.1, in its order; the result is also what given_text stores. */
function normalize(raw: string, percent: boolean): string {
  const s = raw
    .trim()
    .replace(DASHES, '-')
    .replace(SPACES, ' ')
    .replace(VULGAR_AFTER, (_m, digit: string, glyph: string) => `${digit === '' ? '' : `${digit} `}${VULGAR[glyph as Vulgar]}`)
    .replace(/ {2,}/g, ' ');
  return percent ? s.replace(/ ?%$/, '') : s;
}

const SYNTAX: ParsedNumber = { ok: false, reason: 'syntax' };

/** a/b is in lowest terms exactly when rat keeps its denominator. */
const lowest = (a: number, b: number): boolean => rat(a, b).d === b;

/** Grammar of §2.4.1 in its order: mixed, fraction, decimal, integer. */
function parseNormalized(s: string): ParsedNumber {
  if (s === '') return { ok: false, reason: 'empty' };
  if (s.length > MAX_LENGTH || s.replace(/\D/g, '').length > MAX_DIGITS) return SYNTAX;
  const sign = s.startsWith('-') ? -1 : 1;
  const body = sign < 0 ? s.slice(1) : s;
  // The groups of these patterns are mandatory, so a match always has them; at most 12 digits keep every number safe.
  const mixed = MIXED.exec(body);
  if (mixed) {
    const [whole, a, b] = [Number(mixed[1]), Number(mixed[2]), Number(mixed[3])];
    if (b === 0) return { ok: false, reason: 'zero_denominator' };
    if (a >= b) return { ok: false, reason: 'improper_mixed' };
    return { ok: true, value: rat(sign * (whole * b + a), b), form: 'mixed', reduced: lowest(a, b) };
  }
  const frac = FRACTION.exec(body);
  if (frac) {
    const [a, b] = [Number(frac[1]), Number(frac[2])];
    if (b === 0) return { ok: false, reason: 'zero_denominator' };
    return { ok: true, value: rat(sign * a, b), form: 'fraction', reduced: lowest(a, b) };
  }
  if (DECIMAL.test(body)) {
    const compact = body.replaceAll(' ', '');
    const point = compact.search(/[,.]/);
    const digits = Number(compact.slice(0, point) + compact.slice(point + 1));
    return { ok: true, value: ratOfDec(sign * digits, compact.length - point - 1), form: 'decimal', reduced: true };
  }
  if (INTEGER.test(body)) return { ok: true, value: rat(sign * Number(body.replaceAll(' ', ''))), form: 'integer', reduced: true };
  return SYNTAX;
}

/** Reads a typed number (§2.4.1). With `percent` one % sign at the end is dropped. */
export function parseNumber(raw: string, o: { percent: boolean }): ParsedNumber {
  return parseNormalized(normalize(raw, o.percent));
}

// ---------------------------------------------------------------------------------------------------------------
// Checking (§2.4.2)

type NumberSpec = Extract<AnswerSpec, { kind: 'number' }>;
type Mode = 'training' | 'mock';

const CORRECT: Check = { result: 'correct' };
const WRONG: Check = { result: 'wrong' };
const hint = (id: HintId): Check => ({ result: 'hint', hint: id });

const FORM_HINT: Readonly<Record<Exclude<AnswerForm, 'integer'>, HintId>> = {
  decimal: 'form_decimal',
  fraction: 'form_fraction',
  mixed: 'form_mixed',
};

/** «d.ddd» or «dd.ddd» without a leading zero: a dot that the user may have meant as a thousands separator. */
const THOUSANDS = /^-?[1-9]\d?\.\d{3}$/;

/** A number with the sign of |a − b| − c, exact in BigInt whatever the denominators. */
function distanceVs(a: Rational, b: Rational, c: Rational): bigint {
  const diff = BigInt(a.n) * BigInt(b.d) - BigInt(b.n) * BigInt(a.d);
  const absDiff = diff < 0n ? -diff : diff;
  return absDiff * BigInt(c.d) - BigInt(c.n) * BigInt(a.d) * BigInt(b.d);
}

/** Half a unit of the place `places` after the point: 0,005 for hundredths. */
const halfUnit = (places: number): Rational => rat(1, 2 * 10 ** places);

/** The notation hint for an equal value (Р7): null when the notation is accepted. */
function formHint(spec: NumberSpec, form: AnswerForm): HintId | null {
  if (form === 'integer' || spec.forms.includes(form)) return null;
  // A proper fraction is the mixed notation of a value below one.
  if (form === 'fraction' && spec.forms.includes('mixed') && Math.abs(spec.value.n) < spec.value.d) return null;
  const wanted = spec.forms.find((f): f is Exclude<AnswerForm, 'integer'> => f !== 'integer');
  return wanted === undefined ? null : FORM_HINT[wanted];
}

/**
 * L-R7: `typed` (a decimal with `places` places) is a fair approximation of `value`, which has no finite decimal: it
 * is not zero, has at least 2 places or at least 3 significant digits, and equals the value rounded half-up or
 * truncated (toward zero) at its last place. «33,3», «0,67», «0,66», «0,14» pass; «0,7» for 2/3, «0,1» for 1/7 and
 * «0,00» for 1/300 do not.
 */
function approximates(value: Rational, typed: Rational, places: number): boolean {
  const unit = 10n ** BigInt(places);
  // typed × 10^places is the integer the user typed without the point («33,3» → 333).
  const digits = (BigInt(typed.n) * unit) / BigInt(typed.d);
  const significant = (digits < 0n ? -digits : digits).toString().length;
  if (digits === 0n || (places < 2 && significant < 3)) return false;
  const n = BigInt(value.n);
  const d = BigInt(value.d);
  const sign = n < 0n ? -1n : 1n;
  const scaled = sign * n * unit;
  const truncated = scaled / d;
  const rounded = (2n * scaled + d) / (2n * d);
  return digits === sign * truncated || digits === sign * rounded;
}

/** The hint for a decimal of another value that is still a fair answer (thousands, round, exact); null: wrong. */
function nearMiss(spec: NumberSpec, typed: string, value: Rational): HintId | null {
  if (THOUSANDS.test(typed) && ratEq(spec.value, rat(value.n * 1000, value.d))) return 'thousands';
  const places = typed.length - typed.search(/[,.]/) - 1;
  // Р25: more places than asked and at most half a unit of the asked place away, the bound included.
  if (spec.places !== null && places > spec.places && distanceVs(value, spec.value, halfUnit(spec.places)) <= 0n) return 'round';
  if (decPlaces(spec.value) === null && approximates(spec.value, value, places)) return 'exact';
  return null;
}

function checkNumber(spec: NumberSpec, given: string, mode: Mode): Check {
  const typed = normalize(given, spec.unitLabel === '%');
  const parsed = parseNormalized(typed);
  if (!parsed.ok) return hint(parsed.reason);
  let soft: HintId | null;
  if (ratEq(parsed.value, spec.value)) {
    soft = formHint(spec, parsed.form) ?? (spec.reduced && !parsed.reduced ? 'reduce' : null);
    if (soft === null) return CORRECT;
  } else {
    soft = parsed.form === 'decimal' ? nearMiss(spec, typed, parsed.value) : null;
    if (soft === null) return WRONG;
  }
  return mode === 'mock' ? CORRECT : hint(soft);
}

/** «#5+#2» → [4, 1]; null for anything that is not a list of option numbers. */
function readChoice(given: string): number[] | null {
  if (!/^#\d+(?:\+#\d+)*$/.test(given)) return null;
  return given.split('+').map((part) => Number(part.slice(1)) - 1);
}

/**
 * The check of §2.4.2. `given` is the typed text, encodeChoice(…) for options, or null (time ran out, skipped). A hint
 * does not end the task and is not an error. In 'mock' the notation hints (form_*, reduce) and the near misses (exact,
 * round, thousands) count as correct; only an unreadable number and a non-letter keep their hint.
 */
export function checkAnswer(spec: AnswerSpec, given: string | null, mode: Mode): Check {
  if (given === null) return WRONG;
  switch (spec.kind) {
    case 'choice':
    case 'pick2': {
      const picked = readChoice(given);
      return picked !== null && encodeChoice(picked) === encodeAnswer(spec) ? CORRECT : WRONG;
    }
    case 'letter': {
      const position = letterPosition(given.trim());
      if (position === null) return hint('letter');
      return position === spec.position ? CORRECT : WRONG;
    }
    case 'number':
      return checkNumber(spec, given, mode);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Showing and encoding (§2.4.4)

function letterAt(position: number): string {
  const letter = ALPHABET[position - 1];
  if (letter === undefined) throw new RangeError(`letter position ${String(position)} is outside 1…32`);
  return letter;
}

type ShownPrompt = { options: readonly string[]; order: readonly number[] };

/** The text of the option with original number `key` (Р6). */
function optionText(prompt: ShownPrompt | undefined, key: number): string {
  if (prompt === undefined) throw new RangeError('showAnswer: options need the prompt (Р6)');
  const text = prompt.options[prompt.order.indexOf(key)];
  if (text === undefined) throw new RangeError(`showAnswer: the prompt has no option ${String(key)}`);
  return text;
}

/**
 * The correct answer for the screen: the number by fmt in its `display` form (with `places`), then the unit after a
 * no-break space («768 руб.»); an option — its text from the prompt; two options — both texts joined by « и »; a
 * letter — the letter. Options without the prompt are a RangeError (Р6). With a unit other than «%» the text does not
 * read back with parseNumber («768 руб.»): whoever parses a shown answer (the generator kit) strips the unit first.
 */
export function showAnswer(spec: AnswerSpec, prompt?: ShownPrompt): string {
  switch (spec.kind) {
    case 'number': {
      const text = fmt(spec.value, spec.display, spec.places);
      return spec.unitLabel === null ? text : `${text}${NBSP}${spec.unitLabel}`;
    }
    case 'choice':
      return optionText(prompt, spec.key);
    case 'pick2':
      return `${optionText(prompt, spec.key[0])} и ${optionText(prompt, spec.key[1])}`;
    case 'letter':
      return letterAt(spec.position);
  }
}

/** Original option numbers (from zero) → «#3», «#2+#5» (ascending): the screen passes a choice to checkAnswer so. */
export function encodeChoice(indices: readonly number[]): string {
  return [...indices]
    .sort((a, b) => a - b)
    .map((i) => `#${String(i + 1)}`)
    .join('+');
}

/**
 * answer_text: the number in its `display` form without groups, with «-» and a comma («-3», «1 3/4», «15,38»); «#3»;
 * «#2+#5»; «Д». Like fmt, it does not enforce the parser's limits (12 digits, 16 characters): generators keep their
 * answers inside them, and their tests catch a violation.
 */
export function encodeAnswer(spec: AnswerSpec): string {
  switch (spec.kind) {
    case 'number':
      return fmt(spec.value, spec.display, spec.places).replace(MINUS, '-').replaceAll(NBSP, '');
    case 'choice':
      return encodeChoice([spec.key]);
    case 'pick2':
      return encodeChoice(spec.key);
    case 'letter':
      return letterAt(spec.position);
  }
}

/** given_text: a number as the user typed it, normalized (§2.4.1); options and letters as given; null: no answer. */
export function encodeGiven(spec: AnswerSpec, given: string | null): string | null {
  if (given === null || spec.kind !== 'number') return given;
  return normalize(given, spec.unitLabel === '%');
}
