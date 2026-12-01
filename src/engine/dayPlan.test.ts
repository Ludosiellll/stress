import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHECK_MINUTES,
  LOGIC_GOAL_RATING,
  MOCK_EVERY_DAYS,
  MOCK_FIRST_AFTER_LOGIC_DAYS,
  MOCK_MINUTES,
  SET_MINUTES,
  isMockDue,
  logicPriority,
  planDay,
  planLogic,
  planMock,
  setMinutes,
  type DayBlock,
  type DayInput,
  type DayPart,
  type DaySession,
  type LogicDayInput,
  type MockDayInput,
} from './dayPlan';
import { defaultModuleState } from './derive';
import { defaultExerciseState, type ExerciseState } from './deriveLogic';
import { planDiagnostic } from './diagnostic';
import type { PhaseId, PhaseInfo } from './phases';
import { planTraining, type ModuleState, type Segment } from './planner';
import { deriveSeed, hashString } from './rng';
import {
  LOGIC_EXERCISE_IDS,
  MODULE_IDS,
  NUMERIC_EXERCISES,
  SET_SIZE,
  VERBAL_EXERCISES,
  type BlockFlag,
  type LogicExerciseId,
  type ModuleId,
  type SessionKind,
} from './types';

const TODAY = '2026-11-27';
/** The local day `n` days before TODAY (after it for a negative `n`), YYYY-MM-DD. */
function shift(n: number): string {
  const d = new Date(2026, 10, 27 - n);
  const two = (x: number): string => String(x).padStart(2, '0');
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
/** Local noon `n` days before TODAY (a local ISO datetime, no zone: parsed as local time). */
const daysAgo = (n: number): string => `${shift(n)}T12:00:00`;

const phase = (p: PhaseId, over: Partial<PhaseInfo> = {}): PhaseInfo => ({ phase: p, reason: 'weak_spots', dayNumber: 30, daysToTest: null, uncalibrated: [], ...over });
const BASE = phase('base', { reason: 'first_days', dayNumber: 5 });

type States = Record<ModuleId, ModuleState>;
const states = (over: Partial<Record<ModuleId, Partial<ModuleState>>> = {}, all: Partial<ModuleState> = {}): States =>
  Object.fromEntries(MODULE_IDS.map((m) => [m, { ...defaultModuleState(m), ...all, ...over[m] }])) as States;
/**
 * Every module trained yesterday and calibrated, all equally weak: the pools pick in their order, and the finisher of
 * «развитие» and «перегрузка» has a module.
 */
const TRAINED = states({}, { lSaved: 0, lifetimeBlocks: 6, lastTrainedAt: daysAgo(1) });
const FRESH = states();

const LAYOUT = { primary: 'keyboard', rotation: true, trainingDay: 3 } as const;
/** Two long series this week: none is due today. */
const RECENT_RUNS = [daysAgo(5), daysAgo(2)];

type Exercises = Record<LogicExerciseId, ExerciseState>;
/** The nine exercises, each with its fields of `over` (no set yet: rating R0, never trained). */
const exercises = (over: Partial<Record<LogicExerciseId, Partial<ExerciseState>>> = {}): Exercises =>
  Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, { ...defaultExerciseState(e), ...over[e] }])) as Exercises;
/** No set of any exercise yet, no duration known: every estimate is the default of §2.1. */
const LOGIC_FRESH: LogicDayInput = { states: exercises(), setDurationsMs: {} };

/** A day without anything done yet; the last check a week ago (not due). */
function input(over: Partial<DayInput> = {}): DayInput {
  return {
    today: TODAY,
    phase: BASE,
    moduleStates: FRESH,
    todaySessions: [],
    todayBlocks: [],
    sessionsBefore: 4,
    diagnosticDates: [daysAgo(7)],
    diagnosticsStarted: 1,
    testDate: null,
    checkPostponedOn: null,
    layout: LAYOUT,
    testFormatRuns: RECENT_RUNS,
    logic: LOGIC_FRESH,
    mock: null,
    ...over,
  };
}

/** The plan planTraining makes for `i`, with the seed of the day. */
function trainingPlan(i: DayInput) {
  const extras = { testFormatRuns: i.testFormatRuns, layout: i.layout.primary, layoutRotation: i.layout.rotation, trainingDay: i.layout.trainingDay };
  return planTraining(i.moduleStates, i.today, hashString(`${i.today}:${String(i.sessionsBefore)}`), i.phase, extras);
}

const session = (id: string, kind: SessionKind, startedAt: string, endedAt: string | null = null): DaySession => ({ id, kind, startedAt, endedAt });
const part = (sessionId: string, module: DayBlock['module'], flags: BlockFlag[] = []): DayBlock => ({ sessionId, module, flags, items: 0 });
const purposes = (p: DayPart): string[] => p.plan.segments.map((s) => `${s.module}:${s.purpose}`);

describe('planDay: the card «Реакция и внимание» on a usual day (spec §6.3, §6.6)', () => {
  it('is planTraining over the states before today with the seed of the day; Enter starts «Счёт и логика» first', () => {
    const i = input();
    const day = planDay(i);
    expect(day.reaction).toEqual({
      part: 'reaction',
      mode: 'training',
      plan: trainingPlan(i),
      state: 'todo',
      minutes: 15,
      exercises: ['pzmr', 'szmr', 'gonogo', 'memory'],
    });
    expect(day.reaction.plan).toMatchObject({ kind: 'training', seed: hashString('2026-11-27:4'), phase: 'base', layout: 'keyboard' });
    expect(day.next).toBe('logic');
  });

  it('the layout of the day and the phase come from the input', () => {
    const plan = planDay(input({ layout: { primary: 'keyboard', rotation: true, trainingDay: 2 }, phase: phase('development') })).reaction.plan;
    expect(plan).toMatchObject({ layout: 'pult', phase: 'development', feedback: 'half' });
    expect(planDay(input({ layout: { primary: 'mouse', rotation: false, trainingDay: 2 } })).reaction.plan.layout).toBe('mouse');
  });

  it('the exercises are those of the plan, in its order', () => {
    const day = planDay(input({ phase: phase('development'), moduleStates: TRAINED }));
    expect(day.reaction.exercises).toEqual(day.reaction.plan.segments.map((s) => s.module));
    expect(purposes(day.reaction)).toEqual(['pzmr:warmup', 'szmr:reaction', 'gonogo:reaction', 'memory:attention', 'rdo:finisher']);
  });
});

describe('planDay: minutes on the card (§6.3: 15, 17, 20, 9; a minute more with the table)', () => {
  /** The table instead of the short exercise: memory and Шульте were trained yesterday, the table never. */
  const withTable = (s: States): States => ({ ...s, memory: { ...s.memory, lastTrainedAt: daysAgo(1) }, schulte: { ...s.schulte, lastTrainedAt: daysAgo(1) }, gorbov: { ...s.gorbov, lastTrainedAt: null } });

  it('the sum of the minutes of the segments, by phase', () => {
    expect(planDay(input({ phase: phase('base') })).reaction.minutes).toBe(15);
    expect(planDay(input({ phase: phase('development'), moduleStates: TRAINED })).reaction.minutes).toBe(17);
    expect(planDay(input({ phase: phase('overload', { reason: 'day_60' }), moduleStates: TRAINED })).reaction.minutes).toBe(20);
    expect(planDay(input({ phase: phase('taper', { reason: 'taper', daysToTest: 5 }), moduleStates: TRAINED })).reaction.minutes).toBe(9);
  });

  it('«Развитие» without a calibrated module for the finisher: 15', () => {
    expect(purposes(planDay(input({ phase: phase('development') })).reaction)).not.toContain('rdo:finisher');
    expect(planDay(input({ phase: phase('development') })).reaction.minutes).toBe(15);
  });

  it('«Красно-чёрная таблица» as the short exercise plays three tasks: one minute more than a short exercise', () => {
    const base = planDay(input({ moduleStates: withTable(FRESH) })).reaction;
    expect(base.plan.segments.find((s) => s.purpose === 'attention')).toEqual({ module: 'gorbov', budgetMs: 0, runs: 3, purpose: 'attention' });
    expect(base.minutes).toBe(16);
    expect(planDay(input({ phase: phase('development'), moduleStates: withTable(TRAINED) })).reaction.minutes).toBe(18);
    expect(planDay(input({ phase: phase('overload', { reason: 'day_60' }), moduleStates: withTable(TRAINED) })).reaction.minutes).toBe(21);
    expect(planDay(input({ phase: phase('taper', { reason: 'taper', daysToTest: 5 }), moduleStates: withTable(TRAINED) })).reaction.minutes).toBe(10);
  });

  it('a long series counts its own minutes and takes a main slot', () => {
    // Day 20, one ПЗМР run ten days ago: «Реакция с выбором» is due (3 minutes), then the warm-up, one main, the short one.
    const day20 = phase('base', { dayNumber: 20 });
    const day = planDay(input({ phase: day20, testFormatRuns: [daysAgo(10)] })).reaction;
    expect(purposes(day)).toEqual(['szmr:test_format', 'pzmr:warmup', 'gonogo:reaction', 'memory:attention']);
    expect(day.minutes).toBe(3 + 2 + 5 + 3);
    // A ПЗМР run replaces the warm-up: 2 minutes.
    const pzmr = planDay(input({ phase: day20, testFormatRuns: [] })).reaction;
    expect(purposes(pzmr)).toEqual(['pzmr:test_format', 'szmr:reaction', 'memory:attention']);
    expect(pzmr.minutes).toBe(2 + 5 + 3);
  });
});

describe('planDay: «Проверка» (§6.5)', () => {
  it('the first day: the first check of ten exercises, about 30 minutes', () => {
    const day = planDay(input({ diagnosticDates: [], diagnosticsStarted: 0 }));
    expect(day.reaction).toEqual({ part: 'reaction', mode: 'check', plan: planDiagnostic(1, 1), state: 'todo', minutes: CHECK_MINUTES, exercises: ['check'] });
    expect(CHECK_MINUTES).toBe(30);
    expect(day.next).toBe('logic');
  });

  it('14 days after the last one; not after 13', () => {
    expect(planDay(input({ diagnosticDates: [daysAgo(30), daysAgo(14)], diagnosticsStarted: 2 })).reaction).toMatchObject({ mode: 'check', plan: planDiagnostic(3, 3) });
    expect(planDay(input({ diagnosticDates: [daysAgo(30), daysAgo(13)], diagnosticsStarted: 2 })).reaction.mode).toBe('training');
  });

  it('an abandoned check gives the next one new seeds, the same number (I5)', () => {
    expect(planDay(input({ diagnosticDates: [daysAgo(20)], diagnosticsStarted: 3 })).reaction.plan).toEqual(planDiagnostic(2, 4));
  });

  it('a rehearsal of the taper', () => {
    const taper = phase('taper', { reason: 'taper', daysToTest: 5 });
    const testDate = shift(-5);
    expect(planDay(input({ phase: taper, testDate, diagnosticDates: [daysAgo(3)] })).reaction.mode).toBe('check');
    expect(planDay(input({ phase: taper, testDate, diagnosticDates: [daysAgo(1)] })).reaction.mode).toBe('training');
  });

  it('no check on the test day itself: the card is the short training of the taper (ruling U-R40)', () => {
    const testDay = phase('taper', { reason: 'taper', daysToTest: 0 });
    // A rehearsal would be due (one check, three days ago), and with no check at all the first one would.
    for (const diagnosticDates of [[daysAgo(3)], []]) {
      const day = planDay(input({ phase: testDay, testDate: TODAY, diagnosticDates, moduleStates: TRAINED }));
      expect(day.reaction).toMatchObject({ mode: 'training', state: 'todo', minutes: 9 });
    }
    // The day before, the rehearsal is offered.
    expect(planDay(input({ phase: phase('taper', { reason: 'taper', daysToTest: 1 }), testDate: shift(-1), diagnosticDates: [daysAgo(3)] })).reaction.mode).toBe('check');
  });

  it('«Не сегодня — обычная тренировка»: postponed today it is a training; the next day the check is back', () => {
    const due = { diagnosticDates: [daysAgo(20)] };
    expect(planDay(input({ ...due, checkPostponedOn: TODAY })).reaction.mode).toBe('training');
    expect(planDay(input({ ...due, checkPostponedOn: shift(1) })).reaction.mode).toBe('check');
    expect(planDay(input({ diagnosticDates: [], checkPostponedOn: TODAY })).reaction.mode).toBe('training');
  });

  it('a check has no «started»: an abandoned one today leaves the card to do', () => {
    const day = planDay(
      input({ diagnosticDates: [], diagnosticsStarted: 1, todaySessions: [session('d', 'diagnostic', `${TODAY}T09:00:00`)], todayBlocks: [part('d', 'pzmr'), part('d', 'szmr')] }),
    );
    expect(day.reaction).toMatchObject({ mode: 'check', state: 'todo', plan: planDiagnostic(1, 2) });
  });
});

describe('planDay: what was done today (§6.6)', () => {
  /** Day 30 of «развитие», one ПЗМР run ten days ago: a long series, the warm-up, one main, the short one, the finisher. */
  const FULL = { phase: phase('development'), moduleStates: TRAINED, testFormatRuns: [daysAgo(10)] };
  const training = session('t', 'training', `${TODAY}T09:00:00`);

  it('the full plan has one segment of each purpose', () => {
    expect(purposes(planDay(input(FULL)).reaction)).toEqual(['szmr:test_format', 'pzmr:warmup', 'gonogo:reaction', 'memory:attention', 'rdo:finisher']);
  });

  it('a segment leaves the plan once a part of its purpose is stored in a training today; the card is started', () => {
    const blocks = [part('t', 'szmr', ['test_format']), part('t', 'pzmr', ['warmup', 'discarded'])];
    const day = planDay(input({ ...FULL, todaySessions: [training], todayBlocks: blocks }));
    expect(day.reaction.state).toBe('started');
    expect(purposes(day.reaction)).toEqual(['gonogo:reaction', 'memory:attention', 'rdo:finisher']);
    expect(day.reaction.exercises).toEqual(['gonogo', 'memory', 'rdo']);
    expect(day.reaction.minutes).toBe(5 + 3 + 2);
    expect(day.next).toBe('logic');
  });

  it('a part of another purpose does not take the segment away', () => {
    const left = (blocks: DayBlock[]): string[] => purposes(planDay(input({ ...FULL, todaySessions: [training], todayBlocks: blocks })).reaction);
    // A ПЗМР part that is no warm-up; a СЗМР part that is no long series.
    expect(left([part('t', 'pzmr'), part('t', 'szmr')])).toContain('pzmr:warmup');
    expect(left([part('t', 'szmr', ['overload'])])).toContain('szmr:test_format');
    // An overload part of an exercise that plays no plateau mix today; a finisher's module without its overload.
    expect(left([part('t', 'gonogo', ['overload'])])).toContain('gonogo:reaction');
    expect(left([part('t', 'rdo')])).toContain('rdo:finisher');
    expect(left([part('t', 'rdo', ['overload'])])).not.toContain('rdo:finisher');
    expect(left([part('t', 'gonogo', ['timing_unreliable', 'fatigued'])])).not.toContain('gonogo:reaction');
  });

  it('a plateau mix leaves the plan with any of its parts, the overload ones too', () => {
    const plateau = { ...FULL, moduleStates: { ...TRAINED, gonogo: { ...TRAINED.gonogo, plateau: true } } };
    const segment = planDay(input(plateau)).reaction.plan.segments.find((s) => s.module === 'gonogo');
    expect(segment).toMatchObject({ purpose: 'reaction', overload: 'mix' });
    expect(purposes(planDay(input({ ...plateau, todaySessions: [training], todayBlocks: [part('t', 'gonogo', ['overload'])] })).reaction)).not.toContain('gonogo:reaction');
  });

  it('only parts of a training count: a free exercise or a check today leaves the plan whole', () => {
    const sessions = [session('f', 'free', `${TODAY}T08:00:00`, `${TODAY}T08:10:00`), session('d', 'diagnostic', `${TODAY}T09:00:00`)];
    const blocks = [part('f', 'gonogo'), part('d', 'memory'), part('gone', 'rdo', ['overload'])];
    const day = planDay(input({ ...FULL, todaySessions: sessions, todayBlocks: blocks }));
    expect(day.reaction.state).toBe('todo');
    expect(day.reaction.plan).toEqual(planDay(input(FULL)).reaction.plan);
  });

  it('started: the rest of the plan with the seed of a continued card', () => {
    const sessions = [session('f', 'free', `${TODAY}T08:00:00`), training];
    const day = planDay(input({ ...FULL, todaySessions: sessions, todayBlocks: [part('t', 'szmr', ['test_format'])] }));
    const base = planDay(input(FULL)).reaction.plan;
    expect(day.reaction.plan.seed).toBe(deriveSeed(base.seed, 'resume:2'));
    expect({ ...day.reaction.plan, seed: 0, segments: [] }).toEqual({ ...base, seed: 0, segments: [] });
  });

  it('done when nothing is left; the plan is empty, no minutes; Enter now starts card 1, still to do', () => {
    const blocks = [part('t', 'szmr', ['test_format']), part('t', 'pzmr', ['warmup']), part('t', 'gonogo'), part('t', 'memory'), part('t', 'rdo', ['overload'])];
    const day = planDay(input({ ...FULL, todaySessions: [training], todayBlocks: blocks }));
    expect(day.reaction).toMatchObject({ mode: 'training', state: 'done', minutes: 0, exercises: [] });
    expect(day.reaction.plan.segments).toEqual([]);
    expect(day.next).toBe('logic');
  });

  it('done when a training finished today, whatever is left (a 0.3.0 training before the upgrade too)', () => {
    const day = planDay(input({ ...FULL, todaySessions: [session('old', 'training', `${TODAY}T07:00:00`, `${TODAY}T07:30:00`)], todayBlocks: [part('old', 'numseries')] }));
    // A done card has nothing left to plan (ruling U-R40).
    expect(day.reaction).toMatchObject({ mode: 'training', state: 'done', minutes: 0, exercises: [] });
    expect(day.reaction.plan.segments).toEqual([]);
    expect(day.reaction.plan).toMatchObject({ kind: 'training', phase: 'development' });
    expect(day.next).toBe('logic');
  });

  it('done when a check finished today; the card is the check, even after a postponement', () => {
    const finished = [session('d', 'diagnostic', `${TODAY}T07:00:00`, `${TODAY}T07:40:00`)];
    const check = planDay(input({ diagnosticDates: [`${TODAY}T07:40:00`], todaySessions: finished })).reaction;
    expect(check).toMatchObject({ mode: 'check', state: 'done', minutes: 0, exercises: [] });
    expect(check.plan).toMatchObject({ kind: 'diagnostic', segments: [] });
    // A check due, a training finished today: the training is what was done.
    const trained = [session('t', 'training', `${TODAY}T07:00:00`, `${TODAY}T07:20:00`)];
    expect(planDay(input({ diagnosticDates: [], todaySessions: trained })).reaction).toMatchObject({ mode: 'training', state: 'done' });
  });

  it('a session of the other card or a free one finished today does not do this card', () => {
    for (const kind of ['free', 'logic', 'mock'] as const) {
      expect(planDay(input({ todaySessions: [session('x', kind, `${TODAY}T07:00:00`, `${TODAY}T07:20:00`)] })).reaction.state, kind).toBe('todo');
    }
  });

  it('midnight: a training started yesterday at 23:50 and finished today at 00:10 is yesterday’s — the card is to do', () => {
    const late = session('late', 'training', `${shift(1)}T23:50:00`, `${TODAY}T00:10:00`);
    const day = planDay(input({ todaySessions: [late], todayBlocks: [part('late', 'pzmr', ['warmup']), part('late', 'szmr')] }));
    expect(day.reaction.state).toBe('todo');
    expect(day.reaction.plan).toEqual(planDay(input()).reaction.plan);
    expect(day.next).toBe('logic');
  });
});

describe('planDay: the plan recomputed after any done parts is the first one without them (property)', () => {
  const moduleState = (m: ModuleId): fc.Arbitrary<ModuleState> =>
    fc
      .record({
        lSaved: fc.integer({ min: 0, max: 30 }),
        plateau: fc.boolean(),
        lastTrainedAt: fc.option(fc.integer({ min: 1, max: 20 }).map((n) => daysAgo(n)), { nil: null }),
        lifetimeBlocks: fc.integer({ min: 0, max: 6 }),
      })
      .map((r) => ({ ...defaultModuleState(m), ...r }));
  const statesArb = fc.record(Object.fromEntries(MODULE_IDS.map((m) => [m, moduleState(m)])) as { [K in ModuleId]: fc.Arbitrary<ModuleState> });
  const phaseArb = fc.record({
    p: fc.constantFrom<PhaseId>('base', 'development', 'overload', 'taper'),
    dayNumber: fc.integer({ min: 1, max: 90 }),
  });
  const runsArb = fc.array(fc.integer({ min: 1, max: 30 }).map((n) => daysAgo(n)), { maxLength: 4 }).map((r) => [...r].sort());
  /** For each segment: done or not, its number of parts, extra flags of a stored part. */
  const doneArb = fc.array(
    fc.record({ done: fc.boolean(), parts: fc.integer({ min: 1, max: 3 }), extra: fc.subarray<BlockFlag>(['discarded', 'timing_unreliable', 'fatigued', 'calibration']) }),
    { minLength: 6, maxLength: 6 },
  );

  /** The stored parts of a segment: with its purpose's flags; a plateau mix alternates plain and overload parts. */
  const partsOf = (s: Segment, n: number, extra: readonly BlockFlag[]): DayBlock[] =>
    Array.from({ length: n }, (_, k) => {
      const own: BlockFlag[] =
        s.purpose === 'warmup' ? ['warmup'] : s.purpose === 'test_format' ? ['test_format'] : s.purpose === 'finisher' || (s.overload === 'mix' && k % 2 === 1) ? ['overload'] : [];
      return part('t', s.module, [...own, ...extra]);
    });

  it('segments, minutes, exercises and state follow the parts done; nothing else changes', () => {
    fc.assert(
      fc.property(statesArb, phaseArb, runsArb, doneArb, (moduleStates, ph, testFormatRuns, done) => {
        const base = input({ moduleStates, phase: phase(ph.p, { dayNumber: ph.dayNumber }), testFormatRuns });
        const first = planDay(base).reaction;
        const segments = first.plan.segments;
        const blocks = segments.flatMap((s, i) => (done[i]?.done === true ? partsOf(s, done[i].parts, done[i].extra) : []));
        const again = planDay({ ...base, todaySessions: [session('t', 'training', `${TODAY}T09:00:00`)], todayBlocks: blocks }).reaction;
        const left = segments.filter((_, i) => done[i]?.done !== true);
        expect(again.plan.segments).toEqual(left);
        expect(again.exercises).toEqual(left.map((s) => s.module));
        expect(again.minutes).toBeLessThanOrEqual(first.minutes);
        if (left.length === segments.length) expect(again.minutes).toBe(first.minutes);
        const state = left.length === 0 ? 'done' : left.length === segments.length ? 'todo' : 'started';
        expect(again.state).toBe(state);
        expect(again.plan.seed).toBe(state === 'started' ? deriveSeed(first.plan.seed, 'resume:1') : first.plan.seed);
        expect({ ...again.plan, seed: 0, segments: [] }).toEqual({ ...first.plan, seed: 0, segments: [] });
      }),
      { numRuns: 1000 },
    );
  });
});

describe('«Как на тесте» once a week (spec §5.7; planDay with it is task I3, ruling U-R43)', () => {
  /** A day with no test yet, three days with a finished card 1 behind, no test date, nothing put off. */
  const due = (over: Partial<Parameters<typeof isMockDue>[0]> = {}): boolean =>
    isMockDue({ today: TODAY, lastMockAt: null, logicDays: 3, daysToTest: null, postponedOn: null, ...over });

  it('the constants of §5.7', () => {
    expect(MOCK_EVERY_DAYS).toBe(7);
    expect(MOCK_FIRST_AFTER_LOGIC_DAYS).toBe(2);
  });

  it('no test yet: due once two days with a finished card «Счёт и логика» are behind (from the third day)', () => {
    expect(due({ logicDays: 0 })).toBe(false);
    expect(due({ logicDays: 1 })).toBe(false);
    expect(due({ logicDays: 2 })).toBe(true);
    expect(due({ logicDays: 9 })).toBe(true);
  });

  it('after a saved test: due when 7 calendar days or more have passed since it and card 1 was done with sets on two days since (U-R50)', () => {
    expect(due({ lastMockAt: daysAgo(6), logicDays: 30 })).toBe(false);
    expect(due({ lastMockAt: daysAgo(7), logicDays: 0 })).toBe(false);
    expect(due({ lastMockAt: daysAgo(7), logicDays: 1 })).toBe(false);
    expect(due({ lastMockAt: daysAgo(7), logicDays: 2 })).toBe(true);
    expect(due({ lastMockAt: daysAgo(20), logicDays: 1 })).toBe(false);
    expect(due({ lastMockAt: daysAgo(20) })).toBe(true);
    // Calendar days, not 24-hour spans: late on the day before the week is up still counts as six days.
    expect(due({ lastMockAt: `${shift(7)}T23:50:00` })).toBe(true);
    expect(due({ lastMockAt: `${shift(6)}T00:10:00` })).toBe(false);
    // A test today: not again.
    expect(due({ lastMockAt: daysAgo(0) })).toBe(false);
  });

  it('a test from «Упражнения» counts: the week runs from it (lastMockAt is the last saved test of any origin)', () => {
    // The weekly test was 10 days ago, one from «Упражнения» 3 days ago: the next is due 7 days after the latter.
    expect(due({ lastMockAt: daysAgo(3) })).toBe(false);
    expect(isMockDue({ today: shift(-4), lastMockAt: daysAgo(3), logicDays: 9, daysToTest: null, postponedOn: null })).toBe(true);
    expect(isMockDue({ today: shift(-3), lastMockAt: daysAgo(3), logicDays: 9, daysToTest: null, postponedOn: null })).toBe(false);
  });

  it('a learner who trains once a week gets sets on two of those days for each test: the test never crowds the sets out (U-R50)', () => {
    let lastMockAt: string | null = null;
    let logicDays = 0;
    const weeks: Array<'mock' | 'sets'> = [];
    for (let week = 0; week < 12; week++) {
      const today = shift(-7 * week);
      if (isMockDue({ today, lastMockAt, logicDays, daysToTest: null, postponedOn: null })) {
        weeks.push('mock');
        lastMockAt = `${today}T10:00:00`;
        logicDays = 0;
      } else {
        weeks.push('sets');
        logicDays += 1;
      }
    }
    expect(weeks).toEqual(['sets', 'sets', 'mock', 'sets', 'sets', 'mock', 'sets', 'sets', 'mock', 'sets', 'sets', 'mock']);
    // A daily learner still has the test once a week.
    lastMockAt = `${TODAY}T10:00:00`;
    logicDays = 0;
    const days: number[] = [];
    for (let day = 1; day <= 21; day++) {
      const today = shift(-day);
      if (isMockDue({ today, lastMockAt, logicDays, daysToTest: null, postponedOn: null })) {
        days.push(day);
        lastMockAt = `${today}T10:00:00`;
        logicDays = 0;
      } else logicDays += 1;
    }
    expect(days).toEqual([7, 14, 21]);
  });

  it('never the day before the test nor on it (daysToTest ≤ 1); two days before it is', () => {
    expect(due({ daysToTest: 1 })).toBe(false);
    expect(due({ daysToTest: 0 })).toBe(false);
    expect(due({ daysToTest: -3 })).toBe(false);
    expect(due({ daysToTest: 2 })).toBe(true);
    expect(due({ daysToTest: 40, lastMockAt: daysAgo(8) })).toBe(true);
    expect(due({ daysToTest: 1, lastMockAt: daysAgo(8) })).toBe(false);
  });

  it('not on the day it was put off to the usual sets («Не сегодня»); due again the next day', () => {
    expect(due({ postponedOn: TODAY })).toBe(false);
    expect(due({ postponedOn: TODAY, lastMockAt: daysAgo(9) })).toBe(false);
    expect(due({ postponedOn: shift(1) })).toBe(true);
    expect(isMockDue({ today: shift(-1), lastMockAt: null, logicDays: 3, daysToTest: null, postponedOn: TODAY })).toBe(true);
  });

  it('planMock: one segment of «Как на тесте», the seed of the k-th test started (k = startedMocks + 1), no phase', () => {
    expect(planMock(0)).toEqual({ kind: 'mock', seed: hashString('mock:1'), segments: [{ module: 'mock', purpose: 'mock', budgetMs: 0 }] });
    expect(planMock(4).seed).toBe(hashString('mock:5'));
    // An abandoned test is a started one: the next one has other tasks.
    expect(planMock(5).seed).not.toBe(planMock(4).seed);
    expect(planMock(4)).not.toHaveProperty('phase');
    for (const n of [-1, 1.5, Number.NaN]) expect(() => planMock(n)).toThrow(RangeError);
  });
});

/** A set segment of card 1 (§6.2): a fixed volume of `items` tasks. */
const set = (module: LogicExerciseId, items: number = SET_SIZE[module]): Segment => ({ module, purpose: 'logic', budgetMs: 0, items });
const setsOf = (p: DayPart): string[] => p.plan.segments.map((s) => `${s.module}:${String(s.items)}`);
/** A set block stored today: `items` tasks of `module` in session `sessionId`. */
const setBlock = (sessionId: string, module: LogicExerciseId, items: number): DayBlock => ({ sessionId, module, flags: [], items });

describe('logicPriority (spec §6.2, ruling U-R47): staleness without a cap plus weakness', () => {
  it('days since the last set / 2 + clamp((1400 − R)/400, 0, 1); no set yet counts as `untrainedDays` days, 8 when not given', () => {
    expect(LOGIC_GOAL_RATING).toBe(1400);
    const p = (s: Partial<ExerciseState>): number => logicPriority({ ...defaultExerciseState('percent'), ...s }, TODAY);
    expect(p({})).toBe(4 + 1);
    expect(logicPriority(defaultExerciseState('percent'), TODAY, 12)).toBe(6 + 1);
    expect(p({ lastTrainedAt: daysAgo(3), rating: 1200 })).toBe(1.5 + 0.5);
    expect(p({ lastTrainedAt: daysAgo(2), rating: 1300 })).toBe(1 + 0.25);
    // No cap on the staleness: twenty days count as twenty; the weakness stops at 0 and 1.
    expect(p({ lastTrainedAt: daysAgo(20), rating: 1400 })).toBe(10);
    expect(p({ lastTrainedAt: daysAgo(10), rating: 1900 })).toBe(5);
    expect(p({ lastTrainedAt: daysAgo(0), rating: 600 })).toBe(1);
    // Calendar days: late yesterday is one day.
    expect(p({ lastTrainedAt: `${shift(1)}T23:50:00`, rating: 1400 })).toBe(0.5);
  });
});

describe('planLogic and the card «Счёт и логика» on a usual day (spec §6.2, §2.1)', () => {
  it('a fresh start: «Устный счёт», then the numeric, verbal and numeric exercises first in their lists; about 38 minutes at twice the time (0.5.1)', () => {
    const day = planDay(input());
    const plan = { kind: 'logic', seed: hashString('2026-11-27:logic:4'), phase: 'base', segments: [set('mental'), set('written'), set('words'), set('percent')] };
    expect(day.logic).toEqual({ part: 'logic', mode: 'sets', plan, state: 'todo', minutes: 6 + 12 + 6 + 10 + 4, exercises: ['mental', 'written', 'words', 'percent'] });
    expect(planLogic({ states: LOGIC_FRESH.states, today: TODAY, seed: plan.seed, phase: BASE })).toEqual(plan);
    expect(day.next).toBe('logic');
  });

  it('the order: «Устный счёт» → the first numeric → the verbal one → the second numeric, by priority; 38 minutes for the example of §6.1 without durations', () => {
    const states = exercises({
      written: { lastTrainedAt: daysAgo(1) },
      percent: { lastTrainedAt: daysAgo(6) },
      problems: { lastTrainedAt: daysAgo(5) },
      numseries: { lastTrainedAt: daysAgo(2) },
      words: { lastTrainedAt: daysAgo(4) },
      proverbs: { lastTrainedAt: daysAgo(1) },
      inference: { lastTrainedAt: daysAgo(2) },
      details: { lastTrainedAt: daysAgo(3) },
    });
    const day = planDay(input({ logic: { states, setDurationsMs: {} } })).logic;
    expect(day.exercises).toEqual(['mental', 'percent', 'words', 'problems']);
    // No durations: the defaults at twice the time (0.5.1), 6 + 10 + 6 + 12 and a minute a set; 21 at the base time.
    expect(day.minutes).toBe(38);
    // The numeric and the verbal exercises come from their own lists only; «Устный счёт» from neither.
    expect(NUMERIC_EXERCISES).toEqual(['written', 'percent', 'problems', 'numseries']);
    expect(VERBAL_EXERCISES).toEqual(['words', 'proverbs', 'inference', 'details']);
  });

  it('a tie: the one not trained longer (never trained is the longest), then the order of the list', () => {
    // Priority 3 both: six days and strong, four days and weak.
    const equal = exercises({ written: { lastTrainedAt: daysAgo(4) }, percent: { lastTrainedAt: daysAgo(6), rating: 1400 }, problems: { lastTrainedAt: daysAgo(1) }, numseries: { lastTrainedAt: daysAgo(1) } });
    expect(planDay(input({ logic: { states: equal, setDurationsMs: {} } })).logic.exercises).toEqual(['mental', 'percent', 'words', 'written']);
    // Never trained against the stalest one of the group with sets, both weak: ten days each; the one never trained first.
    const never = exercises({ written: { lastTrainedAt: daysAgo(10) }, percent: { lastTrainedAt: daysAgo(2) }, numseries: { lastTrainedAt: daysAgo(1) } });
    expect(planDay(input({ logic: { states: never, setDurationsMs: {} } })).logic.exercises).toEqual(['mental', 'problems', 'words', 'written']);
  });

  it('no set yet counts as the larger of 8 days and the stalest exercise of its group that has sets (ruling U-R47)', () => {
    // «Слова» 12 days without a set, weak: «Внимание к деталям», never trained, counts as 12 days too and comes first.
    const twelve = exercises({ words: { lastTrainedAt: daysAgo(12) }, proverbs: { lastTrainedAt: daysAgo(1) }, inference: { lastTrainedAt: daysAgo(1) } });
    expect(planDay(input({ logic: { states: twelve, setDurationsMs: {} } })).logic.exercises[2]).toBe('details');
    // Under 8 days the stalest one does not raise it: 8 days, still first against five.
    const five = exercises({ words: { lastTrainedAt: daysAgo(5) }, proverbs: { lastTrainedAt: daysAgo(1) }, inference: { lastTrainedAt: daysAgo(1) } });
    expect(planDay(input({ logic: { states: five, setDurationsMs: {} } })).logic.exercises[2]).toBe('details');
  });

  it('a stronger exercise long without a set comes back: its staleness is not capped (ruling U-R47)', () => {
    // A learner who comes back after weeks: «Слова» strong, 30 days; the weak ones 27, 24 and 21 days.
    const states = exercises({
      words: { lastTrainedAt: daysAgo(30), rating: 1400 },
      proverbs: { lastTrainedAt: daysAgo(27) },
      inference: { lastTrainedAt: daysAgo(24) },
      details: { lastTrainedAt: daysAgo(21) },
    });
    expect(planDay(input({ logic: { states, setDurationsMs: {} } })).logic.exercises[2]).toBe('words');
  });

  it('weakness moves an exercise forward by two days at most: a strong one two days staler wins the tie', () => {
    const states = (strongDays: number): Exercises =>
      exercises({
        written: { lastTrainedAt: daysAgo(strongDays), rating: 1400 },
        percent: { lastTrainedAt: daysAgo(2) },
        problems: { lastTrainedAt: daysAgo(1) },
        numseries: { lastTrainedAt: daysAgo(1) },
        words: { lastTrainedAt: daysAgo(strongDays), rating: 1400 },
        proverbs: { lastTrainedAt: daysAgo(2) },
        inference: { lastTrainedAt: daysAgo(1) },
        details: { lastTrainedAt: daysAgo(1) },
      });
    expect(planDay(input({ logic: { states: states(4), setDurationsMs: {} } })).logic.exercises).toEqual(['mental', 'written', 'words', 'percent']);
    expect(planDay(input({ logic: { states: states(3), setDurationsMs: {} } })).logic.exercises).toEqual(['mental', 'percent', 'proverbs', 'written']);
  });

  it('the seed: hashString(today + ":logic:" + the sessions before today), not the seed of card 2', () => {
    const day = planDay(input({ sessionsBefore: 9 }));
    expect(day.logic.plan.seed).toBe(hashString('2026-11-27:logic:9'));
    expect(day.logic.plan.seed).not.toBe(day.reaction.plan.seed);
    expect(planDay(input({ sessionsBefore: 10 })).logic.plan.seed).not.toBe(day.logic.plan.seed);
  });

  it('the taper (9 days and fewer before the test): «Устный счёт», one numeric, one verbal; the test day: «Устный счёт» only', () => {
    for (const daysToTest of [9, 5, 1]) {
      const taper = planDay(input({ phase: phase('taper', { reason: 'taper', daysToTest }), testDate: shift(-daysToTest) })).logic;
      expect(taper.exercises, String(daysToTest)).toEqual(['mental', 'written', 'words']);
      expect(taper.minutes).toBe(6 + 12 + 6 + 3);
      expect(taper.plan).toMatchObject({ kind: 'logic', phase: 'taper' });
    }
    const testDay = planDay(input({ phase: phase('taper', { reason: 'taper', daysToTest: 0 }), testDate: TODAY })).logic;
    expect(testDay).toMatchObject({ mode: 'sets', state: 'todo', exercises: ['mental'], minutes: 6 + 1 });
    expect(setsOf(testDay)).toEqual(['mental:20']);
    // Ten days before the test is «Перегрузка»: the usual four.
    expect(planDay(input({ phase: phase('overload', { reason: 'test_soon', daysToTest: 10 }) })).logic.exercises).toHaveLength(4);
  });
});

describe('setMinutes and the minutes of card 1 (§2.1 «Минут (оценка)», §6.2)', () => {
  it('the default until two sets are behind: the table of §2.1 at twice the time, the start pace PACE_MIN (0.5.1)', () => {
    // §2.1 at the base time: mental 3, written 6, percent 5, problems 6, numseries 4, words 3, proverbs 4, inference 4, details 3.
    expect(SET_MINUTES).toEqual({ mental: 6, written: 12, percent: 10, problems: 12, numseries: 8, words: 6, proverbs: 8, inference: 8, details: 6 });
    for (const e of LOGIC_EXERCISE_IDS) expect(setMinutes(e, []), e).toBe(SET_MINUTES[e]);
    expect(setMinutes('percent', [60_000])).toBe(10);
  });

  it('from the third set on: the median of the last five durations at most, rounded up to a minute', () => {
    expect(setMinutes('percent', [180_000, 250_000])).toBe(4);
    expect(setMinutes('percent', [240_000, 240_000])).toBe(4);
    expect(setMinutes('percent', [240_001, 240_001])).toBe(5);
    // The two long sets of the start are older than the last five.
    expect(setMinutes('written', [600_000, 600_000, 120_000, 130_000, 140_000, 150_000, 160_000])).toBe(3);
    expect(setMinutes('written', [600_000, 120_000, 130_000, 140_000, 600_000])).toBe(3);
  });

  it('a duration that cannot be one (a clock moved back, a damaged date) is left out', () => {
    expect(setMinutes('words', [Number.NaN, -5_000, 0, 300_000])).toBe(6);
    expect(setMinutes('words', [Number.NaN, 300_000, Number.POSITIVE_INFINITY, 360_000])).toBe(6);
  });

  it('the card: the sum of the estimates plus a minute for each exercise (its rule and its result)', () => {
    const logic: LogicDayInput = { states: exercises(), setDurationsMs: { mental: [240_000, 300_000, 200_000], written: [400_000, 410_000], details: [900_000, 900_000] } };
    // mental and written by their durations; words and percent have fewer than two: the defaults, 6 and 10.
    expect(planDay(input({ logic })).logic.minutes).toBe(4 + 7 + 6 + 10 + 4);
  });
});

describe('the card «Счёт и логика»: what was done today (§6.6)', () => {
  const logicSession = session('l', 'logic', `${TODAY}T09:00:00`);
  const today = (blocks: DayBlock[], sessions: DaySession[] = [logicSession]): DayPart => planDay(input({ todaySessions: sessions, todayBlocks: blocks })).logic;

  it('a set whose tasks are all stored in a logic session leaves the plan; fewer — the segment stays with the rest; the card is started', () => {
    const day = today([setBlock('l', 'mental', 20), setBlock('l', 'written', 4)]);
    expect(day.state).toBe('started');
    expect(setsOf(day)).toEqual(['written:2', 'words:16', 'percent:10']);
    expect(day.exercises).toEqual(['written', 'words', 'percent']);
    // A part of a set counts its share of the estimate, and its minute.
    expect(day.minutes).toBe(4 + 1 + (6 + 1) + (10 + 1));
    const base = planDay(input()).logic.plan;
    expect(day.plan.seed).toBe(deriveSeed(base.seed, 'resume:1'));
    expect({ ...day.plan, seed: 0, segments: [] }).toEqual({ ...base, seed: 0, segments: [] });
  });

  it('a set played in two blocks (an Esc, then the rest) is done once its tasks add up', () => {
    expect(setsOf(today([setBlock('l', 'mental', 12)]))[0]).toBe('mental:8');
    expect(setsOf(today([setBlock('l', 'mental', 12), setBlock('l', 'mental', 8)]))[0]).toBe('written:6');
  });

  it('only the sets of a logic session count: a free set or a training today leaves the plan whole', () => {
    const sessions = [session('f', 'free', `${TODAY}T08:00:00`, `${TODAY}T08:10:00`), session('t', 'training', `${TODAY}T09:00:00`)];
    const day = today([setBlock('f', 'mental', 20), setBlock('t', 'percent', 10), setBlock('gone', 'words', 16)], sessions);
    expect(day.state).toBe('todo');
    expect(day.plan).toEqual(planDay(input()).logic.plan);
  });

  it('a block stored with no task yet makes the card started, its plan unchanged', () => {
    const day = today([setBlock('l', 'mental', 0)]);
    expect(day.state).toBe('started');
    expect(setsOf(day)).toEqual(setsOf(planDay(input()).logic));
  });

  it('done when every set is stored: no plan left, no minutes; Enter then starts card 2', () => {
    const day = planDay(input({ todaySessions: [logicSession], todayBlocks: [setBlock('l', 'mental', 20), setBlock('l', 'written', 6), setBlock('l', 'words', 16), setBlock('l', 'percent', 10)] }));
    expect(day.logic).toMatchObject({ mode: 'sets', state: 'done', minutes: 0, exercises: [] });
    expect(day.logic.plan).toMatchObject({ kind: 'logic', phase: 'base', segments: [] });
    expect(day.next).toBe('reaction');
  });

  it('done when a logic session finished today, whatever is left; a training or a free session finished today does not do it', () => {
    const finished = session('l', 'logic', `${TODAY}T09:00:00`, `${TODAY}T09:20:00`);
    expect(today([setBlock('l', 'mental', 20)], [finished])).toMatchObject({ mode: 'sets', state: 'done', minutes: 0, exercises: [] });
    for (const kind of ['training', 'free', 'diagnostic'] as const) {
      expect(today([], [session('x', kind, `${TODAY}T07:00:00`, `${TODAY}T07:20:00`)]).state, kind).toBe('todo');
    }
  });

  it('midnight: sets of a session started yesterday at 23:50 are yesterday’s — the card is to do', () => {
    const late = session('late', 'logic', `${shift(1)}T23:50:00`, `${TODAY}T00:10:00`);
    const day = today([setBlock('late', 'mental', 20)], [late]);
    expect(day.state).toBe('todo');
    expect(day.plan).toEqual(planDay(input()).logic.plan);
  });
});

describe('planDay: the card Enter starts (§6.6)', () => {
  const logicDone = session('l', 'logic', `${TODAY}T08:00:00`, `${TODAY}T08:20:00`);
  const trainingDone = session('t', 'training', `${TODAY}T09:00:00`, `${TODAY}T09:20:00`);
  const next = (sessions: DaySession[], blocks: DayBlock[] = []) => planDay(input({ todaySessions: sessions, todayBlocks: blocks })).next;

  it('the first card not done, «Счёт и логика» first; null when both are done', () => {
    expect(next([])).toBe('logic');
    expect(next([session('l', 'logic', `${TODAY}T08:00:00`)], [setBlock('l', 'mental', 20)])).toBe('logic');
    expect(next([logicDone])).toBe('reaction');
    expect(next([trainingDone])).toBe('logic');
    expect(next([logicDone, trainingDone])).toBeNull();
  });
});

describe('planDay: «Как на тесте» as card 1 (§5.7, §6.5; moved from task I5a, ruling U-R43)', () => {
  /** No test yet, two days with a finished card 1 behind: due today. */
  const DUE: MockDayInput = { lastMockAt: null, logicDays: 2, postponedOn: null, startedMocks: 0 };

  it('on the day it is due card 1 is «Как на тесте»: planMock, about 20 minutes, no sets', () => {
    const day = planDay(input({ mock: DUE }));
    expect(day.logic).toEqual({ part: 'logic', mode: 'mock', plan: planMock(0), state: 'todo', minutes: MOCK_MINUTES, exercises: ['mock'] });
    expect(MOCK_MINUTES).toBe(20);
    expect(day.logic.plan.segments.some((s) => s.purpose === 'logic')).toBe(false);
    expect(day.next).toBe('logic');
    expect(planDay(input({ mock: { ...DUE, startedMocks: 3 } })).logic.plan).toEqual(planMock(3));
  });

  it('put off today («Не сегодня»): the usual sets; not due yet: the usual sets', () => {
    expect(planDay(input({ mock: { ...DUE, postponedOn: TODAY } })).logic).toEqual(planDay(input()).logic);
    expect(planDay(input({ mock: { ...DUE, logicDays: 1 } })).logic.mode).toBe('sets');
  });

  it('never the day before the test date nor on it; two days before it is due', () => {
    expect(planDay(input({ mock: DUE, testDate: shift(-1) })).logic.mode).toBe('sets');
    expect(planDay(input({ mock: DUE, testDate: TODAY })).logic.mode).toBe('sets');
    expect(planDay(input({ mock: DUE, testDate: shift(-2) })).logic.mode).toBe('mock');
  });

  it('done when a test finished today: its card, no plan left', () => {
    const finished = session('m', 'mock', `${TODAY}T09:00:00`, `${TODAY}T09:20:00`);
    const day = planDay(input({ mock: DUE, todaySessions: [finished], todayBlocks: [{ sessionId: 'm', module: 'mock', flags: [], items: 12 }] }));
    expect(day.logic).toMatchObject({ mode: 'mock', state: 'done', minutes: 0, exercises: [] });
    expect(day.logic.plan).toMatchObject({ kind: 'mock', segments: [] });
    expect(day.next).toBe('reaction');
  });

  it('a test finished today does the card even when none was due (one from «Упражнения»), before task I5b too (mock: null)', () => {
    const finished = session('m', 'mock', `${TODAY}T09:00:00`, `${TODAY}T09:20:00`);
    for (const mock of [null, { ...DUE, logicDays: 0 }]) {
      expect(planDay(input({ mock, todaySessions: [finished] })).logic, mock === null ? 'no input' : 'not due').toMatchObject({ mode: 'mock', state: 'done', plan: { kind: 'mock', segments: [] } });
    }
  });

  it('an abandoned test leaves the card to do, with the seed of the next test; the sets finished on a day the test was due do the card', () => {
    const abandoned = session('m', 'mock', `${TODAY}T09:00:00`);
    expect(planDay(input({ mock: { ...DUE, startedMocks: 1 }, todaySessions: [abandoned] })).logic).toMatchObject({ mode: 'mock', state: 'todo', plan: planMock(1) });
    const sets = session('l', 'logic', `${TODAY}T08:00:00`, `${TODAY}T08:20:00`);
    expect(planDay(input({ mock: DUE, todaySessions: [sets] })).logic).toMatchObject({ mode: 'sets', state: 'done' });
  });
});

describe('the card «Счёт и логика» recomputed after any stored tasks is the first one without them (property)', () => {
  const stateArb = (e: LogicExerciseId): fc.Arbitrary<ExerciseState> =>
    fc
      .record({
        rating: fc.integer({ min: 600, max: 2000 }),
        lastTrainedAt: fc.option(fc.integer({ min: 1, max: 20 }).map((n) => daysAgo(n)), { nil: null }),
      })
      .map((r) => ({ ...defaultExerciseState(e), ...r }));
  const statesArb = fc.record(Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, stateArb(e)])) as { [K in LogicExerciseId]: fc.Arbitrary<ExerciseState> });
  const phaseArb = fc.oneof(
    fc.constant(BASE),
    fc.constant(phase('development')),
    fc.integer({ min: 0, max: 9 }).map((daysToTest) => phase('taper', { reason: 'taper', daysToTest })),
  );
  /** For each of at most four segments: the tasks stored today (0 — none) and whether they came in two blocks. */
  const storedArb = fc.array(fc.record({ tasks: fc.integer({ min: 0, max: 22 }), split: fc.boolean() }), { minLength: 4, maxLength: 4 });

  it('segments, items, minutes, exercises and state follow the tasks stored; nothing else changes', () => {
    fc.assert(
      fc.property(statesArb, phaseArb, storedArb, (states, ph, stored) => {
        const base = input({ phase: ph, logic: { states, setDurationsMs: {} } });
        const first = planDay(base).logic;
        const segments = first.plan.segments;
        const blocks = segments.flatMap((s, i) => {
          const { tasks, split } = stored[i] ?? { tasks: 0, split: false };
          if (tasks === 0) return [];
          const one = split ? Math.floor(tasks / 2) : tasks;
          return [setBlock('l', s.module as LogicExerciseId, one), ...(split ? [setBlock('l', s.module as LogicExerciseId, tasks - one)] : [])];
        });
        const again = planDay({ ...base, todaySessions: [session('l', 'logic', `${TODAY}T09:00:00`)], todayBlocks: blocks }).logic;
        const left = segments.flatMap((s, i) => {
          const rest = (s.items ?? 0) - (stored[i]?.tasks ?? 0);
          return rest > 0 ? [{ ...s, items: rest }] : [];
        });
        expect(again.plan.segments).toEqual(left);
        expect(again.exercises).toEqual(left.map((s) => s.module));
        expect(again.minutes).toBeLessThanOrEqual(first.minutes);
        if (blocks.length === 0) expect(again.minutes).toBe(first.minutes);
        const state = left.length === 0 ? 'done' : blocks.length === 0 ? 'todo' : 'started';
        expect(again.state).toBe(state);
        expect(again.plan.seed).toBe(state === 'started' ? deriveSeed(first.plan.seed, 'resume:1') : first.plan.seed);
        expect({ ...again.plan, seed: 0, segments: [] }).toEqual({ ...first.plan, seed: 0, segments: [] });
      }),
      { numRuns: 1000 },
    );
  });
});
