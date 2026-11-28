import type { AudioStressorParams } from '../engine/audio/stressors';
import type { DiagnosticResults } from '../engine/diagnostic';
import type { TrialSpec } from '../engine/reaction/types';
import { plural } from '../engine/text';
import type { ExerciseId, InputKey, LayoutId, LogicExerciseId, ModuleId, ReactionModuleId, TableModuleId } from '../engine/types';
import type { MemoryTrial } from '../modules/memory/generate';
import type { MemoryMode, MemoryParams } from '../modules/memory/params';
import type { BlockStressors } from '../modules/reaction/common';
import type { TimedSeriesItem } from '../modules/numseries/generate';
import type { TableCell, TableParams, TableTaskId } from '../modules/tables/gorbov';
import type { TaskItem } from '../modules/tasks/types';
import type { InstructionView } from './instructionView';
import type { CardDoneView } from './wording/cardDone';
import type { MockResultView } from './wording/mock';
import type { ResultCardView } from './wording/result';

export { plural };

/** What the session screen shows now; the UI renders `controller.step` and reports back through the controller. */
export type Step =
  /** The rule of the next part (spec §8.4): before a segment's first part, and between parts when the rule changed. */
  | { kind: 'instruction'; view: InstructionView }
  | {
      kind: 'reaction_block';
      module: ReactionModuleId;
      L: number;
      specs: TrialSpec[];
      /** Every key the block accepts (attachInput's allowed keys). */
      keys: InputKey[];
      /** Effective layout: 'keyboard' when the mouse cannot serve this many keys. */
      layout: LayoutId;
      /** Key hint under the stimulus (ReactionModule.legend); null: none. */
      legend: string | null;
      /** Noise and sound of the block (stressorsOf); `seed` = deriveSeed(block seed, 'layers') feeds both. */
      layers: BlockStressors & { seed: number };
    }
  | {
      kind: 'table_block';
      module: TableModuleId;
      L: number;
      task: TableTaskId;
      cells: TableCell[];
      params: TableParams;
      /** Block seed; TableView reshuffles with it. */
      seed: number;
    }
  /**
   * Training: every item carries its own limit (R36) and `totalLimitMs` is null. Diagnostic: items have none and
   * `totalLimitMs` applies. Never both: scoreSeries rejects a step with item limits and a total limit.
   */
  | { kind: 'numseries_block'; items: TimedSeriesItem[]; totalLimitMs: number | null }
  /**
   * «Память»: each trial is shown, then reproduced; answered with submitMemory. `fixed`: one answer per trial.
   * `span` (diagnostics): the span protocol, whose answers end early once spanProtocolStops says so. `audio`: the sound
   * of a 3×3 card with sound (CARD_AUDIO, F13), played only while the card is on screen; null otherwise.
   */
  | {
      kind: 'memory_block';
      L: number;
      mode: MemoryMode;
      params: MemoryParams;
      trials: MemoryTrial[];
      protocol: 'fixed' | 'span';
      audio: AudioStressorParams | null;
    }
  /**
   * A set of «Счёт и логика» (spec §11.4): its tasks, each with its own limit; `from` — the number of its first task and
   * `of` — the tasks of the segment («Задание 4 из 10»: after an Esc the rest of the set is a new block). Answered with
   * submitTaskSet; Esc with discardBlock and the answers given so far.
   */
  | { kind: 'task_set'; exercise: LogicExerciseId; items: SetItem[]; from: number; of: number }
  /**
   * «Как на тесте» (spec §5.3): its tasks (buildMock, the places of the scale) and the common limit (mockLimitMs), which
   * runs by the wall clock from the first task. Answered once with submitMock; it has no Esc of the controller: «Прервать»
   * leaves the session, and nothing but its row is stored.
   */
  | { kind: 'mock_block'; items: TaskItem[]; limitMs: number }
  /** A one-time lesson before a new kind of block (F13: the strategy before the first 3×3 card); ackLesson() goes on. */
  | { kind: 'lesson'; lines: readonly string[] }
  /**
   * Between two parts of an exercise (spec §7.8): `part` is the number of the next one, `of` the parts the segment plays
   * (plannedParts); `line` is about the part just finished (restLine), null: none. continueAfterRest() starts the part.
   */
  | { kind: 'rest'; module: ModuleId; part: number; of: number; line: string | null }
  /**
   * The result of an exercise (spec §7.1), after the last part of its segment: training and free sessions, not the
   * warm-up and not a diagnostic. `last`: the last result of a free session — its button is «Готово» and leaves the
   * session (§7.9). continueAfterResult() goes on.
   */
  | { kind: 'result'; exercise: ExerciseId; view: ResultCardView; last: boolean }
  /** The result of «Как на тесте» (spec §5.5), once its block is stored; continueAfterMockResult() ends the session. */
  | { kind: 'mock_result'; view: MockResultView }
  /**
   * Diagnostics: the block is played again, and this says why; ackNotice() starts it. A reaction block that was
   * timingUnreliable is replayed once (I1); the first Esc of a task restarts it (F11, Р32).
   */
  | { kind: 'notice'; module: ModuleId; text: string }
  | { kind: 'fatigue_prompt'; module: ModuleId }
  /** canAbandon: abandonPending() may drop the unsaved writes (not for the session row itself). */
  | { kind: 'save_error'; message: string; canAbandon: boolean; what: SaveErrorWhat }
  /**
   * A training or free session could read neither its block history nor the light level rows, so it would have no
   * window floor (T-R78): nothing is stored yet; retryHistory() reads again and starts the session.
   */
  | { kind: 'history_error' }
  | { kind: 'done'; sessionId: string; view: DoneView };

/**
 * What the end of a session shows (until task U7): the end of a card of the day (§7.9), the results of a diagnostic as
 * 0.3.0 showed them, or nothing — a free session leaves from its last result.
 */
export type DoneView = { kind: 'card'; view: CardDoneView } | { kind: 'check'; legacy: LegacyCheckDone } | { kind: 'none' };

/**
 * The end of a diagnostic as in 0.3.0 (until task U7).
 * seriesTotal: number-series items of the diagnostic (for «14 из 20»); null if that block was not stored.
 * indexDeferred: parts of this diagnostic are their own baseline and count in the readiness index from the next one
 * (W2-R31).
 * comparison: null when the earlier diagnostics could not be read (О9).
 */
export interface LegacyCheckDone {
  diagnostic: DiagnosticResults;
  seriesTotal: number | null;
  indexDeferred: boolean;
  comparison: DiagnosticComparison | null;
  /** The user's own layout, the one a diagnostic plays: on the mouse ПЗМР and СЗМР get no norm (T-R23). */
  layout: LayoutId;
}

/** A stored diagnostic as parseResults read it. */
export interface PastDiagnostic {
  number: number;
  at: string;
  metrics: DiagnosticResults;
}

/** What «Сессия завершена» compares a diagnostic with (§3.3). */
export interface DiagnosticComparison {
  /** The diagnostic before this one in listDiagnostics order (by `at`, W2-R33); null: this is the first. */
  previous: PastDiagnostic | null;
  /** readinessOfLatest(earlier, this).overall. */
  readiness: number | null;
  /** readinessOfLatest(earlier without the last, the last).overall; null without a previous diagnostic. */
  readinessPrevious: number | null;
  /** No previous one although this is not the first diagnostic (its number is above 1): the earlier ones are unreadable. */
  earlierUnreadable: boolean;
}

/**
 * Which writes failed (Ruling R32): `block` — the block itself (skipping drops it as if it was never played);
 * `block_cache` — only the cached level/ratings after the block was stored (rebuilt at the next start);
 * `session_start` — the session row; `session_end` — the session end (and a diagnostic's results).
 */
export type SaveErrorWhat = 'block' | 'block_cache' | 'session_start' | 'session_end';

export type StepOf<K extends Step['kind']> = Extract<Step, { kind: K }>;

/**
 * One number-series answer; `given` null = no valid answer (time ran out, or skipped). A letter item's `given` is the
 * position of the letter, 1…32 (F12).
 */
export interface SeriesAnswer {
  itemId: string;
  given: number | null;
  timeMs: number;
  /** Skipped (F12: Space; F11: not reached before a counted Esc): a wrong answer, whatever `given` says. */
  skipped?: true;
}

/** A task of a «Счёт и логика» set (spec §11.4): the task, its own time limit and, for «работа над ошибками», its number. */
export interface SetItem {
  task: TaskItem;
  timeLimitMs: number;
  review: 1 | 2 | 3 | null;
}

/** One answer of a set (spec §11.4). */
export interface TaskAnswer {
  itemId: string;
  /** Нормализованный ввод или номера вариантов; null — ответа нет. */
  given: string | null;
  timeMs: number;
  reason?: 'timeout' | 'skipped';
}

/** One answer of «Как на тесте» (spec §11.4): `given` as for a set (null — none); `visits` — how many times the task was opened. */
export interface MockAnswer {
  itemId: string;
  given: string | null;
  timeMs: number;
  visits: number;
}

/** Оценённое задание набора (src/session/taskSet.ts): из него строятся строки logic_items, рейтинг, темп и разбор ошибок. */
export interface SetItemResult {
  item: SetItem;
  answer: TaskAnswer;
  correct: boolean;
  /** Верно и в пределах времени. */
  success: boolean;
  dEff: number;
}

/**
 * What Esc (or a focus loss, a drawing error) did to the block on screen (F11): `restarted` — played again for free;
 * `counted` — stored as s = 0 (`progress` the share done, `levelMoves` whether the level changed, `series` number series,
 * whose answered items count); `refused` — a diagnostic task whose restart is used up: nothing changed. A set (§8.7):
 * `set_saved` — the `solved` tasks are stored, `left` tasks of the segment come in a new block; `set_restarted` — none was
 * solved, the set starts again with new tasks.
 */
export type DiscardOutcome =
  | { kind: 'restarted' }
  | { kind: 'counted'; progress: number; lBefore: number; lAfter: number; levelMoves: boolean; series: boolean }
  | { kind: 'refused' }
  | { kind: 'set_saved'; solved: number; left: number }
  | { kind: 'set_restarted' };

/** Opens the instruction of an overload table or memory block (finisher, plateau mix). */
export const OVERLOAD_PREFIX = 'Блок с перегрузкой: уровень на 3 выше обычного. ';
/** Opens the instruction of an overload reaction block: it plays the finisher sound on every trial (M1). */
export const OVERLOAD_SOUND_PREFIX = 'Блок с перегрузкой: уровень на 3 выше обычного, со звуковыми помехами. Надень наушники. ';
/**
 * Opens the instruction of an overload block of a band module (Р16): it plays the next band's load at its own level
 * with the finisher sound, so the level-3-above prefix would not be true.
 */
export function overloadBandPrefix(bandLabel: string): string {
  return `Блок с перегрузкой, со звуковыми помехами. Надень наушники. Перегрузка: нагрузка следующей полосы — ${bandLabel}. Уровень не меняется. `;
}

export const UNRELIABLE_REPLAY_NOTICE = 'Замер ненадёжен (пропуски кадров). Блок будет повторён.';
/** The notice after the first Esc of a diagnostic task (F11). */
export const DIAGNOSTIC_RESTART_NOTICE = 'Блок перезапущен. В диагностике это можно сделать один раз за задание.';
/** Shown on an Esc in a diagnostic task whose restart is used up (F11). */
export const RESTART_USED_HINT = 'Перезапуск уже использован — доведи задание до конца.';
/** The end of both number-series instructions (Справочник F12). */
const SERIES_SKIP_NOTE = ' Пробел — пропустить задачу (засчитается как неверная).';
export const SERIES_INSTRUCTION_TRAINING =
  'Найди закономерность и введи следующее число. На задачу до 30 секунд, на трудных уровнях меньше: остаток времени показывает полоса.' +
  SERIES_SKIP_NOTE;
/** Under a letter item (Справочник F12). */
export const SERIES_LETTER_HINT = 'Ответ — буква. Алфавит без Ё. Раскладку переключать не нужно.';
/** The span protocol of the diagnostic (digits only; its rows grow every two trials). */
export const MEMORY_SPAN_INSTRUCTION =
  'Запомни цифры по порядку. Потом набери их и нажми Enter. Сначала ряд из 3 цифр, после каждых двух проб он удлиняется ' +
  'на одну цифру. Проверка закончится, когда оба ряда одной длины будут набраны с ошибкой.';
export const TABLE_KEYS_HINT = 'Мышь';
export const SERIES_KEYS_HINT = 'Цифры и Enter';

/** Text of the `save_error` step. */
export function saveErrorMessage(e: unknown): string {
  const detail = e instanceof Error ? e.message : String(e);
  return `Не удалось сохранить результаты. Они пока в памяти: не закрывай программу и повтори сохранение. Ошибка: ${detail}`;
}

/** «10 минут» for whole minutes, otherwise «12 секунд». */
function durationText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s > 0 && s % 60 === 0) return `${String(s / 60)} ${plural(s / 60, 'минута', 'минуты', 'минут')}`;
  return `${String(s)} ${plural(s, 'секунда', 'секунды', 'секунд')}`;
}

/** «20 задач, общее время — 10 минут. Найди закономерность…» from the segment's item count and total limit. */
export function seriesDiagnosticInstruction(count: number, totalLimitMs: number | null): string {
  const tasks = `${String(count)} ${plural(count, 'задача', 'задачи', 'задач')}`;
  const head = totalLimitMs === null ? `${tasks}.` : `${tasks}, общее время — ${durationText(totalLimitMs)}.`;
  return `${head} Найди закономерность и введи следующее число.${SERIES_SKIP_NOTE}`;
}

/** Rounded to a whole number; never «-0». */
export const whole = (x: number): number => Math.round(x) + 0;
/** Rounded to one decimal as `decimal(x, 1)` shows it (seconds of the tables, A-R2). */
export const round1 = (x: number): number => Number(x.toFixed(1));
/** Fixed decimals with a comma: 41,2. */
export const decimal = (x: number, digits: number): string => x.toFixed(digits).replace('.', ',');

/**
 * The share done in whole percent, rounded up: a block counted as 0 (more than 30 % done) never reads «30 %». The
 * tolerance keeps 0,45 at 45 (100 · 0,45 is a little above 45 in floating point).
 */
const percentDone = (p: number): number => Math.ceil(100 * p - 1e-9);

/**
 * The first line of the pause after Esc in training (F11): «Блок прерван на 45 % — засчитан как 0, уровень 12,5 → 10,5.»;
 * «…уровень не меняется.» when it did not move; for number series that their answered items count; «Блок прерван в
 * начале — не засчитан.» after a free restart.
 */
export function discardText(o: Extract<DiscardOutcome, { kind: 'counted' }> | { kind: 'restarted' }): string {
  if (o.kind === 'restarted') return 'Блок прерван в начале — не засчитан.';
  const head = `Блок прерван на ${String(percentDone(o.progress))} %`;
  if (o.series) return `${head} — отвеченные задачи засчитаны, остальные — как пропущенные.`;
  if (!o.levelMoves) return `${head} — засчитан как 0, уровень не меняется.`;
  return `${head} — засчитан как 0, уровень ${decimal(o.lBefore, 1)} → ${decimal(o.lAfter, 1)}.`;
}

/** The outcomes the error penalty counts (PENALTY, F1). */
export type ErrorKind = 'wrong' | 'false_start' | 'commission';

/** The error kinds that can happen in the module, in the order of the error line. */
export const ERROR_KINDS: Readonly<Record<ReactionModuleId, readonly ErrorKind[]>> = {
  pzmr: ['false_start'],
  szmr: ['wrong', 'false_start'],
  gonogo: ['commission', 'false_start'],
  rdo: ['false_start'],
  stroop: ['wrong', 'false_start'],
  taskswitch: ['wrong', 'false_start'],
  pomeh: ['wrong', 'false_start'],
};

/** A period in seconds as the texts write it: 1500 → «1,5», 2000 → «2» (F14). */
export function periodSeconds(periodMs: number): string {
  return String(periodMs / 1000).replace('.', ',');
}

/** The speed a training or free РДО block plays, at the end of its instruction (T-R61): «Скорость: оборот за 2 с.» */
export function rdoSpeedNote(periodMs: number): string {
  return `Скорость: оборот за ${periodSeconds(periodMs)} с.`;
}

/** Signed whole milliseconds: «+90», «−30», «0». */
export function signedMs(x: number): string {
  const v = whole(x);
  if (v > 0) return `+${String(v)}`;
  if (v < 0) return `−${String(-v)}`;
  return '0';
}

/** A difference of two medians as the screens show it: the rounded medians' difference, so it agrees with them. */
export function displayedCost(fastMs: number, slowMs: number): number {
  return whole(slowMs) - whole(fastMs);
}

/**
 * A stored diagnostic difference as the screens show it: displayedCost of the stored medians, so Done and the
 * progress charts read what the block summary read; the stored cost only when a median is missing.
 */
export function shownCost(fastMs: number | null, slowMs: number | null, storedCost: number | null): number | null {
  return fastMs !== null && slowMs !== null ? displayedCost(fastMs, slowMs) : storedCost;
}
