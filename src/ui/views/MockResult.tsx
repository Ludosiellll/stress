import { MOCK_LABELS, levelScaleName, scoreLine, NOT_SAVED_LINE, type MockResultView } from '../../session/wording/mock';
import { LEVEL_RANGES_PHONE } from '../../session/wording/phone';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { useProfile } from '../profile';
import { dataAction, dataScreen } from '../screenIds';
import Details from './Details';
import LevelScale from './LevelScale';
import ResultPage from './ResultPage';

export interface MockResultProps {
  view: MockResultView;
  /** «Разобрать ошибки»; without it (no review on this screen) the main button is «На главную». */
  onMistakes?: () => void;
  onHome: () => void;
}

/** «27 из 50 · в прошлый раз 24» → the score, and the past score drawn softer (§9.4, «ключевое число»). */
function KeyLine({ text }: { text: string }) {
  const at = text.indexOf(' · ');
  if (at < 0) return <p className="keyline">{text}</p>;
  return (
    <p className="keyline">
      {`${text.slice(0, at)} `}
      <span>{text.slice(at + 1)}</span>
    </p>
  );
}

/**
 * The result of «Как на тесте» (spec §5.5; mockup frame 6: `.levels`, `.pair`, `.dash`) on the result page of the
 * notebook: the title and the date, the level in the red pen, the score against the last one, the scale with the goal, the
 * lines by kind of task, the tips, the main button with the counts next to it, the line about the figures and «Подробнее»
 * folded. A result that was not saved says so above the button (U-R44 c). The main button opens the mistakes, or goes
 * home when there are none; Enter presses it (not from a focused control: Enter on «Подробнее» opens it). Every string
 * comes from the view (src/session/wording/mock.ts). On the phone (phone spec §4.13; mockup a-mock-result) the parts of the
 * scale carry their ranges alone, and phone.css lays the page out in one column that scrolls, with the counts and the
 * main button fixed at the bottom.
 */
export default function MockResult({ view, onMistakes, onHome }: MockResultProps) {
  const phone = useProfile() === 'mobile';
  const review = onMistakes !== undefined && view.mistakes.length > 0 ? onMistakes : null;
  const label = review === null ? MOCK_LABELS.home : MOCK_LABELS.mistakes;
  const main = (): void => {
    if (review === null) onHome();
    else review();
  };

  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e) || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    main();
  });

  const pairs = view.typeRows.filter((r): r is { label: string; text: string } => r.label !== null);
  const plain = view.typeRows.filter((r) => r.label === null);
  return (
    <ResultPage className="mock-result" {...dataScreen('mock-result')}>
      <h2 className="who" tabIndex={-1}>
        {view.title}
      </h2>
      <p className="verdict">{view.levelText}</p>
      <KeyLine text={scoreLine(view)} />
      <LevelScale level={view.level} score={view.score} label={levelScaleName(view)} {...(phone ? { ranges: LEVEL_RANGES_PHONE } : {})} />
      {view.goalLine !== null && <p className="goal-short">{view.goalLine}</p>}
      {pairs.length > 0 && (
        <dl className="pair">
          {pairs.map((r) => (
            <div key={r.label} className="pair-row">
              <dt>{r.label}</dt>
              <dd>{r.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {plain.map((r) => (
        <p key={r.text} className="pair-plain">
          {r.text}
        </p>
      ))}
      {view.tips.length > 0 && (
        <>
          <h3 className="sub">{MOCK_LABELS.tips}</h3>
          <ul className="dash">
            {view.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </>
      )}
      {view.notSaved && <p className="flag not-saved">{NOT_SAVED_LINE}</p>}
      <div className="btn-row">
        <button type="button" className="btn btn-primary" {...dataAction('primary')} aria-label={`${label} (Enter)`} autoFocus onClick={main} onKeyDown={ignoreRepeat}>
          {label} <kbd>Enter</kbd>
        </button>
        {view.countsLine !== null && <span className="dim">{view.countsLine}</span>}
      </div>
      <p className="figures">{view.figuresNote}</p>
      <Details label={MOCK_LABELS.details} hint={MOCK_LABELS.detailsHint} rows={view.details} />
    </ResultPage>
  );
}
