import { CONTINUE_LABEL, START_LABEL } from '../../session/wording/home';
import type { DayCardModel } from '../homeModel';
import { ignoreRepeat } from '../keys';
import { dataAction } from '../screenIds';

export interface DayCardProps {
  card: DayCardModel;
  /** Its button is the main action of «Сегодня» (Enter); otherwise the quiet second one. */
  primary: boolean;
  onStart: () => void;
  /** «Не сегодня — обычная тренировка» of a special day; without it the link is not shown. */
  onPostpone?: () => void;
}

/** The blue tick of the pen (mockup symbol `i-ok`); the words next to it say what it marks. */
function Tick() {
  return (
    <svg className="mark ok" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 13.2 9.6 19 20.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * A card of «Сегодня» (spec §8.2; mockup frames 1а–1в: `.part`, `.part-head`, `.inside`, `.part.is-row`, `.under`). The
 * card Enter starts is expanded: a row per exercise («{название} — {строка}») or the lines of a special day, then «Начать»
 * or «Продолжить» with its Enter badge; the other is one row: the names through « · » and a quiet button. A done card is
 * a row with the line of §7.9 and the blue tick. The link of a special day stands under the card, outside it. The root
 * carries `data-part` and `data-state` (§8.14); the link `data-postpone` (it is no button of the screen's two actions).
 */
export default function DayCard({ card, primary, onStart, onPostpone }: DayCardProps) {
  const titleId = `day-card-${card.part}`;
  const heading = (
    <h2 className="t-card" id={titleId}>
      {card.title}
    </h2>
  );
  if (card.state === 'done') {
    return (
      <div className="day-part" data-part={card.part} data-state={card.state}>
        <section className="card part is-row" aria-labelledby={titleId}>
          {heading}
          <p className="done">
            <Tick />
            {card.doneLine}
          </p>
        </section>
      </div>
    );
  }

  const label = card.state === 'started' ? CONTINUE_LABEL : START_LABEL;
  const button = primary ? (
    <button type="button" className="btn btn-primary" {...dataAction('primary')} aria-label={`${label} (Enter)`} onClick={onStart} onKeyDown={ignoreRepeat}>
      {label} <kbd>Enter</kbd>
    </button>
  ) : (
    <button type="button" className="btn btn-quiet" {...dataAction('secondary')} onClick={onStart}>
      {label}
    </button>
  );
  const head = (
    <div className="part-head">
      {heading}
      <span>{card.minutesText}</span>
    </div>
  );
  return (
    <div className="day-part" data-part={card.part} data-state={card.state}>
      {card.expanded ? (
        <section className="card part" aria-labelledby={titleId}>
          {head}
          {card.rows.length > 0 && (
            <ul className="inside">
              {card.rows.map((r) => (
                <li key={r.name}>
                  <b>{r.name}</b>
                  <span>{r.line}</span>
                </li>
              ))}
            </ul>
          )}
          {card.notes.length > 0 && (
            <ul className="inside is-plain">
              {card.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {button}
        </section>
      ) : (
        <section className="card part is-row" aria-labelledby={titleId}>
          {head}
          {button}
          <p>{card.compactLine}</p>
        </section>
      )}
      {card.postponeLabel !== null && onPostpone !== undefined && (
        <p className="under">
          <button type="button" className="link" data-postpone="" onClick={onPostpone}>
            {card.postponeLabel}
          </button>
        </p>
      )}
    </div>
  );
}
