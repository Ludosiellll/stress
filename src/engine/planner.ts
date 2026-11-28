import { daysBetween, localDayNumber, signedDaysBetween } from './dates';
import { DIAGNOSTIC_VOLUME } from './diagnostic';
import { dayLayout } from './layouts';
import { TAPER_DAYS, isCalibrated, type PhaseId, type PhaseInfo } from './phases';
import { SET_SIZE, type ExerciseId, type LayoutId, type LogicExerciseId, type ModuleId, type Profile, type SessionKind } from './types';

export { daysBetween };

/**
 * Level at which a module counts as "at norm" (planner priority, R1). numseries has no level. In the modules with load
 * bands it is the first level of the first band harder than the test format (F3, spec §3.1.5); in memory the first step
 * of the 3×3 card harder than the test, 9 digits for 5 s with sound (F13, spec §4.7).
 */
export const L_NORM: Record<ModuleId, number> = {
  pzmr: 8,
  szmr: 8,
  gonogo: 8,
  rdo: 10,
  gorbov: 12,
  schulte: 6,
  stroop: 12,
  taskswitch: 8,
  pomeh: 8,
  memory: 21,
  numseries: 0,
};

/**
 * L_NORM of 0.2.0, when a band module's level was its window: «Прогресс» draws the norm line at it before the first
 * session of the load bands (spec §3.1.6).
 */
export const OLD_L_NORM: Readonly<Record<ModuleId, number>> = {
  pzmr: 14,
  szmr: 12,
  gonogo: 10,
  rdo: 10,
  gorbov: 12,
  schulte: 6,
  stroop: 10,
  taskswitch: 10,
  pomeh: 14,
  memory: 9,
  numseries: 0,
};

/**
 * logic: a «Счёт и логика» set (its module is a LogicExerciseId; `items` tasks); mock: «Как на тесте». Both play in their
 * own branch of the controller (spec §11.4); the other purposes are those of the eleven modules.
 */
export type SegmentPurpose = 'warmup' | 'reaction' | 'attention' | 'logic' | 'mock' | 'diagnostic' | 'free' | 'finisher' | 'test_format';

/**
 * An overload block of РДО, the tables or memory plays this many levels above the usual one (§6.3); a band module's
 * plays its own level with the next band's load (F3).
 */
export const OVERLOAD_LEVEL_STEP = 3;

/**
 * `budgetMs === 0` means fixed volume (Ruling R16): the controller uses trialCount / runs / items instead of time.
 * `module` is an exercise of either card or 'mock' (spec §11.4): code of levels, bands and parts takes it only after
 * isModuleId.
 */
export interface Segment {
  module: ExerciseId | 'mock';
  budgetMs: number;
  purpose: SegmentPurpose;
  /**
   * finisher: every block is an overload block; mix (a module on a plateau, never in the taper): the odd blocks are.
   * A band module's overload block plays the segment level with the next band's load, its finisher starts at L_saved
   * (F3); the others play OVERLOAD_LEVEL_STEP higher. Overload blocks never move L_saved, fatigue, the g = 2 rule or the
   * module's level in the session.
   */
  overload?: 'finisher' | 'mix';
  fixedL?: number;
  trialCount?: number;
  practiceTrials?: number;
  runs?: number;
  items?: number;
  totalTimeLimitMs?: number;
}

/** How many reaction trials get a mark after them (F15): every one, about half, or none. */
export type FeedbackRate = 'every' | 'half' | 'none';

const FEEDBACK_RATES: Readonly<Record<PhaseId, FeedbackRate>> = { base: 'every', development: 'half', overload: 'none', taper: 'none' };

/** The mark rate of a phase (F15): every trial in «База», half in «Развитие», none in «Перегрузка» and «Подводка». */
export function feedbackRate(phase: PhaseId): FeedbackRate {
  return FEEDBACK_RATES[phase];
}

export interface SessionPlan {
  kind: SessionKind;
  segments: Segment[];
  seed: number;
  /** Training plans: the phase they were planned in (stored with the session). */
  phase?: PhaseId;
  /** Training and free plans: the mark rate of their phase (F15, Р10); absent: no marks. */
  feedback?: FeedbackRate;
  /**
   * Training and free plans: the layout of the day (dayLayout, F9, Р10); absent: the user's own. Diagnostics and
   * test-format runs play the user's own whatever it says.
   */
  layout?: LayoutId;
  diagnosticNumber?: number;
  /** Diagnostics: the index their block seeds come from (diagnosticSegmentSeed); diagnosticNumber when absent. */
  diagnosticSeedIndex?: number;
  /**
   * A plan of the phone (phone spec §3.2): the session reads the device from it (the time of a typed answer, the words of
   * the test's tips). Absent on the laptop.
   */
  profile?: 'mobile';
}

/** A plan for the device of `profile` (phone spec §3.2): the laptop's is the same object, the phone's a copy marked «mobile». */
export function onProfile(plan: SessionPlan, profile: Profile): SessionPlan {
  return profile === 'mobile' ? { ...plan, profile: 'mobile' } : plan;
}

export interface ModuleState {
  module: ModuleId;
  lSaved: number;
  sessionEndLevels: number[];
  savedHistory: number[];
  plateau: boolean;
  lastTrainedAt: string | null;
  lifetimeBlocks: number;
}

const MS_PER_MIN = 60_000;
const DIAGNOSTIC_INTERVAL_DAYS = 14;
/** A free exercise lasts this long, unless it has a fixed volume (planFree). */
const FREE_MINUTES = 5;

/**
 * The card «Реакция и внимание» (spec §6.3): two main exercises from MAIN_POOL and one short one from SHORT_POOL. Pool
 * order is the tie order at equal priority; ПЗМР comes last in the main pool (F5). Number series are on the card
 * «Счёт и логика» now.
 */
export const MAIN_POOL: readonly ModuleId[] = ['szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'pzmr'];
export const SHORT_POOL: readonly ModuleId[] = ['memory', 'gorbov', 'schulte'];
export const FINISHER_POOL: readonly ModuleId[] = ['szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch'];

/**
 * The minutes of each step of the card by phase (§6.3): the warm-up, each main exercise, the short one and the finisher
 * (none in «База», calibration W2-R12, and none in the taper).
 */
export const PART_MINUTES: Readonly<Record<PhaseId, { warmup: number; main: number; short: number; finisher: number | null }>> = {
  base: { warmup: 2, main: 5, short: 3, finisher: null },
  development: { warmup: 2, main: 5, short: 3, finisher: 2 },
  overload: { warmup: 2, main: 6, short: 3, finisher: 3 },
  taper: { warmup: 1, main: 3, short: 2, finisher: null },
};
/** «Красно-чёрная таблица» as the short exercise plays a fixed series of three tasks on one table (§6.3). */
export const GORBOV_SHORT_RUNS = 3;
/** Taper rehearsals (П5): two control diagnostics from TAPER_DAYS before the test date on, at least 2 days apart. */
const REHEARSALS = 2;
const REHEARSAL_GAP_DAYS = 2;

/** The formats of the test-format runs (F4), in the order they take turns. */
export const TEST_FORMAT_ORDER = ['pzmr', 'szmr', 'gonogo', 'rdo'] as const;
export type TestFormatId = (typeof TEST_FORMAT_ORDER)[number];
/** The first day of the course with test-format runs. */
export const TEST_FORMAT_FROM_DAY = 15;
/** About how long a run takes, for the plan line on Home. */
export const TEST_FORMAT_MINUTES: Readonly<Record<TestFormatId, number>> = Object.freeze({ pzmr: 2, szmr: 3, gonogo: 3, rdo: 3 });
/** Fewer than this many runs in the last RUN_WINDOW_DAYS days (today included)… */
const RUNS_PER_WEEK = 2;
const RUN_WINDOW_DAYS = 7;
/** …and the last one at least this many days ago. */
const RUN_GAP_DAYS = 3;
/** A run starts with this many practice trials, as the diagnostic. */
const RUN_PRACTICE = 5;

/** What the training plan needs from the history beyond the module states. */
export interface TrainingExtras {
  /** startedAt of the stored test-format blocks, chronological. */
  testFormatRuns: readonly string[];
  /** The user's own layout (the primary) and whether the days rotate it (Settings.layoutRotation, F9). */
  layout: LayoutId;
  layoutRotation: boolean;
  /** Today's number among the training days (trainingDayNumber): the layout rotates over them (T-R64). */
  trainingDay: number;
}

const TEST_FORMATS: ReadonlySet<string> = new Set<string>(TEST_FORMAT_ORDER);

/** One of TEST_FORMAT_ORDER (any module of a segment or a block can be asked). */
export function isTestFormat(m: ExerciseId | 'mock'): m is TestFormatId {
  return TEST_FORMATS.has(m);
}

/**
 * A test-format run is due from day TEST_FORMAT_FROM_DAY of the course when fewer than 2 runs fall in the last 7
 * local calendar days (today included) and the last one was 3 or more days ago (or there was none). A run stored on a
 * later day (a clock moved back) counts as today's.
 */
export function testFormatDue(runs: readonly string[], dayNumber: number, todayIso: string): boolean {
  if (dayNumber < TEST_FORMAT_FROM_DAY) return false;
  const ago = runs.map((r) => daysBetween(r, todayIso));
  return ago.filter((d) => d < RUN_WINDOW_DAYS).length < RUNS_PER_WEEK && ago.every((d) => d >= RUN_GAP_DAYS);
}

/** The format of the next run: the stored runs, counted mod 4, pick it from TEST_FORMAT_ORDER. */
export function nextTestFormat(runs: readonly string[]): TestFormatId {
  return TEST_FORMAT_ORDER[runs.length % TEST_FORMAT_ORDER.length] as TestFormatId;
}

/** The run's segment: one block of the diagnostic volume, fixed (budget 0, R16). */
function testFormatSegment(module: TestFormatId): Segment {
  return { module, budgetMs: 0, purpose: 'test_format', trialCount: DIAGNOSTIC_VOLUME[module].trialCount, practiceTrials: RUN_PRACTICE };
}

/**
 * The level of every warm-up block: one below L_saved, at least 0 (F5). The warm-up never moves a level, so it is
 * the same all session.
 */
export function warmupLevel(lSaved: number): number {
  return Math.max(0, lSaved - 1);
}

/** min(daysSince, 7)/7 + clamp(1 − L_saved/L_norm, 0, 1) + (plateau ? 0.5 : 0); never-trained counts as 7 days. */
export function modulePriority(s: ModuleState, todayIso: string): number {
  const daysSince = s.lastTrainedAt === null ? 7 : daysBetween(s.lastTrainedAt, todayIso);
  const norm = L_NORM[s.module];
  const weakness = norm > 0 ? Math.min(1, Math.max(0, 1 - s.lSaved / norm)) : 0;
  return Math.min(daysSince, 7) / 7 + weakness + (s.plateau ? 0.5 : 0);
}

/** `modules` by priority, highest first; ties keep the given order. */
function byPriority(modules: readonly ModuleId[], states: Record<ModuleId, ModuleState>, todayIso: string): ModuleId[] {
  return modules
    .map((module, order) => ({ module, order, priority: modulePriority(states[module], todayIso) }))
    .sort((a, b) => b.priority - a.priority || a.order - b.order)
    .map((r) => r.module);
}

/**
 * `count` modules of `pool` (without `exclude`) by priority. In the taper, never-trained modules are left out; if
 * fewer than `count` remain, the free slots take the first modules of the pool in order.
 */
function pick(
  pool: readonly ModuleId[],
  count: number,
  ctx: { states: Record<ModuleId, ModuleState>; todayIso: string; taper: boolean },
  exclude: ModuleId | null = null,
): ModuleId[] {
  const open = pool.filter((m) => m !== exclude);
  const eligible = ctx.taper ? open.filter((m) => ctx.states[m].lifetimeBlocks > 0) : open;
  const picked = byPriority(eligible, ctx.states, ctx.todayIso).slice(0, count);
  for (const m of open) {
    if (picked.length >= count) break;
    if (!picked.includes(m)) picked.push(m);
  }
  return picked;
}

/**
 * The card «Реакция и внимание» (spec §6.3) for the phase (§7.2), the minutes of each step from PART_MINUTES: the ПЗМР
 * warm-up (at warmupLevel, F5); two main exercises from MAIN_POOL (ПЗМР is in it too, F5); one short exercise from
 * SHORT_POOL — «Красно-чёрная таблица» plays GORBOV_SHORT_RUNS tasks on one table instead of minutes (budget 0, runs);
 * then the finisher of the phase (none in base and taper). The taper skips never-trained modules. A main or short
 * segment whose module is on a plateau mixes in overload blocks; the warm-up and the finisher never do, and nothing does
 * in the taper (it cuts the load).
 * When a test-format run («длинная серия») is due (testFormatDue over `extras`; none without them), it comes first,
 * before the warm-up (a cold start), in the taper too (F4): it takes one main slot, its module plays in no other slot,
 * and a ПЗМР run replaces the warm-up. With the extras the plan also names the layout of the day (dayLayout of the
 * training day, F9, T-R64).
 */
export function planTraining(
  states: Record<ModuleId, ModuleState>,
  todayIso: string,
  seed: number,
  phase: PhaseInfo,
  extras?: TrainingExtras,
): SessionPlan {
  const taper = phase.phase === 'taper';
  const ctx = { states, todayIso, taper };
  const minutes = PART_MINUTES[phase.phase];
  const slot = (module: ModuleId, volume: Pick<Segment, 'budgetMs' | 'runs'>, purpose: SegmentPurpose): Segment => {
    const segment: Segment = { module, ...volume, purpose };
    return states[module].plateau && !taper ? { ...segment, overload: 'mix' } : segment;
  };

  const runs = extras?.testFormatRuns;
  const run = runs !== undefined && testFormatDue(runs, phase.dayNumber, todayIso) ? nextTestFormat(runs) : null;
  const main = pick(MAIN_POOL, run === null ? 2 : 1, ctx, run);
  const [short] = pick(SHORT_POOL, 1, ctx) as [ModuleId];
  const segments: Segment[] = [
    ...(run === null ? [] : [testFormatSegment(run)]),
    ...(run === 'pzmr' ? [] : [{ module: 'pzmr', budgetMs: minutes.warmup * MS_PER_MIN, purpose: 'warmup' } satisfies Segment]),
    ...main.map((m) => slot(m, { budgetMs: minutes.main * MS_PER_MIN }, 'reaction')),
    slot(short, short === 'gorbov' ? { budgetMs: 0, runs: GORBOV_SHORT_RUNS } : { budgetMs: minutes.short * MS_PER_MIN }, 'attention'),
  ];

  const finisherMinutes = minutes.finisher;
  if (finisherMinutes !== null) {
    const inPlan = new Set(segments.map((s) => s.module));
    const [finisher] = byPriority(
      FINISHER_POOL.filter((m) => !inPlan.has(m) && isCalibrated(states[m])),
      states,
      todayIso,
    );
    if (finisher !== undefined) {
      segments.push({ module: finisher, budgetMs: finisherMinutes * MS_PER_MIN, purpose: 'finisher', overload: 'finisher' });
    }
  }
  const plan: SessionPlan = { kind: 'training', seed, phase: phase.phase, feedback: feedbackRate(phase.phase), segments };
  if (extras === undefined) return plan;
  const day = { trainingDay: extras.trainingDay, daysToTest: phase.daysToTest };
  return { ...plan, layout: dayLayout(extras.layout, day, extras.layoutRotation) };
}

/**
 * A taper rehearsal (П5) is due when fewer than two control diagnostics fall on or after (test date − 9 days) and
 * the last one was at least 2 days ago (or there is none). Never outside the taper. Days are local calendar days.
 */
export function isRehearsalDue(
  phase: PhaseInfo,
  diagnosticDates: readonly string[],
  testDate: string | null,
  todayIso: string,
): boolean {
  if (phase.phase !== 'taper' || testDate === null) return false;
  const rehearsals = diagnosticDates.filter((d) => signedDaysBetween(d, testDate) <= TAPER_DAYS).length;
  if (rehearsals >= REHEARSALS) return false;
  if (diagnosticDates.length === 0) return true;
  const last = Math.max(...diagnosticDates.map(localDayNumber));
  return localDayNumber(todayIso) - last >= REHEARSAL_GAP_DAYS;
}

/** What a free plan needs for the layout of the day: the user's own, its rotation and today's training day (T-R64). */
export interface FreeLayout {
  primary: LayoutId;
  rotation: boolean;
  trainingDay: number;
}

/** What a free segment plays: 5 minutes; «Красно-чёрная таблица» its three tasks on one table. */
function freeVolume(module: ModuleId): Pick<Segment, 'budgetMs' | 'runs'> {
  if (module === 'gorbov') return { budgetMs: 0, runs: GORBOV_SHORT_RUNS };
  return { budgetMs: FREE_MINUTES * MS_PER_MIN };
}

/**
 * One module for 5 minutes (the table a fixed volume, freeVolume); with the phase of the day, its mark rate (F15, Р10);
 * with the user's layout, its rotation and the training day, the layout of the day (F9, T-R64; the primary without a
 * phase). RangeError for number series: they play as a set of «Счёт и логика» (planFreeSet), in a check as its part.
 */
export function planFree(module: ModuleId, seed: number, phase?: PhaseInfo, layout?: FreeLayout): SessionPlan {
  if (module === 'numseries') throw new RangeError('planFree: number series play as a set (planFreeSet)');
  let plan: SessionPlan = { kind: 'free', seed, segments: [{ module, ...freeVolume(module), purpose: 'free' }] };
  if (phase !== undefined) plan = { ...plan, feedback: feedbackRate(phase.phase) };
  if (layout === undefined) return plan;
  const day = phase === undefined ? null : { trainingDay: layout.trainingDay, daysToTest: phase.daysToTest };
  return { ...plan, layout: day === null ? layout.primary : dayLayout(layout.primary, day, layout.rotation) };
}

/**
 * One set of a «Счёт и логика» exercise from «Упражнения» (spec §4.7): a free session of one logic segment of
 * SET_SIZE[exercise] tasks, a fixed volume (§6.2).
 */
export function planFreeSet(exercise: LogicExerciseId, seed: number): SessionPlan {
  return { kind: 'free', seed, segments: [{ module: exercise, purpose: 'logic', budgetMs: 0, items: SET_SIZE[exercise] }] };
}

/**
 * Whether a session plays in the notebook (spec §9.1, §9.2): the card «Счёт и логика» and «Как на тесте» do, and a free
 * plan by what it plays — a set of «Счёт и логика» (planFreeSet: its segments are sets) in the notebook, any other
 * exercise on the device. A training and a check play on the device, their number series too.
 */
export function playsOnPaper(plan: Pick<SessionPlan, 'kind' | 'segments'>): boolean {
  switch (plan.kind) {
    case 'logic':
    case 'mock':
      return true;
    case 'training':
    case 'diagnostic':
      return false;
    case 'free':
      return plan.segments.length > 0 && plan.segments.every((s) => s.purpose === 'logic');
  }
}

/** A control diagnostic is due if none was done yet or ≥ 14 days have passed since the last one. */
export function isDiagnosticDue(lastIso: string | null, todayIso: string): boolean {
  return lastIso === null || daysBetween(lastIso, todayIso) >= DIAGNOSTIC_INTERVAL_DAYS;
}
