import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  PHONE_NUMERIC_EXERCISES,
  isMockDue,
  planDay,
  planLogic,
  planMock,
  type DayBlock,
  type DayInput,
  type DaySession,
  type MockDayInput,
} from './dayPlan';
import { defaultModuleState } from './derive';
import { defaultExerciseState, type ExerciseState } from './deriveLogic';
import type { PhaseId, PhaseInfo } from './phases';
import { onProfile, type ModuleState, type SessionPlan } from './planner';
import { hashString } from './rng';
import {
  BLOCK_MODULE_IDS,
  LOGIC_EXERCISE_IDS,
  MODULE_IDS,
  VERBAL_EXERCISES,
  type BlockFlag,
  type LogicExerciseId,
  type ModuleId,
  type Profile,
  type SessionKind,
} from './types';

/**
 * The plan of the day on the phone (phone spec §3.2, decision M-R3): one card, «Счёт и логика» without «Счёт на бумаге»;
 * its exercises chosen by the rule of 0.4.0 §6.2 from the phone's list; «Как на тесте» on the same days; every plan marked
 * `profile: 'mobile'`. The laptop's plan is the one it always was.
 */

const TODAY = '2026-11-28';
function shift(n: number): string {
  const d = new Date(2026, 10, 28 - n);
  const two = (x: number): string => String(x).padStart(2, '0');
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
const daysAgo = (n: number): string => `${shift(n)}T12:00:00`;

const phase = (p: PhaseId, over: Partial<PhaseInfo> = {}): PhaseInfo => ({ phase: p, reason: 'weak_spots', dayNumber: 30, daysToTest: null, uncalibrated: [], ...over });
const FRESH_MODULES = Object.fromEntries(MODULE_IDS.map((m) => [m, defaultModuleState(m)])) as Record<ModuleId, ModuleState>;
const FRESH_LOGIC = Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, defaultExerciseState(e)])) as Record<LogicExerciseId, ExerciseState>;

function input(over: Partial<DayInput> = {}): DayInput {
  return {
    today: TODAY,
    phase: phase('base', { reason: 'first_days', dayNumber: 1 }),
    moduleStates: FRESH_MODULES,
    todaySessions: [],
    todayBlocks: [],
    sessionsBefore: 0,
    diagnosticDates: [],
    diagnosticsStarted: 0,
    testDate: null,
    checkPostponedOn: null,
    layout: { primary: 'keyboard', rotation: true, trainingDay: 1 },
    testFormatRuns: [],
    logic: { states: FRESH_LOGIC, setDurationsMs: {} },
    mock: null,
    ...over,
  };
}
const phone = (over: Partial<DayInput> = {}): DayInput => input({ ...over, profile: 'mobile' });
const exercisesOf = (plan: SessionPlan): string[] => plan.segments.map((s) => s.module);

// ---------- arbitrary days: any history of the nine exercises, any phase, any part of today done ----------

const arbIso = fc.integer({ min: 0, max: 40 }).map(daysAgo);
const arbExercise = (e: LogicExerciseId): fc.Arbitrary<ExerciseState> =>
  fc.record({ rating: fc.integer({ min: 500, max: 2100 }), sets: fc.nat({ max: 60 }), lastTrainedAt: fc.option(arbIso, { nil: null }) }).map((r) => ({
    ...defaultExerciseState(e),
    ...r,
    sets: r.lastTrainedAt === null ? 0 : Math.max(1, r.sets),
  }));
const arbStates = fc.tuple(...LOGIC_EXERCISE_IDS.map(arbExercise)).map((list) => Object.fromEntries(list.map((s) => [s.exercise, s])) as Record<LogicExerciseId, ExerciseState>);
const arbPhase: fc.Arbitrary<PhaseInfo> = fc.oneof(
  fc.constantFrom<PhaseId>('base', 'development', 'overload').map((p) => phase(p)),
  fc.integer({ min: 0, max: 10 }).map((d) => phase('taper', { reason: 'taper', daysToTest: d })),
);
const arbKind = fc.constantFrom<SessionKind>('logic', 'mock', 'training', 'free', 'diagnostic');
const arbFlags = fc.subarray<BlockFlag>(['warmup', 'test_format', 'overload']);
const arbToday: fc.Arbitrary<{ sessions: DaySession[]; blocks: DayBlock[] }> = fc
  .array(fc.record({ kind: arbKind, ended: fc.boolean(), blocks: fc.array(fc.record({ module: fc.constantFrom(...BLOCK_MODULE_IDS), flags: arbFlags, items: fc.nat({ max: 20 }) }), { maxLength: 4 }) }), { maxLength: 3 })
  .map((list) => ({
    sessions: list.map((s, i) => ({ id: `s${String(i)}`, kind: s.kind, startedAt: `${TODAY}T${String(8 + i).padStart(2, '0')}:00:00`, endedAt: s.ended ? `${TODAY}T${String(8 + i).padStart(2, '0')}:30:00` : null })),
    blocks: list.flatMap((s, i) => s.blocks.map((b) => ({ ...b, sessionId: `s${String(i)}` }))),
  }));
const arbMock: fc.Arbitrary<MockDayInput | null> = fc.option(
  fc.record({ lastMockAt: fc.option(arbIso, { nil: null }), logicDays: fc.nat({ max: 6 }), postponedOn: fc.option(fc.constantFrom(TODAY, shift(1)), { nil: null }), startedMocks: fc.nat({ max: 5 }) }),
  { nil: null },
);
const arbDay: fc.Arbitrary<DayInput> = fc
  .record({
    states: arbStates,
    phase: arbPhase,
    today: arbToday,
    sessionsBefore: fc.nat({ max: 200 }),
    diagnosticDates: fc.array(arbIso, { maxLength: 3 }).map((d) => [...d].sort()),
    testDate: fc.option(fc.integer({ min: -3, max: 40 }).map(shift), { nil: null }),
    mock: arbMock,
  })
  .map((r) =>
    input({
      phase: r.phase,
      todaySessions: r.today.sessions,
      todayBlocks: r.today.blocks,
      sessionsBefore: r.sessionsBefore,
      diagnosticDates: r.diagnosticDates,
      diagnosticsStarted: r.diagnosticDates.length,
      testDate: r.testDate,
      logic: { states: r.states, setDurationsMs: {} },
      mock: r.mock,
    }),
  );
const RUNS = { numRuns: 1000 };

describe('onProfile (phone spec §3.2)', () => {
  const plan: SessionPlan = { kind: 'logic', seed: 1, phase: 'base', segments: [{ module: 'mental', purpose: 'logic', budgetMs: 0, items: 20 }] };

  it('the laptop: the same object, untouched', () => {
    expect(onProfile(plan, 'desktop')).toBe(plan);
    expect('profile' in onProfile(plan, 'desktop')).toBe(false);
  });

  it('the phone: a copy that carries profile «mobile»; the plan given is not changed', () => {
    const marked = onProfile(plan, 'mobile');
    expect(marked).not.toBe(plan);
    expect(marked).toEqual({ ...plan, profile: 'mobile' });
    expect('profile' in plan).toBe(false);
  });
});

describe('the phone list of «Счёт и логика» (decision M-R3)', () => {
  it('is «Проценты и дроби», «Задачи», «Числовые ряды»: the numeric exercises without «Счёт на бумаге»', () => {
    expect(PHONE_NUMERIC_EXERCISES).toEqual(['percent', 'problems', 'numseries']);
  });
});

describe('planDay on the phone (phone spec §3.2, §4.2)', () => {
  it('the first day: «Устный счёт», «Проценты и дроби», «Слова», «Задачи» (frame a-today); the plan is marked for the phone', () => {
    const day = planDay(phone());
    expect(day.logic.mode).toBe('sets');
    expect(exercisesOf(day.logic.plan)).toEqual(['mental', 'percent', 'words', 'problems']);
    expect(day.logic.exercises).toEqual(['mental', 'percent', 'words', 'problems']);
    expect(day.logic.plan).toMatchObject({ kind: 'logic', profile: 'mobile', seed: hashString(`${TODAY}:logic:0`) });
    expect(day.next).toBe('logic');
  });

  it('the taper: one numeric exercise from the phone list; the test day: «Устный счёт» only', () => {
    const taper = planDay(phone({ phase: phase('taper', { reason: 'taper', daysToTest: 5 }) })).logic.plan;
    expect(exercisesOf(taper)).toHaveLength(3);
    expect(exercisesOf(taper)[0]).toBe('mental');
    expect(PHONE_NUMERIC_EXERCISES).toContain(exercisesOf(taper)[1]);
    expect(VERBAL_EXERCISES as readonly string[]).toContain(exercisesOf(taper)[2]);
    const testDay = planDay(phone({ phase: phase('taper', { reason: 'taper', daysToTest: 0 }), testDate: TODAY })).logic.plan;
    expect(exercisesOf(testDay)).toEqual(['mental']);
  });

  it('«Счёт на бумаге» waits longest and is weakest of all: still never on the card', () => {
    const states = { ...FRESH_LOGIC, percent: { ...FRESH_LOGIC.percent, sets: 3, lastTrainedAt: daysAgo(1), rating: 1900 }, problems: { ...FRESH_LOGIC.problems, sets: 3, lastTrainedAt: daysAgo(1), rating: 1900 } };
    const plan = planDay(phone({ logic: { states, setDurationsMs: {} } })).logic.plan;
    expect(exercisesOf(plan)).not.toContain('written');
    expect(exercisesOf(plan)).toEqual(['mental', 'numseries', 'words', 'percent']);
  });

  it('no day of any history has «Счёт на бумаге» on the phone (property)', () => {
    fc.assert(
      fc.property(arbDay, (i) => {
        const day = planDay({ ...i, profile: 'mobile' });
        expect(exercisesOf(day.logic.plan)).not.toContain('written');
        expect(day.logic.exercises).not.toContain('written');
      }),
      RUNS,
    );
  });

  it('Enter starts only card 1: next is «logic» or null; every plan of the day is marked for the phone (property)', () => {
    fc.assert(
      fc.property(arbDay, (i) => {
        const day = planDay({ ...i, profile: 'mobile' });
        expect(day.next).toBe(day.logic.state === 'done' ? null : 'logic');
        expect(day.logic.plan.profile).toBe('mobile');
        expect(day.reaction.plan.profile).toBe('mobile');
      }),
      RUNS,
    );
  });

  it('the card on the phone has the mode of the laptop card of the same day: the test by the same isMockDue, the same test (property)', () => {
    fc.assert(
      fc.property(arbDay, (i) => {
        const laptop = planDay(i).logic;
        const day = planDay({ ...i, profile: 'mobile' }).logic;
        expect(day.mode).toBe(laptop.mode);
        if (laptop.mode === 'mock') expect(day.plan).toEqual(onProfile(laptop.plan, 'mobile'));
      }),
      RUNS,
    );
  });

  it('«Как на тесте» comes on the same day as on the laptop (isMockDue), the same test, marked for the phone', () => {
    const mock: MockDayInput = { lastMockAt: null, logicDays: 2, postponedOn: null, startedMocks: 1 };
    expect(isMockDue({ today: TODAY, lastMockAt: null, logicDays: 2, daysToTest: null, postponedOn: null })).toBe(true);
    const day = planDay(phone({ mock }));
    expect(day.logic).toMatchObject({ mode: 'mock', state: 'todo', exercises: ['mock'] });
    expect(day.logic.plan).toEqual({ ...planMock(1), profile: 'mobile' });
    expect(day.next).toBe('logic');
    expect(planDay(phone({ mock: { ...mock, postponedOn: TODAY } })).logic.mode).toBe('sets');
    expect(planDay(phone({ mock: { ...mock, logicDays: 1 } })).logic.mode).toBe('sets');
  });

  it('a card done: nothing left, next is null whatever the card «Реакция и внимание» would say', () => {
    const finished: DaySession = { id: 'l', kind: 'logic', startedAt: `${TODAY}T09:00:00`, endedAt: `${TODAY}T09:20:00` };
    const day = planDay(phone({ todaySessions: [finished] }));
    expect(day.logic.state).toBe('done');
    expect(day.reaction.state).not.toBe('done');
    expect(day.next).toBeNull();
  });

  it('the rest of a card started on the phone keeps the phone list and the mark', () => {
    const session: DaySession = { id: 'l', kind: 'logic', startedAt: `${TODAY}T09:00:00`, endedAt: null };
    const day = planDay(phone({ todaySessions: [session], todayBlocks: [{ sessionId: 'l', module: 'mental', flags: [], items: 20 }] }));
    expect(day.logic.state).toBe('started');
    expect(exercisesOf(day.logic.plan)).toEqual(['percent', 'words', 'problems']);
    expect(day.logic.plan.profile).toBe('mobile');
  });
});

describe('the laptop keeps its plan (decision M-R10)', () => {
  it('planDay(i) equals planDay with profile «desktop» for any day (property)', () => {
    fc.assert(
      fc.property(arbDay, (i) => {
        expect(planDay({ ...i, profile: 'desktop' })).toEqual(planDay(i));
      }),
      RUNS,
    );
  });

  it('a laptop plan never carries the mark (property)', () => {
    fc.assert(
      fc.property(arbDay, fc.constantFrom<Profile | undefined>('desktop', undefined), (i, profile) => {
        const day = planDay(profile === undefined ? i : { ...i, profile });
        expect('profile' in day.logic.plan).toBe(false);
        expect('profile' in day.reaction.plan).toBe(false);
      }),
      RUNS,
    );
  });

  it('the first day of the laptop still has «Счёт на бумаге»', () => {
    expect(exercisesOf(planDay(input()).logic.plan)).toEqual(['mental', 'written', 'words', 'percent']);
  });
});

describe('planLogic with a profile', () => {
  const at = { states: FRESH_LOGIC, today: TODAY, seed: 7, phase: phase('base') };

  it('the phone: the phone list and the mark', () => {
    expect(planLogic({ ...at, profile: 'mobile' })).toEqual({ kind: 'logic', seed: 7, phase: 'base', profile: 'mobile', segments: planDay(phone()).logic.plan.segments });
  });

  it('the laptop, with and without the profile: the plan of 0.4.0', () => {
    expect(planLogic({ ...at, profile: 'desktop' })).toEqual(planLogic(at));
    expect(exercisesOf(planLogic(at))).toEqual(['mental', 'written', 'words', 'percent']);
  });
});
