import type { MouseEvent } from 'react';
import { MOCK_LABELS, mockCellName, type MockCell } from '../../session/wording/mock';

export interface MockStripProps {
  /** Each task of the test in order: not opened, skipped, answered. */
  cells: ReadonlyArray<MockCell>;
  /** The task on screen, from zero. */
  current: number;
  /** A click on cell i (from zero). */
  onGo: (i: number) => void;
}

/** A row of the strip holds this many cells: fifty tasks are two rows (§5.3). */
const ROW = 25;

/**
 * The strip of «Как на тесте» (spec §5.3, §9.5, §9.7 p. 7): a numbered cell of 24 px per task, two rows of 25. A cell
 * says what it holds by its shape, never by its colour alone: empty — not opened, a dot — skipped («вернуться»), filled —
 * answered, ringed — the task on screen. A click goes to the task; the keys ↑ ↓ do from the keyboard, so Tab passes the
 * cells by, and a pointer click leaves no focus on a cell (Enter stays the task's).
 */
export default function MockStrip({ cells, current, onGo }: MockStripProps) {
  const rows: number[][] = [];
  for (let i = 0; i < cells.length; i += ROW) rows.push(Array.from({ length: Math.min(ROW, cells.length - i) }, (_, k) => i + k));
  const go = (i: number) => (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    onGo(i);
  };
  return (
    <ol className="strip" aria-label={MOCK_LABELS.strip}>
      {rows.map((row) => (
        <li key={row[0]} className="strip-row">
          {row.map((i) => {
            const cell = cells[i] ?? 'blank';
            return (
              <button
                key={i}
                type="button"
                tabIndex={-1}
                className="strip-cell"
                data-state={cell}
                aria-label={mockCellName(i + 1, cell)}
                aria-current={i === current ? 'step' : undefined}
                onClick={go(i)}
              >
                {i + 1}
                {cell === 'skipped' && <span className="strip-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </li>
      ))}
    </ol>
  );
}
