import { daysBetween, localDayNumber, signedDaysBetween } from './dates';
import type { ExerciseState } from './deriveLogic';
import { planDiagnostic } from './diagnostic';
import { PACE_MIN } from './logicPace';
import type { PhaseId, PhaseInfo } from './phases';
import {
  PART_MINUTES,
  TEST_FORMAT_MINUTES,
  isDiagnosticDue,
  isRehearsalDue,
  isTestFormat,
  onProfile,
  planTraining,
  type ModuleState,
  type Segment,
  type SessionPlan,
} from './planner';
import { deriveSeed, hashString } from './rng';
import { median } from './stats';
import {
  LOGIC_EXERCISE_IDS,
  NUMERIC_EXERCISES,
  SET_SIZE,
  VERBAL_EXERCISES,
  type BlockFlag,
  type BlockModuleId,
  type ExerciseId,
  type LayoutId,
  type LogicExerciseId,
  type ModuleId,
  type Profile,
  type SessionKind,
} from './types';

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
export interface DayPlan {
  logic: DayPart;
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
  /** By the history before today. */
  states: Record<LogicExerciseId, ExerciseState>;
  /** The durations of the sets before today, in time order, per exercise (setMinutes). */
  setDurationsMs: Readonly<Partial<Record<LogicExerciseId, readonly number[]>>>;
}
export interface MockDayInput {
  /** The start of the last saved test, of any origin; null — none. */
  lastMockAt: string | null;
  /** Days before today with card «Счёт и логика» finished with sets, since the last saved test (ever, without one; U-R50). */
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
  logic: LogicDayInput;
  /** What «Как на тесте» is planned by (Home reads it); null — never due (a plan without it, as in the simulations). */
  mock: MockDayInput | null;
  /** The device (phone spec §3.2); the laptop when absent. */
  profile?: Profile;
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
 * day it was put off (`postponedOn`, the setting mockPostponedOn: «Не сегодня»; the next day it is due again). It waits
 * until card «Счёт и логика» was finished with sets on `logicDays` ≥ MOCK_FIRST_AFTER_LOGIC_DAYS days since the last
 * saved test (ever, without one) — so the test never crowds the sets out, at any rhythm (ruling U-R50) —, and after a
 * saved test also until MOCK_EVERY_DAYS calendar days or more have passed since it. `lastMockAt` is the last saved test
 * of any origin, so a test from «Упражнения» starts the week again.
 */
export function isMockDue(i: { today: string; lastMockAt: string | null; logicDays: number; daysToTest: number | null; postponedOn: string | null }): boolean {
  if ((i.daysToTest !== null && i.daysToTest <= 1) || i.postponedOn === i.today) return false;
  if (i.lastMockAt === null) return i.logicDays >= MOCK_FIRST_AFTER_LOGIC_DAYS;
  return daysBetween(i.lastMockAt, i.today) >= MOCK_EVERY_DAYS && i.logicDays >= MOCK_FIRST_AFTER_LOGIC_DAYS;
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

/** «Как на тесте» on the card: «около 20 минут» (§6.5, §8.2). */
export const MOCK_MINUTES = 20;

/** The rating the exercises of «Счёт и логика» aim at (§6.2): below it an exercise is weak. */
export const LOGIC_GOAL_RATING = 1400;
/** An exercise without a set counts as at least this many days without one (§6.2, ruling U-R47). */
const UNTRAINED_DAYS = 8;
/** The weakness is (LOGIC_GOAL_RATING − R) / WEAKNESS_SPAN, between 0 and 1. */
const WEAKNESS_SPAN = 400;

/**
 * дней с последнего набора / 2 + clamp((1400 − R)/400, 0, 1) (§6.2, ruling U-R47). The days are not capped: the weakness
 * is worth two days at most, so it never keeps an exercise away longer than that, at any rhythm of training. An exercise
 * without a set counts as `untrainedDays` days: the plan passes the larger of 8 and the most days among the exercises of
 * its group that have sets (untrainedDays); 8 when not given.
 */
export function logicPriority(s: ExerciseState, todayIso: string, untrainedDays: number = UNTRAINED_DAYS): number {
  const days = s.lastTrainedAt === null ? untrainedDays : daysBetween(s.lastTrainedAt, todayIso);
  const weakness = Math.min(1, Math.max(0, (LOGIC_GOAL_RATING - s.rating) / WEAKNESS_SPAN));
  return days / 2 + weakness;
}

/**
 * The days an exercise of `pool` without a set counts as (§6.2, ruling U-R47): the larger of 8 and the most days since the
 * last set among the exercises of the pool that have one. At its start rating (R0; «Устный счёт» below it, 0.5.1) it is
 * also as weak as can be, and the tie-break puts the one never trained first: an exercise without a set comes before any
 * other of its group.
 */
function untrainedDays(pool: readonly LogicExerciseId[], states: Record<LogicExerciseId, ExerciseState>, todayIso: string): number {
  return pool.reduce((most, e) => {
    const last = states[e].lastTrainedAt;
    return last === null ? most : Math.max(most, daysBetween(last, todayIso));
  }, UNTRAINED_DAYS);
}

/** Calendar days since the last set: the tie-break of §6.2; no set — the longest. */
function sinceLast(s: ExerciseState, todayIso: string): number {
  return s.lastTrainedAt === null ? Number.POSITIVE_INFINITY : daysBetween(s.lastTrainedAt, todayIso);
}

/**
 * The first `n` exercises of `pool` by logicPriority; on a tie the one not trained longer, then the order of the list
 * (§6.2). Two exercises without a set are equally long untrained (Infinity − Infinity is NaN: the next key decides).
 */
function pick(pool: readonly LogicExerciseId[], states: Record<LogicExerciseId, ExerciseState>, todayIso: string, n: number): LogicExerciseId[] {
  const untrained = untrainedDays(pool, states, todayIso);
  return pool
    .map((e, order) => ({ e, order, priority: logicPriority(states[e], todayIso, untrained), since: sinceLast(states[e], todayIso) }))
    .sort((a, b) => b.priority - a.priority || b.since - a.since || a.order - b.order)
    .slice(0, n)
    .map((x) => x.e);
}

/** A set segment of «Счёт и логика» (§6.2): `items` tasks of one exercise, a fixed volume, no time budget. */
type SetSegment = Segment & { module: LogicExerciseId; items: number };

const setSegment = (exercise: LogicExerciseId, items: number): SetSegment => ({ module: exercise, purpose: 'logic', budgetMs: 0, items });

/**
 * The numeric exercises the phone's card chooses from (decision M-R3, phone spec §3.2): «Счёт на бумаге» needs paper and a
 * table, so it stays on «Упражнения» only.
 */
export const PHONE_NUMERIC_EXERCISES: readonly LogicExerciseId[] = ['percent', 'problems', 'numseries'];

/**
 * The sets of the card (§6.2): «Устный счёт» → the first numeric exercise → the verbal one → the second numeric one; in
 * the taper one numeric exercise; on the test day «Устный счёт» only. Each with SET_SIZE of its exercise. The phone picks
 * its numeric exercises from PHONE_NUMERIC_EXERCISES by the same rule.
 */
function cardSets(states: Record<LogicExerciseId, ExerciseState>, todayIso: string, phase: PhaseInfo, profile: Profile): SetSegment[] {
  if (phase.daysToTest === 0) return [setSegment('mental', SET_SIZE.mental)];
  const pool = profile === 'mobile' ? PHONE_NUMERIC_EXERCISES : NUMERIC_EXERCISES;
  const numeric = pick(pool, states, todayIso, phase.phase === 'taper' ? 1 : 2);
  const verbal = pick(VERBAL_EXERCISES, states, todayIso, 1);
  return ['mental' as const, ...numeric.slice(0, 1), ...verbal, ...numeric.slice(1)].map((e) => setSegment(e, SET_SIZE[e]));
}

const logicPlan = (seed: number, phase: PhaseInfo, segments: Segment[]): SessionPlan => ({ kind: 'logic', seed, phase: phase.phase, segments });

/**
 * The plan of the card «Счёт и логика» (§6.2): a pure function of the exercise states before today (so the card does
 * not change during the day), the day, the seed of the day and its phase. A `logic` session that stores its phase. On the
 * phone (`profile` «mobile») its numeric exercises come from the phone's list and the plan is marked (onProfile).
 */
export function planLogic(i: { states: Record<LogicExerciseId, ExerciseState>; today: string; seed: number; phase: PhaseInfo; profile?: Profile }): SessionPlan {
  const profile = i.profile ?? 'desktop';
  return onProfile(logicPlan(i.seed, i.phase, cardSets(i.states, i.today, i.phase, profile)), profile);
}

/** «Минут (оценка)» of a set at the base time (§2.1). */
const BASE_SET_MINUTES: Readonly<Record<LogicExerciseId, number>> = {
  mental: 3,
  written: 6,
  percent: 5,
  problems: 6,
  numseries: 4,
  words: 3,
  proverbs: 4,
  inference: 4,
  details: 3,
};
/** The time of a task at the start pace against the base: 2^(−PACE_MIN/4) = 2 (0.5.1). */
const START_TIME_FACTOR = 2 ** (-PACE_MIN / 4);
/**
 * «Минут (оценка)» of a set: the default until the user's own durations say more. It counts only before two sets of the
 * exercise are behind, and those are played from PACE_MIN: the table of §2.1 at twice the time (0.5.1).
 */
export const SET_MINUTES: Readonly<Record<LogicExerciseId, number>> = Object.fromEntries(
  LOGIC_EXERCISE_IDS.map((e) => [e, BASE_SET_MINUTES[e] * START_TIME_FACTOR]),
) as Record<LogicExerciseId, number>;
/** From the third set of an exercise on, its estimate is from history (§2.1): two durations are behind. */
const OWN_ESTIMATE_FROM = 2;
/** The median of at most this many last durations. */
const OWN_ESTIMATE_OF = 5;

/**
 * The minutes of a set of `exercise` (§2.1): SET_MINUTES until two sets are behind; then the median of the last five
 * durations at most (from the block's start to the time its tasks were stored, in time order), rounded up to a minute.
 * A duration that cannot be one (not a number, zero or negative: a clock moved back) is left out.
 */
export function setMinutes(exercise: LogicExerciseId, durationsMs: readonly number[]): number {
  const known = durationsMs.filter((d) => Number.isFinite(d) && d > 0);
  if (known.length < OWN_ESTIMATE_FROM) return SET_MINUTES[exercise];
  return Math.ceil(median(known.slice(-OWN_ESTIMATE_OF)) / MS_PER_MIN);
}

/**
 * The minutes of the card (§6.2): each set its estimate plus a minute (its rule and its result), rounded to whole
 * minutes; a set with part of its tasks left its share of the estimate.
 */
function setsMinutes(segments: readonly SetSegment[], durations: LogicDayInput['setDurationsMs']): number {
  const total = segments.reduce((sum, s) => sum + (setMinutes(s.module, durations[s.module] ?? []) * s.items) / SET_SIZE[s.module] + 1, 0);
  return Math.round(total);
}

/**
 * The card «Счёт и логика» (§6.2, §5.7, §6.6). A set session or a test finished today does it, and the card is what was
 * done. Otherwise it is «Как на тесте» when the test is due (isMockDue; never without its input) — the
 * plan of the next test started (an abandoned one is never played again, and a test has no «started»: it starts again) —
 * and the sets if not: planLogic over the exercise states before today with the seed of the day, minus what a `logic`
 * session stored today (a set with all its tasks leaves the plan, one with fewer stays with the rest). Nothing left:
 * done; a block stored: started, and the rest gets the seed of a continued card.
 */
function planLogicCard(i: DayInput, profile: Profile): DayPart {
  const today = localDayNumber(i.today);
  const sessions = i.todaySessions.filter((s) => localDayNumber(s.startedAt) === today);
  const finished = sessions.filter((s) => s.endedAt !== null && (s.kind === 'logic' || s.kind === 'mock')).at(-1);
  const daysToTest = i.testDate === null ? null : signedDaysBetween(i.today, i.testDate);
  const due = i.mock !== null && isMockDue({ today: i.today, lastMockAt: i.mock.lastMockAt, logicDays: i.mock.logicDays, daysToTest, postponedOn: i.mock.postponedOn });
  if (finished === undefined ? due : finished.kind === 'mock') {
    const card: DayPart = { part: 'logic', mode: 'mock', plan: planMock(i.mock?.startedMocks ?? 0), state: 'todo', minutes: MOCK_MINUTES, exercises: ['mock'] };
    return finished === undefined ? card : done(card);
  }

  const logic = new Set(sessions.filter((s) => s.kind === 'logic').map((s) => s.id));
  const blocks = i.todayBlocks.filter((b) => logic.has(b.sessionId));
  const stored = (e: LogicExerciseId): number => blocks.reduce((n, b) => (b.module === e ? n + b.items : n), 0);
  const sets = cardSets(i.logic.states, i.today, i.phase, profile);
  const left = sets.flatMap((s) => {
    const rest = s.items - stored(s.module);
    return rest > 0 ? [setSegment(s.module, rest)] : [];
  });
  const isDone = finished !== undefined || left.length === 0;
  const started = !isDone && blocks.length > 0;
  const seed = hashString(`${i.today}:logic:${String(i.sessionsBefore)}`);
  const card: DayPart = {
    part: 'logic',
    mode: 'sets',
    plan: logicPlan(started ? deriveSeed(seed, `resume:${String(sessions.length)}`) : seed, i.phase, left),
    state: started ? 'started' : 'todo',
    minutes: setsMinutes(left, i.logic.setDurationsMs),
    exercises: left.map((s) => s.module),
  };
  return isDone ? done(card) : card;
}

/** The first card not done, «Счёт и логика» first; null when both are done. */
function nextOf(parts: readonly DayPart[]): PartId | null {
  return parts.find((p) => p.state !== 'done')?.part ?? null;
}

/**
 * The two cards of the day and the one Enter starts (§6.6). On the phone (phone spec §3.2) card 1 takes its numeric
 * exercises from the phone's list, only card 1 is started (`next` is it or null: the phone has no card «Реакция и
 * внимание»), and both plans are marked «mobile»; the laptop's day is the one of 0.4.0.
 */
export function planDay(i: DayInput): DayPlan {
  const profile = i.profile ?? 'desktop';
  const logic = planLogicCard(i, profile);
  const reaction = planReaction(i);
  if (profile === 'desktop') return { logic, reaction, next: nextOf([logic, reaction]) };
  const marked = (p: DayPart): DayPart => ({ ...p, plan: onProfile(p.plan, profile) });
  return { logic: marked(logic), reaction: marked(reaction), next: nextOf([logic]) };
}
