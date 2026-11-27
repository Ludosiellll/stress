import type { ColumnLayout } from '../../modules/arith/column';

/** One character per notebook cell (spec §2.5, §9.5). */
const CELL = 24;
/** The baseline of a 20 px figure in a 24 px cell, as with line-height 24 px in the mockup's `.cells`. */
const BASELINE = 19;
/** A sign stands between its row and the row above (Р18). */
const RAISE = 12;
/** Rules and the corner, 2 px inside the cells: along the lower border of a row, along the right border of a column. */
const STROKE = 2;
const HALF = STROKE / 2;

const NAMES: Readonly<Record<ColumnLayout['kind'], string>> = {
  multiplication: 'Запись в столбик: умножение',
  division: 'Запись в столбик: деление',
};

/** The token file brings the families and colours later; the literal fallbacks are the notebook's own (§9.3, §9.4). */
const FONT = "var(--font-mono, 'IBM Plex Mono', monospace)";
const INK = 'var(--text, #18243C)';

/** A comma on the lower right border of a cell: a short stroke from the baseline down to the left. */
const commaPath = (row: number, col: number): string => {
  const x = (col + 1) * CELL;
  const y = row * CELL + BASELINE;
  return `M ${String(x + 0.6)} ${String(y - 1.2)} q 0.3 2.6 -1.6 4.6`;
};

/**
 * The written work of a long multiplication or division (`ColumnLayout`) drawn on the notebook's cells as an inline SVG:
 * one figure per cell, signs raised half a cell, 2 px rules and corner, commas on the cell borders; the notes follow as
 * paragraphs. Stateless, no stylesheet (Р18); the drawing scales down with a narrower container.
 */
export default function ColumnWork({ layout }: { layout: ColumnLayout }) {
  const width = layout.cols * CELL;
  const height = layout.rows * CELL;
  const { corner } = layout;
  return (
    <figure className="column-work" style={{ margin: 0, color: INK }}>
      <svg
        role="img"
        aria-label={NAMES[layout.kind]}
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        width={width}
        height={height}
        style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
      >
        <g textAnchor="middle" fill="currentColor" style={{ fontFamily: FONT, fontSize: '20px', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
          {layout.cells.map((c) => (
            <text
              key={`${String(c.row)}:${String(c.col)}`}
              x={c.col * CELL + CELL / 2}
              y={c.row * CELL + BASELINE - (c.role === 'sign' ? RAISE : 0)}
            >
              {c.ch}
            </text>
          ))}
        </g>
        <g stroke="currentColor" strokeWidth={STROKE} fill="none">
          {layout.rules.map((r) => (
            <line
              key={`rule:${String(r.row)}`}
              x1={r.colFrom * CELL}
              x2={(r.colTo + 1) * CELL}
              y1={(r.row + 1) * CELL - HALF}
              y2={(r.row + 1) * CELL - HALF}
            />
          ))}
          {corner !== null && (
            <line x1={corner.col * CELL - HALF} x2={corner.col * CELL - HALF} y1={corner.rowFrom * CELL} y2={(corner.rowTo + 1) * CELL} />
          )}
        </g>
        <g stroke="currentColor" strokeWidth={STROKE} strokeLinecap="round" fill="none">
          {layout.cells
            .filter((c) => c.comma)
            .map((c) => (
              <path
                key={`comma:${String(c.row)}:${String(c.col)}`}
                className="column-comma"
                data-cell={`${String(c.row)}:${String(c.col)}`}
                d={commaPath(c.row, c.col)}
              />
            ))}
        </g>
      </svg>
      {layout.notes.map((note) => (
        <p key={note} style={{ margin: '8px 0 0', fontSize: '15px', lineHeight: '22px' }}>
          {note}
        </p>
      ))}
    </figure>
  );
}
