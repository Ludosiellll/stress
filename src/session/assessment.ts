import type { BlockRow } from '../data/rows';
import { isCountedSession, movesLevel } from '../engine/derive';
import { R0, type Rating } from '../engine/elo';
import { levelStep, R_FORMAT, ratingStep, stepName, type LevelStep, type RatingStep } from '../engine/levelSteps';
import { cutText, gradeByBands, NORM_HINTS, NORMS, type NormTable } from '../engine/norms';
import { L_NORM, type ModuleState } from '../engine/planner';
import { MODULE_IDS, isBandModule, isModuleRow, type FamilyId, type ModuleId, type SessionKind } from '../engine/types';
import { changeText, describeChanges, type DescribeContext, type ParamChange } from '../modules/describe';
import { isMemoryMode } from '../modules/memory/params';
import { TRAINING_FAMILIES } from '../modules/numseries/families';
import { moduleTitles } from '../modules/registry';
import {
  entersHistory,
  gorbovTaskOf,
  historyStats,
  keyMetric,
  KEY_METRICS,
  mainVariant,
  memoryModeOf,
  normSamples,
  parseObject,
  schulteSize,
  variantOf,
  type BlockHistory,
  type HistoryEntry,
  type HistoryStats,
  type NormSample,
  type VariantKey,
} from './blockHistory';
import type { WindowFloors } from './blocks';
import { decimal, round1, signedMs, whole } from './steps';

/**
 * The «Оценка» lines of a block summary (assessment spec §3.1, Справочник «Оценка после блока»): the trainer step,
 * the goal (the next step and what changes there), the norm lines or a hint, and the history of the block variant.
 * A diagnostic block gets only the norms and hints. An unreadable stored row never makes it throw; a level of the
 * current block that is negative or not finite does (levelStep), and the controller guards the call (assessOrLog).
 */
export interface BlockAssessment {
  step: string | null;
  goal: string | null;
  /** 0–2 lines: norm lines (ПЗМР gives the mean and the SD) or one hint. */
  norms: string[];
  history: string | null;
}

export interface AssessContext {
  kind: SessionKind;
  /** Before this block; null: it could not be read (no history line, О10). */
  history: BlockHistory | null;
  now: Date;
  /** Number series in training and free sessions: meanFamilyRating after the block; null otherwise. */
  meanRating: number | null;
  /** The personal window floors the goal's windows rest on (F3); null: none (a diagnostic, an unread history). */
  floors: WindowFloors | null;
}

const FIRST_BLOCK = 'Первый такой блок';
/** Only for a block that itself enters the history: the next one is compared with it (FW4). */
const FIRST_BLOCK_KEPT = 'Первый такой блок — будет с чем сравнивать';
const NEW_BEST = ' — новый лучший результат';
const BETTER_THAN_LAST = ' — лучше прошлого раза';
/** Steps 1–4 say «из 5+»; from step 5 there is no ceiling (О14). */
const STEPS_SHOWN_OF = 4;

/** Hints by variant, and for the modules with load bands by module, whatever band the block played (T-R7). */
const HINTS: ReadonlyMap<VariantKey, string> = new Map([
  ['gonogo', NORM_HINTS.gonogo],
  ['stroop', NORM_HINTS.stroop],
  ['taskswitch', NORM_HINTS.taskswitch],
  ['schulte:5', NORM_HINTS.schulte5],
]);

/** Items a family needs before its rating counts in the mean (spec §6.1). */
const MIN_RATED_ITEMS = 10;

/**
 * The mean rating of the training families with at least 10 items; R0 when none has (spec §6.1). New families at R0
 * would otherwise lower the step on the day of the update; the held-out ones have no rating.
 */
export function meanFamilyRating(ratings: ReadonlyMap<FamilyId, Rating>): number {
  const rated = TRAINING_FAMILIES.flatMap((f) => {
    const r = ratings.get(f);
    return r !== undefined && r.n >= MIN_RATED_ITEMS ? [r.rating] : [];
  });
  return rated.length === 0 ? R0 : rated.reduce((sum, x) => sum + x, 0) / rated.length;
}

/** A level as shown: «12», «13,5». */
function levelText(L: number): string {
  const v = round1(L);
  return Number.isInteger(v) ? String(v) : decimal(v, 1);
}

/** A norm value as shown: «262 мс», «44,0 с», «7». */
function normValue(value: number, unit: NormTable['unit']): string {
  if (unit === 'с') return `${decimal(value, 1)} с`;
  const v = String(whole(value));
  return unit === '' ? v : `${v} ${unit}`;
}

/** «Норма (ориентир), среднее: 262 мс — средний; выше среднего — меньше 234 мс. {note}». */
export function normLine(sample: NormSample): string {
  const table = NORMS[sample.id];
  const grade = gradeByBands(sample.value, table);
  const metric = table.metric === null ? '' : `, ${table.metric}`;
  const next = grade.band === 5 ? '' : `; ${grade.nextLabel} — ${cutText(grade.toNext, table)}`;
  return `Норма (ориентир)${metric}: ${normValue(sample.value, table.unit)} — ${grade.label}${next}. ${table.note}`;
}

/** The key metric as shown: «44,0 с», «+85 мс», «262 мс», «67 %». Rounds by itself. */
export function formatMetric(module: ModuleId, value: number): string {
  const metric = KEY_METRICS[module];
  switch (metric.unit) {
    case 'мс':
      return `${metric.signed ? signedMs(value) : String(whole(value))} мс`;
    case 'с':
      return `${decimal(value, 1)} с`;
    case '%':
      return `${String(whole(value))} %`;
  }
}

/** A block of one of the 11 modules: the only blocks assessed. */
type ModuleRow = BlockRow & { module: ModuleId };

/** Norm lines of the block; without any, the hint of its variant or, for a band module, of its module (if there is one). */
function normTexts(row: ModuleRow, variant: VariantKey | null, kind: SessionKind): string[] {
  const samples = normSamples(row, kind);
  if (samples.length > 0) return samples.map(normLine);
  const hint = HINTS.get(isBandModule(row.module) ? row.module : (variant ?? ''));
  return hint === undefined ? [] : [hint];
}

/** «Ступень 3 из 5+ — формат теста», «Ступень 6 — далеко сверх нормы». */
function stepHead(step: number, name: string): string {
  return step <= STEPS_SHOWN_OF ? `Ступень ${String(step)} из 5+ — ${name}` : `Ступень ${String(step)} — ${name}`;
}

/** «До ступени 4 «сверх нормы»». */
function goalHead(step: number): string {
  return `До ступени ${String(step + 1)} «${stepName(step + 1)}»`;
}

const lowerFirst = (s: string): string => s.charAt(0).toLocaleLowerCase('ru') + s.slice(1);

/**
 * What changes from lAfter to the next step; Горбов needs its task and memory its mode (F13), unreadable → nothing
 * (A-R14; the card of 0.2.0 is not played any more). A band module's window rests on the floors of its bands (F3; a band
 * without history takes the chain from the band below).
 */
function paramChanges(row: ModuleRow, next: number, floors: WindowFloors | null): ParamChange[] {
  const { module } = row;
  if (module === 'gorbov') {
    const task = gorbovTaskOf(row);
    return task === null ? [] : describeChanges(module, row.lAfter, next, task);
  }
  if (module === 'memory') {
    const mode = memoryModeOf(row);
    return mode === null || !isMemoryMode(mode) ? [] : describeChanges(module, row.lAfter, next, mode);
  }
  const ctx: DescribeContext | undefined = floors === null || !isBandModule(module) ? undefined : { floors: (band) => floors(module, band) };
  return describeChanges(module, row.lAfter, next, undefined, ctx);
}

/**
 * «; перегрузка», for a band module's overload block «; перегрузка: нагрузка полосы 3» (Р29): the band whose load it
 * played, from paramsJson.loadBand (an older row has none and keeps the plain note).
 */
function overloadNote(row: ModuleRow): string {
  const loadBand = parseObject(row.paramsJson)?.['loadBand'];
  return isBandModule(row.module) && typeof loadBand === 'number' && Number.isInteger(loadBand)
    ? `; перегрузка: нагрузка полосы ${String(loadBand)}`
    : '; перегрузка';
}

/** The step of a level as shown (A-R7), with the shown level, the test format and «+Δ» to the next step. */
function shownLevelStep(module: ModuleId, level: number): { L: string; Lnorm: string; s: LevelStep; toNext: string } {
  const L = round1(level);
  const s = levelStep(L, L_NORM[module]);
  return { L: levelText(L), Lnorm: levelText(L_NORM[module]), s, toNext: levelText(s.nextStepL - L) };
}

/** The step of the mean family rating rounded as shown (A-R7), with «+Δ» rounded up. */
function shownRatingStep(meanRating: number): { R: string; s: RatingStep; toNext: string } {
  const R = whole(meanRating);
  const s = ratingStep(R);
  return { R: String(R), s, toNext: String(Math.ceil(s.nextStepR - R)) };
}

/**
 * Step and goal by level: lAfter, or lBefore (the played level) for an overload block, which has no goal (О4, Р29).
 * Both come from the shown level (A-R7); the parameters come from the level the next block plays.
 */
function levelLines(row: ModuleRow, floors: WindowFloors | null): Pick<BlockAssessment, 'step' | 'goal'> {
  const overload = row.flags.includes('overload');
  const played = !movesLevel(row.flags);
  const { L, Lnorm, s, toNext } = shownLevelStep(row.module, played ? row.lBefore : row.lAfter);
  const note = overload ? overloadNote(row) : '';
  const step = `${stepHead(s.step, s.name)} (уровень ${L}; формат теста — ${Lnorm}${note})`;
  if (played) return { step, goal: null };
  const changes = paramChanges(row, s.nextStepL, floors);
  const there = changes.length === 0 ? '' : `. Там: ${changes.map((c) => lowerFirst(changeText(c))).join('; ')}`;
  const goal = `${goalHead(s.step)}: уровень ${levelText(s.nextStepL)} (+${toNext})${there}`;
  return { step, goal };
}

/** Number series: step and goal by the mean family rating. */
function ratingLines(meanRating: number | null): Pick<BlockAssessment, 'step' | 'goal'> {
  if (meanRating === null) return { step: null, goal: null };
  const { R, s, toNext } = shownRatingStep(meanRating);
  return {
    step: `${stepHead(s.step, s.name)} (рейтинг ${R}; формат теста — ${String(R_FORMAT)})`,
    goal: `${goalHead(s.step)}: рейтинг ${String(s.nextStepR)} (+${toNext})`,
  };
}

/** « (ур. 11)», « (ряд 7, ур. 9)»; number series have no level. */
function entryDetail(module: ModuleId, entry: HistoryEntry): string {
  if (module === 'numseries') return '';
  const length = entry.length === null ? '' : `ряд ${String(entry.length)}, `;
  return ` (${length}ур. ${levelText(entry.L)})`;
}

/** The key metric of a block that itself enters the history; null: it does not (no number, overload, …). */
function keptValue(row: ModuleRow, kind: SessionKind): number | null {
  return entersHistory(row.flags, kind) ? keyMetric(row) : null;
}

/** Only a block that itself enters the history is marked; values compare as shown (О2). */
function mark(row: ModuleRow, kind: SessionKind, stats: HistoryStats): string {
  const value = keptValue(row, kind);
  if (value === null) return '';
  const better = (a: number, b: number): boolean => (KEY_METRICS[row.module].better === 'lower' ? a < b : a > b);
  if (better(value, stats.best)) return NEW_BEST;
  return better(value, stats.last.value) ? BETTER_THAN_LAST : '';
}

function historyLine(row: ModuleRow, variant: VariantKey | null, ctx: AssessContext): string | null {
  if (ctx.history === null || variant === null) return null;
  const stats = historyStats(ctx.history.get(variant) ?? [], ctx.now, KEY_METRICS[row.module].better);
  if (stats === null) return keptValue(row, ctx.kind) === null ? FIRST_BLOCK : FIRST_BLOCK_KEPT;
  const f = (v: number): string => formatMetric(row.module, v);
  const mean = stats.mean7d === null ? '' : ` · в среднем за 7 дней ${f(stats.mean7d)}`;
  const last = `прошлый раз ${f(stats.last.value)}${entryDetail(row.module, stats.last)}`;
  return `Раньше в этом блоке: ${last} · лучший ${f(stats.best)}${mean}${mark(row, ctx.kind, stats)}`;
}

/**
 * A warm-up and a test-format run play a level they do not move and name no step and no goal (T-R8); a run's summary
 * compares it with its own best, so its assessment has the norms only (no second «лучший»). Only a block of the 11
 * modules has an assessment: any other throws (the controller logs it and saves the block without one).
 */
export function assessBlock(row: BlockRow, ctx: AssessContext): BlockAssessment {
  if (!isModuleRow(row)) throw new Error(`no assessment for a block of ${row.module}`);
  const variant = variantOf(row);
  const norms = normTexts(row, variant, ctx.kind);
  if (!isCountedSession(ctx.kind) || row.flags.includes('test_format')) return { step: null, goal: null, norms, history: null };
  const history = historyLine(row, variant, ctx);
  if (row.flags.includes('warmup')) return { step: null, goal: null, norms, history };
  const { step, goal } = row.module === 'numseries' ? ratingLines(ctx.meanRating) : levelLines(row, ctx.floors);
  return { step, goal, norms, history };
}

/** A row of «Оценка по модулям» in «Прогресс» (assessment spec §3.2, Справочник «Оценка по модулям»). */
export interface ModuleAssessment {
  module: ModuleId;
  title: string;
  step: string;
  lastBest: string;
  norm: string;
  goal: string;
}

const DASH = '—';
const UNTRAINED = 'ещё не тренировался';
const VARIANT_TITLES: ReadonlyMap<VariantKey, string> = new Map([
  ['gorbov:alternate', 'чередование'],
  ['memory:digits', 'цифры'],
  ['rdo:3000', 'оборот за 3 с'],
]);
/**
 * «Красно-чёрные таблицы Горбова — чередование», «Таблицы Шульте — 6×6», «Реакция на движущийся объект — оборот за 3 с»;
 * Шульте without a finished grid: the bare title.
 */
function moduleTitle(module: ModuleId, variant: VariantKey | null): string {
  const title = moduleTitles[module];
  if (variant === null) return title;
  const n = schulteSize(variant);
  if (n !== null) return `${title} — ${String(n)}×${String(n)}`;
  const suffix = VARIANT_TITLES.get(variant);
  return suffix === undefined ? title : `${title} — ${suffix}`;
}

/** Step and goal by the saved level (О12), or by the mean rating for number series. */
function stepGoal(module: ModuleId, state: ModuleState, meanRating: number): Pick<ModuleAssessment, 'step' | 'goal'> {
  if (module === 'numseries') {
    const { R, s, toNext } = shownRatingStep(meanRating);
    return {
      step: `${String(s.step)} — ${s.name} (рейтинг ${R}; формат теста — ${String(R_FORMAT)})`,
      goal: `рейтинг ${String(s.nextStepR)} (+${toNext})`,
    };
  }
  const { L, Lnorm, s, toNext } = shownLevelStep(module, state.lSaved);
  return {
    step: `${String(s.step)} — ${s.name} (ур. ${L}; формат теста — ${Lnorm})`,
    goal: `ур. ${levelText(s.nextStepL)} (+${toNext})`,
  };
}

/**
 * The band of the last result. The memory norm grades the row length, not the % beside it, so it names it: «ряд 7:
 * средний» (FW11); the other norms grade the shown key metric itself.
 */
function bandText(sample: NormSample): string {
  const label = gradeByBands(sample.value, NORMS[sample.id]).label;
  return sample.id === 'memorySpan' ? `ряд ${String(sample.value)}: ${label}` : label;
}

/**
 * One row per module in MODULE_IDS order: the step by the saved level (or the mean rating), the last and the best
 * of 30 days of the main variant, the band of the last result and the next step. A module never trained
 * (lifetimeBlocks = 0) reads «ещё не тренировался»; a trained one without a block of its main variant has dashes.
 */
export function assessModules(o: {
  states: Readonly<Record<ModuleId, ModuleState>>;
  meanRating: number;
  history: BlockHistory;
  now: Date;
}): ModuleAssessment[] {
  return MODULE_IDS.map((module) => {
    const variant = mainVariant(module, o.history);
    const title = moduleTitle(module, variant);
    const state = o.states[module];
    if (state.lifetimeBlocks === 0) return { module, title, step: DASH, lastBest: UNTRAINED, norm: DASH, goal: DASH };
    const stats = variant === null ? null : historyStats(o.history.get(variant) ?? [], o.now, KEY_METRICS[module].better);
    const f = (v: number): string => formatMetric(module, v);
    const lastBest = stats === null ? DASH : `${f(stats.last.value)} / ${stats.best30d === null ? DASH : f(stats.best30d)}`;
    const sample = stats?.last.norms[0];
    return { module, title, ...stepGoal(module, state, o.meanRating), lastBest, norm: sample === undefined ? DASH : bandText(sample) };
  });
}
