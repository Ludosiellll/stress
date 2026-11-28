import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import { explainSeries } from './explain';
import { HELD_OUT_FAMILIES, TRAINING_FAMILIES, type FamilyId } from './families';
import { attemptItem, type SeriesItem } from './generate';
import { ALPHABET } from './letters';

const RUNS = 1000;
/** Р17: the explanation line of a series has its own limit; two listed series do not fit in the 90 of a solution line. */
const MAX_LINE = 120;
const SEED = fc.integer({ min: 0, max: 0x7fffffff });

// ---------------------------------------------------------------------------------------------------------------
// The test's own notation and parameters, written apart from explain.ts

/** «−12», «12 500» with a no-break space from 10 000. */
function ru(n: number): string {
  const digits = String(Math.abs(n));
  const body = Math.abs(n) >= 10_000 ? digits.replace(/\B(?=(\d{3})+$)/g, NBSP) : digits;
  return n < 0 ? `−${body}` : body;
}
const signed = (n: number): string => (n < 0 ? ru(n) : `+${ru(n)}`);
/** «29 + 6», «−12 − 5». */
const step = (last: number, d: number): string => `${ru(last)} ${d < 0 ? '−' : '+'} ${ru(Math.abs(d))}`;
const letter = (position: number): string => ALPHABET[position - 1] as string;
const diffs = (t: readonly number[]): number[] => t.slice(1).map((x, i) => x - (t[i] as number));
const at = (t: readonly number[], i: number): number => t[i] as number;
const constant = (xs: readonly number[]): boolean => xs.every((x) => x === xs[0]);
const evens = <T>(xs: readonly T[]): T[] => xs.filter((_, i) => i % 2 === 0);
const odds = <T>(xs: readonly T[]): T[] => xs.filter((_, i) => i % 2 === 1);
/** «к каждому прибавлено 3» / «из каждого вычтено 3» / nothing. */
const shifted = (c: number): string => (c > 0 ? `, к каждому прибавлено ${ru(c)}` : c < 0 ? `, из каждого вычтено ${ru(-c)}` : '');

const PRIMES: readonly number[] = (() => {
  const out: number[] = [];
  for (let n = 2; out.length < 60; n++) if (out.every((p) => n % p !== 0)) out.push(n);
  return out;
})();
const NONZERO_10 = Array.from({ length: 21 }, (_, i) => i - 10).filter((c) => c !== 0);

/** The first line the test expects for `t` (the shown terms, then the answer), with the rule found by the test itself. */
type Expect = (t: readonly number[]) => { line: string; rule: string };

const EXPECTED: Readonly<Record<Exclude<FamilyId, 'powstep' | 'twostep' | 'digitsum'>, Expect>> = {
  arith: (t) => {
    // The step is the difference of neighbours.
    const d = at(t, 1) - at(t, 0);
    expect(constant(diffs(t))).toBe(true);
    const [last, answer] = t.slice(-2) as [number, number];
    return { line: `Каждое число на ${ru(Math.abs(d))} ${d > 0 ? 'больше' : 'меньше'} предыдущего: ${step(last, d)} = ${ru(answer)}.`, rule: d < 0 ? 'down' : 'up' };
  },
  geom: (t) => {
    // The factor is the ratio of neighbours.
    const r = at(t, 1) / at(t, 0);
    expect(t.every((x, i) => i === 0 || x === r * at(t, i - 1))).toBe(true);
    const [last, answer] = t.slice(-2) as [number, number];
    return { line: `Каждое число получается из предыдущего умножением на ${ru(r)}: ${ru(last)} × ${r < 0 ? `(${ru(r)})` : ru(r)} = ${ru(answer)}.`, rule: r < 0 ? 'negative' : 'positive' };
  },
  second: (t) => {
    const d = diffs(t);
    expect(constant(diffs(d))).toBe(true);
    const next = d.at(-1) as number;
    const [last, answer] = t.slice(-2) as [number, number];
    return { line: `Разности идут по порядку: ${d.slice(0, -1).map(ru).join(', ')}. Следующая — ${ru(next)}: ${step(last, next)} = ${ru(answer)}.`, rule: next < 0 ? 'down' : 'up' };
  },
  alt: (t) => {
    const shown = t.slice(0, -1);
    expect(constant(diffs(evens(t))) && constant(diffs(odds(t)))).toBe(true);
    const which = (t.length - 1) % 2 === 1 ? 'второго' : 'первого';
    return { line: `Здесь два ряда через один: ${evens(shown).map(ru).join(', ')} и ${odds(shown).map(ru).join(', ')}. Нужное число — из ${which}: ${ru(at(t, t.length - 1))}.`, rule: which };
  },
  fib: (t) => {
    // t3 − t2 = t2 − t1 + k·(t1 − t0): k from the first four terms (from the next four when t1 = t0).
    const k = at(t, 1) !== at(t, 0) ? (at(t, 3) - 2 * at(t, 2) + at(t, 1)) / (at(t, 1) - at(t, 0)) : (at(t, 4) - 2 * at(t, 3) + at(t, 2)) / (at(t, 2) - at(t, 1));
    const c = at(t, 2) - at(t, 1) - k * at(t, 0);
    expect(t.every((x, i) => i < 2 || x === at(t, i - 1) + k * at(t, i - 2) + c)).toBe(true);
    const twice = k === 2 ? ', второе берётся 2 раза' : '';
    const more = c > 0 ? `, и ещё ${ru(c)}` : c < 0 ? `, минус ${ru(-c)}` : '';
    return { line: `Каждое число — сумма двух предыдущих${twice}${more}: ${ru(at(t, t.length - 1))}.`, rule: `k${String(k)} c${String(Math.sign(c))}` };
  },
  linrec: (t) => {
    const a = (at(t, 2) - at(t, 1)) / (at(t, 1) - at(t, 0));
    const b = at(t, 1) - a * at(t, 0);
    expect(t.every((x, i) => i === 0 || x === a * at(t, i - 1) + b)).toBe(true);
    return { line: `Каждое число — предыдущее, умноженное на ${ru(a)}, ${b < 0 ? 'минус' : 'плюс'} ${ru(Math.abs(b))}: ${ru(at(t, t.length - 1))}.`, rule: b < 0 ? 'minus' : 'plus' };
  },
  powers: (t) => {
    // Cubes have a constant third difference (6), squares a constant second difference (2).
    const cubes = !constant(diffs(diffs(t)));
    const first = at(t, 1) - at(t, 0);
    const k = cubes ? Array.from({ length: 11 }, (_, i) => i).find((i) => 3 * i * i + 3 * i + 1 === first) : (first - 1) / 2;
    if (k === undefined) throw new Error(`no base for ${t.join(', ')}`);
    const p = cubes ? 3 : 2;
    const c = at(t, 0) - k ** p;
    expect(t.every((x, i) => x === (i + k) ** p + c)).toBe(true);
    return { line: `Это ${cubes ? 'кубы' : 'квадраты'} чисел подряд${shifted(c)}: ${ru(at(t, t.length - 1))}.`, rule: `${cubes ? 'cubes' : 'squares'} c${String(Math.sign(c))}` };
  },
  opcycle: (t) => {
    // The first operation is an addition when the steps 0 and 2 add the same number.
    const addFirst = at(t, 1) - at(t, 0) === at(t, 3) - at(t, 2);
    const a = addFirst ? at(t, 1) - at(t, 0) : at(t, 2) - at(t, 1);
    const b = addFirst ? at(t, 2) / at(t, 1) : at(t, 1) / at(t, 0);
    const isAdd = (i: number): boolean => ((i - 1) % 2 === 0) === addFirst;
    expect(t.every((x, i) => i === 0 || x === (isAdd(i) ? at(t, i - 1) + a : at(t, i - 1) * b))).toBe(true);
    const [plus, times] = [signed(a), `×${ru(b)}`];
    const ops = addFirst ? [plus, times] : [times, plus];
    return { line: `Действия чередуются: ${ops.join(', ')}. Сейчас очередь ${isAdd(t.length - 1) ? plus : times}: ${ru(at(t, t.length - 1))}.`, rule: addFirst ? 'add first' : 'multiply first' };
  },
  letters: (t) => {
    const d = diffs(t);
    const [last, answer] = (t.slice(-2) as [number, number]).map(letter) as [string, string];
    if (constant(d)) {
      const skipped = Math.abs(at(d, 0)) - 1;
      const how = skipped === 0 ? 'подряд' : `через ${['одну', 'две', 'три'][skipped - 1] as string}`;
      return { line: `Буквы идут ${how}${at(d, 0) < 0 ? ', назад по алфавиту' : ''}: после ${last} — ${answer}.`, rule: `arith ${String(at(d, 0))}` };
    }
    if (constant(diffs(d))) {
      return { line: `Шаги по алфавиту идут по порядку: ${d.slice(0, -1).map(String).join(', ')}. Следующий — ${String(d.at(-1))}: после ${last} — ${answer}.`, rule: 'second' };
    }
    expect(constant(diffs(evens(t))) && constant(diffs(odds(t)))).toBe(true);
    const shown = t.slice(0, -1).map(letter);
    return { line: `Здесь два ряда букв через одну: ${evens(shown).join(', ')} и ${odds(shown).join(', ')}. Нужная буква — из второго: ${answer}.`, rule: 'alt' };
  },
  addsub: (t) => {
    const d = diffs(t);
    const cycle = d.every((x, i) => x === d[i % 2]) ? 2 : 3;
    expect(d.every((x, i) => x === d[i % cycle])).toBe(true);
    return { line: `Шаги повторяются: ${d.slice(0, cycle).map(signed).join(', ')}. Следующий шаг ${signed(d.at(-1) as number)}: ${ru(at(t, t.length - 1))}.`, rule: `cycle ${String(cycle)}` };
  },
  primes: (t) => {
    // The first rule in the order of the families: through one after in a row, the plain primes before a shift.
    for (const s of [1, 2]) {
      for (const c of [0, ...NONZERO_10]) {
        const k = PRIMES.indexOf(at(t, 0) - c);
        if (k >= 0 && t.every((x, i) => x === (PRIMES[k + s * i] as number) + c)) {
          return { line: `Это простые числа ${s === 1 ? 'подряд' : 'через одно'}${shifted(c)}: ${ru(at(t, t.length - 1))}.`, rule: `s${String(s)} c${String(Math.sign(c))}` };
        }
      }
    }
    throw new Error(`not primes: ${t.join(', ')}`);
  },
};

/** The rules each family must show over 1000 series: every clause of its template comes up. */
const RULES: Readonly<Record<keyof typeof EXPECTED, readonly string[]>> = {
  arith: ['up', 'down'],
  geom: ['positive', 'negative'],
  second: ['up', 'down'],
  alt: ['второго'],
  fib: ['k1 c0', 'k1 c1', 'k1 c-1', 'k2 c0', 'k2 c1', 'k2 c-1'],
  linrec: ['plus', 'minus'],
  powers: ['squares c0', 'squares c1', 'squares c-1', 'cubes c0', 'cubes c1', 'cubes c-1'],
  opcycle: ['add first', 'multiply first'],
  letters: ['arith 1', 'arith 2', 'arith 3', 'arith 4', 'arith -1', 'arith -2', 'arith -3', 'arith -4', 'second', 'alt'],
  addsub: ['cycle 2', 'cycle 3'],
  primes: ['s1 c0', 's1 c1', 's1 c-1', 's2 c0', 's2 c1', 's2 c-1'],
};

/** An accepted series of the family: the first accepted attempt for the seed (the whole range of D). */
function seriesOf(family: FamilyId, seed: number): SeriesItem {
  for (let i = 0; ; i++) {
    const item = attemptItem(family, seed, i);
    if (item !== null) return item;
  }
}

describe('explainSeries', () => {
  for (const family of TRAINING_FAMILIES) {
    const expected = EXPECTED[family as keyof typeof EXPECTED];
    it(`${family}: two lines — the rule with its parameters as §2.11 words it, at most 120 characters, then the answer line`, () => {
      const rules = new Set<string>();
      fc.assert(
        fc.property(SEED, (seed) => {
          const { shown, answer } = seriesOf(family, seed);
          const lines = explainSeries(family, shown, answer);
          const want = expected([...shown, answer]);
          rules.add(want.rule);
          expect(lines).toEqual([want.line, `Ответ: ${family === 'letters' ? letter(answer) : ru(answer)}.`]);
          expect(lines[0]?.length).toBeLessThanOrEqual(MAX_LINE);
        }),
        { numRuns: RUNS },
      );
      expect([...rules].sort()).toEqual([...RULES[family as keyof typeof RULES]].sort());
    });
  }

  it('says which of two series through one the answer belongs to: the first when it stands at an even place', () => {
    expect(explainSeries('alt', [1, 10, 3, 20, 5, 30], 7)).toEqual(['Здесь два ряда через один: 1, 3, 5 и 10, 20, 30. Нужное число — из первого: 7.', 'Ответ: 7.']);
    expect(explainSeries('letters', [1, 10, 3, 12, 5, 14], 7)).toEqual(['Здесь два ряда букв через одну: А, В, Д и Й, Л, Н. Нужная буква — из первого: Ж.', 'Ответ: Ж.']);
  });

  it('counts the letters skipped by a long letter step', () => {
    expect(explainSeries('letters', [1, 6, 11], 16)).toEqual(['Буквы идут через 4 буквы: после К — П.', 'Ответ: П.']);
    expect(explainSeries('letters', [30, 24, 18], 12)).toEqual(['Буквы идут через 5 букв, назад по алфавиту: после С — Л.', 'Ответ: Л.']);
  });

  it('works the examples through: the spec template for each family', () => {
    expect(explainSeries('arith', [5, 11, 17, 23, 29], 35)).toEqual(['Каждое число на 6 больше предыдущего: 29 + 6 = 35.', 'Ответ: 35.']);
    expect(explainSeries('arith', [3, -2, -7, -12], -17)).toEqual(['Каждое число на 5 меньше предыдущего: −12 − 5 = −17.', 'Ответ: −17.']);
    expect(explainSeries('second', [1, 3, 6, 10, 15, 21], 28)).toEqual(['Разности идут по порядку: 2, 3, 4, 5, 6. Следующая — 7: 21 + 7 = 28.', 'Ответ: 28.']);
    expect(explainSeries('fib', [1, 2, 4, 8, 16, 32], 64)).toEqual(['Каждое число — сумма двух предыдущих, второе берётся 2 раза: 64.', 'Ответ: 64.']);
    expect(explainSeries('linrec', [1, 3, 7, 15, 31], 63)).toEqual(['Каждое число — предыдущее, умноженное на 2, плюс 1: 63.', 'Ответ: 63.']);
    expect(explainSeries('powers', [10, 17, 26, 37, 50], 65)).toEqual(['Это квадраты чисел подряд, к каждому прибавлено 1: 65.', 'Ответ: 65.']);
    expect(explainSeries('opcycle', [2, 5, 10, 13, 26, 29], 58)).toEqual(['Действия чередуются: +3, ×2. Сейчас очередь ×2: 58.', 'Ответ: 58.']);
    expect(explainSeries('letters', [5, 4, 3, 2], 1)).toEqual(['Буквы идут подряд, назад по алфавиту: после Б — А.', 'Ответ: А.']);
    expect(explainSeries('letters', [2, 4, 7, 11, 16, 22], 29)).toEqual(['Шаги по алфавиту идут по порядку: 2, 3, 4, 5, 6. Следующий — 7: после Х — Ь.', 'Ответ: Ь.']);
    expect(explainSeries('addsub', [10, 15, 12, 17, 14, 19], 16)).toEqual(['Шаги повторяются: +5, −3. Следующий шаг −3: 16.', 'Ответ: 16.']);
    expect(explainSeries('primes', [4, 6, 8, 12, 14], 18)).toEqual(['Это простые числа подряд, к каждому прибавлено 1: 18.', 'Ответ: 18.']);
  });

  it('throws RangeError when the terms do not follow a rule of the family', () => {
    const broken: ReadonlyArray<readonly [FamilyId, readonly number[], number]> = [
      ['arith', [1, 2, 4], 8],
      ['geom', [2, 3, 4], 5],
      ['geom', [0, 2, 4], 8],
      ['geom', [2, 4, 9], 16],
      ['second', [1, 2, 4, 8], 16],
      ['alt', [1, 5, 2, 7, 4, 9], 5],
      ['fib', [1, 1, 3, 4, 9], 13],
      ['linrec', [1, 1, 1, 2], 3],
      ['linrec', [1, 3, 4, 9], 10],
      ['linrec', [1, 3, 7, 16], 31],
      ['powers', [1, 4, 9, 17], 25],
      ['opcycle', [1, 3, 5, 8, 10], 13],
      ['opcycle', [2, 3, 6, 8], 16],
      ['letters', [1, 2, 4], 9],
      ['letters', [1, 2, 4, 8, 3, 5], 10],
      ['addsub', [1, 2, 4, 7, 11, 16, 22], 29],
      ['primes', [1, 4, 6, 8], 12],
    ];
    for (const [family, shown, answer] of broken) expect(() => explainSeries(family, shown, answer), `${family}: ${shown.join(', ')} → ${String(answer)}`).toThrow(RangeError);
  });

  it('throws RangeError for a held-out family: training never shows it and it has no explanation', () => {
    for (const f of HELD_OUT_FAMILIES) expect(() => explainSeries(f, [1, 2, 3, 4, 5], 6)).toThrow(RangeError);
  });
});
