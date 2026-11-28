import { useEffect, useEffectEvent } from 'react';
import { useApp } from '../AppContext';
import { logEvent } from '../errorLog';
import { escapedAlready, pressEscape } from './escape';

/**
 * A set running on screen: a task, or the short pause after a right answer that brings the next task by itself
 * (`data-auto`, ruling M-R21). Not the feedback of a wrong answer (it waits for «Дальше»), not the test.
 */
const SET_RUNNING = '.session [data-screen="taskset"][data-phase="task"], .session [data-screen="taskset"][data-auto]';

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The phone's shell (phone spec §3.3, §5): each press of the system Back button calls `onBack`; the app hidden
 * (`visibilitychange` to `hidden`: a call, «Домой», the screen off) while a set runs — a task on screen, or the pause
 * after a right answer — presses Escape once, so the next task never starts while the app is hidden (M-R21): a task on
 * screen is dropped as on the laptop, the answers given are kept, and the learner comes back to the pause. On any other
 * screen hiding does nothing — on a wrong answer's feedback no clock runs, and in «Как на тесте» the clock goes on by the
 * wall clock (0.4.0 §5.3). Back and hiding at the same moment send one Escape. A Back handler the system did not take is
 * written to the log. Off unless `enabled`.
 */
export function usePhoneShell(o: { enabled: boolean; onBack: () => void }): void {
  const { platform, repo } = useApp();
  const back = useEffectEvent(() => {
    o.onBack();
  });
  const { enabled } = o;

  useEffect(() => {
    if (!enabled) return;
    const off = platform.onBack(
      () => {
        back();
      },
      (e) => {
        void logEvent(repo, 'error', `Кнопка «Назад» не подключена: ${errorText(e)}`);
      },
    );
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden' && document.querySelector(SET_RUNNING) !== null && !escapedAlready()) pressEscape();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      off();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, platform, repo]);
}
