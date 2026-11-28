/**
 * Number series in the task framework (spec §2.11): the series generator of 0.1.0–0.3.0 stays as it is; its item becomes
 * a task here, and s_replace (replace.ts) joins the families as a rating key of its own.
 */
import { ruInt } from '../../engine/text';
import type { SeriesRatingKey } from '../../engine/types';
import type { TaskItem } from '../tasks/types';
import { explainSeries, seriesAnswer } from './explain';
import { TRAINING_FAMILIES } from './families';
import type { SeriesItem } from './generate';
import { ALPHABET } from './letters';

/** The rating keys of the number series: the 11 training families, then s_replace (§2.11, §4.1). */
export const TRAINING_SERIES_PATTERNS: readonly SeriesRatingKey[] = [...TRAINING_FAMILIES, 's_replace'];

/** The base time of a series: the reference of D_eff of the series, 40 s as in 0.3.0 (§2.11, §4.3). */
const SERIES_BASE_LIMIT_MS = 40_000;

/**
 * The «next term» task of a series item: the terms as the user reads them (letters for a letter series, «−12»,
 * «12 500»), the answer a letter or an integer, the explanation of explainSeries. `targetD` is the D the item was asked
 * for (Р17): the target of generateTrainingItem in a set, the D of generateItem in a review or «Как на тесте». params
 * name the family and the shown terms t0, t1, …. RangeError for an item of a held-out family (it has no explanation).
 */
export function seriesTask(item: SeriesItem, targetD: number): TaskItem {
  const letters = item.family === 'letters';
  return {
    id: item.id,
    exercise: 'numseries',
    pattern: item.family,
    seed: item.seed,
    targetD,
    difficulty: item.difficulty,
    prompt: { kind: 'series', terms: item.shown.map((t) => (letters ? (ALPHABET[t - 1] as string) : ruInt(t))), mode: 'next' },
    answer: seriesAnswer(item.family, item.answer),
    solution: explainSeries(item.family, item.shown, item.answer),
    column: null,
    baseLimitMs: SERIES_BASE_LIMIT_MS,
    params: { kind: item.family, stage: 0, ...Object.fromEntries(item.shown.map((t, i) => [`t${String(i)}`, t])) },
  };
}
