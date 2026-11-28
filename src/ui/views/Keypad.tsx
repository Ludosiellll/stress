import { useEffect, useRef, type MouseEvent } from 'react';
import { KEY_CAPS, KEY_NAMES } from '../../session/wording/phone';
import { KEYPAD_ROWS, type KeypadKey } from '../keypad';

export interface KeypadProps {
  /** The task is being answered or checked: no key works. */
  disabled: boolean;
  onKey: (key: KeypadKey) => void;
}

/** Holding «Стереть» this long clears the whole field (phone spec §4.8). */
export const CLEAR_HOLD_MS = 500;

/** A press on a key never moves the focus: the field keeps it, with its caret and an outer keyboard. */
export function keepFocus(e: MouseEvent): void {
  e.preventDefault();
}

/** A long press is the keypad's own: no menu of the page, no selection. */
function noMenu(e: MouseEvent): void {
  e.preventDefault();
}

/** The sign of «Стереть» (mockup `i-erase`): a key with a cross. */
function EraseMark() {
  return (
    <svg className="keypad-erase" viewBox="0 0 22 16" aria-hidden="true">
      <path d="M7 1.5h12.5v13H7L1.5 8z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="m10.5 5.5 5 5m0-5-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The keypad of a number answer (phone spec §4.8, D4; mockup `.keys`): four rows of 48 px keys (44 on a low screen) —
 * «1 2 3 −», «4 5 6 /», «7 8 9 пробел», «, 0 Стереть» — the same for every number, so it never tells the form of the
 * answer. A tap gives its key; «Стереть» erases a sign, held 500 ms it clears the field (and its click then does
 * nothing). Keys are buttons with `data-key`; a press keeps the focus in the field.
 */
export default function Keypad({ disabled, onKey }: KeypadProps) {
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleared = useRef(false);

  const stopHold = (): void => {
    if (hold.current !== null) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => stopHold, []);

  const startHold = (): void => {
    stopHold();
    cleared.current = false;
    if (disabled) return;
    hold.current = setTimeout(() => {
      hold.current = null;
      cleared.current = true;
      onKey('clear');
    }, CLEAR_HOLD_MS);
  };

  return (
    <div className="keypad">
      {KEYPAD_ROWS.map((row) => (
        <div key={row.join('')} className="keypad-row">
          {row.map((key) =>
            key === 'erase' ? (
              <button
                key={key}
                type="button"
                className="kp-key is-wide is-word"
                data-key={key}
                disabled={disabled}
                onMouseDown={keepFocus}
                onContextMenu={noMenu}
                onPointerDown={startHold}
                onPointerUp={stopHold}
                onPointerCancel={stopHold}
                onPointerLeave={stopHold}
                onClick={() => {
                  if (cleared.current) {
                    cleared.current = false;
                    return;
                  }
                  onKey('erase');
                }}
              >
                <EraseMark />
                {KEY_CAPS.erase}
              </button>
            ) : (
              <button
                key={key}
                type="button"
                className={key === ' ' ? 'kp-key is-word' : 'kp-key'}
                data-key={key}
                aria-label={KEY_NAMES[key]}
                disabled={disabled}
                onMouseDown={keepFocus}
                onContextMenu={noMenu}
                onClick={() => {
                  onKey(key);
                }}
              >
                {KEY_CAPS[key]}
              </button>
            ),
          )}
        </div>
      ))}
    </div>
  );
}
