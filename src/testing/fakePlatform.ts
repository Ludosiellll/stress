import { MemoryRepository } from '../data/memoryRepository';
import type { Repository } from '../data/repository';
import type { BackupStatus } from '../data/rows';
import type { Profile } from '../engine/types';
import type { Platform } from '../platform';

export interface FakePlatform extends Platform {
  repo: Repository;
  /** Every exportFile call, in order. */
  exports: { name: string; contents: string }[];
  fullscreen: boolean[];
  /** Presses the system Back button: every handler registered with onBack (and not unsubscribed) runs. */
  back(): void;
  /** How many times leaveApp was called. */
  readonly left: number;
}

export interface FakePlatformOptions {
  repo?: Repository;
  kind?: Platform['kind'];
  /** The device; the laptop when not given. */
  profile?: Profile;
  charging?: boolean | null;
  backup?: BackupStatus | null;
  version?: string;
  /** The system file picker of the phone; null (the page's field) when not given. */
  openTextFile?: Platform['openTextFile'];
}

/** Platform double for UI tests: memory repository, exports recorded instead of written. */
export function createFakePlatform(options: FakePlatformOptions = {}): FakePlatform {
  const repo = options.repo ?? new MemoryRepository();
  const exports: FakePlatform['exports'] = [];
  const fullscreen: boolean[] = [];
  const backHandlers = new Set<() => void>();
  let left = 0;
  return {
    kind: options.kind ?? 'web',
    profile: options.profile ?? 'desktop',
    repo,
    exports,
    fullscreen,
    appVersion: () => Promise.resolve(options.version ?? '9.9.9'),
    setFullscreen: (on) => {
      fullscreen.push(on);
      return Promise.resolve();
    },
    exportFile: (name, contents) => {
      exports.push({ name, contents });
      return Promise.resolve(`C:\\Downloads\\${name}`);
    },
    openTextFile: options.openTextFile ?? null,
    powerCharging: () => Promise.resolve(options.charging ?? null),
    backupStatus: () => Promise.resolve(options.backup ?? null),
    // Like the web build; tests replace it to hold or fail the backup before a restore.
    backupNow: () => Promise.resolve(null),
    openRepository: () => Promise.resolve(repo),
    onBack: (handler) => {
      // A function of its own per call, so one handler registered twice is unsubscribed once per call.
      const entry = (): void => {
        handler();
      };
      backHandlers.add(entry);
      return () => {
        backHandlers.delete(entry);
      };
    },
    leaveApp: () => {
      left += 1;
      return Promise.resolve();
    },
    back: () => {
      for (const h of [...backHandlers]) h();
    },
    get left() {
      return left;
    },
  };
}
