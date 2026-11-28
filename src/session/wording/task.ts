import { MINUS, NBSP, noBreakUnits } from '../../engine/text';
import type { LogicExerciseId } from '../../engine/types';
import { EXERCISES } from '../../modules/registry';
import { HINT_TEXT, encodeGiven, parseNumber, showAnswer, type HintId } from '../../modules/tasks/answer';
import { fmt } from '../../modules/tasks/rational';
import type { AnswerSpec, Prompt, TaskItem } from '../../modules/tasks/types';

/**
 * The words of the set screen (spec §8.6) and of a task shown again after a mistake (§8.8): the header, the time left,
 * the field, the hints, the feedback, the given and the right answer, the steps of the solution. The hints of a typed
 * answer are HINT_TEXT of §2.4.2.
 */

/** «Задачи · задание 3 из 8». */
export function taskHeader(exercise: LogicExerciseId, i: number, n: number): string {
  return `${EXERCISES[exercise].title} · задание ${String(i)} из ${String(n)}`;
}

/** «Осталось: 12 с» — whole seconds, rounded up, as the number series of 0.3.0. */
export function timeLeftLine(leftMs: number): string {
  return noBreakUnits(`Осталось: ${String(Math.ceil(Math.max(0, leftMs) / 1000))} с`);
}

/** The word before the field. */
export const ANSWER_LABEL = 'Ответ';
/** The mouse button that does what Enter does. */
export const ANSWER_BUTTON = 'Ответить';
/** The main button after a mistake: «Дальше — Enter». */
export const NEXT_LABEL = 'Дальше';
/** Enter without a chosen option. */
export const CHOOSE_OPTION_HINT = 'Выбери вариант.';
/** Enter while not two phrases are marked. */
export const PICK_TWO_HINT = 'Отметь две фразы.';
/**
 * Under a letter series (§8.4, the row of number series). The spec's «Раскладку переключать не нужно.» has a word of
 * the glossary lint (§12.4, «раскладк»): the same sentence in plain words.
 */
export const LETTER_HINT = 'Ответ — буква. Алфавит без Ё. Язык клавиатуры переключать не нужно.';

/**
 * The question over a series (the prompt of a series holds only its terms): the next term, or the term written with an
 * error (§2.11, s_replace).
 */
export function seriesQuestion(mode: 'next' | 'replace', letters: boolean): string {
  if (mode === 'replace') return 'В ряду одно число записано с ошибкой. Какое число должно стоять на его месте?';
  return letters ? 'Какая буква следующая?' : 'Какое число следующее?';
}

/** The heading over the steps of the solution (mockup frames 3а, 3б). */
export const SOLUTION_TITLE = 'Решение';
/** The label over the written work of «Счёт на бумаге» (mockup frame 3б). */
export const COLUMN_LABEL = 'В столбик';
/** The name of the list of options for a screen reader. */
export const OPTIONS_LABEL = 'Варианты ответа';
/** The word next to the mark of an option on the feedback (§8.6, §9.7 p. 7: a mark never stands without a word). */
export const OPTION_WORDS: Readonly<Record<'ok' | 'no', string>> = { ok: 'верный ответ', no: 'твой ответ' };
/** The line of keys under the sheet: «1–5 — выбрать · Пробел — пропустить» (mockup frames 2, 4а). */
export const KEY_HINTS = { skip: 'пропустить', choose: 'выбрать', space: 'Пробел' } as const;

/** A number and the unit after it («1,5 ч», «75 км/ч», «768 руб.», «15 %»): the unit never wraps away alone. */
const UNIT_AFTER = /(\d) (?=(?:км\/ч|км|м²|м|см|мм|кг|г|т|л|ч|мин|с|руб\.|коп\.|га|%)(?![\p{L}\d]))/gu;

/**
 * Text on the sheet: a mixed number («33 1/3»), the groups of a long number («160 000») and a number with its unit
 * («1,5 ч») are joined by no-break spaces, so the whole part never wraps away from its fraction, a number never breaks
 * in two and a unit never stands alone on a line.
 */
export function sheetText(text: string): string {
  return text
    .replace(/(\d) (?=\d+\/\d)/gu, `$1${NBSP}`)
    .replace(/(?<![\d,])(\d{1,3}) (?=\d{3}(?!\d))/gu, `$1${NBSP}`)
    .replace(UNIT_AFTER, `$1${NBSP}`);
}

/** The hint of a typed answer that does not read or is in another notation (§2.4.2). */
export function hintText(hint: HintId): string {
  return HINT_TEXT[hint];
}

/** The heading of the feedback (§8.6). */
export const FEEDBACK_TITLES: Readonly<Record<'correct' | 'wrong' | 'timeout' | 'skipped', string>> = {
  correct: 'Верно',
  wrong: 'Неверно',
  timeout: 'Время вышло',
  skipped: 'Пропущено',
};

/** The labels of the two answers on the sheet (mockup frames 3а, 3б: the label, then the answer). */
export const GIVEN_LABEL = 'Твой ответ';
export const RIGHT_LABEL = 'Верный ответ';

/** «Твой ответ: {…}». */
export function givenLine(given: string): string {
  return `${GIVEN_LABEL}: ${given}`;
}

/** «Верный ответ: {…}». */
export function rightLine(right: string): string {
  return `${RIGHT_LABEL}: ${right}`;
}

/** Shown when there was no answer (§8.8). */
export const NO_ANSWER = '—';

type Options = Extract<Prompt, { kind: 'choice' } | { kind: 'pick2' }>;

const optionsOf = (prompt: Prompt): Options | null => (prompt.kind === 'choice' || prompt.kind === 'pick2' ? prompt : null);

/** «#3», «#2+#5» (encodeChoice) → the original numbers from zero; null when it is not that or names no option. */
function chosen(given: string, options: number): number[] | null {
  if (!/^#\d+(?:\+#\d+)*$/u.test(given)) return null;
  const picked = given.split('+').map((part) => Number(part.slice(1)) - 1);
  return picked.every((i) => i >= 0 && i < options) ? picked : null;
}

/**
 * A typed number in the notation of the screen (§2.4.4): integers and decimals by fmt (with the places typed), a
 * fraction as typed. The answer is normalised once (encodeGiven: spaces around it, the percent sign, the dashes, the
 * spaces inside) and everything is read from that string.
 */
function typedNumber(spec: Extract<AnswerSpec, { kind: 'number' }>, given: string): string {
  const norm = encodeGiven(spec, given) ?? given;
  const parsed = parseNumber(norm, { percent: false });
  if (parsed.ok && parsed.form === 'integer') return fmt(parsed.value, 'integer');
  if (parsed.ok && parsed.form === 'decimal') return fmt(parsed.value, 'decimal', norm.length - norm.search(/[,.]/u) - 1);
  return norm.replaceAll('-', MINUS);
}

/**
 * The given answer as text (§8.6, §8.8): an option — its text (two — both, joined by « и »); a letter — in capitals; a
 * number — in the notation of the screen; no answer, or a choice that names no option — «—».
 */
export function givenText(task: TaskItem, given: string | null): string {
  // A timeout may pass what the field held: nothing typed is no answer (U-R36 a).
  if (given === null || given.replace(/\p{Zs}/gu, '') === '') return NO_ANSWER;
  const prompt = optionsOf(task.prompt);
  if (prompt !== null) {
    const picked = chosen(given, prompt.options.length);
    if (picked === null) return NO_ANSWER;
    const [a = 0, b] = picked;
    return showAnswer(b === undefined ? { kind: 'choice', key: a, options: prompt.options.length } : { kind: 'pick2', key: [a, b] }, prompt);
  }
  if (task.answer.kind === 'letter') return given.trim().toUpperCase();
  return task.answer.kind === 'number' ? typedNumber(task.answer, given) : given;
}

/** The right answer (§2.4.4): showAnswer with its unit; the options by their text. */
export function rightText(task: TaskItem): string {
  return showAnswer(task.answer, optionsOf(task.prompt) ?? undefined);
}

/** The steps of the solution: its lines without the last «Ответ: …» (the line «Верный ответ» stands for it). */
export function solutionSteps(task: TaskItem): readonly string[] {
  const last = task.solution.at(-1);
  return last?.startsWith('Ответ:') === true ? task.solution.slice(0, -1) : task.solution;
}
