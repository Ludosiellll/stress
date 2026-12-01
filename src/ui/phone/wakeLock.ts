/**
 * The screen stays on during «Как на тесте» on the phone (phone spec §4.13, M-R14): fifteen minutes of thinking without a
 * touch would otherwise let the phone dim and lock the screen in the middle of the test, while its clock runs on. So it
 * does during a set (0.5.1): a task may get up to twice its time, and the screen going off hides the app, which pauses
 * the set and drops the task on screen.
 *
 * Two ways, neither needs a permission:
 * - In the Android app the window flag FLAG_KEEP_SCREEN_ON, set and cleared by MainActivity through its JavaScript
 *   interface `TrainerScreen` (the system WebView grants the Screen Wake Lock request in its permission layer, but it is
 *   not documented for WebView, so the app does not rely on it). The flag lasts while the app is hidden and shown again.
 * - Elsewhere (a browser): `navigator.wakeLock.request('screen')`, asked again when the page is shown again (the system
 *   releases it while the page is hidden).
 * Neither there: the test goes on as it is, and one line goes to the app's log.
 */

/** MainActivity's JavaScript interface (src-tauri/gen/android/.../MainActivity.kt): the window flag that keeps the screen on. */
export interface ScreenFlag {
  keepOn(on: boolean): void;
}

declare global {
  interface Window {
    /** Present only in the Android app. */
    TrainerScreen?: ScreenFlag;
  }
}

export interface HoldOptions {
  /** The app's own switch; by default the Android app's, if it is there. */
  native?: ScreenFlag | null;
  /** The page whose visibility asks for the lock again. */
  doc?: Document;
  /** One line to the app's log when the screen cannot be kept on (at most one per hold). */
  log?: (line: string) => void;
  /** What the screen is held for, in the log line «Экран может погаснуть во время {during}»: «теста» by default. */
  during?: string;
}

const reasonOf = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/** Keeps the screen on until the returned function is called (it may be called more than once). */
export function holdScreenOn(nav: Navigator = navigator, o: HoldOptions = {}): () => void {
  const native = o.native === undefined ? (typeof window === 'undefined' ? null : (window.TrainerScreen ?? null)) : o.native;
  let logged = false;
  const during = o.during ?? 'теста';
  /** «Экран может погаснуть во время {during}: {reason}», once per hold. */
  const log = (reason: string): void => {
    if (logged) return;
    logged = true;
    o.log?.(`Экран может погаснуть во время ${during}: ${reason}`);
  };

  if (native !== null) {
    try {
      native.keepOn(true);
    } catch (e) {
      log(reasonOf(e));
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      try {
        native.keepOn(false);
      } catch {
        // The flag goes with the window anyway.
      }
    };
  }

  const lock = (nav as Partial<Pick<Navigator, 'wakeLock'>>).wakeLock;
  if (lock === undefined) {
    log('удержание экрана недоступно');
    return () => undefined;
  }

  const doc = o.doc ?? (typeof document === 'undefined' ? null : document);
  let held = true;
  let sentinel: WakeLockSentinel | null = null;
  /** A request is on its way: no second one until it is answered. */
  let asking = false;
  const ask = (): void => {
    asking = true;
    lock.request('screen').then(
      (s) => {
        asking = false;
        if (held) sentinel = s;
        else void s.release().catch(() => undefined);
      },
      (e: unknown) => {
        asking = false;
        log(reasonOf(e));
      },
    );
  };
  // The system releases the lock while the page is hidden: asked again when it is shown.
  const onVisible = (): void => {
    if (held && !asking && doc?.visibilityState === 'visible' && (sentinel === null || sentinel.released)) ask();
  };
  ask();
  doc?.addEventListener('visibilitychange', onVisible);
  return () => {
    if (!held) return;
    held = false;
    doc?.removeEventListener('visibilitychange', onVisible);
    const s = sentinel;
    sentinel = null;
    if (s !== null && !s.released) void s.release().catch(() => undefined);
  };
}
