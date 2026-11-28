import type { ExerciseState } from '../engine/deriveLogic';
import type { Rating } from '../engine/elo';
import type { ModuleState } from '../engine/planner';
import { isModuleId, patternOwner, type BlockModuleId, type LogicExerciseId, type ModuleId, type SeriesRatingKey } from '../engine/types';
import type {
  BlockLevelRow,
  BlockRow,
  DiagnosticRow,
  ExerciseStateRow,
  LogicItemRow,
  LogRow,
  SessionRow,
  Settings,
  TrialRow,
  WellbeingRow,
} from './rows';

/** History tables whose ids a restore compares with the file (merge by id). */
export type HistoryTable = 'sessions' | 'blocks' | 'diagnostics' | 'wellbeing';

/**
 * Local store (§8.1). History rows are append-only: inserting an existing id rejects.
 * Lists are ordered by the documented key, ties in insertion order. Returned values are
 * copies: mutating them never changes what is stored.
 * The single-row inserts (createSession, addDiagnostic, addWellbeing) are batches of one (W2-R13).
 */
export interface Repository {
  /** addSessions([s]). */
  createSession(s: SessionRow): Promise<void>;
  /** One transaction; rejects and writes nothing when an id is already stored or repeats in the batch. */
  addSessions(rows: readonly SessionRow[]): Promise<void>;
  /** Sets endedAt; an unknown id is a no-op. */
  finishSession(id: string, endedAt: string): Promise<void>;
  /**
   * One transaction: the block, its trials and logic items are all stored or none is.
   * Rejects when the session is unknown, an id already exists, or the payload fails assertBlockPayload (`o` is passed on).
   */
  addBlock(b: BlockRow, trials: readonly TrialRow[], items: readonly LogicItemRow[], o?: BlockPayloadOptions): Promise<void>;
  /** Whether a block with this id is stored (an addBlock retry after a lost reply checks it first, M8). */
  hasBlock(id: string): Promise<boolean>;
  /** addDiagnostics([d]): rejects when the session is unknown. */
  addDiagnostic(d: DiagnosticRow): Promise<void>;
  /** One transaction; rejects and writes nothing when an id is already stored or repeats, or a session is unknown. */
  addDiagnostics(rows: readonly DiagnosticRow[]): Promise<void>;
  /** addWellbeingRows([w]). */
  addWellbeing(w: WellbeingRow): Promise<void>;
  /** One transaction; rejects and writes nothing when an id is already stored or repeats in the batch. */
  addWellbeingRows(rows: readonly WellbeingRow[]): Promise<void>;
  /** Every stored id of a history table. */
  listIds(table: HistoryTable): Promise<Set<string>>;
  /** By startedAt. */
  listSessions(): Promise<SessionRow[]>;
  /** By startedAt. */
  listBlocks(): Promise<BlockRow[]>;
  /** Light rows of one module's blocks for deriveModuleStates (R26), by startedAt (ties: insertion); params: band and window only. */
  listBlockLevels(module: BlockModuleId): Promise<BlockLevelRow[]>;
  /** Trials of one block by idx. */
  listTrials(blockId: string): Promise<TrialRow[]>;
  /** Every trial in one query (export, R20): by their block's startedAt (ties: block insertion), then idx. */
  listAllTrials(): Promise<TrialRow[]>;
  /** By at. */
  listLogicItems(): Promise<LogicItemRow[]>;
  /**
   * By at (ties: insertion), never by number: after a restore a local №1 can be newer than the restored №1…№k,
   * and the baseline, the latest diagnostic and the due date are read from this order (W2-R33).
   */
  listDiagnostics(): Promise<DiagnosticRow[]>;
  /** By date. */
  listWellbeing(): Promise<WellbeingRow[]>;
  /** Cache (rebuildable from history): every module, defaults where nothing was saved. */
  getModuleStates(): Promise<Record<ModuleId, ModuleState>>;
  saveModuleState(s: ModuleState): Promise<void>;
  /** Cache (rebuildable from history): only the series keys (families, s_replace) that have a saved rating. */
  getRatings(): Promise<Map<SeriesRatingKey, Rating>>;
  /** Replaces the whole ratings cache with the given map (keys not in it are dropped). */
  saveRatings(r: ReadonlyMap<SeriesRatingKey, Rating>): Promise<void>;
  /** Cache (rebuildable from history, spec §10.4): the nine exercises, defaultExerciseState where nothing was saved. */
  getExerciseStates(): Promise<Record<LogicExerciseId, ExerciseState>>;
  /** Replaces the whole cache: one row per exercise, each stored under its key. */
  saveExerciseStates(s: Readonly<Record<LogicExerciseId, ExerciseState>>): Promise<void>;
  /** Defaults: DEFAULT_SETTINGS, every list a fresh copy. */
  getSettings(): Promise<Settings>;
  /** Writes only the given keys. */
  saveSettings(p: Partial<Settings>): Promise<void>;
  /** Settings keys saved at least once (getSettings fills the others with defaults). */
  storedSettingKeys(): Promise<Set<keyof Settings>>;
  /** Keeps the newest LOG_LIMIT entries (by insertion). Rejects an id already in the log. */
  appendLog(e: LogRow): Promise<void>;
  /** Newest first, at most `limit` entries. */
  listLog(limit: number): Promise<LogRow[]>;
}

export const LOG_LIMIT = 500;

const defaults: Settings = {
  layout: 'keyboard',
  testDate: null,
  lastSelfCheckJson: null,
  stressVolume: 60,
  layoutRotation: true,
  theme: 'light',
  lessonsSeen: [],
  flaggedItems: [],
  mockPostponedOn: null,
  checkPostponedOn: null,
};
Object.freeze(defaults.lessonsSeen);
Object.freeze(defaults.flaggedItems);

/** Frozen, lists included; getSettings starts from a copy (defaultSettings). */
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze(defaults);

export const SETTINGS_KEYS: readonly (keyof Settings)[] = [
  'layout',
  'testDate',
  'lastSelfCheckJson',
  'stressVolume',
  'layoutRotation',
  'theme',
  'lessonsSeen',
  'flaggedItems',
  'mockPostponedOn',
  'checkPostponedOn',
];

/** A deep copy of DEFAULT_SETTINGS: getSettings starts from it. */
export function defaultSettings(): Settings {
  return structuredClone(DEFAULT_SETTINGS);
}

/** The row of one exercise's state, stored under its key `exercise` (saveExerciseStates); the window is a copy. */
export function exerciseStateRow(exercise: LogicExerciseId, s: ExerciseState): ExerciseStateRow {
  return { exercise, rating: s.rating, n: s.n, pace: s.pace, paceWindow: [...s.paceWindow], lastTrainedAt: s.lastTrainedAt, sets: s.sets };
}

/** answerText and givenText at most (spec §10.3), in UTF-16 code units: every character an answer is written with is one. */
export const ANSWER_TEXT_MAX = 64;
export const GIVEN_TEXT_MAX = 32;

const REVIEW_STAGES: readonly unknown[] = [1, 2, 3, null];

function assertFinite(what: string, fields: Record<string, number | null>): void {
  for (const [name, v] of Object.entries(fields)) {
    if (v !== null && !Number.isFinite(v)) throw new Error(`${what}: ${name} is not a finite number (${String(v)})`);
  }
}

function assertTextLength(item: string, name: string, text: string | null, max: number): void {
  if (text !== null && text.length > max) throw new Error(`logic item ${item}: ${name} is longer than ${String(max)} characters`);
}

/** How a block is written: `restored` — it comes from a restored file (importBundle). */
export interface BlockPayloadOptions {
  restored?: boolean;
}

/**
 * Trials and logic items must belong to the block they are saved with, and every number must be
 * finite (R23): NaN/Infinity would reach SQLite as JSON null through the Tauri bridge. A per-item
 * time limit must also be positive: rating rebuilds take log2(40000 / limit) of it (R36). An item's
 * review stage is 1, 2, 3 or null, its answer text at most 64 characters and its given text 32 (spec §10.3).
 * A block of one of the eight new exercises of «Счёт и логика» holds only that exercise's kinds (U-R34): the app never
 * writes another. «Как на тесте» and the eleven modules of 0.3.0 (number series among them) are not checked, nor is a
 * restored block: a file with such a row is restored as it is, and the cache rebuild skips the row.
 */
export function assertBlockPayload(b: BlockRow, trials: readonly TrialRow[], items: readonly LogicItemRow[], o: BlockPayloadOptions = {}): void {
  const own = b.module !== 'mock' && !isModuleId(b.module) && o.restored !== true ? b.module : null;
  assertFinite(`block ${b.id}`, { score: b.score, lBefore: b.lBefore, lAfter: b.lAfter });
  for (const t of trials) {
    if (t.blockId !== b.id) throw new Error(`trial ${t.id} belongs to block ${t.blockId}, not ${b.id}`);
    assertFinite(`trial ${t.id}`, { idx: t.idx, onsetTs: t.onsetTs, responseTs: t.responseTs, rtMs: t.rtMs });
  }
  for (const i of items) {
    if (i.blockId !== b.id) throw new Error(`logic item ${i.id} belongs to block ${i.blockId}, not ${b.id}`);
    if (own !== null && patternOwner(i.family) !== own) throw new Error(`logic item ${i.id}: ${i.family} is not a kind of ${own}`);
    assertFinite(`logic item ${i.id}`, {
      seed: i.seed,
      difficulty: i.difficulty,
      answer: i.answer,
      given: i.given,
      timeMs: i.timeMs,
      timeLimitMs: i.timeLimitMs,
      dEff: i.dEff,
    });
    if (i.timeLimitMs !== null && i.timeLimitMs <= 0) {
      throw new Error(`logic item ${i.id}: timeLimitMs is not positive (${String(i.timeLimitMs)})`);
    }
    if (!REVIEW_STAGES.includes(i.reviewStage)) throw new Error(`logic item ${i.id}: reviewStage is not 1, 2, 3 or null (${String(i.reviewStage)})`);
    assertTextLength(i.id, 'answerText', i.answerText, ANSWER_TEXT_MAX);
    assertTextLength(i.id, 'givenText', i.givenText, GIVEN_TEXT_MAX);
  }
}
