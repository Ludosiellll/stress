import { readFileSync } from 'node:fs';
import type { BlockRow, DiagnosticRow, LogicItemRow, SessionRow, TrialRow, WellbeingRow } from '../data/rows';
import type { Rating } from '../engine/elo';
import type { ModuleState } from '../engine/planner';
import type { ModuleId } from '../engine/types';

/**
 * The pinned files of tests/fixtures: written once by the code of 0.2.0 and 0.3.0 (scripts/make-fixture.mjs) and never
 * changed. Every later release restores them (spec §10.5).
 */
export const PINNED_EXPORTS = ['export-0.2.0.json', 'export-0.3.0.json'] as const;
export type PinnedExport = (typeof PINNED_EXPORTS)[number];
export type PinnedFile = PinnedExport | 'caches-0.3.0.json';

/** An item as the old releases wrote it: without the four fields of 0.4.0. */
export type OldItemRow = Omit<LogicItemRow, 'answerText' | 'givenText' | 'dEff' | 'reviewStage'>;

/** An export file of 0.2.0 or 0.3.0 as plain JSON. */
export interface OldExport {
  appVersion: string;
  exportedAt: string;
  sessions: SessionRow[];
  blocks: BlockRow[];
  trials: TrialRow[];
  logicItems: OldItemRow[];
  diagnostics: DiagnosticRow[];
  wellbeing: WellbeingRow[];
  settings: Record<string, unknown>;
}

/** What 0.3.0 rebuilt from its own file (rebuildCaches of 0.3.0). */
export interface OldCaches {
  appVersion: string;
  moduleStates: Record<ModuleId, ModuleState>;
  ratings: Record<string, Rating>;
}

export function pinnedBytes(name: PinnedFile): Buffer {
  return readFileSync(new URL(`../../tests/fixtures/${name}`, import.meta.url));
}

export function pinnedText(name: PinnedFile): string {
  return pinnedBytes(name).toString('utf8');
}

export function pinnedExport(name: PinnedExport): OldExport {
  return JSON.parse(pinnedText(name)) as OldExport;
}

export function pinnedCaches(): OldCaches {
  return JSON.parse(pinnedText('caches-0.3.0.json')) as OldCaches;
}

/** An old item as a 0.4.0 row: the four new fields null (spec §10.3). */
export function asItemRow(i: OldItemRow): LogicItemRow {
  return { ...i, answerText: null, givenText: null, dEff: null, reviewStage: null };
}
