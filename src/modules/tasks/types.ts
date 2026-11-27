/** The task framework of «Счёт и логика» (spec §2.2). */
import type { Rng } from '../../engine/rng';
import type { LessonId, LogicExerciseId, PatternId } from '../../engine/types';
import type { ColumnLayout } from '../arith/column';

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

export type Prompt =
  /** The task text; `lines` are lines in a monospace font (an expression, a list of numbers). */
  | { kind: 'text'; text: string; lines: readonly string[] }
  /** A series: the terms as strings («1/9», «−12», «Д»); 'next' — find the next term, 'replace' — replace the term that does not fit. */
  | { kind: 'series'; terms: readonly string[]; mode: 'next' | 'replace' }
  /**
   * The options already in the shown order; `order[i]` is the original number of the option in place i. Keys 1…n.
   * `context` holds the lines above the question: the frame, the premises and the conclusion of a syllogism, the two
   * phrases of `pr_pair`, the words of `l_wordorder`; for the other patterns it is empty.
   */
  | { kind: 'choice'; stem: string; context: readonly string[]; options: readonly string[]; order: readonly number[] }
  | { kind: 'pick2'; stem: string; options: readonly string[]; order: readonly number[] }
  /** «How many pairs are the same»: the pairs in two columns. */
  | { kind: 'pairs'; stem: string; rows: ReadonlyArray<readonly [string, string]> };

export interface TaskItem {
  /** `${pattern}:${seed}` */
  id: string;
  exercise: LogicExerciseId | 'mock';
  pattern: PatternId;
  /** A generator: the seed of the task. A bank: the fixed number of the bank record. */
  seed: number;
  /** The difficulty the task was asked for. With pattern and seed it reproduces the task. */
  targetD: number;
  /** D of the task (its structural difficulty), §2.6. */
  difficulty: number;
  prompt: Prompt;
  answer: AnswerSpec;
  /** The solution: 2–4 lines in plain words; the last is «Ответ: …». A bank: one line of explanation. */
  solution: readonly string[];
  /** The column layout (only «Счёт на бумаге»), §2.5. */
  column: ColumnLayout | null;
  /** The base time for the task, ms (§4.3). */
  baseLimitMs: number;
  /** The numbers the task is made of: the test recomputes the answer from them on its own (§12.2). */
  params: Readonly<Record<string, number | string>>;
}

/** What the generator of a pattern returns: the task without id, pattern, seed and targetD. */
export type TaskDraft = Omit<TaskItem, 'id' | 'exercise' | 'pattern' | 'seed' | 'targetD'>;

export interface PatternDef {
  id: PatternId;
  exercise: LogicExerciseId | 'mock';
  /** The name of the pattern for the lines of «Подробнее» («{title}: 3 из 3»), for example «обратный процент». */
  title: string;
  /** The end of the phrase «Чаще всего ошибался в заданиях …»: «на обратный процент» (§7.4). */
  tipName: string;
  /** One sentence of advice on the pattern, at most 100 characters (§7.4). */
  advice: string;
  /** The «Как решать» lesson shown before the first set with this pattern; null — no lesson. */
  lesson: LessonId | null;
  /** The lowest and the highest D the pattern gives. */
  dMin: number;
  dMax: number;
  source: 'generator' | 'bank';
  /** A generator: a candidate near targetD, or null (rejected by the conditions of the pattern); a pure function of rng and targetD. A bank: null (bankTask builds the task). */
  build: ((rng: Rng, targetD: number) => TaskDraft | null) | null;
}
