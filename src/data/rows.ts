import type { BlockFlag, BlockModuleId, FlaggedItem, LayoutId, LessonId, LogicExerciseId, PatternId, SessionKind } from '../engine/types';

/** History rows are append-only (§8.1); `finishSession` is the only update. IDs are UUID v4, dates ISO strings. */
export interface SessionRow {
  id: string;
  startedAt: string;
  endedAt: string | null;
  kind: SessionKind;
  phase: string;
  appVersion: string;
}

export interface BlockRow {
  id: string;
  sessionId: string;
  module: BlockModuleId;
  lBefore: number;
  lAfter: number;
  paramsJson: string;
  score: number;
  flags: BlockFlag[];
  startedAt: string;
  summaryJson: string;
}

/** The columns of a block that level derivation and cache rebuilds need (listBlockLevels, R26). */
export interface BlockLevelRow {
  /** The block id (rebuildCaches maps logic items to their session through it, M6). */
  id: string;
  sessionId: string;
  module: BlockModuleId;
  lAfter: number;
  flags: BlockFlag[];
  startedAt: string;
  /**
   * Only the band and the window of the stored params, `{"band":…,"windowMs":…}` with each value as stored (null when
   * absent), `{}` for params that are no JSON (T-R78). The band: a band module's block without one is of the old level
   * rule (Р9); the window: the fallback floor of a session whose block history could not be read (levelFloors).
   */
  paramsJson: string;
}

export interface TrialRow {
  id: string;
  blockId: string;
  idx: number;
  stimulusJson: string;
  responseJson: string;
  onsetTs: number | null;
  responseTs: number | null;
  rtMs: number | null;
  outcome: string;
  frameDropped: boolean;
}

export interface LogicItemRow {
  id: string;
  blockId: string;
  family: PatternId;
  /** A generator: the seed of the task. A bank: the number of the entry. */
  seed: number;
  /** D of the task. */
  difficulty: number;
  /** Series: the answer as a number (a letter series: its position). Every other pattern: 0, answerText holds the answer. */
  answer: number;
  /** Series: the user's answer as a number; every other pattern: null. */
  given: number | null;
  correct: boolean;
  timeMs: number;
  /** Per-item limit (R36); null: stored before 0.2.0 (it was 40 000) or a diagnostic item (the block's total limit applies). */
  timeLimitMs: number | null;
  at: string;
  /** encodeAnswer (spec §2.4.4); null in rows stored before 0.4.0. */
  answerText: string | null;
  /** encodeGiven; null: no answer was given, or a row stored before 0.4.0. */
  givenText: string | null;
  /** The D_eff the rating moved by; null: a row stored before 0.4.0 (D_eff by the old formula), or an item of «Как на тесте» or of a diagnostic. */
  dEff: number | null;
  /** The repetition number of «работа над ошибками»; null: an ordinary item. */
  reviewStage: 1 | 2 | 3 | null;
}

/** A row of the exercise_state cache (spec §10.3): an ExerciseState as stored. */
export interface ExerciseStateRow {
  exercise: LogicExerciseId;
  rating: number;
  n: number;
  pace: number;
  paceWindow: boolean[];
  lastTrainedAt: string | null;
  sets: number;
}

export interface DiagnosticRow {
  id: string;
  sessionId: string;
  number: number;
  at: string;
  resultsJson: string;
}

export interface WellbeingRow {
  id: string;
  date: string;
  sleepH: number;
  caffeine: boolean;
  mood: 1 | 2 | 3 | 4 | 5;
}

export interface LogRow {
  id: string;
  at: string;
  level: 'error' | 'warn' | 'info';
  message: string;
  detail: string;
}

export interface Settings {
  layout: LayoutId;
  testDate: string | null;
  lastSelfCheckJson: string | null;
  /** Volume of the sound stressors, 0..100 % (default 60). */
  stressVolume: number;
  /** The layout of a training day rotates keyboard, remote control and mouse (default true, F9); local, never restored. */
  layoutRotation: boolean;
  /** The colour theme (spec §9.2), default light. The keys below are local too (0.4.0, spec §10.6): a restore never takes them. */
  theme: 'light' | 'dark';
  /** The lessons «Как решать» already shown (spec §4.8). */
  lessonsSeen: LessonId[];
  /** Tasks marked «Задание с ошибкой?» (spec §3.9). */
  flaggedItems: FlaggedItem[];
  /** The day «Как на тесте» is postponed to, YYYY-MM-DD; null: not postponed. */
  mockPostponedOn: string | null;
  /** The day «Проверка» is postponed to, YYYY-MM-DD; null: not postponed. */
  checkPostponedOn: string | null;
}

/**
 * Tauri command contract (Ruling R21): `invoke<BackupStatus>('backup_status')` returns the
 * outcome of the backup made at startup (src-tauri/src/commands.rs). `ok` with `path: null`
 * means no copy was needed; `at` is Unix seconds. Task 14 writes it to app_log on startup.
 */
export interface BackupStatus {
  ok: boolean;
  path: string | null;
  error: string | null;
  at: number;
}
