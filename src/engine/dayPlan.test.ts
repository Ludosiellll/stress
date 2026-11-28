import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHECK_MINUTES,
  MOCK_EVERY_DAYS,
  MOCK_FIRST_AFTER_LOGIC_DAYS,
  isMockDue,
  planDay,
  planMock,
  type DayBlock,
  type DayInput,
  type DayPart,
  type DaySession,
} from './dayPlan';
import { defaultModuleState } from './derive';
import { planDiagnostic } from './diagnostic';
import type { PhaseId, PhaseInfo } from './phases';
import { planTraining, type ModuleState, type Segment } from './planner';
import { deriveSeed, hashString } from './rng';
import { MODULE_IDS, type BlockFlag, type ModuleId, type SessionKind } from './types';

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
    logic: null,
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
  it('is planTraining over the states before today with the seed of the day; the card «Счёт и логика» comes with task I3', () => {
    const i = input();
    const day = planDay(i);
    expect(day.logic).toBeNull();
    expect(day.reaction).toEqual({
      part: 'reaction',
      mode: 'training',
      plan: trainingPlan(i),
      state: 'todo',
      minutes: 15,
      exercises: ['pzmr', 'szmr', 'gonogo', 'memory'],
    });
    expect(day.reaction.plan).toMatchObject({ kind: 'training', seed: hashString('2026-11-27:4'), phase: 'base', layout: 'keyboard' });
    expect(day.next).toBe('reaction');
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
    expect(day.next).toBe('reaction');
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
    expect(day.next).toBe('reaction');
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

  it('done when nothing is left; the plan is empty, no minutes; next is null', () => {
    const blocks = [part('t', 'szmr', ['test_format']), part('t', 'pzmr', ['warmup']), part('t', 'gonogo'), part('t', 'memory'), part('t', 'rdo', ['overload'])];
    const day = planDay(input({ ...FULL, todaySessions: [training], todayBlocks: blocks }));
    expect(day.reaction).toMatchObject({ mode: 'training', state: 'done', minutes: 0, exercises: [] });
    expect(day.reaction.plan.segments).toEqual([]);
    expect(day.next).toBeNull();
  });

  it('done when a training finished today, whatever is left (a 0.3.0 training before the upgrade too)', () => {
    const day = planDay(input({ ...FULL, todaySessions: [session('old', 'training', `${TODAY}T07:00:00`, `${TODAY}T07:30:00`)], todayBlocks: [part('old', 'numseries')] }));
    // A done card has nothing left to plan (ruling U-R40).
    expect(day.reaction).toMatchObject({ mode: 'training', state: 'done', minutes: 0, exercises: [] });
    expect(day.reaction.plan.segments).toEqual([]);
    expect(day.reaction.plan).toMatchObject({ kind: 'training', phase: 'development' });
    expect(day.next).toBeNull();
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
    expect(day.next).toBe('reaction');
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

  it('after a saved test: due when 7 calendar days or more have passed since it, whatever the days of card 1', () => {
    expect(due({ lastMockAt: daysAgo(6), logicDays: 30 })).toBe(false);
    expect(due({ lastMockAt: daysAgo(7), logicDays: 0 })).toBe(true);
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
