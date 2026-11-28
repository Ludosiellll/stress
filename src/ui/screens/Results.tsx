import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RESULTS_TEXT, rowLabel } from '../../session/wording/results';
import { useApp } from '../AppContext';
import { logEvent } from '../errorLog';
import { loadResultsModel, type ResultsExerciseId, type ResultsModel, type ResultsRow } from '../resultsModel';
import { dataAction, dataScreen } from '../screenIds';
import Progress from './Progress';

export interface ResultsProps {
  /** A row of sections 3 and 4: the page of its exercise. */
  onOpen: (exercise: ResultsExerciseId) => void;
  /** Back from the page of this exercise: its row takes the focus. */
  focus?: ResultsExerciseId;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * A row of «Реакция и внимание» or «Память»: name · обычно сейчас · две недели назад · слово. It is a button: Tab reaches
 * it, Enter opens the page. A word without a number two weeks ago («сравнить пока не с чем») takes both last columns.
 */
function Row({ row, onOpen, focused }: { row: ResultsRow; onOpen: () => void; focused: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (focused) ref.current?.focus();
  }, [focused]);
  const wide = row.then === null && row.word !== null;
  // A cell with a number in the type of numbers; the empty cells («ещё не тренировал», «нет данных») in words.
  const cell = (text: string | null): string | undefined => (text !== null && /\d/u.test(text) ? 'num' : undefined);
  return (
    <button ref={ref} type="button" className="row" data-exercise={row.exercise} aria-label={rowLabel(row)} onClick={onOpen}>
      <span>{row.title}</span>
      <span className={cell(row.now)}>{row.now}</span>
      {wide ? (
        <span className="is-wide">{row.word}</span>
      ) : (
        <>
          <span className={cell(row.then)}>{row.then}</span>
          <span>{row.word}</span>
        </>
      )}
    </button>
  );
}

function Head() {
  return (
    <div className="row is-head" aria-hidden="true">
      <span />
      <span>{RESULTS_TEXT.usualNow}</span>
      <span>{RESULTS_TEXT.twoWeeksAgo}</span>
      <span />
    </div>
  );
}

/**
 * «Результаты» (spec §7.11; mockup frame 8): «Реакция и внимание», «Память», «Проверки» and «Подробнее» — sections 1
 * and 2 come with tasks I5b and I3. «Подробнее» is folded; inside it the old «Прогресс», unchanged and loaded when it
 * is opened (ruling U-R38). A check opens it: the checks live there. Esc does nothing on a section (§8.1).
 */
export default function Results({ onOpen, focus }: ResultsProps) {
  const { repo } = useApp();
  const [model, setModel] = useState<ResultsModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    let live = true;
    loadResultsModel(repo, new Date()).then(
      (m) => {
        if (!live) return;
        setModel(m);
        setError(null);
      },
      (e: unknown) => {
        void logEvent(repo, 'error', `Результаты: не удалось загрузить данные: ${errorText(e)}`, e instanceof Error ? (e.stack ?? '') : '');
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [repo, attempt]);

  const openChecks = (): void => {
    const details = more.current;
    if (details === null) return;
    details.open = true;
    setOpen(true);
    const summary = details.querySelector('summary');
    summary?.focus();
    summary?.scrollIntoView({ block: 'start' });
  };

  if (error !== null && model === null) {
    return (
      <div {...dataScreen('load-error')}>
        <p role="alert">
          {RESULTS_TEXT.loadError}: {error}
        </p>
        <div className="actions">
          <button type="button" {...dataAction('primary')} onClick={() => { setError(null); setAttempt((n) => n + 1); }}>
            {RESULTS_TEXT.retry}
          </button>
        </div>
      </div>
    );
  }
  if (model === null) return <p {...dataScreen('loading')}>{RESULTS_TEXT.loading}</p>;

  const row = (r: ResultsRow) => <Row key={r.exercise} row={r} focused={r.exercise === focus} onOpen={() => { onOpen(r.exercise); }} />;
  return (
    <div className="results-page" {...dataScreen('results')}>
      <section className="sec rows-2" aria-labelledby="results-reaction">
        <h2 id="results-reaction">{RESULTS_TEXT.reaction}</h2>
        <Head />
        {model.reaction.map(row)}
      </section>
      <section className="sec rows-2" aria-labelledby="results-memory">
        <h2 id="results-memory">{RESULTS_TEXT.memory}</h2>
        <Head />
        {row(model.memory.row)}
        {model.memory.spanLine !== null && <p className="sec-note">{model.memory.spanLine}</p>}
      </section>
      {model.checks.length > 0 && (
        <section className="sec rows-link" aria-labelledby="results-checks">
          <h2 id="results-checks">{RESULTS_TEXT.checks}</h2>
          {model.checks.map((c) => (
            <button key={c.diagnosticId} type="button" className="row" data-check={c.diagnosticId} onClick={openChecks}>
              <span>{c.title}</span>
            </button>
          ))}
        </section>
      )}
      <details ref={more} className="more results-more" onToggle={(e) => { setOpen(e.currentTarget.open); }}>
        <summary>
          {RESULTS_TEXT.more} <span>{RESULTS_TEXT.moreNote}</span>
        </summary>
        {open && <Progress embedded />}
      </details>
    </div>
  );
}
