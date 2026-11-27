/**
 * Long multiplication and long division as written in a squared notebook (spec §2.5): one character per cell. All
 * arithmetic is on integers (BigInt): a decimal is its digits and its scale, never a floating-point number.
 */
import { MINUS, plural, ruInt } from '../../engine/text';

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

/** «округляем до …» by the number of places kept. */
const ROUND_TO = ['целых', 'десятых', 'сотых', 'тысячных'] as const;

const pow10 = (n: number): bigint => 10n ** BigInt(n);
const signs = (k: number): string => plural(k, 'знак', 'знака', 'знаков');

function checkDec(d: Dec, what: string): void {
  if (!Number.isSafeInteger(d.digits) || d.digits < 1 || !Number.isSafeInteger(d.scale) || d.scale < 0) {
    throw new RangeError(`${what}: ${String(d.digits)} / 10^${String(d.scale)} is not a positive decimal`);
  }
}

/** The digits as written by hand: at least scale + 1 of them, so 5 / 10^2 is «0,05». */
const written = (int: bigint, scale: number): string => String(int).padStart(scale + 1, '0');
/** The index of the digit that carries the comma of a number written with `scale` places; −1 for none. */
const commaAt = (text: string, scale: number): number => (scale > 0 ? text.length - scale - 1 : -1);

/** int / 10^scale in Russian notation for a note: «1260», «126,5», «43 210». */
function decText(int: bigint, scale: number): string {
  const text = written(int, scale);
  const whole = ruInt(Number(text.slice(0, text.length - scale)));
  return scale === 0 ? whole : `${whole},${text.slice(text.length - scale)}`;
}

/** Collects the cells of a layout. */
class Sheet {
  readonly cells: ColumnCell[] = [];
  readonly rules: ColumnRule[] = [];

  put(row: number, col: number, ch: string, role: CellRole, comma = false): void {
    this.cells.push({ row, col, ch, role, comma });
  }

  /** A number ending in column `right`; the digit at index `commaAt` carries the comma (−1: none). */
  number(row: number, right: number, text: string, role: CellRole, commaAt = -1): void {
    text.split('').forEach((ch, i) => {
      this.put(row, right - text.length + 1 + i, ch, role, i === commaAt);
    });
  }

  rule(row: number, colFrom: number, colTo: number): void {
    this.rules.push({ row, colFrom, colTo });
  }

  layout(kind: ColumnLayout['kind'], corner: ColumnCorner | null, notes: readonly string[]): ColumnLayout {
    const rows = Math.max(...this.cells.map((c) => c.row)) + 1;
    const cols = Math.max(...this.cells.map((c) => c.col)) + 1;
    return { kind, rows, cols, cells: this.cells, rules: this.rules, corner, notes };
  }
}

/**
 * Long multiplication (§2.5): the factors in rows 0–1 right-aligned as integers, «×» in column 0 of row 1, a rule; a
 * partial product for each nonzero digit of the second factor, right to left, shifted by the digit's place; «+» in
 * column 0 of the second partial product (drawn half a cell up, between the first two; L-R24), a rule, the total. A
 * single partial product is the total itself. A zero inside the second factor gets no row; the total is written in
 * full, with its leading and trailing zeros («0,30»).
 *
 * A factor whose digits end in 0 (250, 2,50) is a RangeError (L-R24): at school such a factor is written with its zeros
 * moved out to the right, multiplied without them and the zeros added to the total — another layout, and the kinds of
 * §2.8 never produce such a factor.
 */
export function longMultiplication(a: Dec, b: Dec): ColumnLayout {
  checkDec(a, 'longMultiplication');
  checkDec(b, 'longMultiplication');
  if (a.digits % 10 === 0 || b.digits % 10 === 0) {
    throw new RangeError(`longMultiplication: ${String(a.digits)} × ${String(b.digits)} — a factor ends in 0`);
  }
  const first = BigInt(a.digits);
  const places = a.scale + b.scale;
  const top = written(first, a.scale);
  const bottom = written(BigInt(b.digits), b.scale);
  const total = written(first * BigInt(b.digits), places);
  // The total is the widest line: it is at least any partial product times 10^shift and at least either factor.
  const right = total.length;
  const partials = bottom
    .split('')
    .reverse()
    .flatMap((ch, shift) => (ch === '0' ? [] : [{ text: String(first * BigInt(ch)), shift }]));
  const sheet = new Sheet();
  sheet.number(0, right, top, 'given', commaAt(top, a.scale));
  sheet.put(1, 0, '×', 'sign');
  sheet.number(1, right, bottom, 'given', commaAt(bottom, b.scale));
  sheet.rule(1, 1, right);
  if (partials.length > 1) {
    partials.forEach((p, i) => {
      sheet.number(2 + i, right - p.shift, p.text, 'work');
    });
    sheet.put(3, 0, '+', 'sign');
    sheet.rule(1 + partials.length, 1, right);
  }
  sheet.number(partials.length > 1 ? 2 + partials.length : 2, right, total, 'result', commaAt(total, places));
  const notes =
    places === 0 ? [] : [`В множителях вместе ${String(places)} ${signs(places)} после запятой — столько же отделяем в ответе.`];
  return sheet.layout('multiplication', null, notes);
}

function gcd(x: bigint, y: bigint): bigint {
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

/** n / d is a finite decimal: d without the common factor has no prime factors but 2 and 5. */
function finite(n: bigint, d: bigint): boolean {
  let rest = d / gcd(n, d);
  for (const p of [2n, 5n]) while (rest % p === 0n) rest /= p;
  return rest === 1n;
}

/** A subtraction of the division: at digit position `pos` the partial dividend `minuend` loses `sub`. */
interface Step {
  pos: number;
  minuend: bigint;
  sub: bigint;
}

/** Where a division with `places` stops: places + 1 digits after the comma, and the word of its rounding note. */
interface Limit {
  places: number;
  word: string;
}

function limitOf(places: number | null): Limit | null {
  if (places === null) return null;
  // Indexing by places also refuses −1, 1.5, NaN and anything past «тысячных».
  const word = ROUND_TO[places];
  if (word === undefined) throw new RangeError(`longDivision: places ${String(places)} is not 0–${String(ROUND_TO.length - 1)}`);
  return { places, word };
}

/**
 * Long division «уголком» (§2.5). A divisor with k places first moves the comma in both numbers k places right (a note
 * says so; the layout shows the moved numbers). Row 0: column 0 empty (the place of a minus), the dividend from column
 * 1, the corner, the divisor; row 1 to the right: the quotient under the divisor, a rule between them. Under the
 * dividend: each subtrahend under its partial dividend, the minus one column left of the partial dividend (the first
 * step: column 0, left of the dividend — never under a digit; L-R24), a rule as wide as the partial dividend,
 * then the remainder with the digits brought down. A partial dividend below the divisor puts 0 into the quotient and
 * takes the next digit into the same row. With the integer part of the dividend below the divisor the quotient starts
 * with «0,», and the first partial dividend takes the dividend's fraction digits or zeros written after its comma in
 * row 0. Past the dividend's last digit zeros are brought down. The division ends at remainder 0, or with `places` at
 * places + 1 digits after the comma; then a note rounds the quotient (half up).
 *
 * RangeError: a number that is not a positive decimal, `places` other than null or 0–3, an endless quotient without
 * `places`, a quotient with no nonzero digit within places + 1.
 */
export function longDivision(dividend: Dec, divisor: Dec, o: { places: number | null }): ColumnLayout {
  checkDec(dividend, 'longDivision');
  checkDec(divisor, 'longDivision');
  const limit = limitOf(o.places);
  // Move the comma: both numbers times 10^k, the divisor becomes an integer.
  const k = divisor.scale;
  const scale = Math.max(dividend.scale - k, 0);
  const int = BigInt(dividend.digits) * pow10(Math.max(k - dividend.scale, 0));
  const d = BigInt(divisor.digits);
  if (limit === null && !finite(int, d)) {
    throw new RangeError(`longDivision: ${String(int)} / 10^${String(scale)} : ${String(d)} has no end; give places`);
  }
  const notes: string[] = [];
  if (k > 0) {
    notes.push(`Перенеси запятую в обоих числах на ${String(k)} ${signs(k)} вправо: ${decText(int, scale)} : ${ruInt(divisor.digits)}.`);
  }

  // One pass over the digit positions: partial dividend → quotient digit → subtrahend → remainder → next digit.
  const digits = written(int, scale);
  const intLength = digits.length - scale;
  const quotient: string[] = [];
  const steps: Step[] = [];
  let cur = 0n;
  let end: number;
  let next: bigint;
  /** Set when the quotient stops at places + 1 digits: it is rounded in a note. */
  let cut: Limit | null = null;
  for (let pos = 0; ; pos++) {
    cur = cur * 10n + BigInt(digits[pos] ?? '0');
    next = cur / d;
    quotient.push(String(next));
    if (next > 0n) {
      steps.push({ pos, minuend: cur, sub: next * d });
      cur -= next * d;
    }
    end = pos;
    if (pos < intLength - 1) continue;
    if (limit !== null && pos - intLength + 1 === limit.places + 1) {
      cut = limit;
      break;
    }
    // A positive dividend reaches remainder 0 only after a subtraction: here the steps are not empty.
    if (pos >= digits.length - 1 && cur === 0n) break;
  }
  const firstStep = steps[0];
  if (firstStep === undefined) throw new RangeError('longDivision: the quotient has no nonzero digit within places + 1 places');

  const sheet = new Sheet();
  // Row 0: the dividend; the zeros its first partial dividend needs are written after its comma (3 : 8 → «3,0»).
  const shownLength = Math.max(digits.length, firstStep.pos + 1);
  sheet.number(0, digits.length, digits, 'given', shownLength > intLength ? intLength - 1 : -1);
  for (let pos = digits.length; pos < shownLength; pos++) sheet.put(0, pos + 1, '0', 'work');
  const corner = shownLength + 1;
  sheet.number(0, corner + String(d).length - 1, String(d), 'given');
  // Row 1: the quotient — its integer part without leading zeros (at least «0»), the comma, the places.
  const wholeDigits = quotient.slice(0, intLength).join('').replace(/^0+(?=\d)/, '');
  const quotientText = wholeDigits + quotient.slice(intLength).join('');
  const quotientComma = end >= intLength ? wholeDigits.length - 1 : -1;
  sheet.number(1, corner + quotientText.length - 1, quotientText, 'result', quotientComma);
  sheet.rule(0, corner, corner + Math.max(String(d).length, quotientText.length) - 1);

  // The steps: row 2i holds the partial dividend (row 0 for the first), row 2i + 1 the subtrahend, then the remainder.
  steps.forEach((s, i) => {
    const right = s.pos + 1;
    const minuend = String(s.minuend);
    const sub = String(s.sub);
    if (i > 0) sheet.number(2 * i, right, minuend, 'work');
    // Left of the partial dividend, so drawn half a cell up it never stands under one of its digits (L-R24).
    sheet.put(2 * i + 1, i === 0 ? 0 : right - minuend.length, MINUS, 'sign');
    sheet.number(2 * i + 1, right, sub, 'work');
    sheet.rule(2 * i + 1, right - minuend.length + 1, right);
  });
  sheet.number(2 * steps.length, end + 1, String(cur), 'work');

  if (cut !== null) {
    // Half up: the digit after the kept places decides.
    const kept = BigInt(quotientText.slice(0, -1)) + (next >= 5n ? 1n : 0n);
    notes.push(`Следующая цифра — ${String(next)}: округляем до ${cut.word} — ${decText(kept, cut.places)}.`);
  }
  return sheet.layout('division', { col: corner, rowFrom: 0, rowTo: 1 }, notes);
}
