/**
 * Stable hooks for the e2e tests (spec §8.14): the root of every screen carries `data-screen`, its buttons
 * `data-action`, the navigation `data-nav`. The tests drive the app by these and read texts only to check content, so
 * texts and looks can change without breaking them. The helpers spread into JSX: a typo does not compile.
 */

export const SCREEN_IDS = [
  // sections and nested pages
  'home',
  'results',
  'results-exercise',
  'results-check',
  'exercises',
  'lesson-page',
  'settings',
  // before a session
  'loading',
  'intro',
  'checking',
  'warn',
  'start-failed',
  // text screens of a session
  'instruction',
  'lesson',
  'rest',
  'result',
  'mistakes',
  'done',
  // block screens of 0.3.0 (`series`: the number series of the check)
  'reaction',
  'table',
  'memory',
  'series',
  // task sets and the mock test
  'taskset',
  'mock',
  'mock-result',
  // service screens
  'pause',
  'notice',
  'fatigue',
  'save-error',
  'history-error',
  'crash',
  // §8.12: the database did not open; a section did not load
  'boot-error',
  'load-error',
] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

/**
 * The main action of a screen (Enter), the second one, leaving the session, back from a nested page; on the phone also
 * «Пауза», «Пропустить» and «Все задания» of the test (phone spec §4).
 */
export type ActionId = 'primary' | 'secondary' | 'exit' | 'back' | 'pause' | 'skip' | 'all';

/** A navigation item. */
export type NavId = 'home' | 'results' | 'exercises' | 'settings';

/** Why the block on screen starts again (`data-reason` on the `notice` screen). */
export type NoticeReason = 'timing' | 'focus' | 'error' | 'restart';

export const dataScreen = (id: ScreenId): { 'data-screen': ScreenId } => ({ 'data-screen': id });
export const dataAction = (id: ActionId): { 'data-action': ActionId } => ({ 'data-action': id });
export const dataNav = (id: NavId): { 'data-nav': NavId } => ({ 'data-nav': id });
