import { deriveModuleStates, deriveRatings, isCountedSession, MODULE_IDS, type DeriveSession } from '../engine/derive';
import { deriveExerciseStates, type LogicDeriveItem, type SetBoundary } from '../engine/deriveLogic';
import { BLOCK_MODULE_IDS, isLogicExerciseId, patternOwner, type BlockModuleId, type LogicExerciseId } from '../engine/types';
import type { Repository } from './repository';
import type { LogicItemRow } from './rows';

/** The block modules whose rows feed the caches: all but «Как на тесте», which never counts (spec §5.6). */
const CACHE_MODULES: readonly BlockModuleId[] = BLOCK_MODULE_IDS.filter((m) => m !== 'mock');

/**
 * The input of deriveExerciseStates (spec §10.7, step 3): every block of the nine exercises in a counted session
 * (isCountedSession: training, free, logic) is a set of its module, in the order given; the items of those sets carry
 * the exercise of their block, in the order given. An item whose pattern belongs to another exercise (a row the app
 * never writes) is left out, so one damaged row cannot stop the rebuild.
 */
export function logicDeriveInput(
  sessions: readonly DeriveSession[],
  blocks: readonly { id: string; sessionId: string; module: BlockModuleId; startedAt: string }[],
  items: readonly LogicItemRow[],
): { items: LogicDeriveItem[]; sets: SetBoundary[] } {
  const counted = new Set(sessions.filter((s) => isCountedSession(s.kind)).map((s) => s.id));
  const sets: SetBoundary[] = blocks.flatMap((b) =>
    isLogicExerciseId(b.module) && counted.has(b.sessionId) ? [{ blockId: b.id, exercise: b.module, startedAt: b.startedAt }] : [],
  );
  const exerciseOf = new Map<string, LogicExerciseId>(sets.map((x) => [x.blockId, x.exercise]));
  const derived: LogicDeriveItem[] = items.flatMap((i) => {
    const exercise = exerciseOf.get(i.blockId);
    if (exercise === undefined || patternOwner(i.family) !== exercise) return [];
    const { blockId, family, difficulty, dEff, correct, timeMs, timeLimitMs, at } = i;
    return [{ blockId, exercise, family, difficulty, dEff, correct, timeMs, timeLimitMs, at }];
  });
  return { items: derived, sets };
}

/**
 * Recomputes the caches from history and saves them (spec §10.7), reading the light block rows of each module
 * (listBlockLevels), never the full block history (M6). Only counted sessions (isCountedSession: training, free, logic)
 * feed them (R19): 1. the module states (deriveModuleStates skips the other blocks); 2. the series ratings
 * (deriveRatings over the items of the counted sets: the series families and s_replace); 3. the exercise states
 * (deriveExerciseStates over the same sets).
 */
export async function rebuildCaches(repo: Repository): Promise<void> {
  const [sessions, perModule, items] = await Promise.all([
    repo.listSessions(),
    Promise.all(CACHE_MODULES.map((m) => repo.listBlockLevels(m))),
    repo.listLogicItems(),
  ]);
  const blocks = perModule.flat();

  const states = deriveModuleStates(sessions, blocks);
  for (const m of MODULE_IDS) await repo.saveModuleState(states[m]);
  const input = logicDeriveInput(sessions, blocks, items);
  await repo.saveRatings(deriveRatings(input.items));
  await repo.saveExerciseStates(deriveExerciseStates(input.items, input.sets));
}

/** JSON of every history table plus settings (caches are left out: rebuildCaches restores them). */
export async function exportBundle(repo: Repository, appVersion: string): Promise<string> {
  const bundle = {
    appVersion,
    exportedAt: new Date().toISOString(),
    sessions: await repo.listSessions(),
    blocks: await repo.listBlocks(),
    trials: await repo.listAllTrials(),
    logicItems: await repo.listLogicItems(),
    diagnostics: await repo.listDiagnostics(),
    wellbeing: await repo.listWellbeing(),
    settings: await repo.getSettings(),
  };
  return JSON.stringify(bundle, null, 2);
}

const NEEDS_QUOTES = /[;"\r\n]/;

function csvText(v: unknown): string {
  switch (typeof v) {
    case 'string':
      return v;
    case 'number':
    case 'boolean':
    case 'bigint':
      return String(v);
    case 'object':
      return v === null ? '' : JSON.stringify(v);
    default:
      return ''; // undefined, functions, symbols
  }
}

function csvField(v: unknown): string {
  const s = csvText(v);
  return NEEDS_QUOTES.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/**
 * RFC 4180 with ';' as separator (Excel in Russian locales): CRLF between records, no trailing CRLF.
 * No BOM here (pure text); the export UI (Task 14) prepends '\uFEFF' when it writes a .csv file so Excel reads UTF-8.
 */
export function toCsv(rows: readonly Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const header: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!seen.has(k)) {
        seen.add(k);
        header.push(k);
      }
    }
  }
  const lines = [header.map(csvField).join(';'), ...rows.map((r) => header.map((k) => csvField(r[k])).join(';'))];
  return lines.join('\r\n');
}
