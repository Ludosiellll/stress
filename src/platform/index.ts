import type { Repository } from '../data/repository';
import type { BackupStatus } from '../data/rows';
import type { Profile } from '../engine/types';
import { profileOf } from './profile';
import { createTauriPlatform } from './tauri';
import { createWebPlatform } from './web';

/** What the app needs from the host: the Tauri window or a plain browser tab (preview, e2e). */
export interface Platform {
  kind: 'tauri' | 'web';
  /** The device (phone spec §3.1): known once at start, the laptop unless this is the phone. */
  readonly profile: Profile;
  appVersion(): Promise<string>;
  setFullscreen(on: boolean): Promise<void>;
  /**
   * Saves a file and returns where it went (full path in the laptop app, file name in the browser and on the phone). On
   * the phone it goes through the system «Сохранить» dialog, and a dialog closed without a choice rejects with
   * ExportCancelled (`./errors`).
   */
  exportFile(name: string, contents: string): Promise<string>;
  /**
   * The system file picker of the phone (phone spec §7): the text of the file chosen, null when closed without a choice.
   * null where the page's file field chooses the file (the laptop app, a browser).
   */
  openTextFile: (() => Promise<string | null>) | null;
  /** true = on mains power, false = on battery, null = the system does not tell. */
  powerCharging(): Promise<boolean | null>;
  /** Outcome of the backup made at startup; null where there is none (web). */
  backupStatus(): Promise<BackupStatus | null>;
  /**
   * Copies the database now (before a restore) and returns the path of the copy; null where there is no database
   * file (web). Rejects with an Error whose message is the reason.
   */
  backupNow(): Promise<string | null>;
  /** Called once per start: the web repository is empty each time. */
  openRepository(): Promise<Repository>;
  /**
   * Calls `handler` on each press of the system Back button (phone spec §5) until the returned function runs. Only the
   * phone has one: the laptop app registers nothing. In a browser it is the window event `trainer:back` (the e2e).
   * `onError` hears why the system did not take the handler (the app writes it to its log, M-R21).
   */
  onBack(handler: () => void, onError?: (e: unknown) => void): () => void;
  /** Leaves the app (Back on «Сегодня», phone spec §5); nothing on the laptop. In a browser the window event `trainer:left`. */
  leaveApp(): Promise<void>;
}

/** The host this page runs in, with its device read once from it (profileOf). */
export function getPlatform(): Platform {
  const kind: Platform['kind'] = '__TAURI_INTERNALS__' in window ? 'tauri' : 'web';
  const profile = profileOf({ kind, userAgent: window.navigator.userAgent, search: window.location.search });
  return kind === 'tauri' ? createTauriPlatform(profile) : createWebPlatform(profile);
}
