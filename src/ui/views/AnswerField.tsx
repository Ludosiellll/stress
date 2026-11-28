import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { letterFromKey } from '../../modules/numseries/letters';
import type { AnswerSpec } from '../../modules/tasks/types';
import { ANSWER_LABEL, sheetText } from '../../session/wording/task';

export interface AnswerFieldProps {
  /** The answer of the task: a number (with its unit) or a letter. */
  spec: AnswerSpec;
  /** The hint about the notation (§2.4.2), or null. */
  hint: string | null;
  disabled: boolean;
  /** Enter: the text as typed (TaskSetView checks it). */
  onSubmit: (raw: string) => void;
  /** The text the field opens with: an answer given before (the test lets a task be opened again, §5.3). */
  initial?: string;
}

/** The stored answer text is cut to 32 characters and a longer text is never right: typing stops there (U-R44 a). */
const MAX_INPUT = 32;

/**
 * «Ответ [   ] ч» (spec §8.6, §9.5, decision 49): the field in the blue pen, the unit printed as it is right after it
 * (Р5, never typed; with «%» a percent sign may be typed all the same), and under it the row of the hint, always there so
 * the sheet does not jump. A letter is written by its key on any keyboard layout (the key of «Ф» gives «Ф»). Enter gives
 * the text to the screen; Space, the key to skip, is the screen's.
 */
export default function AnswerField({ spec, hint, disabled, onSubmit, initial = '' }: AnswerFieldProps) {
  const [text, setText] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const unit = spec.kind === 'number' ? spec.unitLabel : null;
  const letter = spec.kind === 'letter';

  useEffect(() => {
    if (!disabled) input.current?.focus();
  }, [disabled]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat && !disabled) onSubmit(text);
      return;
    }
    if (!letter || e.ctrlKey || e.metaKey || e.altKey) return;
    const typed = letterFromKey(e);
    if (typed !== null) {
      e.preventDefault();
      setText(typed);
    }
  };

  return (
    <>
      <div className="answer">
        <label className="ask" htmlFor={`${id}-field`}>
          {ANSWER_LABEL}
        </label>
        <input
          id={`${id}-field`}
          ref={input}
          type="text"
          inputMode="text"
          className="field"
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_INPUT}
          disabled={disabled}
          value={text}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        {unit !== null && <span className="unit">{unit}</span>}
      </div>
      <p id={`${id}-hint`} className="sheet-hint" aria-live="polite">
        {hint === null ? '' : sheetText(hint)}
      </p>
    </>
  );
}
