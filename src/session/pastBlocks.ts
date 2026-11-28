import type { BlockRow } from '../data/rows';
import { localDayIso } from '../engine/dates';
import type { FormDay } from '../engine/dayForm';
import { isCountedSession, storedBand } from '../engine/derive';
import type { TestFormatId } from '../engine/planner';
import type { BlockFlag, LayoutId, ReactionModuleId, SessionKind } from '../engine/types';
import { FLOOR_HITS } from '../engine/windowFloor';
import { isMemoryMode, type MemoryMode, type StoredMemoryMode } from '../modules/memory/params';
import { bandIndex } from '../modules/reaction/common';
import { pzmr } from '../modules/reaction/pzmr';
import { memoryModeOf, parseObject } from './blockHistory';
import { readTestFormat, type TestFormatMetrics } from './testFormat';

/**
 * The block history the controller read at start (assessment О11, with the same listBlocks + listSessions as the
 * assessment history), plus every block of the session once it is stored. Rows may be old or imported: whatever is
 * read from their JSON is read defensively.
 */
export interface PastBlocks {
  /** In listBlocks order (by startedAt), then the blocks of this session as they are stored. */
  blocks: BlockRow[];
  /** Session id → kind, for every block above. */
  kinds: Map<string, SessionKind>;
}

/** The blocks of known sessions; a block of an unknown session is left out (as in buildBlockHistory). */
export function pastBlocks(blocks: readonly BlockRow[], sessions: readonly { id: string; kind: SessionKind }[]): PastBlocks {
  const past: PastBlocks = { blocks: [], kinds: new Map(sessions.map((s) => [s.id, s.kind])) };
  for (const row of blocks) if (past.kinds.has(row.sessionId)) past.blocks.push(row);
  return past;
}

/** A block of this session, once it is stored. */
export function appendPast(past: PastBlocks, row: BlockRow, kind: SessionKind): void {
  past.kinds.set(row.sessionId, kind);
  past.blocks.push(row);
}

/**
 * The history as it will be once `row` is stored, `past` left as it is: what the block about to be stored changes for
 * the next block (its window floor, T-R50) is told in its summary before the commit.
 */
export function withBlock(past: PastBlocks, row: BlockRow, kind: SessionKind): PastBlocks {
  const next: PastBlocks = { blocks: [...past.blocks], kinds: new Map(past.kinds) };
  appendPast(next, row, kind);
  return next;
}

/** summaryJson.cleanHitRts (the clean hit RTs of a reaction block, F5); null when absent or damaged. */
export function readCleanHits(summaryJson: string): number[] | null {
  const rts = parseObject(summaryJson)?.['cleanHitRts'];
  if (!Array.isArray(rts)) return null;
  const values: unknown[] = rts;
  return values.every((x): x is number => typeof x === 'number' && Number.isFinite(x)) ? values : null;
}

/** The local day of a stored date; null when it cannot be read. */
function localDay(iso: string): string | null {
  try {
    return localDayIso(iso);
  } catch {
    return null;
  }
}

/**
 * The warm-up blocks of training and free sessions for «Форма дня» (F5): one FormDay per block, by its local day and
 * the ПЗМР band of lBefore (⌊lBefore/4⌋ up to the ladder's last band, Р15), with its cleanHitRts. Blocks without
 * readable RTs or a readable date are left out.
 */
export function warmupDays(past: PastBlocks): FormDay[] {
  const days: FormDay[] = [];
  for (const row of past.blocks) {
    const kind = past.kinds.get(row.sessionId);
    if (!row.flags.includes('warmup') || kind === undefined || !isCountedSession(kind)) continue;
    const rts = readCleanHits(row.summaryJson);
    const day = localDay(row.startedAt);
    if (rts !== null && day !== null) days.push({ day, band: bandIndex(pzmr, row.lBefore), rts });
  }
  return days;
}

/** A stored test-format run: when it started, its metrics and whether it dropped frames (flag timing_unreliable). */
export interface StoredRun {
  at: string;
  metrics: TestFormatMetrics;
  unreliable: boolean;
}

/**
 * The stored runs of a format (F4), in block order (by startedAt): blocks of training and free sessions with the
 * flag test_format and a readable summaryJson.testFormat; a damaged one is left out, and so is a run counted as 0
 * after Esc (F11: it has no metrics, and it is never a best, T-R10). The planner counts that one (homeModel), and a
 * run with dropped frames too: it is here, marked `unreliable`.
 */
export function testFormatRunsAt(past: PastBlocks, module: TestFormatId): StoredRun[] {
  return past.blocks.flatMap((row) => {
    const kind = past.kinds.get(row.sessionId);
    if (row.module !== module || !row.flags.includes('test_format') || row.flags.includes('discarded')) return [];
    if (kind === undefined || !isCountedSession(kind)) return [];
    const metrics = readTestFormat(row.summaryJson);
    return metrics === null ? [] : [{ at: row.startedAt, metrics, unreliable: row.flags.includes('timing_unreliable') }];
  });
}

/**
 * The metrics of the stored runs of a format that are a source of its personal best (testFormatRunsAt): a run with
 * dropped frames measured times that may be off, and is no best (T-R78).
 */
export function testFormatRuns(past: PastBlocks, module: TestFormatId): TestFormatMetrics[] {
  return testFormatRunsAt(past, module).flatMap((r) => (r.unreliable ? [] : [r.metrics]));
}

/**
 * What the hands and eyes of a reaction segment get used to (F9): its key mapping (null: canonical, Р26), the layout it
 * played and the Go/No-Go colour swap (false in the other modules).
 */
export interface SegmentSetup {
  mapping: number[] | null;
  layout: LayoutId;
  swapped: boolean;
}

const LAYOUTS: readonly string[] = ['keyboard', 'pult', 'mouse'] satisfies readonly LayoutId[];

const isLayout = (v: unknown): v is LayoutId => typeof v === 'string' && LAYOUTS.includes(v);

/** A key number: a whole number from 0. */
const isKeyNumber = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/**
 * The setup a reaction block's paramsJson records (F9): `layout`, `mapping` (a list of key numbers; anything else reads
 * as canonical, null) and `swapped === true`. null without a known layout: a row from before F9, or a damaged one.
 */
export function setupOf(paramsJson: string): SegmentSetup | null {
  const params = parseObject(paramsJson);
  const layout = params?.['layout'];
  if (params === null || !isLayout(layout)) return null;
  const mapping: unknown = params['mapping'];
  return {
    mapping: Array.isArray(mapping) && mapping.every(isKeyNumber) ? mapping : null,
    layout,
    swapped: params['swapped'] === true,
  };
}

/** Two setups are the same when their layouts, their swaps and every key of their mappings are. */
export function sameSetup(a: SegmentSetup, b: SegmentSetup): boolean {
  const sameMapping =
    a.mapping === null || b.mapping === null
      ? a.mapping === b.mapping
      : a.mapping.length === b.mapping.length && a.mapping.every((k, c) => k === b.mapping?.[c]);
  return sameMapping && a.layout === b.layout && a.swapped === b.swapped;
}

/** Blocks that say nothing of the last segment's setup (Р26): a run and a warm-up play the canonical one, a counted Esc little. */
const NOT_SETUP_FLAGS: readonly BlockFlag[] = ['test_format', 'discarded', 'warmup'];

/**
 * The setup of the module's last segment (Р26): that of its latest block of a training or free session without
 * NOT_SETUP_FLAGS whose paramsJson names a layout (an overload block counts: it plays the segment's mapping); null
 * without one. The first level-moving block of a segment whose setup differs is marked readapt (F9).
 */
export function lastSetup(past: PastBlocks, module: ReactionModuleId): SegmentSetup | null {
  for (let i = past.blocks.length - 1; i >= 0; i--) {
    const row = past.blocks[i] as BlockRow;
    if (row.module !== module || row.flags.some((f) => NOT_SETUP_FLAGS.includes(f))) continue;
    const kind = past.kinds.get(row.sessionId);
    if (kind === undefined || !isCountedSession(kind)) continue;
    const setup = setupOf(row.paramsJson);
    if (setup !== null) return setup;
  }
  return null;
}

/**
 * РДО blocks that take no step of the speed cycle (T-R61): a test-format run plays 3000 ms (F4), and a block counted as
 * 0 after Esc did not play its speed through (F11), so the next block plays that speed again.
 */
const NOT_CYCLE_FLAGS: readonly BlockFlag[] = ['test_format', 'discarded'];

/**
 * How far the РДО speed cycle has gone (T-R61): the РДО blocks of training and free sessions without NOT_CYCLE_FLAGS.
 * Overload blocks count: one of a mix or a finisher plays the next speed of the cycle at its raised tolerance. A
 * diagnostic is not a counted session. The next training or free block plays rdoCyclePeriod of this count.
 */
export function rdoCycleCount(past: PastBlocks): number {
  let count = 0;
  for (const row of past.blocks) {
    if (row.module !== 'rdo' || row.flags.some((f) => NOT_CYCLE_FLAGS.includes(f))) continue;
    const kind = past.kinds.get(row.sessionId);
    if (kind !== undefined && isCountedSession(kind)) count++;
  }
  return count;
}

/**
 * Blocks whose hits never feed the window floor (F3, Справочник): overload blocks play another band's load, a
 * timing_unreliable block measured nothing, a test-format run plays the frozen diagnostic parameters, not a
 * training band (F4), and a block counted as 0 after Esc stores no hits (F11, T-R4). Warm-up, fatigued and
 * calibration blocks do feed it.
 */
const NOT_FLOOR_FLAGS: readonly BlockFlag[] = ['overload', 'timing_unreliable', 'test_format', 'discarded'];

/** The load band a block played (paramsJson.band, a whole number from 0) and its clean hits; null: either is unreadable. */
interface BandHits {
  band: number;
  rts: readonly number[];
}

/** Rows are never changed once stored: each is read once (the floor is asked for before every block). */
const bandHitsRead = new WeakMap<BlockRow, BandHits | null>();

function bandHitsOf(row: BlockRow): BandHits | null {
  const known = bandHitsRead.get(row);
  if (known !== undefined) return known;
  const band = storedBand(row.paramsJson);
  const rts = readCleanHits(row.summaryJson);
  const read = band !== null && rts !== null ? { band, rts } : null;
  bandHitsRead.set(row, read);
  return read;
}

/**
 * The clean hits of `module` per load band, the source of the window floor (F3, Справочник): blocks of training and
 * free sessions with a numeric paramsJson.band and readable cleanHitRts, without NOT_FLOOR_FLAGS; in block order (by
 * startedAt), within a block in trial order. Only the last FLOOR_HITS of a band are kept: all the floor reads.
 */
export function cleanHitsByBand(past: PastBlocks, module: ReactionModuleId): Map<number, number[]> {
  // From the latest block back, until a band has FLOOR_HITS.
  const chunks = new Map<number, Array<readonly number[]>>();
  const counts = new Map<number, number>();
  for (let i = past.blocks.length - 1; i >= 0; i--) {
    const row = past.blocks[i] as BlockRow;
    if (row.module !== module || row.flags.some((f) => NOT_FLOOR_FLAGS.includes(f))) continue;
    const kind = past.kinds.get(row.sessionId);
    if (kind === undefined || !isCountedSession(kind)) continue;
    const hits = bandHitsOf(row);
    if (hits === null) continue;
    const have = counts.get(hits.band) ?? 0;
    if (have >= FLOOR_HITS) continue;
    counts.set(hits.band, have + hits.rts.length);
    const list = chunks.get(hits.band);
    if (list === undefined) chunks.set(hits.band, [hits.rts]);
    else list.push(hits.rts);
  }
  return new Map([...chunks].map(([band, list]) => [band, list.reverse().flat().slice(-FLOOR_HITS)]));
}

/**
 * Whether the history has a memory block of `mode` (F13): the strategy lesson comes before the first 3×3 card only. A block
 * of any session counts, one counted as 0 after Esc too: its card was shown.
 */
export function hasPlayedMode(past: PastBlocks, mode: StoredMemoryMode): boolean {
  return past.blocks.some((row) => row.module === 'memory' && memoryModeOf(row) === mode);
}

/**
 * The memory mode played last in a training or free session (U-R27), from the latest memory block back: a block counted
 * as 0 after Esc played its mode too; a diagnostic is not a counted session; the card of 0.2.0 is no mode of the cycle
 * (Р27). null: none. The next memory segment starts at the mode after it (nextMemoryMode).
 */
export function lastMemoryMode(past: PastBlocks): MemoryMode | null {
  for (let i = past.blocks.length - 1; i >= 0; i--) {
    const row = past.blocks[i] as BlockRow;
    if (row.module !== 'memory') continue;
    const kind = past.kinds.get(row.sessionId);
    const mode = memoryModeOf(row);
    if (kind !== undefined && isCountedSession(kind) && mode !== null && isMemoryMode(mode)) return mode;
  }
  return null;
}
