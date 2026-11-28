import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { block as contractBlock, session } from '../../data/repository.contract';
import type { BlockRow, SessionRow } from '../../data/rows';
import { COND_PAIRS } from '../../engine/reaction/conditions';
import { bandModules } from '../../modules/registry';
import type { BlockFlag, ExerciseId, ModuleId } from '../../engine/types';
import { MINUS, NBSP } from '../../engine/text';
import { verdictOf, type KeyKind } from '../../engine/verdict';
import { buildResultHistory, exerciseOutcome, type ExerciseOutcome, type KeyUnit, type TipId } from '../resultModel';
import { findForbidden } from './glossary';
import { resultCard, type ResultCardView } from './result';

/**
 * Spec §7.12, §12.4: generated blocks → exerciseOutcome → resultCard; the words of the card never argue with its numbers.
 * Every property reads the card as the user sees it (its strings), not the outcome behind it.
 */

const RUNS = { numRuns: 1000 };
const DAY_MS = 86_400_000;
const T0 = Date.parse('2026-10-01T12:00:00.000Z');
const at = (day: number, minute: number): string => new Date(T0 + day * DAY_MS + minute * 60_000).toISOString();

// ---------- the blocks ----------

/** A block before it gets its session and time. */
interface Spec {
  params: object;
  summary: object;
  flags: BlockFlag[];
  lBefore: number;
  lAfter: number;
}

type Shape = 'main' | 'mix' | 'boosted' | 'long_run';

const COUNTS = { hit: 0, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };

const markArb = fc.constantFrom<BlockFlag | null>(null, null, null, null, null, 'timing_unreliable', 'discarded', 'fatigued', 'calibration');
const levelArb = fc.record({ lBefore: fc.integer({ min: 10, max: 30 }).map((x) => x / 2), delta: fc.integer({ min: -4, max: 4 }).map((x) => x / 2) });

/** A block counted as 0 after Esc keeps only its mark. */
function marked(spec: Spec, mark: BlockFlag | null): Spec {
  if (mark === null) return spec;
  if (mark === 'discarded') return { ...spec, summary: { discarded: { reason: 'user', progress: 0.5 } }, flags: [...spec.flags, 'discarded'] };
  return { ...spec, flags: [...spec.flags, mark] };
}

type ReactionModule = 'pzmr' | 'szmr' | 'gonogo' | 'pomeh' | 'stroop' | 'taskswitch';

/** The label the module stores for a band (gonogo's say «no-go»: the card must show them in plain words, U-R17). */
const storedLabel = (module: ReactionModule, band: number): string => bandModules[module].bands?.[band]?.label ?? `полоса ${String(band)}`;
const WRONG: ReadonlySet<ModuleId> = new Set<ModuleId>(['szmr', 'stroop', 'taskswitch', 'pomeh']);

function reactionArb(module: ReactionModule, shape: Shape): fc.Arbitrary<Spec> {
  return fc
    .record({
      n: fc.integer({ min: 8, max: 60 }),
      clean: fc.integer({ min: 0, max: 2 }).map((x) => x === 0),
      wrong: fc.nat(4),
      fs: fc.nat(4),
      commission: fc.nat(4),
      miss: fc.nat(6),
      late: fc.nat(2),
      medianRt: fc.integer({ min: 240, max: 460 }),
      meanRt: fc.integer({ min: 240, max: 480 }),
      band: fc.integer({ min: 0, max: 1 }),
      held: fc.integer({ min: 0, max: 3 }).map((x) => x === 0),
      windowMs: fc.integer({ min: 300, max: 800 }),
      fast: fc.integer({ min: 380, max: 560 }),
      // Often no cost at all: the two condition medians equal, the edge of «нет» (U-R19).
      cost: fc.oneof({ arbitrary: fc.constant(0), weight: 3 }, { arbitrary: fc.integer({ min: -30, max: 260 }), weight: 4 }),
      mark: markArb,
      level: levelArb,
      overload: fc.boolean(),
    })
    .map((r) => {
      const z = (x: number): number => (r.clean ? 0 : x);
      const wrong = WRONG.has(module) ? z(r.wrong) : 0;
      const commission = module === 'gonogo' ? z(r.commission) : 0;
      const [fs, miss, late] = [z(r.fs), z(r.miss), z(r.late)];
      const errors = wrong + fs + commission + miss + late;
      const n = Math.max(r.n, errors);
      const counts = { ...COUNTS, hit: n - errors, wrong, false_start: fs, commission, miss, late };
      const pair = module in COND_PAIRS ? COND_PAIRS[module as keyof typeof COND_PAIRS] : null;
      const long = shape === 'long_run';
      const testErrors = (module === 'szmr' ? wrong : 0) + (module === 'gonogo' ? commission : 0) + miss + late;
      const summary = {
        n,
        medianRt: r.medianRt,
        meanRt: r.meanRt,
        counts,
        stability: { cvAll: 0.1, lapses: 0, lapseLimit: 2, cvMax: 0.2, held: r.held, cap: null },
        ...(pair === null ? {} : { conditions: { [pair.fast]: { medianRt: r.fast }, [pair.slow]: { medianRt: r.fast + r.cost } } }),
        ...(long ? { testFormat: { mean: r.medianRt + 10, sd: 40, errors: testErrors, falseStarts: fs, thirds: [r.medianRt - 5, r.medianRt, r.medianRt + 12] } } : {}),
      };
      const params = { windowMs: r.windowMs, trials: n, layout: 'keyboard', ...(long ? {} : { band: r.band, bandLabel: storedLabel(module, r.band) }) };
      const flags: BlockFlag[] = long ? ['test_format'] : shape === 'boosted' || (shape === 'mix' && r.overload) ? ['overload'] : [];
      return marked({ params, summary, flags, lBefore: r.level.lBefore, lAfter: r.level.lBefore + r.level.delta }, r.mark);
    });
}

function rdoArb(shape: Shape): fc.Arbitrary<Spec> {
  return fc
    .record({
      hit: fc.integer({ min: 5, max: 20 }),
      fs: fc.nat(4),
      early: fc.nat(5),
      late: fc.nat(5),
      miss: fc.nat(2),
      abs: fc.integer({ min: 10, max: 70 }),
      signed: fc.integer({ min: -40, max: 40 }),
      mark: markArb,
      level: levelArb,
    })
    .map((r) => {
      const long = shape === 'long_run';
      const n = r.hit + r.fs + r.early + r.late + r.miss;
      const summary = {
        n,
        medianRt: null,
        meanRt: null,
        counts: { ...COUNTS, hit: r.hit, false_start: r.fs, early: r.early, timing_late: r.late, miss: r.miss },
        meanAbsErrorMs: r.abs,
        meanSignedErrorMs: r.signed,
        ...(long ? { testFormat: { mean: r.abs, sd: 20, errors: r.early + r.late, falseStarts: r.fs, thirds: [r.abs, r.abs + 2, r.abs + 4] } } : {}),
      };
      const flags: BlockFlag[] = long ? ['test_format'] : [];
      return marked({ params: { periodMs: 2000, toleranceMs: 55, trials: n, layout: 'keyboard' }, summary, flags, lBefore: r.level.lBefore, lAfter: r.level.lBefore + r.level.delta }, r.mark);
    });
}

function tableArb(module: 'gorbov' | 'schulte'): fc.Arbitrary<Spec> {
  return fc
    .record({
      task: fc.constantFrom('black_up', 'red_down', 'alternate', 'alternate'),
      seconds: fc.option(fc.integer({ min: 150, max: 1300 }).map((x) => x / 10), { freq: 6 }),
      errors: fc.constantFrom(0, 0, 0, 1, 2, 3, 6),
      size: fc.constantFrom(5, 6),
      mark: markArb,
      level: levelArb,
    })
    .map((r) => {
      const task = module === 'gorbov' ? r.task : 'schulte';
      const timeMs = r.seconds === null ? null : Math.round(r.seconds * 1000);
      const params = module === 'schulte' ? { task, timeLimitMs: 48_000, size: r.size } : { task, timeLimitMs: 120_000, size: 7, table: 'series' };
      const summary = { score: 1, timeMs, errors: r.errors, correct: 25, completed: timeMs !== null, task };
      return marked({ params, summary, flags: [], lBefore: r.level.lBefore, lAfter: r.level.lBefore + r.level.delta }, r.mark);
    });
}

const memoryArb: fc.Arbitrary<Spec> = fc
  .record({
    rows: fc.integer({ min: 1, max: 10 }),
    length: fc.integer({ min: 3, max: 9 }),
    share: fc.double({ min: 0, max: 1, noNaN: true }),
    exactShare: fc.double({ min: 0, max: 1, noNaN: true }),
    mode: fc.constantFrom('digits', 'letters', 'positions', 'card3x3'),
    mark: markArb,
    level: levelArb,
  })
  .map((r) => {
    const positions = Math.round(r.share * r.rows * r.length);
    const exact = Math.min(Math.floor(positions / r.length), Math.round(r.exactShare * r.rows));
    const answers = Array.from({ length: r.rows }, () => ({ given: [], timeMs: 3000 }));
    const summary = { mode: r.mode, length: r.length, exposureMs: null, sound: false, exact, positionsCorrect: positions, partial: positions / (r.rows * r.length), answers };
    return marked({ params: { mode: r.mode, length: r.length, sound: false, trials: r.rows }, summary, flags: [], lBefore: r.level.lBefore, lAfter: r.level.lBefore + r.level.delta }, r.mark);
  });

const seriesArb: fc.Arbitrary<Spec> = fc
  .record({ items: fc.array(fc.constantFrom('right', 'right', 'right', 'wrong', 'timeout', 'skipped'), { minLength: 1, maxLength: 10 }), mark: markArb })
  .map((r) => {
    const items = r.items.map((k, i) => ({
      itemId: `arith:${String(i)}`,
      answer: 5,
      given: k === 'right' ? 5 : k === 'wrong' ? 4 : null,
      timeMs: 8000 + 1000 * i,
      ...(k === 'skipped' ? { skipped: true } : {}),
    }));
    const correct = r.items.filter((k) => k === 'right').length;
    const summary = { correct, total: items.length, items };
    return marked({ params: { items: items.length, itemLimitsMs: items.map(() => 30_000), totalLimitMs: null }, summary, flags: [], lBefore: 0, lAfter: 0 }, r.mark);
  });

type Exercise = ReactionModule | 'rdo' | 'gorbov' | 'schulte' | 'memory' | 'numseries';
const LONG_RUN: ReadonlySet<Exercise> = new Set<Exercise>(['pzmr', 'szmr', 'gonogo', 'rdo']);
const BOOSTABLE: ReadonlySet<Exercise> = new Set<Exercise>(['pzmr', 'szmr', 'gonogo', 'pomeh', 'stroop', 'taskswitch']);

function specArb(exercise: Exercise, shape: Shape): fc.Arbitrary<Spec> {
  switch (exercise) {
    case 'rdo':
      return rdoArb(shape);
    case 'gorbov':
    case 'schulte':
      return tableArb(exercise);
    case 'memory':
      return memoryArb;
    case 'numseries':
      return seriesArb;
    default:
      return reactionArb(exercise, shape);
  }
}

interface Case {
  exercise: Exercise;
  blocks: BlockRow[];
  history: { blocks: BlockRow[]; sessions: SessionRow[] } | null;
}

const toRow =
  (exercise: Exercise, sessionId: string, day: number) =>
  (spec: Spec, i: number): BlockRow =>
    contractBlock(`${sessionId}-${String(i)}`, sessionId, at(day, i), {
      module: exercise,
      lBefore: spec.lBefore,
      lAfter: spec.lAfter,
      flags: spec.flags,
      paramsJson: JSON.stringify(spec.params),
      summaryJson: JSON.stringify(spec.summary),
    });

const caseArb: fc.Arbitrary<Case> = fc
  .constantFrom<Exercise>('pzmr', 'szmr', 'gonogo', 'pomeh', 'stroop', 'taskswitch', 'rdo', 'gorbov', 'schulte', 'memory', 'numseries')
  .chain((exercise) =>
    fc
      .constantFrom<Shape>('main', 'main', 'mix', 'boosted', 'long_run')
      .map((shape): Shape => (shape === 'long_run' && !LONG_RUN.has(exercise)) || ((shape === 'mix' || shape === 'boosted') && !BOOSTABLE.has(exercise)) ? 'main' : shape)
      .chain((shape) =>
        fc.record({
          exercise: fc.constant(exercise),
          current: fc.array(specArb(exercise, shape), { minLength: 1, maxLength: 4 }),
          past: fc.array(fc.array(specArb(exercise, shape), { minLength: 1, maxLength: 3 }), { maxLength: 6 }),
          /** One history in ten could not be read. */
          readable: fc.integer({ min: 0, max: 9 }).map((x) => x > 0),
        }),
      ),
  )
  .map((r): Case => {
    const past = r.past.map((specs, s) => specs.map(toRow(r.exercise, `H${String(s)}`, 1 + 4 * s)));
    const sessions = past.map((_, s) => session(`H${String(s)}`, at(1 + 4 * s, 0)));
    return { exercise: r.exercise, blocks: r.current.map(toRow(r.exercise, 'S', 30)), history: r.readable ? { blocks: past.flat(), sessions } : null };
  });

interface Seen {
  o: ExerciseOutcome;
  card: ResultCardView;
}

const seenArb: fc.Arbitrary<Seen> = caseArb.map((c) => {
  const history = c.history === null ? null : buildResultHistory(c.history.blocks, c.history.sessions);
  const o = exerciseOutcome({ blocks: c.blocks, history, now: new Date(at(30, 59)) });
  return { o, card: resultCard(o, new Date(at(30, 59))) };
});

// ---------- reading the card ----------

const plain = (s: string): string => s.replaceAll(NBSP, ' ').replaceAll(MINUS, '-');

/** «1 мин 05 с» → 65, «38,4 с» → 38.4. */
function seconds(text: string): number {
  const minutes = /^(\d+) мин (\d\d) с$/.exec(text);
  if (minutes !== null) return 60 * Number(minutes[1]) + Number(minutes[2]);
  const tenths = /^(\d+),(\d) с$/.exec(text);
  if (tenths === null) throw new Error(`not a time: ${text}`);
  return Number(`${tenths[1] ?? ''}.${tenths[2] ?? ''}`);
}

function match(re: RegExp, text: string): string[] {
  const m = re.exec(text);
  if (m === null) throw new Error(`«${text}» does not match ${String(re)}`);
  return m.slice(1).map((x) => x);
}

const KINDS: Readonly<Record<KeyUnit, KeyKind>> = { ms: 'speed_ms', miss_ms: 'miss_ms', s: 'table_s', percent: 'memory_percent', count: 'set_correct' };

/** The numbers of the key line as the card writes them: the number (and its «из»), «обычно». */
function readKeyLine(line: string, unit: KeyUnit): { value: number; of: number | null; usual: number | null } {
  const [first = '', second] = plain(line).split(' · обычно ');
  const usual = (re: RegExp, read: (x: string) => number): number | null => (second === undefined ? null : read(match(re, second)[0] ?? ''));
  switch (unit) {
    case 'ms':
      return { value: Number(match(/^(\d+) мс$/, first)[0]), of: null, usual: usual(/^(\d+) мс$/, Number) };
    case 'miss_ms':
      return { value: Number(match(/^В среднем мимо на (\d+) мс$/, first)[0]), of: null, usual: usual(/^(\d+) мс$/, Number) };
    case 's':
      return { value: seconds(match(/^(?:Чередование цветов: |Таблица за )(.+)$/, first)[0] ?? ''), of: null, usual: usual(/^(.+)$/, seconds) };
    case 'percent':
      return { value: Number(match(/^Запомнил (\d+) %$/, first)[0]), of: null, usual: usual(/^(\d+) %$/, Number) };
    case 'count': {
      const [v, of] = match(/^Верно (\d+) из (\d+)$/, first);
      return { value: Number(v), of: Number(of), usual: usual(/^(\d+)$/, Number) };
    }
  }
}

const row = (card: ResultCardView, label: string): string | undefined => {
  const found = card.details.find((p) => p.label === label);
  return found === undefined ? undefined : plain(found.value);
};
/** The first whole number of a text, sign included. */
const firstInt = (text: string): number => Number(match(/(-?\d+)/, plain(text))[0]);

/** Rule 2 of the reaction tips gives advice on accuracy («Лучше чуть медленнее, но точно.»): it is no comparison with «обычно». */
const ACCURACY_ADVICE = 'Лучше чуть медленнее, но точно.';
const sentences = (tip: string): string[] => tip.split(/(?<=\.) /).filter((s) => s !== ACCURACY_ADVICE);

/** The row of «Подробнее» whose count a tip names. */
const TIP_ROWS: Partial<Record<TipId, string>> = {
  r_nogo: 'Нажал, когда нельзя',
  r_wrong_key: 'Не та клавиша',
  r_early: 'Раньше сигнала',
  r_missed: 'Не успел',
  t_extra: 'Лишних нажатий',
  s_timeouts: 'Не успел',
};

const COST_ROWS: Partial<Record<ExerciseId, readonly [fast: string, slow: string, cost: string]>> = {
  stroop: ['Цвет и слово совпадают', 'Не совпадают', 'Несовпадение замедляет'],
  taskswitch: ['Правило то же', 'Правило сменилось', 'Задержка после смены'],
  pomeh: ['Без помех', 'С помехами', 'Помехи замедляют'],
};

// ---------- the properties ----------

describe('the result card does not argue with itself (spec §7.12, §12.4)', () => {
  it('the generator reaches every verdict and the tips the card properties talk about', () => {
    const sample = fc.sample(seenArb, { numRuns: 3000, seed: 7 });
    const verdicts = new Set(sample.map((s) => s.o.verdict));
    const tips = new Set(sample.map((s) => s.o.tip?.id));
    expect([...verdicts].sort()).toEqual(['better', 'first', 'usual', 'worse', null].sort());
    for (const id of ['r_clean', 't_no_extra', 'd_even', 'r_stroop_cost', 'r_switch_cost', 'r_noise_cost', 'd_early', 'r_faster', 'r_slower', 'r_nogo', 'r_wrong_key', 'r_early', 'r_missed', 't_extra', 's_timeouts', 's_all_correct'] as const) expect(tips).toContain(id);
    expect(sample.some((s) => s.o.unfinished)).toBe(true);
    expect(sample.some((s) => s.o.exercise === 'rdo' && s.o.identity === 'long_run' && s.o.tip?.id === 'd_early')).toBe(true);
    expect(sample.some((s) => s.card.details.some((p) => p.value === 'нет' && p.label === 'Несовпадение замедляет'))).toBe(true);
    expect(sample.some((s) => s.o.difficulty?.reason !== null && s.o.difficulty !== null)).toBe(true);
  });

  it('the verdict is the comparison of the numbers read from the key line', () => {
    fc.assert(
      fc.property(seenArb, ({ o, card }) => {
        if (card.keyLine === null) {
          expect(card.verdict).toBeNull();
          return;
        }
        if (o.unfinished) {
          expect(plain(card.keyLine).startsWith('Не закончил за отведённое время')).toBe(true);
          if (card.verdict !== null) expect(card.verdict).toBe(card.keyLine.includes(' · обычно ') ? 'worse' : 'first');
          return;
        }
        if (o.key === null) throw new Error('a key line without a number');
        const read = readKeyLine(card.keyLine, o.key.unit);
        expect(read.value).toBe(o.key.value);
        if (card.verdict !== null) expect(verdictOf(KINDS[o.key.unit], read.value, read.usual, read.of ?? undefined)).toBe(card.verdict);
      }),
      RUNS,
    );
  });

  it('«· обычно» is on the key line if and only if the verdict is not first (and there is one)', () => {
    fc.assert(
      fc.property(seenArb, ({ card }) => {
        expect(card.keyLine?.includes(' · обычно ') ?? false).toBe(card.verdict !== null && card.verdict !== 'first');
      }),
      RUNS,
    );
  });

  it('the tip does not contradict the verdict', () => {
    fc.assert(
      fc.property(seenArb, ({ card }) => {
        if (card.tip === null) return;
        const said = sentences(card.tip).join(' ');
        if (card.verdict === 'better') expect(said).not.toMatch(/медленнее|хуже|менее точно/iu);
        if (card.verdict === 'worse') expect(said).not.toMatch(/быстрее|лучше|точнее/iu);
      }),
      RUNS,
    );
  });

  it('the tip does not argue with «Подробнее»', () => {
    fc.assert(
      fc.property(seenArb, ({ o, card }) => {
        if (card.tip === 'Ошибок нет, темп ровный.') {
          for (const label of ['Раньше сигнала', 'Не та клавиша', 'Нажал, когда нельзя', 'Не успел', 'Ошибок']) {
            const value = row(card, label);
            if (value !== undefined) expect(value).toBe('0');
          }
          expect(row(card, 'Ровность')).not.toBe('неровно');
        }
        if (card.tip === 'Без лишних нажатий.') expect(row(card, 'Лишних нажатий')).toBe('0');
        if (card.tip === 'Попадаешь ровно, без перекоса.') expect(row(card, 'Перекос')).toBe('нет');
        if (card.tip === 'Все ответы верные.') expect(row(card, 'Верно')).toMatch(/^(\d+) из \1$/u);
        // Every count a tip names is the count of its row (a long run has only «Раньше сигнала» of them).
        const named = o.tip === null ? undefined : TIP_ROWS[o.tip.id];
        if (named !== undefined && card.tip !== null) {
          const value = row(card, named);
          if (o.identity !== 'long_run' || named === 'Раньше сигнала') expect(value).toBeDefined();
          if (value !== undefined) expect(firstInt(card.tip)).toBe(firstInt(value));
        }
      }),
      RUNS,
    );
  });

  it('«Цвет и слово», «Смена правил», «Реакция при помехах»: the tip’s {X}, the cost row and the two condition rows agree (U-R9)', () => {
    fc.assert(
      fc.property(seenArb, ({ o, card }) => {
        const labels = COST_ROWS[o.exercise];
        if (labels === undefined) return;
        const [fastLabel, slowLabel, costLabel] = labels;
        const fast = row(card, fastLabel);
        const slow = row(card, slowLabel);
        const cost = row(card, costLabel);
        if (fast !== undefined && slow !== undefined && cost !== undefined) {
          // A cost of zero or less is «нет» (U-R19); otherwise the difference of the two shown rows.
          const difference = firstInt(slow) - firstInt(fast);
          if (difference <= 0) expect(cost).toBe('нет');
          else expect(firstInt(cost)).toBe(difference);
        }
        if (o.tip?.id === 'r_stroop_cost' || o.tip?.id === 'r_switch_cost' || o.tip?.id === 'r_noise_cost') {
          expect(cost).toBeDefined();
          expect(firstInt(card.tip ?? '')).toBe(firstInt(cost ?? ''));
        }
      }),
      RUNS,
    );
  });

  it('«Поймай момент»: the tip’s «нажал слишком рано» is never above the «Рано» row, its long run included (U-R10, U-R23)', () => {
    fc.assert(
      fc.property(seenArb, ({ o, card }) => {
        if (o.tip?.id !== 'd_early') return;
        const early = row(card, 'Рано');
        expect(early).toBeDefined();
        expect(firstInt(card.tip ?? '')).toBeLessThanOrEqual(firstInt(early ?? ''));
      }),
      RUNS,
    );
  });

  it('«Поймай момент», main card and long run alike: «Попал точно», «Рано», «Поздно» and no «Ошибок» (U-R24)', () => {
    fc.assert(
      fc.property(seenArb, ({ o, card }) => {
        if (o.exercise !== 'rdo' || o.key === null) return;
        const hits = row(card, 'Попал точно');
        const early = row(card, 'Рано');
        const late = row(card, 'Поздно');
        expect(row(card, 'Ошибок')).toBeUndefined();
        expect(row(card, 'Раньше сигнала')).toBeUndefined();
        if (hits === undefined) return;
        const [hit, signals] = match(/^(\d+) из (\d+)$/u, hits).map(Number);
        expect(early).toBeDefined();
        expect(late).toBeDefined();
        // the misses (no press at all) are the rest of the signals
        expect((hit ?? 0) + firstInt(early ?? '') + firstInt(late ?? '')).toBeLessThanOrEqual(signals ?? 0);
        if (o.identity === 'long_run') expect(row(card, 'Сигналов подряд')).toBe(String(signals));
      }),
      RUNS,
    );
  });

  it('«легче» with a verdict better, usual or first and «сложнее» with worse always come with a reason', () => {
    fc.assert(
      fc.property(seenArb, ({ card }) => {
        if (card.difficulty === null) return;
        const easier = card.difficulty.startsWith('Дальше будет чуть легче');
        const harder = card.difficulty.startsWith('Дальше будет чуть сложнее');
        if (easier && (card.verdict === 'better' || card.verdict === 'usual' || card.verdict === 'first')) expect(card.difficulty).toContain(': ');
        if (harder && card.verdict === 'worse') expect(card.difficulty).toContain(': ');
      }),
      RUNS,
    );
  });

  it('the key number is repeated in «Подробнее» as on the card, for every exercise (§7.12 rule 8, U-R20)', () => {
    fc.assert(
      fc.property(seenArb, ({ o, card }) => {
        if (card.keyLine === null || o.key === null) {
          expect(card.details.map((p) => p.label)).not.toContain('Скорость');
          return;
        }
        const shown = (card.keyLine.split(' · ')[0] ?? '').replace(/^(?:Чередование цветов: |Таблица за |Верно |Запомнил |В среднем мимо на )/u, '');
        const repeated =
          o.exercise === 'gorbov' ? card.details.find((p) => p.label === 'С чередованием') : o.key.unit === 'count' ? card.details.find((p) => p.label === 'Верно') : card.details[0];
        expect(repeated).toBeDefined();
        expect(repeated?.value).toBe(o.key.unit === 'miss_ms' ? `на ${shown}` : shown);
        const label: Readonly<Record<KeyUnit, string | null>> = {
          ms: o.identity === 'long_run' ? 'Среднее время' : 'Скорость',
          miss_ms: 'В среднем мимо',
          s: o.exercise === 'gorbov' ? 'С чередованием' : 'Таблица',
          percent: 'Запомнил',
          count: 'Верно',
        };
        expect(repeated?.label).toBe(label[o.key.unit]);
      }),
      RUNS,
    );
  });

  it('no string of the card has a word of the glossary’s left column', () => {
    fc.assert(
      fc.property(seenArb, ({ card }) => {
        const strings = [card.title, card.verdictText, card.keyLine, card.tip, card.difficulty, card.flag, ...card.details.flatMap((p) => [p.label, p.value])];
        for (const s of strings) if (s !== null) expect(findForbidden(s)).toEqual([]);
      }),
      RUNS,
    );
  });
});
