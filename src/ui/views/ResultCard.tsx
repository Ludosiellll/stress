import type { ExerciseId } from '../../engine/types';
import { DETAILS_LABEL, mistakesButton, type ResultCardView } from '../../session/wording/result';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';
import Details from './Details';
import ResultPage from './ResultPage';
import ResultPanel from './ResultPanel';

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

/** «286 мс · обычно 301 мс» → the number and «· обычно 301 мс», which the card draws softer (§9.4, «ключевое число»). */
const SEPARATOR = ' · ';

function KeyLine({ text }: { text: string }) {
  const at = text.indexOf(SEPARATOR);
  if (at < 0) return <p className="keyline">{text}</p>;
  return (
    <p className="keyline">
      {`${text.slice(0, at)} `}
      <span>{text.slice(at + 1)}</span>
    </p>
  );
}

/**
 * The result of an exercise (spec §7.1): the name, the verdict, the number against its «обычно», one tip, the difficulty
 * in words, one flag, the main button — with «Ошибки (N)» beside it when the screen can show the mistakes of a set —
 * and «Подробнее» folded. In the notebook it stands on the result page, the verdict written in the red pen (mockup
 * frame 5а, `.page`); on the device on the panel (frame 13, `.panel`). Every string comes from the view
 * (src/session/wording/result.ts). Enter or the focused main button goes on; Enter on «Подробнее» opens or closes it;
 * Esc pauses (the session screen).
 */
export default function ResultCard({ exercise, view, primaryLabel, busy, onContinue, onMistakes }: ResultCardProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    if (!busy) onContinue();
  });

  const Sheet = view.world === 'paper' ? ResultPage : ResultPanel;
  return (
    <Sheet className="result-card" {...dataScreen('result')} data-exercise={exercise} data-verdict={view.verdict ?? 'none'}>
      <h2 className="who" tabIndex={-1}>
        {view.title}
      </h2>
      {view.verdictText !== null && <p className="verdict">{view.verdictText}</p>}
      {view.keyLine !== null && <KeyLine text={view.keyLine} />}
      {view.tip !== null && <p className="tip">{view.tip}</p>}
      {view.difficulty !== null && <p className="next">{view.difficulty}</p>}
      {view.flag !== null && <p className="flag">{view.flag}</p>}
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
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
          <button type="button" className="btn btn-quiet" {...dataAction('secondary')} disabled={busy} onClick={onMistakes}>
            {mistakesButton(view.mistakes.length)}
          </button>
        )}
      </div>
      {view.details.length > 0 && <Details label={DETAILS_LABEL} rows={view.details} />}
    </Sheet>
  );
}
