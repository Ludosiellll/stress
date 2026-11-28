import { localDayNumber } from '../engine/dates';
import { DAY_FORM_DAYS, dayForm, type FormDay } from '../engine/dayForm';
import type { PartId } from '../engine/dayPlan';
import type { ExerciseId } from '../engine/types';
import type { ExerciseOutcome, ResultIdentity, TipId, TipRef, Verdict, WarmupToday } from './resultModel';

/**
 * The end of a card of the day (spec §7.9): the numbers and identifiers of its screen — the minutes, one row per result
 * in the order played with the verdict the result already has (rule 7 §7.12), the warm-up's row by dayForm, the one tip
 * and the card not done yet. The words are src/session/wording/cardDone.ts.
 */

/**
 * Today's warm-up, which has no card of its own (§7.2): its numbers for the first exercise after it (null: no clean hit
 * today) and the verdict of dayForm for its row here (`first` below three earlier warm-up days; null: no clean hit, or
 * the history could not be read).
 */
export interface CardWarmup {
  today: WarmupToday | null;
  verdict: Verdict | null;
}

export interface CardDoneModel {
  part: PartId | null;
  /** The start of the session: the date of the card. */
  at: string;
  minutes: number;
  rows: ReadonlyArray<{ exercise: ExerciseId | 'warmup'; identity: ResultIdentity; verdict: Verdict | null }>;
  tip: { exercise: ExerciseId; ref: TipRef } | null;
  otherCard: PartId | null;
}

const MS_PER_MINUTE = 60_000;

/**
 * The minutes of the card (§7.9, U-R52): its sessions started earlier today (`earlierMs`) and this one from its start to
 * its end, rounded together, never below 1. This session counts as 0 when its dates cannot be read or run backwards.
 */
function cardMinutes(earlierMs: number, startedAt: string, endedAt: string): number {
  const own = Date.parse(endedAt) - Date.parse(startedAt);
  const minutes = Math.round((earlierMs + (own > 0 ? own : 0)) / MS_PER_MINUTE);
  return Math.max(1, minutes);
}

/**
 * The tips about errors (§7.9, rule 2 of the tip): the rows 1–4 of the tables of §7.4 that name a mistake — not the
 * rows of the verdict («Сегодня медленнее…», «Быстрее…») and not «Все ответы верные.».
 */
const ERROR_TIPS: ReadonlySet<TipId> = new Set<TipId>([
  'r_nogo',
  'r_wrong_key',
  'r_early',
  'r_missed',
  'd_early',
  'd_bias_early',
  'd_bias_late',
  't_unfinished',
  't_extra',
  'm_hard',
  'm_positions',
  's_timeouts',
  's_pattern',
  's_scattered',
]);

/**
 * §7.9: (1) the tip of the first result «Слабее обычного»; else (2) the tip about errors with the largest N (a tip
 * without a count counts as 0; the earlier one on a tie); else (3) none — the words say «Хорошая тренировка.».
 */
function cardTip(outcomes: readonly ExerciseOutcome[]): CardDoneModel['tip'] {
  for (const o of outcomes) if (o.verdict === 'worse' && o.tip !== null) return { exercise: o.exercise, ref: o.tip };
  let best: CardDoneModel['tip'] = null;
  for (const o of outcomes) {
    if (o.tip === null || !ERROR_TIPS.has(o.tip.id)) continue;
    if (best === null || (o.tip.n ?? 0) > (best.ref.n ?? 0)) best = { exercise: o.exercise, ref: o.tip };
  }
  return best;
}

/** The end of the card from its results in the order played (the warm-up has none, its row comes from `warmup`). */
export function cardDone(i: {
  part: PartId | null;
  outcomes: readonly ExerciseOutcome[];
  /** null: the card had no warm-up. */
  warmup: CardWarmup | null;
  startedAt: string;
  endedAt: string;
  /** The time of the card's sessions started earlier today (a card continued after a break, U-R41); none: 0. */
  earlierMs?: number;
  otherCard: PartId | null;
}): CardDoneModel {
  const warmup = i.warmup === null ? [] : [{ exercise: 'warmup' as const, identity: 'warmup' as const, verdict: i.warmup.verdict }];
  return {
    part: i.part,
    at: i.startedAt,
    minutes: cardMinutes(i.earlierMs ?? 0, i.startedAt, i.endedAt),
    rows: [...warmup, ...i.outcomes.map((o) => ({ exercise: o.exercise, identity: o.identity, verdict: o.verdict }))],
    tip: cardTip(i.outcomes),
    otherCard: i.otherCard,
  };
}

const FORM_VERDICTS: Readonly<Record<'same' | 'better' | 'worse', Verdict>> = { same: 'usual', better: 'better', worse: 'worse' };

/** The earlier days of the window of dayForm with a warm-up on the band (as dayForm counts them). */
function earlierDays(days: readonly FormDay[], today: string, band: number): number {
  const todayNumber = localDayNumber(today);
  const seen = new Set<number>();
  for (const d of days) {
    const n = localDayNumber(d.day);
    if (d.band === band && n < todayNumber && n >= todayNumber - DAY_FORM_DAYS && d.rts.length > 0) seen.add(n);
  }
  return seen.size;
}

/**
 * Today's warm-up (F5): dayForm of the warm-ups of the history and of this session on the warm-up's local day and band.
 * `rated` false — the history could not be read (`days` then holds this session's warm-ups only): today's numbers
 * without «обычно» and without a verdict.
 */
export function warmupToday(days: readonly FormDay[], today: string, band: number, rated: boolean): CardWarmup {
  const form = dayForm(days, today, band);
  if (form === null) return { today: null, verdict: null };
  const usual = rated ? form.usual : null;
  return {
    today: {
      ms: form.today.median,
      usualMs: usual?.median ?? null,
      spreadMs: form.today.sd,
      usualSpreadMs: usual?.sd ?? null,
      days: rated ? earlierDays(days, today, band) : 0,
      slower: rated && form.verdict === 'worse',
    },
    verdict: !rated ? null : form.verdict === null ? 'first' : FORM_VERDICTS[form.verdict],
  };
}
