import { describe, expect, it } from 'vitest';
import { block } from '../data/repository.contract';
import type { BlockRow } from '../data/rows';
import { defaultModuleState } from '../engine/derive';
import type { ModuleState } from '../engine/planner';
import type { Rating } from '../engine/elo';
import { MODULE_IDS, type FamilyId, type ModuleId } from '../engine/types';
import { assessModules, formatMetric, meanFamilyRating, type ModuleAssessment } from './assessment';
import { buildBlockHistory, type BlockHistory } from './blockHistory';

const NOW = new Date('2026-10-15T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
/** ISO string `d` days before NOW. */
const ago = (d: number): string => new Date(NOW.getTime() - d * DAY_MS).toISOString();

let nextId = 0;

describe('meanFamilyRating', () => {
  it('averages the training families with 10 items or more; R0 without them (spec §6.1)', () => {
    expect(meanFamilyRating(new Map())).toBe(1000);
    expect(meanFamilyRating(new Map([['arith', { rating: 1400, n: 30 }]]))).toBe(1400);
    expect(meanFamilyRating(new Map([['arith', { rating: 1400, n: 9 }]]))).toBe(1000);
  });

  it('new families with fewer than 10 items leave the step alone on the day of the update', () => {
    const old = new Map<FamilyId, Rating>([
      ['arith', { rating: 1300, n: 40 }],
      ['geom', { rating: 1100, n: 12 }],
      ['second', { rating: 1150, n: 10 }],
    ]);
    const updated = new Map<FamilyId, Rating>([
      ...old,
      ['letters', { rating: 980, n: 3 }],
      ['addsub', { rating: 1000, n: 0 }],
      ['primes', { rating: 990, n: 9 }],
    ]);
    expect(meanFamilyRating(old)).toBe(1183.3333333333333);
    expect(meanFamilyRating(updated)).toBe(meanFamilyRating(old));
    // With 10 items a new family counts like any other.
    expect(meanFamilyRating(new Map([...updated, ['letters', { rating: 1250, n: 10 }]]))).toBe(1200);
    // A held-out family never counts (it has no rating in training; a damaged row must not move the step).
    expect(meanFamilyRating(new Map([...old, ['powstep', { rating: 2000, n: 50 }]]))).toBe(meanFamilyRating(old));
  });
});

describe('formatMetric', () => {
  it('writes the key metric as shown', () => {
    expect(formatMetric('gorbov', 44)).toBe('44,0 с');
    expect(formatMetric('stroop', 85)).toBe('+85 мс');
    expect(formatMetric('taskswitch', -12)).toBe('−12 мс');
    expect(formatMetric('pomeh', 0)).toBe('0 мс');
    expect(formatMetric('pzmr', 262)).toBe('262 мс');
    expect(formatMetric('memory', 67)).toBe('67 %');
  });
});

describe('assessModules', () => {
  /** A stored block of the training session «t», `d` days before NOW. */
  const stored = (module: ModuleId, d: number, over: Partial<BlockRow> = {}): BlockRow =>
    block(`h${String(++nextId)}`, 't', ago(d), { module, ...over });
  const history = (rows: BlockRow[]): BlockHistory => buildBlockHistory(rows, [{ id: 't', kind: 'training' }]);
  const gorbovBlock = (task: 'black_up' | 'red_down' | 'alternate', d: number, timeMs: number): BlockRow =>
    stored('gorbov', d, { paramsJson: JSON.stringify({ task }), summaryJson: JSON.stringify({ timeMs, task }) });
  const schulteBlock = (size: number, d: number, timeMs: number | null): BlockRow =>
    stored('schulte', d, { paramsJson: JSON.stringify({ size }), summaryJson: JSON.stringify({ timeMs }) });
  const states = (over: Partial<Record<ModuleId, Partial<ModuleState>>> = {}): Record<ModuleId, ModuleState> =>
    Object.fromEntries(MODULE_IDS.map((m) => [m, { ...defaultModuleState(m), ...over[m] }])) as Record<ModuleId, ModuleState>;
  const assess = (over: Partial<Record<ModuleId, Partial<ModuleState>>>, rows: BlockRow[], meanRating = 1000): ModuleAssessment[] =>
    assessModules({ states: states(over), meanRating, history: history(rows), now: NOW });
  const rowOf = (rows: ModuleAssessment[], module: ModuleId): ModuleAssessment | undefined => rows.find((r) => r.module === module);
  /** Counts of a reaction block answered in time: its mean RT gets a norm (FW2). */
  const CLEAN = '"counts":{"hit":15,"miss":0,"late":0}';

  it('untrained modules: a dash and «ещё не тренировался»', () => {
    const rows = assess({}, []);
    expect(rows.map((r) => r.module)).toEqual([...MODULE_IDS]);
    expect(rows[0]).toEqual({ module: 'pzmr', title: 'Простая реакция', step: '—', lastBest: 'ещё не тренировался', norm: '—', goal: '—' });
    expect(rowOf(rows, 'gorbov')).toEqual({
      module: 'gorbov',
      title: 'Красно-чёрная таблица — чередование',
      step: '—',
      lastBest: 'ещё не тренировался',
      norm: '—',
      goal: '—',
    });
    expect(rowOf(rows, 'schulte')?.title).toBe('Поиск чисел');
    expect(rowOf(rows, 'memory')?.title).toBe('Память — цифры');
    expect(rowOf(rows, 'numseries')).toEqual({ module: 'numseries', title: 'Числовые ряды', step: '—', lastBest: 'ещё не тренировался', norm: '—', goal: '—' });
  });

  it('Gorbov: alternation is the main variant; best of 30 days', () => {
    const rows = assess({ gorbov: { lSaved: 13.5, lifetimeBlocks: 9 } }, [
      gorbovBlock('alternate', 40, 120_000),
      gorbovBlock('black_up', 20, 30_000),
      gorbovBlock('alternate', 10, 150_240),
      gorbovBlock('alternate', 1, 140_520),
    ]);
    expect(rowOf(rows, 'gorbov')).toEqual({
      module: 'gorbov',
      title: 'Красно-чёрная таблица — чередование',
      step: '3 — формат теста (ур. 13,5; формат теста — 12)',
      lastBest: '140,5 с / 140,5 с',
      norm: 'выше среднего',
      goal: 'ур. 17 (+3,5)',
    });
  });

  it('РДО: the test speed is the main variant, and the title says so (F14, T-R9)', () => {
    const rdoBlock = (d: number, periodMs: number, meanAbsErrorMs: number): BlockRow =>
      stored('rdo', d, { paramsJson: JSON.stringify({ periodMs, toleranceMs: 32 }), summaryJson: JSON.stringify({ meanAbsErrorMs }) });
    // The faster speed and the 0.2.0 row (1679 ms) are later and better: neither is the test speed.
    const rows = assess({ rdo: { lSaved: 10, lifetimeBlocks: 8 } }, [rdoBlock(5, 3000, 30), rdoBlock(3, 3000, 26.4), rdoBlock(2, 1679, 5), rdoBlock(1, 1500, 10)]);
    expect(rowOf(rows, 'rdo')).toMatchObject({ title: 'Поймай момент — оборот за 3 с', lastBest: '26 мс / 26 мс' });
    // Only blocks at other speeds: dashes under the test speed's title.
    expect(rowOf(assess({ rdo: { lSaved: 10, lifetimeBlocks: 1 } }, [rdoBlock(1, 1500, 10)]), 'rdo')).toMatchObject({
      title: 'Поймай момент — оборот за 3 с',
      lastBest: '—',
    });
  });

  it('memory: the band grades the row length, and the cell says so next to the % (FW11)', () => {
    const memoryBlock = (d: number, length: number, exact: number): BlockRow =>
      stored('memory', d, {
        lBefore: 9,
        paramsJson: JSON.stringify({ mode: 'digits', length }),
        summaryJson: JSON.stringify({ mode: 'digits', length, exact, positionsCorrect: 30, answers: [1, 2, 3, 4, 5, 6] }),
      });
    // The partial scores 30/36 and 30/42 (Р27); the steps by L_norm 21 (F13).
    const rows = assess({ memory: { lSaved: 9.5, lifetimeBlocks: 6 } }, [memoryBlock(3, 6, 6), memoryBlock(1, 7, 4)]);
    expect(rowOf(rows, 'memory')).toEqual({
      module: 'memory',
      title: 'Память — цифры',
      step: '1 — начальная (ур. 9,5; формат теста — 21)',
      lastBest: '71 % / 83 %',
      norm: 'ряд 7: средний',
      goal: 'ур. 10,5 (+1)',
    });
  });

  it('the last result and the best of 30 days are different numbers: lower is better (FW13)', () => {
    const rows = assess({ gorbov: { lSaved: 13.5, lifetimeBlocks: 9 } }, [gorbovBlock('alternate', 10, 130_000), gorbovBlock('alternate', 1, 140_520)]);
    expect(rowOf(rows, 'gorbov')).toEqual({
      module: 'gorbov',
      title: 'Красно-чёрная таблица — чередование',
      step: '3 — формат теста (ур. 13,5; формат теста — 12)',
      lastBest: '140,5 с / 130,0 с',
      norm: 'выше среднего',
      goal: 'ур. 17 (+3,5)',
    });
  });

  it('the last result and the best of 30 days are different numbers: higher is better (FW13)', () => {
    const series = (d: number, correct: number): BlockRow => stored('numseries', d, { summaryJson: JSON.stringify({ correct, total: 10 }) });
    const rows = assess({ numseries: { lifetimeBlocks: 3 } }, [series(20, 8), series(1, 7)], 1180.4);
    expect(rowOf(rows, 'numseries')).toEqual({
      module: 'numseries',
      title: 'Числовые ряды',
      step: '2 — на подходе к формату теста (рейтинг 1180; формат теста — 1376)',
      lastBest: '70 % / 80 %',
      norm: '—',
      goal: 'рейтинг 1376 (+196)',
    });
  });

  it('number series by the mean rating', () => {
    const rows = assess({ numseries: { lifetimeBlocks: 3 } }, [stored('numseries', 2, { summaryJson: '{"correct":7,"total":10}' })], 1180.4);
    expect(rowOf(rows, 'numseries')).toEqual({
      module: 'numseries',
      title: 'Числовые ряды',
      step: '2 — на подходе к формату теста (рейтинг 1180; формат теста — 1376)',
      lastBest: '70 % / 70 %',
      norm: '—',
      goal: 'рейтинг 1376 (+196)',
    });
  });

  it('Шульте: the largest finished grid', () => {
    const rows = assess({ schulte: { lSaved: 8, lifetimeBlocks: 4 } }, [
      schulteBlock(5, 3, 31_000),
      schulteBlock(6, 2, 58_000),
      schulteBlock(7, 1, null),
    ]);
    expect(rowOf(rows, 'schulte')).toEqual({
      module: 'schulte',
      title: 'Поиск чисел — 6×6',
      step: '3 — формат теста (ур. 8; формат теста — 6)',
      lastBest: '58,0 с / 58,0 с',
      norm: '—',
      goal: 'ур. 11 (+3)',
    });
  });

  it('trained, but no finished block of the main variant', () => {
    const rows = assess({ gorbov: { lifetimeBlocks: 2 } }, [gorbovBlock('black_up', 1, 30_000)]);
    expect(rowOf(rows, 'gorbov')).toEqual({
      module: 'gorbov',
      title: 'Красно-чёрная таблица — чередование',
      step: '1 — начальная (ур. 0; формат теста — 12)',
      lastBest: '—',
      norm: '—',
      goal: 'ур. 6 (+6)',
    });
  });

  it('the last result outside 30 days', () => {
    const rows = assess({ pzmr: { lifetimeBlocks: 1 } }, [stored('pzmr', 40, { summaryJson: `{"meanRt":262.4,"sdRt":50,${CLEAN}}` })]);
    expect(rowOf(rows, 'pzmr')).toEqual({
      module: 'pzmr',
      title: 'Простая реакция',
      step: '1 — начальная (ур. 0; формат теста — 8)',
      lastBest: '262 мс / —',
      norm: 'средний',
      goal: 'ур. 4 (+4)',
    });
  });

  it('the step and the goal come from the shown level (A-R7)', () => {
    // 11,97 shows as 12,0 → step 3 of Горбов, not step 2 with «+0,03».
    const rows = assess({ gorbov: { lSaved: 11.97, lifetimeBlocks: 1 } }, []);
    expect(rowOf(rows, 'gorbov')).toEqual({
      module: 'gorbov',
      title: 'Красно-чёрная таблица — чередование',
      step: '3 — формат теста (ур. 12; формат теста — 12)',
      lastBest: '—',
      norm: '—',
      goal: 'ур. 17 (+5)',
    });
  });

  it('the last ПЗМР block had a miss: no reference band (FW2)', () => {
    const rows = assess({ pzmr: { lifetimeBlocks: 2 } }, [
      stored('pzmr', 2, { summaryJson: `{"meanRt":230,${CLEAN}}` }),
      stored('pzmr', 1, { summaryJson: '{"meanRt":240,"counts":{"hit":14,"miss":1,"late":0}}' }),
    ]);
    expect(rowOf(rows, 'pzmr')).toEqual({
      module: 'pzmr',
      title: 'Простая реакция',
      step: '1 — начальная (ур. 0; формат теста — 8)',
      lastBest: '240 мс / 230 мс',
      norm: '—',
      goal: 'ур. 4 (+4)',
    });
  });

  it('unreadable stored blocks are left out; nothing throws', () => {
    const rows = assess({ pzmr: { lifetimeBlocks: 2 } }, [
      stored('pzmr', 2, { summaryJson: `{"meanRt":230,${CLEAN}}` }),
      stored('pzmr', 1, { summaryJson: '{not json' }),
    ]);
    expect(rowOf(rows, 'pzmr')).toEqual({
      module: 'pzmr',
      title: 'Простая реакция',
      step: '1 — начальная (ур. 0; формат теста — 8)',
      lastBest: '230 мс / 230 мс',
      norm: 'выше среднего',
      goal: 'ур. 4 (+4)',
    });
  });
});
