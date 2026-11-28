import type { ReactNode } from 'react';

export interface DetailsProps {
  /** The summary: «Подробнее». */
  label: string;
  /** What is inside, in a few words, next to the label. */
  hint?: string;
  /** «подпись — значение»; a row without a label is its value alone (a flag, §7.6). */
  rows: ReadonlyArray<{ label: string; value: string }>;
  children?: ReactNode;
}

/**
 * «Подробнее» (spec §7.6, §9.5; mockup `.more`, `.kv`): a <details>, folded, its summary opened and closed by Enter or
 * Space like any summary; inside, a row per pair — the label on the left, the value on the right, read as
 * «подпись: значение» (the colon is there for reading and copying, not drawn).
 */
export default function Details({ label, hint, rows, children }: DetailsProps) {
  return (
    <details className="more">
      <summary>
        {label}
        {hint !== undefined && <span>{hint}</span>}
      </summary>
      <ul className="kv-list" aria-label={label}>
        {rows.map((row, i) =>
          row.label === '' ? (
            <li key={i} className="kv is-note">
              {row.value}
            </li>
          ) : (
            <li key={i} className="kv">
              <span>{row.label}</span>
              <span className="kv-sep">: </span>
              <b>{row.value}</b>
            </li>
          ),
        )}
      </ul>
      {children}
    </details>
  );
}
