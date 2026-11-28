import { R0, type Rating } from '../engine/elo';
import { levelStep, R_FORMAT, ratingStep, type LevelStep, type RatingStep } from '../engine/levelSteps';
import { gradeByBands, NORMS } from '../engine/norms';
import { L_NORM, type ModuleState } from '../engine/planner';
import { MODULE_IDS, type ModuleId, type SeriesRatingKey } from '../engine/types';
import { TRAINING_FAMILIES } from '../modules/numseries/families';
import { moduleTitles } from '../modules/registry';
import { historyStats, KEY_METRICS, mainVariant, schulteSize, type BlockHistory, type NormSample, type VariantKey } from './blockHistory';
import { decimal, round1, signedMs, whole } from './steps';

/** Items a family needs before its rating counts in the mean (spec §6.1). */
const MIN_RATED_ITEMS = 10;

/**
 * The mean rating of the training families with at least 10 items; R0 when none has (spec §6.1). New families at R0
 * would otherwise lower the step on the day of the update; the held-out ones have no rating.
 */
export function meanFamilyRating(ratings: ReadonlyMap<SeriesRatingKey, Rating>): number {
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
 * «Красно-чёрная таблица — чередование», «Поиск чисел — 6×6», «Поймай момент — оборот за 3 с»;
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
