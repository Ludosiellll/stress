/**
 * The explanation of a number series (spec §2.11): the parameters of the family's rule, found from the terms by the
 * formulas of families.ts and in its order of rules (the rule that names the item's difficulty), put into the template
 * of the family; then the answer line. The first line has its own limit of 120 characters (Р17).
 */
import { MINUS, plural, ruInt } from '../../engine/text';
import { answerLine, numberAnswer } from '../tasks/draft';
import { rat } from '../tasks/rational';
import type { AnswerSpec } from '../tasks/types';
import type { FamilyId } from './families';
import { ALPHABET } from './letters';

/** The shown terms, then the answer. */
type Terms = readonly number[];
/** The first line of the explanation, or null when the terms do not follow a rule of the family. */
type Explain = (t: Terms) => string | null;

const at = (t: Terms, i: number): number => t[i] as number;
const lastShown = (t: Terms): number => at(t, t.length - 2);
const answerOf = (t: Terms): number => at(t, t.length - 1);
const diffs = (t: Terms): number[] => t.slice(1).map((x, i) => x - at(t, i));
const evens = <T>(xs: readonly T[]): T[] => xs.filter((_, i) => i % 2 === 0);
const odds = <T>(xs: readonly T[]): T[] => xs.filter((_, i) => i % 2 === 1);

/** Whether rule(i) gives t_i for every i from `from` on. */
function follows(t: Terms, from: number, rule: (i: number) => number): boolean {
  for (let i = from; i < t.length; i++) if (rule(i) !== at(t, i)) return false;
  return true;
}

/** Integer n / d, or null when d is 0 or does not divide n (as in families.ts). */
const quotient = (n: number, d: number): number | null => (d !== 0 && n % d === 0 ? n / d : null);
const arithmetic = (xs: Terms): boolean => follows(xs, 2, (i) => 2 * at(xs, i - 1) - at(xs, i - 2));

/** «+5», «−3». */
const signed = (n: number): string => (n < 0 ? ruInt(n) : `+${ruInt(n)}`);
/** «29 + 6», «−12 − 5». */
const plusMinus = (x: number, d: number): string => `${ruInt(x)} ${d < 0 ? MINUS : '+'} ${ruInt(Math.abs(d))}`;
/** A negative factor takes brackets in an expression: «12 × (−2)». */
const factor = (r: number): string => (r < 0 ? `(${ruInt(r)})` : ruInt(r));
/**
 * The shift of powers and primes: the template says «к каждому прибавлено {c}», which does not fit a negative c, so
 * that one reads «из каждого вычтено {|c|}».
 */
const shifted = (c: number): string => (c > 0 ? `, к каждому прибавлено ${ruInt(c)}` : c < 0 ? `, из каждого вычтено ${ruInt(-c)}` : '');
/** The interleaved series the answer belongs to: the second when it stands at an odd index. */
const whichSeries = (t: Terms): string => ((t.length - 1) % 2 === 1 ? 'второго' : 'первого');
const list = (xs: Terms): string => xs.map((x) => ruInt(x)).join(', ');

const letter = (position: number): string => ALPHABET[position - 1] as string;
const SKIPPED = ['одну', 'две', 'три'];
/** A letter step in words: «подряд», «через одну» (step 2), «через три» (step 4), «через 4 буквы» (step 5). */
function skipping(step: number): string {
  const skipped = Math.abs(step) - 1;
  if (skipped === 0) return 'подряд';
  return `через ${SKIPPED[skipped - 1] ?? `${String(skipped)} ${plural(skipped, 'букву', 'буквы', 'букв')}`}`;
}

function isPrime(n: number): boolean {
  if (n < 2) return false;
  for (let k = 2; k * k <= n; k++) if (n % k === 0) return false;
  return true;
}

/** The prime `steps` primes after the prime p. */
function primeAfter(p: number, steps: number): number {
  let q = p;
  for (let k = 0; k < steps; k++) {
    q++;
    while (!isPrime(q)) q++;
  }
  return q;
}

/** t_i = P(k + s·i) + c: the primes from t_0 − c, `s` primes apart. */
function primeRun(t: Terms, s: number, c: number): boolean {
  let p = at(t, 0) - c;
  if (!isPrime(p)) return false;
  for (let i = 1; i < t.length; i++) {
    p = primeAfter(p, s);
    if (p + c !== at(t, i)) return false;
  }
  return true;
}

/** c = 0 first, as in families.ts: of two fits that agree, the simpler one names the difficulty. */
const PRIMES_C = [0, ...Array.from({ length: 21 }, (_, i) => i - 10).filter((c) => c !== 0)];
const POWERS_K = Array.from({ length: 11 }, (_, i) => i);

const EXPLAIN: Readonly<Partial<Record<FamilyId, Explain>>> = {
  arith: (t) => {
    const d = at(t, 1) - at(t, 0);
    if (!follows(t, 2, (i) => at(t, i - 1) + d)) return null;
    return `Каждое число на ${ruInt(Math.abs(d))} ${d > 0 ? 'больше' : 'меньше'} предыдущего: ${plusMinus(lastShown(t), d)} = ${ruInt(answerOf(t))}.`;
  },
  geom: (t) => {
    const r = quotient(at(t, 1), at(t, 0));
    if (r === null || !follows(t, 2, (i) => r * at(t, i - 1))) return null;
    return `Каждое число получается из предыдущего умножением на ${ruInt(r)}: ${ruInt(lastShown(t))} × ${factor(r)} = ${ruInt(answerOf(t))}.`;
  },
  second: (t) => {
    const d = diffs(t);
    const e = at(d, 1) - at(d, 0);
    if (!follows(d, 2, (i) => at(d, i - 1) + e)) return null;
    const next = at(d, d.length - 1);
    return `Разности идут по порядку: ${list(d.slice(0, -1))}. Следующая — ${ruInt(next)}: ${plusMinus(lastShown(t), next)} = ${ruInt(answerOf(t))}.`;
  },
  alt: (t) => {
    if (!arithmetic(evens(t)) || !arithmetic(odds(t))) return null;
    const shown = t.slice(0, -1);
    return `Здесь два ряда через один: ${list(evens(shown))} и ${list(odds(shown))}. Нужное число — из ${whichSeries(t)}: ${ruInt(answerOf(t))}.`;
  },
  fib: (t) => {
    for (const k of [1, 2]) {
      const c = at(t, 2) - at(t, 1) - k * at(t, 0);
      if (!follows(t, 3, (i) => at(t, i - 1) + k * at(t, i - 2) + c)) continue;
      const twice = k > 1 ? `, второе берётся ${String(k)} раза` : '';
      // The template's «и ещё {c}» does not fit a negative c: that one reads «минус {|c|}».
      const more = c > 0 ? `, и ещё ${ruInt(c)}` : c < 0 ? `, минус ${ruInt(-c)}` : '';
      return `Каждое число — сумма двух предыдущих${twice}${more}: ${ruInt(answerOf(t))}.`;
    }
    return null;
  },
  linrec: (t) => {
    // t1 = t0 leaves a undefined; such a series is constant (as in families.ts).
    const a = quotient(at(t, 2) - at(t, 1), at(t, 1) - at(t, 0));
    if (a === null) return null;
    const b = at(t, 1) - a * at(t, 0);
    if (!follows(t, 3, (i) => a * at(t, i - 1) + b)) return null;
    return `Каждое число — предыдущее, умноженное на ${ruInt(a)}, ${b < 0 ? 'минус' : 'плюс'} ${ruInt(Math.abs(b))}: ${ruInt(answerOf(t))}.`;
  },
  powers: (t) => {
    for (const p of [2, 3]) {
      for (const k of POWERS_K) {
        const c = at(t, 0) - k ** p;
        if (follows(t, 1, (i) => (i + k) ** p + c)) return `Это ${p === 2 ? 'квадраты' : 'кубы'} чисел подряд${shifted(c)}: ${ruInt(answerOf(t))}.`;
      }
    }
    return null;
  },
  opcycle: (t) => {
    const [t0, t1, t2] = [at(t, 0), at(t, 1), at(t, 2)];
    for (const addFirst of [true, false]) {
      const b = addFirst ? quotient(t2, t1) : quotient(t1, t0);
      if (b === null) continue;
      const a = addFirst ? t1 - t0 : t2 - t1;
      // Operation i − 1 makes t_i; the even-numbered operations are the first one.
      const isAdd = (i: number): boolean => ((i - 1) % 2 === 0) === addFirst;
      if (!follows(t, 1, (i) => (isAdd(i) ? at(t, i - 1) + a : at(t, i - 1) * b))) continue;
      const [plus, times] = [signed(a), `×${factor(b)}`];
      // The operations in the order they come in the series.
      const ops = addFirst ? [plus, times] : [times, plus];
      return `Действия чередуются: ${ops.join(', ')}. Сейчас очередь ${isAdd(t.length - 1) ? plus : times}: ${ruInt(answerOf(t))}.`;
    }
    return null;
  },
  letters: (t) => {
    const d = diffs(t);
    const after = `после ${letter(lastShown(t))} — ${letter(answerOf(t))}`;
    const step = at(d, 0);
    if (follows(d, 1, () => step)) return `Буквы идут ${skipping(step)}${step < 0 ? ', назад по алфавиту' : ''}: ${after}.`;
    // As letterFits: a second-order rule from 4 shown letters, two interleaved series from 6; the lines follow the
    // templates of second and alt.
    const e = at(d, 1) - step;
    if (t.length >= 5 && follows(d, 2, (i) => at(d, i - 1) + e)) {
      return `Шаги по алфавиту идут по порядку: ${list(d.slice(0, -1))}. Следующий — ${ruInt(at(d, d.length - 1))}: ${after}.`;
    }
    if (t.length >= 7 && arithmetic(evens(t)) && arithmetic(odds(t))) {
      const shown = t.slice(0, -1).map(letter);
      return `Здесь два ряда букв через одну: ${evens(shown).join(', ')} и ${odds(shown).join(', ')}. Нужная буква — из ${whichSeries(t)}: ${letter(answerOf(t))}.`;
    }
    return null;
  },
  addsub: (t) => {
    const d = diffs(t);
    for (const cycle of [2, 3]) {
      if (follows(d, cycle, (i) => at(d, i - cycle))) {
        return `Шаги повторяются: ${d.slice(0, cycle).map(signed).join(', ')}. Следующий шаг ${signed(at(d, d.length - 1))}: ${ruInt(answerOf(t))}.`;
      }
    }
    return null;
  },
  primes: (t) => {
    for (const s of [1, 2]) {
      for (const c of PRIMES_C) if (primeRun(t, s, c)) return `Это простые числа ${s === 1 ? 'подряд' : 'через одно'}${shifted(c)}: ${ruInt(answerOf(t))}.`;
    }
    return null;
  },
};

/** The answer of a series task: a letter by its position, a number otherwise (any notation of the integer). */
export function seriesAnswer(family: FamilyId, answer: number): AnswerSpec {
  return family === 'letters' ? { kind: 'letter', position: answer } : numberAnswer(rat(answer));
}

/**
 * Two lines: the rule of the family with the parameters found from `shown` and `answer` (spec §2.11), then
 * «Ответ: {ответ}.». RangeError for a held-out family (it has no explanation) and for terms that follow no rule of
 * the family.
 */
export function explainSeries(family: FamilyId, shown: readonly number[], answer: number): string[] {
  const explain = EXPLAIN[family];
  if (explain === undefined) throw new RangeError(`${family}: a held-out family has no explanation`);
  const line = explain([...shown, answer]);
  if (line === null) throw new RangeError(`${family}: ${shown.join(', ')} → ${String(answer)} follows no rule of the family`);
  return [line, answerLine(seriesAnswer(family, answer))];
}
