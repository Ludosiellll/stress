/**
 * «Устный счёт» (spec §2.7): six patterns of mental arithmetic. A task is one expression in monospace (Р20: in
 * `prompt.lines`, `text` empty); m_chain adds its instruction as text, and the worded variants of m_fact put the whole
 * question in `text`. The solution is one line with the intermediate step and the answer line.
 */
import type { Rng } from '../../engine/rng';
import { MINUS } from '../../engine/text';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { decPlaces, fmt, rat, ratAdd, ratDiv, ratEq, ratMul, ratOfDec, ratSub } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { UNITS, count, type Noun } from '../tasks/words';

const SECOND = 1000;

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

/** What a pattern's stage builds: everything of the draft but the time, which the row gives. */
interface Built {
  difficulty: number;
  lines: readonly string[];
  text: string;
  answer: AnswerSpec;
  /** The solution lines before the answer line. */
  steps: readonly string[];
  params: Readonly<Record<string, number | string>>;
}

function draftOf(row: Row, b: Built): TaskDraft {
  return {
    difficulty: b.difficulty,
    prompt: textPrompt(b.text, b.lines),
    answer: b.answer,
    solution: [...b.steps, answerLine(b.answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...b.params, stage: row.stage },
  };
}

/** A number in Russian notation by fmt's default form: «2,5», «12 500», «33 1/3» (a fraction form is asked for apart). */
const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);

/** The JS number of a finite decimal, for params: 3/8 → 0.375 (its shortest notation is the decimal itself). */
const toNumber = (r: Rational): number => r.n / r.d;

/** The integers lo…hi (empty when hi < lo). */
const ints = (lo: number, hi: number): number[] => Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i);

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'mental', ...names, source: 'generator', build };
}

// ---------------------------------------------------------------------------------------------------------------
// m_addsub — «a + b» or «a − b», equally often

type AddSub = '+' | '−';

interface AddSubRow extends Row {
  /** The places of the decimals of stage 6, whose two D (1120, 1180) are two rows; 0 elsewhere. */
  k: number;
}

const ADDSUB_ROWS: readonly AddSubRow[] = [
  { stage: 0, d: 700, t: 8, k: 0 },
  { stage: 1, d: 760, t: 8, k: 0 },
  { stage: 2, d: 850, t: 10, k: 0 },
  { stage: 3, d: 930, t: 12, k: 0 },
  { stage: 4, d: 1010, t: 15, k: 0 },
  // D 980 / 1060 / 1140 by a; 1060 when the stage is chosen.
  { stage: 5, d: 1060, t: 12, k: 0 },
  { stage: 6, d: 1120, t: 15, k: 1 },
  { stage: 6, d: 1180, t: 15, k: 2 },
  { stage: 7, d: 1220, t: 20, k: 0 },
];
const COMPLEMENTS: readonly { a: number; d: number }[] = [
  { a: 100, d: 980 },
  { a: 1000, d: 1060 },
  { a: 10_000, d: 1140 },
];
/** +40 with two or more carries or borrows (stages 3, 4, 7). */
const CARRY_BONUS = 40;

/** The carries of a + b, or the borrows of a − b, over the digit places. */
function transitions(op: AddSub, a: number, b: number): number {
  let [x, y, carry, carries] = [a, b, 0, 0];
  while (x > 0 || y > 0) {
    const column = op === '+' ? (x % 10) + (y % 10) + carry : (x % 10) - (y % 10) - carry;
    carry = column >= 10 || column < 0 ? 1 : 0;
    carries += carry;
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return carries;
}

/** Two numbers of one range: in the drawn order for a sum, the larger first for a difference (equal ones rejected). */
function ordered(op: AddSub, x: number, y: number): [number, number] | null {
  if (op === '+') return [x, y];
  return x === y ? null : [Math.max(x, y), Math.min(x, y)];
}

const apply = (op: AddSub, a: Rational, b: Rational): Rational => (op === '+' ? ratAdd(a, b) : ratSub(a, b));

/** «58 + 27: 58 + 20 = 78, 78 + 7 = 85.» — the tens of b, then its units. */
function byTensOfB(op: AddSub, a: number, b: number): string {
  const tens = b - (b % 10);
  const x = op === '+' ? a + tens : a - tens;
  const result = op === '+' ? x + (b % 10) : x - (b % 10);
  return `${show(a)} ${op} ${show(b)}: ${show(a)} ${op} ${show(tens)} = ${show(x)}, ${show(x)} ${op} ${show(b % 10)} = ${show(result)}.`;
}

/** Stage 0: through ten when a sum passes it («8 + 5: 8 + 2 = 10, 10 + 3 = 13.»), otherwise the check. */
function smallStep(op: AddSub, a: number, b: number): string {
  if (op === '+' && a + b > 10) return `${show(a)} + ${show(b)}: ${show(a)} + ${show(10 - a)} = 10, 10 + ${show(a + b - 10)} = ${show(a + b)}.`;
  return op === '+' ? `Проверка: ${show(a + b)} − ${show(b)} = ${show(a)}.` : `Проверка: ${show(a - b)} + ${show(b)} = ${show(a)}.`;
}

/** Stage 1: only the units change. «47 + 2: 7 + 2 = 9, десятки те же — 49.» */
function unitsStep(op: AddSub, a: number, b: number): string {
  const units = a % 10;
  const result = op === '+' ? a + b : a - b;
  return `${show(a)} ${op} ${show(b)}: ${show(units)} ${op} ${show(b)} = ${show(op === '+' ? units + b : units - b)}, десятки те же — ${show(result)}.`;
}

/**
 * Stage 1: every pair of a in 11…89 and b in 2…9 without crossing a ten, for + and for −, drawn uniformly (drawing b
 * first would make 89 − 9, 79 − 9 … a quarter of the differences). A round a (30 + 5) is left out.
 */
const NO_CROSSING: Readonly<Record<AddSub, readonly (readonly [number, number])[]>> = {
  '+': pairsOf((a, b) => (a % 10) + b <= 9),
  '−': pairsOf((a, b) => a % 10 >= b),
};

function pairsOf(ok: (a: number, b: number) => boolean): [number, number][] {
  return ints(11, 89)
    .filter((a) => a % 10 !== 0)
    .flatMap((a) => ints(2, 9).filter((b) => ok(a, b)).map((b): [number, number] => [a, b]));
}

/** The operands of an integer stage, or null for a candidate that breaks the stage's conditions. */
function addSubOperands(stage: number, op: AddSub, rng: Rng): [number, number] | null {
  switch (stage) {
    case 0:
      return ordered(op, rng.int(2, 9), rng.int(2, 9));
    case 1: {
      const [a, b] = rng.pick(NO_CROSSING[op]);
      return [a, b];
    }
    case 2: {
      const pair = ordered(op, rng.int(12, 89), rng.int(12, 89));
      if (pair === null) return null;
      const [ua, ub] = [pair[0] % 10, pair[1] % 10];
      return (op === '+' ? ua + ub >= 10 : ua < ub) ? pair : null;
    }
    case 3:
      return [rng.int(101, 999), rng.int(12, 99)];
    default: {
      // Stages 4 and 7: two different numbers of one range.
      const [lo, hi] = stage === 4 ? [101, 999] : [1001, 9999];
      const [x, y] = [rng.int(lo, hi), rng.int(lo, hi)];
      return x === y ? null : ordered(op, x, y);
    }
  }
}

function addSubIntegers(row: AddSubRow, rng: Rng): Built | null {
  const op: AddSub = rng.pick(['+', '−']);
  const pair = addSubOperands(row.stage, op, rng);
  if (pair === null) return null;
  const [a, b] = pair;
  const carrying = row.stage === 3 || row.stage === 4 || row.stage === 7;
  // A round second number (347 + 50) would leave «+ 0» in the solution line.
  if (carrying && b % 10 === 0) return null;
  const answer = numberAnswer(apply(op, rat(a), rat(b)));
  const step = row.stage === 0 ? smallStep(op, a, b) : row.stage === 1 ? unitsStep(op, a, b) : byTensOfB(op, a, b);
  return {
    difficulty: row.d + (carrying && transitions(op, a, b) >= 2 ? CARRY_BONUS : 0),
    lines: [`${show(a)} ${op} ${show(b)}`],
    text: '',
    answer,
    steps: [step],
    params: { kind: op === '+' ? 'add' : 'sub', a, b },
  };
}

/** Stage 5: a − b from a round a. «1000 − 463: 999 − 463 = 536, и ещё 1 — 537.» */
function complement(rng: Rng): Built | null {
  const { a, d } = rng.pick(COMPLEMENTS);
  const b = rng.int(a / 10 + 1, a - 1);
  if (b % 10 === 0) return null;
  const answer = numberAnswer(rat(a - b));
  return {
    difficulty: d,
    lines: [`${show(a)} ${MINUS} ${show(b)}`],
    text: '',
    answer,
    steps: [`${show(a)} − ${show(b)}: ${show(a - 1)} − ${show(b)} = ${show(a - 1 - b)}, и ещё 1 — ${show(a - b)}.`],
    params: { kind: 'sub', a, b },
  };
}

/**
 * Stage 6: decimals x/10^k and y/10^k. The table asks for one of x, y not a multiple of 10^k; here one of them is not
 * a multiple of 10, so that k is also the number of places shown (3,5 + 1,2 is not a task of k = 2).
 */
function decimals(row: AddSubRow, rng: Rng): Built | null {
  const k = row.k;
  const op: AddSub = rng.pick(['+', '−']);
  const pair = ordered(op, rng.int(11, 999), rng.int(11, 999));
  if (pair === null || (pair[0] % 10 === 0 && pair[1] % 10 === 0)) return null;
  const [a, b] = [ratOfDec(pair[0], k), ratOfDec(pair[1], k)];
  const answer = numberAnswer(apply(op, a, b));
  return {
    difficulty: row.d,
    lines: [`${show(a)} ${op} ${show(b)}`],
    text: '',
    answer,
    steps: [`Уравняй число знаков после запятой: ${fmt(a, 'decimal', k)} ${op} ${fmt(b, 'decimal', k)} = ${show(apply(op, a, b))}.`],
    params: { kind: op === '+' ? 'add' : 'sub', a: toNumber(a), b: toNumber(b) },
  };
}

function addSubBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(ADDSUB_ROWS, targetD, rng);
  const built = row.stage === 5 ? complement(rng) : row.stage === 6 ? decimals(row, rng) : addSubIntegers(row, rng);
  return built === null ? null : draftOf(row, built);
}

// ---------------------------------------------------------------------------------------------------------------
// m_mul — «a × b»

const MUL_ROWS: readonly Row[] = [
  { stage: 0, d: 720, t: 6 },
  { stage: 1, d: 800, t: 6 },
  { stage: 2, d: 850, t: 8 },
  { stage: 3, d: 900, t: 10 },
  { stage: 4, d: 980, t: 12 },
  { stage: 5, d: 1060, t: 15 },
  { stage: 6, d: 1100, t: 15 },
  { stage: 7, d: 1150, t: 15 },
  { stage: 8, d: 1200, t: 20 },
];
/** Stage 2: the factor and, for 10, 100, 1000, the zeros it appends. */
const SHIFTS: readonly { b: Rational; zeros: string | null }[] = [
  { b: rat(10), zeros: 'один ноль' },
  { b: rat(100), zeros: 'два нуля' },
  { b: rat(1000), zeros: 'три нуля' },
  { b: rat(1, 10), zeros: null },
  { b: rat(1, 100), zeros: null },
];
const STAGE7_FACTORS: readonly number[] = [2, 3, 4, 5, 6, 8, 12, 20, 40, 80];
const SIGN: Noun = UNITS.sign;

/**
 * «67 × 8 = 60 × 8 + 7 × 8 = 480 + 56 = 536.» — the round part of a, then the rest: its tens and units, or for a
 * three-digit a its hundreds and the rest («454 × 3 = 400 × 3 + 54 × 3 = 1200 + 162 = 1362.»).
 */
function byPartsOfA(a: number, b: number): string {
  const round = a >= 100 ? a - (a % 100) : a - (a % 10);
  const rest = a - round;
  return `${show(a)} × ${show(b)} = ${show(round)} × ${show(b)} + ${show(rest)} × ${show(b)} = ${show(round * b)} + ${show(rest * b)} = ${show(a * b)}.`;
}

/** Stage 0: the shorter sum, the larger factor as many times as the smaller says. «2 × 5 = 5 + 5 = 10.» */
function repeatedSum(a: number, b: number): string {
  const [larger, times] = [Math.max(a, b), Math.min(a, b)];
  return `${show(a)} × ${show(b)} = ${Array.from({ length: times }, () => show(larger)).join(' + ')} = ${show(a * b)}.`;
}

/** Stage 1: the larger factor split as 5 and the rest. «7 × 8 = 7 × 5 + 7 × 3 = 35 + 21 = 56.» */
function byFive(a: number, b: number): string {
  const head = `${show(a)} × ${show(b)} = `;
  if (a >= b) return `${head}5 × ${show(b)} + ${show(a - 5)} × ${show(b)} = ${show(5 * b)} + ${show((a - 5) * b)} = ${show(a * b)}.`;
  return `${head}${show(a)} × 5 + ${show(a)} × ${show(b - 5)} = ${show(5 * a)} + ${show(a * (b - 5))} = ${show(a * b)}.`;
}

/** Stage 2: by 10, 100, 1000, 0,1, 0,01. */
function shiftStep(a: number, b: Rational, zeros: string | null): string {
  const product = show(ratMul(rat(a), b));
  if (zeros !== null) return `Умножить на ${show(b)} — значит приписать ${zeros}: ${show(a)} × ${show(b)} = ${product}.`;
  return `Умножить на ${show(b)} — то же, что разделить на ${show(b.d)}: ${show(a)} : ${show(b.d)} = ${product}.`;
}

/** Stage 5: the trick of × 25, × 50, × 15; × 12 and × 11 go by parts. */
function trickStep(a: number, b: number): string {
  if (b === 25) return `${show(a)} × 25 = ${show(a)} × 100 : 4 = ${show(a * 25)}.`;
  if (b === 50) return `${show(a)} × 50 = ${show(a)} × 100 : 2 = ${show(a * 50)}.`;
  if (b === 15) return `${show(a)} × 10 + половина от этого = ${show(a * 15)}.`;
  return byPartsOfA(a, b);
}

/** An integer a × b of stages 0, 1, 3–6, 8, or null for a candidate that breaks the stage's conditions. */
function mulIntegers(stage: number, rng: Rng): [number, number] | null {
  switch (stage) {
    case 0:
      return [rng.int(2, 5), rng.int(2, 5)];
    case 1: {
      const [a, b] = [rng.int(2, 9), rng.int(2, 9)];
      return Math.max(a, b) >= 6 ? [a, b] : null;
    }
    case 3: {
      // Each digit of a times b stays a digit; a round a (20 × 3) is left out.
      const [a, b] = [rng.int(11, 49), rng.int(2, 4)];
      return a % 10 !== 0 && Math.floor(a / 10) * b <= 9 && (a % 10) * b <= 9 ? [a, b] : null;
    }
    case 4: {
      const [a, b] = [rng.int(13, 99), rng.int(3, 9)];
      return a % 10 !== 0 && (a % 10) * b >= 10 ? [a, b] : null;
    }
    case 5: {
      // b first, so that each trick comes up as often; a fits it (× 25 a multiple of 4, × 50 and × 15 even), not round.
      const b = rng.pick([25, 50, 15, 12, 11]);
      return [rng.pick(ints(12, 88).filter((n) => n % 10 !== 0 && (b === 25 ? n % 4 === 0 : b === 50 || b === 15 ? n % 2 === 0 : true))), b];
    }
    case 6: {
      const [a, b] = [rng.int(101, 999), rng.int(3, 9)];
      return a % 10 === 0 ? null : [a, b];
    }
    default: {
      const [a, b] = [rng.int(12, 49), rng.int(12, 29)];
      return a % 10 === 0 || b % 10 === 0 ? null : [a, b];
    }
  }
}

function mulBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(MUL_ROWS, targetD, rng);
  if (row.stage === 2) {
    const a = rng.int(12, 990);
    const { b, zeros } = rng.pick(SHIFTS);
    if (a % 10 === 0) return null;
    const answer = numberAnswer(ratMul(rat(a), b));
    return draftOf(row, { difficulty: row.d, lines: [`${show(a)} × ${show(b)}`], text: '', answer, steps: [shiftStep(a, b, zeros)], params: { kind: 'mul', a, b: toNumber(b) } });
  }
  if (row.stage === 7) {
    const k = rng.int(1, 3);
    const x = rng.int(11, 999);
    const b = rng.pick(STAGE7_FACTORS);
    if (x % 10 === 0) return null;
    const a = ratOfDec(x, k);
    const answer = numberAnswer(ratMul(a, rat(b)));
    const step = `Умножь как целые: ${show(x)} × ${show(b)} = ${show(x * b)}. Отдели ${count(k, SIGN)} запятой: ${show(ratMul(a, rat(b)))}.`;
    return draftOf(row, { difficulty: row.d, lines: [`${show(a)} × ${show(b)}`], text: '', answer, steps: [step], params: { kind: 'mul', a: toNumber(a), b } });
  }
  const pair = mulIntegers(row.stage, rng);
  if (pair === null) return null;
  const [a, b] = pair;
  const step = row.stage === 0 ? repeatedSum(a, b) : row.stage === 1 ? byFive(a, b) : row.stage === 5 ? trickStep(a, b) : byPartsOfA(a, b);
  return draftOf(row, { difficulty: row.d, lines: [`${show(a)} × ${show(b)}`], text: '', answer: numberAnswer(rat(a * b)), steps: [step], params: { kind: 'mul', a, b } });
}

// ---------------------------------------------------------------------------------------------------------------
// m_div — «a : b» without a remainder

const DIV_ROWS: readonly Row[] = [
  { stage: 0, d: 760, t: 6 },
  { stage: 1, d: 880, t: 10 },
  { stage: 2, d: 900, t: 8 },
  { stage: 3, d: 980, t: 12 },
  { stage: 4, d: 1080, t: 15 },
  { stage: 5, d: 1200, t: 15 },
  { stage: 6, d: 1250, t: 20 },
];
const STAGE4_DIVISORS: readonly number[] = [12, 15, 20, 25, 40, 50, 60, 75, 125];
const STAGE5_DIVISORS: readonly number[] = [2, 4, 5, 8, 20, 25];
/** Stage 6: the decimal divisors as digits / 10^places (0,125 = 125 / 10^3). */
const STAGE6_DIVISORS: readonly { digits: number; places: number }[] = [
  { digits: 5, places: 1 },
  { digits: 25, places: 2 },
  { digits: 125, places: 3 },
  { digits: 2, places: 1 },
  { digits: 4, places: 1 },
  { digits: 8, places: 1 },
  { digits: 12, places: 2 },
  { digits: 15, places: 2 },
  { digits: 15, places: 1 },
  { digits: 25, places: 1 },
];

/**
 * a = b·q split by the tens of q: «84 : 4: 80 : 4 = 20, 4 : 4 = 1, вместе 21.» A one-digit or round q has no such
 * split; it gets the check by multiplication: «56 : 8 = 7, потому что 7 × 8 = 56.»
 */
function splitStep(b: number, q: number): string {
  const a = b * q;
  const [q1, q2] = [q - (q % 10), q % 10];
  if (q1 === 0 || q2 === 0) return `${show(a)} : ${show(b)} = ${show(q)}, потому что ${show(q)} × ${show(b)} = ${show(a)}.`;
  return `${show(a)} : ${show(b)}: ${show(b * q1)} : ${show(b)} = ${show(q1)}, ${show(b * q2)} : ${show(b)} = ${show(q2)}, вместе ${show(q)}.`;
}

/** Stage 2: by 10, 100, 1000 the point moves left; by 0,1 and 0,01 it is a multiplication. */
function shiftDivision(rng: Rng): { a: number; b: Rational; step: string } {
  if (rng.int(0, 1) === 0) {
    const a = rng.int(12, 9900);
    const b = rng.pick([10, 100, 1000]);
    const places = String(b).length - 1;
    const step = `Разделить на ${show(b)} — значит перенести запятую на ${count(places, SIGN)} влево: ${show(a)} : ${show(b)} = ${show(rat(a, b))}.`;
    return { a, b: rat(b), step };
  }
  const a = rng.int(2, 990);
  const b = rng.pick([rat(1, 10), rat(1, 100)]);
  return { a, b, step: `Разделить на ${show(b)} — то же, что умножить на ${show(b.d)}: ${show(a)} × ${show(b.d)} = ${show(a * b.d)}.` };
}

/** b and q of the stages where a = b·q is an integer and q too, or null for a candidate that breaks the conditions. */
function divIntegers(stage: number, rng: Rng): [number, number] | null {
  switch (stage) {
    case 0:
      return [rng.int(2, 9), rng.int(2, 9)];
    case 1: {
      // A round q (60 : 3) is easier than stage 0 and has no split.
      const [b, q] = [rng.int(2, 9), rng.int(11, 49)];
      return q % 10 !== 0 && b * q <= 99 ? [b, q] : null;
    }
    case 3: {
      const [b, q] = [rng.int(3, 9), rng.int(12, 99)];
      return q % 10 !== 0 && b * q >= 100 && b * q <= 999 ? [b, q] : null;
    }
    default: {
      // b first and q within a ≤ 9000, so that each divisor comes up as often.
      const b = rng.pick(STAGE4_DIVISORS);
      return [b, rng.int(4, Math.min(96, Math.floor(9000 / b)))];
    }
  }
}

function divBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(DIV_ROWS, targetD, rng);
  const draft = (a: Rational, b: Rational, step: string): TaskDraft => {
    const answer = numberAnswer(ratDiv(a, b));
    return draftOf(row, { difficulty: row.d, lines: [`${show(a)} : ${show(b)}`], text: '', answer, steps: [step], params: { kind: 'div', a: toNumber(a), b: toNumber(b) } });
  };
  switch (row.stage) {
    case 2: {
      const { a, b, step } = shiftDivision(rng);
      return draft(rat(a), b, step);
    }
    case 5: {
      // b first and an a it does not divide, so that each divisor comes up as often.
      const b = rng.pick(STAGE5_DIVISORS);
      const a = rng.pick(ints(1, 49).filter((n) => n % b !== 0));
      return draft(rat(a), rat(b), `${show(a)} : ${show(b)} = ${show(a)}/${show(b)} = ${show(rat(a, b))}.`);
    }
    case 6: {
      // a = q·b below 100 with at most two places; both times 10^k become integers, k the larger number of places.
      const { digits, places } = rng.pick(STAGE6_DIVISORS);
      const q = rng.int(2, 40);
      const b = ratOfDec(digits, places);
      const a = ratOfDec(q * digits, places);
      const aPlaces = decPlaces(a) as number;
      if (a.n >= 100 * a.d || aPlaces > 2) return null;
      const shift = rat(10 ** Math.max(aPlaces, places));
      return draft(a, b, `Умножь оба числа на ${show(shift)}: ${show(ratMul(a, shift))} : ${show(ratMul(b, shift))} = ${show(q)}.`);
    }
    default: {
      const pair = divIntegers(row.stage, rng);
      if (pair === null) return null;
      const [b, q] = pair;
      return draft(rat(b * q), rat(b), splitStep(b, q));
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// m_chain — counted in order, left to right

type ChainOp = '+' | '−' | '×' | ':';
interface ChainStep {
  op: ChainOp;
  x: number;
}

interface ChainRow extends Row {
  /** The nominal D of the stage, without the trap; `d` is the D the stage is selected by. */
  base: number;
  steps: number;
  /** How many steps are × or :, from–to. */
  muldiv: readonly [number, number];
}

/**
 * L-R27: on stages 1–3 the trap is a drawn variant, and a stage is selected by the D of the trap (as m_addsub stage 5
 * by its middle D). The trap does not come over the whole band of stage 1: at targets 931–959 its D 1010 is above
 * target + 50, so a user meets it from target 960.
 */
const CHAIN_ROWS: readonly ChainRow[] = [
  { stage: 0, d: 850, base: 850, t: 12, steps: 2, muldiv: [0, 0] },
  { stage: 1, d: 1010, base: 950, t: 15, steps: 3, muldiv: [1, 1] },
  { stage: 2, d: 1110, base: 1050, t: 20, steps: 4, muldiv: [1, 2] },
  { stage: 3, d: 1210, base: 1150, t: 25, steps: 5, muldiv: [2, 3] },
];
const CHAIN_MAX = 100;
/** +60 when the school order of operations would give another number: the trap. */
const ORDER_BONUS = 60;
const CHAIN_TEXT = 'Считай по порядку, слева направо.';
const INVERSE: Readonly<Record<ChainOp, ChainOp>> = { '+': '−', '−': '+', '×': ':', ':': '×' };

/** The numbers x of `op` that keep an integer result in [0; 100]; a difference stays above zero (§2.6 rule 3). */
function chainNumbers(op: ChainOp, v: number): number[] {
  if (op === '+') return ints(2, Math.min(60, CHAIN_MAX - v));
  if (op === '−') return ints(2, Math.min(60, v - 1));
  return ints(2, 9).filter((x) => (op === '×' ? v * x <= CHAIN_MAX : v % x === 0));
}

/**
 * One step from `v` among the actions of its class that fit (§2.7): the action first, then its number. An undoing pair
 * («× 5 : 5», «+ 7 − 7») is not among them. Values stay above zero, so zero is never multiplied. Null when nothing fits.
 */
function chainStep(rng: Rng, v: number, muldiv: boolean, prev: ChainStep | undefined): ChainStep | null {
  const ops: readonly ChainOp[] = muldiv ? ['×', ':'] : ['+', '−'];
  const options = ops
    .map((op) => ({ op, xs: chainNumbers(op, v).filter((x) => prev === undefined || x !== prev.x || INVERSE[prev.op] !== op) }))
    .filter((o) => o.xs.length > 0);
  if (options.length === 0) return null;
  const option = rng.pick(options);
  return { op: option.op, x: rng.pick(option.xs) };
}

function chainApply(v: Rational, { op, x }: ChainStep): Rational {
  const r = rat(x);
  if (op === '+') return ratAdd(v, r);
  if (op === '−') return ratSub(v, r);
  return op === '×' ? ratMul(v, r) : ratDiv(v, r);
}

/** × and : before + and −, each left to right. */
function schoolValue(first: number, steps: readonly ChainStep[]): Rational {
  const terms: { minus: boolean; value: Rational }[] = [{ minus: false, value: rat(first) }];
  for (const s of steps) {
    const last = terms[terms.length - 1] as { minus: boolean; value: Rational };
    if (s.op === '×' || s.op === ':') last.value = chainApply(last.value, s);
    else terms.push({ minus: s.op === '−', value: rat(s.x) });
  }
  return terms.reduce((sum, t) => (t.minus ? ratSub(sum, t.value) : ratAdd(sum, t.value)), rat(0));
}

/** The sets of `size` places among 0…n − 1. */
function subsets(n: number, size: number): number[][] {
  if (size === 0) return [[]];
  if (n < size) return [];
  return [...subsets(n - 1, size), ...subsets(n - 1, size - 1).map((s) => [...s, n - 1])];
}

/**
 * The places of × and : (L-R27). Without the trap (½) they lead the chain, before the first + or −, so that both
 * orders give one number; with it at least one of them stands after a + or −.
 */
function muldivPlaces(rng: Rng, row: ChainRow): { places: ReadonlySet<number>; trap: boolean } {
  const count = rng.int(row.muldiv[0], row.muldiv[1]);
  if (count === 0) return { places: new Set(), trap: false };
  const trap = rng.int(0, 1) === 1;
  if (!trap) return { places: new Set(ints(0, count - 1)), trap };
  return { places: new Set(rng.pick(subsets(row.steps, count).filter((s) => s.some((place) => place >= count)))), trap };
}

function chainBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(CHAIN_ROWS, targetD, rng);
  const { places: muldiv, trap } = muldivPlaces(rng, row);
  const first = rng.int(2, 60);
  const steps: ChainStep[] = [];
  const shown: string[] = [];
  let v = first;
  for (let i = 0; i < row.steps; i++) {
    const s = chainStep(rng, v, muldiv.has(i), steps[i - 1]);
    // No action of the class fits (37 has no × or : within 100): a rejected candidate.
    if (s === null) return null;
    const next = chainApply(rat(v), s).n;
    shown.push(`${show(v)} ${s.op} ${show(s.x)} = ${show(next)}`);
    steps.push(s);
    v = next;
  }
  // A trap whose numbers give the same value both ways («3 + 2 × 6 − 8 : 2» is 11 either way) is not one.
  if (trap === ratEq(schoolValue(first, steps), rat(v))) return null;
  const answer = numberAnswer(rat(v));
  return draftOf(row, {
    difficulty: row.base + (trap ? ORDER_BONUS : 0),
    lines: [[show(first), ...steps.map((s) => `${s.op} ${show(s.x)}`)].join(' ')],
    text: CHAIN_TEXT,
    answer,
    steps: [`${shown.join(' → ')}.`],
    params: { kind: 'chain', a: first, ops: steps.map((s) => `${s.op}${String(s.x)}`).join(' ') },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// m_fact — numbers to know by heart

interface FactRow extends Row {
  make: (rng: Rng, d: number) => Built | null;
}

const FRACTIONS_EASY: readonly Rational[] = [rat(1, 2), rat(1, 4), rat(3, 4), rat(1, 5), rat(2, 5), rat(3, 5), rat(4, 5), rat(1, 10), rat(3, 10)];
const FRACTIONS_HARD: readonly Rational[] = [rat(1, 8), rat(3, 8), rat(5, 8), rat(7, 8), rat(1, 20), rat(1, 25), rat(1, 50)];
const THIRDS: readonly Rational[] = [rat(1, 3), rat(2, 3)];
const PERCENTS_EASY: readonly Rational[] = [50, 25, 75, 20, 40, 60, 80, 10, 5].map((p) => rat(p));
const PERCENTS_HARD: readonly Rational[] = [rat(25, 2), rat(75, 2), rat(125, 2), rat(175, 2), rat(100, 3), rat(200, 3)];
const DOZEN: Noun = { one: 'дюжина', few: 'дюжины', many: 'дюжин' };
const DOZENS: readonly Rational[] = [rat(3, 2), rat(5, 2), rat(7, 2)];
const PARTS: readonly { by: number; name: string }[] = [
  { by: 4, name: 'Четверть' },
  { by: 3, name: 'Треть' },
];
const PERCENT = 100;

const fraction = (r: Rational): string => fmt(r, 'fraction');

/** a: «Запиши десятичной дробью: 3/8» → 0,375; integer or decimal (§2.4.3). */
function toDecimal(set: readonly Rational[]) {
  return (rng: Rng, d: number): Built => {
    const r = rng.pick(set);
    const answer = numberAnswer(r, { forms: ['integer', 'decimal'] });
    return { difficulty: d, lines: [], text: `Запиши десятичной дробью: ${fraction(r)}`, answer, steps: [`${fraction(r)} = ${show(r.n)} : ${show(r.d)} = ${show(r)}.`], params: { kind: 'decimal', k: r.n, n: r.d } };
  };
}

/** b: «Сколько процентов составляет 3/8?» → 37,5 %; a third has no finite decimal and is written «0,333…». */
function toPercent(set: readonly Rational[]) {
  return (rng: Rng, d: number): Built => {
    const r = rng.pick(set);
    const value = ratMul(r, rat(PERCENT));
    const decimal = decPlaces(r) === null ? `0,${show(Math.floor((10 * r.n) / r.d)).repeat(3)}…` : show(r);
    const answer = numberAnswer(value, decPlaces(value) === null ? { unitLabel: '%', display: 'mixed' } : { unitLabel: '%' });
    return { difficulty: d, lines: [], text: `Сколько процентов составляет ${fraction(r)}?`, answer, steps: [`${fraction(r)} = ${decimal} = ${show(value)} %.`], params: { kind: 'percent', k: r.n, n: r.d } };
  };
}

/** c: «Какую часть составляют 12,5 %? Запиши дробью.» → 1/8; a reduced fraction (§2.4.3). */
function toFraction(set: readonly Rational[]) {
  return (rng: Rng, d: number): Built => {
    const p = rng.pick(set);
    const value = ratDiv(p, rat(PERCENT));
    const answer = numberAnswer(value, { forms: ['fraction'], reduced: true });
    // «33 1/3/100» would not read: a mixed percent is divided by 100 with the sign «:».
    const over = decPlaces(p) === null ? `${show(p)} : 100` : `${show(p)}/100`;
    return { difficulty: d, lines: [], text: `Какую часть составляют ${show(p)} %? Запиши дробью.`, answer, steps: [`${show(p)} % = ${over} = ${fraction(value)}.`], params: { kind: 'fraction', p: show(p) } };
  };
}

/** d: «13 × 13» → 169, by the units: «13 × 13 = 13 × 10 + 13 × 3 = 169.» */
function square(set: readonly number[]) {
  return (rng: Rng, d: number): Built => {
    const n = rng.pick(set);
    const e = n % 10;
    const step = `${show(n)} × ${show(n)} = ${show(n)} × ${show(n - e)} + ${show(n)} × ${show(e)} = ${show(n * n)}.`;
    return { difficulty: d, lines: [`${show(n)} × ${show(n)}`], text: '', answer: numberAnswer(rat(n * n)), steps: [step], params: { kind: 'square', n } };
  };
}

/** e: «Половина от 246», «Четверть от 248», «Треть от 249»: N in 110…990, a multiple of 2, 4 or 3, not of 100. */
function part(rng: Rng, d: number, by: number, name: string): Built | null {
  const N = by * rng.int(Math.ceil(110 / by), Math.floor(990 / by));
  if (N % 100 === 0) return null;
  return { difficulty: d, lines: [], text: `${name} от ${show(N)}`, answer: numberAnswer(rat(N / by)), steps: [`${show(N)} : ${show(by)} = ${show(N / by)}.`], params: { kind: 'part', N, by } };
}

/** e: «Сколько штук в 1,5 дюжины?» (L-R17: the question word first) → 18. */
function dozens(rng: Rng, d: number): Built {
  const k = rng.pick(DOZENS);
  const value = ratMul(k, rat(12));
  return { difficulty: d, lines: [], text: `Сколько штук в ${count(k, DOZEN)}?`, answer: numberAnswer(value), steps: [`Дюжина — 12 штук: 12 × ${show(k)} = ${show(value)}.`], params: { kind: 'dozen', k: toNumber(k) } };
}

/** Variants a–e are stages 0–4; a variant whose D depends on the set is one row per D (Р3). */
const FACT_ROWS: readonly FactRow[] = [
  { stage: 0, d: 900, t: 10, make: toDecimal(FRACTIONS_EASY) },
  { stage: 0, d: 1000, t: 10, make: toDecimal(FRACTIONS_HARD) },
  { stage: 1, d: 950, t: 10, make: toPercent(FRACTIONS_EASY) },
  { stage: 1, d: 1050, t: 10, make: toPercent([...FRACTIONS_HARD, ...THIRDS]) },
  { stage: 2, d: 950, t: 10, make: toFraction(PERCENTS_EASY) },
  { stage: 2, d: 1050, t: 10, make: toFraction(PERCENTS_HARD) },
  { stage: 3, d: 950, t: 10, make: square(ints(11, 15)) },
  { stage: 3, d: 1050, t: 10, make: square(ints(16, 25).filter((n) => n !== 20)) },
  { stage: 4, d: 850, t: 10, make: (rng, d) => part(rng, d, 2, 'Половина') },
  {
    stage: 4,
    d: 950,
    t: 10,
    make: (rng, d) => {
      const which = rng.int(0, PARTS.length);
      const p = PARTS[which];
      return p === undefined ? dozens(rng, d) : part(rng, d, p.by, p.name);
    },
  },
];

function factBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(FACT_ROWS, targetD, rng);
  const built = row.make(rng, row.d);
  return built === null ? null : draftOf(row, built);
}

// ---------------------------------------------------------------------------------------------------------------
// m_fracof — «{k}/{n} от {N}»

interface FracOfRow extends Row {
  ns: readonly number[];
  /** The numerators of n allowed: k = 1, 1 < k < n, or 1 ≤ k < n; always in lowest terms with n. */
  k: (n: number) => number[];
  /** The whole part w: 0, or 1…3 on stage 3. */
  whole: readonly [number, number];
  /** The bounds of m in N = n·m. */
  m: (n: number) => readonly [number, number];
}

const coprime = (n: number, from: number): number[] => ints(from, n - 1).filter((k) => gcd(k, n) === 1);

/** n first, then k, w and m within the bounds of N, so that every denominator comes up as often. */
const FRACOF_ROWS: readonly FracOfRow[] = [
  { stage: 0, d: 900, t: 12, ns: [2, 3, 4, 5, 6, 8, 10], k: () => [1], whole: [0, 0], m: () => [2, 60] },
  { stage: 1, d: 980, t: 12, ns: [3, 4, 5, 6, 8, 10], k: (n) => coprime(n, 2), whole: [0, 0], m: (n) => [2, Math.min(40, Math.floor(120 / n))] },
  { stage: 2, d: 1060, t: 15, ns: [3, 4, 5, 6, 8, 10], k: (n) => coprime(n, 2), whole: [0, 0], m: (n) => [Math.max(13, Math.floor(120 / n) + 1), Math.min(200, Math.floor(600 / n))] },
  { stage: 3, d: 1150, t: 15, ns: [2, 3, 4, 5], k: (n) => coprime(n, 1), whole: [1, 3], m: () => [2, 20] },
];

function fracOfBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(FRACOF_ROWS, targetD, rng);
  const n = rng.pick(row.ns);
  const k = rng.pick(row.k(n));
  const w = rng.int(...row.whole);
  const m = rng.int(...row.m(n));
  const N = n * m;
  const whole = w * n + k;
  const answer = numberAnswer(rat(m * whole));
  const shown = fmt(rat(whole, n), w === 0 ? 'fraction' : 'mixed');
  const steps =
    w > 0
      ? [`${shown} = ${show(whole)}/${show(n)}. ${show(N)} : ${show(n)} × ${show(whole)} = ${show(m * whole)}.`]
      : k === 1
        ? [`Одна ${show(n)}-я от ${show(N)} — ${show(m)}.`]
        : [`Одна ${show(n)}-я от ${show(N)} — ${show(m)}. ${show(k)} таких — ${show(m)} × ${show(k)} = ${show(m * k)}.`];
  return draftOf(row, { difficulty: row.d, lines: [`${shown} от ${show(N)}`], text: '', answer, steps, params: { kind: 'fracof', w, k, n, N } });
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  m_addsub: definition(
    'm_addsub',
    { title: 'сложение и вычитание', tipName: 'на сложение и вычитание', advice: 'Считай по частям: сначала десятки, потом единицы.', lesson: null, dMin: 700, dMax: 1260 },
    addSubBuild,
  ),
  m_mul: definition(
    'm_mul',
    { title: 'умножение', tipName: 'на умножение', advice: 'Разбей число на десятки и единицы и умножай по частям.', lesson: null, dMin: 720, dMax: 1200 },
    mulBuild,
  ),
  m_div: definition(
    'm_div',
    { title: 'деление', tipName: 'на деление', advice: 'Разбей делимое на удобные части, которые делятся нацело.', lesson: null, dMin: 760, dMax: 1250 },
    divBuild,
  ),
  m_chain: definition(
    'm_chain',
    { title: 'счёт цепочкой', tipName: 'на счёт цепочкой', advice: 'Считай строго слева направо и держи в уме только последний результат.', lesson: 'chain', dMin: 850, dMax: 1210 },
    chainBuild,
  ),
  m_fact: definition(
    'm_fact',
    { title: 'дроби, проценты и квадраты наизусть', tipName: 'на дроби, проценты и квадраты наизусть', advice: 'Эти числа стоит помнить: 1/8 — это 0,125 и 12,5 %.', lesson: null, dMin: 850, dMax: 1050 },
    factBuild,
  ),
  m_fracof: definition(
    'm_fracof',
    { title: 'дробь от числа', tipName: 'на дробь от числа', advice: 'Сначала раздели на знаменатель, потом умножь на числитель.', lesson: null, dMin: 900, dMax: 1150 },
    fracOfBuild,
  ),
} satisfies Record<'m_addsub' | 'm_mul' | 'm_div' | 'm_chain' | 'm_fact' | 'm_fracof', PatternDef>;
