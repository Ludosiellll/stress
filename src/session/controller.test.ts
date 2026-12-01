import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import type { Repository } from '../data/repository';
import { rebuildCaches } from '../data/export';
import { block, item, session } from '../data/repository.contract';
import type { BlockRow, LogicItemRow } from '../data/rows';
import { nextLevel } from '../engine/adaptive';
import { FINISHER_AUDIO } from '../engine/audio/stressors';
import { deriveModuleStates, deriveRatings, defaultModuleState } from '../engine/derive';
import {
  DIAGNOSTIC_VOLUME,
  EMPTY_RESULTS,
  diagnosticSegmentSeed,
  diagnosticSeriesSchedule,
  diagnosticSeriesSeed,
  parseResults,
  planDiagnostic,
  type DiagnosticResults,
} from '../engine/diagnostic';
import { localDayNumber } from '../engine/dates';
import { planMock, type PartId } from '../engine/dayPlan';
import { applySet, defaultExerciseState, type ExerciseState } from '../engine/deriveLogic';
import { EXERCISE_D_RANGE, PACE_MIN, structTargetFor, taskLimitMs } from '../engine/logicPace';
import { MOCK_E2E_SLOTS, mockLimitMs, mockSlotNumbers } from '../engine/mockPlan';
import { currentPhase, type PhaseInfo } from '../engine/phases';
import { planFree, planFreeSet, planTraining, type ModuleState, type Segment, type SessionPlan, type TestFormatId } from '../engine/planner';
import type { TrialSpec } from '../engine/reaction/types';
import { readinessOfLatest } from '../engine/readiness';
import { reviewChains } from '../engine/review';
import { createRng, deriveSeed, hashString } from '../engine/rng';
import { sdTrimmed } from '../engine/stats';
import { NBSP } from '../engine/text';
import { LESSON_IDS, MODULE_IDS, SET_SIZE, patternOwner, type BlockFlag, type FlaggedItem, type InputKey, type LayoutId, type LessonId, type LogicExerciseId, type ModuleId } from '../engine/types';
import { generateMemoryTrials, spanProtocolTrials, type MemoryTrial } from '../modules/memory/generate';
import { CARD_AUDIO, CARD_LESSON, memoryInstruction, memoryParams } from '../modules/memory/params';
import { spanProtocolStops, type MemoryAnswer } from '../modules/memory/score';
import { buildMock } from '../modules/mock/compose';
import { diagnosticSeriesItems } from '../modules/numseries/generate';
import { DIAGNOSTIC_PARAMS } from '../modules/reaction/diagnosticParams';
import { pomeh } from '../modules/reaction/pomeh';
import { isSwappedSegment } from '../modules/reaction/gonogo';
import { pzmr } from '../modules/reaction/pzmr';
import { rdoCyclePeriod, rdoPeriod } from '../modules/reaction/rdo';
import { szmr, type SzmrParams } from '../modules/reaction/szmr';
import { reactionModules } from '../modules/registry';
import { encodeAnswer } from '../modules/tasks/answer';
import { definitionOf } from '../modules/tasks/registry';
import type { TaskItem } from '../modules/tasks/types';
import { setActiveBanks } from '../modules/verbal/source';
import { generateGorbovTable, gorbovMetrics, gorbovParams } from '../modules/tables/gorbov';
import {
  mockAnswers,
  perfectMemoryAnswers,
  perfectPlayer,
  perfectSeriesAnswers,
  perfectTableRun,
  playTimeline,
  type MockKind,
  type Respond,
} from '../testing/sessionPlayers';
import { FIXTURE_BANKS } from '../../tests/fixtures/banks';
import { diagnosticBlockSeed, trainingBlockSeed } from './blocks';
import { SessionController, type DiscardOutcome, type SessionStartOptions } from './controller';
import type { InstructionView } from './instructionView';
import { mockParams, mockResult, mockSummary } from './mockResult';
import { appendPast } from './pastBlocks';
import { buildResultHistory, exerciseOutcome, restPart, sessionOutcomes } from './resultModel';
import { MEMORY_SPAN_INSTRUCTION, rdoSpeedNote, type LegacyCheckDone, type MockAnswer, type SetItem, type Step, type StepOf, type TaskAnswer } from './steps';
import { buildSet, flagKey, reviewInputs, setBlockSeed, setDeriveItems, type SetContext } from './taskSet';
import { mockResultView } from './wording/mock';
import { restLine } from './wording/rest';
import { resultCard, resultTitle, verdictWord } from './wording/result';

// The real function, observed: a test can make one call throw inside the commit (A-R19).
vi.mock('./pastBlocks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./pastBlocks')>();
  return { ...actual, appendPast: vi.fn(actual.appendPast) };
});

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = '2026-10-14T09:00:00';

class Clock {
  ms: number;
  constructor(iso = T0) {
    this.ms = new Date(iso).getTime();
  }
  readonly now = (): Date => new Date(this.ms);
  advance(ms: number): void {
    this.ms += ms;
  }
}

const instant = (): Promise<void> => Promise.resolve();

/** Counts the reads of the whole block history. */
class SpyRepo extends MemoryRepository {
  listBlocksCalls = 0;
  override listBlocks(): Promise<BlockRow[]> {
    this.listBlocksCalls++;
    return super.listBlocks();
  }
}

interface Harness {
  c: SessionController;
  repo: Repository;
  clock: Clock;
  sleeps: number[];
}

async function begin(
  plan: SessionPlan,
  o: { repo?: Repository; clock?: Clock; layout?: LayoutId; scale?: number; otherCard?: PartId | null; flaggedItems?: readonly FlaggedItem[] } = {},
): Promise<Harness> {
  const repo = o.repo ?? new MemoryRepository();
  const clock = o.clock ?? new Clock();
  const sleeps: number[] = [];
  const opts: SessionStartOptions = {
    repo,
    plan,
    layout: o.layout ?? 'keyboard',
    now: clock.now,
    appVersion: '0.1.0-test',
    sleep: (ms) => {
      sleeps.push(ms);
      return instant();
    },
  };
  if (o.scale !== undefined) opts.scale = o.scale;
  if (o.otherCard !== undefined) opts.otherCard = o.otherCard;
  if (o.flaggedItems !== undefined) opts.flaggedItems = o.flaggedItems;
  const c = await SessionController.start(opts);
  return { c, repo, clock, sleeps };
}

function expectStep<K extends Step['kind']>(c: SessionController, kind: K): StepOf<K> {
  const s = c.step;
  if (s.kind !== kind) throw new Error(`expected step ${kind}, got ${s.kind}`);
  return s as StepOf<K>;
}

function label(s: Step): string {
  switch (s.kind) {
    case 'instruction':
      return `${s.kind}:${s.view.exercise}`;
    case 'rest':
      return `${s.kind}:${String(s.part)}/${String(s.of)}`;
    case 'reaction_block':
    case 'fatigue_prompt':
      return `${s.kind}:${s.module}`;
    case 'result':
      return `${s.kind}:${s.exercise}`;
    case 'done':
      return `${s.kind}:${s.view.kind}`;
    case 'table_block':
      return `${s.kind}:${s.module}:${s.task}`;
    case 'task_set':
      return `${s.kind}:${s.exercise}`;
    default:
      return s.kind;
  }
}

/** Right answers to the tasks of a set, as its screen passes them (encodeAnswer: the number, «#k» for an option). */
function rightAnswers(items: readonly SetItem[], timeMs = 4000): TaskAnswer[] {
  return items.map((i) => ({ itemId: i.task.id, given: encodeAnswer(i.task.answer), timeMs }));
}

interface DriveOptions {
  /** Clock advance per block. */
  blockMs?: number;
  respond?: Respond;
  stopOnFatigue?: boolean;
}

/** Plays the whole session with a perfect player; returns the labels of every step seen. */
async function drive(h: Harness, o: DriveOptions = {}): Promise<string[]> {
  const seen: string[] = [];
  const blockMs = o.blockMs ?? 30_000;
  for (let i = 0; i < 1000; i++) {
    const s = h.c.step;
    seen.push(label(s));
    switch (s.kind) {
      case 'instruction':
        h.c.ackInstruction();
        break;
      case 'reaction_block':
        h.clock.advance(blockMs);
        await h.c.submitReaction(playTimeline(s.specs, o.respond ?? perfectPlayer));
        break;
      case 'table_block':
        h.clock.advance(blockMs);
        await h.c.submitTable(perfectTableRun(s));
        break;
      case 'numseries_block':
        h.clock.advance(blockMs);
        await h.c.submitNumSeries(perfectSeriesAnswers(s.items));
        break;
      case 'memory_block':
        h.clock.advance(blockMs);
        await h.c.submitMemory(perfectMemoryAnswers(s.trials));
        break;
      case 'task_set':
        h.clock.advance(blockMs);
        await h.c.submitTaskSet(rightAnswers(s.items));
        break;
      case 'lesson':
        h.c.ackLesson();
        break;
      case 'result':
        await h.c.continueAfterResult();
        break;
      case 'rest':
        await h.c.continueAfterRest();
        break;
      case 'fatigue_prompt':
        await h.c.answerFatigue(o.stopOnFatigue ?? true);
        break;
      case 'save_error':
        throw new Error(`unexpected save error: ${s.message}`);
      case 'done':
        return seen;
    }
  }
  throw new Error('session did not finish');
}

/** Past the screen before a part, its instruction or the rest, to the part. */
async function toPart(h: Harness): Promise<void> {
  if (h.c.step.kind === 'instruction') h.c.ackInstruction();
  else if (h.c.step.kind === 'rest') await h.c.continueAfterRest();
}

/**
 * Past what follows a part: the result after a segment's last part (§7.1), the rest between parts (§7.8). What comes
 * then: the next part, its instruction when the rule changed, the next segment.
 */
async function afterPart(h: Harness): Promise<void> {
  if (h.c.step.kind === 'result') await h.c.continueAfterResult();
  else if (h.c.step.kind === 'rest') await h.c.continueAfterRest();
}

/** A part as stored: its row, its levels and flags, and what its summaryJson says. */
interface Part {
  row: BlockRow;
  lBefore: number;
  lAfter: number;
  flags: BlockFlag[];
  /** «Успешно»: the share of successes of a reaction part (summaryJson.score, Р4), the block score of the others. */
  score: number;
  summary: Record<string, unknown>;
}

function partOf(row: BlockRow): Part {
  const summary = JSON.parse(row.summaryJson) as Record<string, unknown>;
  const share = summary['score'];
  return { row, lBefore: row.lBefore, lAfter: row.lAfter, flags: row.flags, score: typeof share === 'number' ? share : row.score, summary };
}

/** The part stored last. */
async function lastPart(h: Pick<Harness, 'repo'>): Promise<Part> {
  const row = (await h.repo.listBlocks()).at(-1);
  if (row === undefined) throw new Error('no part stored yet');
  return partOf(row);
}

/** Plays the next reaction part (after its instruction or the rest) and returns it as stored. */
async function playReaction(h: Harness, respond: Respond = perfectPlayer, dropped?: (idx: number) => boolean): Promise<Part> {
  await toPart(h);
  const block = expectStep(h.c, 'reaction_block');
  const stored = (await h.repo.listBlocks()).length;
  await h.c.submitReaction(playTimeline(block.specs, respond, dropped ? { dropped } : {}));
  const row = (await h.repo.listBlocks())[stored];
  if (row === undefined) throw new Error(`the part was not stored; the step is ${h.c.step.kind}`);
  return partOf(row);
}

/** The result on screen (§7.1), its no-break spaces as plain ones (the tests write plain spaces). */
function resultView(h: Harness): StepOf<'result'>['view'] {
  return JSON.parse(JSON.stringify(expectStep(h.c, 'result').view).replaceAll(NBSP, ' ')) as StepOf<'result'>['view'];
}

/** The end of a diagnostic on screen: its results as in 0.3.0 (until task U7). */
function legacyOf(h: Pick<Harness, 'c'>): LegacyCheckDone {
  const { view } = expectStep(h.c, 'done');
  if (view.kind !== 'check') throw new Error(`expected the results of a diagnostic, got ${view.kind}`);
  return view.legacy;
}

/** The rows of «Подробнее» of the result on screen, «label: value» (a row without a label: its value). */
function detailLines(h: Harness): string[] {
  return resultView(h).details.map((d) => (d.label === '' ? d.value : `${d.label}: ${d.value}`));
}

function stateWith(module: ModuleId, over: Partial<ModuleState>): ModuleState {
  return { ...defaultModuleState(module), ...over };
}

/** The trials of a block as the module deals them: a training block adds a jitter to each (F9; toEqual leaves undefined out). */
const unjittered = (specs: readonly TrialSpec[]): unknown[] => specs.map((t) => ({ ...t, jitter: undefined }));

/** СЗМР parameters at L with the key mapping of segment `segmentIndex` of the plan with `planSeed` (F9). */
function szmrSegment(L: number, planSeed: number, segmentIndex = 0): SzmrParams {
  const p = szmr.params(L);
  return szmr.withMapping?.(p, deriveSeed(planSeed, 'map:' + String(segmentIndex))) ?? p;
}

/** Params of a block of the load bands at level L (Р9: its level counts as played, not as an old window level). */
const bandParams = (L: number): string => JSON.stringify({ band: Math.floor(L / 4) });

/**
 * A repository with `state` saved and `n` level-moving blocks of its module at its lSaved, in a training session 30
 * days before T0: calibration counts the stored level-moving blocks, not lifetimeBlocks (T-R38).
 */
async function calibratedRepo(state: ModuleState, n = 3): Promise<MemoryRepository> {
  const repo = new MemoryRepository();
  const at = new Date(new Date(T0).getTime() - 30 * DAY).toISOString();
  await repo.createSession(session('calibrated', at, { endedAt: at }));
  for (let i = 0; i < n; i++) {
    const row = block(`calibrated${String(i)}`, 'calibrated', at, { module: state.module, lBefore: state.lSaved, lAfter: state.lSaved, paramsJson: bandParams(state.lSaved) });
    await repo.addBlock(row, [], []);
  }
  await repo.saveModuleState(state);
  return repo;
}

/** The summaryJson of the latest of these block rows (a reaction block's). */
function storedSummary(rows: readonly BlockRow[]): {
  cvRt: number | null;
  stability: { cvAll: number; lapses: number; lapseLimit: number; cvMax: number; held: boolean; cap: number | null };
} {
  const row = rows.at(-1);
  if (row === undefined) throw new Error('expected a stored block');
  return JSON.parse(row.summaryJson) as ReturnType<typeof storedSummary>;
}

const segment = (module: ModuleId, budgetMs: number): SessionPlan['segments'][number] => ({
  module,
  budgetMs,
  purpose: 'free',
});

/** The training plan Home shows on `todayIso` to a user without history and without a test date. */
function firstDayPlan(states: Record<ModuleId, ModuleState>, todayIso: string, seed: number): SessionPlan {
  return planTraining(states, todayIso, seed, currentPhase({ firstSessionAt: null, today: todayIso, testDate: null, states }));
}

describe('SessionController — flow', () => {
  it('Go/No-Go swaps its colours in the segments the plan seed picks (F8); answers by the expected key score 1', async () => {
    let seed = 1;
    while (isSwappedSegment(seed, 0) || !isSwappedSegment(seed, 1)) seed++;
    const h = await begin({ kind: 'free', seed, segments: [segment('gonogo', 1), segment('gonogo', 1)] });
    const texts: string[] = [];
    const scores: number[] = [];
    for (let i = 0; i < 2; i++) {
      texts.push(expectStep(h.c, 'instruction').view.rule);
      h.c.ackInstruction();
      const block = expectStep(h.c, 'reaction_block');
      const goColors = new Set(block.specs.flatMap((t) => (t.expected.kind === 'press' && t.stimulus.kind === 'shape' ? [t.stimulus.color] : [])));
      expect([...goColors]).toEqual([i === 0 ? 'red' : 'green']);
      await h.c.submitReaction(playTimeline(block.specs, perfectPlayer));
      scores.push((await lastPart(h)).score);
      h.clock.advance(1);
      await afterPart(h);
    }
    // The rule only: the load line of 0.3.0 is not on the screen any more (§8.4).
    expect(texts).toEqual([
      'На красный круг нажимай Пробел. На зелёный круг не нажимай ничего.',
      'В этом задании наоборот: на зелёный круг нажимай Пробел, на красный круг — ничего.',
    ]);
    expect(scores).toEqual([1, 1]);
    const swapped = (await h.repo.listBlocks()).map((b) => (JSON.parse(b.paramsJson) as { swapped: boolean }).swapped);
    expect(swapped).toEqual([false, true]);
  });

  it('walks a full training plan to done: each exercise plays its parts, one screen between two parts, one result after the last', async () => {
    const repo = new MemoryRepository();
    const plan = firstDayPlan(await repo.getModuleStates(), T0, 42);
    const h = await begin(plan, { repo });
    const seen = await drive(h, { blockMs: 150_000 });
    /** Parts `from`…n of a reaction exercise, each after the rest, unless its number is in `ruled` (a changed rule). */
    const parts = (step: string, n: number, ruled: readonly number[] = []): string[] =>
      Array.from({ length: n }, (_, i) => (i === 0 ? [step] : [ruled.includes(i + 1) ? `instruction:${step.split(':')[1] ?? ''}` : `rest:${String(i + 1)}/${String(n)}`, step])).flat();
    // The first day (§6.3): the warm-up (2 minutes, 3 parts), two main exercises (5 minutes, 7 parts each), memory as
    // the short one (3 minutes, 2 parts); no number series.
    expect(seen).toEqual([
      'instruction:pzmr',
      // The warm-up has no result: the rule of the next exercise follows its last part (§7.2, §11.4).
      ...parts('reaction_block:pzmr', 3),
      'instruction:szmr',
      // СЗМР gets a third colour at level 8 and a fourth key at 12: a changed rule instead of the rest (§8.4).
      ...parts('reaction_block:szmr', 7, [5, 7]),
      'result:szmr',
      'instruction:gonogo',
      ...parts('reaction_block:gonogo', 7),
      'result:gonogo',
      // Each memory part plays another mode, so each has its own instruction.
      'instruction:memory',
      'memory_block',
      'instruction:memory',
      'memory_block',
      'result:memory',
      'done:card',
    ]);
    const [session] = await repo.listSessions();
    expect(session).toMatchObject({ id: h.c.sessionId, kind: 'training', phase: 'base', appVersion: '0.1.0-test', startedAt: new Date(T0).toISOString() });
    expect(session?.endedAt).toBe(h.clock.now().toISOString());
    const modules = (await repo.listBlocks()).map((b) => b.module);
    expect(modules).toEqual([...Array<string>(3).fill('pzmr'), ...Array<string>(7).fill('szmr'), ...Array<string>(7).fill('gonogo'), 'memory', 'memory']);
    // The end of the card «Реакция и внимание» (§7.9): the warm-up first, then one row per result; nothing to compare
    // with on the first day.
    const done = expectStep(h.c, 'done');
    expect(done.sessionId).toBe(h.c.sessionId);
    if (done.view.kind !== 'card') throw new Error(`expected the end of the card, got ${done.view.kind}`);
    expect(done.view.view).toMatchObject({
      who: 'Реакция и внимание · 14 октября',
      world: 'device',
      rows: [
        { name: 'Разминка', verdict: 'Первый результат' },
        { name: 'Реакция с выбором', verdict: 'Первый результат' },
        { name: 'Нажать или удержаться', verdict: 'Первый результат' },
        { name: 'Память', verdict: 'Первый результат' },
      ],
      otherCardLine: null,
    });
  });

  it('the session row stores the plan phase', async () => {
    const states = await new MemoryRepository().getModuleStates();
    const overload: PhaseInfo = { phase: 'overload', reason: 'test_soon', dayNumber: 30, daysToTest: 20, uncalibrated: [] };
    const training = await begin(planTraining(states, T0, 1, overload));
    expect((await training.repo.listSessions())[0]?.phase).toBe('overload');
    // Plans without a phase (free training, diagnostics) store 'none'.
    const free = await begin(planFree('rdo', 1));
    expect((await free.repo.listSessions())[0]?.phase).toBe('none');
    const diagnostic = await begin(planDiagnostic(1));
    expect((await diagnostic.repo.listSessions())[0]).toMatchObject({ kind: 'diagnostic', phase: 'none' });
  });

  it('free session ends with its result, then done without an end screen; no wellbeing', async () => {
    const h = await begin(planFree('rdo', 3));
    const seen = await drive(h, { blockMs: 100_000 });
    // Each part of «Поймай момент» plays another speed, a condition, not a rule (§8.4, U-R26): one rule, then 7 rests.
    expect(seen).toEqual([
      'instruction:rdo',
      'reaction_block:rdo',
      ...Array.from({ length: 7 }, (_, i) => [`rest:${String(i + 2)}/8`, 'reaction_block:rdo']).flat(),
      'result:rdo',
      'done:none',
    ]);
    expect((await h.repo.listSessions())[0]?.endedAt).not.toBeNull();
    expect(await h.repo.listWellbeing()).toEqual([]);
  });

  it('a segment plays exactly its planned parts, however far the clock goes past its budget (§6.4)', async () => {
    // 2 minutes of «Простая реакция» at 15 signals: round(120 000 / 35 000) = 3 parts.
    const h = await begin({ kind: 'free', seed: 1, segments: [segment('pzmr', 2 * MIN), segment('rdo', 1)] });
    expect(expectStep(h.c, 'instruction').view.partsLine).toBe('3 части, около 2 минут');
    const rests: StepOf<'rest'>[] = [];
    for (let part = 1; part <= 3; part++) {
      if (part > 1) rests.push(expectStep(h.c, 'rest'));
      await toPart(h);
      // Long past the budget after the first part already: the promise holds.
      h.clock.advance(10 * MIN);
      await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    }
    expect(rests.map((r) => [r.module, r.part, r.of])).toEqual([
      ['pzmr', 2, 3],
      ['pzmr', 3, 3],
    ]);
    // After the last part no rest: the result, then the next exercise. A budget too short for a part still plays one.
    expect(expectStep(h.c, 'result')).toMatchObject({ exercise: 'pzmr', last: false });
    await h.c.continueAfterResult();
    expect(expectStep(h.c, 'instruction').view).toMatchObject({ exercise: 'rdo', partLabel: null, partsLine: '1 часть, около 1 минуты' });
    expect((await h.repo.listBlocks()).map((b) => b.module)).toEqual(['pzmr', 'pzmr', 'pzmr']);
  });

  it('the parts are counted under the e2e scale from the budget × scale and the signals of the level (§6.4)', async () => {
    // 5 minutes of «Реакция с выбором» at 20 signals: 2 parts at the scale 0.3, though a part plays only 6 signals.
    const h = await begin(planFree('szmr', 2), { scale: 0.3 });
    expect(expectStep(h.c, 'instruction').view.partsLine).toBe('2 части, около 5 минут');
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').specs).toHaveLength(6);
    expect(await drive(h)).toEqual(['reaction_block:szmr', 'rest:2/2', 'reaction_block:szmr', 'result:szmr', 'done:none']);
    const tiny = await begin(planFree('szmr', 2), { scale: 0.02 });
    expect(expectStep(tiny.c, 'instruction').view.partsLine).toBe('1 часть, около 5 минут');
  });

  it('the rest says one line about the part just finished (restLine of restPart, §7.8)', async () => {
    const h = await begin(planFree('pzmr', 4));
    await toPart(h);
    // Two false starts (answers 50 ms after the onset): «Ошибок: 2. Точность важнее скорости.»
    await h.c.submitReaction(
      playTimeline(expectStep(h.c, 'reaction_block').specs, (spec, idx) => {
        const r = perfectPlayer(spec, idx);
        return r !== null && idx < 2 ? { ...r, rtMs: 50 } : r;
      }),
    );
    const [first] = await h.repo.listBlocks();
    if (first === undefined) throw new Error('a stored part');
    expect(expectStep(h.c, 'rest')).toEqual({ kind: 'rest', module: 'pzmr', part: 2, of: 9, line: restLine(restPart(first)) });
    expect(expectStep(h.c, 'rest').line).toBe('Ошибок: 2. Точность важнее скорости.');
    await toPart(h);
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 3, line: 'Без ошибок.' });
    // A part counted as 0 after Esc takes its number; its rest has no line.
    await toPart(h);
    await h.c.discardBlock('user', 0.5);
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 4, of: 9, line: null });
  });

  it('a part started again before it counts takes no number; a part counted as failed takes one (§6.4)', async () => {
    const h = await begin({ kind: 'free', seed: 7, segments: [segment('pzmr', 2 * MIN)] });
    await toPart(h);
    // Esc in the first 30 %, a focus loss, a drawing error: the same part again, no number taken.
    for (const [reason, progress] of [['user', 0.3], ['focus_lost', 0.9], ['error', 0.6]] as const) {
      expect(await h.c.discardBlock(reason, progress)).toEqual({ kind: 'restarted' });
      expectStep(h.c, 'reaction_block');
    }
    // A part with nothing to score is played again without a write too (as a drawing error).
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 2, of: 3 });
    // Esc after 30 %: the part is stored as failed and takes number 2.
    await toPart(h);
    expect(await h.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted' });
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 3, of: 3 });
    await toPart(h);
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    const rows = await h.repo.listBlocks();
    expect(rows.map((b) => b.flags.includes('discarded'))).toEqual([false, true, false]);
    expect(h.c.discards.map((d) => d.reason)).toEqual(['user', 'focus_lost', 'error']);
    // The result counts the three parts: the one counted as failed is in it with its flag (§7.7, flag 3).
    expect(resultView(h).flag).toBe('Одна часть была прервана и считается неудачной.');
    expect(detailLines(h)).not.toContain('Сыграно частей: 3 из 3');
  });

  it('a diagnostic replay because of the timing takes no number either (I1)', async () => {
    const h = await begin({ ...planDiagnostic(1), segments: [planDiagnostic(1).segments[4] as Segment] });
    expect(expectStep(h.c, 'instruction').view).toMatchObject({ exercise: 'gorbov', partLabel: null, partsLine: '3 части' });
    const dg = await begin({ ...planDiagnostic(1), segments: [planDiagnostic(1).segments[0] as Segment] });
    dg.c.ackInstruction();
    // Five of the 50 scored onsets dropped (the first 5 trials are practice).
    await dg.c.submitReaction(playTimeline(expectStep(dg.c, 'reaction_block').specs, perfectPlayer, { dropped: (idx) => idx >= 5 && idx < 10 }));
    expectStep(dg.c, 'notice');
    dg.c.ackNotice();
    await dg.c.submitReaction(playTimeline(expectStep(dg.c, 'reaction_block').specs, perfectPlayer));
    // One part of one, and a diagnostic shows no result (§7.10): the end with its 0.3.0 table.
    expect(expectStep(dg.c, 'done').view.kind).toBe('check');
    expect(await dg.repo.listBlocks()).toHaveLength(1);
  });

  it('a training or free segment without a budget plays its runs (1 without), however long they take (§6.3)', async () => {
    // Free «Красно-чёрная таблица»: three parts on one table, as in the diagnostic, long past 5 minutes. Three tasks,
    // three rules, no rest between them (§8.4, §7.8).
    const free = await begin(planFree('gorbov', 4));
    const views: InstructionView[] = [];
    const seen = await drive(free, { blockMs: 10 * MIN });
    expect(seen).toEqual([
      'instruction:gorbov',
      'table_block:gorbov:black_up',
      'instruction:gorbov',
      'table_block:gorbov:red_down',
      'instruction:gorbov',
      'table_block:gorbov:alternate',
      'result:gorbov',
      'done:none',
    ]);
    const again = await begin(planFree('gorbov', 4));
    for (let i = 0; i < 3; i++) {
      views.push(expectStep(again.c, 'instruction').view);
      again.c.ackInstruction();
      await again.c.submitTable(perfectTableRun(expectStep(again.c, 'table_block')));
    }
    expect(views.map((v) => [v.partLabel, v.partsLine])).toEqual([
      [null, '3 части'],
      ['Часть 2 из 3', '3 части'],
      ['Часть 3 из 3', '3 части'],
    ]);
    expect(new Set(views.map((v) => v.rule)).size).toBe(3);
    const tables = (await free.repo.listBlocks()).map((b) => JSON.parse(b.paramsJson) as { table: string; tableSeed: number });
    expect(tables.map((t) => [t.table, t.tableSeed])).toEqual(Array.from({ length: 3 }, () => ['series', trainingBlockSeed(4, 0, 0, 0)]));
    // The table as the short exercise of a training: its three parts, then the next segment; a segment without runs plays one.
    const training = await begin({
      kind: 'training',
      seed: 5,
      phase: 'development',
      segments: [
        { module: 'gorbov', budgetMs: 0, purpose: 'attention', runs: 3 },
        { module: 'schulte', budgetMs: 0, purpose: 'attention' },
      ],
    });
    const trained = await drive(training, { blockMs: 1 });
    expect(trained.filter((s) => s.startsWith('table_block'))).toEqual([
      'table_block:gorbov:black_up',
      'table_block:gorbov:red_down',
      'table_block:gorbov:alternate',
      'table_block:schulte:schulte',
    ]);
    expect(trained.filter((s) => s.startsWith('rest'))).toEqual([]);
    expect(trained.filter((s) => s.startsWith('result'))).toEqual(['result:gorbov', 'result:schulte']);
    expect(trained.slice(-2)).toEqual(['result:schulte', 'done:card']);
  });

  it('the instruction step carries its view: rule, keys, parts, badges (§8.4)', async () => {
    const t = await begin(firstDayPlan(await new MemoryRepository().getModuleStates(), T0, 1));
    expect(expectStep(t.c, 'instruction').view).toEqual({
      exercise: 'pzmr',
      title: 'Простая реакция',
      world: 'device',
      partLabel: null,
      partsLine: '3 части, около 2 минут',
      // The rule only: no load line (§8.4).
      rule: pzmr.instruction('keyboard', pzmr.params(0)),
      keys: [{ key: 'Пробел', meaning: null }],
      keysNote: null,
      badges: ['Разминка'],
      alias: 'На отборе это называют: простая зрительно-моторная реакция (ПЗМР).',
    });

    const sz = await begin(planFree('szmr', 1), { layout: 'pult' });
    const szView = expectStep(sz.c, 'instruction').view;
    expect(szView).toMatchObject({ rule: szmr.instruction('pult', szmrSegment(0, 1)), partsLine: '7 частей, около 5 минут', badges: [] });
    expect(szView.keys.map((k) => k.key)).toEqual(['←', '→']);
    expect(szView.keys.every((k) => k.meaning !== null)).toBe(true);
    sz.c.ackInstruction();
    expect(expectStep(sz.c, 'reaction_block')).toMatchObject({ keys: ['ArrowLeft', 'ArrowRight'], layout: 'pult' });

    const gb = await begin(planFree('gorbov', 1));
    expect(expectStep(gb.c, 'instruction').view).toMatchObject({
      exercise: 'gorbov',
      rule: 'Находи и нажимай чёрные числа по порядку от 1 до 24.',
      keys: [],
      keysNote: 'Мышь',
      partsLine: '3 части',
    });

    const sc = await begin(planFree('schulte', 1));
    expect(expectStep(sc.c, 'instruction').view).toMatchObject({ rule: 'Нажимай числа по порядку от 1 до 25.', keysNote: 'Мышь', partsLine: '8 частей, около 5 минут' });

    const dg = await begin({ ...planDiagnostic(1), segments: [planDiagnostic(1).segments[5] as SessionPlan['segments'][number]] });
    expect(expectStep(dg.c, 'instruction').view).toMatchObject({
      rule: '20 задач, общее время — 10 минут. Найди закономерность и введи следующее число. Пробел — пропустить задачу (засчитается как неверная).',
      partsLine: null,
    });
  });

  it('mouse layout falls back to the keyboard when the level needs more than 2 keys', async () => {
    const repo = new MemoryRepository();
    await repo.saveModuleState(stateWith('szmr', { lSaved: 17, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(planFree('szmr', 1), { repo, layout: 'mouse' });
    const { view } = expectStep(h.c, 'instruction');
    expect(view.keys.map((k) => k.key)).toEqual(['D', 'F', 'J', 'K']);
    expect(view.rule).toBe(szmr.instruction('mouse', szmrSegment(16, 1)));
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block')).toMatchObject({ L: 16, keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'], layout: 'keyboard' });
  });

  it('shows the instruction again, with «Часть k из n», when the rule changes mid-segment (СЗМР gets a third color)', async () => {
    const repo = new MemoryRepository();
    await repo.saveModuleState(stateWith('szmr', { lSaved: 8, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(planFree('szmr', 1), { repo });
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').L).toBe(7);
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    // The segment's first block: g = 2 (F6).
    expect((await lastPart(h)).lAfter).toBe(9);
    // The segment's key mapping for three colours on two keys, from the segment's seed (F9): no rest, the rule instead.
    expect(expectStep(h.c, 'instruction').view).toMatchObject({
      rule: szmr.instruction('keyboard', szmrSegment(9, 1)),
      partLabel: 'Часть 2 из 7',
      partsLine: '7 частей, около 5 минут',
    });
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').L).toBe(9);
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    // The same rule at the next level: the rest, not the rule.
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 3, of: 7 });
  });

  it('a new load band with the same rule brings no instruction: the rest (§8.4)', async () => {
    const h = await begin(planFree('gonogo', 2));
    const bands: unknown[] = [];
    const screens: string[] = [];
    for (let part = 1; part <= 3; part++) {
      if (part > 1) screens.push(label(h.c.step));
      await toPart(h);
      await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
      bands.push((JSON.parse((await h.repo.listBlocks()).at(-1)?.paramsJson ?? '{}') as { band?: unknown }).band);
    }
    // Levels 0, 2, 4: band 0, 0, then band 1 with another load and the same rule.
    expect(bands).toEqual([0, 0, 1]);
    expect(screens).toEqual(['rest:2/7', 'rest:3/7']);
  });

  it('calls in the wrong step are rejected', async () => {
    const h = await begin(planFree('pzmr', 1));
    await expect(h.c.submitReaction({ onsets: [], droppedOnset: [], presses: [] })).rejects.toThrow(/instruction/);
    expect(() => {
      h.c.continueAfterResult().catch(() => undefined);
    }).not.toThrow();
    await expect(h.c.continueAfterResult()).rejects.toThrow(/expected step result/);
    h.c.ackInstruction();
    expect(() => {
      h.c.ackInstruction();
    }).toThrow(/reaction_block/);
    await expect(h.c.submitTable(perfectTableRun({ task: 'schulte', params: { size: 5, timeLimitMs: 1, reshuffleEvery: null } }))).rejects.toThrow();
    await expect(h.c.retrySave()).rejects.toThrow();
    await expect(h.c.answerFatigue(true)).rejects.toThrow();
  });

  it('a second action while a save is in flight is rejected', async () => {
    const h = await begin(planFree('pzmr', 1));
    h.c.ackInstruction();
    const tl = playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer);
    const first = h.c.submitReaction(tl);
    await expect(h.c.submitReaction(tl)).rejects.toThrow(/in progress/);
    await expect(h.c.discardBlock('error', 0)).rejects.toThrow(/in progress/);
    await first;
    expect(await h.repo.listBlocks()).toHaveLength(1);
  });
});

describe('SessionController — levels and persistence', () => {
  it('level rises for perfect player and is saved', async () => {
    const h = await begin(planFree('pzmr', 1));
    const first = await playReaction(h);
    expect(first.lBefore).toBe(0);
    expect(first.lAfter).toBeGreaterThan(first.lBefore);
    let st = (await h.repo.getModuleStates()).pzmr;
    expect(st).toMatchObject({ lifetimeBlocks: 1, lSaved: first.lAfter, lastTrainedAt: new Date(T0).toISOString() });

    await afterPart(h);
    const second = await playReaction(h);
    expect(second.lBefore).toBe(first.lAfter);
    expect(second.lAfter).toBeGreaterThan(second.lBefore);
    st = (await h.repo.getModuleStates()).pzmr;
    expect(st).toMatchObject({ lifetimeBlocks: 2, lSaved: second.lAfter, sessionEndLevels: [second.lAfter] });
  });

  it('a perfect first block as stored: its levels, calibration and numbers', async () => {
    const h = await begin(planFree('pzmr', 1));
    const part = await playReaction(h);
    expect(part).toMatchObject({ lBefore: 0, lAfter: 2, score: 1, flags: ['calibration'] });
    expect(part.summary).toMatchObject({ n: 15, score: 1, penalizedScore: 1, medianRt: 300, meanRt: 300, sdRt: 0 });
    expect(part.summary['stability']).toMatchObject({ cvAll: 0, held: false });
  });

  it('the staircase runs on the penalised score; «Успешно» keeps the share of successes', async () => {
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 4, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('szmr', 1), { repo });
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    expect(block.specs).toHaveLength(20);
    const otherKey = (key: InputKey): InputKey => block.keys.find((k) => k !== key) as InputKey;
    // Trial 0: a press 50 ms before its onset (a false start); trials 1 and 2: the other key; the rest: hits at 300 ms.
    const respond: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      if (r === null) throw new Error('СЗМР trials are press trials');
      if (idx === 0) return { ...r, rtMs: -50 };
      return idx <= 2 ? { ...r, key: otherKey(r.key) } : r;
    };
    await h.c.submitReaction(playTimeline(block.specs, respond));
    const view = await lastPart(h);
    const row = (await repo.listBlocks()).at(-1);
    const summary = JSON.parse(row?.summaryJson ?? '{}') as {
      counts: unknown;
      score: number;
      penalizedScore: number;
      stability: { cvAll: number | null; lapses: number; lapseLimit: number };
    };
    expect(summary.counts).toMatchObject({ hit: 17, wrong: 2, false_start: 1 });
    expect(row?.score).toBeCloseTo(0.65, 12);
    expect(summary.score).toBeCloseTo(0.85, 12);
    expect(summary.penalizedScore).toBeCloseTo(0.65, 12);
    const { cvAll, lapses, lapseLimit } = summary.stability;
    const input = { score: 0.65, calibration: false, prevScoreSameSession: null, firstOfSegment: true, cvAll, lapses, lapseLimit, cvMax: szmr.cvMax, timingUnreliable: false };
    expect(view.lAfter).toBe(nextLevel(view.lBefore, input));
    // The share 0.85 would have raised the level; s 0.65 takes 0.75 off it.
    expect(view.lAfter).toBe(view.lBefore - 0.75);
    expect(view.score).toBe(0.85);
  });

  it('the g = 2 rule and fatigue use the penalised score', async () => {
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 4, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('szmr', 1), { repo });
    /** The first `falseStarts` trials answered 50 ms after onset (false starts), the others hit at `rtMs`. */
    const player =
      (falseStarts: number, rtMs: number): Respond =>
      (spec, idx) => {
        const r = perfectPlayer(spec, idx);
        return r === null ? null : { ...r, rtMs: idx < falseStarts ? 50 : rtMs };
      };
    // 19 hits and 1 false start: the share 0.95 would give the next block g = 2; s 0.85 does not.
    const first = await playReaction(h, player(1, 300));
    expect(first.score).toBe(0.95);
    expect(first.row.score).toBeCloseTo(0.85, 12);
    // The first block of the segment: g = 1 on the penalised s 0.85 (below 0.9), although the share is 0.95.
    expect(first.lAfter - first.lBefore).toBe(0.25);
    await afterPart(h);
    const second = await playReaction(h, player(0, 300));
    expect(second.lBefore).toBe(first.lAfter);
    expect(second.lAfter - second.lBefore).toBe(1);
    // Then 2 blocks at 400 ms with 2 false starts each: share 0.9, s 0.7. Against the first two blocks s fell by
    // 0.925 − 0.7 = 0.225 ≥ 0.15 (the share only by 0.975 − 0.9 = 0.075), and the median RT rose by a third: fatigue.
    await afterPart(h);
    await playReaction(h, player(2, 400));
    await afterPart(h);
    const fourth = await playReaction(h, player(2, 400));
    expect(fourth.score).toBe(0.9);
    await afterPart(h);
    expect(h.c.step).toEqual({ kind: 'fatigue_prompt', module: 'szmr' });
  });

  it('stroop block stores its conditions (the result card names them, §7.6)', async () => {
    const h = await begin(planFree('stroop', 4));
    const slowerOnIncongruent: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r !== null && spec.cond === 'incongruent' ? { ...r, rtMs: r.rtMs + 80 } : r;
    };
    await playReaction(h, slowerOnIncongruent);
    const [row] = await h.repo.listBlocks();
    const summary = JSON.parse(row?.summaryJson ?? '{}') as { conditions?: unknown; frameMs?: unknown };
    expect(summary.conditions).toEqual({
      congruent: { n: 10, errors: 0, medianRt: 300 },
      incongruent: { n: 10, errors: 0, medianRt: 380 },
    });
    expect(summary).toHaveProperty('frameMs', null);
    const trials = await h.repo.listTrials(row?.id ?? '');
    expect(trials.map((t) => (JSON.parse(t.stimulusJson) as { cond?: unknown }).cond).sort()).toEqual([
      ...Array<string>(10).fill('congruent'),
      ...Array<string>(10).fill('incongruent'),
    ]);
  });

  it('taskswitch block stores its conditions', async () => {
    const h = await begin(planFree('taskswitch', 4));
    const slowerOnSwitch: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r !== null && spec.cond === 'switch' ? { ...r, rtMs: r.rtMs + 150 } : r;
    };
    await playReaction(h, slowerOnSwitch);
    const [row] = await h.repo.listBlocks();
    // L = 0: 20 trials, the first without a condition, round(0.2 · 19) = 4 switches.
    expect((JSON.parse(row?.summaryJson ?? '{}') as { conditions?: unknown }).conditions).toEqual({
      repeat: { n: 15, errors: 0, medianRt: 300 },
      switch: { n: 4, errors: 0, medianRt: 450 },
    });
    const trials = await h.repo.listTrials(row?.id ?? '');
    const first = JSON.parse(trials[0]?.stimulusJson ?? '{}') as { cueLeadMs?: unknown; cond?: unknown };
    expect(first).toMatchObject({ cueLeadMs: 900 });
    expect(first).not.toHaveProperty('cond');
  });

  it('pomeh block stores its quiet and noisy medians', async () => {
    const h = await begin(planFree('pomeh', 4));
    const slowerOnNoisy: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r !== null && spec.cond === 'noisy' ? { ...r, rtMs: r.rtMs + 35 } : r;
    };
    await playReaction(h, slowerOnNoisy);
    const [row] = await h.repo.listBlocks();
    const summary = JSON.parse(row?.summaryJson ?? '{}') as { conditions?: Record<string, { n: number }> };
    expect(summary.conditions).toMatchObject({ quiet: { errors: 0, medianRt: 300 }, noisy: { errors: 0, medianRt: 335 } });
    expect((summary.conditions?.quiet?.n ?? 0) + (summary.conditions?.noisy?.n ?? 0)).toBe(20);
    expect(summary).not.toHaveProperty('audioPlayed');
  });

  it('a block with sound that did not play stores it (the result card says so, flag 9 §7.7)', async () => {
    const repo = new MemoryRepository();
    await repo.saveModuleState(stateWith('pomeh', { lSaved: 19, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(planFree('pomeh', 4), { repo });
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    expect(block).toMatchObject({ L: 18, layers: { audio: { layers: ['hum', 'beeps'], gain: 0.6 }, gate: 'noisy' } });
    await h.c.submitReaction({ ...playTimeline(block.specs, perfectPlayer), audioPlayed: false });
    const view = await lastPart(h);
    // The level follows the visible task as usual.
    expect(view.score).toBe(1);
    expect(view.lAfter).toBeGreaterThan(view.lBefore);
    const [row] = await h.repo.listBlocks();
    expect(JSON.parse(row?.summaryJson ?? '{}')).toHaveProperty('audioPlayed', false);

    await afterPart(h);
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    const next = expectStep(h.c, 'reaction_block');
    await h.c.submitReaction({ ...playTimeline(next.specs, perfectPlayer), audioPlayed: true });
    expect(JSON.parse((await h.repo.listBlocks())[1]?.summaryJson ?? '{}')).toHaveProperty('audioPlayed', true);
  });

  it('reaction blocks without conditions store an empty conditions object', async () => {
    const h = await begin(planFree('pzmr', 1));
    await playReaction(h);
    const [row] = await h.repo.listBlocks();
    expect((JSON.parse(row?.summaryJson ?? '{}') as { conditions?: unknown }).conditions).toEqual({});
  });

  it('the CV cap lifts the level by 0.5 and the stored summary says why', async () => {
    // A first block ever (calibration, g = 2): s = 1 would give +2. Answers alternate 250 and 450 ms: CV_all 0.293.
    const h = await begin(planFree('szmr', 1));
    const view = await playReaction(h, (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: idx % 2 === 0 ? 250 : 450 };
    });
    expect(view.score).toBe(1);
    expect(view.lBefore).toBe(0);
    expect(view.lAfter).toBe(0.5);
    const { stability } = storedSummary(await h.repo.listBlocks());
    expect(stability).toEqual({ cvAll: expect.closeTo(0.29314, 5) as number, lapses: 0, lapseLimit: 2, cvMax: 0.22, held: true, cap: 0.5 });
  });

  it('lapses hold the level', async () => {
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 4, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('szmr', 1), { repo });
    // 17 answers at 300 ms and 3 misses: s 0.85 would give +0.25; 3 lapses reach the limit of 2 and hold it.
    const view = await playReaction(h, (spec, idx) => (idx < 3 ? null : perfectPlayer(spec, idx)));
    expect(view.score).toBe(0.85);
    expect(view.lAfter).toBe(view.lBefore);
    expect(storedSummary(await repo.listBlocks()).stability).toEqual({ cvAll: 0, lapses: 3, lapseLimit: 2, cvMax: 0.22, held: true, cap: 0 });
  });

  it('the rule holds nothing when it did not lower the step', async () => {
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 4, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('szmr', 1), { repo });
    /** Answers alternate 250 and 450 ms (CV_all 0.29); `wrong` trials get the other key, `missed` ones none. */
    const uneven =
      (wrong: (idx: number) => boolean, missed: (idx: number) => boolean): Respond =>
      (spec, idx) => {
        const r = perfectPlayer(spec, idx);
        if (r === null || missed(idx)) return null;
        const key = wrong(idx) ? (expectStep(h.c, 'reaction_block').keys.find((k) => k !== r.key) as InputKey) : r.key;
        return { key, rtMs: idx % 2 === 0 ? 250 : 450 };
      };
    // s 0.8 and below: no rule, whatever the spread and the lapses. The segment's first block, so the next is not.
    const weak = await playReaction(
      h,
      uneven(() => false, (idx) => idx % 5 === 0),
    );
    expect(weak.score).toBe(0.8);
    expect(storedSummary(await repo.listBlocks()).stability).toMatchObject({ lapses: 4, held: false, cap: null });
    // s 0.9 (one wrong key) gives +0.5: the CV cap fires but lowers nothing.
    await afterPart(h);
    const capped = await playReaction(
      h,
      uneven((idx) => idx === 0, () => false),
    );
    expect(capped.lAfter - capped.lBefore).toBe(0.5);
    expect(storedSummary(await repo.listBlocks()).stability).toMatchObject({ lapses: 0, held: false, cap: 0.5 });
    // s 1, every answer at 300 ms: the rule does not fire.
    await afterPart(h);
    const steady = await playReaction(h);
    expect(steady.lAfter - steady.lBefore).toBe(1);
    expect(storedSummary(await repo.listBlocks()).stability).toMatchObject({ cvAll: 0, held: false, cap: null });
  });

  it('a late answer enters CV_all: the rule uses it (Р6)', async () => {
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 4, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('szmr', 1), { repo });
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    // Trial 5 gets no answer in its window, then the right key 300 ms after it: a late answer, before trial 6.
    const tl = playTimeline(block.specs, (spec, idx) => (idx === 5 ? null : perfectPlayer(spec, idx)));
    const late = block.specs[5];
    if (late?.expected.kind !== 'press') throw new Error('СЗМР trials are press trials');
    const lateTs = (tl.onsets[5] as number) + late.windowMs + 300;
    expect(lateTs).toBeLessThan(tl.onsets[6] as number);
    await h.c.submitReaction({ ...tl, presses: [...tl.presses, { key: late.expected.key, ts: lateTs }] });
    const view = await lastPart(h);
    const stored = storedSummary(await repo.listBlocks());
    expect(stored.cvRt).toBe(0);
    expect(stored.stability.cvAll).toBeGreaterThan(0.22);
    // s 0.95 (+0.75) capped at +0.5 by the spread of that one slow answer; it is 1 lapse, below the limit of 2.
    expect(stored.stability).toMatchObject({ lapses: 1, held: true, cap: 0.5 });
    expect(view.lAfter - view.lBefore).toBe(0.5);
  });

  it('segment starts at startLevel(lSaved, days since last training)', async () => {
    const at = async (lastTrainedAt: string | null, lSaved: number): Promise<number> => {
      const repo = new MemoryRepository();
      await repo.saveModuleState(stateWith('gonogo', { lSaved, lastTrainedAt, lifetimeBlocks: lastTrainedAt ? 9 : 0 }));
      const h = await begin(planFree('gonogo', 1), { repo });
      h.c.ackInstruction();
      return expectStep(h.c, 'reaction_block').L;
    };
    expect(await at(new Date(new Date(T0).getTime() - 2 * DAY).toISOString(), 10)).toBe(9);
    expect(await at(new Date(new Date(T0).getTime() - 6 * DAY).toISOString(), 10)).toBe(8);
    expect(await at(new Date(new Date(T0).getTime() - 20 * DAY).toISOString(), 10)).toBe(7);
    expect(await at(new Date(new Date(T0).getTime() + 3 * DAY).toISOString(), 10)).toBe(9); // clock went back
    expect(await at(null, 0)).toBe(0);
    expect(await at(new Date(T0).toISOString(), 0.5)).toBe(0);
  });

  it('days since the last training come from lastTrainedAt: 5 days → −2', async () => {
    const daysAgo = (d: number): string => new Date(new Date(T0).getTime() - d * DAY).toISOString();
    const repo = new MemoryRepository();
    await repo.createSession(session('s5', daysAgo(5), { endedAt: daysAgo(5) }));
    for (let i = 0; i < 3; i++) await repo.addBlock(block(`n${String(i)}`, 's5', daysAgo(5), { module: 'gonogo', lBefore: 10, lAfter: 10, paramsJson: bandParams(10) }), [], []);
    // An overload block yesterday is not training of the level: the break is still 5 days.
    await repo.createSession(session('s1', daysAgo(1), { endedAt: daysAgo(1) }));
    await repo.addBlock(block('o', 's1', daysAgo(1), { module: 'gonogo', lBefore: 13, lAfter: 14, flags: ['overload'] }), [], []);
    const state = deriveModuleStates(await repo.listSessions(), await repo.listBlocks()).gonogo;
    expect(state).toMatchObject({ lSaved: 10, lastTrainedAt: daysAgo(5) });
    await repo.saveModuleState(state);
    const h = await begin(planFree('gonogo', 1), { repo });
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').L).toBe(8);
  });

  it('the first block of a segment gets g = 2 at s ≥ 0.9', async () => {
    const repo = await calibratedRepo(stateWith('pzmr', { lSaved: 6, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('pzmr', 1), { repo });
    const view = await playReaction(h);
    expect(view).toMatchObject({ lBefore: 5, lAfter: 7, flags: [] });
  });

  it('the first-block boost is only for a segment that started with the start drop (T-R36)', async () => {
    const repo = await calibratedRepo(stateWith('pzmr', { lSaved: 6, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin({ kind: 'free', seed: 3, segments: [segment('pzmr', 1), segment('rdo', 1), segment('pzmr', 1)] }, { repo });
    // One miss: s 14/15 is below 0.95, so the previous-score rule gives the later block nothing.
    const first = await playReaction(h, (spec, idx) => (idx === 0 ? null : perfectPlayer(spec, idx)));
    expect(first.lBefore).toBe(5);
    h.clock.advance(1);
    await afterPart(h);
    await playReaction(h);
    h.clock.advance(1);
    await afterPart(h);
    // The module comes back at its level in the session, without a drop: s 1.0 gets g = 1.
    const again = await playReaction(h);
    expect(again.lBefore).toBe(first.lAfter);
    expect(again.lAfter - again.lBefore).toBe(1);
  });

  it('calibration covers the first 3 blocks of a module ever', async () => {
    const repo = await calibratedRepo(stateWith('pzmr', { lSaved: 4, lastTrainedAt: T0, lifetimeBlocks: 1 }), 1);
    const h = await begin(planFree('pzmr', 1), { repo });
    const flags: string[][] = [];
    for (let i = 0; i < 3; i++) {
      flags.push((await playReaction(h)).flags);
      await afterPart(h);
    }
    expect(flags).toEqual([['calibration'], ['calibration'], []]);
  });

  it('blocks persist before session end', async () => {
    const h = await begin(planFree('gonogo', 1));
    await playReaction(h);
    await afterPart(h);
    await playReaction(h);
    expect(await h.repo.listBlocks()).toHaveLength(2);
    const [session] = await h.repo.listSessions();
    expect(session?.endedAt).toBeNull();
  });

  it('writes block, trial rows and params as JSON', async () => {
    const h = await begin(planFree('pzmr', 9));
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    const tl = playTimeline(block.specs, perfectPlayer);
    await h.c.submitReaction(tl);
    const [row] = await h.repo.listBlocks();
    if (!row) throw new Error('no block');
    expect(row).toMatchObject({ sessionId: h.c.sessionId, module: 'pzmr', lBefore: 0, lAfter: 2, score: 1, flags: ['calibration'] });
    expect(JSON.parse(row.paramsJson)).toEqual({ ...pzmr.params(0), layout: 'keyboard', nominalWindowMs: 1000, floorMs: null });
    expect(JSON.parse(row.summaryJson)).toMatchObject({ n: 15, score: 1, medianRt: 300 });
    const trials = await h.repo.listTrials(row.id);
    expect(trials).toHaveLength(15);
    expect(trials[0]).toMatchObject({
      idx: 0,
      onsetTs: tl.onsets[0],
      responseTs: (tl.onsets[0] ?? 0) + 300,
      rtMs: 300,
      outcome: 'hit',
      frameDropped: false,
    });
    expect(JSON.parse(trials[0]?.stimulusJson ?? '')).toEqual(block.specs[0]);
    expect(JSON.parse(trials[0]?.responseJson ?? '')).toEqual({ key: 'Space', rtMs: 300, errorMs: null, outcome: 'hit', practice: false, kind: 'press' });
  });

  it('reaction summaryJson carries the block frame interval', async () => {
    const h = await begin(planFree('pzmr', 9));
    const frameMsOf = async (): Promise<unknown[]> =>
      (await h.repo.listBlocks()).map((b) => (JSON.parse(b.summaryJson) as { frameMs?: unknown }).frameMs);
    h.c.ackInstruction();
    const first = expectStep(h.c, 'reaction_block');
    await h.c.submitReaction({ ...playTimeline(first.specs, perfectPlayer), frameMs: 8.333 });
    expect(await frameMsOf()).toEqual([8.333]);
    h.clock.advance(30_000);
    await afterPart(h);
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    const second = expectStep(h.c, 'reaction_block');
    await h.c.submitReaction(playTimeline(second.specs, perfectPlayer));
    expect(await frameMsOf()).toEqual([8.333, null]);
  });

  it('training block seeds: deriveSeed(plan.seed, segment:block:attempt)', async () => {
    const h = await begin(planFree('pzmr', 77));
    h.c.ackInstruction();
    const gen = (salt: string, L: number): unknown => pzmr.generateBlock(pzmr.params(L), createRng(deriveSeed(77, salt)), 'keyboard', 15);
    expect(unjittered(expectStep(h.c, 'reaction_block').specs)).toEqual(gen('0:0:0', 0));
    await h.c.discardBlock('focus_lost', 0.5);
    expect(unjittered(expectStep(h.c, 'reaction_block').specs)).toEqual(gen('0:0:1', 0));
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    await afterPart(h);
    expect(unjittered(expectStep(h.c, 'reaction_block').specs)).toEqual(gen('0:1:0', 2));
  });

  it('discardBlock keeps level and writes nothing', async () => {
    const h = await begin(planFree('szmr', 5));
    await playReaction(h);
    await afterPart(h);
    const before = expectStep(h.c, 'reaction_block');
    const blocksBefore = await h.repo.listBlocks();
    const stateBefore = await h.repo.getModuleStates();
    expect(await h.c.discardBlock('focus_lost', 0.9)).toEqual({ kind: 'restarted' });
    const after = expectStep(h.c, 'reaction_block');
    expect(after.module).toBe('szmr');
    expect(after.L).toBe(before.L);
    expect(after.specs).not.toEqual(before.specs);
    expect(await h.repo.listBlocks()).toEqual(blocksBefore);
    expect(await h.repo.getModuleStates()).toEqual(stateBefore);
    expect(h.c.discards).toEqual([{ module: 'szmr', reason: 'focus_lost' }]);
    // The replacement counts as the same block: its result moves the level once.
    await h.c.submitReaction(playTimeline(after.specs, perfectPlayer));
    expect((await lastPart(h)).lBefore).toBe(before.L);
    expect(await h.repo.listBlocks()).toHaveLength(2);
  });

  it('discardBlock works for tables and the number series of a check too', async () => {
    const t = await begin(planFree('schulte', 5));
    t.c.ackInstruction();
    const table = expectStep(t.c, 'table_block');
    expect(await t.c.discardBlock('user', 0.3)).toEqual({ kind: 'restarted' });
    expect(t.c.discards).toEqual([{ module: 'schulte', reason: 'user' }]);
    const again = expectStep(t.c, 'table_block');
    expect(again.seed).not.toBe(table.seed);
    expect(again.L).toBe(table.L);

    const n = await begin({ ...planDiagnostic(1), segments: [planDiagnostic(1).segments[5] as Segment] });
    n.c.ackInstruction();
    const items = expectStep(n.c, 'numseries_block').items;
    expect(await n.c.discardBlock('error', 0.9, [])).toEqual({ kind: 'restarted' });
    expect(expectStep(n.c, 'numseries_block').items).not.toEqual(items);
    expect(await n.repo.listBlocks()).toEqual([]);
  });

  it('timing_unreliable block does not change L', async () => {
    const state = stateWith('pzmr', { lSaved: 10, lastTrainedAt: T0, lifetimeBlocks: 3, sessionEndLevels: [10], savedHistory: [10] });
    const repo = await calibratedRepo(state);
    const h = await begin(planFree('pzmr', 1), { repo });
    const unreliable = await playReaction(h, perfectPlayer, (idx) => idx < 2); // 2 of 15 onsets dropped > 5 %
    expect(unreliable.flags).toEqual(['timing_unreliable']);
    expect(unreliable.lBefore).toBe(9);
    expect(unreliable.lAfter).toBe(9);
    // Module state is re-derived from history: the block counts, but gives no session-end level.
    expect((await h.repo.getModuleStates()).pzmr).toMatchObject({ lifetimeBlocks: 4, sessionEndLevels: [10], lSaved: 10 });

    // The unreliable s = 1 does not count as the previous score, and it measured nothing, so it does not use up the
    // segment's first-block boost (T-R35): the next block, s 14/15 ≥ 0.9, gets g = 2 as the first one.
    await afterPart(h);
    const next = await playReaction(h, (spec, idx) => (idx === 0 ? null : perfectPlayer(spec, idx)));
    expect(next.score).toBeCloseTo(14 / 15, 12);
    expect(next.lAfter).toBeCloseTo(9 + (2 * (14 / 15 - 0.8)) / 0.2, 9);
    // That block was stored: the one after it is not the first any more (s 14/15 again, g = 1).
    await afterPart(h);
    const third = await playReaction(h, (spec, idx) => (idx === 0 ? null : perfectPlayer(spec, idx)));
    expect(third.lAfter - third.lBefore).toBeCloseTo((14 / 15 - 0.8) / 0.2, 9);
  });

  it('state writes never read the whole block history (R26); it is read once at session start (О11)', async () => {
    const repo = new SpyRepo();
    const clock = new Clock();
    for (let day = 0; day < 2; day++) {
      const plan = firstDayPlan(await repo.getModuleStates(), clock.now().toISOString(), 42 + day);
      const h = await begin(plan, { repo, clock });
      const atStart = repo.listBlocksCalls;
      await drive(h, { blockMs: 150_000 });
      expect(repo.listBlocksCalls).toBe(atStart);
      clock.advance(DAY);
    }
    expect(repo.listBlocksCalls).toBe(2);
    expect(await repo.getModuleStates()).toEqual(deriveModuleStates(await repo.listSessions(), await repo.listBlocks()));
    expect(await repo.getRatings()).toEqual(deriveRatings(await repo.listLogicItems()));
  });

  it('a block with nothing to score is played again without a write (summary.n === 0)', async () => {
    const real = pzmr.generateBlock.bind(pzmr);
    const spy = vi
      .spyOn(pzmr, 'generateBlock')
      .mockImplementationOnce((p, rng, layout, size) => real(p, rng, layout, size).map((t) => ({ ...t, practice: true })));
    try {
      const h = await begin(planFree('pzmr', 1));
      h.c.ackInstruction();
      const onlyPractice = expectStep(h.c, 'reaction_block');
      expect(onlyPractice.specs.every((t) => t.practice === true)).toBe(true);
      await h.c.submitReaction(playTimeline(onlyPractice.specs, perfectPlayer));
      const again = expectStep(h.c, 'reaction_block');
      expect(again.L).toBe(0);
      expect(unjittered(again.specs)).toEqual(real(pzmr.params(0), createRng(deriveSeed(1, '0:0:1')), 'keyboard', 15));
      expect(h.c.discards).toEqual([{ module: 'pzmr', reason: 'error' }]);
      expect(await h.repo.listBlocks()).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it('two consecutive start() calls in the same day are independent sessions; state reflects both', async () => {
    const repo = new MemoryRepository();
    const clock = new Clock();
    const a = await begin(planFree('pzmr', 1), { repo, clock });
    await drive(a, { blockMs: 150_000 });
    const afterA = (await repo.getModuleStates()).pzmr;
    // 5 minutes of «Простая реакция» at 15 signals: 9 parts (§6.4).
    expect(afterA.lifetimeBlocks).toBe(9);

    clock.advance(30 * MIN);
    const b = await begin(planFree('pzmr', 2), { repo, clock });
    expect(b.c.sessionId).not.toBe(a.c.sessionId);
    b.c.ackInstruction();
    expect(expectStep(b.c, 'reaction_block').L).toBe(Math.max(0, afterA.lSaved - 1));
    await drive(b, { blockMs: 150_000 });

    const sessions = await repo.listSessions();
    expect(sessions.map((s) => s.id)).toEqual([a.c.sessionId, b.c.sessionId]);
    expect(sessions.every((s) => s.endedAt !== null)).toBe(true);
    const st = (await repo.getModuleStates()).pzmr;
    expect(st.lifetimeBlocks).toBe(18);
    expect(st.sessionEndLevels).toHaveLength(2);
    expect(st.savedHistory).toHaveLength(2);
  });

  it('a module that comes back later in the session continues from its current level', async () => {
    const h = await begin({ kind: 'free', seed: 3, segments: [segment('pzmr', 1), segment('rdo', 1), segment('pzmr', 1)] });
    const first = await playReaction(h);
    h.clock.advance(1);
    await afterPart(h);
    await playReaction(h);
    h.clock.advance(1);
    await afterPart(h);
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').L).toBe(first.lAfter);
  });
});

describe('SessionController — warm-up and the form of the day (F5)', () => {
  const daysAgo = (d: number): string => new Date(new Date(T0).getTime() - d * DAY).toISOString();
  const warmup = (minutes: number): Segment => ({ module: 'pzmr', budgetMs: minutes * MIN, purpose: 'warmup' });
  const training = (...segments: Segment[]): SessionPlan => ({ kind: 'training', seed: 1, phase: 'base', segments });
  /** Plays the parts of the segment on screen, `blockMs` each, until it is over (its level never changes the instruction). */
  async function playSegment(h: Harness, respond: Respond = perfectPlayer, blockMs = 30_000): Promise<Part[]> {
    const parts: Part[] = [];
    do {
      parts.push(await playReaction(h, respond));
      h.clock.advance(blockMs);
      if (h.c.step.kind === 'rest') await h.c.continueAfterRest();
    } while (h.c.step.kind === 'reaction_block');
    return parts;
  }
  /** A finished training session `d` days ago with these blocks. */
  async function pastTraining(repo: Repository, id: string, d: number, blocks: Partial<BlockRow>[]): Promise<void> {
    await repo.createSession(session(id, daysAgo(d), { endedAt: daysAgo(d) }));
    for (const [i, over] of blocks.entries()) await repo.addBlock(block(`${id}b${String(i)}`, id, daysAgo(d), over), [], []);
  }
  /** One part of «Реакция с выбором» after the warm-up: the first exercise after it. */
  const after: Segment = { module: 'szmr', budgetMs: 1, purpose: 'reaction' };
  /** The rows of the end of the card, once the session after the result on screen is over. */
  async function cardRows(h: Harness): Promise<ReadonlyArray<{ name: string; verdict: string }>> {
    await drive(h);
    const done = expectStep(h.c, 'done');
    if (done.view.kind !== 'card') throw new Error(`expected the end of the card, got ${done.view.kind}`);
    return done.view.view.rows;
  }

  it('the warm-up plays every block at L_saved − 1, moves nothing and has no result of its own (§7.2, §11.4)', async () => {
    const repo = new MemoryRepository();
    await pastTraining(repo, 's0', 1, [{ module: 'pzmr', lBefore: 6, lAfter: 6 }]);
    const before = deriveModuleStates(await repo.listSessions(), await repo.listBlocks()).pzmr;
    expect(before).toMatchObject({ lSaved: 6, lastTrainedAt: daysAgo(1), lifetimeBlocks: 1 });
    await repo.saveModuleState(before);
    const h = await begin(training(warmup(2)), { repo });
    const parts = await playSegment(h);
    // No result after the warm-up: the session goes on (here, to its end).
    expect(h.c.step.kind).toBe('done');
    // 2 minutes at 15 signals: 3 parts (§6.4).
    expect(parts.map((p) => [p.lBefore, p.lAfter, p.flags])).toEqual(Array(3).fill([5, 5, ['warmup']]));
    expect((await repo.getModuleStates()).pzmr).toMatchObject({ lSaved: 6, lastTrainedAt: daysAgo(1), lifetimeBlocks: 4 });
    // Its row on the end of the card: the first warm-up on this band, nothing to compare with yet.
    expect(await cardRows(h)).toEqual([{ name: 'Разминка', verdict: 'Первый результат' }]);
  });

  it('the form of the day compares with three earlier warm-up days on the same band: the next result and the end of the card', async () => {
    const repo = new MemoryRepository();
    const summaryJson = JSON.stringify({ meanRt: 300, cleanHitRts: [290, 300, 310] });
    for (const d of [1, 2, 3]) await pastTraining(repo, `s${String(d)}`, d, [{ module: 'pzmr', lBefore: 5, lAfter: 5, flags: ['warmup'], summaryJson }]);
    await repo.saveModuleState(stateWith('pzmr', { lSaved: 6, lastTrainedAt: daysAgo(1), lifetimeBlocks: 10 }));
    const h = await begin(training(warmup(1), after, after), { repo });
    expect((await playSegment(h)).map((p) => p.lBefore)).toEqual([5, 5]);
    // The rule of the next exercise, not a result.
    expect(expectStep(h.c, 'instruction').view.exercise).toBe('szmr');
    await playReaction(h);
    expect(detailLines(h)).toEqual(expect.arrayContaining(['Разминка сегодня: 300 мс · обычно 300 мс', 'Ровность в разминке: 0 мс · обычно 10 мс']));
    // Only the first exercise after the warm-up carries it.
    await h.c.continueAfterResult();
    await playReaction(h);
    expect(detailLines(h).some((l) => l.startsWith('Разминка'))).toBe(false);
    expect((await cardRows(h))[0]).toEqual({ name: 'Разминка', verdict: 'Как обычно' });
  });

  it('the form of the day adds up today’s warm-ups once each; slower than usual it flags the next result (flag 7 §7.7)', async () => {
    const repo = new MemoryRepository();
    const summaryJson = JSON.stringify({ meanRt: 300, cleanHitRts: [300, 300, 300] });
    for (const d of [1, 2, 3]) await pastTraining(repo, `s${String(d)}`, d, [{ module: 'pzmr', lBefore: 5, lAfter: 5, flags: ['warmup'], summaryJson }]);
    await repo.saveModuleState(stateWith('pzmr', { lSaved: 6, lastTrainedAt: daysAgo(1), lifetimeBlocks: 10 }));
    const h = await begin(training(warmup(1), after), { repo });
    // 300 ms, then 340 ms: today's median of the 15 + 15 RTs is 320 (a block counted twice would move it).
    await playReaction(h);
    h.clock.advance(30_000);
    await h.c.continueAfterRest();
    await playReaction(h, (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: 340 };
    });
    await playReaction(h);
    expect(detailLines(h)).toEqual(expect.arrayContaining(['Разминка сегодня: 320 мс · обычно 300 мс', 'Ровность в разминке: 20 мс · обычно 0 мс']));
    expect(resultView(h).flag).toBe('Разминка сегодня медленнее обычного — работай спокойно, без спешки.');
    expect((await cardRows(h))[0]).toEqual({ name: 'Разминка', verdict: 'Слабее обычного' });
  });

  it('without the history read at start (Р18) the warm-up has today’s numbers only, and no verdict', async () => {
    const repo = new MemoryRepository();
    const summaryJson = JSON.stringify({ meanRt: 300, cleanHitRts: [290, 300, 310] });
    for (const d of [1, 2, 3]) await pastTraining(repo, `s${String(d)}`, d, [{ module: 'pzmr', lBefore: 5, lAfter: 5, flags: ['warmup'], summaryJson }]);
    await repo.saveModuleState(stateWith('pzmr', { lSaved: 6, lastTrainedAt: daysAgo(1), lifetimeBlocks: 10 }));
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    const h = await begin(training(warmup(1), after), { repo });
    await playSegment(h);
    await playReaction(h);
    expect(resultView(h).verdict).toBeNull();
    expect(detailLines(h)).toContain('Разминка сегодня: 300 мс');
    expect(detailLines(h).some((l) => l.startsWith('Разминка сегодня: 300 мс · обычно'))).toBe(false);
    expect((await cardRows(h))[0]).toEqual({ name: 'Разминка', verdict: 'Без оценки' });
  });

  it('every reaction summary keeps cleanHitRts rounded to 0.1 ms', async () => {
    const h = await begin(planFree('pzmr', 1));
    const rtOf = (idx: number): number => 300 + 0.123 * idx;
    h.c.ackInstruction();
    const step = expectStep(h.c, 'reaction_block');
    const respond: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: rtOf(idx) };
    };
    await h.c.submitReaction(playTimeline(step.specs, respond));
    const expected = step.specs.flatMap((t, idx) => (t.practice === true ? [] : [Math.round(10 * rtOf(idx)) / 10]));
    expect(expected).toHaveLength(15);
    const [row] = await h.repo.listBlocks();
    expect((JSON.parse(row?.summaryJson ?? '{}') as { cleanHitRts: unknown }).cleanHitRts).toEqual(expected);
    // A diagnostic block keeps them too.
    const d = await begin(planDiagnostic(1));
    await playReaction(d);
    const [diag] = await d.repo.listBlocks();
    expect((JSON.parse(diag?.summaryJson ?? '{}') as { cleanHitRts: unknown[] }).cleanHitRts.length).toBeGreaterThan(0);
  });

  it('a warm-up block is not the previous block for g = 2 and not in fatigue', async () => {
    const repo = await calibratedRepo(stateWith('pzmr', { lSaved: 6, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const reaction: Segment = { module: 'pzmr', budgetMs: 1, purpose: 'reaction' };
    const h = await begin(training(reaction, warmup(1), reaction), { repo });
    // One miss: s 14/15 is below 0.95.
    const first = await playReaction(h, (spec, idx) => (idx === 0 ? null : perfectPlayer(spec, idx)));
    h.clock.advance(1);
    await afterPart(h);
    const warm = await playSegment(h);
    expect(warm.map((v) => v.score)).toEqual([1, 1]);
    // The third segment comes back at the module's level, so no first-block boost; the warm-up's s 1.0 is not the
    // previous score either: g = 1.
    const after = await playReaction(h);
    expect(after.lBefore).toBe(first.lAfter);
    expect(after.lAfter - after.lBefore).toBe(1);

    // Fatigue: two fast perfect warm-up blocks and two slow ones with false starts would be fatigue if the warm-up
    // counted; the reaction blocks alone are even.
    const fresh = await begin(training(warmup(1), { module: 'pzmr', budgetMs: 5 * MIN, purpose: 'reaction' }));
    await playSegment(fresh);
    const slow: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: idx < 1 ? 50 : 400 };
    };
    for (let i = 0; i < 2; i++) {
      await playReaction(fresh, slow);
      fresh.clock.advance(30_000);
      await afterPart(fresh);
    }
    expect(fresh.c.step.kind).toBe('reaction_block');
  });

  it('warm-up blocks are not calibration blocks and do not use up the calibration of a new module (T-R11)', async () => {
    const h = await begin(training(warmup(1), { module: 'pzmr', budgetMs: 5 * MIN, purpose: 'reaction' }));
    const warm = await playSegment(h);
    expect(warm.map((v) => v.flags)).toEqual([['warmup'], ['warmup']]);
    const flags: string[][] = [];
    for (let i = 0; i < 4; i++) {
      flags.push((await playReaction(h)).flags);
      h.clock.advance(30_000);
      await afterPart(h);
    }
    expect(flags).toEqual([['calibration'], ['calibration'], ['calibration'], []]);
  });

  /** Flags of the first `n` blocks of a 5-minute ПЗМР reaction segment. */
  async function reactionFlags(repo: Repository, n: number): Promise<string[][]> {
    const h = await begin(training({ module: 'pzmr', budgetMs: 5 * MIN, purpose: 'reaction' }), { repo });
    const flags: string[][] = [];
    for (let i = 0; i < n; i++) {
      flags.push((await playReaction(h)).flags);
      h.clock.advance(30_000);
      await afterPart(h);
    }
    return flags;
  }

  it('warm-ups of earlier sessions do not use up the calibration either (T-R38)', async () => {
    const repo = new MemoryRepository();
    const warm: Partial<BlockRow> = { module: 'pzmr', lBefore: 0, lAfter: 0, flags: ['warmup'] };
    await pastTraining(repo, 's0', 2, [warm, warm, warm]);
    await pastTraining(repo, 's1', 1, [warm, warm]);
    const state = deriveModuleStates(await repo.listSessions(), await repo.listBlocks()).pzmr;
    expect(state.lifetimeBlocks).toBe(5);
    await repo.saveModuleState(state);
    expect(await reactionFlags(repo, 4)).toEqual([['calibration'], ['calibration'], ['calibration'], []]);
  });

  it('only level-moving blocks of training and free sessions count; without the history, lifetimeBlocks does (T-R38)', async () => {
    const repo = new MemoryRepository();
    await pastTraining(repo, 's0', 2, [
      { module: 'pzmr', flags: ['warmup'] },
      { module: 'pzmr', flags: ['overload'] },
      { module: 'pzmr', flags: ['calibration'] },
      { module: 'szmr', flags: ['calibration'] },
    ]);
    await repo.createSession(session('d0', daysAgo(1), { kind: 'diagnostic', endedAt: daysAgo(1) }));
    await repo.addBlock(block('d0b0', 'd0', daysAgo(1), { module: 'pzmr' }), [], []);
    await repo.saveModuleState(deriveModuleStates(await repo.listSessions(), await repo.listBlocks()).pzmr);
    expect(await reactionFlags(repo, 3)).toEqual([['calibration'], ['calibration'], []]);

    // The history could not be read: the stored lifetimeBlocks (3 of the training session) stand in.
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    expect(await reactionFlags(repo, 1)).toEqual([[]]);
  });

  it('a first-ever warm-up plays at level 0 and stays there', async () => {
    const h = await begin(training(warmup(1)));
    const views = await playSegment(h);
    expect(views.map((v) => [v.lBefore, v.lAfter, v.flags])).toEqual([
      [0, 0, ['warmup']],
      [0, 0, ['warmup']],
    ]);
    const rows = await h.repo.listBlocks();
    expect(rows.map((b) => [b.lBefore, b.lAfter])).toEqual([
      [0, 0],
      [0, 0],
    ]);
    expect((await h.repo.getModuleStates()).pzmr).toMatchObject({ lSaved: 0, lastTrainedAt: null, lifetimeBlocks: 2 });
  });
});

describe('SessionController — the mark after a trial (F15)', () => {
  /** Plays the whole session; returns every reaction block it showed. */
  async function reactionBlocks(h: Harness): Promise<StepOf<'reaction_block'>[]> {
    const seen: StepOf<'reaction_block'>[] = [];
    const submit = h.c.submitReaction.bind(h.c);
    h.c.submitReaction = (timeline) => {
      seen.push(expectStep(h.c, 'reaction_block'));
      return submit(timeline);
    };
    await drive(h, { blockMs: 150_000 });
    return seen;
  }
  const flagsOf = (blocks: readonly StepOf<'reaction_block'>[]): Record<string, (boolean | undefined)[]> => {
    const out: Record<string, (boolean | undefined)[]> = {};
    for (const b of blocks) out[b.module] = [...new Set([...(out[b.module] ?? []), ...b.specs.map((t) => t.feedback)])];
    return out;
  };

  it('training blocks carry the plan rate; the warm-up, a test-format run and РДО carry none', async () => {
    const plan: SessionPlan = {
      kind: 'training',
      seed: 1,
      phase: 'base',
      feedback: 'every',
      segments: [
        { module: 'szmr', budgetMs: 0, purpose: 'test_format', trialCount: DIAGNOSTIC_VOLUME.szmr.trialCount, practiceTrials: 5 },
        { module: 'pzmr', budgetMs: MIN, purpose: 'warmup' },
        { module: 'gonogo', budgetMs: MIN, purpose: 'reaction' },
        { module: 'rdo', budgetMs: MIN, purpose: 'reaction' },
        { module: 'stroop', budgetMs: MIN, purpose: 'finisher', overload: 'finisher' },
      ],
    };
    const blocks = await reactionBlocks(await begin(plan));
    expect(flagsOf(blocks)).toEqual({ szmr: [undefined], pzmr: [undefined], gonogo: [true], rdo: [undefined], stroop: [true] });
    // 'half': both kinds of trials, by the block seed.
    const half = flagsOf(await reactionBlocks(await begin({ ...plan, feedback: 'half' })));
    expect(new Set(half.gonogo)).toEqual(new Set([true, false]));
    expect(half.pzmr).toEqual([undefined]);
    // No rate in the plan (a plan made before F15): none.
    const older: SessionPlan = { kind: plan.kind, seed: plan.seed, segments: plan.segments };
    expect(new Set(Object.values(flagsOf(await reactionBlocks(await begin(older)))).flat())).toEqual(new Set([undefined]));
  });

  it('a free plan of the phase of the day marks its trials; a diagnostic never does, whatever its plan says', async () => {
    expect(flagsOf(await reactionBlocks(await begin(planFree('pomeh', 3, currentPhase({ firstSessionAt: null, today: T0, testDate: null, states: deriveModuleStates([], []) })))))).toEqual({ pomeh: [true] });
    const diagnostic = await reactionBlocks(await begin({ ...planDiagnostic(1), feedback: 'every' }));
    expect(diagnostic.length).toBeGreaterThan(5);
    expect(diagnostic.every((b) => b.specs.every((t) => !('feedback' in t)))).toBe(true);
  });
});

describe('SessionController — test-format runs (F4)', () => {
  const daysAgo = (d: number): string => new Date(new Date(T0).getTime() - d * DAY).toISOString();
  const training = (...segments: Segment[]): SessionPlan => ({ kind: 'training', seed: 1, phase: 'development', segments });
  /** The run of `module` as planTraining makes it. */
  const run = (module: TestFormatId): Segment => ({
    module,
    budgetMs: 0,
    purpose: 'test_format',
    trialCount: DIAGNOSTIC_VOLUME[module].trialCount,
    practiceTrials: 5,
  });
  /** A finished training session `d` days ago with these blocks; then the caches are rebuilt, as at app start. */
  async function pastTraining(repo: MemoryRepository, id: string, d: number, blocks: Partial<BlockRow>[]): Promise<void> {
    await repo.createSession(session(id, daysAgo(d), { endedAt: daysAgo(d) }));
    for (const [i, over] of blocks.entries()) await repo.addBlock(block(`${id}b${String(i)}`, id, daysAgo(d), over), [], []);
    await rebuildCaches(repo);
  }
  const stored = { mean: 250, sd: 30, errors: 1, falseStarts: 0, thirds: [250, 250, 250] };

  it('a test-format run: frozen parameters, one block, the level unchanged', async () => {
    const repo = new MemoryRepository();
    await pastTraining(repo, 's0', 1, [{ module: 'pzmr', lBefore: 6, lAfter: 6, paramsJson: bandParams(6) }]);
    expect((await repo.getModuleStates()).pzmr).toMatchObject({ lSaved: 6, lastTrainedAt: daysAgo(1), lifetimeBlocks: 1 });
    // A budget the run never looks at: one block, then the next segment.
    const h = await begin(training({ ...run('pzmr'), budgetMs: 10 * MIN }, { module: 'szmr', budgetMs: 10 * MIN, purpose: 'reaction' }), { repo });
    // The rule of the frozen parameters; the long series is a badge, not an opening of the rule (§8.4). One part.
    expect(expectStep(h.c, 'instruction').view).toMatchObject({
      rule: reactionModules.pzmr.instruction('keyboard', DIAGNOSTIC_PARAMS.pzmr),
      badges: ['Длинная серия: 50 сигналов подряд, как на отборе. Первые 5 — пробные.'],
      partsLine: null,
    });
    h.c.ackInstruction();
    const step = expectStep(h.c, 'reaction_block');
    expect(step.L).toBe(6);
    expect([step.specs.length, step.specs.filter((t) => t.practice === true).length]).toEqual([55, 5]);
    expect(new Set(step.specs.map((t) => t.windowMs))).toEqual(new Set([1000]));
    h.clock.advance(MIN);
    await h.c.submitReaction(playTimeline(step.specs, perfectPlayer));
    // Its result: the long series of «Простая реакция», the first of its kind, which moves no difficulty (§7.2, §7.7).
    expect(resultView(h)).toMatchObject({
      title: 'Длинная серия: простая реакция',
      verdict: 'first',
      keyLine: '300 мс',
      difficulty: null,
      flag: 'Это длинная серия: 50 сигналов подряд, как на отборе. На сложность она не влияет.',
    });
    const row = (await repo.listBlocks()).find((b) => b.sessionId === h.c.sessionId);
    expect(row).toMatchObject({ module: 'pzmr', lBefore: 6, lAfter: 6, flags: ['test_format'] });
    expect((JSON.parse(row?.summaryJson ?? '{}') as { testFormat: unknown }).testFormat).toEqual({
      mean: 300,
      sd: 0,
      errors: 0,
      falseStarts: 0,
      thirds: [300, 300, 300],
    });
    expect(JSON.parse(row?.paramsJson ?? '{}')).toEqual({ ...DIAGNOSTIC_PARAMS.pzmr, trials: 50, layout: 'keyboard' });
    await afterPart(h);
    expect(expectStep(h.c, 'instruction').view.exercise).toBe('szmr');
    // L_saved and the training date stay; the block counts in lifetimeBlocks.
    expect((await repo.getModuleStates()).pzmr).toMatchObject({ lSaved: 6, lastTrainedAt: daysAgo(1), lifetimeBlocks: 2 });
  });

  it('the personal best comes from earlier runs of the same format', async () => {
    const repo = new MemoryRepository();
    await pastTraining(repo, 's1', 8, [{ module: 'pzmr', lBefore: 6, lAfter: 6, flags: ['test_format'], summaryJson: JSON.stringify({ meanRt: 250, testFormat: stored }) }]);
    // Neither another format's run nor a block that is no run counts.
    await pastTraining(repo, 's2', 4, [
      { module: 'szmr', flags: ['test_format'], summaryJson: JSON.stringify({ testFormat: { ...stored, mean: 200, sd: 5 } }) },
      { module: 'pzmr', lBefore: 6, lAfter: 6, summaryJson: JSON.stringify({ meanRt: 200, testFormat: { ...stored, mean: 100, errors: 0 } }) },
    ]);
    const h = await begin(training(run('pzmr')), { repo });
    await playReaction(h);
    // «Обычно» and the best are those of the one earlier run of the format, 8 days ago.
    expect(resultView(h)).toMatchObject({ verdict: 'worse', keyLine: '300 мс · обычно 250 мс' });
    expect(detailLines(h)).toContain('Лучшая длинная серия: 250 мс (6 октября)');
    // One block, then the session goes on (here: to its end).
    await afterPart(h);
    expect(h.c.step.kind).toBe('done');
  });

  it('a run with dropped frames is no personal best, and claims none (T-R78)', async () => {
    const withRuns = async (): Promise<MemoryRepository> => {
      const repo = new MemoryRepository();
      await pastTraining(repo, 's1', 8, [{ module: 'pzmr', flags: ['test_format'], summaryJson: JSON.stringify({ testFormat: stored }) }]);
      const shaky = JSON.stringify({ testFormat: { ...stored, mean: 100, sd: 5, errors: 0 } });
      await pastTraining(repo, 's2', 4, [{ module: 'pzmr', flags: ['test_format', 'timing_unreliable'], summaryJson: shaky }]);
      return repo;
    };
    const h = await begin(training(run('pzmr')), { repo: await withRuns() });
    // «Обычно» and the best are those of the run of 8 days ago: the faster run of 4 days ago dropped frames.
    await playReaction(h);
    expect(resultView(h).keyLine).toBe('300 мс · обычно 250 мс');
    expect(detailLines(h)).toContain('Лучшая длинная серия: 250 мс (6 октября)');
    // The same run dropping frames itself: no number, no best, the flag says why (§7.7, U-R23).
    const again = await begin(training(run('pzmr')), { repo: await withRuns() });
    const view = await playReaction(again, perfectPlayer, (idx) => idx < 8);
    expect(view.flags).toEqual(['timing_unreliable', 'test_format']);
    expect(resultView(again)).toMatchObject({ verdict: null, keyLine: null, flag: 'Компьютер притормозил — результат мог получиться неточным и не засчитан.' });
    expect(detailLines(again).some((l) => l.startsWith('Лучшая'))).toBe(false);
  });

  it('after runs with dropped frames only, a run has nothing to compare with: no «обычно» (T-R78)', async () => {
    const repo = new MemoryRepository();
    const shaky = JSON.stringify({ testFormat: stored });
    await pastTraining(repo, 's1', 4, [{ module: 'pzmr', flags: ['test_format', 'timing_unreliable'], summaryJson: shaky }]);
    const h = await begin(training(run('pzmr')), { repo });
    await playReaction(h);
    expect(resultView(h)).toMatchObject({ verdict: 'first', keyLine: '300 мс' });
    expect(detailLines(h)).toContain('Лучшая длинная серия: 300 мс (сегодня)');
  });

  it('without the history read at start a run has no verdict and no best (Р18)', async () => {
    const repo = new MemoryRepository();
    await pastTraining(repo, 's1', 8, [{ module: 'rdo', flags: ['test_format'], summaryJson: JSON.stringify({ testFormat: stored }) }]);
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    const h = await begin(training(run('rdo')), { repo });
    await playReaction(h);
    expect(resultView(h)).toMatchObject({ title: 'Длинная серия: поймай момент', verdict: null, verdictText: 'Без оценки' });
    expect(detailLines(h).some((l) => l.startsWith('Лучшая'))).toBe(false);
  });

  it('a Go/No-Go run keeps its colours in a segment the plan seed swaps in training (T-R42)', async () => {
    let seed = 1;
    while (!isSwappedSegment(seed, 0)) seed++;
    const h = await begin({ kind: 'training', seed, phase: 'development', segments: [run('gonogo')] });
    expect(expectStep(h.c, 'instruction').view.rule).toBe(reactionModules.gonogo.instruction('keyboard', DIAGNOSTIC_PARAMS.gonogo));
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    const go = new Set(block.specs.flatMap((t) => (t.expected.kind === 'press' && t.stimulus.kind === 'shape' ? [t.stimulus.color] : [])));
    expect([...go]).toEqual(['red']);
  });

  it('a run is neither the first block of the module nor its level in the session: a later segment starts at startLevel', async () => {
    const repo = new MemoryRepository();
    await pastTraining(repo, 's0', 1, [0, 1, 2].map(() => ({ module: 'szmr', lBefore: 6, lAfter: 6, paramsJson: bandParams(6) })));
    const h = await begin(training(run('szmr'), { module: 'szmr', budgetMs: 1, purpose: 'reaction' }), { repo });
    const first = await playReaction(h);
    expect([first.lBefore, first.lAfter]).toEqual([6, 6]);
    await afterPart(h);
    const next = await playReaction(h);
    // startLevel(6, 1 day) = 5; a perfect first block of the segment takes g = 2 (F6): the run did not use it up.
    expect(next.lBefore).toBe(5);
    expect(next.lAfter).toBe(nextLevel(5, { score: 1, calibration: false, prevScoreSameSession: null, firstOfSegment: true, cvAll: 0, lapses: 0, lapseLimit: 2, cvMax: 0.22, timingUnreliable: false }));
    expect(next.flags).toEqual([]);
  });
});

describe('SessionController — the personal window floor and the load bands (F3)', () => {
  const YESTERDAY = new Date(new Date(T0).getTime() - DAY).toISOString();
  const minutesAfter = (iso: string, m: number): string => new Date(new Date(iso).getTime() + m * MIN).toISOString();
  /** A block of yesterday's session `sessionId` on load band `band` with these clean hit RTs. */
  const playedBlock = (id: string, sessionId: string, m: number, over: Partial<BlockRow> & { band: number; rts: number[] }): BlockRow => {
    const { band, rts, ...rest } = over;
    return block(id, sessionId, minutesAfter(YESTERDAY, m), {
      paramsJson: JSON.stringify({ band, windowMs: 1000 }),
      summaryJson: JSON.stringify({ meanRt: 300, cleanHitRts: rts }),
      ...rest,
    });
  };
  /** The stored module states rebuilt from the rows, as at app start. */
  async function rebuilt(repo: MemoryRepository): Promise<MemoryRepository> {
    await rebuildCaches(repo);
    return repo;
  }

  it('the floor comes from the history read at start', async () => {
    const repo = new MemoryRepository();
    for (const [i, id] of ['y1', 'y2'].entries()) {
      await repo.createSession(session(id, minutesAfter(YESTERDAY, 10 * i), { kind: 'free', endedAt: minutesAfter(YESTERDAY, 10 * i + 5) }));
      await repo.addBlock(playedBlock(`${id}b`, id, 10 * i + 1, { module: 'pzmr', lBefore: 10, lAfter: 10, band: 0, rts: Array<number>(10).fill(300) }), [], []);
    }
    const h = await begin(planFree('pzmr', 1), { repo: await rebuilt(repo) });
    h.c.ackInstruction();
    const step = expectStep(h.c, 'reaction_block');
    // L 9 is band 2 with the nominal window 299; band 0 has 20 hits (floor 1.2 × 300), bands 1 and 2 follow by chain × 1.0.
    expect(step.L).toBe(9);
    expect(pzmr.params(9)).toMatchObject({ band: 2, windowMs: 299 });
    expect(step.specs[0]?.windowMs).toBe(360);
    await h.c.submitReaction(playTimeline(step.specs, perfectPlayer));
    // The block stores the window it played on the floor and the nominal one of its level.
    expect(JSON.parse((await lastPart(h)).row.paramsJson)).toMatchObject({ band: 2, windowMs: 360, nominalWindowMs: 299, floorMs: 360 });
  });

  it('an overload block names the floor of its own level, not of the load it plays', async () => {
    const repo = new MemoryRepository();
    for (const [i, id] of ['y1', 'y2'].entries()) {
      await repo.createSession(session(id, minutesAfter(YESTERDAY, 10 * i), { kind: 'free', endedAt: minutesAfter(YESTERDAY, 10 * i + 5) }));
      await repo.addBlock(playedBlock(`${id}b`, id, 10 * i + 1, { module: 'pzmr', lBefore: 10, lAfter: 10, band: 0, rts: Array<number>(10).fill(300) }), [], []);
    }
    const finisher: SessionPlan = {
      kind: 'training',
      seed: 1,
      phase: 'development',
      segments: [{ module: 'pzmr', budgetMs: 1, purpose: 'finisher', overload: 'finisher' }],
    };
    const h = await begin(finisher, { repo: await rebuilt(repo) });
    h.c.ackInstruction();
    const step = expectStep(h.c, 'reaction_block');
    // The finisher plays L_saved 10 (band 2) with band 3's load and band 2's window: the floor 1.2 × 300 over the nominal.
    expect(step.L).toBe(10);
    const nominal = pzmr.params(10).windowMs;
    expect(step.specs[0]?.windowMs).toBe(360);
    await h.c.submitReaction(playTimeline(step.specs, perfectPlayer));
    const view = await lastPart(h);
    expect(view.flags).toContain('overload');
    // The floor of its own level: band 2's window on the floor, the nominal one of level 10.
    expect(JSON.parse(view.row.paramsJson)).toMatchObject({ windowMs: 360, nominalWindowMs: nominal, floorMs: 360 });
  });

  it('a band change inside a segment takes the floor of the new band', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('y', YESTERDAY, { kind: 'free', endedAt: minutesAfter(YESTERDAY, 5) }));
    await repo.addBlock(playedBlock('yb', 'y', 1, { module: 'szmr', lBefore: 8, lAfter: 8, band: 1, rts: Array<number>(20).fill(500) }), [], []);
    const h = await begin(planFree('szmr', 1), { repo: await rebuilt(repo) });
    h.c.ackInstruction();
    const first = expectStep(h.c, 'reaction_block');
    // L_saved 8, a day's break: L 7, band 1, floor 1.2 × 500 above the nominal 548.
    expect([first.L, szmr.params(7).windowMs, first.specs[0]?.windowMs]).toEqual([7, 548, 600]);
    await h.c.submitReaction(playTimeline(first.specs, perfectPlayer));
    const view = await lastPart(h);
    // A perfect first block: +2, into band 2, whose floor is band 1's × 1.1 (its own hits at 300 ms keep band 1 at 600).
    expect(view.lAfter).toBe(9);
    h.clock.advance(30_000);
    // Three colours: a new rule, so the instruction instead of the rest.
    expect(expectStep(h.c, 'instruction').view).toMatchObject({ rule: szmr.instruction('keyboard', szmrSegment(9, 1)), partLabel: 'Часть 2 из 7' });
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').specs[0]?.windowMs).toBe(660);
  });

  it('the floor follows the blocks of the session: the next window rests on the hits just stored', async () => {
    const h = await begin(planFree('pzmr', 1));
    const slow: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: 700 };
    };
    h.c.ackInstruction();
    const first = expectStep(h.c, 'reaction_block');
    expect(first.specs[0]?.windowMs).toBe(1000);
    await h.c.submitReaction(playTimeline(first.specs, slow));
    // A perfect calibration block: L 0 → 2, still band 0, whose 15 hits give the floor 1.2 × 700 above the nominal 727.
    const view = await lastPart(h);
    expect(view.lAfter).toBe(2);
    h.clock.advance(30_000);
    await afterPart(h);
    const second = expectStep(h.c, 'reaction_block');
    expect([pzmr.params(2).windowMs, second.specs[0]?.windowMs]).toEqual([727, 840]);
  });

  it('a finisher of a band module plays at L_saved and keeps the level', async () => {
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 9, lastTrainedAt: YESTERDAY, lifetimeBlocks: 3 }));
    const plan: SessionPlan = { kind: 'training', seed: 21, segments: [{ module: 'szmr', budgetMs: 80_000, purpose: 'finisher', overload: 'finisher' }] };
    const h = await begin(plan, { repo });
    const { view } = expectStep(h.c, 'instruction');
    // The rule of the load it plays, 4 colours on 4 keys; «Усиленное» and the sound are badges, not an opening (§8.4).
    expect(view.keys.map((k) => k.key)).toEqual(['D', 'F', 'J', 'K']);
    expect(view.badges).toEqual(['Усиленное', 'Со звуком — надень наушники']);
    // 80 s at 20 signals: 2 parts.
    expect(view.partsLine).toBe('2 части, около 1 минуты');
    const views: Part[] = [];
    for (let i = 0; i < 2; i++) {
      if (h.c.step.kind === 'instruction') h.c.ackInstruction();
      const step = expectStep(h.c, 'reaction_block');
      // The load of band 3 (4 colours on 4 keys) at the window of band 2.
      expect(step).toMatchObject({ L: 9, keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'] });
      expect(step.specs[0]?.windowMs).toBe(szmr.params(9).windowMs);
      h.clock.advance(30_000);
      await h.c.submitReaction(playTimeline(step.specs, perfectPlayer));
      views.push(await lastPart(h));
      await afterPart(h);
    }
    expect(views.map((v) => [v.lBefore, v.lAfter, v.flags])).toEqual(Array(2).fill([9, 9, ['overload']]));
    expectStep(h.c, 'done');
    const stored = (await repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
    expect(stored.map((b) => [b.lBefore, b.lAfter])).toEqual(Array(2).fill([9, 9]));
    expect(JSON.parse(stored[0]?.paramsJson ?? '')).toMatchObject({
      band: 2,
      bandLabel: '3 цвета на 2 клавиши',
      loadBand: 3,
      loadBandLabel: '4 цвета на 4 клавиши',
      nColors: 4,
    });
    expect((await repo.getModuleStates()).szmr.lSaved).toBe(9);
  });

  it('the instruction shows the rule only: the load line stays out (§8.4)', async () => {
    const h = await begin(planFree('szmr', 1));
    const { rule } = expectStep(h.c, 'instruction').view;
    expect(rule).toBe(szmr.instruction('keyboard', szmrSegment(0, 1)));
    expect(rule).not.toContain('Нагрузка');
  });

  it('paramsJson keeps band, bandLabel, nominalWindowMs, windowMs, floorMs', async () => {
    const h = await begin(planFree('pzmr', 1));
    await playReaction(h);
    const [row] = (await h.repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
    expect(JSON.parse(row?.paramsJson ?? '')).toEqual({ ...pzmr.params(0), layout: 'keyboard', nominalWindowMs: 1000, floorMs: null });
    expect(JSON.parse(row?.paramsJson ?? '')).toMatchObject({ band: 0, bandLabel: 'красный круг', windowMs: 1000 });
  });

  it('a diagnostic never asks for a floor, whatever the history', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('y', YESTERDAY, { kind: 'free', endedAt: minutesAfter(YESTERDAY, 5) }));
    await repo.addBlock(playedBlock('yb', 'y', 1, { module: 'pzmr', lBefore: 0, lAfter: 0, band: 0, rts: Array<number>(20).fill(2000) }), [], []);
    const pzmrSegment = planDiagnostic(1).segments.find((s) => s.module === 'pzmr') as Segment;
    const h = await begin({ ...planDiagnostic(1), segments: [pzmrSegment] }, { repo: await rebuilt(repo) });
    h.c.ackInstruction();
    expect(new Set(expectStep(h.c, 'reaction_block').specs.map((t) => t.windowMs))).toEqual(new Set([DIAGNOSTIC_PARAMS.pzmr.windowMs]));
  });

  /** ПЗМР at L_saved 30, last trained yesterday: today's segment starts at L 29, band 7, nominal window 153 ms (T-R78). */
  async function highPzmr(windows: ReadonlyArray<readonly [band: number, windowMs: number, kind?: 'diagnostic']>): Promise<MemoryRepository> {
    const repo = new MemoryRepository();
    await repo.createSession(session('y', YESTERDAY, { endedAt: minutesAfter(YESTERDAY, 30) }));
    await repo.createSession(session('yd', minutesAfter(YESTERDAY, 40), { kind: 'diagnostic', endedAt: minutesAfter(YESTERDAY, 50) }));
    for (const [i, [band, windowMs, kind]] of windows.entries()) {
      const sessionId = kind === 'diagnostic' ? 'yd' : 'y';
      const paramsJson = JSON.stringify({ ...pzmr.params(4 * band), windowMs });
      await repo.addBlock(block(`y${String(i)}`, sessionId, minutesAfter(YESTERDAY, kind === 'diagnostic' ? 41 + i : 1 + i), { module: 'pzmr', lBefore: 30, lAfter: 30, paramsJson }), [], []);
    }
    await repo.saveModuleState(stateWith('pzmr', { lSaved: 30, lastTrainedAt: YESTERDAY, lifetimeBlocks: 20 }));
    return repo;
  }
  const at260: Respond = (spec, idx) => {
    const r = perfectPlayer(spec, idx);
    return r === null ? null : { ...r, rtMs: 260 };
  };

  it('a failed history read takes the floor from the light rows: the stored window of the band (T-R78)', async () => {
    // The final review's probe: L_saved 30 and listBlocks failing played windows of 153–197 ms.
    const repo = await highPzmr([
      [6, 300],
      [7, 330],
    ]);
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    const h = await begin(planFree('pzmr', 1), { repo });
    h.c.ackInstruction();
    const step = expectStep(h.c, 'reaction_block');
    expect([step.L, pzmr.params(29).windowMs]).toEqual([29, 153]);
    expect(new Set(step.specs.map((t) => t.windowMs))).toEqual(new Set([330]));
    // A steady 260 ms player hits every signal.
    await h.c.submitReaction(playTimeline(step.specs, at260));
    const view = await lastPart(h);
    expect(view.score).toBe(1);
    expect(view.lAfter).toBeGreaterThan(29);
    const [row] = (await repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
    expect(JSON.parse(row?.paramsJson ?? '')).toMatchObject({ band: 7, windowMs: 330, nominalWindowMs: 153, floorMs: 330 });
    // The next block rests on the same floor: no narrower window.
    await toPart(h);
    expect(new Set(expectStep(h.c, 'reaction_block').specs.map((t) => t.windowMs))).toEqual(new Set([330]));
  });

  it('without a window on the band the fallback takes the nearest band below; diagnostics and runs are no source (T-R78)', async () => {
    const repo = await highPzmr([
      [5, 400],
      [7, 1000, 'diagnostic'],
    ]);
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    const h = await begin(planFree('pzmr', 1), { repo });
    h.c.ackInstruction();
    expect(new Set(expectStep(h.c, 'reaction_block').specs.map((t) => t.windowMs))).toEqual(new Set([400]));
  });

  it('without the block history and the light rows training does not start: an error step, nothing stored (T-R78)', async () => {
    const repo = await highPzmr([[7, 330]]);
    const sessionsBefore = await repo.listSessions();
    const blocks = vi.spyOn(repo, 'listBlocks').mockRejectedValue(new Error('disk I/O error'));
    const levels = vi.spyOn(repo, 'listBlockLevels').mockRejectedValue(new Error('disk I/O error'));
    const h = await begin(planFree('pzmr', 1), { repo });
    expect(h.c.step).toEqual({ kind: 'history_error' });
    expect(await repo.listSessions()).toEqual(sessionsBefore);
    // Newest first.
    expect((await repo.listLog(5)).map((l) => l.message)).toEqual([
      'session: block levels could not be read',
      'session: block history could not be read',
    ]);
    // «Повторить» while the reads still fail: the step stays, nothing is stored.
    await h.c.retryHistory();
    expect(h.c.step).toEqual({ kind: 'history_error' });
    expect(await repo.listSessions()).toEqual(sessionsBefore);
    // The light rows read again: the session starts, on their floor.
    levels.mockRestore();
    await h.c.retryHistory();
    expectStep(h.c, 'instruction');
    expect((await repo.listSessions()).map((s) => s.id)).toEqual([...sessionsBefore.map((s) => s.id), h.c.sessionId]);
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').specs[0]?.windowMs).toBe(330);
    // The whole history reads again: the session starts on the floors of the stored hits (the rows here have none).
    vi.spyOn(repo, 'listBlockLevels').mockRejectedValue(new Error('disk I/O error'));
    const again = await begin(planFree('pzmr', 1), { repo });
    expectStep(again.c, 'history_error');
    blocks.mockRestore();
    await again.c.retryHistory();
    again.c.ackInstruction();
    expect(expectStep(again.c, 'reaction_block').specs[0]?.windowMs).toBe(153);
    await expect(again.c.retryHistory()).rejects.toThrow('expected step history_error');
  });

  it('a diagnostic reads neither: it starts on its frozen windows when both reads fail (T-R78)', async () => {
    const repo = await highPzmr([[7, 330]]);
    vi.spyOn(repo, 'listBlocks').mockRejectedValue(new Error('disk I/O error'));
    vi.spyOn(repo, 'listBlockLevels').mockRejectedValue(new Error('disk I/O error'));
    const pzmrSegment = planDiagnostic(1).segments.find((s) => s.module === 'pzmr') as Segment;
    const h = await begin({ ...planDiagnostic(1), segments: [pzmrSegment] }, { repo });
    h.c.ackInstruction();
    expect(new Set(expectStep(h.c, 'reaction_block').specs.map((t) => t.windowMs))).toEqual(new Set([DIAGNOSTIC_PARAMS.pzmr.windowMs]));
  });
});

describe('SessionController — results (§7.1, §7.9, §11.4)', () => {
  const yesterday = new Date(new Date(T0).getTime() - DAY).toISOString();
  /** The result steps a whole session shows, in order. */
  async function results(h: Harness, o: DriveOptions = {}): Promise<Array<StepOf<'result'>>> {
    const seen: Array<StepOf<'result'>> = [];
    const next = h.c.continueAfterResult.bind(h.c);
    h.c.continueAfterResult = () => {
      seen.push(expectStep(h.c, 'result'));
      return next();
    };
    await drive(h, o);
    return seen;
  }
  /** The end of the card on screen. */
  function card(h: Harness): Extract<StepOf<'done'>['view'], { kind: 'card' }>['view'] {
    const { view } = expectStep(h.c, 'done');
    if (view.kind !== 'card') throw new Error(`expected the end of a card, got ${view.kind}`);
    return view.view;
  }

  it('after the last part of a segment, one result: exerciseOutcome of the rows it stored against the history read at start', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('y', yesterday, { kind: 'free', endedAt: yesterday }));
    await repo.addBlock(block('yb', 'y', yesterday, { module: 'szmr', paramsJson: JSON.stringify({ band: 0 }), summaryJson: JSON.stringify({ medianRt: 320 }) }), [], []);
    const [rowsBefore, sessionsBefore] = [await repo.listBlocks(), await repo.listSessions()];
    // 2 minutes of «Реакция с выбором» at 20 signals: 3 parts (§6.4).
    const h = await begin({ kind: 'free', seed: 2, segments: [segment('szmr', 2 * MIN)] }, { repo });
    for (let i = 0; i < 3; i++) {
      if (i > 0) expect(h.c.step.kind).not.toBe('result');
      await playReaction(h);
    }
    const step = expectStep(h.c, 'result');
    const rows = (await repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
    expect(rows).toHaveLength(3);
    const outcome = exerciseOutcome({ blocks: rows, items: [], history: buildResultHistory(rowsBefore, sessionsBefore), now: h.clock.now(), planned: 3, warmup: null });
    expect(step).toEqual({ kind: 'result', exercise: 'szmr', view: resultCard(outcome, h.clock.now()), last: true });
    // Yesterday's 320 ms is «обычно»: the perfect 300 ms is better.
    expect(resultView(h)).toMatchObject({ title: 'Реакция с выбором', verdict: 'better', keyLine: '300 мс · обычно 320 мс' });
    expect(detailLines(h)).toContain('Верных нажатий: 60 из 60');
    // The last result of a free session leaves it: done without an end screen.
    await h.c.continueAfterResult();
    expect(expectStep(h.c, 'done').view).toEqual({ kind: 'none' });
  });

  it('the history grows with the session: a later segment of the same exercise compares with the earlier one', async () => {
    const h = await begin({ kind: 'free', seed: 3, segments: [segment('pzmr', 1), segment('rdo', 1), segment('pzmr', 1)] });
    const seen = await results(h);
    expect(seen.map((r) => [r.exercise, r.view.verdict, r.last])).toEqual([
      ['pzmr', 'first', false],
      ['rdo', 'first', false],
      ['pzmr', 'usual', true],
    ]);
    expect(seen[2]?.view.keyLine?.replaceAll(NBSP, ' ')).toBe('300 мс · обычно 300 мс');
  });

  it('the history could not be read (logged): the result keeps its number, without «обычно» and without a verdict', async () => {
    const repo = new MemoryRepository();
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    const h = await begin({ kind: 'free', seed: 1, segments: [segment('pzmr', 1)] }, { repo });
    const log = await repo.listLog(5);
    expect(log.some((r) => r.level === 'error' && r.message.includes('block history could not be read') && r.detail.includes('disk I/O error'))).toBe(true);
    await playReaction(h);
    expect(resultView(h)).toMatchObject({ verdict: null, verdictText: 'Без оценки', keyLine: '300 мс' });
    expect(detailLines(h).some((l) => l.startsWith('Лучший'))).toBe(false);
  });

  it('a segment whose last part was counted as failed after Esc still ends with its result (U-R29, flag 3)', async () => {
    const h = await begin({ kind: 'free', seed: 7, segments: [segment('pzmr', 2 * MIN)] });
    await playReaction(h);
    await h.c.continueAfterRest();
    await playReaction(h);
    await toPart(h);
    expect(await h.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted' });
    expect(resultView(h).flag).toBe('Одна часть была прервана и считается неудачной.');
    // All three parts were played: no «Сыграно частей».
    expect(detailLines(h).some((l) => l.startsWith('Сыграно частей'))).toBe(false);
  });

  it('the conditions of «Цвет и слово» and the errors of a part reach the card (§7.6)', async () => {
    const stroop = await begin({ kind: 'free', seed: 4, segments: [segment('stroop', 1)] });
    await playReaction(stroop, (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r !== null && spec.cond === 'incongruent' ? { ...r, rtMs: r.rtMs + 80 } : r;
    });
    expect(detailLines(stroop)).toEqual(expect.arrayContaining(['Цвет и слово совпадают: 300 мс', 'Не совпадают: 380 мс', 'Несовпадение замедляет: на 80 мс']));

    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 4, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const szmr = await begin({ kind: 'free', seed: 1, segments: [segment('szmr', 1)] }, { repo });
    await toPart(szmr);
    const block = expectStep(szmr.c, 'reaction_block');
    const otherKey = (key: InputKey): InputKey => block.keys.find((k) => k !== key) as InputKey;
    // Trial 0 a false start, trials 1 and 2 the other key.
    await szmr.c.submitReaction(
      playTimeline(block.specs, (spec, idx) => {
        const r = perfectPlayer(spec, idx);
        if (r === null) return null;
        if (idx === 0) return { ...r, rtMs: -50 };
        return idx <= 2 ? { ...r, key: otherKey(r.key) } : r;
      }),
    );
    expect(resultView(szmr).tip).toBe('2 раза нажал не ту клавишу. Лучше чуть медленнее, но точно.');
    expect(detailLines(szmr)).toEqual(expect.arrayContaining(['Верных нажатий: 17 из 20', 'Раньше сигнала: 1', 'Не та клавиша: 2', 'Не успел: 0']));
  });

  it('a tired day: slower than usual, the level up by accuracy, a count of wrong keys — «сложнее» says no «ошибок почти нет» (U-R51)', async () => {
    const repo = new MemoryRepository();
    const clock = new Clock();
    /** Every press at `rtMs`; no press on every 5th signal (`missEvery`), the other key on every 20th (`wrongEvery`). */
    const play = async (seed: number, rtMs: number, o: { missEvery?: number; wrongEvery?: number }): Promise<StepOf<'result'>> => {
      const h = await begin(planFree('szmr', seed), { repo, clock });
      for (let i = 0; i < 500; i++) {
        const s = h.c.step;
        if (s.kind === 'result') return s;
        if (s.kind === 'instruction') h.c.ackInstruction();
        else if (s.kind === 'rest') await h.c.continueAfterRest();
        else if (s.kind === 'fatigue_prompt') await h.c.answerFatigue(false);
        else {
          const block = expectStep(h.c, 'reaction_block');
          const respond: Respond = (spec, idx) => {
            const r = perfectPlayer(spec, idx);
            if (r === null || (o.missEvery !== undefined && idx % o.missEvery === o.missEvery - 1)) return null;
            const key = o.wrongEvery !== undefined && idx % o.wrongEvery === o.wrongEvery - 1 ? (block.keys.find((k) => k !== r.key) ?? r.key) : r.key;
            return { key, rtMs: Math.min(rtMs, spec.windowMs - 1) };
          };
          clock.advance(45_000);
          await h.c.submitReaction(playTimeline(block.specs, respond));
        }
      }
      throw new Error('no result');
    };
    // Four days at 330 ms, every 5th signal missed: «обычно» 330 ms, and the level stays low.
    for (let day = 0; day < 4; day++) {
      await play(10 + day, 330, { missEvery: 5 });
      clock.advance(2 * DAY);
    }
    // Today 420 ms with 95 % right presses: the level rises by accuracy, the verdict is «Слабее обычного».
    const { view } = await play(99, 420, { wrongEvery: 20 });
    expect(view.verdictText).toBe('Слабее обычного');
    expect(view.tip).toBe('7 раз нажал не ту клавишу. Лучше чуть медленнее, но точно.');
    expect(view.difficulty).toBe('Дальше будет чуть сложнее.');
  });

  it('a free set of number series: its result in the words of the sets', async () => {
    const h = await begin(planFreeSet('numseries', 1));
    h.c.ackInstruction();
    await h.c.submitTaskSet(rightAnswers(expectStep(h.c, 'task_set').items));
    expect(expectStep(h.c, 'result')).toMatchObject({ exercise: 'numseries', last: true });
    expect(resultView(h)).toMatchObject({ title: 'Числовые ряды', world: 'paper', verdict: 'first', tip: 'Все ответы верные.' });
    expect(resultView(h).keyLine).toMatch(/^Верно (\d+) из \1$/);
  });

  it('the end of the card takes each result’s verdict as it is, the warm-up first (§7.9, rule 7 §7.12, Review Focus 2)', async () => {
    const repo = new MemoryRepository();
    const clock = new Clock();
    const plan: SessionPlan = {
      kind: 'training',
      seed: 42,
      phase: 'base',
      segments: [
        { module: 'pzmr', budgetMs: 1, purpose: 'warmup' },
        { module: 'szmr', budgetMs: 1, purpose: 'reaction' },
        { module: 'gonogo', budgetMs: 1, purpose: 'attention' },
      ],
    };
    const day = async (respond: Respond, otherCard: PartId | null): Promise<{ h: Harness; seen: Array<StepOf<'result'>> }> => {
      const h = await begin(plan, { repo, clock, otherCard });
      return { h, seen: await results(h, { respond }) };
    };
    const first = await day(perfectPlayer, null);
    expect(first.seen.map((r) => r.view.verdict)).toEqual(['first', 'first']);
    expect(card(first.h)).toMatchObject({ tip: 'Хорошая тренировка.', otherCardLine: null });
    clock.advance(DAY);
    // The next day a hundred milliseconds slower: both results are «Слабее обычного»; the warm-up needs three earlier days.
    const slower: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: 400 };
    };
    const { h, seen } = await day(slower, 'logic');
    expect(seen.map((r) => [r.exercise, r.view.verdict])).toEqual([
      ['szmr', 'worse'],
      ['gonogo', 'worse'],
    ]);
    const view = card(h);
    expect(view.rows).toEqual([{ name: 'Разминка', verdict: 'Первый результат' }, ...seen.map((r) => ({ name: r.view.title, verdict: r.view.verdictText }))]);
    // The tip of the first result «Слабее обычного», after its name.
    expect(view.tip).toBe(`Реакция с выбором. ${seen[0]?.view.tip ?? ''}`);
    expect(view.otherCardLine).toBe('Ещё не сделано: „Счёт и логика“ — можно в любое время.');
    expect(view.who).toBe('Реакция и внимание · 15 октября');
    // From the session's start to its end.
    const [, second] = await repo.listSessions();
    const minutes = Math.max(1, Math.round((Date.parse(second?.endedAt ?? '') - Date.parse(second?.startedAt ?? '')) / MIN));
    expect(view.title).toBe(`Готово · ${String(minutes)} ${minutes === 1 ? 'минута' : minutes < 5 ? 'минуты' : 'минут'}`);
  });

  it('the end of a continued card shows the whole day: the warm-up and the exercises played before the break (§7.9, U-R41)', async () => {
    const repo = new MemoryRepository();
    const clock = new Clock();
    // Earlier the same day: a free exercise (another card) — never on this card.
    const free = await begin({ kind: 'free', seed: 9, segments: [segment('rdo', 1)] }, { repo, clock });
    await drive(free);
    clock.advance(10 * MIN);
    // The card: the warm-up (1 minute, 2 parts), «Реакция с выбором» (2 minutes, 3 parts), «Нажать или удержаться».
    const plan: SessionPlan = {
      kind: 'training',
      seed: 42,
      phase: 'base',
      segments: [
        { module: 'pzmr', budgetMs: MIN, purpose: 'warmup' },
        { module: 'szmr', budgetMs: 2 * MIN, purpose: 'reaction' },
        { module: 'gonogo', budgetMs: 1, purpose: 'attention' },
      ],
    };
    const first = await begin(plan, { repo, clock, otherCard: 'logic' });
    for (let i = 0; i < 3; i++) {
      clock.advance(30_000);
      await playReaction(first);
      if (first.c.step.kind === 'rest') await first.c.continueAfterRest();
    }
    // The warm-up and one part of «Реакция с выбором» are stored; the window is closed. Later «Продолжить» plays the
    // rest of the plan: what has a stored part today is not played again (§6.6).
    expect(expectStep(first.c, 'reaction_block').module).toBe('szmr');
    clock.advance(20 * MIN);
    const rest = await begin({ ...plan, seed: 43, segments: [plan.segments[2] as Segment] }, { repo, clock, otherCard: 'logic' });
    await drive(rest);
    const { view } = expectStep(rest.c, 'done');
    if (view.kind !== 'card') throw new Error(`expected the end of a card, got ${view.kind}`);
    // The rows of the day in order of play, with the verdicts of the function the home uses (Review Focus 2).
    const trainings = (await repo.listSessions()).filter((x) => x.kind === 'training');
    const day = sessionOutcomes(await repo.listBlocks(), await repo.listSessions(), trainings.map((x) => x.id));
    expect(day.map((o) => o.exercise)).toEqual(['szmr', 'gonogo']);
    expect(view.view.rows).toEqual([
      { name: 'Разминка', verdict: 'Первый результат' },
      ...day.map((o) => ({ name: resultTitle(o), verdict: verdictWord(o.verdict) })),
    ]);
    expect(view.view.otherCardLine).toBe('Ещё не сделано: „Счёт и логика“ — можно в любое время.');
  });

  it('a diagnostic shows no result: between its parts the rest or the rule, at the end its results as in 0.3.0 (§7.10, §11.4)', async () => {
    const h = await begin(planDiagnostic(1), { scale: 0.02 });
    const seen = await drive(h);
    expect(seen.filter((l) => l.startsWith('result'))).toEqual([]);
    // Горбов's three tasks: three rules, one per task.
    expect(seen.filter((l) => l === 'instruction:gorbov')).toHaveLength(3);
    const { view } = expectStep(h.c, 'done');
    if (view.kind !== 'check') throw new Error(`expected the results of the diagnostic, got ${view.kind}`);
    const [stored] = await h.repo.listDiagnostics();
    const diagnostic = parseResults(stored as NonNullable<typeof stored>);
    if (diagnostic === null) throw new Error('the stored diagnostic reads back');
    const latest = readinessOfLatest([], diagnostic);
    expect(view.legacy).toEqual({
      diagnostic,
      // The number series of the e2e scale: 3 items.
      seriesTotal: 3,
      indexDeferred: latest.deferred,
      comparison: { previous: null, readiness: latest.overall, readinessPrevious: null, earlierUnreadable: false },
      layout: 'keyboard',
    });
  });

  it('a throw after the block was counted does not count it twice when the commit runs again (A-R19)', async () => {
    const h = await begin(planFree('rdo', 3));
    vi.mocked(appendPast).mockImplementationOnce(() => {
      throw new Error('history: out of memory');
    });
    const seen = await results(h, { blockMs: 100_000 });
    // Calibration covers the first three blocks of a module: block 1 counted twice would end it at block 3.
    expect((await h.repo.listBlocks()).map((b) => b.flags)).toEqual([...Array.from({ length: 3 }, () => ['calibration']), ...Array.from({ length: 5 }, () => [])]);
    // The result holds the eight parts once each.
    expect(seen[0]?.view.details.find((d) => d.label === 'Попал точно')?.value).toBe('160 из 160');
  });

  it('a throw inside the commit goes to the log instead of vanishing on the retry', async () => {
    const h = await begin(planFree('rdo', 1));
    vi.mocked(appendPast).mockImplementationOnce(() => {
      throw new Error('history: out of memory');
    });
    const view = await playReaction(h);
    expect(view.row.module).toBe('rdo');
    expect(await h.repo.listBlocks()).toHaveLength(1);
    const log = (await h.repo.listLog(5)).find((r) => r.message === 'session: block commit failed');
    expect(log).toMatchObject({ level: 'error' });
    expect(JSON.parse(log?.detail ?? '')).toEqual({ sessionId: h.c.sessionId, module: 'rdo', error: 'history: out of memory' });
  });

  it('a diagnostic reads no block history', async () => {
    const repo = new SpyRepo();
    const h = await begin(planDiagnostic(1), { repo, scale: 0.02 });
    await drive(h);
    expect(repo.listBlocksCalls).toBe(0);
  });

  it('an РДО block plays the speed of its slot and stores it (F14, T-R61)', async () => {
    const h = await begin(planFree('rdo', 1));
    for (let i = 0; i < 4; i++) {
      if (i > 0) await afterPart(h);
      await playReaction(h);
    }
    const stored = (await h.repo.listBlocks()).map((b) => (JSON.parse(b.paramsJson) as { periodMs: number }).periodMs);
    expect(stored).toEqual([0, 1, 2, 3].map(rdoCyclePeriod));
  });
});

describe('SessionController — the РДО speed cycle (T-R61)', () => {
  /** The speed of every stored РДО block, in order. */
  const periods = async (repo: Repository): Promise<number[]> =>
    (await repo.listBlocks()).filter((b) => b.module === 'rdo').map((b) => (JSON.parse(b.paramsJson) as { periodMs: number }).periodMs);
  const speedOf = (block: StepOf<'reaction_block'>): number | null => {
    const [t] = block.specs;
    return t?.stimulus.kind === 'rdo' ? t.stimulus.periodMs : null;
  };

  it('the cycle goes on across sessions: a session of 3 blocks, then one of 5, play it in turn', async () => {
    const repo = new MemoryRepository();
    const clock = new Clock();
    // 2 and 5 minutes of «Поймай момент» at 20 signals: 3 and 8 parts.
    await drive(await begin({ kind: 'free', seed: 1, segments: [segment('rdo', 2 * MIN)] }, { repo, clock }), { blockMs: 100_000 });
    expect(await periods(repo)).toEqual([0, 1, 2].map(rdoCyclePeriod));
    clock.advance(DAY);
    await drive(await begin({ kind: 'free', seed: 2, segments: [segment('rdo', 200_000)] }, { repo, clock }), { blockMs: 60_000 });
    expect(await periods(repo)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map(rdoCyclePeriod));
  });

  it('the rule on screen names the speed of its part; a new speed brings the rest, not the rule (§8.4, U-R26)', async () => {
    const h = await begin(planFree('rdo', 1));
    expect(expectStep(h.c, 'instruction').view.rule.endsWith(` ${rdoSpeedNote(rdoCyclePeriod(0))}`)).toBe(true);
    await playReaction(h);
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 2, of: 8 });
    await h.c.continueAfterRest();
    expect(speedOf(expectStep(h.c, 'reaction_block'))).toBe(rdoCyclePeriod(1));
  });

  it('a block counted as 0 after Esc leaves the cycle where it was: the next block plays its speed again', async () => {
    const h = await begin(planFree('rdo', 1));
    await playReaction(h);
    await afterPart(h);
    expect(speedOf(expectStep(h.c, 'reaction_block'))).toBe(rdoCyclePeriod(1));
    expect(await h.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted' });
    // The rest, then the part at the same speed.
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 3, of: 8 });
    await h.c.continueAfterRest();
    expect(speedOf(expectStep(h.c, 'reaction_block'))).toBe(rdoCyclePeriod(1));
  });

  it('a test-format run plays 3000 ms and leaves the cycle where it was', async () => {
    const plan: SessionPlan = {
      kind: 'training',
      seed: 4,
      phase: 'development',
      segments: [
        { module: 'rdo', budgetMs: 0, purpose: 'test_format', trialCount: 50, practiceTrials: 5 },
        { module: 'rdo', budgetMs: 5 * MIN, purpose: 'reaction' },
      ],
    };
    const h = await begin(plan, { scale: 0.1 });
    await playReaction(h);
    await afterPart(h);
    h.c.ackInstruction();
    expect(speedOf(expectStep(h.c, 'reaction_block'))).toBe(rdoCyclePeriod(0));
    expect(await periods(h.repo)).toEqual([3000]);
  });

  it('without the history (Р18) a segment plays its own order', async () => {
    const repo = new MemoryRepository();
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    await drive(await begin(planFree('rdo', 7), { repo }), { blockMs: 100_000 });
    expect(await periods(repo)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => rdoPeriod(7, 0, i)));
  });
});

describe('SessionController — re-adaptation after a setup change (F9)', () => {
  const YESTERDAY = new Date(new Date(T0).getTime() - DAY).toISOString();
  const SEED = 6;
  /** The mapping of today's СЗМР segment (segment 0 of planFree at L 0: 2 colours on 2 keys). */
  const today = (): number[] => {
    const map = szmr.withMapping?.(szmr.params(0), deriveSeed(SEED, 'map:0')).mapping;
    if (map === undefined || map === null) throw new Error('СЗМР maps its keys');
    return map;
  };
  /** A repository with yesterday's free session and, unless null, one block of `module` with these params. */
  async function withPast(paramsJson: string | null, module: ModuleId = 'szmr'): Promise<MemoryRepository> {
    const repo = new MemoryRepository();
    await repo.createSession(session('s0', YESTERDAY, { kind: 'free', endedAt: YESTERDAY }));
    if (paramsJson !== null) await repo.addBlock(block('b0', 's0', YESTERDAY, { module, paramsJson }), [], []);
    return repo;
  }
  /** summaryJson.readapt of the blocks this session stored, in order. */
  const marks = async (h: Harness): Promise<unknown[]> =>
    (await h.repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId).map((b) => (JSON.parse(b.summaryJson) as { readapt?: unknown }).readapt);
  /** Plays the first two blocks of the session. */
  async function twoBlocks(h: Harness): Promise<void> {
    await playReaction(h);
    await afterPart(h);
    await playReaction(h);
  }

  it('the first block after a mapping change is marked readapt, the second is not', async () => {
    const h = await begin(planFree('szmr', SEED), { repo: await withPast(JSON.stringify({ layout: 'keyboard', mapping: [...today()].reverse() })) });
    await twoBlocks(h);
    expect(await marks(h)).toEqual([true, undefined]);
  });

  it('the same mapping on the same layout: no mark', async () => {
    const h = await begin(planFree('szmr', SEED), { repo: await withPast(JSON.stringify({ layout: 'keyboard', mapping: today() })) });
    await twoBlocks(h);
    expect(await marks(h)).toEqual([undefined, undefined]);
  });

  it('without an earlier block that names its layout: no mark', async () => {
    for (const past of [JSON.stringify({ mapping: [...today()].reverse() }), null]) {
      const h = await begin(planFree('szmr', SEED), { repo: await withPast(past) });
      await twoBlocks(h);
      expect(await marks(h), String(past)).toEqual([undefined, undefined]);
    }
  });

  it('another layout, or the Go/No-Go colours swapped, is a change too', async () => {
    const pult = await begin(planFree('szmr', SEED), { repo: await withPast(JSON.stringify({ layout: 'pult', mapping: today() })) });
    await twoBlocks(pult);
    expect(await marks(pult)).toEqual([true, undefined]);
    let seed = 1;
    while (!isSwappedSegment(seed, 0)) seed++;
    const repo = await withPast(JSON.stringify({ layout: 'keyboard', swapped: false }), 'gonogo');
    const swap = await begin(planFree('gonogo', seed), { repo });
    await twoBlocks(swap);
    expect(await marks(swap)).toEqual([true, undefined]);
  });

  it('the mark waits for the first block that measured something: not counted as 0, no dropped frames (T-R63)', async () => {
    const changed = JSON.stringify({ layout: 'keyboard', mapping: [...today()].reverse() });
    // Dropped frames first: that block keeps the level and its setup, and the next one is marked.
    const dropped = await begin(planFree('szmr', SEED), { repo: await withPast(changed) });
    expect((await playReaction(dropped, perfectPlayer, (idx) => idx < 2)).flags).toContain('timing_unreliable');
    await afterPart(dropped);
    await playReaction(dropped);
    expect(await marks(dropped)).toEqual([undefined, true]);
    // Counted as 0 after Esc first: the next block is marked.
    const escaped = await begin(planFree('szmr', SEED), { repo: await withPast(changed) });
    escaped.c.ackInstruction();
    expect(await escaped.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted' });
    await playReaction(escaped);
    expect(await marks(escaped)).toEqual([undefined, true]);
    // The same setup as the last segment: a block with dropped frames first changes nothing.
    const same = await begin(planFree('szmr', SEED), { repo: await withPast(JSON.stringify({ layout: 'keyboard', mapping: today() })) });
    await playReaction(same, perfectPlayer, (idx) => idx < 2);
    await afterPart(same);
    await playReaction(same);
    expect(await marks(same)).toEqual([undefined, undefined]);
  });

  it('without the history (Р18) nothing is marked', async () => {
    const repo = await withPast(JSON.stringify({ layout: 'keyboard', mapping: [...today()].reverse() }));
    vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    const h = await begin(planFree('szmr', SEED), { repo });
    await twoBlocks(h);
    expect(await marks(h)).toEqual([undefined, undefined]);
  });
});

describe('SessionController — the layout of the day (F9)', () => {
  const YESTERDAY = new Date(new Date(T0).getTime() - DAY).toISOString();
  /** The badge of the keys of the day on an instruction (§8.4, row 4); null: none. */
  const dayBadge = (step: StepOf<'instruction'>): string | null => step.view.badges.find((b) => b.startsWith('Сегодня кнопки')) ?? null;
  const keysOf = (step: StepOf<'instruction'>): string[] => step.view.keys.map((k) => k.key);
  const free = (module: ModuleId, layout: LayoutId, seed = 3): SessionPlan => ({ ...planFree(module, seed), layout });
  /** The paramsJson.layout of the blocks this session stored, in order. */
  const storedLayouts = async (h: Harness): Promise<unknown[]> =>
    (await h.repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId).map((b) => (JSON.parse(b.paramsJson) as { layout?: unknown }).layout);

  it('a remote-control day plays the arrows; only the session’s first instruction of a reaction exercise has the badge', async () => {
    // 70 s of «Простая реакция»: 2 parts.
    const plan: SessionPlan = { kind: 'free', seed: 3, layout: 'pult', segments: [segment('pzmr', 70_000), segment('gonogo', 5 * MIN)] };
    const h = await begin(plan, { layout: 'keyboard' });
    const first = expectStep(h.c, 'instruction');
    expect(dayBadge(first)).toBe('Сегодня кнопки: стрелки и цифры');
    expect(first.view.rule).toContain('нажми ↓');
    expect(keysOf(first)).toEqual(['↓']);
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block')).toMatchObject({ keys: ['ArrowDown'], layout: 'pult' });
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    // The same rule: the rest before the next part, no instruction (the badge is no change of rules).
    expectStep(h.c, 'rest');
    await afterPart(h);
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    await afterPart(h);
    const second = expectStep(h.c, 'instruction');
    expect(second.view.exercise).toBe('gonogo');
    expect(dayBadge(second)).toBeNull();
    expect(keysOf(second)).toEqual(['↓']);
    expect(await storedLayouts(h)).toEqual(['pult', 'pult']);
  });

  it('the primary layout of the day: no badge', async () => {
    const h = await begin(free('pzmr', 'keyboard'), { layout: 'keyboard' });
    expect(dayBadge(expectStep(h.c, 'instruction'))).toBeNull();
    // A plan without a layout plays the user’s own.
    const own = await begin(planFree('pzmr', 3), { layout: 'pult' });
    expect(keysOf(expectStep(own.c, 'instruction'))).toEqual(['↓']);
    expect(dayBadge(expectStep(own.c, 'instruction'))).toBeNull();
  });

  it('the mouse day falls back to the keyboard for more than two keys', async () => {
    // L_saved 14: the segment starts at 13, band 3, 4 colours on 4 keys.
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 14, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(free('szmr', 'mouse'), { repo, layout: 'keyboard' });
    const step = expectStep(h.c, 'instruction');
    expect(dayBadge(step)).toBe('Сегодня кнопки: мышь');
    expect(step.view.rule).toContain(' Для этого уровня нужны клавиши: D, F, J, K.');
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block')).toMatchObject({ keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'], layout: 'keyboard' });
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expect(await storedLayouts(h)).toEqual(['keyboard']);
    // Two keys or one: the mouse.
    const pzmrDay = await begin(free('pzmr', 'mouse'), { layout: 'keyboard' });
    pzmrDay.c.ackInstruction();
    expect(expectStep(pzmrDay.c, 'reaction_block')).toMatchObject({ keys: ['MouseLeft'], layout: 'mouse' });
  });

  it('a test-format run and a diagnostic play the primary layout', async () => {
    const run: Segment = { module: 'pzmr', budgetMs: 0, purpose: 'test_format', trialCount: 50, practiceTrials: 5 };
    const plan: SessionPlan = { kind: 'training', seed: 3, phase: 'development', layout: 'pult', segments: [run, { module: 'gonogo', budgetMs: 5 * MIN, purpose: 'reaction' }] };
    const h = await begin(plan, { layout: 'keyboard' });
    const runStep = expectStep(h.c, 'instruction');
    expect(dayBadge(runStep)).toBeNull();
    expect(keysOf(runStep)).toEqual(['Пробел']);
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block')).toMatchObject({ keys: ['Space'], layout: 'keyboard' });
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    await afterPart(h);
    // The first instruction on the day's layout has the badge.
    const next = expectStep(h.c, 'instruction');
    expect(dayBadge(next)).toBe('Сегодня кнопки: стрелки и цифры');
    expect(keysOf(next)).toEqual(['↓']);
    expect(await storedLayouts(h)).toEqual(['keyboard']);

    const diag = await begin({ ...planDiagnostic(1, 1), layout: 'pult' }, { layout: 'keyboard' });
    const first = expectStep(diag.c, 'instruction');
    expect(dayBadge(first)).toBeNull();
    expect(keysOf(first)).toEqual(['Пробел']);
  });

  it('a warm-up on a mouse day plays the primary layout; the badge marks the first reaction exercise after it (T-R65)', async () => {
    const warmup: Segment = { module: 'pzmr', budgetMs: 2 * MIN, purpose: 'warmup' };
    const plan: SessionPlan = { kind: 'training', seed: 3, phase: 'development', layout: 'mouse', segments: [warmup, { module: 'gonogo', budgetMs: 5 * MIN, purpose: 'reaction' }] };
    const h = await begin(plan, { layout: 'keyboard' });
    const first = expectStep(h.c, 'instruction');
    expect(dayBadge(first)).toBeNull();
    expect(first.view.badges).toEqual(['Разминка']);
    expect(keysOf(first)).toEqual(['Пробел']);
    h.c.ackInstruction();
    do {
      expect(expectStep(h.c, 'reaction_block')).toMatchObject({ keys: ['Space'], layout: 'keyboard' });
      await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
      h.clock.advance(30_000);
      await afterPart(h);
    } while (h.c.step.kind === 'reaction_block');
    const warmups = await storedLayouts(h);
    expect(warmups).toHaveLength(3);
    expect(new Set(warmups)).toEqual(new Set(['keyboard']));
    // The warm-up was on the keyboard: the first exercise on the mouse has the badge.
    const next = expectStep(h.c, 'instruction');
    expect(next.view.exercise).toBe('gonogo');
    expect(dayBadge(next)).toBe('Сегодня кнопки: мышь');
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block')).toMatchObject({ keys: ['MouseLeft'], layout: 'mouse' });
  });

  it('tables do not use the layout: a free Горбов session on a remote-control day has no badge (T-R65)', async () => {
    const h = await begin(free('gorbov', 'pult'), { layout: 'keyboard' });
    expect(dayBadge(expectStep(h.c, 'instruction'))).toBeNull();
  });

  it('a diagnostic on the user’s mouse names its layout for the results table (T-R23)', async () => {
    const plan = planDiagnostic(1, 1);
    const h = await begin({ ...plan, segments: plan.segments.slice(0, 1) }, { layout: 'mouse' });
    await drive(h);
    expect(legacyOf(h)).toMatchObject({ layout: 'mouse' });
  });

  it('a layout change between days is a setup change: the first block re-adapts, once (Р26)', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('s0', YESTERDAY, { kind: 'free', endedAt: YESTERDAY }));
    await repo.addBlock(block('b0', 's0', YESTERDAY, { module: 'pzmr', paramsJson: JSON.stringify({ layout: 'keyboard' }) }), [], []);
    const h = await begin(free('pzmr', 'pult'), { repo, layout: 'keyboard' });
    await playReaction(h);
    await afterPart(h);
    await playReaction(h);
    const marks = (await h.repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId).map((b) => (JSON.parse(b.summaryJson) as { readapt?: unknown }).readapt);
    expect(marks).toEqual([true, undefined]);
    // A mouse day whose block falls back to the keyboard plays yesterday's setup: no re-adaptation.
    const szmrRepo = await calibratedRepo(stateWith('szmr', { lSaved: 14, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    await szmrRepo.createSession(session('s1', YESTERDAY, { kind: 'free', endedAt: YESTERDAY }));
    const mapping = szmrSegment(13, 3).mapping;
    await szmrRepo.addBlock(block('b1', 's1', YESTERDAY, { module: 'szmr', paramsJson: JSON.stringify({ layout: 'keyboard', mapping }) }), [], []);
    const mouse = await begin(free('szmr', 'mouse'), { repo: szmrRepo, layout: 'keyboard' });
    await playReaction(mouse);
    const [row] = (await szmrRepo.listBlocks()).filter((b) => b.sessionId === mouse.c.sessionId);
    expect(JSON.parse(row?.summaryJson ?? '{}')).not.toHaveProperty('readapt');
  });
});

describe('SessionController — fatigue', () => {
  /** Fast and clean for 2 blocks, then slower with 30 % misses. */
  const tiring = (): Respond => {
    let block = 0;
    return (spec, idx) => {
      if (idx === 0) block++;
      if (block <= 2) return perfectPlayer(spec, idx);
      if (idx % 10 < 3) return null;
      const e = spec.expected;
      return e.kind === 'press' ? { key: e.key, rtMs: 400 } : perfectPlayer(spec, idx);
    };
  };
  /** 5 minutes of «Реакция с выбором» at 20 signals: 7 parts; then the table. */
  const plan: SessionPlan = { kind: 'training', seed: 11, segments: [segment('szmr', 5 * MIN), { module: 'gorbov', budgetMs: 0, purpose: 'attention', runs: 3 }] };

  async function playUntilPrompt(h: Harness, respond: Respond): Promise<void> {
    for (let i = 0; i < 4; i++) {
      h.clock.advance(30_000);
      await playReaction(h, respond);
      await afterPart(h);
    }
  }

  it('the fatigue question comes instead of the rest; stop ends the segment before its parts, with its result «Сыграно частей: 4 из 7»', async () => {
    const h = await begin(plan);
    await playUntilPrompt(h, tiring());
    expect(h.c.step).toEqual({ kind: 'fatigue_prompt', module: 'szmr' });
    await h.c.answerFatigue(true);
    // 4 of the 7 parts played: the segment is over (§6.4), with the result of the parts played (§7.6).
    expect(expectStep(h.c, 'result').exercise).toBe('szmr');
    expect(detailLines(h)).toContain('Сыграно частей: 4 из 7');
    await h.c.continueAfterResult();
    expect(expectStep(h.c, 'instruction').view.exercise).toBe('gorbov');
    expect(await h.repo.listBlocks()).toHaveLength(4);
  });

  it('continue after fatigue flags next blocks fatigued', async () => {
    const h = await begin(plan);
    const respond = tiring();
    await playUntilPrompt(h, respond);
    expectStep(h.c, 'fatigue_prompt');
    const lSavedBefore = (await h.repo.getModuleStates()).szmr.lSaved;
    await h.c.answerFatigue(false);
    const fifth = await playReaction(h, respond);
    expect(fifth.flags).toEqual(['fatigued']);
    await afterPart(h);
    expectStep(h.c, 'reaction_block'); // asked once per module
    const sixth = await playReaction(h, respond);
    expect(sixth.flags).toEqual(['fatigued']);
    const blocks = await h.repo.listBlocks();
    expect(blocks.map((b) => b.flags)).toEqual([['calibration'], ['calibration'], ['calibration'], [], ['fatigued'], ['fatigued']]);
    // Fatigued blocks do not move L_saved.
    expect((await h.repo.getModuleStates()).szmr.lSaved).toBe(lSavedBefore);
  });

  it('no prompt after the last part: the segment is over', async () => {
    // 3 minutes at 20 signals: 4 parts; the tiring player would be asked after the 4th.
    const h = await begin({ ...plan, segments: [segment('szmr', 3 * MIN), ...plan.segments.slice(1)] });
    const respond = tiring();
    for (let i = 0; i < 4; i++) {
      await playReaction(h, respond);
      await afterPart(h);
    }
    expect(expectStep(h.c, 'instruction').view.exercise).toBe('gorbov');
  });

  it('a long pause on the prompt changes nothing: «Продолжить» plays every planned part', async () => {
    const h = await begin(plan);
    const respond = tiring();
    await playUntilPrompt(h, respond);
    expectStep(h.c, 'fatigue_prompt');
    h.clock.advance(30 * MIN);
    await h.c.answerFatigue(false);
    for (let part = 5; part <= 7; part++) {
      await playReaction(h, respond);
      await afterPart(h);
    }
    expect(expectStep(h.c, 'instruction').view.exercise).toBe('gorbov');
    expect((await h.repo.listBlocks()).filter((b) => b.module === 'szmr')).toHaveLength(7);
  });

  it('a diagnostic segment of several blocks never prompts or flags fatigue', async () => {
    // Same tiring player as above (which prompts after block 4 of a free plan), 6 fixed blocks.
    const diag: SessionPlan = {
      kind: 'diagnostic',
      seed: 1,
      diagnosticNumber: 9,
      segments: [{ module: 'szmr', budgetMs: 0, purpose: 'diagnostic', fixedL: 0, trialCount: 20, runs: 6 }],
    };
    const h = await begin(diag);
    const seen = await drive(h, { respond: tiring() });
    expect(seen.filter((x) => x === 'reaction_block:szmr')).toHaveLength(6);
    expect(seen.filter((x) => x.startsWith('fatigue_prompt'))).toEqual([]);
    expect((await h.repo.listBlocks()).flatMap((b) => b.flags)).toEqual([]);
  });
});

describe('SessionController — overload', () => {
  const YESTERDAY = new Date(new Date(T0).getTime() - DAY).toISOString();
  const overloadSegment = (module: ModuleId, overload: 'finisher' | 'mix', budgetMs = 5 * MIN): Segment => ({
    module,
    budgetMs,
    purpose: overload === 'finisher' ? 'finisher' : 'reaction',
    overload,
  });
  const training = (...segments: Segment[]): SessionPlan => ({ kind: 'training', seed: 21, segments });

  /** A trained module: yesterday's session ended at `level` after 3 blocks; the cached state is its rebuild. */
  async function trainedRepo(module: ModuleId, level: number): Promise<MemoryRepository> {
    const repo = new MemoryRepository();
    await repo.createSession(session('old', YESTERDAY, { endedAt: YESTERDAY }));
    for (let i = 0; i < 3; i++) {
      await repo.addBlock(block(`old${String(i)}`, 'old', YESTERDAY, { module, lBefore: level, lAfter: level, paramsJson: bandParams(level) }), [], []);
    }
    await repo.saveModuleState(deriveModuleStates(await repo.listSessions(), await repo.listBlocks())[module]);
    return repo;
  }

  /** Plays `n` reaction parts (and the screen after each); returns every part as stored. */
  async function playSegment(h: Harness, n: number, respond: Respond = perfectPlayer): Promise<Part[]> {
    const views: Part[] = [];
    for (let i = 0; i < n; i++) {
      h.clock.advance(30_000);
      views.push(await playReaction(h, respond));
      await afterPart(h);
    }
    return views;
  }

  it('a finisher of a module without bands starts at L_saved + 3 and flags every block overload', async () => {
    const repo = await calibratedRepo(stateWith('rdo', { lSaved: 10, lastTrainedAt: YESTERDAY, lifetimeBlocks: 3 }));
    const h = await begin(training(overloadSegment('rdo', 'finisher')), { repo });
    const [first, second] = await playSegment(h, 2);
    expect(first).toMatchObject({ lBefore: 13, flags: ['overload'] });
    // The finisher segment moves its own level.
    expect(first?.lAfter).toBeGreaterThan(13);
    expect(second).toMatchObject({ lBefore: first?.lAfter, flags: ['overload'] });
    const stored = (await repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
    expect(stored.map((b) => b.flags)).toEqual([['overload'], ['overload']]);
  });

  it("a finisher's first block is an overload block, not the first", async () => {
    // РДО: the finisher of the development phase on a calibrated module; s 1 moves it by g = 1, not by the first-block g = 2.
    const repo = await calibratedRepo(stateWith('rdo', { lSaved: 10, lastTrainedAt: YESTERDAY, lifetimeBlocks: 3 }));
    const plan: SessionPlan = { kind: 'training', seed: 21, phase: 'development', segments: [overloadSegment('rdo', 'finisher', 3 * MIN)] };
    const h = await begin(plan, { repo });
    const [first] = await playSegment(h, 1);
    expect(first).toMatchObject({ row: { module: 'rdo' }, score: 1, lBefore: 13, lAfter: 14, flags: ['overload'] });
  });

  it('finisher blocks leave L_saved alone', async () => {
    const repo = await trainedRepo('szmr', 10);
    const before = (await repo.getModuleStates()).szmr;
    expect(before).toMatchObject({ lSaved: 10, sessionEndLevels: [10], lifetimeBlocks: 3 });
    const h = await begin(training(overloadSegment('szmr', 'finisher', 3 * MIN)), { repo });
    const seen = await drive(h);
    expect(seen.filter((x) => x === 'reaction_block:szmr').length).toBeGreaterThan(1);
    const after = (await repo.getModuleStates()).szmr;
    expect(after).toEqual({ ...before, lifetimeBlocks: after.lifetimeBlocks, lastTrainedAt: after.lastTrainedAt });
    expect(after.lifetimeBlocks).toBeGreaterThan(3);
    expect(after).toEqual(deriveModuleStates(await repo.listSessions(), await repo.listBlocks()).szmr);
  });

  it('mix alternates normal and overload blocks', async () => {
    const repo = await trainedRepo('szmr', 10);
    // A later plain segment of the module continues from the last normal level, not from an overload block. 3 minutes at
    // 20 signals: 4 parts.
    const h = await begin(training(overloadSegment('szmr', 'mix', 3 * MIN), segment('rdo', 1), segment('szmr', 1)), { repo });
    const views = await playSegment(h, 4);
    expect(views.map((v) => v.flags)).toEqual([[], ['overload'], [], ['overload']]);
    const [b0, b1, b2, b3] = views as [Part, Part, Part, Part];
    expect(b0.lBefore).toBe(9); // startLevel(10, 1 day)
    // A band module's overload block plays the segment level with the next band's load and keeps it (F3).
    expect([b1.lBefore, b1.lAfter]).toEqual([b0.lAfter, b0.lAfter]);
    // The level after overload block 1 is the level after block 0.
    expect(b2.lBefore).toBe(b0.lAfter);
    expect([b3.lBefore, b3.lAfter]).toEqual([b2.lAfter, b2.lAfter]);
    // The overload lAfter goes to history.
    expect((await repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId).map((b) => b.lAfter)).toEqual(views.map((v) => v.lAfter));
    await playReaction(h);
    h.clock.advance(1);
    await afterPart(h);
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').L).toBe(b2.lAfter);
  });

  it('overload reaction blocks play the finisher sound with gate all', async () => {
    const repo = new MemoryRepository();
    await repo.saveModuleState(stateWith('pzmr', { lSaved: 5, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    await repo.saveModuleState(stateWith('pomeh', { lSaved: 17, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    const h = await begin(training(overloadSegment('pzmr', 'finisher', 1), overloadSegment('pomeh', 'finisher', 1)), { repo });
    h.c.ackInstruction();
    expect(expectStep(h.c, 'reaction_block').layers).toMatchObject({ noise: null, audio: FINISHER_AUDIO, gate: 'all' });
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    h.clock.advance(1);
    await afterPart(h);
    h.c.ackInstruction();
    const pomehBlock = expectStep(h.c, 'reaction_block');
    // A band module's finisher plays L_saved with the next band's load (F3): L 17 is band 4, the load band 5's.
    expect(pomehBlock.L).toBe(17);
    // pomeh's own sound in band 5 is hum, beeps and metronome at 0.75, the finisher's hum, beeps and babble at 0.8: only
    // a merge has all four layers at 0.8 (keeping its own sound loses the babble, taking the finisher's the metronome).
    // The noise stays.
    expect(pomeh.params(17, 5).audio).toEqual({ layers: ['hum', 'beeps', 'metronome'], gain: 0.75 });
    expect(pomehBlock.layers).toMatchObject({
      noise: pomeh.params(17, 5).noise,
      audio: { layers: ['hum', 'beeps', 'metronome', 'babble'], gain: 0.8 },
      gate: 'all',
    });

    // From band 6 pomeh's own sound has all four layers at 1, so only a merge keeps the metronome and the gain.
    const high = new MemoryRepository();
    await high.saveModuleState(stateWith('pomeh', { lSaved: 33, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    const h36 = await begin(training(overloadSegment('pomeh', 'finisher', 1)), { repo: high });
    h36.c.ackInstruction();
    const top = expectStep(h36.c, 'reaction_block');
    expect(top.L).toBe(33);
    expect(pomeh.params(33, 9).audio).toEqual({ layers: ['hum', 'beeps', 'metronome', 'babble'], gain: 1 });
    expect(top.layers).toMatchObject({ audio: { layers: ['hum', 'beeps', 'metronome', 'babble'], gain: 1 }, gate: 'all' });
  });

  it('a pomeh overload block names its conditions by the figures and announces the sound once (M2)', async () => {
    const repo = new MemoryRepository();
    await repo.saveModuleState(stateWith('pomeh', { lSaved: 17, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    const h = await begin(training(overloadSegment('pomeh', 'finisher', 1)), { repo });
    const { view } = expectStep(h.c, 'instruction');
    // L 17 is band 4; the block plays band 5's load (F3). Its rule leaves its own sound line out (M2): the sound is
    // announced once, by the badge.
    const played = pomeh.params(17, 5);
    expect(view.rule).toBe(pomeh.instruction('keyboard', played, true));
    expect(view.rule).not.toContain('наушник');
    expect(view.badges).toEqual(['Усиленное', 'Со звуком — надень наушники']);
    // The window at L 17 is 199 ms.
    expect(pomeh.params(17).windowMs).toBe(199);
    const slowerOnNoisy: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: spec.cond === 'noisy' ? 170 : 135 };
    };
    const part = await playReaction(h, slowerOnNoisy);
    expect(part.summary['conditions']).toMatchObject({ quiet: { medianRt: 135 }, noisy: { medianRt: 170 } });
    // The finisher's one part: its result is the boosted exercise (§7.2), which moves no difficulty (flag 4 §7.7).
    expect(resultView(h)).toMatchObject({ title: 'Усиленное: реакция при помехах', difficulty: null, flag: 'Это усиленное упражнение — оно труднее обычных. На сложность оно не влияет.' });
  });

  it('overload blocks are left out of fatigue and the g = 2 rule', async () => {
    const repo = await trainedRepo('szmr', 10);
    const h = await begin(training(overloadSegment('szmr', 'mix', 2 * MIN)), { repo });
    // Block 0: s < 0.95 (no boost after it); block 1 (overload): s = 1; block 2: perfect.
    const missFirstThree: Respond = (spec, idx) => (idx < 3 ? null : perfectPlayer(spec, idx));
    const [b0] = await playSegment(h, 1, missFirstThree);
    const [b1, b2] = await playSegment(h, 2);
    expect(b0?.score).toBeLessThan(0.95);
    expect(b1).toMatchObject({ score: 1, flags: ['overload'] });
    // prevScoreSameSession of block 2 is block 0's s, so g = 1: ΔL = (1 − 0.8)/0.2 = 1, not 2.
    expect(b2?.lAfter).toBe((b2?.lBefore ?? NaN) + 1);

    // Fatigue: a finisher of tiring overload blocks never prompts.
    let blockNo = 0;
    const tiring: Respond = (spec, idx) => {
      if (idx === 0) blockNo++;
      if (blockNo <= 2) return perfectPlayer(spec, idx);
      if (idx % 10 < 3) return null;
      const e = spec.expected;
      return e.kind === 'press' ? { key: e.key, rtMs: 400 } : perfectPlayer(spec, idx);
    };
    const f = await begin(training(overloadSegment('szmr', 'finisher')), { repo: await trainedRepo('szmr', 10) });
    const views = await playSegment(f, 6, tiring);
    expect(views.every((v) => v.flags.includes('overload') && !v.flags.includes('fatigued'))).toBe(true);
    expect(f.c.step.kind).not.toBe('fatigue_prompt');
  });

  it('overload table blocks play at L + 3 without sound', async () => {
    const repo = await calibratedRepo(stateWith('schulte', { lSaved: 5, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(training(overloadSegment('schulte', 'mix')), { repo });
    h.c.ackInstruction();
    const first = expectStep(h.c, 'table_block');
    expect(first.L).toBe(4);
    await h.c.submitTable(perfectTableRun(first));
    const firstView = await lastPart(h);
    await afterPart(h);
    await toPart(h);
    const over = expectStep(h.c, 'table_block');
    expect(over.L).toBe(firstView.lAfter + 3);
    expect(over).not.toHaveProperty('layers');
    await h.c.submitTable(perfectTableRun(over));
    expect((await lastPart(h)).flags).toEqual(['overload']);
  });

  it('an overload part with the same rule brings the rest: a ПЗМР mix at level 20 (§8.4, U-R26)', async () => {
    // L_saved 21 a day ago: the segment starts at 20 (band 5, with its sound); its overload parts play band 6 and drop the
    // headphones sentence from the shown rule. Answers at 130 ms stay inside the window of these levels.
    const h = await begin(training(overloadSegment('pzmr', 'mix')), { repo: await trainedRepo('pzmr', 21) });
    expect(expectStep(h.c, 'instruction').view.rule).toContain('надень наушники');
    const fast: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: 130 };
    };
    const between: string[] = [];
    const flags: string[][] = [];
    for (let part = 1; part <= 4; part++) {
      if (part > 1) between.push(label(h.c.step));
      flags.push((await playReaction(h, fast)).flags);
    }
    expect(flags).toEqual([[], ['overload'], [], ['overload']]);
    expect(between).toEqual(['rest:2/9', 'rest:3/9', 'rest:4/9']);
  });

  /** Misses the first 3 of 15 signals (s 0.8: the level holds) and answers the others at 130 ms, inside every window here. */
  const holding: Respond = (spec, idx) => {
    const r = perfectPlayer(spec, idx);
    return r === null || idx < 3 ? null : { ...r, rtMs: 130 };
  };
  /** The screen between each two of the first `n` parts. */
  async function screensBetween(h: Harness, n: number, respond: Respond): Promise<string[]> {
    const between: string[] = [];
    for (let part = 1; part <= n; part++) {
      if (part > 1) between.push(label(h.c.step));
      await playReaction(h, respond);
    }
    return between;
  }

  it('a distractor is announced once per run: a ПЗМР mix at level 13 shows the rule before its first part with sound only (U-R33)', async () => {
    // Level 13 (band 3, the figures far away): the overload parts play band 4, with its sound, and the finisher sound.
    const h = await begin(training(overloadSegment('pzmr', 'mix')), { repo: await trainedRepo('pzmr', 14) });
    expect(expectStep(h.c, 'instruction').view.rule).not.toContain('наушник');
    const between: string[] = [];
    const views: InstructionView[] = [];
    for (let part = 1; part <= 5; part++) {
      if (part > 1) between.push(label(h.c.step));
      if (h.c.step.kind === 'instruction') views.push(h.c.step.view);
      await playReaction(h, holding);
    }
    expect(between).toEqual(['instruction:pzmr', 'rest:3/9', 'rest:4/9', 'rest:5/9']);
    // The first part with sound: its rule, with the badges of the overload part.
    expect(views[1]).toMatchObject({ partLabel: 'Часть 2 из 9', badges: ['Усиленное', 'Со звуком — надень наушники'] });
  });

  it('the flicker of the next band is announced once too: a ПЗМР mix at level 17 (U-R33)', async () => {
    const h = await begin(training(overloadSegment('pzmr', 'mix')), { repo: await trainedRepo('pzmr', 18) });
    expect(await screensBetween(h, 5, holding)).toEqual(['instruction:pzmr', 'rest:3/9', 'rest:4/9', 'rest:5/9']);
  });

  it('a level step inside a run that adds sound shows the rule once (U-R33)', async () => {
    // Level 15 (band 3, no sound); a perfect first part takes it to 17 (band 4, with sound).
    const fast: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      return r === null ? null : { ...r, rtMs: 130 };
    };
    const h = await begin(training({ module: 'pzmr', budgetMs: 5 * MIN, purpose: 'reaction' }), { repo: await trainedRepo('pzmr', 16) });
    expect(expectStep(h.c, 'instruction').view.rule).not.toContain('наушник');
    expect(await screensBetween(h, 3, fast)).toEqual(['instruction:pzmr', 'rest:3/9']);
    const levels = (await h.repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId).map((b) => b.lBefore);
    // Band 3, then band 4 for the second and third parts.
    expect(levels).toEqual([15, 17, 19]);
  });

  it('the instruction of an overload part has the badge «Усиленное»', async () => {
    const repo = await trainedRepo('szmr', 10);
    const h = await begin(training(overloadSegment('szmr', 'mix')), { repo });
    const views: InstructionView[] = [];
    for (let i = 0; i < 3; i++) {
      views.push(expectStep(h.c, 'instruction').view);
      h.clock.advance(30_000);
      await playReaction(h);
    }
    // Block 1 at L 11 (band 2) plays band 3's load, 4 colours on 4 keys (Р16): a new rule, so its instruction comes.
    expect(views.map((v) => [v.partLabel, v.badges.includes('Усиленное'), v.keys.length])).toEqual([
      [null, false, 2],
      ['Часть 2 из 7', true, 4],
      ['Часть 3 из 7', false, 2],
    ]);
  });
});

describe('SessionController — save errors', () => {
  type Op =
    | 'createSession'
    | 'addBlock'
    | 'saveModuleState'
    | 'saveRatings'
    | 'finishSession'
    | 'addDiagnostic'
    | 'appendLog';

  class FlakyRepo extends MemoryRepository {
    readonly failures: Partial<Record<Op, number>> = {};
    readonly calls: Op[] = [];
    private check(op: Op): void {
      this.calls.push(op);
      const left = this.failures[op] ?? 0;
      if (left > 0) {
        this.failures[op] = left - 1;
        throw new Error(`${op}: disk I/O error`);
      }
    }
    override async createSession(...a: Parameters<MemoryRepository['createSession']>): Promise<void> {
      this.check('createSession');
      await super.createSession(...a);
    }
    override async addBlock(...a: Parameters<MemoryRepository['addBlock']>): Promise<void> {
      this.check('addBlock');
      await super.addBlock(...a);
    }
    override async saveModuleState(...a: Parameters<MemoryRepository['saveModuleState']>): Promise<void> {
      this.check('saveModuleState');
      await super.saveModuleState(...a);
    }
    override async saveRatings(...a: Parameters<MemoryRepository['saveRatings']>): Promise<void> {
      this.check('saveRatings');
      await super.saveRatings(...a);
    }
    override async finishSession(...a: Parameters<MemoryRepository['finishSession']>): Promise<void> {
      this.check('finishSession');
      await super.finishSession(...a);
    }
    override async addDiagnostic(...a: Parameters<MemoryRepository['addDiagnostic']>): Promise<void> {
      this.check('addDiagnostic');
      await super.addDiagnostic(...a);
    }
    override async appendLog(...a: Parameters<MemoryRepository['appendLog']>): Promise<void> {
      this.check('appendLog');
      await super.appendLog(...a);
    }
  }

  it('abandonPending drops an unsaved block: no row, level unchanged, the next block follows; logged (R27)', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planFree('pzmr', 1), { repo });
    await playReaction(h); // block 1 stored: L 0 → 2
    await afterPart(h);
    const second = expectStep(h.c, 'reaction_block');
    repo.failures.addBlock = 3;
    await h.c.submitReaction(playTimeline(second.specs, perfectPlayer));
    expect(expectStep(h.c, 'save_error')).toMatchObject({ canAbandon: true, what: 'block' });
    await h.c.abandonPending();
    // The part given up on keeps its number, as it kept its index in 0.3.0: the rest before part 3.
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 3, of: 9 });
    await afterPart(h);

    const third = expectStep(h.c, 'reaction_block');
    expect(third.L).toBe(2);
    expect(unjittered(third.specs)).toEqual(pzmr.generateBlock(pzmr.params(2), createRng(deriveSeed(1, '0:2:0')), 'keyboard', 15));
    expect(await repo.listBlocks()).toHaveLength(1);
    const [log] = await repo.listLog(10);
    expect(log).toMatchObject({ level: 'error', message: 'session: unsaved pzmr block skipped' });
    expect(JSON.parse(log?.detail ?? '')).toEqual({
      sessionId: h.c.sessionId,
      dropped: ['addBlock', 'commit', 'saveModuleState'],
      error: 'addBlock: disk I/O error',
    });

    // The dropped block left no trace: block 4 is still calibration (lifetime 0 + blocks 1 and 3 < 3).
    await h.c.submitReaction(playTimeline(third.specs, perfectPlayer));
    await afterPart(h);
    const fourth = await playReaction(h);
    expect(fourth.flags).toEqual(['calibration']);
    expect((await repo.getModuleStates()).pzmr.lifetimeBlocks).toBe(3);
    // Nor did it enter the result: 8 stored parts of 15 signals; and it was played, so all 9 parts were (U-R29).
    while (h.c.step.kind !== 'result') {
      await afterPart(h);
      await playReaction(h);
    }
    expect(detailLines(h)).toContain('Сигналов: 120');
    expect(detailLines(h).some((l) => l.startsWith('Сыграно частей'))).toBe(false);
  });

  it('abandonPending after the block was stored keeps it; the next state write catches the cache up', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planFree('pzmr', 1), { repo });
    h.c.ackInstruction();
    repo.failures.saveModuleState = 3;
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expect(expectStep(h.c, 'save_error')).toMatchObject({ canAbandon: true, what: 'block_cache' });
    await h.c.abandonPending();
    expect(expectStep(h.c, 'rest')).toMatchObject({ part: 2, of: 9 });
    await afterPart(h);
    const next = expectStep(h.c, 'reaction_block');
    expect(next.L).toBe(2); // the stored block counts, and the next block has the next index
    expect(unjittered(next.specs)).toEqual(pzmr.generateBlock(pzmr.params(2), createRng(deriveSeed(1, '0:1:0')), 'keyboard', 15));
    expect(await repo.listBlocks()).toHaveLength(1);
    expect((await repo.getModuleStates()).pzmr.lifetimeBlocks).toBe(0);
    expect(JSON.parse((await repo.listLog(1))[0]?.detail ?? '')).toMatchObject({ dropped: ['saveModuleState'] });
    await h.c.submitReaction(playTimeline(next.specs, perfectPlayer));
    expect((await repo.getModuleStates()).pzmr.lifetimeBlocks).toBe(2);
  });

  it('abandonPending still moves on when the log cannot be written', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planFree('pzmr', 1), { repo });
    h.c.ackInstruction();
    repo.failures.addBlock = 3;
    repo.failures.appendLog = 1;
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    await h.c.abandonPending();
    await afterPart(h);
    expect(expectStep(h.c, 'reaction_block').L).toBe(0);
    expect(await repo.listLog(10)).toEqual([]);
  });

  it('the session row cannot be skipped', async () => {
    const repo = new FlakyRepo();
    repo.failures.createSession = 3;
    const h = await begin(planFree('pzmr', 1), { repo });
    expect(expectStep(h.c, 'save_error')).toMatchObject({ canAbandon: false, what: 'session_start' });
    await expect(h.c.abandonPending()).rejects.toThrow(/session start/);
    expectStep(h.c, 'save_error');
    await expect(h.c.abandonPending.call(h.c)).rejects.toThrow();
  });

  it('skipping the session end writes still reaches done', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planFree('pzmr', 1), { repo });
    repo.failures.finishSession = 3;
    await drive(h, { blockMs: 6 * MIN }).catch(() => undefined);
    expect(expectStep(h.c, 'save_error')).toMatchObject({ canAbandon: true, what: 'session_end' });
    await h.c.abandonPending();
    expectStep(h.c, 'done');
    expect((await repo.listSessions())[0]?.endedAt).toBeNull();
  });

  it('a diagnostic block that cannot be saved is skipped: next segment, its metric stays null', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planDiagnostic(1), { repo, scale: 0.02 });
    h.c.ackInstruction();
    repo.failures.addBlock = 3;
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    await h.c.abandonPending();
    expect(expectStep(h.c, 'instruction').view.exercise).toBe('szmr');
    await drive(h);
    const { view } = expectStep(h.c, 'done');
    if (view.kind !== 'check') throw new Error(`expected the results of the diagnostic, got ${view.kind}`);
    expect(view.legacy.diagnostic).toMatchObject({ pzmrMedianRt: null, szmrMedianRt: 300 });
  });

  it('save error retries then shows save_error, retrySave succeeds', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planFree('pzmr', 1), { repo });
    repo.failures.addBlock = 3;
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    const err = expectStep(h.c, 'save_error');
    expect(err.message).toContain('addBlock: disk I/O error');
    expect(h.sleeps).toEqual([100, 500]);
    expect(repo.calls.filter((c) => c === 'addBlock')).toHaveLength(3);
    expect(await repo.listBlocks()).toEqual([]);

    await h.c.retrySave();
    // Stored: the rest before the next part.
    expectStep(h.c, 'rest');
    expect((await lastPart(h)).lAfter).toBe(2);
    expect(await repo.listBlocks()).toHaveLength(1);
    expect((await repo.getModuleStates()).pzmr.lifetimeBlocks).toBe(1);
  });

  it('a block stored on retrySave enters the result once (A-R19)', async () => {
    const repo = new FlakyRepo();
    // 2 minutes of «Простая реакция»: 3 parts.
    const h = await begin({ kind: 'free', seed: 1, segments: [segment('pzmr', 2 * MIN)] }, { repo });
    // 3 misses of 15: s = 0.8 keeps the level, so the three blocks play one load band, one history variant (Р29).
    const rt = (ms: number): Respond => (spec, idx) => {
      const p = perfectPlayer(spec, idx);
      return p === null || idx < 3 ? null : { ...p, rtMs: ms };
    };
    repo.failures.addBlock = 3;
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, rt(300)));
    expectStep(h.c, 'save_error');
    await h.c.retrySave();
    expectStep(h.c, 'rest');
    await afterPart(h);
    await playReaction(h, rt(360));
    await afterPart(h);
    await playReaction(h, rt(450));
    // Three parts of 15 signals, 12 hits each, the speed their median: block 1 counted twice would add 15 signals and
    // make it 300.
    expect(detailLines(h)).toEqual(expect.arrayContaining(['Скорость: 360 мс', 'Сигналов: 45', 'Верных нажатий: 36 из 45']));
    expect(await repo.listBlocks()).toHaveLength(3);
  });

  it('a failure after the block was stored repeats only what is left', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planFree('pzmr', 1), { repo });
    repo.failures.saveModuleState = 6;
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expectStep(h.c, 'save_error');
    await h.c.retrySave(); // 3 more failures (6 in total) → still an error
    expectStep(h.c, 'save_error');
    expect(h.sleeps).toEqual([100, 500, 100, 500]);
    await h.c.retrySave();
    expectStep(h.c, 'rest');
    expect(repo.calls.filter((c) => c === 'addBlock')).toHaveLength(1);
    expect(await repo.listBlocks()).toHaveLength(1);
    expect((await repo.getModuleStates()).pzmr.lifetimeBlocks).toBe(1);
  });

  it('an addBlock that committed but reported a failure is not written twice on retry (M8)', async () => {
    class CommitThenThrow extends MemoryRepository {
      addCalls = 0;
      hasCalls = 0;
      override async addBlock(...a: Parameters<MemoryRepository['addBlock']>): Promise<void> {
        this.addCalls++;
        await super.addBlock(...a);
        if (this.addCalls === 1) throw new Error('connection reset after commit');
      }
      override async hasBlock(id: string): Promise<boolean> {
        this.hasCalls++;
        return super.hasBlock(id);
      }
    }
    const repo = new CommitThenThrow();
    const h = await begin(planFree('pzmr', 1), { repo });
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expectStep(h.c, 'rest');
    expect(repo.addCalls).toBe(1);
    expect(repo.hasCalls).toBe(1);
    expect(await repo.listBlocks()).toHaveLength(1);
    expect((await repo.getModuleStates()).pzmr.lifetimeBlocks).toBe(1);
  });

  it('one failure is retried silently', async () => {
    const repo = new FlakyRepo();
    const h = await begin(planFree('pzmr', 1), { repo });
    repo.failures.addBlock = 1;
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expectStep(h.c, 'rest');
    expect(h.sleeps).toEqual([100]);
  });

  it('session start and end writes go through the same retry', async () => {
    const repo = new FlakyRepo();
    repo.failures.createSession = 3;
    const h = await begin(planFree('pzmr', 1), { repo });
    expectStep(h.c, 'save_error');
    await h.c.retrySave();
    expectStep(h.c, 'instruction');
    expect(await repo.listSessions()).toHaveLength(1);

    repo.failures.finishSession = 3;
    const seen = await drive(h, { blockMs: 2 * MIN }).catch((e: unknown) => e);
    expect(String(seen)).toContain('finishSession');
    expectStep(h.c, 'save_error');
    await h.c.retrySave();
    expectStep(h.c, 'done');
    expect((await repo.listSessions())[0]?.endedAt).not.toBeNull();
  });
});

describe('SessionController — the kind of a session (§11.4, decisions 18 and 30)', () => {
  /** Records what a session writes besides its blocks and its own row. */
  class WriteLog extends MemoryRepository {
    readonly writes = new Set<string>();
    override async saveModuleState(...a: Parameters<MemoryRepository['saveModuleState']>): Promise<void> {
      this.writes.add('module_state');
      await super.saveModuleState(...a);
    }
    override async saveRatings(...a: Parameters<MemoryRepository['saveRatings']>): Promise<void> {
      this.writes.add('ratings');
      await super.saveRatings(...a);
    }
    override async addDiagnostic(...a: Parameters<MemoryRepository['addDiagnostic']>): Promise<void> {
      this.writes.add('diagnostic');
      await super.addDiagnostic(...a);
    }
    override async addWellbeing(...a: Parameters<MemoryRepository['addWellbeing']>): Promise<void> {
      this.writes.add('wellbeing');
      await super.addWellbeing(...a);
    }
  }

  /**
   * «Простая реакция» and number series, in a plan of `kind`: a diagnostic plays its own two segments of them; a training
   * and a free session play the series as a set (§11.4), which writes the series ratings (and the exercise cache).
   */
  function planOf(kind: 'diagnostic' | 'training' | 'free'): SessionPlan {
    if (kind === 'diagnostic') {
      const plan = planDiagnostic(1);
      return { ...plan, segments: plan.segments.filter((s) => s.module === 'pzmr' || s.module === 'numseries') };
    }
    return { kind, seed: 1, segments: [segment('pzmr', 1), ...planFreeSet('numseries', 1).segments] };
  }

  it.each([
    ['diagnostic', ['diagnostic']],
    ['training', ['module_state', 'ratings']],
    ['free', ['module_state', 'ratings']],
  ] as const)('%s writes, besides its blocks, exactly %j; never a wellbeing row', async (kind, written) => {
    const repo = new WriteLog();
    const h = await begin(planOf(kind), { repo });
    const seen = await drive(h);
    expect(seen).not.toContain('wellbeing');
    expect([...repo.writes].sort()).toEqual([...written].sort());
    expect(await repo.listWellbeing()).toEqual([]);
    expect(await repo.listDiagnostics()).toHaveLength(kind === 'diagnostic' ? 1 : 0);
    expect((await repo.listBlocks()).map((b) => b.module)).toEqual(['pzmr', 'numseries']);
    expect((await repo.listSessions())[0]).toMatchObject({ kind });
    expect((await repo.listSessions())[0]?.endedAt).not.toBeNull();
  });

  it('a training ends right after its last result: no wellbeing step, the end of the card', async () => {
    const h = await begin({ kind: 'training', seed: 1, segments: [segment('pzmr', 1)] });
    await playReaction(h);
    h.clock.advance(1);
    expectStep(h.c, 'result');
    await h.c.continueAfterResult();
    expect(expectStep(h.c, 'done').view.kind).toBe('card');
    expect((await h.repo.listSessions())[0]?.endedAt).toBe(h.clock.now().toISOString());
    expect(await h.repo.listWellbeing()).toEqual([]);
  });

  it('a mock plan plays «Как на тесте» only: with any other segment it is refused at start, before anything is written', async () => {
    const repo = new MemoryRepository();
    await expect(begin({ kind: 'mock', seed: 1, segments: [segment('pzmr', 1)] }, { repo })).rejects.toThrow(RangeError);
    expect(await repo.listSessions()).toEqual([]);
  });
});

describe('SessionController — tables', () => {
  /** A Горбов segment of 5 parts: more blocks than the three of the series. */
  const tableMinutes = (seed: number): SessionPlan => ({ kind: 'free', seed, segments: [{ module: 'gorbov', budgetMs: 0, purpose: 'free', runs: 5 }] });

  it('gorbov runs cycle the tasks with an instruction before each (the task is the rule); table rows keep clicks', async () => {
    const h = await begin(tableMinutes(4));
    const seen = await drive(h, { blockMs: 70_000 });
    expect(seen).toEqual([
      'instruction:gorbov',
      'table_block:gorbov:black_up',
      'instruction:gorbov',
      'table_block:gorbov:red_down',
      'instruction:gorbov',
      'table_block:gorbov:alternate',
      'instruction:gorbov',
      'table_block:gorbov:black_up',
      'instruction:gorbov',
      'table_block:gorbov:red_down',
      'result:gorbov',
      'done:none',
    ]);
    const blocks = await h.repo.listBlocks();
    expect(JSON.parse(blocks[2]?.paramsJson ?? '')).toMatchObject({ task: 'alternate', size: 7 });
    const summary = JSON.parse(blocks[0]?.summaryJson ?? '') as { completed: boolean; clicks: unknown[]; task: string };
    expect(summary).toMatchObject({ task: 'black_up', completed: true, errors: 0 });
    expect(summary.clicks).toHaveLength(24);
    expect(await h.repo.listAllTrials()).toEqual([]);
  });

  it('table step: seed, cells and params; the stored run', async () => {
    const h = await begin(planFree('schulte', 8));
    h.c.ackInstruction();
    const step = expectStep(h.c, 'table_block');
    expect(step.seed).toBe(deriveSeed(8, '0:0:0'));
    expect(step.cells).toHaveLength(25);
    expect(step.params).toEqual({ size: 5, timeLimitMs: 60_000, reshuffleEvery: null });
    const run = perfectTableRun(step, 1000);
    run.clicks.splice(3, 0, { cell: { value: 9, color: 'black' }, ts: 3500 });
    await h.c.submitTable(run);
    const view = await lastPart(h);
    expect(view).toMatchObject({ lBefore: 0, score: 24 / 25, flags: ['calibration'] });
    expect(view.summary).toMatchObject({ timeMs: 25_000, errors: 1 });
    expect(view.lAfter).toBeCloseTo(2 * (24 / 25 - 0.8) / 0.2, 9);
  });

  it('a restart of block 0 deals a new table, of blocks 1–2 keeps it; block 3 has its own (F10)', async () => {
    const h = await begin(tableMinutes(4));
    const next = (): StepOf<'table_block'> => {
      if (h.c.step.kind === 'instruction') h.c.ackInstruction();
      return expectStep(h.c, 'table_block');
    };
    const finish = async (step: StepOf<'table_block'>): Promise<void> => {
      await h.c.submitTable(perfectTableRun(step));
      await afterPart(h);
    };
    const first = next();
    expect(first.cells).toEqual(generateGorbovTable(createRng(trainingBlockSeed(4, 0, 0, 0))));
    expect(await h.c.discardBlock('focus_lost', 0.5)).toEqual({ kind: 'restarted' });
    const again = next();
    const tableSeed = trainingBlockSeed(4, 0, 0, 1);
    expect(again.seed).toBe(tableSeed);
    expect(again.cells).toEqual(generateGorbovTable(createRng(tableSeed)));
    expect(again.cells).not.toEqual(first.cells);
    await finish(again);
    const second = next();
    expect(second).toMatchObject({ task: 'red_down', seed: trainingBlockSeed(4, 0, 1, 0), cells: again.cells });
    await h.c.discardBlock('focus_lost', 0.5);
    const secondAgain = next();
    expect(secondAgain.seed).toBe(trainingBlockSeed(4, 0, 1, 1));
    expect(secondAgain.cells).toEqual(again.cells);
    await finish(secondAgain);
    const third = next();
    expect(third).toMatchObject({ task: 'alternate', cells: again.cells });
    await finish(third);
    const own = next();
    expect(own.cells).toEqual(generateGorbovTable(createRng(trainingBlockSeed(4, 0, 3, 0))));
    await finish(own);
    const params = (await h.repo.listBlocks()).map((b) => JSON.parse(b.paramsJson) as { table: string; tableSeed: number });
    expect(params.map((p) => [p.table, p.tableSeed])).toEqual([
      ['series', tableSeed],
      ['series', tableSeed],
      ['series', tableSeed],
      ['own', trainingBlockSeed(4, 0, 3, 0)],
    ]);
  });

  it('a counted Esc on block 0 keeps its table: block 1 plays it and stores its seed (T-R62)', async () => {
    const h = await begin(planFree('gorbov', 4));
    h.c.ackInstruction();
    const first = expectStep(h.c, 'table_block');
    const tableSeed = trainingBlockSeed(4, 0, 0, 0);
    expect(first.cells).toEqual(generateGorbovTable(createRng(tableSeed)));
    expect(await h.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted' });
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    const second = expectStep(h.c, 'table_block');
    expect(second).toMatchObject({ task: 'red_down', seed: trainingBlockSeed(4, 0, 1, 0), cells: first.cells });
    await h.c.submitTable(perfectTableRun(second));
    const rows = await h.repo.listBlocks();
    expect(rows.map((b) => b.flags.includes('discarded'))).toEqual([true, false]);
    expect(rows.map((b) => (JSON.parse(b.paramsJson) as { tableSeed: number }).tableSeed)).toEqual([tableSeed, tableSeed]);
  });

  it('a block of the series never reshuffles, though the level would (T-R62)', async () => {
    // L_saved 15: the segment starts at 14, below the reshuffle (from L 15), and a perfect run lifts it above.
    const repo = await calibratedRepo(stateWith('gorbov', { lSaved: 15, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(planFree('gorbov', 4), { repo });
    h.c.ackInstruction();
    const step = expectStep(h.c, 'table_block');
    expect(step.params.reshuffleEvery).toBeNull();
    await h.c.submitTable(perfectTableRun(step));
    const view = await lastPart(h);
    expect(view.lBefore).toBe(14);
    expect(view.lAfter).toBeGreaterThanOrEqual(15);
    expect(gorbovParams(view.lAfter, 'black_up').reshuffleEvery).not.toBeNull();
    // The next block of the series: no reshuffle.
    await afterPart(h);
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    expect(expectStep(h.c, 'table_block').params.reshuffleEvery).toBeNull();
  });

  it('after series block 2 the next block is an own table that may reshuffle (T-R65)', async () => {
    const repo = await calibratedRepo(stateWith('gorbov', { lSaved: 15, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(tableMinutes(4), { repo });
    const views: Part[] = [];
    for (let k = 0; k < 3; k++) {
      if (h.c.step.kind === 'instruction') h.c.ackInstruction();
      const step = expectStep(h.c, 'table_block');
      expect(step.params.reshuffleEvery).toBeNull();
      await h.c.submitTable(perfectTableRun(step));
      views.push(await lastPart(h));
      await afterPart(h);
    }
    const [, , third] = views;
    // Block 2 → block 3: block 3 deals its own table and reshuffles from L 15.
    expect(third?.lAfter).toBeGreaterThanOrEqual(15);
    const after = gorbovParams(third?.lAfter ?? 0, 'alternate');
    expect(after.reshuffleEvery).not.toBeNull();
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    expect(expectStep(h.c, 'table_block').params.reshuffleEvery).not.toBeNull();
  });

  it('a run of another task or time limit is rejected', async () => {
    const h = await begin(planFree('gorbov', 4));
    h.c.ackInstruction();
    const step = expectStep(h.c, 'table_block');
    await expect(h.c.submitTable({ ...perfectTableRun(step), task: 'red_down', total: 25 })).rejects.toThrow(/task/);
    await expect(h.c.submitTable({ ...perfectTableRun(step), timeLimitMs: 1 })).rejects.toThrow(/time limit/);
    expectStep(h.c, 'table_block');
  });
});

describe('SessionController — memory', () => {
  /** Acks the instruction (if any) and returns the memory block on screen. */
  function memoryBlock(h: Harness): StepOf<'memory_block'> {
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    return expectStep(h.c, 'memory_block');
  }

  /**
   * A card, then positions, in the calibrated history: no lesson in the way, and the next memory segment starts at the
   * card (U-R27).
   */
  async function cardNext(repo: MemoryRepository): Promise<void> {
    const hoursBefore = (n: number): string => new Date(new Date(T0).getTime() - n * 3_600_000).toISOString();
    await repo.addBlock(block('card', 'calibrated', hoursBefore(2), { module: 'memory', paramsJson: '{"mode":"card3x3"}' }), [], []);
    await repo.addBlock(block('positions', 'calibrated', hoursBefore(1), { module: 'memory', paramsJson: '{"mode":"positions"}' }), [], []);
  }

  it('memory block in free training raises the level for a perfect player', async () => {
    const h = await begin(planFree('memory', 3));
    expect(expectStep(h.c, 'instruction').view).toMatchObject({
      exercise: 'memory',
      rule: memoryInstruction('digits', memoryParams(0, 'digits')),
      keys: [],
      keysNote: 'Цифры, Backspace, Enter',
      // 5 minutes: round(300 000 / 75 000) = 4 parts (§6.4).
      partsLine: '4 части, около 5 минут',
    });
    const block = memoryBlock(h);
    expect(block).toMatchObject({ kind: 'memory_block', L: 0, mode: 'digits', params: memoryParams(0, 'digits'), protocol: 'fixed', audio: null });
    expect(block.trials).toEqual(generateMemoryTrials(memoryParams(0, 'digits'), 'digits', 10, createRng(deriveSeed(3, '0:0:0'))));
    await h.c.submitMemory(perfectMemoryAnswers(block.trials));
    const view = await lastPart(h);
    expect(view).toMatchObject({ lBefore: 0, score: 1, flags: ['calibration'] });
    expect(view.lAfter).toBeGreaterThan(0);
    const [row] = await h.repo.listBlocks();
    expect(row).toMatchObject({ module: 'memory', lBefore: 0, lAfter: view.lAfter, score: 1 });
    expect(JSON.parse(row?.summaryJson ?? '')).toEqual({
      mode: 'digits',
      length: 4,
      exposureMs: null,
      sound: false,
      exact: 10,
      positionsCorrect: 40,
      partial: 1,
      answers: perfectMemoryAnswers(block.trials),
    });
    expect(JSON.parse(row?.paramsJson ?? '')).toEqual({ mode: 'digits', ...memoryParams(0, 'digits'), trials: 10 });
    expect((await h.repo.getModuleStates()).memory.lifetimeBlocks).toBe(1);
  });

  it('s is the share of positions right', async () => {
    // L_saved 10 a day ago: the block plays L 9, digits 7 long.
    const repo = await calibratedRepo(stateWith('memory', { lSaved: 10, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(planFree('memory', 3), { repo });
    const block = memoryBlock(h);
    expect(block.trials.map((t) => t.items.length)).toEqual(Array<number>(10).fill(7));
    // 4 rows exact; then four with 5 of 7 in place and two with 4: 28 + 20 + 8 = 56 of 70.
    const inPlace = [7, 7, 7, 7, 5, 5, 5, 5, 4, 4];
    const answers: MemoryAnswer[] = block.trials.map((t, i) => ({
      given: t.items.map((x, k) => (k < (inPlace[i] ?? 0) ? x : String((Number(x) + 1) % 10))),
      timeMs: 3000,
    }));
    await h.c.submitMemory(answers);
    const view = await lastPart(h);
    expect(view.score).toBeCloseTo(0.8, 12);
    const [row] = (await h.repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
    expect(row?.score).toBeCloseTo(0.8, 12);
    expect(JSON.parse(row?.summaryJson ?? '')).toMatchObject({ exact: 4, positionsCorrect: 56, partial: 56 / 70 });
    // s = 0.8 holds the level.
    expect(view.lAfter).toBe(9);
  });

  it('modes cycle by block, each with its instruction; the level carries on', async () => {
    const h = await begin(planFree('memory', 5));
    const modes: string[] = [];
    for (let i = 0; i < 4; i++) {
      if (h.c.step.kind === 'lesson') h.c.ackLesson();
      expectStep(h.c, 'instruction');
      const block = memoryBlock(h);
      modes.push(block.mode);
      expect(block.params).toEqual(memoryParams(block.L, block.mode));
      h.clock.advance(10_000);
      await h.c.submitMemory(perfectMemoryAnswers(block.trials));
      expect((await lastPart(h)).lBefore).toBe(block.L);
      await afterPart(h);
    }
    expect(modes).toEqual(['digits', 'positions', 'card3x3', 'letters']);
  });

  it('the mode cycle goes on across sessions: the daily card trains every mode in turn (U-R27)', async () => {
    // The short exercise of the card: 3 minutes of memory, 2 parts (§6.3, §6.4).
    const card = (seed: number): SessionPlan => ({ kind: 'training', seed, phase: 'base', segments: [{ module: 'memory', budgetMs: 3 * MIN, purpose: 'attention' }] });
    const repo = new MemoryRepository();
    const clock = new Clock();
    const modes: string[][] = [];
    const opening: string[][] = [];
    for (let day = 0; day < 3; day++) {
      const h = await begin(card(day + 1), { repo, clock });
      const played: string[] = [];
      const firstSteps: string[] = [];
      for (let part = 0; part < 2; part++) {
        firstSteps.push(h.c.step.kind);
        if (day === 1 && part === 0) h.c.ackLesson();
        const b = memoryBlock(h);
        played.push(b.mode);
        await h.c.submitMemory(perfectMemoryAnswers(b.trials));
        await afterPart(h);
      }
      modes.push(played);
      opening.push(firstSteps);
      expect(await drive(h)).toEqual(['done:card']);
      clock.advance(DAY);
    }
    // The first session ends on positions, so the next starts at the card (with its lesson); after letters it wraps.
    expect(modes).toEqual([
      ['digits', 'positions'],
      ['card3x3', 'letters'],
      ['digits', 'positions'],
    ]);
    // The lesson comes once, before the first card of day 2; days 1 and 3 have none (F13).
    expect(opening).toEqual([
      ['instruction', 'instruction'],
      ['lesson', 'instruction'],
      ['instruction', 'instruction'],
    ]);
  });

  it('the first memory part follows the last mode of the training and free history; a diagnostic is no part of the cycle (U-R27)', async () => {
    const yesterday = new Date(new Date(T0).getTime() - DAY).toISOString();
    const hourAfter = (iso: string, n: number): string => new Date(new Date(iso).getTime() + n * 3_600_000).toISOString();
    const repo = new MemoryRepository();
    await repo.createSession(session('t', yesterday, { endedAt: yesterday }));
    await repo.addBlock(block('t0', 't', yesterday, { module: 'memory', paramsJson: '{"mode":"card3x3"}' }), [], []);
    await repo.addBlock(block('t1', 't', hourAfter(yesterday, 1), { module: 'memory', paramsJson: '{"mode":"positions"}' }), [], []);
    // A diagnostic after it plays the span protocol on digits: it does not move the cycle.
    await repo.createSession(session('d', hourAfter(yesterday, 2), { kind: 'diagnostic', endedAt: hourAfter(yesterday, 3) }));
    await repo.addBlock(block('d0', 'd', hourAfter(yesterday, 2), { module: 'memory', summaryJson: '{"protocol":"span","mode":"digits"}' }), [], []);
    const h = await begin(planFree('memory', 5), { repo });
    // After positions the card (no lesson: a card was played), then on in order: letters, digits, positions.
    const modes: string[] = [];
    for (let part = 0; part < 4; part++) {
      const b = memoryBlock(h);
      modes.push(b.mode);
      await h.c.submitMemory(perfectMemoryAnswers(b.trials));
      await afterPart(h);
    }
    expect(modes).toEqual(['card3x3', 'letters', 'digits', 'positions']);
    // The diagnostic keeps its fixed span protocol on digits, whatever the training history says.
    const d = await begin({ ...planDiagnostic(1), segments: [planDiagnostic(1).segments[9] as Segment] }, { repo });
    expect(memoryBlock(d)).toMatchObject({ protocol: 'span', mode: 'digits' });
  });

  it('the strategy lesson comes once, before the first 3×3 card', async () => {
    // 7 parts: two cycles of the modes.
    const h = await begin({ kind: 'free', seed: 5, segments: [segment('memory', 7 * 75_000)] });
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const s = h.c.step;
      seen.push(s.kind);
      if (s.kind === 'lesson') {
        expect(s.lines).toEqual(CARD_LESSON);
        expect(() => {
          h.c.ackInstruction();
        }).toThrow(/expected step instruction/);
        h.c.ackLesson();
        seen.push(h.c.step.kind);
      }
      expect(expectStep(h.c, 'instruction').view.rule.endsWith(i === 2 ? ' Стратегия: читай строки как трёхзначные числа.' : 'Enter.')).toBe(true);
      const block = memoryBlock(h);
      h.clock.advance(10_000);
      await h.c.submitMemory(perfectMemoryAnswers(block.trials));
      await afterPart(h);
    }
    expect(seen).toEqual(['instruction', 'instruction', 'lesson', 'instruction']);
    expect(() => {
      h.c.ackLesson();
    }).toThrow(/expected step lesson/);
    // The card stored: the next 3×3 card, in this session or another, comes without the lesson.
    for (let i = 3; i < 7; i++) {
      expectStep(h.c, 'instruction');
      const block = memoryBlock(h);
      h.clock.advance(10_000);
      await h.c.submitMemory(perfectMemoryAnswers(block.trials));
      await afterPart(h);
    }
    const again = await begin(planFree('memory', 5), { repo: h.repo });
    for (let i = 0; i < 3; i++) {
      expectStep(again.c, 'instruction');
      await again.c.submitMemory(perfectMemoryAnswers(memoryBlock(again).trials));
      await afterPart(again);
    }
    expectStep(again.c, 'instruction');
  });

  it('no lesson with a 3×3 card in the history, nor without a readable history (Р18)', async () => {
    const yesterday = new Date(new Date(T0).getTime() - DAY).toISOString();
    const played = new MemoryRepository();
    await played.createSession(session('s0', yesterday, { kind: 'free', endedAt: yesterday }));
    // A block counted as 0 after Esc names its mode in its params only.
    const paramsJson = JSON.stringify({ mode: 'card3x3', ...memoryParams(0, 'card3x3'), trials: 10 });
    await played.addBlock(block('b0', 's0', yesterday, { module: 'memory', paramsJson, flags: ['discarded'], summaryJson: '{}' }), [], []);
    const unread = new MemoryRepository();
    vi.spyOn(unread, 'listBlocks').mockRejectedValueOnce(new Error('disk I/O error'));
    // After a card the cycle goes on with letters, digits, positions (U-R27); without the history it starts at digits.
    for (const [repo, before] of [[played, 3], [unread, 2]] as const) {
      const h = await begin(planFree('memory', 5), { repo });
      for (let i = 0; i < before; i++) {
        await h.c.submitMemory(perfectMemoryAnswers(memoryBlock(h).trials));
        await afterPart(h);
      }
      expect(expectStep(h.c, 'instruction').view.rule).toMatch(/^На карточке/);
    }
  });

  it('a 3×3 card with sound carries CARD_AUDIO and stores it (F13)', async () => {
    // L_saved 22 today: the segment starts at 21, where the card plays 9 digits for 5 s with sound.
    const repo = await calibratedRepo(stateWith('memory', { lSaved: 22, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    await cardNext(repo);
    const h = await begin(planFree('memory', 5), { repo });
    const audios: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      const b = memoryBlock(h);
      audios.push(b.audio);
      if (b.mode === 'card3x3') {
        expect(b.trials.every((t) => t.sound && t.cardMs === 5000)).toBe(true);
        // 7 of the 9 positions of every row right (s ≈ 0.78): the level stays where the card has its sound.
        await h.c.submitMemory(b.trials.map((t) => ({ given: t.items.slice(0, 7), timeMs: 3000 })));
        const row = (await h.repo.listBlocks()).filter((r) => r.sessionId === h.c.sessionId).at(-1);
        expect(JSON.parse(row?.summaryJson ?? '')).toMatchObject({ mode: 'card3x3', length: 9, exposureMs: 5000, sound: true });
      } else {
        // Answers 0.8 of each row right: the level stays at 21.
        await h.c.submitMemory(b.trials.map((t) => ({ given: t.items.map((x, k) => (k < Math.round(0.8 * t.items.length) ? x : '')), timeMs: 3000 })));
      }
      await afterPart(h);
    }
    // The card, then letters and digits: the cycle goes on (U-R27).
    expect(audios).toEqual([CARD_AUDIO, null, null]);
  });

  it('a card whose sound never started stores sound: false, and its result says the sound did not play (T-R67)', async () => {
    const repo = await calibratedRepo(stateWith('memory', { lSaved: 22, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    await cardNext(repo);
    const h = await begin(planFree('memory', 5), { repo });
    const rows: BlockRow[] = [];
    for (let i = 0; i < 4; i++) {
      const b = memoryBlock(h);
      const given = (t: (typeof b.trials)[number]) => t.items.map((x, k) => (k < Math.round(0.8 * t.items.length) ? x : ''));
      if (b.mode === 'card3x3') await h.c.submitMemory(b.trials.map((t) => ({ given: given(t), timeMs: 3000 })), false);
      else await h.c.submitMemory(b.trials.map((t) => ({ given: given(t), timeMs: 3000 })));
      rows.push(...(await h.repo.listBlocks()).filter((r) => r.sessionId === h.c.sessionId).slice(-1));
      if (i < 3) await afterPart(h);
    }
    // The card is the first part (U-R27); the result of the four says the sound did not play (flag 9 §7.7).
    expect(resultView(h).flag).toBe('Звук не воспроизводился: проверь наушники и громкость помех в настройках.');
    const [row] = rows;
    expect(JSON.parse(row?.summaryJson ?? '')).toMatchObject({ mode: 'card3x3', exposureMs: 5000, sound: false });
    // The parameters keep what was planned: a card with sound.
    expect(JSON.parse(row?.paramsJson ?? '')).toMatchObject({ mode: 'card3x3', sound: true });
  });

  it('a card whose sound played keeps sound: true, and its result has no note (T-R67)', async () => {
    const repo = await calibratedRepo(stateWith('memory', { lSaved: 22, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    await repo.addBlock(block('card', 'calibrated', T0, { module: 'memory', paramsJson: '{"mode":"card3x3"}' }), [], []);
    const h = await begin(planFree('memory', 5), { repo });
    for (let i = 0; i < 4; i++) {
      const b = memoryBlock(h);
      const answers = b.trials.map((t) => ({ given: t.items.map((x, k) => (k < Math.round(0.8 * t.items.length) ? x : '')), timeMs: 3000 }));
      await h.c.submitMemory(answers, b.mode === 'card3x3' ? true : undefined);
      if (b.mode === 'card3x3') {
        const row = (await h.repo.listBlocks()).filter((r) => r.sessionId === h.c.sessionId).at(-1);
        expect(JSON.parse(row?.summaryJson ?? '')).toMatchObject({ sound: true });
      }
      if (i < 3) await afterPart(h);
    }
    const view = resultView(h);
    expect([view.flag, ...view.details.map((d) => d.value)].some((t) => t?.startsWith('Звук не воспроизводился') === true)).toBe(false);
  });

  it('discardBlock keeps the memory level', async () => {
    const h = await begin(planFree('memory', 5));
    await h.c.submitMemory(perfectMemoryAnswers(memoryBlock(h).trials));
    const lAfter = (await lastPart(h)).lAfter;
    await afterPart(h);
    const before = memoryBlock(h);
    expect(before.L).toBe(lAfter);
    const blocksBefore = await h.repo.listBlocks();
    expect(await h.c.discardBlock('user', 0)).toEqual({ kind: 'restarted' });
    const after = expectStep(h.c, 'memory_block');
    expect(after.L).toBe(lAfter);
    expect(after.mode).toBe(before.mode);
    expect(after.trials).not.toEqual(before.trials);
    expect(h.c.discards).toEqual([{ module: 'memory', reason: 'user' }]);
    expect(await h.repo.listBlocks()).toEqual(blocksBefore);
  });

  it('wrong answer count is rejected', async () => {
    const h = await begin(planFree('memory', 3));
    const block = memoryBlock(h);
    const answers = perfectMemoryAnswers(block.trials);
    await expect(h.c.submitMemory(answers.slice(1))).rejects.toThrow(RangeError);
    await expect(h.c.submitMemory([...answers, answers[0] as MemoryAnswer])).rejects.toThrow(/11 answers for 10 trials/);
    expectStep(h.c, 'memory_block');
    expect(await h.repo.listBlocks()).toEqual([]);
  });

  it('under the e2e scale a block has 3 trials and s is out of those (W2-R9)', async () => {
    const h = await begin(planFree('memory', 3), { scale: 0.02 });
    const block = memoryBlock(h);
    expect(block.trials).toHaveLength(3);
    await h.c.submitMemory(perfectMemoryAnswers(block.trials));
    const view = await lastPart(h);
    expect(view.score).toBe(1);
    expect(view.summary).toMatchObject({ exact: 3, positionsCorrect: 12, length: 4 });
  });
});

describe('SessionController — number series', () => {
  it('play as a set outside a check: a training or free plan with a series block is refused (RangeError)', async () => {
    for (const kind of ['training', 'free'] as const) {
      const plan: SessionPlan = { kind, seed: 1, segments: [{ module: 'numseries', budgetMs: 0, purpose: 'free', runs: 1 }] };
      await expect(begin(plan)).rejects.toThrow(RangeError);
    }
  });

  it('answers must match the items of the block', async () => {
    const h = await begin({ ...planDiagnostic(1), segments: [planDiagnostic(1).segments[5] as Segment] });
    h.c.ackInstruction();
    const items = expectStep(h.c, 'numseries_block').items;
    await expect(h.c.submitNumSeries(perfectSeriesAnswers(items).slice(1))).rejects.toThrow(RangeError);
    await expect(h.c.submitNumSeries(perfectSeriesAnswers([...items].reverse()))).rejects.toThrow(RangeError);
    expectStep(h.c, 'numseries_block');
  });
});

/** The F7 values of a diagnostic played by perfectPlayer: every RT 300 ms, every timed answer on target, no errors. */
const PERFECT_F7 = {
  pzmrSdRt: 0,
  szmrSdRt: 0,
  pzmrIqrRt: 0,
  szmrIqrRt: 0,
  pzmrFalseStarts: 0,
  szmrFalseStarts: 0,
  szmrWrong: 0,
  gonogoCommissions: 0,
  gonogoOmissions: 0,
  rdoEarly: 0,
  rdoLate: 0,
  rdoSignedBiasMs: 0,
};

describe('SessionController — diagnostics', () => {
  /** Fails every practice trial (no press), perfect otherwise. */
  const skipsPractice: Respond = (spec, idx) => (spec.practice ? null : perfectPlayer(spec, idx));

  /** The diagnostic with only the six segments of 0.1.0. */
  const w1Only = (n = 1): SessionPlan => {
    const plan = planDiagnostic(n);
    return { ...plan, segments: plan.segments.slice(0, 6) };
  };

  it('diagnostic uses fixed L, ignores module state, writes diagnostic row', async () => {
    const repo = new MemoryRepository();
    const trained = stateWith('pzmr', { lSaved: 20, lastTrainedAt: T0, lifetimeBlocks: 30, sessionEndLevels: [20], savedHistory: [20] });
    await repo.saveModuleState(trained);
    const statesBefore = await repo.getModuleStates();
    const h = await begin(w1Only(), { repo });

    const levels: Array<[string, number]> = [];
    const seen: string[] = [];
    for (let i = 0; i < 200 && h.c.step.kind !== 'done'; i++) {
      const s = h.c.step;
      seen.push(label(s));
      if (s.kind === 'instruction') h.c.ackInstruction();
      else if (s.kind === 'reaction_block') {
        levels.push([s.module, s.L]);
        if (s.module === 'pzmr') {
          const segSeed = diagnosticSegmentSeed(1, 'pzmr');
          const p = pzmr.params(0);
          expect(s.specs).toHaveLength(55);
          expect(s.specs.slice(0, 5)).toEqual(
            pzmr.generateBlock(p, createRng(deriveSeed(segSeed, 'practice')), 'keyboard', 5).map((t) => ({ ...t, practice: true })),
          );
          expect(s.specs.slice(5)).toEqual(pzmr.generateBlock(p, createRng(segSeed), 'keyboard', 50));
        }
        h.clock.advance(MIN);
        await h.c.submitReaction(playTimeline(s.specs, skipsPractice));
        expect((await lastPart(h)).score).toBe(1); // practice misses do not count
      } else if (s.kind === 'table_block') {
        levels.push([`${s.module}:${s.task}`, s.L]);
        await h.c.submitTable(perfectTableRun(s));
      } else if (s.kind === 'numseries_block') {
        // Form 0 of the forms v2 (F12, T-R72): the schedule of spec §4.8.
        const schedule = diagnosticSeriesSchedule();
        expect(s.items.map((it) => it.family)).toEqual(schedule.map((e) => e.family));
        expect(s.items.map((it) => it.seed)).toEqual(diagnosticSeriesItems(1).map((it) => it.seed));
        expect(s.totalLimitMs).toBe(600_000);
        expect(s.items.every((it) => it.timeLimitMs === null)).toBe(true);
        await h.c.submitNumSeries(perfectSeriesAnswers(s.items, 20_000));
      } else if (s.kind === 'rest') await afterPart(h);
      else throw new Error(`unexpected ${s.kind}`);
    }
    expect(levels).toEqual([
      ['pzmr', 0],
      ['szmr', 0],
      ['gonogo', 10],
      ['rdo', 0],
      ['gorbov:black_up', 0],
      ['gorbov:red_down', 0],
      ['gorbov:alternate', 0],
    ]);
    expect(seen).not.toContain('wellbeing');
    // Between blocks the rest or the rule (§11.4): each task of the table is its own rule; no result (§7.10).
    const gorbov = seen.indexOf('instruction:gorbov');
    expect(seen.slice(gorbov, gorbov + 7)).toEqual([
      'instruction:gorbov',
      'table_block:gorbov:black_up',
      'instruction:gorbov',
      'table_block:gorbov:red_down',
      'instruction:gorbov',
      'table_block:gorbov:alternate',
      'instruction:numseries',
    ]);
    expect(seen.filter((x) => x.startsWith('rest') || x.startsWith('result'))).toEqual([]);

    const expected: DiagnosticResults = {
      ...EMPTY_RESULTS,
      pzmrMedianRt: 300,
      pzmrMeanRt: 300,
      szmrMedianRt: 300,
      szmrMeanRt: 300,
      gonogoScore: 100,
      rdoMeanAbsErrorMs: 0,
      // F7: every RT 300 ms, no errors.
      ...PERFECT_F7,
      gorbov: gorbovMetrics(7.2, 7.5, 14.7),
      numseriesCorrect: 20,
      unreliable: [],
      // F10: the three Горбов tasks on one table; F12: the number-series forms v2, form 0 played (T-R73).
      gorbovOneTable: true,
      seriesForm: 'v2',
      seriesFormIndex: 0,
    };
    const done = legacyOf(h);
    expect(done.diagnostic).toEqual(expected);
    expect(done.seriesTotal).toBe(20);
    const diags = await repo.listDiagnostics();
    expect(diags).toHaveLength(1);
    expect(diags[0]).toMatchObject({ sessionId: h.c.sessionId, number: 1 });
    expect(JSON.parse(diags[0]?.resultsJson ?? '')).toEqual(expected);

    expect(await repo.getModuleStates()).toEqual(statesBefore);
    expect((await repo.getRatings()).size).toBe(0);
    const blocks = await repo.listBlocks();
    expect(blocks.every((b) => b.lBefore === b.lAfter && b.flags.length === 0)).toBe(true);
    const pzmrTrials = await repo.listTrials(blocks[0]?.id ?? '');
    expect(pzmrTrials).toHaveLength(55);
    expect(pzmrTrials.map((t) => (JSON.parse(t.responseJson) as { practice: boolean }).practice).filter(Boolean)).toHaveLength(5);
    expect((await repo.listSessions())[0]).toMatchObject({ kind: 'diagnostic' });
    expect((await repo.listSessions())[0]?.endedAt).not.toBeNull();
  });

  it('the done step says when new parts count in the index: first 0.2.0 diagnostic after a 0.1.0 one, not the first ever (W2-R31)', async () => {
    const play = async (h: Harness): Promise<LegacyCheckDone> => {
      await drive(h);
      return legacyOf(h);
    };
    const first = await play(await begin(planDiagnostic(1), { scale: 0.02 }));
    expect(first.diagnostic.memorySpan).not.toBeNull();
    expect(first.indexDeferred).toBe(false);

    const repo = new MemoryRepository();
    await repo.createSession(session('w1', '2026-10-01T10:00:00.000Z', { kind: 'diagnostic' }));
    const w1: DiagnosticResults = { ...EMPTY_RESULTS, pzmrMedianRt: 300, szmrMedianRt: 450, gonogoScore: 90, numseriesCorrect: 14, unreliable: [] };
    await repo.addDiagnostic({ id: 'd1', sessionId: 'w1', number: 1, at: '2026-10-01T10:30:00.000Z', resultsJson: JSON.stringify(w1) });
    const clock = new Clock();
    const upgrade = await play(await begin(planDiagnostic(2), { repo, clock, scale: 0.02 }));
    expect(upgrade.diagnostic.memorySpan).not.toBeNull();
    expect(upgrade.indexDeferred).toBe(true);
    clock.advance(DAY);
    const second = await play(await begin(planDiagnostic(3), { repo, clock, scale: 0.02 }));
    expect(second.indexDeferred).toBe(false);
  });

  it('a diagnostic starts when the earlier diagnostics cannot be read: no deferred note, the error is logged (B9)', async () => {
    const repo = new MemoryRepository();
    vi.spyOn(repo, 'listDiagnostics').mockRejectedValueOnce(new Error('disk I/O error'));
    const h = await begin(planDiagnostic(1), { repo, scale: 0.02 });
    expect(h.c.step.kind).toBe('instruction');
    expect((await repo.listSessions()).map((r) => r.kind)).toEqual(['diagnostic']);
    const log = await repo.listLog(5);
    expect(log.some((r) => r.level === 'error' && r.message.includes('earlier diagnostics') && r.detail.includes('disk I/O error'))).toBe(true);
    await drive(h);
    const done = legacyOf(h);
    expect(done.diagnostic).not.toBeNull();
    expect(done.indexDeferred).toBe(false);
    expect(done.comparison).toBeNull();
  });

  it('the done step compares with the previous diagnostic by date (W2-R33); both indexes come from readinessOfLatest', async () => {
    const repo = new MemoryRepository();
    const m2: DiagnosticResults = { ...EMPTY_RESULTS, pzmrMedianRt: 320, szmrMedianRt: 450, gonogoScore: 85, numseriesCorrect: 12, unreliable: [] };
    const m1: DiagnosticResults = {
      ...EMPTY_RESULTS,
      pzmrMedianRt: 300,
      pzmrMeanRt: 310,
      szmrMedianRt: 430,
      gonogoScore: 90,
      numseriesCorrect: 14,
      unreliable: ['szmr'],
    };
    // Number 2 is the older one: the previous diagnostic is the latest by date, not by number.
    await repo.createSession(session('s2', '2026-10-01T10:00:00.000Z', { kind: 'diagnostic' }));
    await repo.createSession(session('s1', '2026-10-05T10:00:00.000Z', { kind: 'diagnostic' }));
    const row2 = { id: 'd2', sessionId: 's2', number: 2, at: '2026-10-01T10:30:00.000Z', resultsJson: JSON.stringify(m2) };
    const row1 = { id: 'd1', sessionId: 's1', number: 1, at: '2026-10-05T10:30:00.000Z', resultsJson: JSON.stringify(m1) };
    await repo.addDiagnostic(row2);
    await repo.addDiagnostic(row1);
    const h = await begin(planDiagnostic(3), { repo, scale: 0.02 });
    await drive(h);
    const done = legacyOf(h);
    const diagnostic = done.diagnostic;
    expect(done.comparison).toEqual({
      previous: { number: 1, at: '2026-10-05T10:30:00.000Z', metrics: parseResults(row1) },
      readiness: readinessOfLatest([m2, m1], diagnostic).overall,
      readinessPrevious: readinessOfLatest([m2], m1).overall,
      earlierUnreadable: false,
    });
    expect(done.comparison?.readiness).toEqual(expect.any(Number));
    expect(done.comparison?.readinessPrevious).toEqual(expect.any(Number));
    expect(done.comparison?.previous?.metrics.unreliable).toEqual(['szmr']);
  });

  it('the very first diagnostic has nothing to compare with; its index is readinessOfLatest of it alone', async () => {
    const h = await begin(planDiagnostic(1), { scale: 0.02 });
    await drive(h);
    const done = legacyOf(h);
    const d = done.diagnostic;
    expect(done.comparison).toEqual({ previous: null, readiness: readinessOfLatest([], d).overall, readinessPrevious: null, earlierUnreadable: false });
    expect(done.comparison?.readiness).toEqual(expect.any(Number));
  });

  it('diagnostic №3 whose earlier diagnostics are stored but unreadable: no previous, and it says so (FW10)', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('s1', '2026-10-01T10:00:00.000Z', { kind: 'diagnostic' }));
    await repo.createSession(session('s2', '2026-10-05T10:00:00.000Z', { kind: 'diagnostic' }));
    await repo.addDiagnostic({ id: 'd1', sessionId: 's1', number: 1, at: '2026-10-01T10:30:00.000Z', resultsJson: '{not json' });
    await repo.addDiagnostic({ id: 'd2', sessionId: 's2', number: 2, at: '2026-10-05T10:30:00.000Z', resultsJson: '42' });
    const h = await begin(planDiagnostic(3), { repo, scale: 0.02 });
    await drive(h);
    const done = legacyOf(h);
    const d = done.diagnostic;
    expect(done.comparison).toEqual({ previous: null, readiness: readinessOfLatest([], d).overall, readinessPrevious: null, earlierUnreadable: true });
  });

  it('gorbov metrics need all three runs completed; series count only inside the total limit', async () => {
    const h = await begin(planDiagnostic(3), { scale: 0.02 });
    let run = 0;
    for (let i = 0; i < 200 && h.c.step.kind !== 'done'; i++) {
      const s = h.c.step;
      if (s.kind === 'instruction') h.c.ackInstruction();
      else if (s.kind === 'reaction_block') await h.c.submitReaction(playTimeline(s.specs, perfectPlayer));
      else if (s.kind === 'table_block') {
        const r = perfectTableRun(s);
        if (run++ === 1) r.clicks.pop(); // red_down not finished
        await h.c.submitTable(r);
      } else if (s.kind === 'numseries_block') {
        // 3 items, 600 s × 0.02 = 12 s in total: the third answer ends after the limit.
        expect(s.totalLimitMs).toBe(12_000);
        await h.c.submitNumSeries(perfectSeriesAnswers(s.items).map((a, idx) => ({ ...a, timeMs: idx === 2 ? 3001 : 4500 })));
      } else if (s.kind === 'memory_block') await h.c.submitMemory(perfectMemoryAnswers(s.trials));
      else if (s.kind === 'rest') await afterPart(h);
      else throw new Error(`unexpected ${s.kind}`);
    }
    const done = legacyOf(h);
    expect(done.diagnostic.gorbov).toBeNull();
    expect(done.diagnostic.numseriesCorrect).toBe(2);
    expect(done.seriesTotal).toBe(3);
  });

  /** Answers rows up to `span` digits exactly and longer ones wrong (the last digit changed). */
  const spanPlayer = (trials: readonly MemoryTrial[], span: number): MemoryAnswer[] =>
    trials.map((t) => {
      const given = [...t.items];
      if (t.items.length > span) given[given.length - 1] = given.at(-1) === '0' ? '1' : '0';
      return { given, timeMs: 2500 };
    });

  /** The diagnostic with only the segment of `module`. */
  const only = (module: ModuleId, n = 1): SessionPlan => {
    const plan = planDiagnostic(n);
    return { ...plan, segments: plan.segments.filter((x) => x.module === module) };
  };

  it('a diagnostic stores the spread of the clean hits and the false starts of ПЗМР (F7)', async () => {
    const h = await begin(only('pzmr'));
    // RTs 280…320 ms in turn; trials 10 and 20 are false starts (50 ms after the onset).
    const uneven: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      if (r === null) return r;
      return { ...r, rtMs: idx === 10 || idx === 20 ? 50 : 280 + 10 * (idx % 5) };
    };
    await playReaction(h, uneven);
    await afterPart(h);
    const done = legacyOf(h);
    // 50 trials after 5 practice ones: 48 hits, 280 ms eight times (two of its trials were false starts), the rest ten.
    const hits = [...Array<number>(8).fill(280), ...[290, 300, 310, 320].flatMap((rt) => Array<number>(10).fill(rt))];
    expect(done.diagnostic).toMatchObject({ pzmrIqrRt: 20, pzmrFalseStarts: 2 });
    expect(done.diagnostic.pzmrSdRt).toBeCloseTo(sdTrimmed(hits), 10);
    const [row] = await h.repo.listDiagnostics();
    expect(JSON.parse(row?.resultsJson ?? '')).toEqual(done.diagnostic);
  });

  it('diagnostic plays ten segments and fills the W2 metrics', async () => {
    const h = await begin(planDiagnostic(1));
    // 80 ms slower on incongruent Stroop and on switch trials, 30 ms slower with noise.
    const slower: Respond = (spec, idx) => {
      const r = perfectPlayer(spec, idx);
      if (r === null) return r;
      const extra = spec.cond === 'incongruent' || spec.cond === 'switch' ? 80 : spec.cond === 'noisy' ? 30 : 0;
      return { ...r, rtMs: r.rtMs + extra };
    };
    const blocks: string[] = [];
    let memory: StepOf<'memory_block'> | null = null;
    for (let i = 0; i < 200 && h.c.step.kind !== 'done'; i++) {
      const s = h.c.step;
      if (s.kind === 'instruction') h.c.ackInstruction();
      else if (s.kind === 'reaction_block') {
        blocks.push(`${s.module}:${String(s.L)}:${String(s.specs.length)}`);
        await h.c.submitReaction(playTimeline(s.specs, slower));
      } else if (s.kind === 'table_block') {
        blocks.push(s.task);
        await h.c.submitTable(perfectTableRun(s));
      } else if (s.kind === 'numseries_block') {
        blocks.push('numseries');
        await h.c.submitNumSeries(perfectSeriesAnswers(s.items, 20_000));
      } else if (s.kind === 'memory_block') {
        blocks.push(`memory:${s.protocol}:${String(s.trials.length)}`);
        memory = s;
        // Lengths 3–7 right, both rows of 8 wrong: the protocol stops after the 12th answer.
        const answers = spanPlayer(s.trials, 7).slice(0, 12);
        expect(spanProtocolStops(s.trials, answers)).toBe(true);
        await h.c.submitMemory(answers);
        const view = await lastPart(h);
        expect(view).toMatchObject({ score: 10 / 12, summary: { protocol: 'span', exact: 10, span: 7 } });
      } else if (s.kind === 'rest') await afterPart(h);
      else throw new Error(`unexpected ${s.kind}`);
    }
    expect(blocks).toEqual([
      'pzmr:0:55',
      'szmr:0:75',
      'gonogo:10:65',
      'rdo:0:55',
      'black_up',
      'red_down',
      'alternate',
      'numseries',
      'pomeh:8:45',
      'stroop:8:53',
      'taskswitch:5:53',
      'memory:span:20',
    ]);
    expect(memory?.trials).toEqual(spanProtocolTrials(createRng(diagnosticSegmentSeed(1, 'memory'))));
    const done = legacyOf(h);
    expect(done.diagnostic).toEqual({
      pzmrMedianRt: 300,
      pzmrMeanRt: 300,
      szmrMedianRt: 300,
      szmrMeanRt: 300,
      ...PERFECT_F7,
      gonogoScore: 100,
      rdoMeanAbsErrorMs: 0,
      gorbov: gorbovMetrics(7.2, 7.5, 14.7),
      numseriesCorrect: 20,
      pomehQuietRt: 300,
      pomehNoisyRt: 330,
      pomehDeltaMs: 30,
      stroopCongruentRt: 300,
      stroopIncongruentRt: 380,
      stroopInterferenceMs: 80,
      switchRepeatRt: 300,
      switchSwitchRt: 380,
      switchCostMs: 80,
      memorySpan: 7,
      unreliable: [],
      restarts: {},
      gorbovOneTable: true,
      seriesForm: 'v2',
      seriesFormIndex: 0,
    });
    const [row] = await h.repo.listDiagnostics();
    expect(JSON.parse(row?.resultsJson ?? '')).toEqual(done.diagnostic);
    const memoryRow = (await h.repo.listBlocks()).find((b) => b.module === 'memory');
    expect(memoryRow).toMatchObject({ lBefore: 0, lAfter: 0, score: 10 / 12, flags: [] });
    expect(JSON.parse(memoryRow?.summaryJson ?? '')).toMatchObject({ protocol: 'span', mode: 'digits', exact: 10, span: 7 });
    expect(JSON.parse(memoryRow?.paramsJson ?? '')).toMatchObject({ protocol: 'span', trials: 20 });
  });

  it('a diagnostic session leaves every module level, L_saved and the number-series ratings unchanged', async () => {
    const repo = new MemoryRepository();
    // A training history for every module (number series with two items), then the caches built from it.
    await repo.createSession(session('t', '2026-10-10T10:00:00', { endedAt: '2026-10-10T10:40:00' }));
    for (const [i, m] of MODULE_IDS.entries()) {
      const at = `2026-10-10T10:${String(i).padStart(2, '0')}:00`;
      const items = m === 'numseries' ? [item('i1', 'b-numseries', at), item('i2', 'b-numseries', at, { family: 'geom', correct: false })] : [];
      await repo.addBlock(block(`b-${m}`, 't', at, { module: m, lBefore: 5, lAfter: 6 }), [], items);
    }
    await rebuildCaches(repo);
    const states = await repo.getModuleStates();
    const ratings = await repo.getRatings();
    expect(states.stroop.lSaved).toBe(6);
    expect(states.memory.lifetimeBlocks).toBe(1);
    expect(ratings.size).toBe(2);

    const h = await begin(planDiagnostic(1), { repo, scale: 0.02 });
    const seen = await drive(h);
    expect(seen).toContain('memory_block');
    expect(await repo.getModuleStates()).toEqual(states);
    expect(await repo.getRatings()).toEqual(ratings);
    // Rebuilt from the whole history, the diagnostic included, the caches are the same: diagnostics never count.
    await rebuildCaches(repo);
    expect(await repo.getModuleStates()).toEqual(states);
    expect(await repo.getRatings()).toEqual(ratings);
    const played = (await repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
    expect(new Set(played.map((b) => b.module))).toEqual(new Set(planDiagnostic(1).segments.map((x) => x.module)));
    expect(played.every((b) => b.lBefore === b.lAfter && b.flags.length === 0)).toBe(true);
  });

  it('a W2 module that stays unreliable is listed in unreliable', async () => {
    const h = await begin(only('stroop'));
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer, { dropped: droppedFive }));
    expect(expectStep(h.c, 'notice').module).toBe('stroop');
    h.c.ackNotice();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer, { dropped: droppedFive }));
    expect((await lastPart(h)).flags).toEqual(['timing_unreliable']);
    await afterPart(h);
    const done = legacyOf(h);
    // The value is kept (from the trials whose onset frame was not dropped) and marked.
    expect(done.diagnostic).toMatchObject({ stroopCongruentRt: 300, stroopIncongruentRt: 300, stroopInterferenceMs: 0, unreliable: ['stroop'] });
  });

  it('span protocol answers must stop where the protocol stops', async () => {
    const h = await begin(only('memory'));
    expect(expectStep(h.c, 'instruction').view).toMatchObject({ exercise: 'memory', rule: MEMORY_SPAN_INSTRUCTION, partsLine: null });
    h.c.ackInstruction();
    const step = expectStep(h.c, 'memory_block');
    expect(step.protocol).toBe('span');
    // Lengths 3 and 4 right, both rows of 5 wrong: the protocol stops after the 6th answer.
    const answers = spanPlayer(step.trials, 4);
    await expect(h.c.submitMemory(answers.slice(0, 5))).rejects.toThrow(RangeError);
    await expect(h.c.submitMemory(answers.slice(0, 7))).rejects.toThrow(/stopped after answer 6/);
    await expect(h.c.submitMemory(answers)).rejects.toThrow(/stopped after answer 6/);
    await expect(h.c.submitMemory([])).rejects.toThrow(RangeError);
    await expect(h.c.submitMemory([...perfectMemoryAnswers(step.trials), { given: [], timeMs: 1 }])).rejects.toThrow(/21 answers for 20 trials/);
    expectStep(h.c, 'memory_block');
    expect(await h.repo.listBlocks()).toEqual([]);
    await h.c.submitMemory(answers.slice(0, 6));
    expect((await lastPart(h)).summary).toMatchObject({ protocol: 'span', exact: 4, span: 4 });
    await afterPart(h);
    expect(legacyOf(h).diagnostic).toMatchObject({ memorySpan: 4, unreliable: [] });
  });

  it('a span protocol that never stops takes one answer per trial', async () => {
    const h = await begin(only('memory'));
    h.c.ackInstruction();
    const step = expectStep(h.c, 'memory_block');
    await h.c.submitMemory(perfectMemoryAnswers(step.trials));
    expect(await lastPart(h)).toMatchObject({ score: 1, summary: { exact: 20, span: 12 } });
    await afterPart(h);
    expect(legacyOf(h).diagnostic.memorySpan).toBe(12);
  });

  it('the three diagnostic Горбов tasks keep their own seeds and share one table (F10)', async () => {
    const plan: SessionPlan = { ...planDiagnostic(4), segments: [planDiagnostic(4).segments[4] as Segment] };
    const h = await begin(plan);
    const seeds: number[] = [];
    const tables = new Set<string>();
    for (let i = 0; i < 20 && h.c.step.kind !== 'done'; i++) {
      const s = h.c.step;
      if (s.kind === 'instruction') h.c.ackInstruction();
      else if (s.kind === 'table_block') {
        seeds.push(s.seed);
        tables.add(JSON.stringify(s.cells));
        await h.c.submitTable(perfectTableRun(s));
      } else await afterPart(h);
    }
    const seg = diagnosticSegmentSeed(4, 'gorbov');
    // The task seeds drive nothing but reshuffles, which the diagnostic never has.
    expect(seeds).toEqual([seg, deriveSeed(seg, 'run:1'), deriveSeed(seg, 'run:2')]);
    expect([...tables]).toEqual([JSON.stringify(generateGorbovTable(createRng(seg)))]);
    expect(legacyOf(h).diagnostic.gorbovOneTable).toBe(true);
    const [row] = await h.repo.listDiagnostics();
    expect(parseResults(row ?? { resultsJson: '' })?.gorbovOneTable).toBe(true);
  });

  it('a restart of Горбов task 1 deals a new table, of tasks 2–3 keeps it (F10)', async () => {
    const plan: SessionPlan = { ...planDiagnostic(4), segments: [planDiagnostic(4).segments[4] as Segment] };
    const h = await begin(plan);
    const next = (): StepOf<'table_block'> => {
      if (h.c.step.kind === 'instruction') h.c.ackInstruction();
      if (h.c.step.kind === 'notice') h.c.ackNotice();
      return expectStep(h.c, 'table_block');
    };
    const first = next();
    await h.c.discardBlock('focus_lost', 0.5);
    const again = next();
    const tableSeed = diagnosticBlockSeed(4, 'gorbov', 0, 1);
    expect(again.cells).toEqual(generateGorbovTable(createRng(tableSeed)));
    expect(again.cells).not.toEqual(first.cells);
    // The restart by Esc of task 1 deals another one again.
    await h.c.discardBlock('user', 0.5);
    const third = next();
    const counted = diagnosticBlockSeed(4, 'gorbov', 0, 2);
    expect(third.cells).toEqual(generateGorbovTable(createRng(counted)));
    await h.c.submitTable(perfectTableRun(third));
    await afterPart(h);
    const task2 = next();
    expect(task2.cells).toEqual(third.cells);
    await h.c.discardBlock('user', 0.5);
    const task2Again = next();
    expect(task2Again.seed).toBe(diagnosticBlockSeed(4, 'gorbov', 1, 1));
    expect(task2Again.cells).toEqual(third.cells);
    await h.c.submitTable(perfectTableRun(task2Again));
    await afterPart(h);
    expect(next().cells).toEqual(third.cells);
    await drive(h);
    const params = (await h.repo.listBlocks()).map((b) => JSON.parse(b.paramsJson) as { table: string; tableSeed: number });
    expect(params.map((p) => [p.table, p.tableSeed])).toEqual([
      ['series', counted],
      ['series', counted],
      ['series', counted],
    ]);
    expect(legacyOf(h).diagnostic.gorbovOneTable).toBe(true);
  });

  it('a discarded diagnostic block is replaced by one from a derived seed, same L', async () => {
    const h = await begin(planDiagnostic(1));
    h.c.ackInstruction();
    const first = expectStep(h.c, 'reaction_block');
    await h.c.discardBlock('focus_lost', 0.5);
    const again = expectStep(h.c, 'reaction_block');
    const seed = deriveSeed(diagnosticSegmentSeed(1, 'pzmr'), 'retry:1');
    const p = pzmr.params(0);
    expect(again.L).toBe(0);
    expect(again.specs).not.toEqual(first.specs);
    expect(again.specs.slice(5)).toEqual(pzmr.generateBlock(p, createRng(seed), 'keyboard', 50));
    expect(again.specs.slice(0, 5)).toEqual(
      pzmr.generateBlock(p, createRng(deriveSeed(seed, 'practice')), 'keyboard', 5).map((t) => ({ ...t, practice: true })),
    );
  });

  const pzmrOnly = (n = 1, seedIndex = n): SessionPlan => {
    const plan = planDiagnostic(n, seedIndex);
    return { ...plan, segments: [plan.segments[0] as Segment] };
  };
  /** 5 of the 50 counted onsets dropped (practice trials are 0–4): 10 % > 5 %. */
  const droppedFive = (idx: number): boolean => idx >= 5 && idx < 10;

  it('an unreliable diagnostic reaction block is replayed once from a new seed, with a notice and no write (I1)', async () => {
    const h = await begin(pzmrOnly());
    h.c.ackInstruction();
    const first = expectStep(h.c, 'reaction_block');
    await h.c.submitReaction(playTimeline(first.specs, perfectPlayer, { dropped: droppedFive }));
    expect(expectStep(h.c, 'notice')).toEqual({
      kind: 'notice',
      module: 'pzmr',
      text: 'Замер ненадёжен (пропуски кадров). Блок будет повторён.',
    });
    expect(await h.repo.listBlocks()).toEqual([]);
    expect(h.c.discards).toEqual([{ module: 'pzmr', reason: 'timing_unreliable' }]);
    h.c.ackNotice();
    const again = expectStep(h.c, 'reaction_block');
    const seed = deriveSeed(diagnosticSegmentSeed(1, 'pzmr'), 'retry:1');
    expect(again.specs.slice(5)).toEqual(pzmr.generateBlock(pzmr.params(0), createRng(seed), 'keyboard', 50));
    await h.c.submitReaction(playTimeline(again.specs, perfectPlayer));
    expect((await lastPart(h)).flags).toEqual([]);
    await afterPart(h);
    const done = legacyOf(h);
    expect(done.diagnostic).toMatchObject({ pzmrMedianRt: 300, unreliable: [] });
    expect(await h.repo.listBlocks()).toHaveLength(1);
  });

  it('a replay that is unreliable again is accepted and its module is marked unreliable (I1)', async () => {
    const h = await begin(pzmrOnly());
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer, { dropped: droppedFive }));
    h.c.ackNotice();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer, { dropped: droppedFive }));
    expect((await lastPart(h)).flags).toEqual(['timing_unreliable']);
    const done = legacyOf(h);
    expect(done.diagnostic).toMatchObject({ pzmrMedianRt: 300, unreliable: ['pzmr'] });
    const [row] = await h.repo.listDiagnostics();
    expect(JSON.parse(row?.resultsJson ?? '')).toMatchObject({ unreliable: ['pzmr'] });
    expect(await h.repo.listBlocks()).toHaveLength(1);
  });

  it('training never replays an unreliable block (the flag keeps the level instead)', async () => {
    const h = await begin(planFree('pzmr', 1));
    const s = await playReaction(h, perfectPlayer, (idx) => idx < 2);
    expect(s.flags).toContain('timing_unreliable');
    expect(() => {
      h.c.ackNotice();
    }).toThrow(/expected step notice/);
  });

  it('the seed index of a diagnostic can differ from its displayed number (I5)', async () => {
    const h = await begin(pzmrOnly(1, 2));
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    const seed = diagnosticSegmentSeed(2, 'pzmr');
    expect(block.specs.slice(5)).toEqual(pzmr.generateBlock(pzmr.params(0), createRng(seed), 'keyboard', 50));
    await h.c.submitReaction(playTimeline(block.specs, perfectPlayer));
    await afterPart(h);
    expect((await h.repo.listDiagnostics())[0]?.number).toBe(1);
  });

  it('the diagnostic Go/No-Go value stays the share of successes', async () => {
    const plan = planDiagnostic(1);
    const gonogo = plan.segments.find((seg) => seg.module === 'gonogo') as Segment;
    const h = await begin({ ...plan, segments: [gonogo] });
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    const noGo = block.specs.findIndex((spec) => spec.practice !== true && spec.expected.kind === 'withhold');
    // One press 300 ms into a no-go trial (inside its window): a no-go press.
    const respond: Respond = (spec, idx) => (idx === noGo ? { key: block.keys[0] as InputKey, rtMs: 300 } : perfectPlayer(spec, idx));
    await h.c.submitReaction(playTimeline(block.specs, respond));
    const view = await lastPart(h);
    const [row] = await h.repo.listBlocks();
    const summary = JSON.parse(row?.summaryJson ?? '{}') as { counts: unknown; score: number; penalizedScore: number };
    expect(summary.counts).toMatchObject({ commission: 1, false_start: 0, wrong: 0 });
    expect(summary.score).toBeCloseTo(59 / 60, 12);
    expect(summary.penalizedScore).toBeCloseTo(57 / 60, 12);
    expect(row?.score).toBe(summary.penalizedScore);
    expect(view.score).toBe(summary.score);
    await afterPart(h);
    expect(legacyOf(h).diagnostic.gonogoScore).toBe(summary.score * 100);
  });

  it('a diagnostic block keeps its fixed level and shows no result (M5, §7.10)', async () => {
    const h = await begin(pzmrOnly());
    h.c.ackInstruction();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    expect(await lastPart(h)).toMatchObject({ lBefore: 0, lAfter: 0, flags: [] });
    expect(h.c.step.kind).toBe('done');
  });

  it('a diagnostic plan needs its number', async () => {
    const plan: SessionPlan = { kind: 'diagnostic', seed: 1, segments: planDiagnostic(1).segments };
    await expect(begin(plan)).rejects.toThrow(/diagnosticNumber/);
  });

  it('the series task plays the form of the diagnostic seed index; a restart plays the next form (F12)', async () => {
    const plan = planDiagnostic(2, 5);
    const h = await begin({ ...plan, segments: [plan.segments[5] as Segment] });
    h.c.ackInstruction();
    const seeds = (): number[] => expectStep(h.c, 'numseries_block').items.map((it) => it.seed);
    const form = (seedIndex: number): number[] => diagnosticSeriesItems(seedIndex).map((it) => it.seed);
    // Seed index 5: form 4.
    expect(seeds()).toEqual(form(5));
    expect(seeds()[0]).toBe(diagnosticSeriesSeed(5, 1));
    // A focus loss restarts the task with the next form: the items already seen do not come again.
    expect(await h.c.discardBlock('focus_lost', 0.2)).toEqual({ kind: 'restarted' });
    expect(seeds()).toEqual(form(6));
    // The Esc restart after it: the form after that (form 0 again, 7 mod 6).
    expect(await h.c.discardBlock('user', 0.4)).toEqual({ kind: 'restarted' });
    h.c.ackNotice();
    expect(seeds()).toEqual(form(1));
    // Every item comes from its scheduled family, whatever the form.
    expect(expectStep(h.c, 'numseries_block').items.map((it) => it.family)).toEqual(diagnosticSeriesSchedule().map((e) => e.family));
  });

  /** A diagnostic of the number series alone. */
  const seriesOnly = (n: number, seedIndex = n): SessionPlan => {
    const plan = planDiagnostic(n, seedIndex);
    return { ...plan, segments: [plan.segments[5] as Segment] };
  };
  const formSeeds = (form: number): number[] => diagnosticSeriesItems(form + 1).map((it) => it.seed);

  it('a restart never makes the next diagnostic replay its form; the form played is stored (T-R73)', async () => {
    const repo = new MemoryRepository();
    // Diagnostic 1 (seed index 1, form 0) restarts its series once and plays form 1 in full.
    const first = await begin(seriesOnly(1), { repo });
    first.c.ackInstruction();
    const seeds = (h: Harness): number[] => expectStep(h.c, 'numseries_block').items.map((it) => it.seed);
    expect(seeds(first)).toEqual(formSeeds(0));
    expect(await first.c.discardBlock('focus_lost', 0.3)).toEqual({ kind: 'restarted' });
    expect(seeds(first)).toEqual(formSeeds(1));
    await first.c.submitNumSeries(perfectSeriesAnswers(expectStep(first.c, 'numseries_block').items));
    await drive(first);
    expect(legacyOf(first).diagnostic.seriesFormIndex).toBe(1);
    const [stored] = await repo.listDiagnostics();
    expect(parseResults(stored ?? { resultsJson: '' })?.seriesFormIndex).toBe(1);
    // Diagnostic 2 (seed index 2, whose own form is 1) plays form 2: form 1 does not come twice in a row.
    const second = await begin(seriesOnly(2), { repo });
    second.c.ackInstruction();
    expect(seeds(second)).toEqual(formSeeds(2));
    // Its Esc restart moves on to form 3.
    expect(await second.c.discardBlock('user', 0.5)).toEqual({ kind: 'restarted' });
    second.c.ackNotice();
    expect(seeds(second)).toEqual(formSeeds(3));
    await second.c.submitNumSeries(perfectSeriesAnswers(expectStep(second.c, 'numseries_block').items));
    await drive(second);
    expect(legacyOf(second).diagnostic.seriesFormIndex).toBe(3);
    // Diagnostic 3 then plays form 4.
    const third = await begin(seriesOnly(3), { repo });
    third.c.ackInstruction();
    expect(seeds(third)).toEqual(formSeeds(4));
  });

  it('after diagnostics stored without a form, the form of the seed index (T-R73)', async () => {
    const repo = new MemoryRepository();
    const oldRow = Object.fromEntries(Object.entries({ ...EMPTY_RESULTS, seriesForm: 'v2', numseriesCorrect: 12 }).filter(([k]) => k !== 'seriesFormIndex'));
    await repo.createSession(session('old', T0, { kind: 'diagnostic', endedAt: T0 }));
    await repo.addDiagnostic({ id: 'd-old', sessionId: 'old', number: 1, at: T0, resultsJson: JSON.stringify(oldRow) });
    const h = await begin(seriesOnly(2, 4), { repo });
    h.c.ackInstruction();
    // Seed index 4: form 3.
    expect(expectStep(h.c, 'numseries_block').items.map((it) => it.seed)).toEqual(formSeeds(3));
  });
});

describe('SessionController — scale (e2e)', () => {
  it('scales budgets, block sizes, diagnostic volumes and practice', async () => {
    const t = await begin(planFree('pzmr', 1), { scale: 0.02 });
    t.c.ackInstruction();
    expect(expectStep(t.c, 'reaction_block').specs).toHaveLength(3);
    await t.c.submitReaction(playTimeline(expectStep(t.c, 'reaction_block').specs, perfectPlayer));
    await afterPart(t);
    expectStep(t.c, 'done'); // 5 min × 0.02 = 6 s: round(6 000 / 35 000) is 0, so one part (§6.4)

    const n = await begin(planFreeSet('numseries', 1), { scale: 0.02 });
    n.c.ackInstruction();
    expect(expectStep(n.c, 'task_set').items).toHaveLength(3);

    const series: SessionPlan = { ...planDiagnostic(1), segments: [planDiagnostic(1).segments[5] as Segment] };
    const ds = await begin(series, { scale: 0.02 });
    expect(expectStep(ds.c, 'instruction').view.rule).toBe(
      '3 задачи, общее время — 12 секунд. Найди закономерность и введи следующее число. Пробел — пропустить задачу (засчитается как неверная).',
    );
    ds.c.ackInstruction();
    expect(expectStep(ds.c, 'numseries_block')).toMatchObject({ totalLimitMs: 12_000 });
    expect(expectStep(ds.c, 'numseries_block').items).toHaveLength(3);

    const d = await begin(planDiagnostic(1), { scale: 0.02 });
    d.c.ackInstruction();
    const specs = expectStep(d.c, 'reaction_block').specs;
    expect(specs).toHaveLength(4);
    expect(specs.map((s) => s.practice === true)).toEqual([true, false, false, false]);

    const seen = await drive(d);
    expect(seen.filter((s) => s.startsWith('table_block'))).toHaveLength(3);
  });

  it('rejects a non-positive scale', async () => {
    await expect(begin(planFree('pzmr', 1), { scale: 0 })).rejects.toThrow(RangeError);
  });
});

describe('SessionController — Esc policy (F11)', () => {
  const YESTERDAY = new Date(new Date(T0).getTime() - DAY).toISOString();
  const training = (...segments: Segment[]): SessionPlan => ({ kind: 'training', seed: 3, phase: 'development', segments });
  /** The block rows this session stored, in order. */
  const storedRows = async (h: Harness): Promise<BlockRow[]> => (await h.repo.listBlocks()).filter((b) => b.sessionId === h.c.sessionId);
  const summaryOf = (row: BlockRow | undefined): Record<string, unknown> => JSON.parse(row?.summaryJson ?? '{}') as Record<string, unknown>;
  /** Misses the first trial: s = 14/15 on ПЗМР. */
  const missFirst: Respond = (spec, idx) => (idx === 0 ? null : perfectPlayer(spec, idx));

  it('p = 0.30 restarts for free, p = 0.31 counts as 0', async () => {
    const repo = await calibratedRepo(stateWith('szmr', { lSaved: 6, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(planFree('szmr', 5), { repo });
    h.c.ackInstruction();
    const first = expectStep(h.c, 'reaction_block');
    expect(first.L).toBe(5);
    expect(await h.c.discardBlock('user', 0.3)).toEqual({ kind: 'restarted' });
    const again = expectStep(h.c, 'reaction_block');
    expect(again.L).toBe(5);
    expect(again.specs).not.toEqual(first.specs);
    expect(await storedRows(h)).toEqual([]);
    expect(h.c.discards).toEqual([{ module: 'szmr', reason: 'user' }]);

    expect(await h.c.discardBlock('user', 0.31)).toEqual({ kind: 'counted', progress: 0.31, lBefore: 5, lAfter: 3, levelMoves: true });
    const [row] = await storedRows(h);
    expect(row).toMatchObject({ module: 'szmr', lBefore: 5, lAfter: 3, score: 0, flags: ['discarded'] });
    expect(await h.repo.listTrials(row?.id ?? '')).toEqual([]);
    // The free restart is recorded in the next stored block of the segment: this one.
    expect(summaryOf(row)).toEqual({ discarded: { reason: 'user', progress: 0.31 }, restarts: [{ reason: 'user', progress: 0.3 }] });
    // A counted block is stored, not thrown away.
    expect(h.c.discards).toHaveLength(1);
    // It counts for the level like any block: the session's end level so far (the old session ended at 6).
    expect((await repo.getModuleStates()).szmr.sessionEndLevels).toEqual([6, 3]);
    // The next part follows (it took the number), at the level the Esc left.
    await afterPart(h);
    await toPart(h);
    const next = expectStep(h.c, 'reaction_block');
    expect(next.L).toBe(3);
    await h.c.submitReaction(playTimeline(next.specs, perfectPlayer));
    const after = summaryOf((await storedRows(h))[1]);
    expect(after).not.toHaveProperty('restarts');
    expect(after).not.toHaveProperty('discarded');
  });

  it('a counted Esc in a warm-up, an overload block or a test-format run keeps the level', async () => {
    const counted = (lBefore: number): DiscardOutcome => ({ kind: 'counted', progress: 0.5, lBefore, lAfter: lBefore, levelMoves: false });

    // The warm-up plays L_saved − 1.
    const warmRepo = await calibratedRepo(stateWith('pzmr', { lSaved: 6, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    const warm = await begin(training({ module: 'pzmr', budgetMs: 2 * MIN, purpose: 'warmup' }), { repo: warmRepo });
    warm.c.ackInstruction();
    expect(await warm.c.discardBlock('user', 0.5)).toEqual(counted(5));
    expect((await storedRows(warm))[0]).toMatchObject({ lBefore: 5, lAfter: 5, score: 0, flags: ['warmup', 'discarded'] });
    expect((await warmRepo.getModuleStates()).pzmr.lSaved).toBe(6);
    expect(expectStep(warm.c, 'rest')).toMatchObject({ part: 2, of: 3, line: null });
    await afterPart(warm);
    expect(expectStep(warm.c, 'reaction_block').L).toBe(5);

    // The overload block of a band module's plateau mix (its second block) plays the segment level and keeps it.
    const mixRepo = await calibratedRepo(stateWith('szmr', { lSaved: 9, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    const mix = await begin(training({ module: 'szmr', budgetMs: 5 * MIN, purpose: 'reaction', overload: 'mix' }), { repo: mixRepo });
    const normal = await playReaction(mix);
    await afterPart(mix);
    if (mix.c.step.kind === 'instruction') mix.c.ackInstruction();
    expect(expectStep(mix.c, 'reaction_block').L).toBe(normal.lAfter);
    expect(await mix.c.discardBlock('user', 0.5)).toEqual(counted(normal.lAfter));
    expect((await storedRows(mix))[1]).toMatchObject({ flags: ['overload', 'discarded'], lAfter: normal.lAfter, score: 0 });

    // A finisher of РДО plays L_saved + 3: a counted Esc leaves its level there too.
    const finRepo = await calibratedRepo(stateWith('rdo', { lSaved: 10, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    const fin = await begin(training({ module: 'rdo', budgetMs: 5 * MIN, purpose: 'finisher', overload: 'finisher' }), { repo: finRepo });
    fin.c.ackInstruction();
    expect(await fin.c.discardBlock('user', 0.5)).toEqual(counted(13));
    expect((await storedRows(fin))[0]).toMatchObject({ flags: ['overload', 'discarded'], lBefore: 13, lAfter: 13 });
    await afterPart(fin);
    await toPart(fin);
    expect(expectStep(fin.c, 'reaction_block').L).toBe(13);

    // A test-format run is one block: the next segment follows.
    const runRepo = await calibratedRepo(stateWith('pzmr', { lSaved: 6, lastTrainedAt: YESTERDAY, lifetimeBlocks: 10 }));
    const runSegment: Segment = { module: 'pzmr', budgetMs: 0, purpose: 'test_format', trialCount: 50, practiceTrials: 5 };
    const run = await begin(training(runSegment, { module: 'szmr', budgetMs: 5 * MIN, purpose: 'reaction' }), { repo: runRepo });
    run.c.ackInstruction();
    expect(await run.c.discardBlock('user', 0.5)).toEqual(counted(6));
    const [runRow] = await storedRows(run);
    expect(runRow).toMatchObject({ module: 'pzmr', flags: ['test_format', 'discarded'], lBefore: 6, lAfter: 6, score: 0 });
    // No metrics: the run is never anyone's best.
    expect(summaryOf(runRow)).toEqual({ discarded: { reason: 'user', progress: 0.5 } });
    // Its one part was counted as 0: the segment still ends with its result (U-R29), which says so (flag 3 §7.7).
    expect(expectStep(run.c, 'result').exercise).toBe('pzmr');
    expect(resultView(run)).toMatchObject({ title: 'Длинная серия: простая реакция', verdict: null, flag: 'Одна часть была прервана и считается неудачной.' });
    await run.c.continueAfterResult();
    expect(expectStep(run.c, 'instruction').view.exercise).toBe('szmr');
  });

  it('tables and memory count an Esc after 30 % as 0 too', async () => {
    const t = await begin(planFree('schulte', 5), { repo: await calibratedRepo(stateWith('schulte', { lSaved: 6, lastTrainedAt: T0, lifetimeBlocks: 10 })) });
    t.c.ackInstruction();
    expect(await t.c.discardBlock('user', 0.5)).toEqual({ kind: 'counted', progress: 0.5, lBefore: 5, lAfter: 3, levelMoves: true });
    expect((await storedRows(t))[0]).toMatchObject({ module: 'schulte', flags: ['discarded'], score: 0 });

    const m = await begin(planFree('memory', 5), { repo: await calibratedRepo(stateWith('memory', { lSaved: 1, lastTrainedAt: T0, lifetimeBlocks: 10 })) });
    m.c.ackInstruction();
    expect(await m.c.discardBlock('user', 0.5)).toEqual({ kind: 'counted', progress: 0.5, lBefore: 0, lAfter: 0, levelMoves: false });
    expect((await storedRows(m))[0]).toMatchObject({ module: 'memory', flags: ['discarded'], score: 0, lBefore: 0, lAfter: 0 });
  });

  it('memory of 10 rows and partial scoring: Esc after 3 of 10 answers restarts for free, after 4 counts as s = 0 (F11, F13)', async () => {
    const repo = await calibratedRepo(stateWith('memory', { lSaved: 10, lastTrainedAt: T0, lifetimeBlocks: 10 }));
    const h = await begin(planFree('memory', 5), { repo });
    h.c.ackInstruction();
    expect(expectStep(h.c, 'memory_block').trials).toHaveLength(10);
    // The share its view reports: answered rows / rows.
    expect(await h.c.discardBlock('user', 3 / 10)).toEqual({ kind: 'restarted' });
    expect(await h.c.discardBlock('user', 4 / 10)).toEqual({ kind: 'counted', progress: 0.4, lBefore: 9, lAfter: 7, levelMoves: true });
    const [row] = await storedRows(h);
    expect(row).toMatchObject({ module: 'memory', flags: ['discarded'], score: 0, lBefore: 9, lAfter: 7 });
    expect(summaryOf(row)).toEqual({ discarded: { reason: 'user', progress: 0.4 }, restarts: [{ reason: 'user', progress: 0.3 }] });
    // The next block follows: the next mode, with its instruction.
    expect(expectStep(h.c, 'instruction').view).toMatchObject({ partLabel: 'Часть 2 из 4' });
    expect(expectStep(h.c, 'instruction').view.rule).toMatch(/^Клетки загораются/);
  });

  it('focus loss and drawing errors restart for free and are recorded', async () => {
    const h = await begin(planFree('pzmr', 1));
    h.c.ackInstruction();
    expect(await h.c.discardBlock('focus_lost', 0.9)).toEqual({ kind: 'restarted' });
    expect(await h.c.discardBlock('error', 0.6)).toEqual({ kind: 'restarted' });
    expect(h.c.discards).toEqual([
      { module: 'pzmr', reason: 'focus_lost' },
      { module: 'pzmr', reason: 'error' },
    ]);
    expect(await h.repo.listBlocks()).toEqual([]);
    await playReaction(h);
    const [row] = await storedRows(h);
    expect(row?.flags).toEqual(['calibration']);
    expect(summaryOf(row)['restarts']).toEqual([
      { reason: 'focus_lost', progress: 0.9 },
      { reason: 'error', progress: 0.6 },
    ]);
  });

  it('a counted Esc block moves the level, so the next block is not the first of the segment (T-R37)', async () => {
    const repo = await calibratedRepo(stateWith('pzmr', { lSaved: 6, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('pzmr', 1), { repo });
    h.c.ackInstruction();
    expect(await h.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted', lBefore: 5, lAfter: 3 });
    // s 14/15 ≥ 0.9 gets no first-block boost: g = 1.
    const next = await playReaction(h, missFirst);
    expect(next.lBefore).toBe(3);
    expect(next.lAfter - 3).toBeCloseTo((14 / 15 - 0.8) / 0.2, 9);
  });

  it('a counted Esc block is not the previous block of g = 2 (T-R10)', async () => {
    const repo = await calibratedRepo(stateWith('pzmr', { lSaved: 6, lastTrainedAt: T0, lifetimeBlocks: 3 }));
    const h = await begin(planFree('pzmr', 1), { repo });
    const first = await playReaction(h);
    expect(first.score).toBe(1);
    await afterPart(h);
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    expect(await h.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted', lBefore: first.lAfter, lAfter: first.lAfter - 2 });
    // The previous block of the module is the s = 1 one: s 14/15 gets g = 2.
    const third = await playReaction(h, missFirst);
    expect(third.lAfter - third.lBefore).toBeCloseTo((2 * (14 / 15 - 0.8)) / 0.2, 9);
  });

  it('a counted Esc block stays out of fatigue (T-R10)', async () => {
    // Two fast blocks and a slow one: with an s = 0 block after them the last two would look tired.
    let blockNo = 0;
    const slowThird: Respond = (spec, idx) => {
      if (idx === 0) blockNo++;
      const e = spec.expected;
      return blockNo === 3 && e.kind === 'press' ? { key: e.key, rtMs: 400 } : perfectPlayer(spec, idx);
    };
    const h = await begin({ kind: 'training', seed: 11, segments: [segment('szmr', 5 * MIN)] });
    for (let i = 0; i < 3; i++) {
      h.clock.advance(30_000);
      await playReaction(h, slowThird);
      await afterPart(h);
    }
    h.clock.advance(30_000);
    if (h.c.step.kind === 'instruction') h.c.ackInstruction();
    expect(await h.c.discardBlock('user', 0.5)).toMatchObject({ kind: 'counted' });
    // No fatigue question: the screen between parts is the rest.
    expectStep(h.c, 'rest');
  });

  it('a share outside [0, 1] or a step without a block is rejected', async () => {
    const h = await begin(planFree('pzmr', 1));
    await expect(h.c.discardBlock('user', 0)).rejects.toThrow(/expected a block step/);
    h.c.ackInstruction();
    const block = expectStep(h.c, 'reaction_block');
    for (const p of [-0.1, 1.01, Number.NaN]) await expect(h.c.discardBlock('user', p)).rejects.toThrow(RangeError);
    expect(h.c.step).toBe(block);
    expect(h.c.escAllowed).toBe(true);
  });
});

describe('SessionController — Esc in a diagnostic (F11)', () => {
  const NOTICE = 'Блок перезапущен. В диагностике это можно сделать один раз за задание.';

  it('the first Esc in a task restarts it with a notice', async () => {
    const h = await begin(planDiagnostic(1), { scale: 0.02 });
    h.c.ackInstruction();
    const first = expectStep(h.c, 'reaction_block');
    expect(h.c.escAllowed).toBe(true);
    // Whatever the share: a diagnostic never counts a block as 0.
    expect(await h.c.discardBlock('user', 0.8)).toEqual({ kind: 'restarted' });
    expect(h.c.step).toEqual({ kind: 'notice', module: 'pzmr', text: NOTICE });
    expect(h.c.escAllowed).toBe(false);
    expect(await h.repo.listBlocks()).toEqual([]);
    h.c.ackNotice();
    const again = expectStep(h.c, 'reaction_block');
    expect(again.specs).not.toEqual(first.specs);
    expect(h.c.escAllowed).toBe(false);
  });

  it('a second Esc in a diagnostic task is refused', async () => {
    const h = await begin(planDiagnostic(1), { scale: 0.02 });
    h.c.ackInstruction();
    await h.c.discardBlock('user', 0.1);
    h.c.ackNotice();
    const block = expectStep(h.c, 'reaction_block');
    expect(await h.c.discardBlock('user', 0.9)).toEqual({ kind: 'refused' });
    expect(h.c.step).toBe(block);
    expect(h.c.discards).toEqual([{ module: 'pzmr', reason: 'user' }]);
    expect(await h.repo.listBlocks()).toEqual([]);
  });

  it('focus loss in a diagnostic does not use up the restart', async () => {
    const h = await begin(planDiagnostic(1), { scale: 0.02 });
    h.c.ackInstruction();
    expect(await h.c.discardBlock('focus_lost', 0.5)).toEqual({ kind: 'restarted' });
    // No notice of its own: the session screen explains a focus loss.
    expectStep(h.c, 'reaction_block');
    expect(h.c.escAllowed).toBe(true);
    expect(await h.c.discardBlock('user', 0.2)).toEqual({ kind: 'restarted' });
    expect(h.c.escAllowed).toBe(false);
    h.c.ackNotice();
    await h.c.submitReaction(playTimeline(expectStep(h.c, 'reaction_block').specs, perfectPlayer));
    const [pzmrRow] = await h.repo.listBlocks();
    expect((JSON.parse(pzmrRow?.summaryJson ?? '{}') as { restarts: unknown }).restarts).toEqual([
      { reason: 'focus_lost', progress: 0.5 },
      { reason: 'user', progress: 0.2 },
    ]);
    await afterPart(h);
    // The next task has its own restart.
    expectStep(h.c, 'instruction');
    expect(h.c.escAllowed).toBe(true);
    await drive(h);
    const done = legacyOf(h);
    expect(done.diagnostic.restarts).toEqual({ pzmr: { user: 1, focus: 1 } });
    const [row] = await h.repo.listDiagnostics();
    expect(parseResults(row ?? { resultsJson: '' })?.restarts).toEqual({ pzmr: { user: 1, focus: 1 } });
  });

  it('each Горбов task has its own restart; drawing errors restart without a count', async () => {
    const plan: SessionPlan = { ...planDiagnostic(4), segments: [planDiagnostic(4).segments[4] as Segment] };
    const h = await begin(plan);
    h.c.ackInstruction();
    expect(await h.c.discardBlock('error', 0.5)).toEqual({ kind: 'restarted' });
    expect(await h.c.discardBlock('user', 0.5)).toEqual({ kind: 'restarted' });
    expect(expectStep(h.c, 'notice').module).toBe('gorbov');
    h.c.ackNotice();
    expect(await h.c.discardBlock('user', 0.5)).toEqual({ kind: 'refused' });
    await h.c.submitTable(perfectTableRun(expectStep(h.c, 'table_block')));
    await afterPart(h);
    h.c.ackInstruction();
    expect(h.c.escAllowed).toBe(true);
    expect(await h.c.discardBlock('user', 0.5)).toEqual({ kind: 'restarted' });
    h.c.ackNotice();
    await drive(h);
    expect(legacyOf(h).diagnostic.restarts).toEqual({ gorbov: { user: 2, focus: 0 } });
  });
});

// ---------- sets of «Счёт и логика» (task I2a2) ----------

/** A task skipped with Space: a wrong answer (§4.1). */
const skippedAnswer = (item: SetItem): TaskAnswer => ({ itemId: item.task.id, given: null, timeMs: 2000, reason: 'skipped' });
/** Right answers, except at the positions in `wrong` (skipped). */
const answersWith = (items: readonly SetItem[], wrong: readonly number[]): TaskAnswer[] =>
  items.map((i, k) => (wrong.includes(k) ? skippedAnswer(i) : (rightAnswers([i])[0] as TaskAnswer)));

/** A plan of the card «Счёт и логика»: one set of each exercise, of its size (§6.2). */
const logicPlan = (exercises: readonly LogicExerciseId[] = ['mental', 'numseries'], seed = 11): SessionPlan => ({
  kind: 'logic',
  seed,
  segments: exercises.map((e) => ({ module: e, purpose: 'logic', budgetMs: 0, items: SET_SIZE[e] })),
});

/** The rows of the sets this session stored, in order, with their tasks. */
async function storedSets(h: Pick<Harness, 'repo' | 'c'>): Promise<Array<{ row: BlockRow; items: LogicItemRow[] }>> {
  const [blocks, items] = await Promise.all([h.repo.listBlocks(), h.repo.listLogicItems()]);
  return blocks.filter((b) => b.sessionId === h.c.sessionId).map((row) => ({ row, items: items.filter((i) => i.blockId === row.id) }));
}

/** Records the writes of a set and fails the next `failures[op]` calls of an op. */
class SetRepo extends MemoryRepository {
  readonly calls: string[] = [];
  readonly failures: Partial<Record<'addBlock' | 'saveExerciseStates' | 'saveRatings', number>> = {};
  private check(op: 'addBlock' | 'saveExerciseStates' | 'saveRatings'): void {
    this.calls.push(op);
    const left = this.failures[op] ?? 0;
    if (left > 0) {
      this.failures[op] = left - 1;
      throw new Error(`${op}: disk I/O error`);
    }
  }
  override async addBlock(...a: Parameters<MemoryRepository['addBlock']>): Promise<void> {
    this.check('addBlock');
    await super.addBlock(...a);
  }
  override async saveExerciseStates(...a: Parameters<MemoryRepository['saveExerciseStates']>): Promise<void> {
    this.check('saveExerciseStates');
    await super.saveExerciseStates(...a);
  }
  override async saveRatings(...a: Parameters<MemoryRepository['saveRatings']>): Promise<void> {
    this.check('saveRatings');
    await super.saveRatings(...a);
  }
  override async saveModuleState(...a: Parameters<MemoryRepository['saveModuleState']>): Promise<void> {
    this.calls.push('saveModuleState');
    await super.saveModuleState(...a);
  }
  override async addDiagnostic(...a: Parameters<MemoryRepository['addDiagnostic']>): Promise<void> {
    this.calls.push('addDiagnostic');
    await super.addDiagnostic(...a);
  }
}

describe('SessionController — sets of «Счёт и логика» (§11.4, task I2a2)', () => {
  beforeEach(() => {
    setActiveBanks(FIXTURE_BANKS);
  });
  afterEach(() => {
    setActiveBanks(null);
  });

  /** Answers the set on screen (right answers unless `answers` says otherwise), a minute later. */
  async function playSet(h: Harness, answers: (items: readonly SetItem[]) => TaskAnswer[] = rightAnswers): Promise<StepOf<'task_set'>> {
    const s = expectStep(h.c, 'task_set');
    h.clock.advance(MIN);
    await h.c.submitTaskSet(answers(s.items));
    return s;
  }

  it('the card «Счёт и логика»: the rule, the set and its result for each exercise, then the end of the card (§11.4)', async () => {
    const h = await begin(logicPlan(['mental', 'numseries']));
    const rule = expectStep(h.c, 'instruction').view;
    expect(rule).toMatchObject({ exercise: 'mental', world: 'paper', partLabel: null, partsLine: '20 заданий' });
    h.c.ackInstruction();
    const set = expectStep(h.c, 'task_set');
    expect(set).toMatchObject({ exercise: 'mental', from: 1, of: 20 });
    expect(set.items).toHaveLength(20);
    expect(await drive(h)).toEqual(['task_set:mental', 'result:mental', 'instruction:numseries', 'task_set:numseries', 'result:numseries', 'done:card']);
    const { view } = expectStep(h.c, 'done');
    expect(view.kind === 'card' && view.view.rows.map((r) => r.name)).toEqual(['Устный счёт', 'Числовые ряды']);
    expect((await h.repo.listSessions())[0]).toMatchObject({ kind: 'logic' });
  });

  it('the end of a continued card counts the minutes of every session of the card today, as its rows do (§7.9, U-R41, U-R52)', async () => {
    const repo = new MemoryRepository();
    const clock = new Clock();
    // Before the break: «Устный счёт» stored 6 minutes after the start, its result, the next rule — then the window is
    // closed: the session has no end, its last record is the time its tasks were stored.
    const first = await begin(logicPlan(['mental', 'words']), { repo, clock });
    first.c.ackInstruction();
    clock.advance(6 * MIN);
    await first.c.submitTaskSet(rightAnswers(expectStep(first.c, 'task_set').items));
    await first.c.continueAfterResult();
    expect(label(first.c.step)).toBe('instruction:words');
    expect((await repo.listSessions())[0]?.endedAt).toBeNull();
    // An hour later «Продолжить»: the rest of the card, 4 minutes from its start to its end.
    clock.advance(60 * MIN);
    const rest = await begin(logicPlan(['words'], 12), { repo, clock });
    rest.c.ackInstruction();
    clock.advance(4 * MIN);
    await rest.c.submitTaskSet(rightAnswers(expectStep(rest.c, 'task_set').items));
    await rest.c.continueAfterResult();
    const { view } = expectStep(rest.c, 'done');
    if (view.kind !== 'card') throw new Error(`expected the end of a card, got ${view.kind}`);
    expect(view.view.rows.map((r) => r.name)).toEqual(['Устный счёт', 'Слова']);
    expect(view.view.title).toBe('Готово · 10 минут');
  });

  it('a set from «Упражнения» (free): the rule, the set, its result with «Готово», then the end without a card (§4.7)', async () => {
    const h = await begin(planFreeSet('percent', 7));
    expect(label(h.c.step)).toBe('instruction:percent');
    h.c.ackInstruction();
    await playSet(h);
    expect(expectStep(h.c, 'result')).toMatchObject({ exercise: 'percent', last: true });
    await h.c.continueAfterResult();
    expect(expectStep(h.c, 'done').view).toEqual({ kind: 'none' });
    expect((await h.repo.listSessions())[0]).toMatchObject({ kind: 'free' });
  });

  it('one write per set: one addBlock with its tasks, then the exercise cache in the same queue (number series: the ratings); no module state, no check row', async () => {
    const repo = new SetRepo();
    const h = await begin(logicPlan(['mental', 'numseries']), { repo });
    h.c.ackInstruction();
    const mental = await playSet(h, (items) => answersWith(items, [2, 7]));
    expect(repo.calls).toEqual(['addBlock', 'saveExerciseStates']);
    await h.c.continueAfterResult();
    h.c.ackInstruction();
    await playSet(h);
    expect(repo.calls).toEqual(['addBlock', 'saveExerciseStates', 'addBlock', 'saveExerciseStates', 'saveRatings']);
    await h.c.continueAfterResult();
    expect(expectStep(h.c, 'done').view.kind).toBe('card');
    expect(repo.calls.filter((c) => c === 'saveModuleState' || c === 'addDiagnostic')).toEqual([]);
    expect(await repo.listDiagnostics()).toEqual([]);

    const [first, second] = await storedSets(h);
    if (first === undefined || second === undefined) throw new Error('two sets stored');
    expect(first.row).toMatchObject({ module: 'mental', lBefore: 0, lAfter: 0, score: 18 / 20, flags: [] });
    expect(second.row).toMatchObject({ module: 'numseries', lBefore: 0, lAfter: 0, score: 1, flags: [] });
    // The rows of the tasks as setRows makes them, and the JSON of §10.3.
    expect(first.items.map((i) => [i.family, i.seed, i.correct])).toEqual(mental.items.map((it, k) => [it.task.pattern, it.task.seed, k !== 2 && k !== 7]));
    expect(first.items.every((i) => i.answerText !== null && i.dEff !== null)).toBe(true);
    // A new «Устный счёт» (0.5.1): its start rating, target 700, pace PACE_MIN.
    const start = defaultExerciseState('mental').rating;
    expect(JSON.parse(first.row.paramsJson)).toEqual({ exercise: 'mental', items: 20, structTarget: structTargetFor(start, PACE_MIN, EXERCISE_D_RANGE.mental), pace: PACE_MIN, limits: mental.items.map((i) => i.timeLimitMs) });
    expect(structTargetFor(start, PACE_MIN, EXERCISE_D_RANGE.mental)).toBeCloseTo(700, 9);
    expect(JSON.parse(first.row.summaryJson)).toMatchObject({ correct: 18, total: 20, timeouts: 0, skipped: 2, ratingBefore: start, paceBefore: PACE_MIN });
    // The caches are those of applySet over the stored rows (§4.9).
    const after = applySet(defaultExerciseState('mental'), new Map(), { blockId: first.row.id, exercise: 'mental', startedAt: first.row.startedAt }, setDeriveItems(first.row.id, 'mental', first.items));
    expect((await repo.getExerciseStates()).mental).toEqual(after.state);
    const series = applySet(defaultExerciseState('numseries'), new Map(), { blockId: second.row.id, exercise: 'numseries', startedAt: second.row.startedAt }, setDeriveItems(second.row.id, 'numseries', second.items));
    expect((await repo.getExerciseStates()).numseries).toEqual(series.state);
    expect(await repo.getRatings()).toEqual(series.seriesRatings);
    // Nothing of the eleven modules moved.
    expect(await repo.getModuleStates()).toEqual(await new MemoryRepository().getModuleStates());
  });

  it('a set from «Упражнения» moves the rating and the pace of its exercise (§4.7): ten successes after nine raise the pace', async () => {
    const repo = new MemoryRepository();
    const before: ExerciseState = { ...defaultExerciseState('percent'), rating: 1500, n: 40, pace: 0, paceWindow: Array<boolean>(9).fill(true), sets: 4 };
    await repo.saveExerciseStates({ ...(await repo.getExerciseStates()), percent: before });
    const h = await begin(planFreeSet('percent', 3), { repo });
    h.c.ackInstruction();
    const set = await playSet(h);
    // Rating 1500, pace 0: the tasks ask for D 1309 and take their whole time.
    expect(set.items.every((i) => i.timeLimitMs === taskLimitMs(i.task.baseLimitMs, 0))).toBe(true);
    const [stored] = await storedSets(h);
    if (stored === undefined) throw new Error('the set is stored');
    const state = (await repo.getExerciseStates()).percent;
    expect(state.pace).toBe(1);
    expect(state.rating).toBeGreaterThan(1500);
    expect(state).toMatchObject({ n: 50, sets: 5, lastTrainedAt: stored.row.startedAt, paceWindow: [] });
    expect(JSON.parse(stored.row.summaryJson)).toMatchObject({ ratingBefore: 1500, ratingAfter: state.rating, paceBefore: 0, paceAfter: 1 });
  });

  it('the set on screen is buildSet of the session: its size, the cache, the history, the flagged tasks and the seed of the session (§4.4)', async () => {
    const repo = new MemoryRepository();
    const flaggedItems: FlaggedItem[] = [1, 2, 3, 4, 5, 6].map((seed) => ({ pattern: 'v_antonym', seed, targetD: 900, given: null, at: T0, appVersion: '0.4.0' }));
    const h = await begin(planFreeSet('words', 5), { repo, flaggedItems });
    h.c.ackInstruction();
    const set = expectStep(h.c, 'task_set');
    const ctx: SetContext = {
      exercise: 'words',
      size: SET_SIZE.words,
      state: defaultExerciseState('words'),
      ratings: new Map(),
      history: [],
      sessionKinds: new Map(),
      lessonsSeen: new Set(),
      flagged: flaggedItems,
      today: localDayNumber(h.clock.now().toISOString()),
      blockSeed: setBlockSeed(5, h.c.sessionId, 0, 0, 0),
      shown: [],
    };
    expect(set.items).toEqual(buildSet(ctx).items);
    // A flagged record never enters a set while others are left (U-R32).
    expect(set.items.filter((i) => i.task.pattern === 'v_antonym' && i.task.seed <= 6)).toEqual([]);
    // Under the e2e scale the set is scaledCount of its size.
    const scaled = await begin(planFreeSet('words', 5), { scale: 0.3 });
    scaled.c.ackInstruction();
    expect(expectStep(scaled.c, 'task_set')).toMatchObject({ from: 1, of: 5 });
    expect(expectStep(scaled.c, 'task_set').items).toHaveLength(5);
  });

  it('no screen shows a lesson in 0.4.0, so every lesson counts as seen: a set at rating 1300 is not narrowed by «two new lessons a set» (U-R38, U-R52)', async () => {
    const lessons = (items: readonly SetItem[]): number => new Set(items.flatMap((i) => definitionOf(i.task.pattern)?.lesson ?? [])).size;
    let narrower = 0;
    for (const exercise of ['written', 'percent', 'problems'] as const) {
      for (let seed = 1; seed <= 8; seed++) {
        const repo = new MemoryRepository();
        const state: ExerciseState = { ...defaultExerciseState(exercise), rating: 1300 };
        await repo.saveExerciseStates({ ...(await repo.getExerciseStates()), [exercise]: state });
        // No lessonsSeen: the settings of 0.4.0 never hold one.
        const h = await begin(planFreeSet(exercise, seed), { repo });
        h.c.ackInstruction();
        const set = expectStep(h.c, 'task_set');
        const ctx = (seen: ReadonlySet<LessonId>): SetContext => ({
          exercise,
          size: SET_SIZE[exercise],
          state,
          ratings: new Map(),
          history: [],
          sessionKinds: new Map(),
          lessonsSeen: seen,
          flagged: [],
          today: localDayNumber(h.clock.now().toISOString()),
          blockSeed: setBlockSeed(seed, h.c.sessionId, 0, 0, 0),
          shown: [],
        });
        expect(set.items, `${exercise}, seed ${String(seed)}`).toEqual(buildSet(ctx(new Set(LESSON_IDS))).items);
        // With no lesson seen the rule would have held the set to two lessons.
        const unseen = buildSet(ctx(new Set())).items;
        expect(lessons(unseen)).toBeLessThanOrEqual(2);
        if (lessons(set.items) > 2) narrower++;
      }
    }
    expect(narrower).toBeGreaterThan(0);
  });

  it('two sessions with one plan seed never share a set, on one day or on two: the seed is the session\'s own (U-R36 b)', async () => {
    const firstSet = async (clock: Clock): Promise<string[]> => {
      const h = await begin(planFreeSet('mental', 9), { clock });
      h.c.ackInstruction();
      return expectStep(h.c, 'task_set').items.map((i) => `${i.task.pattern}:${String(i.task.seed)}`);
    };
    const a = await firstSet(new Clock());
    const b = await firstSet(new Clock());
    const c = await firstSet(new Clock(new Date(new Date(T0).getTime() + DAY).toISOString()));
    expect(a.filter((t) => b.includes(t) || c.includes(t))).toEqual([]);
    expect(b.filter((t) => c.includes(t))).toEqual([]);
  });

  it('a mistake of yesterday comes back first in today\'s set, as review 1 (§4.6)', async () => {
    const repo = new MemoryRepository();
    const yesterday = new Date(new Date(T0).getTime() - DAY).toISOString();
    await repo.createSession(session('y', yesterday, { kind: 'logic', appVersion: '0.4.0', endedAt: yesterday }));
    await repo.addBlock(block('yb', 'y', yesterday, { module: 'mental', lBefore: 0, lAfter: 0, score: 0, paramsJson: '{}', summaryJson: '{}' }), [], [
      item('yi', 'yb', yesterday, { family: 'm_mul', seed: 5, difficulty: 900, answer: 0, given: null, correct: false, answerText: '42', givenText: '24', dEff: 900, timeLimitMs: 20_000 }),
    ]);
    await rebuildCaches(repo);
    const h = await begin(logicPlan(['mental']), { repo });
    h.c.ackInstruction();
    const set = expectStep(h.c, 'task_set');
    expect(set.items[0]).toMatchObject({ review: 1, task: { pattern: 'm_mul' } });
    expect(set.items.slice(1).every((i) => i.review === null)).toBe(true);
    await playSet(h);
    const [stored] = await storedSets(h);
    expect(stored?.items[0]).toMatchObject({ family: 'm_mul', reviewStage: 1, correct: true });
  });

  it('Esc before any task is solved: nothing is stored, the set starts again with new tasks (§8.7)', async () => {
    const repo = new SetRepo();
    const h = await begin(logicPlan(['mental']), { repo });
    h.c.ackInstruction();
    const first = expectStep(h.c, 'task_set');
    expect(await h.c.discardBlock('user', 0, [])).toEqual<DiscardOutcome>({ kind: 'set_restarted' });
    const again = expectStep(h.c, 'task_set');
    expect(again).toMatchObject({ from: 1, of: 20 });
    expect(again.items).toHaveLength(20);
    expect(again.items.map((i) => i.task.id)).not.toContain(first.items[0]?.task.id);
    expect(repo.calls).toEqual([]);
    expect(await repo.listBlocks()).toEqual([]);
    await playSet(h);
    expect((await storedSets(h)).map((s) => s.items.length)).toEqual([20]);
  });

  it('Esc with solved tasks: they are stored as an ordinary block, the segment goes on with the rest in a new block; the task on screen is dropped, no penalty (§8.7, decision 31)', async () => {
    const h = await begin(logicPlan(['mental']));
    h.c.ackInstruction();
    const first = expectStep(h.c, 'task_set');
    h.clock.advance(MIN);
    const solved = answersWith(first.items.slice(0, 3), [1]);
    expect(await h.c.discardBlock('user', 0.15, solved)).toEqual<DiscardOutcome>({ kind: 'set_saved', solved: 3, left: 17 });
    // The solved tasks, stored as a set block of their own: no flag, no penalty for the rest.
    const [part] = await storedSets(h);
    if (part === undefined) throw new Error('the solved tasks are stored');
    expect(part.row).toMatchObject({ module: 'mental', score: 2 / 3, flags: [] });
    expect(part.items.map((i) => i.seed)).toEqual(first.items.slice(0, 3).map((i) => i.task.seed));
    const after = applySet(defaultExerciseState('mental'), new Map(), { blockId: part.row.id, exercise: 'mental', startedAt: part.row.startedAt }, setDeriveItems(part.row.id, 'mental', part.items));
    expect((await h.repo.getExerciseStates()).mental).toEqual(after.state);
    // Straight on (after the pause) with the remaining tasks, numbered on; the task on screen never comes back.
    const rest = expectStep(h.c, 'task_set');
    expect(rest).toMatchObject({ exercise: 'mental', from: 4, of: 20 });
    expect(rest.items).toHaveLength(17);
    expect(rest.items.map((i) => i.task.id)).not.toContain(first.items[3]?.task.id);
    // A second Esc before a task: the rest starts again; a third after five: five more stored.
    expect(await h.c.discardBlock('user', 0, [])).toEqual<DiscardOutcome>({ kind: 'set_restarted' });
    const again = expectStep(h.c, 'task_set');
    expect(again).toMatchObject({ from: 4, of: 20 });
    expect(await h.c.discardBlock('user', 0.3, answersWith(again.items.slice(0, 5), [4]))).toEqual<DiscardOutcome>({ kind: 'set_saved', solved: 5, left: 12 });
    expect(expectStep(h.c, 'task_set')).toMatchObject({ from: 9, of: 20 });
    await playSet(h);
    // The segment played blocks until its 20 tasks were stored, and has one result with the mistakes of every block.
    const sets = await storedSets(h);
    expect(sets.map((s) => s.items.length)).toEqual([3, 5, 12]);
    expect(sets.every((s) => s.row.flags.length === 0)).toBe(true);
    const result = expectStep(h.c, 'result');
    expect(result.view.mistakes).toHaveLength(2);
    expect(result.view.keyLine).toContain('18');
    await h.c.continueAfterResult();
    expect(expectStep(h.c, 'done').view.kind).toBe('card');
  });

  it('the result of a set is the one Home and «Результаты» show (rule 6 of §7.12), with the mistakes of its tasks (U-R35)', async () => {
    const h = await begin(logicPlan(['numseries']));
    h.c.ackInstruction();
    await playSet(h, (items) => answersWith(items, [0, 4]));
    const { view } = expectStep(h.c, 'result');
    const [blocks, sessions] = await Promise.all([h.repo.listBlocks(), h.repo.listSessions()]);
    const [outcome] = sessionOutcomes(blocks, sessions, [h.c.sessionId]);
    if (outcome === undefined) throw new Error('one result');
    expect({ ...view, mistakes: [] }).toEqual(resultCard(outcome, h.clock.now()));
    expect(view.mistakes).toHaveLength(2);
  });

  it('a failed write of the set or of the cache: the save error of 0.3.0, a retry goes on to the result; a skipped set leaves no trace', async () => {
    const repo = new SetRepo();
    const h = await begin(logicPlan(['mental', 'numseries']), { repo });
    h.c.ackInstruction();
    repo.failures.addBlock = 3;
    await playSet(h);
    expect(expectStep(h.c, 'save_error')).toMatchObject({ what: 'block', canAbandon: true });
    await h.c.retrySave();
    expect(expectStep(h.c, 'result').exercise).toBe('mental');
    await h.c.continueAfterResult();
    h.c.ackInstruction();
    repo.failures.saveRatings = 3;
    await playSet(h);
    expect(expectStep(h.c, 'save_error')).toMatchObject({ what: 'block_cache', canAbandon: true });
    await h.c.retrySave();
    expect(expectStep(h.c, 'result').exercise).toBe('numseries');
    expect((await storedSets(h)).map((s) => s.row.module)).toEqual(['mental', 'numseries']);

    // A block that never reached the database: its tasks count as played, the segment ends without a result.
    const skip = await begin(logicPlan(['mental', 'numseries']), { repo });
    skip.c.ackInstruction();
    repo.failures.addBlock = 3;
    await playSet(skip);
    expect(expectStep(skip.c, 'save_error').what).toBe('block');
    await skip.c.abandonPending();
    expect(label(skip.c.step)).toBe('instruction:numseries');
    expect(await storedSets(skip)).toEqual([]);
    // The cache of the session is untouched by the set given up on.
    skip.c.ackInstruction();
    await playSet(skip);
    expect((await repo.getExerciseStates()).mental.sets).toBe(1);
  });

  it('after sets, Esc and a second session the exercise cache equals what rebuildCaches makes of the history (§10.7)', async () => {
    const repo = new MemoryRepository();
    const clock = new Clock();
    const h = await begin(logicPlan(['mental', 'numseries', 'percent']), { repo, clock });
    h.c.ackInstruction();
    const first = expectStep(h.c, 'task_set');
    clock.advance(MIN);
    await h.c.discardBlock('user', 0.2, answersWith(first.items.slice(0, 4), [0]));
    await playSet(h, (items) => answersWith(items, [3, 9]));
    await h.c.continueAfterResult();
    h.c.ackInstruction();
    await playSet(h, (items) => answersWith(items, [1]));
    await h.c.continueAfterResult();
    h.c.ackInstruction();
    await playSet(h, (items) => answersWith(items, [2, 5, 6]));
    await h.c.continueAfterResult();
    clock.advance(DAY);
    const next = await begin(planFreeSet('numseries', 12), { repo, clock });
    next.c.ackInstruction();
    await playSet(next, (items) => answersWith(items, [7]));
    const states = await repo.getExerciseStates();
    const ratings = await repo.getRatings();
    expect(states.mental.sets + states.numseries.sets + states.percent.sets).toBe(5);
    await rebuildCaches(repo);
    expect(await repo.getExerciseStates()).toEqual(states);
    expect(await repo.getRatings()).toEqual(ratings);
  });

  describe('Esc in a set of bank tasks: the task on screen is not shown again in the session (§8.7, fix round 1)', () => {
    /** A mistake of yesterday on the antonym record 3 (a «Слова» review due today), the caches rebuilt. */
    async function withReview(): Promise<MemoryRepository> {
      const repo = new MemoryRepository();
      const yesterday = new Date(new Date(T0).getTime() - DAY).toISOString();
      await repo.createSession(session('y', yesterday, { kind: 'logic', appVersion: '0.4.0', endedAt: yesterday }));
      await repo.addBlock(block('yb', 'y', yesterday, { module: 'words', lBefore: 0, lAfter: 0, score: 0, paramsJson: '{}', summaryJson: '{}' }), [], [
        item('yi', 'yb', yesterday, { family: 'v_antonym', seed: 3, difficulty: 900, answer: 0, given: null, correct: false, answerText: '#1', givenText: '#2', dEff: 900, timeLimitMs: 20_000 }),
      ]);
      await rebuildCaches(repo);
      return repo;
    }
    const key = (i: SetItem): string => `${i.task.pattern}:${String(i.task.seed)}`;

    it('a review dropped before any answer: the set starts again without its record; the chain is due in a later session', async () => {
      const repo = await withReview();
      const clock = new Clock();
      const h = await begin(logicPlan(['words'], 3), { repo, clock });
      h.c.ackInstruction();
      const first = expectStep(h.c, 'task_set');
      expect(first.items[0]).toMatchObject({ review: 1, task: { pattern: 'v_antonym', seed: 3 } });
      expect(await h.c.discardBlock('user', 0, [])).toEqual<DiscardOutcome>({ kind: 'set_restarted' });
      const again = expectStep(h.c, 'task_set');
      expect(again.items).toHaveLength(SET_SIZE.words);
      expect(again.items.map(key)).not.toContain('v_antonym:3');
      expect(again.items.every((i) => i.review === null)).toBe(true);
      await playSet(h);
      await h.c.continueAfterResult();
      // The chain was neither answered nor closed: the next session of the day opens with it again.
      clock.advance(60 * MIN);
      const later = await begin(logicPlan(['words'], 4), { repo, clock });
      later.c.ackInstruction();
      expect(expectStep(later.c, 'task_set').items[0]).toMatchObject({ review: 1, task: { pattern: 'v_antonym', seed: 3 } });
    });

    it('a record dropped after answers: the rest of the segment comes without it, the solved ones are stored', async () => {
      const h = await begin(logicPlan(['words'], 3), { repo: await withReview() });
      h.c.ackInstruction();
      const first = expectStep(h.c, 'task_set');
      const dropped = first.items[2];
      if (dropped === undefined) throw new Error('a set of words');
      expect(await h.c.discardBlock('user', 0.1, rightAnswers(first.items.slice(0, 2)))).toEqual<DiscardOutcome>({ kind: 'set_saved', solved: 2, left: SET_SIZE.words - 2 });
      const rest = expectStep(h.c, 'task_set');
      expect(rest).toMatchObject({ from: 3, of: SET_SIZE.words });
      expect(rest.items).toHaveLength(SET_SIZE.words - 2);
      expect(rest.items.map(key)).not.toContain(key(dropped));
      await playSet(h);
      expect((await storedSets(h)).map((s) => s.items.length)).toEqual([2, SET_SIZE.words - 2]);
    });

    it('a dropped record is left out even when its kind has nothing else to draw: the set falls back and never breaks (L-R35)', async () => {
      const h = await begin(planFreeSet('words', 5));
      h.c.ackInstruction();
      // Drop one task after another: every antonym record of the small bank ends up dropped, and the set still fills.
      for (let k = 0; k < 12; k++) {
        const s = expectStep(h.c, 'task_set');
        expect(s.items).toHaveLength(SET_SIZE.words);
        expect(await h.c.discardBlock('user', 0, [])).toEqual<DiscardOutcome>({ kind: 'set_restarted' });
      }
      expect(expectStep(h.c, 'task_set').items).toHaveLength(SET_SIZE.words);
    });

    it('Esc with every task answered stores them and goes to the result: nothing is left to promise (§8.7)', async () => {
      const h = await begin(planFreeSet('words', 5));
      h.c.ackInstruction();
      const s = expectStep(h.c, 'task_set');
      expect(await h.c.discardBlock('user', 1, rightAnswers(s.items))).toEqual<DiscardOutcome>({ kind: 'set_saved', solved: SET_SIZE.words, left: 0 });
      expect(expectStep(h.c, 'result').exercise).toBe('words');
    });
  });

  it('a long answer is stored cut to 32 characters, judged wrong on its full text; the set is written at the first try (U-R44 a)', async () => {
    const repo = new SetRepo();
    const h = await begin(logicPlan(['mental', 'words']), { repo });
    h.c.ackInstruction();
    await playSet(h, (items) => rightAnswers(items).map((a, k) => (k === 0 ? { ...a, given: '1'.repeat(33) } : a)));
    expect(label(h.c.step)).toBe('result:mental');
    await h.c.continueAfterResult();
    h.c.ackInstruction();
    await playSet(h, (items) => rightAnswers(items).map((a, k) => (k === 1 ? { ...a, given: ` ${'х'.repeat(40)} ` } : a)));
    expect(label(h.c.step)).toBe('result:words');
    expect(repo.calls).toEqual(['addBlock', 'saveExerciseStates', 'addBlock', 'saveExerciseStates']);
    const [mental, words] = await storedSets(h);
    expect([mental?.items[0]?.givenText, mental?.items[0]?.correct]).toEqual(['1'.repeat(32), false]);
    expect([words?.items[1]?.givenText, words?.items[1]?.correct]).toEqual(['х'.repeat(32), false]);
    expect(mental?.row.score).toBe(19 / 20);
  });

  it('times a screen cannot have measured are repaired, with one line in the error log per answer list (U-R44 a)', async () => {
    const repo = new SetRepo();
    const h = await begin(logicPlan(['mental']), { repo });
    h.c.ackInstruction();
    const s = await playSet(h, (items) =>
      rightAnswers(items).map((a, k) => {
        const limit = (items[k] as SetItem).timeLimitMs;
        return k === 0 ? { ...a, timeMs: Number.NaN } : k === 1 ? { ...a, timeMs: -5 } : k === 2 ? { ...a, timeMs: Number.NEGATIVE_INFINITY } : k === 3 ? { ...a, timeMs: limit + 500 } : a;
      }),
    );
    expect(repo.calls).toEqual(['addBlock', 'saveExerciseStates']);
    const [set] = await storedSets(h);
    expect(set?.items.slice(0, 5).map((r) => r.timeMs)).toEqual([0, 0, 0, (s.items[3] as SetItem).timeLimitMs, 4000]);
    const log = (await repo.listLog(10)).filter((l) => l.message === 'session: answers repaired');
    expect(log).toHaveLength(1);
    expect(log[0]?.detail).toContain((s.items[0] as SetItem).task.id);
  });

  it('Esc with answers: their times are repaired the same way before they are stored (U-R44 a)', async () => {
    const repo = new SetRepo();
    const h = await begin(logicPlan(['mental']), { repo });
    h.c.ackInstruction();
    const first = expectStep(h.c, 'task_set');
    const solved = rightAnswers(first.items.slice(0, 2)).map((a, k) => (k === 0 ? { ...a, timeMs: Number.NaN } : a));
    expect(await h.c.discardBlock('user', 0.1, solved)).toMatchObject({ kind: 'set_saved', solved: 2 });
    const [set] = await storedSets(h);
    expect(set?.items.map((r) => r.timeMs)).toEqual([0, 4000]);
    expect((await repo.listLog(10)).filter((l) => l.message === 'session: answers repaired')).toHaveLength(1);
  });

  it('a set of no exercise of «Счёт и логика» and a logic session with no set are refused; «Как на тесте» only in its own session', async () => {
    const repo = new MemoryRepository();
    await expect(begin({ kind: 'logic', seed: 1, segments: [{ module: 'mock', purpose: 'mock', budgetMs: 0 }] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ kind: 'logic', seed: 1, segments: [{ module: 'pzmr', purpose: 'logic', budgetMs: 0, items: 10 }] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ kind: 'logic', seed: 1, segments: [segment('pzmr', 1)] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ kind: 'free', seed: 1, segments: [{ module: 'mental', purpose: 'free', budgetMs: 0, runs: 1 }] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ kind: 'training', seed: 1, segments: [{ module: 'mock', purpose: 'mock', budgetMs: 0, items: 50 }] }, { repo })).rejects.toThrow(RangeError);
    expect(await repo.listSessions()).toEqual([]);
  });
});

describe('SessionController — a set resumed after Esc plays exactly its rest (ruling U-R47 b)', () => {
  beforeEach(() => {
    setActiveBanks(FIXTURE_BANKS);
  });
  afterEach(() => {
    setActiveBanks(null);
  });

  for (const left of [1, 2]) {
    it(`${String(left)} of the tasks of «Счёт на бумаге» left: the rule names them, the set holds them, and only they are stored`, async () => {
      // «Сегодня» plans the rest of a set left by Esc as a segment of the tasks left (§6.6).
      const h = await begin({ kind: 'logic', seed: 3, segments: [{ module: 'written', purpose: 'logic', budgetMs: 0, items: left }] });
      expect(expectStep(h.c, 'instruction').view.partsLine).toBe(left === 1 ? '1 задание' : '2 задания');
      h.c.ackInstruction();
      const set = expectStep(h.c, 'task_set');
      expect(set).toMatchObject({ exercise: 'written', from: 1, of: left });
      expect(set.items).toHaveLength(left);
      h.clock.advance(MIN);
      await h.c.submitTaskSet(rightAnswers(set.items));
      expect((await storedSets(h)).map((s) => s.items.length)).toEqual([left]);
    });
  }

  it('under the e2e scale a rest of 2 is still 2, and a full set keeps the floor of 3', async () => {
    const rest = await begin({ kind: 'logic', seed: 3, segments: [{ module: 'written', purpose: 'logic', budgetMs: 0, items: 2 }] }, { scale: 0.02 });
    rest.c.ackInstruction();
    expect(expectStep(rest.c, 'task_set').items).toHaveLength(2);
    const full = await begin(logicPlan(['written']), { scale: 0.02 });
    full.c.ackInstruction();
    expect(expectStep(full.c, 'task_set').items).toHaveLength(3);
  });
});

describe('SessionController — «Как на тесте» (§5.2–§5.6, §11.4, task I5a)', () => {
  beforeEach(() => {
    setActiveBanks(FIXTURE_BANKS);
  });
  afterEach(() => {
    setActiveBanks(null);
  });

  /** Records every write of a session, and fails the next `failAdd` addBlock calls. */
  class MockLog extends MemoryRepository {
    readonly writes: string[] = [];
    failAdd = 0;
    override async createSession(...a: Parameters<MemoryRepository['createSession']>): Promise<void> {
      this.writes.push('createSession');
      await super.createSession(...a);
    }
    override async addBlock(...a: Parameters<MemoryRepository['addBlock']>): Promise<void> {
      this.writes.push('addBlock');
      if (this.failAdd > 0) {
        this.failAdd--;
        throw new Error('addBlock: disk I/O error');
      }
      await super.addBlock(...a);
    }
    override async finishSession(...a: Parameters<MemoryRepository['finishSession']>): Promise<void> {
      this.writes.push('finishSession');
      await super.finishSession(...a);
    }
    override async addDiagnostic(...a: Parameters<MemoryRepository['addDiagnostic']>): Promise<void> {
      this.writes.push('addDiagnostic');
      await super.addDiagnostic(...a);
    }
    override async saveModuleState(...a: Parameters<MemoryRepository['saveModuleState']>): Promise<void> {
      this.writes.push('saveModuleState');
      await super.saveModuleState(...a);
    }
    override async saveRatings(...a: Parameters<MemoryRepository['saveRatings']>): Promise<void> {
      this.writes.push('saveRatings');
      await super.saveRatings(...a);
    }
    override async saveExerciseStates(...a: Parameters<MemoryRepository['saveExerciseStates']>): Promise<void> {
      this.writes.push('saveExerciseStates');
      await super.saveExerciseStates(...a);
    }
    override async addWellbeing(...a: Parameters<MemoryRepository['addWellbeing']>): Promise<void> {
      this.writes.push('addWellbeing');
      await super.addWellbeing(...a);
    }
    override async saveSettings(...a: Parameters<MemoryRepository['saveSettings']>): Promise<void> {
      this.writes.push('saveSettings');
      await super.saveSettings(...a);
    }
    override async appendLog(...a: Parameters<MemoryRepository['appendLog']>): Promise<void> {
      this.writes.push('appendLog');
      await super.appendLog(...a);
    }
  }

  const NO_SHOWN = (): ReadonlyMap<number, string> => new Map();
  /** 27 right, 13 wrong, the last 10 without an answer. */
  const KINDS = (i: number): MockKind => (i < 27 ? 'right' : i < 40 ? 'wrong' : 'none');

  /** Plays the test on screen: `kinds` answers, `usedMs` on the clock. */
  async function playMock(h: Harness, kinds: (i: number) => MockKind = KINDS, usedMs = 12 * MIN): Promise<StepOf<'mock_block'>> {
    const s = expectStep(h.c, 'mock_block');
    h.clock.advance(usedMs);
    await h.c.submitMock(mockAnswers(s.items, kinds), usedMs);
    return s;
  }

  /** A repository with caches a test must leave alone: a module level, a series rating and an exercise state. */
  async function withCaches(repo: MemoryRepository): Promise<void> {
    const modules = await repo.getModuleStates();
    await repo.saveModuleState({ ...modules.szmr, lSaved: 7, lifetimeBlocks: 12 });
    await repo.saveRatings(new Map([['arith', { rating: 1130, n: 9 }]]));
    await repo.saveExerciseStates({ ...(await repo.getExerciseStates()), words: { ...defaultExerciseState('words'), rating: 1210, n: 30, sets: 3 } });
  }

  it('the flow: mock_block → mock_result → done without a card (§11.4); the session row is of kind mock, phase none', async () => {
    const h = await begin(planMock(0));
    expect(label(h.c.step)).toBe('mock_block');
    await playMock(h);
    expect(label(h.c.step)).toBe('mock_result');
    h.clock.advance(MIN);
    await h.c.continueAfterMockResult();
    expect(expectStep(h.c, 'done')).toEqual({ kind: 'done', sessionId: h.c.sessionId, view: { kind: 'none' } });
    expect(await h.repo.listSessions()).toEqual([expect.objectContaining({ id: h.c.sessionId, kind: 'mock', phase: 'none', endedAt: h.clock.now().toISOString() })]);
  });

  it('the tasks: buildMock(hashString(«mock:» + k), lastShown of every stored task, the flagged tasks, the places of the scale); k — the tests started plus 1', async () => {
    const repo = new MemoryRepository();
    // Two tests started before (one of them left), and a set that showed antonym records 1 and 2.
    await repo.addSessions([session('m1', '2026-10-01T09:00:00', { kind: 'mock', phase: 'none' }), session('m2', '2026-10-08T09:00:00', { kind: 'mock', phase: 'none' }), session('l1', '2026-10-10T09:00:00', { kind: 'logic' })]);
    await repo.addBlock(block('b1', 'l1', '2026-10-10T09:00:00', { module: 'words', lBefore: 0, lAfter: 0 }), [], [
      item('i1', 'b1', '2026-10-10T09:01:00', { family: 'v_antonym', seed: 1, answer: 0, given: null }),
      item('i2', 'b1', '2026-10-10T09:02:00', { family: 'v_antonym', seed: 2, answer: 0, given: null }),
    ]);
    // The record of place 3 («v_odd») that the test would take is flagged «Задание с ошибкой?».
    const plain = buildMock(hashString('mock:3'), { lastShown: NO_SHOWN, flagged: [], slots: mockSlotNumbers(1) });
    const odd = plain[2] as TaskItem;
    expect(odd.pattern).toBe('v_odd');
    const flaggedItems: FlaggedItem[] = [{ pattern: odd.pattern, seed: odd.seed, targetD: odd.targetD, given: null, at: '2026-10-11T09:00:00', appVersion: '0.4.0' }];
    const h = await begin(planMock(2), { repo, flaggedItems });
    const step = expectStep(h.c, 'mock_block');
    const items = await repo.listLogicItems();
    const lastShown = (p: string): ReadonlyMap<number, string> => new Map(items.filter((r) => r.family === p).map((r) => [r.seed, r.at]));
    expect(step.items).toEqual(buildMock(hashString('mock:3'), { lastShown, flagged: flaggedItems, slots: mockSlotNumbers(1) }));
    expect(step.items.filter((t) => t.pattern === 'v_odd').map((t) => t.seed)).not.toContain(odd.seed);
    // Not the test of another number: k counts the tests started.
    expect(step.items).not.toEqual(buildMock(hashString('mock:2'), { lastShown, flagged: flaggedItems, slots: mockSlotNumbers(1) }));
    expect(step.limitMs).toBe(900_000);
    expect(step.limitMs).toBe(mockLimitMs(1));
  });

  it('under the e2e scale: the twelve places and max(60 000, round(900 000 · scale)) ms', async () => {
    const small = await begin(planMock(0), { scale: 0.05 });
    const s = expectStep(small.c, 'mock_block');
    expect(s.items).toEqual(buildMock(hashString('mock:1'), { lastShown: NO_SHOWN, flagged: [], slots: MOCK_E2E_SLOTS }));
    expect(s.limitMs).toBe(60_000);
    expect(expectStep((await begin(planMock(0), { scale: 0.2 })).c, 'mock_block').limitMs).toBe(180_000);
    // The result reads on the scale of the fifty: 6 of 12 is «выше среднего».
    await small.c.submitMock(mockAnswers(s.items, (i) => (i < 6 ? 'right' : 'wrong')), 50_000);
    expect(expectStep(small.c, 'mock_result').view).toMatchObject({ score: 6, total: 12, level: 4 });
  });

  it('submitMock writes one block and one row per task, and nothing else: no check row, no exercise_state, no ratings, no module_state', async () => {
    const repo = new MockLog();
    await withCaches(repo);
    const before = { modules: await repo.getModuleStates(), ratings: await repo.getRatings(), exercises: await repo.getExerciseStates() };
    repo.writes.length = 0;
    const h = await begin(planMock(0), { repo });
    const shownAt = h.clock.now().toISOString();
    const step = await playMock(h, KINDS, 754_000);
    expect(repo.writes).toEqual(['createSession', 'addBlock']);
    await h.c.continueAfterMockResult();
    expect(repo.writes).toEqual(['createSession', 'addBlock', 'finishSession']);
    expect(await repo.listDiagnostics()).toEqual([]);
    expect(await repo.listWellbeing()).toEqual([]);
    // The levels, the ratings and the states after the test are those before it.
    expect(await repo.getModuleStates()).toEqual(before.modules);
    expect(await repo.getRatings()).toEqual(before.ratings);
    expect(await repo.getExerciseStates()).toEqual(before.exercises);

    const [row] = await repo.listBlocks();
    if (row === undefined) throw new Error('the block of the test');
    const answers = mockAnswers(step.items, KINDS);
    const model = mockResult({ items: step.items, answers, usedMs: 754_000, limitMs: 900_000, previous: null, at: shownAt });
    expect(row).toMatchObject({ sessionId: h.c.sessionId, module: 'mock', lBefore: 0, lAfter: 0, score: 27 / 50, flags: [], startedAt: shownAt });
    expect(JSON.parse(row.paramsJson)).toEqual(mockParams(step.items, 900_000));
    expect(JSON.parse(row.summaryJson)).toEqual(mockSummary(model));
    expect(JSON.parse(row.summaryJson)).toMatchObject({ score: 27, total: 50, answered: 40, usedMs: 754_000, limitMs: 900_000, substituted: 4 });

    const rows = await repo.listLogicItems();
    expect(rows).toHaveLength(50);
    expect(rows.map((r) => [r.blockId, r.family, r.seed, r.correct])).toEqual(step.items.map((t, i) => [row.id, t.pattern, t.seed, i < 27]));
    expect(rows.every((r) => r.timeLimitMs === null && r.dEff === null && r.reviewStage === null)).toBe(true);
    expect(rows.map((r) => r.givenText === null)).toEqual(step.items.map((_, i) => i >= 40));
  });

  it('the result: mockResultView of the stored test against the last test stored before it', async () => {
    const repo = new MemoryRepository();
    await repo.addSessions([session('m0', '2026-10-07T09:00:00', { kind: 'mock', phase: 'none' })]);
    await repo.addBlock(block('p0', 'm0', '2026-10-07T09:00:30', { module: 'mock', lBefore: 0, lAfter: 0, score: 0.48, summaryJson: JSON.stringify({ score: 24, total: 50 }) }), [], []);
    const h = await begin(planMock(1), { repo });
    const shownAt = h.clock.now().toISOString();
    const step = await playMock(h);
    const model = mockResult({ items: step.items, answers: mockAnswers(step.items, KINDS), usedMs: 12 * MIN, limitMs: 900_000, previous: { score: 24, at: '2026-10-07T09:00:30' }, at: shownAt });
    const { view } = expectStep(h.c, 'mock_result');
    expect(view).toEqual(mockResultView(model));
    expect(view).toMatchObject({ score: 27, previous: 24, levelText: 'Выше среднего' });
  });

  it('wrong answers start the chains of «работа над ошибками», tasks without an answer do not (§4.6, §5.6)', async () => {
    const h = await begin(planMock(0));
    const step = await playMock(h);
    await h.c.continueAfterMockResult();
    const [rows, blocks, sessions] = await Promise.all([h.repo.listLogicItems(), h.repo.listBlocks(), h.repo.listSessions()]);
    const kindOf = new Map(sessions.map((x) => [x.id, x.kind]));
    const kinds = new Map(blocks.map((b) => [b.id, kindOf.get(b.sessionId) ?? 'mock']));
    const chains = reviewChains(reviewInputs(rows, kinds, []));
    const wrong = step.items.slice(27, 40);
    const blank = step.items.slice(40);
    expect(chains.length).toBeGreaterThan(0);
    for (const c of chains) expect(wrong.some((t) => t.pattern === c.pattern && t.seed === c.seed)).toBe(true);
    // Every wrong task of a kind that is trained too has its chain (a bank record its own, a generated kind the last
    // mistake of the kind); a kind of «Как на тесте» only has none (Р12).
    for (const t of wrong.filter((x) => patternOwner(x.pattern) !== 'mock')) expect(chains.some((c) => c.pattern === t.pattern)).toBe(true);
    for (const t of blank) expect(chains.some((c) => c.pattern === t.pattern && c.seed === t.seed)).toBe(false);
  });

  it('a failed write: save_error until it is stored, then the result (saved)', async () => {
    const repo = new MockLog();
    repo.failAdd = 3;
    const h = await begin(planMock(0), { repo });
    await playMock(h);
    expect(expectStep(h.c, 'save_error')).toMatchObject({ canAbandon: true, what: 'block' });
    await h.c.retrySave();
    expect(expectStep(h.c, 'mock_result').view).toMatchObject({ score: 27, notSaved: false });
    expect(await repo.listBlocks()).toHaveLength(1);
  });

  it('given up on («Пропустить»): the result from memory with notSaved; nothing is stored, the next test reads as if this one was not taken (U-R44 c)', async () => {
    const repo = new MockLog();
    await repo.addSessions([session('m0', '2026-10-07T09:00:00', { kind: 'mock', phase: 'none' })]);
    await repo.addBlock(block('p0', 'm0', '2026-10-07T09:00:30', { module: 'mock', lBefore: 0, lAfter: 0, score: 0.48, summaryJson: JSON.stringify({ score: 24, total: 50 }) }), [], []);
    repo.failAdd = 3;
    const clock = new Clock();
    const g = await begin(planMock(1), { repo, clock });
    const shownAt = clock.now().toISOString();
    const step = await playMock(g);
    expectStep(g.c, 'save_error');
    await g.c.abandonPending();
    const { view } = expectStep(g.c, 'mock_result');
    const model = mockResult({ items: step.items, answers: mockAnswers(step.items, KINDS), usedMs: 12 * MIN, limitMs: 900_000, previous: { score: 24, at: '2026-10-07T09:00:30' }, at: shownAt });
    expect(view).toEqual({ ...mockResultView(model), notSaved: true });
    expect(view).toMatchObject({ score: 27, previous: 24, notSaved: true });
    // Nothing of the test is stored: only the earlier test and its row.
    expect((await repo.listBlocks()).map((b) => b.id)).toEqual(['p0']);
    expect(await repo.listLogicItems()).toEqual([]);
    await g.c.continueAfterMockResult();
    expect(expectStep(g.c, 'done').view).toEqual({ kind: 'none' });
    expect((await repo.listSessions()).find((x) => x.id === g.c.sessionId)?.endedAt).not.toBeNull();
    // The next test: «в прошлый раз» is still the earlier one, and its result is saved.
    clock.advance(DAY);
    const next = await begin(planMock(2), { repo, clock });
    await playMock(next, () => 'right');
    expect(expectStep(next.c, 'mock_result').view).toMatchObject({ score: 50, previous: 24, notSaved: false });
  });

  it('a long answer is stored cut to 32 characters, judged wrong on its full text; the test is written at the first try (U-R44 a)', async () => {
    const repo = new MockLog();
    const h = await begin(planMock(0), { repo });
    const s = expectStep(h.c, 'mock_block');
    const answers = mockAnswers(s.items, () => 'right');
    // Place 10 asks a number, place 2 an option: 33 characters each, the option padded with spaces around it.
    answers[9] = { ...(answers[9] as MockAnswer), given: '1'.repeat(33) };
    answers[1] = { ...(answers[1] as MockAnswer), given: `  ${'х'.repeat(33)}  ` };
    await h.c.submitMock(answers, 10 * MIN);
    expect(expectStep(h.c, 'mock_result').view.score).toBe(48);
    expect(repo.writes).toEqual(['createSession', 'addBlock']);
    const rows = await repo.listLogicItems();
    expect([rows[9]?.givenText, rows[9]?.correct]).toEqual(['1'.repeat(32), false]);
    expect([rows[1]?.givenText, rows[1]?.correct]).toEqual(['х'.repeat(32), false]);
  });

  it('times and visits a screen cannot have measured are repaired, with one line in the error log (U-R44 a)', async () => {
    const repo = new MockLog();
    const h = await begin(planMock(0), { repo });
    const s = expectStep(h.c, 'mock_block');
    const answers = mockAnswers(s.items, () => 'right', () => 4000);
    const fix = (i: number, a: Partial<MockAnswer>): void => {
      answers[i] = { ...(answers[i] as MockAnswer), ...a };
    };
    fix(0, { timeMs: Number.NaN });
    fix(1, { timeMs: -5 });
    fix(2, { timeMs: Number.POSITIVE_INFINITY });
    fix(3, { timeMs: 950_000 });
    fix(4, { visits: Number.NaN });
    fix(5, { visits: -1 });
    await h.c.submitMock(answers, 10 * MIN);
    expectStep(h.c, 'mock_result');
    expect(repo.writes).toEqual(['createSession', 'appendLog', 'addBlock']);
    const rows = await repo.listLogicItems();
    expect(rows.slice(0, 5).map((r) => r.timeMs)).toEqual([0, 0, 0, 900_000, 4000]);
    const [row] = await repo.listBlocks();
    const items = (JSON.parse(row?.summaryJson ?? '{}') as { items: { timeMs: number; visits: number }[] }).items;
    expect(items.slice(0, 7).map((x) => [x.timeMs, x.visits])).toEqual([
      [0, 1],
      [0, 1],
      [0, 1],
      [900_000, 1],
      [4000, 0],
      [4000, 0],
      [4000, 1],
    ]);
    const log = (await repo.listLog(10)).filter((l) => l.message === 'session: answers repaired');
    expect(log).toHaveLength(1);
    expect(log[0]?.detail).toContain(s.items[0]?.id);
    // Answers the screen measured well write no log line.
    const clean = new MockLog();
    const ok = await begin(planMock(0), { repo: clean });
    await playMock(ok);
    expect(clean.writes).toEqual(['createSession', 'addBlock']);
  });

  it('answers that are not those of the tasks are a RangeError before anything is written; the test stays on screen', async () => {
    const repo = new MockLog();
    const h = await begin(planMock(0), { repo });
    const s = expectStep(h.c, 'mock_block');
    const answers = mockAnswers(s.items, KINDS);
    await expect(h.c.submitMock(answers.slice(1), MIN)).rejects.toThrow(RangeError);
    expect(h.c.step).toBe(s);
    expect(repo.writes).toEqual(['createSession']);
    await h.c.submitMock(answers, MIN);
    expect(label(h.c.step)).toBe('mock_result');
  });

  it('a time used that is not a finite number or below 0 is the sum of the times per task, at most the limit, logged once; the test is stored (U-R48)', async () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const repo = new MockLog();
      const h = await begin(planMock(0), { repo });
      const s = expectStep(h.c, 'mock_block');
      await h.c.submitMock(mockAnswers(s.items, KINDS, () => 4000), bad);
      expect(expectStep(h.c, 'mock_result').view.score).toBe(27);
      expect(repo.writes).toEqual(['createSession', 'appendLog', 'addBlock']);
      const [row] = await repo.listBlocks();
      expect(JSON.parse(row?.summaryJson ?? '{}')).toMatchObject({ usedMs: 200_000, limitMs: 900_000 });
      const log = (await repo.listLog(10)).filter((l) => l.message === 'session: answers repaired');
      expect(log).toHaveLength(1);
      expect(log[0]?.detail).toContain(`usedMs ${String(bad)} → 200000`);
    }
    // Long times per task: the sum is cut at the limit.
    const h = await begin(planMock(0));
    const s = expectStep(h.c, 'mock_block');
    await h.c.submitMock(mockAnswers(s.items, KINDS, () => 60_000), -1);
    const [row] = await h.repo.listBlocks();
    expect(JSON.parse(row?.summaryJson ?? '{}')).toMatchObject({ usedMs: 900_000 });
  });

  it('the plan: one segment of «Как на тесте» in a session of its kind; anything else is refused at start, nothing is written', async () => {
    const repo = new MemoryRepository();
    const mock = planMock(0).segments[0] as Segment;
    await expect(begin({ ...planMock(0), segments: [mock, mock] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ ...planMock(0), segments: [] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ ...planMock(0), segments: [{ ...mock, module: 'words' }] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ kind: 'free', seed: 1, segments: [mock] }, { repo })).rejects.toThrow(RangeError);
    await expect(begin({ kind: 'mock', seed: 1, segments: [{ module: 'mental', purpose: 'logic', budgetMs: 0, items: 10 }] }, { repo })).rejects.toThrow(RangeError);
    expect(await repo.listSessions()).toEqual([]);
  });
});

describe('SessionController — «Задание с ошибкой?» (§3.9, §11.4, task I4a)', () => {
  beforeEach(() => {
    setActiveBanks(FIXTURE_BANKS);
  });
  afterEach(() => {
    setActiveBanks(null);
  });

  /** Fails the next `failSave` saveSettings calls. */
  class FlagRepo extends MemoryRepository {
    failSave = 0;
    override async saveSettings(...a: Parameters<MemoryRepository['saveSettings']>): Promise<void> {
      if (this.failSave > 0) {
        this.failSave--;
        throw new Error('saveSettings: disk I/O error');
      }
      await super.saveSettings(...a);
    }
  }

  /** Plays the set on screen with every task skipped, a minute later: each one is a mistake on its result. */
  async function missAll(h: Harness): Promise<StepOf<'result'>> {
    const s = expectStep(h.c, 'task_set');
    h.clock.advance(MIN);
    await h.c.submitTaskSet(s.items.map(skippedAnswer));
    return expectStep(h.c, 'result');
  }

  it('adds the task to the setting flaggedItems with the date and the version of the app; a second flag of it adds nothing; the result stays', async () => {
    const repo = new MemoryRepository();
    const h = await begin(planFreeSet('words', 5), { repo });
    h.c.ackInstruction();
    const [first, second] = (await missAll(h)).view.mistakes;
    if (first === undefined || second === undefined) throw new Error('two mistakes');
    await h.c.flagItem(first.flagRef);
    expect((await repo.getSettings()).flaggedItems).toEqual([{ ...first.flagRef, at: h.clock.now().toISOString(), appVersion: '0.1.0-test' }]);
    h.clock.advance(MIN);
    await h.c.flagItem({ ...first.flagRef, given: null });
    await h.c.flagItem(second.flagRef);
    expect((await repo.getSettings()).flaggedItems.map(flagKey)).toEqual([flagKey(first.flagRef), flagKey(second.flagRef)]);
    expect(label(h.c.step)).toBe('result:words');
  });

  it('«Задание N» is the number the set screen showed: a whole set, a set resumed after Esc, and the rest after an Esc-saved part whose write was skipped', async () => {
    // A whole set: tasks 2 and 5 skipped.
    const whole = await begin(planFreeSet('mental', 3));
    whole.c.ackInstruction();
    const all = expectStep(whole.c, 'task_set');
    whole.clock.advance(MIN);
    await whole.c.submitTaskSet(answersWith(all.items, [1, 4]));
    expect(expectStep(whole.c, 'result').view.mistakes.map((m) => m.number)).toEqual([2, 5]);

    // Esc after three right answers, the part stored; the rest from «задание 4», its first two skipped.
    const resumed = await begin(planFreeSet('mental', 3));
    resumed.c.ackInstruction();
    const first = expectStep(resumed.c, 'task_set');
    resumed.clock.advance(MIN);
    await resumed.c.discardBlock('user', 0.4, rightAnswers(first.items.slice(0, 3)));
    const rest = expectStep(resumed.c, 'task_set');
    expect(rest.from).toBe(4);
    resumed.clock.advance(MIN);
    await resumed.c.submitTaskSet(answersWith(rest.items, [0, 1]));
    expect(expectStep(resumed.c, 'result').view.mistakes.map((m) => m.number)).toEqual([4, 5]);

    // The same, but the Esc-saved part cannot be written and the learner skips it: the rest still reads 4, 5, ….
    const repo = new SetRepo();
    const skipped = await begin(planFreeSet('mental', 3), { repo });
    skipped.c.ackInstruction();
    const part = expectStep(skipped.c, 'task_set');
    repo.failures.addBlock = 3;
    skipped.clock.advance(MIN);
    await skipped.c.discardBlock('user', 0.4, rightAnswers(part.items.slice(0, 3)));
    while (skipped.c.step.kind === 'save_error') await skipped.c.abandonPending();
    const after = expectStep(skipped.c, 'task_set');
    expect(after.from).toBe(4);
    skipped.clock.advance(MIN);
    await skipped.c.submitTaskSet(after.items.map(skippedAnswer));
    const shown = after.items.map((_, k) => after.from + k);
    expect(expectStep(skipped.c, 'result').view.mistakes.map((m) => m.number)).toEqual(shown);
  });

  it('keeps the flags stored before and two flags sent at once', async () => {
    const repo = new MemoryRepository();
    const before: FlaggedItem = { pattern: 'v_odd', seed: 7, targetD: 900, given: null, at: T0, appVersion: '0.4.0' };
    await repo.saveSettings({ flaggedItems: [before] });
    const h = await begin(planFreeSet('words', 5), { repo, flaggedItems: [before] });
    h.c.ackInstruction();
    const [a, b] = (await missAll(h)).view.mistakes;
    if (a === undefined || b === undefined) throw new Error('two mistakes');
    await Promise.all([h.c.flagItem(a.flagRef), h.c.flagItem(b.flagRef)]);
    expect((await repo.getSettings()).flaggedItems.map(flagKey)).toEqual([flagKey(before), flagKey(a.flagRef), flagKey(b.flagRef)]);
  });

  it('rewrites no history and no rating: the stored blocks, tasks and caches stay as they were', async () => {
    const repo = new MemoryRepository();
    const h = await begin(logicPlan(['numseries']), { repo });
    h.c.ackInstruction();
    const { view } = await missAll(h);
    const snapshot = async (): Promise<unknown> => [await repo.listBlocks(), await repo.listLogicItems(), await repo.getExerciseStates(), await repo.getRatings(), await repo.getModuleStates()];
    const was = await snapshot();
    for (const m of view.mistakes) await h.c.flagItem(m.flagRef);
    expect(await snapshot()).toEqual(was);
    expect((await repo.getSettings()).flaggedItems).toHaveLength(view.mistakes.length);
  });

  it('a flagged bank record stays out of the next sets of the session: they are buildSet with the new flags (§3.9)', async () => {
    const repo = new MemoryRepository();
    const h = await begin(logicPlan(['words', 'words']), { repo });
    h.c.ackInstruction();
    const first = await missAll(h);
    const banked = first.view.mistakes.filter((m) => definitionOf(m.flagRef.pattern)?.source === 'bank');
    expect(banked.length).toBeGreaterThan(0);
    for (const m of banked) await h.c.flagItem(m.flagRef);
    await h.c.continueAfterResult();
    h.c.ackInstruction();
    const second = expectStep(h.c, 'task_set');
    const keys = new Set(banked.map((m) => flagKey(m.flagRef)));
    expect(second.items.filter((i) => keys.has(flagKey(i.task)))).toEqual([]);
    const [stored] = await storedSets(h);
    if (stored === undefined) throw new Error('the first set is stored');
    const ctx: SetContext = {
      exercise: 'words',
      size: SET_SIZE.words,
      state: (await repo.getExerciseStates()).words,
      ratings: new Map(),
      history: await repo.listLogicItems(),
      sessionKinds: new Map([[stored.row.id, 'logic']]),
      lessonsSeen: new Set(),
      flagged: (await repo.getSettings()).flaggedItems,
      today: localDayNumber(h.clock.now().toISOString()),
      blockSeed: setBlockSeed(11, h.c.sessionId, 1, 0, 0),
      shown: [],
    };
    expect(second.items).toEqual(buildSet(ctx).items);
  });

  it('a write that fails is logged and rejects, so the screen keeps the link; the task stays out of this session; a second try stores it', async () => {
    const repo = new FlagRepo();
    const h = await begin(planFreeSet('words', 5), { repo });
    h.c.ackInstruction();
    const [m] = (await missAll(h)).view.mistakes;
    if (m === undefined) throw new Error('a mistake');
    repo.failSave = 1;
    await expect(h.c.flagItem(m.flagRef)).rejects.toThrow('disk I/O error');
    expect((await repo.getSettings()).flaggedItems).toEqual([]);
    await vi.waitFor(async () => {
      expect((await repo.listLog(5)).map((l) => l.message)).toContain('session: a flagged task could not be saved');
    });
    await h.c.flagItem(m.flagRef);
    expect((await repo.getSettings()).flaggedItems.map(flagKey)).toEqual([flagKey(m.flagRef)]);
  });
});
