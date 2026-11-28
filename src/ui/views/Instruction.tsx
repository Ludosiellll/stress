import type { InstructionView } from '../../session/instructionView';
import { PAUSE_HINT, START_BUTTON } from '../../session/wording/instruction';
import { KEY_CAPS, RULE_KEYS, SKIP_NOTE, type RuleKey } from '../../session/wording/phone';
import { noBreakUnits } from '../format';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { useProfile } from '../profile';
import { dataAction, dataScreen } from '../screenIds';
import Badge from './Badge';
import KeyCaps from './KeyCaps';

export interface InstructionProps {
  view: InstructionView;
  onStart: () => void;
}

/** A rule longer than this is set at 24/34 px instead of 32/43 px (spec §8.4). */
const LONG_RULE = 140;
/** The badges a rule screen shows (spec §8.4). */
const MAX_BADGES = 2;

/** «запятая: 2,5» → the word and the example, which the screen writes in the figures' font. */
function KeyMeaning({ meaning }: { meaning: string }) {
  const at = meaning.indexOf(': ');
  return (
    <span className="rule-key-meaning">
      {meaning.slice(0, at + 1)} <span className="num">{meaning.slice(at + 2)}</span>
    </span>
  );
}

/**
 * The rule of a set on the phone (phone spec §4.6, §4.12; mockup a-rule): «{название} · {N} заданий», the rule one line
 * after another, the keys of the keypad the rule speaks of (a cap and what it writes) instead of a keyboard's, then
 * «„Пропустить“ засчитывается как ошибка.», «На отборе это называют: …» and «Начать» at the bottom.
 */
function PhoneRule({ view, keys, onStart }: { view: InstructionView; keys: readonly RuleKey[]; onStart: () => void }) {
  const badges = view.badges.slice(0, MAX_BADGES);
  return (
    <div className="dev instruction is-paper is-phone" {...dataScreen('instruction')} data-exercise={view.exercise}>
      {view.partLabel !== null && <p className="instruction-part">{view.partLabel}</p>}
      <h2 className="dev-title" tabIndex={-1}>
        {view.partsLine === null ? view.title : `${view.title} · ${view.partsLine}`}
      </h2>
      <ul className="rule-lines" data-lint="off">
        {view.rule.split('\n').map((line) => (
          <li key={line}>{noBreakUnits(line)}</li>
        ))}
      </ul>
      {keys.length > 0 && (
        <ul className="rule-keys">
          {keys.map((k) => (
            <li key={k.key}>
              <span className={k.key === ' ' ? 'kp-key is-cap is-word' : 'kp-key is-cap'} aria-hidden="true">
                {KEY_CAPS[k.key]}
              </span>
              <KeyMeaning meaning={k.meaning} />
            </li>
          ))}
        </ul>
      )}
      <p className="rule-skip">{SKIP_NOTE}</p>
      {badges.length > 0 && (
        <ul className="badges" aria-label="Значки">
          {badges.map((badge) => (
            <li key={badge}>
              <Badge text={badge} />
            </li>
          ))}
        </ul>
      )}
      <p className="dev-alias" data-lint="off">
        {view.alias}
      </p>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary btn-block"
          {...dataAction('primary')}
          aria-label={`${START_BUTTON} (Enter)`}
          autoFocus
          onClick={onStart}
          onKeyDown={ignoreRepeat}
        >
          {START_BUTTON}
        </button>
      </div>
    </div>
  );
}

/**
 * The rule of the next part (spec §8.4; mockup frame 11, `.dev`, `.dev-rule`, `.keycaps`): «Часть k из n» above when it
 * comes between parts, the exercise and its parts, the rule large (its line breaks kept, a number with its unit), the
 * keys, at most two badges, «На отборе это называют: …», «Начать» with Enter and «Esc — пауза». The rule of a set stands
 * in the notebook's session column (`is-paper`): one line per sentence, the keys a list one per line with their meanings.
 * Enter or the focused «Начать» starts the part; Enter on another control does not; Esc pauses (the session screen).
 */
export default function Instruction({ view, onStart }: InstructionProps) {
  const phone = useProfile() === 'mobile';
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    onStart();
  });

  // The phone plays only the sets: their rules name the keypad (phone spec §4.6).
  if (phone && Object.hasOwn(RULE_KEYS, view.exercise)) {
    return <PhoneRule view={view} keys={RULE_KEYS[view.exercise as keyof typeof RULE_KEYS]} onStart={onStart} />;
  }

  const badges = view.badges.slice(0, MAX_BADGES);
  return (
    <div className={view.world === 'paper' ? 'dev instruction is-paper' : 'dev instruction'} {...dataScreen('instruction')} data-exercise={view.exercise}>
      {view.partLabel !== null && <p className="instruction-part">{view.partLabel}</p>}
      <h2 className="dev-title" tabIndex={-1}>
        {view.partsLine === null ? view.title : `${view.title} · ${view.partsLine}`}
      </h2>
      {/* The module's own text and the alias are no words of this app: the screen lint skips them (data-lint, I6b). */}
      <p className={view.rule.length > LONG_RULE ? 'dev-rule is-long' : 'dev-rule'} data-lint="off">
        {noBreakUnits(view.rule)}
      </p>
      <KeyCaps keys={view.keys} note={view.keysNote} />
      {badges.length > 0 && (
        <ul className="badges" aria-label="Значки">
          {badges.map((badge) => (
            <li key={badge}>
              <Badge text={badge} />
            </li>
          ))}
        </ul>
      )}
      <p className="dev-alias" data-lint="off">
        {view.alias}
      </p>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          {...dataAction('primary')}
          aria-label={`${START_BUTTON} (Enter)`}
          autoFocus
          onClick={onStart}
          onKeyDown={ignoreRepeat}
        >
          {START_BUTTON} <kbd>Enter</kbd>
        </button>
        <span className="dev-esc">
          <kbd className="key">{PAUSE_HINT.key}</kbd> — {PAUSE_HINT.meaning}
        </span>
      </div>
    </div>
  );
}
