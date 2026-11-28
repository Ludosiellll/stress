import { useEffect, useRef } from 'react';
import { HOME_BUTTON, type CardDoneView } from '../../session/wording/cardDone';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';
import ResultPanel from './ResultPanel';

export interface CardDoneProps {
  view: CardDoneView;
  onHome: () => void;
}

/**
 * The end of a card of the day (spec §7.9; mockup frame 7 on the device panel, without handwriting): the card and its
 * date, «Готово · N минут», one row per result — the name on the left, the verdict on the right —, the one tip,
 * «На главную» and, under it, the card still to do. It opens with the focus on the heading, so the rows are read
 * first; Enter or the focused button goes home.
 */
export default function CardDone({ view, onHome }: CardDoneProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    onHome();
  });

  return (
    <ResultPanel className="card-done" {...dataScreen('done')}>
      <p className="who card-done-who">{view.who}</p>
      <h2 className="t-title" tabIndex={-1} ref={heading}>
        {view.title}
      </h2>
      <ul className="day-rows" aria-label="Результаты">
        {view.rows.map((r, i) => (
          <li key={i}>
            <span>{r.name}</span> <span className="day-verdict">{r.verdict}</span>
          </li>
        ))}
      </ul>
      <p className="tip">{view.tip}</p>
      <button type="button" className="btn btn-primary" {...dataAction('primary')} aria-label={`${HOME_BUTTON} (Enter)`} onClick={onHome} onKeyDown={ignoreRepeat}>
        {HOME_BUTTON} <kbd>Enter</kbd>
      </button>
      {view.otherCardLine !== null && <p className="card-done-other">{view.otherCardLine}</p>}
    </ResultPanel>
  );
}
