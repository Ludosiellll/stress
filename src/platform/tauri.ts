import { exit, getVersion, onBackButtonPress } from '@tauri-apps/api/app';
import { invoke, type PluginListener } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import Database from '@tauri-apps/plugin-sql';
import { SqliteRepository } from '../data/sqliteRepository';
import type { BackupStatus } from '../data/rows';
import { collectStatements, type SqlExecutor, type SqlValue } from '../data/sqlExecutor';
import type { Profile } from '../engine/types';
import type { Platform } from '.';
import { openTextFile, saveTextFile } from './androidFiles';
import { batteryCharging } from './battery';

/** Must be the same string for Database.load and db_batch: the plugin keys its pools by it. */
export const DB_URL = 'sqlite:trainer.db';

type PluginDatabase = Pick<Database, 'execute' | 'select'>;

/** SqlExecutor over tauri-plugin-sql, as documented in src/data/sqlExecutor.ts. */
export function createTauriExecutor(db: PluginDatabase): SqlExecutor {
  return {
    async execute(sql: string, params: readonly SqlValue[] = []): Promise<void> {
      await db.execute(sql, [...params]);
    },
    select<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
      return db.select<T[]>(sql, [...params]);
    },
    async transaction(fn: (tx: SqlExecutor) => Promise<void>): Promise<void> {
      const statements = await collectStatements(fn);
      await invoke('db_batch', { db: DB_URL, statements });
    },
  };
}

export function backupStatus(): Promise<BackupStatus | null> {
  return invoke<BackupStatus>('backup_status');
}

/** Known reasons a backup_now fails for, said in Russian (the command's own text is often sqlx's or the OS's English). */
const BACKUP_REASONS: readonly (readonly [RegExp, string])[] = [
  [/is not loaded/, 'база не открыта — перезапусти приложение'],
  // SQLITE_BUSY and SQLITE_LOCKED as sqlite3_errstr says them; an OS «busy» (EBUSY) is not the database's.
  [/database is locked|database table is locked/i, 'база занята, попробуй ещё раз через минуту'],
  [/нет файла базы данных|\(os error 2\)|No such file or directory|cannot find the (file|path) specified/i, 'файл базы не найден'],
];

/** The Russian text of a known backup failure; null for any other reason (shown as it is). */
export function backupReason(text: string): string | null {
  return BACKUP_REASONS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

/**
 * The backup_now command; its Err arrives as a plain string, which becomes the message of an Error — in Russian
 * for a known reason (backupReason), unchanged otherwise.
 */
export async function backupNow(): Promise<string> {
  try {
    return await invoke<string>('backup_now');
  } catch (e) {
    const known = backupReason(e instanceof Error ? e.message : String(e));
    if (known !== null) throw new Error(known, { cause: e });
    throw e instanceof Error ? e : new Error(String(e));
  }
}

const ignore = (): void => undefined;

/**
 * The system Back button (phone spec §5): `onBackButtonPress` of `@tauri-apps/api/app` (since 2.9.0). While a listener is
 * registered, Android leaves the decision to it; registering is asynchronous, so a call to the returned function before
 * it settled unregisters the listener as soon as it is there. A failed registration leaves the system's own Back (it
 * leaves the app); `onError` hears why, so the app's log (and the user's error report) shows it (M-R21).
 */
function onSystemBack(handler: () => void, onError?: (e: unknown) => void): () => void {
  let stopped = false;
  let listener: PluginListener | null = null;
  const drop = (l: PluginListener): void => {
    l.unregister().catch(ignore);
  };
  onBackButtonPress(() => {
    // A press while an unsubscribed listener is still being unregistered is not this handler's any more.
    if (!stopped) handler();
  }).then(
    (l) => {
      if (stopped) drop(l);
      else listener = l;
    },
    (e: unknown) => {
      onError?.(e);
    },
  );
  return () => {
    stopped = true;
    if (listener !== null) drop(listener);
    listener = null;
  };
}

/**
 * The Tauri app. On the phone (phone spec §3.2, §7): Back is the system button, leaving is `exit(0)` (since 2.12.0; on
 * Android it finishes the activity), and there is no fullscreen — the status bar stays, and the desktop-only window
 * command is never sent (it would fail and write a warning row at every start and end of a set); files are saved and
 * opened through the system dialogs (androidFiles.ts). The laptop app keeps its fullscreen, its export_file and the
 * page's file field, and has none of the others.
 */
export function createTauriPlatform(profile: Profile = 'desktop'): Platform {
  const phone = profile === 'mobile';
  return {
    kind: 'tauri',
    profile,
    appVersion: () => getVersion(),
    setFullscreen: (on) => (phone ? Promise.resolve() : getCurrentWindow().setFullscreen(on)),
    exportFile: (name, contents) => (phone ? saveTextFile(name, contents) : invoke<string>('export_file', { name, contents })),
    openTextFile: phone ? openTextFile : null,
    powerCharging: batteryCharging,
    backupStatus,
    backupNow,
    openRepository: async () => new SqliteRepository(createTauriExecutor(await Database.load(DB_URL))),
    onBack: (handler, onError) => (phone ? onSystemBack(handler, onError) : ignore),
    leaveApp: () => (phone ? exit(0) : Promise.resolve()),
  };
}
