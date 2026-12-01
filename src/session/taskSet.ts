import { v4 as uuidv4 } from 'uuid';
import { GIVEN_TEXT_MAX } from '../data/repository';
import type { LogicItemRow } from '../data/rows';
import { isCountedSession } from '../engine/derive';
import { patternStats, type ExerciseState, type LogicDeriveItem } from '../engine/deriveLogic';
import { targetDifficulty, type Rating } from '../engine/elo';
import { EXERCISE_D_RANGE, phoneLimitMs, structTargetFor, taskEffectiveDifficulty, taskLimitMs } from '../engine/logicPace';
import { composeSet, type PatternMeta, type SetSlot } from '../engine/logicSet';
import { dueReviews, reviewChains, type ReviewChain, type ReviewInput } from '../engine/review';
import { createRng, deriveSeed } from '../engine/rng';
import { localDayNumber } from '../engine/dates';
import { patternOwner, type FlaggedItem, type LessonId, type LogicExerciseId, type PatternId, type Profile, type SeriesRatingKey, type SessionKind } from '../engine/types';
import { letterPosition } from '../modules/numseries/letters';
import { composeSeriesSet, TRAINING_SERIES_PATTERNS } from '../modules/numseries/tasks';
import { checkAnswer, encodeAnswer, encodeGiven, parseNumber } from '../modules/tasks/answer';
import { assembleSet } from '../modules/tasks/assemble';
import { definitionOf, patternsOf } from '../modules/tasks/registry';
import type { AnswerSpec, TaskItem } from '../modules/tasks/types';
import type { BankBase } from '../modules/verbal/bankTypes';
import { BANK_OF, activeBanks, bankPatternOf } from '../modules/verbal/source';
import { trainingBlockSeed } from './blocks';
import type { SetItem, SetItemResult, TaskAnswer } from './steps';

/**
 * A «Счёт и логика» set between the logic track and the session (spec §4.4–§4.7, §10.3): a thin layer over it — the places
 * of a set come from composeSet, its tasks from assembleSet, number series from composeSeriesSet, the state after a set
 * from applySet. This file knows neither the controller nor the repository: everything comes in SetContext; it only
 * joins those functions and turns their results into the rows and the JSON of §10.3.
 */

export interface SetContext {
  exercise: LogicExerciseId;
  size: number;
  state: ExerciseState;
  /** The ratings of the series kinds (number series only). */
  ratings: ReadonlyMap<SeriesRatingKey, Rating>;
  /** Every stored task of every session (listLogicItems). */
  history: readonly LogicItemRow[];
  /** The kind of the session of each block, by block id. */
  sessionKinds: ReadonlyMap<string, SessionKind>;
  lessonsSeen: ReadonlySet<LessonId>;
  /** The tasks marked «Задание с ошибкой?» now. */
  flagged: readonly FlaggedItem[];
  /** localDayNumber of the day the set is played. */
  today: number;
  blockSeed: number;
  /**
   * Tasks shown in this session but not stored: the task on screen when an Esc ended a block (§8.7, «больше не
   * показывается»). Their bank records are left out of the set as flagged ones are, and count as shown at `at`; they are
   * no answer, so neither their review chains nor the statistics of their kinds change.
   */
  shown?: readonly Pick<FlaggedItem, 'pattern' | 'seed' | 'targetD' | 'at'>[];
  /** The device the set is played on (the plan's, phone spec §6): on the phone a typed answer gets more time; none — the laptop. */
  profile?: Profile;
}

/** paramsJson of a set block (§10.3). */
export interface SetParamsJson {
  exercise: LogicExerciseId;
  items: number;
  structTarget: number;
  pace: number;
  limits: number[];
}

/** One task of summaryJson.items (§10.3). */
export interface SetSummaryItem {
  pattern: PatternId;
  seed: number;
  targetD: number;
  d: number;
  dEff: number;
  limitMs: number;
  correct: boolean;
  /** encodeGiven of the answer; null — no answer. */
  given: string | null;
  timeMs: number;
  reason?: 'timeout' | 'skipped';
  review?: 1 | 2 | 3;
  /** The order the options were shown in (prompt.order). */
  order?: number[];
}

/** summaryJson of a set block (§10.3). */
export interface SetSummaryJson {
  correct: number;
  total: number;
  timeouts: number;
  skipped: number;
  ratingBefore: number;
  ratingAfter: number;
  paceBefore: number;
  paceAfter: number;
  items: SetSummaryItem[];
}

/**
 * The seed of a set block (§4.4, U-R36 b): trainingBlockSeed of the plan, the segment, the block and the attempt, made
 * the session's own — two sessions with one plan seed (one day or two) never share a set by chance.
 */
export function setBlockSeed(planSeed: number, sessionId: string, segmentIndex: number, blockIndex: number, attempt: number): number {
  return deriveSeed(trainingBlockSeed(planSeed, segmentIndex, blockIndex, attempt), 'session:' + sessionId);
}

/** At most this many lessons before a set (§4.8, U-R32 d). */
const MAX_LESSONS = 2;

/** Chronological order of ISO strings by instant; text order if either does not parse (as deriveLogic). */
function compareTime(a: string, b: string): number {
  const d = Date.parse(a) - Date.parse(b);
  return Number.isNaN(d) ? Number(a > b) - Number(a < b) : d;
}

const inAnswerOrder = (rows: readonly LogicItemRow[]): LogicItemRow[] => [...rows].sort((a, b) => compareTime(a.at, b.at));

const isBank = (pattern: PatternId): boolean => definitionOf(pattern)?.source === 'bank';

/** A number-series family (not s_replace): its rows store the answer and the given answer as numbers (§10.3). */
const isSeriesFamily = (pattern: PatternId): boolean => patternOwner(pattern) === 'numseries' && pattern !== 's_replace';

/**
 * The key of a flagged task (§3.9): its kind and seed — a bank record or a generated task is one flag whatever its target,
 * answer or date. The flagged list, the assembly and the mistakes screen compare tasks by it.
 */
export function flagKey(task: Pick<FlaggedItem, 'pattern' | 'seed'>): string {
  return `${task.pattern}:${String(task.seed)}`;
}

/**
 * The ReviewInput of every stored task whose block's session is known, in the order of the answers (Р12): answered —
 * given_text is not NULL; day — localDayNumber(at); modern — answer_text is filled; flagged — the task is in the current
 * flagged list by pattern and seed (U-R32 a); bank — a bank pattern. A row without a readable date is left out: it cannot
 * be placed in time.
 */
export function reviewInputs(history: readonly LogicItemRow[], sessionKinds: ReadonlyMap<string, SessionKind>, flagged: readonly FlaggedItem[]): ReviewInput[] {
  const flaggedKeys = new Set(flagged.map(flagKey));
  return inAnswerOrder(history).flatMap((row): ReviewInput[] => {
    const kind = sessionKinds.get(row.blockId);
    if (kind === undefined || Number.isNaN(Date.parse(row.at))) return [];
    return [
      {
        pattern: row.family,
        seed: row.seed,
        difficulty: row.difficulty,
        correct: row.correct,
        answered: row.givenText !== null,
        day: localDayNumber(row.at),
        kind,
        reviewStage: row.reviewStage,
        modern: row.answerText !== null,
        flagged: flaggedKeys.has(flagKey({ pattern: row.family, seed: row.seed })),
        bank: isBank(row.family),
      },
    ];
  });
}

/** Whether the bank record of a bank chain is still in the active banks; a generated kind's chain always is. */
function recordExists(chain: ReviewChain): boolean {
  if (!isBank(chain.pattern)) return true;
  const records: readonly BankBase[] = activeBanks()[BANK_OF[bankPatternOf(chain.pattern)]];
  return records.some((r) => r.id === chain.seed);
}

/** The open chains of the history without those whose bank record no longer exists (U-R32 b). */
function liveChains(ctx: SetContext): ReviewChain[] {
  return reviewChains(reviewInputs(ctx.history, ctx.sessionKinds, ctx.flagged)).filter(recordExists);
}

/** The tasks of the counted sessions of the exercise as patternStats reads them (Р22). */
function statItems(ctx: SetContext): LogicDeriveItem[] {
  return ctx.history.flatMap((row): LogicDeriveItem[] => {
    const kind = ctx.sessionKinds.get(row.blockId);
    if (kind === undefined || !isCountedSession(kind) || patternOwner(row.family) !== ctx.exercise) return [];
    const { blockId, family, difficulty, dEff, correct, timeMs, timeLimitMs, at } = row;
    return [{ blockId, exercise: ctx.exercise, family, difficulty, dEff, correct, timeMs, timeLimitMs, at }];
  });
}

/**
 * When each record of a pattern was shown last, over the history of every session and the tasks shown and dropped in
 * this one (pickBankItem's lastShown; «Как на тесте» takes its records by it too, §5.2).
 */
export function lastShownOf(history: readonly LogicItemRow[], dropped: SetContext['shown'] = []): (pattern: PatternId) => ReadonlyMap<number, string> {
  const byPattern = new Map<PatternId, Map<number, string>>();
  const seen = [...history.map((row) => ({ pattern: row.family, seed: row.seed, at: row.at })), ...dropped];
  for (const { pattern, seed, at } of seen) {
    const shown = byPattern.get(pattern) ?? new Map<number, string>();
    const before = shown.get(seed);
    if (before === undefined || compareTime(at, before) > 0) shown.set(seed, at);
    byPattern.set(pattern, shown);
  }
  return (pattern) => byPattern.get(pattern) ?? new Map();
}

/**
 * The review number of a place for the task that filled it (U-R32 c): only a task of the place's kind and, for a bank
 * place, of the place's record carries it; a task the place fell back to is an ordinary one.
 */
function reviewOf(slot: SetSlot | undefined, task: TaskItem): 1 | 2 | 3 | null {
  if (slot?.review == null || task.pattern !== slot.pattern) return null;
  return slot.bankSeed === null || task.seed === slot.bankSeed ? slot.review : null;
}

/** The lessons of the kinds of the set not in lessonsSeen, in the order the kinds appear, at most two (U-R32 d). */
function lessonsOf(items: readonly SetItem[], seen: ReadonlySet<LessonId>): LessonId[] {
  const lessons: LessonId[] = [];
  for (const { task } of items) {
    const lesson = definitionOf(task.pattern)?.lesson ?? null;
    if (lesson === null || seen.has(lesson) || lessons.includes(lesson)) continue;
    if (lessons.length === MAX_LESSONS) break;
    lessons.push(lesson);
  }
  return lessons;
}

/**
 * How a task is answered on the phone (phone spec §4.7, §4.8): its options are tapped; the pairs of «Внимание к деталям»
 * on the row of buttons «0…N»; a letter on the system keyboard; any other number on the app's keypad. The one rule for
 * the time of a task (buildSet) and for the input on the screen.
 */
export function phoneInput(task: TaskItem): 'keypad' | 'letter' | 'count' | 'options' {
  if (task.answer.kind === 'choice' || task.answer.kind === 'pick2') return 'options';
  if (task.pattern === 'd_numbers' || task.pattern === 'd_names') return 'count';
  return task.answer.kind === 'letter' ? 'letter' : 'keypad';
}

/**
 * The set as the phone plays it (phone spec §6, M-R7): a task answered on a keyboard — the keypad or a letter — gets
 * phoneLimitMs of its limit, once, after every other rule gave it; the options and the row «0…N» keep theirs. The
 * laptop's set is returned as it is.
 */
function onDevice<T extends { items: SetItem[] }>(ctx: SetContext, set: T): T {
  if (ctx.profile !== 'mobile') return set;
  const items = set.items.map((item): SetItem => {
    const input = phoneInput(item.task);
    return input === 'keypad' || input === 'letter' ? { ...item, timeLimitMs: phoneLimitMs(item.timeLimitMs) } : item;
  });
  return { ...set, items };
}

/**
 * The set of ctx.exercise (§4.4, §4.6). The places: composeSet with the size, structTargetFor(rating, pace) within
 * EXERCISE_D_RANGE, the kinds of patternsOf as PatternMeta, patternStats of the counted history of the exercise, the due
 * reviews of the open chains whose bank records still exist and lessonsSeen; rng = createRng(deriveSeed(blockSeed, 'set')).
 * The tasks: assembleSet with blockSeed, lastShown over the history of every session and ctx.shown, and the flagged
 * tasks with ctx.shown left out; each with taskLimitMs(baseLimitMs, pace) and the review number of its place (U-R32 c). Number series: composeSeriesSet as it is,
 * with the same rng, the ratings, the pace, the due reviews of TRAINING_SERIES_PATTERNS and the target of the exercise;
 * its structTarget is that target, targetDifficulty of the exercise's rating (the series have no range: it only lets the
 * kinds in, G4, and each kind asks for the target of its own rating).
 * `lessons`: lessonsOf the tasks. On the phone the typed tasks get a quarter more time (onDevice). The same context gives
 * the same set.
 */
export function buildSet(ctx: SetContext): { items: SetItem[]; structTarget: number; lessons: LessonId[] } {
  const rng = createRng(deriveSeed(ctx.blockSeed, 'set'));
  const chains = liveChains(ctx);
  if (ctx.exercise === 'numseries') {
    const due = dueReviews(chains, TRAINING_SERIES_PATTERNS, ctx.today);
    const target = targetDifficulty(ctx.state.rating);
    const items: SetItem[] = composeSeriesSet({ size: ctx.size, rng, ratings: ctx.ratings, pace: ctx.state.pace, due, target });
    return onDevice(ctx, { items, structTarget: target, lessons: lessonsOf(items, ctx.lessonsSeen) });
  }
  const structTarget = structTargetFor(ctx.state.rating, ctx.state.pace, EXERCISE_D_RANGE[ctx.exercise]);
  const defs = patternsOf(ctx.exercise);
  const patterns: PatternMeta[] = defs.map((d) => ({ id: d.id, dMin: d.dMin, dMax: d.dMax, lesson: d.lesson }));
  const due = dueReviews(
    chains,
    defs.map((d) => d.id),
    ctx.today,
  );
  const slots = composeSet({ size: ctx.size, structTarget, rng, patterns, stats: patternStats(statItems(ctx)), due, lessonsSeen: ctx.lessonsSeen });
  // The dropped tasks join the flagged ones in the assembly only (§8.7): their chains stay due for a later session (liveChains
  // reads ctx.flagged alone), a review place of one of them takes another record without its review number (U-R32 c), and
  // a bank with nothing else left falls back by L-R35.
  const dropped = (ctx.shown ?? []).map((t): FlaggedItem => ({ ...t, given: null, appVersion: '' }));
  const tasks = assembleSet(slots, { blockSeed: ctx.blockSeed, lastShown: lastShownOf(ctx.history, ctx.shown), flagged: [...ctx.flagged, ...dropped] });
  const items = tasks.map((task, i): SetItem => ({ task, timeLimitMs: taskLimitMs(task.baseLimitMs, ctx.state.pace), review: reviewOf(slots[i], task) }));
  return onDevice(ctx, { items, structTarget, lessons: lessonsOf(items, ctx.lessonsSeen) });
}

/**
 * The answers of a set scored one to one against its tasks, in order: correct — checkAnswer in training is correct (no
 * answer, an unreadable one, a hint, a timeout and a skip are wrong); success — correct within the task's own limit;
 * dEff — taskEffectiveDifficulty at that limit. RangeError for answers that are not those of these tasks.
 */
export function scoreSet(items: readonly SetItem[], answers: readonly TaskAnswer[]): SetItemResult[] {
  if (answers.length !== items.length) throw new RangeError(`scoreSet: ${String(answers.length)} answers for ${String(items.length)} tasks`);
  return items.map((item, i): SetItemResult => {
    const answer = answers[i];
    if (answer?.itemId !== item.task.id) throw new RangeError(`scoreSet: answer ${String(i)} is not for task ${item.task.id}`);
    const correct = answer.reason === undefined && checkAnswer(item.task.answer, answer.given, 'training').result === 'correct';
    return {
      item,
      answer,
      correct,
      success: correct && answer.timeMs <= item.timeLimitMs,
      dEff: taskEffectiveDifficulty(item.task.difficulty, item.task.baseLimitMs, item.timeLimitMs),
    };
  });
}

/** A number of a series answer: the value of a number, the position of a letter; null when it does not read. */
function seriesNumber(spec: AnswerSpec, given: string): number | null {
  if (spec.kind === 'letter') return letterPosition(given.trim());
  const parsed = parseNumber(given, { percent: false });
  return parsed.ok ? parsed.value.n / parsed.value.d : null;
}

/** The answer of a series family as a number (§10.3): the value, or the position of a letter. */
function seriesAnswerNumber(spec: AnswerSpec): number {
  if (spec.kind === 'letter') return spec.position;
  if (spec.kind === 'number') return spec.value.n / spec.value.d;
  throw new RangeError(`setRows: a series answer of kind ${spec.kind}`);
}

/**
 * The given text as stored (U-R44 a): trimmed and cut to GIVEN_TEXT_MAX characters, so no answer a screen can send makes
 * the block unsavable. Right or wrong was judged on the full text before (a text that long is never right).
 */
const storedGiven = (text: string | null): string | null => (text === null ? null : text.trim().slice(0, GIVEN_TEXT_MAX));

/**
 * The logic_items row of one answered task (§10.3), at `at`: family — the kind; answer — the number of a series family, 0
 * for every other kind; given — the series' answer as a number (null without one or for the other kinds); answerText —
 * encodeAnswer, givenText — encodeGiven, trimmed and cut to 32 characters; the limit, D_eff and the review number as `o`
 * gives them. A new UUID v4 id.
 */
export function taskRow(
  blockId: string,
  task: TaskItem,
  answer: { given: string | null; timeMs: number },
  correct: boolean,
  at: string,
  o: Pick<LogicItemRow, 'timeLimitMs' | 'dEff' | 'reviewStage'>,
): LogicItemRow {
  const series = isSeriesFamily(task.pattern);
  return {
    id: uuidv4(),
    blockId,
    family: task.pattern,
    seed: task.seed,
    difficulty: task.difficulty,
    answer: series ? seriesAnswerNumber(task.answer) : 0,
    given: series && answer.given !== null ? seriesNumber(task.answer, answer.given) : null,
    correct,
    timeMs: answer.timeMs,
    timeLimitMs: o.timeLimitMs,
    at,
    answerText: encodeAnswer(task.answer),
    givenText: storedGiven(encodeGiven(task.answer, answer.given)),
    dEff: o.dEff,
    reviewStage: o.reviewStage,
  };
}

/**
 * A time a screen reported, made one that can be stored (U-R44 a): not a finite number or below 0 → 0, above `limitMs` →
 * the limit; null when it was fine.
 */
export function repairedTime(timeMs: number, limitMs: number): number | null {
  if (!Number.isFinite(timeMs) || timeMs < 0) return 0;
  return timeMs > limitMs ? limitMs : null;
}

/**
 * The answers of a set with every time a screen cannot have measured repaired by repairedTime against the limit of its
 * task (an answer without a task of its own is left to scoreSet), and a line per repair: «{task}: timeMs {was} → {now}».
 */
export function repairTaskAnswers(items: readonly SetItem[], answers: readonly TaskAnswer[]): { answers: TaskAnswer[]; repairs: string[] } {
  const repairs: string[] = [];
  const fixed = answers.map((a, i): TaskAnswer => {
    const limit = items[i]?.timeLimitMs ?? Number.POSITIVE_INFINITY;
    const timeMs = repairedTime(a.timeMs, limit);
    if (timeMs === null) return a;
    repairs.push(`${a.itemId}: timeMs ${String(a.timeMs)} → ${String(timeMs)}`);
    return { ...a, timeMs };
  });
  return { answers: fixed, repairs };
}

/** The logic_items rows of a scored set (§10.3), all at `at`, in the order of the tasks: taskRow with the limit, D_eff and review number of each. */
export function setRows(blockId: string, results: readonly SetItemResult[], at: string): LogicItemRow[] {
  return results.map(({ item, answer, correct, dEff }) => taskRow(blockId, item.task, answer, correct, at, { timeLimitMs: item.timeLimitMs, dEff, reviewStage: item.review }));
}

/**
 * The rows of a set block as applySet reads them (LogicDeriveItem): the exercise is the block's. RangeError for a row
 * of another block and for a kind of another exercise (U-R34: the app never writes one).
 */
export function setDeriveItems(blockId: string, exercise: LogicExerciseId, rows: readonly LogicItemRow[]): LogicDeriveItem[] {
  return rows.map((row): LogicDeriveItem => {
    if (row.blockId !== blockId) throw new RangeError(`setDeriveItems: row ${row.id} belongs to block ${row.blockId}, not ${blockId}`);
    if (patternOwner(row.family) !== exercise) throw new RangeError(`setDeriveItems: ${row.family} is not a kind of ${exercise}`);
    const { family, difficulty, dEff, correct, timeMs, timeLimitMs, at } = row;
    return { blockId, exercise, family, difficulty, dEff, correct, timeMs, timeLimitMs, at };
  });
}

/** paramsJson of a set block (§10.3): the exercise, the number of tasks, the target, the pace and every limit. */
export function setParams(ctx: SetContext, items: readonly SetItem[], structTarget: number): SetParamsJson {
  return { exercise: ctx.exercise, items: items.length, structTarget, pace: ctx.state.pace, limits: items.map((i) => i.timeLimitMs) };
}

/**
 * summaryJson of a set block (§10.3): the correct answers, the tasks, the timeouts and the skips; the rating and the pace
 * of the exercise before and after the block; per task its kind, seed, target, D, D_eff, limit, correctness, the given
 * answer (encodeGiven), the time and, when they apply, the reason, the review number and the order of its options.
 */
export function setSummary(results: readonly SetItemResult[], before: ExerciseState, after: ExerciseState): SetSummaryJson {
  const count = (reason: 'timeout' | 'skipped'): number => results.filter((r) => r.answer.reason === reason).length;
  return {
    correct: results.filter((r) => r.correct).length,
    total: results.length,
    timeouts: count('timeout'),
    skipped: count('skipped'),
    ratingBefore: before.rating,
    ratingAfter: after.rating,
    paceBefore: before.pace,
    paceAfter: after.pace,
    items: results.map(({ item, answer, correct, dEff }): SetSummaryItem => {
      const { task } = item;
      const { prompt } = task;
      return {
        pattern: task.pattern,
        seed: task.seed,
        targetD: task.targetD,
        d: task.difficulty,
        dEff,
        limitMs: item.timeLimitMs,
        correct,
        given: encodeGiven(task.answer, answer.given),
        timeMs: answer.timeMs,
        ...(answer.reason === undefined ? {} : { reason: answer.reason }),
        ...(item.review === null ? {} : { review: item.review }),
        ...(prompt.kind === 'choice' || prompt.kind === 'pick2' ? { order: [...prompt.order] } : {}),
      };
    }),
  };
}
