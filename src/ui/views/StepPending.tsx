import { dataAction, dataScreen } from '../screenIds';

export interface StepPendingProps {
  /** The screen the step will have: a set (until task I2b2), «Как на тесте» and its result (until task I5b). */
  screen: 'taskset' | 'mock' | 'mock-result';
  /** What the step holds, as text: «Проценты и дроби · задание 1 из 10». */
  title: string;
  /** Lines to show under the heading (a result that was not saved says so). */
  lines?: readonly string[];
  onExit: () => void;
}

/**
 * A step whose screen is not built yet (the plan: a new step gets a working branch of the session screen in the task
 * that brings it): its `data-screen`, what it holds as text and the way out of the session. No route of the interface
 * leads to it before its screen comes; task I5b deletes this file.
 */
export default function StepPending({ screen, title, lines = [], onExit }: StepPendingProps) {
  return (
    <div className="screen-center" {...dataScreen(screen)}>
      <h2 tabIndex={-1}>{title}</h2>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p>Этот экран ещё не готов.</p>
      <div className="actions">
        <button type="button" {...dataAction('exit')} autoFocus onClick={onExit}>
          Закончить на сегодня
        </button>
      </div>
    </div>
  );
}
