import type { InstructionView } from '../../session/instructionView';
import { noBreakUnits } from '../format';
import { fromControl, ignoreRepeat, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';

export interface InstructionProps {
  view: InstructionView;
  onStart: () => void;
}

/**
 * The rule of the next part (spec §8.4, task U4a2: the markup; the look comes with task U5a): «Часть k из n» above when
 * it comes between parts, the title and the parts line, the rule (a number keeps its unit, T-R26), the keys one per line
 * or the line about them, the badges, the alias. Enter or the focused «Начать» starts the part; Esc pauses (the session
 * screen).
 */
export default function Instruction({ view, onStart }: InstructionProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    onStart();
  });

  return (
    <div className="screen-center instruction" {...dataScreen('instruction')} data-exercise={view.exercise}>
      {view.partLabel !== null && <p className="instruction-part">{view.partLabel}</p>}
      <h2 tabIndex={-1}>{view.partsLine === null ? view.title : `${view.title} · ${view.partsLine}`}</h2>
      <p className="instruction-text">{noBreakUnits(view.rule)}</p>
      {view.keys.length > 0 && (
        <ul className="instruction-keys" aria-label="Клавиши">
          {view.keys.map(({ key, meaning }) => (
            <li key={key}>
              <kbd>{key}</kbd>
              {meaning === null ? null : ` — ${meaning}`}
            </li>
          ))}
        </ul>
      )}
      {view.keysNote !== null && <p className="instruction-keys-note">{view.keysNote}</p>}
      {view.badges.length > 0 && (
        <ul className="instruction-badges" aria-label="Значки">
          {view.badges.map((badge) => (
            <li key={badge}>{badge}</li>
          ))}
        </ul>
      )}
      <p className="muted">{view.alias}</p>
      <div className="actions">
        <button
          type="button"
          className="primary"
          {...dataAction('primary')}
          aria-label="Начать (Enter)"
          autoFocus
          onClick={onStart}
          onKeyDown={ignoreRepeat}
        >
          Начать <kbd>Enter</kbd>
        </button>
      </div>
      <p className="hint">Esc — пауза</p>
    </div>
  );
}
