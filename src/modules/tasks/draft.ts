/** Shared pieces of a task draft (spec §2.6): the numeric answer, the answer line of the solution, the text prompt. */
import { checkAnswer, encodeAnswer, showAnswer } from './answer';
import { decPlaces } from './rational';
import type { AnswerForm, AnswerSpec, Prompt, Rational } from './types';

/** The unit labels next to a numeric answer: short forms that never change with the number (Р5). */
export const UNIT_LABELS: readonly string[] = ['руб.', 'ч', 'мин', 'с', 'дн.', 'км', 'м', 'см', 'кг', 'г', 'л', 'м³', 'га', '%', 'км/ч', 'м/с'];

type NumberSpec = Extract<AnswerSpec, { kind: 'number' }>;

/** Every notation with the same value is accepted, 0,5 = 1/2 = 2/4 (§2.4.3). */
const ALL_FORMS: readonly AnswerForm[] = ['integer', 'decimal', 'fraction', 'mixed'];

/**
 * The notation fmt would choose for the value if `forms` accept it, else the next one they accept: an integer as an
 * integer; a finite decimal as a decimal; then a mixed number before a fraction when |value| > 1, a fraction first
 * otherwise. With none of them accepted, fmt's own choice.
 */
function defaultDisplay(value: Rational, forms: readonly AnswerForm[]): AnswerForm {
  if (value.d === 1) return 'integer';
  const order: readonly AnswerForm[] = Math.abs(value.n) > value.d ? ['mixed', 'fraction'] : ['fraction', 'mixed'];
  const preferred = decPlaces(value) === null ? order : ['decimal' as const, ...order];
  return preferred.find((f) => forms.includes(f)) ?? (preferred[0] as AnswerForm);
}

/**
 * A numeric answer. By default: every notation accepted, a fraction need not be reduced, no places, no unit, and shown
 * in the notation fmt would choose among the accepted ones (2,5; 1 3/4 under the fractions-only forms; 33 1/3).
 * RangeError when the unit is not one of UNIT_LABELS (Р5), or when the answer as shown would not be accepted itself:
 * the shown notation cannot write the value (5/2 as an integer, 1/3 as a decimal), the forms do not accept it, or it is
 * too long to type (§2.4.1).
 */
export function numberAnswer(
  value: Rational,
  o: Partial<Pick<NumberSpec, 'forms' | 'reduced' | 'display' | 'places' | 'unitLabel'>> = {},
): AnswerSpec {
  const forms = o.forms ?? ALL_FORMS;
  const unitLabel = o.unitLabel ?? null;
  if (unitLabel !== null && !UNIT_LABELS.includes(unitLabel)) {
    throw new RangeError(`numberAnswer: «${unitLabel}» is not a unit label (Р5): ${UNIT_LABELS.join(', ')}`);
  }
  const spec: NumberSpec = {
    kind: 'number',
    value,
    forms,
    reduced: o.reduced ?? false,
    display: o.display ?? defaultDisplay(value, forms),
    places: o.places ?? null,
    unitLabel,
  };
  const shown = encodeAnswer(spec);
  if (checkAnswer(spec, shown, 'training').result !== 'correct') {
    throw new RangeError(`numberAnswer: the answer «${shown}» would not be accepted in its own notation`);
  }
  return spec;
}

/** The last line of a solution: «Ответ: {showAnswer}.», without a second end mark after «руб.», «дн.» or an option text (Р5). */
export function answerLine(spec: AnswerSpec, prompt?: { options: readonly string[]; order: readonly number[] }): string {
  const shown = showAnswer(spec, prompt);
  return /[.!?…]$/.test(shown) ? `Ответ: ${shown}` : `Ответ: ${shown}.`;
}

/** A text prompt (Р20): the words in `text`; an expression or a list of numbers in `lines` (monospace). */
export function textPrompt(text: string, lines: readonly string[] = []): Prompt {
  return { kind: 'text', text, lines: [...lines] };
}
