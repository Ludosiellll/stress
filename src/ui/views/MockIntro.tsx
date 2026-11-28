import { MOCK_INTRO, mockIntroLines } from '../../session/wording/mock';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { useProfile } from '../profile';
import { dataAction, dataScreen } from '../screenIds';

export interface MockIntroProps {
  /** The tasks and the limit of the test that will be played (fifty and 15 minutes; fewer under the e2e scale). */
  tasks: number;
  limitMs: number;
  onStart: () => void;
  onBack: () => void;
}

/**
 * The start screen of «Как на тесте» (spec §8.9), before the session is created, on the notebook's session column: the
 * title, the four lines, «Начать» (Enter) and «Назад» (Esc too). No computer check: nothing in the test measures a
 * reaction time. On the phone the third line names the button «Пропустить» (phone spec §4.12); its buttons are laid out
 * by phone.css («Назад» at the left, «Начать» at the right, at the bottom).
 */
export default function MockIntro({ tasks, limitMs, onStart, onBack }: MockIntroProps) {
  const profile = useProfile();
  useKeyDown((e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onBack();
    } else if (isEnter(e) && !fromControl(e)) {
      e.preventDefault();
      onStart();
    }
  });
  return (
    <div className="sess mock-intro" {...dataScreen('intro')}>
      <h2 className="t-title" tabIndex={-1}>
        {MOCK_INTRO.title}
      </h2>
      <ul className="intro-lines">
        {mockIntroLines(tasks, limitMs, profile).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="actions">
        <button type="button" className="btn btn-primary" {...dataAction('primary')} aria-label={`${MOCK_INTRO.start} (Enter)`} autoFocus onClick={onStart} onKeyDown={ignoreRepeat}>
          {MOCK_INTRO.start} <kbd>Enter</kbd>
        </button>
        <button type="button" className="btn btn-quiet" {...dataAction('secondary')} onClick={onBack}>
          {MOCK_INTRO.back}
        </button>
      </div>
    </div>
  );
}
