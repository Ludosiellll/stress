import type { ExerciseId } from '../../engine/types';
import { partLabel } from '../../session/wording/instruction';
import { NEXT_LABEL } from '../../session/wording/task';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';

export interface RestProps {
  exercise: ExerciseId;
  /** The number of the next part. */
  part: number;
  /** The parts the exercise plays. */
  of: number;
  /** About the part just finished (restLine); null: none. */
  line: string | null;
  busy: boolean;
  onContinue: () => void;
}

/**
 * Between two parts of an exercise (spec §7.8; mockup frame 12б, `.dev.rest`): «Часть k из n» of the next part, at
 * most one line about the one just finished, «Дальше» with Enter, all in the middle of the window. Enter or the
 * focused «Дальше» starts the next part; Esc pauses (the session screen).
 */
export default function Rest({ exercise, part, of, line, busy, onContinue }: RestProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    if (!busy) onContinue();
  });

  return (
    <div className="dev rest" {...dataScreen('rest')} data-exercise={exercise} data-part={part} data-parts={of}>
      <h2 className="t-title" tabIndex={-1}>
        {partLabel(part, of)}
      </h2>
      {line !== null && <p className="rest-line">{line}</p>}
      <button
        type="button"
        className="btn btn-primary"
        {...dataAction('primary')}
        aria-label={`${NEXT_LABEL} (Enter)`}
        autoFocus
        disabled={busy}
        onClick={onContinue}
        onKeyDown={ignoreRepeat}
      >
        {NEXT_LABEL} <kbd>Enter</kbd>
      </button>
    </div>
  );
}
