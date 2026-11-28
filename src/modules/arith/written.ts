/**
 * «Счёт на бумаге» (spec §2.8): five patterns of written arithmetic. The text is «Вычисли на бумаге:» and the
 * expression is the one monospace line (Р20); the answer is a number. Four patterns carry the column work of §2.5
 * (shown after a wrong answer, the solution lines under it); w_mixed has none, its solution goes in fractions.
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { decPlaces, fmt, rat, ratDiv, ratMul, ratOfDec } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { UNITS, count } from '../tasks/words';
import { longDivision, longMultiplication, type ColumnLayout, type Dec } from './column';

const SECOND = 1000;
const TEXT = 'Вычисли на бумаге:';
const SIGN = UNITS.sign;

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

/** What a pattern's stage builds: everything of the draft but the time, which the row gives. */
interface Built {
  difficulty: number;
  text: string;
  /** The expression, the one monospace line. */
  line: string;
  answer: AnswerSpec;
  /** The solution lines before the answer line. */
  steps: readonly string[];
  column: ColumnLayout | null;
  params: Readonly<Record<string, number | string>>;
}

function draftOf(row: Row, b: Built): TaskDraft {
  return {
    difficulty: b.difficulty,
    prompt: textPrompt(b.text, [b.line]),
    answer: b.answer,
    solution: [...b.steps, answerLine(b.answer)],
    column: b.column,
    baseLimitMs: row.t * SECOND,
    params: { ...b.params, stage: row.stage },
  };
}

/** A number in Russian notation by fmt's default form: «7,36», «15 022». */
const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);

/** The JS number of a finite decimal, for params: 184/25 → 7.36 (its shortest notation is the decimal itself). */
const toNumber = (r: Rational): number => r.n / r.d;

/** A positive finite decimal as the digits and the scale of its shortest notation: 7,36 → 736 / 10^2. */
function decOf(r: Rational): Dec {
  // Finite: the callers pass the operands of a finite division.
  const scale = decPlaces(r) as number;
  return { digits: (r.n * 10 ** scale) / r.d, scale };
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'written', ...names, source: 'generator', build };
}

// ---------------------------------------------------------------------------------------------------------------
// w_mul — «a × b» in a column

interface MulRow extends Row {
  a: readonly [number, number];
  b: readonly [number, number];
}

const MUL_ROWS: readonly MulRow[] = [
  { stage: 0, d: 850, t: 45, a: [12, 99], b: [3, 9] },
  { stage: 1, d: 920, t: 60, a: [101, 999], b: [3, 9] },
  { stage: 2, d: 1020, t: 90, a: [12, 99], b: [12, 99] },
  { stage: 3, d: 1120, t: 120, a: [101, 999], b: [12, 99] },
  { stage: 4, d: 1220, t: 150, a: [1001, 9999], b: [12, 99] },
  { stage: 5, d: 1320, t: 180, a: [101, 999], b: [101, 999] },
];
/** +40 when a has a digit 0 inside. */
const ZERO_IN_A_BONUS = 40;

/**
 * a times each digit of b from the right, and where each partial product ends. The spec's «пишем со сдвигом на
 * разряд» is false for a zero digit of b (L-R29): the line says where the product ends, as the tip of §2.13 does, and
 * a zero digit of b gets no row — the line says so. One digit of b: the product itself.
 */
function mulSteps(a: number, b: number): string[] {
  const total = show(a * b);
  if (b < 10) return [`${show(a)} × ${show(b)} = ${total}.`];
  // The digits of b from the units up; b does not end in 0 and its first digit is not 0.
  const digits = String(b);
  const digit = (place: number): number => Number(digits.charAt(digits.length - 1 - place));
  const times = (place: number): string => `${show(a)} × ${String(digit(place))} = ${show(a * digit(place))}`;
  let others: string;
  if (digits.length === 2) others = `${times(1)} — сдвигаем влево: конец под цифрой десятков.`;
  else if (digit(1) !== 0) others = `${times(1)} — конец под цифрой десятков, ${times(2)} — под цифрой сотен.`;
  else others = `Цифра десятков в ${show(b)} — 0: строку не пишем; ${times(2)} — конец под цифрой сотен.`;
  return [`${times(0)}.`, others, `Складываем: ${total}.`];
}

function mulBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(MUL_ROWS, targetD, rng);
  const a = rng.int(row.a[0], row.a[1]);
  const b = rng.int(row.b[0], row.b[1]);
  // §2.8: no factor ends in 0 (the column refuses one, L-R24).
  if (a % 10 === 0 || b % 10 === 0) return null;
  return draftOf(row, {
    difficulty: row.d + (String(a).includes('0') ? ZERO_IN_A_BONUS : 0),
    text: TEXT,
    line: `${show(a)} × ${show(b)}`,
    answer: numberAnswer(rat(a * b)),
    steps: mulSteps(a, b),
    column: longMultiplication({ digits: a, scale: 0 }, { digits: b, scale: 0 }),
    params: { kind: 'mul', a, b },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// w_muldec — «a × b» with decimals

const MULDEC_ROWS: readonly Row[] = [
  { stage: 0, d: 1050, t: 75 },
  { stage: 1, d: 1200, t: 120 },
  { stage: 2, d: 1320, t: 150 },
];

/** The factors: a = x / 10^k and b = y / 10^m (m = 0: an integer b), or null for k + m > 3 at stage 2. */
function mulDecFactors(stage: number, rng: Rng): [Dec, Dec] | null {
  switch (stage) {
    case 0:
      return [{ digits: rng.int(101, 999), scale: rng.int(1, 2) }, { digits: rng.int(2, 9), scale: 0 }];
    case 1:
      return [{ digits: rng.int(101, 999), scale: 2 }, { digits: rng.int(11, 49), scale: 0 }];
    default: {
      // k, m of {1, 2} with k + m ≤ 3: the three pairs equally often.
      const [k, m] = [rng.int(1, 2), rng.int(1, 2)];
      if (k + m > 3) return null;
      return [{ digits: rng.int(12, 999), scale: k }, { digits: rng.int(12, 99), scale: m }];
    }
  }
}

function mulDecBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(MULDEC_ROWS, targetD, rng);
  const factors = mulDecFactors(row.stage, rng);
  // §2.8: x and y are not multiples of 10, an integer b neither.
  if (factors === null || factors[0].digits % 10 === 0 || factors[1].digits % 10 === 0) return null;
  const [x, y] = factors;
  const [a, b] = [ratOfDec(x.digits, x.scale), ratOfDec(y.digits, y.scale)];
  const product = ratMul(a, b);
  const places = x.scale + y.scale;
  // The column writes the total in full («184,00»); the answer drops the zeros at the end («184»).
  const written = fmt(ratOfDec(x.digits * y.digits, places), 'decimal', places);
  const separated = written === show(product) ? written : `${written} = ${show(product)}`;
  return draftOf(row, {
    difficulty: row.d,
    text: TEXT,
    line: `${show(a)} × ${show(b)}`,
    answer: numberAnswer(product),
    steps: [
      `Умножь как целые: ${show(x.digits)} × ${show(y.digits)} = ${show(x.digits * y.digits)}.`,
      `В множителях вместе ${count(places, SIGN)} после запятой — отделяем столько же: ${separated}.`,
    ],
    column: longMultiplication(x, y),
    params: { kind: 'mul', a: toNumber(a), b: toNumber(b) },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// w_div — «a : b» in a column, without a remainder

interface DivRow extends Row {
  b: readonly [number, number];
  q: readonly [number, number];
  a: readonly [number, number];
}

const DIV_ROWS: readonly DivRow[] = [
  { stage: 0, d: 900, t: 60, b: [3, 9], q: [34, 199], a: [100, 999] },
  { stage: 1, d: 1020, t: 75, b: [3, 9], q: [201, 1999], a: [1000, 9999] },
  { stage: 2, d: 1150, t: 120, b: [12, 49], q: [23, 199], a: [1000, 9999] },
  { stage: 3, d: 1260, t: 150, b: [12, 99], q: [101, 999], a: [10_000, 99_999] },
  { stage: 4, d: 1400, t: 180, b: [101, 250], q: [23, 199], a: [10_000, 99_999] },
];
/** +40 at stages 2–4 when the quotient has a digit 0. */
const ZERO_IN_Q_BONUS = 40;
const BRING_DOWN = 'Сносим цифры по одной; если число меньше делителя — в частном 0.';

/**
 * «Первое неполное делимое — 24: в частном 1, 23 × 1 = 23, остаток 1.» The spec's «{n₁} : {b} = {q₁}, остаток {r₁}»
 * is not an equality when r₁ > 0: the line names the digit of the quotient and the product the column subtracts.
 */
function firstStep(a: number, b: number): string {
  // The shortest beginning of a that is not below b (a ≥ b, so there is one).
  const digits = String(a);
  let n = 0;
  for (let i = 0; n < b; i++) n = n * 10 + Number(digits.charAt(i));
  const q = Math.floor(n / b);
  return `Первое неполное делимое — ${show(n)}: в частном ${String(q)}, ${show(b)} × ${String(q)} = ${show(b * q)}, остаток ${show(n - b * q)}.`;
}

function divBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(DIV_ROWS, targetD, rng);
  const b = rng.int(row.b[0], row.b[1]);
  const q = rng.int(row.q[0], row.q[1]);
  const a = b * q;
  // §2.8: the divisor is not a multiple of 10; the dividend in the range of the stage.
  if (b % 10 === 0 || a < row.a[0] || a > row.a[1]) return null;
  const zero = String(q).includes('0');
  // Stage 1: a quotient with a 0 inside or at the end.
  if (row.stage === 1 && !zero) return null;
  return draftOf(row, {
    difficulty: row.d + (row.stage >= 2 && zero ? ZERO_IN_Q_BONUS : 0),
    text: TEXT,
    line: `${show(a)} : ${show(b)}`,
    answer: numberAnswer(rat(q)),
    steps: [firstStep(a, b), BRING_DOWN],
    column: longDivision({ digits: a, scale: 0 }, { digits: b, scale: 0 }, { places: null }),
    params: { kind: 'div', a, b },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// w_divdec — «a : b» with decimals; stage 4 rounds to hundredths

const DIVDEC_ROWS: readonly Row[] = [
  { stage: 0, d: 1100, t: 90 },
  { stage: 1, d: 1200, t: 120 },
  { stage: 2, d: 1300, t: 120 },
  { stage: 3, d: 1400, t: 150 },
  { stage: 4, d: 1450, t: 150 },
];
const STAGE1_DIVISORS: readonly number[] = [4, 8, 16, 25, 40, 125];
const STAGE2_DIGITS: readonly number[] = [2, 4, 5, 8, 12, 15, 25, 35, 125];
const STAGE4_DIVISORS: readonly number[] = [3, 6, 7, 9, 11, 12, 13];
const ROUND_TEXT = 'Вычисли на бумаге. Округли до сотых:';

/** The dividend and the divisor of stages 0–3, or null for a candidate that breaks the conditions of the stage. */
function finiteDivision(stage: number, rng: Rng): [Rational, Rational] | null {
  switch (stage) {
    case 0: {
      // A fractional dividend, an integer divisor: q = y / 10^k, a = q·b. L-R40: b = 10 is left out (a division by 10
      // only moves the comma).
      const [y, k, b] = [rng.int(2, 999), rng.int(1, 2), rng.int(2, 12)];
      const a = ratMul(ratOfDec(y, k), rat(b));
      return y % 10 === 0 || b === 10 || a.d === 1 ? null : [a, rat(b)];
    }
    case 1: {
      // Integers with a finite quotient of at most three places.
      const [b, a] = [rng.pick(STAGE1_DIVISORS), rng.int(3, 999)];
      // The divisors have no prime factor but 2 and 5: the quotient is finite.
      return a % b === 0 || (decPlaces(rat(a, b)) as number) > 3 ? null : [rat(a), rat(b)];
    }
    case 2: {
      // A fractional divisor b = y / 10^k, an integer quotient q of 12…400 (L-R40: a one-digit q gave «3 : 1,5» at
      // D 1300); a = q·b has at most three places with b.
      const b = ratOfDec(rng.pick(STAGE2_DIGITS), rng.int(1, 3));
      return [ratMul(rat(rng.int(12, 400)), b), b];
    }
    default: {
      // Both fractional, the quotient q = z / 10 with one place.
      const [y, z] = [rng.int(12, 99), rng.int(12, 199)];
      const a = ratMul(ratOfDec(z, 1), ratOfDec(y, 1));
      return y % 10 === 0 || z % 10 === 0 || a.d === 1 ? null : [a, ratOfDec(y, 1)];
    }
  }
}

/** Stage 1, the second line: a bring-down below the divisor (10 : 125 = 0,08) puts a 0 into the quotient. */
const ZERO_IN_QUOTIENT = 'Если после сноса число меньше делителя — в частном 0.';

/** The solution lines of stages 0–3 before the answer line (§2.8, L-R40). */
function finiteSteps(stage: number, a: Rational, b: Rational): string[] {
  if (stage === 0) return ['Дели как целые; запятую в частном ставь, когда кончилась целая часть делимого.'];
  if (stage === 1) {
    const first = a.n < b.n ? `${show(a)} меньше ${show(b)}: пиши в частном 0 и запятую, потом сноси нули.` : 'Когда цифры делимого кончатся, поставь в частном запятую и сноси нули.';
    return [first, ZERO_IN_QUOTIENT];
  }
  // The text of the note of the column (§2.5): the comma moves by the places of the divisor.
  const k = decPlaces(b) as number;
  const shift = rat(10 ** k);
  const [moved, divisor] = [show(ratMul(a, shift)), show(ratMul(b, shift))];
  return [`Перенеси запятую в обоих числах на ${count(k, SIGN)} вправо: ${moved} : ${divisor}.`, `${moved} : ${divisor} = ${show(ratDiv(a, b))}.`];
}

/** Stage 4: «200 : 13 = 15,384…», then the note of the column: «Следующая цифра — 4: округляем до сотых — 15,38.» */
function roundedDivision(rng: Rng): Built | null {
  const [a, b] = [rng.int(10, 999), rng.pick(STAGE4_DIVISORS)];
  // An endless quotient only.
  if (decPlaces(rat(a, b)) !== null) return null;
  // Three places cut, and the third decides: half up.
  const thousandths = (a * 1000 - ((a * 1000) % b)) / b;
  const next = thousandths % 10;
  const rounded = ratOfDec((thousandths - next) / 10 + (next >= 5 ? 1 : 0), 2);
  const answer = numberAnswer(rounded, { forms: ['integer', 'decimal'], places: 2 });
  const shown = fmt(rounded, 'decimal', 2);
  return {
    difficulty: 0,
    text: ROUND_TEXT,
    line: `${show(a)} : ${show(b)}`,
    answer,
    steps: [`${show(a)} : ${show(b)} = ${fmt(ratOfDec(thousandths, 3), 'decimal', 3)}…`, `Следующая цифра — ${String(next)}: округляем до сотых — ${shown}.`],
    column: longDivision({ digits: a, scale: 0 }, { digits: b, scale: 0 }, { places: 2 }),
    params: { kind: 'round', a, b },
  };
}

function divDecBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(DIVDEC_ROWS, targetD, rng);
  if (row.stage === 4) {
    const built = roundedDivision(rng);
    return built === null ? null : draftOf(row, { ...built, difficulty: row.d });
  }
  const pair = finiteDivision(row.stage, rng);
  if (pair === null) return null;
  const [a, b] = pair;
  return draftOf(row, {
    difficulty: row.d,
    text: TEXT,
    line: `${show(a)} : ${show(b)}`,
    answer: numberAnswer(ratDiv(a, b)),
    steps: finiteSteps(row.stage, a, b),
    column: longDivision(decOf(a), decOf(b), { places: null }),
    params: { kind: 'div', a: toNumber(a), b: toNumber(b) },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// w_mixed — mixed numbers times and by an integer and each other

const MIXED_ROWS: readonly Row[] = [
  { stage: 0, d: 1150, t: 90 },
  { stage: 1, d: 1250, t: 120 },
  { stage: 2, d: 1350, t: 150 },
  { stage: 3, d: 1350, t: 150 },
];
/** Stage 2: the quotients r. */
const RATIOS: readonly Rational[] = [rat(2), rat(3), rat(4), rat(5), rat(6), rat(8), rat(3, 2), rat(5, 2)];
const MAX_QUOTIENT_DENOMINATOR = 8;
const MAX_PRODUCT_DENOMINATOR = 12;

/** A mixed number w k/n. */
interface Mixed {
  w: number;
  k: number;
  n: number;
}

/** m = w k/n of the table: n of 2, 3, 4, 5, w of 1…4, 1 ≤ k < n; null when k and n share a factor. */
function drawMixed(rng: Rng): Mixed | null {
  const n = rng.pick([2, 3, 4, 5]);
  const w = rng.int(1, 4);
  const k = rng.int(1, n - 1);
  return gcd(k, n) === 1 ? { w, k, n } : null;
}

const top = (m: Mixed): number => m.w * m.n + m.k;
const valueOf = (m: Mixed): Rational => rat(top(m), m.n);
/** A value above 1 that is not an integer, as a mixed number. */
function mixedOf(r: Rational): Mixed {
  const w = Math.floor(r.n / r.d);
  return { w, k: r.n - w * r.d, n: r.d };
}
const mixedText = (m: Mixed): string => `${String(m.w)} ${String(m.k)}/${String(m.n)}`;
const improper = (m: Mixed): string => `${String(top(m))}/${String(m.n)}`;
/** The answer as shown: an integer or a mixed number («3 1/3»). */
const shownMixed = (r: Rational): string => fmt(r, 'mixed');

/** «24/12 = 2», «20/6 = 10/3 = 3 1/3», «35/6 = 5 5/6»: the fraction as it comes, its lowest terms, the answer. */
function reduction(numerator: number, denominator: number): string {
  const value = rat(numerator, denominator);
  const lowest = value.d !== 1 && value.d !== denominator ? ` = ${String(value.n)}/${String(value.d)}` : '';
  return `${String(numerator)}/${String(denominator)}${lowest} = ${shownMixed(value)}`;
}

/** What a stage of w_mixed builds: the expression, the value, the second solution line, the params. */
interface MixedTask {
  line: string;
  value: Rational;
  first: string;
  step: string;
  params: Readonly<Record<string, number | string>>;
}

/** Stage 0, «{m} × {N}» with N = n·t: «24/5 × 60 = 24 × (60 : 5) = 24 × 12 = 288.» */
function mixedTimesInteger(rng: Rng): MixedTask | null {
  const m = drawMixed(rng);
  if (m === null) return null;
  const t = rng.int(1, 12);
  const N = m.n * t;
  const value = rat(top(m) * t);
  return {
    line: `${mixedText(m)} × ${String(N)}`,
    value,
    first: `${mixedText(m)} = ${improper(m)}.`,
    step: `${improper(m)} × ${String(N)} = ${String(top(m))} × (${String(N)} : ${String(m.n)}) = ${String(top(m))} × ${String(t)} = ${shownMixed(value)}.`,
    params: { kind: 'mul_int', w: m.w, k: m.k, n: m.n, N },
  };
}

/** Stage 1, «{N} : {m}» with N = t·(wn + k): «36 : 9/5 = 36 × 5/9 = 20.» */
function integerByMixed(rng: Rng): MixedTask | null {
  const m = drawMixed(rng);
  if (m === null) return null;
  const N = rng.int(2, 5) * top(m);
  const value = ratDiv(rat(N), valueOf(m));
  return {
    line: `${String(N)} : ${mixedText(m)}`,
    value,
    first: `${mixedText(m)} = ${improper(m)}.`,
    step: `${String(N)} : ${improper(m)} = ${String(N)} × ${String(m.n)}/${String(top(m))} = ${shownMixed(value)}.`,
    params: { kind: 'div_int', N, w: m.w, k: m.k, n: m.n },
  };
}

const pairParams = (kind: string, m1: Mixed, m2: Mixed): Record<string, number | string> => ({
  kind,
  w1: m1.w,
  k1: m1.k,
  n1: m1.n,
  w2: m2.w,
  k2: m2.k,
  n2: m2.n,
});

/** Stage 2, «{m₁} : {m₂}» with m₁ = r·m₂ a mixed number of a denominator up to 8. */
function mixedByMixed(rng: Rng): MixedTask | null {
  const m2 = drawMixed(rng);
  if (m2 === null) return null;
  const r = rng.pick(RATIOS);
  const v1 = ratMul(r, valueOf(m2));
  if (v1.d === 1 || v1.d > MAX_QUOTIENT_DENOMINATOR) return null;
  const m1 = mixedOf(v1);
  return {
    line: `${mixedText(m1)} : ${mixedText(m2)}`,
    value: r,
    first: `${mixedText(m1)} = ${improper(m1)}, ${mixedText(m2)} = ${improper(m2)}.`,
    step: `${improper(m1)} : ${improper(m2)} = ${improper(m1)} × ${String(m2.n)}/${String(top(m2))} = ${reduction(top(m1) * m2.n, m1.n * top(m2))}.`,
    params: pairParams('div_mixed', m1, m2),
  };
}

/** Stage 3, «{m₁} × {m₂}» whose product is an integer or a mixed number of a denominator up to 12. */
function mixedTimesMixed(rng: Rng): MixedTask | null {
  const [m1, m2] = [drawMixed(rng), drawMixed(rng)];
  if (m1 === null || m2 === null) return null;
  const value = ratMul(valueOf(m1), valueOf(m2));
  if (value.d > MAX_PRODUCT_DENOMINATOR) return null;
  return {
    line: `${mixedText(m1)} × ${mixedText(m2)}`,
    value,
    first: `${mixedText(m1)} = ${improper(m1)}, ${mixedText(m2)} = ${improper(m2)}.`,
    step: `${improper(m1)} × ${improper(m2)} = ${reduction(top(m1) * top(m2), m1.n * m2.n)}.`,
    params: pairParams('mul_mixed', m1, m2),
  };
}

const MIXED_STAGES: readonly ((rng: Rng) => MixedTask | null)[] = [mixedTimesInteger, integerByMixed, mixedByMixed, mixedTimesMixed];

function mixedBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(MIXED_ROWS, targetD, rng);
  const task = (MIXED_STAGES[row.stage] as (rng: Rng) => MixedTask | null)(rng);
  if (task === null) return null;
  return draftOf(row, {
    difficulty: row.d,
    text: TEXT,
    line: task.line,
    // §2.8, L-R40: shown as an integer or a mixed number (an exception to L-R8), every notation of the value accepted.
    answer: numberAnswer(task.value, { display: 'mixed' }),
    steps: [task.first, task.step],
    column: null,
    params: task.params,
  });
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  w_mul: definition(
    'w_mul',
    {
      title: 'умножение в столбик',
      tipName: 'на умножение в столбик',
      advice: 'Сдвигай каждое неполное произведение влево: его конец — под цифрой, на которую умножаешь.',
      lesson: 'long_multiplication',
      dMin: 850,
      dMax: 1360,
    },
    mulBuild,
  ),
  w_muldec: definition(
    'w_muldec',
    {
      title: 'умножение десятичных дробей',
      tipName: 'на умножение десятичных дробей',
      advice: 'Умножь как целые и отдели столько знаков, сколько их в обоих множителях вместе.',
      lesson: 'long_multiplication',
      dMin: 1050,
      dMax: 1320,
    },
    mulDecBuild,
  ),
  w_div: definition(
    'w_div',
    {
      title: 'деление в столбик',
      tipName: 'на деление в столбик',
      advice: 'Если после сноса цифры число меньше делителя, ставь в частное 0.',
      lesson: 'long_division',
      dMin: 900,
      dMax: 1440,
    },
    divBuild,
  ),
  w_divdec: definition(
    'w_divdec',
    {
      title: 'деление десятичных дробей',
      tipName: 'на деление десятичных дробей',
      advice: 'Перенеси запятую в обоих числах вправо на столько знаков, сколько их у делителя после запятой.',
      lesson: 'long_division',
      dMin: 1100,
      dMax: 1450,
    },
    divDecBuild,
  ),
  w_mixed: definition(
    'w_mixed',
    {
      title: 'действия со смешанными числами',
      tipName: 'со смешанными числами',
      advice: 'Сначала запиши смешанное число неправильной дробью.',
      lesson: 'fraction_division',
      dMin: 1150,
      dMax: 1350,
    },
    mixedBuild,
  ),
} satisfies Record<'w_mul' | 'w_muldec' | 'w_div' | 'w_divdec' | 'w_mixed', PatternDef>;
