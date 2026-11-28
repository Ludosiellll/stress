import { useRef, type KeyboardEvent } from 'react';

export interface SegmentedProps<T extends string> {
  /** The accessible name of the switch (the heading of its block says the same). */
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  /** Every position is locked (Settings while a restore writes). */
  disabled?: boolean;
}

/**
 * A switch of two or three positions (spec §9.5; mockup `.seg`): a named group of buttons, the chosen one pressed and
 * drawn with the pen's outline. Each position is a button, so Tab reaches it and Enter or Space presses it; the left and
 * right arrows move to the next position and choose it, as a native switch does (§8.13).
 */
export default function Segmented<T extends string>({ label, options, value, onChange, disabled = false }: SegmentedProps<T>) {
  const group = useRef<HTMLDivElement>(null);

  const choose = (v: T): void => {
    if (v !== value) onChange(v);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const next = options[index + step];
    if (next === undefined) return;
    group.current?.querySelectorAll('button')[index + step]?.focus();
    choose(next.value);
  };

  return (
    <div ref={group} className="seg" role="group" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => { choose(o.value); }}
          onKeyDown={(e) => { onKeyDown(e, i); }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
