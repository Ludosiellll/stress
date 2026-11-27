import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MINUS, NBSP } from '../../engine/text';
import { longDivision, longMultiplication, type ColumnCell, type ColumnLayout, type Dec } from './column';

const RUNS = { numRuns: 1000 };
const dec = (digits: number, scale = 0): Dec => ({ digits, scale });
const pow10 = (n: number): bigint => 10n ** BigInt(n);

/**
 * The layout as text, two characters per column: the character of the cell, then what stands on its right border (a
 * comma, the corner «│» or a space). A rule is a line of «─» under its row. Signs are printed in their own row;
 * ColumnWork draws them half a cell higher, between their row and the row above.
 */
function sketch(l: ColumnLayout): string[] {
  const blank = (): string[] => Array.from({ length: l.cols * 2 }, () => ' ');
  const out: string[] = [];
  for (let row = 0; row < l.rows; row++) {
    const line = blank();
    for (const c of l.cells) {
      if (c.row !== row) continue;
      line[c.col * 2] = c.ch;
      if (c.comma) line[c.col * 2 + 1] = ',';
    }
    if (l.corner !== null && row >= l.corner.rowFrom && row <= l.corner.rowTo) line[l.corner.col * 2 - 1] = '│';
    out.push(line.join('').trimEnd());
    const rules = l.rules.filter((r) => r.row === row);
    if (rules.length === 0) continue;
    const under = blank();
    for (const r of rules) for (let col = r.colFrom; col <= r.colTo; col++) under.splice(col * 2, 2, '─', '─');
    if (l.corner !== null && row >= l.corner.rowFrom && row < l.corner.rowTo) under[l.corner.col * 2 - 1] = '│';
    out.push(under.join('').trimEnd());
  }
  return out;
}

const rowCells = (l: ColumnLayout, row: number, keep: (c: ColumnCell) => boolean = () => true): ColumnCell[] =>
  l.cells.filter((c) => c.row === row && keep(c)).sort((x, y) => x.col - y.col);

interface Num {
  /** The digits as an integer, the comma ignored. */
  int: bigint;
  /** Digits after the comma. */
  scale: number;
  left: number;
  right: number;
  /** As written: «15,384». */
  text: string;
}

/** The digits of the cells as one number; they stand in consecutive columns, a comma at most once and not last. */
function readNumber(cells: readonly ColumnCell[]): Num {
  expect(cells.length).toBeGreaterThan(0);
  const left = cells[0]?.col ?? -1;
  let text = '';
  let scale = 0;
  let comma = false;
  for (const [i, c] of cells.entries()) {
    expect(c.col).toBe(left + i);
    expect(c.ch).toMatch(/^\d$/);
    text += c.ch;
    if (comma) scale += 1;
    if (c.comma) {
      expect(comma).toBe(false);
      comma = true;
      text += ',';
    }
  }
  expect(comma && scale === 0).toBe(false);
  return { int: BigInt(text.replace(',', '')), scale, left, right: left + cells.length - 1, text };
}

/** Cells inside rows × cols, one per place, one character each, commas only on digits; rules inside; no empty edge. */
function checkGrid(l: ColumnLayout): void {
  const taken = new Set<number>();
  for (const c of l.cells) {
    expect(c.row >= 0 && c.row < l.rows && c.col >= 0 && c.col < l.cols).toBe(true);
    expect(taken.has(c.row * l.cols + c.col)).toBe(false);
    taken.add(c.row * l.cols + c.col);
    expect(c.ch).toMatch(/^[0-9×+−]$/);
    expect(c.comma && !/^\d$/.test(c.ch)).toBe(false);
  }
  for (const r of l.rules) expect(r.row >= 0 && r.row < l.rows && r.colFrom >= 0 && r.colFrom <= r.colTo && r.colTo < l.cols).toBe(true);
  expect(Math.max(...l.cells.map((c) => c.row))).toBe(l.rows - 1);
  expect(Math.max(...l.cells.map((c) => c.col))).toBe(l.cols - 1);
  expect(l.notes.length).toBeLessThanOrEqual(2);
  // A sign is drawn half a cell up: no digit of the row above stands in its column (L-R24).
  for (const s of l.cells.filter((c) => c.role === 'sign')) expect(l.cells.some((c) => c.row === s.row - 1 && c.col === s.col)).toBe(false);
}

/** A number as written by hand: no leading zeros but a single 0 before the comma. */
const WRITTEN = /^(0|[1-9]\d*)(,\d+)?$/;

/** «знак» after k, written apart from engine/text.ts. */
const SIGN_WORD = ['знаков', 'знак', 'знака', 'знака', 'знака', 'знаков'];
const signWord = (k: number): string => SIGN_WORD[k] ?? 'знаков';
const ROUND_TO = ['целых', 'десятых', 'сотых', 'тысячных'];

/** int / 10^scale in Russian notation: the comma, digit groups from 10 000 on (written apart from engine/text.ts). */
function ruDec(int: bigint, scale: number): string {
  const whole = String(int / pow10(scale));
  const grouped =
    whole.length < 5
      ? whole
      : whole
          .split('')
          .map((ch, i) => (i > 0 && (whole.length - i) % 3 === 0 ? NBSP + ch : ch))
          .join('');
  return scale === 0 ? grouped : `${grouped},${String(int % pow10(scale)).padStart(scale, '0')}`;
}

function checkMultiplication(a: Dec, b: Dec): ColumnLayout {
  const l = longMultiplication(a, b);
  expect(l.kind).toBe('multiplication');
  expect(l.corner).toBeNull();
  checkGrid(l);
  const right = l.cols - 1;
  // Rows 0–1: the factors, right-aligned as integers, the commas flagged; «×» in column 0.
  const first = rowCells(l, 0);
  const top = readNumber(first);
  expect(first.every((c) => c.role === 'given')).toBe(true);
  expect([top.int, top.scale, top.right]).toEqual([BigInt(a.digits), a.scale, right]);
  expect(top.text).toMatch(WRITTEN);
  const [times, ...second] = rowCells(l, 1);
  expect(times).toEqual({ row: 1, col: 0, ch: '×', role: 'sign', comma: false });
  const bottom = readNumber(second);
  expect(second.every((c) => c.role === 'given')).toBe(true);
  expect([bottom.int, bottom.scale, bottom.right]).toEqual([BigInt(b.digits), b.scale, right]);
  expect(bottom.text).toMatch(WRITTEN);
  // The nonzero digits of the second factor, right to left, with their shift.
  const digitsOfB = bottom.text.replace(',', '').split('').reverse().map((ch) => BigInt(ch));
  const shifts = digitsOfB.flatMap((digit, shift) => (digit === 0n ? [] : [{ digit, shift }]));
  const last = rowCells(l, l.rows - 1);
  const total = readNumber(last);
  expect(last.every((c) => c.role === 'result')).toBe(true);
  expect([total.int, total.scale, total.right]).toEqual([BigInt(a.digits) * BigInt(b.digits), a.scale + b.scale, right]);
  expect(total.text).toMatch(WRITTEN);
  if (shifts.length === 1) {
    // The only partial product is the total.
    expect(l.rows).toBe(3);
    expect(l.rules).toEqual([{ row: 1, colFrom: 1, colTo: right }]);
  } else {
    expect(l.rows).toBe(shifts.length + 3);
    let sum = 0n;
    shifts.forEach(({ digit, shift }, i) => {
      const row = 2 + i;
      // «+» stands once, between the first two partial products.
      expect(rowCells(l, row, (c) => c.role === 'sign')).toEqual(i === 1 ? [{ row, col: 0, ch: '+', role: 'sign', comma: false }] : []);
      const work = rowCells(l, row, (c) => c.role !== 'sign');
      expect(work.every((c) => c.role === 'work')).toBe(true);
      const partial = readNumber(work);
      expect([partial.int, partial.scale, partial.right]).toEqual([BigInt(a.digits) * digit, 0, right - shift]);
      expect(partial.text).toMatch(WRITTEN);
      sum += partial.int * pow10(shift);
    });
    expect(sum).toBe(total.int);
    expect(l.rules).toEqual([
      { row: 1, colFrom: 1, colTo: right },
      { row: shifts.length + 1, colFrom: 1, colTo: right },
    ]);
  }
  const k = a.scale + b.scale;
  expect(l.notes).toEqual(k === 0 ? [] : [`В множителях вместе ${String(k)} ${signWord(k)} после запятой — столько же отделяем в ответе.`]);
  return l;
}

function checkDivision(dividend: Dec, divisor: Dec, places: number | null): ColumnLayout {
  const l = longDivision(dividend, divisor, { places });
  expect(l.kind).toBe('division');
  checkGrid(l);
  const corner = l.corner ?? { col: -1, rowFrom: -1, rowTo: -1 };
  expect([corner.rowFrom, corner.rowTo]).toEqual([0, 1]);
  const at = corner.col;
  const d = BigInt(divisor.digits);
  // The dividend with its comma moved by the divisor's places: value = movedInt / 10^movedScale.
  const k = divisor.scale;
  const moved =
    dividend.scale >= k
      ? { int: BigInt(dividend.digits), scale: dividend.scale - k }
      : { int: BigInt(dividend.digits) * pow10(k - dividend.scale), scale: 0 };
  // Row 0: column 0 empty, the dividend from column 1 (zeros added after its comma are work), the divisor after the corner.
  const dividendCells = rowCells(l, 0, (c) => c.col < at);
  const top = readNumber(dividendCells);
  expect([top.left, top.right]).toEqual([1, at - 1]);
  expect(top.text).toMatch(WRITTEN);
  expect(top.int * pow10(moved.scale)).toBe(moved.int * pow10(top.scale));
  const givenLength = Math.max(String(moved.int).length, moved.scale + 1);
  dividendCells.forEach((c, i) => {
    expect(c.role).toBe(i < givenLength ? 'given' : 'work');
    if (i >= givenLength) expect(c.ch).toBe('0');
  });
  const divisorCells = rowCells(l, 0, (c) => c.col >= at);
  const shown = readNumber(divisorCells);
  expect(divisorCells.every((c) => c.role === 'given')).toBe(true);
  expect([shown.int, shown.scale, shown.left]).toEqual([d, 0, at]);
  // Row 1 to the right: the quotient under the divisor, a rule between them.
  const quotientCells = rowCells(l, 1, (c) => c.col >= at);
  const q = readNumber(quotientCells);
  expect(quotientCells.every((c) => c.role === 'result')).toBe(true);
  expect(q.left).toBe(at);
  expect(q.text).toMatch(WRITTEN);
  expect(l.rules.filter((r) => r.row === 0)).toEqual([{ row: 0, colFrom: at, colTo: at + Math.max(divisorCells.length, quotientCells.length) - 1 }]);
  // The quotient below one: «0,» and as many zeros as places before the first nonzero digit.
  if (moved.int < d * pow10(moved.scale)) {
    let t = 1;
    while (moved.int * pow10(t) < d * pow10(moved.scale)) t += 1;
    expect(q.text).toMatch(new RegExp(`^0,0{${String(t - 1)}}[1-9]`));
  } else {
    expect(q.text[0]).not.toBe('0');
  }
  // The steps: a subtrahend for each nonzero digit of the quotient, in order.
  const steps = (l.rows - 1) / 2;
  const nonzero = q.text.split('').filter((ch) => /[1-9]/.test(ch)).map((ch) => BigInt(ch));
  expect(steps).toBe(nonzero.length);
  /** The digit brought down from column col: the dividend's, or 0 past its end. */
  const stream = (col: number): bigint => BigInt(dividendCells.find((c) => c.col === col)?.ch ?? '0');
  for (let i = 0; i < steps; i++) {
    const row = 2 * i + 1;
    const subCells = rowCells(l, row, (c) => c.role !== 'sign' && (i > 0 || c.col < at));
    const sub = readNumber(subCells);
    expect(subCells.every((c) => c.role === 'work')).toBe(true);
    expect(sub.int).toBe((nonzero[i] ?? -1n) * d);
    const rules = l.rules.filter((r) => r.row === row);
    expect(rules).toHaveLength(1);
    const rule = rules[0] ?? { row, colFrom: -1, colTo: -1 };
    expect(rule.colTo).toBe(sub.right);
    // The rule is as wide as the partial dividend above the subtrahend.
    // In row 0 the partial dividend may end at the dividend's comma: read its digits only.
    const minuendCells =
      i === 0
        ? dividendCells.filter((c) => c.col >= rule.colFrom && c.col <= rule.colTo).map((c) => ({ ...c, comma: false }))
        : rowCells(l, row - 1);
    const minuend = readNumber(minuendCells);
    expect([minuend.left, minuend.right]).toEqual([rule.colFrom, rule.colTo]);
    expect(minuend.text[0]).not.toBe('0');
    if (i > 0) expect(minuendCells.every((c) => c.role === 'work')).toBe(true);
    // The minus: in the subtrahend's row, one column left of the partial dividend — the first step in column 0, left of
    // the dividend (L-R24); so it is left of both numbers.
    const minus = i === 0 ? 0 : minuend.left - 1;
    expect(rowCells(l, row, (c) => c.role === 'sign')).toEqual([{ row, col: minus, ch: MINUS, role: 'sign', comma: false }]);
    expect(minus < minuend.left && minus < sub.left).toBe(true);
    const rest = minuend.int - sub.int;
    expect(rest >= 0n && rest < d).toBe(true);
    // The next row: the remainder with the digits brought down beside it.
    const nextCells = rowCells(l, row + 1);
    const next = readNumber(nextCells);
    expect(nextCells.every((c) => c.role === 'work')).toBe(true);
    expect(next.text).toMatch(/^(0|[1-9]\d*)$/);
    expect(next.right).toBeGreaterThanOrEqual(sub.right);
    let expected = rest;
    for (let col = sub.right + 1; col <= next.right; col++) expected = expected * 10n + stream(col);
    expect(next.int).toBe(expected);
  }
  // The last row is the remainder: quotient × divisor + remainder = dividend, at the quotient's last place.
  const remainder = readNumber(rowCells(l, l.rows - 1));
  expect(remainder.int < d).toBe(true);
  const integerDigits = top.right - top.scale;
  expect(q.scale).toBe(remainder.right - integerDigits);
  let dividendThere = 0n;
  for (let col = 1; col <= remainder.right; col++) dividendThere = dividendThere * 10n + stream(col);
  expect(q.int * d + remainder.int).toBe(dividendThere);
  // Places of the quotient: until the remainder is 0, with `places` until places + 1 digits after the comma.
  let exact = moved.scale;
  while ((moved.int * pow10(exact - moved.scale)) % d !== 0n && (places === null || exact < places + 1)) exact += 1;
  const placesShown = places === null ? exact : Math.min(exact, places + 1);
  expect(q.scale).toBe(placesShown);
  if (q.scale >= moved.scale) expect(q.int * d + remainder.int).toBe(moved.int * pow10(q.scale - moved.scale));
  if (places === null) expect(remainder.int).toBe(0n);
  const cut = places !== null && q.scale === places + 1;
  const notes: string[] = [];
  if (k > 0) notes.push(`Перенеси запятую в обоих числах на ${String(k)} ${signWord(k)} вправо: ${ruDec(moved.int, moved.scale)} : ${String(d)}.`);
  if (cut) {
    const next = q.int % 10n;
    const rounded = q.int / 10n + (next >= 5n ? 1n : 0n);
    notes.push(`Следующая цифра — ${String(next)}: округляем до ${ROUND_TO[places] ?? '?'} — ${ruDec(rounded, places)}.`);
  }
  expect(l.notes).toEqual(notes);
  return l;
}

/** Strips zeros after the comma: 4,50 → 4,5 (the generators state their decimals this way). */
function normal(digits: number, scale: number): Dec {
  let n = digits;
  let s = scale;
  while (s > 0 && n % 10 === 0) {
    n /= 10;
    s -= 1;
  }
  return dec(n, s);
}

const int = (min: number, max: number) => fc.integer({ min, max });
const notTen = (min: number, max: number) => int(min, max).filter((x) => x % 10 !== 0);

/** Factors of `w_mul` and `w_muldec` (§2.8): none ends in a zero digit. */
const mulFactors: fc.Arbitrary<[Dec, Dec]> = fc.oneof(
  fc.tuple(notTen(12, 99), int(3, 9)).map(([a, b]): [Dec, Dec] => [dec(a), dec(b)]),
  fc.tuple(notTen(101, 999), int(3, 9)).map(([a, b]): [Dec, Dec] => [dec(a), dec(b)]),
  fc.tuple(notTen(12, 99), notTen(12, 99)).map(([a, b]): [Dec, Dec] => [dec(a), dec(b)]),
  fc.tuple(notTen(101, 999), notTen(12, 99)).map(([a, b]): [Dec, Dec] => [dec(a), dec(b)]),
  fc.tuple(notTen(1001, 9999), notTen(12, 99)).map(([a, b]): [Dec, Dec] => [dec(a), dec(b)]),
  fc.tuple(notTen(101, 999), notTen(101, 999)).map(([a, b]): [Dec, Dec] => [dec(a), dec(b)]),
  fc.tuple(notTen(101, 999), int(1, 2), int(2, 9)).map(([x, k, b]): [Dec, Dec] => [dec(x, k), dec(b)]),
  fc.tuple(notTen(101, 999), notTen(11, 49)).map(([x, b]): [Dec, Dec] => [dec(x, 2), dec(b)]),
  fc
    .tuple(notTen(12, 999), notTen(12, 99), fc.constantFrom<[number, number]>([1, 1], [1, 2], [2, 1]))
    .map(([x, y, [k, m]]): [Dec, Dec] => [dec(x, k), dec(y, m)]),
);

interface DivCase {
  dividend: Dec;
  divisor: Dec;
  places: number | null;
}
const terminates = (a: number, b: number, places: number): boolean => (BigInt(a) * pow10(places)) % BigInt(b) === 0n;
const byProduct = (b: number, q: number) => ({ dividend: dec(b * q), divisor: dec(b), places: null });

/** Dividends and divisors of `w_div` and `w_divdec` (§2.8). */
const divCases: fc.Arbitrary<DivCase> = fc.oneof(
  fc.tuple(int(3, 9), int(34, 199)).filter(([b, q]) => b * q >= 100 && b * q <= 999).map(([b, q]) => byProduct(b, q)),
  fc.tuple(int(3, 9), int(201, 1999)).filter(([b, q]) => b * q >= 1000 && b * q <= 9999).map(([b, q]) => byProduct(b, q)),
  fc.tuple(notTen(12, 49), int(23, 199)).filter(([b, q]) => b * q >= 1000 && b * q <= 9999).map(([b, q]) => byProduct(b, q)),
  fc.tuple(notTen(12, 99), int(101, 999)).filter(([b, q]) => b * q >= 10_000 && b * q <= 99_999).map(([b, q]) => byProduct(b, q)),
  fc.tuple(notTen(101, 250), int(23, 199)).filter(([b, q]) => b * q >= 10_000 && b * q <= 99_999).map(([b, q]) => byProduct(b, q)),
  fc.tuple(notTen(2, 999), int(1, 2), int(2, 12)).map(([y, k, b]) => ({ dividend: normal(y * b, k), divisor: dec(b), places: null })),
  fc
    .tuple(int(3, 999), fc.constantFrom(4, 8, 16, 25, 40, 125))
    .filter(([a, b]) => a % b !== 0 && terminates(a, b, 3))
    .map(([a, b]) => ({ dividend: dec(a), divisor: dec(b), places: null })),
  fc
    .tuple(fc.constantFrom(2, 4, 5, 8, 12, 15, 25, 35, 125), int(1, 3), int(2, 400))
    .map(([y, k, q]) => ({ dividend: normal(q * y, k), divisor: dec(y, k), places: null })),
  fc.tuple(notTen(12, 99), notTen(12, 199)).map(([y, z]) => ({ dividend: normal(y * z, 2), divisor: dec(y, 1), places: null })),
  fc
    .tuple(int(10, 999), fc.constantFrom(3, 6, 7, 9, 11, 12, 13))
    .filter(([a, b]) => !terminates(a, b, 20))
    .map(([a, b]) => ({ dividend: dec(a), divisor: dec(b), places: 2 })),
);

/** The integer part of the dividend below the divisor: 3 : 8, 2,4 : 8, 0,24 : 8. */
const belowOne: fc.Arbitrary<DivCase> = fc.oneof(
  fc
    .tuple(fc.constantFrom(2, 4, 5, 8, 16, 20, 25, 32, 40, 50, 64, 80, 125, 128, 160, 200, 250), int(0, 2))
    .chain(([b, s]) => int(1, b * 10 ** s - 1).map((x) => ({ dividend: normal(x, s), divisor: dec(b), places: null }))),
  fc
    .tuple(int(3, 99), int(0, 2))
    .chain(([b, s]) => int(1, b * 10 ** s - 1).map((x) => ({ dividend: normal(x, s), divisor: dec(b), places: 3 }))),
);

describe('longMultiplication', () => {
  it('406 × 37: partial products shifted by place, «+» between them, two rules', () => {
    const l = checkMultiplication(dec(406), dec(37));
    expect(sketch(l)).toEqual([
      '      4 0 6',
      '×       3 7',
      '  ──────────',
      '    2 8 4 2',
      '+ 1 2 1 8',
      '  ──────────',
      '  1 5 0 2 2',
    ]);
    expect([l.rows, l.cols]).toEqual([5, 6]);
    expect(l.notes).toEqual([]);
  });

  it('67 × 8: one partial product is the total itself, no «+»', () => {
    const l = checkMultiplication(dec(67), dec(8));
    expect(sketch(l)).toEqual(['    6 7', '×     8', '  ──────', '  5 3 6']);
    expect(l.cells.some((c) => c.ch === '+')).toBe(false);
  });

  it('7,36 × 14 = 103,04: the total keeps as many places as both factors together', () => {
    const l = checkMultiplication(dec(736, 2), dec(14));
    expect(sketch(l)).toEqual([
      '      7,3 6',
      '×       1 4',
      '  ──────────',
      '    2 9 4 4',
      '+   7 3 6',
      '  ──────────',
      '  1 0 3,0 4',
    ]);
    expect(l.notes).toEqual(['В множителях вместе 2 знака после запятой — столько же отделяем в ответе.']);
  });

  it('a factor with 0 inside (305): no row for the 0, the next partial product shifted by two places', () => {
    const l = checkMultiplication(dec(128), dec(305));
    expect(sketch(l)).toEqual([
      '      1 2 8',
      '×     3 0 5',
      '  ──────────',
      '      6 4 0',
      '+ 3 8 4',
      '  ──────────',
      '  3 9 0 4 0',
    ]);
  });

  it('a factor ending in a zero digit is refused: at school its zeros go to the right, §2.8 never gives one (L-R24)', () => {
    for (const [a, b] of [
      [dec(406), dec(370)],
      [dec(67), dec(30)],
      [dec(120), dec(3)],
      [dec(250), dec(40)],
      [dec(1200), dec(30)],
      [dec(250, 2), dec(3)],
      [dec(736, 2), dec(30, 1)],
    ] as const) {
      expect(() => longMultiplication(a, b)).toThrow(RangeError);
      expect(() => longMultiplication(b, a)).toThrow(RangeError);
    }
    // A zero inside a factor, or before its comma, is fine.
    expect(() => longMultiplication(dec(406), dec(305))).not.toThrow();
    expect(() => longMultiplication(dec(5, 2), dec(3))).not.toThrow();
  });

  it('leading and trailing zeros of the total are written as by hand: 0,15 × 2 = 0,30; 0,12 × 0,13 = 0,0156', () => {
    const l = checkMultiplication(dec(15, 2), dec(2));
    expect(sketch(l)).toEqual(['  0,1 5', '×     2', '  ──────', '  0,3 0']);
    expect(sketch(checkMultiplication(dec(12, 2), dec(13, 2)))).toEqual([
      '      0,1 2',
      '×     0,1 3',
      '  ──────────',
      '        3 6',
      '+     1 2',
      '  ──────────',
      '  0,0 1 5 6',
    ]);
    expect(checkMultiplication(dec(12, 2), dec(13, 2)).notes).toEqual([
      'В множителях вместе 4 знака после запятой — столько же отделяем в ответе.',
    ]);
    expect(checkMultiplication(dec(5, 1), dec(3)).notes).toEqual(['В множителях вместе 1 знак после запятой — столько же отделяем в ответе.']);
  });

  it('three partial products: «+» once, a rule under the last', () => {
    const l = checkMultiplication(dec(456), dec(789));
    expect(l.rows).toBe(6);
    expect(l.cells.filter((c) => c.ch === '+')).toEqual([{ row: 3, col: 0, ch: '+', role: 'sign', comma: false }]);
  });

  it('factors are positive decimals', () => {
    for (const [a, b] of [
      [dec(0), dec(3)],
      [dec(3), dec(-1)],
      [dec(2.5), dec(3)],
      [dec(25, -1), dec(3)],
      [dec(25, 0.5), dec(3)],
      [dec(Number.MAX_SAFE_INTEGER + 1), dec(3)],
    ] as const) {
      expect(() => longMultiplication(a, b)).toThrow(RangeError);
      expect(() => longMultiplication(b, a)).toThrow(RangeError);
    }
  });

  it('property: factors in rows 0–1, each partial product is the first factor times a digit, shifted; they sum to the total', () => {
    fc.assert(
      fc.property(mulFactors, ([a, b]) => {
        checkMultiplication(a, b);
      }),
      RUNS,
    );
  });
});

describe('longDivision', () => {
  it('2484 : 23 = 108: 18 is less than the divisor — 0 in the quotient, the next digit comes down into the same row', () => {
    const l = checkDivision(dec(2484), dec(23), null);
    expect(sketch(l)).toEqual([
      '  2 4 8 4│2 3',
      '         │──────',
      '− 2 3    │1 0 8',
      '  ────',
      '    1 8 4',
      '  − 1 8 4',
      '    ──────',
      '        0',
    ]);
    expect(l.corner).toEqual({ col: 5, rowFrom: 0, rowTo: 1 });
    expect([l.rows, l.cols]).toEqual([5, 8]);
    expect(l.notes).toEqual([]);
  });

  it('1728 : 48 = 36 as in the mockup frame', () => {
    expect(sketch(checkDivision(dec(1728), dec(48), null))).toEqual([
      '  1 7 2 8│4 8',
      '         │────',
      '− 1 4 4  │3 6',
      '  ──────',
      '    2 8 8',
      '  − 2 8 8',
      '    ──────',
      '        0',
    ]);
  });

  it('3 : 8 = 0,375: «0,» first, a zero after the comma makes the first partial dividend, zeros come down after', () => {
    const l = checkDivision(dec(3), dec(8), null);
    expect(sketch(l)).toEqual([
      '  3,0│8',
      '     │────────',
      '− 2 4│0,3 7 5',
      '  ────',
      '    6 0',
      '  − 5 6',
      '    ────',
      '      4 0',
      '    − 4 0',
      '      ────',
      '        0',
    ]);
    expect(rowCells(l, 0).map((c) => c.role)).toEqual(['given', 'work', 'given']);
  });

  it('2,4 : 8 = 0,3 and 0,24 : 8 = 0,03: a digit taken from the fraction without a step gives one more 0', () => {
    expect(sketch(checkDivision(dec(24, 1), dec(8), null))).toEqual(['  2,4│8', '     │────', '− 2 4│0,3', '  ────', '    0']);
    expect(sketch(checkDivision(dec(24, 2), dec(8), null))).toEqual([
      '  0,2 4│8',
      '       │──────',
      '−   2 4│0,0 3',
      '    ────',
      '      0',
    ]);
  });

  it('the minus stands left of the partial dividend, never under its digit: 1000 : 8, 100 : 4, 0,24 : 8, 1 : 7', () => {
    expect(sketch(checkDivision(dec(1000), dec(8), null))).toEqual([
      '  1 0 0 0│8',
      '         │──────',
      '−   8    │1 2 5',
      '  ────',
      '    2 0',
      '  − 1 6',
      '    ────',
      '      4 0',
      '    − 4 0',
      '      ────',
      '        0',
    ]);
    expect(sketch(checkDivision(dec(100), dec(4), null))).toEqual([
      '  1 0 0│4',
      '       │────',
      '−   8  │2 5',
      '  ────',
      '    2 0',
      '  − 2 0',
      '    ────',
      '      0',
    ]);
    expect(sketch(checkDivision(dec(24, 2), dec(8), null))[2]).toBe('−   2 4│0,0 3');
    const l = checkDivision(dec(1), dec(7), 2);
    expect(sketch(l)).toEqual([
      '  1,0│7',
      '     │────────',
      '−   7│0,1 4 2',
      '  ────',
      '    3 0',
      '  − 2 8',
      '    ────',
      '      2 0',
      '    − 1 4',
      '      ────',
      '        6',
    ]);
    expect(l.notes).toEqual(['Следующая цифра — 2: округляем до сотых — 0,14.']);
  });

  it('1,26 : 0,035 = 36: the comma moves in both numbers, the layout shows 1260 : 35', () => {
    const l = checkDivision(dec(126, 2), dec(35, 3), null);
    expect(sketch(l)).toEqual([
      '  1 2 6 0│3 5',
      '         │────',
      '− 1 0 5  │3 6',
      '  ──────',
      '    2 1 0',
      '  − 2 1 0',
      '    ──────',
      '        0',
    ]);
    expect(l.notes).toEqual(['Перенеси запятую в обоих числах на 3 знака вправо: 1260 : 35.']);
    expect(checkDivision(dec(1265, 2), dec(5, 1), null).notes).toEqual(['Перенеси запятую в обоих числах на 1 знак вправо: 126,5 : 5.']);
    expect(longDivision(dec(4321), dec(5, 1), { places: null }).notes).toEqual([
      `Перенеси запятую в обоих числах на 1 знак вправо: 43${NBSP}210 : 5.`,
    ]);
  });

  it('200 : 13 to hundredths: the quotient is written to three places, the note rounds it', () => {
    const l = checkDivision(dec(200), dec(13), 2);
    expect(sketch(l)).toEqual([
      '  2 0 0│1 3',
      '       │──────────',
      '− 1 3  │1 5,3 8 4',
      '  ────',
      '    7 0',
      '  − 6 5',
      '    ────',
      '      5 0',
      '    − 3 9',
      '      ────',
      '      1 1 0',
      '    − 1 0 4',
      '      ──────',
      '          6 0',
      '        − 5 2',
      '          ────',
      '            8',
    ]);
    expect(l.notes).toEqual(['Следующая цифра — 4: округляем до сотых — 15,38.']);
  });

  it('a quotient with 0 inside and at the end: 8240 : 4 = 2060', () => {
    expect(sketch(checkDivision(dec(8240), dec(4), null))).toEqual([
      '  8 2 4 0│4',
      '         │────────',
      '− 8      │2 0 6 0',
      '  ──',
      '    2 4',
      '  − 2 4',
      '    ────',
      '        0',
    ]);
  });

  it('a dividend shorter than the divisor: 7 : 25 = 0,28; 12 : 125 = 0,096', () => {
    expect(sketch(checkDivision(dec(7), dec(25), null))).toEqual([
      '  7,0│2 5',
      '     │──────',
      '− 5 0│0,2 8',
      '  ────',
      '  2 0 0',
      '− 2 0 0',
      '  ──────',
      '      0',
    ]);
    expect(sketch(checkDivision(dec(12), dec(125), null))).toEqual([
      '  1 2,0 0│1 2 5',
      '         │────────',
      '− 1 1 2 5│0,0 9 6',
      '  ────────',
      '      7 5 0',
      '    − 7 5 0',
      '      ──────',
      '          0',
    ]);
  });

  it('a division that ends at the places limit needs no rounding note; one digit more does', () => {
    expect(sketch(checkDivision(dec(9), dec(4), 2))).toEqual([
      '  9│4',
      '   │──────',
      '− 8│2,2 5',
      '  ──',
      '  1 0',
      '−   8',
      '  ────',
      '    2 0',
      '  − 2 0',
      '    ────',
      '      0',
    ]);
    expect(longDivision(dec(9), dec(4), { places: 2 }).notes).toEqual([]);
    expect(longDivision(dec(8), dec(4), { places: 0 }).notes).toEqual([]);
    expect(checkDivision(dec(1), dec(8), 2).notes).toEqual(['Следующая цифра — 5: округляем до сотых — 0,13.']);
  });

  it('places: 0 rounds to whole numbers', () => {
    const l = checkDivision(dec(200), dec(13), 0);
    expect(rowCells(l, 1, (c) => c.col >= 4).map((c) => c.ch + (c.comma ? ',' : ''))).toEqual(['1', '5,', '3']);
    expect(l.notes).toEqual(['Следующая цифра — 3: округляем до целых — 15.']);
    expect(checkDivision(dec(7), dec(2), 0).notes).toEqual(['Следующая цифра — 5: округляем до целых — 4.']);
    expect(checkDivision(dec(1), dec(7), 1).notes).toEqual(['Следующая цифра — 4: округляем до десятых — 0,1.']);
    expect(checkDivision(dec(2), dec(3), 3).notes).toEqual(['Следующая цифра — 6: округляем до тысячных — 0,667.']);
  });

  it('both notes together: the comma moves, then the quotient is rounded', () => {
    expect(checkDivision(dec(2), dec(3, 1), 2).notes).toEqual([
      'Перенеси запятую в обоих числах на 1 знак вправо: 20 : 3.',
      'Следующая цифра — 6: округляем до сотых — 6,67.',
    ]);
  });

  it('refuses what cannot be written: no positive decimals, a bad `places`, an endless quotient, a quotient that rounds to 0', () => {
    expect(() => longDivision(dec(0), dec(3), { places: null })).toThrow(RangeError);
    expect(() => longDivision(dec(3), dec(0), { places: null })).toThrow(RangeError);
    expect(() => longDivision(dec(3), dec(2, -1), { places: null })).toThrow(RangeError);
    for (const places of [-1, 1.5, 4, Number.NaN]) expect(() => longDivision(dec(3), dec(8), { places })).toThrow(RangeError);
    expect(() => longDivision(dec(1), dec(3), { places: null })).toThrow(RangeError);
    expect(() => longDivision(dec(1), dec(3000), { places: 2 })).toThrow(RangeError);
    expect(sketch(checkDivision(dec(1), dec(101), 2))[0]).toBe('  1,0 0 0│1 0 1');
  });

  it('property: each subtrahend is a quotient digit times the divisor, remainders below it, quotient × divisor + remainder = dividend', () => {
    fc.assert(
      fc.property(divCases, ({ dividend, divisor, places }) => {
        checkDivision(dividend, divisor, places);
      }),
      RUNS,
    );
  });

  it('property: a dividend whose integer part is below the divisor gives «0,» and the right number of zeros after it', () => {
    fc.assert(
      fc.property(belowOne, ({ dividend, divisor, places }) => {
        const q = rowCells(checkDivision(dividend, divisor, places), 1, (c) => c.role === 'result');
        expect(q[0]).toMatchObject({ ch: '0', comma: true });
      }),
      RUNS,
    );
  });
});
