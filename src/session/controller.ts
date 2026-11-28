import { v4 as uuidv4 } from 'uuid';
import type { Repository } from '../data/repository';
import type { BlockRow, LogicItemRow, SessionRow, TrialRow } from '../data/rows';
import { detectFatigue, nextLevel, stabilityHold, startLevel, type DeltaInput } from '../engine/adaptive';
import { daysBetween, localDayIso, localDayNumber } from '../engine/dates';
import type { PartId } from '../engine/dayPlan';
import { deriveModuleStates, isCleanBlock, isCountedSession, movesLevel } from '../engine/derive';
import { applySet, type ExerciseState } from '../engine/deriveLogic';
import { mockLimitMs, mockSlotNumbers } from '../engine/mockPlan';
import { SERIES_FORMS, nextSeriesForm, parseResults, type DiagnosticResults, type ModuleRestarts } from '../engine/diagnostic';
import type { Rating } from '../engine/elo';
import { CALIBRATION_BLOCKS } from '../engine/phases';
import { OVERLOAD_LEVEL_STEP, isTestFormat, warmupLevel, type ModuleState, type Segment, type SessionPlan } from '../engine/planner';
import { stabilityOf } from '../engine/reaction/stability';
import type { BlockTimeline, TrialResult } from '../engine/reaction/types';
import { readinessOfLatest } from '../engine/readiness';
import {
  BAND_MODULES,
  LESSON_IDS,
  SET_SIZE,
  isBandModule,
  isLogicExerciseId,
  isModuleId,
  isReactionModule,
  type BlockFlag,
  type FlaggedItem,
  type LayoutId,
  type LessonId,
  type LogicExerciseId,
  type ModuleId,
  type SeriesRatingKey,
  type SessionKind,
} from '../engine/types';
import { CARD_LESSON, nextMemoryMode, type MemoryMode } from '../modules/memory/params';
import { buildMock } from '../modules/mock/compose';
import { memorySpan, scoreMemoryBlock, type MemoryAnswer } from '../modules/memory/score';
import { bandIndex } from '../modules/reaction/common';
import { reactionModules } from '../modules/registry';
import { scoreTableRun, type TableRun } from '../modules/tables/score';
import type { TaskItem } from '../modules/tasks/types';
import {
  buildBlock,
  checkMemoryAnswers,
  diagnosticBlockSeed,
  diagnosticResults,
  floorsFrom,
  levelFloors,
  planBlock,
  partRule,
  plannedParts,
  ruleDue,
  scaledCount,
  scoreReaction,
  scoreSeries,
  trainingBlockSeed,
  type BlockPlan,
  type BlockStep,
  type DiagnosticPart,
  type PartRule,
  type PlanContext,
  type SeriesOutcome,
  type WindowFloors,
} from './blocks';
import { cardDone, warmupToday, type CardWarmup } from './cardDone';
import { instructionView } from './instructionView';
import { mockParams, mockResult, mockRows, mockSummary, previousMock, repairMockAnswers, repairUsedMs } from './mockResult';
import {
  appendPast,
  hasPlayedMode,
  lastMemoryMode,
  lastSetup,
  pastBlocks,
  rdoCycleCount,
  sameSetup,
  setupOf,
  warmupDays,
  type PastBlocks,
  type SegmentSetup,
} from './pastBlocks';
import { buildResultHistory, exerciseOutcome, restPart, sessionOutcomes, type ExerciseOutcome, type ResultHistory, type WarmupToday } from './resultModel';
import { blockRow, errorLogRow, logicItemRows, sessionRow, trialRows } from './rowsBuild';
import { SaveQueue, type SaveOutcome, type Write } from './saveQueue';
import { testFormatMetrics, type TestFormatMetrics } from './testFormat';
import {
  DIAGNOSTIC_RESTART_NOTICE,
  saveErrorMessage,
  UNRELIABLE_REPLAY_NOTICE,
  type DiagnosticComparison,
  type DiscardOutcome,
  type DoneView,
  type MockAnswer,
  type PastDiagnostic,
  type SaveErrorWhat,
  type SeriesAnswer,
  type SetItem,
  type SetItemResult,
  type Step,
  type StepOf,
  type TaskAnswer,
} from './steps';
import { buildSet, flagKey, lastShownOf, repairTaskAnswers, scoreSet, setBlockSeed, setDeriveItems, setParams, setRows, setSummary, type SetContext } from './taskSet';
import { cardDoneView } from './wording/cardDone';
import { mockResultView } from './wording/mock';
import { restLine } from './wording/rest';
import { resultCard, type MistakeView } from './wording/result';

export interface SessionStartOptions {
  repo: Repository;
  plan: SessionPlan;
  /** A card of the day: the other card, not done when this one starts (the line «Ещё не сделано: …», §7.9; task U4b1). */
  otherCard?: PartId | null;
  /**
   * The lessons «Как решать» seen (Settings.lessonsSeen): a set takes at most two kinds with a lesson not seen (§4.4).
   * Not read in 0.4.0: no screen shows a lesson yet (U-R38), so every lesson counts as seen (U-R52).
   */
  lessonsSeen?: readonly LessonId[];
  /** The tasks marked «Задание с ошибкой?» (Settings.flaggedItems): a set leaves them out (§3.9, U-R32). */
  flaggedItems?: readonly FlaggedItem[];
  /**
   * The user's own layout (the primary): diagnostics and test-format runs play it, the other blocks the plan's layout of
   * the day when it has one (F9). A block that needs more keys than the mouse has switches to the keyboard.
   */
  layout: LayoutId;
  /** Wall clock: session/block dates and segment budgets (never trial timing). */
  now: () => Date;
  appVersion: string;
  /**
   * e2e only (Task 15): budgets and the series total limit × scale, block sizes and item counts max(3, round(n·scale))
   * (for the modules with trial conditions at least 12 and enough for MIN_COND_RTS + 2 trials per condition, W2-R30).
   */
  scale?: number;
  /** Pause between save attempts; tests inject an instant one. Default: setTimeout. */
  sleep?: (ms: number) => Promise<void>;
}

/** Why the block on screen is given up: focus_lost — the window lost focus; error — a runner or drawing failure; user — Escape. */
export type DiscardReason = 'focus_lost' | 'error' | 'user';
/** A restart of the block on screen: a DiscardReason, or timing_unreliable — a diagnostic reaction block replayed once (I1). */
export type RestartReason = DiscardReason | 'timing_unreliable';
export type { DiscardOutcome } from './steps';

/**
 * Esc in a training or free block at this share done or less restarts it for free; later the block counts as s = 0
 * (F11). A focus loss or a drawing error always restarts for free.
 */
export const DISCARD_FREE_SHARE = 0.3;
/** A share is k/n with n ≤ 100: float noise is far below any real difference. */
const SHARE_EPS = 1e-9;

/** A restart recorded in the next stored block of the segment (summaryJson.restarts, F11). */
interface RestartEntry {
  reason: DiscardReason;
  progress: number;
}

/** The staircase inputs of a block beyond its score, calibration and the previous score (DeltaInput). */
type LevelInput = Pick<DeltaInput, 'cvAll' | 'lapses' | 'lapseLimit' | 'cvMax' | 'timingUnreliable'>;
/** Tables and memory: no RTs, so no stability rule. */
const NO_STABILITY_RULE: LevelInput = Object.freeze({ cvAll: null, lapses: 0, lapseLimit: 0, cvMax: null, timingUnreliable: false });

/** The block on screen. A discard rebuilds it from the same plan with the next attempt's seed. */
interface ActiveBlock {
  plan: BlockPlan;
  startedAt: string;
  paramsJson: string;
}

/** A segment of the eleven modules (§11.4): its level, parts, bands and fatigue are read by its module. */
type ModuleSegment = Segment & { module: ModuleId };

/** A segment of the eleven modules: not a set of «Счёт и логика» (number series are one too) nor «Как на тесте». */
function isModuleSegment(s: Segment): s is ModuleSegment {
  return s.purpose !== 'logic' && s.purpose !== 'mock' && isModuleId(s.module);
}

/**
 * A segment of a set (§6.2, §8.7): `size` tasks of one exercise, played in blocks until they are stored — one block, or
 * after an Esc with solved tasks a new block with the rest.
 */
interface SetRun {
  index: number;
  exercise: LogicExerciseId;
  /** The tasks the segment plays: segment.items (SET_SIZE of the exercise), under the e2e scale scaledCount of it. */
  size: number;
  /** Tasks stored, or given up on after a failed write (they were played): the next block plays size − done. */
  done: number;
  /** Blocks stored or given up on, and restarts of the set on screen (an Esc before any task): the seed of the next. */
  blocksDone: number;
  attempt: number;
  /** The rows of the blocks stored, in order, and their scored tasks: the segment's result and its mistakes (U-R35). */
  rows: BlockRow[];
  results: SetItemResult[];
  /** The tasks on screen when an Esc ended a block (§8.7): their bank records are left out of the segment's next blocks. */
  shown: NonNullable<SetContext['shown']>[number][];
  /** The set on screen and what it was built from. */
  current: { ctx: SetContext; items: SetItem[]; structTarget: number } | null;
}

/** The test of a session of «Как на тесте» (§5.2, §5.3): its segment, tasks and limit, when it was shown, its paramsJson. */
interface MockRun {
  index: number;
  items: TaskItem[];
  limitMs: number;
  startedAt: string;
  paramsJson: string;
}

/** What a session of «Как на тесте» reads at start (§11.4): every stored task (the age of the bank records) and the last test. */
interface MockRead {
  items: LogicItemRow[];
  previous: { score: number; at: string } | null;
}

/**
 * A plan the controller plays (§11.4): a set segment names an exercise of «Счёт и логика», any other segment one of the
 * eleven modules, and a logic session has sets only; number series are a block of a check only (elsewhere a set); a
 * session of «Как на тесте» is its one segment, and that segment comes in no other session.
 */
function checkPlan(plan: SessionPlan): void {
  if (plan.kind === 'mock' && plan.segments.length !== 1) {
    throw new RangeError(`SessionController: a session of «Как на тесте» plays one test, not ${String(plan.segments.length)} segments`);
  }
  for (const s of plan.segments) {
    // A session of the card «Счёт и логика» plays sets only (§6.2); «Как на тесте» plays the test only (§5.6).
    const ok =
      s.purpose === 'mock' || plan.kind === 'mock'
        ? plan.kind === 'mock' && s.purpose === 'mock' && s.module === 'mock'
        : s.purpose === 'logic'
          ? isLogicExerciseId(s.module)
          : plan.kind !== 'logic' && isModuleId(s.module) && (s.module !== 'numseries' || plan.kind === 'diagnostic');
    if (!ok) throw new RangeError(`SessionController: a ${s.purpose} segment of ${s.module} cannot be played in a ${plan.kind} session`);
  }
}

/** The answers discardBlock got for a set: a set's own (TaskAnswer), never a number series' (RangeError). */
function taskAnswersOf(answered: readonly (SeriesAnswer | TaskAnswer)[]): TaskAnswer[] {
  return answered.map((a): TaskAnswer => {
    if (typeof a.given === 'number' || 'skipped' in a) throw new RangeError(`discardBlock: ${a.itemId} is a number-series answer, the step is a set`);
    return 'reason' in a ? a : { itemId: a.itemId, given: a.given, timeMs: a.timeMs };
  });
}

/** The answers discardBlock got for a block of the eleven modules: number series' (SeriesAnswer), never a set's (RangeError). */
function checkSeriesAnswers(answered: readonly (SeriesAnswer | TaskAnswer)[]): void {
  for (const a of answered) {
    if (typeof a.given === 'string' || 'reason' in a) throw new RangeError(`discardBlock: ${a.itemId} is an answer of a set, the step is a block`);
  }
}

interface SegmentRun {
  index: number;
  segment: ModuleSegment;
  /** Segment level: the next block plays at it (a mix overload block above it, planBlock). */
  L: number;
  /**
   * The segment started at startLevel (the drop after the break): only then does its first block get the first-block
   * boost (F6, T-R36). A module that comes back later in the session starts from its level here, without a drop.
   */
  startDrop: boolean;
  /** The parts the segment plays: plannedParts of its first block, fixed when it starts (§6.4). */
  parts: number;
  /** The mode of the segment's first memory part (memoryStart, U-R27). */
  memoryFrom: MemoryMode;
  /** Parts stored (or given up on after a failed write); a part restarted before it counts takes no number (§6.4). */
  blocksDone: number;
  /** The fatigue question ended the segment early (answerFatigue(true)). */
  stopped: boolean;
  /**
   * A level-moving block of the segment is stored: the next one is not the first (F6). Overload and warm-up blocks do
   * not move the level, and a timing_unreliable one measured nothing (T-R35): none of them counts.
   */
  levelBlockStored: boolean;
  /**
   * The re-adaptation mark (F9) is still to come: no level-moving block of the segment that measured something (not
   * counted as 0 after Esc, no dropped frames) is stored yet (T-R63).
   */
  readaptPending: boolean;
  /**
   * The setup of the module's last segment before this one (lastSetup at the segment's start, Р26); null: none, not a
   * reaction module, or no history. The segment's own blocks never stand in for it.
   */
  setupBefore: SegmentSetup | null;
  /** Discards of the current block. */
  attempt: number;
  /** Diagnostics: the current block was already replayed once for timingUnreliable (I1). */
  unreliableReplayed: boolean;
  /**
   * What the rule screens of this run of the exercise have shown (U-R33): the core of the last one and every distractor
   * they announced; a new segment starts empty.
   */
  lastCore: string | null;
  announced: Set<string>;
  /** The rest line (restLine) of the part just finished. */
  lastLine: string | null;
  /** The rows of the parts stored, in order: the segment's result is built from them (§11.4, U-R12). */
  rows: BlockRow[];
  /** Restarts since the segment's last stored block: the next stored block keeps them (summaryJson.restarts, F11). */
  restarts: RestartEntry[];
  /** Diagnostics: the current task was restarted by Esc; another Esc is refused (F11). */
  escUsed: boolean;
  /**
   * The seed of the Горбов series table (F10): block 0's seed, renewed by each restart of block 0, so the table of its
   * counted attempt; blocks 1–2 deal from it. null before block 0 starts.
   */
  tableSeed: number | null;
}

/** One past result of a ResultHistory. */
type ResultEntry = ResultHistory extends ReadonlyMap<string, readonly (infer E)[]> ? E : never;

/** What the start pass read: the block history as stored rows and as past results, and the level-moving blocks per module. */
interface HistoryRead {
  results: Map<string, ResultEntry[]>;
  past: PastBlocks;
  levelBlocks: ReadonlyMap<ModuleId, number>;
  dayBefore: DayBefore;
}

/** A session of a card started earlier today: its start, its end (null: left before it, §6.6) and its blocks. */
interface EarlierSession {
  startedAt: string;
  endedAt: string | null;
  blocks: ReadonlyArray<{ id: string; startedAt: string }>;
}

/**
 * What a card of the day already holds from its sessions started earlier on the same local day (a card continued after
 * a break, §6.6): their results, by sessionOutcomes as the home's line counts them, their warm-up and the sessions
 * themselves, for the minutes of the card (U-R52).
 */
interface DayBefore {
  outcomes: ExerciseOutcome[];
  warmup: CardWarmup | null;
  sessions: EarlierSession[];
}

const NOTHING_BEFORE: DayBefore = Object.freeze({ outcomes: [], warmup: null, sessions: [] });

/**
 * The time of the card's sessions started earlier today (§7.9, U-R52): each to its end; one left before its end (the
 * window closed after a pause) to its last record — the time the tasks of its sets were stored (`items`, as §2.1
 * measures a set), else the start of its last block (the other blocks store no end). A time that cannot be read counts
 * nothing.
 */
function earlierMs(sessions: readonly EarlierSession[], items: readonly LogicItemRow[]): number {
  const storedAt = new Map<string, number>();
  for (const i of items) storedAt.set(i.blockId, Math.max(storedAt.get(i.blockId) ?? Number.NEGATIVE_INFINITY, Date.parse(i.at)));
  let total = 0;
  for (const s of sessions) {
    let end = s.endedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(s.endedAt);
    if (s.endedAt === null) {
      for (const b of s.blocks) for (const t of [Date.parse(b.startedAt), storedAt.get(b.id) ?? Number.NaN]) if (t > end) end = t;
    }
    const ms = end - Date.parse(s.startedAt);
    if (ms > 0) total += ms;
  }
  return total;
}

/** The local day of a stored date; null when it cannot be read. */
function dayOf(iso: string): string | null {
  try {
    return localDayIso(iso);
  } catch {
    return null;
  }
}

/** RTs as summaryJson.cleanHitRts keeps them: 0.1 ms (Справочник F3). */
const tenthMs = (x: number): number => Math.round(10 * x) / 10;

const MS_PER_MINUTE = 60_000;

/** A finished block of this session, for calibration, the g = 2 rule and fatigue. */
interface SessionBlock {
  module: ModuleId;
  /** The staircase score s (reaction blocks: with the error penalty, F1). */
  score: number;
  flags: BlockFlag[];
  /** RTs of `press` hits (FatigueBlock.hitRts). */
  hitRts: number[];
}

/** What a submitted block brings to completeBlock. */
interface FinishedBlock {
  module: ModuleId;
  L: number;
  /** s: the level step, fatigue, the g = 2 rule and `blocks.score` (reaction blocks: with the error penalty, F1). */
  score: number;
  /**
   * Staircase inputs; null for number series (no level). With a cvMax (the reaction modules except РДО), summaryJson gets
   * `stability` (Справочник F2) with what the rule did to the level step.
   */
  level: LevelInput | null;
  hitRts: number[];
  /** Stored as summaryJson. */
  summary: object;
  rows: (blockId: string) => { trials: TrialRow[]; items: LogicItemRow[] };
  /** Counted as s = 0 after Esc at this share done (F11): flag `discarded`, summaryJson.discarded. */
  discardedAt?: number;
  /** In-memory effects beyond the level (diagnostic metrics, ratings), applied once the block is stored. */
  onCommit?: () => void;
  /** Cache writes after the module state (ratings). */
  extraWrites?: Write[];
}

/** What follows the writes on screen: success, or giving up on them (null: cannot be skipped). */
interface SaveContext {
  what: string;
  /** What `save_error` reports as pending, asked when the writes fail. */
  stage: () => SaveErrorWhat;
  onSaved: () => void | Promise<void>;
  onAbandon: (() => void | Promise<void>) | null;
  error: unknown;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A copy of a result history that the session can append its own results to. */
const ownResults = (h: ResultHistory): Map<string, ResultEntry[]> => new Map([...h].map(([key, entries]) => [key, [...entries]]));

/**
 * «Сыграно частей: k из n» (§7.6) counts the parts played (U-R29): a part whose write was skipped keeps its number,
 * though no stored row holds it, so the row the outcome derived from the stored rows gives way to this one.
 */
function withPartsPlayed(o: ExerciseOutcome, played: number, planned: number): ExerciseOutcome {
  const details = o.details.filter((d) => d.id !== 'parts_played');
  return { ...o, details: played < planned ? [...details, { id: 'parts_played', nums: [played, planned], text: null, at: null }] : details };
}

/** The card of the day a session plays (§6.1); none for a free session, a diagnostic or «Как на тесте». */
function partOf(kind: SessionPlan['kind']): PartId | null {
  return kind === 'training' ? 'reaction' : kind === 'logic' ? 'logic' : null;
}

/**
 * What a session of a kind plays and writes besides its blocks (§11.4, «Вид сессии вместо флага»; decision 18). Every
 * place that tells the kinds apart asks this, by what it needs to know.
 */
interface SessionRules {
  /**
   * Plays the plan's fixed runs as 0.3.0 did: fixedL, the diagnostic seeds and number-series forms, the user's own
   * layout, no window floor, one replay of a block with dropped frames, one restart per task (F11).
   */
  readonly fixedRuns: boolean;
  /**
   * Moves levels after each block (nextLevel, calibration, fatigue; the warm-up and the test-format run hold theirs)
   * and writes module_state (number series move their ratings only as a set, in its own branch).
   */
  readonly movesLevels: boolean;
  /** Reads the block history at start: the past results, the window floors, the cycles of «Поймай момент» and memory. */
  readonly readsHistory: boolean;
  /** A segment ends with its result (§7.1). */
  readonly resultPerExercise: boolean;
  /** finish() writes the diagnostic row; the stored diagnostics are read at start for the done step. */
  readonly writesDiagnostic: boolean;
}

/**
 * The rules of each kind (the table of §11.4). An exhaustive switch: a new kind does not compile without its rules.
 * `logic` plays sets (their own branch: exercise_state and, for number series, the ratings; no module_state, no
 * diagnostic row); `mock` plays one test (its own branch: its block and its tasks, nothing else — no diagnostic row, no
 * exercise_state, no ratings, no module_state; decision 18).
 */
function sessionRules(kind: SessionKind): SessionRules {
  switch (kind) {
    case 'diagnostic':
      return { fixedRuns: true, movesLevels: false, readsHistory: false, resultPerExercise: false, writesDiagnostic: true };
    case 'training':
    case 'free':
      return { fixedRuns: false, movesLevels: true, readsHistory: true, resultPerExercise: true, writesDiagnostic: false };
    case 'logic':
      return { fixedRuns: false, movesLevels: false, readsHistory: true, resultPerExercise: true, writesDiagnostic: false };
    case 'mock':
      return { fixedRuns: false, movesLevels: false, readsHistory: false, resultPerExercise: false, writesDiagnostic: false };
  }
}

/**
 * The comparison of the done step: the previous diagnostic is the last earlier one by date (W2-R33), and its index is
 * what readinessOfLatest gave it after the ones before it.
 */
function compareWithPrevious(earlier: readonly PastDiagnostic[], readiness: number | null, number: number): DiagnosticComparison {
  const previous = earlier.at(-1) ?? null;
  const readinessPrevious =
    previous === null ? null : readinessOfLatest(earlier.slice(0, -1).map((e) => e.metrics), previous.metrics).overall;
  return { previous, readiness, readinessPrevious, earlierUnreadable: previous === null && number > 1 };
}

/**
 * Runs one session plan step by step (instruction → part → rest or instruction → … → result → … → done)
 * and stores every block as soon as it ends. The UI renders `step` and calls back; it never touches levels or the
 * repository.
 *
 * - Levels: a segment starts at startLevel(L_saved, days since last training) (diagnostics: fixedL) and moves
 *   by nextLevel after every block; its first stored level-moving block gets g = 2 at s ≥ 0.9 (F6). Diagnostics
 *   never change levels, module states or ratings.
 * - Overload blocks (Segment.overload): a band module's play the next band's load at the window of their own band and
 *   keep their level (lAfter = lBefore), a finisher of one starts at L_saved (F3). РДО, the tables and memory play
 *   OVERLOAD_LEVEL_STEP higher: their finisher starts at L_saved + 3 and moves only its own level, a mix overload
 *   block's lAfter goes to history only. Their flag keeps them out of L_saved, fatigue, g = 2 and the window floor
 *   (an overload block is never a segment's first block).
 * - The window of a band module's block rests on the personal floor of its band (F3): the history read at start and
 *   the blocks of this session as they are stored; diagnostics have none. When the history cannot be read, the window
 *   the band played last stands in (levelFloors, T-R78), and without that the session does not start (`history_error`).
 * - The warm-up (F5) plays every block at warmupLevel(L_saved) and moves no level; its flag keeps it out of L_saved,
 *   lastTrainedAt, fatigue, calibration and g = 2. It has no result of its own (§7.2): once it is over, «Форма дня» of the
 *   warm-ups of the history read at start and of this session (dayForm) goes to the result of the next exercise and to
 *   the end of the card.
 * - A test-format run (F4) is one block of DIAGNOSTIC_PARAMS at L_saved, whatever its budget, without a window floor;
 *   lAfter = lBefore and its flag keeps it out of everything the warm-up stays out of, and out of the window floor.
 *   Its metrics are stored as summaryJson.testFormat.
 * - After each block: addBlock (with its trials / logic items); then the block's in-memory effects; then for
 *   training and free sessions the module state derived from the module's history (listBlockLevels). Writes are tried
 *   3 times (pauses 100 and 500 ms), then `save_error` keeps
 *   everything in memory until `retrySave` succeeds or `abandonPending` gives up on it.
 * - Results (§7.1, §11.4): training and free sessions read the whole block history once at start (О11), as stored rows
 *   and as past results (buildResultHistory); each block is appended to the rows once it is stored, each segment's
 *   results once the segment is over, so a dropped block never enters them. After the last part of a segment its one
 *   result (exerciseOutcome of the rows it stored, against those results) is the `result` step; the warm-up and a
 *   diagnostic have none. The end of a card of the day (cardDone) takes the verdicts of those results as they are.
 * - A segment plays a number of parts fixed when it starts (plannedParts, §6.4), however long they take: from its
 *   budget, or its `runs` (default 1) without one (the table of the card, every diagnostic segment). A part restarted before it counts takes no number; one counted as 0 after Esc does. Only the fatigue
 *   question ends a segment earlier.
 * - An instruction (instructionView) comes before the first part of a segment, and before a later part when its core
 *   rule changes (partRule, U-R26, U-R33: the task, the keys and the colours, the table's task, the memory mode; not the
 *   pace of «Поймай момент» nor a distractor) or it brings a distractor (sound, noise, flicker) not announced in this
 *   run yet: each one is announced once per run. Between two parts there is one screen: the fatigue question when it is
 *   due (training and free sessions), else that instruction with «Часть k из n», else `rest` — in a diagnostic too
 *   (§11.4).
 * - The memory modes go on in their cycle across training and free sessions (memoryStart, U-R27).
 * - A set segment of «Счёт и логика» (`purpose: 'logic'`, in a `logic` or a `free` session, §11.4) has its own branch:
 *   the rule, the set (buildSet), its result; no level, band, part or fatigue of a module. Each block of a set is one
 *   addBlock with its tasks, then the exercise cache (applySet: the rating and the pace) and, for number series, the
 *   ratings — never a module state nor a check row. Esc in a set (discardSet, §8.7) keeps the solved tasks as a block and
 *   plays the rest of the segment as a new one; the segment plays blocks until its tasks are stored.
 * - «Как на тесте» (a `mock` session of one `mock` segment, §5, §11.4): the test (`mock_block`), its result once its one
 *   block with its tasks is stored (`mock_result`; given up on, the result from memory marked notSaved), then `done`
 *   without a card. Nothing else is written: no check row, no exercise_state, no ratings, no module_state.
 * - Nothing a screen can send loses the work (U-R44 a): times and visits it cannot have measured are repaired before a
 *   set or a test is scored (one error-log line), and a given text is stored trimmed and cut to 32 characters.
 */
export class SessionController {
  readonly sessionId = uuidv4();

  private readonly repo: Repository;
  private readonly plan: SessionPlan;
  private readonly layout: LayoutId;
  private readonly now: () => Date;
  private readonly scale: number;
  private readonly queue: SaveQueue;
  private readonly appVersion: string;
  /** What the plan's kind plays and writes (sessionRules, §11.4). */
  private readonly rules: SessionRules;
  /** Module states as of session start (L_saved, last training, lifetime blocks). */
  private readonly states: Record<ModuleId, ModuleState>;
  private ratings: Map<SeriesRatingKey, Rating>;

  /** Replaced before start() resolves: the first step, `save_error`, or this one when no history can be read. */
  private current: Step = { kind: 'history_error' };
  /** The session row as created (its start dates the end of the card); null until open() writes it. */
  private session: SessionRow | null = null;
  /** When the session end was written. */
  private endedAt: string | null = null;
  private readonly otherCard: PartId | null;
  private seg: SegmentRun | null = null;
  /** The set segment being played; null outside one (then `seg` is the segment of a module, or none). */
  private set: SetRun | null = null;
  /** The test of «Как на тесте» being played or just stored; null outside one. */
  private mock: MockRun | null = null;
  /** A session of «Как на тесте»: the last test stored before it (the result's «в прошлый раз»); null — none. */
  private readonly previousMock: MockRead['previous'];
  /**
   * Sessions with sets (§11.4): the exercise states as of session start (getExerciseStates), then after each stored set
   * (applySet); every stored task (listLogicItems) with those of this session's sets; the kind of the session of each
   * block of this session (the history read at start knows the others). null and empty without a set segment.
   */
  private exerciseStates: Record<LogicExerciseId, ExerciseState> | null;
  private readonly logicItems: LogicItemRow[];
  private readonly ownBlocks = new Map<string, SessionKind>();
  private readonly lessonsSeen: ReadonlySet<LessonId>;
  /** The flagged tasks: those of the setting at start, then those flagged in this session (flagItem). */
  private readonly flagged: FlaggedItem[];
  /** The writes of flagItem, one after another. */
  private flagWrites: Promise<void> = Promise.resolve();
  /** The part the instruction or the rest on screen comes before, and its rule (partRule). */
  private next: { plan: BlockPlan; rule: PartRule } | null = null;
  /**
   * The badge «Сегодня кнопки: …» (§8.4) still marks the next instruction of a reaction block on the layout of the day,
   * when that is not the user's own (F9): the first one of the session.
   */
  private dayKeysDue: boolean;
  /** The results of this session's segments, in order (the end of the card). */
  private readonly outcomes: ExerciseOutcome[] = [];
  /** Today's warm-up once its segment is over (the end of the card); null: the session had none. */
  private warmup: CardWarmup | null = null;
  /** Today's warm-up still to go to the result of the next exercise (§7.6, flag 7 §7.7). */
  private warmupFor: WarmupToday | null = null;
  /** The same card's sessions earlier today (none without the history read at start, Р18). */
  private dayBefore: DayBefore;
  /** The strategy lesson (F13) was shown in this session: never again, even if its card block was not stored. */
  private lessonShown = false;
  /** The instruction the lesson on screen comes before. */
  private afterLesson: StepOf<'instruction'> | null = null;
  private active: ActiveBlock | null = null;
  private saving: SaveContext | null = null;
  private busy = false;

  private readonly sessionBlocks: SessionBlock[] = [];
  /** Current level of modules played in this session (a module that comes back continues from here). */
  private readonly levels = new Map<ModuleId, number>();
  private readonly fatigueDetected = new Set<ModuleId>();
  private readonly fatiguePrompted = new Set<ModuleId>();
  private readonly fatigueContinued = new Set<ModuleId>();
  private readonly discardLog: Array<{ module: ModuleId; reason: RestartReason }> = [];
  /** Diagnostics: the restarts of each module's tasks, for resultsJson.restarts (F11). */
  private readonly diagRestarts: Partial<Record<ModuleId, ModuleRestarts>> = {};

  /** What the stored diagnostic blocks add to DiagnosticResults. */
  private readonly diagParts: DiagnosticPart[] = [];
  /**
   * A diagnostic: the stored ones before it, in listDiagnostics order (by `at`, W2-R33), for the readiness note
   * (W2-R31) and the comparison of the done step. null: they could not be read; the done step then says nothing
   * about deferred parts and compares with nothing.
   */
  private readonly earlierDiagnostics: PastDiagnostic[] | null;
  /**
   * Training and free sessions: the past results read at start (buildResultHistory), with every segment of this session
   * appended once it is over. null: a diagnostic, or the read failed (results without «обычно» and verdict then).
   */
  private results: Map<string, ResultEntry[]> | null;
  /** The same history as stored rows, with every block of this session appended once stored; null exactly when `results` is (Р18). */
  private past: PastBlocks | null;
  /**
   * Level-moving blocks (movesLevel) of each module in the training and free sessions read at start, for calibration
   * (T-R38); null exactly when `results` is.
   */
  private levelBlocks: ReadonlyMap<ModuleId, number> | null;
  /**
   * A training or free session whose block history could not be read: the window floors from the light level rows
   * (levelFloors, T-R78); null otherwise. Without either read the session does not start (`history_error`).
   */
  private fallbackFloors: WindowFloors | null = null;

  private constructor(
    o: SessionStartOptions,
    scale: number,
    states: Record<ModuleId, ModuleState>,
    ratings: Map<SeriesRatingKey, Rating>,
    earlierDiagnostics: PastDiagnostic[] | null,
    read: HistoryRead | null,
    logic: { states: Record<LogicExerciseId, ExerciseState>; items: LogicItemRow[] } | null,
    mock: MockRead | null,
  ) {
    this.repo = o.repo;
    this.plan = o.plan;
    this.layout = o.layout;
    this.dayKeysDue = o.plan.layout !== undefined && o.plan.layout !== o.layout;
    this.now = o.now;
    this.scale = scale;
    this.queue = new SaveQueue(o.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))));
    this.appVersion = o.appVersion;
    this.rules = sessionRules(o.plan.kind);
    this.states = states;
    this.ratings = ratings;
    this.earlierDiagnostics = earlierDiagnostics;
    this.results = read?.results ?? null;
    this.dayBefore = read?.dayBefore ?? NOTHING_BEFORE;
    this.past = read?.past ?? null;
    this.levelBlocks = read?.levelBlocks ?? null;
    this.otherCard = o.otherCard ?? null;
    this.exerciseStates = logic?.states ?? null;
    this.logicItems = logic?.items ?? mock?.items ?? [];
    this.previousMock = mock?.previous ?? null;
    // No screen shows a lesson «Как решать» in 0.4.0 (U-R38), so Settings.lessonsSeen never grows, and «at most two new
    // lessons a set» would narrow every set for good: every lesson counts as seen until the lessons are shown (U-R52).
    this.lessonsSeen = new Set(LESSON_IDS);
    this.flagged = [...(o.flaggedItems ?? [])];
  }

  /**
   * Creates the session row and shows the first instruction (or `save_error` if the row cannot be written). A training
   * or free session whose block history cannot be read takes its window floors from the light level rows (Р18, T-R78);
   * when those cannot be read either, nothing is written and the step is `history_error`. A session with sets also reads
   * the exercise states and every stored task (§11.4), and a session of «Как на тесте» every stored task and the stored
   * tests (the last one's score); when they cannot be read, the session does not start (it rejects). RangeError for a
   * plan the controller cannot play (checkPlan).
   */
  static async start(o: SessionStartOptions): Promise<SessionController> {
    const scale = o.scale ?? 1;
    if (!(Number.isFinite(scale) && scale > 0)) throw new RangeError(`scale must be a positive number, got ${String(scale)}`);
    const rules = sessionRules(o.plan.kind);
    if (rules.writesDiagnostic && o.plan.diagnosticNumber === undefined) {
      throw new RangeError('a diagnostic plan needs diagnosticNumber');
    }
    checkPlan(o.plan);
    const sets = o.plan.segments.some((s) => s.purpose === 'logic');
    const [states, ratings, earlier, read, logic, mock] = await Promise.all([
      o.repo.getModuleStates(),
      o.repo.getRatings(),
      rules.writesDiagnostic ? SessionController.readOrLog(o.repo, o.now, 'earlier diagnostics', () => SessionController.earlierDiagnostics(o.repo)) : [],
      rules.readsHistory ? SessionController.readOrLog(o.repo, o.now, 'block history', () => SessionController.blockHistory(o.repo, o.plan.kind, o.now())) : null,
      sets ? Promise.all([o.repo.getExerciseStates(), o.repo.listLogicItems()]).then(([s, items]) => ({ states: s, items })) : null,
      o.plan.kind === 'mock' ? Promise.all([o.repo.listLogicItems(), o.repo.listBlocks()]).then(([items, blocks]): MockRead => ({ items, previous: previousMock(blocks) })) : null,
    ]);
    const c = new SessionController(o, scale, states, ratings, earlier, read, logic, mock);
    if (!rules.readsHistory || read !== null || (await c.readLevelFloors())) await c.open();
    else c.current = { kind: 'history_error' };
    return c;
  }

  /**
   * `history_error` (T-R78): reads the block history again, then, if it still fails, the light level rows; with either
   * the session starts as start() would have started it, without both the step stays.
   */
  async retryHistory(): Promise<void> {
    this.take('history_error');
    await this.exclusive(async () => {
      const read = await SessionController.readOrLog(this.repo, this.now, 'block history', () => SessionController.blockHistory(this.repo, this.plan.kind, this.now()));
      if (read !== null) {
        this.results = read.results;
        this.dayBefore = read.dayBefore;
        this.past = read.past;
        this.levelBlocks = read.levelBlocks;
      } else if (!(await this.readLevelFloors())) {
        return;
      }
      await this.open();
    });
  }

  /** Writes the session row, then enters the first segment. */
  private async open(): Promise<void> {
    const row = sessionRow(this.sessionId, this.now().toISOString(), this.plan.kind, this.appVersion, this.plan.phase ?? 'none');
    this.session = row;
    await this.save(
      { what: 'session start', stage: () => 'session_start', onSaved: () => this.enterSegment(0), onAbandon: null },
      [{ label: 'createSession', run: () => this.repo.createSession(row) }],
    );
  }

  /**
   * The fallback window floors (levelFloors) from the light rows of the band modules, the reads saveModuleState makes
   * after every block; false when they cannot be read (logged).
   */
  private async readLevelFloors(): Promise<boolean> {
    const floors = await SessionController.readOrLog(this.repo, this.now, 'block levels', async () => {
      const [sessions, rows] = await Promise.all([this.repo.listSessions(), Promise.all(BAND_MODULES.map((m) => this.repo.listBlockLevels(m)))]);
      return levelFloors(sessions, rows.flat());
    });
    this.fallbackFloors = floors;
    return floors !== null;
  }

  /**
   * A read at session start that must not stop the session: a failure is logged (when the log can be written) and
   * reads as null, so what depends on it is left out (the deferred-parts note, the history line).
   */
  private static async readOrLog<T>(repo: Repository, now: () => Date, what: string, read: () => Promise<T>): Promise<T | null> {
    try {
      return await read();
    } catch (e) {
      try {
        await repo.appendLog(errorLogRow(now().toISOString(), `session: ${what} could not be read`, { error: errorText(e) }));
      } catch {
        // The database is failing already; the read failure simply goes unlogged.
      }
      return null;
    }
  }

  /** The stored diagnostics that parseResults reads, for the done step (deferred parts, comparison). */
  private static async earlierDiagnostics(repo: Repository): Promise<PastDiagnostic[]> {
    return (await repo.listDiagnostics()).flatMap((d) => {
      const metrics = parseResults(d);
      return metrics === null ? [] : [{ number: d.number, at: d.at, metrics }];
    });
  }

  /**
   * The whole block history, read once per training or free session (О11); state writes read only listBlockLevels.
   * It gives the past results (buildResultHistory) and the past blocks, as the commit of a block appends them (T-R19),
   * and the level-moving blocks of each module (T-R38).
   */
  private static async blockHistory(repo: Repository, kind: SessionPlan['kind'], now: Date): Promise<HistoryRead> {
    const [blocks, sessions] = await Promise.all([repo.listBlocks(), repo.listSessions()]);
    const past = pastBlocks([], sessions);
    const levelBlocks = new Map<ModuleId, number>();
    for (const row of blocks) {
      const kind = past.kinds.get(row.sessionId);
      if (kind === undefined) continue;
      appendPast(past, row, kind);
      if (isCountedSession(kind) && movesLevel(row.flags) && isModuleId(row.module)) levelBlocks.set(row.module, (levelBlocks.get(row.module) ?? 0) + 1);
    }
    return { results: ownResults(buildResultHistory(blocks, sessions)), past, levelBlocks, dayBefore: SessionController.dayBefore(blocks, sessions, past, kind, now) };
  }

  /**
   * The sessions of the same card started earlier on this local day (§7.9: the end of a continued card names the whole
   * day, as the home's line does): their results by sessionOutcomes, the function the home uses, in order of play, and
   * the warm-up played in them — dayForm of today's warm-ups on the band of the first one — and the sessions with their
   * blocks (their minutes, U-R52). Nothing for a session of no card, or on a day without such sessions.
   */
  private static dayBefore(blocks: readonly BlockRow[], sessions: readonly SessionRow[], past: PastBlocks, kind: SessionPlan['kind'], now: Date): DayBefore {
    const today = Number.isNaN(now.getTime()) ? null : localDayIso(now.toISOString());
    if (partOf(kind) === null || today === null) return NOTHING_BEFORE;
    const earlier = sessions.filter((x) => x.kind === kind && dayOf(x.startedAt) === today);
    if (earlier.length === 0) return NOTHING_BEFORE;
    const ids = new Set(earlier.map((x) => x.id));
    const warmup = blocks.find((b) => ids.has(b.sessionId) && b.flags.includes('warmup'));
    return {
      outcomes: sessionOutcomes(blocks, sessions, [...ids]),
      warmup: warmup === undefined ? null : warmupToday(warmupDays(past), today, bandIndex(reactionModules.pzmr, warmup.lBefore), true),
      sessions: earlier.map((x) => ({
        startedAt: x.startedAt,
        endedAt: x.endedAt,
        blocks: blocks.filter((b) => b.sessionId === x.id).map((b) => ({ id: b.id, startedAt: b.startedAt })),
      })),
    };
  }

  get step(): Step {
    return this.current;
  }

  /** Blocks thrown away and played again in this session (Esc, focus loss, runner errors, I1 replays), oldest first. */
  get discards(): ReadonlyArray<{ module: ModuleId; reason: RestartReason }> {
    return [...this.discardLog];
  }

  /** Escape may stop the block on screen: always in training and free sessions; in a diagnostic until the task's restart is used (F11). */
  get escAllowed(): boolean {
    return !this.rules.fixedRuns || this.seg === null || !this.seg.escUsed;
  }

  ackInstruction(): void {
    this.take('instruction');
    if (this.set !== null) {
      // The rule of a set (§8.4); its lessons wait for task I4b.
      this.startSet(this.set);
      return;
    }
    const seg = this.segment();
    if (this.next === null) throw new Error('SessionController: instruction without a block');
    seg.lastCore = this.next.rule.core;
    for (const d of this.next.rule.distractors) seg.announced.add(d);
    this.startBlock(this.next.plan);
  }

  /** Leaves the result of an exercise (§7.1) for the next exercise, or the end of the session after the last one. */
  async continueAfterResult(): Promise<void> {
    this.take('result');
    const index = this.set?.index ?? this.segment().index;
    await this.exclusive(() => this.enterSegment(index + 1));
  }

  /**
   * The answers of the set on screen (one per task, in order; RangeError before anything changes for any other): the set
   * is scored and stored as one block (storeSet), then its result (§11.4).
   */
  async submitTaskSet(answers: readonly TaskAnswer[]): Promise<void> {
    const step = this.take('task_set');
    const results = this.scoreSetRepaired(step.items, answers);
    await this.exclusive(() => this.storeSet(results));
  }

  /**
   * scoreSet of answers whose times a screen cannot have measured are repaired first (repairTaskAnswers, U-R44 a): no
   * answer list can make the block unsavable. The repairs, if any, go to the error log as one line.
   */
  private scoreSetRepaired(items: readonly SetItem[], answers: readonly TaskAnswer[]): SetItemResult[] {
    const { answers: fixed, repairs } = repairTaskAnswers(items, answers);
    const results = scoreSet(items, fixed);
    this.logRepairs(repairs);
    return results;
  }

  /** One error-log line for the repairs of one answer list (U-R44 a), so a screen defect stays visible; none without them. */
  private logRepairs(repairs: readonly string[]): void {
    if (repairs.length > 0) this.logLater('session: answers repaired', { sessionId: this.sessionId, repairs });
  }

  /**
   * The answers of the test on screen (§5.3, §5.4: one per task, in order) and the time it took (RangeError before
   * anything changes for answers that are not those of its tasks): the per-task times, the visits and the time used that a
   * screen cannot have measured are repaired (repairMockAnswers, repairUsedMs; one error-log line, U-R44 a, U-R48), its
   * result is scored, the test is stored as one block with its tasks (storeMock), then its result.
   */
  async submitMock(answers: readonly MockAnswer[], usedMs: number): Promise<void> {
    const step = this.take('mock_block');
    const run = this.mockRun();
    const { answers: fixed, repairs } = repairMockAnswers(answers, step.limitMs);
    const used = repairUsedMs(usedMs, fixed, step.limitMs);
    const result = mockResult({ items: step.items, answers: fixed, usedMs: used.usedMs, limitMs: step.limitMs, previous: this.previousMock, at: run.startedAt });
    this.logRepairs(used.repair === null ? repairs : [...repairs, used.repair]);
    await this.exclusive(() => this.storeMock(run, result));
  }

  /** Leaves the result of «Как на тесте» (§5.5): the session ends (§11.4: `done` without a card). */
  async continueAfterMockResult(): Promise<void> {
    this.take('mock_result');
    const { index } = this.mockRun();
    await this.exclusive(() => this.enterSegment(index + 1));
  }

  /**
   * «Задание с ошибкой?» (§3.9, §11.4): the task joins the flagged ones of this session at once (the next sets leave it
   * out) and is added to the setting flaggedItems with the date and the version of the app. A task flagged already —
   * by kind and seed (flagKey) — is not added again; flags sent at once are written one after another, over what is
   * stored. Neither the history nor a rating changes. A write that fails is logged and rejects, so the screen keeps its
   * link and the learner can try again.
   */
  async flagItem(ref: MistakeView['flagRef']): Promise<void> {
    const item: FlaggedItem = { ...ref, at: this.now().toISOString(), appVersion: this.appVersion };
    const key = flagKey(ref);
    if (!this.flagged.some((f) => flagKey(f) === key)) this.flagged.push(item);
    const write = this.flagWrites.then(async () => {
      const { flaggedItems } = await this.repo.getSettings();
      if (flaggedItems.some((f) => flagKey(f) === key)) return;
      await this.repo.saveSettings({ flaggedItems: [...flaggedItems, item] });
    });
    this.flagWrites = write.catch(() => undefined);
    try {
      await write;
    } catch (e) {
      this.logLater('session: a flagged task could not be saved', { pattern: ref.pattern, seed: ref.seed, error: errorText(e) });
      throw e;
    }
  }

  /** Leaves the rest between two parts (§7.8) for the next part. */
  async continueAfterRest(): Promise<void> {
    this.take('rest');
    await this.exclusive(() => {
      if (this.next === null) throw new Error('SessionController: a rest without a part after it');
      this.startBlock(this.next.plan);
      return Promise.resolve();
    });
  }

  async submitReaction(tl: BlockTimeline): Promise<void> {
    const step = this.take('reaction_block');
    await this.exclusive(async () => {
      const { module, L } = step;
      const scored = scoreReaction(step.specs, tl);
      if (scored === null) {
        // Nothing scored (cannot happen with real blocks): no write, play it again.
        this.restartBlock(module, 'error');
        return;
      }
      const { results, summary, hitRts, conditions } = scored;
      const seg = this.segment();
      if (this.rules.fixedRuns && summary.timingUnreliable && !seg.unreliableReplayed) {
        // A diagnostic value from a block with dropped frames is replayed once; a second one is kept and marked.
        seg.unreliableReplayed = true;
        this.restartBlock(module, 'timing_unreliable', { kind: 'notice', module, text: UNRELIABLE_REPLAY_NOTICE });
        return;
      }
      const stability = stabilityOf(step.specs, results);
      const run = this.runMetrics(module, results);
      await this.completeBlock({
        module,
        L,
        score: summary.penalizedScore,
        level: {
          cvAll: stability.cvAll,
          lapses: stability.lapses,
          lapseLimit: stability.lapseLimit,
          cvMax: reactionModules[module].cvMax,
          timingUnreliable: summary.timingUnreliable,
        },
        hitRts,
        summary: {
          ...summary,
          cleanHitRts: hitRts.map(tenthMs),
          frameMs: tl.frameMs ?? null,
          conditions,
          ...(tl.audioPlayed === undefined ? {} : { audioPlayed: tl.audioPlayed }),
          ...(run === null ? {} : { testFormat: run }),
        },
        rows: (blockId) => ({ trials: trialRows(blockId, step.specs, tl, results), items: [] }),
        onCommit: () => {
          if (this.rules.writesDiagnostic) this.diagParts.push({ module, summary, conditions, hitRts });
        },
      });
    });
  }

  async submitTable(run: TableRun): Promise<void> {
    const step = this.take('table_block');
    if (run.task !== step.task) throw new RangeError(`submitTable: run task ${run.task}, block task ${step.task}`);
    if (run.timeLimitMs !== step.params.timeLimitMs) {
      throw new RangeError(
        `submitTable: run time limit ${String(run.timeLimitMs)} ms, block time limit ${String(step.params.timeLimitMs)} ms`,
      );
    }
    await this.exclusive(async () => {
      const { module } = step;
      const result = scoreTableRun(run);
      const runIndex = this.segment().blocksDone;
      await this.completeBlock({
        module,
        L: step.L,
        score: result.score,
        level: NO_STABILITY_RULE,
        hitRts: [],
        summary: { ...result, task: run.task, startTs: run.startTs, clicks: run.clicks },
        rows: () => ({ trials: [], items: [] }),
        onCommit: () => {
          if (this.rules.writesDiagnostic && module === 'gorbov') {
            this.diagParts.push({ module, run: runIndex, seconds: result.timeMs === null ? null : result.timeMs / 1000 });
          }
        },
      });
    });
  }

  async submitNumSeries(answers: readonly SeriesAnswer[]): Promise<void> {
    const step = this.take('numseries_block');
    const outcomes = scoreSeries(step, answers);
    await this.exclusive(() => this.completeSeries(outcomes));
  }

  /**
   * The number-series block of a check from its scored items: the summary keeps each item (`skipped: true` on the skipped
   * ones, F11), the check its form and count. A check moves no rating (elsewhere series are a set, applySet).
   */
  private async completeSeries(outcomes: readonly SeriesOutcome[]): Promise<void> {
    const successes = outcomes.filter((o) => o.success).length;
    const total = outcomes.length;
    const at = this.now().toISOString();
    // The form a diagnostic played (T-R73), taken before the block is stored: storing it resets the attempt.
    const form = this.rules.fixedRuns ? this.seriesFormAt(this.segment().attempt) : null;
    const items = outcomes.map((o) => ({
      itemId: o.item.id,
      answer: o.item.answer,
      given: o.answer.given,
      timeMs: o.answer.timeMs,
      ...(o.answer.skipped === true ? { skipped: true } : {}),
    }));
    await this.completeBlock({
      module: 'numseries',
      L: 0,
      score: successes / total,
      level: null,
      hitRts: [],
      summary: { correct: successes, total, items },
      rows: (blockId) => ({ trials: [], items: logicItemRows(blockId, outcomes, at) }),
      onCommit: () => {
        if (form !== null) this.diagParts.push({ module: 'numseries', correct: successes, total, form });
      },
    });
  }

  /**
   * One answer per trial, in order; the span protocol (diagnostics) ends early when it stops (checkMemoryAnswers).
   * A fixed block's s is its partial score, the positions right over the positions of all its rows (F13), and its summary
   * keeps the mode, the row length, the card's showing and sound, the exact rows, the positions right, s and every
   * answer. A card with sound that never played (`audioPlayed` false: no unlock, a blocked device) is stored as a card
   * without sound (`sound` false), which the result names as reaction blocks without their sound (T-R67, flag 9 §7.7). The span protocol is that of
   * 0.2.0: s = exact rows / rows shown, and its span goes to the diagnostic results. The level moves by nextLevel with no
   * stability rule (no RTs).
   */
  async submitMemory(answers: readonly MemoryAnswer[], audioPlayed?: boolean): Promise<void> {
    const step = this.take('memory_block');
    checkMemoryAnswers(step, answers);
    const { trials, params, mode, protocol } = step;
    await this.exclusive(async () => {
      const { exact, positionsCorrect, partial } = scoreMemoryBlock(trials, answers);
      const n = answers.length;
      if (protocol === 'span') {
        const span = memorySpan(trials, answers);
        await this.completeBlock({
          module: 'memory',
          L: step.L,
          score: exact / n,
          level: NO_STABILITY_RULE,
          hitRts: [],
          summary: { protocol, mode, exact, span, answers },
          rows: () => ({ trials: [], items: [] }),
          onCommit: () => {
            if (this.rules.writesDiagnostic) this.diagParts.push({ module: 'memory', span });
          },
        });
        return;
      }
      const { length, exposureMs } = params;
      const silent = params.sound && audioPlayed === false;
      const sound = params.sound && !silent;
      await this.completeBlock({
        module: 'memory',
        L: step.L,
        score: partial,
        level: NO_STABILITY_RULE,
        hitRts: [],
        summary: { mode, length, exposureMs, sound, exact, positionsCorrect, partial, answers },
        rows: () => ({ trials: [], items: [] }),
      });
    });
  }

  /** Leaves the lesson (F13) for the instruction it came before. */
  ackLesson(): void {
    this.take('lesson');
    const next = this.afterLesson;
    if (next === null) throw new Error('SessionController: a lesson without an instruction after it');
    this.afterLesson = null;
    this.current = next;
  }

  /** Starts the replay announced by the `notice` step. */
  ackNotice(): void {
    this.take('notice');
    this.startBlock(this.block().plan);
  }

  /**
   * Stops the block on screen, `progress` of it done (the share its screen reports, F11):
   * - training and free sessions: Esc after DISCARD_FREE_SHARE stores the block as s = 0 (countDiscard) and the next
   *   block follows; an earlier Esc, a focus loss or a drawing error restarts it for free, and the next stored block of
   *   the segment records the restart (summaryJson.restarts);
   * - diagnostics: restartDiagnostic.
   * - a set (§8.7): discardSet, whatever the reason and the share.
   * `answered`: number series and sets, the answers given so far (the first items of the block, in order).
   */
  async discardBlock(
    reason: DiscardReason,
    progress: number,
    answered: readonly SeriesAnswer[] | readonly TaskAnswer[] = [],
  ): Promise<DiscardOutcome> {
    if (this.busy) throw new Error('SessionController: another action is in progress');
    const step = this.current;
    if (!(progress >= 0 && progress <= 1)) throw new RangeError(`discardBlock: progress must be within [0, 1], got ${String(progress)}`);
    if (step.kind === 'task_set') return this.discardSet(step, taskAnswersOf(answered));
    if (!isBlockStep(step)) throw new Error(`SessionController: expected a block step, current step is ${step.kind}`);
    checkSeriesAnswers(answered);
    const module = moduleOfBlock(step);
    if (this.rules.fixedRuns) return this.restartDiagnostic(module, reason, progress);
    if (reason !== 'user' || progress <= DISCARD_FREE_SHARE + SHARE_EPS) {
      this.segment().restarts.push({ reason, progress });
      this.restartBlock(module, reason);
      return { kind: 'restarted' };
    }
    // Number series are a block of a check only (checkPlan), whose Esc restarts them (restartDiagnostic).
    if (step.kind === 'numseries_block') throw new Error('SessionController: number series outside a check');
    return this.countDiscard(step, progress);
  }

  /**
   * stop: the segment ends here, before its planned parts (§6.4), with its result of the parts played («Сыграно частей»);
   * otherwise the next part follows (its instruction when the rule changed: the question replaces the rest, not the
   * rule) and the later parts are `fatigued`.
   */
  async answerFatigue(stop: boolean): Promise<void> {
    const step = this.take('fatigue_prompt');
    await this.exclusive(async () => {
      const seg = this.segment();
      if (!stop) {
        this.fatigueContinued.add(step.module);
        this.presentNext('start');
        return;
      }
      seg.stopped = true;
      await this.leaveSegment();
    });
  }

  /** Repeats the writes that have not succeeded yet (3 attempts again). */
  async retrySave(): Promise<void> {
    this.take('save_error');
    await this.exclusive(async () => {
      await this.settle(await this.queue.flush());
    });
  }

  /**
   * Gives up on the writes behind `save_error` and moves on (Ruling R27). A block that never reached the
   * database leaves no trace: the level stays, the next block or segment follows. If only the cache writes
   * failed, the stored block keeps its effect. The drop goes to the log when the log can be written.
   */
  async abandonPending(): Promise<void> {
    this.take('save_error');
    const ctx = this.saveContext();
    const { onAbandon } = ctx;
    if (onAbandon === null) throw new Error(`SessionController: the ${ctx.what} write cannot be skipped`);
    await this.exclusive(async () => {
      const dropped = this.queue.drop();
      this.saving = null;
      const detail = { sessionId: this.sessionId, dropped, error: errorText(ctx.error) };
      try {
        await this.repo.appendLog(errorLogRow(this.now().toISOString(), `session: unsaved ${ctx.what} skipped`, detail));
      } catch {
        // The database is failing already; the drop simply goes unlogged.
      }
      await onAbandon();
    });
  }

  /**
   * A training or free block counted as s = 0 after Esc (F11): its level moves by nextLevel(L, s = 0) when the block
   * moves the level at all, and it is stored without trials. (Number series play only in a check, whose Esc restarts.)
   */
  private async countDiscard(step: Exclude<BlockStep, StepOf<'numseries_block'>>, progress: number): Promise<DiscardOutcome> {
    const lBefore = step.L;
    let lAfter = lBefore;
    await this.exclusive(async () => {
      lAfter = await this.completeBlock({
        module: moduleOfBlock(step),
        L: lBefore,
        score: 0,
        level: NO_STABILITY_RULE,
        hitRts: [],
        summary: {},
        rows: () => ({ trials: [], items: [] }),
        discardedAt: progress,
      });
    });
    return { kind: 'counted', progress, lBefore, lAfter, levelMoves: lAfter !== lBefore };
  }

  /**
   * A diagnostic (F11): the first Esc of a task restarts it after the notice and uses up its restart, a second one is
   * refused (nothing changes); a focus loss or a drawing error restarts it without using it up. Restarts by Esc and
   * after a focus loss are counted for resultsJson.restarts; every restart is also recorded in the next stored block.
   */
  private restartDiagnostic(module: ModuleId, reason: DiscardReason, progress: number): DiscardOutcome {
    const seg = this.segment();
    if (reason === 'user' && seg.escUsed) return { kind: 'refused' };
    seg.restarts.push({ reason, progress });
    if (reason !== 'error') {
      const counts = (this.diagRestarts[module] ??= { user: 0, focus: 0 });
      if (reason === 'user') counts.user++;
      else counts.focus++;
    }
    if (reason !== 'user') {
      this.restartBlock(module, reason);
      return { kind: 'restarted' };
    }
    seg.escUsed = true;
    this.restartBlock(module, reason, { kind: 'notice', module, text: DIAGNOSTIC_RESTART_NOTICE });
    return { kind: 'restarted' };
  }

  // ---------- flow ----------

  private async enterSegment(index: number): Promise<void> {
    this.next = null;
    this.active = null;
    this.set = null;
    this.mock = null;
    const segment = this.plan.segments[index];
    if (segment === undefined) {
      this.seg = null;
      await this.finish();
      return;
    }
    if (!isModuleSegment(segment)) {
      // A set of «Счёт и логика» or «Как на тесте»: their own branches (§11.4); checkPlan let no other segment through.
      this.seg = null;
      if (segment.purpose === 'mock') this.enterMock(index);
      else this.enterSet(index, segment);
      return;
    }
    const { L, startDrop } = this.segmentLevel(segment);
    const memoryFrom = this.memoryStart();
    this.seg = {
      index,
      segment,
      L,
      startDrop,
      parts: plannedParts(segment, planBlock(segment, L, 0, this.planContext({ index, segment, memoryFrom })), this.scale),
      memoryFrom,
      blocksDone: 0,
      stopped: false,
      levelBlockStored: false,
      readaptPending: true,
      setupBefore: this.rules.readsHistory && this.past !== null && isReactionModule(segment.module) ? lastSetup(this.past, segment.module) : null,
      attempt: 0,
      unreliableReplayed: false,
      lastCore: null,
      announced: new Set(),
      lastLine: null,
      rows: [],
      restarts: [],
      escUsed: false,
      tableSeed: null,
    };
    this.presentNext('start');
  }

  /** The level the segment starts at, and whether it is the start drop of startLevel (T-R36). */
  private segmentLevel(segment: ModuleSegment): { L: number; startDrop: boolean } {
    const { module } = segment;
    const at = (L: number): { L: number; startDrop: boolean } => ({ L, startDrop: false });
    if (this.rules.fixedRuns) return at(segment.fixedL ?? 0);
    // The finisher takes a module that is not in the plan: no level in this session yet (§6.3). A band module's plays
    // L_saved with the next band's load (F3); РДО, the tables and memory play L_saved + OVERLOAD_LEVEL_STEP.
    if (segment.overload === 'finisher') {
      const { lSaved } = this.states[module];
      return at(isBandModule(module) ? lSaved : lSaved + OVERLOAD_LEVEL_STEP);
    }
    // The warm-up plays one fixed level and leaves the module's level in the session alone (F5); a test-format run
    // plays L_saved, which it stores as both levels of its block (F4).
    if (segment.purpose === 'warmup') return at(warmupLevel(this.states[module].lSaved));
    if (segment.purpose === 'test_format') return at(this.states[module].lSaved);
    const current = this.levels.get(module);
    if (current !== undefined) return at(current);
    const st = this.states[module];
    const today = this.now().toISOString();
    return { L: startLevel(st.lSaved, daysBetween(st.lastTrainedAt ?? today, today)), startDrop: true };
  }

  /**
   * After a part: the segment's end after its last part (leaveSegment); else the screen between parts — the fatigue
   * question when it is due, then presentNext (the rest or the rule, a diagnostic's too, §11.4).
   */
  private async advance(): Promise<void> {
    const seg = this.segment();
    if (!this.anotherBlock(seg)) {
      await this.leaveSegment();
      return;
    }
    const module = seg.segment.module;
    if (this.fatigueDetected.has(module) && !this.fatiguePrompted.has(module)) {
      this.fatiguePrompted.add(module);
      this.current = { kind: 'fatigue_prompt', module };
      return;
    }
    this.presentNext('rest');
  }

  /**
   * The end of a segment: its result (§7.1), else straight to the next segment — after the warm-up, whose numbers wait
   * for the next result and the end of the card (§7.2, §7.9), in a diagnostic (§7.10) and after a segment that stored
   * nothing (every write skipped).
   */
  private async leaveSegment(): Promise<void> {
    const seg = this.segment();
    const result = this.resultOf(seg);
    this.appendResults(seg.rows);
    if (result === null) {
      await this.enterSegment(seg.index + 1);
      return;
    }
    const last = this.plan.kind === 'free' && seg.index === this.plan.segments.length - 1;
    this.current = { kind: 'result', exercise: result.exercise, view: resultCard(result, this.now()), last };
  }

  /**
   * The segment's result: exerciseOutcome of the rows it stored (U-R12) against the results before it (null: they could
   * not be read — no «обычно», no verdict), with the parts planned and played and, for the first result after the
   * warm-up, today's warm-up. null for the warm-up (its numbers are kept), a diagnostic and a segment without a row.
   */
  private resultOf(seg: SegmentRun): ExerciseOutcome | null {
    if (!this.rules.resultPerExercise || seg.rows.length === 0) return null;
    if (seg.segment.purpose === 'warmup') {
      this.warmup = this.warmupOf(seg.rows);
      this.warmupFor = this.warmup.today;
      return null;
    }
    const outcome = exerciseOutcome({ blocks: seg.rows, items: [] /* a set comes with task I2a2 */, history: this.results, now: this.now(), planned: seg.parts, warmup: this.warmupFor });
    const result = withPartsPlayed(outcome, seg.blocksDone, seg.parts);
    this.warmupFor = null;
    this.outcomes.push(result);
    return result;
  }

  /**
   * «Форма дня» of the warm-up just over (F5): dayForm of the warm-ups of the history and of this session on the local
   * day and band of its first part; without the history (Р18), of this session's warm-ups alone, without a verdict.
   */
  private warmupOf(rows: readonly BlockRow[]): CardWarmup {
    const first = rows[0] as BlockRow;
    const past = this.past ?? pastBlocks(rows, [{ id: this.sessionId, kind: this.plan.kind }]);
    return warmupToday(warmupDays(past), localDayIso(first.startedAt), bandIndex(reactionModules.pzmr, first.lBefore), this.past !== null);
  }

  /** A segment's results join the past results once it is over: the next result compares with them (§11.4). */
  private appendResults(rows: readonly BlockRow[]): void {
    if (this.results === null || this.session === null || rows.length === 0) return;
    for (const [key, entries] of buildResultHistory(rows, [this.session])) this.results.set(key, [...(this.results.get(key) ?? []), ...entries]);
  }

  /**
   * What planBlock needs to know about the session and the segment. The window floors come from the history read at
   * start and the blocks stored since (F3); a diagnostic has none, nor a test-format run (F4); a session whose history
   * could not be read takes the fallback floors of the light rows (Р18, T-R78). The mark rate is the plan's (F15);
   * planBlock keeps it to the blocks with marks.
   * The РДО speed cycle goes on from the same history (T-R61); without it a segment plays its own order.
   */
  private planContext(seg: Pick<SegmentRun, 'index' | 'segment' | 'memoryFrom'>): PlanContext {
    const floored = !this.rules.fixedRuns && seg.segment.purpose !== 'test_format';
    return {
      layout: this.blockLayout(seg.segment),
      scale: this.scale,
      diagnostic: this.rules.fixedRuns,
      planSeed: this.plan.seed,
      segmentIndex: seg.index,
      floors: !floored ? null : this.past !== null ? floorsFrom(this.past) : this.fallbackFloors,
      feedback: this.plan.feedback ?? 'none',
      rdoCount: this.rules.readsHistory && this.past !== null ? rdoCycleCount(this.past) : null,
      memoryFrom: seg.memoryFrom,
    };
  }

  /**
   * Where the memory cycle goes on (U-R27): the mode after the last one played in a training or free session — the
   * history read at start and the blocks of this session stored since, as the РДО speed cycle (T-R61). Digits without
   * one, without the history (Р18) and in a diagnostic, which plays its own span protocol.
   */
  private memoryStart(): MemoryMode {
    const last = this.rules.readsHistory && this.past !== null ? lastMemoryMode(this.past) : null;
    return last === null ? 'digits' : nextMemoryMode(last);
  }

  /**
   * The layout a block of `segment` plays (F9): the user's own in a diagnostic, a test-format run and a warm-up (the
   * form of the day compares warm-ups day to day, T-R65), else the plan's layout of the day (the user's own when the
   * plan names none).
   */
  private blockLayout(segment: Segment): LayoutId {
    if (this.rules.fixedRuns || segment.purpose === 'test_format' || segment.purpose === 'warmup') return this.layout;
    return this.plan.layout ?? this.layout;
  }

  /**
   * The next part: its instruction when the segment starts, its core rule changed or it brings a distractor not announced
   * in this run yet (ruleDue, §8.4, U-R26, U-R33), with «Часть k из n» between parts; otherwise, between two parts
   * (`rest`), the rest step, or the part itself (`start`: the first part, after the fatigue question). The first
   * instruction of a reaction block on the layout of the day, when that is not the user's own, has the badge «Сегодня
   * кнопки: …» (F9); tables, memory and number series do not use the layout (T-R65). The badge is no change of rules.
   * Before the first 3×3 card ever the strategy lesson comes, then the card's instruction (F13).
   */
  private presentNext(between: 'rest' | 'start'): void {
    const seg = this.segment();
    const layout = this.blockLayout(seg.segment);
    const plan = planBlock(seg.segment, seg.L, seg.blocksDone, this.planContext(seg));
    const { segment, blocksDone, parts } = seg;
    const dayLayout = this.dayKeysDue && plan.kind === 'reaction' && layout !== this.layout ? layout : null;
    const view = instructionView(plan, layout, {
      dayLayout,
      part: blocksDone === 0 ? null : { k: blocksDone + 1, n: parts },
      parts,
      // The minutes of the plan, without the e2e scale (§6.4); a long series is one part whatever its budget (F4).
      minutes: segment.budgetMs > 0 && segment.purpose !== 'test_format' ? segment.budgetMs / MS_PER_MINUTE : null,
      warmup: segment.purpose === 'warmup',
    });
    const rule = partRule(plan, layout);
    this.next = { plan, rule };
    const lesson = this.lessonDue(plan);
    if (lesson || ruleDue({ core: seg.lastCore, announced: seg.announced }, rule)) {
      if (dayLayout !== null) this.dayKeysDue = false;
      const step: StepOf<'instruction'> = { kind: 'instruction', view };
      if (lesson) {
        this.lessonShown = true;
        this.afterLesson = step;
        this.current = { kind: 'lesson', lines: CARD_LESSON };
      } else {
        this.current = step;
      }
    } else if (between === 'rest') {
      this.current = { kind: 'rest', module: segment.module, part: blocksDone + 1, of: parts, line: seg.lastLine };
    } else {
      this.startBlock(plan);
    }
  }

  /**
   * The strategy lesson comes before a training or free 3×3 card block when the history has none (hasPlayedMode, F13)
   * and the lesson was not shown in this session; never without the history (Р18).
   */
  private lessonDue(plan: BlockPlan): boolean {
    if (plan.kind !== 'memory' || plan.mode !== 'card3x3' || this.lessonShown) return false;
    return this.past !== null && !hasPlayedMode(this.past, 'card3x3');
  }

  /** Another part follows until the segment's planned parts are played (§6.4), unless the fatigue question stopped it. */
  private anotherBlock(seg: SegmentRun): boolean {
    return !seg.stopped && seg.blocksDone < seg.parts;
  }

  /** The session end: the diagnostic row for a diagnostic (sessionRules), then the end of the session row. */
  private async finish(): Promise<void> {
    const writes: Write[] = [];
    let diagnostic: DiagnosticResults | null = null;
    if (this.rules.writesDiagnostic) {
      const results = diagnosticResults(this.diagParts, this.diagRestarts);
      diagnostic = results;
      const row = {
        id: uuidv4(),
        sessionId: this.sessionId,
        number: this.diagnosticNumber(),
        at: this.now().toISOString(),
        resultsJson: JSON.stringify(results),
      };
      writes.push({ label: 'addDiagnostic', run: () => this.repo.addDiagnostic(row) });
    }
    writes.push(this.finishWrite());
    const done = (): void => {
      this.done(diagnostic);
    };
    await this.save({ what: 'session end', stage: () => 'session_end', onSaved: done, onAbandon: done }, writes);
  }

  private finishWrite(): Write {
    const endedAt = this.now().toISOString();
    this.endedAt = endedAt;
    return { label: 'finishSession', run: () => this.repo.finishSession(this.sessionId, endedAt) };
  }

  /**
   * The end: a diagnostic's results as in 0.3.0 (until task U7); the end of a card of the day (§7.9) from the results of
   * its segments and its warm-up; nothing for a free session, which left from its last result.
   */
  private done(diagnostic: DiagnosticResults | null): void {
    this.current = { kind: 'done', sessionId: this.sessionId, view: this.doneView(diagnostic) };
  }

  private doneView(diagnostic: DiagnosticResults | null): DoneView {
    if (diagnostic !== null) {
      let seriesTotal: number | null = null;
      for (const p of this.diagParts) if (p.module === 'numseries') seriesTotal = p.total;
      const earlier = this.earlierDiagnostics;
      let indexDeferred = false;
      let comparison: DiagnosticComparison | null = null;
      if (earlier !== null) {
        const latest = readinessOfLatest(earlier.map((e) => e.metrics), diagnostic);
        indexDeferred = latest.deferred;
        comparison = compareWithPrevious(earlier, latest.overall, this.diagnosticNumber());
      }
      return { kind: 'check', legacy: { diagnostic, seriesTotal, indexDeferred, comparison, layout: this.layout } };
    }
    const part = partOf(this.plan.kind);
    if (part === null) return { kind: 'none' };
    const startedAt = this.session?.startedAt ?? this.now().toISOString();
    const endedAt = this.endedAt ?? this.now().toISOString();
    // A continued card names the whole day (§7.9): the results and the warm-up of its earlier sessions first, their
    // minutes with this session's (U-R52).
    const outcomes = [...this.dayBefore.outcomes, ...this.outcomes];
    const warmup = this.warmup ?? this.dayBefore.warmup;
    const earlier = earlierMs(this.dayBefore.sessions, this.logicItems);
    const model = cardDone({ part, outcomes, warmup, startedAt, endedAt, earlierMs: earlier, otherCard: this.otherCard });
    return { kind: 'card', view: cardDoneView(model) };
  }

  // ---------- sets of «Счёт и логика» ----------

  /**
   * A set segment (§6.2, §11.4): its rule (instructionView of the set, «20 заданий»), then the set. No lesson comes before
   * it yet (task I4b). The size is segment.items, SET_SIZE of the exercise without it, scaledCount of it under the e2e
   * scale but never more than it.
   */
  private enterSet(index: number, segment: Segment): void {
    const exercise = segment.module;
    if (!isLogicExerciseId(exercise)) throw new RangeError(`SessionController: ${exercise} has no sets`);
    const items = segment.items ?? SET_SIZE[exercise];
    // Never more tasks than the segment holds: the rest of a set left by Esc is exactly that rest (U-R47 b).
    const size = Math.min(items, scaledCount(items, this.scale));
    this.set = { index, exercise, size, done: 0, blocksDone: 0, attempt: 0, rows: [], results: [], shown: [], current: null };
    const plan: BlockPlan = { kind: 'taskset', exercise, size };
    this.current = { kind: 'instruction', view: instructionView(plan, this.layout, { dayLayout: null, part: null, parts: 1, minutes: null }) };
  }

  /**
   * The next block of the set segment: buildSet of the tasks left (size − done), with the exercise state and the series
   * ratings of now, every stored task and the kind of its session, the lessons seen, the flagged tasks, today and the
   * session's own seed of the segment, block and attempt (setBlockSeed, U-R36 b); the bank records of the tasks dropped
   * by an Esc are left out. «Задание {from} из {of}» numbers on across the blocks of the segment.
   */
  private startSet(run: SetRun): void {
    const now = this.now().toISOString();
    const ctx: SetContext = {
      exercise: run.exercise,
      size: run.size - run.done,
      state: this.exerciseStateOf(run.exercise),
      ratings: this.ratings,
      history: [...this.logicItems],
      sessionKinds: this.blockKinds(),
      lessonsSeen: this.lessonsSeen,
      flagged: [...this.flagged],
      today: localDayNumber(now),
      blockSeed: setBlockSeed(this.plan.seed, this.sessionId, run.index, run.blocksDone, run.attempt),
      shown: [...run.shown],
      profile: this.plan.profile ?? 'desktop',
    };
    const { items, structTarget } = buildSet(ctx);
    run.current = { ctx, items, structTarget };
    const plan: BlockPlan = { kind: 'taskset', exercise: run.exercise, size: ctx.size };
    this.active = { plan, startedAt: now, paramsJson: JSON.stringify(setParams(ctx, items, structTarget)) };
    this.current = { kind: 'task_set', exercise: run.exercise, items, from: run.done + 1, of: run.size };
  }

  /**
   * Esc in a set (§8.7, decision 31), `answered` the answers to its first tasks: the task on screen is dropped — it does
   * not count, and its bank record is left out of the rest of the segment (its review chain stays due). Without an answer nothing is stored and the set
   * starts again with a new seed (`set_restarted`); with answers they are stored as an ordinary block of the segment
   * (storeSet, no flag, no penalty) and the rest of the segment comes in a new block (`set_saved`). RangeError, before
   * anything changes, for answers that are not those of the set's first tasks.
   */
  private async discardSet(step: StepOf<'task_set'>, answered: readonly TaskAnswer[]): Promise<DiscardOutcome> {
    const run = this.setRun();
    const solved = answered.length;
    if (solved > step.items.length) throw new RangeError(`discardBlock: ${String(solved)} answers for a set of ${String(step.items.length)} tasks`);
    const results = this.scoreSetRepaired(step.items.slice(0, solved), answered);
    const onScreen = step.items[solved];
    if (onScreen !== undefined) {
      const { pattern, seed, targetD } = onScreen.task;
      run.shown.push({ pattern, seed, targetD, at: this.now().toISOString() });
    }
    if (solved === 0) {
      run.attempt++;
      this.startSet(run);
      return { kind: 'set_restarted' };
    }
    const left = run.size - run.done - solved;
    await this.exclusive(() => this.storeSet(results));
    return { kind: 'set_saved', solved, left };
  }

  /**
   * One block of a set (§11.4, §10.3): its rows (setRows), the state of the exercise after it — applySet over those rows,
   * the one rule of the rating and the pace (Р11) — and its summary; score = correct / tasks, both levels 0, no flags.
   * Writes, in one queue: addBlock with its tasks, then the exercise cache (saveExerciseStates) and, for number series,
   * the ratings (saveRatings); never a module state nor a check row. The in-memory effects (the segment's rows and tasks,
   * the state, the ratings, the history of tasks) apply right after addBlock succeeds; a block given up on counts as
   * played (its tasks are not played again) and leaves no other trace. Then the rest of the segment, or its result.
   */
  private async storeSet(results: readonly SetItemResult[]): Promise<void> {
    const run = this.setRun();
    const active = this.block();
    const current = run.current;
    if (current === null) throw new Error('SessionController: no set is on screen');
    const { exercise } = run;
    const id = uuidv4();
    const items = setRows(id, results, this.now().toISOString());
    const before = this.exerciseStateOf(exercise);
    const applied = applySet(before, this.ratings, { blockId: id, exercise, startedAt: active.startedAt }, setDeriveItems(id, exercise, items));
    const states = { ...this.exerciseStatesOrThrow(), [exercise]: applied.state };
    const ratings = exercise === 'numseries' ? new Map(applied.seriesRatings) : null;
    const correct = results.filter((r) => r.correct).length;
    // paramsJson of the tasks stored: after an Esc, the solved ones.
    const paramsJson = JSON.stringify(setParams(current.ctx, results.map((r) => r.item), current.structTarget));
    const summaryJson = JSON.stringify(setSummary(results, before, applied.state));
    const row = blockRow(id, this.sessionId, { module: exercise, lBefore: 0, lAfter: 0, score: correct / results.length, flags: [] }, { startedAt: active.startedAt, paramsJson }, summaryJson);
    // The tasks of this block were shown from «задание {done + 1}» (startSet).
    const offset = run.done;
    const played = (): void => {
      run.done += results.length;
      run.blocksDone++;
      run.attempt = 0;
      run.current = null;
      this.active = null;
    };

    let committed = false;
    let addTried = false;
    const writes: Write[] = [
      {
        label: 'addBlock',
        run: async () => {
          // A failed reply may come after the commit: a retry first checks whether the block is already there (M8).
          if (addTried && (await this.repo.hasBlock(id))) return;
          addTried = true;
          await this.repo.addBlock(row, [], items);
        },
      },
      {
        label: 'commit',
        run: () => {
          if (committed) return Promise.resolve();
          committed = true;
          run.rows.push(row);
          // Numbered as shown («Задание {from + k}»): a part whose write was skipped moves `done` on but adds no results (I4a).
          run.results.push(...results.map((r, k): SetItemResult => ({ ...r, number: offset + k + 1 })));
          played();
          this.exerciseStates = states;
          if (ratings !== null) this.ratings = ratings;
          this.logicItems.push(...items);
          this.ownBlocks.set(id, this.plan.kind);
          if (this.past !== null) appendPast(this.past, row, this.plan.kind);
          return Promise.resolve();
        },
      },
      { label: 'saveExerciseStates', run: () => this.repo.saveExerciseStates(states) },
      ...(ratings === null ? [] : [{ label: 'saveRatings', run: () => this.repo.saveRatings(ratings) }]),
    ];
    await this.save(
      {
        what: `${exercise} set`,
        stage: () => (committed ? 'block_cache' : 'block'),
        onSaved: () => this.afterSet(run),
        onAbandon: () => {
          if (!committed) played();
          return this.afterSet(run);
        },
      },
      writes,
    );
  }

  /** After a block of a set: the next block while tasks are left (the segment plays blocks until `size` are stored), else the result. */
  private async afterSet(run: SetRun): Promise<void> {
    if (run.done < run.size) this.startSet(run);
    else await this.leaveSet(run);
  }

  /**
   * The end of a set segment: its result — exerciseOutcome of its stored blocks with their scored tasks (the mistakes,
   * U-R35) against the past results — then the results join them; straight to the next segment when nothing was stored.
   */
  private async leaveSet(run: SetRun): Promise<void> {
    if (run.rows.length === 0) {
      await this.enterSegment(run.index + 1);
      return;
    }
    const result = exerciseOutcome({ blocks: run.rows, items: run.results, history: this.results, now: this.now() });
    this.appendResults(run.rows);
    this.outcomes.push(result);
    const last = this.plan.kind === 'free' && run.index === this.plan.segments.length - 1;
    this.current = { kind: 'result', exercise: result.exercise, view: resultCard(result, this.now()), last };
  }

  /** The kind of the session of every block known: the history read at start (with this session's blocks) and this session's sets. */
  private blockKinds(): Map<string, SessionKind> {
    const kinds = new Map<string, SessionKind>();
    const past = this.past;
    if (past !== null) {
      for (const b of past.blocks) {
        const kind = past.kinds.get(b.sessionId);
        if (kind !== undefined) kinds.set(b.id, kind);
      }
    }
    for (const [id, kind] of this.ownBlocks) kinds.set(id, kind);
    return kinds;
  }

  private exerciseStatesOrThrow(): Record<LogicExerciseId, ExerciseState> {
    if (this.exerciseStates === null) throw new Error('SessionController: the exercise states were not read (a session without sets)');
    return this.exerciseStates;
  }

  private exerciseStateOf(exercise: LogicExerciseId): ExerciseState {
    return this.exerciseStatesOrThrow()[exercise];
  }

  private setRun(): SetRun {
    if (this.set === null) throw new Error('SessionController: no set segment is running');
    return this.set;
  }

  // ---------- «Как на тесте» ----------

  /**
   * The test (§5.2, §5.3): buildMock of the plan's seed (planMock: the k-th test started) with lastShown over every stored
   * task, the flagged tasks and the places of the scale (mockSlotNumbers), under the common limit mockLimitMs. No rule and
   * no lesson come before it: its start screen comes before the session (§8.9).
   */
  private enterMock(index: number): void {
    const items = buildMock(this.plan.seed, { lastShown: lastShownOf(this.logicItems), flagged: this.flagged, slots: mockSlotNumbers(this.scale) });
    const limitMs = mockLimitMs(this.scale);
    this.mock = { index, items, limitMs, startedAt: this.now().toISOString(), paramsJson: JSON.stringify(mockParams(items, limitMs)) };
    this.current = { kind: 'mock_block', items, limitMs };
  }

  /**
   * The block of the test (§5.6): module `mock`, both levels 0, score = right / tasks, no flags, paramsJson and summaryJson
   * of mockParams and mockSummary, one logic_items row per task (mockRows: no limit, no D_eff, no review number). One
   * write, addBlock with its tasks — no cache, no check row. Once it is stored, the result (mockResultView); a block given
   * up on («Пропустить») leaves no trace — the next test reads as if this one was not taken — and still shows its result,
   * from memory, marked notSaved (U-R44 c).
   */
  private async storeMock(run: MockRun, result: ReturnType<typeof mockResult>): Promise<void> {
    const id = uuidv4();
    const items = mockRows(id, result, this.now().toISOString());
    const row = blockRow(id, this.sessionId, { module: 'mock', lBefore: 0, lAfter: 0, score: result.score / result.total, flags: [] }, run, JSON.stringify(mockSummary(result)));
    let addTried = false;
    const writes: Write[] = [
      {
        label: 'addBlock',
        run: async () => {
          // A failed reply may come after the commit: a retry first checks whether the block is already there (M8).
          if (addTried && (await this.repo.hasBlock(id))) return;
          addTried = true;
          await this.repo.addBlock(row, [], items);
        },
      },
    ];
    await this.save(
      {
        what: 'mock block',
        stage: () => 'block',
        onSaved: () => {
          this.logicItems.push(...items);
          this.ownBlocks.set(id, this.plan.kind);
          this.current = { kind: 'mock_result', view: mockResultView(result, { profile: this.plan.profile ?? 'desktop' }) };
        },
        onAbandon: () => {
          this.current = { kind: 'mock_result', view: mockResultView(result, { notSaved: true, profile: this.plan.profile ?? 'desktop' }) };
        },
      },
      writes,
    );
  }

  private mockRun(): MockRun {
    if (this.mock === null) throw new Error('SessionController: no test of «Как на тесте» is running');
    return this.mock;
  }

  // ---------- blocks ----------

  /**
   * Builds the block from its seed. A Горбов series block deals the table of block 0's counted attempt (F10). A
   * diagnostic's number series plays the form after the one the latest stored diagnostic played (nextSeriesForm), and
   * each restart of the task the form after the one it abandons (T-R73): no form comes twice in a row, within a
   * diagnostic or into the next one.
   */
  private startBlock(plan: BlockPlan): void {
    const seg = this.segment();
    const seedIndex = this.rules.fixedRuns ? this.diagnosticSeedIndex() : null;
    const seed =
      seedIndex === null
        ? trainingBlockSeed(this.plan.seed, seg.index, seg.blocksDone, seg.attempt)
        : diagnosticBlockSeed(seedIndex, seg.segment.module, seg.blocksDone, seg.attempt);
    const series = plan.kind === 'table' && plan.table === 'series';
    if (series && seg.blocksDone === 0) seg.tableSeed = seed;
    const { step, paramsJson } = buildBlock(plan, seed, this.blockLayout(seg.segment), {
      ...(series ? { tableSeed: seg.tableSeed ?? seed } : {}),
      ...(seedIndex === null ? {} : { seriesForm: this.seriesFormAt(seg.attempt) }),
    });
    this.next = null;
    this.active = { plan, startedAt: this.now().toISOString(), paramsJson };
    this.current = step;
  }

  /** The block again from the next attempt's seed; with `notice`, that step comes first (ackNotice starts the block). */
  private restartBlock(module: ModuleId, reason: RestartReason, notice?: StepOf<'notice'>): void {
    const { plan } = this.block();
    this.discardLog.push({ module, reason });
    this.segment().attempt++;
    if (notice === undefined) this.startBlock(plan);
    else this.current = notice;
  }

  /**
   * Level step, flags, rows and summary of a finished block, then its writes; returns lAfter. The block's in-memory
   * effects (level, the segment's rows, session history, fatigue, `onCommit`) apply right after addBlock succeeds. Then
   * advance: the screen between parts, or the segment's end after its last part — a block counted as 0 after Esc
   * (`discardedAt`, F11) too.
   */
  private async completeBlock(b: FinishedBlock): Promise<number> {
    const seg = this.segment();
    const active = this.block();
    const discarded = b.discardedAt !== undefined;
    const overload = active.plan.kind !== 'numseries' && active.plan.kind !== 'taskset' && active.plan.overload;
    // A training warm-up block (F5) and a test-format run (F4): lAfter = lBefore, no stability rule, no calibration and
    // no g = 2 (T-R11).
    const warmup = this.rules.movesLevels && seg.segment.purpose === 'warmup';
    const testFormat = this.rules.movesLevels && seg.segment.purpose === 'test_format';
    // An overload block of a band module plays the next band's load at its own level and keeps it (F3); counted as 0
    // after Esc, an overload block of РДО, the tables or memory keeps its level too (F11).
    const fixedLevel = warmup || testFormat || (overload && (isBandModule(b.module) || discarded));
    const calibration = b.level !== null && !fixedLevel && this.isCalibration(b.module);
    const firstOfSegment = !overload && !fixedLevel && seg.startDrop && !seg.levelBlockStored;
    const input: DeltaInput | null =
      this.rules.movesLevels && b.level !== null && !fixedLevel
        ? { score: b.score, calibration, prevScoreSameSession: this.prevScore(b.module), firstOfSegment, ...b.level }
        : null;
    const lAfter = input === null ? b.L : nextLevel(b.L, input);
    let summary = b.summary;
    if (b.level !== null && b.level.cvMax !== null) {
      // The stability rule (F2): what it saw and what it did to the step nextLevel took. A diagnostic moves no level.
      const { cvAll, lapses, lapseLimit, cvMax } = b.level;
      const hold = input === null ? null : stabilityHold(input);
      summary = { ...summary, stability: { cvAll, lapses, lapseLimit, cvMax, held: hold?.held ?? false, cap: hold?.cap ?? null } };
    }
    if (b.discardedAt !== undefined) summary = { ...summary, discarded: { reason: 'user', progress: b.discardedAt } };
    // The free restarts since the segment's last stored block (F11).
    if (seg.restarts.length > 0) summary = { ...summary, restarts: [...seg.restarts] };
    // The segment's first level-moving block that measured something, after a change of keys, layout or Go/No-Go colours
    // (F9, T-R63).
    const measured = !discarded && b.level?.timingUnreliable !== true;
    if (this.isReadapt(active.paramsJson, !overload && !fixedLevel && measured && seg.readaptPending)) summary = { ...summary, readapt: true };
    const flags: BlockFlag[] = [];
    if (calibration) flags.push('calibration');
    if (b.level?.timingUnreliable === true) flags.push('timing_unreliable');
    if (this.fatigueContinued.has(b.module)) flags.push('fatigued');
    if (overload) flags.push('overload');
    if (warmup) flags.push('warmup');
    if (testFormat) flags.push('test_format');
    if (discarded) flags.push('discarded');

    const id = uuidv4();
    const row = blockRow(id, this.sessionId, { module: b.module, lBefore: b.L, lAfter, score: b.score, flags }, active, JSON.stringify(summary));
    const { trials, items } = b.rows(id);
    // What the rest before the next part says about this one (§7.8).
    seg.lastLine = restLine(restPart(row));

    let committed = false;
    let addTried = false;
    const writes: Write[] = [
      {
        label: 'addBlock',
        run: async () => {
          // A failed reply may come after the commit: a retry first checks whether the block is already there (M8).
          if (addTried && (await this.repo.hasBlock(id))) return;
          addTried = true;
          await this.repo.addBlock(row, trials, items);
        },
      },
      {
        label: 'commit',
        run: () => {
          // Once only: a throw after record() must not count the block twice when the queue runs this write again.
          if (committed) return Promise.resolve();
          committed = true;
          try {
            // The row as stored: the segment's result is built from it (U-R12).
            seg.rows.push(row);
            this.record({ module: b.module, score: b.score, flags, hitRts: b.hitRts }, lAfter);
            if (this.past !== null) appendPast(this.past, row, this.plan.kind);
            b.onCommit?.();
          } catch (e) {
            // The run again skips the rest of the commit, so the failure would leave no trace without this line.
            this.logLater('session: block commit failed', { sessionId: this.sessionId, module: b.module, error: errorText(e) });
            throw e;
          }
          return Promise.resolve();
        },
      },
    ];
    if (this.rules.movesLevels) {
      writes.push({
        label: 'saveModuleState',
        run: async () => {
          const [sessions, blocks] = await Promise.all([this.repo.listSessions(), this.repo.listBlockLevels(b.module)]);
          await this.repo.saveModuleState(deriveModuleStates(sessions, blocks)[b.module]);
        },
      });
      writes.push(...(b.extraWrites ?? []));
    }
    await this.save(
      {
        what: `${b.module} block`,
        stage: () => (committed ? 'block_cache' : 'block'),
        onSaved: () => this.advance(),
        onAbandon: () => {
          if (!committed) {
            // The block never reached the database: the next one is a new task; the restarts wait for it.
            seg.blocksDone++;
            seg.attempt = 0;
            seg.escUsed = false;
            this.active = null;
          }
          return this.advance();
        },
      },
      writes,
    );
    return lAfter;
  }

  /** The metrics of a test-format run (F4), stored as summaryJson.testFormat; null for any other block. */
  private runMetrics(module: ModuleId, results: readonly TrialResult[]): TestFormatMetrics | null {
    if (!this.rules.movesLevels || this.segment().segment.purpose !== 'test_format' || !isTestFormat(module)) return null;
    return testFormatMetrics(module, results);
  }

  /** An error line for the log, best effort and without waiting for it. */
  private logLater(message: string, detail: Record<string, unknown>): void {
    this.repo.appendLog(errorLogRow(this.now().toISOString(), message, detail)).catch(() => {
      // The database is failing already; the error simply goes unlogged.
    });
  }

  /**
   * Book-keeping for a stored block; the segment level becomes lAfter. An overload block leaves the module's
   * level in the session alone, and in a mix the segment level too (only the finisher moves its own level, and a band
   * module's keeps it, F3). A warm-up block touches neither (F5). A block counted as 0 after Esc moves the level like
   * any block, so the next one is not the segment's first (T-R37), but it measured nothing: no fatigue from it (T-R10).
   * The next block is a new task with no restarts yet (F11).
   */
  private record(b: SessionBlock, lAfter: number): void {
    const seg = this.segment();
    const moving = movesLevel(b.flags);
    this.sessionBlocks.push(b);
    if (moving || seg.segment.overload === 'finisher') seg.L = lAfter;
    if (moving && !b.flags.includes('timing_unreliable')) seg.levelBlockStored = true;
    if (moving && !b.flags.some((f) => f === 'timing_unreliable' || f === 'discarded')) seg.readaptPending = false;
    seg.blocksDone++;
    seg.attempt = 0;
    seg.unreliableReplayed = false;
    seg.restarts = [];
    seg.escUsed = false;
    this.active = null;
    if (b.module !== 'numseries' && moving) this.levels.set(b.module, lAfter);
    if (this.rules.movesLevels && isReactionModule(b.module)) {
      const clean = this.sessionBlocks.filter((x) => x.module === b.module && isCleanBlock(x.flags) && !x.flags.includes('discarded'));
      if (detectFatigue(clean)) this.fatigueDetected.add(b.module);
    }
  }

  /**
   * Whether the segment's first level-moving block that measured something (`first`) is marked summaryJson.readapt
   * (F9, T-R63): its setup (key mapping, layout, Go/No-Go swap) is not that of the module's last segment (setupBefore,
   * Р26). Never in a diagnostic, without the history (Р18) or without an earlier block that names its layout.
   */
  private isReadapt(paramsJson: string, first: boolean): boolean {
    const last = this.segment().setupBefore;
    const setup = first && last !== null ? setupOf(paramsJson) : null;
    return setup !== null && last !== null && !sameSetup(setup, last);
  }

  /**
   * One of the first CALIBRATION_BLOCKS level-moving blocks of the module: those stored before the session plus those
   * of this session, so warm-ups never use up a new module's calibration (T-R11, T-R38). Without the history read at
   * start, lifetimeBlocks (every stored block) stands in for the stored ones.
   */
  private isCalibration(module: ModuleId): boolean {
    if (!this.rules.movesLevels) return false;
    const stored = this.levelBlocks === null ? this.states[module].lifetimeBlocks : (this.levelBlocks.get(module) ?? 0);
    const thisSession = this.sessionBlocks.filter((b) => b.module === module && movesLevel(b.flags)).length;
    return stored + thisSession < CALIBRATION_BLOCKS;
  }

  /**
   * s of the previous level-moving block of the module in this session that was played to its end: not
   * timing_unreliable, not counted as 0 after Esc (T-R10).
   */
  private prevScore(module: ModuleId): number | null {
    for (let i = this.sessionBlocks.length - 1; i >= 0; i--) {
      const b = this.sessionBlocks[i];
      if (b?.module === module && !b.flags.some((f) => f === 'timing_unreliable' || f === 'discarded') && movesLevel(b.flags)) return b.score;
    }
    return null;
  }

  // ---------- persistence ----------

  private async save(ctx: Omit<SaveContext, 'error'>, writes: readonly Write[]): Promise<void> {
    this.saving = { ...ctx, error: null };
    await this.settle(await this.queue.save(writes));
  }

  /** Success → what follows the writes; failure → `save_error`. */
  private async settle(outcome: SaveOutcome): Promise<void> {
    const ctx = this.saveContext();
    if (outcome.ok) {
      this.saving = null;
      await ctx.onSaved();
      return;
    }
    ctx.error = outcome.error;
    this.current = {
      kind: 'save_error',
      message: saveErrorMessage(outcome.error),
      canAbandon: ctx.onAbandon !== null,
      what: ctx.stage(),
    };
  }

  // ---------- guards ----------

  /** The current step if it is `kind` and nothing else is running; throws otherwise (a UI bug). */
  private take<K extends Step['kind']>(kind: K): StepOf<K> {
    if (this.busy) throw new Error('SessionController: another action is in progress');
    const s = this.current;
    if (s.kind !== kind) throw new Error(`SessionController: expected step ${kind}, current step is ${s.kind}`);
    return s as StepOf<K>;
  }

  private async exclusive(fn: () => Promise<void>): Promise<void> {
    this.busy = true;
    try {
      await fn();
    } finally {
      this.busy = false;
    }
  }

  private segment(): SegmentRun {
    if (this.seg === null) throw new Error('SessionController: no segment is running');
    return this.seg;
  }

  private block(): ActiveBlock {
    if (this.active === null) throw new Error('SessionController: no block is running');
    return this.active;
  }

  private saveContext(): SaveContext {
    if (this.saving === null) throw new Error('SessionController: no save is pending');
    return this.saving;
  }

  private diagnosticNumber(): number {
    const n = this.plan.diagnosticNumber;
    if (n === undefined) throw new Error('SessionController: diagnostic plan without diagnosticNumber');
    return n;
  }

  /** The seed index a diagnostic's blocks come from: the plan's, else its number (I5). */
  private diagnosticSeedIndex(): number {
    return this.plan.diagnosticSeedIndex ?? this.diagnosticNumber();
  }

  /**
   * The number-series form attempt `attempt` of a diagnostic plays (T-R73): nextSeriesForm of the stored diagnostics
   * (none when they could not be read: the seed index's form), then one form on per restart.
   */
  private seriesFormAt(attempt: number): number {
    const stored = (this.earlierDiagnostics ?? []).map((d) => d.metrics);
    return (nextSeriesForm(stored, this.diagnosticSeedIndex()) + attempt) % SERIES_FORMS;
  }
}

/** A step that plays a block: reaction, table, number series or memory. */
export function isBlockStep(s: Step): s is BlockStep {
  return s.kind === 'reaction_block' || s.kind === 'table_block' || s.kind === 'numseries_block' || s.kind === 'memory_block';
}

function moduleOfBlock(s: BlockStep): ModuleId {
  switch (s.kind) {
    case 'reaction_block':
    case 'table_block':
      return s.module;
    case 'numseries_block':
      return 'numseries';
    case 'memory_block':
      return 'memory';
  }
}
