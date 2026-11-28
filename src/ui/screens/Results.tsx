import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { EXERCISES } from '../../modules/registry';
import { MOCK_LABELS } from '../../session/wording/mock';
import { difficultyLine } from '../../session/wording/phone';
import { logicRowLabel, RESULTS_TEXT, rowLabel } from '../../session/wording/results';
import { useApp } from '../AppContext';
import { logEvent } from '../errorLog';
import { useProfile } from '../profile';
import {
  loadPhoneResultsModel,
  loadResultsModel,
  type LogicRow,
  type MockSection,
  type PageExerciseId,
  type PhoneMockSection,
  type PhoneResultsModel,
  type ResultsModel,
  type ResultsRow,
} from '../resultsModel';
import { dataAction, dataScreen } from '../screenIds';
import Progress from './Progress';

export interface ResultsProps {
  /** A row of sections 2–4: the page of its exercise. */
  onOpen: (exercise: PageExerciseId) => void;
  /** Back from the page of this exercise: its row takes the focus. */
  focus?: PageExerciseId;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** A cell with a number in the type of numbers; the empty cells («ещё не тренировал», «нет данных») in words. */
const cell = (text: string | null): string | undefined => (text !== null && /\d/u.test(text) ? 'num' : undefined);

/** The row a page was opened from takes the focus back. */
function useFocused(focused: boolean): RefObject<HTMLButtonElement | null> {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (focused) ref.current?.focus();
  }, [focused]);
  return ref;
}

/**
 * A row of «Счёт и логика»: name · обычно верно · сложность (§7.11). A button, as the rows of the other sections: Tab
 * reaches it, Enter opens the page.
 */
function SetRow({ row, onOpen, focused }: { row: LogicRow; onOpen: () => void; focused: boolean }) {
  const ref = useFocused(focused);
  return (
    <button ref={ref} type="button" className="row" data-exercise={row.exercise} aria-label={logicRowLabel(row)} onClick={onOpen}>
      <span>{row.title}</span>
      <span className={cell(row.usual)}>{row.usual}</span>
      <span>{row.word}</span>
    </button>
  );
}

/**
 * A row of «Реакция и внимание» or «Память»: name · обычно сейчас · две недели назад · слово. It is a button: Tab reaches
 * it, Enter opens the page. A word without a number two weeks ago («сравнить пока не с чем») takes both last columns.
 */
function Row({ row, onOpen, focused }: { row: ResultsRow; onOpen: () => void; focused: boolean }) {
  const ref = useFocused(focused);
  const wide = row.then === null && row.word !== null;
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

function SetHead() {
  return (
    <div className="row is-head" aria-hidden="true">
      <span />
      <span>{RESULTS_TEXT.usualRight}</span>
      <span>{RESULTS_TEXT.difficulty}</span>
    </div>
  );
}

/** The chart of section 1 (mockup frame 8, `.chart`): 300 × 132, the scores from 0 at the bottom to 50 at the top. */
/** The label of the goal stands left of its line, out of the way of the dots and their scores. */
const CHART = { width: 300, top: 14, bottom: 108, left: 76, right: 282, goalFrom: 60, edge: 8, dates: 128 } as const;
const SCALE = 50;
const GOAL = 25;
const yOf = (of50: number): number => Math.round((CHART.bottom - (of50 / SCALE) * (CHART.bottom - CHART.top)) * 10) / 10;

/**
 * The scores of the tests in their order (§7.11): the axis 0–50, the dashed line of the goal 25 with its label, a dot per
 * test, the scores of the first and the last written by their dots, the days of the first and the last under them.
 */
function MockChart({ chart }: { chart: NonNullable<MockSection['chart']> }) {
  const n = chart.points.length;
  const xOf = (i: number): number => (n === 1 ? (CHART.left + CHART.right) / 2 : Math.round((CHART.left + (i * (CHART.right - CHART.left)) / (n - 1)) * 10) / 10);
  const dots = chart.points.map((p, i) => ({ x: xOf(i), y: yOf(p.of50), score: p.score }));
  const ends = n === 1 ? dots : [dots[0], dots.at(-1)].filter((d) => d !== undefined);
  const goal = yOf(GOAL);
  return (
    <svg className="chart" viewBox={`0 0 ${String(CHART.width)} 132`} role="img" aria-label={chart.label}>
      <line className="ch-goal" x1={CHART.goalFrom} y1={goal} x2={CHART.width - CHART.edge} y2={goal} />
      <text x={0} y={goal + 4}>
        {MOCK_LABELS.chartGoal}
      </text>
      {n > 1 && <polyline className="ch-line" points={dots.map((d) => `${String(d.x)},${String(d.y)}`).join(' ')} />}
      {dots.map((d, i) => (
        <circle key={i} className="ch-dot" cx={d.x} cy={d.y} r={5} />
      ))}
      {ends.map((d, i) => (
        <text key={i} className="ch-val" x={d.x} y={d.y < 32 ? d.y + 22 : d.y - 11} textAnchor="middle">
          {d.score}
        </text>
      ))}
      {n === 1 ? (
        <text x={(CHART.left + CHART.right) / 2} y={CHART.dates} textAnchor="middle">
          {chart.to}
        </text>
      ) : (
        <>
          <text x={CHART.left - 6} y={CHART.dates}>
            {chart.from}
          </text>
          <text x={CHART.width - CHART.edge} y={CHART.dates} textAnchor="end">
            {chart.to}
          </text>
        </>
      )}
    </svg>
  );
}

/** « — уровень выше среднего (27 ноября)» under the score: the dash is read and copied with the line, not drawn. */
function MockLevel({ rest }: { rest: string }) {
  const dash = rest.startsWith(' — ') ? ' — ' : '';
  return (
    <span className="mock-level">
      {dash !== '' && <span className="mock-sep">{dash}</span>}
      {rest.slice(dash.length)}
    </span>
  );
}

/**
 * Section 1 «Как на тесте» (§7.11; mockup frame 8, `.mock`): «Последний раз: {балл} из 50 — уровень {слово} ({дата})»
 * with the score drawn large, the goal, and the chart of the scores beside them; before the first test, the line of when
 * it comes.
 */
function MockPart({ section }: { section: MockSection }) {
  const { lastLine, score } = section;
  const at = lastLine === null || score === null ? -1 : lastLine.indexOf(score);
  return (
    <section className="sec" aria-labelledby="results-mock">
      <h2 id="results-mock">{EXERCISES.mock.title}</h2>
      <div className="card mock">
        <div className="mock-text">
          {lastLine !== null && score !== null && at >= 0 && (
            <p className="mock-last">
              <span className="mock-when">{lastLine.slice(0, at)}</span>
              <span className="mock-score">{score}</span>
              <MockLevel rest={lastLine.slice(at + score.length)} />
            </p>
          )}
          {section.emptyLine !== null && <p className="mock-empty">{section.emptyLine}</p>}
          <p className="mock-goal">{section.goalLine}</p>
        </div>
        {section.chart !== null && <MockChart chart={section.chart} />}
      </div>
    </section>
  );
}

// ---------- the phone (phone spec §4.4; frames a-results, a-results-exercise) ----------

/** The heading of the section on the phone (the laptop names it in its top bar). */
const RESULTS_TITLE = 'Результаты';

/** The small chart of the phone (frame a-results, `.spark`): 132 × 64, the scores from 0 to 50, the goal dashed. */
const SPARK = { width: 132, height: 64, edge: 8, top: 6, bottom: 58 } as const;
const sparkY = (of50: number): number => Math.round((SPARK.bottom - (of50 / SCALE) * (SPARK.bottom - SPARK.top)) * 10) / 10;

function MockSpark({ chart }: { chart: NonNullable<MockSection['chart']> }) {
  const n = chart.points.length;
  const x = (i: number): number => (n === 1 ? SPARK.width / 2 : Math.round((SPARK.edge + (i * (SPARK.width - 2 * SPARK.edge)) / (n - 1)) * 10) / 10);
  const dots = chart.points.map((p, i) => ({ x: x(i), y: sparkY(p.of50) }));
  const goal = sparkY(GOAL);
  return (
    <svg className="spark" viewBox={`0 0 ${String(SPARK.width)} ${String(SPARK.height)}`} role="img" aria-label={chart.label}>
      <line className="ch-goal" x1={0} y1={goal} x2={SPARK.width} y2={goal} />
      {n > 1 && <polyline className="ch-line" points={dots.map((d) => `${String(d.x)},${String(d.y)}`).join(' ')} />}
      {dots.map((d, i) => (
        <circle key={i} className="ch-dot" cx={d.x} cy={d.y} r={4} />
      ))}
    </svg>
  );
}

/** Section 1 on the phone: «{балл} из 50» large, the word of its level, the chart beside; the line of the goal and the day. */
function PhoneMock({ section }: { section: PhoneMockSection }) {
  return (
    <section className="sec" aria-labelledby="results-mock">
      <h2 id="results-mock">{EXERCISES.mock.title}</h2>
      <div className="card mockcard">
        {section.score !== null && (
          <div className="score">
            <div>
              <p className="score-n">{section.score}</p>
              <p className="score-l">{section.level}</p>
            </div>
            {section.chart !== null && <MockSpark chart={section.chart} />}
          </div>
        )}
        <p className="mock-line">{section.line}</p>
      </div>
    </section>
  );
}

/**
 * A row of «Счёт и логика» on the phone: the name, under it «сложность {слово}» (or «ещё не тренировал»), on the right
 * «{x} из {n}» — empty without a number. The whole row opens the page of the exercise.
 */
function PhoneRow({ row, onOpen, focused }: { row: LogicRow; onOpen: () => void; focused: boolean }) {
  const ref = useFocused(focused);
  const number = /\d/u.test(row.usual);
  const sub = !number ? row.usual : row.word === null ? '' : difficultyLine(row.word);
  return (
    <button ref={ref} type="button" className="rrow" data-exercise={row.exercise} aria-label={logicRowLabel(row)} onClick={onOpen}>
      <span className="rrow-name">{row.title}</span>
      <span className="rrow-value num">{number ? row.usual : ''}</span>
      <span className="rrow-sub">{sub}</span>
    </button>
  );
}

/**
 * «Результаты» on the phone (phone spec §4.4): the title, «Как на тесте» and «Счёт и логика». The sections of reaction,
 * memory and the checks, and «Подробнее», are not on the phone (M-R2, M-R17): a history restored from the laptop is kept
 * whole, only these two are shown.
 */
function PhoneResults({ onOpen, focus }: ResultsProps) {
  const { repo } = useApp();
  const [model, setModel] = useState<PhoneResultsModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadPhoneResultsModel(repo, new Date()).then(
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

  if (error !== null && model === null) return <LoadError error={error} retry={() => { setError(null); setAttempt((n) => n + 1); }} />;
  if (model === null) return <p {...dataScreen('loading')}>{RESULTS_TEXT.loading}</p>;
  return (
    <div className="results-page is-phone" {...dataScreen('results')}>
      <h1 className="t-title">{RESULTS_TITLE}</h1>
      <PhoneMock section={model.mock} />
      <section className="sec" aria-labelledby="results-logic">
        <h2 id="results-logic">{RESULTS_TEXT.logic}</h2>
        <div className="rrows">
          {model.logic.map((r) => (
            <PhoneRow key={r.exercise} row={r} focused={r.exercise === focus} onOpen={() => { onOpen(r.exercise); }} />
          ))}
        </div>
      </section>
    </div>
  );
}

/** A section that did not load: the reason and «Повторить». */
function LoadError({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div {...dataScreen('load-error')}>
      <p role="alert">
        {RESULTS_TEXT.loadError}: {error}
      </p>
      <div className="actions">
        <button type="button" {...dataAction('primary')} onClick={retry}>
          {RESULTS_TEXT.retry}
        </button>
      </div>
    </div>
  );
}

/** The heading of the checks inside the old «Прогресс» (Progress.tsx, the section «Контрольные диагностики»). */
const CHECKS_HEADING = '#diagnostics-title';

/**
 * «Результаты» (spec §7.11; mockup frame 8): «Как на тесте», «Счёт и логика», «Реакция и внимание», «Память»,
 * «Проверки» and «Подробнее». «Подробнее» is folded; inside it the old «Прогресс», unchanged and
 * loaded when it is opened (ruling U-R38). A check opens it scrolled to its checks, once they are drawn: the checks
 * live there (the focus stays on «Подробнее», so Tab goes on from it). Esc does nothing on a section (§8.1). The phone has
 * its own page (PhoneResults).
 */
export default function Results(props: ResultsProps) {
  return useProfile() === 'mobile' ? <PhoneResults {...props} /> : <LaptopResults {...props} />;
}

function LaptopResults({ onOpen, focus }: ResultsProps) {
  const { repo } = useApp();
  const [model, setModel] = useState<ResultsModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLDetailsElement>(null);
  /** Waits for the checks of the old page to be drawn after a check row opened it. */
  const watch = useRef<MutationObserver | null>(null);

  useEffect(
    () => () => {
      watch.current?.disconnect();
    },
    [],
  );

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
    details.querySelector('summary')?.focus({ preventScroll: true });
    // The old page loads its data first: the view moves to its checks when their heading is there.
    const toChecks = (): boolean => {
      const heading = details.querySelector(CHECKS_HEADING);
      (heading?.closest('section') ?? heading)?.scrollIntoView({ block: 'start' });
      return heading !== null;
    };
    watch.current?.disconnect();
    if (toChecks()) return;
    const observer = new MutationObserver(() => {
      if (toChecks()) observer.disconnect();
    });
    observer.observe(details, { childList: true, subtree: true });
    watch.current = observer;
  };

  if (error !== null && model === null) return <LoadError error={error} retry={() => { setError(null); setAttempt((n) => n + 1); }} />;
  if (model === null) return <p {...dataScreen('loading')}>{RESULTS_TEXT.loading}</p>;

  const row = (r: ResultsRow) => <Row key={r.exercise} row={r} focused={r.exercise === focus} onOpen={() => { onOpen(r.exercise); }} />;
  return (
    <div className="results-page" {...dataScreen('results')}>
      <MockPart section={model.mock} />
      <section className="sec rows-sets" aria-labelledby="results-logic">
        <h2 id="results-logic">{RESULTS_TEXT.logic}</h2>
        <SetHead />
        {model.logic.map((r) => (
          <SetRow key={r.exercise} row={r} focused={r.exercise === focus} onOpen={() => { onOpen(r.exercise); }} />
        ))}
      </section>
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
