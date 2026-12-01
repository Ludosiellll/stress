import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import { checkAnswer, encodeAnswer, encodeChoice, encodeGiven } from '../../modules/tasks/answer';
import type { AnswerSpec, Prompt, TaskItem } from '../../modules/tasks/types';
import type { StepOf, TaskAnswer } from '../../session/steps';
import {
  ANSWER_BUTTON,
  CHOOSE_OPTION_HINT,
  COLUMN_LABEL,
  FEEDBACK_TITLES,
  GIVEN_LABEL,
  KEY_HINTS,
  LETTER_HINT,
  NEXT_LABEL,
  NO_ANSWER,
  PICK_TWO_HINT,
  RIGHT_LABEL,
  givenText,
  hintText,
  rightText,
  sheetText,
  solutionSteps,
  taskHeader,
} from '../../session/wording/task';
import { phoneInput } from '../../session/taskSet';
import { AppContext } from '../AppContext';
import { logEvent } from '../errorLog';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { applyKey } from '../keypad';
import { pressEscape } from '../phone/escape';
import { holdScreenOn } from '../phone/wakeLock';
import { useProfile } from '../profile';
import { dataAction, dataScreen } from '../screenIds';
import AnswerField from './AnswerField';
import ColumnWork from './ColumnWork';
import Mark from './Mark';
import OptionList from './OptionList';
import Sheet from './Sheet';
import SolutionSteps from './SolutionSteps';
import TaskPrompt from './TaskPrompt';
import TaskSetPhone from './TaskSetPhone';
import TimeBar from './TimeBar';

export interface TaskSetViewProps {
  step: StepOf<'task_set'>;
  /** e2e mode only: the answer goes into data-e2e-answer for the test bot. */
  exposeAnswer: boolean;
  /** The answers are being saved: nothing reacts. */
  busy: boolean;
  /** After each answer: the share of the set answered and the answers so far (Esc sends them, §8.7). */
  onProgress: (share: number, answered: readonly TaskAnswer[]) => void;
  /** After the last task: one answer per task, in order. */
  onSubmit: (answers: TaskAnswer[]) => void;
}

type Outcome = keyof typeof FEEDBACK_TITLES;
type Options = Extract<Prompt, { kind: 'choice' } | { kind: 'pick2' }>;

interface Feedback {
  outcome: Outcome;
  /** The given answer as stored (encodeGiven, encodeChoice); null — none. */
  given: string | null;
  /** The chosen options as shown, from zero. */
  chosen: readonly number[];
}

/** «Верно»: the next task comes by itself after this long (spec §4.5). */
const NEXT_AFTER_MS = 600;
const TICK_MS = 250;
/**
 * The phone: a tap on «Дальше» this soon after the feedback of a mistake came up is the second tap of a double tap on
 * «Ответить», which stood in the same place: it does not skip the feedback (plan Review Focus 4).
 */
export const NEXT_GUARD_MS = 400;

const optionsOf = (prompt: Prompt): Options | null => (prompt.kind === 'choice' || prompt.kind === 'pick2' ? prompt : null);

/** data-e2e-answer (§8.6): a number or a letter by encodeAnswer, options by the keys they are shown under («3», «2,5»). */
export function e2eAnswer(task: TaskItem): string {
  const options = optionsOf(task.prompt);
  const { answer } = task;
  if (options === null || (answer.kind !== 'choice' && answer.kind !== 'pick2')) return encodeAnswer(answer);
  const keys = answer.kind === 'choice' ? [answer.key] : [...answer.key];
  return keys
    .map((k) => options.order.indexOf(k) + 1)
    .sort((a, b) => a - b)
    .join(',');
}

/** The marks of the options on the feedback: the right ones ticked, a wrong choice crossed. */
function marksOf(options: Options, spec: AnswerSpec, chosen: readonly number[]): Array<'ok' | 'no' | null> {
  const keys: readonly number[] = spec.kind === 'choice' ? [spec.key] : spec.kind === 'pick2' ? spec.key : [];
  return options.order.map((original, place) => (keys.includes(original) ? 'ok' : chosen.includes(place) ? 'no' : null));
}

/** «Задачи · задание 3 из 8» with the name of the exercise in bold. */
function Header({ text }: { text: string }) {
  const at = text.indexOf(' · ');
  return at < 0 ? <>{text}</> : <><b>{text.slice(0, at)}</b>{text.slice(at)}</>;
}

/**
 * A set of «Счёт и логика» on the squared sheet (spec §8.6, §4.5; mockup frames 2–4б), one task at a time: the header
 * and the quiet time bar, the task, the field with its unit or the numbered options. Enter (or «Ответить») answers; an
 * entry that does not read gets its hint and the task stays, its time going on (§2.4.2); Space skips; the time running
 * out is the same as a skip with its own heading. A right answer: «Верно» and the next task 600 ms later. Otherwise the
 * right answer, the given one struck out, the steps of the solution and the written work, and «Дальше» by Enter. The
 * window losing focus does not stop a task: its time goes on. Timers as in NumSeriesView: performance.now, a timeout for
 * the limit, a tick of 250 ms. After the last task the answers go to `onSubmit`; the controller's check is final.
 */
export default function TaskSetView({ step, exposeAnswer, busy, onProgress, onSubmit }: TaskSetViewProps) {
  const { items } = step;
  const [index, setIndex] = useState(0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [chosen, setChosen] = useState<readonly number[]>([]);
  const [left, setLeft] = useState<{ index: number; ms: number } | null>(null);

  const answers = useRef<TaskAnswer[]>([]);
  const itemStart = useRef(0);
  const finished = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The phone (phone spec §4.7, §4.8): the text of the field is the screen's (its keypad writes it), so is the number of
  // the row «0…N»; both belong to the task on screen.
  const phone = useProfile() === 'mobile';
  const repo = useContext(AppContext)?.repo;
  const [typedText, setTypedText] = useState<{ index: number; text: string }>({ index: 0, text: '' });
  const [counted, setCounted] = useState<{ index: number; n: number | null }>({ index: 0, n: null });
  const reviewSince = useRef(0);

  const item = items[index];
  const task = item?.task;
  const limitMs = item?.timeLimitMs ?? 0;
  const options = task === undefined ? null : optionsOf(task.prompt);
  const phase = feedback === null ? 'task' : 'feedback';
  const phoneText = typedText.index === index ? typedText.text : '';
  const phoneCount = counted.index === index ? counted.n : null;

  /** Stores the answer to the task on screen and shows its feedback. */
  const record = (answer: Omit<TaskAnswer, 'itemId' | 'timeMs'>, outcome: Outcome, shownChoice: readonly number[] = []): void => {
    if (task === undefined || feedback !== null || finished.current) return;
    // One answer per task: a skip and the time out in the same moment, before the feedback shows, store the first only.
    if (answers.current.length > index) return;
    // Never above the limit (U-R44): a timeout reports the limit itself, an answer in the last tick is capped at it.
    const elapsed = answer.reason === 'timeout' ? limitMs : performance.now() - itemStart.current;
    answers.current.push({ itemId: task.id, ...answer, timeMs: Math.min(Math.max(0, elapsed), limitMs) });
    onProgress(answers.current.length / items.length, [...answers.current]);
    setFeedback({ outcome, given: answer.given, chosen: shownChoice });
  };

  /** The next task, or the answers to onSubmit after the last one. */
  const advance = (): void => {
    if (finished.current) return;
    if (index + 1 >= items.length) {
      finished.current = true;
      onSubmit([...answers.current]);
      return;
    }
    setIndex(index + 1);
    setFeedback(null);
    setHint(null);
    setChosen([]);
  };
  const advanceLater = useEffectEvent(advance);
  const onTimeout = useEffectEvent(() => {
    record({ given: null, reason: 'timeout' }, 'timeout');
  });

  // The phone (0.5.1): the screen stays on while the set is on screen, its tasks and their feedback — a task may get twice
  // its time, and the screen going off hides the app, which pauses the set and drops the task. The pause, the result and
  // leaving take this screen away and let the screen go off again. A failure is one line of the app's log.
  useEffect(() => {
    if (!phone) return undefined;
    return holdScreenOn(navigator, {
      during: 'набора',
      log: (line) => {
        if (repo !== undefined) void logEvent(repo, 'warn', line);
      },
    });
  }, [phone, repo]);

  // The time of the task on screen; it stops on the feedback.
  useEffect(() => {
    if (phase !== 'task') return;
    const now = performance.now();
    itemStart.current = now;
    const deadline = now + limitMs;
    const tick = setInterval(() => {
      setLeft({ index, ms: Math.max(0, deadline - performance.now()) });
    }, TICK_MS);
    const expire = setTimeout(() => {
      onTimeout();
    }, limitMs);
    return () => {
      clearInterval(tick);
      clearTimeout(expire);
    };
  }, [index, phase, limitMs]);

  // «Верно»: the next task without a key.
  useEffect(() => {
    if (feedback?.outcome !== 'correct') return;
    const timer = setTimeout(() => {
      advanceLater();
    }, NEXT_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [feedback]);

  // The phone: when the feedback of a mistake came up (the guard of «Дальше»).
  useEffect(() => {
    if (feedback !== null && feedback.outcome !== 'correct') reviewSince.current = performance.now();
  }, [feedback]);

  // Options have no field: the heading takes the focus, so the keys go to the window, not to a button.
  useEffect(() => {
    if (phase === 'task' && options !== null) heading.current?.focus();
  }, [phase, index, options]);

  const submitTyped = (raw: string): void => {
    if (task === undefined || busy) return;
    const check = checkAnswer(task.answer, raw, 'training');
    if (check.result === 'hint') {
      setHint(hintText(check.hint));
      return;
    }
    record({ given: encodeGiven(task.answer, raw) }, check.result === 'correct' ? 'correct' : 'wrong');
  };

  const submitChoice = (): void => {
    if (task === undefined || options === null || busy) return;
    if (options.kind === 'choice' && chosen.length !== 1) {
      setHint(CHOOSE_OPTION_HINT);
      return;
    }
    if (options.kind === 'pick2' && chosen.length !== 2) {
      setHint(PICK_TWO_HINT);
      return;
    }
    const given = encodeChoice(chosen.map((place) => options.order[place] ?? -1));
    const correct = checkAnswer(task.answer, given, 'training').result === 'correct';
    record({ given }, correct ? 'correct' : 'wrong', chosen);
  };

  /** The phone: «Ответить» takes the screen's own field, the number of the row «0…N» or the options. */
  const answerPhone = (): void => {
    if (task === undefined) return;
    const input = phoneInput(task);
    if (input === 'options') submitChoice();
    else if (input !== 'count') submitTyped(phoneText);
    else if (busy) return;
    else if (phoneCount === null) setHint(CHOOSE_OPTION_HINT);
    else submitTyped(String(phoneCount));
  };

  const fieldText = (): string => root.current?.querySelector<HTMLInputElement>('input.field')?.value ?? '';
  const answerNow = (): void => {
    if (phone) answerPhone();
    else if (options === null) submitTyped(fieldText());
    else submitChoice();
  };

  useKeyDown((e) => {
    // A key with Ctrl, Alt or Meta is never the screen's (Alt+Space opens the window menu): no skip, no answer.
    if (task === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
    const space = e.code === 'Space' || e.key === ' ';
    if (feedback !== null) {
      // Nothing to skip on the feedback; Space must not press «Дальше» either.
      if (space) e.preventDefault();
      else if (isEnter(e) && !fromControl(e) && feedback.outcome !== 'correct') {
        e.preventDefault();
        advance();
      }
      return;
    }
    if (space) {
      // The phone: a letter is typed on the system keyboard, whose space never skips.
      if (phone && task.answer.kind === 'letter' && e.target instanceof HTMLInputElement) return;
      // A space inside a typed number belongs to it («1 3/4», «12 500»): only an empty field skips.
      const typing = task.answer.kind === 'number' && e.target instanceof HTMLInputElement && e.target.value.trim() !== '';
      if (typing) return;
      e.preventDefault();
      record({ given: null, reason: 'skipped' }, 'skipped');
      return;
    }
    if (isEnter(e) && !fromControl(e)) {
      e.preventDefault();
      answerNow();
    }
  }, !busy);

  if (item === undefined || task === undefined) return null;
  const leftMs = left !== null && left.index === index ? left.ms : limitMs;
  const typed = options === null;
  const wrongWay = feedback !== null && feedback.outcome !== 'correct';
  const side = wrongWay && task.column !== null;
  const steps = wrongWay ? solutionSteps(task) : [];
  const letters = task.answer.kind === 'letter';
  const sheetClass = [phase === 'task' ? 'is-task' : null, steps.length > 0 ? 'has-note' : null, side ? 'has-side' : null].filter((c) => c !== null).join(' ');

  if (phone) {
    return (
      <TaskSetPhone
        rootRef={root}
        headingRef={heading}
        step={step}
        index={index}
        task={task}
        exposed={exposeAnswer ? { kind: task.answer.kind, answer: e2eAnswer(task) } : null}
        busy={busy}
        feedback={feedback}
        hint={hint}
        options={options}
        chosen={chosen}
        marks={feedback === null || options === null ? undefined : marksOf(options, task.answer, feedback.chosen)}
        leftMs={leftMs}
        limitMs={limitMs}
        text={phoneText}
        count={phoneCount}
        onKey={(key) => {
          if (busy || feedback !== null) return;
          setTypedText({ index, text: applyKey(phoneText, key) });
        }}
        onType={(text) => {
          if (busy || feedback !== null) return;
          setTypedText({ index, text });
        }}
        onCount={(n) => {
          if (busy || feedback !== null) return;
          setHint(null);
          setCounted({ index, n: phoneCount === n ? null : n });
        }}
        onToggle={(place) => {
          if (busy || options === null) return;
          setHint(null);
          if (chosen.includes(place)) setChosen(chosen.filter((c) => c !== place));
          else setChosen(options.kind === 'pick2' ? [...chosen, place] : [place]);
        }}
        onAnswer={answerNow}
        onSkip={() => {
          if (busy) return;
          record({ given: null, reason: 'skipped' }, 'skipped');
        }}
        onNext={() => {
          if (performance.now() - reviewSince.current < NEXT_GUARD_MS) return;
          advance();
        }}
        onPause={pressEscape}
      />
    );
  }

  return (
    <div
      ref={root}
      className="sess taskset"
      {...dataScreen('taskset')}
      data-phase={phase}
      data-auto={feedback?.outcome === 'correct' ? '' : undefined}
      data-answer-kind={exposeAnswer ? task.answer.kind : undefined}
      data-e2e-answer={exposeAnswer ? e2eAnswer(task) : undefined}
    >
      <div className="sess-head">
        <h2 ref={heading} tabIndex={-1}>
          <Header text={taskHeader(step.exercise, step.from + index, step.of)} />
        </h2>
        {phase === 'task' && <TimeBar leftMs={leftMs} limitMs={limitMs} />}
      </div>
      <Sheet className={sheetClass === '' ? undefined : sheetClass}>
        <div className="sheet-main">
          <TaskPrompt prompt={task.prompt} />
          {letters && phase === 'task' && <p className="ask">{LETTER_HINT}</p>}
          {options !== null && (
            <OptionList
              options={options.options}
              pick={options.kind === 'pick2' ? 2 : 1}
              chosen={feedback?.chosen ?? chosen}
              marks={feedback === null ? undefined : marksOf(options, task.answer, feedback.chosen)}
              onToggle={(place) => {
                if (busy) return;
                setHint(null);
                if (chosen.includes(place)) setChosen(chosen.filter((c) => c !== place));
                else setChosen(options.kind === 'pick2' ? [...chosen, place] : [place]);
              }}
            />
          )}
          <div className="fb-live" aria-live="polite">
            {feedback !== null && (
              <p className="fb-title">
                <Mark kind={feedback.outcome === 'correct' ? 'ok' : 'no'} />
                {FEEDBACK_TITLES[feedback.outcome]}
              </p>
            )}
          </div>
          {phase === 'task' &&
            (typed ? (
              <AnswerField key={index} spec={task.answer} hint={hint} disabled={busy} onSubmit={submitTyped} />
            ) : (
              <p className="sheet-hint" aria-live="polite">
                {hint ?? ''}
              </p>
            ))}
          {wrongWay && typed && (
            <div className="ans-pair">
              {feedback.outcome !== 'timeout' && (
                <div className="ans">
                  <span className="ask">{GIVEN_LABEL}</span>
                  <span className={givenText(task, feedback.given) === NO_ANSWER ? 'given is-none' : 'given'}>
                    {sheetText(givenText(task, feedback.given))}
                  </span>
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
      <div className="actions">
        {phase === 'task' && (
          <>
            <button
              type="button"
              className="btn btn-primary"
              {...dataAction('primary')}
              aria-label={`${ANSWER_BUTTON} (Enter)`}
              disabled={busy}
              onClick={answerNow}
              onKeyDown={ignoreRepeat}
            >
              {ANSWER_BUTTON} <kbd>Enter</kbd>
            </button>
            <p className="keys-line">
              {options !== null && (
                <span>
                  <kbd className="key">1</kbd>–<kbd className="key">{options.options.length}</kbd> — {KEY_HINTS.choose}
                </span>
              )}
              <span>
                <kbd className="key">{KEY_HINTS.space}</kbd> — {KEY_HINTS.skip}
              </span>
            </p>
          </>
        )}
        {wrongWay && (
          <button
            type="button"
            className="btn btn-primary"
            {...dataAction('primary')}
            aria-label={`${NEXT_LABEL} (Enter)`}
            autoFocus
            disabled={busy}
            onClick={advance}
            onKeyDown={ignoreRepeat}
          >
            {NEXT_LABEL} <kbd>Enter</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
