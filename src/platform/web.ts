import { MemoryRepository } from '../data/memoryRepository';
import type { Profile } from '../engine/types';
import type { Platform } from '.';
import { batteryCharging } from './battery';

/** The window events that stand for the phone's Back button and for leaving the app in a browser (the e2e presses and sees them). */
export const BACK_EVENT = 'trainer:back';
export const LEFT_EVENT = 'trainer:left';

/**
 * Browser host. Data lives in memory, so every page load starts empty (also with ?e2e=1). Back is the window event
 * `trainer:back`, leaving the app sends `trainer:left`: a browser has neither.
 */
export function createWebPlatform(profile: Profile = 'desktop'): Platform {
  return {
    kind: 'web',
    profile,
    appVersion: () => Promise.resolve(__APP_VERSION__),
    setFullscreen: () => Promise.resolve(),
    exportFile: (name, contents) => {
      const url = URL.createObjectURL(new Blob([contents], { type: 'text/plain;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      return Promise.resolve(name);
    },
    // The page's file field chooses a file to restore.
    openTextFile: null,
    powerCharging: batteryCharging,
    backupStatus: () => Promise.resolve(null),
    // Data lives in memory: there is no database file to copy.
    backupNow: () => Promise.resolve(null),
    openRepository: () => Promise.resolve(new MemoryRepository()),
    onBack: (handler) => {
      const listener = (): void => {
        handler();
      };
      window.addEventListener(BACK_EVENT, listener);
      return () => {
        window.removeEventListener(BACK_EVENT, listener);
      };
    },
    leaveApp: () => {
      window.dispatchEvent(new Event(LEFT_EVENT));
      return Promise.resolve();
    },
  };
}
