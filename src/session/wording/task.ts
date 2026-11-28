import { MINUS, noBreakUnits } from '../../engine/text';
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

/** «Твой ответ: {…}». */
export function givenLine(given: string): string {
  return `Твой ответ: ${given}`;
}

/** «Верный ответ: {…}». */
export function rightLine(right: string): string {
  return `Верный ответ: ${right}`;
}

/** Shown when there was no answer (§8.8). */
const NO_ANSWER = '—';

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
  if (given === null) return NO_ANSWER;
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
