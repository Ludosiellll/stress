import type { BlockRow, LogicItemRow } from '../data/rows';
import { MOCK_E2E_SLOTS, MOCK_GOAL, MOCK_GROUPS, MOCK_SLOTS, mockLevelOf, type MockGroup, type MockSlot } from '../engine/mockPlan';
import { checkAnswer, encodeGiven } from '../modules/tasks/answer';
import type { TaskItem } from '../modules/tasks/types';
import type { MockAnswer } from './steps';
import { repairedTime, taskRow } from './taskSet';

/**
 * The numbers of «Как на тесте» (spec §5.4–§5.6): the score, the level, the groups, the tips by number, the mistakes,
 * and the block it is stored as. One list of scored tasks feeds all of them (§7.12, rule 11); the words are those of
 * wording/mock.ts.
 */

/** The rules of the tips (§5.5) by number; 7 and 8 are the two fallbacks of the table («Темп хороший», «Считай на бумаге»). */
export type MockTipId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** A scored task of the test. `given` — the answer, null when there is none (also an answer of spaces only). */
export interface MockItemResult {
  slot: number;
  group: MockGroup;
  task: TaskItem;
  answer: MockAnswer;
  given: string | null;
  correct: boolean;
}

/** A group of the result (§5.5): right answers, tasks, tasks with an answer. */
export interface MockGroupResult {
  group: MockGroup;
  correct: number;
  total: number;
  answered: number;
}

export interface MockResultModel {
  /** When the test was taken (the title's date). */
  at: string;
  score: number;
  total: number;
  answered: number;
  /** Answered and wrong. */
  wrong: number;
  unanswered: number;
  /** The time used, at most the limit. */
  usedMs: number;
  limitMs: number;
  /** The last test stored before this one; null — this one is the first. */
  previous: { score: number; at: string } | null;
  /** mockLevelOf(score, total). */
  level: 1 | 2 | 3 | 4 | 5;
  /** How many more right answers would reach the goal (the level of MOCK_GOAL); null — reached. */
  short: number | null;
  /** The groups of the test, in the order of MOCK_GROUPS. */
  groups: readonly MockGroupResult[];
  /** «Получается»: at most two groups, the highest share first. */
  good: readonly MockGroup[];
  /** «Стоит подтянуть»: at most two groups, the lowest share first. */
  weak: readonly MockGroup[];
  /** «Без ответа»: the group with the most tasks without an answer, three or more; null — none. */
  blank: MockGroup | null;
  tips: readonly MockTipId[];
  /** Every task, in the order of the test. */
  items: readonly MockItemResult[];
  /** The mistakes screen (§8.8): the wrong answers by number, then the tasks without an answer by number. */
  mistakes: readonly MockItemResult[];
}

const SLOT_OF: ReadonlyMap<number, MockSlot> = new Map(MOCK_SLOTS.map((s) => [s.slot, s]));
const ALL_SLOTS: readonly number[] = MOCK_SLOTS.map((s) => s.slot);

/**
 * The places of a test of `count` tasks: all fifty, or the twelve of the e2e scale (mockSlotNumbers gives no other list).
 * RangeError for any other count.
 */
export function mockSlotsOf(count: number): readonly number[] {
  if (count === ALL_SLOTS.length) return ALL_SLOTS;
  if (count === MOCK_E2E_SLOTS.length) return MOCK_E2E_SLOTS;
  throw new RangeError(`mockSlotsOf: a test has ${String(ALL_SLOTS.length)} or ${String(MOCK_E2E_SLOTS.length)} tasks, got ${String(count)}`);
}

const slotOf = (n: number): MockSlot => SLOT_OF.get(n) as MockSlot;

/** The level of the goal, «выше среднего»: the score of the test reaches the goal from it on (§5.4). */
const GOAL_LEVEL = mockLevelOf(MOCK_GOAL, ALL_SLOTS.length);

/** Tips 1 and 3–6 (§5.5). */
const MANY_BLANK = 8;
const LONG_TASK_MS = 90_000;
const FAST_GROUPS: ReadonlySet<MockGroup> = new Set(['words', 'proverbs', 'knowledge']);
const FAST_BLANK = 3;
const HASTY_AVERAGE_MS = 12_000;
const EARLY_LEFT_MS = 120_000;
const EARLY_WRONG = 5;
/** The first fallback holds with at most this many tasks without an answer. */
const PACE_OK_BLANK = 3;
/** «Без ответа» names a group with this many tasks without an answer or more. */
const GROUP_BLANK = 3;
const MAX_TIPS = 3;
const MIN_TIPS = 2;
const MAX_GROUPS_IN_LINE = 2;

/** a/b against c/d without division. */
const shareOrder = (a: MockGroupResult, b: MockGroupResult): number => a.correct * b.total - b.correct * a.total;
const orderOf = (g: MockGroup): number => MOCK_GROUPS.indexOf(g);

/** The answer, or null for none: no answer, or spaces only. */
const givenOf = (a: MockAnswer): string | null => (a.given === null || a.given.trim() === '' ? null : a.given);

const withOptions = (t: TaskItem): boolean => t.prompt.kind === 'choice' || t.prompt.kind === 'pick2';

/**
 * The tips (§5.5, U-R44 b): rules 1–6 in their order, the first three that hold. Fewer than two: the spare tips — 7
 * («Темп хороший») with at most three tasks without an answer when neither the long task (2) nor the hurry (4) holds,
 * 8 («Считай на бумаге») otherwise; still one tip, the other true one: 8 after 7, and after 8 the rule about the tasks
 * left without an answer, 1 (more than three are left: 2 and 4 cannot hold then, or there would be two tips). So there
 * are always two or three, and no two of them contradict each other.
 */
function tipsOf(items: readonly MockItemResult[], usedMs: number, limitMs: number): MockTipId[] {
  const answered = items.filter((r) => r.given !== null);
  const blank = items.filter((r) => r.given === null);
  const wrong = answered.filter((r) => !r.correct).length;
  const answeredMs = answered.reduce((s, r) => s + r.answer.timeMs, 0);
  const rules: Array<[MockTipId, boolean]> = [
    [1, blank.length >= MANY_BLANK],
    [2, items.some((r) => r.answer.timeMs > LONG_TASK_MS)],
    [3, blank.filter((r) => FAST_GROUPS.has(r.group)).length >= FAST_BLANK],
    [4, answered.length > 0 && wrong * 10 >= answered.length * 3 && answeredMs < HASTY_AVERAGE_MS * answered.length],
    [5, blank.some((r) => withOptions(r.task))],
    [6, limitMs - usedMs >= EARLY_LEFT_MS && wrong >= EARLY_WRONG],
  ];
  const tips = rules.filter(([, holds]) => holds).map(([id]) => id).slice(0, MAX_TIPS);
  const paceOk = blank.length <= PACE_OK_BLANK && !tips.includes(2) && !tips.includes(4);
  for (const fallback of paceOk ? ([7, 8] as const) : ([8, 1] as const)) if (tips.length < MIN_TIPS) tips.push(fallback);
  return tips;
}

/**
 * The answers of a test with what a screen cannot have measured repaired (U-R44 a): a time by repairedTime against the
 * common limit, `visits` that are not a finite number ≥ 0 as 0; and a line per repair: «{task}: {field} {was} → {now}».
 */
export function repairMockAnswers(answers: readonly MockAnswer[], limitMs: number): { answers: MockAnswer[]; repairs: string[] } {
  const repairs: string[] = [];
  const fixed = answers.map((a): MockAnswer => {
    const timeMs = repairedTime(a.timeMs, limitMs);
    const visits = Number.isFinite(a.visits) && a.visits >= 0 ? null : 0;
    if (timeMs !== null) repairs.push(`${a.itemId}: timeMs ${String(a.timeMs)} → ${String(timeMs)}`);
    if (visits !== null) repairs.push(`${a.itemId}: visits ${String(a.visits)} → 0`);
    return timeMs === null && visits === null ? a : { ...a, timeMs: timeMs ?? a.timeMs, visits: visits ?? a.visits };
  });
  return { answers: fixed, repairs };
}

/**
 * The time used by a test as a screen reported it, repaired when a screen cannot have measured it (U-R48): a number ≥ 0
 * stays; one that is not a finite number, or below 0, becomes the sum of the times per task (`answers`, already
 * repaired), at most the limit, with its line «usedMs {was} → {now}».
 */
export function repairUsedMs(usedMs: number, answers: readonly MockAnswer[], limitMs: number): { usedMs: number; repair: string | null } {
  if (Number.isFinite(usedMs) && usedMs >= 0) return { usedMs, repair: null };
  const sum = Math.min(answers.reduce((s, a) => s + a.timeMs, 0), limitMs);
  return { usedMs: sum, repair: `usedMs ${String(usedMs)} → ${String(sum)}` };
}

/** The group of each task, counted. */
function groupsOf(items: readonly MockItemResult[]): MockGroupResult[] {
  return MOCK_GROUPS.flatMap((group): MockGroupResult[] => {
    const mine = items.filter((r) => r.group === group);
    if (mine.length === 0) return [];
    return [{ group, correct: mine.filter((r) => r.correct).length, total: mine.length, answered: mine.filter((r) => r.given !== null).length }];
  });
}

/**
 * The result of a test (§5.4, §5.5): each task scored by checkAnswer in «mock» (the notation hints and the near misses
 * count as right; an unreadable answer is wrong), the score the right answers, the level mockLevelOf(score, total), the
 * groups and their lines, the tips, the mistakes. RangeError for answers that are not one per task in order, a test of
 * another size than 50 or 12, a time used that is not a number ≥ 0 or a limit that is not above 0.
 */
export function mockResult(i: {
  items: readonly TaskItem[];
  answers: readonly MockAnswer[];
  usedMs: number;
  limitMs: number;
  previous: { score: number; at: string } | null;
  at: string;
}): MockResultModel {
  const slots = mockSlotsOf(i.items.length);
  if (i.answers.length !== i.items.length) throw new RangeError(`mockResult: ${String(i.answers.length)} answers for ${String(i.items.length)} tasks`);
  if (!(Number.isFinite(i.usedMs) && i.usedMs >= 0)) throw new RangeError(`mockResult: the time used must be a number ≥ 0, got ${String(i.usedMs)}`);
  if (!(Number.isFinite(i.limitMs) && i.limitMs > 0)) throw new RangeError(`mockResult: the limit must be above 0, got ${String(i.limitMs)}`);
  const items = i.items.map((task, k): MockItemResult => {
    const answer = i.answers[k] as MockAnswer;
    if (answer.itemId !== task.id) throw new RangeError(`mockResult: answer ${String(k)} is not for task ${task.id}`);
    const slot = slotOf(slots[k] as number);
    const given = givenOf(answer);
    return { slot: slot.slot, group: slot.group, task, answer, given, correct: checkAnswer(task.answer, given, 'mock').result === 'correct' };
  });
  const score = items.filter((r) => r.correct).length;
  const total = items.length;
  const answered = items.filter((r) => r.given !== null).length;
  const usedMs = Math.min(i.usedMs, i.limitMs);
  const level = mockLevelOf(score, total);
  // The fewest more right answers that reach the level of the goal (at fifty tasks: 25 − score); all of them always do.
  let short: number | null = null;
  if (level < GOAL_LEVEL) {
    short = 1;
    while (mockLevelOf(score + short, total) < GOAL_LEVEL) short++;
  }
  const groups = groupsOf(items);
  const byHigh = [...groups].sort((a, b) => shareOrder(b, a) || orderOf(a.group) - orderOf(b.group));
  const good = byHigh.filter((g) => g.correct * 10 >= g.total * 7).slice(0, MAX_GROUPS_IN_LINE);
  const byLow = [...groups].sort((a, b) => shareOrder(a, b) || orderOf(a.group) - orderOf(b.group));
  const weak = byLow.filter((g) => g.correct * 10 <= g.total * 4 && g.answered * 2 >= g.total).slice(0, MAX_GROUPS_IN_LINE);
  const blanks = groups.map((g) => ({ group: g.group, n: g.total - g.answered })).filter((g) => g.n >= GROUP_BLANK);
  const blank = blanks.reduce<{ group: MockGroup; n: number } | null>((best, g) => (best === null || g.n > best.n ? g : best), null);
  const bySlot = (a: MockItemResult, b: MockItemResult): number => a.slot - b.slot;
  return {
    at: i.at,
    score,
    total,
    answered,
    wrong: answered - score,
    unanswered: total - answered,
    usedMs,
    limitMs: i.limitMs,
    previous: i.previous,
    level,
    short,
    groups,
    good: good.map((g) => g.group),
    weak: weak.map((g) => g.group),
    blank: blank?.group ?? null,
    tips: tipsOf(items, usedMs, i.limitMs),
    items,
    mistakes: [...items.filter((r) => r.given !== null && !r.correct).sort(bySlot), ...items.filter((r) => r.given === null).sort(bySlot)],
  };
}

/** One place of paramsJson.slots (§5.6): the kind, the seed, the target and the order the options were shown in (null — none). */
export interface MockParamsSlot {
  slot: number;
  pattern: TaskItem['pattern'];
  seed: number;
  targetD: number;
  order: number[] | null;
}

/** paramsJson of the block of a test (§5.6). */
export interface MockParamsJson {
  items: number;
  limitMs: number;
  slots: MockParamsSlot[];
}

/** One task of summaryJson.items (§5.6); `given` — encodeGiven of the answer, null — none. */
export interface MockSummaryItem {
  slot: number;
  pattern: TaskItem['pattern'];
  seed: number;
  targetD: number;
  d: number;
  correct: boolean;
  given: string | null;
  timeMs: number;
  visits: number;
}

/** summaryJson of the block of a test (§5.6). */
export interface MockSummaryJson {
  score: number;
  total: number;
  answered: number;
  usedMs: number;
  limitMs: number;
  groups: Partial<Record<MockGroup, { correct: number; total: number; answered: number }>>;
  tips: number[];
  /** The places «вместо фигур» in the test: 4 of the fifty, none of the e2e twelve. */
  substituted: number;
  items: MockSummaryItem[];
}

/** paramsJson (§5.6): the number of tasks, the limit, and per place its kind, seed, target and option order. */
export function mockParams(items: readonly TaskItem[], limitMs: number): MockParamsJson {
  const slots = mockSlotsOf(items.length);
  return {
    items: items.length,
    limitMs,
    slots: items.map((t, k): MockParamsSlot => {
      const { prompt } = t;
      return { slot: slots[k] as number, pattern: t.pattern, seed: t.seed, targetD: t.targetD, order: prompt.kind === 'choice' || prompt.kind === 'pick2' ? [...prompt.order] : null };
    }),
  };
}

/** summaryJson (§5.6) of a result: its numbers, its groups by id, its tips by number and every task. */
export function mockSummary(m: MockResultModel): MockSummaryJson {
  return {
    score: m.score,
    total: m.total,
    answered: m.answered,
    usedMs: m.usedMs,
    limitMs: m.limitMs,
    groups: Object.fromEntries(m.groups.map((g) => [g.group, { correct: g.correct, total: g.total, answered: g.answered }])),
    tips: [...m.tips],
    substituted: m.items.filter((r) => slotOf(r.slot).substitute).length,
    items: m.items.map(({ slot, task, answer, given, correct }): MockSummaryItem => ({
      slot,
      pattern: task.pattern,
      seed: task.seed,
      targetD: task.targetD,
      d: task.difficulty,
      correct,
      given: encodeGiven(task.answer, given),
      timeMs: answer.timeMs,
      visits: answer.visits,
    })),
  };
}

/** The logic_items rows of a test (§5.6), all at `at`: one per task, without a limit, a D_eff or a review number. */
export function mockRows(blockId: string, m: MockResultModel, at: string): LogicItemRow[] {
  return m.items.map((r) => taskRow(blockId, r.task, { given: r.given, timeMs: r.answer.timeMs }, r.correct, at, { timeLimitMs: null, dEff: null, reviewStage: null }));
}

/** Chronological order of ISO strings by instant; text order if either does not parse (as taskSet). */
function compareTime(a: string, b: string): number {
  const d = Date.parse(a) - Date.parse(b);
  return Number.isNaN(d) ? Number(a > b) - Number(a < b) : d;
}

/** summaryJson.score of a stored test; null when it does not read as a whole number ≥ 0. */
function storedScore(row: BlockRow): number | null {
  try {
    const parsed: unknown = JSON.parse(row.summaryJson);
    const score: unknown = typeof parsed === 'object' && parsed !== null ? (parsed as { score?: unknown }).score : undefined;
    return typeof score === 'number' && Number.isInteger(score) && score >= 0 ? score : null;
  } catch {
    return null;
  }
}

/** A stored test whose score and number of tasks read (§5.6): its session, its start, its score of `total`. */
export interface StoredMock {
  sessionId: string;
  at: string;
  score: number;
  total: number;
}

/**
 * The stored tests (blocks of «Как на тесте») whose summaryJson reads — a whole score of a whole number of tasks above it
 * —, in the order they were started. A row that does not read is passed over, as the derivations pass over what they
 * cannot read.
 */
export function storedMocks(blocks: readonly BlockRow[]): StoredMock[] {
  return blocks
    .filter((b) => b.module === 'mock')
    .sort((a, b) => compareTime(a.startedAt, b.startedAt))
    .flatMap((b): StoredMock[] => {
      const score = storedScore(b);
      const total = storedTotal(b);
      return score === null || total === null || score > total ? [] : [{ sessionId: b.sessionId, at: b.startedAt, score, total }];
    });
}

/** summaryJson.total of a stored test; null when it does not read as a whole number above 0. */
function storedTotal(row: BlockRow): number | null {
  try {
    const parsed: unknown = JSON.parse(row.summaryJson);
    const total: unknown = typeof parsed === 'object' && parsed !== null ? (parsed as { total?: unknown }).total : undefined;
    return typeof total === 'number' && Number.isInteger(total) && total > 0 ? total : null;
  } catch {
    return null;
  }
}

/**
 * The previous test of the result (§5.5): the stored test (a block of «Как на тесте») started last whose score reads,
 * with its start; null — none. A row that does not read is passed over, as the derivations pass over what they cannot read.
 */
export function previousMock(blocks: readonly BlockRow[]): { score: number; at: string } | null {
  const tests = blocks.filter((b) => b.module === 'mock').sort((a, b) => compareTime(b.startedAt, a.startedAt));
  for (const b of tests) {
    const score = storedScore(b);
    if (score !== null) return { score, at: b.startedAt };
  }
  return null;
}
