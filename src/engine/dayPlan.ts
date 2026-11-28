import { daysBetween, localDayNumber } from './dates';
import type { ExerciseState } from './deriveLogic';
import { planDiagnostic } from './diagnostic';
import type { PhaseId, PhaseInfo } from './phases';
import {
  PART_MINUTES,
  TEST_FORMAT_MINUTES,
  isDiagnosticDue,
  isRehearsalDue,
  isTestFormat,
  planTraining,
  type ModuleState,
  type Segment,
  type SessionPlan,
} from './planner';
import { deriveSeed, hashString } from './rng';
import type { BlockFlag, BlockModuleId, ExerciseId, LayoutId, LogicExerciseId, ModuleId, SessionKind } from './types';

/**
 * The plan of the day (spec §6.1, §6.6): the two cards of «Сегодня», each planned from the history before today, minus
 * what was done today. A pure function of DayInput, which homeModel gathers from the repository.
 */

export type PartId = 'logic' | 'reaction';
export type PartMode = 'sets' | 'mock' | 'training' | 'check';
export interface DayPart {
  part: PartId;
  mode: PartMode;
  /** План того, что осталось сделать; пустой список сегментов — делать нечего. */
  plan: SessionPlan;
  state: 'todo' | 'started' | 'done';
  minutes: number;
  /** Что перечислить на карточке, по порядку. */
  exercises: ReadonlyArray<ExerciseId | 'mock' | 'check'>;
}
/** `logic` is null until task I3 plans the card «Счёт и логика». */
export interface DayPlan {
  logic: DayPart | null;
  reaction: DayPart;
  /** Какую карточку запускает Enter; null — обе сделаны. */
  next: PartId | null;
}

export interface DaySession {
  id: string;
  kind: SessionKind;
  startedAt: string;
  endedAt: string | null;
}
export interface DayBlock {
  sessionId: string;
  module: BlockModuleId;
  flags: readonly BlockFlag[];
  /** Logic items stored with the block. */
  items: number;
}
export interface LogicDayInput {
  states: Record<LogicExerciseId, ExerciseState>;
  setDurationsMs: Readonly<Partial<Record<LogicExerciseId, readonly number[]>>>;
}
export interface MockDayInput {
  lastMockAt: string | null;
  logicDays: number;
  postponedOn: string | null;
  startedMocks: number;
}
export interface DayInput {
  /** YYYY-MM-DD, the local day. */
  today: string;
  /** The phase of today, from the module states before today. */
  phase: PhaseInfo;
  /** By the history before today. */
  moduleStates: Record<ModuleId, ModuleState>;
  /**
   * The sessions whose local day of startedAt is today, by startedAt, and their blocks (a block belongs to the day of its
   * session). A session of another day is left out here too.
   */
  todaySessions: readonly DaySession[];
  todayBlocks: readonly DayBlock[];
  /** Sessions started before today: the seeds of the plans. */
  sessionsBefore: number;
  /** `at` of every stored check, in time order. */
  diagnosticDates: readonly string[];
  /** Check sessions ever started, abandoned ones too (their seeds, I5). */
  diagnosticsStarted: number;
  testDate: string | null;
  checkPostponedOn: string | null;
  layout: { primary: LayoutId; rotation: boolean; trainingDay: number };
  /** startedAt of the long series stored in the sessions before today, in time order. */
  testFormatRuns: readonly string[];
  /** null until task I3. */
  logic: LogicDayInput | null;
  /** null until task I5b. */
  mock: MockDayInput | null;
}

/** «Проверка» on the card: «10 упражнений, около 30 минут» (§8.2). */
export const CHECK_MINUTES = 30;

const MS_PER_MIN = 60_000;

/**
 * The minutes of a segment on the card (§6.3): a long series as long as its run, «Красно-чёрная таблица» (three tasks,
 * no budget) a minute more than a short exercise, any other its budget.
 */
function segmentMinutes(s: Segment, phase: PhaseId): number {
  if (isTestFormat(s.module) && s.purpose === 'test_format') return TEST_FORMAT_MINUTES[s.module];
  if (s.runs !== undefined) return PART_MINUTES[phase].short + 1;
  return Math.round(s.budgetMs / MS_PER_MIN);
}

/**
 * A stored part of segment `s`: a block of its module with its purpose (§6.6) — a warm-up, a long series, a boosted
 * exercise (every part overload) or an ordinary one (no overload part, except in a plateau mix, whose odd parts are).
 * planTraining never plans one module twice for one purpose, so a part takes away at most one segment.
 */
function isPartOf(s: Segment, b: DayBlock): boolean {
  if (b.module !== s.module) return false;
  const warmup = b.flags.includes('warmup');
  const run = b.flags.includes('test_format');
  const overload = b.flags.includes('overload');
  switch (s.purpose) {
    case 'warmup':
      return warmup;
    case 'test_format':
      return run;
    case 'finisher':
      return overload && !warmup && !run;
    default:
      return !warmup && !run && (!overload || s.overload === 'mix');
  }
}

/** A done card has nothing left to do: its plan keeps its kind and settings, no segments, no minutes (ruling U-R40). */
function done(p: DayPart): DayPart {
  return { ...p, plan: { ...p.plan, segments: [] }, state: 'done', minutes: 0, exercises: [] };
}

/**
 * The card «Реакция и внимание» (§6.3–§6.6). A training or a check finished today does it, and the card is what was done.
 * Otherwise it is a check when one is due (isDiagnosticDue, or a rehearsal of the taper) and was not put off today —
 * never on the test day itself, whose card is the short training of the taper (ruling U-R40) — and a training if not:
 * planTraining over the states before today with the seed of the day, minus the segments with a part stored in a
 * training today. Nothing left: done; something stored: started, and the rest gets the seed of a continued card, so it
 * never replays the trials of the session left. A check is never started: it starts again.
 */
function planReaction(i: DayInput): DayPart {
  const today = localDayNumber(i.today);
  const sessions = i.todaySessions.filter((s) => localDayNumber(s.startedAt) === today);
  const finished = sessions.filter((s) => s.endedAt !== null && (s.kind === 'training' || s.kind === 'diagnostic')).at(-1);
  const testDay = i.testDate !== null && localDayNumber(i.testDate) === today;
  const due = !testDay && (isDiagnosticDue(i.diagnosticDates.at(-1) ?? null, i.today) || isRehearsalDue(i.phase, i.diagnosticDates, i.testDate, i.today));
  const check = finished === undefined ? due && i.checkPostponedOn !== i.today : finished.kind === 'diagnostic';
  if (check) {
    const plan = planDiagnostic(i.diagnosticDates.length + 1, i.diagnosticsStarted + 1);
    const card: DayPart = { part: 'reaction', mode: 'check', plan, state: 'todo', minutes: CHECK_MINUTES, exercises: ['check'] };
    return finished === undefined ? card : done(card);
  }

  const training = new Set(sessions.filter((s) => s.kind === 'training').map((s) => s.id));
  const parts = i.todayBlocks.filter((b) => training.has(b.sessionId));
  const extras = { testFormatRuns: i.testFormatRuns, layout: i.layout.primary, layoutRotation: i.layout.rotation, trainingDay: i.layout.trainingDay };
  const plan = planTraining(i.moduleStates, i.today, hashString(`${i.today}:${String(i.sessionsBefore)}`), i.phase, extras);
  const left = plan.segments.filter((s) => !parts.some((b) => isPartOf(s, b)));
  const isDone = finished !== undefined || left.length === 0;
  const started = !isDone && parts.length > 0;
  const seed = started ? deriveSeed(plan.seed, `resume:${String(sessions.length)}`) : plan.seed;
  const card: DayPart = {
    part: 'reaction',
    mode: 'training',
    plan: { ...plan, seed, segments: left },
    state: started ? 'started' : 'todo',
    minutes: left.reduce((sum, s) => sum + segmentMinutes(s, i.phase.phase), 0),
    exercises: left.map((s) => s.module),
  };
  return isDone ? done(card) : card;
}

/** «Как на тесте» comes back this many calendar days after the last saved test (spec §5.7). */
export const MOCK_EVERY_DAYS = 7;
/** The first test comes once this many days with a finished card «Счёт и логика» are behind: on the third (§5.7). */
export const MOCK_FIRST_AFTER_LOGIC_DAYS = 2;

/**
 * Whether «Как на тесте» is due today (§5.7). Never the day before the test date nor on it (`daysToTest` ≤ 1), nor on the
 * day it was put off (`postponedOn`, the setting mockPostponedOn: «Не сегодня»; the next day it is due again). Without a
 * saved test: once `logicDays` days with a finished card «Счёт и логика» are behind (MOCK_FIRST_AFTER_LOGIC_DAYS);
 * after one: MOCK_EVERY_DAYS calendar days or more after it. `lastMockAt` is the last saved test of any origin, so a
 * test from «Упражнения» starts the week again.
 */
export function isMockDue(i: { today: string; lastMockAt: string | null; logicDays: number; daysToTest: number | null; postponedOn: string | null }): boolean {
  if ((i.daysToTest !== null && i.daysToTest <= 1) || i.postponedOn === i.today) return false;
  if (i.lastMockAt === null) return i.logicDays >= MOCK_FIRST_AFTER_LOGIC_DAYS;
  return daysBetween(i.lastMockAt, i.today) >= MOCK_EVERY_DAYS;
}

/**
 * The plan of «Как на тесте» (§5.2, §5.6): one segment of the test, which the controller plays as one block of the places
 * of its scale; the seed is that of the k-th test started, k = startedMocks + 1 (an abandoned test is never played again
 * with the same tasks). No phase: the session stores `none`. RangeError for a count that is not a whole number ≥ 0.
 */
export function planMock(startedMocks: number): SessionPlan {
  if (!Number.isInteger(startedMocks) || startedMocks < 0) throw new RangeError(`planMock: a count of tests is a whole number ≥ 0, got ${String(startedMocks)}`);
  return { kind: 'mock', seed: hashString(`mock:${String(startedMocks + 1)}`), segments: [{ module: 'mock', purpose: 'mock', budgetMs: 0 }] };
}

/** The first card not done, «Счёт и логика» first; null when every card is done. */
function nextOf(parts: readonly (DayPart | null)[]): PartId | null {
  return parts.find((p) => p !== null && p.state !== 'done')?.part ?? null;
}

/** The two cards of the day and the one Enter starts (§6.6). Until task I3 the card «Счёт и логика» is null. */
export function planDay(i: DayInput): DayPlan {
  const reaction = planReaction(i);
  return { logic: null, reaction, next: nextOf([null, reaction]) };
}
