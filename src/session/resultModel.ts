import type { BlockRow, SessionRow } from '../data/rows';
import { isCountedSession, movesLevel, storedBand } from '../engine/derive';
import { NORMS } from '../engine/norms';
import { COND_PAIRS } from '../engine/reaction/conditions';
import { mean, median } from '../engine/stats';
import {
  isBandModule,
  isLogicExerciseId,
  isModuleId,
  isPatternId,
  isReactionModule,
  patternOwner,
  type BlockFlag,
  type BlockModuleId,
  type ExerciseId,
  type PatternId,
  type SessionKind,
} from '../engine/types';
import { EPS, higherIsBetter, shownValue, USUAL_DAYS, usualOf, verdictOf, whole, type KeyKind, type VerdictId } from '../engine/verdict';
import { targetDifficulty } from '../engine/elo';
import { EXERCISE_D_RANGE, PACE_STEP_D, structTargetFor } from '../engine/logicPace';
import { SERIES_KIND_D_MIN, TRAINING_SERIES_PATTERNS } from '../modules/numseries/tasks';
import { definitionOf } from '../modules/tasks/registry';
import type { TaskItem } from '../modules/tasks/types';
import { normSamples, parseObject } from './blockHistory';
import { displayedCost, ERROR_KINDS, type SetItemResult } from './steps';
import { readTestFormat } from './testFormat';

/**
 * One result per exercise (spec §7.2–§7.7): the key number against the user's own «обычно», the verdict, one tip, the
 * difficulty, the flags and the rows of «Подробнее» — numbers and identifiers only; the words are src/session/wording.
 * One selection of a result's blocks (identity → counted blocks → variant → number) serves both the card and the history
 * its «обычно» comes from (rule 2 §7.12). Stored rows may be old or imported: every read of their JSON is defensive.
 */

export type Verdict = VerdictId;
export type ResultIdentity = 'main' | 'warmup' | 'long_run' | 'boosted' | 'set';
export type KeyUnit = 'ms' | 'miss_ms' | 's' | 'percent' | 'count';

/** One per row of the tip tables of §7.4: r_ — the six reaction exercises, d_ — «Поймай момент», t_ — tables, m_ — «Память», s_ — sets. */
export type TipId =
  | 'r_nogo'
  | 'r_wrong_key'
  | 'r_early'
  | 'r_missed'
  | 'r_slower'
  | 'r_uneven'
  | 'r_stroop_cost'
  | 'r_switch_cost'
  | 'r_noise_cost'
  | 'r_faster'
  | 'r_one_error'
  | 'r_clean'
  | 'r_few_errors'
  | 'd_early'
  | 'd_bias_early'
  | 'd_bias_late'
  | 'd_worse'
  | 'd_better'
  | 'd_even'
  | 't_unfinished'
  | 't_extra'
  | 't_slower'
  | 't_faster'
  | 't_no_extra'
  | 't_few_extra'
  | 'm_hard'
  | 'm_positions'
  | 'm_worse'
  | 'm_better'
  | 'm_good'
  | 's_timeouts'
  | 's_pattern'
  | 's_scattered'
  | 's_all_correct';

/** `n` — the count the text names; `ms` — {X} of rule 7; pattern — the kind of task of rule 2 of the sets (§2.13). */
export interface TipRef {
  id: TipId;
  n?: number;
  ms?: number;
  pattern?: PatternId;
}

/** The flags of §7.7 in their order. */
export type FlagId =
  | 'unreliable_all'
  | 'unreliable_some'
  | 'interrupted'
  | 'boosted'
  | 'mix'
  | 'long_run'
  | 'slow_warmup'
  | 'fatigue'
  | 'no_sound'
  | 'calibration'
  | 'new_variant'
  | 'new_keys';

/** `n`: the blocks with dropped frames, the interrupted parts, the signals of a long run. */
export interface ResultFlag {
  id: FlagId;
  n?: number;
}

/**
 * The rows of «Подробнее» (§7.6), one per label. The numbers are rounded as shown: whole ms, %, counts and clicks;
 * times in seconds by shownValue('table_s'). `rdo_bias` is signed and 0 below 15 ms either way («Перекос: нет»);
 * `evenness` is 1 when the evenness rule held a counted block («неровно»), else 0; `window` has one number when it did
 * not change; `memory_mode` names its mode in `text`, `conditions` the label of the band; `best` has its date in `at`.
 */
export type DetailId =
  | 'signals'
  | 'correct_presses'
  | 'early'
  | 'wrong_key'
  | 'nogo_presses'
  | 'missed'
  | 'mean_time'
  | 'evenness'
  | 'window'
  | 'conditions'
  | 'stroop_same'
  | 'stroop_diff'
  | 'stroop_cost'
  | 'switch_same'
  | 'switch_changed'
  | 'switch_cost'
  | 'noise_off'
  | 'noise_on'
  | 'noise_cost'
  | 'norm'
  | 'rdo_hits'
  | 'rdo_early'
  | 'rdo_late'
  | 'rdo_bias'
  | 'rdo_tolerance'
  | 'gorbov_black'
  | 'gorbov_red'
  | 'gorbov_alternate'
  | 'extra_clicks'
  | 'table_limit'
  | 'tables'
  | 'unfinished_tables'
  | 'memory_exact_rows'
  | 'memory_mode'
  | 'memory_length'
  | 'set_correct'
  | 'set_timeouts'
  | 'set_skipped'
  | 'set_mean_time'
  | 'set_limit'
  | 'set_kind'
  | 'set_lesson'
  | 'run_signals'
  | 'run_errors'
  | 'run_early'
  | 'run_thirds'
  | 'best'
  | 'warmup_today'
  | 'warmup_spread'
  | 'parts_played';

export interface DetailRef {
  id: DetailId;
  nums: readonly number[];
  /** Data, not words: the stored label of a band, a memory mode, the kind of a set_kind row, the lesson of set_lesson. */
  text: string | null;
  /** The date of the best result. */
  at: string | null;
}

/**
 * Today's warm-up (dayForm, F5) for the first exercise after it: its rows in «Подробнее» and flag 7. `ms` and `spreadMs`
 * — today's median and SD; the usual ones are null below three earlier warm-up days (`days`); `slower` — dayForm said worse.
 */
export interface WarmupToday {
  ms: number;
  usualMs: number | null;
  spreadMs: number | null;
  usualSpreadMs: number | null;
  days: number;
  slower: boolean;
}

export interface ExerciseOutcome {
  exercise: ExerciseId;
  identity: ResultIdentity;
  variant: string;
  world: 'paper' | 'device';
  /** null — засчитываемых блоков нет либо таблица не закончена (unfinished = true). */
  key: { value: number; unit: KeyUnit; of: number | null } | null;
  unfinished: boolean;
  usual: number | null;
  /** null — нет оценки (нет засчитываемых блоков), или историю не удалось прочитать. */
  verdict: Verdict | null;
  tip: TipRef | null;
  difficulty: { change: 'harder' | 'same' | 'easier'; reason: 'errors' | 'interrupted' | 'accurate' | 'uneven' | null } | null;
  /** По убыванию важности (§7.7). */
  flags: ResultFlag[];
  details: DetailRef[];
  /** Наборы: неверные задания по порядку. */
  mistakes: Mistake[];
  parts: number;
}

/**
 * A wrong task of a set (spec §7.3): its number in the set («Задание 4», §8.8), the task as it was shown, the given
 * answer (null — none) and why it is wrong.
 */
export interface Mistake {
  number: number;
  task: TaskItem;
  given: string | null;
  reason: 'wrong' | 'timeout' | 'skipped';
}

/** Числа прошлых результатов по ключу `${exercise}|${identity}|${variant}`: что нужно для «обычно», «лучшего» и графиков. */
export type ResultHistory = ReadonlyMap<string, readonly { at: string; sessionId: string; value: number | null; of: number | null }[]>;
/** One entry of ResultHistory. */
interface HistoryEntry {
  at: string;
  sessionId: string;
  value: number | null;
  of: number | null;
}

/** The numbers of one finished part for the rest screen (§7.8). */
export interface RestPart {
  /** Wrong key, early presses and presses on no-go. */
  penaltyErrors: number;
  /** Misses and late answers. */
  missed: number;
  tableUnfinished: boolean;
  /** A table's extra clicks; null for other parts. */
  extraClicks: number | null;
  /** «Память»: positions right, whole %; null for other parts. */
  memoryPercent: number | null;
  /** Not one error of any kind (a part counted as 0 after Esc never is). */
  clean: boolean;
}

// ---------- reading stored rows ----------

type Json = Readonly<Record<string, unknown>>;

/** A stored block with its JSON read once. */
interface Read {
  row: BlockRow;
  summary: Json | null;
  params: Json | null;
}

const readBlock = (row: BlockRow): Read => ({ row, summary: parseObject(row.summaryJson), params: parseObject(row.paramsJson) });

function field(o: Json | null, key: string): Json | null {
  const v = o?.[key];
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : null;
}

function num(o: Json | null, key: string): number | null {
  const v = o?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function text(o: Json | null, key: string): string | null {
  const v = o?.[key];
  return typeof v === 'string' ? v : null;
}

function list(o: Json | null, key: string): readonly unknown[] | null {
  const v = o?.[key];
  return Array.isArray(v) ? (v as readonly unknown[]) : null;
}

const has = (r: Read, flag: BlockFlag): boolean => r.row.flags.includes(flag);
const values = (xs: readonly (number | null)[]): number[] => xs.filter((x): x is number => x !== null);
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const seconds = (ms: number): number => shownValue('table_s', ms / 1000);

const OUTCOMES = ['hit', 'wrong', 'miss', 'late', 'false_start', 'commission', 'correct_reject', 'early', 'timing_late'] as const;
type Counts = Record<(typeof OUTCOMES)[number] | 'n', number>;

/** The outcome counts and signals of reaction blocks, summed; null when no block has readable counts. */
function countsOf(blocks: readonly Read[]): Counts | null {
  let total: Counts | null = null;
  for (const r of blocks) {
    const c = field(r.summary, 'counts');
    if (c === null) continue;
    total ??= { n: 0, hit: 0, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };
    let n = 0;
    for (const o of OUTCOMES) {
      const v = num(c, o) ?? 0;
      total[o] += v;
      n += v;
    }
    total.n += num(r.summary, 'n') ?? n;
  }
  return total;
}

const missedOf = (c: Counts): number => c.miss + c.late;
const successesOf = (c: Counts): number => c.hit + c.correct_reject;

/** A finished table's time in seconds (rounded only once the median is taken); null: not finished. */
function tableTime(r: Read): number | null {
  const ms = num(r.summary, 'timeMs');
  return ms !== null && ms > 0 ? ms / 1000 : null;
}

const gorbovTask = (r: Read): string | null => text(r.summary, 'task') ?? text(r.params, 'task');

/** Positions right of a fixed memory block, as a share of every position shown; null: unreadable. */
function memoryShare(r: Read): number | null {
  const right = num(r.summary, 'positionsCorrect');
  const length = num(r.summary, 'length');
  const rows = list(r.summary, 'answers')?.length ?? null;
  if (right === null || length === null || rows === null || length * rows <= 0 || right < 0 || right > length * rows) return null;
  return right / (length * rows);
}

const memoryMode = (r: Read): string | null => text(r.summary, 'mode') ?? text(r.params, 'mode');

type CondModule = keyof typeof COND_PAIRS;
const isCondModule = (m: ExerciseId): m is CondModule => m in COND_PAIRS;

/**
 * The two condition rows of «Подробнее» and their cost (ruling U-R9): each row is the median over the counted blocks of
 * that condition's median, rounded once; the cost is displayedCost of the two shown rows. The cost is also {X} of tip rule
 * 7 (§7.4) and the number its 120 ms threshold compares, so the tip, the cost row and the two rows always agree.
 */
function conditionNumbers(module: CondModule, blocks: readonly Read[]): { fast: number | null; slow: number | null; cost: number | null } {
  const pair = COND_PAIRS[module];
  const medianOf = (cond: string): number | null => {
    const xs = values(blocks.map((r) => num(field(field(r.summary, 'conditions'), cond), 'medianRt')));
    return xs.length === 0 ? null : whole(median(xs));
  };
  const fast = medianOf(pair.fast);
  const slow = medianOf(pair.slow);
  return { fast, slow, cost: fast === null || slow === null ? null : displayedCost(fast, slow) };
}

/** The mean signed miss of «Поймай момент» over the blocks, whole ms; null: no timed answer. */
function biasOf(blocks: readonly Read[]): number | null {
  const signed = values(blocks.map((r) => num(r.summary, 'meanSignedErrorMs')));
  return signed.length === 0 ? null : whole(mean(signed));
}

const BIAS_MS = 15;

// ---------- one selection of a result's blocks ----------

/**
 * A segment's kind of play: a set (of «Счёт и логика»; number series of 0.3.0 too), a warm-up, a long run, or an
 * exercise played (main, a mix, boosted).
 */
type SegmentClass = 'set' | 'warmup' | 'long_run' | 'play';

/** A block of an exercise with a result: of the 11 modules or of the nine «Счёт и логика» exercises (not «Как на тесте»). */
const isExercise = (m: BlockModuleId): m is ExerciseId => isModuleId(m) || isLogicExerciseId(m);

function classOf(row: BlockRow): SegmentClass {
  if (isLogicExerciseId(row.module)) return 'set';
  if (row.flags.includes('warmup')) return 'warmup';
  if (row.flags.includes('test_format')) return 'long_run';
  return 'play';
}

/**
 * The segments of a session's blocks (in their order): runs of consecutive blocks of one module and one class. Rows do not
 * store the segment, and no plan puts two segments of one module and class one after the other.
 */
function segmentsOf(rows: readonly BlockRow[]): BlockRow[][] {
  const segments: BlockRow[][] = [];
  let current: BlockRow[] = [];
  for (const row of rows) {
    const last = current.at(-1);
    if (last !== undefined && (last.module !== row.module || classOf(last) !== classOf(row))) {
      segments.push(current);
      current = [];
    }
    current.push(row);
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

interface Selection {
  exercise: ExerciseId;
  identity: ResultIdentity;
  variant: string;
  kind: KeyKind;
  /** startedAt of the segment's first block: when the result began. */
  at: string;
  /** Every block of the segment: its parts. */
  parts: Read[];
  /** The blocks of the result: the segment without the boosted parts of a plateau mix. */
  result: Read[];
  /** The result's blocks without timing_unreliable and discarded. */
  counted: Read[];
  /** The counted blocks of the variant: the number is theirs. */
  variantBlocks: Read[];
  /** The segment mixed boosted parts in (a module on a plateau). */
  mix: boolean;
  /** The key number as shown; null: none. */
  value: number | null;
  /** A set's number of tasks. */
  of: number | null;
  /** A table result without a finished task of the kind its number needs. */
  unfinished: boolean;
}

const UNITS: Readonly<Record<KeyKind, KeyUnit>> = {
  speed_ms: 'ms',
  miss_ms: 'miss_ms',
  table_s: 's',
  memory_percent: 'percent',
  set_correct: 'count',
};

/** The kind of an exercise's key number (§7.2): what it measures, how it is rounded, which way is better. */
export function kindOf(exercise: ExerciseId): KeyKind {
  if (isLogicExerciseId(exercise)) return 'set_correct';
  switch (exercise) {
    case 'rdo':
      return 'miss_ms';
    case 'gorbov':
    case 'schulte':
      return 'table_s';
    case 'memory':
      return 'memory_percent';
    default:
      return 'speed_ms';
  }
}

const SINGLE = 'all';
const NO_GROUP = 'none';

/**
 * The group of `pool` with the most blocks, the larger key on a tie; a block without a key is a group of its own that
 * loses every tie.
 */
function largestGroup(pool: readonly Read[], keyOf: (r: Read) => number | null, prefix: string): { variant: string; blocks: Read[] } {
  const groups = new Map<number | null, Read[]>();
  for (const r of pool) {
    const k = keyOf(r);
    const g = groups.get(k);
    if (g === undefined) groups.set(k, [r]);
    else g.push(r);
  }
  let best: [number | null, Read[]] | null = null;
  for (const [k, g] of groups) {
    const rank = k ?? -Infinity;
    if (best === null || g.length > best[1].length || (g.length === best[1].length && rank > (best[0] ?? -Infinity))) best = [k, g];
  }
  const [k, blocks] = best ?? [null, []];
  return { variant: k === null ? NO_GROUP : `${prefix}${String(k)}`, blocks };
}

const schulteSize = (r: Read): number | null => {
  const size = num(r.params, 'size');
  return size !== null && Number.isInteger(size) && size >= 1 ? size : null;
};

/**
 * The variant (§7.2): a band exercise's main result — the band of the most counted blocks (the higher one on a tie; a
 * block without a band, before 0.3.0, is a variant of its own); «Поиск чисел» — the size of the most blocks (the larger
 * one on a tie); one otherwise. Without a counted block the variant is named by every block of the result.
 */
function variantOf(exercise: ExerciseId, identity: ResultIdentity, result: Read[], counted: Read[]): { variant: string; blocks: Read[] } {
  const pool = counted.length > 0 ? counted : result;
  let chosen: { variant: string; blocks: Read[] } | null = null;
  if (identity === 'main' && isBandModule(exercise)) chosen = largestGroup(pool, (r) => storedBand(r.row.paramsJson), 'band');
  // Ruling U-R11: the size is chosen among the counted blocks too, as the band is.
  else if (identity === 'main' && exercise === 'schulte') chosen = largestGroup(pool, schulteSize, 'size');
  if (chosen === null) return { variant: SINGLE, blocks: counted };
  return { variant: chosen.variant, blocks: counted.length > 0 ? chosen.blocks : [] };
}

/** The median of the readable values as shown; null without any. */
function medianShown(kind: KeyKind, xs: readonly (number | null)[]): number | null {
  const known = values(xs);
  return known.length === 0 ? null : shownValue(kind, median(known));
}

function meanShown(kind: KeyKind, xs: readonly (number | null)[]): number | null {
  const known = values(xs);
  return known.length === 0 ? null : shownValue(kind, mean(known));
}

/** The key number (§7.2, «Число результата») of the counted blocks of the variant. */
function measure(exercise: ExerciseId, identity: ResultIdentity, kind: KeyKind, blocks: readonly Read[]): Pick<Selection, 'value' | 'of' | 'unfinished'> {
  const plain = (value: number | null): Pick<Selection, 'value' | 'of' | 'unfinished'> => ({ value, of: null, unfinished: false });
  if (identity === 'long_run') return plain(medianShown(kind, blocks.map((r) => readTestFormat(r.row.summaryJson)?.mean ?? null)));
  switch (kind) {
    case 'set_correct': {
      const readable = blocks.filter((r) => num(r.summary, 'correct') !== null && num(r.summary, 'total') !== null);
      if (readable.length === 0) return plain(null);
      return { value: sum(readable.map((r) => num(r.summary, 'correct') ?? 0)), of: sum(readable.map((r) => num(r.summary, 'total') ?? 0)), unfinished: false };
    }
    case 'speed_ms':
      return plain(medianShown(kind, blocks.map((r) => num(r.summary, 'medianRt'))));
    case 'miss_ms':
      return plain(meanShown(kind, blocks.map((r) => num(r.summary, 'meanAbsErrorMs'))));
    case 'memory_percent':
      return plain(meanShown(kind, blocks.map((r) => memoryShare(r)).map((s) => (s === null ? null : 100 * s))));
    case 'table_s': {
      const needed = exercise === 'gorbov' ? blocks.filter((r) => gorbovTask(r) === 'alternate') : blocks;
      if (needed.length === 0) return plain(null);
      const times = values(needed.map(tableTime));
      return times.length === 0 ? { value: null, of: null, unfinished: true } : plain(shownValue(kind, median(times)));
    }
  }
}

/**
 * Ruling U-R13: 0.1.0 and 0.2.0 stored the warm-up of a training without the `warmup` flag — its first segment,
 * «Простая реакция» without a band (a band is stored from 0.3.0 on, also when that exercise is a main one). Read as
 * the warm-up it was, it never enters «обычно», the charts or «Лучший результат» of the exercise, and has no card.
 */
function oldWarmup(segment: readonly BlockRow[], kind: SessionKind, index: number): boolean {
  const first = segment[0];
  return (
    kind === 'training' &&
    index === 0 &&
    first?.module === 'pzmr' &&
    classOf(first) === 'play' &&
    segment.every((b) => !b.flags.includes('overload') && storedBand(b.paramsJson) === null)
  );
}

/** The kind of play of the segment at `index` of a session of `kind`. */
const classIn = (segment: readonly BlockRow[], kind: SessionKind, index: number): SegmentClass =>
  oldWarmup(segment, kind, index) ? 'warmup' : classOf(segment[0] as BlockRow);

/** A segment of an exercise (isExercise); «Как на тесте» has no result here (its result is mockResult). */
function select(segment: readonly BlockRow[], cls: SegmentClass = classOf(segment[0] as BlockRow)): Selection {
  const parts = segment.map(readBlock);
  const first = parts[0] as Read;
  const exercise = first.row.module;
  if (!isExercise(exercise)) throw new RangeError(`no result of a block of ${exercise}`);
  const played = parts.filter((r) => !has(r, 'overload'));
  const identity: ResultIdentity =
    cls === 'set' ? 'set' : cls === 'warmup' ? 'warmup' : cls === 'long_run' ? 'long_run' : played.length > 0 ? 'main' : 'boosted';
  const result = identity === 'main' ? played : parts;
  const counted = result.filter((r) => !has(r, 'timing_unreliable') && !has(r, 'discarded'));
  const { variant, blocks } = variantOf(exercise, identity, result, counted);
  const kind = kindOf(exercise);
  return {
    exercise,
    identity,
    variant,
    kind,
    at: first.row.startedAt,
    parts,
    result,
    counted,
    variantBlocks: blocks,
    mix: identity === 'main' && played.length < parts.length,
    ...measure(exercise, identity, kind, blocks),
  };
}

const historyKey = (s: Pick<Selection, 'exercise' | 'identity' | 'variant'>): string => `${s.exercise}|${s.identity}|${s.variant}`;

/** An instant to compare by; an unreadable date is the earliest. */
function instant(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? -Infinity : t;
}

/** A readable date before `ref`: a result whose date cannot be read cannot be placed in time and is no earlier one. */
function readableBefore(iso: string, ref: number): boolean {
  const t = Date.parse(iso);
  return !Number.isNaN(t) && t < ref;
}

/**
 * A session's blocks in time order (by startedAt, ties in their given order), whatever order the caller has them in. A
 * block whose date cannot be read keeps its place; the readable ones fill the other places in time order.
 */
function inTimeOrder(rows: readonly BlockRow[]): BlockRow[] {
  const readable = rows.flatMap((row, i) => {
    const t = Date.parse(row.startedAt);
    return Number.isNaN(t) ? [] : [{ row, i, t }];
  });
  const sorted = [...readable].sort((a, b) => a.t - b.t || a.i - b.i);
  const out = [...rows];
  readable.forEach((slot, k) => {
    out[slot.i] = (sorted[k] as typeof slot).row;
  });
  return out;
}

// ---------- the history ----------

/**
 * Числа прошлых результатов: one entry per result of the counted sessions (diagnostics never), keyed by exercise,
 * identity and variant, `at` its first block's start, in time order. A result without a number is kept with value null;
 * a block of an unknown session and a segment of «Как на тесте» (spec §10.1) are left out.
 */
export function buildResultHistory(blocks: readonly BlockRow[], sessions: readonly SessionRow[]): ResultHistory {
  const kinds = new Map(sessions.map((s) => [s.id, s.kind]));
  const bySession = new Map<string, BlockRow[]>();
  for (const row of blocks) {
    const kind = kinds.get(row.sessionId);
    if (kind === undefined || !isCountedSession(kind)) continue;
    const rows = bySession.get(row.sessionId);
    if (rows === undefined) bySession.set(row.sessionId, [row]);
    else rows.push(row);
  }
  const history = new Map<string, HistoryEntry[]>();
  for (const [sessionId, rows] of bySession) {
    const kind = kinds.get(sessionId) as SessionKind;
    for (const [index, segment] of segmentsOf(inTimeOrder(rows)).entries()) {
      if (!isExercise((segment[0] as BlockRow).module)) continue;
      const s = select(segment, classIn(segment, kind, index));
      const entry: HistoryEntry = { at: s.at, sessionId, value: s.value, of: s.of };
      const key = historyKey(s);
      const entries = history.get(key);
      if (entries === undefined) history.set(key, [entry]);
      else entries.push(entry);
    }
  }
  for (const entries of history.values()) entries.sort((a, b) => instant(a.at) - instant(b.at) || 0);
  return history;
}

// ---------- the parts of the outcome ----------

/** The six reaction exercises (and their long runs and boosted ones): errors, misses, the verdict, evenness, cost (§7.4). */
function reactionTip(s: Selection, verdict: Verdict | null): TipRef | null {
  const c = countsOf(s.counted);
  if (c === null) return null;
  const kinds: Array<{ id: TipId; n: number }> = [
    { id: 'r_nogo', n: c.commission },
    { id: 'r_wrong_key', n: c.wrong },
    { id: 'r_early', n: c.false_start },
  ];
  const worst = kinds.reduce<{ id: TipId; n: number } | null>((a, k) => (k.n >= 2 && (a === null || k.n > a.n) ? k : a), null);
  if (worst !== null) return worst;
  const missed = missedOf(c);
  if (missed >= Math.max(3, 0.1 * c.n)) return { id: 'r_missed', n: missed };
  if (verdict === 'worse') return { id: 'r_slower' };
  if (s.counted.some(heldByEvenness)) return { id: 'r_uneven' };
  const cost = costTip(s.exercise, s.counted);
  if (cost !== null) return cost;
  if (verdict === 'better') return { id: 'r_faster' };
  const errors = c.wrong + c.false_start + c.commission + missed;
  return { id: errors === 1 ? 'r_one_error' : errors === 0 ? 'r_clean' : 'r_few_errors' };
}

const COST_TIPS: Readonly<Record<CondModule, TipId>> = { stroop: 'r_stroop_cost', taskswitch: 'r_switch_cost', pomeh: 'r_noise_cost' };
/** Rule 7 of §7.4 holds from this cost on. */
const COST_TIP_MS = 120;

function costTip(module: ExerciseId, blocks: readonly Read[]): TipRef | null {
  if (!isCondModule(module)) return null;
  const { cost } = conditionNumbers(module, blocks);
  return cost !== null && cost >= COST_TIP_MS ? { id: COST_TIPS[module], ms: cost } : null;
}

const heldByEvenness = (r: Read): boolean => field(r.summary, 'stability')?.['held'] === true;

function rdoTip(s: Selection, verdict: Verdict | null): TipRef | null {
  const c = countsOf(s.counted);
  if (c === null) return null;
  if (c.false_start >= 2) return { id: 'd_early', n: c.false_start };
  const bias = biasOf(s.counted);
  if (bias !== null && bias <= -BIAS_MS) return { id: 'd_bias_early' };
  if (bias !== null && bias >= BIAS_MS) return { id: 'd_bias_late' };
  if (verdict === 'worse') return { id: 'd_worse' };
  if (verdict === 'better') return { id: 'd_better' };
  return bias === null ? null : { id: 'd_even' };
}

const extraClicks = (blocks: readonly Read[]): number => sum(blocks.map((r) => num(r.summary, 'errors') ?? 0));

function tableTip(s: Selection, verdict: Verdict | null): TipRef {
  if (s.counted.some((r) => tableTime(r) === null)) return { id: 't_unfinished' };
  const extra = extraClicks(s.counted);
  if (extra / s.counted.length >= 3) return { id: 't_extra', n: extra };
  if (verdict === 'worse') return { id: 't_slower' };
  if (verdict === 'better') return { id: 't_faster' };
  return { id: extra === 0 ? 't_no_extra' : 't_few_extra' };
}

/** Rows without an error and rows of the counted memory blocks. */
function exactRows(blocks: readonly Read[]): { exact: number; rows: number } | null {
  const readable = blocks.filter((r) => num(r.summary, 'exact') !== null && list(r.summary, 'answers') !== null);
  if (readable.length === 0) return null;
  return { exact: sum(readable.map((r) => num(r.summary, 'exact') ?? 0)), rows: sum(readable.map((r) => list(r.summary, 'answers')?.length ?? 0)) };
}

function memoryTip(s: Selection, verdict: Verdict | null): TipRef | null {
  if (s.value === null) return null;
  if (s.value < 60) return { id: 'm_hard' };
  const rows = exactRows(s.counted);
  if (rows !== null && rows.rows > 0 && rows.exact / rows.rows < 0.3) return { id: 'm_positions' };
  if (verdict === 'worse') return { id: 'm_worse' };
  if (verdict === 'better') return { id: 'm_better' };
  return { id: 'm_good' };
}

/** A stored task of a set: of 0.4.0 (§10.3: pattern, correct, reason) or of a number-series block of 0.3.0 (given, skipped). */
interface SetTask {
  timeout: boolean;
  skipped: boolean;
  timeMs: number | null;
  /** The kind; null in a block of 0.3.0 or when it cannot be read. */
  pattern: PatternId | null;
  correct: boolean | null;
}

/** The tasks of the stored set blocks: a task without an answer that was not skipped ran out of time. */
function setTasks(blocks: readonly Read[]): SetTask[] {
  return blocks.flatMap((r) =>
    (list(r.summary, 'items') ?? []).flatMap((it): SetTask[] => {
      if (typeof it !== 'object' || it === null) return [];
      const item = it as Json;
      const skipped = item['skipped'] === true || item['reason'] === 'skipped';
      const pattern = text(item, 'pattern');
      const correct = item['correct'];
      return [
        {
          timeout: item['reason'] === 'timeout' || (!skipped && item['given'] === null),
          skipped,
          timeMs: num(item, 'timeMs'),
          pattern: pattern !== null && isPatternId(pattern) ? pattern : null,
          correct: typeof correct === 'boolean' ? correct : null,
        },
      ];
    }),
  );
}

/** A kind of a set and its tasks: `correct` of `n`. */
interface SetKind {
  pattern: PatternId;
  n: number;
  correct: number;
}

/**
 * A kind the card can name: one of the exercise's own, of number series only the trained ones (TRAINING_SERIES_PATTERNS:
 * the held-out families have no names, §2.13).
 */
function namedKind(exercise: ExerciseId, p: PatternId): boolean {
  if (patternOwner(p) !== exercise) return false;
  return exercise !== 'numseries' || (TRAINING_SERIES_PATTERNS as readonly PatternId[]).includes(p);
}

/** The kinds of the tasks of a set (0.4.0), in the order they were first met, with their counts. */
function setKinds(exercise: ExerciseId, tasks: readonly SetTask[]): SetKind[] {
  const kinds = new Map<PatternId, SetKind>();
  for (const task of tasks) {
    if (task.pattern === null || task.correct === null || !namedKind(exercise, task.pattern)) continue;
    const kind = kinds.get(task.pattern) ?? { pattern: task.pattern, n: 0, correct: 0 };
    kinds.set(task.pattern, { ...kind, n: kind.n + 1, correct: kind.correct + (task.correct ? 1 : 0) });
  }
  return [...kinds.values()];
}

/** Rule 2 of the sets: a kind with two errors or more. */
const KIND_ERRORS = 2;

/**
 * Sets (§7.4): (1) 30 % of the tasks or more ran out of time; (2) the kind with the most errors, at least two — the one
 * met first on a tie (a set of 0.4.0: its tasks name their kinds); (3) an error; (4) none.
 */
function setTip(s: Selection): TipRef | null {
  if (s.value === null || s.of === null) return null;
  const tasks = setTasks(s.counted);
  const timeouts = tasks.filter((it) => it.timeout).length;
  if (s.of > 0 && timeouts / s.of >= 0.3) return { id: 's_timeouts', n: timeouts };
  const errors = (k: SetKind): number => k.n - k.correct;
  const weakest = setKinds(s.exercise, tasks).reduce<SetKind | null>((a, k) => (errors(k) >= KIND_ERRORS && (a === null || errors(k) > errors(a)) ? k : a), null);
  if (weakest !== null) return { id: 's_pattern', pattern: weakest.pattern };
  return { id: s.of - s.value >= 1 ? 's_scattered' : 's_all_correct' };
}

/** One tip by the rules of §7.4; none without a counted block. */
function tipOf(s: Selection, verdict: Verdict | null): TipRef | null {
  if (s.counted.length === 0) return null;
  switch (s.kind) {
    case 'set_correct':
      return setTip(s);
    case 'miss_ms':
      return rdoTip(s, verdict);
    case 'table_s':
      return tableTip(s, verdict);
    case 'memory_percent':
      return memoryTip(s, verdict);
    case 'speed_ms':
      return reactionTip(s, verdict);
  }
}

const LEVEL_STEP = 0.5;
/** §7.5, sets: the target of the next set moves the words from 15 on. */
const TARGET_STEP = 15;
/** Number series ask no kind below its easiest item: the lowest SERIES_KIND_D_MIN of the kinds a set offers (arith, 800). */
const SERIES_TARGET_FLOOR = Math.min(...TRAINING_SERIES_PATTERNS.map((k) => SERIES_KIND_D_MIN[k]));

type Difficulty = NonNullable<ExerciseOutcome['difficulty']>;

/**
 * The tips of a result with a level that name a count of today's errors or misses (§7.4): «7 раз нажал не ту клавишу…»,
 * «Много лишних нажатий: 9…», «ошибка в одной-двух позициях». «Одна ошибка — почти чисто.» counts one, but never comes
 * with «Слабее обычного»; a set's tip «{N} заданий не успел» has the set's own reason (U-R35).
 */
const COUNT_TIPS: ReadonlySet<TipId> = new Set<TipId>(['r_nogo', 'r_wrong_key', 'r_early', 'r_missed', 'r_one_error', 'd_early', 't_extra', 'm_positions']);

/**
 * §7.5: the reason, only where the words and the verdict part; `evenness` — the evenness rule held the last block;
 * `tip` — the card's tip. Harder while worse beside a tip that counts today's errors: no reason, «ошибок почти нет»
 * would deny the count two lines above (U-R51).
 */
function reasonOf(s: Selection, change: Difficulty['change'], verdict: Verdict | null, evenness: boolean, tip: TipRef | null): Difficulty['reason'] {
  if (change === 'easier' && (verdict === 'better' || verdict === 'usual' || verdict === 'first')) {
    return s.parts.some((r) => has(r, 'discarded')) ? 'interrupted' : 'errors';
  }
  if (change === 'harder' && verdict === 'worse') return tip !== null && COUNT_TIPS.has(tip.id) ? null : 'accurate';
  if (change === 'same' && verdict === 'better' && evenness) return 'uneven';
  return null;
}

/**
 * The D a set of `exercise` asks for at this rating and pace (0.5.1): structTargetFor within the range of the eight
 * exercises that have one; number series (the only set without a range) the target of the exercise, never below
 * SERIES_TARGET_FLOOR (no kind is easier).
 */
function setTarget(exercise: ExerciseId, rating: number, pace: number): number {
  const ranged = isLogicExerciseId(exercise) && exercise !== 'numseries' ? exercise : null;
  return ranged === null ? Math.max(SERIES_TARGET_FLOOR, targetDifficulty(rating)) : structTargetFor(rating, pace, EXERCISE_D_RANGE[ranged]);
}

/**
 * §7.5, sets: what the next set will ask against this one (0.5.1) — one number for the structure and the time: the target
 * of the set (setTarget) plus PACE_STEP_D per step of the pace (a step of the pace is that much D_eff: the time × 2^(−1/4)),
 * of the rating and the pace before the first block of the result and after its last (summaryJson). Harder when it rose by
 * 15 or more, easier when it fell by 15 or more, else the same, with no reason — at the floors, where neither moves, too;
 * less time with a structure 50 lower is the same. None for a block without them (number series of 0.3.0).
 */
function setDifficulty(s: Selection, verdict: Verdict | null): ExerciseOutcome['difficulty'] {
  const first = s.result[0]?.summary ?? null;
  const last = s.result.at(-1)?.summary ?? null;
  const [rb, ra, pb, pa] = [num(first, 'ratingBefore'), num(last, 'ratingAfter'), num(first, 'paceBefore'), num(last, 'paceAfter')];
  if (rb === null || ra === null || pb === null || pa === null) return null;
  const ask = (rating: number, pace: number): number => setTarget(s.exercise, rating, pace) + PACE_STEP_D * pace;
  const moved = ask(ra, pa) - ask(rb, pb);
  const change = moved >= TARGET_STEP - EPS ? 'harder' : moved <= -TARGET_STEP + EPS ? 'easier' : 'same';
  // A set's «сложнее» while worse speaks of the recent sets, never of today's count (U-R35): no tip is passed.
  return { change, reason: reasonOf(s, change, verdict, false, null) };
}

/**
 * §7.5: a main result's level change, lAfter of its last level-moving block minus lBefore of its first; the reason only
 * where the words and the verdict part and do not argue with the card's tip (U-R51). Long runs, boosted exercises and the
 * warm-up have none; a set's comes from its rating and pace (setDifficulty).
 */
function difficultyOf(s: Selection, verdict: Verdict | null, tip: TipRef | null): ExerciseOutcome['difficulty'] {
  if (s.identity === 'set') return setDifficulty(s, verdict);
  if (s.identity !== 'main') return null;
  const moving = s.result.filter((r) => movesLevel(r.row.flags));
  const first = moving[0];
  const last = moving.at(-1);
  if (first === undefined || last === undefined) return null;
  const delta = last.row.lAfter - first.row.lBefore;
  const change = delta >= LEVEL_STEP - EPS ? 'harder' : delta <= -LEVEL_STEP + EPS ? 'easier' : 'same';
  return { change, reason: reasonOf(s, change, verdict, heldByEvenness(last), tip) };
}

/** A sound that should have played and did not: a reaction block's audioPlayed, a memory card stored without its sound. */
const soundMissing = (r: Read): boolean => r.summary?.['audioPlayed'] === false || (r.params?.['sound'] === true && r.summary?.['sound'] === false);

/** Earlier results of the same exercise and identity in another variant, within the window of «обычно». */
function otherVariantBefore(s: Selection, history: ResultHistory, ref: number): boolean {
  const prefix = `${s.exercise}|${s.identity}|`;
  const own = historyKey(s);
  const start = ref - USUAL_DAYS * 86_400_000;
  for (const [key, entries] of history) {
    if (key === own || !key.startsWith(prefix)) continue;
    if (entries.some((e) => e.value !== null && instant(e.at) >= start && instant(e.at) < ref)) return true;
  }
  return false;
}

/** The flags of §7.7, in its order. */
function flagsOf(s: Selection, verdict: Verdict | null, history: ResultHistory | null, ref: number, warmup: WarmupToday | null): ResultFlag[] {
  const flags: ResultFlag[] = [];
  // Flag 1 «… и не засчитан» whenever nothing was counted and a part dropped frames (the other parts were interrupted):
  // flag 2 would say the slow part alone «в результат не вошла» on a card that has no number.
  const unreliable = s.result.filter((r) => has(r, 'timing_unreliable')).length;
  if (unreliable > 0 && s.counted.length === 0) flags.push({ id: 'unreliable_all' });
  else if (unreliable > 0) flags.push({ id: 'unreliable_some', n: unreliable });
  const interrupted = s.parts.filter((r) => has(r, 'discarded')).length;
  if (interrupted > 0) flags.push({ id: 'interrupted', n: interrupted });
  if (s.identity === 'boosted') flags.push({ id: 'boosted' });
  if (s.mix) flags.push({ id: 'mix' });
  if (s.identity === 'long_run') {
    const signals = countsOf(s.result)?.n;
    flags.push(signals === undefined ? { id: 'long_run' } : { id: 'long_run', n: signals });
  }
  if (warmup?.slower === true) flags.push({ id: 'slow_warmup' });
  if (s.parts.some((r) => has(r, 'fatigued'))) flags.push({ id: 'fatigue' });
  if (s.parts.some(soundMissing)) flags.push({ id: 'no_sound' });
  if (s.parts.some((r) => has(r, 'calibration'))) flags.push({ id: 'calibration' });
  if (verdict === 'first' && history !== null && otherVariantBefore(s, history, ref)) flags.push({ id: 'new_variant' });
  if (s.parts.some((r) => r.summary?.['readapt'] === true)) flags.push({ id: 'new_keys' });
  return flags;
}

const row = (id: DetailId, nums: readonly number[], textValue: string | null = null): DetailRef => ({ id, nums, text: textValue, at: null });

/** The labels of the two conditions and their cost, by module. */
const CONDITION_ROWS: Readonly<Record<keyof typeof COND_PAIRS, readonly [DetailId, DetailId, DetailId]>> = {
  stroop: ['stroop_same', 'stroop_diff', 'stroop_cost'],
  taskswitch: ['switch_same', 'switch_changed', 'switch_cost'],
  pomeh: ['noise_off', 'noise_on', 'noise_cost'],
};

/** «Цвет и слово совпадают: 520 мс» · «Не совпадают: 610 мс» · «Несовпадение замедляет на 90 мс» (conditionNumbers, U-R9). */
function conditionDetails(exercise: ExerciseId, blocks: readonly Read[]): DetailRef[] {
  if (!isCondModule(exercise)) return [];
  const [fastId, slowId, costId] = CONDITION_ROWS[exercise];
  const out: DetailRef[] = [];
  const { fast, slow, cost } = conditionNumbers(exercise, blocks);
  if (fast !== null) out.push(row(fastId, [fast]));
  if (slow !== null) out.push(row(slowId, [slow]));
  if (cost !== null) out.push(row(costId, [cost]));
  return out;
}

/** «Для сравнения: у половины людей …» (§7.6): when the old norm rule applies to a counted block. */
function normDetail(exercise: ExerciseId, blocks: readonly Read[]): DetailRef[] {
  if (exercise !== 'pzmr' && exercise !== 'szmr') return [];
  const id = exercise === 'pzmr' ? 'pzmrMean' : 'szmrMean';
  if (!blocks.some((r) => normSamples(r.row, 'training').some((n) => n.id === id))) return [];
  const cuts = NORMS[id].cuts;
  return [row('norm', [cuts[1].at, cuts[2].at])];
}

/** The label of the band the result played: the variant's band, or the load a boosted block played. */
function bandLabel(s: Selection): string | null {
  if (s.identity === 'main') {
    const first = s.variantBlocks[0];
    return first === undefined ? null : text(first.params, 'bandLabel');
  }
  const last = s.counted.at(-1);
  return last === undefined ? null : (text(last.params, 'loadBandLabel') ?? text(last.params, 'bandLabel'));
}

function reactionDetails(s: Selection): DetailRef[] {
  const out: DetailRef[] = [];
  const c = countsOf(s.counted);
  const kinds = isReactionModule(s.exercise) ? ERROR_KINDS[s.exercise] : [];
  if (c !== null) {
    out.push(row('signals', [c.n]), row('correct_presses', [successesOf(c), c.n]), row('early', [c.false_start]));
    if (kinds.includes('wrong')) out.push(row('wrong_key', [c.wrong]));
    if (kinds.includes('commission')) out.push(row('nogo_presses', [c.commission]));
    out.push(row('missed', [missedOf(c)]));
  }
  const meanTime = meanShown('speed_ms', s.counted.map((r) => num(r.summary, 'meanRt')));
  if (meanTime !== null) out.push(row('mean_time', [meanTime]));
  const stable = s.counted.filter((r) => field(r.summary, 'stability') !== null);
  if (stable.length > 0) out.push(row('evenness', [stable.some(heldByEvenness) ? 1 : 0]));
  const windows = values(s.result.map((r) => num(r.params, 'windowMs'))).map(whole);
  const [w0] = windows;
  const w1 = windows.at(-1);
  if (w0 !== undefined && w1 !== undefined) out.push(row('window', w0 === w1 ? [w0] : [w0, w1]));
  const label = bandLabel(s);
  if (label !== null) out.push(row('conditions', [], label));
  return [...out, ...conditionDetails(s.exercise, s.counted), ...normDetail(s.exercise, s.counted)];
}

/** «Перекос» of «Поймай момент»: the mean signed miss, 0 below 15 ms either way («Перекос: нет», the tip d_even). */
function biasDetail(blocks: readonly Read[]): DetailRef[] {
  const bias = biasOf(blocks);
  return bias === null ? [] : [row('rdo_bias', [Math.abs(bias) < BIAS_MS ? 0 : bias])];
}

/**
 * «Попал точно», «Рано», «Поздно» of «Поймай момент», on its main card and its long run alike (U-R24). «Рано» is every
 * press before the mark, early presses included (ruling U-R10): the three are the signals without the misses (no press
 * at all); tip d_early names the early presses only, never more than this row.
 */
function rdoCountRows(c: Counts): DetailRef[] {
  return [row('rdo_hits', [c.hit, c.n]), row('rdo_early', [c.early + c.false_start]), row('rdo_late', [c.timing_late])];
}

function rdoDetails(s: Selection): DetailRef[] {
  const out: DetailRef[] = [];
  const c = countsOf(s.counted);
  if (c !== null) out.push(...rdoCountRows(c));
  out.push(...biasDetail(s.counted));
  const tolerance = num(s.counted.at(-1)?.params ?? null, 'toleranceMs');
  if (tolerance !== null) out.push(row('rdo_tolerance', [whole(tolerance)]));
  return out;
}

/** «Время на таблицу»: the limit of the last block of the kind the number needs (else of the last counted block). */
function tableLimit(s: Selection, keyBlocks: readonly Read[]): DetailRef[] {
  const last = keyBlocks.at(-1) ?? s.counted.at(-1);
  const ms = num(last?.params ?? null, 'timeLimitMs');
  return ms === null ? [] : [row('table_limit', [seconds(ms)])];
}

function gorbovDetails(s: Selection): DetailRef[] {
  const taskTime = (task: string): number | null => medianShown('table_s', s.counted.filter((r) => gorbovTask(r) === task).map(tableTime));
  const out: DetailRef[] = [];
  const black = taskTime('black_up');
  const red = taskTime('red_down');
  if (black !== null) out.push(row('gorbov_black', [black]));
  if (red !== null) out.push(row('gorbov_red', [red]));
  if (s.value !== null) out.push(row('gorbov_alternate', [s.value]));
  out.push(row('extra_clicks', [extraClicks(s.counted)]));
  return [...out, ...tableLimit(s, s.counted.filter((r) => gorbovTask(r) === 'alternate'))];
}

function schulteDetails(s: Selection): DetailRef[] {
  return [
    row('tables', [s.counted.length]),
    row('unfinished_tables', [s.counted.filter((r) => tableTime(r) === null).length]),
    row('extra_clicks', [extraClicks(s.counted)]),
    ...tableLimit(s, s.variantBlocks),
  ];
}

/** The modes of «Память» in the order of §7.6 (the card of 0.2.0 last). */
const MEMORY_MODES = ['digits', 'positions', 'card3x3', 'letters', 'card'] as const;

function memoryDetails(s: Selection): DetailRef[] {
  const out: DetailRef[] = [];
  const rows = exactRows(s.counted);
  if (rows !== null) out.push(row('memory_exact_rows', [rows.exact, rows.rows]));
  for (const mode of MEMORY_MODES) {
    const percent = meanShown('memory_percent', s.counted.filter((r) => memoryMode(r) === mode).map((r) => memoryShare(r)).map((x) => (x === null ? null : 100 * x)));
    if (percent !== null) out.push(row('memory_mode', [percent], mode));
  }
  const length = num(s.counted.at(-1)?.summary ?? null, 'length');
  if (length !== null) out.push(row('memory_length', [length]));
  return out;
}

/** The limits of a set block: `limits` of 0.4.0, `itemLimitsMs` of a number-series block of 0.3.0 (§10.3). */
const limitsOf = (r: Read): readonly unknown[] => list(r.params, 'limits') ?? list(r.params, 'itemLimitsMs') ?? [];

/** «Верно», «Не успел», «Пропустил», the mean time, the longest limit, then «{вид}: c из n» per kind in the order met (§7.6). */
function setDetails(s: Selection): DetailRef[] {
  if (s.value === null || s.of === null) return [];
  const tasks = setTasks(s.counted);
  const out = [
    row('set_correct', [s.value, s.of]),
    row('set_timeouts', [tasks.filter((it) => it.timeout).length]),
    row('set_skipped', [tasks.filter((it) => it.skipped).length]),
  ];
  const meanMs = values(tasks.map((it) => it.timeMs));
  if (meanMs.length > 0) out.push(row('set_mean_time', [seconds(mean(meanMs))]));
  const limits = values(s.counted.flatMap((r) => limitsOf(r).map((x) => (typeof x === 'number' ? x : null))));
  if (limits.length > 0) out.push(row('set_limit', [seconds(Math.max(...limits))]));
  for (const k of setKinds(s.exercise, tasks)) out.push(row('set_kind', [k.correct, k.n], k.pattern));
  return out;
}

/** «Как решать» (§7.6): the lesson of the kind a tip by rule 2 names, when the kind has one. */
function lessonDetail(tip: TipRef | null): DetailRef[] {
  if (tip?.id !== 's_pattern' || tip.pattern === undefined) return [];
  const lesson = definitionOf(tip.pattern)?.lesson ?? null;
  return lesson === null ? [] : [row('set_lesson', [], lesson)];
}

/**
 * The wrong tasks of a set in their order (§7.3): the number each was shown at on the set screen (its own `number`; a
 * result without one, its place in the list), the given answer and the reason («wrong» without one).
 */
function mistakesOf(items: readonly SetItemResult[]): Mistake[] {
  return items.flatMap((r, i): Mistake[] => (r.correct ? [] : [{ number: r.number ?? i + 1, task: r.item.task, given: r.answer.given, reason: r.answer.reason ?? 'wrong' }]));
}

/**
 * A long run: its signals and the thirds; a reaction long run its errors and early presses from `testFormat`. «Поймай
 * момент» shows the rows of its main card instead — «Попал точно», «Рано», «Поздно» from the practice-free counts, no
 * «Ошибок» (U-R24) — and «Перекос», which its tips speak of (U-R23).
 */
function runDetails(s: Selection): DetailRef[] {
  const out: DetailRef[] = [];
  const c = countsOf(s.counted);
  const rdo = s.exercise === 'rdo';
  if (c !== null) out.push(row('run_signals', [c.n]), ...(rdo ? rdoCountRows(c) : []));
  const runs = s.counted.flatMap((r) => {
    const m = readTestFormat(r.row.summaryJson);
    return m === null ? [] : [m];
  });
  const [first] = runs;
  if (first !== undefined) {
    if (!rdo) out.push(row('run_errors', [sum(runs.map((m) => m.errors))]), row('run_early', [sum(runs.map((m) => m.falseStarts))]));
    const [a, b, c3] = first.thirds;
    if (a !== null && b !== null && c3 !== null) out.push(row('run_thirds', [whole(a), whole(b), whole(c3)]));
  }
  return rdo ? [...out, ...biasDetail(s.counted)] : out;
}

/** The rows of the exercise itself: none when nothing was counted (no rows of zeros on a card without a number). */
function ownDetails(s: Selection): DetailRef[] {
  if (s.counted.length === 0) return [];
  if (s.identity === 'long_run') return runDetails(s);
  switch (s.kind) {
    case 'set_correct':
      return setDetails(s);
    case 'miss_ms':
      return rdoDetails(s);
    case 'table_s':
      return s.exercise === 'gorbov' ? gorbovDetails(s) : schulteDetails(s);
    case 'memory_percent':
      return memoryDetails(s);
    case 'speed_ms':
      return reactionDetails(s);
  }
}

/**
 * «Лучший результат» of the variant: the earlier results and this one; a set by its share. The earliest of equal ones;
 * none when the history could not be read, nothing was counted, or nothing has a number.
 */
function bestDetail(s: Selection, history: ResultHistory | null, ref: number, refIso: string): DetailRef[] {
  // A card with nothing counted has no number, and no best to set it against (ruling U-R23).
  if (history === null || Number.isNaN(ref) || s.counted.length === 0) return [];
  const earlier = (history.get(historyKey(s)) ?? []).filter((e) => readableBefore(e.at, ref));
  const candidates = [...earlier, ...(s.value === null ? [] : [{ at: refIso, value: s.value, of: s.of }])];
  const score = (e: { value: number | null; of: number | null }): number | null => {
    if (e.value === null) return null;
    if (s.kind !== 'set_correct') return higherIsBetter(s.kind) ? e.value : -e.value;
    return e.of === null || e.of <= 0 ? null : e.value / e.of;
  };
  let best: { at: string; value: number; of: number | null; score: number } | null = null;
  for (const e of candidates) {
    const x = score(e);
    if (x !== null && e.value !== null && (best === null || x > best.score)) best = { at: e.at, value: e.value, of: e.of, score: x };
  }
  if (best === null) return [];
  const nums = s.kind === 'set_correct' && best.of !== null ? [best.value, best.of] : [best.value];
  return [{ id: 'best', nums, text: null, at: best.at }];
}

function warmupDetails(warmup: WarmupToday | null): DetailRef[] {
  if (warmup === null) return [];
  const pair = (x: number, usual: number | null): number[] => (usual === null ? [whole(x)] : [whole(x), whole(usual)]);
  const out = [row('warmup_today', pair(warmup.ms, warmup.usualMs))];
  if (warmup.spreadMs !== null) out.push(row('warmup_spread', pair(warmup.spreadMs, warmup.usualSpreadMs)));
  return out;
}

// ---------- the outcome ----------

/**
 * The result of one segment (its blocks, just stored) against the history (null: it could not be read — no «обычно», no
 * verdict). «Обычно» takes the results that began before this one, so the history may already hold the segment's own
 * blocks; the reference is the segment's first block (`now` when its date cannot be read). `items`: the scored tasks of a
 * set, for its mistakes — [] for any other result (every number comes from the stored blocks, as on Home and in
 * «Результаты»); `planned`: the parts the segment was to play («Сыграно частей»); `warmup`: today's warm-up, for the
 * first exercise after it.
 */
export function exerciseOutcome(i: {
  blocks: readonly BlockRow[];
  items: readonly SetItemResult[];
  history: ResultHistory | null;
  now: Date;
  planned?: number | null;
  warmup?: WarmupToday | null;
}): ExerciseOutcome {
  const segments = segmentsOf(inTimeOrder(i.blocks));
  const [segment] = segments;
  if (segment === undefined || segments.length > 1) {
    throw new RangeError(`exerciseOutcome: the blocks of one segment, got ${String(segments.length)} segments`);
  }
  const s = select(segment);
  // Without any readable date the reference stays unreadable: no «обычно», no best, never a throw.
  const fallback = Number.isNaN(i.now.getTime()) ? s.at : i.now.toISOString();
  const refIso = Number.isNaN(Date.parse(s.at)) ? fallback : s.at;
  const ref = Date.parse(refIso);
  const history = i.history;

  let usual: number | null = null;
  if (history !== null && (s.value !== null || s.unfinished)) {
    const entries = history.get(historyKey(s)) ?? [];
    if (s.kind === 'set_correct') {
      const shares = entries.map((e) => ({ at: e.at, value: e.value === null || e.of === null || e.of <= 0 ? null : e.value / e.of }));
      const share = usualOf(shares, refIso);
      usual = share === null || s.of === null ? null : whole(share * s.of);
    } else {
      const u = usualOf(entries, refIso);
      usual = u === null ? null : shownValue(s.kind, u);
    }
  }

  let verdict: Verdict | null = null;
  if (history !== null && s.unfinished) verdict = usual === null ? 'first' : 'worse';
  else if (history !== null && s.value !== null) verdict = verdictOf(s.kind, s.value, usual, s.of ?? undefined);

  const planned = i.planned ?? null;
  const warmup = i.warmup ?? null;
  const parts = s.parts.length;
  const tip = tipOf(s, verdict);
  return {
    exercise: s.exercise,
    identity: s.identity,
    variant: s.variant,
    world: s.identity === 'set' ? 'paper' : 'device',
    key: s.value === null ? null : { value: s.value, unit: UNITS[s.kind], of: s.of },
    unfinished: s.unfinished,
    usual,
    verdict,
    tip,
    difficulty: difficultyOf(s, verdict, tip),
    flags: flagsOf(s, verdict, history, ref, warmup),
    details: [
      ...ownDetails(s),
      ...bestDetail(s, history, ref, refIso),
      ...lessonDetail(tip),
      ...warmupDetails(warmup),
      ...(planned !== null && parts < planned ? [row('parts_played', [parts, planned])] : []),
    ],
    mistakes: s.identity === 'set' ? mistakesOf(i.items) : [],
    parts,
  };
}

/**
 * The results of the given sessions by the same function as the card (for Home and «Результаты»): one per segment, in
 * the order asked and then of the blocks (sorted by time here), against the history of every block before it. The
 * warm-up has no card, and a session that does not count (isCountedSession: training, free, logic) has no results.
 * Without `planned` and the warm-up the detail rows on them are left out; the numbers and verdicts are those the card
 * showed; a set has no mistakes here (they need the scored tasks). `now`: the reference for a block whose date cannot
 * be read (default: the session's own start).
 */
export function sessionOutcomes(
  blocks: readonly BlockRow[],
  sessions: readonly SessionRow[],
  sessionIds: readonly string[],
  now?: Date,
): ExerciseOutcome[] {
  const history = buildResultHistory(blocks, sessions);
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const out: ExerciseOutcome[] = [];
  for (const id of sessionIds) {
    const session = byId.get(id);
    if (session === undefined || !isCountedSession(session.kind)) continue;
    const reference = now ?? new Date(session.startedAt);
    for (const [index, segment] of segmentsOf(inTimeOrder(blocks.filter((b) => b.sessionId === id))).entries()) {
      const first = segment[0] as BlockRow;
      if (!isExercise(first.module) || classIn(segment, session.kind, index) === 'warmup') continue;
      out.push(exerciseOutcome({ blocks: segment, items: [], history, now: reference }));
    }
  }
  return out;
}

/** The numbers of one stored part for the line of the rest screen (§7.8). */
export function restPart(block: BlockRow): RestPart {
  const r = readBlock(block);
  const none: RestPart = { penaltyErrors: 0, missed: 0, tableUnfinished: false, extraClicks: null, memoryPercent: null, clean: false };
  if (has(r, 'discarded')) return none;
  switch (block.module) {
    case 'gorbov':
    case 'schulte': {
      const extra = num(r.summary, 'errors') ?? 0;
      const finished = tableTime(r) !== null;
      return { ...none, tableUnfinished: !finished, extraClicks: extra, clean: finished && extra === 0 };
    }
    case 'memory': {
      const share = memoryShare(r);
      return { ...none, memoryPercent: share === null ? null : whole(100 * share), clean: share === 1 };
    }
    case 'numseries': {
      const correct = num(r.summary, 'correct');
      return { ...none, clean: correct !== null && correct === num(r.summary, 'total') };
    }
    default: {
      const c = countsOf([r]);
      if (c === null) return none;
      return { ...none, penaltyErrors: c.wrong + c.false_start + c.commission, missed: missedOf(c), clean: c.n > 0 && successesOf(c) === c.n };
    }
  }
}
