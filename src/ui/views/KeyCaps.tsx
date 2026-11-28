import type { KeyLine } from '../../session/instructionView';

export interface KeyCapsProps {
  keys: readonly KeyLine[];
  /** A line under the keys, when one phrase describes them (tables, memory); null: none. */
  note: string | null;
}

/**
 * Keys with their meanings go one per line up to three; four go into two columns and five or six into three, so that
 * the longest rule with six keys still fits the 1280 × 720 window (§9.7 p. 5).
 */
function columns(n: number): string {
  if (n > 4) return ' is-three';
  return n > 3 ? ' is-two' : '';
}

/**
 * The keys of the rule screen (spec §8.4, §9.5; mockup frame 11, `.keycaps`): a 56 × 56 cap per key and, when the key
 * has a meaning, «{клавиша} — {значение}» on a line of its own, the dash an element of its own; keys without any meaning
 * stand in one row. A word on a key («Пробел», «левая кнопка») gets a wider cap. The note is a line under them.
 */
export default function KeyCaps({ keys, note }: KeyCapsProps) {
  if (keys.length === 0 && note === null) return null;
  const meant = keys.some((k) => k.meaning !== null);
  const layout = meant ? columns(keys.length) : ' is-row';
  return (
    <>
      {keys.length > 0 && (
        <ul className={`keycaps${layout}`} aria-label="Клавиши">
          {keys.map(({ key, meaning }) => (
            <li key={key}>
              <kbd className={key.length > 3 ? 'is-word' : undefined}>{key}</kbd>
              {meaning !== null && (
                <>
                  {' '}
                  <i>—</i> <span>{meaning}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {note !== null && <p className="keycaps-note">{note}</p>}
    </>
  );
}
