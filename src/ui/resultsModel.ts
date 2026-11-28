import type { Repository } from '../data/repository';
import type { BlockRow, DiagnosticRow, SessionRow } from '../data/rows';
import { parseResults } from '../engine/diagnostic';
import { trainingDayNumber } from '../engine/layouts';
import { planFree, type SessionPlan } from '../engine/planner';
import { hashString } from '../engine/rng';
import { higherIsBetter, shownValue, USUAL_DAYS, usualOf, verdictOf } from '../engine/verdict';
import { EXERCISES } from '../modules/registry';
import { buildResultHistory, kindOf, type ResultHistory } from '../session/resultModel';
import {
  bestLine,
  CHART_Y_LABELS,
  chartEmptyLine,
  checkTitle,
  keyText,
  RESULTS_EMPTY,
  spanLine,
  thenText,
  trendWord,
  usualLine,
  type RowKind,
} from '../session/wording/results';
import type { ChartDomain, ChartSeries } from './charts/LineChart';
import { localDate } from './format';
import { card2Sessions, phaseOfDay } from './homeModel';

/**
 * The model of «Результаты» (spec §7.11): sections 3 «Реакция и внимание», 4 «Память» and 5 «Проверки», and the page of
 * an exercise. The numbers come from the result model of the card (buildResultHistory, usualOf, shownValue, verdictOf):
 * «обычно сейчас» is the number after «обычно» on a card built now (§7.12, rule 6). The words are src/session/wording.
 * Sections 1 «Как на тесте» and 2 «Счёт и логика» are null until tasks I5b and I3.
 */

/** Section 3, in the order of §7.11. */
export const REACTION_ROWS = ['pzmr', 'szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'gorbov', 'schulte'] as const;
/** An exercise with a row in sections 3 and 4 and a page of its own. */
export type ResultsExerciseId = (typeof REACTION_ROWS)[number] | 'memory';

const RESULTS_EXERCISES: ReadonlySet<string> = new Set<string>([...REACTION_ROWS, 'memory']);
export function isResultsExercise(x: string): x is ResultsExerciseId {
  return RESULTS_EXERCISES.has(x);
}

export interface ResultsRow {
  exercise: ResultsExerciseId;
  title: string;
  now: string | null;
  then: string | null;
  word: string | null;
}

export interface CheckRow {
  diagnosticId: string;
  /** «Проверка 2 · 13 ноября». */
  title: string;
}

export interface ResultsModel {
  /** Section 1, task I5b. */
  mock: null;
  /** Section 2, task I3. */
  logic: null;
  reaction: readonly ResultsRow[];
  memory: { row: ResultsRow; spanLine: string | null };
  /** The newest first; a row opens the old «Прогресс» in «Подробнее» (ruling U-R38). */
  checks: readonly CheckRow[];
}

/** The one chart of an exercise page: the numbers of its results, drawn by LineChart. */
export interface PageChart {
  yLabel: string;
  series: ChartSeries[];
  lowerIsBetter: boolean;
  domain: ChartDomain;
  whole: boolean;
}

export interface ExercisePageModel {
  exercise: ResultsExerciseId;
  title: string;
  alias: string;
  /** null — fewer than two points. */
  chart: PageChart | null;
  /** In place of the chart: «График появится после двух тренировок.» */
  chartNote: string | null;
  usualLine: string | null;
  bestLine: string | null;
}

const DAY_MS = 86_400_000;
/** «Две недели назад». */
const THEN_DAYS = 14;

type Entry = ResultHistory extends ReadonlyMap<string, readonly (infer E)[]> ? E : never;

const kindOfRow = (exercise: ResultsExerciseId): RowKind => kindOf(exercise) as RowKind;
const instant = (iso: string): number => Date.parse(iso);

/** The main results of an exercise, by variant. */
function mainVariants(history: ResultHistory, exercise: ResultsExerciseId): Map<string, readonly Entry[]> {
  const prefix = `${exercise}|main|`;
  return new Map([...history].filter(([key]) => key.startsWith(prefix)));
}

/**
 * The current variant: the one of the last main result with a number (§7.2: a band, a size; the card of the next play
 * compares with it). null — no result has a number.
 */
function currentVariant(variants: ReadonlyMap<string, readonly Entry[]>): readonly Entry[] | null {
  let best: { t: number; entries: readonly Entry[] } | null = null;
  for (const entries of variants.values()) {
    for (const e of entries) {
      const t = instant(e.at);
      if (e.value !== null && !Number.isNaN(t) && (best === null || t > best.t)) best = { t, entries };
    }
  }
  return best?.entries ?? null;
}

/** «Обычно» at `at` as the card shows it; null — none. */
function usualAt(kind: RowKind, entries: readonly Entry[], at: string): number | null {
  const u = usualOf(entries, at);
  return u === null ? null : shownValue(kind, u);
}

function rowOf(exercise: ResultsExerciseId, history: ResultHistory, now: Date): ResultsRow {
  const kind = kindOfRow(exercise);
  const base = { exercise, title: EXERCISES[exercise].title };
  const variants = mainVariants(history, exercise);
  const current = currentVariant(variants);
  if (current === null) return { ...base, now: RESULTS_EMPTY.never, then: null, word: null };
  const usual = usualAt(kind, current, now.toISOString());
  if (usual === null) return { ...base, now: RESULTS_EMPTY.long, then: null, word: null };
  const thenIso = new Date(now.getTime() - THEN_DAYS * DAY_MS).toISOString();
  const then = usualAt(kind, current, thenIso);
  if (then !== null) {
    const v = verdictOf(kind, usual, then);
    return { ...base, now: keyText(kind, usual), then: thenText(kind, then), word: v === 'first' ? null : trendWord(v) };
  }
  const other = [...variants.values()].some((entries) => entries !== current && usualOf(entries, thenIso) !== null);
  return other
    ? { ...base, now: keyText(kind, usual), then: null, word: RESULTS_EMPTY.noCompare }
    : { ...base, now: keyText(kind, usual), then: RESULTS_EMPTY.noData, word: null };
}

/** The span of the last check (diagnostics come by `at`), when it measured one. */
function lastSpan(diagnostics: readonly DiagnosticRow[]): string | null {
  const last = diagnostics.at(-1);
  const span = last === undefined ? null : (parseResults(last)?.memorySpan ?? null);
  return span === null ? null : spanLine(span);
}

/** The model of the page from the stored rows (one read of blocks and sessions; diagnostics by `at`). */
export function resultsModel(blocks: readonly BlockRow[], sessions: readonly SessionRow[], diagnostics: readonly DiagnosticRow[], now: Date): ResultsModel {
  const history = buildResultHistory(blocks, sessions);
  return {
    mock: null,
    logic: null,
    reaction: REACTION_ROWS.map((e) => rowOf(e, history, now)),
    memory: { row: rowOf('memory', history, now), spanLine: lastSpan(diagnostics) },
    checks: [...diagnostics].reverse().map((d) => ({ diagnosticId: d.id, title: checkTitle(d.number, d.at, now) })),
  };
}

export async function loadResultsModel(repo: Repository, now: Date): Promise<ResultsModel> {
  const [blocks, sessions, diagnostics] = await Promise.all([repo.listBlocks(), repo.listSessions(), repo.listDiagnostics()]);
  return resultsModel(blocks, sessions, diagnostics, now);
}

const two = (n: number): string => String(n).padStart(2, '0');
/** «18.11»: the local day of a point. */
const dayLabel = (iso: string): string => {
  const d = new Date(iso);
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}`;
};

/** The best result of the variant, ever (as «Лучший результат» of the card): the earliest of equal ones. */
function bestOf(kind: RowKind, entries: readonly Entry[]): { value: number; at: string } | null {
  let best: { value: number; at: string; score: number } | null = null;
  for (const e of entries) {
    if (e.value === null || Number.isNaN(instant(e.at))) continue;
    const score = higherIsBetter(kind) ? e.value : -e.value;
    if (best === null || score > best.score) best = { value: e.value, at: e.at, score };
  }
  return best;
}

/** The page of an exercise from the stored rows: its chart over USUAL_DAYS, «Обычно», «Лучший». */
export function exercisePage(exercise: ResultsExerciseId, blocks: readonly BlockRow[], sessions: readonly SessionRow[], now: Date): ExercisePageModel {
  const kind = kindOfRow(exercise);
  const history = buildResultHistory(blocks, sessions);
  const current = currentVariant(mainVariants(history, exercise)) ?? [];
  const from = now.getTime() - USUAL_DAYS * DAY_MS;
  const points = current.flatMap((e) => {
    const t = instant(e.at);
    return e.value !== null && t >= from && t <= now.getTime() ? [{ x: dayLabel(e.at), y: e.value }] : [];
  });
  const title = EXERCISES[exercise].title;
  const usual = usualAt(kind, current, now.toISOString());
  const best = bestOf(kind, current);
  const chart: PageChart | null =
    points.length < 2
      ? null
      : {
          yLabel: CHART_Y_LABELS[kind],
          series: [{ name: title, points }],
          lowerIsBetter: !higherIsBetter(kind),
          domain: kind === 'memory_percent' ? { min: 0, max: 100 } : { min: 0 },
          whole: kind !== 'table_s',
        };
  return {
    exercise,
    title,
    alias: EXERCISES[exercise].alias,
    chart,
    chartNote: chart === null ? chartEmptyLine : null,
    usualLine: usual === null ? null : usualLine(kind, usual),
    bestLine: best === null ? null : bestLine(kind, best.value, best.at, now),
  };
}

/**
 * The page and the plan of «Тренировать отдельно»: the free plan of the exercise as «Упражнения» makes it (the seed
 * from the day, the exercise and the sessions so far; the phase and the layout of the day, F15, F9).
 */
export async function loadExercisePage(repo: Repository, exercise: ResultsExerciseId, now: Date): Promise<ExercisePageModel & { plan: SessionPlan }> {
  const [blocks, sessions, states, settings] = await Promise.all([repo.listBlocks(), repo.listSessions(), repo.getModuleStates(), repo.getSettings()]);
  const today = localDate(now);
  const phase = phaseOfDay(states, sessions, settings, today);
  const trainingDay = trainingDayNumber(sessions, today, card2Sessions(blocks));
  const layout = { primary: settings.layout, rotation: settings.layoutRotation, trainingDay };
  const plan = planFree(exercise, hashString(`free:${today}:${exercise}:${String(sessions.length)}`), phase, layout);
  return { ...exercisePage(exercise, blocks, sessions, now), plan };
}
