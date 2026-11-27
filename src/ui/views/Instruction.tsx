import { noBreakUnits } from '../format';
import { fromControl, isEnter, useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';

export interface InstructionProps {
  title: string;
  text: string;
  keysHint: string;
  onStart: () => void;
}

/** What to do in the next block and with which keys; Enter (or the button) starts it. A number keeps its unit (T-R26). */
export default function Instruction({ title, text, keysHint, onStart }: InstructionProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    onStart();
  });

  return (
    <div className="screen-center instruction" {...dataScreen('instruction')}>
      <h2 tabIndex={-1}>{title}</h2>
      <p className="instruction-text">{noBreakUnits(text)}</p>
      <p>Управление: {keysHint}</p>
      <p className="hint">Нажми Enter, чтобы начать. Esc — пауза.</p>
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} onClick={onStart}>
          Начать (Enter)
        </button>
      </div>
    </div>
  );
}
