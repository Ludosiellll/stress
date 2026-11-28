import { logicDeriveInput } from '../data/export';
import type { Repository } from '../data/repository';
import type { BlockRow, DiagnosticRow, LogicItemRow, SessionRow } from '../data/rows';
import { applySet, defaultExerciseState, type LogicDeriveItem } from '../engine/deriveLogic';
import { parseResults } from '../engine/diagnostic';
import { mockLevelOf } from '../engine/mockPlan';
import type { Rating } from '../engine/elo';
import type { SessionPlan } from '../engine/planner';
import { isLogicExerciseId, LOGIC_EXERCISE_IDS, SET_SIZE, type LogicExerciseId, type Profile, type SeriesRatingKey } from '../engine/types';
import { higherIsBetter, shownValue, USUAL_DAYS, usualOf, verdictOf, whole } from '../engine/verdict';
import { EXERCISES } from '../modules/registry';
import { storedMocks } from '../session/mockResult';
import { buildResultHistory, kindOf, type ResultHistory } from '../session/resultModel';
import { LEVEL_WORDS, MOCK_FIRST_LINE, MOCK_GOAL_LINE, mockChartLabel, mockLastLine } from '../session/wording/mock';
import { dayWord, mockLastLine as phoneMockLine } from '../session/wording/phone';
import {
  bestLine,
  bestSetLine,
  CHART_Y_LABELS,
  chartDay,
  chartEmptyLine,
  checkTitle,
  difficultyWord,
  keyText,
  RATING_CHART_NOTE,
  ratingChartLabel,
  RESULTS_EMPTY,
  spanLine,
  thenText,
  trendWord,
  usualLine,
  usualSetLine,
  usualSetText,
  type DifficultyWord,
  type RowKind,
} from '../session/wording/results';
import type { ChartDomain, ChartSeries } from './charts/LineChart';
import { freePlan, freeRecipe } from './exercisesModel';
import { localDate } from './format';

/**
 * The model of «Результаты» (spec §7.11): sections 2 «Счёт и логика», 3 «Реакция и внимание», 4 «Память» and 5
 * «Проверки», and the page of an exercise. The numbers come from the result model of the card (buildResultHistory,
 * usualOf, shownValue, verdictOf): «обычно сейчас» is the number after «обычно» on a card built now (§7.12, rule 6); the
 * words about the difficulty of a set come from the rating, by the rule the cache is rebuilt by (applySet in the order of
 * deriveExerciseStates). Section 1 «Как на тесте» reads the stored tests (storedMocks). The words are src/session/wording.
 */

/** Section 3, in the order of §7.11. */
export const REACTION_ROWS = ['pzmr', 'szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'gorbov', 'schulte'] as const;
/** An exercise with a row in sections 3 and 4 and a page of its own. */
export type ResultsExerciseId = (typeof REACTION_ROWS)[number] | 'memory';

const RESULTS_EXERCISES: ReadonlySet<string> = new Set<string>([...REACTION_ROWS, 'memory']);
export function isResultsExercise(x: string): x is ResultsExerciseId {
  return RESULTS_EXERCISES.has(x);
}

/** An exercise with a page of its own: a row of sections 2–4 opens it. */
export type PageExerciseId = ResultsExerciseId | LogicExerciseId;

/** A row of section 2: «упражнение · обычно верно · сложность». */
export interface LogicRow {
  exercise: LogicExerciseId;
  title: string;
  /** «18 из 20», «ещё не тренировал», «давно не тренировал». */
  usual: string;
  /** «растёт», «снижается», «без изменений», «мало данных»; null without a set. */
  word: string | null;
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

/** A point of the chart of section 1: the score, and the score on the scale of 50 (a test of the e2e scale has 12). */
export interface MockPoint {
  score: number;
  of50: number;
}

/** Section 1 «Как на тесте» (§7.11): the last test, the goal, a small chart of the scores in the order of the tests. */
export interface MockSection {
  /** «Последний раз: 27 из 50 — уровень выше среднего (27 ноября)»; null — no test stored. */
  lastLine: string | null;
  /** «27 из 50», the number of that line (drawn large); null — none. */
  score: string | null;
  /** «Цель — 25 и больше». */
  goalLine: string;
  /** «Первый тест — на третий день тренировок.» while no test is stored; null after. */
  emptyLine: string | null;
  /** Every stored test in order, the days of the first and the last, the name for a screen reader; null — none. */
  chart: { points: readonly MockPoint[]; from: string; to: string; label: string } | null;
}

export interface ResultsModel {
  /** Section 1. */
  mock: MockSection;
  /** Section 2, in the order of the catalogue. */
  logic: readonly LogicRow[];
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

/**
 * The chart of an exercise of «Счёт и логика»: the rating after each set over USUAL_DAYS, drawn as a line without any
 * number (a rating is never shown as one, U-R37), the days of its two ends under it.
 */
export interface RatingChart {
  /** The rating after each set, in time order. */
  points: readonly number[];
  /** The bottom and the top of the plot (ratingAxis). */
  lo: number;
  hi: number;
  from: string;
  to: string;
  caption: string;
  /** What a screen reader says for it. */
  label: string;
}

export interface ExercisePageModel {
  exercise: PageExerciseId;
  title: string;
  alias: string;
  /** Sections 3 and 4: the numbers of the results; null — fewer than two points, or an exercise of section 2. */
  chart: PageChart | null;
  /** Section 2: the rating after each set; null — fewer than two sets, or an exercise of sections 3 and 4. */
  ratingChart: RatingChart | null;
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

// ---------- «Счёт и логика» ----------

/** The rating of an exercise after one of its sets, started at `iso` (`at` as an instant). */
interface RatingPoint {
  iso: string;
  at: number;
  rating: number;
}

/** Chronological order of ISO strings by instant; text order if either does not parse (as deriveExerciseStates orders). */
function compareTime(a: string, b: string): number {
  const d = Date.parse(a) - Date.parse(b);
  return Number.isNaN(d) ? Number(a > b) - Number(a < b) : d;
}

/**
 * The rating of each exercise after each of its sets: applySet over the sets of the counted sessions in time order, as
 * deriveExerciseStates folds them (the last point is the rating of the cache rebuilt from the same rows).
 */
function ratingTimelines(sessions: readonly SessionRow[], blocks: readonly BlockRow[], items: readonly LogicItemRow[]): Map<LogicExerciseId, RatingPoint[]> {
  const input = logicDeriveInput(sessions, blocks, items);
  const byBlock = new Map<string, LogicDeriveItem[]>();
  for (const it of input.items) byBlock.set(it.blockId, [...(byBlock.get(it.blockId) ?? []), it]);
  const states = new Map(LOGIC_EXERCISE_IDS.map((e) => [e, defaultExerciseState(e)]));
  let series: ReadonlyMap<SeriesRatingKey, Rating> = new Map();
  const lines = new Map<LogicExerciseId, RatingPoint[]>(LOGIC_EXERCISE_IDS.map((e) => [e, []]));
  for (const set of [...input.sets].sort((a, b) => compareTime(a.startedAt, b.startedAt))) {
    const next = applySet(states.get(set.exercise) ?? defaultExerciseState(set.exercise), series, set, byBlock.get(set.blockId) ?? []);
    states.set(set.exercise, next.state);
    series = next.seriesRatings;
    lines.get(set.exercise)?.push({ iso: set.startedAt, at: Date.parse(set.startedAt), rating: next.state.rating });
  }
  return lines;
}

/** Fewer sets than this, or a first set newer than NEW_DAYS: «мало данных» (§7.11). */
const FEW_SETS = 4;
const NEW_DAYS = 7;
/** A change of the rating by this much or more is «растёт» or «снижается». */
const RATING_STEP = 40;

/**
 * The word about the difficulty (§7.11): R_now − R_then, R_then the rating after the sets started by two weeks ago, or
 * after the first set when the exercise is younger; null without a set.
 */
function difficultyOf(line: readonly RatingPoint[], now: Date): DifficultyWord | null {
  const first = line[0];
  const last = line.at(-1);
  if (first === undefined || last === undefined) return null;
  if (line.length < FEW_SETS || now.getTime() - first.at < NEW_DAYS * DAY_MS) return 'few';
  const thenAt = now.getTime() - THEN_DAYS * DAY_MS;
  const then = line.filter((p) => p.at <= thenAt).at(-1) ?? first;
  const diff = last.rating - then.rating;
  return diff >= RATING_STEP ? 'up' : diff <= -RATING_STEP ? 'down' : 'same';
}

/** The sets of an exercise in the result history (one variant), with their share of right tasks. */
function setEntries(history: ResultHistory, exercise: LogicExerciseId): { at: string; share: number; right: number; of: number }[] {
  return (history.get(`${exercise}|set|all`) ?? []).flatMap((e) => (e.value === null || e.of === null || e.of <= 0 ? [] : [{ at: e.at, share: e.value / e.of, right: e.value, of: e.of }]));
}

/** «Обычно» of the sets now (§7.2): round(median share · n), n the tasks of a set of the exercise; null — none in 60 days. */
function usualSet(history: ResultHistory, exercise: LogicExerciseId, now: Date): number | null {
  const share = usualOf(setEntries(history, exercise).map((e) => ({ at: e.at, value: e.share })), now.toISOString());
  return share === null ? null : whole(share * SET_SIZE[exercise]);
}

function logicRowOf(exercise: LogicExerciseId, history: ResultHistory, line: readonly RatingPoint[], now: Date): LogicRow {
  const base = { exercise, title: EXERCISES[exercise].title };
  if (setEntries(history, exercise).length === 0) return { ...base, usual: RESULTS_EMPTY.never, word: null };
  const usual = usualSet(history, exercise, now);
  const word = difficultyOf(line, now);
  return { ...base, usual: usual === null ? RESULTS_EMPTY.long : usualSetText(usual, SET_SIZE[exercise]), word: word === null ? null : difficultyWord(word) };
}

const MOCK_SCALE = 50;

/** Section 1 from the stored tests (a test whose write was given up on, or whose row does not read, is not there). */
function mockSection(blocks: readonly BlockRow[], now: Date): MockSection {
  const tests = storedMocks(blocks);
  const first = tests[0];
  const last = tests.at(-1);
  if (first === undefined || last === undefined) return { lastLine: null, score: null, goalLine: MOCK_GOAL_LINE, emptyLine: MOCK_FIRST_LINE, chart: null };
  return {
    lastLine: mockLastLine(last, now),
    score: `${String(last.score)} из ${String(last.total)}`,
    goalLine: MOCK_GOAL_LINE,
    emptyLine: null,
    chart: {
      points: tests.map((t) => ({ score: t.score, of50: Math.round((t.score * MOCK_SCALE) / t.total) })),
      from: chartDay(first.at, now),
      to: chartDay(last.at, now),
      label: mockChartLabel(tests.map((t) => t.score)),
    },
  };
}

/** Section 1 on the phone (phone spec §4.4; frame a-results): the score drawn large, the word of its level under it. */
export interface PhoneMockSection {
  /** «27 из 50»; null — no test stored. */
  score: string | null;
  /** «выше среднего»; null — none. */
  level: string | null;
  /** «Цель — 25 и больше. Последний раз — сегодня.», or «Первый тест — на третий день тренировок.» before the first one. */
  line: string;
  /** The scores of the tests, as on the laptop; null — none. */
  chart: MockSection['chart'];
}

/** Section 1 of the phone from the stored tests (storedMocks, as the laptop's section reads them). */
export function phoneMockSection(blocks: readonly BlockRow[], now: Date): PhoneMockSection {
  const last = storedMocks(blocks).at(-1);
  if (last === undefined) return { score: null, level: null, line: MOCK_FIRST_LINE, chart: null };
  const { score, chart } = mockSection(blocks, now);
  return { score, level: LEVEL_WORDS[mockLevelOf(last.score, last.total)], line: phoneMockLine(dayWord(last.at, now)), chart };
}

/** «Результаты» on the phone (phone spec §4.4): the test and «Счёт и логика»; the rest of the history is kept, not shown. */
export interface PhoneResultsModel {
  mock: PhoneMockSection;
  logic: readonly LogicRow[];
}

export async function loadPhoneResultsModel(repo: Repository, now: Date): Promise<PhoneResultsModel> {
  const [blocks, sessions, items] = await Promise.all([repo.listBlocks(), repo.listSessions(), repo.listLogicItems()]);
  const history = buildResultHistory(blocks, sessions);
  const lines = ratingTimelines(sessions, blocks, items);
  return { mock: phoneMockSection(blocks, now), logic: LOGIC_EXERCISE_IDS.map((e) => logicRowOf(e, history, lines.get(e) ?? [], now)) };
}

/** The model of the page from the stored rows (one read of blocks, sessions and logic items; diagnostics by `at`). */
export function resultsModel(
  blocks: readonly BlockRow[],
  sessions: readonly SessionRow[],
  diagnostics: readonly DiagnosticRow[],
  now: Date,
  items: readonly LogicItemRow[],
): ResultsModel {
  const history = buildResultHistory(blocks, sessions);
  const lines = ratingTimelines(sessions, blocks, items);
  return {
    mock: mockSection(blocks, now),
    logic: LOGIC_EXERCISE_IDS.map((e) => logicRowOf(e, history, lines.get(e) ?? [], now)),
    reaction: REACTION_ROWS.map((e) => rowOf(e, history, now)),
    memory: { row: rowOf('memory', history, now), spanLine: lastSpan(diagnostics) },
    checks: [...diagnostics].reverse().map((d) => ({ diagnosticId: d.id, title: checkTitle(d.number, d.at, now) })),
  };
}

export async function loadResultsModel(repo: Repository, now: Date): Promise<ResultsModel> {
  const [blocks, sessions, diagnostics, items] = await Promise.all([repo.listBlocks(), repo.listSessions(), repo.listDiagnostics(), repo.listLogicItems()]);
  return resultsModel(blocks, sessions, diagnostics, now, items);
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
    ratingChart: null,
    chartNote: chart === null ? chartEmptyLine : null,
    usualLine: usual === null ? null : usualLine(kind, usual),
    bestLine: best === null ? null : bestLine(kind, best.value, best.at, now),
  };
}

/** The least height of the plot of the rating: five steps of the 40 points of «растёт» (ruling U-R47 c). */
const RATING_AXIS_SPAN = 200;

/**
 * The bottom and the top of the plot of the rating (ruling U-R47 c): its points, spread over RATING_AXIS_SPAN at least,
 * centred on them. A change under the step of «растёт» then looks almost flat, as the row of «Результаты» reads it; a
 * wider one fills the height.
 */
export function ratingAxis(points: readonly number[]): { lo: number; hi: number } {
  const min = Math.min(...points);
  const max = Math.max(...points);
  const half = Math.max(max - min, RATING_AXIS_SPAN) / 2;
  const mid = (min + max) / 2;
  return { lo: mid - half, hi: mid + half };
}

/** The chart of the rating from its points; null for fewer than two. */
function ratingChartOf(points: readonly RatingPoint[], now: Date): RatingChart | null {
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined || points.length < 2) return null;
  const from = chartDay(first.iso, now);
  const to = chartDay(last.iso, now);
  const ratings = points.map((p) => p.rating);
  return { points: ratings, ...ratingAxis(ratings), from, to, caption: RATING_CHART_NOTE, label: ratingChartLabel(points.length, from, to) };
}

/**
 * The page of an exercise of «Счёт и логика» from the stored rows (§7.11): the rating after each set over USUAL_DAYS,
 * «Обычно верно» as on the row, «Лучший набор» — the best share ever, the earliest of equal ones.
 */
export function logicPage(exercise: LogicExerciseId, blocks: readonly BlockRow[], sessions: readonly SessionRow[], items: readonly LogicItemRow[], now: Date): ExercisePageModel {
  const history = buildResultHistory(blocks, sessions);
  const from = now.getTime() - USUAL_DAYS * DAY_MS;
  const points = (ratingTimelines(sessions, blocks, items).get(exercise) ?? []).filter((p) => p.at >= from && p.at <= now.getTime());
  const ratingChart = ratingChartOf(points, now);
  const usual = usualSet(history, exercise, now);
  const best = setEntries(history, exercise).reduce<{ share: number; right: number; of: number; at: string } | null>((b, e) => (b === null || e.share > b.share ? e : b), null);
  return {
    exercise,
    title: EXERCISES[exercise].title,
    alias: EXERCISES[exercise].alias,
    chart: null,
    ratingChart,
    chartNote: ratingChart === null ? chartEmptyLine : null,
    usualLine: usual === null ? null : usualSetLine(usual, SET_SIZE[exercise]),
    bestLine: best === null ? null : bestSetLine(best.right, best.of, best.at, now),
  };
}

/**
 * The page and the plan of «Тренировать отдельно»: the free plan of the exercise as «Упражнения» makes it (freePlan of
 * freeRecipe: the seed from the day, the exercise and the sessions so far; the phase and the layout of the day, F15, F9);
 * an exercise of «Счёт и логика» plays one free set. On the phone the plan is marked «mobile».
 */
export async function loadExercisePage(repo: Repository, exercise: PageExerciseId, now: Date, profile: Profile = 'desktop'): Promise<ExercisePageModel & { plan: SessionPlan }> {
  const [blocks, sessions, states, settings] = await Promise.all([repo.listBlocks(), repo.listSessions(), repo.getModuleStates(), repo.getSettings()]);
  const plan = freePlan(exercise, freeRecipe({ states, sessions, settings, blocks }, localDate(now)), profile);
  if (isLogicExerciseId(exercise)) return { ...logicPage(exercise, blocks, sessions, await repo.listLogicItems(), now), plan };
  return { ...exercisePage(exercise, blocks, sessions, now), plan };
}
