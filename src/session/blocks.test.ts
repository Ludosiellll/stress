import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { deriveRatings } from '../engine/derive';
import {
  DIAGNOSTIC_VOLUME,
  EMPTY_METRICS,
  EMPTY_RESULTS,
  SERIES_FORMS,
  diagnosticSegmentSeed,
  diagnosticSeriesSchedule,
  planDiagnostic,
} from '../engine/diagnostic';
import { R0, updateRating, type Rating } from '../engine/elo';
import { block, session } from '../data/repository.contract';
import { effectiveDifficulty } from '../engine/itemLimit';
import { FINISHER_AUDIO } from '../engine/audio/stressors';
import { noiseFrame } from '../engine/noise';
import { OVERLOAD_LEVEL_STEP, TEST_FORMAT_ORDER, type Segment, type TestFormatId } from '../engine/planner';
import { MIN_COND_RTS, condPairOf, type CondPair } from '../engine/reaction/conditions';
import type { Outcome, ReactionSummary, Stimulus, TrialSpec } from '../engine/reaction/types';
import {
  BAND_MODULES,
  REACTION_MODULE_IDS,
  isReactionModule,
  type FamilyId,
  type LayoutId,
  type ModuleId,
  type ReactionModuleId,
  type SeriesRatingKey,
} from '../engine/types';
import { createRng, deriveSeed } from '../engine/rng';
import { sdTrimmed } from '../engine/stats';
import { generateMemoryTrials, SPAN_PROTOCOL_PARAMS, spanProtocolTrials } from '../modules/memory/generate';
import { CARD_AUDIO, memoryModeForBlock, memoryParams } from '../modules/memory/params';
import { TRAINING_FAMILIES } from '../modules/numseries/families';
import { diagnosticSeriesItems, type TimedSeriesItem } from '../modules/numseries/generate';
import { NO_STRESSORS, bandIndex } from '../modules/reaction/common';
import { DIAGNOSTIC_PARAMS } from '../modules/reaction/diagnosticParams';
import { gonogo, isSwappedSegment } from '../modules/reaction/gonogo';
import { pomeh } from '../modules/reaction/pomeh';
import { pzmr } from '../modules/reaction/pzmr';
import { RDO_PERIODS, rdo, rdoCyclePeriod, rdoPeriod, type RdoParams } from '../modules/reaction/rdo';
import { szmr, type SzmrParams } from '../modules/reaction/szmr';
import { bandModules, reactionModules } from '../modules/registry';
import { generateGorbovTable, gorbovMetrics, gorbovParams, tableInstruction } from '../modules/tables/gorbov';
import { generateSchulteTable } from '../modules/tables/schulte';
import { perfectPlayer, playTimeline } from '../testing/sessionPlayers';
import {
  blockInstruction,
  buildBlock,
  diagnosticBlockSeed,
  diagnosticResults,
  E2E_COND_MARGIN,
  e2eCondFloor,
  FEEDBACK_MODULES,
  floorsFrom,
  levelFloors,
  isOverloadBlock,
  levelChanges,
  MAX_PARTS,
  NOMINAL_PART_MS,
  planBlock,
  plannedParts,
  DISTRACTOR_SOUND,
  partRule,
  plainInstruction,
  ruleDue,
  scaledCount,
  scaledPractice,
  scoreReaction,
  scoreSeries,
  trainingBlockSeed,
  updatedRatings,
  GORBOV_SERIES_BLOCKS,
  type BlockPlan,
  type PlanContext,
  type WindowFloors,
} from './blocks';
import { appendPast, pastBlocks } from './pastBlocks';
import { logicItemRows } from './rowsBuild';
import { MEMORY_SPAN_INSTRUCTION, OVERLOAD_PREFIX, OVERLOAD_SOUND_PREFIX, overloadBandPrefix, rdoSpeedNote, type SeriesAnswer, type StepOf } from './steps';
import { testFormatInstruction } from './testFormat';

const counts: Record<Outcome, number> = { hit: 0, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };
/** penalizedScore differs from score: the diagnostic reads the share of successes, never the penalised s (F1). */
const summary = (over: Partial<ReactionSummary>): ReactionSummary => ({
  n: 10,
  score: 0.9,
  penalizedScore: 0.7,
  meanRt: null,
  medianRt: null,
  sdRt: null,
  cvRt: null,
  counts,
  meanAbsErrorMs: null,
  meanSignedErrorMs: null,
  timingUnreliable: false,
  ...over,
});

/**
 * A plan seed and segment index whose Go/No-Go colours are swapped (F8), or are not; no window floors (F3), no marks
 * (F15), no РДО history (the per-segment speeds, T-R61).
 */
function segmentWhere(swapped: boolean): Pick<PlanContext, 'planSeed' | 'segmentIndex' | 'floors' | 'feedback' | 'rdoCount'> {
  for (let planSeed = 1; planSeed <= 100; planSeed++) {
    if (isSwappedSegment(planSeed, 2) === swapped) return { planSeed, segmentIndex: 2, floors: null, feedback: 'none', rdoCount: null };
  }
  throw new Error('no such plan seed');
}
const SWAPPING = segmentWhere(true);
const PLAIN = segmentWhere(false);

/** The reaction modules with trial conditions (COND_PAIRS). */
const CONDITION_MODULES: readonly ReactionModuleId[] = ['stroop', 'pomeh', 'taskswitch'];

const freeSegment = (module: ReactionModuleId): Segment => ({ module, budgetMs: 300_000, purpose: 'free' });
/** The segment of a test-format run of `module` (F4), as planTraining makes it. */
const runSegment = (module: TestFormatId): Segment => ({
  module,
  budgetMs: 0,
  purpose: 'test_format',
  trialCount: DIAGNOSTIC_VOLUME[module].trialCount,
  practiceTrials: 5,
});

/** The first block of `seg` at level L, which must be a reaction block. */
function reactionPlan(seg: Segment, L: number, ctx: PlanContext): Extract<BlockPlan, { kind: 'reaction' }> {
  const plan = planBlock(seg, L, 0, ctx);
  if (plan.kind !== 'reaction') throw new Error('expected a reaction plan');
  return plan;
}

describe('scale', () => {
  it('block sizes and item counts: max(3, round(n·scale))', () => {
    expect([scaledCount(15, 1), scaledCount(15, 0.02), scaledCount(50, 0.1), scaledCount(10, 2)]).toEqual([15, 3, 5, 20]);
  });

  it('scaledCount takes another floor: max(min, round(n·scale))', () => {
    expect([scaledCount(40, 0.02, 12), scaledCount(48, 0.5, 12), scaledCount(20, 1, 12), scaledCount(20, 0.02, 3)]).toEqual([12, 24, 20, 3]);
  });

  it('under the e2e scale pomeh, stroop and taskswitch blocks hold MIN_COND_RTS + 2 trials per condition; the others 3', () => {
    const ctx = { layout: 'keyboard', scale: 0.02, diagnostic: true, ...PLAIN } as const;
    const sizes = planDiagnostic(1).segments.flatMap((seg) => {
      const plan = planBlock(seg, seg.fixedL ?? 0, 0, ctx);
      return plan.kind === 'reaction' ? [[plan.module, plan.L, plan.size, plan.practice]] : [];
    });
    // pomeh: runs of 5 and 3 leave the other condition 5 trials at 15; stroop L 8 (0.66): 5 congruent at 14;
    // taskswitch L 5 (0.3): round(0.3·15) = 5 switches at 16.
    expect(sizes).toEqual([
      ['pzmr', 0, 3, 1],
      ['szmr', 0, 3, 1],
      ['gonogo', 10, 3, 1],
      ['rdo', 0, 3, 1],
      ['pomeh', 8, 15, 1],
      ['stroop', 8, 14, 1],
      ['taskswitch', 5, 16, 1],
    ]);
    // A free (or first training) block at L 0; never below 12. taskswitch at 0.2 needs 24 for 5 switches.
    const freeCtx = { ...ctx, diagnostic: false };
    expect(CONDITION_MODULES.map((m) => reactionPlan(freeSegment(m), 0, freeCtx).size)).toEqual([12, 15, 24]);
  });

  it('pins the margin (W2-R30): at the levels e2e plays, every condition of every seed keeps MIN_COND_RTS + 2 trials', () => {
    expect(E2E_COND_MARGIN).toBe(2);
    const need = MIN_COND_RTS + E2E_COND_MARGIN;
    const ctx = { layout: 'keyboard', scale: 0.02, diagnostic: true, ...PLAIN } as const;
    // The diagnostic plays each at its fixedL; free training (and a new module's first training) plays L 0.
    const diag = planDiagnostic(1)
      .segments.filter((seg) => CONDITION_MODULES.includes(seg.module as ReactionModuleId))
      .map((seg) => reactionPlan(seg, seg.fixedL ?? 0, ctx));
    const free = CONDITION_MODULES.map((m) => reactionPlan(freeSegment(m), 0, { ...ctx, diagnostic: false }));
    expect(diag.map((p) => [p.module, p.L])).toEqual([
      ['pomeh', 8],
      ['stroop', 8],
      ['taskswitch', 5],
    ]);
    for (const plan of [...diag, ...free]) {
      const pair = condPairOf(plan.module) as CondPair;
      for (let seed = 0; seed < 300; seed++) {
        const { step } = buildBlock(plan, seed, 'keyboard', new Map());
        if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
        const counted = step.specs.filter((t) => t.practice !== true);
        for (const cond of [pair.slow, pair.fast]) {
          expect(counted.filter((t) => t.cond === cond).length, `${plan.module} L ${String(plan.L)} ${cond}, seed ${String(seed)}`).toBeGreaterThanOrEqual(need);
        }
      }
    }
  });

  it('the e2e floor holds at every level 0–60, and scale 1 keeps the planned sizes', () => {
    const need = MIN_COND_RTS + E2E_COND_MARGIN;
    for (const module of CONDITION_MODULES) {
      const mod = reactionModules[module];
      const diagSeg = planDiagnostic(1).segments.find((s) => s.module === module) as Segment;
      for (let L = 0; L <= 60; L++) {
        for (const seg of [diagSeg, freeSegment(module)]) {
          const diagnostic = seg.purpose === 'diagnostic';
          const e2e = reactionPlan(seg, L, { layout: 'keyboard', scale: 0.02, diagnostic, ...PLAIN });
          expect(mod.minCondTrials?.(e2e.params, e2e.size), `${module} L ${String(L)}`).toBeGreaterThanOrEqual(need);
          const real = reactionPlan(seg, L, { layout: 'keyboard', scale: 1, diagnostic, ...PLAIN });
          expect(real.size, `${module} L ${String(L)}`).toBe(seg.trialCount ?? mod.trials(real.params));
        }
      }
    }
  });

  it('a real block never starves a condition: MIN_COND_RTS trials each at every level, on its band and the next (T-R18)', () => {
    for (const module of CONDITION_MODULES) {
      const mod = reactionModules[module];
      for (let L = 0; L <= 80; L += 0.5) {
        const band = bandIndex(mod, L);
        for (const loadBand of [band, band + 1]) {
          const p = mod.params(L, loadBand);
          const fewest = mod.minCondTrials?.(p, mod.trials(p)) ?? 0;
          expect(fewest, `${module} L ${String(L)}, band ${String(loadBand)}`).toBeGreaterThanOrEqual(MIN_COND_RTS);
        }
      }
    }
    // The tightest: Струп with the reverse rule, 20 trials, at most 12 of them framed.
    expect(reactionModules.stroop.minCondTrials?.(reactionModules.stroop.params(16), 20)).toBe(MIN_COND_RTS);
  });

  it('the block size is the trials of its band: 30, 45 and 60 in the long bands', () => {
    const ctx = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN } as const;
    expect([0, 24, 28, 32, 60].map((L) => reactionPlan(freeSegment('pzmr'), L, ctx).size)).toEqual([15, 30, 45, 60, 60]);
    expect([0, 40, 44, 48].map((L) => reactionPlan(freeSegment('szmr'), L, ctx).size)).toEqual([20, 30, 45, 60]);
    expect(reactionPlan({ ...freeSegment('pzmr'), trialCount: 50 }, 32, ctx).size).toBe(50);
    expect(reactionPlan(freeSegment('rdo'), 40, ctx).size).toBe(20);
  });

  it('the modules with trial conditions are exactly the ones that report their fewest trials per condition', () => {
    expect(REACTION_MODULE_IDS.filter((m) => condPairOf(m) !== null).sort()).toEqual([...CONDITION_MODULES].sort());
    for (const m of REACTION_MODULE_IDS) expect(reactionModules[m].minCondTrials !== undefined, m).toBe(condPairOf(m) !== null);
  });

  it('e2eCondFloor refuses a module whose conditions never reach the margin', () => {
    const lopsided = { ...reactionModules.stroop, minCondTrials: () => 0 };
    expect(() => e2eCondFloor(lopsided, reactionModules.stroop.params(0))).toThrow(RangeError);
  });

  it('practice trials only shrink under scale < 1, never below 1', () => {
    expect([scaledPractice(5, 1), scaledPractice(5, 2), scaledPractice(5, 0.02), scaledPractice(5, 0.5), scaledPractice(0, 0.02)]).toEqual([
      5, 5, 1, 3, 0,
    ]);
  });
});

describe('seeds', () => {
  it('training: deriveSeed(plan.seed, segment:block:attempt)', () => {
    expect(trainingBlockSeed(7, 2, 3, 1)).toBe(deriveSeed(7, '2:3:1'));
  });

  it('diagnostic: the segment seed, then run:i for later blocks, retry:k after a discard', () => {
    const seg = diagnosticSegmentSeed(5, 'gorbov');
    expect(diagnosticBlockSeed(5, 'gorbov', 0, 0)).toBe(seg);
    expect(diagnosticBlockSeed(5, 'gorbov', 2, 0)).toBe(deriveSeed(seg, 'run:2'));
    expect(diagnosticBlockSeed(5, 'gorbov', 0, 1)).toBe(deriveSeed(seg, 'retry:1'));
    expect(diagnosticBlockSeed(5, 'gorbov', 1, 2)).toBe(deriveSeed(deriveSeed(seg, 'run:1'), 'retry:2'));
  });
});

describe('planBlock', () => {
  it('diagnostic series: count capped by the 20-item schedule, total limit scaled', () => {
    const segment = planDiagnostic(1).segments[5] as Segment;
    expect(planBlock({ ...segment, items: 50 }, 0, 0, { layout: 'keyboard', scale: 1, diagnostic: true, ...PLAIN })).toEqual({
      kind: 'numseries',
      diagnostic: true,
      count: 20,
      totalLimitMs: 600_000,
    });
    const noLimit: Segment = { module: 'numseries', budgetMs: 0, purpose: 'diagnostic', items: 20 };
    expect(planBlock(noLimit, 0, 0, { layout: 'keyboard', scale: 0.5, diagnostic: true, ...PLAIN })).toMatchObject({
      count: 10,
      totalLimitMs: null,
    });
  });

  it('memory: mode by block index, its params at the one level, 10 trials (3 under the e2e scale); keys and text per mode', () => {
    const segment: Segment = { module: 'memory', budgetMs: 300_000, purpose: 'free' };
    const ctx = { layout: 'pult' as const, scale: 1, diagnostic: false, ...PLAIN };
    const plan = planBlock(segment, 9, 2, ctx);
    expect(plan).toEqual({ kind: 'memory', protocol: 'fixed', L: 9, mode: 'card3x3', params: memoryParams(9, 'card3x3'), count: 10, overload: false });
    expect(planBlock(segment, 9, 0, { ...ctx, scale: 0.02 })).toMatchObject({ mode: 'digits', count: 3, params: memoryParams(9, 'digits') });
    expect(planBlock(segment, 9, 1, ctx)).toMatchObject({ mode: 'positions', params: { length: 6 } });
    expect(blockInstruction(plan, 'pult')).toEqual({
      text: 'На карточке 8 цифр. Запомни их по строкам, слева направо. Потом набери и нажми Enter. Стратегия: читай строки как трёхзначные числа.',
      keysHint: 'Цифры, Backspace, Enter',
    });
    expect(blockInstruction(planBlock(segment, 9, 1, ctx), 'pult').keysHint).toBe('Мышь, Enter');
    const { step, paramsJson } = buildBlock(plan, 42, 'pult', new Map());
    expect(step).toEqual({
      kind: 'memory_block',
      L: 9,
      mode: 'card3x3',
      params: memoryParams(9, 'card3x3'),
      trials: generateMemoryTrials(memoryParams(9, 'card3x3'), 'card3x3', 10, createRng(42)),
      protocol: 'fixed',
      audio: null,
    });
    expect(JSON.parse(paramsJson)).toEqual({ mode: 'card3x3', length: 8, itemMs: 630, gapMs: 158, exposureMs: 10_000, rows: 3, sound: false, trials: 10 });
  });

  it('a 3×3 card with sound carries CARD_AUDIO; other memory blocks none (F13)', () => {
    const segment: Segment = { module: 'memory', budgetMs: 300_000, purpose: 'free' };
    const ctx = { layout: 'keyboard' as const, scale: 1, diagnostic: false, ...PLAIN };
    const at = (L: number, blockIndex: number) => buildBlock(planBlock(segment, L, blockIndex, ctx), 7, 'keyboard', new Map()).step as StepOf<'memory_block'>;
    expect(at(21, 2)).toMatchObject({ mode: 'card3x3', audio: CARD_AUDIO });
    expect(at(21, 2).trials.every((t) => t.sound && t.cardMs === 5000)).toBe(true);
    expect(at(20, 2).audio).toBeNull();
    for (const blockIndex of [0, 1, 3]) expect(at(30, blockIndex).audio).toBeNull();
  });

  it('diagnostic memory: the span protocol, digits at 1000 / 250 ms, the first scaledCount(20) trials', () => {
    const segment = planDiagnostic(1).segments[9] as Segment;
    expect(segment.module).toBe('memory');
    const ctx = { layout: 'keyboard' as const, scale: 1, diagnostic: true, ...PLAIN };
    const plan = planBlock(segment, 0, 0, ctx);
    expect(plan).toEqual({
      kind: 'memory',
      protocol: 'span',
      L: 0,
      mode: 'digits',
      params: { length: 3, itemMs: 1000, gapMs: 250, exposureMs: null, rows: null, sound: false },
      count: 20,
      overload: false,
    });
    expect(planBlock(segment, 0, 0, { ...ctx, scale: 0.02 })).toMatchObject({ protocol: 'span', count: 3 });
    expect(blockInstruction(plan, 'keyboard')).toEqual({ text: MEMORY_SPAN_INSTRUCTION, keysHint: 'Цифры, Backspace, Enter' });
    const { step, paramsJson } = buildBlock(plan, 42, 'keyboard', new Map());
    expect(step).toEqual({
      kind: 'memory_block',
      L: 0,
      mode: 'digits',
      params: { length: 3, itemMs: 1000, gapMs: 250, exposureMs: null, rows: null, sound: false },
      trials: spanProtocolTrials(createRng(42)),
      protocol: 'span',
      audio: null,
    });
    // The protocol of 0.2.0 with the card fields empty (F13).
    expect(JSON.parse(paramsJson)).toEqual({
      protocol: 'span',
      mode: 'digits',
      length: 3,
      itemMs: 1000,
      gapMs: 250,
      exposureMs: null,
      rows: null,
      sound: false,
      trials: 20,
    });
    const short = buildBlock(planBlock(segment, 0, 0, { ...ctx, scale: 0.02 }), 42, 'keyboard', new Map()).step as StepOf<'memory_block'>;
    expect(short.trials).toEqual(spanProtocolTrials(createRng(42)).slice(0, 3));
  });
});

describe('РДО speeds (F14)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  const seg = (purpose: Segment['purpose'], overload?: 'finisher' | 'mix'): Segment => ({
    module: 'rdo',
    budgetMs: 300_000,
    purpose,
    ...(overload === undefined ? {} : { overload }),
  });
  /** The parameters block `blockIndex` of `s` plays at L. */
  const played = (s: Segment, L: number, blockIndex: number, c: PlanContext = ctx): unknown => {
    const plan = planBlock(s, L, blockIndex, c);
    if (plan.kind !== 'reaction') throw new Error('expected a reaction plan');
    return plan.params;
  };

  it('without the history (Р18) a training or free block plays the tolerance of its level at the speed rdoPeriod gives its segment and index', () => {
    for (const purpose of ['reaction', 'free', 'finisher'] as const) {
      for (const blockIndex of [0, 1, 2, 3, 4, 7]) {
        expect(played(seg(purpose), 6, blockIndex)).toEqual({ ...rdo.params(6), periodMs: rdoPeriod(ctx.planSeed, ctx.segmentIndex, blockIndex) });
      }
    }
    // Four blocks in a row: each speed once; another segment draws its own order.
    const speeds = (c: PlanContext): number[] => [0, 1, 2, 3].map((i) => (played(seg('free'), 0, i, c) as { periodMs: number }).periodMs);
    expect([...speeds(ctx)].sort((a, b) => a - b)).toEqual([...RDO_PERIODS]);
    expect(speeds({ ...ctx, segmentIndex: 0 })).toEqual([0, 1, 2, 3].map((i) => rdoPeriod(ctx.planSeed, 0, i)));
  });

  it('an overload block: the tolerance of L + 3 at the speed of its slot', () => {
    expect(played(seg('reaction', 'mix'), 6, 1)).toEqual({ ...rdo.params(9), periodMs: rdoPeriod(ctx.planSeed, ctx.segmentIndex, 1) });
    expect(played(seg('reaction', 'mix'), 6, 2)).toEqual({ ...rdo.params(6), periodMs: rdoPeriod(ctx.planSeed, ctx.segmentIndex, 2) });
    // A finisher's level already holds the step.
    expect(played(seg('finisher', 'finisher'), 9, 3)).toEqual({ ...rdo.params(9), periodMs: rdoPeriod(ctx.planSeed, ctx.segmentIndex, 3) });
  });

  it('the diagnostic and a test-format run stay at 3000 / 60 in every block, whatever the plan seed', () => {
    const diagnosticSeg = planDiagnostic(1).segments.find((s) => s.module === 'rdo') as Segment;
    for (const [planSeed, segmentIndex] of [[1, 0], [7, 3], [99, 5]] as const) {
      for (const blockIndex of [0, 1, 2, 3]) {
        const c = { ...ctx, planSeed, segmentIndex };
        expect(played(diagnosticSeg, 0, blockIndex, { ...c, diagnostic: true })).toBe(DIAGNOSTIC_PARAMS.rdo);
        expect(played(runSegment('rdo'), 12, blockIndex, c)).toBe(DIAGNOSTIC_PARAMS.rdo);
      }
    }
    expect(DIAGNOSTIC_PARAMS.rdo).toMatchObject({ periodMs: 3000, toleranceMs: 60 });
  });

  it('with the history read, a block plays the next speed of the cycle, whatever its segment and index (T-R61)', () => {
    for (const purpose of ['reaction', 'free', 'finisher'] as const) {
      for (const [rdoCount, blockIndex] of [[0, 0], [1, 0], [7, 3], [42, 1]] as const) {
        expect(played(seg(purpose), 6, blockIndex, { ...ctx, rdoCount })).toEqual({ ...rdo.params(6), periodMs: rdoCyclePeriod(rdoCount) });
      }
    }
    // An overload block of a mix takes the next speed too, at the tolerance of L + 3.
    expect(played(seg('reaction', 'mix'), 6, 1, { ...ctx, rdoCount: 5 })).toEqual({ ...rdo.params(9), periodMs: rdoCyclePeriod(5) });
    // The diagnostic and a run stay at 3000 ms.
    const diagnosticSeg = planDiagnostic(1).segments.find((s) => s.module === 'rdo') as Segment;
    expect(played(diagnosticSeg, 0, 0, { ...ctx, diagnostic: true, rdoCount: 1 })).toBe(DIAGNOSTIC_PARAMS.rdo);
    expect(played(runSegment('rdo'), 12, 0, { ...ctx, rdoCount: 1 })).toBe(DIAGNOSTIC_PARAMS.rdo);
  });

  it('the instruction of a training or free block names its speed; a diagnostic and a run do not (T-R61)', () => {
    const count = [0, 1, 2, 3].find((k) => rdoCyclePeriod(k) === 1500) as number;
    const plan = reactionPlan(seg('free'), 4, { ...ctx, rdoCount: count });
    expect(blockInstruction(plan, 'keyboard').text).toBe(`${rdo.instruction('keyboard', rdo.params(4))} Скорость: оборот за 1,5 с.`);
    const two = [0, 1, 2, 3].find((k) => rdoCyclePeriod(k) === 2000) as number;
    const over = planBlock(seg('reaction', 'mix'), 4, 1, { ...ctx, rdoCount: two });
    expect(blockInstruction(over, 'keyboard').text).toBe(
      `${OVERLOAD_SOUND_PREFIX}${rdo.instruction('keyboard', rdo.params(7), true)} Скорость: оборот за 2 с.`,
    );
    const diagnosticSeg = planDiagnostic(1).segments.find((s) => s.module === 'rdo') as Segment;
    expect(blockInstruction(reactionPlan(diagnosticSeg, 0, { ...ctx, diagnostic: true }), 'keyboard').text).toBe(
      rdo.instruction('keyboard', DIAGNOSTIC_PARAMS.rdo),
    );
    expect(blockInstruction(reactionPlan(runSegment('rdo'), 9, ctx), 'keyboard').text).toBe(
      testFormatInstruction(50) + rdo.instruction('keyboard', DIAGNOSTIC_PARAMS.rdo),
    );
  });

  it('the stored params name the speed the block played', () => {
    const plan = planBlock(seg('free'), 4, 2, ctx);
    expect(JSON.parse(buildBlock(plan, 5, 'keyboard', new Map()).paramsJson)).toMatchObject({ periodMs: rdoPeriod(ctx.planSeed, ctx.segmentIndex, 2) });
    const { step } = buildBlock(plan, 5, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    expect(new Set(step.specs.map((t) => (t.stimulus.kind === 'rdo' ? t.stimulus.periodMs : null)))).toEqual(
      new Set([rdoPeriod(ctx.planSeed, ctx.segmentIndex, 2)]),
    );
  });
});

describe('diagnostic reaction blocks', () => {
  // A plan rate of marks never reaches a diagnostic (F15): the snapshots below hold with 'every'.
  const ctx = { layout: 'keyboard', scale: 1, diagnostic: true, ...SWAPPING, feedback: 'every' } as const;
  /** Plan and step of block 0, attempt 0 of every reaction segment of diagnostic n. */
  const diagnosticBlocks = (n: number) =>
    planDiagnostic(n).segments.flatMap((seg) => {
      if (!isReactionModule(seg.module)) return [];
      const plan = planBlock(seg, seg.fixedL ?? 0, 0, ctx);
      const { step } = buildBlock(plan, diagnosticBlockSeed(n, seg.module, 0, 0), 'keyboard', new Map());
      if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
      return [{ plan, step }];
    });
  const diagnosticSteps = (n: number) => diagnosticBlocks(n).map((b) => b.step);
  /** The diagnostic segment of `module` (diagnostic 1; the segments of every diagnostic are the same). */
  const diagnosticSegment = (module: ModuleId): Segment => {
    const seg = planDiagnostic(1).segments.find((s) => s.module === module);
    if (seg === undefined) throw new Error(`expected a ${module} segment`);
    return seg;
  };

  it('diagnostic reaction blocks are those of 0.2.0', () => {
    for (const n of [1, 2, 3]) {
      for (const { module, specs, layers } of diagnosticSteps(n)) {
        // The layer fields are listed one by one: a new field (noiseGate, …) must not change the snapshot.
        expect({ specs, noise: layers.noise, audio: layers.audio, gate: layers.gate }).toMatchSnapshot(`${String(n)} ${module}`);
      }
    }
  });

  it('diagnostic keys, legends and instructions are those of 0.2.0', () => {
    // The key mapping and the layout of the day (F9) must not reach a diagnostic: every diagnostic is pinned, as its
    // plan seed differs.
    for (const n of [1, 2, 3]) {
      for (const { plan, step } of diagnosticBlocks(n)) {
        const { keys, layout, legend, L } = step;
        expect({ keys, layout, legend, L, instruction: blockInstruction(plan, 'keyboard') }).toMatchSnapshot(`${String(n)} ${step.module} keys`);
      }
    }
  });

  it('diagnostic keys, legends and instructions on the mouse are those of 0.2.0 (T-R33)', () => {
    // The mouse serves up to two keys; Струп's three fall back to the keyboard with its note. The expected key of every
    // trial is pinned too: a key mapping (F9) must not reach a diagnostic on any layout.
    const mouse = { ...ctx, layout: 'mouse' } as const;
    for (const n of [1, 2, 3]) {
      for (const seg of planDiagnostic(n).segments) {
        if (!isReactionModule(seg.module)) continue;
        const plan = planBlock(seg, seg.fixedL ?? 0, 0, mouse);
        const { step } = buildBlock(plan, diagnosticBlockSeed(n, seg.module, 0, 0), 'mouse', new Map());
        if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
        const { keys, layout, legend, L } = step;
        const expected = step.specs.map((t) => (t.expected.kind === 'withhold' ? '-' : t.expected.key)).join(' ');
        expect({ keys, layout, legend, L, instruction: blockInstruction(plan, 'mouse'), expected }).toMatchSnapshot(
          `${String(n)} ${step.module} mouse keys`,
        );
      }
    }
  });

  it('the span protocol and the Горбов runs of the diagnostic keep their 0.2.0 parameters', () => {
    expect(SPAN_PROTOCOL_PARAMS).toMatchSnapshot('span protocol params');
    expect(planBlock(diagnosticSegment('memory'), 0, 0, ctx)).toMatchSnapshot('memory plan');
    const gorbov = diagnosticSegment('gorbov');
    // F10 adds `table: 'series'` (the three tasks share one table); the parameters are those of 0.2.0.
    for (const run of [0, 1, 2]) {
      expect(planBlock(gorbov, gorbov.fixedL ?? 0, run, ctx)).toMatchSnapshot(`gorbov run ${String(run)}`);
    }
  });

  it('the six number-series forms are pinned: shown terms and answer of all 120 items (F12)', () => {
    // A change of the generator, the checks or the schedule must not change a form unnoticed (spec §4.8).
    const seg = diagnosticSegment('numseries');
    const plan = planBlock(seg, 0, 0, ctx);
    const form = (seriesForm: number): string[] => {
      const { step } = buildBlock(plan, 0, 'keyboard', new Map(), { seriesForm });
      if (step.kind !== 'numseries_block') throw new Error(step.kind);
      return step.items.map((it, i) => `${String(i + 1)} ${it.family}: ${it.shown.join(', ')} → ${String(it.answer)}`);
    };
    for (let f = 0; f < SERIES_FORMS; f++) {
      const items = form(f);
      expect(items).toHaveLength(20);
      expect(items).toMatchSnapshot(`series form ${String(f)}`);
    }
    expect(form(1)).not.toEqual(form(0));
  });

  it('a diagnostic block takes DIAGNOSTIC_PARAMS, never params(fixedL)', () => {
    const spy = vi.spyOn(reactionModules.gonogo, 'params');
    try {
      const seg = planDiagnostic(1).segments.find((s) => s.module === 'gonogo') as Segment;
      expect(planBlock(seg, seg.fixedL ?? 0, 0, ctx)).toMatchObject({ kind: 'reaction', L: 10, params: DIAGNOSTIC_PARAMS.gonogo });
      expect(spy).not.toHaveBeenCalled();
      planBlock(freeSegment('gonogo'), 7, 0, { ...ctx, ...PLAIN, diagnostic: false });
      expect(spy).toHaveBeenCalledWith(7, 1);
    } finally {
      spy.mockRestore();
    }
  });

  it('a swapped segment plays swapped colours in training and free, never in a diagnostic', () => {
    const goOf = (plan: BlockPlan): Stimulus => {
      const { step } = buildBlock(plan, 9, 'keyboard', new Map());
      if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
      return (step.specs.find((t) => t.expected.kind === 'press') as TrialSpec).stimulus;
    };
    const green: Stimulus = { kind: 'shape', shape: 'circle', color: 'green' };
    const training: Segment = { module: 'gonogo', budgetMs: 360_000, purpose: 'reaction' };
    for (const seg of [training, freeSegment('gonogo')]) {
      const swapped = reactionPlan(seg, 12, { ...ctx, ...SWAPPING, diagnostic: false });
      expect(swapped.params).toEqual({ ...gonogo.params(12), swapped: true });
      expect(goOf(swapped)).toEqual(green);
      expect(reactionPlan(seg, 12, { ...ctx, ...PLAIN, diagnostic: false }).params).toEqual(gonogo.params(12));
    }
    // ctx has the swapping plan seed and segment: the diagnostic keeps its colours (the snapshots above too).
    const diag = reactionPlan(diagnosticSegment('gonogo'), 10, ctx);
    expect(diag.params).toBe(DIAGNOSTIC_PARAMS.gonogo);
    expect(goOf(diag)).toEqual({ kind: 'shape', shape: 'circle', color: 'red' });
  });

  it('the distractors of the diagnostic Помехоустойчивость are those of 0.2.0', () => {
    const box = { halfW: 16 / 9 / 2, halfH: 0.5 };
    for (const n of [1, 2, 3]) {
      const step = diagnosticSteps(n).find((s) => s.module === 'pomeh');
      if (step === undefined) throw new Error('expected a pomeh block');
      for (const t of [0, 610, 1220]) {
        expect(noiseFrame(DIAGNOSTIC_PARAMS.pomeh.noise, step.layers.seed, t, box)).toMatchSnapshot(`${String(n)} pomeh noise ${String(t)} ms`);
      }
    }
  });
});

describe('reaction blocks', () => {
  const ctx = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN } as const;
  const free = (module: Segment['module']): Segment => ({ module, budgetMs: 300_000, purpose: 'free' });

  it('keys come from keyCount', () => {
    expect(planBlock(free('pzmr'), 30, 0, ctx)).toMatchObject({ kind: 'reaction', keys: ['Space'] });
    // СЗМР: 3 colours on 2 keys at L 8, 4 keys at L 12 (F3).
    expect(planBlock(free('szmr'), 8, 0, ctx)).toMatchObject({ keys: ['KeyF', 'KeyJ'] });
    expect(planBlock(free('szmr'), 12, 0, ctx)).toMatchObject({ keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'] });
    // Струп: one key per colour.
    expect(planBlock(free('stroop'), 0, 0, ctx)).toMatchObject({ keys: ['KeyF', 'KeyJ'], layout: 'keyboard', size: 20 });
    expect(planBlock(free('stroop'), 4, 0, ctx)).toMatchObject({ keys: ['KeyD', 'KeyF', 'KeyJ'] });
    expect(planBlock(free('stroop'), 4, 0, { ...ctx, layout: 'mouse' })).toMatchObject({
      keys: ['KeyD', 'KeyF', 'KeyJ'],
      layout: 'keyboard',
    });
  });

  it('reaction step carries the legend', () => {
    const build = (module: Segment['module'], L: number, layout: 'keyboard' | 'pult' = 'keyboard') =>
      buildBlock(planBlock(free(module), L, 0, { ...ctx, layout }), 1, layout, new Map()).step;
    expect(build('stroop', 0)).toMatchObject({ kind: 'reaction_block', legend: 'красный — F · зелёный — J' });
    expect(build('stroop', 0, 'pult')).toMatchObject({ legend: 'красный — ← · зелёный — →' });
    expect(build('stroop', 8)).toMatchObject({ legend: null });
    expect(build('szmr', 0)).toMatchObject({ legend: null });
  });

  it('reaction step carries the module stressors and a layers seed', () => {
    const build = (module: Segment['module'], L: number, seed: number) =>
      buildBlock(planBlock(free(module), L, 0, ctx), seed, 'keyboard', new Map()).step;
    expect(build('pomeh', 8, 7)).toMatchObject({
      kind: 'reaction_block',
      layers: {
        noise: pomeh.params(8).noise,
        audio: { layers: ['hum'], gain: 0.5 },
        gate: 'noisy',
        noiseGate: 'noisy',
        seed: deriveSeed(7, 'layers'),
      },
    });
    expect(build('pomeh', 0, 7)).toMatchObject({ layers: { audio: null, gate: 'noisy', noiseGate: 'noisy' } });
    expect(build('rdo', 0, 7)).toMatchObject({ layers: { ...NO_STRESSORS, seed: deriveSeed(7, 'layers') } });
    expect(build('pzmr', 0, 7)).toMatchObject({ layers: { noise: null, audio: null, seed: deriveSeed(7, 'layers') } });
    // ПЗМР from band 3: the far figures on every trial (noiseGate all, F3).
    expect(build('pzmr', 16, 7)).toMatchObject({
      layers: { noise: pzmr.params(16).noise, audio: { layers: ['hum', 'beeps'], gain: 0.6 }, gate: 'all', noiseGate: 'all' },
    });
    // The noise is visual only on noisy trials: the block has both kinds.
    const step = build('pomeh', 8, 7);
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    expect(new Set(step.specs.map((t) => t.cond))).toEqual(new Set(['quiet', 'noisy']));
  });

  it('scoreReaction adds the per-condition statistics', () => {
    const { step } = buildBlock(planBlock(free('stroop'), 8, 0, ctx), 3, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    const scored = scoreReaction(step.specs, playTimeline(step.specs, perfectPlayer));
    expect(scored?.conditions).toEqual({
      incongruent: { n: 13, errors: 0, medianRt: 300 },
      congruent: { n: 7, errors: 0, medianRt: 300 },
    });
    const pz = pzmr.generateBlock(pzmr.params(0), createRng(1), 'keyboard', 3);
    expect(scoreReaction(pz, playTimeline(pz, perfectPlayer))?.conditions).toEqual({});
  });
});

describe('overload blocks', () => {
  const ctx = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN } as const;
  const seg = (module: Segment['module'], overload?: 'finisher' | 'mix'): Segment => ({
    module,
    budgetMs: 300_000,
    purpose: overload === 'finisher' ? 'finisher' : 'reaction',
    ...(overload === undefined ? {} : { overload }),
  });

  it('isOverloadBlock: every finisher block, the odd blocks of a mix, nothing else', () => {
    expect([0, 1, 2, 3].map((i) => isOverloadBlock(seg('szmr', 'finisher'), i))).toEqual([true, true, true, true]);
    expect([0, 1, 2, 3].map((i) => isOverloadBlock(seg('szmr', 'mix'), i))).toEqual([false, true, false, true]);
    expect([0, 1, 2, 3].map((i) => isOverloadBlock(seg('szmr'), i))).toEqual([false, false, false, false]);
  });

  it('РДО, tables and memory still overload at L + 3; a finisher plays at the level it is given', () => {
    expect(OVERLOAD_LEVEL_STEP).toBe(3);
    expect(planBlock(seg('rdo', 'mix'), 10, 0, ctx)).toMatchObject({ kind: 'reaction', L: 10, overload: false, load: null });
    expect(planBlock(seg('rdo', 'mix'), 10, 1, ctx)).toEqual({ ...planBlock(seg('rdo'), 13, 1, ctx), overload: true });
    expect(planBlock(seg('rdo', 'mix'), 10, 1, ctx)).toMatchObject({
      params: { ...rdo.params(13), periodMs: rdoPeriod(ctx.planSeed, ctx.segmentIndex, 1) },
      load: null,
    });
    expect(planBlock(seg('rdo', 'finisher'), 13, 0, ctx)).toMatchObject({ L: 13, overload: true, load: null });
    expect(planBlock(seg('rdo'), 10, 1, ctx)).toMatchObject({ L: 10, overload: false });
    expect(planBlock(seg('schulte', 'mix'), 4, 1, ctx)).toMatchObject({ kind: 'table', L: 7, overload: true });
    expect(planBlock(seg('gorbov', 'mix'), 4, 1, ctx)).toMatchObject({ kind: 'table', L: 7, task: 'red_down', overload: true });
    expect(planBlock(seg('memory', 'mix'), 9, 1, ctx)).toMatchObject({ kind: 'memory', L: 12, mode: memoryModeForBlock(0), overload: true });
    expect(planBlock(seg('memory', 'mix'), 9, 2, ctx)).toMatchObject({ kind: 'memory', L: 9, overload: false });
  });

  it('a memory mix gives every mode a normal and an overload block (W2-R27); other segments cycle by block index', () => {
    const modes = (overload: 'finisher' | 'mix' | undefined) =>
      Array.from({ length: 8 }, (_, i) => planBlock(seg('memory', overload), 9, i, ctx)).map((p) =>
        p.kind === 'memory' ? `${p.mode}${p.overload ? '+3' : ''}` : p.kind,
      );
    expect(modes('mix')).toEqual(['digits', 'digits+3', 'positions', 'positions+3', 'card3x3', 'card3x3+3', 'letters', 'letters+3']);
    const cycle = ['digits', 'positions', 'card3x3', 'letters', 'digits', 'positions', 'card3x3', 'letters'];
    expect(modes(undefined)).toEqual(cycle);
    expect(modes('finisher')).toEqual(cycle.map((m) => m + '+3'));
  });

  it('«what changed» after a memory block names the mode of the next block at lAfter (F13, T-R78)', () => {
    // Digits at L 8, then positions: the next block plays positions at L 9.
    const digits = planBlock(seg('memory'), 8, 0, ctx);
    expect(digits).toMatchObject({ kind: 'memory', mode: 'digits' });
    expect(levelChanges('memory', 8, 9, digits, ctx, null)).toEqual([
      { label: 'Режим', from: 'цифры', to: 'позиции' },
      { label: 'Показ', from: '663 мс на элемент', to: '630 мс на элемент' },
    ]);
    // In a mix the next normal block plays the next mode too, after the overload block of the same mode.
    const mixed = planBlock(seg('memory', 'mix'), 8, 0, ctx);
    expect(levelChanges('memory', 8, 9, mixed, ctx, null)).toEqual(levelChanges('memory', 8, 9, digits, ctx, null));
    const overloaded = planBlock(seg('memory', 'mix'), 8, 1, ctx);
    expect(overloaded).toMatchObject({ mode: 'digits', overload: true });
    expect(levelChanges('memory', 11, 11, overloaded, ctx, null)[0]).toEqual({ label: 'Режим', from: 'цифры', to: 'позиции' });
    // After letters the cycle starts again with digits.
    expect(levelChanges('memory', 8, 8, planBlock(seg('memory'), 8, 3, ctx), ctx, null)).toEqual([
      { label: 'Режим', from: 'буквы', to: 'цифры' },
      { label: 'Длина ряда', from: '5', to: '6' },
    ]);
    // The span check of a diagnostic plays digits every time.
    const span = planBlock(seg('memory'), 8, 0, { ...ctx, diagnostic: true });
    expect(levelChanges('memory', 8, 8, span, { ...ctx, diagnostic: true }, null)).toEqual([]);
  });

  it('an overload reaction block adds the finisher sound for every trial; the noise keeps its own trials (W2-R10)', () => {
    const build = (module: Segment['module'], L: number, overload?: 'finisher' | 'mix') =>
      buildBlock(planBlock(seg(module, overload), L, 0, ctx), 7, 'keyboard', new Map()).step;
    expect(build('pzmr', 5, 'finisher')).toMatchObject({
      layers: { noise: null, audio: FINISHER_AUDIO, gate: 'all', seed: deriveSeed(7, 'layers') },
    });
    // The load of the next band (band 5 at L 18: hum, beeps and metronome at 0.75) with the finisher sound.
    const pomehStep = build('pomeh', 18, 'finisher');
    expect(pomeh.params(18, 5).audio).toEqual({ layers: ['hum', 'beeps', 'metronome'], gain: 0.75 });
    expect(pomehStep).toMatchObject({
      layers: {
        noise: pomeh.params(18, 5).noise,
        audio: { layers: ['hum', 'beeps', 'metronome', 'babble'], gain: 0.8 },
        gate: 'all',
        noiseGate: 'noisy',
      },
    });
    // A band module's noise keeps its every-trial gate; ПЗМР at L 12 plays band 4, the far figures and its own sound.
    expect(build('pzmr', 12, 'finisher')).toMatchObject({
      layers: { noise: pzmr.params(12, 4).noise, audio: { layers: ['hum', 'beeps', 'babble'], gain: 0.8 }, noiseGate: 'all' },
    });
    if (pomehStep.kind !== 'reaction_block') throw new Error('expected a reaction block');
    // Quiet trials stay visually quiet: the trial conditions do not change (band 5 adds only the metronome).
    const normal = build('pomeh', 18);
    if (normal.kind !== 'reaction_block') throw new Error('expected a reaction block');
    expect(pomehStep.specs).toEqual(normal.specs);
    expect(pomeh.params(36).audio?.layers).toEqual(['hum', 'beeps', 'metronome', 'babble']);
    expect(build('pomeh', 36, 'finisher')).toMatchObject({
      layers: { audio: { layers: ['hum', 'beeps', 'metronome', 'babble'], gain: 1 }, gate: 'all' },
    });
  });

  it('an overload table or memory block changes only the level', () => {
    const table = buildBlock(planBlock(seg('schulte', 'finisher'), 7, 0, ctx), 3, 'keyboard', new Map());
    const plain = buildBlock(planBlock(seg('schulte'), 7, 0, ctx), 3, 'keyboard', new Map());
    expect(table).toEqual(plain);
    const memory = buildBlock(planBlock(seg('memory', 'finisher'), 9, 0, ctx), 3, 'keyboard', new Map());
    expect(memory).toEqual(buildBlock(planBlock(seg('memory'), 9, 0, ctx), 3, 'keyboard', new Map()));
  });

  it('the instruction of an overload table or memory block starts with OVERLOAD_PREFIX', () => {
    expect(OVERLOAD_PREFIX).toBe('Блок с перегрузкой: уровень на 3 выше обычного. ');
    for (const module of ['gorbov', 'schulte', 'memory'] as const) {
      const normal = blockInstruction(planBlock(seg(module), 5, 0, ctx), 'keyboard');
      const over = blockInstruction(planBlock(seg(module, 'finisher'), 5, 0, ctx), 'keyboard');
      expect(over).toEqual({ text: OVERLOAD_PREFIX + normal.text, keysHint: normal.keysHint });
    }
  });

  it('the instruction of an overload reaction block announces the sound it plays (M1) and, in a band module, the load (Р16)', () => {
    expect(OVERLOAD_SOUND_PREFIX).toBe('Блок с перегрузкой: уровень на 3 выше обычного, со звуковыми помехами. Надень наушники. ');
    for (const module of REACTION_MODULE_IDS) {
      for (const overload of ['finisher', 'mix'] as const) {
        const plan = planBlock(seg(module, overload), 5, 1, ctx);
        if (plan.kind !== 'reaction') throw new Error('a reaction plan');
        // The module's own text without its sound note (M2): the prefix announces the sound.
        const normal = blockInstruction({ ...plan, overload: false }, 'keyboard');
        const own = reactionModules[module].instruction('keyboard', plan.params, true);
        // A band module plays the next band's load, named by the prefix and by the load line at the end.
        // РДО names the speed of its slot (T-R61).
        const text =
          plan.load === null
            ? `${OVERLOAD_SOUND_PREFIX}${own} ${rdoSpeedNote((plan.params as { periodMs: number }).periodMs)}`
            : overloadBandPrefix(plan.load.loadBandLabel ?? '') + own + ` Нагрузка: ${plan.load.loadBandLabel ?? ''}.`;
        expect(plan.load === null, module).toBe(module === 'rdo');
        expect(blockInstruction(plan, 'keyboard')).toEqual({ text, keysHint: normal.keysHint });
        const built = buildBlock(plan, 3, 'keyboard', new Map());
        expect(built.step.kind === 'reaction_block' && built.step.layers.audio).toBeTruthy();
      }
    }
  });

  it('a band that shares the load of the band below it has chain 1.0: its overload only adds the sound (T-R25)', () => {
    for (const module of BAND_MODULES) {
      const bands = bandModules[module].bands ?? [];
      bands.forEach((b, i) => {
        if (i > 0 && b.label === bands[i - 1]?.label) expect(b.chain, `${module} band ${String(i)}`).toBe(1);
      });
    }
    // ПЗМР band 0 → 1: the same red circle, the same window.
    const plan = planBlock(seg('pzmr', 'finisher'), 2, 0, { ...ctx, floors: () => 400 });
    expect(plan).toMatchObject({ load: { band: 0, loadBand: 1, bandLabel: 'красный круг', loadBandLabel: 'красный круг', floorMs: 400 } });
    // At the ladder's last band there is no next one: the overload plays that band's load.
    expect(planBlock(seg('pzmr', 'finisher'), 50, 0, ctx)).toMatchObject({ L: 50, load: { band: 12, loadBand: 12 } });
  });
});

describe('the personal window floor and the overload band (F3)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  /** Floors that answer `value` and note what they were asked. */
  const recording = (value: number | null): { floors: WindowFloors; asked: Array<[ReactionModuleId, number]> } => {
    const asked: Array<[ReactionModuleId, number]> = [];
    return {
      asked,
      floors: (module, band) => {
        asked.push([module, band]);
        return value;
      },
    };
  };

  it('floorsFrom: bandFloors of the stored clean hits with the module\'s ladder; null without bands', () => {
    const rts = (n: number, v: number): string => JSON.stringify({ cleanHitRts: Array<number>(n).fill(v) });
    const past = pastBlocks(
      [
        block('a', 't', '2026-10-10T09:01:00', { module: 'szmr', paramsJson: '{"band":1}', summaryJson: rts(20, 500) }),
        block('b', 't', '2026-10-10T09:02:00', { module: 'pzmr', paramsJson: '{"band":0}', summaryJson: rts(14, 300) }),
        block('c', 't', '2026-10-10T09:03:00', { module: 'rdo', paramsJson: '{"band":0}', summaryJson: rts(20, 300) }),
      ],
      [session('t', '2026-10-10T09:00:00')],
    );
    const floors = floorsFrom(past);
    // СЗМР: band 1 has its own 20 hits; band 0 none; band 2 by chain × 1.1, band 3 × 1.1 again.
    expect([0, 1, 2, 3].map((b) => floors('szmr', b))).toEqual([null, 600, 660, expect.closeTo(726, 9)]);
    // ПЗМР: 14 hits are not enough for band 0.
    expect(floors('pzmr', 0)).toBeNull();
    expect(floors('rdo', 0)).toBeNull();
    // A new WindowFloors reads the blocks stored since: 15 hits, P80 the 12th of them.
    appendPast(past, block('e', 'now', '2026-10-15T09:01:00', { module: 'pzmr', paramsJson: '{"band":0}', summaryJson: rts(1, 310) }), 'free');
    expect(floorsFrom(past)('pzmr', 0)).toBeCloseTo(1.2 * 300, 9);
  });

  it('levelFloors (T-R78): the stored window of the latest training or free block on the band, else of the nearest band below, else above', () => {
    const at = (m: number): string => `2026-10-10T09:${String(m).padStart(2, '0')}:00`;
    const params = (band: number, windowMs: unknown): string => JSON.stringify({ band, windowMs, noise: null });
    const rows = [
      block('a', 't', at(1), { module: 'pzmr', paramsJson: params(7, 340) }),
      block('b', 'f', at(2), { module: 'pzmr', paramsJson: params(7, 330) }),
      // Not a training window: a diagnostic, a test-format run (the frozen parameters), a block of an unknown session.
      block('c', 'd', at(3), { module: 'pzmr', paramsJson: params(7, 1000) }),
      block('e', 't', at(4), { module: 'pzmr', flags: ['test_format'], paramsJson: params(7, 1000) }),
      block('g', 'x', at(5), { module: 'pzmr', paramsJson: params(7, 900) }),
      // Counted: an overload block plays its own band's window, a block counted as 0 after Esc the one it was given.
      block('h', 't', at(6), { module: 'szmr', flags: ['overload'], paramsJson: params(5, 400) }),
      block('i', 't', at(7), { module: 'szmr', flags: ['discarded'], paramsJson: params(9, 250) }),
      // Unreadable: no band (0.2.0), a window that is no positive number, damaged params.
      block('j', 't', at(8), { module: 'gonogo', paramsJson: '{"windowMs":500}' }),
      block('k', 't', at(9), { module: 'gonogo', paramsJson: params(2, '500') }),
      block('l', 't', at(10), { module: 'gonogo', paramsJson: params(3, 0) }),
      block('m', 't', at(11), { module: 'gonogo', paramsJson: '{not json' }),
      block('n', 't', at(12), { module: 'rdo', paramsJson: params(2, 60) }),
    ];
    const sessions = [session('t', at(0)), session('f', at(0), { kind: 'free' }), session('d', at(0), { kind: 'diagnostic' })];
    const floors = levelFloors(sessions, rows);
    // The latest of band 7, whatever came after it in diagnostics and runs.
    expect(floors('pzmr', 7)).toBe(330);
    // No window on band 8: the nearest band below has one; none on bands 0–6: the nearest band above.
    expect(floors('pzmr', 8)).toBe(330);
    expect(floors('pzmr', 3)).toBe(330);
    expect([4, 5, 6, 9, 12].map((b) => floors('szmr', b))).toEqual([400, 400, 400, 250, 250]);
    expect(floors('gonogo', 2)).toBeNull();
    expect(floors('stroop', 0)).toBeNull();
    // РДО has no bands.
    expect(floors('rdo', 2)).toBeNull();
    expect(levelFloors([], rows)('pzmr', 7)).toBeNull();
  });

  it('the window is the larger of the nominal and the floor', () => {
    const high = recording(412);
    const plan = reactionPlan(freeSegment('pzmr'), 12, { ...ctx, floors: high.floors });
    expect(high.asked).toEqual([['pzmr', 3]]);
    expect(plan.params).toEqual({ ...pzmr.params(12), windowMs: 412 });
    expect(plan.load).toEqual({ band: 3, bandLabel: 'интервал 0,3–3 с, помехи', loadBand: null, loadBandLabel: null, nominalWindowMs: 233, floorMs: 412 });
    const { step, paramsJson } = buildBlock(plan, 5, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    expect(step.specs.map((t) => t.windowMs)).toEqual(Array<number>(15).fill(412));
    expect(JSON.parse(paramsJson)).toEqual({ ...pzmr.params(12), windowMs: 412, layout: 'keyboard', nominalWindowMs: 233, floorMs: 412 });

    const low = reactionPlan(freeSegment('pzmr'), 12, { ...ctx, floors: () => 200 });
    expect(low.params).toEqual(pzmr.params(12));
    expect(low.load).toMatchObject({ nominalWindowMs: 233, floorMs: 200 });
    // The window takes round(floor).
    expect(reactionPlan(freeSegment('pzmr'), 12, { ...ctx, floors: () => 411.6 }).params).toMatchObject({ windowMs: 412 });
    // No floor of the band, or no floors at all: the nominal window and floorMs null.
    expect(reactionPlan(freeSegment('pzmr'), 12, { ...ctx, floors: () => null }).load).toMatchObject({ floorMs: null, nominalWindowMs: 233 });
    const none = reactionPlan(freeSegment('pzmr'), 12, ctx);
    expect([none.params, none.load?.floorMs]).toEqual([pzmr.params(12), null]);
    expect(JSON.parse(buildBlock(none, 5, 'keyboard', new Map()).paramsJson)).toMatchObject({ windowMs: 233, nominalWindowMs: 233, floorMs: null });
  });

  it('a swapped Go/No-Go keeps its colours under the floor', () => {
    const plan = reactionPlan(freeSegment('gonogo'), 16, { ...ctx, ...SWAPPING, floors: () => 500 });
    expect(plan.params).toMatchObject({ swapped: true, windowMs: 500, bandLabel: 'no-go — зелёный квадрат, интервал 0,3–1 с' });
    expect(plan.load).toMatchObject({ band: 4, bandLabel: 'no-go — зелёный квадрат, интервал 0,3–1 с', nominalWindowMs: 207, floorMs: 500 });
  });

  it('an overload block of a band module plays the next band\'s load at the window of its own band', () => {
    const { floors, asked } = recording(null);
    const own: WindowFloors = (module, band) => floors(module, band) ?? (band === 2 ? 700 : 900);
    const mix: Segment = { module: 'szmr', budgetMs: 300_000, purpose: 'reaction', overload: 'mix' };
    const plan = planBlock(mix, 9, 1, { ...ctx, floors: own });
    if (plan.kind !== 'reaction') throw new Error('expected a reaction plan');
    expect(asked).toEqual([['szmr', 2]]);
    expect(plan).toMatchObject({ L: 9, overload: true, keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'], size: 20 });
    // The segment's key mapping for the four colours it plays (F9).
    const { mapping } = szmr.withMapping?.(szmr.params(9, 3), deriveSeed(ctx.planSeed, 'map:' + String(ctx.segmentIndex))) ?? szmr.params(9, 3);
    expect(plan.params).toEqual({ ...szmr.params(9, 3), windowMs: 700, mapping });
    expect(plan.params).toMatchObject({ nColors: 4, nKeys: 4, band: 3 });
    expect(plan.load).toEqual({
      band: 2,
      bandLabel: '3 цвета на 2 клавиши',
      loadBand: 3,
      loadBandLabel: '4 цвета на 4 клавиши',
      nominalWindowMs: 431,
      floorMs: 700,
    });
    expect(JSON.parse(buildBlock(plan, 5, 'keyboard', new Map()).paramsJson)).toEqual({
      ...szmr.params(9, 3),
      mapping,
      layout: 'keyboard',
      band: 2,
      bandLabel: '3 цвета на 2 клавиши',
      loadBand: 3,
      loadBandLabel: '4 цвета на 4 клавиши',
      windowMs: 700,
      nominalWindowMs: 431,
      floorMs: 700,
    });
    // The blocks around it play the segment level on their own band; a finisher plays every block like this one.
    expect(planBlock(mix, 9, 0, { ...ctx, floors: own })).toMatchObject({ L: 9, overload: false, load: { band: 2, loadBand: null } });
    const finisher: Segment = { ...mix, purpose: 'finisher', overload: 'finisher' };
    expect(planBlock(finisher, 9, 0, { ...ctx, floors: own })).toEqual(plan);
    // The instruction: the overload prefix with the load it plays, the module text, the load line.
    expect(blockInstruction(plan, 'keyboard').text).toBe(
      overloadBandPrefix('4 цвета на 4 клавиши') + szmr.instruction('keyboard', plan.params as SzmrParams, true) + ' Нагрузка: 4 цвета на 4 клавиши.',
    );
  });

  it('the instruction of a band module ends with the load line; РДО and a diagnostic have none', () => {
    const at = (module: ReactionModuleId, L: number, c: PlanContext = ctx): string => blockInstruction(reactionPlan(freeSegment(module), L, c), 'keyboard').text;
    // The module's text for the block's own parameters (the segment's key mapping, F9).
    const szmrParams = reactionPlan(freeSegment('szmr'), 0, ctx).params as SzmrParams;
    expect(at('szmr', 0)).toBe(szmr.instruction('keyboard', szmrParams) + ' Нагрузка: 2 цвета на 2 клавиши.');
    expect(at('szmr', 0).endsWith('Нажимай нужную как можно быстрее. Нагрузка: 2 цвета на 2 клавиши.')).toBe(true);
    expect(at('pzmr', 12)).toBe(pzmr.instruction('keyboard', pzmr.params(12)) + ' Нагрузка: интервал 0,3–3 с, помехи.');
    expect(at('rdo', 5)).toBe(`${rdo.instruction('keyboard', rdo.params(5))} ${rdoSpeedNote(rdoPeriod(ctx.planSeed, ctx.segmentIndex, 0))}`);
    const diagnostic = planDiagnostic(1).segments.find((s) => s.module === 'szmr') as Segment;
    expect(blockInstruction(reactionPlan(diagnostic, 0, { ...ctx, diagnostic: true }), 'keyboard').text).toBe(
      reactionModules.szmr.instruction('keyboard', DIAGNOSTIC_PARAMS.szmr),
    );
  });

  it('a diagnostic and a test-format run never get a floor', () => {
    const { floors, asked } = recording(999);
    const diagnostic: PlanContext = { ...ctx, diagnostic: true, floors };
    for (const seg of planDiagnostic(1).segments) {
      if (!isReactionModule(seg.module)) continue;
      const plan = reactionPlan(seg, seg.fixedL ?? 0, diagnostic);
      expect(plan.params, seg.module).toBe(DIAGNOSTIC_PARAMS[seg.module]);
      expect(plan.load, seg.module).toBeNull();
    }
    // A test-format run of a training plan plays the frozen parameters too, whatever the floors say (F4).
    for (const module of TEST_FORMAT_ORDER) {
      const plan = reactionPlan(runSegment(module), 6, { ...ctx, floors });
      expect(plan.params, module).toBe(DIAGNOSTIC_PARAMS[module]);
      expect(plan.load, module).toBeNull();
    }
    expect(asked).toEqual([]);
    // The snapshots of the diagnostic blocks above pin the trials themselves.
  });
});

describe('test-format runs (F4)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };

  it('a run plays DIAGNOSTIC_PARAMS at the diagnostic volume at its level; the instruction opens with the run\'s text', () => {
    const plan = reactionPlan(runSegment('szmr'), 9, ctx);
    expect(plan).toMatchObject({ kind: 'reaction', L: 9, size: 70, practice: 5, overload: false, load: null, testFormat: true, keys: ['KeyF', 'KeyJ'] });
    expect(plan.params).toBe(DIAGNOSTIC_PARAMS.szmr);
    expect(blockInstruction(plan, 'keyboard')).toEqual({
      text: testFormatInstruction(70) + reactionModules.szmr.instruction('keyboard', DIAGNOSTIC_PARAMS.szmr),
      keysHint: 'F, J',
    });
    const { step } = buildBlock(plan, 3, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    expect([step.specs.length, step.specs.filter((t) => t.practice === true).length]).toEqual([75, 5]);
    // РДО: its 3000 ms period and its block of 50.
    const rdoRun = reactionPlan(runSegment('rdo'), 14, ctx);
    expect(rdoRun).toMatchObject({ params: DIAGNOSTIC_PARAMS.rdo, size: 50, testFormat: true });
    expect(blockInstruction(rdoRun, 'keyboard').text).toBe(testFormatInstruction(50) + rdo.instruction('keyboard', DIAGNOSTIC_PARAMS.rdo));
    // Other blocks are no runs.
    expect(reactionPlan(freeSegment('szmr'), 9, ctx).testFormat).toBe(false);
    expect(reactionPlan(planDiagnostic(1).segments[1] as Segment, 0, { ...ctx, diagnostic: true }).testFormat).toBe(false);
  });

  it('a run never swaps the Go/No-Go colours, not even in a segment the plan seed swaps in training (T-R42)', () => {
    const swapping: PlanContext = { ...ctx, ...SWAPPING };
    expect(isSwappedSegment(swapping.planSeed, swapping.segmentIndex)).toBe(true);
    expect(reactionPlan(freeSegment('gonogo'), 12, swapping).params).toMatchObject({ swapped: true });
    const plan = reactionPlan(runSegment('gonogo'), 12, swapping);
    expect(plan.params).toBe(DIAGNOSTIC_PARAMS.gonogo);
    const { step } = buildBlock(plan, 9, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    const go = new Set(step.specs.flatMap((t) => (t.expected.kind === 'press' ? [JSON.stringify(t.stimulus)] : [])));
    expect([...go]).toEqual([JSON.stringify({ kind: 'shape', shape: 'circle', color: 'red' })]);
  });
});

describe('the mark after a trial (F15)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN, feedback: 'every' };
  const training = (module: ReactionModuleId): Segment => ({ module, budgetMs: 300_000, purpose: 'reaction', practiceTrials: 3 });
  const specsOf = (seg: Segment, c: PlanContext, seed = 9): TrialSpec[] => {
    const { step } = buildBlock(planBlock(seg, 6, 0, c), seed, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    return step.specs;
  };
  const flags = (specs: readonly TrialSpec[]): (boolean | undefined)[] => specs.map((t) => t.feedback);

  it('the six modules with marks: not РДО', () => {
    expect(FEEDBACK_MODULES).toEqual(['pzmr', 'szmr', 'gonogo', 'stroop', 'taskswitch', 'pomeh']);
  });

  it("'every': every trial of a training or free block is marked, the practice trials too", () => {
    for (const module of FEEDBACK_MODULES) {
      for (const seg of [training(module), freeSegment(module), { ...training(module), purpose: 'finisher' as const, overload: 'finisher' as const }]) {
        const specs = specsOf(seg, ctx);
        expect(specs.length, `${module} ${seg.purpose}`).toBeGreaterThan(0);
        expect(new Set(flags(specs)), `${module} ${seg.purpose}`).toEqual(new Set([true]));
      }
      expect(specsOf(training(module), ctx).filter((t) => t.practice === true)).toHaveLength(3);
    }
  });

  it("'half': trial i by the i-th draw of the block's 'feedback' stream, in order; the same seed gives the same flags", () => {
    const half = { ...ctx, feedback: 'half' as const };
    for (const module of FEEDBACK_MODULES) {
      const specs = specsOf(training(module), half, 77);
      const rng = createRng(deriveSeed(77, 'feedback'));
      expect(flags(specs), module).toEqual(specs.map(() => rng.next() < 0.5));
      expect(specsOf(training(module), half, 77)).toEqual(specs);
    }
    const all = FEEDBACK_MODULES.flatMap((m) => flags(specsOf(training(m), half, 5)));
    expect(all.filter((f) => f === true).length / all.length).toBeGreaterThan(0.3);
    expect(all.filter((f) => f === true).length / all.length).toBeLessThan(0.7);
  });

  it('marks change nothing else: the trials are those of a block without them', () => {
    for (const module of FEEDBACK_MODULES) {
      const plain = specsOf(training(module), { ...ctx, feedback: 'none' });
      expect(plain.some((t) => 'feedback' in t), module).toBe(false);
      for (const rate of ['every', 'half'] as const) {
        const marked = specsOf(training(module), { ...ctx, feedback: rate });
        expect(marked.map((t) => ({ ...t, feedback: undefined })), `${module} ${rate}`).toEqual(plain.map((t) => ({ ...t, feedback: undefined })));
      }
    }
  });

  it('none in РДО, a warm-up, a test-format run or a diagnostic', () => {
    const none = (specs: readonly TrialSpec[]): boolean => specs.every((t) => !('feedback' in t));
    expect(none(specsOf(training('rdo'), ctx))).toBe(true);
    expect(none(specsOf(freeSegment('rdo'), ctx))).toBe(true);
    expect(none(specsOf({ module: 'pzmr', budgetMs: 120_000, purpose: 'warmup' }, ctx))).toBe(true);
    for (const module of TEST_FORMAT_ORDER) expect(none(specsOf(runSegment(module), ctx)), module).toBe(true);
    for (const seg of planDiagnostic(1).segments.filter((x) => isReactionModule(x.module))) {
      expect(none(specsOf(seg, { ...ctx, diagnostic: true })), seg.module).toBe(true);
    }
    expect(reactionPlan(training('szmr'), 6, ctx).feedback).toBe('every');
    expect(reactionPlan(training('rdo'), 6, ctx).feedback).toBe('none');
  });
});

describe('the key mapping of a segment (F9)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  const mapSeed = (c: PlanContext): number => deriveSeed(c.planSeed, 'map:' + String(c.segmentIndex));
  const mappingOf = (plan: BlockPlan): unknown => (plan.kind === 'reaction' ? (plan.params as { mapping?: unknown }).mapping : undefined);
  const withMapping = <P,>(module: ReactionModuleId, p: P, seed: number): P => {
    const mod = reactionModules[module];
    if (mod.withMapping === undefined) throw new Error(`${module} maps its keys`);
    return mod.withMapping(p, seed) as P;
  };

  it('one mapping for the whole segment, its overload block and a band change inside it included', () => {
    // СЗМР at L 9 is band 2 (3 colours on 2 keys); the overload block of the mix plays band 3 (4 on 4).
    const mix: Segment = { module: 'szmr', budgetMs: 300_000, purpose: 'reaction', overload: 'mix' };
    const seed = mapSeed(ctx);
    expect(mappingOf(planBlock(mix, 9, 0, ctx))).toEqual(withMapping('szmr', szmr.params(9), seed).mapping);
    expect(mappingOf(planBlock(mix, 9, 1, ctx))).toEqual(withMapping('szmr', szmr.params(9, 3), seed).mapping);
    expect(mappingOf(planBlock(mix, 9, 2, ctx))).toEqual(mappingOf(planBlock(mix, 9, 0, ctx)));
    // The level reaches band 3 in the segment: its mapping comes from the same seed (the overload block's one).
    expect(mappingOf(planBlock(mix, 12, 4, ctx))).toEqual(mappingOf(planBlock(mix, 9, 1, ctx)));
    for (const [module, L] of [['stroop', 4], ['pomeh', 12], ['szmr', 24]] as const) {
      const p = reactionModules[module].params(L);
      expect(mappingOf(planBlock(freeSegment(module), L, 3, ctx)), module).toEqual((withMapping(module, p, seed) as { mapping: unknown }).mapping);
    }
    // Each segment draws its own: over a few segments the mappings differ.
    const segments = [0, 1, 2, 3, 4, 5].map((segmentIndex) => JSON.stringify(mappingOf(planBlock(freeSegment('szmr'), 24, 0, { ...ctx, segmentIndex }))));
    expect(new Set(segments).size).toBeGreaterThan(1);
  });

  it('the trials take the keys of the mapping', () => {
    const plan = reactionPlan(freeSegment('szmr'), 12, ctx);
    const { step } = buildBlock(plan, 8, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    const mapping = (plan.params as { mapping: number[] }).mapping;
    for (const t of step.specs) {
      if (t.stimulus.kind !== 'shape' || t.expected.kind !== 'press') throw new Error('a СЗМР trial');
      expect(t.expected.key).toBe(plan.keys[mapping[['red', 'green', 'yellow', 'blue'].indexOf(t.stimulus.color)] as number]);
    }
  });

  it('the diagnostic, a test-format run and a warm-up keep the canonical mapping', () => {
    for (const module of ['szmr', 'stroop', 'pomeh'] as const) {
      const diagnosticSeg = planDiagnostic(1).segments.find((s) => s.module === module) as Segment;
      expect(mappingOf(planBlock(diagnosticSeg, diagnosticSeg.fixedL ?? 0, 0, { ...ctx, diagnostic: true })), module).toBeNull();
    }
    expect(mappingOf(planBlock(runSegment('szmr'), 20, 0, ctx))).toBeNull();
    // A warm-up of a module with a mapping keeps the canonical one too (the planner warms up ПЗМР only).
    expect(mappingOf(planBlock({ module: 'szmr', budgetMs: 120_000, purpose: 'warmup' }, 20, 0, ctx))).toBeNull();
  });

  it('Go/No-Go, ПЗМР, Переключение and РДО map no keys; the Go/No-Go swap stays its own draw (F8)', () => {
    for (const module of ['gonogo', 'pzmr', 'taskswitch', 'rdo'] as const) expect('withMapping' in reactionModules[module], module).toBe(false);
    expect(reactionPlan(freeSegment('gonogo'), 12, { ...ctx, ...SWAPPING }).params).toEqual({ ...gonogo.params(12), swapped: true });
    expect(reactionPlan(freeSegment('gonogo'), 12, ctx).params).toEqual(gonogo.params(12));
  });

  it('paramsJson names the layout the block played and its mapping', () => {
    const stored = (plan: BlockPlan, layout: LayoutId = 'keyboard'): Record<string, unknown> =>
      JSON.parse(buildBlock(plan, 5, layout, new Map()).paramsJson) as Record<string, unknown>;
    const free = reactionPlan(freeSegment('szmr'), 0, ctx);
    expect(stored(free)).toMatchObject({ layout: 'keyboard', mapping: (free.params as { mapping: unknown }).mapping });
    // The mouse serves two keys; four go to the keyboard: the layout the block played.
    expect(stored(reactionPlan(freeSegment('szmr'), 0, { ...ctx, layout: 'mouse' }), 'mouse')).toMatchObject({ layout: 'mouse' });
    expect(stored(reactionPlan(freeSegment('szmr'), 12, { ...ctx, layout: 'mouse' }), 'mouse')).toMatchObject({ layout: 'keyboard' });
    expect(stored(reactionPlan(freeSegment('rdo'), 0, { ...ctx, layout: 'pult' }), 'pult')).toMatchObject({ layout: 'pult' });
    const diagnosticSeg = planDiagnostic(1).segments.find((s) => s.module === 'szmr') as Segment;
    expect(stored(reactionPlan(diagnosticSeg, 0, { ...ctx, diagnostic: true }))).toMatchObject({ layout: 'keyboard', mapping: null });
  });
});

describe('stimulus jitter (F9)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  /** A training segment with 3 practice trials: the jitter covers them too. */
  const practiced = (module: ReactionModuleId): Segment => ({ module, budgetMs: 300_000, purpose: 'reaction', practiceTrials: 3 });
  const specsOf = (plan: BlockPlan, seed: number): TrialSpec[] => {
    const { step } = buildBlock(plan, seed, 'keyboard', new Map());
    if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
    return step.specs;
  };
  /** The jitter stream of a block seed (Справочник F9). */
  const stream = (seed: number, n: number): { dx: number; dy: number; scale: number }[] => {
    const rng = createRng(deriveSeed(seed, 'jitter'));
    return Array.from({ length: n }, () => {
      const dx = (2 * rng.next() - 1) * 0.15;
      const dy = (2 * rng.next() - 1) * 0.15;
      return { dx, dy, scale: 0.9 + 0.2 * rng.next() };
    });
  };
  const POSITION_MODULES = ['pzmr', 'szmr', 'gonogo', 'stroop', 'taskswitch'] as const;

  it('jitter stays within ±0.15 and 0.9–1.1 and depends only on the block seed', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), fc.constantFrom(...POSITION_MODULES), fc.integer({ min: 0, max: 40 }), (seed, module, L) => {
        const specs = specsOf(planBlock(practiced(module), L, 0, ctx), seed);
        const jitter = specs.map((t) => t.jitter);
        expect(jitter).toEqual(stream(seed, specs.length));
        for (const j of jitter) {
          if (j === undefined) throw new Error('every trial jittered');
          expect(Math.abs(j.dx)).toBeLessThanOrEqual(0.15);
          expect(Math.abs(j.dy)).toBeLessThanOrEqual(0.15);
          expect(j.scale).toBeGreaterThanOrEqual(0.9);
          expect(j.scale).toBeLessThanOrEqual(1.1);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('Помехоустойчивость: the size only (dx = dy = 0), its figures stand around the centre', () => {
    for (const L of [0, 12, 30]) {
      const specs = specsOf(planBlock(practiced('pomeh'), L, 0, ctx), 11);
      expect(specs.map((t) => t.jitter)).toEqual(stream(11, specs.length).map(({ scale }) => ({ dx: 0, dy: 0, scale })));
    }
  });

  it('none in РДО, a warm-up, a test-format run or a diagnostic', () => {
    const none = (plan: BlockPlan): void => {
      expect(plan.kind === 'reaction' && plan.jitter).toBe('none');
      expect(specsOf(plan, 4).every((t) => !('jitter' in t))).toBe(true);
    };
    none(planBlock(practiced('rdo'), 5, 0, ctx));
    none(planBlock({ module: 'pzmr', budgetMs: 120_000, purpose: 'warmup' }, 5, 0, ctx));
    none(planBlock(runSegment('szmr'), 9, 0, ctx));
    for (const seg of planDiagnostic(1).segments) {
      if (isReactionModule(seg.module)) none(planBlock(seg, seg.fixedL ?? 0, 0, { ...ctx, diagnostic: true }));
    }
  });

  it('jitter changes nothing else: the trials are those of the module with the block seed', () => {
    for (const module of [...POSITION_MODULES, 'pomeh'] as const) {
      const plan = reactionPlan(freeSegment(module), 10, ctx);
      // toEqual leaves out undefined fields.
      const specs = specsOf(plan, 21).map((t) => ({ ...t, jitter: undefined }));
      expect(specs).toEqual(reactionModules[module].generateBlock(plan.params, createRng(21), 'keyboard', plan.size));
    }
  });
});

describe('the stored block size (T-R48)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  const storedTrials = (plan: BlockPlan): unknown => (JSON.parse(buildBlock(plan, 5, 'keyboard', new Map()).paramsJson) as { trials?: unknown }).trials;
  const diagnostic = (module: ReactionModuleId): Segment => planDiagnostic(1).segments.find((s) => s.module === module) as Segment;

  it('paramsJson.trials is the size the block played, practice left out', () => {
    // The diagnostic ПЗМР plays 50 (+5 practice) on params that say 15.
    expect(DIAGNOSTIC_PARAMS.pzmr.trials).toBe(15);
    expect(storedTrials(reactionPlan(diagnostic('pzmr'), 0, { ...ctx, diagnostic: true }))).toBe(50);
    expect(storedTrials(reactionPlan(runSegment('gonogo'), 3, ctx))).toBe(60);
    // The e2e scale shrinks the block, and the row says so.
    expect(storedTrials(reactionPlan(diagnostic('pzmr'), 0, { ...ctx, diagnostic: true, scale: 0.02 }))).toBe(3);
    expect(storedTrials(reactionPlan(freeSegment('szmr'), 0, { ...ctx, scale: 0.02 }))).toBe(3);
    // РДО: the diagnostic params keep the 0.2.0 block size, the row the size it played; training plays 20 (F14).
    expect(DIAGNOSTIC_PARAMS.rdo.trials).toBe(10);
    expect(storedTrials(reactionPlan(diagnostic('rdo'), 0, { ...ctx, diagnostic: true }))).toBe(50);
    expect(storedTrials(reactionPlan(freeSegment('rdo'), 0, ctx))).toBe(20);
    // A training block at full scale keeps its params' size.
    expect(storedTrials(reactionPlan(freeSegment('pzmr'), 28, ctx))).toBe(pzmr.params(28).trials);
    expect(pzmr.params(28).trials).toBe(45);
  });
});

describe('scoreReaction', () => {
  it('null when every trial is practice (nothing to score)', () => {
    const specs = pzmr.generateBlock(pzmr.params(0), createRng(1), 'keyboard', 3).map((t) => ({ ...t, practice: true }));
    expect(scoreReaction(specs, playTimeline(specs, perfectPlayer))).toBeNull();
  });

  it('hit RTs of press trials outside practice', () => {
    const base = pzmr.generateBlock(pzmr.params(0), createRng(1), 'keyboard', 3);
    const specs = [...base.slice(0, 1).map((t) => ({ ...t, practice: true })), ...base];
    const scored = scoreReaction(specs, playTimeline(specs, (spec, i) => (i === 3 ? null : { key: 'Space', rtMs: 250 + i })));
    expect(scored?.hitRts).toEqual([251, 252]);
    expect(scored?.summary.n).toBe(3);
  });

  it('hit RTs leave out trials with a dropped onset frame, like the summary RT statistics', () => {
    const specs = pzmr.generateBlock(pzmr.params(0), createRng(1), 'keyboard', 3);
    const tl = playTimeline(specs, (_spec, i) => ({ key: 'Space', rtMs: 250 + i }));
    const scored = scoreReaction(specs, { ...tl, droppedOnset: [false, true, false] });
    expect(scored?.hitRts).toEqual([250, 252]);
  });
});

describe('number series', () => {
  const seriesItem = (i: number, timeLimitMs: number | null, difficulty = 800): TimedSeriesItem => ({
    id: `arith:${String(i)}`,
    family: 'arith',
    seed: i,
    shown: [1, 2, 3],
    answer: 4,
    difficulty,
    timeLimitMs,
  });
  const step = (limits: Array<number | null>, totalLimitMs: number | null): StepOf<'numseries_block'> => ({
    kind: 'numseries_block',
    items: limits.map((limit, i) => seriesItem(i + 1, limit)),
    totalLimitMs,
  });
  const answers = [
    { itemId: 'arith:1', given: 4, timeMs: 30_000 },
    { itemId: 'arith:2', given: 5, timeMs: 1000 },
    { itemId: 'arith:3', given: 4, timeMs: 41_000 },
  ];

  it('per-item limit (training)', () => {
    expect(scoreSeries(step([40_000, 40_000, 40_000], null), answers).map((o) => [o.correct, o.success])).toEqual([
      [true, true],
      [false, false],
      [true, false],
    ]);
  });

  it('scoreSeries uses each item\'s limit', () => {
    const outcomes = scoreSeries(step([11_900, 40_000], null), [
      { itemId: 'arith:1', given: 4, timeMs: 12_000 },
      { itemId: 'arith:2', given: 4, timeMs: 12_000 },
    ]);
    expect(outcomes.map((o) => [o.correct, o.success])).toEqual([
      [true, false],
      [true, true],
    ]);
  });

  it('a skipped item is wrong, whatever it says (F11, F12): no answer, no time', () => {
    const outcomes = scoreSeries(step([40_000, 40_000, 40_000], null), [
      { itemId: 'arith:1', given: 4, timeMs: 3000 },
      { itemId: 'arith:2', given: null, timeMs: 0, skipped: true },
      // A damaged answer that is marked skipped stays wrong.
      { itemId: 'arith:3', given: 4, timeMs: 0, skipped: true },
    ]);
    expect(outcomes.map((o) => [o.correct, o.success])).toEqual([
      [true, true],
      [false, false],
      [false, false],
    ]);
  });

  it('Space skips an item (F12): wrong in training and in a diagnostic, and its time counts toward the total limit', () => {
    const skip: SeriesAnswer = { itemId: 'arith:1', given: null, timeMs: 2500, skipped: true };
    const rest = [
      { itemId: 'arith:2', given: 4, timeMs: 5000 },
      { itemId: 'arith:3', given: 4, timeMs: 3000 },
    ];
    expect(scoreSeries(step([40_000, 40_000, 40_000], null), [skip, ...rest]).map((o) => [o.correct, o.success])).toEqual([
      [false, false],
      [true, true],
      [true, true],
    ]);
    expect(scoreSeries(step([null, null, null], 10_000), [skip, ...rest]).map((o) => o.success)).toEqual([false, true, false]);
  });

  it('total limit (diagnostic): cumulative time', () => {
    expect(scoreSeries(step([null, null, null], 31_000), answers).map((o) => o.success)).toEqual([true, false, false]);
    expect(scoreSeries(step([null, null, null], null), answers).map((o) => o.success)).toEqual([true, false, true]);
  });

  it('scoreSeries refuses a step with item limits and a total limit at once', () => {
    expect(() => scoreSeries(step([11_900, null, null], 31_000), answers)).toThrow(RangeError);
    expect(() => scoreSeries(step([11_900, 40_000, 40_000], null), answers)).not.toThrow();
    expect(() => scoreSeries(step([null, null, null], 31_000), answers)).not.toThrow();
  });

  it('updatedRatings uses the effective difficulty', () => {
    const start = new Map<FamilyId, Rating>([['arith', { rating: 1400, n: 30 }]]);
    const s: StepOf<'numseries_block'> = { kind: 'numseries_block', items: [seriesItem(1, 11_900, 950), seriesItem(2, 40_000, 900)], totalLimitMs: null };
    const outcomes = scoreSeries(s, [
      { itemId: 'arith:1', given: 4, timeMs: 11_000 },
      { itemId: 'arith:2', given: 4, timeMs: 20_000 },
    ]);
    const first = updateRating({ rating: 1400, n: 30 }, effectiveDifficulty(950, 11_900), true);
    expect(updatedRatings(start, outcomes).get('arith')).toEqual(updateRating(first, 900, true));
    expect(updatedRatings(new Map(), outcomes.slice(1)).get('arith')).toEqual(updateRating({ rating: R0, n: 0 }, 900, true));
  });

  it('ratings updated live equal deriveRatings over the stored rows, for limits under 40 s (R36)', () => {
    const item = fc.record({
      family: fc.constantFrom(...TRAINING_FAMILIES),
      difficulty: fc.integer({ min: 500, max: 1800 }),
      timeLimitMs: fc.integer({ min: 80, max: 399 }).map((x) => x * 100),
      correct: fc.boolean(),
      timeMs: fc.integer({ min: 500, max: 45_000 }),
    });
    fc.assert(
      fc.property(fc.array(fc.array(item, { minLength: 1, maxLength: 10 }), { minLength: 1, maxLength: 3 }), (blocks) => {
        let live = new Map<SeriesRatingKey, Rating>();
        const rows = blocks.flatMap((block, b) => {
          const s: StepOf<'numseries_block'> = {
            kind: 'numseries_block',
            items: block.map((it, i) => ({ ...seriesItem(i, it.timeLimitMs, it.difficulty), id: `${String(b)}:${String(i)}`, family: it.family })),
            totalLimitMs: null,
          };
          const outcomes = scoreSeries(
            s,
            block.map((it, i) => ({ itemId: `${String(b)}:${String(i)}`, given: it.correct ? 4 : 5, timeMs: it.timeMs })),
          );
          live = updatedRatings(live, outcomes);
          return logicItemRows(`b${String(b)}`, outcomes, new Date(Date.UTC(2026, 9, 14 + b)).toISOString());
        });
        expect(rows.every((r) => r.timeLimitMs !== null && r.timeLimitMs < 40_000)).toBe(true);
        expect(live).toEqual(deriveRatings(rows));
      }),
      { numRuns: 1000 },
    );
  });

  it('logicItemRows store timeLimitMs', () => {
    const outcomes = scoreSeries(step([11_900, null], null), [
      { itemId: 'arith:1', given: 4, timeMs: 5000 },
      { itemId: 'arith:2', given: null, timeMs: 7000 },
    ]);
    const rows = logicItemRows('b1', outcomes, '2026-10-14T10:00:00.000Z');
    expect(rows.map((r) => [r.timeLimitMs, r.timeMs, r.given])).toEqual([
      [11_900, 5000, 4],
      [null, 7000, null],
    ]);
  });

  it('diagnostic items: the schedule of spec §4.8 from the seeds of their form, no per-item limit (F12)', () => {
    const segment = planDiagnostic(1).segments[5] as Segment;
    const plan = planBlock(segment, 0, 0, { layout: 'keyboard', scale: 1, diagnostic: true, ...PLAIN });
    const seed = diagnosticBlockSeed(1, 'numseries', 0, 0);
    const { step: built, paramsJson } = buildBlock(plan, seed, 'keyboard', new Map(), { seriesForm: 2 });
    if (built.kind !== 'numseries_block') throw new Error(built.kind);
    const schedule = diagnosticSeriesSchedule();
    // Form 2, the form of seed index 3 (diagnosticSeriesItems: aimed and without repeats, T-R72), from the schedule of
    // spec §4.8.
    expect(built.items).toEqual(diagnosticSeriesItems(3).map((it) => ({ ...it, timeLimitMs: null })));
    expect(built.items.map((it) => it.family)).toEqual(schedule.map((e) => e.family));
    // The block's own seed plays no part: the form is the item seeds.
    const other = buildBlock(plan, seed + 1, 'keyboard', new Map(), { seriesForm: 2 }).step;
    expect(other).toEqual(built);
    expect(() => buildBlock(plan, seed, 'keyboard', new Map())).toThrow(/seriesForm/);
    expect(built.totalLimitMs).toBe(600_000);
    expect(JSON.parse(paramsJson)).toEqual({ items: 20, itemLimitsMs: Array<null>(20).fill(null), totalLimitMs: 600_000 });
    // The total limit applies as in W1: a slow answer is still a success while the block time lasts.
    const slow = built.items.map((it) => ({ itemId: it.id, given: it.answer, timeMs: 50_000 }));
    expect(scoreSeries(built, slow).map((o) => o.success)).toEqual(built.items.map((_, i) => (i + 1) * 50_000 <= 600_000));
  });

  it('training blocks store each item\'s limit in paramsJson', () => {
    const plan = planBlock({ module: 'numseries', budgetMs: 0, purpose: 'logic' }, 0, 0, { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN });
    const ratings = new Map<FamilyId, Rating>([['arith', { rating: 1900, n: 50 }]]);
    const { step: built, paramsJson } = buildBlock(plan, 9, 'keyboard', ratings);
    if (built.kind !== 'numseries_block') throw new Error(built.kind);
    expect(built.totalLimitMs).toBeNull();
    expect(JSON.parse(paramsJson)).toEqual({ items: 10, itemLimitsMs: built.items.map((it) => it.timeLimitMs), totalLimitMs: null });
    expect(built.items.every((it) => it.timeLimitMs !== null)).toBe(true);
  });
});

describe('Горбов: one table for the three tasks (F10)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  const seg = (overload?: 'finisher' | 'mix'): Segment => ({
    module: 'gorbov',
    budgetMs: 600_000,
    purpose: 'attention',
    ...(overload === undefined ? {} : { overload }),
  });
  const tablePlan = (segment: Segment, L: number, i: number, c: PlanContext = ctx): Extract<BlockPlan, { kind: 'table' }> => {
    const plan = planBlock(segment, L, i, c);
    if (plan.kind !== 'table') throw new Error('expected a table plan');
    return plan;
  };
  const cellsOf = (plan: BlockPlan, seed: number, tableSeed?: number) => {
    const { step } = buildBlock(plan, seed, 'keyboard', new Map(), tableSeed === undefined ? {} : { tableSeed });
    if (step.kind !== 'table_block') throw new Error('expected a table block');
    return step;
  };

  it('blocks 0–2 share one table, block 3 gets its own', () => {
    expect(GORBOV_SERIES_BLOCKS).toBe(3);
    const tableSeed = trainingBlockSeed(7, 2, 0, 1);
    const table = generateGorbovTable(createRng(tableSeed));
    for (const i of [0, 1, 2]) {
      const plan = tablePlan(seg(), 6, i);
      expect(plan.table).toBe('series');
      const seed = trainingBlockSeed(7, 2, i, 0);
      const step = cellsOf(plan, seed, tableSeed);
      expect(step.cells).toEqual(table);
      // The block's own seed still drives the reshuffles (TableView).
      expect(step.seed).toBe(seed);
      expect(JSON.parse(buildBlock(plan, seed, 'keyboard', new Map(), { tableSeed }).paramsJson)).toEqual({
        task: plan.task,
        ...plan.params,
        table: 'series',
        tableSeed,
      });
    }
    const own = tablePlan(seg(), 6, 3);
    expect(own.table).toBe('own');
    const ownSeed = trainingBlockSeed(7, 2, 3, 0);
    // An own-table block deals from its own seed, whatever table seed is passed.
    expect(cellsOf(own, ownSeed, tableSeed).cells).toEqual(generateGorbovTable(createRng(ownSeed)));
    expect(cellsOf(own, ownSeed, tableSeed).cells).not.toEqual(table);
    expect(JSON.parse(buildBlock(own, ownSeed, 'keyboard', new Map(), { tableSeed }).paramsJson)).toMatchObject({ table: 'own', tableSeed: ownSeed });
    expect(tablePlan(seg(), 6, 4).table).toBe('own');
    // Without a table seed a series block deals from its own seed (block 0).
    expect(cellsOf(tablePlan(seg(), 6, 0), tableSeed).cells).toEqual(table);
  });

  it('normal series blocks never reshuffle, even at L 20; an overload series block does at L + 3 ≥ 15', () => {
    expect(tablePlan(seg(), 20, 1).params).toEqual({ ...gorbovParams(20, 'red_down'), reshuffleEvery: null });
    expect(tablePlan(seg(), 20, 0).params.reshuffleEvery).toBeNull();
    expect(tablePlan(seg(), 20, 2).params).toEqual({ ...gorbovParams(20, 'alternate'), reshuffleEvery: null });
    // A plateau mix: block 1 is an overload block at L + 3 = 15, on the series table, reshuffling.
    const overload = tablePlan(seg('mix'), 12, 1);
    expect(overload).toMatchObject({ L: 15, overload: true, table: 'series' });
    expect(overload.params.reshuffleEvery).toBe(gorbovParams(15, 'red_down').reshuffleEvery);
    expect(overload.params.reshuffleEvery).not.toBeNull();
    expect(tablePlan(seg('mix'), 11, 1).params.reshuffleEvery).toBeNull();
    // A finisher plays every block as an overload block.
    expect(tablePlan(seg('finisher'), 18, 0).params).toEqual(gorbovParams(18, 'black_up'));
    // Block 3 has its own table and reshuffles from L 15, as before.
    expect(tablePlan(seg(), 15, 3).params).toEqual(gorbovParams(15, 'black_up'));
    expect(tablePlan(seg(), 15, 3).params.reshuffleEvery).not.toBeNull();
    // The time limits are those of gorbovParams(L).
    expect(tablePlan(seg(), 20, 1).params.timeLimitMs).toBe(gorbovParams(20, 'red_down').timeLimitMs);
  });

  it('tasks 2–3 of a series say the table is the same', () => {
    expect(blockInstruction(tablePlan(seg(), 4, 0), 'keyboard').text).toBe(tableInstruction('black_up'));
    expect(blockInstruction(tablePlan(seg(), 4, 1), 'keyboard').text).toBe(
      'Находи и нажимай красные числа от 25 до 1. Таблица та же, что в прошлом задании.',
    );
    expect(blockInstruction(tablePlan(seg(), 4, 2), 'keyboard').text).toBe(`${tableInstruction('alternate')} Таблица та же, что в прошлом задании.`);
    expect(blockInstruction(tablePlan(seg(), 4, 3), 'keyboard').text).toBe(tableInstruction('black_up'));
    expect(blockInstruction(tablePlan(seg(), 4, 4), 'keyboard').text).toBe(tableInstruction('red_down'));
    expect(blockInstruction(tablePlan(seg('mix'), 4, 1), 'keyboard').text).toBe(
      `${OVERLOAD_PREFIX}${tableInstruction('red_down')} Таблица та же, что в прошлом задании.`,
    );
    // The diagnostic says it too.
    const diagnostic = planDiagnostic(1).segments.find((s) => s.module === 'gorbov') as Segment;
    const dctx = { ...ctx, diagnostic: true };
    expect(blockInstruction(tablePlan(diagnostic, 0, 1, dctx), 'keyboard').text).toMatch(/ Таблица та же, что в прошлом задании\.$/);
  });

  it('the diagnostic: one table for the three tasks, without reshuffles', () => {
    const diagnostic = planDiagnostic(3).segments.find((s) => s.module === 'gorbov') as Segment;
    const dctx = { ...ctx, diagnostic: true };
    const tableSeed = diagnosticBlockSeed(3, 'gorbov', 0, 0);
    for (const i of [0, 1, 2]) {
      const plan = tablePlan(diagnostic, 0, i, dctx);
      expect(plan).toMatchObject({ table: 'series', params: gorbovParams(0, plan.task) });
      expect(cellsOf(plan, diagnosticBlockSeed(3, 'gorbov', i, 0), tableSeed).cells).toEqual(generateGorbovTable(createRng(tableSeed)));
    }
  });

  it('Шульте keeps a table of its own per block', () => {
    const schulte: Segment = { module: 'schulte', budgetMs: 300_000, purpose: 'attention' };
    const plan = planBlock(schulte, 4, 1, ctx);
    expect(plan).toMatchObject({ kind: 'table', table: 'own' });
    const { step, paramsJson } = buildBlock(plan, 9, 'keyboard', new Map(), { tableSeed: 5 });
    if (step.kind !== 'table_block' || plan.kind !== 'table') throw new Error('expected a table block');
    expect(step.cells).toEqual(generateSchulteTable(plan.params.size, createRng(9)));
    expect(JSON.parse(paramsJson)).toEqual({ task: 'schulte', ...plan.params });
  });
});

describe('diagnosticResults', () => {
  it('lists the reaction modules whose stored block was timingUnreliable, keeping their values (I1)', () => {
    const r = diagnosticResults([
      { module: 'pzmr', summary: summary({ medianRt: 301, timingUnreliable: true }), hitRts: [], conditions: {} },
      { module: 'szmr', summary: summary({ medianRt: 402 }), hitRts: [], conditions: {} },
      { module: 'rdo', summary: summary({ meanAbsErrorMs: 20, timingUnreliable: true }), hitRts: [], conditions: {} },
      { module: 'gorbov', run: 0, seconds: 30 },
      { module: 'stroop', summary: summary({ timingUnreliable: true }), hitRts: [], conditions: {} },
    ]);
    expect(r.unreliable).toEqual(['pzmr', 'rdo', 'stroop']);
    expect(r.pzmrMedianRt).toBe(301);
    expect(r.rdoMeanAbsErrorMs).toBe(20);
  });

  it('fills each metric from its block; Gorbov needs all three runs completed', () => {
    const cond = (medianRt: number | null) => ({ n: 20, errors: 0, medianRt });
    const all = diagnosticResults([
      { module: 'pzmr', summary: summary({ medianRt: 301 }), hitRts: [], conditions: {} },
      { module: 'szmr', summary: summary({ medianRt: 402 }), hitRts: [], conditions: {} },
      { module: 'gonogo', summary: summary({ score: 57 / 60, penalizedScore: 52 / 60 }), hitRts: [], conditions: {} },
      { module: 'rdo', summary: summary({ meanAbsErrorMs: 23.5 }), hitRts: [], conditions: {} },
      { module: 'gorbov', run: 0, seconds: 30 },
      { module: 'gorbov', run: 1, seconds: 35 },
      { module: 'gorbov', run: 2, seconds: 70 },
      { module: 'numseries', correct: 14, total: 20, form: 4 },
      { module: 'pomeh', summary: summary({}), hitRts: [], conditions: { quiet: cond(300), noisy: cond(335) } },
      { module: 'stroop', summary: summary({}), hitRts: [], conditions: { congruent: cond(520), incongruent: cond(610) } },
      { module: 'taskswitch', summary: summary({}), hitRts: [], conditions: { repeat: cond(600), switch: cond(580) } },
      { module: 'memory', span: 7 },
    ]);
    expect(all).toEqual({
      pzmrMedianRt: 301,
      pzmrMeanRt: null,
      // No clean hits: no SD or IQR; every error count 0.
      pzmrSdRt: null,
      pzmrIqrRt: null,
      pzmrFalseStarts: 0,
      szmrMedianRt: 402,
      szmrMeanRt: null,
      szmrSdRt: null,
      szmrIqrRt: null,
      szmrFalseStarts: 0,
      szmrWrong: 0,
      gonogoScore: (57 / 60) * 100,
      gonogoCommissions: 0,
      gonogoOmissions: 0,
      rdoMeanAbsErrorMs: 23.5,
      rdoEarly: 0,
      rdoLate: 0,
      rdoSignedBiasMs: null,
      gorbov: gorbovMetrics(30, 35, 70),
      numseriesCorrect: 14,
      pomehQuietRt: 300,
      pomehNoisyRt: 335,
      pomehDeltaMs: 35,
      stroopCongruentRt: 520,
      stroopIncongruentRt: 610,
      stroopInterferenceMs: 90,
      switchRepeatRt: 600,
      switchSwitchRt: 580,
      switchCostMs: -20,
      memorySpan: 7,
      unreliable: [],
      restarts: {},
      gorbovOneTable: true,
      seriesForm: 'v2',
      // T-R73: the form the series played.
      seriesFormIndex: 4,
    });
    // A condition with fewer than 3 RTs has no median: its difference is missing, the other median is kept.
    const partial = diagnosticResults([{ module: 'stroop', summary: summary({}), hitRts: [], conditions: { congruent: cond(520), incongruent: cond(null) } }]);
    expect(partial).toMatchObject({ stroopCongruentRt: 520, stroopIncongruentRt: null, stroopInterferenceMs: null });
    expect(diagnosticResults([{ module: 'pomeh', summary: summary({}), hitRts: [], conditions: {} }])).toMatchObject({
      pomehQuietRt: null,
      pomehNoisyRt: null,
      pomehDeltaMs: null,
    });
    expect(diagnosticResults([{ module: 'gorbov', run: 0, seconds: 30 }, { module: 'gorbov', run: 1, seconds: null }, { module: 'gorbov', run: 2, seconds: 70 }]).gorbov).toBeNull();
    expect(diagnosticResults([{ module: 'gorbov', run: 0, seconds: 30 }, { module: 'gorbov', run: 2, seconds: 70 }]).gorbov).toBeNull();
    // A diagnostic of 0.3.0 deals Горбов's three tasks from one table (F10) and plays the number-series forms v2 (F12);
    // a stored row without the flags reads three tables and the old series.
    expect(diagnosticResults([])).toEqual({ ...EMPTY_METRICS, unreliable: [], restarts: {}, gorbovOneTable: true, seriesForm: 'v2', seriesFormIndex: null });
    expect(diagnosticResults([])).toEqual({ ...EMPTY_RESULTS, gorbovOneTable: true, seriesForm: 'v2' });
    expect(EMPTY_RESULTS.gorbovOneTable).toBe(false);
    expect(EMPTY_RESULTS.seriesForm).toBeNull();
    expect(Object.values(EMPTY_METRICS).every((v) => v === null)).toBe(true);
  });

  it('diagnosticResults keeps the restarts of each module, as a copy (F11)', () => {
    const restarts = { pzmr: { user: 1, focus: 2 }, gorbov: { user: 0, focus: 1 } };
    const r = diagnosticResults([], restarts);
    expect(r.restarts).toEqual(restarts);
    restarts.pzmr.user = 5;
    expect(r.restarts.pzmr).toEqual({ user: 1, focus: 2 });
  });

  it('diagnosticResults keeps the mean RTs of ПЗМР and СЗМР', () => {
    const r = diagnosticResults([
      { module: 'pzmr', summary: summary({ medianRt: 301, meanRt: 312.5 }), hitRts: [], conditions: {} },
      { module: 'szmr', summary: summary({ medianRt: 402, meanRt: 410 }), hitRts: [], conditions: {} },
    ]);
    expect(r).toMatchObject({ pzmrMedianRt: 301, pzmrMeanRt: 312.5, szmrMedianRt: 402, szmrMeanRt: 410 });
  });

  it('diagnosticResults keeps SD, IQR and error counts', () => {
    const hitRts = [300, 310, 320, 330, 340];
    const r = diagnosticResults([
      { module: 'pzmr', summary: summary({ counts: { ...counts, hit: 5, false_start: 1 } }), hitRts, conditions: {} },
      { module: 'szmr', summary: summary({ counts: { ...counts, hit: 3, wrong: 2 } }), hitRts: [400, 500, 450], conditions: {} },
      { module: 'gonogo', summary: summary({ counts: { ...counts, commission: 3, miss: 1, late: 1 } }), hitRts: [], conditions: {} },
      { module: 'rdo', summary: summary({ counts: { ...counts, early: 12, timing_late: 9 }, meanSignedErrorMs: -6.2 }), hitRts: [], conditions: {} },
    ]);
    expect(r).toMatchObject({ pzmrSdRt: sdTrimmed(hitRts), pzmrIqrRt: 20, pzmrFalseStarts: 1 });
    expect(r).toMatchObject({ szmrSdRt: 50, szmrIqrRt: 50, szmrFalseStarts: 0, szmrWrong: 2 });
    expect(r).toMatchObject({ gonogoCommissions: 3, gonogoOmissions: 2 });
    expect(r).toMatchObject({ rdoEarly: 12, rdoLate: 9, rdoSignedBiasMs: -6.2 });
    // One clean hit has no spread: SD and IQR stay null, the counts are kept.
    const one = diagnosticResults([{ module: 'pzmr', summary: summary({ counts: { ...counts, false_start: 2 } }), hitRts: [300], conditions: {} }]);
    expect(one).toMatchObject({ pzmrSdRt: null, pzmrIqrRt: null, pzmrFalseStarts: 2 });
  });
});

describe('plannedParts: the number of parts, fixed when the segment starts (§6.4)', () => {
  const ctx = (scale: number): PlanContext => ({ layout: 'keyboard', scale, diagnostic: false, ...PLAIN });
  const seg = (module: ModuleId, minutes: number, over: Partial<Segment> = {}): Segment => ({ module, budgetMs: minutes * 60_000, purpose: 'free', ...over });
  /** The parts of `segment` from its first block at level L under `scale`. */
  const parts = (segment: Segment, L: number, scale = 1): number => plannedParts(segment, planBlock(segment, L, 0, ctx(scale)), scale);

  it('the formula, with the nominal parts and the limit of spec §6.4 verbatim', () => {
    expect(NOMINAL_PART_MS).toEqual({
      pzmr: 35_000,
      szmr: 45_000,
      gonogo: 45_000,
      rdo: 40_000,
      pomeh: 45_000,
      stroop: 45_000,
      taskswitch: 50_000,
      schulte: 40_000,
      memory: 75_000,
    });
    expect(MAX_PARTS).toBe(12);
    // A reaction exercise: clamp(round(budgetMs · scale / (NOMINAL_PART_MS · trials / blockSize)), 1, 12).
    for (const module of REACTION_MODULE_IDS) {
      for (const L of [0, 24, 40]) {
        const segment = seg(module, 5);
        const first = planBlock(segment, L, 0, ctx(1));
        if (first.kind !== 'reaction') throw new Error('a reaction plan');
        const mod = reactionModules[module];
        const sizeFactor = mod.trials(first.params) / mod.blockSize;
        const expected = Math.min(12, Math.max(1, Math.round(300_000 / ((NOMINAL_PART_MS[module] ?? NaN) * sizeFactor))));
        expect(plannedParts(segment, first, 1), `${module} at ${String(L)}`).toBe(expected);
      }
    }
  });

  it('5 minutes of «Реакция с выбором» at 20 signals: 7 parts; at the e2e scale 0.3: 2; at 0.02: 1', () => {
    const szmr5 = seg('szmr', 5);
    const first = planBlock(szmr5, 0, 0, ctx(1));
    expect(first.kind === 'reaction' && szmr.trials(first.params as SzmrParams)).toBe(20);
    expect(parts(szmr5, 0)).toBe(7);
    expect(parts(szmr5, 0, 0.3)).toBe(2);
    expect(parts(szmr5, 0, 0.02)).toBe(1);
  });

  it('a 2-minute warm-up of «Простая реакция» at 15 signals: 3 parts', () => {
    const warmup = seg('pzmr', 2, { purpose: 'warmup' });
    const first = planBlock(warmup, 0, 0, ctx(1));
    expect(first.kind === 'reaction' && first.size).toBe(15);
    expect(parts(warmup, 0)).toBe(3);
  });

  it('the signals count without the e2e scale: mod.trials(first.params), not first.size', () => {
    const szmr5 = seg('szmr', 5);
    const scaled = planBlock(szmr5, 0, 0, ctx(0.3));
    // The e2e scale shrinks the block to 6 signals; with them the formula would give round(90 000 / 13 500) = 7.
    expect(scaled.kind === 'reaction' && scaled.size).toBe(6);
    expect(plannedParts(szmr5, scaled, 0.3)).toBe(2);
    // A longer block of a higher band means fewer parts: «Простая реакция» from band 6 plays 30 signals a part.
    expect(parts(seg('pzmr', 5), 0)).toBe(9);
    expect(parts(seg('pzmr', 5), 24)).toBe(4);
  });

  it('the tables and memory: sizeFactor 1; never more than MAX_PARTS, never fewer than 1', () => {
    expect(parts(seg('schulte', 3), 0)).toBe(5);
    expect(parts(seg('memory', 3), 0)).toBe(2);
    expect(parts(seg('schulte', 30), 0)).toBe(MAX_PARTS);
    expect(parts(seg('memory', 0.1), 0)).toBe(1);
  });

  it('a segment without a budget plays its runs (1 without); a long series is one part', () => {
    expect(parts({ module: 'gorbov', budgetMs: 0, purpose: 'attention', runs: 3 }, 0)).toBe(3);
    expect(parts({ module: 'numseries', budgetMs: 0, purpose: 'free', runs: 1 }, 0)).toBe(1);
    expect(parts({ module: 'schulte', budgetMs: 0, purpose: 'attention' }, 0)).toBe(1);
    expect(parts(runSegment('szmr'), 0)).toBe(1);
    // The diagnostic plays its runs as in 0.3.0, at its fixed level.
    const diagnostic = { ...ctx(1), diagnostic: true };
    expect(planDiagnostic(1).segments.map((s) => plannedParts(s, planBlock(s, s.fixedL ?? 0, 0, diagnostic), 1))).toEqual(
      planDiagnostic(1).segments.map((s) => s.runs ?? 1),
    );
  });

  it('a segment with a budget needs a nominal part: RangeError for «Красно-чёрная таблица» and number series', () => {
    expect(() => parts(seg('gorbov', 3), 0)).toThrow(RangeError);
    expect(() => parts(seg('numseries', 3), 0)).toThrow(RangeError);
  });
});

describe('partRule and ruleDue: the rule returns when the task changes or a distractor is new in the run (§8.4, U-R26, U-R33)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  const seg = (module: ModuleId, over: Partial<Segment> = {}): Segment => ({ module, budgetMs: 300_000, purpose: 'reaction', ...over });
  const NOISE = 'Вокруг будут появляться другие фигуры, на них не реагируй.';
  const FLICKER = 'Вместе с фигурами будет мерцать фон.';
  /** The rule screens of `n` parts of `segment` held at level L: their part numbers, by ruleDue over partRule. */
  function screens(segment: Segment, L: number, n = 8): { parts: number[]; coreChanges: number; shown: string[] } {
    let core: string | null = null;
    const announced = new Set<string>();
    const parts: number[] = [];
    const shown: string[] = [];
    let prev: string | null = null;
    let coreChanges = 0;
    for (let i = 0; i < n; i++) {
      const rule = partRule(planBlock(segment, L, i, ctx), 'keyboard');
      if (prev !== null && rule.core !== prev) coreChanges++;
      prev = rule.core;
      if (!ruleDue({ core, announced }, rule)) continue;
      parts.push(i + 1);
      shown.push(`${rule.core}|${[...rule.distractors].sort().join('|')}`);
      core = rule.core;
      for (const d of rule.distractors) announced.add(d);
    }
    return { parts, coreChanges, shown };
  }

  it('the pace of «Поймай момент» is no part of the rule: another speed, the same rule; the screen names the speed', () => {
    const [slow, fast] = [0, 1].map((rdoCount) => planBlock(seg('rdo'), 4, 0, { ...ctx, rdoCount }));
    if (slow?.kind !== 'reaction' || fast === undefined) throw new Error('two reaction plans');
    expect(plainInstruction(slow, 'keyboard').text).not.toBe(plainInstruction(fast, 'keyboard').text);
    expect(partRule(slow, 'keyboard')).toEqual(partRule(fast, 'keyboard'));
    // The module's own text and the keys: no speed note, no distractor.
    expect(partRule(slow, 'keyboard')).toEqual({ core: `${rdo.instruction('keyboard', slow.params as RdoParams, false)}\nПробел`, distractors: [] });
  });

  it('the core leaves out sound, noise and flicker; they are the distractors, the headphones sentence one entry', () => {
    // ПЗМР at level 20 (band 5): the figures near the circle, the flicker, the sound.
    const plan = planBlock(seg('pzmr'), 20, 0, ctx);
    const rule = partRule(plan, 'keyboard');
    expect(rule.distractors).toEqual([NOISE, FLICKER, DISTRACTOR_SOUND]);
    expect(rule.core).not.toMatch(/фигуры|мерцать|наушник/);
    expect(plainInstruction(plan, 'keyboard').text).toContain('надень наушники');
    // «Реакция при помехах»: its figures are its task, in the core; only the flicker and the sound are distractors.
    const pomeh = partRule(planBlock(seg('pomeh'), 20, 0, ctx), 'keyboard');
    expect(pomeh.core).toContain('фигуры');
    expect(pomeh.distractors).toEqual([FLICKER, DISTRACTOR_SOUND]);
  });

  it('an overload part brings the sound it plays, whatever the band; its displayed rule leaves the sentence out', () => {
    const mix = seg('pzmr', { overload: 'mix' });
    const [normal, overload] = [0, 1].map((i) => planBlock(mix, 4, i, ctx));
    if (normal === undefined || overload === undefined) throw new Error('two plans');
    expect(partRule(normal, 'keyboard').distractors).toEqual([]);
    expect(partRule(overload, 'keyboard')).toEqual({ core: partRule(normal, 'keyboard').core, distractors: [DISTRACTOR_SOUND] });
    expect(plainInstruction(overload, 'keyboard').text).not.toContain('наушник');
  });

  it('ruleDue: another core, or a distractor not announced in the run; a new run starts empty', () => {
    const rule = { core: 'a', distractors: [NOISE] };
    expect(ruleDue({ core: null, announced: new Set() }, rule)).toBe(true);
    expect(ruleDue({ core: 'a', announced: new Set([NOISE]) }, rule)).toBe(false);
    expect(ruleDue({ core: 'a', announced: new Set([NOISE, DISTRACTOR_SOUND]) }, { core: 'a', distractors: [] })).toBe(false);
    expect(ruleDue({ core: 'a', announced: new Set() }, rule)).toBe(true);
    expect(ruleDue({ core: 'b', announced: new Set([NOISE]) }, rule)).toBe(true);
  });

  it('a ПЗМР plateau mix shows the rule once more for each new distractor: sound at 12–15, noise at 8–11, flicker at 16–19', () => {
    const mix = seg('pzmr', { overload: 'mix' });
    for (const L of [8, 12, 16]) expect(screens(mix, L).parts, `level ${String(L)}`).toEqual([1, 2]);
    expect(screens(mix, 20).parts).toEqual([1]);
  });

  it('no plateau mix of any exercise at levels 0–40 repeats a rule screen without a change of task, keys or colours', () => {
    const counts: string[] = [];
    for (const module of REACTION_MODULE_IDS) {
      for (let L = 0; L <= 40; L++) {
        const { parts, coreChanges, shown } = screens(seg(module, { overload: 'mix' }), L);
        // The same displayed sentences twice are a repeat; a part that changes the core may bring them back.
        if (coreChanges === 0) expect(new Set(shown).size, `${module} at ${String(L)}`).toBe(shown.length);
        // Without a core change: the first rule and at most one more, for the distractors the overload parts add.
        if (coreChanges === 0) expect(parts.length, `${module} at ${String(L)}`).toBeLessThanOrEqual(2);
        counts.push(`${module}:${String(L)}:${String(parts.length)}`);
      }
    }
    // The exercises whose mixes alternated in U4a2 round 1 (the next band brings its own sound) no longer do.
    for (const [module, from] of [['gonogo', 20], ['stroop', 16], ['taskswitch', 16], ['szmr', 28], ['pzmr', 12]] as const) {
      for (let L = from; L < from + 4; L++) expect(counts, `${module} at ${String(L)}`).toContain(`${module}:${String(L)}:2`);
    }
  });

  it('keys, colours, the task and the mode are the core: a mix that changes them shows the rule at every change', () => {
    // СЗМР: a third colour at level 8; the same level on the arrows.
    const szmr0 = partRule(planBlock(seg('szmr'), 0, 0, ctx), 'keyboard');
    expect(partRule(planBlock(seg('szmr'), 8, 0, ctx), 'keyboard').core).not.toBe(szmr0.core);
    expect(partRule(planBlock(seg('szmr'), 0, 0, { ...ctx, layout: 'pult' }), 'pult').core).not.toBe(szmr0.core);
    expect(szmr0.core.endsWith('\nF, J')).toBe(true);
    // A mix at level 10: its overload parts play 4 colours on 4 keys, so every part shows its rule.
    expect(screens(seg('szmr', { overload: 'mix' }), 10).parts).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // The tasks of «Красно-чёрная таблица», the modes of memory.
    const gorbov = seg('gorbov', { budgetMs: 0, runs: 3 });
    expect(new Set([0, 1, 2].map((i) => partRule(planBlock(gorbov, 0, i, ctx), 'keyboard').core)).size).toBe(3);
    const memory = seg('memory');
    expect(partRule(planBlock(memory, 0, 1, ctx), 'keyboard').core).not.toBe(partRule(planBlock(memory, 0, 0, ctx), 'keyboard').core);
    const table = planBlock(seg('schulte'), 0, 0, ctx);
    expect(partRule(table, 'keyboard')).toEqual({ core: `${plainInstruction(table, 'keyboard').text}\nМышь`, distractors: [] });
  });
});

describe('planBlock: the memory cycle goes on from ctx.memoryFrom (U-R27)', () => {
  const ctx: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, ...PLAIN };
  const modes = (segment: Segment, c: PlanContext, n: number): string[] =>
    Array.from({ length: n }, (_, i) => {
      const plan = planBlock(segment, 0, i, c);
      return plan.kind === 'memory' ? plan.mode : plan.kind;
    });
  const memory: Segment = { module: 'memory', budgetMs: 300_000, purpose: 'free' };

  it('from the given mode on, in order; digits without one', () => {
    expect(modes(memory, { ...ctx, memoryFrom: 'card3x3' }, 4)).toEqual(['card3x3', 'letters', 'digits', 'positions']);
    expect(modes(memory, ctx, 4)).toEqual(['digits', 'positions', 'card3x3', 'letters']);
  });

  it('a mix advances every two parts from it; a diagnostic plays its span protocol on digits whatever it says', () => {
    expect(modes({ ...memory, overload: 'mix' }, { ...ctx, memoryFrom: 'letters' }, 4)).toEqual(['letters', 'letters', 'digits', 'digits']);
    const span = planBlock({ module: 'memory', budgetMs: 0, purpose: 'diagnostic' }, 0, 0, { ...ctx, diagnostic: true, memoryFrom: 'card3x3' });
    expect(span).toMatchObject({ kind: 'memory', protocol: 'span', mode: 'digits' });
  });
});
