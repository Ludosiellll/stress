import { OPTIONS_LABEL, OPTION_WORDS, sheetText } from '../../session/wording/task';
import { useKeyDown } from '../keys';
import Mark from './Mark';

export interface OptionListProps {
  /** The options in the shown order. */
  options: readonly string[];
  /** One option, or two of five. */
  pick: 1 | 2;
  /** The chosen options: their places in `options`, from zero. */
  chosen: readonly number[];
  /** The feedback: per option the right one ('ok'), the wrong choice ('no'), or nothing. Keys and clicks are off then. */
  marks?: ReadonlyArray<'ok' | 'no' | null> | undefined;
  /** A key 1…n or a click on option i (from zero); in «two of five» never a third one. */
  onToggle: (i: number) => void;
}

/**
 * The numbered options (spec §8.6, §8.13, §9.5; mockup `.choices`): a row of two cells each, the key in a 24 px box.
 * Keys 1…n and a click choose; the chosen one is ringed in the pen; with two of five at most two are marked. On the
 * feedback the right option is ticked and a wrong choice crossed, each with a word next to the mark (§9.7 p. 7).
 */
export default function OptionList({ options, pick, chosen, marks, onToggle }: OptionListProps) {
  const live = marks === undefined;
  const toggle = (i: number): void => {
    if (!live || i < 0 || i >= options.length) return;
    if (pick === 2 && chosen.length >= 2 && !chosen.includes(i)) return;
    onToggle(i);
  };

  useKeyDown((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/u.test(e.key)) return;
    e.preventDefault();
    toggle(Number(e.key) - 1);
  }, live);

  return (
    <ol className="choices" role={pick === 1 ? 'radiogroup' : 'group'} aria-label={OPTIONS_LABEL}>
      {options.map((text, i) => {
        const mark = marks?.[i] ?? null;
        const on = chosen.includes(i);
        return (
          <li
            key={i}
            role={pick === 1 ? 'radio' : 'checkbox'}
            aria-checked={on}
            className={live && on ? 'is-chosen' : undefined}
            data-mark={mark ?? undefined}
            onClick={() => {
              toggle(i);
            }}
          >
            <kbd>{i + 1}</kbd>
            <span className="opt">{sheetText(text)}</span>
            {mark !== null && (
              <span className="opt-mark">
                <Mark kind={mark} />
                {OPTION_WORDS[mark]}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
