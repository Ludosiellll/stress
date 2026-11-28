import { describe, expect, it } from 'vitest';
import { PHONE_NUMERIC_EXERCISES, planDay, type DayBlock, type DayInput, type DayPlan, type DaySession, type MockDayInput } from '../../src/engine/dayPlan';
import { defaultModuleState } from '../../src/engine/derive';
import { defaultExerciseState, type ExerciseState } from '../../src/engine/deriveLogic';
import { currentPhase } from '../../src/engine/phases';
import type { ModuleState, Segment } from '../../src/engine/planner';
import { LOGIC_EXERCISE_IDS, MODULE_IDS, SET_SIZE, VERBAL_EXERCISES, type LogicExerciseId, type ModuleId } from '../../src/engine/types';
import { Rand } from './models/learner';

/**
 * The thresholds of 0.4.0 §6.7 on the phone's list (phone spec §3.2, §9; decision M-R3): 60 days of card 1 planned by the
 * real planDay with profile «mobile» from the history of the days before, over seeds 1–10 and the rating models of
 * day-plan.sim.test.ts. Checked: «Устный счёт» on every usual day; in the usual days each numeric exercise of the phone
 * comes at least once in any 4 in a row and each verbal one in any 6 (5 and 7 when the run reaches into the taper);
 * «Счёт на бумаге» never; «Как на тесте» on the days the laptop has it. Then the sparse rhythms, card 1 every 3rd and every
 * 7th day: a numeric exercise waits one session at most (two of three are played each time), a verbal one three.
 */

const DAYS = 60;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type Ratings = (e: LogicExerciseId, sets: number) => number;
interface Model {
  name: string;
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
      const strong = new Set<LogicExerciseId>([PHONE_NUMERIC_EXERCISES[seed % 3] ?? 'percent', VERBAL_EXERCISES[seed % 4] ?? 'words']);
      return (e) => (strong.has(e) ? 1700 : 900);
    },
  },
  { name: 'all strong', ratings: () => () => 1600 },
  {
    name: 'weak ones that catch up fast',
    ratings: (rand) => {
      const start = new Map(LOGIC_EXERCISE_IDS.map((e) => [e, 600 + 200 * rand.next()]));
      return (e, sets) => (start.get(e) ?? 0) + 70 * sets;
    },
  },
];

function dayIso(day: number): string {
  const d = new Date(2026, 0, 4 + day);
  const two = (x: number): string => String(x).padStart(2, '0');
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
const timeOf = (day: number, hour: number): string => new Date(2026, 0, 4 + day, hour).toISOString();

const FRESH_MODULES = Object.fromEntries(MODULE_IDS.map((m) => [m, defaultModuleState(m)])) as Record<ModuleId, ModuleState>;

interface DaySeen {
  day: number;
  plan: DayPlan;
  /** The exercises of the sets played that day; empty on a day of «Как на тесте». */
  sets: LogicExerciseId[];
  taper: boolean;
  testDay: boolean;
  /** Whether the laptop, from the same history, would have had «Как на тесте» that day. */
  laptopMock: boolean;
}

function exerciseOf(s: Segment): LogicExerciseId {
  const e = LOGIC_EXERCISE_IDS.find((x) => x === s.module);
  if (e === undefined || s.purpose !== 'logic') throw new Error(`card 1 planned ${s.module}:${s.purpose}`);
  return e;
}

interface Rhythm {
  testDay: number | null;
  every?: number;
  sessions?: number;
  mock?: boolean;
}

/** Card 1 of the phone on day 1 and then every `every` days: its sets played in full, the test taken on its day. */
function simulate(model: Model, seed: number, rhythm: Rhythm): DaySeen[] {
  const { testDay, every = 1, sessions = DAYS, mock: withMock = true } = rhythm;
  const rand = new Rand(seed);
  const rating = model.ratings(rand, seed);
  const states = Object.fromEntries(LOGIC_EXERCISE_IDS.map((e) => [e, defaultExerciseState(e)])) as Record<LogicExerciseId, ExerciseState>;
  const durations: Partial<Record<LogicExerciseId, number[]>> = {};
  const mock: MockDayInput = { lastMockAt: null, logicDays: 0, postponedOn: null, startedMocks: 0 };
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
      diagnosticDates: [],
      diagnosticsStarted: 0,
      testDate,
      checkPostponedOn: null,
      layout: { primary: 'keyboard', rotation: false, trainingDay: 1 },
      testFormatRuns: [],
      logic: { states: { ...states }, setDurationsMs: { ...durations } },
      mock: withMock ? { ...mock } : null,
      profile: 'mobile',
    });
    const plan = planDay(input([], []));
    const laptopMock = planDay({ ...input([], []), profile: 'desktop' }).logic.mode === 'mock';
    expect(plan.logic.plan.profile).toBe('mobile');
    const sets: LogicExerciseId[] = [];
    if (plan.logic.mode === 'mock') {
      mock.lastMockAt = timeOf(day, 9);
      mock.startedMocks += 1;
      mock.logicDays = 0;
    } else {
      const session: DaySession = { id: `l${String(day)}`, kind: 'logic', startedAt: timeOf(day, 9), endedAt: timeOf(day, 10) };
      expect(planDay(input([session], [])).logic.state).toBe('done');
      for (const s of plan.logic.plan.segments) {
        const e = exerciseOf(s);
        sets.push(e);
        const after = states[e].sets + 1;
        states[e] = { ...states[e], sets: after, rating: rating(e, after), lastTrainedAt: timeOf(day, 9) };
        durations[e] = [...(durations[e] ?? []), (SET_SIZE[e] * 15_000 + 30_000) * (0.8 + 0.4 * rand.next())];
      }
      mock.logicDays += 1;
    }
    sessionsBefore += 1;
    seen.push({ day, plan, sets, taper: phase.phase === 'taper', testDay: phase.daysToTest === 0, laptopMock });
  }
  return seen;
}

/** The runs of usual sessions without `exercise` longer than allowed (`every` − 1; `taperEvery` − 1 reaching into the taper). */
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

const thresholds = (seen: readonly DaySeen[], numeric: number, verbal: number, taperNumeric: number, taperVerbal: number): string[] => [
  ...PHONE_NUMERIC_EXERCISES.flatMap((e) => gapsOver(seen, e, numeric, taperNumeric)),
  ...VERBAL_EXERCISES.flatMap((e) => gapsOver(seen, e, verbal, taperVerbal)),
];

describe('the plan of the day on the phone over 60 days (0.4.0 §6.7 on the phone list)', () => {
  for (const model of MODELS) {
    it(`${model.name}: «Устный счёт» every usual day, every exercise in time, never «Счёт на бумаге», the test on the laptop's days`, () => {
      for (const seed of SEEDS) {
        const seen = simulate(model, seed, { testDay: null });
        for (const d of seen.filter((x) => x.plan.logic.mode === 'sets')) {
          expect(d.sets[0], `seed ${String(seed)}, day ${String(d.day)}`).toBe('mental');
          expect(d.sets).toHaveLength(4);
        }
        expect(seen.flatMap((d) => d.sets)).not.toContain('written');
        expect(thresholds(seen, 4, 6, 5, 7), `seed ${String(seed)}`).toEqual([]);
        expect(seen.filter((d) => d.plan.logic.mode === 'mock').map((d) => d.day)).toEqual([3, 10, 17, 24, 31, 38, 45, 52, 59]);
        for (const d of seen) expect(d.plan.logic.mode === 'mock', `day ${String(d.day)}`).toBe(d.laptopMock);
        for (const d of seen) expect(d.plan.next).toBe('logic');
      }
    });

    it(`${model.name}, a test on day 60: a shorter taper, «Устный счёт» only on the test day, never «Счёт на бумаге»`, () => {
      for (const seed of SEEDS) {
        const seen = simulate(model, seed, { testDay: DAYS });
        for (const d of seen.filter((x) => x.plan.logic.mode === 'sets')) {
          expect(d.sets[0], `seed ${String(seed)}, day ${String(d.day)}`).toBe('mental');
          expect(d.sets, `seed ${String(seed)}, day ${String(d.day)}`).toHaveLength(d.testDay ? 1 : d.taper ? 3 : 4);
        }
        expect(seen.flatMap((d) => d.sets)).not.toContain('written');
        expect(thresholds(seen, 4, 6, 5, 7), `seed ${String(seed)}`).toEqual([]);
        expect(seen.filter((d) => d.plan.logic.mode === 'mock').map((d) => d.day)).toEqual([3, 10, 17, 24, 31, 38, 45, 52]);
      }
    });
  }

  for (const model of MODELS) {
    for (const every of [3, 7]) {
      it(`${model.name}, card 1 every ${String(every)} days: a numeric exercise waits 1 session at most, a verbal one 3`, () => {
        for (const seed of SEEDS) {
          const seen = simulate(model, seed, { testDay: null, every, sessions: 40, mock: false });
          for (const d of seen) {
            expect(d.sets[0]).toBe('mental');
            expect(d.sets).toHaveLength(4);
          }
          expect(seen.flatMap((d) => d.sets)).not.toContain('written');
          expect(thresholds(seen, 2, 4, 2, 4), `seed ${String(seed)}`).toEqual([]);
        }
      });
    }
  }
});
