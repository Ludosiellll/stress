import { useEffect, useEffectEvent } from 'react';
import { useApp } from '../AppContext';
import { pressEscape } from './escape';

/** A task of a set on screen, in the session window (not on its feedback, not the test). */
const TASK_ON_SCREEN = '.session [data-screen="taskset"][data-phase="task"]';

/**
 * The phone's shell (phone spec §3.3, §5): each press of the system Back button calls `onBack`; the app hidden
 * (`visibilitychange` to `hidden`: a call, «Домой», the screen off) while a task of a set is on screen presses Escape once,
 * so the task is dropped as on the laptop and the learner comes back to the pause. On any other screen hiding does
 * nothing — in «Как на тесте» the clock goes on by the wall clock (0.4.0 §5.3). Off unless `enabled`.
 */
export function usePhoneShell(o: { enabled: boolean; onBack: () => void }): void {
  const { platform } = useApp();
  const back = useEffectEvent(() => {
    o.onBack();
  });
  const { enabled } = o;

  useEffect(() => {
    if (!enabled) return;
    const off = platform.onBack(() => {
      back();
    });
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden' && document.querySelector(TASK_ON_SCREEN) !== null) pressEscape();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      off();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, platform]);
}
