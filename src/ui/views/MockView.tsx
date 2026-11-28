import { useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { checkAnswer, encodeChoice, encodeGiven } from '../../modules/tasks/answer';
import type { Prompt, TaskItem } from '../../modules/tasks/types';
import type { MockAnswer, StepOf } from '../../session/steps';
import {
  ABORT_QUESTION,
  EMPTY_ANSWER_HINT,
  MINUTE_LEFT_LINE,
  MOCK_LABELS,
  allAnsweredLine,
  finishQuestion,
  mockTaskHeader,
  mockTimeLeft,
  type MockCell,
} from '../../session/wording/mock';
import { MOCK_EMPTY_PHONE } from '../../session/wording/phone';
import { ANSWER_BUTTON, LETTER_HINT, PICK_TWO_HINT, hintText } from '../../session/wording/task';
import { AppContext } from '../AppContext';
import { logEvent } from '../errorLog';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { applyKey } from '../keypad';
import { holdScreenOn } from '../phone/wakeLock';
import { useProfile } from '../profile';
import { dataAction, dataScreen } from '../screenIds';
import AnswerField from './AnswerField';
import MockPhone, { type MockQuestion } from './MockPhone';
import MockStrip from './MockStrip';
import OptionList from './OptionList';
import Sheet from './Sheet';
import TaskPrompt from './TaskPrompt';
import { NEXT_GUARD_MS, e2eAnswer } from './TaskSetView';

export interface MockViewProps {
  step: StepOf<'mock_block'>;
  /** e2e mode only: the answer of the task on screen goes into data-e2e-answer for the test bot. */
  exposeAnswer: boolean;
  /** The answers are being saved: nothing reacts. */
  busy: boolean;
  /** «Закончить», or the time out: one answer per task, in order, and the time used (both at most the limit). */
  onSubmit: (answers: MockAnswer[], usedMs: number) => void;
  /** «Прервать» on the question of Esc: nothing is sent. */
  onAbort: () => void;
}

type Options = Extract<Prompt, { kind: 'choice' } | { kind: 'pick2' }>;

/** An answer recorded by Enter: the text as typed, or the options chosen (their places as shown, from zero). */
type Recorded = { kind: 'typed'; raw: string } | { kind: 'options'; places: readonly number[] };

/** The question on screen: Esc, or «Закончить» with the tasks still without an answer when it was asked. */
type Ask = { kind: 'abort' } | { kind: 'finish'; blank: number };

const TICK_MS = 250;
/** «Осталась минута» comes this long before the end and stays this long (§5.3: once, without blinking). */
const MINUTE_MS = 60_000;
const MINUTE_NOTE_MS = 10_000;

const optionsOf = (prompt: Prompt): Options | null => (prompt.kind === 'choice' || prompt.kind === 'pick2' ? prompt : null);
const placesOf = (r: Recorded | null | undefined): readonly number[] => (r?.kind === 'options' ? r.places : []);
/** The phone: the text a task opens with — its recorded answer typed (or chosen on the row «0…N»), never an unrecorded one. */
const draftOf = (r: Recorded | null | undefined): string => (r?.kind === 'typed' ? r.raw : '');
const replaced = <T,>(list: readonly T[], i: number, value: T): T[] => list.map((x, k) => (k === i ? value : x));

/** The answer as the controller takes it (§11.4): a typed text normalised by encodeGiven, options by encodeChoice. */
function givenOf(task: TaskItem, r: Recorded | null): string | null {
  if (r === null) return null;
  if (r.kind === 'typed') return encodeGiven(task.answer, r.raw);
  const options = optionsOf(task.prompt);
  return options === null ? null : encodeChoice(r.places.map((place) => options.order[place] ?? -1));
}

/** «Как на тесте · задание 7 из 50» with the name of the test in bold. */
function Header({ text }: { text: string }) {
  const at = text.indexOf(' · ');
  return at < 0 ? <>{text}</> : <><b>{text.slice(0, at)}</b>{text.slice(at)}</>;
}

/**
 * «Как на тесте» on screen (spec §5.3; the notebook of the set screen, mockup frames 2–4а): the header with the time
 * left, the strip of the tasks, one task on the squared sheet — the same TaskPrompt, AnswerField and OptionList as in a
 * set, so a task looks the same in training and in the test —, «Ответить» and «Закончить». No feedback: an entry is
 * checked by the same checkAnswer as the controller's only for its notation (a hint, and the task stays); the score is the
 * controller's. The keys are those of the table of §5.3: Enter records and goes to the next task without an answer by
 * number, round (an empty entry gets the hint; an emptied one erases the answer); Space skips; ↑ ↓ and PageUp PageDown
 * move by number without recording; 1…5 choose. Esc asks «Прервать?», «Закончить» asks how many are left; the last
 * answer asks it by itself. The clock is the wall clock from the first task on: no question and no lost focus stops it.
 * At the end the input closes and what stands in the field unrecorded counts as given. No time sent is above the limit.
 * A key with Ctrl, Alt or Meta is never the screen's.
 *
 * On the phone (phone spec §4.13; MockPhone draws it) the same state and the same functions: the text of the field and
 * the number of the row «0…N» are the screen's (the keypad writes them, they open with the recorded answer); «Пропустить»
 * is Space, «Ответить» Enter; «Все задания» is a screen of its own over the task, the only way by touch to another task
 * without recording (↑ ↓ of an outer keyboard still move); the system Back is Esc, as here. While «Все задания» is open,
 * Enter goes back to the task and no other key but Esc works. The screen is kept on while the test is on screen.
 * A double tap never acts twice (review A4): for NEXT_GUARD_MS (A3's guard) after a question comes up or goes, or «Все
 * задания» opens or closes, a tap on any control on screen does nothing; after a new task comes by «Ответить» or
 * «Пропустить», a tap on those two buttons does nothing (the keypad, the row and the options take it at once). Keys and
 * the clock are not guarded.
 */
export default function MockView({ step, exposeAnswer, busy, onSubmit, onAbort }: MockViewProps) {
  const { items, limitMs } = step;
  const n = items.length;
  const phone = useProfile() === 'mobile';
  const app = useContext(AppContext);
  const [index, setIndex] = useState(0);
  const [recorded, setRecorded] = useState<ReadonlyArray<Recorded | null>>(() => items.map(() => null));
  /** Left at least once without an answer: the dot of the strip, «вернуться». */
  const [left, setLeft] = useState<readonly boolean[]>(() => items.map(() => false));
  const [chosen, setChosen] = useState<readonly number[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [leftMs, setLeftMs] = useState(limitMs);
  const [closed, setClosed] = useState(false);
  /** A new mount of the field on every visit: it opens with the answer recorded, never with an unrecorded one. */
  const [visit, setVisit] = useState(0);
  /** The phone: the text of the field, or the number chosen on the row «0…N», of this visit. */
  const [draft, setDraft] = useState('');
  /** The phone: the screen «Все задания» is open. */
  const [all, setAll] = useState(false);

  /** The phone: when the screen last changed under the finger (a question, «Все задания»), and when the task did. */
  const screenAt = useRef(Number.NEGATIVE_INFINITY);
  const taskAt = useRef(Number.NEGATIVE_INFINITY);
  const times = useRef<number[]>(items.map(() => 0));
  const visits = useRef<number[]>(items.map((_, i) => (i === 0 ? 1 : 0)));
  const startedAt = useRef(0);
  const since = useRef(0);
  const deadline = useRef(Number.POSITIVE_INFINITY);
  const finished = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const askId = useId();

  const task = items[index];
  const options = task === undefined ? null : optionsOf(task.prompt);
  const locked = busy || closed;

  /** The wall clock, never past the end of the test. */
  const clock = (): number => Math.min(Date.now(), deadline.current);
  /** The time on screen goes to the task on screen. */
  const settle = (): void => {
    const now = clock();
    times.current[index] = (times.current[index] ?? 0) + Math.max(0, now - since.current);
    since.current = now;
  };

  const fieldText = (): string => (phone ? draft : (root.current?.querySelector<HTMLInputElement>('input.field')?.value ?? ''));
  const emptyHint = phone ? MOCK_EMPTY_PHONE : EMPTY_ANSWER_HINT;
  /** What stands on the task on screen and is not recorded: a text, or options; null — nothing. */
  const pending = (): Recorded | null => {
    if (options !== null) {
      // A pair half changed (one of two marked) never replaces a complete answer recorded before: the end of the test
      // gives the recorded one.
      if (chosen.length === 0 || (options.kind === 'pick2' && chosen.length !== 2 && recorded[index] !== null)) return null;
      return { kind: 'options', places: chosen };
    }
    const raw = fieldText();
    return raw.trim() === '' ? null : { kind: 'typed', raw };
  };

  const focusTask = (): void => {
    if (options === null) root.current?.querySelector<HTMLInputElement>('input.field')?.focus();
    else heading.current?.focus();
  };

  /** To task `next`: the time so far to this one, its dot if it is left without an answer. */
  const goTo = (next: number, rec: ReadonlyArray<Recorded | null> = recorded): void => {
    if (next === index || next < 0 || next >= n) return;
    settle();
    if (rec[index] === null && left[index] !== true) setLeft(replaced(left, index, true));
    visits.current[next] = (visits.current[next] ?? 0) + 1;
    setIndex(next);
    setHint(null);
    setChosen(placesOf(rec[next]));
    setDraft(draftOf(rec[next]));
    setVisit((v) => v + 1);
  };

  /** The next task without an answer after the one on screen, by number, round; null — none but it. */
  const nextBlank = (rec: ReadonlyArray<Recorded | null>): number | null => {
    for (let k = 1; k < n; k++) {
      const j = (index + k) % n;
      if (rec[j] === null) return j;
    }
    return null;
  };

  /** Enter: the answer recorded (null — erased), then the next task without an answer; the last answer asks to finish. */
  const record = (r: Recorded | null): void => {
    const was = recorded[index] ?? null;
    const rec = replaced(recorded, index, r);
    setRecorded(rec);
    const next = nextBlank(rec);
    if (next !== null) goTo(next, rec);
    else if (r !== null && was === null) setAsk({ kind: 'finish', blank: 0 });
    else if (r !== null) goTo((index + 1) % n, rec);
  };

  const submitTyped = (raw: string): void => {
    if (task === undefined || locked || ask !== null) return;
    if (raw.trim() === '') {
      if (recorded[index] === null) setHint(emptyHint);
      else record(null);
      return;
    }
    const check = checkAnswer(task.answer, raw, 'mock');
    if (check.result === 'hint') {
      setHint(hintText(check.hint));
      return;
    }
    record({ kind: 'typed', raw });
  };

  const submitChoice = (): void => {
    if (options === null || locked || ask !== null) return;
    if (chosen.length === 0) {
      if (recorded[index] === null) setHint(emptyHint);
      else record(null);
      return;
    }
    if (options.kind === 'pick2' && chosen.length !== 2) {
      setHint(PICK_TWO_HINT);
      return;
    }
    record({ kind: 'options', places: chosen });
  };

  const answerNow = (): void => {
    if (options === null) submitTyped(fieldText());
    else submitChoice();
  };

  /** Space: on to the next task without an answer (by number when none is left but this one); its dot comes as it is left. */
  const skip = (): void => {
    goTo(nextBlank(recorded) ?? (index + 1) % n);
  };

  /** The answers and the time used go to the controller once: what stands on the task on screen counts as given. */
  const finish = (): void => {
    if (finished.current) return;
    finished.current = true;
    settle();
    const extra = pending();
    const answers = items.map(
      (t, i): MockAnswer => ({
        itemId: t.id,
        given: givenOf(t, i === index && extra !== null ? extra : (recorded[i] ?? null)),
        timeMs: Math.min(Math.max(0, times.current[i] ?? 0), limitMs),
        visits: visits.current[i] ?? 0,
      }),
    );
    setClosed(true);
    onSubmit(answers, Math.min(Math.max(0, clock() - startedAt.current), limitMs));
  };

  const timeUp = useEffectEvent(() => {
    setLeftMs(0);
    finish();
  });

  // The clock of the test, from the first task on: the wall clock, a tick of 250 ms and a timeout at the limit.
  useEffect(() => {
    const start = Date.now();
    startedAt.current = start;
    since.current = start;
    deadline.current = start + limitMs;
    const tick = setInterval(() => {
      const rest = Math.max(0, deadline.current - Date.now());
      setLeftMs(rest);
      if (rest === 0) timeUp();
    }, TICK_MS);
    const expire = setTimeout(() => {
      timeUp();
    }, limitMs);
    return () => {
      clearInterval(tick);
      clearTimeout(expire);
    };
  }, [limitMs]);

  // The phone: the screen stays on while the test is on screen (§4.13); a failure is one line of the app's log.
  const repo = app?.repo;
  useEffect(() => {
    if (!phone) return undefined;
    return holdScreenOn(navigator, {
      log: (line) => {
        if (repo !== undefined) void logEvent(repo, 'warn', line);
      },
    });
  }, [phone, repo]);

  // The phone: the moments the guard of a double tap counts from (performance.now, as the set's guard).
  const screenShown = `${ask?.kind ?? ''}|${String(all)}`;
  const lastScreen = useRef(screenShown);
  useLayoutEffect(() => {
    if (lastScreen.current === screenShown) return;
    lastScreen.current = screenShown;
    screenAt.current = performance.now();
  }, [screenShown]);
  const lastIndex = useRef(index);
  useLayoutEffect(() => {
    if (lastIndex.current === index) return;
    lastIndex.current = index;
    taskAt.current = performance.now();
  }, [index]);

  // Options have no field: the heading takes the focus, so the keys go to the window, not to a button.
  useEffect(() => {
    if (ask === null && !all && options !== null) heading.current?.focus();
  }, [ask, all, index, options]);

  const openFinish = (): void => {
    const extra = pending() !== null;
    setAsk({ kind: 'finish', blank: recorded.filter((r, i) => r === null && !(i === index && extra)).length });
  };
  const closeAsk = (): void => {
    setAsk(null);
  };
  /** The main button of the question (Enter): stay; finish only when every task has an answer. */
  const askMain = (): void => {
    if (ask?.kind === 'finish' && ask.blank === 0) finish();
    else closeAsk();
  };
  const askSecond = (): void => {
    if (ask?.kind === 'abort') onAbort();
    else if (ask?.kind === 'finish' && ask.blank > 0) finish();
    else closeAsk();
  };

  useKeyDown((e) => {
    if (task === undefined || closed || e.ctrlKey || e.altKey || e.metaKey) return;
    if (ask !== null) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAsk();
      } else if (isEnter(e) && !fromControl(e)) {
        e.preventDefault();
        askMain();
      }
      return;
    }
    // The phone's «Все задания»: Enter goes back to the task; Esc asks «Прервать?» below.
    if (all && e.key !== 'Escape') {
      if (isEnter(e) && !fromControl(e)) {
        e.preventDefault();
        setAll(false);
      }
      return;
    }
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        setAsk({ kind: 'abort' });
        return;
      case 'ArrowUp':
      case 'PageUp':
        e.preventDefault();
        goTo((index - 1 + n) % n);
        return;
      case 'ArrowDown':
      case 'PageDown':
        e.preventDefault();
        goTo((index + 1) % n);
        return;
    }
    if (e.code === 'Space' || e.key === ' ') {
      const field = e.target instanceof HTMLInputElement ? e.target : null;
      // A space inside a typed number belongs to it («1 3/4», «12 500»); on a focused button it presses the button.
      if ((field !== null && task.answer.kind === 'number' && field.value.trim() !== '') || (field === null && fromControl(e))) return;
      // The phone: a letter is typed on the system keyboard, whose space never skips.
      if (phone && field !== null && task.answer.kind === 'letter') return;
      e.preventDefault();
      skip();
      return;
    }
    if (isEnter(e) && !fromControl(e)) {
      e.preventDefault();
      answerNow();
    }
  }, !busy);

  if (task === undefined) return null;
  const cells = items.map((_, i): MockCell => (recorded[i] !== null ? 'answered' : left[i] === true ? 'skipped' : 'blank'));
  const minuteNote = limitMs > MINUTE_MS && leftMs <= MINUTE_MS && leftMs > MINUTE_MS - MINUTE_NOTE_MS;
  const typed = options === null;
  const recordedRaw = recorded[index];

  let question: MockQuestion | null = null;
  if (ask?.kind === 'abort') question = { text: ABORT_QUESTION, main: MOCK_LABELS.stay, second: MOCK_LABELS.abort };
  else if (ask?.kind === 'finish' && ask.blank > 0) question = { text: finishQuestion(ask.blank), main: MOCK_LABELS.back, second: MOCK_LABELS.finish };
  else if (ask?.kind === 'finish') question = { text: allAnsweredLine(leftMs), main: MOCK_LABELS.finish, second: MOCK_LABELS.backToAnswers };

  if (phone) {
    /** A tap this soon after the screen changed is the second tap of a double tap: it was meant for what stood there. */
    const screenFresh = (): boolean => performance.now() - screenAt.current < NEXT_GUARD_MS;
    const taskFresh = (): boolean => performance.now() - taskAt.current < NEXT_GUARD_MS;
    return (
      <MockPhone
        rootRef={root}
        headingRef={heading}
        index={index}
        n={n}
        task={task}
        exposed={exposeAnswer ? { kind: task.answer.kind, answer: e2eAnswer(task) } : null}
        leftMs={leftMs}
        minuteNote={minuteNote}
        locked={locked}
        hint={hint}
        options={options}
        chosen={chosen}
        draft={draft}
        cells={cells}
        all={all}
        question={question}
        onKey={(k) => {
          if (locked || ask !== null || all || screenFresh()) return;
          setHint(null);
          setDraft(applyKey(draft, k));
        }}
        onType={(text) => {
          if (locked || ask !== null || all) return;
          setHint(null);
          setDraft(text);
        }}
        onCount={(c) => {
          if (locked || ask !== null || all || screenFresh()) return;
          setHint(null);
          setDraft(draft === String(c) ? '' : String(c));
        }}
        onToggle={(place) => {
          if (locked || ask !== null || all || options === null || screenFresh()) return;
          setHint(null);
          if (chosen.includes(place)) setChosen(chosen.filter((c) => c !== place));
          else setChosen(options.kind === 'pick2' ? [...chosen, place] : [place]);
        }}
        onAnswer={() => {
          if (!all && !screenFresh() && !taskFresh()) answerNow();
        }}
        onEnter={() => {
          if (!all) answerNow();
        }}
        onSkip={() => {
          if (!locked && ask === null && !all && !screenFresh() && !taskFresh()) skip();
        }}
        onOpenAll={() => {
          if (!locked && ask === null) setAll(true);
        }}
        onCloseAll={() => {
          if (!screenFresh()) setAll(false);
        }}
        onCell={(i) => {
          if (locked || ask !== null || screenFresh()) return;
          if (i !== index) goTo(i);
          setAll(false);
        }}
        onFinish={() => {
          if (!locked && ask === null && !screenFresh()) openFinish();
        }}
        onAskMain={() => {
          if (!screenFresh()) askMain();
        }}
        onAskSecond={() => {
          if (!screenFresh()) askSecond();
        }}
        onAskClose={() => {
          if (!screenFresh()) closeAsk();
        }}
      />
    );
  }

  return (
    <div
      ref={root}
      className="sess mock"
      {...dataScreen('mock')}
      data-item={index + 1}
      data-left-ms={leftMs}
      data-answer-kind={exposeAnswer ? task.answer.kind : undefined}
      data-e2e-answer={exposeAnswer ? e2eAnswer(task) : undefined}
    >
      <div className="mock-head">
        <h2 ref={heading} tabIndex={-1}>
          <Header text={mockTaskHeader(index + 1, n)} />
        </h2>
        <p className="mock-note" aria-live="polite">
          {minuteNote ? MINUTE_LEFT_LINE : ''}
        </p>
        <p className="mock-time">{mockTimeLeft(leftMs)}</p>
      </div>
      <MockStrip
        cells={cells}
        current={index}
        onGo={(i) => {
          if (locked || ask !== null) return;
          if (i === index) focusTask();
          else goTo(i);
        }}
      />
      {/* Hidden under a question, never unmounted: what stands in the field stays there. */}
      <div className="mock-task" hidden={question !== null}>
        <Sheet className="is-task">
          <div className="sheet-main">
            <TaskPrompt prompt={task.prompt} />
            {task.answer.kind === 'letter' && <p className="ask">{LETTER_HINT}</p>}
            {options !== null && (
              <OptionList
                options={options.options}
                pick={options.kind === 'pick2' ? 2 : 1}
                chosen={chosen}
                onToggle={(place) => {
                  if (locked || ask !== null) return;
                  setHint(null);
                  if (chosen.includes(place)) setChosen(chosen.filter((c) => c !== place));
                  else setChosen(options.kind === 'pick2' ? [...chosen, place] : [place]);
                }}
              />
            )}
            {typed ? (
              <AnswerField
                key={`${String(index)}:${String(visit)}`}
                spec={task.answer}
                hint={hint}
                disabled={locked || question !== null}
                initial={recordedRaw?.kind === 'typed' ? recordedRaw.raw : ''}
                onSubmit={submitTyped}
              />
            ) : (
              <p className="sheet-hint" aria-live="polite">
                {hint ?? ''}
              </p>
            )}
          </div>
        </Sheet>
      </div>
      {question === null ? (
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            {...dataAction('primary')}
            aria-label={`${ANSWER_BUTTON} (Enter)`}
            disabled={locked}
            onClick={answerNow}
            onKeyDown={ignoreRepeat}
          >
            {ANSWER_BUTTON} <kbd>Enter</kbd>
          </button>
          <p className="keys-line">
            {options !== null && (
              <span>
                <kbd className="key">1</kbd>–<kbd className="key">{options.options.length}</kbd> — {MOCK_LABELS.choose}
              </span>
            )}
            <span>
              <kbd className="key">{MOCK_LABELS.space}</kbd> — {MOCK_LABELS.skip}
            </span>
            <span>
              <kbd className="key">↑</kbd> <kbd className="key">↓</kbd> — {MOCK_LABELS.move}
            </span>
          </p>
          <button type="button" className="btn btn-quiet mock-finish" {...dataAction('secondary')} disabled={locked} onClick={openFinish}>
            {MOCK_LABELS.finish}
          </button>
        </div>
      ) : (
        <section className="card mock-ask" role="alertdialog" aria-labelledby={askId}>
          <p id={askId} className="mock-ask-text">
            {question.text}
          </p>
          <div className="actions">
            <button
              type="button"
              className="btn btn-primary"
              {...dataAction('primary')}
              aria-label={`${question.main} (Enter)`}
              autoFocus
              disabled={locked}
              onClick={askMain}
              onKeyDown={ignoreRepeat}
            >
              {question.main} <kbd>Enter</kbd>
            </button>
            <button type="button" className="btn btn-quiet" {...dataAction('secondary')} disabled={locked} onClick={askSecond}>
              {question.second}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
