import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { logicDeriveInput } from '../data/export';
import { MemoryRepository } from '../data/memoryRepository';
import { block, item, session } from '../data/repository.contract';
import type { BlockRow, DiagnosticRow, LogicItemRow, SessionRow } from '../data/rows';
import { deriveExerciseStates } from '../engine/deriveLogic';
import { EMPTY_RESULTS } from '../engine/diagnostic';
import { LOGIC_EXERCISE_IDS, PATTERN_IDS, SET_SIZE, type BlockFlag, type LogicExerciseId, type ModuleId, type SessionKind } from '../engine/types';
import { shownValue, type KeyKind } from '../engine/verdict';
import { EXERCISES } from '../modules/registry';
import { buildResultHistory, exerciseOutcome } from '../session/resultModel';
import { resultCard } from '../session/wording/result';
import { loadExercisePage, loadResultsModel, logicPage, ratingAxis, REACTION_ROWS, resultsModel, exercisePage, type LogicRow, type ResultsExerciseId, type ResultsRow } from './resultsModel';

const NB = ' ';
const DAY_MS = 86_400_000;
/** Local noon of 28 November 2026: «сейчас». */
const NOW = new Date(2026, 10, 28, 12);
/** The instant `days` days before NOW, `minute` minutes on. */
const ago = (days: number, minute = 0): string => new Date(NOW.getTime() - days * DAY_MS + minute * 60_000).toISOString();

const COUNTS = { hit: 20, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };

interface PartOpts {
  band?: number | null;
  flags?: BlockFlag[];
}

let nextId = 0;
/** One stored part of `module` whose key number is `value` (ms, s, %), as the controller stores it. */
function part(module: ResultsExerciseId, value: number, sessionId: string, startedAt: string, o: PartOpts = {}): BlockRow {
  nextId++;
  const id = `b${String(nextId)}`;
  const band = o.band === undefined ? 1 : o.band;
  const banded = band === null ? {} : { band, bandLabel: `полоса ${String(band)}` };
  const stored = (params: object, summary: object): BlockRow =>
    block(id, sessionId, startedAt, { module, lBefore: 4, lAfter: 4, flags: o.flags ?? [], paramsJson: JSON.stringify(params), summaryJson: JSON.stringify(summary) });
  switch (module) {
    case 'rdo':
      return stored({ periodMs: 2000, toleranceMs: 55 }, { n: 20, counts: COUNTS, meanAbsErrorMs: value, meanSignedErrorMs: 0 });
    case 'gorbov':
      return stored({ task: 'alternate', timeLimitMs: 240_000 }, { timeMs: value * 1000, errors: 0, task: 'alternate' });
    case 'schulte':
      return stored({ task: 'schulte', size: 5, timeLimitMs: 60_000 }, { timeMs: value * 1000, errors: 0 });
    case 'memory': {
      const answers = Array.from({ length: 10 }, () => ({ given: [], timeMs: 3000 }));
      return stored({ mode: 'digits', length: 10 }, { mode: 'digits', length: 10, positionsCorrect: value, exact: 5, answers });
    }
    default:
      return stored({ windowMs: 500, ...banded }, { n: 20, medianRt: value, meanRt: value + 10, counts: COUNTS });
  }
}

type Play = readonly [daysAgo: number, module: ResultsExerciseId, value: number, o?: PartOpts & { kind?: SessionKind }];

/** One session per play, of one part. */
function history(plays: readonly Play[]): { blocks: BlockRow[]; sessions: SessionRow[] } {
  const blocks: BlockRow[] = [];
  const sessions: SessionRow[] = [];
  plays.forEach(([days, module, value, o = {}], i) => {
    const id = `S${String(i)}-${module}`;
    sessions.push(session(id, ago(days, i), { kind: o.kind ?? 'free' }));
    blocks.push(part(module, value, id, ago(days, i), o));
  });
  return { blocks, sessions };
}

/** `n` plays of `module` at `value`, on the days 1…n before NOW. */
const recent = (module: ResultsExerciseId, value: number, n = 8): Play[] => Array.from({ length: n }, (_, i) => [i + 1, module, value] as const);

const rowOf = (m: ReturnType<typeof resultsModel>, exercise: ResultsExerciseId): ResultsRow =>
  exercise === 'memory' ? m.memory.row : (m.reaction.find((r) => r.exercise === exercise) as ResultsRow);

const line = (r: ResultsRow): string => [r.title, r.now, r.then, r.word].filter((x) => x !== null).join(' · ');

const model = (plays: readonly Play[], diagnostics: DiagnosticRow[] = []): ReturnType<typeof resultsModel> => {
  const h = history(plays);
  return resultsModel(h.blocks, h.sessions, diagnostics, NOW, []);
};

describe('«Реакция и внимание» and «Память» (spec §7.11, sections 3 and 4)', () => {
  it('nine rows in the order of the spec, then «Память»; nothing played: «ещё не тренировал», nothing else', () => {
    const m = model([]);
    expect(REACTION_ROWS).toEqual(['pzmr', 'szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'gorbov', 'schulte']);
    expect(m.reaction.map((r) => r.exercise)).toEqual([...REACTION_ROWS]);
    expect(m.reaction.map((r) => r.title)).toEqual(REACTION_ROWS.map((e) => EXERCISES[e].title));
    for (const r of [...m.reaction, m.memory.row]) expect(r).toMatchObject({ now: 'ещё не тренировал', then: null, word: null });
    expect(m.memory.row.title).toBe('Память');
    expect(m).toMatchObject({ checks: [] });
    expect(m.memory.spanLine).toBeNull();
  });

  it('the examples of §7.11', () => {
    const m = model([
      ...recent('pzmr', 231),
      [20, 'pzmr', 244],
      ...recent('rdo', 24),
      [20, 'rdo', 31],
      ...recent('gorbov', 112),
      [20, 'gorbov', 125],
      ...recent('schulte', 34),
      [20, 'schulte', 38.2],
      ...recent('memory', 85),
      [20, 'memory', 80],
    ]);
    expect(line(rowOf(m, 'pzmr'))).toBe(`Простая реакция · 231${NB}мс · 244${NB}мс · лучше`);
    expect(line(rowOf(m, 'rdo'))).toBe(`Поймай момент · мимо на 24${NB}мс · на 31${NB}мс · лучше`);
    expect(line(rowOf(m, 'gorbov'))).toBe(`Красно-чёрная таблица · 1${NB}мин 52${NB}с · 2${NB}мин 05${NB}с · лучше`);
    expect(line(rowOf(m, 'schulte'))).toBe(`Поиск чисел · 34,0${NB}с · 38,2${NB}с · лучше`);
    expect(line(rowOf(m, 'memory'))).toBe(`Память · запоминаешь 85${NB}% · 80${NB}% · так же`);
  });

  it('«две недели назад» is «обычно» on the day 14 days ago: the results before it within its 60 days', () => {
    // 300 on days 15–22, 330 on days 1–13: now the last eight (330), then the eight before day 14 (300).
    const m = model([...Array.from({ length: 8 }, (_, i) => [15 + i, 'szmr', 300] as const), ...recent('szmr', 330, 13)]);
    expect(line(rowOf(m, 'szmr'))).toBe(`Реакция с выбором · 330${NB}мс · 300${NB}мс · слабее`);
  });

  it('nothing two weeks ago: «нет данных», no word', () => {
    expect(rowOf(model(recent('gonogo', 318, 3)), 'gonogo')).toMatchObject({ now: `318${NB}мс`, then: 'нет данных', word: null });
  });

  it('another variant two weeks ago: the third column empty, «сравнить пока не с чем»', () => {
    const m = model([[20, 'stroop', 640, { band: 0 }], ...recent('stroop', 612, 3)]);
    expect(rowOf(m, 'stroop')).toMatchObject({ now: `612${NB}мс`, then: null, word: 'сравнить пока не с чем' });
  });

  it('results only longer ago than the 60 days of «обычно»: «давно не тренировал», nothing else', () => {
    expect(rowOf(model([[70, 'pomeh', 342]]), 'pomeh')).toEqual({ exercise: 'pomeh', title: 'Реакция при помехах', now: 'давно не тренировал', then: null, word: null });
  });

  it('the current variant is the one of the last result with a number', () => {
    // band 2 last played, band 1 before it: «обычно сейчас» is band 2's.
    const m = model([...recent('taskswitch', 650, 3).map(([d, e, v]) => [d + 3, e, v] as const), [1, 'taskswitch', 700, { band: 2 }]]);
    expect(rowOf(m, 'taskswitch').now).toBe(`700${NB}мс`);
  });

  it('the word never contradicts the two numbers on the row', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<ResultsExerciseId>('pzmr', 'rdo', 'gorbov', 'schulte', 'memory'),
        fc.array(fc.integer({ min: 1, max: 59 }), { minLength: 1, maxLength: 12 }),
        fc.array(fc.integer({ min: 15, max: 70 }), { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 0, max: 1000 }),
        (exercise, nowDays, thenDays, seed) => {
          const value = (i: number): number => (exercise === 'memory' ? (seed * 7 + i * 13) % 101 : 20 + ((seed * 31 + i * 17) % 400));
          const plays = [...nowDays, ...thenDays].map((d, i) => [d, exercise, value(i)] as const);
          const r = rowOf(model(plays), exercise);
          if (r.word !== 'лучше' && r.word !== 'слабее' && r.word !== 'так же') return;
          const num = (s: string | null): number => Number((s ?? '').replace(/[^\d,]/gu, '').replace(',', '.'));
          const toSeconds = (s: string | null): number => {
            const m = /(\d+)\s*мин\s*(\d+)/u.exec(s ?? '');
            return m === null ? num(s) : Number(m[1]) * 60 + Number(m[2]);
          };
          const [a, b] = exercise === 'gorbov' || exercise === 'schulte' ? [toSeconds(r.now), toSeconds(r.then)] : [num(r.now), num(r.then)];
          const gain = exercise === 'memory' ? a - b : b - a;
          if (r.word === 'лучше') expect(gain).toBeGreaterThan(0);
          if (r.word === 'слабее') expect(gain).toBeLessThan(0);
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('Review Focus 2: «обычно сейчас» is the number after «обычно» on the card built now', () => {
  const exercises: ResultsExerciseId[] = [...REACTION_ROWS, 'memory'];
  const value = (e: ResultsExerciseId, i: number): number =>
    e === 'memory' ? 60 + ((i * 7) % 40) : e === 'gorbov' ? 55 + ((i * 11) % 30) + 0.37 : e === 'schulte' ? 30 + ((i * 5) % 12) + 0.25 : 250 + ((i * 37) % 90);

  it('for every exercise, after a month of results', () => {
    const plays: Play[] = exercises.flatMap((e) => Array.from({ length: 12 }, (_, i) => [1 + i * 3, e, value(e, i)] as const));
    const h = history(plays);
    const m = resultsModel(h.blocks, h.sessions, [], NOW, []);
    const past = buildResultHistory(h.blocks, h.sessions);
    for (const e of exercises) {
      // The card of the same exercise played now, in the variant of its last result.
      const last = h.blocks.filter((b) => b.module === e).at(-1) as BlockRow;
      const now = { ...last, id: `now-${e}`, sessionId: `now-${e}`, startedAt: NOW.toISOString() };
      const card = resultCard(exerciseOutcome({ blocks: [now], items: [], history: past, now: NOW }), NOW);
      const usual = /· обычно (.+)$/u.exec(card.keyLine ?? '')?.[1];
      expect(usual, e).toBeDefined();
      expect(rowOf(m, e).now?.endsWith(usual as string), `${e}: ${String(rowOf(m, e).now)} vs ${card.keyLine ?? ''}`).toBe(true);
    }
  });
});

describe('a long history: 180 days of two sessions', () => {
  it('builds, and every row equals a direct count', () => {
    const exercises: ResultsExerciseId[] = [...REACTION_ROWS, 'memory'];
    const blocks: BlockRow[] = [];
    const sessions: SessionRow[] = [];
    const values = new Map<ResultsExerciseId, { at: number; v: number }[]>();
    const kind = (e: ResultsExerciseId): KeyKind => (e === 'rdo' ? 'miss_ms' : e === 'gorbov' || e === 'schulte' ? 'table_s' : e === 'memory' ? 'memory_percent' : 'speed_ms');
    for (let d = 180; d >= 1; d--) {
      for (const k of [0, 1]) {
        const id = `L${String(d)}-${String(k)}`;
        const start = ago(d, k * 300);
        sessions.push(session(id, start, { kind: 'training' }));
        exercises.forEach((e, j) => {
          const v = e === 'memory' ? 50 + ((d * 3 + k + j) % 50) : e === 'gorbov' || e === 'schulte' ? 40 + ((d * 7 + k * 3) % 50) / 2 : 230 + ((d * 13 + k * 5 + j) % 120);
          const at = ago(d, k * 300 + j + 1);
          // Every part has a band: a training's first «Простая реакция» is no warm-up of 0.2.0 (U-R13).
          blocks.push(part(e, v, id, at));
          // A result's number is as the card shows it; «обычно» is the median of those numbers.
          values.set(e, [...(values.get(e) ?? []), { at: Date.parse(at), v: shownValue(kind(e), v) }]);
        });
      }
    }
    const started = performance.now();
    const m = resultsModel(blocks, sessions, [], NOW, []);
    expect(performance.now() - started).toBeLessThan(3000);
    const usualAt = (e: ResultsExerciseId, at: number): number => {
      const xs = (values.get(e) ?? []).filter((x) => x.at < at && x.at >= at - 60 * DAY_MS).slice(-8).map((x) => x.v).sort((a, b) => a - b);
      const mid = xs.length / 2;
      return xs.length % 2 === 1 ? (xs[Math.floor(mid)] as number) : ((xs[mid - 1] as number) + (xs[mid] as number)) / 2;
    };
    const digits = (s: string | null): string => (s ?? '').replace(/[^\d,]/gu, '');
    for (const e of exercises) {
      const r = rowOf(m, e);
      const now = shownValue(kind(e), usualAt(e, NOW.getTime()));
      const then = shownValue(kind(e), usualAt(e, NOW.getTime() - 14 * DAY_MS));
      const asText = (x: number): string => (kind(e) === 'table_s' && x >= 60 ? `${String(Math.floor(x / 60))}${String(x % 60).padStart(2, '0')}` : kind(e) === 'table_s' ? x.toFixed(1).replace('.', ',') : String(x));
      expect(digits(r.now), e).toBe(asText(now));
      expect(digits(r.then), e).toBe(asText(then));
    }
  });
});

describe('«Проверки» and the span of «Память» (sections 4 and 5)', () => {
  const check = (n: number, days: number, span: number | null): DiagnosticRow => ({
    id: `d${String(n)}`,
    sessionId: `c${String(n)}`,
    number: n,
    at: ago(days),
    resultsJson: JSON.stringify({ ...EMPTY_RESULTS, memorySpan: span }),
  });

  it('one row per check, the newest first: «Проверка {№} · {дата}»; the span of the last check', () => {
    const m = model([], [check(1, 29, 6), check(2, 15, 7)]);
    expect(m.checks).toEqual([
      { diagnosticId: 'd2', title: 'Проверка 2 · 13 ноября' },
      { diagnosticId: 'd1', title: 'Проверка 1 · 30 октября' },
    ]);
    expect(m.memory.spanLine).toBe(`На последней проверке: 7${NB}цифр подряд.`);
  });

  it('no span line when the last check did not measure it or cannot be read', () => {
    expect(model([], [check(1, 29, 6), check(2, 15, null)]).memory.spanLine).toBeNull();
    expect(model([], [{ ...check(1, 3, 6), resultsJson: '{' }]).memory.spanLine).toBeNull();
  });
});

describe('the exercise page (spec §7.11, «Страница упражнения»)', () => {
  it('title, alias, one chart of the results of the current variant over 60 days, «Обычно», «Лучший»', () => {
    const h = history([[80, 'pzmr', 190], [40, 'pzmr', 260], [20, 'pzmr', 244, { band: 0 }], [10, 'pzmr', 218], [3, 'pzmr', 231], [1, 'pzmr', 235]]);
    const p = exercisePage('pzmr', h.blocks, h.sessions, NOW);
    expect(p).toMatchObject({ exercise: 'pzmr', title: 'Простая реакция', alias: EXERCISES.pzmr.alias, chartNote: null });
    // band 1: the result of 80 days ago is out of the chart but still the best ever played; band 0 is another variant.
    expect(p.chart?.series).toHaveLength(1);
    expect(p.chart?.series[0]?.points.map((pt) => pt.y)).toEqual([260, 218, 231, 235]);
    expect(p.chart?.series[0]?.points.map((pt) => pt.x)).toEqual(['19.10', '18.11', '25.11', '27.11']);
    expect(p.chart).toMatchObject({ yLabel: 'мс', lowerIsBetter: true, whole: true, domain: { min: 0 } });
    expect(p.usualLine).toBe(`Обычно: 233${NB}мс`);
    expect(p.bestLine).toBe(`Лучший: 190${NB}мс (9 сентября)`);
  });

  it('«Обычно» is the number of the row of «Результаты»', () => {
    const h = history([...recent('memory', 85), [20, 'memory', 80]]);
    expect(exercisePage('memory', h.blocks, h.sessions, NOW).usualLine).toBe(`Обычно: 85${NB}%`);
    expect(rowOf(resultsModel(h.blocks, h.sessions, [], NOW, []), 'memory').now).toBe(`запоминаешь 85${NB}%`);
  });

  it('fewer than two points: no chart, «График появится после двух тренировок.»; nothing played: no lines', () => {
    const one = history([[2, 'rdo', 30]]);
    expect(exercisePage('rdo', one.blocks, one.sessions, NOW)).toMatchObject({
      chart: null,
      chartNote: 'График появится после двух тренировок.',
      usualLine: `Обычно: мимо на 30${NB}мс`,
      bestLine: `Лучший: мимо на 30${NB}мс (26 ноября)`,
    });
    expect(exercisePage('gorbov', [], [], NOW)).toMatchObject({ chart: null, chartNote: 'График появится после двух тренировок.', usualLine: null, bestLine: null });
  });

  it('an old warm-up of a 0.2.0 training (no flag, no band) enters neither the chart nor «Лучший» (U-R13)', () => {
    const h = history([[5, 'pzmr', 260, { band: null }], [3, 'pzmr', 270, { band: null }]]);
    // A training of 0.2.0: its first part «Простая реакция» without a flag is its warm-up, much faster than the rest.
    h.sessions.push(session('old', ago(4), { kind: 'training' }));
    h.blocks.push(part('pzmr', 150, 'old', ago(4), { band: null }), part('szmr', 400, 'old', ago(4, 5), { band: null }));
    const p = exercisePage('pzmr', h.blocks, h.sessions, NOW);
    expect(p.chart?.series[0]?.points.map((pt) => pt.y)).toEqual([260, 270]);
    expect(p.bestLine).toBe(`Лучший: 260${NB}мс (23 ноября)`);
  });
});

describe('the loaders read the repository', () => {
  it('loadResultsModel and loadExercisePage; the page brings the free plan of its exercise', async () => {
    const repo = new MemoryRepository();
    const h = history([[3, 'pzmr', 240], [1, 'pzmr', 250]]);
    for (const s of h.sessions) await repo.createSession(s);
    for (const b of h.blocks) await repo.addBlock(b, [], []);
    await repo.createSession(session('c1', ago(10), { kind: 'diagnostic' }));
    await repo.addDiagnostic({ id: 'd1', sessionId: 'c1', number: 1, at: ago(10), resultsJson: JSON.stringify({ ...EMPTY_RESULTS, memorySpan: 5 }) });
    const m = await loadResultsModel(repo, NOW);
    expect(rowOf(m, 'pzmr').now).toBe(`245${NB}мс`);
    expect(m.checks).toEqual([{ diagnosticId: 'd1', title: 'Проверка 1 · 18 ноября' }]);
    expect(m.memory.spanLine).toBe(`На последней проверке: 5${NB}цифр подряд.`);
    const p = await loadExercisePage(repo, 'schulte', NOW);
    expect(p.title).toBe('Поиск чисел');
    expect(p.plan.kind).toBe('free');
    expect(p.plan.segments.map((s) => s.module)).toEqual<ModuleId[]>(['schulte']);
  });
});

interface SetPlay {
  days: number;
  exercise: LogicExerciseId;
  correct: number;
  /** The tasks of the set; SET_SIZE of the exercise without it. */
  total?: number;
  /** D_eff of every task (the rating moves against it). */
  d?: number;
  kind?: SessionKind;
}

/** One session per set, as the controller stores a set: one block, its tasks a few minutes after its start. */
function setHistory(plays: readonly SetPlay[]): { blocks: BlockRow[]; sessions: SessionRow[]; items: LogicItemRow[] } {
  const blocks: BlockRow[] = [];
  const sessions: SessionRow[] = [];
  const items: LogicItemRow[] = [];
  plays.forEach((p, i) => {
    const id = `L${String(i)}-${p.exercise}`;
    const total = p.total ?? SET_SIZE[p.exercise];
    sessions.push(session(id, ago(p.days, i), { kind: p.kind ?? 'logic' }));
    blocks.push(block(`${id}-b`, id, ago(p.days, i), { module: p.exercise, lBefore: 0, lAfter: 0, summaryJson: JSON.stringify({ correct: p.correct, total }) }));
    for (let k = 0; k < total; k++) {
      items.push(
        item(`${id}-${String(k)}`, `${id}-b`, ago(p.days, i + 3), {
          family: PATTERN_IDS[p.exercise][0],
          correct: k < p.correct,
          answer: 0,
          given: null,
          dEff: p.d ?? 1000,
          timeLimitMs: 30_000,
          timeMs: 10_000,
        }),
      );
    }
  });
  return { blocks, sessions, items };
}

const logicModel = (plays: readonly SetPlay[]): ReturnType<typeof resultsModel> => {
  const h = setHistory(plays);
  return resultsModel(h.blocks, h.sessions, [], NOW, h.items);
};
const logicRow = (m: ReturnType<typeof resultsModel>, e: LogicExerciseId): LogicRow => m.logic.find((r) => r.exercise === e) as LogicRow;
const logicLine = (r: LogicRow): string => [r.title, r.usual, r.word].filter((x) => x !== null).join(' · ');

/** The rating of `exercise` after the sets of `h` started at or before `until` (deriveExerciseStates, the cache's rule). */
function ratingUntil(h: ReturnType<typeof setHistory>, exercise: LogicExerciseId, until: number): number {
  const blocks = h.blocks.filter((b) => Date.parse(b.startedAt) <= until);
  const input = logicDeriveInput(h.sessions, blocks, h.items);
  return deriveExerciseStates(input.items, input.sets)[exercise].rating;
}

describe('«Счёт и логика» (spec §7.11, section 2; mockup frame 8)', () => {
  it('nine rows in the order of the catalogue; no set yet: «ещё не тренировал», no word', () => {
    const m = logicModel([]);
    expect(m.logic.map((r) => r.exercise)).toEqual([...LOGIC_EXERCISE_IDS]);
    expect(m.logic.map((r) => r.title)).toEqual(LOGIC_EXERCISE_IDS.map((e) => EXERCISES[e].title));
    for (const r of m.logic) expect(r).toMatchObject({ usual: 'ещё не тренировал', word: null });
  });

  it('the example of §7.11: «Устный счёт · 18 из 20 · растёт»', () => {
    // Four sets before two weeks ago at an easier D, four since at a harder one: the tasks got harder, 18 of 20 right.
    const plays = [30, 26, 22, 18, 13, 9, 5, 2].map((days): SetPlay => ({ days, exercise: 'mental', correct: 18, d: days >= 14 ? 900 : 1300 }));
    expect(logicLine(logicRow(logicModel(plays), 'mental'))).toBe('Устный счёт · 18 из 20 · растёт');
  });

  it('easier tasks now: «снижается»; «обычно верно» is the median share of the last sets times the size of a set', () => {
    const plays = [25, 20, 16].map((days): SetPlay => ({ days, exercise: 'words', correct: 12, d: 1000 }));
    plays.push(...[12, 6, 3].map((days): SetPlay => ({ days, exercise: 'words', correct: 4, d: 600 })));
    expect(logicLine(logicRow(logicModel(plays), 'words'))).toBe('Слова · 8 из 16 · снижается');
  });

  it('tasks as hard as before: «без изменений»; a set of fewer tasks (an Esc) counts by its share', () => {
    const plays = [28, 21, 15, 10, 5].map((days, i): SetPlay => ({ days, exercise: 'percent', correct: i % 2 === 0 ? 7 : 8, d: 809 }));
    plays.push({ days: 1, exercise: 'percent', correct: 3, total: 4, d: 809 });
    const h = setHistory(plays);
    const diff = ratingUntil(h, 'percent', NOW.getTime()) - ratingUntil(h, 'percent', NOW.getTime() - 14 * DAY_MS);
    expect(Math.abs(diff)).toBeLessThan(40);
    expect(logicLine(logicRow(logicModel(plays), 'percent'))).toBe('Проценты и дроби · 7 из 10 · без изменений');
  });

  it('«мало данных»: fewer than four sets, or the first one less than seven days ago', () => {
    const three = [20, 12, 4].map((days): SetPlay => ({ days, exercise: 'proverbs', correct: 12, d: 1500 }));
    expect(logicRow(logicModel(three), 'proverbs')).toMatchObject({ usual: '12 из 12', word: 'мало данных' });
    const young = [6, 5, 3, 2, 1].map((days): SetPlay => ({ days, exercise: 'inference', correct: 12, d: 1500 }));
    expect(logicRow(logicModel(young), 'inference').word).toBe('мало данных');
    // Seven days ago, four sets: enough.
    const week = [7, 5, 3, 1].map((days): SetPlay => ({ days, exercise: 'inference', correct: 12, d: 1500 }));
    expect(logicRow(logicModel(week), 'inference').word).toBe('растёт');
  });

  it('an exercise younger than two weeks compares with the rating after its first set', () => {
    const plays = [10, 7, 4, 1].map((days): SetPlay => ({ days, exercise: 'details', correct: 8, d: 1300 }));
    const h = setHistory(plays);
    const first = Date.parse(h.blocks[0]?.startedAt ?? '');
    expect(ratingUntil(h, 'details', NOW.getTime()) - ratingUntil(h, 'details', first)).toBeGreaterThanOrEqual(40);
    // Two weeks ago there was no set yet: that rating (R0) would say more than the first set does.
    expect(logicRow(logicModel(plays), 'details').word).toBe('растёт');
  });

  it('sets only longer ago than the 60 days of «обычно»: «давно не тренировал»; the word still by the table', () => {
    const plays = [90, 85, 80, 75].map((days): SetPlay => ({ days, exercise: 'written', correct: 5 }));
    expect(logicRow(logicModel(plays), 'written')).toEqual({ exercise: 'written', title: 'Счёт на бумаге', usual: 'давно не тренировал', word: 'без изменений' });
  });

  it('number series of a 0.3.0 training are its history; a test («Как на тесте») is none', () => {
    const plays: SetPlay[] = [{ days: 3, exercise: 'numseries', correct: 7, kind: 'training' }, { days: 2, exercise: 'problems', correct: 6, kind: 'mock' }];
    const m = logicModel(plays);
    expect(logicRow(m, 'numseries').usual).toBe('7 из 10');
    expect(logicRow(m, 'problems').usual).toBe('ещё не тренировал');
  });

  it('the word follows the rating now against two weeks ago (or after the first set), by the table (property)', () => {
    const playArb = fc.record({ days: fc.integer({ min: 1, max: 70 }), correct: fc.integer({ min: 0, max: 8 }), d: fc.integer({ min: 600, max: 1600 }) });
    fc.assert(
      fc.property(fc.array(playArb, { maxLength: 9 }), (raw) => {
        const plays = [...raw].sort((a, b) => b.days - a.days).map((p): SetPlay => ({ ...p, exercise: 'problems' }));
        const h = setHistory(plays);
        const word = logicRow(resultsModel(h.blocks, h.sessions, [], NOW, h.items), 'problems').word;
        const first = Math.min(...h.blocks.map((b) => Date.parse(b.startedAt)));
        const then = Math.max(NOW.getTime() - 14 * DAY_MS, first);
        const diff = ratingUntil(h, 'problems', NOW.getTime()) - ratingUntil(h, 'problems', then);
        const expected =
          plays.length === 0
            ? null
            : plays.length < 4 || NOW.getTime() - first < 7 * DAY_MS
              ? 'мало данных'
              : diff >= 40
                ? 'растёт'
                : diff <= -40
                  ? 'снижается'
                  : 'без изменений';
        expect(word).toBe(expected);
      }),
      { numRuns: 1000 },
    );
  });

  it('Review Focus 2: «обычно верно» is the number after «обычно» on the card of a set built now', () => {
    for (const exercise of LOGIC_EXERCISE_IDS) {
      const n = SET_SIZE[exercise];
      const plays = [9, 6, 4, 2, 1].map((days, i): SetPlay => ({ days, exercise, correct: Math.max(0, n - 1 - (i % 3)) }));
      const h = setHistory(plays);
      const now = block(`now-${exercise}`, `now-${exercise}`, NOW.toISOString(), { module: exercise, summaryJson: JSON.stringify({ correct: Math.floor(n / 2), total: n }) });
      const card = resultCard(exerciseOutcome({ blocks: [now], items: [], history: buildResultHistory(h.blocks, h.sessions), now: NOW }), NOW);
      const usual = /· обычно (\d+)$/u.exec(card.keyLine ?? '')?.[1];
      expect(usual, exercise).toBeDefined();
      expect(logicRow(resultsModel(h.blocks, h.sessions, [], NOW, h.items), exercise).usual, exercise).toBe(`${String(usual)} из ${String(n)}`);
    }
  });
});

describe('the page of an exercise of «Счёт и логика» (spec §7.11)', () => {
  /** Ten sets of «Устный счёт», the first one 70 days ago (out of the chart, in the rating). */
  const TEN = [70, 50, 40, 30, 22, 15, 10, 6, 3, 1].map((days, i): SetPlay => ({ days, exercise: 'mental', correct: [12, 16, 20, 17, 18, 20, 18, 19, 18, 18][i] ?? 0, d: 900 + 40 * i }));

  it('the rating after each set over 60 days, no numbers; its caption; «Обычно верно», «Лучший набор»', () => {
    const h = setHistory(TEN);
    const p = logicPage('mental', h.blocks, h.sessions, h.items, NOW);
    expect(p).toMatchObject({ exercise: 'mental', title: 'Устный счёт', alias: EXERCISES.mental.alias, chart: null, chartNote: null });
    const starts = h.blocks.map((b) => Date.parse(b.startedAt));
    expect(p.ratingChart?.points).toEqual(starts.slice(1).map((t) => ratingUntil(h, 'mental', t)));
    expect(p.ratingChart).toMatchObject({ caption: 'Чем выше линия, тем сложнее задания, которые ты решаешь.', from: '9 октября', to: '27 ноября' });
    expect(p.ratingChart?.label).toBe(`Сложность заданий после каждого из 9${NB}наборов, с 9 октября по 27 ноября.`);
    expect(p.usualLine).toBe('Обычно верно: 18 из 20');
    // The best share ever, the earliest of equal ones.
    expect(p.bestLine).toBe('Лучший набор: 20 из 20 (19 октября)');
  });

  it('fewer than two sets in 60 days: no chart, «График появится после двух тренировок.»; nothing played: no lines', () => {
    const h = setHistory([{ days: 80, exercise: 'words', correct: 10 }, { days: 2, exercise: 'words', correct: 13 }]);
    expect(logicPage('words', h.blocks, h.sessions, h.items, NOW)).toMatchObject({
      ratingChart: null,
      chartNote: 'График появится после двух тренировок.',
      usualLine: 'Обычно верно: 13 из 16',
      bestLine: 'Лучший набор: 13 из 16 (26 ноября)',
    });
    expect(logicPage('details', [], [], [], NOW)).toMatchObject({ chart: null, ratingChart: null, chartNote: 'График появится после двух тренировок.', usualLine: null, bestLine: null });
  });

  it('the vertical axis of the rating spans 200 points at least, centred on the ratings; a wider change fills it (ruling U-R47 c)', () => {
    // A change under the 40 points of «растёт» looks flat: 15 points take less than a tenth of the height.
    expect(ratingAxis([1200, 1215, 1205])).toEqual({ lo: 1107.5, hi: 1307.5 });
    expect(ratingAxis([1000])).toEqual({ lo: 900, hi: 1100 });
    expect(ratingAxis([1000, 1200])).toEqual({ lo: 1000, hi: 1200 });
    expect(ratingAxis([1350, 1000, 1400])).toEqual({ lo: 1000, hi: 1400 });
    const h = setHistory(TEN);
    const chart = logicPage('mental', h.blocks, h.sessions, h.items, NOW).ratingChart;
    expect(chart).toMatchObject(ratingAxis(chart?.points ?? []));
  });

  it('the page of a reaction exercise has no rating chart', () => {
    const h = history([[3, 'pzmr', 240], [1, 'pzmr', 250]]);
    expect(exercisePage('pzmr', h.blocks, h.sessions, NOW).ratingChart).toBeNull();
  });

  it('loadExercisePage: the free set of the exercise for «Тренировать отдельно»', async () => {
    const repo = new MemoryRepository();
    const h = setHistory([{ days: 3, exercise: 'percent', correct: 7 }, { days: 1, exercise: 'percent', correct: 8 }]);
    for (const s of h.sessions) await repo.createSession(s);
    for (const b of h.blocks) await repo.addBlock(b, [], h.items.filter((i) => i.blockId === b.id));
    const p = await loadExercisePage(repo, 'percent', NOW);
    expect(p).toMatchObject({ title: 'Проценты и дроби', usualLine: 'Обычно верно: 8 из 10' });
    expect(p.ratingChart?.points).toHaveLength(2);
    expect(p.plan).toMatchObject({ kind: 'free', segments: [{ module: 'percent', purpose: 'logic', budgetMs: 0, items: 10 }] });
    expect((await loadResultsModel(repo, NOW)).logic.find((r) => r.exercise === 'percent')?.usual).toBe('8 из 10');
  });
});

describe('«Как на тесте» (spec §7.11, section 1; mockup frame 8)', () => {
  /** A stored test `days` before NOW: its session and its block with `score` of `total`. */
  function test(id: string, days: number, score: number, total = 50): { session: SessionRow; block: BlockRow } {
    return {
      session: session(id, ago(days), { kind: 'mock', phase: 'none', endedAt: ago(days, 20) }),
      block: block(`${id}-b`, id, ago(days, 1), { module: 'mock', lBefore: 0, lAfter: 0, score: score / total, summaryJson: JSON.stringify({ score, total }) }),
    };
  }
  const sectionOf = (tests: ReadonlyArray<{ session: SessionRow; block: BlockRow }>) =>
    resultsModel(
      tests.map((t) => t.block),
      tests.map((t) => t.session),
      [],
      NOW,
      [],
    ).mock;

  it('no test yet: «Первый тест — на третий день тренировок.», the goal, no line of the last one, no chart', () => {
    expect(sectionOf([])).toEqual({ lastLine: null, score: null, goalLine: 'Цель — 25 и больше', emptyLine: 'Первый тест — на третий день тренировок.', chart: null });
  });

  it('«Последний раз: {балл} из 50 — уровень {слово} ({дата})», the goal, the chart of the scores in order (axis 0–50, goal 25)', () => {
    const m = sectionOf([test('m3', 0, 27), test('m1', 29, 19), test('m2', 15, 22)]);
    expect(m.lastLine).toBe('Последний раз: 27 из 50 — уровень выше среднего (сегодня)');
    expect(m.score).toBe('27 из 50');
    expect(m.goalLine).toBe('Цель — 25 и больше');
    expect(m.emptyLine).toBeNull();
    expect(m.chart).toEqual({
      points: [
        { score: 19, of50: 19 },
        { score: 22, of50: 22 },
        { score: 27, of50: 27 },
      ],
      from: '30 октября',
      to: '28 ноября',
      label: 'Баллы 3 тестов: 19, 22, 27. Цель — 25 и больше.',
    });
    expect(sectionOf([test('m1', 3, 13)]).lastLine).toBe('Последний раз: 13 из 50 — уровень низкий (25 ноября)');
  });

  it('a test of the e2e scale is drawn on the scale of 50; a row that does not read and a test that was not stored are not there', () => {
    const lost = { session: session('lost', ago(1), { kind: 'mock', phase: 'none', endedAt: ago(1, 20) }), block: null };
    const bad = test('bad', 2, 0);
    const m = resultsModel([test('e', 4, 6, 12).block, { ...bad.block, summaryJson: 'not json' }], [test('e', 4, 6, 12).session, bad.session, lost.session], [], NOW, []).mock;
    expect(m.lastLine).toBe('Последний раз: 6 из 12 — уровень выше среднего (24 ноября)');
    expect(m.chart?.points).toEqual([{ score: 6, of50: 25 }]);
  });

  it('section 1 leaves the rows of «Счёт и логика» as they were: a test moves no set (§5.6)', () => {
    const t = test('m1', 1, 30);
    const without = resultsModel([], [], [], NOW, []);
    const withTest = resultsModel([t.block], [t.session], [], NOW, []);
    expect(withTest.logic).toEqual(without.logic);
  });
});
