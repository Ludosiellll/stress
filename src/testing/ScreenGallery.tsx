import { useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import type { Segment } from '../engine/planner';
import type { BlockRow, SessionRow } from '../data/rows';
import { defaultExerciseState, type ExerciseState } from '../engine/deriveLogic';
import { hashString } from '../engine/rng';
import { MOCK_SLOTS, type MockGroup } from '../engine/mockPlan';
import { SET_SIZE, type BlockFlag, type LayoutId, type LogicExerciseId, type ModuleId, type PatternId, type ReactionModuleId } from '../engine/types';
import { buildMock } from '../modules/mock/compose';
import { profileOf } from '../platform/profile';
import { TRAINING_FAMILIES } from '../modules/numseries/families';
import { generateItem } from '../modules/numseries/generate';
import { seriesTask } from '../modules/numseries/tasks';
import { EXERCISES, reactionModules } from '../modules/registry';
import { encodeAnswer } from '../modules/tasks/answer';
import { definitionOf } from '../modules/tasks/registry';
import { generateTask } from '../modules/tasks/select';
import type { TaskItem } from '../modules/tasks/types';
import { bankTaskFrom } from '../modules/verbal/build';
import { FULL_BANKS } from '../modules/verbal/source';
import { cardDone, warmupToday } from '../session/cardDone';
import { planBlock, type BlockPlan, type PlanContext } from '../session/blocks';
import { instructionView, type InstructionOptions } from '../session/instructionView';
import { mockResult } from '../session/mockResult';
import { buildResultHistory, exerciseOutcome, type ExerciseOutcome, type WarmupToday } from '../session/resultModel';
import { mockResultView, type MockResultView } from '../session/wording/mock';
import { setPauseLine } from '../session/wording/service';
import { cardDoneView } from '../session/wording/cardDone';
import type { SetItem, SetItemResult, StepOf, TaskAnswer } from '../session/steps';
import { flagKey, scoreSet, setSummary } from '../session/taskSet';
import { MISTAKES_BACK, mistakeView, resultCard, type MistakeView } from '../session/wording/result';
import CardDone from '../ui/views/CardDone';
import Instruction from '../ui/views/Instruction';
import Mistakes from '../ui/views/Mistakes';
import MockResult from '../ui/views/MockResult';
import MockView from '../ui/views/MockView';
import { PauseMenu } from '../ui/views/Prompts';
import ResultCard from '../ui/views/ResultCard';
import TaskSetView from '../ui/views/TaskSetView';
import { ProfileContext } from '../ui/profile';
import type { TaskProbeId } from './e2eHooks';
import { mockAnswers, wrongGiven, type MockKind } from './sessionPlayers';

/**
 * The screen gallery for the e2e screenshots (`?e2e=1&probe=gallery:{name}`): one session screen drawn from a prepared
 * model, for states a scripted session does not reach on purpose (a verdict «Слабее обычного» with a flag, a long rule
 * with six keys, the end of a card with every verdict). The results come from stored rows through the real resultModel,
 * the rule screens from real plans through instructionView, and every string from the real wording functions
 * (resultCard, cardDoneView), as in a session. Its buttons do nothing.
 */

export interface GalleryEntry {
  world: 'paper' | 'device';
  /** The theme of the paper world (§9.2); light when not given. */
  theme?: 'light' | 'dark';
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

function result(o: ExerciseOutcome, onMistakes?: () => void): ReactNode {
  return <ResultCard exercise={o.exercise} view={resultCard(o, TODAY)} primaryLabel="Дальше" busy={false} onContinue={nothing} {...(onMistakes === undefined ? {} : { onMistakes })} />;
}

// ---------- the results of the sets: stored set blocks through the real resultModel ----------

/** What the player did with a task of a set: the right answer, a wrong one, ran out of time, skipped. */
type Answered = 'right' | 'wrong' | 'timeout' | 'skipped';

const logicSession = (id: string, startedAt: string): SessionRow => ({ id, startedAt, endedAt: null, kind: 'logic', phase: 'base', appVersion: '0.4.0' });

/** The rating of the gallery's sets before them. */
const GALLERY_RATING = 1300;

/**
 * One stored set of `exercise`, as the controller stores it (storeSet): its tasks generated by their kinds (generateTask,
 * targetD 1000, each on its base time), scored by scoreSet, summaryJson by setSummary with the exercise state before and
 * after it. Returns the row and its scored tasks.
 */
function setBlock(
  exercise: LogicExerciseId,
  sessionId: string,
  startedAt: string,
  tasks: ReadonlyArray<readonly [PatternId, Answered]>,
  o: { timeMs?: number; ratingStep?: number } = {},
): { row: BlockRow; results: SetItemResult[] } {
  const items: SetItem[] = tasks.map(([pattern], i) => {
    const task = generateTask(pattern, ++lastRow * 7 + i, 1000);
    return { task, timeLimitMs: task.baseLimitMs, review: null };
  });
  const answers = items.map((item, i): TaskAnswer => {
    const kind = tasks[i]?.[1] ?? 'right';
    const timeMs = Math.min(o.timeMs ?? 20_000, item.timeLimitMs);
    if (kind === 'timeout') return { itemId: item.task.id, given: null, timeMs: item.timeLimitMs, reason: 'timeout' };
    if (kind === 'skipped') return { itemId: item.task.id, given: null, timeMs, reason: 'skipped' };
    return { itemId: item.task.id, given: kind === 'right' ? encodeAnswer(item.task.answer) : wrongGiven(item.task.answer), timeMs };
  });
  const results = scoreSet(items, answers);
  // A rating whose target (≈ 1109 at pace 0) is above the floor of every exercise, so a step of the rating is a step of
  // the next set (§7.5 by what the next set asks, 0.5.1).
  const before: ExerciseState = { ...defaultExerciseState(exercise), rating: GALLERY_RATING, pace: 0, sets: 4 };
  const after: ExerciseState = { ...before, rating: GALLERY_RATING + (o.ratingStep ?? 0), sets: 5 };
  const correct = results.filter((r) => r.correct).length;
  const row: BlockRow = {
    id: `g${String(++lastRow)}`,
    sessionId,
    module: exercise,
    lBefore: 0,
    lAfter: 0,
    paramsJson: JSON.stringify({ exercise, items: items.length, structTarget: 1000, pace: 0, limits: items.map((i) => i.timeLimitMs) }),
    score: correct / items.length,
    flags: [],
    startedAt,
    summaryJson: JSON.stringify(setSummary(results, before, after)),
  };
  return { row, results };
}

/** `n` tasks of the kinds of `patterns` in turn, each answered `kind`. */
const tasksOf = (n: number, patterns: readonly PatternId[], kind: Answered = 'right'): Array<readonly [PatternId, Answered]> =>
  Array.from({ length: n }, (_, i) => [patterns[i % patterns.length] as PatternId, kind] as const);

/** Today's set against earlier sets of the same exercise on the days before today (one a day). */
function setOutcomeOf(
  exercise: LogicExerciseId,
  today: ReadonlyArray<readonly [PatternId, Answered]>,
  past: ReadonlyArray<ReadonlyArray<readonly [PatternId, Answered]>>,
  o: { timeMs?: number; ratingStep?: number } = {},
): ExerciseOutcome {
  const earlier = past.map((tasks, i) => ({ session: logicSession(`l${exercise}${String(i)}`, at(-(i + 1))), block: setBlock(exercise, `l${exercise}${String(i)}`, at(-(i + 1)), tasks) }));
  const own = setBlock(exercise, 'today', at(0, 10), today, o);
  const history = buildResultHistory([...earlier.map((e) => e.block.row), own.row], [...earlier.map((e) => e.session), logicSession('today', at(0))]);
  return exerciseOutcome({ blocks: [own.row], items: own.results, history, now: TODAY });
}

const PERCENT: readonly PatternId[] = ['p_of', 'p_discount', 'p_change', 'p_whole'];

/**
 * «Проценты и дроби» better than usual (mockup frame 5а): 8 of 10 today against 6 of 10 on eight earlier days, both
 * mistakes in the kind «процент два раза подряд» (§7.4 rule 2 names it), the rating up (§7.5 «сложнее»).
 */
const PAPER_BETTER = setOutcomeOf(
  'percent',
  [...tasksOf(4, PERCENT), ['p_twice', 'wrong'], ...tasksOf(4, PERCENT), ['p_twice', 'wrong']],
  Array.from({ length: 8 }, () => [...tasksOf(6, PERCENT), ...tasksOf(4, ['p_twice'], 'wrong')]),
  { timeMs: 24_000, ratingStep: 20 },
);

/** «Устный счёт» for the first time: 18 of 20, two mistakes in division (§7.4 rule 2), no «обычно» yet. */
const PAPER_FIRST = setOutcomeOf('mental', [...tasksOf(9, ['m_addsub', 'm_mul', 'm_chain']), ['m_div', 'wrong'], ...tasksOf(9, ['m_addsub', 'm_mul', 'm_fact']), ['m_div', 'wrong']], [], {
  timeMs: 9000,
});

/**
 * «Задачи» as usual, one task skipped and one out of time (§7.4 rule 3, the rows of «Подробнее» §7.6: «Не успел»,
 * «Пропустил», the mean time, the time per task), the rating the same.
 */
const PROBLEMS: readonly PatternId[] = ['t_price', 't_motion', 't_work', 't_towards'];
const PAPER_DETAILS = setOutcomeOf(
  'problems',
  [...tasksOf(3, PROBLEMS), ['t_chase', 'skipped'], ...tasksOf(3, PROBLEMS), ['t_river', 'timeout']],
  Array.from({ length: 6 }, () => [...tasksOf(6, PROBLEMS), ...tasksOf(2, ['t_chase'], 'wrong')]),
  { timeMs: 70_000 },
);

/** «Счёт на бумаге» weaker than usual: 3 of 6 against 5 of 6, three mistakes in division in a column (§7.4 rule 2). */
const WRITTEN: readonly PatternId[] = ['w_mul', 'w_muldec'];
const PAPER_WORSE = setOutcomeOf(
  'written',
  [...tasksOf(3, WRITTEN), ...tasksOf(3, ['w_div'], 'wrong')],
  Array.from({ length: 5 }, () => [...tasksOf(5, WRITTEN), ['w_div', 'wrong'] as const]),
  { timeMs: 60_000 },
);

const free = (module: ModuleId): Segment => ({ module, budgetMs: 300_000, purpose: 'free' });

/** The rule screen of a plan made for `layout`, as the controller shows it (the plan and the badge from one layout). */
function rule(plan: BlockPlan, o: Partial<InstructionOptions> = {}, layout: LayoutId = CTX.layout): ReactNode {
  return <Instruction view={instructionView(plan, layout, { ...PARTS, ...o })} onStart={nothing} />;
}

const MOUSE: PlanContext = { ...CTX, layout: 'mouse' };

/** The same part played boosted (an overload block of a mix, §6.3). */
const boosted = (plan: BlockPlan): BlockPlan => (plan.kind === 'reaction' ? { ...plan, overload: true } : plan);

/** The rule of a set of `exercise` (instructionView of its taskset plan, «{n} заданий»), as the controller shows it. */
function setRule(exercise: LogicExerciseId): ReactNode {
  const plan: BlockPlan = { kind: 'taskset', exercise, size: SET_SIZE[exercise] };
  return <Instruction view={instructionView(plan, CTX.layout, { dayLayout: null, part: null, parts: 1, minutes: null })} onStart={nothing} />;
}

const device = (render: () => ReactNode): GalleryEntry => ({ world: 'device', render });
const paper = (render: () => ReactNode): GalleryEntry => ({ world: 'paper', render });

/**
 * The task of the set probe (`probe=task:{pattern}:{seed}:{targetD}`, task I2b1): a generator's task by generateTask, a
 * number-series family's by seriesTask, a bank's record `seed` of the full banks (its options shuffled by the same
 * number) by bankTaskFrom — the probe names a record of the full banks, whatever banks the e2e mode plays. RangeError for
 * a pattern or a record that has no task.
 */
export function probeTask({ pattern, seed, targetD }: TaskProbeId): TaskItem {
  if (definitionOf(pattern)?.source === 'bank') return bankTaskFrom(FULL_BANKS, pattern, seed, seed);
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

// ---------- the mistakes (task I4a): wrong tasks of a set through the real mistakeView ----------

/** A wrong typed answer of a generated task: the right number with 1 added, or «1» for an answer that is no number. */
const wrongNumber = (task: TaskItem): string => (task.answer.kind === 'number' ? String(task.answer.value.n / task.answer.value.d + 1) : '1');
/** A wrong option of a task with options: the first option of the record that is not the right one («#k», from 1). */
const wrongOption = (task: TaskItem): string => (task.answer.kind === 'choice' && task.answer.key === 0 ? '#2' : '#1');

/** «Проценты и дроби» with two mistakes, as in frame 5б: a mark-up and a price cut twice. */
const PERCENT_MISTAKES: readonly MistakeView[] = [
  mistakeView({ number: 4, task: generateTask('p_discount', 3, 1150), given: '1260', reason: 'wrong' }),
  mistakeView({ number: 9, task: generateTask('p_twice', 3, 1375), given: '135', reason: 'wrong' }),
];

/** «Слова» with three mistakes of the bank: a wrong option, another one, a task whose time ran out. */
const WORDS_MISTAKES: readonly MistakeView[] = [
  mistakeView({ number: 2, task: bankTaskFrom(FULL_BANKS, 'v_odd', 1, 1), given: wrongOption(bankTaskFrom(FULL_BANKS, 'v_odd', 1, 1)), reason: 'wrong' }),
  mistakeView({ number: 5, task: bankTaskFrom(FULL_BANKS, 'v_antonym', 1, 1), given: wrongOption(bankTaskFrom(FULL_BANKS, 'v_antonym', 1, 1)), reason: 'wrong' }),
  mistakeView({ number: 11, task: bankTaskFrom(FULL_BANKS, 'v_pair', 1, 1), given: null, reason: 'timeout' }),
];

/** «Счёт на бумаге» with a long multiplication and a long division: the written work under the steps. */
const COLUMN_MISTAKES: readonly MistakeView[] = [generateTask('w_mul', 1, 1360), generateTask('w_div', 3, 1170)].map((task, i) =>
  mistakeView({ number: i * 3 + 2, task, given: wrongNumber(task), reason: 'wrong' }),
);

/** The mistakes screen with its own flags, so the link works from the keyboard as in a session (the link of task i is pressed in `flagged`). */
function MistakesDemo({ title, items, flagged = [] }: { title: string; items: readonly MistakeView[]; flagged?: readonly number[] }) {
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set(flagged.flatMap((i) => (items[i] === undefined ? [] : [flagKey(items[i].flagRef)]))));
  return (
    <Mistakes
      title={title}
      items={items}
      flagged={keys}
      onFlag={(ref) => {
        setKeys((k) => new Set([...k, flagKey(ref)]));
      }}
      backLabel={MISTAKES_BACK}
      onBack={nothing}
    />
  );
}

// ---------- «Как на тесте» (task I5b): the first test of the active banks, through the real mockResult ----------

/** The fifty tasks of the first test (buildMock of its seed over the active banks: the small ones in e2e mode). */
const mockTasks = (): TaskItem[] => buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [] });

/** What the player did with the tasks of each group, in their order in the test; a task not named is right. */
type MockPlay = Partial<Record<MockGroup, readonly MockKind[]>>;

/** The kind of answer of each place: the k-th task of its group gets the k-th kind of the group's list. */
function mockKinds(play: MockPlay): (i: number) => MockKind {
  return (i) => {
    const group = MOCK_SLOTS[i]?.group ?? 'problems';
    const k = MOCK_SLOTS.slice(0, i).filter((s) => s.group === group).length;
    return play[group]?.[k] ?? 'right';
  };
}

/**
 * The result of the first test played by `play` in `usedMs`, against `previous` (§5.5), as the controller builds it; on
 * the phone (`phone`) worded as the controller words a phone's plan (phone spec §4.12).
 */
function mockView(play: MockPlay, usedMs: number, previous: { score: number; at: string } | null, phone = false): MockResultView {
  const items = mockTasks();
  const answers = mockAnswers(items, mockKinds(play), () => 15_000);
  return mockResultView(mockResult({ items, answers, usedMs, limitMs: 900_000, previous, at: TODAY.toISOString() }), phone ? { profile: 'mobile' } : {});
}

const r = 'right';
const w = 'wrong';
const n = 'none';
/**
 * As in frame 6: 27 of 50 a week after 24 — words and series go well, sums and conclusions less, most of the tasks left
 * without an answer are sums; 13 wrong, 10 without an answer, 20 seconds left (§5.5 gives two tips then).
 */
const MOCK_USUAL: MockPlay = {
  words: [r, r, r, r, r, r, w],
  series: [r, r, w],
  proverbs: [r, r, r, r, w, n],
  knowledge: [r, r, n],
  details: [r, w, r, w],
  inference: [w, r, w, w, n],
  problems: [r, w, n, w, r, w, n, w, n, w, n, n, n, n],
};
/** A first test below the goal: 19 of 50, nothing much better or weaker than the rest. */
const MOCK_FIRST: MockPlay = {
  words: [r, w, r, w, w, w, r, w, r, r, w, w, n],
  series: [r, w, n, r, w],
  proverbs: [r, w, r, n, w, r],
  knowledge: [r, w, r],
  details: [w, r, w, r],
  inference: [r, w, n, w, r],
  problems: [w, r, n, w, r, n, w, w, n, w, n, r, w, n],
};

function mockResultPage(view: MockResultView): ReactNode {
  return <MockResult view={view} onMistakes={nothing} onHome={nothing} />;
}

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
  // The results of the sets in the notebook (mockup frames 5а, 15а): the better one with «Ошибки (2)», which task I4a
  // connects in a session; a first one; one whose «Подробнее» the e2e opens.
  'result-paper-better': paper(() => result(PAPER_BETTER, nothing)),
  'result-paper-first': paper(() => result(PAPER_FIRST)),
  'result-paper-details': paper(() => result(PAPER_DETAILS)),
  // The rule of a set: «Проценты и дроби» has the most keys (five) and three lines; «Логические выводы» the longest rule;
  // «Счёт на бумаге» three lines since its line on fractions and mixed numbers (U-R52).
  'instruction-paper': paper(() => setRule('percent')),
  'instruction-paper-longest': paper(() => setRule('inference')),
  'instruction-paper-written': paper(() => setRule('written')),
  // The end of the card «Счёт и логика» on the result page (mockup frame 7).
  'card-done-paper': paper(() => (
    <CardDone
      view={cardDoneView(
        cardDone({
          part: 'logic',
          outcomes: [PAPER_FIRST, PAPER_BETTER, PAPER_WORSE, PAPER_DETAILS],
          warmup: null,
          startedAt: '2026-11-27T09:00:00',
          endedAt: '2026-11-27T09:21:00',
          otherCard: 'reaction',
        }),
      )}
      onHome={nothing}
    />
  )),
  // The mistakes of a set (§8.8, frames 5б, 15б): a price task twice; the bank tasks with the first one flagged; the written work.
  mistakes: paper(() => <MistakesDemo title={EXERCISES.percent.title} items={PERCENT_MISTAKES} />),
  'mistakes-dark': { world: 'paper', theme: 'dark', render: () => <MistakesDemo title={EXERCISES.percent.title} items={PERCENT_MISTAKES} /> },
  'mistakes-flagged': paper(() => <MistakesDemo title={EXERCISES.words.title} items={WORDS_MISTAKES} flagged={[0]} />),
  'mistakes-column': paper(() => <MistakesDemo title={EXERCISES.written.title} items={COLUMN_MISTAKES} />),
  // «Как на тесте» (mockup frame 6): a result after an earlier test, the first one, one whose «Подробнее» the e2e opens;
  // and the test of fifty tasks itself, which the e2e plays into (the strip, a skipped task, the question of «Закончить»).
  'mock-result': paper(() => mockResultPage(mockView(MOCK_USUAL, 880_000, { score: 24, at: new Date(TODAY.getTime() - 7 * DAY_MS).toISOString() }))),
  'mock-result-first': paper(() => mockResultPage(mockView(MOCK_FIRST, 900_000, null))),
  'mock-result-details': paper(() => mockResultPage(mockView(MOCK_USUAL, 880_000, { score: 24, at: new Date(TODAY.getTime() - 7 * DAY_MS).toISOString() }))),
  'mock-test': paper(() => <MockView step={{ kind: 'mock_block', items: mockTasks(), limitMs: 900_000 }} exposeAnswer busy={false} onSubmit={nothing} onAbort={nothing} />),
  // The phone (task A4; mockup a-mock-result): the result of frame 6 worded for the phone (the tip of rule 1 names
  // «Пропустить»), drawn as on the phone with `profile=mobile` in the address. The test itself is 'mock-test' there.
  'mock-result-phone': paper(() => mockResultPage(mockView(MOCK_USUAL, 880_000, { score: 24, at: new Date(TODAY.getTime() - 7 * DAY_MS).toISOString() }, true))),
  // The phone (task A3): the pause of a set after an Esc with solved tasks (the real line of setPauseLine), the result
  // of a set with its mistakes, and the end of the card; drawn as on the phone with `profile=mobile` in the address.
  // The pause is the phone's whatever the address (its words are the phone's, phone spec §4.10).
  'phone-pause': paper(() => (
    <ProfileContext.Provider value="mobile">
      <PauseMenu text={setPauseLine({ kind: 'set_saved', solved: 3, left: 5 })} restartBlock={false} onResume={nothing} onExit={nothing} />
    </ProfileContext.Provider>
  )),
  'phone-result': paper(() => result(PAPER_BETTER, nothing)),
  'phone-result-dark': { world: 'paper', theme: 'dark', render: () => result(PAPER_BETTER, nothing) },
  'phone-mistakes': paper(() => <MistakesDemo title={EXERCISES.percent.title} items={PERCENT_MISTAKES} />),
  'phone-mistakes-column': paper(() => <MistakesDemo title={EXERCISES.written.title} items={COLUMN_MISTAKES} />),
  'phone-card-done': paper(() => (
    <CardDone
      view={cardDoneView(
        cardDone({
          part: 'logic',
          outcomes: [PAPER_FIRST, PAPER_BETTER, PAPER_DETAILS],
          warmup: null,
          startedAt: '2026-11-27T09:00:00',
          endedAt: '2026-11-27T09:21:00',
          otherCard: null,
        }),
      )}
      onHome={nothing}
    />
  )),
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

/**
 * The device of the gallery and the probe, from the address as the app reads it in a browser (`profile=mobile`): the
 * phone's screens are drawn as on the phone, with data-profile on the root for its styles (phone spec §9).
 */
function useAddressProfile() {
  const profile = useMemo(() => profileOf({ kind: 'web', userAgent: window.navigator.userAgent, search: window.location.search }), []);
  useLayoutEffect(() => {
    document.documentElement.dataset.profile = profile;
  }, [profile]);
  return profile;
}

/** The set probe: the set screen with the one task of the address, in the notebook, its answer exposed. */
export function TaskProbe({ id }: { id: TaskProbeId }) {
  const profile = useAddressProfile();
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
    <ProfileContext.Provider value={profile}>
      <section className="session app-chrome" aria-label="Сессия">
        {taskSet(step)}
      </section>
    </ProfileContext.Provider>
  );
}

/** One gallery screen in the session window of its world; an unknown name says so. */
export default function ScreenGallery({ name }: { name: string }) {
  const entry = Object.hasOwn(GALLERY, name) ? GALLERY[name] : undefined;
  const profile = useAddressProfile();
  useLayoutEffect(() => {
    document.documentElement.dataset.world = entry?.world ?? 'paper';
    document.documentElement.dataset.theme = entry?.theme ?? 'light';
  }, [entry]);
  return (
    <ProfileContext.Provider value={profile}>
      <section className="session app-chrome" aria-label="Сессия">
        {entry === undefined ? <p role="alert">Нет такого экрана в галерее: {name}</p> : entry.render()}
      </section>
    </ProfileContext.Provider>
  );
}
