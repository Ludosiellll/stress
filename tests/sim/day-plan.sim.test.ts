import { describe, expect, it } from 'vitest';
import { planDay, type DayBlock, type DayInput, type DayPlan, type DaySession, type MockDayInput } from '../../src/engine/dayPlan';
import { defaultModuleState } from '../../src/engine/derive';
import { defaultExerciseState, type ExerciseState } from '../../src/engine/deriveLogic';
import { currentPhase } from '../../src/engine/phases';
import type { ModuleState, Segment } from '../../src/engine/planner';
import { deriveSeed } from '../../src/engine/rng';
import { LOGIC_EXERCISE_IDS, MODULE_IDS, NUMERIC_EXERCISES, SET_SIZE, VERBAL_EXERCISES, type LogicExerciseId, type ModuleId } from '../../src/engine/types';
import { Rand } from './models/learner';

/**
 * Spec §6.7 (task I3): 60 days of both cards every day, planned by the real planDay from the history of the days before
 * (decision 36). The exercise ratings follow a model — slow growth, a speed of its own for each exercise, one exercise
 * strong and the rest weak (the worst case for the priority: the strong one has no weakness to push it forward), all
 * strong, weak ones that catch up — over seeds 1–10. Card 1 plays every set it plans (its first part, then the plan is
 * read again, then the rest); on the day of «Как на тесте» the test is taken; card 2 takes its check on the day it is due
 * and a training otherwise. Checked:
 * - «Устный счёт» on every day with a usual card 1 (sets, not the test day);
 * - in the days with a usual card 1 (days of «Как на тесте» and the test day do not count), each numeric exercise comes
 *   at least once in any 4 such days in a row and each verbal one in any 6; a gap that reaches into the taper — 5 and 7;
 * - «Как на тесте» on the 3rd day and then every 7 days, with no sets on its days; never the day before the test date nor
 *   on it;
 * - «Проверка» on the 1st day and then every 14;
 * - the plan read again after part of the sets is the rest of the first one.
 * Then card 1 every 3rd and every 7th day (ruling U-R47), the sparse rhythms of a learner who trains twice a week or
 * once: each exercise comes round within a bound in sessions that follows from the priority (see there); and once a
 * week with «Как на тесте» (ruling U-R50): two days of sets for each test, the sets never crowded out.
 */

const DAYS = 60;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type Ratings = (e: LogicExerciseId, sets: number) => number;
interface Model {
  name: string;
  /** The rating of each exercise after its `sets` sets (one or more), for one seed; before its first set it is its start rating. */
  ratings: (rand: Rand, seed: number) => Ratings;
}

const MODELS: readonly Model[] = [
  { name: 'all weak, slow growth', ratings: () => (_, sets) => 900 + 5 * sets },
  {
    name: 'a speed of its own for each exercise',
    ratings: (rand) => {
      const start = new Map(LOGIC_EXERCISE_IDS.map((e) => [e, 800 + 500 * rand.next()]));
      const speed = new Map(LOGIC_EXERCISE_IDS.map((e) => [e, 40 * rand.next()]));
      return (e, sets) => (start.get(e) ?? 0) + (speed.get(e) ?? 0) * sets;
    },
  },
  {
    name: 'one exercise strong, the rest weak',
    ratings: (_, seed) => {
      const strong = new Set<LogicExerciseId>([NUMERIC_EXERCISES[seed % 4] ?? 'written', VERBAL_EXERCISES[seed % 4] ?? 'words']);
      return (e) => (strong.has(e) ? 1700 : 900);
    },
  },
  { name: 'all strong', ratings: () => () => 1600 },
  { name: 'weak ones that catch up fast', ratings: (rand) => {
    const start = new Map(LOGIC_EXERCISE_IDS.map((e) => [e, 600 + 200 * rand.next()]));
    return (e, sets) => (start.get(e) ?? 0) + 70 * sets;
  } },
];

/** The local day `day` (1-based) of the course, YYYY-MM-DD. */
function dayIso(day: number): string {
  const d = new Date(2026, 0, 4 + day);
  const two = (x: number): string => String(x).padStart(2, '0');
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
/** Local `hour`:00 of day `day`, as the app stores times. */
const timeOf = (day: number, hour: number): string => new Date(2026, 0, 4 + day, hour).toISOString();

const FRESH_MODULES = Object.fromEntries(MODULE_IDS.map((m) => [m, defaultModuleState(m)])) as Record<ModuleId, ModuleState>;

/** What one run of 60 days saw: the plan of each day and what was taken. */
interface DaySeen {
  day: number;
  plan: DayPlan;
  /** The exercises of the sets of card 1 played that day; empty on a day of «Как на тесте». */
  sets: LogicExerciseId[];
  taper: boolean;
  testDay: boolean;
}

/** The exercise of a set segment: planDay plans no other on card 1. */
function exerciseOf(s: Segment): LogicExerciseId {
  const e = LOGIC_EXERCISE_IDS.find((x) => x === s.module);
  if (e === undefined || s.purpose !== 'logic') throw new Error(`card 1 planned ${s.module}:${s.purpose}`);
  return e;
}

/** How a run trains: the day of the test (null — no date), a session every `every` days, how many, «Как на тесте» or not. */
interface Rhythm {
  testDay: number | null;
  every?: number;
  sessions?: number;
  mock?: boolean;
}

/**
 * Plays both cards on day 1 and then every `every` days (default: 60 days in a row). Card 1: when it plans sets, the
 * first `k` of them and `p` tasks of the next are stored, the day is read again (its plan must be the rest), then the
 * rest is stored and the session finishes; the test is taken on its day (`mock: false` — no input for it; `logicDays`
 * counts the days of sets since the last test, as Home reads it, ruling U-R50). Card 2: a check on the day it is due, else a training (no state of the card changes: only its schedule is
 * checked here). An exercise without a set has its start rating (defaultExerciseState), as the cache gives it.
 */
function simulate(model: Model, seed: number, rhythm: Rhythm): DaySeen[] {
  const { testDay, every = 1, sessions = DAYS, mock: withMock = true } = rhythm;
  const rand = new Rand(seed);
  const rating = model.ratings(rand, seed);
  const states = Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, defaultExerciseState(e)])) as Record<LogicExerciseId, ExerciseState>;
  const durations: Partial<Record<LogicExerciseId, number[]>> = {};
  const mock: MockDayInput = { lastMockAt: null, logicDays: 0, postponedOn: null, startedMocks: 0 };
  const diagnosticDates: string[] = [];
  const testDate = testDay === null ? null : dayIso(testDay);
  let sessionsBefore = 0;
  const seen: DaySeen[] = [];

  for (let t = 0; t < sessions; t++) {
    const day = 1 + t * every;
    const today = dayIso(day);
    const phase = currentPhase({ firstSessionAt: timeOf(1, 9), today, testDate, states: FRESH_MODULES });
    const input = (todaySessions: DaySession[], todayBlocks: DayBlock[]): DayInput => ({
      today,
      phase,
      moduleStates: FRESH_MODULES,
      todaySessions,
      todayBlocks,
      sessionsBefore,
      diagnosticDates: [...diagnosticDates],
      diagnosticsStarted: diagnosticDates.length,
      testDate,
      checkPostponedOn: null,
      layout: { primary: 'keyboard', rotation: false, trainingDay: 1 },
      testFormatRuns: [],
      logic: { states: { ...states }, setDurationsMs: { ...durations } },
      mock: withMock ? { ...mock } : null,
    });
    const plan = planDay(input([], []));
    const sets: LogicExerciseId[] = [];

    if (plan.logic.mode === 'mock') {
      mock.lastMockAt = timeOf(day, 9);
      mock.startedMocks += 1;
      // The days of card 1 done with sets count from the last test on (ruling U-R50).
      mock.logicDays = 0;
    } else {
      // Part of the sets, then the day read again: the rest of the first plan, never another plan (§6.6, decision 36).
      const segments = plan.logic.plan.segments;
      const k = rand.int(0, segments.length - 1);
      const next = segments[k] as Segment;
      const p = rand.int(0, (next.items ?? 1) - 1);
      const session: DaySession = { id: `l${String(day)}`, kind: 'logic', startedAt: timeOf(day, 9), endedAt: null };
      const stored: DayBlock[] = [
        ...segments.slice(0, k).map((s) => ({ sessionId: session.id, module: exerciseOf(s), flags: [], items: s.items ?? 0 })),
        ...(p > 0 ? [{ sessionId: session.id, module: exerciseOf(next), flags: [], items: p }] : []),
      ];
      const again = planDay(input([session], stored)).logic;
      const rest = [...(p > 0 ? [{ ...next, items: (next.items ?? 0) - p }] : [next]), ...segments.slice(k + 1)];
      expect(again.plan.segments, `day ${String(day)}: the rest of the first plan`).toEqual(rest);
      expect(again.state).toBe(stored.length > 0 ? 'started' : 'todo');
      if (stored.length > 0) expect(again.plan.seed).toBe(deriveSeed(plan.logic.plan.seed, 'resume:1'));
      // The rest played, the session finished: the card is done.
      const finished = planDay(input([{ ...session, endedAt: timeOf(day, 10) }], stored)).logic;
      expect(finished.state).toBe('done');
      for (const s of segments) {
        const e = exerciseOf(s);
        sets.push(e);
        const after = states[e].sets + 1;
        states[e] = { ...states[e], sets: after, rating: rating(e, after), lastTrainedAt: timeOf(day, 9) };
        durations[e] = [...(durations[e] ?? []), (SET_SIZE[e] * 15_000 + 30_000) * (0.8 + 0.4 * rand.next())];
      }
      mock.logicDays += 1;
    }
    if (plan.reaction.mode === 'check') diagnosticDates.push(timeOf(day, 11));
    sessionsBefore += 2;
    seen.push({ day, plan, sets, taper: phase.phase === 'taper', testDay: phase.daysToTest === 0 });
  }
  return seen;
}

/**
 * The longest run of sessions with a usual card 1 (days, when it is played every day) without `exercise`, against what is
 * allowed: `every` such sessions in a row must hold it at least once (a run of `every` − 1 at most), `taperEvery` when
 * the run reaches into the taper.
 */
function gapsOver(seen: readonly DaySeen[], exercise: LogicExerciseId, every: number, taperEvery: number): string[] {
  const usual = seen.filter((d) => d.plan.logic.mode === 'sets' && !d.testDay);
  const over: string[] = [];
  let run: DaySeen[] = [];
  const close = (): void => {
    const allowed = (run.some((d) => d.taper) ? taperEvery : every) - 1;
    if (run.length > allowed) over.push(`${exercise}: ${String(run.length)} usual sessions without it, on days ${run.map((d) => d.day).join(', ')}`);
    run = [];
  };
  for (const d of usual) {
    if (d.sets.includes(exercise)) close();
    else run.push(d);
  }
  close();
  return over;
}

describe('the plan of the day over 60 days (spec §6.7)', () => {
  for (const model of MODELS) {
    it(`${model.name}: «Устный счёт» every usual day, every exercise in time, the test and the check on their days, the rest after part of the sets`, () => {
      for (const seed of SEEDS) {
        const seen = simulate(model, seed, { testDay: null });
        const usual = seen.filter((d) => d.plan.logic.mode === 'sets');
        for (const d of usual) {
          expect(d.sets[0], `seed ${String(seed)}, day ${String(d.day)}`).toBe('mental');
          expect(d.sets).toHaveLength(4);
        }
        const over = [...NUMERIC_EXERCISES.flatMap((e) => gapsOver(seen, e, 4, 5)), ...VERBAL_EXERCISES.flatMap((e) => gapsOver(seen, e, 6, 7))];
        expect(over, `seed ${String(seed)}`).toEqual([]);
        // «Как на тесте» on the 3rd day and then every 7 days; no sets on its days.
        const mockDays = seen.filter((d) => d.plan.logic.mode === 'mock');
        expect(mockDays.map((d) => d.day)).toEqual([3, 10, 17, 24, 31, 38, 45, 52, 59]);
        for (const d of mockDays) expect(d.sets).toEqual([]);
        // «Проверка» on the 1st day and then every 14.
        expect(seen.filter((d) => d.plan.reaction.mode === 'check').map((d) => d.day)).toEqual([1, 15, 29, 43, 57]);
        // Day by day no exercise goes 8 days without a set: the 8-day cap of the earlier formula never applied, so the
        // uncapped one of ruling U-R47 plans these days as it did.
        for (const e of LOGIC_EXERCISE_IDS) {
          const days = seen.filter((d) => d.sets.includes(e)).map((d) => d.day);
          for (const [i, day] of days.entries()) expect(day - (days[i - 1] ?? day), `${e}, seed ${String(seed)}`).toBeLessThan(8);
        }
      }
    });

    it(`${model.name}, a test on day 60: the taper is shorter, the test day has «Устный счёт» only, no test the day before`, () => {
      for (const seed of SEEDS) {
        const seen = simulate(model, seed, { testDay: DAYS });
        for (const d of seen.filter((x) => x.plan.logic.mode === 'sets')) {
          const expected = d.testDay ? 1 : d.taper ? 3 : 4;
          expect(d.sets[0], `seed ${String(seed)}, day ${String(d.day)}`).toBe('mental');
          expect(d.sets, `seed ${String(seed)}, day ${String(d.day)}`).toHaveLength(expected);
        }
        expect(seen.find((d) => d.day === DAYS)).toMatchObject({ testDay: true, sets: ['mental'] });
        expect(seen.filter((d) => d.taper).map((d) => d.day)).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
        const over = [...NUMERIC_EXERCISES.flatMap((e) => gapsOver(seen, e, 4, 5)), ...VERBAL_EXERCISES.flatMap((e) => gapsOver(seen, e, 6, 7))];
        expect(over, `seed ${String(seed)}`).toEqual([]);
        const mockDays = seen.filter((d) => d.plan.logic.mode === 'mock').map((d) => d.day);
        expect(mockDays).toEqual([3, 10, 17, 24, 31, 38, 45, 52]);
      }
    });
  }

  /**
   * Card 1 every 3rd and every 7th day, no test date, no «Как на тесте» (ruling U-R47). A session is 3 days or more and the
   * weakness is worth 2 days of staleness at most (1 point against days/2), so of two exercises the one that has waited
   * more sessions always ranks higher, and each day takes those that waited longest. Numeric: two of four each session,
   * so each waits 1 session at most. Verbal: one of four, so each waits 3 sessions at most. With the old 8-day cap every
   * exercise past 8 days was equally stale, the weakness decided, and a stronger exercise never came again.
   */
  for (const model of MODELS) {
    for (const every of [3, 7]) {
      it(`${model.name}, card 1 every ${String(every)} days: a numeric exercise waits 1 session at most, a verbal one 3`, () => {
        for (const seed of SEEDS) {
          const seen = simulate(model, seed, { testDay: null, every, sessions: 40, mock: false });
          for (const d of seen) {
            expect(d.sets[0], `seed ${String(seed)}, day ${String(d.day)}`).toBe('mental');
            expect(d.sets).toHaveLength(4);
          }
          const over = [...NUMERIC_EXERCISES.flatMap((e) => gapsOver(seen, e, 2, 2)), ...VERBAL_EXERCISES.flatMap((e) => gapsOver(seen, e, 4, 4))];
          expect(over, `seed ${String(seed)}`).toEqual([]);
        }
      });
    }
  }

  /**
   * Once a week with «Как на тесте» (ruling U-R50): the test waits for two days of sets since the last one, so of three
   * weekly sessions two are sets and one the test — never the test week after week (seven days pass between any two
   * weekly sessions). The sets keep the bounds of the sparse rhythms: the days of the test are not sessions of sets.
   */
  for (const model of MODELS) {
    it(`${model.name}, once a week with «Как на тесте»: two weeks of sets, then the test; every exercise in time`, () => {
      for (const seed of SEEDS) {
        const seen = simulate(model, seed, { testDay: null, every: 7, sessions: 30 });
        const kinds = seen.map((d) => d.plan.logic.mode);
        expect(kinds, `seed ${String(seed)}`).toEqual(Array.from({ length: 30 }, (_, t) => (t % 3 === 2 ? 'mock' : 'sets')));
        for (const d of seen.filter((x) => x.plan.logic.mode === 'sets')) expect(d.sets).toHaveLength(4);
        const over = [...NUMERIC_EXERCISES.flatMap((e) => gapsOver(seen, e, 2, 2)), ...VERBAL_EXERCISES.flatMap((e) => gapsOver(seen, e, 4, 4))];
        expect(over, `seed ${String(seed)}`).toEqual([]);
      }
    });
  }
});
