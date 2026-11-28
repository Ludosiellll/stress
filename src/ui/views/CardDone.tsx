import type { CardDoneView } from '../../session/wording/cardDone';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';

export interface CardDoneProps {
  view: CardDoneView;
  onHome: () => void;
}

/**
 * The end of a card of the day (spec §7.9, task U4b1: the markup; the look comes with task U5a): the card and its date,
 * «Готово · N минут», one row per result — the name and the verdict in two columns —, the one tip, «На главную» and,
 * under it, the card still to do. Enter or the focused button goes home.
 */
export default function CardDone({ view, onHome }: CardDoneProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    onHome();
  });

  return (
    <div className="screen-center card-done" {...dataScreen('done')}>
      <p className="card-done-who">{view.who}</p>
      <h2 tabIndex={-1}>{view.title}</h2>
      <ul className="card-done-rows" aria-label="Результаты">
        {view.rows.map((r, i) => (
          <li key={i}>
            <span className="card-done-name">{r.name}</span> <span className="card-done-verdict">{r.verdict}</span>
          </li>
        ))}
      </ul>
      <p className="card-done-tip">{view.tip}</p>
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} aria-label="На главную (Enter)" autoFocus onClick={onHome} onKeyDown={ignoreRepeat}>
          На главную <kbd>Enter</kbd>
        </button>
      </div>
      {view.otherCardLine !== null && <p className="card-done-other">{view.otherCardLine}</p>}
    </div>
  );
}
