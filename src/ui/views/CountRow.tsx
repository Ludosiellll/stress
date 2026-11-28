import type { CSSProperties } from 'react';
import { useKeyDown } from '../keys';
import { keepFocus } from './Keypad';

export interface CountRowProps {
  /** The number of pairs: the buttons are «0»…«pairs». */
  pairs: number;
  /** The chosen number, or none. */
  chosen: number | null;
  /** The answer is being checked or saved: no button works. */
  disabled: boolean;
  /** A tap (or a digit of an outer keyboard) on number n. */
  onChoose: (n: number) => void;
}

/**
 * The answer of «Внимание к деталям» on the phone (phone spec §4.7, D5, D10; mockup `.chips`): a row of buttons «0»…«N»,
 * each at least 44 × 44 px; the chosen one is ringed (`aria-pressed`). A tap only chooses — «Ответить» answers, so a
 * stray tap never does. A row that would make its buttons narrower than 44 px goes on to a second line (phone.css). A
 * digit of an outer keyboard chooses as a tap.
 */
export default function CountRow({ pairs, chosen, disabled, onChoose }: CountRowProps) {
  const numbers = Array.from({ length: pairs + 1 }, (_, n) => n);

  useKeyDown((e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || !/^\d$/u.test(e.key)) return;
    const n = Number(e.key);
    if (n > pairs) return;
    e.preventDefault();
    onChoose(n);
  }, !disabled);

  return (
    <div className="count-wrap">
      <div className="count-row" data-n={numbers.length} style={{ '--n': numbers.length } as CSSProperties}>
        {numbers.map((n) => (
          <button
            key={n}
            type="button"
            className="kp-key"
            data-count={n}
            aria-pressed={chosen === n}
            disabled={disabled}
            onMouseDown={keepFocus}
            onClick={() => {
              onChoose(n);
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
