import { useEffect, useLayoutEffect, useRef } from 'react';
import { flagKey } from '../../session/taskSet';
import { FLAGGED_LINE, FLAG_LINK, mistakeNumber, mistakesTitle, type MistakeView } from '../../session/wording/result';
import { GIVEN_LABEL, NO_ANSWER, RIGHT_LABEL, sheetText } from '../../session/wording/task';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';
import ColumnWork from './ColumnWork';
import Mark from './Mark';
import OptionList from './OptionList';
import SolutionSteps from './SolutionSteps';
import TaskPrompt from './TaskPrompt';

export interface MistakesProps {
  /** The name of the exercise over the heading: the title of the result («Проценты и дроби»). */
  title: string;
  items: readonly MistakeView[];
  /** The tasks flagged «Задание с ошибкой?», by flagKey: their link is replaced by «Отмечено…». */
  flagged: ReadonlySet<string>;
  onFlag: (ref: MistakeView['flagRef']) => void;
  /** «Назад» after a set, «На главную» after «Как на тесте» (§8.8). */
  backLabel: string;
  onBack: () => void;
  /** Esc, when it is not the main button: after «Как на тесте» Enter goes home and Esc back to the result (§8.8). */
  onEscape?: () => void;
}

/** The options of a task with options, as they were shown; nothing to press (no keys, no marks: the answers are written under it). */
function Options({ prompt }: { prompt: MistakeView['prompt'] }) {
  if (prompt.kind !== 'choice' && prompt.kind !== 'pick2') return null;
  return <OptionList options={prompt.options} pick={prompt.kind === 'pick2' ? 2 : 1} chosen={[]} marks={prompt.options.map(() => null)} onToggle={() => undefined} />;
}

/** A number is written in the monospace font; the text of an option is not. */
const isTyped = (prompt: MistakeView['prompt']): boolean => prompt.kind !== 'choice' && prompt.kind !== 'pick2';

/**
 * The mistakes of a set or of «Как на тесте» (spec §8.8, §3.9; mockup frames 5б, 15б): the name of the exercise and
 * «Ошибки (N)», then each wrong task in its order — the cross and «Задание {i}», the task as it looked, «Твой ответ»
 * struck out («—» without one), «Верный ответ» with its unit, the small link «Задание с ошибкой?», the steps of the
 * solution without «Ответ: …» and the written work. The page scrolls; it opens at the top with the focus on the heading.
 * Enter and Esc go back (`backLabel` is the main button; after the test Esc goes back to its result and Enter home,
 * `onEscape`); the link takes Tab and its own Enter, which flags the task and
 * leaves the screen open (U-R41). Once flagged, the link becomes «Отмечено. Это задание больше не появится.» and keeps
 * the focus where the link was.
 */
export default function Mistakes({ title, items, flagged, onFlag, backLabel, onBack, onEscape = onBack }: MistakesProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLElement>(null);
  /** The task whose link was pressed: its line takes the focus once it is flagged. */
  const pressed = useRef<string | null>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const key = pressed.current;
    if (key === null || !flagged.has(key)) return;
    pressed.current = null;
    root.current?.querySelector<HTMLElement>(`[data-flagged="${key}"]`)?.focus();
  }, [flagged]);

  useKeyDown((e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onEscape();
    } else if (isEnter(e) && !fromControl(e)) {
      e.preventDefault();
      onBack();
    }
  });

  return (
    <article ref={root} className="page mistakes" {...dataScreen('mistakes')}>
      <p className="who">{title}</p>
      <h1 ref={heading} className="t-title" tabIndex={-1}>
        {mistakesTitle(items.length)}
      </h1>
      {items.map((m) => {
        const key = flagKey(m.flagRef);
        const none = m.given === NO_ANSWER;
        const num = isTyped(m.prompt) ? ' num' : '';
        return (
          <section key={m.number} className="err" aria-labelledby={`err-${String(m.number)}`}>
            <Mark kind="no" />
            <h2 id={`err-${String(m.number)}`} className="err-n">
              {mistakeNumber(m.number)}
            </h2>
            <div className="task-s">
              <TaskPrompt prompt={m.prompt} />
              <Options prompt={m.prompt} />
            </div>
            <p className="err-ans">
              <span>
                {GIVEN_LABEL}: <span className={none ? `given is-none${num}` : `given${num}`}>{sheetText(m.given)}</span>
              </span>
              <span>
                {RIGHT_LABEL}: <b className={`fix${num}`}>{sheetText(m.right)}</b>
              </span>
              {flagged.has(key) ? (
                <span className="flag is-done" tabIndex={-1} data-flagged={key}>
                  {FLAGGED_LINE}
                </span>
              ) : (
                <button
                  type="button"
                  className="link flag"
                  onClick={() => {
                    pressed.current = key;
                    onFlag(m.flagRef);
                  }}
                >
                  {FLAG_LINK}
                </button>
              )}
            </p>
            <SolutionSteps lines={m.solution} />
            {m.column !== null && <ColumnWork layout={m.column} />}
          </section>
        );
      })}
      <button type="button" className="btn btn-primary" {...dataAction('primary')} aria-label={`${backLabel} (Enter)`} onClick={onBack} onKeyDown={ignoreRepeat}>
        {backLabel} <kbd>Enter</kbd>
      </button>
    </article>
  );
}
