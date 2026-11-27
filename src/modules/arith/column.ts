/**
 * Long multiplication and long division as written in a squared notebook (spec §2.5): one character per cell.
 * Stub (spec §13.2): the types are final; task L4a writes longMultiplication and longDivision.
 */

export type CellRole = 'given' | 'work' | 'result' | 'sign';
export interface ColumnCell {
  row: number;
  col: number;
  /** One digit or sign: '0'…'9', '×', '+', '−'. */
  ch: string;
  /** 'sign' is drawn raised by half a cell: the sign stands between its row and the row above. */
  role: CellRole;
  /** A comma on the lower right border of the cell (after this digit). */
  comma: boolean;
}
/** A horizontal rule along the lower border of row `row` from colFrom to colTo inclusive. */
export interface ColumnRule {
  row: number;
  colFrom: number;
  colTo: number;
}
/** The corner of a division: a vertical rule along the left border of column `col` from rowFrom to rowTo; always rows 0–1. */
export interface ColumnCorner {
  col: number;
  rowFrom: number;
  rowTo: number;
}
export interface ColumnLayout {
  kind: 'multiplication' | 'division';
  rows: number;
  cols: number;
  cells: readonly ColumnCell[];
  rules: readonly ColumnRule[];
  corner: ColumnCorner | null;
  /** Notes beside the layout, 0–2 lines (moving the comma, the number of places). */
  notes: readonly string[];
}
/** A decimal number without loss of precision: value = digits / 10^scale. */
export interface Dec {
  digits: number;
  scale: number;
}

const notImplemented = (): never => {
  throw new Error('не реализовано');
};

export const longMultiplication: (a: Dec, b: Dec) => ColumnLayout = notImplemented;
export const longDivision: (dividend: Dec, divisor: Dec, o: { places: number | null }) => ColumnLayout = notImplemented;
