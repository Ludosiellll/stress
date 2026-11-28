import { useLayoutEffect, useMemo, type ReactNode } from 'react';
import type { Segment } from '../engine/planner';
import type { BlockRow, SessionRow } from '../data/rows';
import { SET_SIZE, type BlockFlag, type LayoutId, type LogicExerciseId, type ModuleId, type ReactionModuleId } from '../engine/types';
import { TRAINING_FAMILIES } from '../modules/numseries/families';
import { generateItem } from '../modules/numseries/generate';
import { seriesTask } from '../modules/numseries/tasks';
import { reactionModules } from '../modules/registry';
import { definitionOf } from '../modules/tasks/registry';
import { generateTask } from '../modules/tasks/select';
import type { TaskItem } from '../modules/tasks/types';
import { bankTask } from '../modules/verbal/build';
import { cardDone, warmupToday } from '../session/cardDone';
import { planBlock, type BlockPlan, type PlanContext } from '../session/blocks';
import { instructionView, type InstructionOptions } from '../session/instructionView';
import { buildResultHistory, exerciseOutcome, type ExerciseOutcome, type WarmupToday } from '../session/resultModel';
import { cardDoneView } from '../session/wording/cardDone';
import type { StepOf } from '../session/steps';
import { resultCard } from '../session/wording/result';
import CardDone from '../ui/views/CardDone';
import Instruction from '../ui/views/Instruction';
import ResultCard from '../ui/views/ResultCard';
import TaskSetView from '../ui/views/TaskSetView';
import type { TaskProbeId } from './e2eHooks';

/**
 * The screen gallery for the e2e screenshots (`?e2e=1&probe=gallery:{name}`): one session screen drawn from a prepared
 * model, for states a scripted session does not reach on purpose (a verdict «Слабее обычного» with a flag, a long rule
 * with six keys, the end of a card with every verdict). The results come from stored rows through the real resultModel,
 * the rule screens from real plans through instructionView, and every string from the real wording functions
 * (resultCard, cardDoneView), as in a session. Its buttons do nothing.
 */

export interface GalleryEntry {
  world: 'paper' | 'device';
  render: () => ReactNode;
}

/** The day the cards are shown: «Лучший результат» is dated against it. */
const TODAY = new Date('2026-11-27T12:00:00');
const CTX: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, planSeed: 1, segmentIndex: 0, floors: null, feedback: 'none', rdoCount: null };
const PARTS: InstructionOptions = { dayLayout: null, part: null, parts: 7, minutes: 5 };
const nothing = (): void => undefined;

// ---------- the result models: stored rows through the real resultModel ----------

/**
 * The results are not written by hand: each is `exerciseOutcome` of a few stored parts against a history of earlier
 * sessions (`buildResultHistory`), so its verdict, tip, difficulty, flags and rows are the ones the real rules give (§7.2–
 * §7.7). The rows below are the only invented part, and they are rows the app could have stored.
 */

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** The start of today's session. */
const SESSION_START = Date.parse('2026-11-27T09:00:00');
const at = (day: number, minute = 0): string => new Date(SESSION_START + day * DAY_MS + minute * MINUTE_MS).toISOString();

const NO_COUNTS = { hit: 0, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };
type Counts = typeof NO_COUNTS;

/** One stored reaction part: `n` signals, every one a hit except the errors in `counts`. */
interface ReactionPart {
  medianRt: number;
  L?: number;
  n?: number;
  counts?: Partial<Counts>;
  flags?: BlockFlag[];
  /** More of the summary: conditions, testFormat, readapt. */
  summary?: object;
}

let lastRow = 0;

function reactionRow(module: ReactionModuleId, sessionId: string, startedAt: string, p: ReactionPart): BlockRow {
  const n = p.n ?? 20;
  const errors = { ...NO_COUNTS, ...p.counts };
  const missed = errors.wrong + errors.miss + errors.late + errors.false_start + errors.commission;
  const L = p.L ?? 10;
  const testFormat = p.flags?.includes('test_format') === true;
  const params = testFormat ? { windowMs: 1000, trials: n, layout: 'keyboard' } : { ...(reactionModules[module].params(L) as object), windowMs: 500, trials: n, layout: 'keyboard' };
  return {
    id: `g${String(++lastRow)}`,
    sessionId,
    module,
    lBefore: L,
    lAfter: L,
    paramsJson: JSON.stringify(params),
    score: 0.9,
    flags: p.flags ?? [],
    startedAt,
    summaryJson: JSON.stringify({
      n,
      medianRt: p.medianRt,
      meanRt: p.medianRt + 6,
      counts: { ...errors, hit: n - missed },
      stability: { cvAll: 0.1, lapses: 0, lapseLimit: 2, cvMax: 0.2, held: false, cap: null },
      ...p.summary,
    }),
  };
}

/** A part stopped by Esc and counted as 0 (F11): the mark, no numbers. */
function discardedRow(module: ReactionModuleId, sessionId: string, startedAt: string, L: number): BlockRow {
  return {
    ...reactionRow(module, sessionId, startedAt, { medianRt: 0, L }),
    flags: ['discarded'],
    summaryJson: JSON.stringify({ discarded: { reason: 'user', progress: 0.5 } }),
  };
}

const training = (id: string, startedAt: string): SessionRow => ({ id, startedAt, endedAt: null, kind: 'training', phase: 'base', appVersion: '0.4.0' });

/**
 * The result of today's parts (`today`, one row each, a minute apart) against earlier sessions of one part each
 * (`[day, part]`, days before today).
 */
function outcomeOf(
  module: ReactionModuleId,
  today: ReadonlyArray<ReactionPart | 'discarded'>,
  past: ReadonlyArray<readonly [day: number, part: ReactionPart]>,
  o: { planned?: number; warmup?: WarmupToday | null } = {},
): ExerciseOutcome {
  const earlier = past.map(([day, part], i) => ({ session: training(`h${module}${String(i)}`, at(-day)), row: reactionRow(module, `h${module}${String(i)}`, at(-day), part) }));
  const L = today.find((p): p is ReactionPart => p !== 'discarded')?.L ?? 10;
  const rows = today.map((p, i) => (p === 'discarded' ? discardedRow(module, 'today', at(0, i), L) : reactionRow(module, 'today', at(0, i), p)));
  const history = buildResultHistory([...earlier.map((e) => e.row), ...rows], [...earlier.map((e) => e.session), training('today', at(0))]);
  return exerciseOutcome({ blocks: rows, items: [], history, now: TODAY, planned: o.planned ?? today.length, warmup: o.warmup ?? null });
}

/** Earlier results of one part each on the days before today: `values[i]` ms on day i + 1. */
const pastRuns = (values: readonly number[], part: Omit<ReactionPart, 'medianRt'> = {}): Array<readonly [number, ReactionPart]> =>
  values.map((medianRt, i) => [i + 1, { ...part, medianRt }] as const);

/** Today's warm-up by the real dayForm (F5), as usual: its pace today and on five earlier days of the same band. */
const WARMUP = warmupToday(
  [0, 1, 2, 4, 5, 6].map((day) => ({
    day: at(-day).slice(0, 10),
    band: 2,
    rts: day === 0 ? [262, 283, 299, 316, 336] : [264, 284, 301, 317, 338],
  })),
  at(0).slice(0, 10),
  2,
  true,
);

/**
 * «Реакция с выбором» better than usual with two wrong keys, one level up (mockup frame 13): §7.4 rule 2 gives the tip
 * about the keys, §7.5 «сложнее» without a reason.
 */
const BETTER = outcomeOf(
  'szmr',
  [
    { medianRt: 288, L: 10 },
    { medianRt: 284, L: 10, counts: { wrong: 1 } },
    { medianRt: 286, L: 10.25 },
    { medianRt: 285, L: 10.5, counts: { wrong: 1 } },
    { medianRt: 287, L: 10.75 },
  ],
  pastRuns([303, 298, 301, 271, 305, 299, 302, 300]),
  { warmup: WARMUP.today },
);

/**
 * «Нажать или удержаться» slower than usual, one part with dropped frames, other keys today: §7.4 «Сегодня медленнее»
 * (no error twice), §7.7 flags 2 and 12.
 */
const WORSE = outcomeOf(
  'gonogo',
  [
    { medianRt: 410, summary: { readapt: true } },
    { medianRt: 414, counts: { commission: 1 } },
    { medianRt: 409, flags: ['timing_unreliable'] },
    { medianRt: 413, counts: { miss: 1 } },
    { medianRt: 415 },
  ],
  pastRuns([381, 378, 383, 376, 380, 379, 384, 377]),
);

/**
 * «Цвет и слово» as usual after the warm-up, one part stopped by Esc, one wrong key, a mismatch that costs 130 ms: §7.4
 * rule 7 (cost from 120 ms), §7.5 «останется такой же» without a reason, §7.7 flags 3 and 12, the warm-up rows (§7.6).
 */
const conditions = (congruent: number, incongruent: number): object => ({
  conditions: { congruent: { medianRt: congruent }, incongruent: { medianRt: incongruent } },
});
const DETAILED = outcomeOf(
  'stroop',
  [
    { medianRt: 540, summary: { ...conditions(498, 628), readapt: true } },
    { medianRt: 543, counts: { wrong: 1 }, summary: conditions(500, 630) },
    'discarded',
    { medianRt: 539, summary: conditions(496, 626) },
    { medianRt: 542, summary: conditions(498, 628) },
  ],
  pastRuns([548, 541, 546, 550, 544, 539, 547, 545], { summary: conditions(505, 610) }),
  { warmup: WARMUP.today },
);

/** A long run of «Реакция с выбором» (§7.6, §7.7 flag 6) against three earlier runs. */
const longRun = (mean: number, wrong: number): ReactionPart => ({
  medianRt: mean,
  n: 70,
  counts: { wrong },
  flags: ['test_format'],
  summary: { testFormat: { mean, sd: 40, errors: wrong, falseStarts: 0, thirds: [mean - 12, mean, mean + 19] } },
});
const LONG_RUN = outcomeOf('szmr', [longRun(352, 2)], [
  [7, longRun(360, 1)],
  [28, longRun(341, 3)],
  [49, longRun(364, 2)],
]);

/** «Память» for the first time: digits, 7 in a row, 60 of 70 positions right (no history, so no «обычно»). */
function memoryFirst(): ExerciseOutcome {
  const answers = Array.from({ length: 10 }, () => ({ given: [], timeMs: 3000 }));
  const row: BlockRow = {
    id: `g${String(++lastRow)}`,
    sessionId: 'today',
    module: 'memory',
    lBefore: 8,
    lAfter: 8.5,
    paramsJson: JSON.stringify({ mode: 'digits', length: 7, sound: false, trials: 10 }),
    score: 0.86,
    flags: [],
    startedAt: at(0, 30),
    summaryJson: JSON.stringify({ mode: 'digits', length: 7, exposureMs: null, sound: false, exact: 6, positionsCorrect: 60, partial: 60 / 70, answers }),
  };
  return exerciseOutcome({ blocks: [row], items: [], history: buildResultHistory([row], [training('today', at(0))]), now: TODAY, planned: 1 });
}
const MEMORY_FIRST = memoryFirst();

function result(o: ExerciseOutcome): ReactNode {
  return <ResultCard exercise={o.exercise} view={resultCard(o, TODAY)} primaryLabel="Дальше" busy={false} onContinue={nothing} />;
}

const free = (module: ModuleId): Segment => ({ module, budgetMs: 300_000, purpose: 'free' });

/** The rule screen of a plan made for `layout`, as the controller shows it (the plan and the badge from one layout). */
function rule(plan: BlockPlan, o: Partial<InstructionOptions> = {}, layout: LayoutId = CTX.layout): ReactNode {
  return <Instruction view={instructionView(plan, layout, { ...PARTS, ...o })} onStart={nothing} />;
}

const MOUSE: PlanContext = { ...CTX, layout: 'mouse' };

/** The same part played boosted (an overload block of a mix, §6.3). */
const boosted = (plan: BlockPlan): BlockPlan => (plan.kind === 'reaction' ? { ...plan, overload: true } : plan);

const device = (render: () => ReactNode): GalleryEntry => ({ world: 'device', render });
const paper = (render: () => ReactNode): GalleryEntry => ({ world: 'paper', render });

/**
 * The task of the set probe (`probe=task:{pattern}:{seed}:{targetD}`, task I2b1): a generator's task by generateTask, a
 * number-series family's by seriesTask, a bank's record `seed` (its options shuffled by the same number) by bankTask.
 * RangeError for a pattern or a record that has no task.
 */
export function probeTask({ pattern, seed, targetD }: TaskProbeId): TaskItem {
  if (definitionOf(pattern)?.source === 'bank') return bankTask(pattern, seed, seed);
  const family = TRAINING_FAMILIES.find((f) => f === pattern);
  return family === undefined ? generateTask(pattern, seed, targetD) : seriesTask(generateItem(family, targetD, seed), targetD);
}

/** A set at task `from` of its `of` with this one task, on its base time. */
function setOf(task: TaskItem, from?: number, of?: number): StepOf<'task_set'> | null {
  if (task.exercise === 'mock') return null;
  const exercise: LogicExerciseId = task.exercise;
  const size = of ?? SET_SIZE[exercise];
  return { kind: 'task_set', exercise, items: [{ task, timeLimitMs: task.baseLimitMs, review: null }], from: from ?? 1, of: size };
}

function taskSet(step: StepOf<'task_set'> | null): ReactNode {
  if (step === null) return <p role="alert">В наборах нет такого задания.</p>;
  return <TaskSetView step={step} exposeAnswer busy={false} onProgress={nothing} onSubmit={nothing} />;
}

/** The longest tasks their generators give (a search over seeds): with them the sheet must still fit 1280 × 720 (§9.7 p. 5). */
const LONGEST_SYLLOGISM: TaskProbeId = { pattern: 'l_cat', seed: 485, targetD: 1050 };
const LONGEST_PAIRS: TaskProbeId = { pattern: 'd_names', seed: 1, targetD: 1300 };

export const GALLERY: Readonly<Record<string, GalleryEntry>> = {
  'result-device-better': device(() => result(BETTER)),
  'result-device-worse-flag': device(() => result(WORSE)),
  'result-device-details': device(() => result(DETAILED)),
  'result-long-run': device(() => result(LONG_RUN)),
  // A boosted part with sound its rule does not mention: two badges (§8.4).
  'instruction-device-badges': device(() => rule(boosted(planBlock(free('szmr'), 8, 0, CTX)))),
  'instruction-part-label': device(() => rule(planBlock(free('szmr'), 0, 0, CTX), { part: { k: 3, n: 7 } })),
  // The longest rule of the reaction exercises: «Реакция с выбором» with six colours on the mouse layout (362
  // characters), set small, its keys and the badge of the day's keys (§8.4, §9.7 p. 5).
  'instruction-long-rule': device(() => rule(planBlock(free('szmr'), 36, 0, MOUSE), { dayLayout: 'mouse' }, 'mouse')),
  // The same six colours between parts, on a boosted part: «Часть 3 из 7» above and two badges.
  'instruction-long-rule-part': device(() => rule(boosted(planBlock(free('szmr'), 36, 0, MOUSE)), { part: { k: 3, n: 7 } }, 'mouse')),
  // The worst rule with three keys between parts: «Цвет и слово» on the mouse layout, boosted, two badges.
  'instruction-three-keys-part': device(() => rule(boosted(planBlock(free('stroop'), 4, 0, MOUSE)), { part: { k: 3, n: 7 } }, 'mouse')),
  // A table: no keycaps, the line about the keys instead.
  'instruction-table': device(() => rule(planBlock(free('gorbov'), 0, 0, CTX), { parts: 3, minutes: null })),
  // The last task of a set with the longest syllogism and the most and longest pairs (task I2b1).
  'taskset-longest-syllogism': paper(() => taskSet(setOf(probeTask(LONGEST_SYLLOGISM), 12, 12))),
  'taskset-longest-pairs': paper(() => taskSet(setOf(probeTask(LONGEST_PAIRS), 8, 8))),
  'card-done-device': device(() => (
    <CardDone
      view={cardDoneView(
        cardDone({
          part: 'reaction',
          outcomes: [BETTER, WORSE, MEMORY_FIRST],
          warmup: WARMUP,
          startedAt: '2026-11-27T09:00:00',
          endedAt: '2026-11-27T09:15:00',
          otherCard: 'logic',
        }),
      )}
      onHome={nothing}
    />
  )),
};

/** The set probe: the set screen with the one task of the address, in the notebook, its answer exposed. */
export function TaskProbe({ id }: { id: TaskProbeId }) {
  const step = useMemo(() => {
    try {
      return setOf(probeTask(id));
    } catch {
      return null;
    }
  }, [id]);
  useLayoutEffect(() => {
    document.documentElement.dataset.world = 'paper';
    document.documentElement.dataset.theme = 'light';
  }, []);
  return (
    <section className="session app-chrome" aria-label="Сессия">
      {taskSet(step)}
    </section>
  );
}

/** One gallery screen in the session window of its world; an unknown name says so. */
export default function ScreenGallery({ name }: { name: string }) {
  const entry = Object.hasOwn(GALLERY, name) ? GALLERY[name] : undefined;
  useLayoutEffect(() => {
    document.documentElement.dataset.world = entry?.world ?? 'paper';
    document.documentElement.dataset.theme = 'light';
  }, [entry]);
  return (
    <section className="session app-chrome" aria-label="Сессия">
      {entry === undefined ? <p role="alert">Нет такого экрана в галерее: {name}</p> : entry.render()}
    </section>
  );
}
