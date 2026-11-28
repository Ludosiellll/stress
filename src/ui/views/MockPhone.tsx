import { useId, type Ref } from 'react';
import { patternOwner } from '../../engine/types';
import type { AnswerSpec, Prompt, TaskItem } from '../../modules/tasks/types';
import { phoneInput } from '../../session/taskSet';
import { MINUTE_LEFT_LINE, MOCK_LABELS, mockTimeLeft, type MockCell } from '../../session/wording/mock';
import { ALL_TASKS, LETTER_HINT_PHONE, SET_BUTTONS, legendLines, taskOf, toTask } from '../../session/wording/phone';
import { ignoreRepeat } from '../keys';
import type { KeypadKey } from '../keypad';
import { dataAction, dataScreen } from '../screenIds';
import CountRow from './CountRow';
import Keypad, { keepFocus } from './Keypad';
import MockStrip from './MockStrip';
import OptionList from './OptionList';
import PhoneField from './PhoneField';
import Sheet from './Sheet';
import TaskPrompt from './TaskPrompt';

type Options = Extract<Prompt, { kind: 'choice' } | { kind: 'pick2' }>;

/** A question of the test: its text (§5.3), the main button and the other one. */
export interface MockQuestion {
  text: string;
  main: string;
  second: string;
}

export interface MockPhoneProps {
  rootRef: Ref<HTMLDivElement>;
  headingRef: Ref<HTMLHeadingElement>;
  /** The task on screen, from zero, and the number of tasks. */
  index: number;
  n: number;
  task: TaskItem;
  /** The answer of the screen's own tests (e2e mode): `data-answer-kind`, `data-e2e-answer`; null — none. */
  exposed: { kind: AnswerSpec['kind']; answer: string } | null;
  leftMs: number;
  minuteNote: boolean;
  /** Saving, or the test is over: nothing reacts. */
  locked: boolean;
  hint: string | null;
  options: Options | null;
  chosen: readonly number[];
  /** The text of the field (keypad, letter) or the number chosen on the row «0…N», as text; '' — nothing. */
  draft: string;
  cells: readonly MockCell[];
  /** The screen «Все задания» is open. */
  all: boolean;
  question: MockQuestion | null;
  onKey: (key: KeypadKey) => void;
  onType: (text: string) => void;
  onCount: (n: number) => void;
  onToggle: (place: number) => void;
  onAnswer: () => void;
  onSkip: () => void;
  onOpenAll: () => void;
  onCloseAll: () => void;
  /** A tap on cell i (from zero) of «Все задания». */
  onCell: (i: number) => void;
  onFinish: () => void;
  onAskMain: () => void;
  onAskSecond: () => void;
  onAskClose: () => void;
}

/** «Осталось 11:42» with the word soft and the time in the numbers' type (mockup `.mock-time`). */
function TimeLeft({ leftMs }: { leftMs: number }) {
  const text = mockTimeLeft(leftMs);
  const at = text.indexOf(' ');
  return (
    <p className="mock-time">
      <small>{text.slice(0, at)}</small> {text.slice(at + 1)}
    </p>
  );
}

/** The four squares of «Все задания» (mockup `i-grid`). */
function GridMark() {
  return (
    <svg className="ph-pause-mark" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M1.5 1.5h4v4h-4zM8.5 1.5h4v4h-4zM1.5 8.5h4v4h-4zM8.5 8.5h4v4h-4z" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** «Закончить? Без ответа осталось 36 заданий.» → the question «Закончить?» as the title, the rest under it (mockup a-mock-finish). */
function splitQuestion(text: string): { title: string | null; body: string } {
  const at = text.indexOf('? ');
  return at < 0 ? { title: null, body: text } : { title: text.slice(0, at + 1), body: text.slice(at + 2) };
}

/**
 * «Как на тесте» on the phone (phone spec §4.13, M-R17; mockup frames a-mock-item, a-mock-strip, a-mock-finish), drawn from
 * the state of MockView. A task: «Все задания» at the top left and «Осталось 11:42» at the right, the squared sheet with
 * «Задание 18 из 50» and the task, the panel at the bottom as in a set — the field and the keypad, the field alone for a
 * letter, the row «0…N» for pairs, nothing for options — with «Пропустить» and «Ответить». «Все задания» is its own
 * screen over the task: the legend with its counts, the cells 5 × 10, «Закончить» and «К заданию {i}»; a tap on a cell
 * goes to its task without recording. A question comes up from the bottom over a dimmed screen; its main button is at the
 * right. The test is stopped only by the system Back and its question: no button on screen does it. No key is named.
 */
export default function MockPhone({
  rootRef,
  headingRef,
  index,
  n,
  task,
  exposed,
  leftMs,
  minuteNote,
  locked,
  hint,
  options,
  chosen,
  draft,
  cells,
  all,
  question,
  onKey,
  onType,
  onCount,
  onToggle,
  onAnswer,
  onSkip,
  onOpenAll,
  onCloseAll,
  onCell,
  onFinish,
  onAskMain,
  onAskSecond,
  onAskClose,
}: MockPhoneProps) {
  const input = phoneInput(task);
  const typed = input === 'keypad' || input === 'letter';
  const off = locked || question !== null || all;
  const pairs = task.prompt.kind === 'pairs' ? task.prompt.rows.length : 0;
  const answered = cells.filter((c) => c === 'answered').length;
  const skipped = cells.filter((c) => c === 'skipped').length;
  const legend = legendLines(answered, skipped);
  const allId = useId();
  const askId = useId();
  const asked = question === null ? null : splitQuestion(question.text);
  // «Логические выводы»: the question over its statements, as in a set (TaskSetPhone).
  const askFirst =
    (task.exercise === 'inference' || patternOwner(task.pattern) === 'inference') && task.prompt.kind === 'choice' && task.prompt.context.length > 0;

  return (
    <div
      ref={rootRef}
      className={`sess mock taskset is-phone in-${input}`}
      {...dataScreen('mock')}
      data-item={index + 1}
      data-left-ms={leftMs}
      data-answer-kind={exposed?.kind}
      data-e2e-answer={exposed?.answer}
    >
      <div className="ph-mock" hidden={all}>
        <div className="mock-head ph-mock-head">
          <button type="button" className="ph-pause ph-all-open" {...dataAction('all')} disabled={locked || question !== null} onClick={onOpenAll}>
            <GridMark />
            {ALL_TASKS}
          </button>
          <TimeLeft leftMs={leftMs} />
        </div>
        <div className="ph-body">
          <Sheet className={askFirst ? 'is-task is-ask-first' : 'is-task'}>
            <div className="sheet-main">
              <div className="ph-mock-place">
                <h2 ref={headingRef} tabIndex={-1} className="ask">
                  {taskOf(index + 1, n)}
                </h2>
                <p className="mock-note" aria-live="polite">
                  {minuteNote ? MINUTE_LEFT_LINE : ''}
                </p>
              </div>
              <TaskPrompt prompt={task.prompt} />
              {task.answer.kind === 'letter' && <p className="ask">{LETTER_HINT_PHONE}</p>}
              {options !== null && <OptionList options={options.options} pick={options.kind === 'pick2' ? 2 : 1} chosen={chosen} onToggle={onToggle} />}
            </div>
          </Sheet>
        </div>
        <div className="ph-dock">
          {typed ? (
            // A fresh field for each kind of input, as in a set: the system keyboard opens for a letter and closes for the keypad.
            <PhoneField key={input} spec={task.answer} value={draft} hint={hint} disabled={off} onChange={onType} onSubmit={onAnswer} />
          ) : (
            <p className="sheet-hint" aria-live="polite">
              {hint ?? ''}
            </p>
          )}
          {input === 'keypad' && <Keypad disabled={off} onKey={onKey} />}
          {input === 'count' && <CountRow pairs={pairs} chosen={draft === '' ? null : Number(draft)} disabled={off} onChoose={onCount} />}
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
        </div>
      </div>
      {all && (
        <section className="ph-all" data-panel="all" aria-labelledby={allId}>
          <div className="mock-head ph-mock-head">
            <h2 id={allId}>{ALL_TASKS}</h2>
            <TimeLeft leftMs={leftMs} />
          </div>
          <div className="ph-all-body">
            <ul className="ph-legend">
              <li>
                <i className="ph-legend-c" data-state="answered" aria-hidden="true" />
                {legend[0]}
              </li>
              <li>
                <i className="ph-legend-c" data-state="skipped" aria-hidden="true" />
                {legend[1]}
              </li>
              <li>
                <i className="ph-legend-c" data-state="blank" aria-hidden="true" />
                {legend[2]}
              </li>
              <li>
                <i className="ph-legend-c" data-state="current" aria-hidden="true" />
                {legend[3]}
              </li>
            </ul>
            <div className="ph-cells">
              <MockStrip cells={cells} current={index} onGo={onCell} />
            </div>
          </div>
          <div className="ph-dock">
            <div className="btn-row">
              <button type="button" className="btn btn-quiet" {...dataAction('secondary')} disabled={locked || question !== null} onClick={onFinish}>
                {MOCK_LABELS.finish}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                {...dataAction('primary')}
                aria-label={`${toTask(index + 1)} (Enter)`}
                autoFocus
                disabled={locked || question !== null}
                onClick={onCloseAll}
                onKeyDown={ignoreRepeat}
              >
                {toTask(index + 1)}
              </button>
            </div>
          </div>
        </section>
      )}
      {question !== null && asked !== null && (
        <>
          <div className="ph-scrim" aria-hidden="true" onClick={onAskClose} />
          <section className="ph-ask" role="alertdialog" aria-labelledby={asked.title === null ? `${askId}-b` : `${askId}-t ${askId}-b`}>
            {asked.title !== null && <h2 id={`${askId}-t`}>{asked.title}</h2>}
            <p id={`${askId}-b`}>{asked.body}</p>
            <div className="btn-row">
              <button type="button" className="btn btn-quiet" {...dataAction('secondary')} disabled={locked} onClick={onAskSecond}>
                {question.second}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                {...dataAction('primary')}
                aria-label={`${question.main} (Enter)`}
                autoFocus
                disabled={locked}
                onClick={onAskMain}
                onKeyDown={ignoreRepeat}
              >
                {question.main}
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
