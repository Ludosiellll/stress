import type { Ref } from 'react';
import { patternOwner } from '../../engine/types';
import { EXERCISES } from '../../modules/registry';
import type { AnswerSpec, Prompt, TaskItem } from '../../modules/tasks/types';
import type { StepOf } from '../../session/steps';
import { phoneInput } from '../../session/taskSet';
import { LETTER_HINT_PHONE, SET_BUTTONS, taskCount, timeLeftParts } from '../../session/wording/phone';
import {
  COLUMN_LABEL,
  FEEDBACK_TITLES,
  GIVEN_LABEL,
  NO_ANSWER,
  RIGHT_LABEL,
  givenText,
  rightText,
  sheetText,
  solutionSteps,
} from '../../session/wording/task';
import { ignoreRepeat } from '../keys';
import type { KeypadKey } from '../keypad';
import { dataAction, dataScreen } from '../screenIds';
import ColumnWork from './ColumnWork';
import CountRow from './CountRow';
import Keypad, { keepFocus } from './Keypad';
import Mark from './Mark';
import OptionList from './OptionList';
import PhoneField from './PhoneField';
import Sheet from './Sheet';
import SolutionSteps from './SolutionSteps';
import TaskPrompt from './TaskPrompt';

type Outcome = keyof typeof FEEDBACK_TITLES;
type Options = Extract<Prompt, { kind: 'choice' } | { kind: 'pick2' }>;

export interface TaskSetPhoneProps {
  rootRef: Ref<HTMLDivElement>;
  headingRef: Ref<HTMLHeadingElement>;
  step: StepOf<'task_set'>;
  index: number;
  task: TaskItem;
  /** The answer of the screen's own tests (e2e mode): `data-answer-kind`, `data-e2e-answer`; null — none. */
  exposed: { kind: AnswerSpec['kind']; answer: string } | null;
  busy: boolean;
  feedback: { outcome: Outcome; given: string | null; chosen: readonly number[] } | null;
  hint: string | null;
  options: Options | null;
  /** The chosen options before the answer. */
  chosen: readonly number[];
  /** The marks of the options on the feedback; undefined before it. */
  marks: ReadonlyArray<'ok' | 'no' | null> | undefined;
  leftMs: number;
  limitMs: number;
  /** The text of the field (keypad, letter) and the number chosen on the row «0…N». */
  text: string;
  count: number | null;
  onKey: (key: KeypadKey) => void;
  onType: (text: string) => void;
  onCount: (n: number) => void;
  onToggle: (place: number) => void;
  onAnswer: () => void;
  onSkip: () => void;
  onNext: () => void;
  onPause: () => void;
}

/**
 * «Логические выводы» on the phone: the question stands above the statements it asks about (review A3 m1) — a conclusion
 * with its statements, in a set of the exercise or in «Как на тесте» (whose tasks are of the exercise `mock`). One rule
 * for the set (TaskSetPhone) and the test (MockPhone), so the two cannot drift.
 */
export function asksFirst(task: TaskItem): boolean {
  return (task.exercise === 'inference' || patternOwner(task.pattern) === 'inference') && task.prompt.kind === 'choice' && task.prompt.context.length > 0;
}

/** A task text this long is set at 20/28 instead of 22/32 (phone spec §8 «Шрифт»). */
const LONG_TASK = 140;

/** The length of what the task says on the sheet: its text, its lines, the context of a choice. */
function promptLength(prompt: Prompt): number {
  switch (prompt.kind) {
    case 'text':
      return prompt.text.length + prompt.lines.join('').length;
    case 'choice':
      return prompt.stem.length + prompt.context.join(' ').length;
    case 'pick2':
    case 'pairs':
      return prompt.stem.length;
    case 'series':
      return prompt.terms.join(', ').length;
  }
}

/** The two bars of «Пауза» (mockup `i-pause`). */
function PauseMark() {
  return (
    <svg className="ph-pause-mark" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M4 2v10M10 2v10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The set on the phone (phone spec §4.7–§4.9, M-R17; mockup frames a-task-*, a-feedback-*), drawn from the state of
 * TaskSetView. While a task is on screen, and in the 600 ms of «Верно», nothing moves: the header (the name and
 * «Пауза»; «3 из 8», the bar, «Осталось: N с» — one line on a low screen), the squared sheet the width of the screen
 * (a long task scrolls inside it), and the panel at the bottom — the field and the keypad, or the row «0…N», or nothing
 * for options — with «Пропустить» and «Ответить». «Верно» stands in place of «Ответ» (or on the sheet under options),
 * and every key and button is off. A mistake, a skip, the time out: the header «{name} · 3 из 8» and «Пауза», the sheet
 * with the answers and the written work, the solution, the page scrolling above «Дальше» at the bottom.
 */
export default function TaskSetPhone({
  rootRef,
  headingRef,
  step,
  index,
  task,
  exposed,
  busy,
  feedback,
  hint,
  options,
  chosen,
  marks,
  leftMs,
  limitMs,
  text,
  count,
  onKey,
  onType,
  onCount,
  onToggle,
  onAnswer,
  onSkip,
  onNext,
  onPause,
}: TaskSetPhoneProps) {
  const input = phoneInput(task);
  const review = feedback !== null && feedback.outcome !== 'correct';
  const still = feedback === null;
  const off = busy || !still;
  const title = EXERCISES[step.exercise].title;
  const place = taskCount(step.from + index, step.of);
  const time = timeLeftParts(leftMs);
  const share = limitMs > 0 ? Math.min(1, Math.max(0, leftMs / limitMs)) : 0;
  const typed = input === 'keypad' || input === 'letter';
  const steps = review ? solutionSteps(task) : [];
  const side = review && task.column !== null;
  const pairs = task.prompt.kind === 'pairs' ? task.prompt.rows.length : 0;
  const sheetClass = [
    review ? null : 'is-task',
    promptLength(task.prompt) > LONG_TASK ? 'is-long' : null,
    task.pattern === 'd_names' ? 'is-names' : null,
    // «Логические выводы»: the question over its statements, read first and never under the options (review A3 m1).
    asksFirst(task) ? 'is-ask-first' : null,
    steps.length > 0 ? 'has-note' : null,
    side ? 'has-side' : null,
  ]
    .filter((c) => c !== null)
    .join(' ');
  const verdict =
    feedback?.outcome === 'correct' ? (
      <span className="fb-inline" aria-hidden="true">
        <Mark kind="ok" />
        {FEEDBACK_TITLES.correct}
      </span>
    ) : undefined;

  return (
    <div
      ref={rootRef}
      className={`sess taskset is-phone in-${input}${review ? ' is-review' : ''}`}
      {...dataScreen('taskset')}
      data-phase={still ? 'task' : 'feedback'}
      data-auto={feedback?.outcome === 'correct' ? '' : undefined}
      data-answer-kind={exposed?.kind}
      data-e2e-answer={exposed?.answer}
    >
      <div className="sess-head ph-head">
        <h2 ref={headingRef} tabIndex={-1}>
          <b>{title}</b> <span className="ph-count">{review ? `· ${place}` : place}</span>
        </h2>
        <button type="button" className="ph-pause" {...dataAction('pause')} disabled={busy} onClick={onPause}>
          <PauseMark />
          {SET_BUTTONS.pause}
        </button>
        {!review && (
          <div className="time">
            <div className="time-bar" aria-hidden="true">
              <i style={{ width: `${String(Math.round(share * 1000) / 10)}%` }} />
            </div>
            <p className="time-left">
              <span className="time-word">{time.word} </span>
              {time.value}
            </p>
          </div>
        )}
      </div>
      <div className="ph-body">
        <Sheet className={sheetClass === '' ? undefined : sheetClass}>
          <div className="sheet-main">
            <TaskPrompt prompt={task.prompt} />
            {task.answer.kind === 'letter' && !review && <p className="ask">{LETTER_HINT_PHONE}</p>}
            {options !== null && (
              <OptionList options={options.options} pick={options.kind === 'pick2' ? 2 : 1} chosen={feedback?.chosen ?? chosen} marks={marks} onToggle={onToggle} />
            )}
            <div className={typed && !review ? 'fb-live is-sr' : 'fb-live'} aria-live="polite">
              {feedback !== null && (
                <p className="fb-title">
                  <Mark kind={feedback.outcome === 'correct' ? 'ok' : 'no'} />
                  {FEEDBACK_TITLES[feedback.outcome]}
                </p>
              )}
            </div>
            {review && options === null && (
              <div className="ans-pair">
                {feedback.outcome !== 'timeout' && (
                  <div className="ans">
                    <span className="ask">{GIVEN_LABEL}</span>
                    <span className={givenText(task, feedback.given) === NO_ANSWER ? 'given is-none' : 'given'}>{sheetText(givenText(task, feedback.given))}</span>
                  </div>
                )}
                <div className="ans">
                  <span className="ask">{RIGHT_LABEL}</span>
                  <span className="fix">{sheetText(rightText(task))}</span>
                </div>
              </div>
            )}
          </div>
          {side && task.column !== null && (
            <div className="sheet-side">
              <p className="ask">{COLUMN_LABEL}</p>
              <ColumnWork layout={task.column} />
            </div>
          )}
        </Sheet>
        <SolutionSteps lines={steps} />
      </div>
      <div className="ph-dock">
        {review ? (
          <button
            type="button"
            className="btn btn-primary btn-block"
            {...dataAction('primary')}
            aria-label={`${SET_BUTTONS.next} (Enter)`}
            autoFocus
            disabled={busy}
            onClick={onNext}
            onKeyDown={ignoreRepeat}
          >
            {SET_BUTTONS.next}
          </button>
        ) : (
          <>
            {typed ? (
              // A fresh field for each kind of input: the system keyboard opens for a letter and closes for the keypad.
              <PhoneField key={input} spec={task.answer} value={text} hint={hint} disabled={off} onChange={onType} onSubmit={onAnswer} verdict={verdict} />
            ) : (
              <p className="sheet-hint" aria-live="polite">
                {hint ?? ''}
              </p>
            )}
            {input === 'keypad' && <Keypad disabled={off} onKey={onKey} />}
            {input === 'count' && <CountRow pairs={pairs} chosen={count} disabled={off} onChoose={onCount} />}
            <div className="btn-row">
              <button type="button" className="btn btn-quiet" {...dataAction('skip')} disabled={off} onMouseDown={keepFocus} onClick={onSkip}>
                {SET_BUTTONS.skip}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                {...dataAction('primary')}
                aria-label={`${SET_BUTTONS.answer} (Enter)`}
                disabled={off}
                onMouseDown={keepFocus}
                onClick={onAnswer}
                onKeyDown={ignoreRepeat}
              >
                {SET_BUTTONS.answer}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
