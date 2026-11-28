import type { ExerciseId } from '../../engine/types';
import type { ResultCardView } from '../../session/wording/result';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';

export interface ResultCardProps {
  /** The exercise of the result (`data-exercise`, §8.14). */
  exercise: ExerciseId;
  view: ResultCardView;
  /** «Дальше», or «Готово» on the last result of a free session (§7.9). */
  primaryLabel: string;
  /** A controller call is running: Enter and the button do nothing. */
  busy: boolean;
  onContinue: () => void;
  /** Opens the mistakes of a set (§8.8); without it, or without a mistake, there is no «Ошибки» button. */
  onMistakes?: () => void;
}

/**
 * The result of an exercise (spec §7.1, task U4b1: the markup; the look comes with task U5a): name, verdict, the number
 * against its «обычно», one tip, the difficulty in words, one flag, the main button, «Подробнее» folded. Every string
 * comes from the view (src/session/wording/result.ts). Enter or the focused main button goes on; Esc pauses (the session
 * screen).
 */
export default function ResultCard({ exercise, view, primaryLabel, busy, onContinue, onMistakes }: ResultCardProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    if (!busy) onContinue();
  });

  return (
    <div className="screen-center result-card" {...dataScreen('result')} data-exercise={exercise} data-verdict={view.verdict ?? 'none'}>
      <h2 tabIndex={-1}>{view.title}</h2>
      {view.verdictText !== null && <p className="result-verdict">{view.verdictText}</p>}
      {view.keyLine !== null && <p className="result-key">{view.keyLine}</p>}
      {view.tip !== null && <p className="result-tip">{view.tip}</p>}
      {view.difficulty !== null && <p className="result-difficulty">{view.difficulty}</p>}
      {view.flag !== null && <p className="result-flag">{view.flag}</p>}
      <div className="actions">
        <button
          type="button"
          className="primary"
          {...dataAction('primary')}
          aria-label={`${primaryLabel} (Enter)`}
          autoFocus
          disabled={busy}
          onClick={onContinue}
          onKeyDown={ignoreRepeat}
        >
          {primaryLabel} <kbd>Enter</kbd>
        </button>
        {onMistakes !== undefined && view.mistakes.length > 0 && (
          <button type="button" {...dataAction('secondary')} disabled={busy} onClick={onMistakes}>
            Ошибки ({view.mistakes.length})
          </button>
        )}
      </div>
      {view.details.length > 0 && (
        <details className="result-details">
          <summary>Подробнее</summary>
          <ul aria-label="Подробнее">
            {view.details.map((d, i) => (
              <li key={i}>{d.label === '' ? d.value : `${d.label}: ${d.value}`}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
