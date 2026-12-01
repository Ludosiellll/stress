import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { block as contractBlock, session } from '../data/repository.contract';
import type { BlockRow, SessionRow } from '../data/rows';
import { NORMS } from '../engine/norms';
import type { BlockFlag, BlockModuleId, LogicExerciseId, ModuleId, PatternId, SessionKind } from '../engine/types';
import type { TaskItem } from '../modules/tasks/types';
import type { SetItemResult } from './steps';
import { displayedCost } from './steps';
import { usualOf } from '../engine/verdict';
import { recordHistory } from '../testing/history';
import {
  buildResultHistory,
  exerciseOutcome,
  restPart,
  sessionOutcomes,
  type DetailId,
  type DetailRef,
  type ExerciseOutcome,
  type ResultHistory,
  type TipId,
  type WarmupToday,
} from './resultModel';
import { BAND_MODULES, MODULE_IDS } from '../engine/types';
import { pinnedExport, type OldExport } from '../testing/pinnedFiles';

const DAY_MS = 86_400_000;
const T0 = Date.parse('2026-11-01T09:00:00.000Z');
/** ISO time: `day` days and `minute` minutes after T0. */
const t = (day: number, minute = 0): string => new Date(T0 + day * DAY_MS + minute * 60_000).toISOString();
const NOW = new Date(t(30));

const COUNTS = { hit: 0, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };
type Counts = typeof COUNTS;

let nextId = 0;
/** A block of session `S1` on day 20 unless `over` says otherwise; minutes follow the order blocks are made in. */
function row(module: BlockModuleId, params: object, summary: object, over: Partial<BlockRow> = {}): BlockRow {
  nextId++;
  return contractBlock(`b${String(nextId)}`, 'S1', t(20, nextId), {
    module,
    lBefore: 10,
    lAfter: 10,
    flags: [],
    paramsJson: JSON.stringify(params),
    summaryJson: JSON.stringify(summary),
    ...over,
  });
}

interface ReactionOpts {
  medianRt?: number | null;
  meanRt?: number | null;
  n?: number;
  counts?: Partial<Counts>;
  band?: number | null;
  bandLabel?: string;
  windowMs?: number;
  held?: boolean | null;
  params?: object;
  summary?: object;
}

/** A reaction block: `n` signals (20), all hits unless `counts` says otherwise. */
function reaction(module: ModuleId, o: ReactionOpts = {}, over: Partial<BlockRow> = {}): BlockRow {
  const n = o.n ?? 20;
  const counts = { ...COUNTS, hit: n, ...o.counts };
  const band = o.band === undefined ? 1 : o.band;
  const params = {
    windowMs: o.windowMs ?? 500,
    trials: n,
    layout: 'keyboard',
    ...(band === null ? {} : { band, bandLabel: o.bandLabel ?? `полоса ${String(band)}` }),
    ...o.params,
  };
  const summary = {
    n,
    medianRt: o.medianRt === undefined ? 300 : o.medianRt,
    meanRt: o.meanRt === undefined ? 310 : o.meanRt,
    counts,
    ...(o.held === null ? {} : { stability: { cvAll: 0.1, lapses: 0, lapseLimit: 2, cvMax: 0.2, held: o.held ?? false, cap: null } }),
    ...o.summary,
  };
  return row(module, params, summary, over);
}

/** An РДО block: `meanAbsErrorMs`, `meanSignedErrorMs`, 20 timed trials. */
function rdo(abs: number | null, signed: number | null, counts: Partial<Counts> = {}, over: Partial<BlockRow> = {}): BlockRow {
  return row(
    'rdo',
    { periodMs: 2000, toleranceMs: 55, trials: 20, layout: 'keyboard' },
    { n: 20, medianRt: null, meanRt: null, counts: { ...COUNTS, hit: 20, ...counts }, meanAbsErrorMs: abs, meanSignedErrorMs: signed },
    over,
  );
}

/** A table block; `seconds` null: not finished. */
function table(module: 'gorbov' | 'schulte', task: string, seconds: number | null, errors = 0, over: Partial<BlockRow> = {}, size = 5): BlockRow {
  const timeMs = seconds === null ? null : Math.round(seconds * 1000);
  const params = module === 'schulte' ? { task, timeLimitMs: 48_000, size } : { task, timeLimitMs: 120_000, size: 7, table: 'series' };
  return row(module, params, { score: 1, timeMs, errors, correct: 25, completed: timeMs !== null, task }, over);
}

/** A memory block: `rows` rows of `length`, `positions` right, `exact` rows without an error. */
function memory(o: { positions: number; exact: number; rows?: number; length?: number; mode?: string }, over: Partial<BlockRow> = {}): BlockRow {
  const rows = o.rows ?? 10;
  const length = o.length ?? 4;
  const mode = o.mode ?? 'digits';
  const answers = Array.from({ length: rows }, () => ({ given: [], timeMs: 3000 }));
  return row(
    'memory',
    { mode, length, sound: false, trials: rows },
    { mode, length, exposureMs: null, sound: false, exact: o.exact, positionsCorrect: o.positions, partial: o.positions / (rows * length), answers },
    over,
  );
}

type SeriesItem = { given: number | null; skipped?: true; timeMs?: number };
/** A number-series block of 0.3.0: `items` in order, each right unless `given` is null or skipped. */
function series(items: readonly SeriesItem[], correct: number, over: Partial<BlockRow> = {}, limits: (number | null)[] = []): BlockRow {
  const stored = items.map((it, i) => ({ itemId: `arith:${String(i)}`, answer: 5, given: it.given, timeMs: it.timeMs ?? 10_000, ...(it.skipped ? { skipped: true } : {}) }));
  return row(
    'numseries',
    { items: items.length, itemLimitsMs: limits.length > 0 ? limits : items.map(() => 30_000), totalLimitMs: null },
    { correct, total: items.length, items: stored },
    { lBefore: 0, lAfter: 0, ...over },
  );
}
const rightItems = (n: number): SeriesItem[] => Array.from({ length: n }, () => ({ given: 5 }));

/** A long run (test format) of `module`: testFormat.mean `mean`. */
function longRun(module: ModuleId, mean: number, over: Partial<BlockRow> = {}): BlockRow {
  return reaction(
    module,
    { n: 70, band: null, summary: { testFormat: { mean, sd: 40, errors: 2, falseStarts: 1, thirds: [340.4, 352, 371] } } },
    { flags: ['test_format'], ...over },
  );
}

/** A block counted as 0 after Esc (F11): no summary but the mark. */
const discarded = (module: ModuleId, over: Partial<BlockRow> = {}): BlockRow =>
  row(module, { windowMs: 500, band: 1, bandLabel: 'полоса 1' }, { discarded: { reason: 'user', progress: 0.5 } }, { flags: ['discarded'], ...over });

const onDay = (rows: BlockRow[], day: number, sessionId: string): BlockRow[] =>
  rows.map((r, i) => ({ ...r, sessionId, startedAt: t(day, i) }));

/** A history of earlier results of one block each: [day, block] in day order, every session a training. */
function historyOf(entries: ReadonlyArray<readonly [number, BlockRow]>, kind: SessionKind = 'training'): ResultHistory {
  const blocks = entries.map(([day, b], i) => ({ ...b, sessionId: `H${String(i)}`, startedAt: t(day) }));
  const sessions = entries.map(([day], i) => session(`H${String(i)}`, t(day), { kind }));
  return buildResultHistory(blocks, sessions);
}

const outcome = (blocks: BlockRow[], history: ResultHistory | null = new Map(), extra: { planned?: number | null; warmup?: WarmupToday | null } = {}): ExerciseOutcome =>
  exerciseOutcome({ blocks, items: [], history, now: NOW, ...extra });

const detail = (o: ExerciseOutcome, id: DetailId): DetailRef | undefined => o.details.find((d) => d.id === id);
const detailIds = (o: ExerciseOutcome): DetailId[] => o.details.map((d) => d.id);

describe('identity, counted blocks, world and parts (spec §7.2)', () => {
  it('names the identity by the flags of the segment', () => {
    expect(outcome([reaction('szmr'), reaction('szmr')]).identity).toBe('main');
    expect(outcome([reaction('pzmr', {}, { flags: ['warmup'] })]).identity).toBe('warmup');
    expect(outcome([longRun('szmr', 352)]).identity).toBe('long_run');
    expect(outcome([reaction('gonogo', {}, { flags: ['overload'] }), reaction('gonogo', {}, { flags: ['overload'] })]).identity).toBe('boosted');
    expect(outcome([series(rightItems(10), 10)]).identity).toBe('set');
  });

  it('a set is on paper, everything else on the device; parts are every block of the segment', () => {
    const set = outcome([series(rightItems(10), 10), series(rightItems(3), 3)]);
    expect(set.world).toBe('paper');
    expect(set.parts).toBe(2);
    const mix = outcome([reaction('stroop'), reaction('stroop', {}, { flags: ['overload'] }), reaction('stroop')]);
    expect(mix.world).toBe('device');
    expect(mix.parts).toBe(3);
    expect(mix.exercise).toBe('stroop');
  });

  it('the boosted parts of a plateau mix stay out of the main result', () => {
    const o = outcome([
      reaction('stroop', { medianRt: 500 }),
      reaction('stroop', { medianRt: 900 }, { flags: ['overload'] }),
      reaction('stroop', { medianRt: 520 }),
    ]);
    expect(o.identity).toBe('main');
    expect(o.key).toEqual({ value: 510, unit: 'ms', of: null });
    expect(o.flags.map((f) => f.id)).toContain('mix');
  });

  it('counts blocks without timing_unreliable and discarded', () => {
    const o = outcome([
      reaction('szmr', { medianRt: 300 }),
      reaction('szmr', { medianRt: 100 }, { flags: ['timing_unreliable'] }),
      discarded('szmr'),
      reaction('szmr', { medianRt: 320 }, { flags: ['fatigued'] }),
      reaction('szmr', { medianRt: 310 }, { flags: ['calibration'] }),
    ]);
    expect(o.key?.value).toBe(310);
  });

  it('without a counted block: no number, no verdict, no tip', () => {
    const history = historyOf([[1, reaction('szmr', { medianRt: 300 })]]);
    const o = outcome([reaction('szmr', { medianRt: 300 }, { flags: ['timing_unreliable'] }), discarded('szmr')], history);
    expect(o.key).toBeNull();
    expect(o.unfinished).toBe(false);
    expect(o.usual).toBeNull();
    expect(o.verdict).toBeNull();
    expect(o.tip).toBeNull();
  });

  it('wants the blocks of one segment', () => {
    expect(() => outcome([])).toThrow(RangeError);
    expect(() => outcome([reaction('szmr'), reaction('gonogo')])).toThrow(RangeError);
    expect(() => outcome([reaction('pzmr', {}, { flags: ['warmup'] }), reaction('pzmr')])).toThrow(RangeError);
  });
});

describe('the variant (spec §7.2)', () => {
  it('a band exercise: the band of the most counted blocks, the higher one on a tie, only its blocks in the number', () => {
    const tie = outcome([
      reaction('gonogo', { band: 1, medianRt: 300 }),
      reaction('gonogo', { band: 2, medianRt: 400 }),
      reaction('gonogo', { band: 1, medianRt: 310 }),
      reaction('gonogo', { band: 2, medianRt: 420 }),
    ]);
    expect(tie.variant).toBe('band2');
    expect(tie.key?.value).toBe(410);
    const most = outcome([
      reaction('gonogo', { band: 1, medianRt: 300 }),
      reaction('gonogo', { band: 1, medianRt: 310 }),
      reaction('gonogo', { band: 2, medianRt: 400 }),
      reaction('gonogo', { band: 2, medianRt: 999 }, { flags: ['timing_unreliable'] }),
      reaction('gonogo', { band: 2, medianRt: 999 }, { flags: ['timing_unreliable'] }),
    ]);
    expect(most.variant).toBe('band1');
    expect(most.key?.value).toBe(305);
  });

  it('a block without a band (before 0.3.0) is a variant of its own', () => {
    const old = outcome([reaction('pzmr', { band: null, medianRt: 260 }), reaction('pzmr', { band: null, medianRt: 270 })]);
    expect(old.variant).toBe('none');
    expect(old.key?.value).toBe(265);
    // «Реакция с выбором»: a training's first «Простая реакция» without a band is an old warm-up (U-R13).
    const history = historyOf([
      [1, reaction('szmr', { band: null, medianRt: 240 })],
      [2, reaction('szmr', { band: 0, medianRt: 300 })],
    ]);
    expect(history.get('szmr|main|none')?.map((e) => e.value)).toEqual([240]);
    expect(history.get('szmr|main|band0')?.map((e) => e.value)).toEqual([300]);
  });

  it('«Поиск чисел» (U-R11): the size of the most counted blocks, whatever was played', () => {
    const o = outcome([
      table('schulte', 'schulte', 50, 0, {}, 6),
      discarded('schulte', { paramsJson: '{"task":"schulte","size":6}' }),
      discarded('schulte', { paramsJson: '{"task":"schulte","size":6}' }),
      table('schulte', 'schulte', 30, 0, {}, 5),
      table('schulte', 'schulte', 32, 0, {}, 5),
    ]);
    expect(o.variant).toBe('size5');
    expect(o.key?.value).toBe(31);
  });

  it('«Поиск чисел»: the size with the most blocks, the larger one on a tie', () => {
    expect(outcome([table('schulte', 'schulte', 30, 0, {}, 5), table('schulte', 'schulte', 50, 0, {}, 6)]).variant).toBe('size6');
    const most = outcome([
      table('schulte', 'schulte', 30, 0, {}, 5),
      table('schulte', 'schulte', 32, 0, {}, 5),
      table('schulte', 'schulte', 50, 0, {}, 6),
    ]);
    expect(most.variant).toBe('size5');
    expect(most.key?.value).toBe(31);
  });

  it('one variant for the others, for the warm-up, long runs and boosted ones', () => {
    expect(outcome([rdo(30, 0)]).variant).toBe('all');
    expect(outcome([table('gorbov', 'alternate', 95)]).variant).toBe('all');
    expect(outcome([memory({ positions: 30, exact: 5 })]).variant).toBe('all');
    expect(outcome([series(rightItems(10), 10)]).variant).toBe('all');
    expect(outcome([reaction('pzmr', { band: 2 }, { flags: ['warmup'] })]).variant).toBe('all');
    expect(outcome([longRun('pzmr', 300)]).variant).toBe('all');
    expect(outcome([reaction('szmr', { band: 3 }, { flags: ['overload'] })]).variant).toBe('all');
  });
});

describe('the number of the result (spec §7.2)', () => {
  it('six reaction exercises: the median of the blocks\' medianRt, whole ms', () => {
    for (const m of ['pzmr', 'szmr', 'gonogo', 'pomeh', 'stroop', 'taskswitch'] as const) {
      const o = outcome([reaction(m, { medianRt: 301.4 }), reaction(m, { medianRt: 286.6 }), reaction(m, { medianRt: 290 })]);
      expect(o.key, m).toEqual({ value: 290, unit: 'ms', of: null });
    }
    expect(outcome([reaction('szmr', { medianRt: 286.4 }), reaction('szmr', { medianRt: 287 })]).key?.value).toBe(287);
  });

  it('«Поймай момент»: the mean of meanAbsErrorMs, whole ms', () => {
    expect(outcome([rdo(30, 0), rdo(37.5, 0)]).key).toEqual({ value: 34, unit: 'miss_ms', of: null });
  });

  it('«Красно-чёрная таблица»: the median of the finished alternating tasks', () => {
    const o = outcome([table('gorbov', 'black_up', 41.2), table('gorbov', 'red_down', 44), table('gorbov', 'alternate', 98), table('gorbov', 'alternate', 92.4), table('gorbov', 'alternate', null)]);
    expect(o.key).toEqual({ value: 95, unit: 's', of: null });
    expect(o.unfinished).toBe(false);
    // Rounded once, after the median: 92,45 s is 92 s (rounding each table first would give 92,5 → 93).
    expect(outcome([table('gorbov', 'alternate', 92.3), table('gorbov', 'alternate', 92.6)]).key?.value).toBe(92);
  });

  it('«Поиск чисел»: the median of the finished tables, 0,1 s', () => {
    const o = outcome([table('schulte', 'schulte', 38.4), table('schulte', 'schulte', 41), table('schulte', 'schulte', 40.1), table('schulte', 'schulte', null)]);
    expect(o.key).toEqual({ value: 40.1, unit: 's', of: null });
  });

  it('«Память»: the mean of the blocks\' positions right, whole %', () => {
    const o = outcome([memory({ positions: 34, exact: 6 }), memory({ positions: 30, exact: 4 }), memory({ positions: 21, exact: 2, rows: 5, length: 5 })]);
    // 85 %, 75 %, 84 %
    expect(o.key).toEqual({ value: 81, unit: 'percent', of: null });
  });

  it('number series of 0.3.0: a set — the right answers of every block of the segment', () => {
    const o = outcome([series([...rightItems(7), { given: 1 }, { given: null }, { given: null, skipped: true }], 7), series(rightItems(3), 2)]);
    expect(o.key).toEqual({ value: 9, unit: 'count', of: 13 });
  });

  it('a long run: summaryJson.testFormat.mean, whole ms; «Поймай момент» by its miss', () => {
    expect(outcome([longRun('szmr', 352.4)]).key).toEqual({ value: 352, unit: 'ms', of: null });
    const run = row('rdo', { periodMs: 3000, toleranceMs: 60 }, { n: 20, counts: COUNTS, testFormat: { mean: 41.6, sd: 9, errors: 1, falseStarts: 0, thirds: [40, 41, 44] } }, { flags: ['test_format'] });
    expect(outcome([run]).key).toEqual({ value: 42, unit: 'miss_ms', of: null });
  });

  it('a boosted exercise: as its main one, by the boosted blocks', () => {
    const boosted = { flags: ['overload'] as BlockFlag[] };
    expect(outcome([reaction('pomeh', { medianRt: 400 }, boosted), reaction('pomeh', { medianRt: 410 }, boosted)]).key?.value).toBe(405);
    expect(outcome([table('schulte', 'schulte', 52.3, 0, boosted)]).key).toEqual({ value: 52.3, unit: 's', of: null });
  });

  it('a block without a readable number gives none', () => {
    expect(outcome([reaction('szmr', { medianRt: null })]).key).toBeNull();
    expect(outcome([row('memory', { mode: 'digits' }, { mode: 'digits' })]).key).toBeNull();
    expect(outcome([row('numseries', {}, { items: [] })]).key).toBeNull();
    expect(outcome([row('pzmr', {}, {}, { flags: ['test_format'] })]).key).toBeNull();
  });
});

describe('a table without a finished task (spec §7.2)', () => {
  const unfinished = (): BlockRow[] => [table('schulte', 'schulte', null, 1), table('schulte', 'schulte', null, 2)];

  it('is unfinished: worse with «обычно», the first result without it', () => {
    const history = historyOf([[1, table('schulte', 'schulte', 40)]]);
    const o = outcome(unfinished(), history);
    expect(o.key).toBeNull();
    expect(o.unfinished).toBe(true);
    expect(o.usual).toBe(40);
    expect(o.verdict).toBe('worse');
    expect(o.tip?.id).toBe('t_unfinished');
    expect(outcome(unfinished()).verdict).toBe('first');
    expect(outcome(unfinished(), null).verdict).toBeNull();
  });

  it('«Красно-чёрная таблица»: no finished alternating task; without one played there is simply no number', () => {
    const o = outcome([table('gorbov', 'black_up', 41), table('gorbov', 'alternate', null)]);
    expect(o.unfinished).toBe(true);
    const none = outcome([table('gorbov', 'black_up', 41)]);
    expect(none.unfinished).toBe(false);
    expect(none.key).toBeNull();
    expect(none.verdict).toBeNull();
  });
});

describe('«обычно» and the verdict', () => {
  it('the median of the earlier results of the same exercise, identity and variant, rounded as the number', () => {
    const history = historyOf([
      [1, reaction('szmr', { medianRt: 300.2 })],
      [2, reaction('szmr', { medianRt: 302 })],
      [3, reaction('szmr', { medianRt: 280, band: 2 })],
      [4, longRun('szmr', 200)],
    ]);
    const o = outcome([reaction('szmr', { medianRt: 288 })], history);
    expect(o.usual).toBe(301);
    expect(o.verdict).toBe('better');
    expect(outcome([reaction('szmr', { medianRt: 289 })], history).verdict).toBe('usual');
    expect(outcome([reaction('szmr', { medianRt: 314 })], history).verdict).toBe('worse');
  });

  it('a set: round(median of the shares · n)', () => {
    const history = historyOf([
      [1, series([...rightItems(7), { given: 1 }, { given: 1 }, { given: 1 }], 7)],
      [2, series([...rightItems(8), { given: 1 }, { given: 1 }], 8)],
      [3, series([...rightItems(3), { given: 1 }, { given: 1 }], 3)],
    ]);
    const items = [...rightItems(17), { given: 1 }, { given: 1 }, { given: 1 }];
    const o = outcome([series(items, 17)], history);
    expect(o.key).toEqual({ value: 17, unit: 'count', of: 20 });
    expect(o.usual).toBe(14);
    expect(o.verdict).toBe('better');
  });

  it('only results started before this one count: a later one, or this one already in the history, does not', () => {
    const current = reaction('szmr', { medianRt: 400 }, { sessionId: 'NOW', startedAt: t(20) });
    const later = reaction('szmr', { medianRt: 100 }, { sessionId: 'L', startedAt: t(21) });
    const earlier = reaction('szmr', { medianRt: 300 }, { sessionId: 'E', startedAt: t(19) });
    const sessions = [session('E', t(19)), session('NOW', t(20)), session('L', t(21))];
    const history = buildResultHistory([earlier, current, later], sessions);
    const o = outcome([current], history);
    expect(o.usual).toBe(300);
    expect(o.verdict).toBe('worse');
  });

  it('an unreadable history: no «обычно» and no verdict, the number stays', () => {
    const o = outcome([reaction('szmr', { medianRt: 288 })], null);
    expect(o.key?.value).toBe(288);
    expect(o.usual).toBeNull();
    expect(o.verdict).toBeNull();
  });

  it('without earlier results: the first result', () => {
    const o = outcome([reaction('szmr', { medianRt: 288 })]);
    expect(o.usual).toBeNull();
    expect(o.verdict).toBe('first');
  });
});

describe('the tip (spec §7.4)', () => {
  const tip = (o: ExerciseOutcome): unknown => o.tip;

  describe('the six reaction exercises', () => {
    it('errors first: the kind with the most cases, table order on a tie', () => {
      expect(tip(outcome([reaction('gonogo', { counts: { hit: 15, commission: 3, false_start: 2 } })]))).toEqual({ id: 'r_nogo', n: 3 });
      expect(tip(outcome([reaction('szmr', { counts: { hit: 16, wrong: 2, false_start: 2 } })]))).toEqual({ id: 'r_wrong_key', n: 2 });
      expect(tip(outcome([reaction('szmr', { counts: { hit: 15, wrong: 2, false_start: 3 } })]))).toEqual({ id: 'r_early', n: 3 });
      expect(tip(outcome([reaction('gonogo', { counts: { hit: 14, commission: 2, false_start: 4 } })]))).toEqual({ id: 'r_early', n: 4 });
    });

    it('then the misses: from max(3, 10 % of the signals)', () => {
      expect(tip(outcome([reaction('pzmr', { counts: { hit: 17, miss: 2, late: 1 } })]))).toEqual({ id: 'r_missed', n: 3 });
      // 60 signals: 6 are needed.
      expect(tip(outcome([reaction('pzmr', { n: 60, counts: { hit: 55, miss: 5 } })]))).toEqual({ id: 'r_few_errors' });
      expect(tip(outcome([reaction('pzmr', { n: 60, counts: { hit: 54, miss: 6 } })]))).toEqual({ id: 'r_missed', n: 6 });
    });

    it('then the verdict worse, the evenness rule, the cost of the conditions, the verdict better', () => {
      const usual300 = historyOf([[1, reaction('szmr', { medianRt: 300 })]]);
      expect(tip(outcome([reaction('szmr', { medianRt: 340, held: true })], usual300))).toEqual({ id: 'r_slower' });
      expect(tip(outcome([reaction('szmr', { medianRt: 300, held: true })], usual300))).toEqual({ id: 'r_uneven' });
      expect(tip(outcome([reaction('szmr', { medianRt: 260 })], usual300))).toEqual({ id: 'r_faster' });
    });

    it('the cost of the conditions from 120 ms: displayedCost of the two shown condition rows (U-R9)', () => {
      const stroop = (fast: number, slow: number): BlockRow =>
        reaction('stroop', { summary: { conditions: { congruent: { n: 10, errors: 0, medianRt: fast }, incongruent: { n: 10, errors: 0, medianRt: slow } } } });
      expect(tip(outcome([stroop(500.4, 630)]))).toEqual({ id: 'r_stroop_cost', ms: 130 });
      expect(tip(outcome([stroop(500, 630), stroop(500, 610)]))).toEqual({ id: 'r_stroop_cost', ms: 120 });
      expect(tip(outcome([stroop(500, 619)]))).toEqual({ id: 'r_clean' });
      const sw = reaction('taskswitch', { summary: { conditions: { repeat: { n: 10, errors: 0, medianRt: 600 }, switch: { n: 10, errors: 0, medianRt: 750 } } } });
      expect(tip(outcome([sw]))).toEqual({ id: 'r_switch_cost', ms: 150 });
      const noise = reaction('pomeh', { summary: { conditions: { quiet: { n: 10, errors: 0, medianRt: 450 }, noisy: { n: 10, errors: 0, medianRt: 570 } } } });
      expect(tip(outcome([noise]))).toEqual({ id: 'r_noise_cost', ms: 120 });
      const half = reaction('pomeh', { summary: { conditions: { quiet: { n: 10, errors: 0, medianRt: 450 }, noisy: { n: 10, errors: 0, medianRt: null } } } });
      expect(tip(outcome([half]))).toEqual({ id: 'r_clean' });
    });

    it('then one error, none, or a few', () => {
      expect(tip(outcome([reaction('szmr', { counts: { hit: 19, false_start: 1 } })]))).toEqual({ id: 'r_one_error' });
      expect(tip(outcome([reaction('szmr', { counts: { hit: 19, late: 1 } })]))).toEqual({ id: 'r_one_error' });
      expect(tip(outcome([reaction('szmr')]))).toEqual({ id: 'r_clean' });
      expect(tip(outcome([reaction('szmr', { counts: { hit: 18, wrong: 1, false_start: 1 } })]))).toEqual({ id: 'r_few_errors' });
    });

    it('the counters are sums over the counted blocks; a long run and a boosted one take the same rules', () => {
      expect(tip(outcome([reaction('szmr', { counts: { hit: 19, wrong: 1 } }), reaction('szmr', { counts: { hit: 19, wrong: 1 } })]))).toEqual({ id: 'r_wrong_key', n: 2 });
      expect(
        tip(outcome([reaction('szmr', { counts: { hit: 19, wrong: 1 } }), reaction('szmr', { counts: { hit: 19, wrong: 1 } }, { flags: ['timing_unreliable'] })])),
      ).toEqual({ id: 'r_one_error' });
      expect(tip(outcome([reaction('pzmr', { n: 70, counts: { hit: 68, false_start: 2 } }, { flags: ['test_format'] })]))).toEqual({ id: 'r_early', n: 2 });
      expect(tip(outcome([reaction('gonogo', { counts: { hit: 18, commission: 2 } }, { flags: ['overload'] })]))).toEqual({ id: 'r_nogo', n: 2 });
    });

    it('a block without counts gives no tip', () => {
      expect(tip(outcome([row('szmr', { band: 1 }, { medianRt: 300 })]))).toBeNull();
    });
  });

  describe('«Поймай момент»', () => {
    const usual38 = historyOf([[1, rdo(38, 0)]]);
    it('early presses, the bias either way, the verdict, an even hand', () => {
      expect(tip(outcome([rdo(40, -20, { hit: 18, false_start: 2 })]))).toEqual({ id: 'd_early', n: 2 });
      expect(tip(outcome([rdo(40, -18)]))).toEqual({ id: 'd_bias_early' });
      expect(tip(outcome([rdo(40, 15)]))).toEqual({ id: 'd_bias_late' });
      expect(tip(outcome([rdo(46, 5)], usual38))).toEqual({ id: 'd_worse' });
      expect(tip(outcome([rdo(30, 5)], usual38))).toEqual({ id: 'd_better' });
      expect(tip(outcome([rdo(38, -14.4)], usual38))).toEqual({ id: 'd_even' });
    });

    it('the bias is the mean over the blocks', () => {
      expect(tip(outcome([rdo(40, -20), rdo(40, 0)]))).toEqual({ id: 'd_even' });
      expect(tip(outcome([rdo(40, -20), rdo(40, -12)]))).toEqual({ id: 'd_bias_early' });
    });

    it('no timed answer at all: no tip', () => {
      expect(tip(outcome([rdo(null, null, { hit: 0, miss: 20 })]))).toBeNull();
      expect(tip(outcome([row('rdo', {}, {})]))).toBeNull();
    });
  });

  describe('the tables', () => {
    it('an unfinished table, many extra clicks, the verdict, none, few', () => {
      const usual40 = historyOf([[1, table('schulte', 'schulte', 40)]]);
      expect(tip(outcome([table('schulte', 'schulte', 38), table('schulte', 'schulte', null)]))).toEqual({ id: 't_unfinished' });
      expect(tip(outcome([table('schulte', 'schulte', 38, 3), table('schulte', 'schulte', 39, 3)]))).toEqual({ id: 't_extra', n: 6 });
      expect(tip(outcome([table('schulte', 'schulte', 38, 3), table('schulte', 'schulte', 39, 2)]))).toEqual({ id: 't_few_extra' });
      expect(tip(outcome([table('schulte', 'schulte', 45)], usual40))).toEqual({ id: 't_slower' });
      expect(tip(outcome([table('schulte', 'schulte', 35, 1)], usual40))).toEqual({ id: 't_faster' });
      expect(tip(outcome([table('schulte', 'schulte', 40)], usual40))).toEqual({ id: 't_no_extra' });
      expect(tip(outcome([table('gorbov', 'black_up', null), table('gorbov', 'alternate', 95)]))).toEqual({ id: 't_unfinished' });
    });
  });

  describe('«Память»', () => {
    it('a hard row, errors in a position or two, the verdict, well held', () => {
      const usual80 = historyOf([[1, memory({ positions: 32, exact: 5 })]]);
      expect(tip(outcome([memory({ positions: 22, exact: 1 })]))).toEqual({ id: 'm_hard' });
      expect(tip(outcome([memory({ positions: 32, exact: 2 })]))).toEqual({ id: 'm_positions' });
      expect(tip(outcome([memory({ positions: 29, exact: 3 })], usual80))).toEqual({ id: 'm_worse' });
      expect(tip(outcome([memory({ positions: 36, exact: 6 })], usual80))).toEqual({ id: 'm_better' });
      expect(tip(outcome([memory({ positions: 32, exact: 3 })], usual80))).toEqual({ id: 'm_good' });
    });
  });

  describe('number series of 0.3.0 as a set', () => {
    it('time ran out on 30 % or more, errors, all right', () => {
      expect(tip(outcome([series([...rightItems(7), { given: null }, { given: null }, { given: null }], 7)]))).toEqual({ id: 's_timeouts', n: 3 });
      expect(tip(outcome([series([...rightItems(8), { given: null }, { given: null, skipped: true }], 8)]))).toEqual({ id: 's_scattered' });
      expect(tip(outcome([series(rightItems(10), 10)]))).toEqual({ id: 's_all_correct' });
    });
  });
});

describe('the difficulty in words (spec §7.5)', () => {
  const levels = (lBefore: number, lAfter: number): Partial<BlockRow> => ({ lBefore, lAfter });

  it('lAfter of the last level-moving block minus lBefore of the first: ±0,5', () => {
    const run = (end: number): ExerciseOutcome => outcome([reaction('szmr', {}, levels(10, 10.5)), reaction('szmr', {}, levels(10.5, end))]);
    expect(run(10.5).difficulty).toEqual({ change: 'harder', reason: null });
    expect(run(10.4).difficulty).toEqual({ change: 'same', reason: null });
    expect(run(9.6).difficulty).toEqual({ change: 'same', reason: null });
    expect(run(9.5).difficulty?.change).toBe('easier');
  });

  it('the boosted parts of a mix do not move it', () => {
    const o = outcome([reaction('stroop', {}, levels(10, 10)), reaction('stroop', {}, { flags: ['overload'], ...levels(13, 14) }), reaction('stroop', {}, levels(10, 10.5))]);
    expect(o.difficulty?.change).toBe('harder');
  });

  it('easier while the verdict is not worse: an interrupted part, else the errors', () => {
    const usual300 = historyOf([[1, reaction('szmr', { medianRt: 300 })]]);
    expect(outcome([reaction('szmr', {}, levels(10, 9.5)), discarded('szmr', levels(9.5, 9))]).difficulty).toEqual({ change: 'easier', reason: 'interrupted' });
    expect(outcome([reaction('szmr', { medianRt: 300 }, levels(10, 9.5))], usual300).difficulty).toEqual({ change: 'easier', reason: 'errors' });
    expect(outcome([reaction('szmr', { medianRt: 260 }, levels(10, 9.5))], usual300).difficulty).toEqual({ change: 'easier', reason: 'errors' });
    expect(outcome([reaction('szmr', { medianRt: 340 }, levels(10, 9.5))], usual300).difficulty).toEqual({ change: 'easier', reason: null });
  });

  it('harder while worse: accurate; the same while better with the evenness rule in the last block: uneven', () => {
    const usual300 = historyOf([[1, reaction('szmr', { medianRt: 300 })]]);
    expect(outcome([reaction('szmr', { medianRt: 340 }, levels(10, 11))], usual300).difficulty).toEqual({ change: 'harder', reason: 'accurate' });
    expect(outcome([reaction('szmr', { medianRt: 260 }, levels(10, 11))], usual300).difficulty).toEqual({ change: 'harder', reason: null });
    expect(outcome([reaction('szmr', { medianRt: 260, held: true }, levels(10, 10))], usual300).difficulty).toEqual({ change: 'same', reason: 'uneven' });
    expect(outcome([reaction('szmr', { medianRt: 260, held: true }, levels(10, 10)), reaction('szmr', { medianRt: 260 }, levels(10, 10))], usual300).difficulty).toEqual({
      change: 'same',
      reason: null,
    });
    expect(outcome([reaction('szmr', { medianRt: 300, held: true }, levels(10, 10))], usual300).difficulty).toEqual({ change: 'same', reason: null });
  });

  it('harder while worse beside a tip that counts today’s errors or misses: no reason, «ошибок почти нет» would deny the count (U-R51)', () => {
    const harder = levels(10, 11);
    const cases: ReadonlyArray<readonly [BlockRow, ResultHistory, TipId]> = [
      [reaction('szmr', { medianRt: 340, counts: { hit: 17, wrong: 3 } }, harder), historyOf([[1, reaction('szmr', { medianRt: 300 })]]), 'r_wrong_key'],
      [reaction('szmr', { medianRt: 340, counts: { hit: 17, false_start: 3 } }, harder), historyOf([[1, reaction('szmr', { medianRt: 300 })]]), 'r_early'],
      [reaction('gonogo', { medianRt: 340, counts: { hit: 17, commission: 3 } }, harder), historyOf([[1, reaction('gonogo', { medianRt: 300 })]]), 'r_nogo'],
      [reaction('szmr', { medianRt: 340, counts: { hit: 16, miss: 4 } }, harder), historyOf([[1, reaction('szmr', { medianRt: 300 })]]), 'r_missed'],
      [rdo(40, 0, { hit: 17, false_start: 3 }, harder), historyOf([[1, rdo(20, 0)]]), 'd_early'],
      [table('schulte', 'schulte', 40, 9, harder), historyOf([[1, table('schulte', 'schulte', 30)]]), 't_extra'],
      [memory({ positions: 28, exact: 2 }, harder), historyOf([[1, memory({ positions: 36, exact: 8 })]]), 'm_positions'],
    ];
    for (const [block, history, tip] of cases) {
      const o = outcome([block], history);
      expect([o.verdict, o.tip?.id], tip).toEqual(['worse', tip]);
      expect(o.difficulty, tip).toEqual({ change: 'harder', reason: null });
    }
    // Beside any other tip the reason stays: «Сегодня медленнее обычного…» counts nothing.
    const slower = outcome([reaction('szmr', { medianRt: 340, counts: { hit: 19, wrong: 1 } }, harder)], historyOf([[1, reaction('szmr', { medianRt: 300 })]]));
    expect([slower.tip?.id, slower.difficulty]).toEqual(['r_slower', { change: 'harder', reason: 'accurate' }]);
  });

  it('no line for a long run, a boosted exercise, the warm-up and a set', () => {
    expect(outcome([longRun('szmr', 350)]).difficulty).toBeNull();
    expect(outcome([reaction('szmr', {}, { flags: ['overload'], ...levels(10, 10) })]).difficulty).toBeNull();
    expect(outcome([reaction('pzmr', {}, { flags: ['warmup'] })]).difficulty).toBeNull();
    expect(outcome([series(rightItems(10), 10)]).difficulty).toBeNull();
  });
});

describe('the flags, in the order of spec §7.7', () => {
  const ids = (o: ExerciseOutcome): unknown => o.flags;

  it('every flag a main result can have, in order', () => {
    const history = historyOf([[1, reaction('stroop', { band: 2, medianRt: 300 })]]);
    const warmup: WarmupToday = { ms: 300, usualMs: 280, spreadMs: 30, usualSpreadMs: 35, days: 5, slower: true };
    const o = outcome(
      [
        reaction('stroop', { summary: { readapt: true } }, { flags: ['calibration'] }),
        reaction('stroop', {}, { flags: ['timing_unreliable'] }),
        reaction('stroop', {}, { flags: ['overload'] }),
        discarded('stroop'),
        reaction('stroop', { summary: { audioPlayed: false } }, { flags: ['fatigued'] }),
      ],
      history,
      { warmup },
    );
    expect(o.verdict).toBe('first');
    expect(ids(o)).toEqual([
      { id: 'unreliable_some', n: 1 },
      { id: 'interrupted', n: 1 },
      { id: 'mix' },
      { id: 'slow_warmup' },
      { id: 'fatigue' },
      { id: 'no_sound' },
      { id: 'calibration' },
      { id: 'new_variant' },
      { id: 'new_keys' },
    ]);
  });

  it('all blocks unreliable; several interrupted parts', () => {
    expect(ids(outcome([reaction('szmr', {}, { flags: ['timing_unreliable'] }), reaction('szmr', {}, { flags: ['timing_unreliable'] })]))).toEqual([{ id: 'unreliable_all' }]);
    expect(ids(outcome([reaction('szmr'), discarded('szmr'), discarded('szmr')]))).toEqual([{ id: 'interrupted', n: 2 }]);
  });

  it('nothing counted: never «one part did not enter the result» — the flag of a result not counted, then the interrupted parts', () => {
    const o = outcome([reaction('szmr', {}, { flags: ['timing_unreliable'] }), discarded('szmr')]);
    expect(o.key).toBeNull();
    expect(ids(o)).toEqual([{ id: 'unreliable_all' }, { id: 'interrupted', n: 1 }]);
    expect(ids(outcome([discarded('szmr'), discarded('szmr')]))).toEqual([{ id: 'interrupted', n: 2 }]);
    // Something counted: one part with dropped frames did not enter it.
    expect(ids(outcome([reaction('szmr', {}, { flags: ['timing_unreliable'] }), discarded('szmr'), reaction('szmr')]))).toEqual([
      { id: 'unreliable_some', n: 1 },
      { id: 'interrupted', n: 1 },
    ]);
  });

  it('a boosted exercise and a long run say what they are; a long run names its signals', () => {
    expect(ids(outcome([reaction('szmr', {}, { flags: ['overload'] })]))).toEqual([{ id: 'boosted' }]);
    expect(ids(outcome([longRun('gonogo', 350)]))).toEqual([{ id: 'long_run', n: 70 }]);
    expect(ids(outcome([row('pzmr', {}, {}, { flags: ['test_format', 'timing_unreliable'] })]))).toEqual([{ id: 'unreliable_all' }, { id: 'long_run' }]);
  });

  it('a card of «Память» whose sound did not play', () => {
    const silent = row('memory', { mode: 'card3x3', length: 9, sound: true }, { mode: 'card3x3', length: 9, sound: false, exact: 5, positionsCorrect: 80, answers: Array.from({ length: 10 }, () => ({})) });
    expect(ids(outcome([silent]))).toEqual([{ id: 'no_sound' }]);
  });

  it('a warm-up that was not slower and a first result without another variant add nothing', () => {
    const warmup: WarmupToday = { ms: 280, usualMs: 280, spreadMs: null, usualSpreadMs: null, days: 5, slower: false };
    expect(ids(outcome([reaction('szmr')], new Map(), { warmup }))).toEqual([]);
    // Another variant played more than 60 days ago, or one without a number, is no reason.
    const old = historyOf([[-50, reaction('szmr', { band: 2 })], [1, reaction('szmr', { band: 3, medianRt: null })]]);
    expect(ids(outcome([reaction('szmr')], old))).toEqual([]);
    expect(ids(outcome([reaction('szmr')], null))).toEqual([]);
  });
});

describe('«Подробнее» (spec §7.6): a row only with a value', () => {
  it('a reaction exercise', () => {
    const history = historyOf([[1, reaction('szmr', { medianRt: 262 })], [2, reaction('szmr', { medianRt: 290 })]]);
    const o = outcome(
      [
        reaction('szmr', { medianRt: 286, meanRt: 290, windowMs: 412, counts: { hit: 17, wrong: 2, false_start: 1 }, bandLabel: '2 цвета на 2 клавиши' }),
        reaction('szmr', { medianRt: 288, meanRt: 292, windowMs: 389, counts: { hit: 18, late: 1, miss: 1 }, held: true, bandLabel: '2 цвета на 2 клавиши' }),
      ],
      history,
    );
    expect(o.details).toEqual([
      { id: 'signals', nums: [40], text: null, at: null },
      { id: 'correct_presses', nums: [35, 40], text: null, at: null },
      { id: 'early', nums: [1], text: null, at: null },
      { id: 'wrong_key', nums: [2], text: null, at: null },
      { id: 'missed', nums: [2], text: null, at: null },
      { id: 'mean_time', nums: [291], text: null, at: null },
      { id: 'evenness', nums: [1], text: null, at: null },
      { id: 'window', nums: [412, 389], text: null, at: null },
      { id: 'conditions', nums: [], text: '2 цвета на 2 клавиши', at: null },
      { id: 'best', nums: [262], text: null, at: t(1) },
    ]);
  });

  it('«Нажать или удержаться» counts the presses on no-go; «Простая реакция» has no wrong key; correct rejections are right answers', () => {
    const gonogo = outcome([reaction('gonogo', { counts: { hit: 15, correct_reject: 4, commission: 1 } })]);
    expect(detailIds(gonogo)).toContain('nogo_presses');
    expect(detail(gonogo, 'correct_presses')?.nums).toEqual([19, 20]);
    expect(detailIds(gonogo)).not.toContain('wrong_key');
    const pzmr = outcome([reaction('pzmr', { windowMs: 400 }), reaction('pzmr', { windowMs: 400 })]);
    expect(detailIds(pzmr)).not.toContain('wrong_key');
    expect(detailIds(pzmr)).not.toContain('nogo_presses');
    expect(detail(pzmr, 'window')?.nums).toEqual([400]);
  });

  it('no counts, no evenness, no window, no band: no rows for them', () => {
    const o = outcome([row('szmr', {}, { medianRt: 300 })]);
    expect(detailIds(o)).toEqual(['best']);
    expect(detail(o, 'best')).toEqual({ id: 'best', nums: [300], text: null, at: o.details[0]?.at });
    expect(detailIds(outcome([row('szmr', {}, { medianRt: null })]))).toEqual([]);
    expect(detailIds(outcome([row('szmr', {}, { medianRt: 300 })], null))).toEqual([]);
  });

  it('a boosted band exercise names the band whose load it played', () => {
    const o = outcome([reaction('szmr', { params: { loadBand: 3, loadBandLabel: 'полоса 3' } }, { flags: ['overload'] })]);
    expect(detail(o, 'conditions')?.text).toBe('полоса 3');
    expect(detail(outcome([reaction('szmr', {}, { flags: ['overload'] })]), 'conditions')?.text).toBe('полоса 1');
    expect(detail(outcome([reaction('szmr', { band: null })]), 'conditions')).toBeUndefined();
  });

  it('the conditions of «Цвет и слово», «Смена правил», «Реакция при помехах»', () => {
    const cond = (fast: string, slow: string, a: number, b: number): object => ({ conditions: { [fast]: { n: 10, errors: 0, medianRt: a }, [slow]: { n: 10, errors: 0, medianRt: b } } });
    const stroop = outcome([reaction('stroop', { summary: cond('congruent', 'incongruent', 520, 610) })]);
    expect(detailIds(stroop).slice(-4)).toEqual(['stroop_same', 'stroop_diff', 'stroop_cost', 'best']);
    expect([detail(stroop, 'stroop_same')?.nums, detail(stroop, 'stroop_diff')?.nums, detail(stroop, 'stroop_cost')?.nums]).toEqual([[520], [610], [90]]);
    const sw = outcome([reaction('taskswitch', { summary: cond('repeat', 'switch', 610, 700) })]);
    expect([detail(sw, 'switch_same')?.nums, detail(sw, 'switch_changed')?.nums, detail(sw, 'switch_cost')?.nums]).toEqual([[610], [700], [90]]);
    const pomeh = outcome([reaction('pomeh', { summary: cond('quiet', 'noisy', 455, 498) })]);
    expect([detail(pomeh, 'noise_off')?.nums, detail(pomeh, 'noise_on')?.nums, detail(pomeh, 'noise_cost')?.nums]).toEqual([[455], [498], [43]]);
    const half = outcome([reaction('pomeh', { summary: { conditions: { quiet: { n: 10, errors: 0, medianRt: 455 } } } })]);
    expect(detailIds(half)).toContain('noise_off');
    expect(detailIds(half)).not.toContain('noise_on');
    expect(detailIds(half)).not.toContain('noise_cost');
  });

  it('the norm line of «Простая реакция» and «Реакция с выбором» when the old rule (normSamples) applies', () => {
    const quiet = { params: { noise: null, audio: null } };
    const pzmr = outcome([reaction('pzmr', quiet)]);
    const cuts = NORMS.pzmrMean.cuts;
    expect(detail(pzmr, 'norm')?.nums).toEqual([cuts[1].at, cuts[2].at]);
    const szmr = outcome([reaction('szmr', { params: { noise: null, audio: null, nColors: 2, nKeys: 2 } })]);
    expect(detail(szmr, 'norm')?.nums).toEqual([NORMS.szmrMean.cuts[1].at, NORMS.szmrMean.cuts[2].at]);
    expect(detail(outcome([reaction('szmr', { params: { noise: null, audio: null, nColors: 3, nKeys: 3 } })]), 'norm')).toBeUndefined();
    expect(detail(outcome([reaction('pzmr', { ...quiet, counts: { hit: 19, miss: 1 } })]), 'norm')).toBeUndefined();
    expect(detail(outcome([reaction('gonogo', quiet)]), 'norm')).toBeUndefined();
  });

  it('«Поймай момент»: no bias below 15 ms either way (the tip then says so too)', () => {
    const even = outcome([rdo(38, -14.4, { hit: 14, early: 4, timing_late: 2 })]);
    expect(even.tip).toEqual({ id: 'd_even' });
    expect(even.details.slice(0, 5)).toEqual([
      { id: 'rdo_hits', nums: [14, 20], text: null, at: null },
      { id: 'rdo_early', nums: [4], text: null, at: null },
      { id: 'rdo_late', nums: [2], text: null, at: null },
      { id: 'rdo_bias', nums: [0], text: null, at: null },
      { id: 'rdo_tolerance', nums: [55], text: null, at: null },
    ]);
    expect(detail(outcome([rdo(40, -18)]), 'rdo_bias')?.nums).toEqual([-18]);
    expect(detail(outcome([rdo(40, 15)]), 'rdo_bias')?.nums).toEqual([15]);
    expect(detailIds(outcome([row('rdo', {}, {})]))).toEqual([]);
  });

  it('«Красно-чёрная таблица»', () => {
    const o = outcome([table('gorbov', 'black_up', 41.2, 1), table('gorbov', 'red_down', 44, 2), table('gorbov', 'alternate', 92)]);
    expect(o.details.slice(0, 5)).toEqual([
      { id: 'gorbov_black', nums: [41.2], text: null, at: null },
      { id: 'gorbov_red', nums: [44], text: null, at: null },
      { id: 'gorbov_alternate', nums: [92], text: null, at: null },
      { id: 'extra_clicks', nums: [3], text: null, at: null },
      { id: 'table_limit', nums: [120], text: null, at: null },
    ]);
    expect(detail(o, 'gorbov_alternate')?.nums[0]).toBe(o.key?.value);
    const unfinished = outcome([table('gorbov', 'black_up', null), table('gorbov', 'alternate', null)]);
    expect(detailIds(unfinished)).toEqual(['extra_clicks', 'table_limit']);
  });

  it('«Поиск чисел»', () => {
    const o = outcome([table('schulte', 'schulte', 38, 1), table('schulte', 'schulte', null, 0), table('schulte', 'schulte', 40, 0)]);
    expect(o.details.slice(0, 4)).toEqual([
      { id: 'tables', nums: [3], text: null, at: null },
      { id: 'unfinished_tables', nums: [1], text: null, at: null },
      { id: 'extra_clicks', nums: [1], text: null, at: null },
      { id: 'table_limit', nums: [48], text: null, at: null },
    ]);
  });

  it('«Память»: rows without an error, each mode, the row length', () => {
    const o = outcome([memory({ positions: 34, exact: 6 }), memory({ positions: 32, exact: 4, mode: 'positions', length: 5, rows: 8 }), memory({ positions: 30, exact: 2 })]);
    expect(o.details.slice(0, 4)).toEqual([
      { id: 'memory_exact_rows', nums: [12, 28], text: null, at: null },
      { id: 'memory_mode', nums: [80], text: 'digits', at: null },
      { id: 'memory_mode', nums: [80], text: 'positions', at: null },
      { id: 'memory_length', nums: [4], text: null, at: null },
    ]);
  });

  it('number series of 0.3.0', () => {
    const items: SeriesItem[] = [...rightItems(6).map((it) => ({ ...it, timeMs: 16_000 })), { given: 1, timeMs: 16_000 }, { given: null, timeMs: 30_000 }, { given: null, skipped: true, timeMs: 2_000 }, { given: 1, timeMs: 14_000 }];
    const o = outcome([series(items, 6, {}, [30_000, 25_000, null])]);
    expect(o.details.slice(0, 5)).toEqual([
      { id: 'set_correct', nums: [6, 10], text: null, at: null },
      { id: 'set_timeouts', nums: [1], text: null, at: null },
      { id: 'set_skipped', nums: [1], text: null, at: null },
      { id: 'set_mean_time', nums: [15.8], text: null, at: null },
      { id: 'set_limit', nums: [30], text: null, at: null },
    ]);
    expect(detail(o, 'best')?.nums).toEqual([6, 10]);
  });

  it('a long run', () => {
    const history = historyOf([[1, longRun('szmr', 341)]]);
    const o = outcome([longRun('szmr', 352)], history);
    expect(o.details).toEqual([
      { id: 'run_signals', nums: [70], text: null, at: null },
      { id: 'run_errors', nums: [2], text: null, at: null },
      { id: 'run_early', nums: [1], text: null, at: null },
      { id: 'run_thirds', nums: [340, 352, 371], text: null, at: null },
      { id: 'best', nums: [341], text: null, at: t(1) },
    ]);
    const partial = row('szmr', {}, { n: 70, counts: { ...COUNTS, hit: 70 }, testFormat: { mean: 350, sd: null, errors: 0, falseStarts: 0, thirds: [350, null, 351] } }, { flags: ['test_format'] });
    expect(detailIds(outcome([partial]))).toEqual(['run_signals', 'run_errors', 'run_early', 'best']);
  });

  it('a long run of «Поймай момент»: the rows of its main card, no «Ошибок», and «Перекос», 0 below 15 ms (U-R23, U-R24)', () => {
    const counts = { ...COUNTS, hit: 30, early: 4, false_start: 2, timing_late: 3, miss: 1 };
    const run = (signed: number): BlockRow =>
      rdo(30, signed, {}, { flags: ['test_format'], summaryJson: JSON.stringify({ n: 40, counts, meanAbsErrorMs: 30, meanSignedErrorMs: signed, testFormat: { mean: 30, sd: 20, errors: 7, falseStarts: 2, thirds: [28, 30, 32] } }) });
    const o = outcome([run(-9)]);
    expect(o.details).toEqual([
      { id: 'run_signals', nums: [40], text: null, at: null },
      { id: 'rdo_hits', nums: [30, 40], text: null, at: null },
      { id: 'rdo_early', nums: [6], text: null, at: null },
      { id: 'rdo_late', nums: [3], text: null, at: null },
      { id: 'run_thirds', nums: [28, 30, 32], text: null, at: null },
      { id: 'rdo_bias', nums: [0], text: null, at: null },
      { id: 'best', nums: [30], text: null, at: t(20, nextId) },
    ]);
    // the tip names the presses before the dot approached: 2, never above «Рано» (6)
    expect(o.tip).toEqual({ id: 'd_early', n: 2 });
    expect(detailIds(outcome([longRun('szmr', 352)]))).toEqual(expect.arrayContaining(['run_errors', 'run_early']));
    expect(detail(outcome([run(21)]), 'rdo_bias')?.nums).toEqual([21]);
    expect(detailIds(outcome([longRun('szmr', 352)]))).not.toContain('rdo_bias');
  });

  it('nothing counted: no «Лучший результат» row, even with a history (ruling U-R23)', () => {
    const history = historyOf([[1, reaction('szmr', { medianRt: 300 })]]);
    const o = outcome([reaction('szmr', { medianRt: 280 }, { flags: ['timing_unreliable'] }), discarded('szmr')], history);
    expect(o.key).toBeNull();
    expect(detailIds(o)).not.toContain('best');
  });

  it('the best: a set by its share, the earliest of equal ones; this result when it is the best', () => {
    const history = historyOf([
      [1, series([...rightItems(9), { given: 1 }], 9)],
      [2, series(rightItems(3), 3)],
      [3, series(rightItems(5), 5)],
    ]);
    const o = outcome([series([...rightItems(8), { given: 1 }, { given: 1 }], 8)], history);
    expect(detail(o, 'best')).toEqual({ id: 'best', nums: [3, 3], text: null, at: t(2) });
    const now = outcome([reaction('szmr', { medianRt: 250 }, { startedAt: t(20, 5) })], historyOf([[1, reaction('szmr', { medianRt: 262 })]]));
    expect(detail(now, 'best')).toEqual({ id: 'best', nums: [250], text: null, at: t(20, 5) });
    const memoryBest = outcome([memory({ positions: 30, exact: 3 })], historyOf([[1, memory({ positions: 36, exact: 3 })]]));
    expect(detail(memoryBest, 'best')?.nums).toEqual([90]);
  });

  it('after the warm-up: its two rows; an exercise ended early: the parts played', () => {
    const warmup: WarmupToday = { ms: 286.4, usualMs: 301, spreadMs: 31.2, usualSpreadMs: 35, days: 4, slower: false };
    const o = outcome([reaction('szmr'), reaction('szmr')], null, { warmup, planned: 7 });
    expect(o.details.slice(-3)).toEqual([
      { id: 'warmup_today', nums: [286, 301], text: null, at: null },
      { id: 'warmup_spread', nums: [31, 35], text: null, at: null },
      { id: 'parts_played', nums: [2, 7], text: null, at: null },
    ]);
    const first: WarmupToday = { ms: 290, usualMs: null, spreadMs: null, usualSpreadMs: null, days: 1, slower: false };
    expect(outcome([reaction('szmr')], null, { warmup: first, planned: 1 }).details.slice(-1)).toEqual([{ id: 'warmup_today', nums: [290], text: null, at: null }]);
    const spread: WarmupToday = { ms: 290, usualMs: null, spreadMs: 30, usualSpreadMs: null, days: 1, slower: false };
    expect(detail(outcome([reaction('szmr')], null, { warmup: spread }), 'warmup_spread')?.nums).toEqual([30]);
  });
});

describe('buildResultHistory', () => {
  it('one entry per result of training and free sessions, keyed by exercise, identity and variant, in time order', () => {
    const blocks = [
      ...onDay([reaction('pzmr', { band: 0, medianRt: 280 }, { flags: ['warmup'] }), reaction('szmr', { medianRt: 300 }), reaction('szmr', { medianRt: 310 }), series(rightItems(10), 8)], 2, 'A'),
      ...onDay([reaction('szmr', { medianRt: 250 })], 3, 'D'),
      ...onDay([reaction('szmr', { medianRt: 320 })], 1, 'F'),
      ...onDay([reaction('szmr', { medianRt: 999 })], 4, 'unknown'),
    ];
    const sessions = [session('A', t(2)), session('D', t(3), { kind: 'diagnostic' }), session('F', t(1), { kind: 'free' })];
    const history = buildResultHistory(blocks, sessions);
    expect([...history.keys()].sort()).toEqual(['numseries|set|all', 'pzmr|warmup|all', 'szmr|main|band1']);
    expect(history.get('szmr|main|band1')).toEqual([
      { at: t(1), sessionId: 'F', value: 320, of: null },
      { at: t(2, 1), sessionId: 'A', value: 305, of: null },
    ]);
    expect(history.get('numseries|set|all')).toEqual([{ at: t(2, 3), sessionId: 'A', value: 8, of: 10 }]);
  });

  it('a «Счёт и логика» session counts: the set of every exercise enters, «Как на тесте» stays out (spec §10.1, §7.2)', () => {
    const other = (module: BlockModuleId): BlockRow => ({ ...series(rightItems(4), 3), module });
    const blocks = onDay([other('mental'), series(rightItems(10), 7), other('details'), other('mock')], 2, 'L');
    const sessions = [session('L', t(2), { kind: 'logic' })];
    const history = buildResultHistory(blocks, sessions);
    expect([...history.keys()]).toEqual(['mental|set|all', 'numseries|set|all', 'details|set|all']);
    expect(history.get('numseries|set|all')).toEqual([{ at: t(2, 1), sessionId: 'L', value: 7, of: 10 }]);
    expect(history.get('details|set|all')).toEqual([{ at: t(2, 2), sessionId: 'L', value: 3, of: 4 }]);
    expect(sessionOutcomes(blocks, sessions, ['L']).map((o) => [o.exercise, o.identity, o.key?.value])).toEqual([
      ['mental', 'set', 3],
      ['numseries', 'set', 7],
      ['details', 'set', 3],
    ]);
    expect(() => outcome([other('mock')])).toThrow('no result of a block of mock');
  });

  it('a result without a number is kept with value null; an unreadable date sorts first', () => {
    const blocks = [...onDay([table('schulte', 'schulte', null)], 2, 'A'), { ...table('schulte', 'schulte', 30), sessionId: 'B', startedAt: 'damaged' }];
    const history = buildResultHistory(blocks, [session('A', t(2)), session('B', t(3))]);
    expect(history.get('schulte|main|size5')).toEqual([
      { at: 'damaged', sessionId: 'B', value: 30, of: null },
      { at: t(2), sessionId: 'A', value: null, of: null },
    ]);
  });

  it('a 0.3.0 history recorded through the controller gives «обычно» to every exercise it played; diagnostics stay out', async () => {
    const repo = await recordHistory();
    const [blocks, sessions] = await Promise.all([repo.listBlocks(), repo.listSessions()]);
    const history = buildResultHistory(blocks, sessions);
    const diagnostic = sessions.find((s) => s.kind === 'diagnostic');
    expect(diagnostic).toBeDefined();
    const entries = [...history.values()].flat();
    expect(entries.some((e) => e.sessionId === diagnostic?.id)).toBe(false);
    const later = new Date(Date.parse(blocks.at(-1)?.startedAt ?? '') + DAY_MS).toISOString();
    // Every module was played outside the diagnostic. «Красно-чёрная таблица» plays its three tasks at any scale (§6.3):
    // the alternating one gives its number.
    const counted = new Set(blocks.filter((b) => b.sessionId !== diagnostic?.id).map((b) => b.module));
    const withUsual = new Set(
      [...history].filter(([, list]) => usualOf(list.map((e) => ({ at: e.at, value: e.value })), later) !== null).map(([key]) => key.split('|')[0]),
    );
    expect(withUsual).toEqual(counted);
    expect([...counted].sort()).toEqual(['gonogo', 'gorbov', 'memory', 'numseries', 'pomeh', 'pzmr', 'rdo', 'schulte', 'stroop', 'szmr', 'taskswitch']);
  });

  it('a 0.3.0 segment of «Красно-чёрная таблица» (three tasks, then tables of its own) gives its number', () => {
    const blocks = onDay(
      [table('gorbov', 'black_up', 40), table('gorbov', 'red_down', 45), table('gorbov', 'alternate', 98), table('gorbov', 'alternate', 92, 0, { paramsJson: '{"task":"alternate","table":"own"}' })],
      2,
      'A',
    );
    const history = buildResultHistory(blocks, [session('A', t(2))]);
    expect(history.get('gorbov|main|all')?.map((e) => e.value)).toEqual([95]);
  });
});

describe('sessionOutcomes', () => {
  /** The segments of a day: a warm-up, two exercises, a long run, a set. */
  const day = (sessionId: string, d: number, rt: number): BlockRow[] =>
    onDay(
      [
        reaction('pzmr', { band: 0, medianRt: rt - 20 }, { flags: ['warmup'] }),
        reaction('szmr', { medianRt: rt }),
        reaction('szmr', { medianRt: rt + 4 }),
        table('schulte', 'schulte', rt / 10),
        longRun('gonogo', rt + 50),
        series(rightItems(10), Math.round(rt / 40)),
      ],
      d,
      sessionId,
    );

  it('gives the verdicts the card gave right after each segment, without the warm-up', () => {
    const before = [...day('S0', 1, 300), ...day('S1', 2, 310)];
    const today = day('S2', 3, 260);
    const after = day('S3', 4, 400);
    const sessions: SessionRow[] = ['S0', 'S1', 'S2', 'S3'].map((id, i) => session(id, t(i + 1)));
    // What the controller holds: the history before the session, then each segment of it as it is stored.
    const segments = [[today[1], today[2]], [today[3]], [today[4]], [today[5]]] as BlockRow[][];
    const atTheTime: ExerciseOutcome[] = [];
    let stored: BlockRow[] = [...before, today[0] as BlockRow];
    for (const segment of segments) {
      const withSegment = [...stored, ...segment];
      const o = exerciseOutcome({ blocks: segment, items: [], history: buildResultHistory(stored, sessions), now: new Date(t(3, 30)) });
      // The history may already hold the segment's own blocks: the result never compares with itself.
      expect(exerciseOutcome({ blocks: segment, items: [], history: buildResultHistory(withSegment, sessions), now: new Date(t(3, 30)) })).toEqual(o);
      atTheTime.push(o);
      stored = withSegment;
    }
    const later = sessionOutcomes([...before, ...today, ...after], sessions, ['S2']);
    expect(later).toEqual(atTheTime);
    expect(later.map((o) => [o.exercise, o.identity, o.verdict])).toEqual([
      ['szmr', 'main', 'better'],
      ['schulte', 'main', 'better'],
      ['gonogo', 'long_run', 'better'],
      ['numseries', 'set', 'usual'],
    ]);
  });

  it('several sessions in the order asked; a diagnostic or an unknown session has no results', () => {
    const blocks = [...day('S0', 1, 300), ...day('S1', 2, 310), ...onDay([reaction('szmr')], 3, 'D')];
    const sessions = [session('S0', t(1)), session('S1', t(2)), session('D', t(3), { kind: 'diagnostic' })];
    const outcomes = sessionOutcomes(blocks, sessions, ['S1', 'S0', 'D', 'X']);
    expect(outcomes.map((o) => o.verdict)).toEqual(['usual', 'usual', 'usual', 'usual', 'first', 'first', 'first', 'first']);
  });
});

describe('restPart', () => {
  it('a reaction part: errors with a penalty, misses, clean when every signal was a success', () => {
    expect(restPart(reaction('gonogo', { counts: { hit: 15, wrong: 0, false_start: 1, commission: 2, miss: 1, late: 1 } }))).toEqual({
      penaltyErrors: 3,
      missed: 2,
      tableUnfinished: false,
      extraClicks: null,
      memoryPercent: null,
      clean: false,
    });
    expect(restPart(reaction('gonogo', { counts: { hit: 16, correct_reject: 4 } })).clean).toBe(true);
    expect(restPart(rdo(30, 0, { hit: 18, early: 2 })).clean).toBe(false);
  });

  it('a table part: unfinished, extra clicks, clean', () => {
    expect(restPart(table('schulte', 'schulte', null, 4))).toMatchObject({ tableUnfinished: true, extraClicks: 4, clean: false });
    expect(restPart(table('gorbov', 'alternate', 92, 0))).toMatchObject({ tableUnfinished: false, extraClicks: 0, clean: true });
  });

  it('a memory part: its positions right', () => {
    expect(restPart(memory({ positions: 22, exact: 1 }))).toMatchObject({ memoryPercent: 55, clean: false });
    expect(restPart(memory({ positions: 40, exact: 10 }))).toMatchObject({ memoryPercent: 100, clean: true });
  });

  it('a series part is clean when every answer is right; a part counted as 0 after Esc is never clean', () => {
    expect(restPart(series(rightItems(3), 3)).clean).toBe(true);
    expect(restPart(series(rightItems(3), 2)).clean).toBe(false);
    expect(restPart(discarded('szmr'))).toEqual({ penaltyErrors: 0, missed: 0, tableUnfinished: false, extraClicks: null, memoryPercent: null, clean: false });
    expect(restPart(discarded('schulte'))).toMatchObject({ tableUnfinished: false, extraClicks: null, clean: false });
  });
});

describe('the condition rows and the tip agree (ruling U-R9)', () => {
  const cond = (module: 'stroop' | 'taskswitch' | 'pomeh'): readonly [string, string] =>
    module === 'stroop' ? ['congruent', 'incongruent'] : module === 'taskswitch' ? ['repeat', 'switch'] : ['quiet', 'noisy'];
  const ROWS = {
    stroop: ['stroop_same', 'stroop_diff', 'stroop_cost', 'r_stroop_cost'],
    taskswitch: ['switch_same', 'switch_changed', 'switch_cost', 'r_switch_cost'],
    pomeh: ['noise_off', 'noise_on', 'noise_cost', 'r_noise_cost'],
  } as const;
  const block = (module: 'stroop' | 'taskswitch' | 'pomeh', fast: number | null, slow: number | null): BlockRow => {
    const [f, sl] = cond(module);
    return reaction(module, { summary: { conditions: { [f]: { n: 10, errors: 0, medianRt: fast }, [sl]: { n: 10, errors: 0, medianRt: slow } } } });
  };

  it('three blocks (500, 700), (510, 560), (600, 640): rows 510 and 640, cost 130, and the tip says 130', () => {
    const o = outcome([block('stroop', 500, 700), block('stroop', 510, 560), block('stroop', 600, 640)]);
    expect([detail(o, 'stroop_same')?.nums, detail(o, 'stroop_diff')?.nums, detail(o, 'stroop_cost')?.nums]).toEqual([[510], [640], [130]]);
    expect(o.tip).toEqual({ id: 'r_stroop_cost', ms: 130 });
  });

  it('each row is rounded once, after the median', () => {
    const o = outcome([block('pomeh', 450.4, 570.4), block('pomeh', 450.6, 570.6)]);
    expect([detail(o, 'noise_off')?.nums, detail(o, 'noise_on')?.nums, detail(o, 'noise_cost')?.nums]).toEqual([[451], [571], [120]]);
    expect(o.tip).toEqual({ id: 'r_noise_cost', ms: 120 });
  });

  it('property: the cost row is displayedCost of the two rows, and the tip names that cost from 120 ms', () => {
    const median = fc.option(fc.double({ min: 200, max: 1200, noNaN: true }), { nil: null, freq: 5 });
    fc.assert(
      fc.property(fc.constantFrom('stroop' as const, 'taskswitch' as const, 'pomeh' as const), fc.array(fc.tuple(median, median), { minLength: 1, maxLength: 7 }), (module, pairs) => {
        const o = outcome(pairs.map(([a, b]) => block(module, a, b)));
        const [fastId, slowId, costId, tipId] = ROWS[module];
        const fast = detail(o, fastId)?.nums[0];
        const slow = detail(o, slowId)?.nums[0];
        const cost = detail(o, costId)?.nums[0];
        expect(cost !== undefined).toBe(fast !== undefined && slow !== undefined);
        if (fast !== undefined && slow !== undefined) expect(cost).toBe(displayedCost(fast, slow));
        if (o.tip?.ms !== undefined) expect(o.tip.ms).toBe(cost);
        // No errors, no history, an even hand: the tip is the cost one exactly when the cost reaches 120 ms.
        expect(o.tip).toEqual(cost !== undefined && cost >= 120 ? { id: tipId, ms: cost } : { id: 'r_clean' });
      }),
      { numRuns: 1000 },
    );
  });
});

describe('«Поймай момент»: «Рано» counts every press before the mark (ruling U-R10)', () => {
  it('hit 14, early 1, late 2, early presses 3: the row says 4, the tip 3', () => {
    const o = outcome([rdo(40, -5, { hit: 14, early: 1, timing_late: 2, false_start: 3 })]);
    expect(detail(o, 'rdo_hits')?.nums).toEqual([14, 20]);
    expect(detail(o, 'rdo_early')?.nums).toEqual([4]);
    expect(detail(o, 'rdo_late')?.nums).toEqual([2]);
    expect(o.tip).toEqual({ id: 'd_early', n: 3 });
  });

  it('property: «Попал точно» + «Рано» + «Поздно» are the signals without the misses; the tip never names more than the row', () => {
    const count = fc.integer({ min: 0, max: 20 });
    fc.assert(
      fc.property(fc.array(fc.record({ hit: count, early: count, timing_late: count, false_start: count, miss: count }), { minLength: 1, maxLength: 5 }), (parts) => {
        const blocks = parts.map((c) =>
          row('rdo', { periodMs: 2000, toleranceMs: 55 }, { n: c.hit + c.early + c.timing_late + c.false_start + c.miss, counts: { ...COUNTS, ...c }, meanAbsErrorMs: 30, meanSignedErrorMs: 0 }),
        );
        const o = outcome(blocks);
        const n = parts.reduce((a, c) => a + c.hit + c.early + c.timing_late + c.false_start + c.miss, 0);
        const misses = parts.reduce((a, c) => a + c.miss, 0);
        const shown = (id: DetailId): number => detail(o, id)?.nums[0] ?? NaN;
        expect(shown('rdo_hits') + shown('rdo_early') + shown('rdo_late')).toBe(n - misses);
        if (o.tip?.id === 'd_early') expect(o.tip.n).toBeLessThanOrEqual(shown('rdo_early'));
      }),
      { numRuns: 1000 },
    );
  });
});

describe('nothing counted: no rows of zeros', () => {
  it('tables, «Поймай момент» and a reaction exercise all of whose parts are out of the result have no rows of their own', () => {
    expect(detailIds(outcome([discarded('schulte', { paramsJson: '{"task":"schulte","size":5,"timeLimitMs":48000}' })]))).toEqual([]);
    expect(detailIds(outcome([discarded('gorbov', { paramsJson: '{"task":"alternate","timeLimitMs":192000}' })]))).toEqual([]);
    expect(detailIds(outcome([rdo(30, 0, {}, { flags: ['timing_unreliable'] })]))).toEqual([]);
    expect(detailIds(outcome([reaction('szmr', {}, { flags: ['timing_unreliable'] }), discarded('szmr')]))).toEqual([]);
    // The rows that do not come from the counted blocks stay.
    expect(detailIds(outcome([discarded('szmr')], null, { planned: 5 }))).toEqual(['parts_played']);
  });
});

describe('the order of the rows is the caller\'s no longer', () => {
  /** A fixed permutation that is never the identity for two rows or more. */
  const shuffle = <T,>(xs: readonly T[]): T[] => {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = (i * 5 + 3) % i;
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  };

  it('buildResultHistory sorts each session\'s blocks by startedAt', () => {
    const blocks = [
      ...onDay([reaction('szmr', { medianRt: 300 }), reaction('szmr', { medianRt: 310 }), reaction('gonogo', { medianRt: 400 }), table('schulte', 'schulte', 30)], 2, 'A'),
      ...onDay([reaction('szmr', { medianRt: 320 }), series(rightItems(10), 8)], 3, 'B'),
    ];
    const sessions = [session('A', t(2)), session('B', t(3))];
    const ordered = buildResultHistory(blocks, sessions);
    expect(ordered.get('szmr|main|band1')?.map((e) => e.value)).toEqual([305, 320]);
    expect(buildResultHistory(shuffle(blocks), sessions)).toEqual(ordered);
    expect(buildResultHistory([...blocks].reverse(), sessions)).toEqual(ordered);
  });

  it('a block with an unreadable date keeps its place among the others', () => {
    const rows = [
      reaction('szmr', { medianRt: 310 }, { sessionId: 'A', startedAt: t(2, 2) }),
      reaction('gonogo', { medianRt: 400 }, { sessionId: 'A', startedAt: 'damaged' }),
      reaction('szmr', { medianRt: 300 }, { sessionId: 'A', startedAt: t(2, 1) }),
      reaction('gonogo', { medianRt: 410 }, { sessionId: 'A', startedAt: t(2, 3) }),
    ];
    const history = buildResultHistory(rows, [session('A', t(2))]);
    // In time order the readable blocks fill the places around it: szmr, (gonogo), szmr, gonogo — two szmr results.
    expect(history.get('szmr|main|band1')).toEqual([
      { at: t(2, 1), sessionId: 'A', value: 300, of: null },
      { at: t(2, 2), sessionId: 'A', value: 310, of: null },
    ]);
    expect(history.get('gonogo|main|band1')?.map((e) => e.value)).toEqual([400, 410]);
  });

  it('sessionOutcomes and exerciseOutcome sort too', () => {
    const blocks = [
      ...onDay([reaction('szmr', { medianRt: 300 }), reaction('szmr', { medianRt: 304 }), table('schulte', 'schulte', 30), longRun('gonogo', 350)], 1, 'S0'),
      ...onDay([reaction('szmr', { medianRt: 260 }), reaction('szmr', { medianRt: 262 }), table('schulte', 'schulte', 26), longRun('gonogo', 300)], 2, 'S1'),
    ];
    const sessions = [session('S0', t(1)), session('S1', t(2))];
    const ordered = sessionOutcomes(blocks, sessions, ['S1']);
    expect(ordered.map((o) => o.verdict)).toEqual(['better', 'better', 'better']);
    expect(sessionOutcomes(shuffle(blocks), sessions, ['S1'])).toEqual(ordered);
    const segment = blocks.filter((b) => b.sessionId === 'S1' && b.module === 'szmr');
    const history = buildResultHistory(blocks, sessions);
    expect(outcome([...segment].reverse(), history)).toEqual(outcome(segment, history));
  });
});

describe('sessionOutcomes with an unreadable block date', () => {
  const earlier = reaction('szmr', { medianRt: 300 }, { sessionId: 'S0', startedAt: t(1) });
  const damaged = reaction('szmr', { medianRt: 302 }, { sessionId: 'S1', startedAt: 'damaged' });

  it('falls back on the session\'s start, or on the `now` given', () => {
    const [byStart] = sessionOutcomes([earlier, damaged], [session('S0', t(1)), session('S1', t(2))], ['S1']);
    expect(byStart?.usual).toBe(300);
    expect(byStart?.verdict).toBe('usual');
    const [byNow] = sessionOutcomes([earlier, damaged], [session('S0', t(1)), session('S1', 'also damaged')], ['S1'], new Date(t(3)));
    expect(byNow?.usual).toBe(300);
  });

  it('never throws: without any readable date there is no «обычно»', () => {
    const [o] = sessionOutcomes([earlier, damaged], [session('S0', t(1)), session('S1', 'also damaged')], ['S1']);
    expect(o?.key?.value).toBe(302);
    expect(o?.usual).toBeNull();
    expect(o?.verdict).toBe('first');
    expect(detailIds(o as ExerciseOutcome)).not.toContain('best');
  });
});

describe('the pinned export files of 0.2.0 and 0.3.0 (Review Focus 1, U-R13)', () => {
  const classOfRow = (b: BlockRow): string => (b.flags.includes('warmup') ? 'warmup' : b.flags.includes('test_format') ? 'long_run' : 'play');

  /** The segments of a file's training and free sessions, as the history groups them: runs of one module and class. */
  function segmentsOfFile(file: OldExport): BlockRow[][] {
    const counted = new Set(file.sessions.filter((s) => s.kind !== 'diagnostic').map((s) => s.id));
    const out: BlockRow[][] = [];
    for (const b of file.blocks) {
      if (!counted.has(b.sessionId)) continue;
      const current = out.at(-1);
      const last = current?.at(-1);
      if (current !== undefined && last?.sessionId === b.sessionId && last.module === b.module && classOfRow(last) === classOfRow(b)) current.push(b);
      else out.push([b]);
    }
    return out;
  }

  /** `segment` played again `later`, in a session of its own. */
  const playedAgain = (segment: readonly BlockRow[], later: number): BlockRow[] =>
    segment.map((b, i) => ({ ...b, id: `again-${b.id}`, sessionId: 'today', startedAt: new Date(later + i * 60_000).toISOString() }));

  it('the history of the 0.3.0 file gives «обычно» to every exercise with blocks in the file, whatever it played', () => {
    const file = pinnedExport('export-0.3.0.json');
    const history = buildResultHistory(file.blocks, file.sessions);
    const later = Date.parse(file.blocks.at(-1)?.startedAt ?? '') + DAY_MS;
    const segments = segmentsOfFile(file).filter((seg) => classOfRow(seg[0] as BlockRow) !== 'warmup');
    expect(new Set(segments.map((seg) => seg[0]?.module))).toEqual(new Set(MODULE_IDS));
    // Every kind of result in the file (main, boosted, long run, set; each variant) played again a day later.
    const checked = new Set<string>();
    for (const segment of segments.reverse()) {
      const o = exerciseOutcome({ blocks: playedAgain(segment, later), items: [], history, now: new Date(later) });
      const key = `${o.exercise}|${o.identity}|${o.variant}`;
      if (checked.has(key)) continue;
      checked.add(key);
      expect(o.usual, key).not.toBeNull();
      expect(o.verdict, key).not.toBe('first');
    }
    expect([...checked].map((k) => k.split('|')[1])).toEqual(expect.arrayContaining(['main', 'boosted', 'long_run', 'set']));
  });

  it('the 0.2.0 file: its blocks have no band — a variant of their own; its warm-ups, without a flag, are warm-ups (U-R13)', () => {
    const file = pinnedExport('export-0.2.0.json');
    const history = buildResultHistory(file.blocks, file.sessions);
    const keys = [...history.keys()];
    // 0.2.0 had no warm-up flag and no long runs.
    expect(keys.filter((k) => k.includes('|long_run|'))).toEqual([]);
    for (const m of BAND_MODULES) expect(keys.filter((k) => k.startsWith(`${m}|main|`)), m).toEqual([`${m}|main|none`]);
    // The warm-up of a 0.2.0 training (its first part, «Простая реакция» without a flag and without a band) is read as the
    // warm-up it was (ruling U-R13, task U8a): it is no result of pzmr|main|none — not in «обычно», the charts or
    // «Лучший результат» — and gets no card; the free «Простая реакция» stays a main result.
    const trainings = file.sessions.filter((s) => s.kind === 'training');
    for (const s of trainings) {
      const first = file.blocks.find((b) => b.sessionId === s.id);
      expect(first?.module).toBe('pzmr');
      expect(first?.flags.includes('warmup')).toBe(false);
      expect(history.get('pzmr|main|none')?.some((e) => e.sessionId === s.id) ?? false, s.id).toBe(false);
      expect(history.get('pzmr|warmup|all')?.some((e) => e.sessionId === s.id), s.id).toBe(true);
      expect(sessionOutcomes(file.blocks, file.sessions, [s.id]).map((o) => o.exercise)).not.toContain('pzmr');
    }
    const later = Date.parse(file.blocks.at(-1)?.startedAt ?? '') + DAY_MS;
    const free = file.blocks.filter((b) => b.module === 'pzmr' && file.sessions.find((s) => s.id === b.sessionId)?.kind === 'free');
    const again = exerciseOutcome({ blocks: playedAgain(free, later), items: [], history, now: new Date(later) });
    expect(again).toMatchObject({ variant: 'none', verdict: expect.not.stringMatching(/^first$/) as unknown });
    expect(again.usual).not.toBeNull();
    // A block with a band (0.3.0 and later) is another variant: its first result has no «обычно».
    const banded = exerciseOutcome({
      blocks: [reaction('pzmr', { band: 0 }, { sessionId: 'today', startedAt: new Date(later).toISOString() })],
      items: [],
      history,
      now: new Date(later),
    });
    expect(banded).toMatchObject({ variant: 'band0', usual: null, verdict: 'first' });
  });
});

describe('an old warm-up without its flag (ruling U-R13)', () => {
  const old = (day: number, sessionId: string): BlockRow[] =>
    onDay([reaction('pzmr', { band: null, medianRt: 250 }), reaction('pzmr', { band: null, medianRt: 252 }), reaction('szmr', { band: null, medianRt: 400 })], day, sessionId);

  it('the first «Простая реакция» of a training, without a band, is the warm-up: no main result, no card', () => {
    const blocks = old(1, 'A');
    const history = buildResultHistory(blocks, [session('A', t(1))]);
    expect([...history.keys()].sort()).toEqual(['pzmr|warmup|all', 'szmr|main|none']);
    expect(sessionOutcomes(blocks, [session('A', t(1))], ['A']).map((o) => o.exercise)).toEqual(['szmr']);
  });

  it('a free «Простая реакция» without a band, a banded one first in a training and one later in it stay main results', () => {
    const free = old(1, 'F');
    const banded = onDay([reaction('pzmr', { band: 0, medianRt: 250 }), reaction('szmr', { medianRt: 400 })], 2, 'B');
    const later = onDay([reaction('szmr', { band: null, medianRt: 400 }), reaction('pzmr', { band: null, medianRt: 250 })], 3, 'C');
    const sessions = [session('F', t(1), { kind: 'free' }), session('B', t(2)), session('C', t(3))];
    const history = buildResultHistory([...free, ...banded, ...later], sessions);
    expect(history.get('pzmr|main|none')?.map((e) => e.sessionId)).toEqual(['F', 'C']);
    expect(history.get('pzmr|main|band0')?.map((e) => e.sessionId)).toEqual(['B']);
    expect(history.has('pzmr|warmup|all')).toBe(false);
  });
});

// ---------- the sets of «Счёт и логика» (0.4.0) ----------

interface SetTask {
  pattern: PatternId;
  /** Right unless `wrong` or a reason. */
  wrong?: true;
  reason?: 'timeout' | 'skipped';
  timeMs?: number;
  limitMs?: number;
}

/** A set block of 0.4.0 (spec §10.3): `tasks` in order; the rating and the pace before and after it. */
function logicSet(
  exercise: LogicExerciseId,
  tasks: readonly SetTask[],
  state: { ratingBefore?: number; ratingAfter?: number; paceBefore?: number; paceAfter?: number } = {},
  over: Partial<BlockRow> = {},
): BlockRow {
  const right = (x: SetTask): boolean => x.wrong !== true && x.reason === undefined;
  const items = tasks.map((x, i) => ({
    pattern: x.pattern,
    seed: i,
    targetD: 900,
    d: 905,
    dEff: 905,
    limitMs: x.limitMs ?? 20_000,
    correct: right(x),
    given: right(x) ? '12' : x.reason === undefined ? '11' : null,
    timeMs: x.timeMs ?? 8000,
    ...(x.reason === undefined ? {} : { reason: x.reason }),
  }));
  const summary = {
    correct: items.filter((it) => it.correct).length,
    total: items.length,
    timeouts: tasks.filter((x) => x.reason === 'timeout').length,
    skipped: tasks.filter((x) => x.reason === 'skipped').length,
    ratingBefore: state.ratingBefore ?? 1000,
    ratingAfter: state.ratingAfter ?? 1000,
    paceBefore: state.paceBefore ?? 0,
    paceAfter: state.paceAfter ?? 0,
    items,
  };
  const params = { exercise, items: items.length, structTarget: 900, pace: 0, limits: items.map((it) => it.limitMs) };
  return row(exercise, params, summary, { lBefore: 0, lAfter: 0, ...over });
}

const many = (n: number, task: SetTask): SetTask[] => Array.from({ length: n }, () => task);
const ALL_RIGHT = (n: number, pattern: PatternId = 'm_addsub'): SetTask[] => many(n, { pattern });

/** A scored task of a set, as the controller holds it after scoreSet. */
function scored(pattern: PatternId, seed: number, given: string | null, correct: boolean, reason?: 'timeout' | 'skipped'): SetItemResult {
  const task: TaskItem = {
    id: `${pattern}:${String(seed)}`,
    exercise: 'mental',
    pattern,
    seed,
    targetD: 900,
    difficulty: 905,
    prompt: { kind: 'text', text: '', lines: ['6 × 7'] },
    answer: { kind: 'number', value: { n: 42, d: 1 }, forms: ['integer'], reduced: false, display: 'integer', places: null, unitLabel: null },
    solution: ['6 × 7 = 42.', 'Ответ: 42.'],
    column: null,
    baseLimitMs: 20_000,
    params: {},
  };
  return { item: { task, timeLimitMs: 20_000, review: null }, answer: { itemId: task.id, given, timeMs: 5000, ...(reason === undefined ? {} : { reason }) }, correct, success: correct, dEff: 905 };
}

describe('«Счёт и логика» sets: the result (spec §7.2)', () => {
  it('a set of any exercise: identity set, paper, one variant, «верно» of its tasks', () => {
    const o = outcome([logicSet('mental', [...ALL_RIGHT(8), { pattern: 'm_mul', wrong: true }, { pattern: 'm_div', reason: 'timeout' }])]);
    expect(o).toMatchObject({ exercise: 'mental', identity: 'set', variant: 'all', world: 'paper', key: { value: 8, unit: 'count', of: 10 }, parts: 1, mistakes: [] });
  });

  it('«обычно» is round(median share · n); the tolerance is max(1, round(0,1 · n))', () => {
    const shares = historyOf([
      [1, logicSet('words', [...ALL_RIGHT(5, 'v_odd'), ...many(5, { pattern: 'v_odd', wrong: true })])],
      [2, logicSet('words', [...ALL_RIGHT(7, 'v_odd'), ...many(3, { pattern: 'v_odd', wrong: true })])],
      [3, logicSet('words', [...ALL_RIGHT(16, 'v_odd'), ...many(4, { pattern: 'v_odd', wrong: true })])],
    ]);
    const ofTen = (right: number): ExerciseOutcome => outcome([logicSet('words', [...ALL_RIGHT(right, 'v_odd'), ...many(10 - right, { pattern: 'v_odd', wrong: true })])], shares);
    expect(ofTen(8)).toMatchObject({ usual: 7, verdict: 'usual' });
    expect(ofTen(9).verdict).toBe('better');
    expect(ofTen(6).verdict).toBe('usual');
    expect(ofTen(5).verdict).toBe('worse');
    const ofTwenty = (right: number): ExerciseOutcome => outcome([logicSet('words', [...ALL_RIGHT(right, 'v_odd'), ...many(20 - right, { pattern: 'v_odd', wrong: true })])], shares);
    expect(ofTwenty(16)).toMatchObject({ usual: 14, verdict: 'usual' });
    expect(ofTwenty(17).verdict).toBe('better');
    expect(ofTwenty(11).verdict).toBe('worse');
  });

  it('the sets of one exercise compare with each other only; an Esc that stored two blocks gives one result', () => {
    const other = historyOf([[1, logicSet('mental', ALL_RIGHT(10))]]);
    expect(outcome([logicSet('percent', ALL_RIGHT(10, 'p_of'))], other).verdict).toBe('first');
    const split = outcome([logicSet('mental', [...ALL_RIGHT(3), { pattern: 'm_mul', wrong: true }]), logicSet('mental', ALL_RIGHT(6))]);
    expect(split.key).toEqual({ value: 9, unit: 'count', of: 10 });
    expect(split.parts).toBe(2);
  });
});

describe('«Счёт и логика» sets: the tip (spec §7.4)', () => {
  const tip = (blocks: BlockRow[]): ExerciseOutcome['tip'] => outcome(blocks).tip;

  it('rule 1: 30 % of the tasks or more ran out of time, before any kind', () => {
    expect(tip([logicSet('mental', [...ALL_RIGHT(5), ...many(2, { pattern: 'm_mul', wrong: true }), ...many(3, { pattern: 'm_div', reason: 'timeout' })])])).toEqual({ id: 's_timeouts', n: 3 });
    expect(tip([logicSet('mental', [...ALL_RIGHT(8), ...many(2, { pattern: 'm_div', reason: 'timeout' })])])).toEqual({ id: 's_pattern', pattern: 'm_div' });
  });

  it('rule 2: the kind with the most errors, two or more; on a tie the one met first in the set', () => {
    expect(tip([logicSet('mental', [{ pattern: 'm_mul', wrong: true }, { pattern: 'm_div', wrong: true }, ...ALL_RIGHT(6), { pattern: 'm_mul', reason: 'skipped' }])])).toEqual({
      id: 's_pattern',
      pattern: 'm_mul',
    });
    const tie = [{ pattern: 'm_div' }, { pattern: 'm_mul', wrong: true }, { pattern: 'm_div', wrong: true }, { pattern: 'm_div', wrong: true }, { pattern: 'm_mul', wrong: true }] as const;
    expect(tip([logicSet('mental', tie)])).toEqual({ id: 's_pattern', pattern: 'm_div' });
    const most = [{ pattern: 'm_div', wrong: true }, { pattern: 'm_div', wrong: true }, ...many(3, { pattern: 'm_chain', wrong: true }), ...ALL_RIGHT(5)] as const;
    expect(tip([logicSet('mental', most)])).toEqual({ id: 's_pattern', pattern: 'm_chain' });
  });

  it('the errors of both blocks of a set after an Esc count together', () => {
    expect(tip([logicSet('mental', [{ pattern: 'm_mul', wrong: true }, ...ALL_RIGHT(3)]), logicSet('mental', [...ALL_RIGHT(3), { pattern: 'm_mul', wrong: true }])])).toEqual({
      id: 's_pattern',
      pattern: 'm_mul',
    });
  });

  it('rule 3: errors in different kinds; rule 4: none', () => {
    expect(tip([logicSet('mental', [{ pattern: 'm_mul', wrong: true }, { pattern: 'm_div', reason: 'skipped' }, ...ALL_RIGHT(8)])])).toEqual({ id: 's_scattered' });
    expect(tip([logicSet('mental', ALL_RIGHT(10))])).toEqual({ id: 's_all_correct' });
  });

  it('a kind of another exercise or a family that is never trained is no kind of rule 2', () => {
    expect(tip([logicSet('mental', [...many(2, { pattern: 'p_of', wrong: true }), ...ALL_RIGHT(8)])])).toEqual({ id: 's_scattered' });
    expect(tip([logicSet('numseries', [...many(2, { pattern: 'digitsum', wrong: true }), ...ALL_RIGHT(8, 'arith')])])).toEqual({ id: 's_scattered' });
    expect(tip([logicSet('numseries', [...many(2, { pattern: 'letters', wrong: true }), ...ALL_RIGHT(8, 's_replace')])])).toEqual({ id: 's_pattern', pattern: 'letters' });
  });
});

describe('«Счёт и логика» sets: the difficulty in words (spec §7.5)', () => {
  const change = (state: Parameters<typeof logicSet>[2], history: ResultHistory = new Map()): ExerciseOutcome['difficulty'] => outcome([logicSet('mental', ALL_RIGHT(10), state)], history).difficulty;

  it('harder: what the next set asks (its target + 50 per step of the pace) rose by 15 or more; easier the mirror; otherwise the same', () => {
    // The target is structTargetFor(rating, pace, range) (0.5.1): at pace 0 it moves with the rating.
    expect(change({ ratingBefore: 1000, ratingAfter: 1015 })).toEqual({ change: 'harder', reason: null });
    expect(change({ ratingBefore: 1000, ratingAfter: 1014.9 })).toEqual({ change: 'same', reason: null });
    // From pace 0 on a step of the pace takes 50 off the target: the pace alone moves the words when the target stays.
    expect(change({ paceBefore: 1, paceAfter: 2, ratingBefore: 1000, ratingAfter: 1050 })).toEqual({ change: 'harder', reason: null });
    expect(change({ paceBefore: 1, paceAfter: 2, ratingBefore: 1000, ratingAfter: 985 })).toEqual({ change: 'same', reason: null });
    expect(change({ ratingBefore: 1000, ratingAfter: 985 })?.change).toBe('easier');
    expect(change({ paceBefore: 2, paceAfter: 1, ratingBefore: 1000, ratingAfter: 950 })?.change).toBe('easier');
    // More time (pace 2 → 1) but a structure 70 higher (709 → 779): it asks 20 more than before (809 → 829).
    expect(change({ paceBefore: 2, paceAfter: 1, ratingBefore: 1000, ratingAfter: 1020 })).toEqual({ change: 'harder', reason: null });
    // A pace rise with a small rating rise (the review's case): less time, a structure 20 lower, 30 more in all — harder.
    expect(change({ paceBefore: 1, paceAfter: 2, ratingBefore: 1000, ratingAfter: 1030 })).toEqual({ change: 'harder', reason: null });
  });

  it('what the next set asks (0.5.1): less time with a target 50 lower, or more time with a target 50 higher, is the same', () => {
    expect(change({ paceBefore: 1, paceAfter: 2 })).toEqual({ change: 'same', reason: null });
    expect(change({ paceBefore: 2, paceAfter: 1 })).toEqual({ change: 'same', reason: null });
  });

  it('a beginner at 60 % at the floor (target 700, pace −4 before and after): the next set is the same, whatever the rating did', () => {
    const sixty = outcome([logicSet('mental', [...ALL_RIGHT(12), ...many(8, { pattern: 'm_mul', wrong: true })], { ratingBefore: 890.85, ratingAfter: 683, paceBefore: -4, paceAfter: -4 })]);
    expect(sixty.difficulty).toEqual({ change: 'same', reason: null });
  });

  it('a beginner at 90 % at the floor whose pace rises from −4 to −3: harder (less time), though his rating fell', () => {
    const ninety = outcome([logicSet('mental', [...ALL_RIGHT(9), { pattern: 'm_mul', wrong: true }], { ratingBefore: 890.85, ratingAfter: 870, paceBefore: -4, paceAfter: -3 })]);
    expect(ninety.difficulty).toEqual({ change: 'harder', reason: null });
  });

  it('a mid-level learner whose target falls 40 at the same pace: easier', () => {
    // «Проценты и дроби», pace 1: 1250 − 191 − 50 ≈ 1009 → 969.
    const o = outcome([logicSet('percent', [...ALL_RIGHT(6, 'p_of'), ...many(4, { pattern: 'p_of', wrong: true })], { ratingBefore: 1250, ratingAfter: 1210, paceBefore: 1, paceAfter: 1 })]);
    expect(o.difficulty).toEqual({ change: 'easier', reason: 'errors' });
  });

  it('number series: the target of the exercise, never below 800 (the easiest kind), and the pace', () => {
    const seriesChange = (state: Parameters<typeof logicSet>[2]): ExerciseOutcome['difficulty'] =>
      outcome([logicSet('numseries', [...ALL_RIGHT(6, 'arith'), ...many(4, { pattern: 'arith', wrong: true })], state)]).difficulty;
    // 1000 → 905: the target 809 → 714 is 800 → 800 at the floor, the pace stays −4: the next set is the same arith.
    expect(seriesChange({ ratingBefore: 1000, ratingAfter: 905, paceBefore: -4, paceAfter: -4 })).toEqual({ change: 'same', reason: null });
    expect(seriesChange({ ratingBefore: 950, ratingAfter: 900, paceBefore: -4, paceAfter: -4 })).toEqual({ change: 'same', reason: null });
    expect(seriesChange({ ratingBefore: 1000, ratingAfter: 990, paceBefore: -4, paceAfter: -3 })).toEqual({ change: 'harder', reason: null });
    expect(seriesChange({ ratingBefore: 1100, ratingAfter: 1050, paceBefore: 2, paceAfter: 2 })).toEqual({ change: 'easier', reason: 'errors' });
    expect(seriesChange({ ratingBefore: 1100, ratingAfter: 1150, paceBefore: 2, paceAfter: 1 })).toEqual({ change: 'same', reason: null });
  });

  it('before the first block of the result, after its last', () => {
    const o = outcome([logicSet('mental', ALL_RIGHT(4), { ratingBefore: 1000, ratingAfter: 1008 }), logicSet('mental', ALL_RIGHT(6), { ratingBefore: 1008, ratingAfter: 1016 })]);
    expect(o.difficulty).toEqual({ change: 'harder', reason: null });
  });

  it('the reason where the words part from the verdict; none for a set of 0.3.0', () => {
    const usualAll = historyOf([[1, logicSet('mental', ALL_RIGHT(10))]]);
    expect(change({ ratingBefore: 1000, ratingAfter: 980 }, usualAll)).toEqual({ change: 'easier', reason: 'errors' });
    const usualNone = historyOf([[1, logicSet('mental', many(10, { pattern: 'm_mul', wrong: true }))]]);
    expect(outcome([logicSet('mental', [...ALL_RIGHT(5), ...many(5, { pattern: 'm_div', wrong: true })], { ratingBefore: 1000, ratingAfter: 1015 })], usualAll).difficulty).toEqual({
      change: 'harder',
      reason: 'accurate',
    });
    expect(change({ ratingBefore: 1000, ratingAfter: 980 }, usualNone)).toEqual({ change: 'easier', reason: 'errors' });
    expect(outcome([logicSet('mental', many(10, { pattern: 'm_mul', wrong: true }), { ratingBefore: 1000, ratingAfter: 980 })], usualAll).difficulty).toEqual({ change: 'easier', reason: null });
    expect(outcome([series(rightItems(10), 10)]).difficulty).toBeNull();
  });
});

describe('«Счёт и логика» sets: «Подробнее» (spec §7.6)', () => {
  it('«Верно», «Не успел», «Пропустил», the mean time, the longest limit, a row per kind in the order met, the best set', () => {
    const tasks: SetTask[] = [
      { pattern: 'm_mul', timeMs: 10_000, limitMs: 18_000 },
      { pattern: 'm_div', reason: 'timeout', timeMs: 24_000, limitMs: 24_000 },
      { pattern: 'm_mul', wrong: true, timeMs: 6000, limitMs: 18_000 },
      { pattern: 'm_addsub', reason: 'skipped', timeMs: 2000, limitMs: 12_000 },
      { pattern: 'm_mul', timeMs: 8000, limitMs: 18_000 },
    ];
    const o = outcome([logicSet('mental', tasks)]);
    expect(o.details).toEqual([
      { id: 'set_correct', nums: [2, 5], text: null, at: null },
      { id: 'set_timeouts', nums: [1], text: null, at: null },
      { id: 'set_skipped', nums: [1], text: null, at: null },
      { id: 'set_mean_time', nums: [10], text: null, at: null },
      { id: 'set_limit', nums: [24], text: null, at: null },
      { id: 'set_kind', nums: [2, 3], text: 'm_mul', at: null },
      { id: 'set_kind', nums: [0, 1], text: 'm_div', at: null },
      { id: 'set_kind', nums: [0, 1], text: 'm_addsub', at: null },
      { id: 'best', nums: [2, 5], text: null, at: t(20, nextId) },
    ]);
  });

  it('«Как решать» right after the best set: only for the kind of a tip by rule 2 that has a lesson', () => {
    const chain = outcome([logicSet('mental', [...many(2, { pattern: 'm_chain', wrong: true }), ...ALL_RIGHT(8)])]);
    expect(chain.tip).toEqual({ id: 's_pattern', pattern: 'm_chain' });
    expect(detailIds(chain).slice(-2)).toEqual(['best', 'set_lesson']);
    expect(detail(chain, 'set_lesson')).toEqual({ id: 'set_lesson', nums: [], text: 'chain', at: null });
    expect(detail(outcome([logicSet('mental', [...many(2, { pattern: 'm_mul', wrong: true }), ...ALL_RIGHT(8)])]), 'set_lesson')).toBeUndefined();
    expect(detail(outcome([logicSet('mental', [{ pattern: 'm_chain', wrong: true }, { pattern: 'm_mul', wrong: true }, ...ALL_RIGHT(8)])]), 'set_lesson')).toBeUndefined();
  });

  it('the kind rows add up to «Верно» when every task is of the exercise; others have no row', () => {
    const o = outcome([logicSet('mental', [...ALL_RIGHT(3), { pattern: 'm_div', wrong: true }, { pattern: 'p_of' }])]);
    expect(o.details.filter((d) => d.id === 'set_kind').map((d) => [d.text, ...d.nums])).toEqual([
      ['m_addsub', 3, 3],
      ['m_div', 0, 1],
    ]);
  });
});

describe('«Счёт и логика» sets: the mistakes (spec §7.3)', () => {
  it('the wrong tasks of the items in order, with their number in the set, the given answer and the reason; none without items or for another result', () => {
    const items = [scored('m_mul', 1, '42', true), scored('m_mul', 2, '41', false), scored('m_div', 3, null, false, 'timeout'), scored('m_div', 4, null, false, 'skipped')];
    const o = exerciseOutcome({ blocks: [logicSet('mental', [{ pattern: 'm_mul' }, { pattern: 'm_mul', wrong: true }, { pattern: 'm_div', reason: 'timeout' }, { pattern: 'm_div', reason: 'skipped' }])], items, history: new Map(), now: NOW });
    expect(o.mistakes).toEqual([
      { number: 2, task: items[1]?.item.task, given: '41', reason: 'wrong' },
      { number: 3, task: items[2]?.item.task, given: null, reason: 'timeout' },
      { number: 4, task: items[3]?.item.task, given: null, reason: 'skipped' },
    ]);
    expect(outcome([reaction('szmr')]).mistakes).toEqual([]);
  });

  it('a result that carries the number it was shown at keeps it («Задание 4» after a part whose write was skipped)', () => {
    const items = [scored('m_mul', 1, '41', false), scored('m_div', 2, null, false, 'skipped')].map((r, k) => ({ ...r, number: 4 + k }));
    const o = exerciseOutcome({ blocks: [logicSet('mental', [{ pattern: 'm_mul', wrong: true }, { pattern: 'm_div', reason: 'skipped' }])], items, history: new Map(), now: NOW });
    expect(o.mistakes.map((m) => m.number)).toEqual([4, 5]);
  });
});
