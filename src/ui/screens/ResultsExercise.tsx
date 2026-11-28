import { useEffect, useState } from 'react';
import type { SessionPlan } from '../../engine/planner';
import { aliasLine } from '../../session/wording/instruction';
import { RESULTS_TEXT } from '../../session/wording/results';
import { useApp } from '../AppContext';
import LineChart from '../charts/LineChart';
import { logEvent } from '../errorLog';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { useProfile } from '../profile';
import { loadExercisePage, type ExercisePageModel, type PageExerciseId, type RatingChart } from '../resultsModel';
import { dataAction, dataScreen } from '../screenIds';

export interface ResultsExerciseProps {
  exercise: PageExerciseId;
  /** «Назад» and Esc: back to «Результаты» (§8.1). */
  onBack: () => void;
  /** «Тренировать отдельно»: the free training of the exercise. */
  onStart: (plan: SessionPlan) => void;
}

type Page = ExercisePageModel & { plan: SessionPlan };

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The drawing of the rating chart, in its viewBox (mockup frame 8, the chart of «Как на тесте»: 300 × 132). */
const RW = 400;
const RH = 132;
const PAD_X = 16;
const PAD_TOP = 14;
const PAD_BOTTOM = 34;

/**
 * The rating after each set (spec §7.11): a line with a dot per set and the days of its two ends, without an axis or a
 * number — a rating is never shown as one (U-R37). The plot runs from the chart's `lo` to its `hi`, which span 200 rating
 * points at least (ratingAxis, U-R47 c): a small change stays a small slope. The caption under it says what the height
 * means.
 */
export function RatingLine({ chart }: { chart: RatingChart }) {
  const { lo, hi } = chart;
  const plotH = RH - PAD_TOP - PAD_BOTTOM;
  const x = (i: number): number => PAD_X + (i * (RW - 2 * PAD_X)) / (chart.points.length - 1);
  const y = (v: number): number => PAD_TOP + ((hi - v) / (hi - lo)) * plotH;
  const dots = chart.points.map((v, i) => ({ cx: x(i), cy: y(v) }));
  return (
    <figure className="rating-chart">
      <svg viewBox={`0 0 ${String(RW)} ${String(RH)}`} role="img" aria-label={chart.label}>
        <polyline className="ch-line" points={dots.map((d) => `${d.cx.toFixed(1)},${d.cy.toFixed(1)}`).join(' ')} />
        {dots.map((d, i) => (
          <circle key={i} className="ch-dot" cx={d.cx} cy={d.cy} r={5} />
        ))}
        <text x={PAD_X - 8} y={RH - 6}>
          {chart.from}
        </text>
        <text x={RW - PAD_X + 8} y={RH - 6} textAnchor="end">
          {chart.to}
        </text>
      </svg>
      <figcaption>{chart.caption}</figcaption>
    </figure>
  );
}

/**
 * The page of an exercise (spec §7.11, «Страница упражнения»; `data-screen="results-exercise"`): the name, «На отборе
 * это называют: …», one chart of its results, «Обычно», «Лучший» and «Тренировать отдельно», the main action (Enter,
 * not from another control). Esc goes back to «Результаты» (§8.1). On the phone (frame a-results-exercise) the set it
 * plays is marked for the phone.
 */
export default function ResultsExercise({ exercise, onBack, onStart }: ResultsExerciseProps) {
  const { repo } = useApp();
  const profile = useProfile();
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadExercisePage(repo, exercise, new Date(), profile).then(
      (p) => {
        if (!live) return;
        setPage(p);
        setError(null);
      },
      (e: unknown) => {
        void logEvent(repo, 'error', `Результаты: не удалось загрузить упражнение: ${errorText(e)}`, e instanceof Error ? (e.stack ?? '') : '');
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [repo, exercise, attempt, profile]);

  useKeyDown((e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onBack();
      return;
    }
    if (!isEnter(e) || fromControl(e) || page === null) return;
    e.preventDefault();
    onStart(page.plan);
  });

  const back = (
    <button type="button" className="link back" {...dataAction('back')} onClick={onBack}>
      {RESULTS_TEXT.back}
    </button>
  );

  if (error !== null && page === null) {
    return (
      <div {...dataScreen('load-error')}>
        {back}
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
  if (page === null) return <p {...dataScreen('loading')}>{RESULTS_TEXT.loading}</p>;

  const { chart, ratingChart } = page;
  return (
    <div className="results-page results-exercise" data-exercise={exercise} {...dataScreen('results-exercise')}>
      {back}
      <h1 className="t-title">{page.title}</h1>
      <p className="alias" data-lint="off">
        {aliasLine(page.alias)}
      </p>
      <div className="card ex-chart">
        {ratingChart !== null ? (
          <RatingLine chart={ratingChart} />
        ) : chart === null ? (
          <p className="chart-note">{page.chartNote}</p>
        ) : (
          <LineChart series={chart.series} yLabel={chart.yLabel} lowerIsBetter={chart.lowerIsBetter} domain={chart.domain} whole={chart.whole} />
        )}
      </div>
      {(page.usualLine !== null || page.bestLine !== null) && (
        <div className="ex-lines">
          {page.usualLine !== null && <p>{page.usualLine}</p>}
          {page.bestLine !== null && <p>{page.bestLine}</p>}
        </div>
      )}
      <button
        type="button"
        className="btn btn-primary"
        {...dataAction('primary')}
        aria-label={`${RESULTS_TEXT.train} (Enter)`}
        onKeyDown={ignoreRepeat}
        onClick={() => { onStart(page.plan); }}
      >
        {RESULTS_TEXT.train}
        <kbd aria-hidden="true">Enter</kbd>
      </button>
    </div>
  );
}
