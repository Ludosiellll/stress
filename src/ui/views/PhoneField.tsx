import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { AnswerSpec } from '../../modules/tasks/types';
import { ANSWER_LABEL, sheetText } from '../../session/wording/task';
import { KEYPAD_MAX } from '../keypad';

export interface PhoneFieldProps {
  /** The answer of the task: a number (with its unit) or a letter. */
  spec: AnswerSpec;
  /** The text of the field: the screen's own (the keypad writes it). */
  value: string;
  /** The hint about the notation (§2.4.2), or null. */
  hint: string | null;
  /** The answer is being checked or saved: the field reads only, Enter does nothing. */
  disabled: boolean;
  /** What an outer keyboard or the system one typed, cut to 32 signs. */
  onChange: (text: string) => void;
  /** Enter (or «Готово» of the system keyboard): the text as it is. */
  onSubmit: (raw: string) => void;
  /** Shown in place of the word «Ответ» (which a screen reader still reads): «Верно» after a right answer. */
  verdict?: ReactNode;
}

/**
 * The answer field of the phone (phone spec §4.7, §4.8; mockup `.fieldrow`): «Ответ», the field in the blue pen, the
 * unit after it, and the row of the hint. A number is written on the app's keypad, so the field opens no system keyboard
 * (`inputmode="none"`) and the screen does not jump; a letter opens the system one (`inputmode="text"`, capitals,
 * «Готово»). The field is the same element from task to task (the system keyboard stays open); it takes the focus
 * whenever it is switched on. While switched off it only reads, so it keeps the focus and the keyboard.
 */
export default function PhoneField({ spec, value, hint, disabled, onChange, onSubmit, verdict }: PhoneFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const unit = spec.kind === 'number' ? spec.unitLabel : null;
  const letter = spec.kind === 'letter';

  useEffect(() => {
    if (!disabled) input.current?.focus();
  }, [disabled]);

  return (
    <>
      <div className="answer">
        <label className={verdict === undefined ? 'ask' : 'ask is-hidden'} htmlFor={`${id}-field`}>
          {ANSWER_LABEL}
        </label>
        {verdict}
        <input
          id={`${id}-field`}
          ref={input}
          type="text"
          inputMode={letter ? 'text' : 'none'}
          autoCapitalize={letter ? 'characters' : 'off'}
          enterKeyHint={letter ? 'done' : undefined}
          className="field"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={KEYPAD_MAX}
          readOnly={disabled}
          value={value}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            onChange(e.target.value.slice(0, KEYPAD_MAX));
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (!e.repeat && !disabled) onSubmit(value);
          }}
        />
        {unit !== null && <span className="unit">{unit}</span>}
      </div>
      <p id={`${id}-hint`} className="sheet-hint" aria-live="polite">
        {hint === null ? '' : sheetText(hint)}
      </p>
    </>
  );
}
