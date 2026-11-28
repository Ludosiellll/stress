/**
 * «Проценты и дроби» (spec §2.9): comparison, fraction arithmetic and conversion. p_smallest shows its question as text
 * and the five numbers as one monospace line (Р20); p_fracadd and p_fracmul are a bare expression (`text` empty);
 * p_convert puts the whole instruction in `text`, as m_fact does. Answers of the fraction kinds are shown as an
 * integer, a fraction or a mixed number (§2.4.3).
 */
import type { Rng } from '../../engine/rng';
import { MINUS } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { decPlaces, fmt, rat, ratAdd, ratCmp, ratDiv, ratEq, ratMul, ratOfDec, ratSub } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerForm, AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';

const SECOND = 1000;

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

/** What a stage builds: everything of the draft but the time, which the row gives. */
interface Built {
  difficulty: number;
  text: string;
  lines: readonly string[];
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

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'percent', ...names, source: 'generator', build };
}

/** The integers lo…hi. */
const ints = (lo: number, hi: number): number[] => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The numerators of proper fractions k/n in lowest terms: 1 ≤ k < n, gcd(k, n) = 1. */
const coprimeTo = (n: number): number[] => ints(1, n - 1).filter((k) => gcd(k, n) === 1);

/** «3/4», or «2 3/4» with a whole part — the prompt writes the parts as drawn, never through fmt. */
const written = (w: number, a: number, b: number): string => (w === 0 ? `${String(a)}/${String(b)}` : `${String(w)} ${String(a)}/${String(b)}`);

/** The notations an answer of fraction arithmetic is accepted in (§2.4.3). */
const FRACTION_FORMS: readonly AnswerForm[] = ['integer', 'fraction', 'mixed'];

/** «30/4 = 15/2 = 7 1/2»: the raw fraction, reduced, then with the whole part taken out — a step only when it changes. */
function simplified(n: number, d: number): string {
  const value = rat(n, d);
  const steps = [`${String(n)}/${String(d)}`, fmt(value, 'fraction'), fmt(value, 'mixed')];
  return steps.filter((s, i) => s !== steps[i - 1]).join(' = ');
}

// ---------------------------------------------------------------------------------------------------------------
// p_smallest — «Найди наименьшее из чисел:» (three times in four) or «…наибольшее…» over a line of five numbers

/** A number of the list: its value, its text as shown and the notation the answer keeps (Step 3 of the brief). */
interface Listed {
  value: Rational;
  text: string;
  form: AnswerForm;
}

const listed = (value: Rational, form: AnswerForm): Listed => ({ value, text: fmt(value, form), form });
/** digits / 10^places as a decimal: «0,305». */
const decimal = (digits: number, places: number): Listed => listed(ratOfDec(digits, places), 'decimal');

/** The fractions of stage 3 (§2.9), also the fractional parts of stage 4. */
const FRACTION_SET: readonly Rational[] = [
  [1, 3], [2, 3], [1, 4], [3, 4], [2, 5], [3, 5], [3, 8], [5, 8], [1, 6], [5, 6], [2, 7], [3, 7], [4, 9],
].map(([a, b]) => rat(a as number, b as number));
const SAME_DENOMINATORS: readonly number[] = [7, 9, 11, 12, 15];
/** The answer is at least 1/200 from the number nearest to it (§2.9). */
const MIN_GAP = rat(1, 200);
const NEGATIVE_BONUS = 50;

/** Stage 0: 2–3 different integers of 2…60, the rest different tenths of (0; 1). */
function integersAndTenths(rng: Rng): Listed[] {
  const whole = rng.int(2, 3);
  const integers = rng.shuffle(ints(2, 60)).slice(0, whole).map((n) => listed(rat(n), 'integer'));
  const tenths = rng.shuffle(ints(1, 9)).slice(0, 5 - whole).map((m) => decimal(m, 1));
  return [...integers, ...tenths];
}

/**
 * Stage 1: five decimals of (0; 1) with 1–3 places whose tenths are t or t + 1, so that the numbers are close and the
 * longer notation is not always the larger number; null when every notation has one length (two equal numbers are
 * rejected by the caller, with the other stages).
 */
function closeDecimals(rng: Rng): Listed[] | null {
  const t = rng.int(1, 8);
  const list = Array.from({ length: 5 }, () => {
    const places = rng.int(1, 3);
    const tenths = t + rng.int(0, 1);
    const rest = places === 1 ? 0 : places === 2 ? rng.int(1, 9) : 10 * rng.int(0, 9) + rng.int(1, 9);
    return decimal(tenths * 10 ** (places - 1) + rest, places);
  });
  return new Set(list.map((x) => x.text.length)).size === 1 ? null : list;
}

/** In a quarter of the lists of stages 0–1, one or two numbers (§2.9) get a minus. */
function withNegatives(rng: Rng, list: readonly Listed[]): Listed[] {
  if (rng.int(1, 4) !== 1) return [...list];
  const chosen = rng.shuffle(ints(0, list.length - 1)).slice(0, rng.int(1, 2));
  return list.map((x, i) => (chosen.includes(i) ? { value: { n: -x.value.n, d: x.value.d }, text: MINUS + x.text, form: x.form } : x));
}

/**
 * Stage 2: five 1/n with different n of 2…15, or five k/n with one n of 7, 9, 11, 12, 15 and different k. A fraction
 * of one denominator stays as drawn («3/12»); the answer itself must be in lowest terms (checked by the caller), so that
 * the answer is shown as the list shows it.
 */
function unitOrOneDenominator(rng: Rng): Listed[] {
  if (rng.int(0, 1) === 0) return rng.shuffle(ints(2, 15)).slice(0, 5).map((n) => listed(rat(1, n), 'fraction'));
  const n = rng.pick(SAME_DENOMINATORS);
  return rng
    .shuffle(ints(1, n - 1))
    .slice(0, 5)
    .map((k) => ({ value: rat(k, n), text: `${String(k)}/${String(n)}`, form: 'fraction' }));
}

/**
 * A decimal with 1–2 places near `whole + f`, in (whole; whole + 1): the decimals of stages 3–4 sit among the
 * fractions, so that the comparison needs the conversion. null when it leaves the interval or ends in a zero.
 */
function decimalNear(rng: Rng, whole: number, f: Rational): Listed | null {
  const places = rng.int(1, 2);
  const unit = 10 ** places;
  const m = Math.floor((f.n * unit) / f.d) + (places === 1 ? rng.int(-1, 2) : rng.int(-8, 9));
  if (m < 1 || m >= unit || m % 10 === 0) return null;
  return decimal(whole * unit + m, places);
}

/**
 * Stages 3 (whole 0) and 4 (whole 1): 2–3 different fractions of the set and decimals near them; at stage 4 the
 * fractions are 1 + f, shown as an improper fraction or a mixed number, at least one of each. null when a decimal fails.
 */
function fractionsAndDecimals(rng: Rng, whole: number): Listed[] | null {
  const count = rng.int(2, 3);
  const parts = rng.shuffle(FRACTION_SET).slice(0, count);
  const improper = whole === 0 ? count : rng.int(1, count - 1);
  const fractions = parts.map((f, i) => listed(ratAdd(rat(whole), f), i < improper ? 'fraction' : 'mixed'));
  const decimals: Listed[] = [];
  for (let i = count; i < 5; i++) {
    const x = decimalNear(rng, whole, rng.pick(parts));
    if (x === null) return null;
    decimals.push(x);
  }
  return [...fractions, ...decimals];
}

/** A value in decimals for the solution: finite ones padded to `width` places, repeating ones cut at three with «…». */
function asDecimal(x: Rational, width: number): string {
  if (x.d === 1) return fmt(x);
  const places = decPlaces(x);
  // Repeating values are positive (stages 2–4): the truncation is toward zero.
  return places === null ? `${fmt(ratOfDec(Math.floor((x.n * 1000) / x.d), 3), 'decimal', 3)}…` : fmt(x, 'decimal', width);
}

/**
 * The hundredths (×100, as integers) a learner may type for x: the rounding and the truncation of a repeating value —
 * both are accepted for a repeating answer (L-R7) — x itself with at most two places, none with more (only the exact
 * value is accepted then). Repeating values are positive (stages 2–4).
 */
function hundredths(x: Rational): number[] {
  const places = decPlaces(x);
  if (places !== null) return places <= 2 ? [(x.n * 100) / x.d] : [];
  const scaled = x.n * 100;
  return [Math.floor(scaled / x.d), Math.floor((2 * scaled + x.d) / (2 * x.d))];
}

/** The rule of a list that a pupil compares without decimals: negative numbers, unit fractions, one denominator. */
function hintOf(stage: number, list: readonly Listed[], largest: boolean): string | null {
  const negatives = list.filter((x) => x.value.n < 0).length;
  if (stage <= 1) {
    // The largest of a list with 1–2 negative numbers among five is positive: the minus does not matter then.
    if (largest || negatives === 0) return null;
    return negatives === 1 ? 'Отрицательное число меньше любого положительного.' : 'Из двух отрицательных чисел меньше то, что дальше от нуля.';
  }
  if (stage !== 2) return null;
  // By the notation: 1/12, 2/12, 3/12 reduce to numerators 1 too, but are a list of one denominator.
  if (list.every((x) => x.text.startsWith('1/'))) {
    return largest ? 'Из дробей с числителем 1 больше та, у которой знаменатель меньше.' : 'Из дробей с числителем 1 меньше та, у которой знаменатель больше.';
  }
  return largest ? 'Знаменатели одинаковые: больше та дробь, у которой больше числитель.' : 'Знаменатели одинаковые: меньше та дробь, у которой меньше числитель.';
}

const SMALLEST_ROWS: readonly Row[] = [
  { stage: 0, d: 850, t: 15 },
  { stage: 1, d: 950, t: 20 },
  { stage: 2, d: 1050, t: 20 },
  { stage: 3, d: 1150, t: 30 },
  { stage: 4, d: 1250, t: 30 },
];

function listFor(stage: number, rng: Rng): Listed[] | null {
  switch (stage) {
    case 0:
      return withNegatives(rng, integersAndTenths(rng));
    case 1: {
      const list = closeDecimals(rng);
      return list === null ? null : withNegatives(rng, list);
    }
    case 2:
      return unitOrOneDenominator(rng);
    default:
      return fractionsAndDecimals(rng, stage - 3);
  }
}

function smallestBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(SMALLEST_ROWS, targetD, rng);
  const drawn = listFor(row.stage, rng);
  if (drawn === null) return null;
  const list = rng.shuffle(drawn);
  const largest = rng.int(1, 4) === 1;
  const sorted = [...list].sort((x, y) => ratCmp(x.value, y.value));
  // Pairwise different values (§2.9): neighbours in the sorted list differ.
  if (sorted.some((x, i) => i > 0 && ratEq(x.value, (sorted[i - 1] as Listed).value))) return null;
  const [best, next] = (largest ? [sorted[4], sorted[3]] : [sorted[0], sorted[1]]) as [Listed, Listed];
  const gap = ratSub(best.value, next.value);
  if (ratCmp(gap.n < 0 ? { n: -gap.n, d: gap.d } : gap, MIN_GAP) < 0) return null;
  // «3/12» as the answer would be shown «1/4»: the answer keeps the notation of the list.
  if (best.text !== fmt(best.value, best.form)) return null;
  // L-R46: no hundredths a learner may type for the answer — «0,08» for 1/13 — are also another number rounded or cut
  // («0,08» for 1/12), and the reverse (0,28 and 2/7 cut): a wrong pick would be marked correct.
  const typed = hundredths(best.value);
  if (list.some((x) => x !== best && hundredths(x.value).some((h) => typed.includes(h)))) return null;
  const answer = numberAnswer(best.value, { display: best.form });
  const width = Math.max(...list.map((x) => (x.value.d === 1 ? 0 : (decPlaces(x.value) ?? 3))));
  const decimal = (x: Listed): string => asDecimal(x.value, width);
  const decimals = list.map(decimal).join('; ');
  const negative = list.some((x) => x.value.n < 0);
  const hint = hintOf(row.stage, list, largest);
  // A line may end in «…» (0,428…): no dot after it.
  const end = (s: string): string => (s.endsWith('…') ? s : `${s}.`);
  const steps = [
    ...(hint === null ? [] : [hint]),
    // Stage 0 without a minus needs no conversion: the tenths are below 1, the integers 2 and above.
    row.stage === 0 && !negative ? 'Десятичные здесь меньше 1, целые — не меньше 2.' : end(`Приведи к десятичным: ${decimals}`),
    end(`${largest ? 'Наибольшее' : 'Наименьшее'} — ${showAnswer(answer)}: ${decimal(best)} ${largest ? '>' : '<'} ${decimal(next)}`),
  ];
  // The numbers as shown, x0…x4: the reference reads them back on its own.
  const params = { kind: largest ? 'max' : 'min', ...Object.fromEntries(list.map((x, i) => [`x${String(i)}`, x.text])) };
  return draftOf(row, {
    difficulty: row.d + (negative ? NEGATIVE_BONUS : 0),
    text: largest ? 'Найди наибольшее из чисел:' : 'Найди наименьшее из чисел:',
    lines: [list.map((x) => x.text).join('; ')],
    answer,
    steps,
    params,
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_fracadd — «a/b ± c/d», the result above zero; mixed numbers at stage 3

const ADD_ROWS: readonly Row[] = [
  { stage: 0, d: 1050, t: 40 },
  { stage: 1, d: 1150, t: 50 },
  { stage: 2, d: 1220, t: 60 },
  { stage: 3, d: 1300, t: 75 },
];
const COPRIME_DENOMINATORS: readonly number[] = [2, 3, 4, 5, 7];
const SHARED_DENOMINATORS: readonly number[] = [4, 6, 8, 9, 10, 12];
const MAX_COMMON = 36;

/** Stage 3, like stage 0: b of 2…5, d = b × 2 or b × 3. */
function multipleDenominators(rng: Rng): [number, number] {
  const b = rng.pick([2, 3, 4, 5]);
  return [b, b * rng.pick([2, 3])];
}

/** «a/b ± c/d» with the fractions as drawn; the result is checked by the caller. */
interface Sum {
  a: number;
  b: number;
  c: number;
  d: number;
  sub: boolean;
}

/**
 * Stage 0 (L-R46): every expression of the row, drawn uniformly — through its parameters b = 2 took a quarter of the
 * stage with six expressions. For each pair of proper reduced fractions a/b, c/d with d = b × 2 or b × 3 (84 pairs): the
 * sum in both orders and the difference with the larger first, 252 expressions in all.
 */
const MULTIPLE_SUMS: readonly Sum[] = [2, 3, 4, 5].flatMap((b) =>
  [2 * b, 3 * b].flatMap((d) =>
    coprimeTo(b).flatMap((a) =>
      coprimeTo(d).flatMap((c) => {
        const [first, second] = [{ a, b, c, d }, { a: c, b: d, c: a, d: b }];
        return [{ ...first, sub: false }, { ...second, sub: false }, { ...(a * d > c * b ? first : second), sub: true }];
      }),
    ),
  ),
);

/** Stage 1: b, d of 2, 3, 4, 5, 7, coprime (so b ≠ d); null otherwise. */
function coprimeDenominators(rng: Rng): [number, number] | null {
  const [b, d] = [rng.pick(COPRIME_DENOMINATORS), rng.pick(COPRIME_DENOMINATORS)];
  return gcd(b, d) === 1 ? [b, d] : null;
}

/** Stage 2: b ≠ d of 4, 6, 8, 9, 10, 12 with a common factor and a common denominator up to 36; null otherwise. */
function sharedDenominators(rng: Rng): [number, number] | null {
  const [b, d] = [rng.pick(SHARED_DENOMINATORS), rng.pick(SHARED_DENOMINATORS)];
  const g = gcd(b, d);
  return b !== d && g > 1 && (b * d) / g <= MAX_COMMON ? [b, d] : null;
}

/** The denominators of stages 1–3 (stage 0 is drawn whole from MULTIPLE_SUMS). */
function denominatorsFor(stage: number, rng: Rng): [number, number] | null {
  switch (stage) {
    case 1:
      return coprimeDenominators(rng);
    case 2:
      return sharedDenominators(rng);
    default:
      // Stage 3: the fractional parts as at stages 0–1.
      return rng.int(0, 1) === 0 ? multipleDenominators(rng) : coprimeDenominators(rng);
  }
}

/**
 * The expression of a stage: stage 0 whole from its pool; stages 1–3 by the denominators and the numerators — their
 * sign is drawn by the caller after the whole parts (`sub` here is a placeholder), the order of the draws unchanged.
 */
function sumFor(stage: number, rng: Rng): Sum | null {
  if (stage === 0) return rng.pick(MULTIPLE_SUMS);
  const pair = denominatorsFor(stage, rng);
  if (pair === null) return null;
  const [b, d] = pair;
  return { a: rng.pick(coprimeTo(b)), b, c: rng.pick(coprimeTo(d)), d, sub: false };
}

/**
 * The second line of a sum or a difference of mixed numbers over the common denominator, in the school order: a
 * borrow when the first fractional part is smaller («3 1/6 − 1 4/6 = 2 7/6 − 1 4/6 = 1 3/6 = 1 1/2»), then the result
 * reduced with its whole part.
 */
function mixedLine(sub: boolean, w1: number, a: number, w2: number, c: number, L: number, value: Rational): string {
  const left = `${written(w1, a, L)} ${sub ? MINUS : '+'} ${written(w2, c, L)}`;
  const steps = [left];
  if (sub && a < c) steps.push(`${written(w1 - 1, a + L, L)} ${MINUS} ${written(w2, c, L)}`, written(w1 - 1 - w2, a + L - c, L));
  else if (sub) steps.push(written(w1 - w2, a - c, L));
  else {
    steps.push(written(w1 + w2, a + c, L));
    if (a + c > L) steps.push(written(w1 + w2 + 1, a + c - L, L));
  }
  const shown = fmt(value, 'mixed');
  if (shown !== steps.at(-1)) steps.push(shown);
  return steps.join(' = ');
}

function addBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(ADD_ROWS, targetD, rng);
  const drawn = sumFor(row.stage, rng);
  if (drawn === null) return null;
  const { a, b, c, d } = drawn;
  const [w1, w2] = row.stage === 3 ? [rng.int(1, 5), rng.int(1, 5)] : [0, 0];
  // Stage 0 drew its sign with the expression; stages 1–3 draw it here, + or − equally often.
  const sub = row.stage === 0 ? drawn.sub : rng.int(0, 1) === 1;
  const x = ratAdd(rat(w1), rat(a, b));
  const y = ratAdd(rat(w2), rat(c, d));
  const value = sub ? ratSub(x, y) : ratAdd(x, y);
  if (value.n <= 0) return null;
  const L = (b * d) / gcd(b, d);
  const [a2, c2] = [(a * L) / b, (c * L) / d];
  // A fraction already over L is not written again («1/6 = 1/6»).
  const conversions = [
    ...(b === L ? [] : [`${written(0, a, b)} = ${written(0, a2, L)}`]),
    ...(d === L ? [] : [`${written(0, c, d)} = ${written(0, c2, L)}`]),
  ];
  const sign = sub ? MINUS : '+';
  const second =
    row.stage === 3
      ? mixedLine(sub, w1, a2, w2, c2, L, value)
      : `${written(0, a2, L)} ${sign} ${written(0, c2, L)} = ${simplified(sub ? a2 - c2 : a2 + c2, L)}`;
  const answer = numberAnswer(value, { forms: FRACTION_FORMS, reduced: true });
  return draftOf(row, {
    difficulty: row.d,
    text: '',
    lines: [`${written(w1, a, b)} ${sign} ${written(w2, c, d)}`],
    answer,
    steps: [`Общий знаменатель ${String(L)}: ${conversions.join(', ')}.`, `${second}.`],
    params: { kind: sub ? 'sub' : 'add', w1, a, b, w2, c, d },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_fracmul — «a/b × N», «a/b × c/d», «N : a/b», «a/b : c/d»; one mixed number at stage 3

const MUL_ROWS: readonly Row[] = [
  { stage: 0, d: 1050, t: 30 },
  { stage: 1, d: 1120, t: 40 },
  { stage: 2, d: 1200, t: 45 },
  { stage: 3, d: 1280, t: 60 },
];
const MUL_N_DENOMINATORS: readonly number[] = [2, 3, 4, 5, 6, 8];
/** The numerator and the denominator of the answer are at most 100 (§2.9). */
const MAX_TERM = 100;
const FLIP_RULE = 'Делить на дробь — значит умножить на перевёрнутую';

/** A proper fraction in lowest terms with a denominator of 2…10 (stages 1–3). */
function fraction(rng: Rng): [number, number] {
  const b = rng.int(2, 10);
  return [rng.pick(coprimeTo(b)), b];
}

/** A factor p/q as written: «7/24», an integer «8» when q is 1 (so 1/8 flips to «8»). */
const factor = ([p, q]: readonly [number, number]): string => (q === 1 ? String(p) : written(0, p, q));

/**
 * The two lines of a division x : (1/y) once it is the product x × y of two reduced factors (L-R46): the rule with the
 * product, then «Сокращаем и перемножаем: 10 × 7/24 = 5 × 7/12 = 35/12 = 2 11/12.» — the cross-cancellation (when there
 * is any), the product, and its whole part. The product of cross-cancelled reduced factors is reduced itself.
 */
function divisionSteps(x: readonly [number, number], y: readonly [number, number]): string[] {
  const [[p, q], [r, s]] = [x, y];
  const [g1, g2] = [gcd(p, s), gcd(r, q)];
  const [p2, q2, r2, s2] = [p / g1, q / g2, r / g2, s / g1];
  const [n, d] = [p2 * r2, q2 * s2];
  // A factor cancelled down to 1 is not written («7/8 × 2 = 7/4», not «7/4 × 1»); a step equal to the next is dropped.
  const kept = [factor([p2, q2]), factor([r2, s2])].filter((f) => f !== '1');
  const steps = [`${factor(x)} × ${factor(y)}`, ...(g1 * g2 > 1 ? [kept.join(' × ')] : []), factor([n, d]), ...(d > 1 && n > d ? [fmt(rat(n, d), 'mixed')] : [])];
  const chain = steps.filter((step, i) => step !== steps[i + 1]);
  return [`${FLIP_RULE}: ${factor(x)} × ${factor(y)}.`, `Сокращаем и перемножаем: ${chain.join(' = ')}.`];
}

/** Stage 3: «2 1/4 = 9/4.» before the division; nothing for a fraction without a whole part. */
const toImproper = (w: number, a: number, b: number): string[] => (w === 0 ? [] : [`${written(w, a, b)} = ${written(0, w * b + a, b)}.`]);

interface Product {
  kind: string;
  value: Rational;
  line: string;
  steps: string[];
  params: Readonly<Record<string, number>>;
}

function timesNumber(rng: Rng): Product {
  const b = rng.pick(MUL_N_DENOMINATORS);
  const a = rng.pick(coprimeTo(b));
  const N = rng.int(2, 40);
  const line = `${written(0, a, b)} × ${String(N)}`;
  return {
    kind: 'mul_n',
    value: rat(a * N, b),
    line,
    steps: [`Умножаем числитель на ${String(N)}, знаменатель не меняется.`, `${line} = ${simplified(a * N, b)}.`],
    params: { a, b, N },
  };
}

function timesFraction(rng: Rng): Product {
  const [[a, b], [c, d]] = [fraction(rng), fraction(rng)];
  const line = `${written(0, a, b)} × ${written(0, c, d)}`;
  return {
    kind: 'mul',
    value: rat(a * c, b * d),
    line,
    steps: ['Числитель умножаем на числитель, знаменатель — на знаменатель.', `${line} = ${simplified(a * c, b * d)}.`],
    params: { a, b, c, d },
  };
}

/** «N : w a/b»: w is 0 at stage 2, of 1…3 at stage 3. */
function numberByFraction(rng: Rng, mixed: boolean): Product {
  const N = rng.int(2, 40);
  const [a, b] = fraction(rng);
  const w = mixed ? rng.int(1, 3) : 0;
  const top = w * b + a;
  return {
    kind: 'n_div',
    value: rat(N * b, top),
    line: `${String(N)} : ${written(w, a, b)}`,
    steps: [...toImproper(w, a, b), ...divisionSteps([N, 1], [b, top])],
    params: { N, w, a, b },
  };
}

/** «w1 a/b : w2 c/d»: both whole parts 0 at stage 2, one of them 1…3 at stage 3; null for a number divided by itself. */
function fractionByFraction(rng: Rng, mixed: boolean): Product | null {
  const [[a, b], [c, d]] = [fraction(rng), fraction(rng)];
  const w = mixed ? rng.int(1, 3) : 0;
  const [w1, w2] = rng.int(0, 1) === 0 ? [w, 0] : [0, w];
  const [top, bottom] = [w1 * b + a, w2 * d + c];
  if (ratEq(rat(top, b), rat(bottom, d))) return null;
  return {
    kind: 'div',
    value: ratDiv(rat(top, b), rat(bottom, d)),
    line: `${written(w1, a, b)} : ${written(w2, c, d)}`,
    steps: [...toImproper(w1, a, b), ...toImproper(w2, c, d), ...divisionSteps([top, b], [d, bottom])],
    params: { w1, a, b, w2, c, d },
  };
}

function productFor(stage: number, rng: Rng): Product | null {
  if (stage === 0) return timesNumber(rng);
  if (stage === 1) return timesFraction(rng);
  return rng.int(0, 1) === 0 ? numberByFraction(rng, stage === 3) : fractionByFraction(rng, stage === 3);
}

function mulBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(MUL_ROWS, targetD, rng);
  const product = productFor(row.stage, rng);
  if (product === null || product.value.n > MAX_TERM || product.value.d > MAX_TERM) return null;
  return draftOf(row, {
    difficulty: row.d,
    text: '',
    lines: [product.line],
    answer: numberAnswer(product.value, { forms: FRACTION_FORMS, reduced: true }),
    steps: product.steps,
    params: { kind: product.kind, ...product.params },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_convert — variants a–e are stages 0–4 (Р4); variant a has a row per D (Р3)

interface ConvertRow extends Row {
  make: (rng: Rng) => Omit<Built, 'difficulty'>;
}

const PERCENT = 100;

/** a: «Запиши десятичной дробью: 3/8» → 0,375; integer or decimal (§2.4.3). */
function toDecimal(ns: readonly number[]) {
  return (rng: Rng): Omit<Built, 'difficulty'> => {
    const n = rng.pick(ns);
    const k = rng.pick(coprimeTo(n));
    const value = rat(k, n);
    const shown = fmt(value, 'decimal');
    // n divides 10^places: through tenths, hundredths or thousandths; sixteenths (10 000) by division instead.
    const scale = 10 ** (decPlaces(value) as number);
    const step =
      n === 10
        ? `Знаменатель 10 — это один знак после запятой: ${written(0, k, n)} = ${shown}.`
        : n === 16
          ? `Раздели числитель на знаменатель: ${String(k)} : ${String(n)} = ${shown}.`
          : `Умножь числитель и знаменатель на ${String(scale / n)}: ${written(0, k, n)} = ${written(0, (k * scale) / n, scale)} = ${shown}.`;
    return {
      text: `Запиши десятичной дробью: ${written(0, k, n)}`,
      lines: [],
      answer: numberAnswer(value, { forms: ['integer', 'decimal'] }),
      steps: [step],
      params: { kind: 'decimal', k, n },
    };
  };
}

/**
 * The numerators m of m/10^p for variant b: p places exactly (m not a multiple of 10), the fraction reduces (a
 * decimal like 0,7 = 7/10 asks nothing of the stage), and the denominator is at most 200 — for three places that means
 * m ends in 5 (denominators 200, 40, 8).
 */
const DECIMAL_NUMERATORS: readonly (readonly number[])[] = [
  [2, 4, 5, 6, 8],
  ints(1, 99).filter((m) => m % 10 !== 0 && (m % 2 === 0 || m % 5 === 0)),
  ints(0, 99).map((j) => 10 * j + 5),
];
/** All 155 decimals of variant b as [m, places], drawn uniformly (L-R46): by places first, the five tenths took 36 %. */
const DECIMAL_POOL: readonly (readonly [number, number])[] = DECIMAL_NUMERATORS.flatMap((ms, i) => ms.map((m) => [m, i + 1] as const));

/** b: «Запиши обыкновенной несократимой дробью: 0,375» → 375/1000, reduced by 125: 3/8. */
function toFraction(rng: Rng): Omit<Built, 'difficulty'> {
  const [m, places] = rng.pick(DECIMAL_POOL);
  const scale = 10 ** places;
  const value = rat(m, scale);
  const x = fmt(value, 'decimal');
  return {
    text: `Запиши обыкновенной несократимой дробью: ${x}`,
    lines: [],
    answer: numberAnswer(value, { forms: ['fraction'], reduced: true }),
    steps: [`${x} = ${written(0, m, scale)}, сокращаем на ${String(gcd(m, scale))}: ${fmt(value, 'fraction')}.`],
    // The decimal as shown: as a number it would equal the answer, and the kit would take it for the answer drawn.
    params: { kind: 'fraction', x },
  };
}

/** c: «Запиши неправильной дробью: 2 3/4» → 11/4, or «Выдели целую часть: 11/4» → 2 3/4 — equally often. */
function wholeOrImproper(rng: Rng): Omit<Built, 'difficulty'> {
  const b = rng.int(2, 9);
  const w = rng.int(1, 9);
  const a = rng.pick(coprimeTo(b));
  const n = w * b + a;
  const value = rat(n, b);
  if (rng.int(0, 1) === 0) {
    return {
      text: `Запиши неправильной дробью: ${written(w, a, b)}`,
      lines: [],
      answer: numberAnswer(value, { forms: ['fraction'], reduced: true }),
      steps: [`Умножь целую часть на знаменатель и прибавь числитель: ${String(w)} × ${String(b)} + ${String(a)} = ${String(n)}.`],
      params: { kind: 'improper', w, a, b },
    };
  }
  return {
    text: `Выдели целую часть: ${written(0, n, b)}`,
    lines: [],
    answer: numberAnswer(value, { forms: ['integer', 'mixed'], reduced: true }),
    steps: [`Раздели с остатком: ${String(n)} = ${String(w)} × ${String(b)} + ${String(a)}.`],
    params: { kind: 'whole', n, b },
  };
}

const REDUCE_K: readonly number[] = [2, 3, 4, 5, 6, 8, 9, 12];

/** d: «Сократи дробь: 12/18» → 2/3, with a < b ≤ 12 coprime and k of the table. */
function reduce(rng: Rng): Omit<Built, 'difficulty'> {
  const k = rng.pick(REDUCE_K);
  const b = rng.int(2, 12);
  const a = rng.pick(coprimeTo(b));
  const [p, q] = [k * a, k * b];
  return {
    text: `Сократи дробь: ${written(0, p, q)}`,
    lines: [],
    answer: numberAnswer(rat(a, b), { forms: ['fraction'], reduced: true }),
    steps: [`Числитель и знаменатель делим на ${String(k)}: ${written(0, p, q)} = ${written(0, a, b)}.`],
    params: { kind: 'reduce', p, q },
  };
}

/** All 79 proper fractions k/n in lowest terms with n of the table, drawn uniformly (L-R46): by n first, 1/2 took 10,5 %. */
const PERCENT_POOL: readonly (readonly [number, number])[] = [2, 4, 5, 8, 10, 20, 25, 40, 50].flatMap((n) => coprimeTo(n).map((k) => [k, n] as const));

/** e: «Запиши в процентах: 3/20» → 15 %; through hundredths when n divides 100, else through the decimal. */
function toPercent(rng: Rng): Omit<Built, 'difficulty'> {
  const [k, n] = rng.pick(PERCENT_POOL);
  const value = ratMul(rat(k, n), rat(PERCENT));
  const way = PERCENT % n === 0 ? written(0, (k * PERCENT) / n, PERCENT) : `${String(k)} : ${String(n)} = ${fmt(rat(k, n), 'decimal')}`;
  return {
    text: `Запиши в процентах: ${written(0, k, n)}`,
    lines: [],
    answer: numberAnswer(value, { unitLabel: '%' }),
    steps: [`${written(0, k, n)} = ${way} = ${fmt(value)} %.`],
    params: { kind: 'percent', k, n },
  };
}

const CONVERT_ROWS: readonly ConvertRow[] = [
  { stage: 0, d: 950, t: 30, make: toDecimal([2, 4, 5, 10, 20, 25, 50]) },
  { stage: 0, d: 1050, t: 30, make: toDecimal([8, 16, 40, 125]) },
  { stage: 1, d: 1050, t: 40, make: toFraction },
  { stage: 2, d: 950, t: 30, make: wholeOrImproper },
  { stage: 3, d: 1000, t: 30, make: reduce },
  { stage: 4, d: 1050, t: 30, make: toPercent },
];

function convertBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(CONVERT_ROWS, targetD, rng);
  return draftOf(row, { difficulty: row.d, ...row.make(rng) });
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  p_smallest: definition(
    'p_smallest',
    { title: 'сравнение чисел', tipName: 'на сравнение чисел', advice: 'Переведи все числа в десятичные дроби и сравни по разрядам.', lesson: null, dMin: 850, dMax: 1250 },
    smallestBuild,
  ),
  p_fracadd: definition(
    'p_fracadd',
    { title: 'сложение дробей', tipName: 'на сложение дробей', advice: 'Приведи дроби к общему знаменателю и только потом складывай числители.', lesson: null, dMin: 1050, dMax: 1300 },
    addBuild,
  ),
  p_fracmul: definition(
    'p_fracmul',
    {
      title: 'умножение и деление дробей',
      tipName: 'на умножение и деление дробей',
      advice: 'Делить на дробь — значит умножить на перевёрнутую.',
      lesson: 'fraction_division',
      dMin: 1050,
      dMax: 1280,
    },
    mulBuild,
  ),
  p_convert: definition(
    'p_convert',
    { title: 'перевод дробей', tipName: 'на перевод дробей', advice: 'Дробь — это деление: числитель раздели на знаменатель.', lesson: null, dMin: 950, dMax: 1050 },
    convertBuild,
  ),
} satisfies Record<'p_smallest' | 'p_fracadd' | 'p_fracmul' | 'p_convert', PatternDef>;
