/**
 * «Проценты и дроби» (spec §2.9), the first four patterns on the generator test kit (G1–G10): the references,
 * conditions, D and times written anew from the spec's tables, a pinned example per stage and branch, and the checks
 * the kit cannot make by itself (every value of a finite table comes up, the share of the wordings of p_whole).
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fCmp, fDec, fDiv, fEq, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import { DEFS, wholeOf } from './basic';

// ---------------------------------------------------------------------------------------------------------------
// Reading params

function num(p: Params, key: string): number {
  const v = p[key];
  if (typeof v !== 'number') throw new Error(`params.${key} is not a number: ${String(v)}`);
  return v;
}

function str(p: Params, key: string): string {
  const v = p[key];
  if (typeof v !== 'string') throw new Error(`params.${key} is not a string: ${String(v)}`);
  return v;
}

/** A cheap check for `conditions` (a vitest expect costs about 10 µs, these run some 5000 times a pattern). */
function need(ok: boolean, what: () => string): asserts ok {
  if (!ok) throw new Error(what());
}

const isInt = (x: number): boolean => Number.isInteger(x);
const inRange = (x: number, lo: number, hi: number): boolean => isInt(x) && x >= lo && x <= hi;

/** x = unit · m with m in lo…hi. */
const stepOf = (x: number, unit: number, lo: number, hi: number): boolean => isInt(x) && x % unit === 0 && inRange(x / unit, lo, hi);

/** A percent as the task shows it — «15», «12,5», «33 1/3» — read as a value, apart from the generator. */
function percentValue(p: string): Frac {
  const mixed = /^(\d+) (\d+)\/(\d+)$/.exec(p);
  if (mixed !== null) return fAdd(frac(Number(mixed[1])), frac(Number(mixed[2]), Number(mixed[3])));
  return fDec(p);
}

const HUNDRED = frac(100);
const share = (p: string): Frac => fDiv(percentValue(p), HUNDRED);

/** A whole number in Russian notation: NBSP groups from 10 000 (none of these tasks shows one, but the rule is cheap). */
const ru = (x: number): string => (String(x).length >= 5 ? String(x).replace(/\B(?=(\d{3})+$)/g, NBSP) : String(x));

/** The value of the answer. */
function answerOf(item: TaskItem): Frac {
  need(item.answer.kind === 'number', () => 'not a number answer');
  return frac(item.answer.value.n, item.answer.value.d);
}

/** The places of a fraction's finite decimal notation; null when it repeats. */
function fPlaces(f: Frac): number | null {
  for (let k = 0; k <= 6; k++) if ((f.n * 10n ** BigInt(k)) % f.d === 0n) return k;
  return null;
}

/** The answer as a JS number when it is an integer, for the range conditions. */
function intAnswer(item: TaskItem): number {
  const a = answerOf(item);
  need(a.d === 1n, () => `the answer ${String(a.n)}/${String(a.d)} is not an integer`);
  return Number(a.n);
}

/** Every notation with the same value is accepted (§2.4.3, the default row). */
const ANY_FORM = JSON.stringify(['integer', 'decimal', 'fraction', 'mixed']);

function answerIn(item: TaskItem, unit: string | null): void {
  const a = item.answer;
  need(a.kind === 'number' && a.unitLabel === unit && a.places === null && !a.reduced, () => `not a number answer in «${String(unit)}»`);
  need(JSON.stringify(a.forms) === ANY_FORM, () => `forms ${a.forms.join(', ')}`);
}

function text(item: TaskItem, want: string): void {
  const { prompt } = item;
  need(prompt.kind === 'text', () => `a ${prompt.kind} prompt`);
  need(prompt.text === want && prompt.lines.length === 0, () => `text «${prompt.text}» / ${String(prompt.lines.length)} lines, not «${want}»`);
}

/** A finite decimal in Russian notation (a comma, NBSP groups from 10 000), written apart from fmt. */
function ruDec(f: Frac): string {
  const places = fPlaces(f);
  if (places === null) throw new Error(`${String(f.n)}/${String(f.d)} has no finite decimal`);
  const digits = String((f.n * 10n ** BigInt(places)) / f.d).padStart(places + 1, '0');
  const whole = ru(Number(digits.slice(0, digits.length - places)));
  return places === 0 ? whole : `${whole},${digits.slice(digits.length - places)}`;
}

function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

const SECOND = 1000;

// ---------------------------------------------------------------------------------------------------------------
// p_of — «Найди {p} % от {N}.»

const OF_D = [850, 900, 1000, 1100, 1150, 1100];
const OF_T = [20, 20, 30, 30, 40, 30];
const OF_P: readonly (readonly string[])[] = [
  ['10', '50', '25'],
  ['1', '5', '20'],
  ['15', '30', '40', '60', '75'],
  ['12,5', '37,5', '2,5', '33 1/3', '66 2/3'],
  ['3', '4', '6', '7', '8', '9', '11', '12', '13', '14', '16', '17', '18', '19'],
  ['120', '125', '150', '250'],
];

/** L-R42: 25 %, 50 %, 75 % and stage 3 go through the share; above 100 % a rest of 25, 50 or 75 % too. */
const OF_SHARE = ['25', '50', '75'];

/** The terms of a chain «{head}{v} + {v × k} − … = …» must all be named values; `mustUse` must be among them. */
function namedTerms(chain: string, head: string, named: ReadonlySet<string>, mustUse: string | undefined): void {
  need(chain.startsWith(head), () => `the chain «${chain}» does not start with «${head}»`);
  const used = (chain.slice(head.length).split(' = ')[0] ?? '').split(/ [+−] /).map((term) => /^(\S+)(?: × \d+)?$/.exec(term)?.[1]);
  need(used.every((v) => v !== undefined && named.has(v)), () => `a part of «${chain}» is named on no line above it`);
  need(mustUse === undefined || used.includes(mustUse), () => `the line of ${String(mustUse)} is not used by «${chain}»`);
}

/**
 * L-R42 (I1): the solution names every part its chain uses. Through the share: one line «{p} % — это {дробь} числа:
 * …». Otherwise «10 % — десятая часть: …» first; 10 % alone stops there; a lone 5 % or 1 % comes from 10 % in its chain;
 * else at most one line «5 % — половина от 10 %: …» or «1 % — десятая часть от 10 %: …», used by the chain, and every
 * term of the chain («v» or «v × k») is N, 10 % or the part of that line. Above 100 % a rest of 25, 50 or 75 % has its
 * share line instead, and the chain is N (or N × k) plus that part.
 */
function namesEveryPart(item: TaskItem, stage: number, percent: string, N: number): void {
  const lines = item.solution.slice(0, -1);
  const answer = ruDec(answerOf(item));
  const lineAt = (i: number): string => lines[i] ?? '';
  if (stage === 3 || OF_SHARE.includes(percent)) {
    const f = share(percent);
    const want = `${percent} % — это ${String(f.n)}/${String(f.d)} числа: ${ru(N)} : ${String(f.d)}${f.n === 1n ? '' : ` × ${String(f.n)}`} = ${answer}.`;
    need(lines.length === 1 && lineAt(0) === want, () => `not through the share: «${lines.join(' / ')}», not «${want}»`);
    return;
  }
  const head = `${percent} % от ${ru(N)} = `;
  // Above 100 %: a rest of 25, 50 or 75 % is named on a share line, and the chain adds it to the whole N or k · N.
  const rest = String(Number(percent) % 100);
  if (Number(percent) > 100 && OF_SHARE.includes(rest)) {
    const f = share(rest);
    const part = ruDec(fMul(f, frac(N)));
    const want = `${rest} % — это ${String(f.n)}/${String(f.d)} числа: ${ru(N)} : ${String(f.d)}${f.n === 1n ? '' : ` × ${String(f.n)}`} = ${part}.`;
    need(lines.length === 2 && lineAt(0) === want, () => `the rest above 100 % not through the share: «${lines.join(' / ')}», not «${want}»`);
    namedTerms(lineAt(1), head, new Set([ru(N), part]), part);
    return;
  }
  const x = fDiv(frac(N), frac(10));
  const first = `10 % — десятая часть: ${ru(N)} : 10 = ${ruDec(x)}.`;
  need(lineAt(0) === first, () => `the first line «${lineAt(0)}», not «${first}»`);
  if (percent === '10') {
    need(lines.length === 1, () => `10 % has more lines: «${lines.join(' / ')}»`);
    return;
  }
  if (percent === '5' || percent === '1') {
    const want = `${head}${ruDec(x)} : ${percent === '5' ? '2' : '10'} = ${answer}.`;
    need(lines.length === 2 && lineAt(1) === want, () => `a lone ${percent} %: «${lines.join(' / ')}», not «${want}»`);
    return;
  }
  const parts = new Map([
    [`5 % — половина от 10 %: ${ruDec(x)} : 2 = ${ruDec(fDiv(x, frac(2)))}.`, ruDec(fDiv(x, frac(2)))],
    [`1 % — десятая часть от 10 %: ${ruDec(x)} : 10 = ${ruDec(fDiv(x, frac(10)))}.`, ruDec(fDiv(x, frac(10)))],
  ]);
  const middle = lines.slice(1, -1);
  need(middle.length <= 1 && middle.every((l) => parts.has(l)), () => `the lines between «${lines.join(' / ')}»`);
  const part = middle.length === 1 ? parts.get(lineAt(1)) : undefined;
  namedTerms(lineAt(lines.length - 1), head, new Set([ru(N), ruDec(x), ...(part === undefined ? [] : [part])]), part);
}

/** The N of stage and p by the table: N = unit · m. */
function ofBase(stage: number, p: string, N: number): boolean {
  switch (stage) {
    case 0:
      return stepOf(N, 20, 2, 100);
    case 1:
      return p === '1' ? stepOf(N, 100, 1, 50) : stepOf(N, 20, 2, 100);
    case 2:
      return stepOf(N, 20, 2, 40);
    case 3:
      if (p === '12,5' || p === '37,5') return stepOf(N, 8, 3, 150);
      return p === '2,5' ? stepOf(N, 40, 1, 50) : stepOf(N, 3, 8, 300);
    case 4:
      return stepOf(N, 50, 1, 20);
    default:
      return stepOf(N, 20, 2, 40);
  }
}

const OF: PatternChecks = {
  stages: OF_D.map((target, stage) => ({ stage, target })),
  reference: { of: (p) => fMul(share(str(p, 'p')), frac(num(p, 'N'))) },
  conditions: (item) => {
    const p = item.params;
    const [stage, percent, N] = [num(p, 'stage'), str(p, 'p'), num(p, 'N')];
    need(row(OF_P, stage).includes(percent), () => `stage ${String(stage)}: p ${percent}`);
    need(ofBase(stage, percent, N), () => `stage ${String(stage)}: N ${String(N)} for p ${percent}`);
    // The table makes every answer an integer but at stage 4, where 1 % of 50m may end in a half.
    const places = fPlaces(answerOf(item));
    need(places === 0 || (stage === 4 && places === 1), () => `stage ${String(stage)}: the answer has ${String(places)} places`);
    answerIn(item, null);
    text(item, `Найди ${percent} % от ${ru(N)}.`);
    namesEveryPart(item, stage, percent, N);
  },
  difficulty: (p) => row(OF_D, num(p, 'stage')),
  limitMs: (p) => row(OF_T, num(p, 'stage')) * SECOND,
  mustSee: {
    '1 % of 100m': (item) => item.params['p'] === '1',
    'N = 5000 at 1 % (the largest N)': (item) => item.params['p'] === '1' && item.params['N'] === 5000,
    '2,5 %': (item) => item.params['p'] === '2,5',
    '33 1/3 %': (item) => item.params['p'] === '33 1/3',
    '66 2/3 %': (item) => item.params['p'] === '66 2/3',
    'a half in the answer': (item) => answerOf(item).d === 2n,
    'a part taken away (stage 4: 9 %, 16 % … 19 %)': (item) => item.params['stage'] === 4 && /^(?:9|1[6-9])$/.test(str(item.params, 'p')),
    'N = 1000 at stage 4': (item) => item.params['stage'] === 4 && item.params['N'] === 1000,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_whole — the number by its percent

const WHOLE_D = [1100, 1200, 1300];
const WHOLE_T = [30, 40, 45];
const WHOLE_P: readonly (readonly string[])[] = [
  ['10', '20', '25', '50'],
  ['5', '15', '30', '40', '60', '75'],
  ['12,5', '37,5', '2,5', '33 1/3', '66 2/3'],
];
const PAGE = { one: 'страница', few: 'страницы', many: 'страниц' };

/** «страниц» after A, by the rule of the count, written apart from plural. */
function pages(a: number): string {
  const [d, dd] = [a % 10, a % 100];
  if (d === 1 && dd !== 11) return 'страница';
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? 'страницы' : 'страниц';
}

/** The wordings of p_whole (§2.9, L-R17: no sentence starts with a number) and their units. */
function wholeText(wrap: number, p: string, A: number): { text: string; unit: string | null } {
  switch (wrap) {
    case 0:
      return { text: `Найди число, ${p} % которого равны ${ru(A)}.`, unit: null };
    case 1:
      return { text: `Какова длина всего пути, если ${p} % пути — это ${ru(A)} км?`, unit: 'км' };
    case 2:
      return { text: `В бак залили ${ru(A)} л — это ${p} % его объёма. Сколько литров вмещает бак?`, unit: 'л' };
    case 3: {
      const verb = pages(A) === 'страница' ? 'Прочитана' : 'Прочитано';
      return { text: `${verb} ${ru(A)} ${pages(A)} — это ${p} % книги. Сколько страниц в книге?`, unit: null };
    }
    default:
      throw new Error(`wrap ${String(wrap)}`);
  }
}

const WHOLE: PatternChecks = {
  stages: WHOLE_D.map((target, stage) => ({ stage, target })),
  reference: { whole: (p) => fDiv(frac(num(p, 'A')), share(str(p, 'p'))) },
  conditions: (item) => {
    const p = item.params;
    const [stage, percent, A, wrap] = [num(p, 'stage'), str(p, 'p'), num(p, 'A'), num(p, 'wrap')];
    need(row(WHOLE_P, stage).includes(percent), () => `stage ${String(stage)}: p ${percent}`);
    const W = intAnswer(item);
    if (stage === 2) {
      if (percent === '12,5' || percent === '37,5') need(stepOf(W, 8, 3, 90), () => `stage 2: W ${String(W)} for p ${percent}`);
      else if (percent === '2,5') need(stepOf(W, 40, 1, 50), () => `stage 2: W ${String(W)} for p 2,5`);
      else need(stepOf(W, 3, 8, 300), () => `stage 2: W ${String(W)} for p ${percent}`);
    } else {
      need(stepOf(W, 20, 2, stage === 0 ? 100 : 50), () => `stage ${String(stage)}: W ${String(W)}`);
    }
    // The part shown is a whole number: A = p · W / 100.
    need(isInt(A) && A > 0, () => `A ${String(A)}`);
    // §2.9: the wordings only at stage 2.
    need(stage === 2 ? inRange(wrap, 0, 3) : wrap === 0, () => `stage ${String(stage)}: wrap ${String(wrap)}`);
    // L-R42: the book wording only for a book of at most 1000 pages.
    need(wrap !== 3 || W <= 1000, () => `a book of ${String(W)} pages`);
    // L-R42: the solution names the thing of the wording.
    const f = share(percent);
    const thing = `${String(f.n)}/${String(f.d)} ${row(['числа', 'пути', 'объёма', 'книги'], wrap)}`;
    need(item.solution[0] === `${percent} % — это ${thing}.`, () => `the first solution line «${String(item.solution[0])}» does not name «${thing}»`);
    need(item.solution[1]?.startsWith(`Если ${thing} — `) === true, () => `the second solution line «${String(item.solution[1])}» does not start with «Если ${thing} — »`);
    const want = wholeText(wrap, percent, A);
    answerIn(item, want.unit);
    text(item, want.text);
  },
  difficulty: (p) => row(WHOLE_D, num(p, 'stage')),
  limitMs: (p) => row(WHOLE_T, num(p, 'stage')) * SECOND,
  // The bare question and the three wordings of stage 2: the path, the tank, the book.
  wraps: 4,
  // «Прочитано 45 страниц», «Прочитана 21 страница».
  nouns: [PAGE],
  mustSee: {
    '2,5 % at stage 2': (item) => item.params['p'] === '2,5',
    'W = 2000 at 2,5 % (the largest whole)': (item) => item.params['p'] === '2,5' && fEq(answerOf(item), frac(2000)),
    '33 1/3 % at stage 2': (item) => item.params['p'] === '33 1/3',
    'one page read («Прочитана … страница»)': (item) => item.params['wrap'] === 3 && pages(num(item.params, 'A')) === 'страница',
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_what — what percent A is of B

const WHAT_D = [1050, 1120, 1200];
const WHAT_T = [30, 40, 40];
const WHAT_EASY = [10, 20, 25, 50, 75];
/** Stage 1: the other multiples of 5 from 5 to 95. */
const WHAT_REST = Array.from({ length: 19 }, (_, i) => 5 * (i + 1)).filter((p) => !WHAT_EASY.includes(p));
const WHAT_EIGHTHS = [frac(25, 2), frac(75, 2), frac(125, 2)];
const WHAT_LARGE = [125, 150, 200];

const WHAT: PatternChecks = {
  stages: WHAT_D.map((target, stage) => ({ stage, target })),
  reference: { what: (p) => fMul(fDiv(frac(num(p, 'A')), frac(num(p, 'B'))), HUNDRED) },
  conditions: (item) => {
    const p = item.params;
    const [stage, A, B] = [num(p, 'stage'), num(p, 'A'), num(p, 'B')];
    const answer = answerOf(item);
    const whole = answer.d === 1n ? Number(answer.n) : null;
    need(isInt(A) && A > 0 && A !== B, () => `A ${String(A)}, B ${String(B)}`);
    switch (stage) {
      case 0:
        need(whole !== null && WHAT_EASY.includes(whole) && stepOf(B, 20, 1, 40), () => 'stage 0: p of 10, 20, 25, 50, 75; B = 20m');
        break;
      case 1:
        need(whole !== null && WHAT_REST.includes(whole) && stepOf(B, 20, 1, 40), () => 'stage 1: p of the other multiples of 5; B = 20m');
        break;
      case 2: {
        const eighth = WHAT_EIGHTHS.some((e) => fEq(e, answer));
        // The table gives B = 8m for the eighths without a range of m: the m of the pattern, 1…40.
        need(eighth ? stepOf(B, 8, 1, 40) : whole !== null && WHAT_LARGE.includes(whole) && stepOf(B, 20, 1, 40), () => 'stage 2: an eighth of B = 8m, or 125, 150, 200 of B = 20m');
        break;
      }
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    answerIn(item, '%');
    text(item, `Сколько процентов составляет ${ru(A)} от ${ru(B)}?`);
  },
  difficulty: (p) => row(WHAT_D, num(p, 'stage')),
  limitMs: (p) => row(WHAT_T, num(p, 'stage')) * SECOND,
  mustSee: {
    '12,5 %': (item) => fEq(answerOf(item), frac(25, 2)),
    '62,5 %': (item) => fEq(answerOf(item), frac(125, 2)),
    '200 %': (item) => fEq(answerOf(item), frac(200)),
    '5 % (A = B / 20)': (item) => fEq(answerOf(item), frac(5)),
  },
};

// ---------------------------------------------------------------------------------------------------------------
// p_change — the change in percent

const CHANGE_D = [1150, 1250];
const CHANGE_T = [40, 45];
const CHANGE_P = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75];
/** (p; q) of stage 1: A is p % more than B, B is q % less than A. */
const PAIRS: readonly (readonly [Frac, Frac])[] = [
  [frac(25), frac(20)],
  [frac(100), frac(50)],
  [frac(150), frac(60)],
  [frac(300), frac(75)],
  [frac(400), frac(80)],
  [frac(60), frac(75, 2)],
  [frac(50), frac(100, 3)],
  [frac(20), frac(50, 3)],
];

const CHANGE: PatternChecks = {
  stages: CHANGE_D.map((target, stage) => ({ stage, target })),
  reference: {
    price: (p) => {
      const [X, Y] = [frac(num(p, 'X')), frac(num(p, 'Y'))];
      const diff = fCmp(Y, X) > 0 ? fSub(Y, X) : fSub(X, Y);
      return fMul(fDiv(diff, X), HUNDRED);
    },
    more: (p) => fMul(fDiv(fSub(frac(num(p, 'A')), frac(num(p, 'B'))), frac(num(p, 'B'))), HUNDRED),
    less: (p) => fMul(fDiv(fSub(frac(num(p, 'A')), frac(num(p, 'B'))), frac(num(p, 'A'))), HUNDRED),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage] = [str(p, 'kind'), num(p, 'stage')];
    const answer = answerOf(item);
    if (kind === 'price') {
      const [X, Y] = [num(p, 'X'), num(p, 'Y')];
      need(stage === 0 && stepOf(X, 20, 2, 100) && isInt(Y) && Y > 0 && Y !== X, () => `stage 0: X ${String(X)}, Y ${String(Y)}`);
      need(answer.d === 1n && CHANGE_P.includes(Number(answer.n)), () => `stage 0: p ${String(answer.n)}/${String(answer.d)}`);
      text(item, `Цена была ${ru(X)} руб., стала ${ru(Y)} руб. На сколько процентов она ${Y > X ? 'выросла' : 'снизилась'}?`);
    } else {
      need(kind === 'more' || kind === 'less', () => `kind ${kind}`);
      const [A, B] = [num(p, 'A'), num(p, 'B')];
      need(stage === 1 && stepOf(B, 20, 1, 40) && isInt(A) && A > B, () => `stage 1: A ${String(A)}, B ${String(B)}`);
      const diff = frac(A - B);
      const pq: readonly [Frac, Frac] = [fMul(fDiv(diff, frac(B)), HUNDRED), fMul(fDiv(diff, frac(A)), HUNDRED)];
      need(
        PAIRS.some(([x, y]) => fEq(x, pq[0]) && fEq(y, pq[1])),
        () => `stage 1: (p; q) of A ${String(A)}, B ${String(B)} is not a pair of the table`,
      );
      text(item, kind === 'more' ? `На сколько процентов ${ru(A)} больше, чем ${ru(B)}?` : `На сколько процентов ${ru(B)} меньше, чем ${ru(A)}?`);
    }
    // The default answer rule (§2.6 rule 3), which answerRule lifts for 33 1/3 and 16 2/3 only.
    const places = fPlaces(answer);
    need((places !== null && places <= 3) || fEq(answer, frac(100, 3)) || fEq(answer, frac(50, 3)), () => 'an answer of more than three places that is not a third');
    answerIn(item, '%');
  },
  difficulty: (p) => row(CHANGE_D, num(p, 'stage')),
  limitMs: (p) => row(CHANGE_T, num(p, 'stage')) * SECOND,
  // q of the pairs (50; 33 1/3) and (20; 16 2/3) is a third; the rest keeps the default rule in conditions.
  answerRule: { maxPlaces: null },
  mustSee: {
    'the price fell': (item) => item.params['kind'] === 'price' && num(item.params, 'Y') < num(item.params, 'X'),
    'the price rose': (item) => item.params['kind'] === 'price' && num(item.params, 'Y') > num(item.params, 'X'),
    'q = 33 1/3': (item) => fEq(answerOf(item), frac(100, 3)),
    'q = 16 2/3': (item) => fEq(answerOf(item), frac(50, 3)),
    'q = 37,5': (item) => fEq(answerOf(item), frac(75, 2)),
    'p = 400': (item) => fEq(answerOf(item), frac(400)),
    'A = 4000 at p = 400 (the largest number shown)': (item) => item.params['A'] === 4000,
  },
};

// ---------------------------------------------------------------------------------------------------------------

describePattern('p_of', OF);
describePattern('p_whole', WHOLE);
describePattern('p_what', WHAT);
describePattern('p_change', CHANGE);

describe('wholeOf (L-R42, M4)', () => {
  it('gives a whole value as a number and throws a RangeError for any other', () => {
    expect(wholeOf({ n: 42, d: 1 })).toBe(42);
    expect(wholeOf({ n: -3, d: 1 })).toBe(-3);
    expect(() => wholeOf({ n: 5, d: 2 })).toThrow(RangeError);
    expect(() => wholeOf({ n: 100, d: 3 })).toThrow(/100\/3 is not a whole number/);
  });
});

describe('the definitions (§2.9, §2.13)', () => {
  it('carry the names, ranges and lessons of the spec', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax]);
    expect(names).toEqual([
      ['p_of', 'percent', 'процент от числа', 'на процент от числа', 'Найди 10 % и 1 %, а из них собери нужный процент.', null, 850, 1150],
      ['p_whole', 'percent', 'число по его проценту', 'на число по его проценту', 'Переведи процент в долю: если 2/5 числа — 72, то всё число — 72 × 5 : 2.', 'reverse_percent', 1100, 1300],
      ['p_what', 'percent', 'какой процент одно число от другого', 'на то, сколько процентов одно число от другого', 'Раздели часть на целое и переведи дробь в проценты.', 'percent_change', 1050, 1200],
      ['p_change', 'percent', 'изменение в процентах', 'на изменение в процентах', 'Разницу дели на то, с чем сравнивают: на старую цену или на число после слова «чем».', 'percent_change', 1150, 1250],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: one task per stage and per branch of a solution template, every shown string verbatim.

/** A no-break space shown as «⍽», so that the expected strings say where it stands. */
const visible = (s: string): string => s.replaceAll(NBSP, '⍽');

interface Pinned {
  stage: number;
  d: number;
  seconds: number;
  text: string;
  answer: string;
  solution: readonly string[];
}

function pinned(id: TaskPatternId, seed: number, target: number): Pinned {
  const t = generateTask(id, seed, target);
  if (t.prompt.kind !== 'text') throw new Error('not a text prompt');
  return {
    stage: num(t.params, 'stage'),
    d: t.difficulty,
    seconds: t.baseLimitMs / SECOND,
    text: t.prompt.text,
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (id: TaskPatternId, seed: number, target: number, stage: number, d: number, seconds: number, text: string, answer: string, solution: readonly string[]): Pin => [
  id,
  seed,
  target,
  { stage, d, seconds, text, answer, solution },
];

const PINS: readonly Pin[] = [
  pin('p_of', 5, 850, 0, 850, 20, 'Найди 10 % от 1840.', '184', ['10 % — десятая часть: 1840 : 10 = 184.', 'Ответ: 184.']),
  pin('p_of', 1, 850, 0, 850, 20, 'Найди 50 % от 40.', '20', ['50 % — это 1/2 числа: 40 : 2 = 20.', 'Ответ: 20.']),
  pin('p_of', 2, 850, 0, 850, 20, 'Найди 25 % от 800.', '200', ['25 % — это 1/4 числа: 800 : 4 = 200.', 'Ответ: 200.']),
  pin('p_of', 5, 900, 1, 900, 20, 'Найди 1 % от 4600.', '46', ['10 % — десятая часть: 4600 : 10 = 460.', '1 % от 4600 = 460 : 10 = 46.', 'Ответ: 46.']),
  pin('p_of', 1, 900, 1, 900, 20, 'Найди 5 % от 40.', '2', ['10 % — десятая часть: 40 : 10 = 4.', '5 % от 40 = 4 : 2 = 2.', 'Ответ: 2.']),
  pin('p_of', 2, 900, 1, 900, 20, 'Найди 20 % от 800.', '160', ['10 % — десятая часть: 800 : 10 = 80.', '20 % от 800 = 80 × 2 = 160.', 'Ответ: 160.']),
  pin('p_of', 5, 1000, 2, 1000, 30, 'Найди 15 % от 740.', '111', ['10 % — десятая часть: 740 : 10 = 74.', '5 % — половина от 10 %: 74 : 2 = 37.', '15 % от 740 = 74 + 37 = 111.', 'Ответ: 111.']),
  pin('p_of', 2, 1000, 2, 1000, 30, 'Найди 75 % от 340.', '255', ['75 % — это 3/4 числа: 340 : 4 × 3 = 255.', 'Ответ: 255.']),
  pin('p_of', 38, 1100, 3, 1100, 30, 'Найди 12,5 % от 856.', '107', ['12,5 % — это 1/8 числа: 856 : 8 = 107.', 'Ответ: 107.']),
  pin('p_of', 1, 1100, 3, 1100, 30, 'Найди 37,5 % от 24.', '9', ['37,5 % — это 3/8 числа: 24 : 8 × 3 = 9.', 'Ответ: 9.']),
  pin('p_of', 4, 1100, 3, 1100, 30, 'Найди 2,5 % от 1400.', '35', ['2,5 % — это 1/40 числа: 1400 : 40 = 35.', 'Ответ: 35.']),
  pin('p_of', 3, 1100, 3, 1100, 30, 'Найди 33 1/3 % от 231.', '77', ['33 1/3 % — это 1/3 числа: 231 : 3 = 77.', 'Ответ: 77.']),
  pin('p_of', 8, 1100, 3, 1100, 30, 'Найди 66 2/3 % от 330.', '220', ['66 2/3 % — это 2/3 числа: 330 : 3 × 2 = 220.', 'Ответ: 220.']),
  pin('p_of', 26, 1150, 4, 1150, 40, 'Найди 7 % от 450.', '31,5', ['10 % — десятая часть: 450 : 10 = 45.', '1 % — десятая часть от 10 %: 45 : 10 = 4,5.', '7 % от 450 = 4,5 × 7 = 31,5.', 'Ответ: 31,5.']),
  pin('p_of', 1, 1150, 4, 1150, 40, 'Найди 9 % от 50.', '4,5', ['10 % — десятая часть: 50 : 10 = 5.', '1 % — десятая часть от 10 %: 5 : 10 = 0,5.', '9 % от 50 = 5 − 0,5 = 4,5.', 'Ответ: 4,5.']),
  pin('p_of', 16, 1150, 4, 1150, 40, 'Найди 11 % от 750.', '82,5', ['10 % — десятая часть: 750 : 10 = 75.', '1 % — десятая часть от 10 %: 75 : 10 = 7,5.', '11 % от 750 = 75 + 7,5 = 82,5.', 'Ответ: 82,5.']),
  pin('p_of', 3, 1150, 4, 1150, 40, 'Найди 13 % от 250.', '32,5', ['10 % — десятая часть: 250 : 10 = 25.', '1 % — десятая часть от 10 %: 25 : 10 = 2,5.', '13 % от 250 = 25 + 2,5 × 3 = 25 + 7,5 = 32,5.', 'Ответ: 32,5.']),
  pin('p_of', 2, 1150, 4, 1150, 40, 'Найди 18 % от 400.', '72', ['10 % — десятая часть: 400 : 10 = 40.', '1 % — десятая часть от 10 %: 40 : 10 = 4.', '18 % от 400 = 40 × 2 − 4 × 2 = 80 − 8 = 72.', 'Ответ: 72.']),
  pin('p_of', 5, 1100, 5, 1100, 30, 'Найди 120 % от 740.', '888', ['10 % — десятая часть: 740 : 10 = 74.', '120 % от 740 = 740 + 74 × 2 = 740 + 148 = 888.', 'Ответ: 888.']),
  pin('p_of', 15, 1100, 5, 1100, 30, 'Найди 125 % от 180.', '225', ['25 % — это 1/4 числа: 180 : 4 = 45.', '125 % от 180 = 180 + 45 = 225.', 'Ответ: 225.']),
  pin('p_of', 9, 1100, 5, 1100, 30, 'Найди 150 % от 220.', '330', ['50 % — это 1/2 числа: 220 : 2 = 110.', '150 % от 220 = 220 + 110 = 330.', 'Ответ: 330.']),
  pin('p_of', 2, 1100, 5, 1100, 30, 'Найди 250 % от 340.', '850', ['50 % — это 1/2 числа: 340 : 2 = 170.', '250 % от 340 = 340 × 2 + 170 = 680 + 170 = 850.', 'Ответ: 850.']),

  pin('p_whole', 3, 1100, 0, 1100, 30, 'Найди число, 25 % которого равны 125.', '500', ['25 % — это 1/4 числа.', 'Если 1/4 числа — 125, то всё число — 125 × 4 = 500.', 'Ответ: 500.']),
  pin('p_whole', 3, 1200, 1, 1200, 40, 'Найди число, 40 % которого равны 104.', '260', ['40 % — это 2/5 числа.', 'Если 2/5 числа — 104, то всё число — 104 × 5 : 2 = 260.', 'Ответ: 260.']),
  pin('p_whole', 2, 1300, 2, 1300, 45, 'Найди число, 66 2/3 % которого равны 242.', '363', ['66 2/3 % — это 2/3 числа.', 'Если 2/3 числа — 242, то всё число — 242 × 3 : 2 = 363.', 'Ответ: 363.']),
  pin('p_whole', 4, 1300, 2, 1300, 45, 'Какова длина всего пути, если 2,5 % пути — это 35 км?', '1400⍽км', ['2,5 % — это 1/40 пути.', 'Если 1/40 пути — 35 км, то весь путь — 35 × 40 = 1400 км.', 'Ответ: 1400⍽км.']),
  pin('p_whole', 10, 1300, 2, 1300, 45, 'В бак залили 21 л — это 12,5 % его объёма. Сколько литров вмещает бак?', '168⍽л', ['12,5 % — это 1/8 объёма.', 'Если 1/8 объёма — 21 л, то весь объём — 21 × 8 = 168 л.', 'Ответ: 168⍽л.']),
  pin('p_whole', 5, 1300, 2, 1300, 45, 'Прочитано 83 страницы — это 12,5 % книги. Сколько страниц в книге?', '664', ['12,5 % — это 1/8 книги.', 'Если 1/8 книги — 83 страницы, то вся книга — 83 × 8 = 664 страницы.', 'Ответ: 664.']),
  pin('p_whole', 164, 1300, 2, 1300, 45, 'Прочитана 141 страница — это 37,5 % книги. Сколько страниц в книге?', '376', ['37,5 % — это 3/8 книги.', 'Если 3/8 книги — 141 страница, то вся книга — 141 × 8 : 3 = 376 страниц.', 'Ответ: 376.']),

  pin('p_what', 1, 1050, 0, 1050, 30, 'Сколько процентов составляет 4 от 20?', '20⍽%', ['4 : 20 = 1/5 = 20 %.', 'Ответ: 20⍽%.']),
  pin('p_what', 1, 1120, 1, 1120, 40, 'Сколько процентов составляет 9 от 20?', '45⍽%', ['9 : 20 = 9/20 = 45 %.', 'Ответ: 45⍽%.']),
  pin('p_what', 1, 1200, 2, 1200, 40, 'Сколько процентов составляет 5 от 8?', '62,5⍽%', ['5 : 8 = 5/8 = 62,5 %.', 'Ответ: 62,5⍽%.']),
  pin('p_what', 7, 1200, 2, 1200, 40, 'Сколько процентов составляет 180 от 120?', '150⍽%', ['180 : 120 = 3/2 = 150 %.', 'Ответ: 150⍽%.']),

  pin('p_change', 4, 1150, 0, 1150, 40, 'Цена была 1160 руб., стала 1624 руб. На сколько процентов она выросла?', '40⍽%', ['Разница: 464.', 'Сравниваем с тем, что было: 464 : 1160 = 40 %.', 'Ответ: 40⍽%.']),
  pin('p_change', 1, 1150, 0, 1150, 40, 'Цена была 800 руб., стала 760 руб. На сколько процентов она снизилась?', '5⍽%', ['Разница: 40.', 'Сравниваем с тем, что было: 40 : 800 = 5 %.', 'Ответ: 5⍽%.']),
  pin('p_change', 1, 1250, 1, 1250, 45, 'На сколько процентов 80 больше, чем 20?', '300⍽%', ['Разница: 60.', 'Сравниваем с числом после слова „чем“: 60 : 20 = 300 %.', 'Ответ: 300⍽%.']),
  pin('p_change', 8, 1250, 1, 1250, 45, 'На сколько процентов 280 меньше, чем 336?', '16 2/3⍽%', ['Разница: 56.', 'Сравниваем с числом после слова „чем“: 56 : 336 = 16 2/3 %.', 'Ответ: 16 2/3⍽%.']),
  pin('p_change', 11, 1250, 1, 1250, 45, 'На сколько процентов 180 меньше, чем 288?', '37,5⍽%', ['Разница: 108.', 'Сравниваем с числом после слова „чем“: 108 : 288 = 37,5 %.', 'Ответ: 37,5⍽%.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every stage of every pattern', () => {
    const all = { p_of: OF, p_whole: WHOLE, p_what: WHAT, p_change: CHANGE };
    const want = Object.entries(all).flatMap(([id, checks]) => checks.stages.map(({ stage }) => `${id}:${String(stage)}`));
    const got = PINS.map(([id, , , p]) => `${id}:${String(p.stage)}`);
    expect([...new Set(got)].sort()).toEqual([...new Set(want)].sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));

describe('every value of a finite table comes up (Р10)', () => {
  it('p_of: every p of every stage', () => {
    const seen = new Set([850, 900, 1000, 1100, 1150].flatMap((target) => tasksAt('p_of', target).map((t) => `${String(num(t.params, 'stage'))}:${str(t.params, 'p')}`)));
    const want = OF_P.flatMap((ps, stage) => ps.map((p) => `${String(stage)}:${p}`));
    expect([...seen].sort()).toEqual([...want].sort());
  });

  it('p_whole: every p of every stage', () => {
    const seen = new Set(WHOLE_D.flatMap((target) => tasksAt('p_whole', target).map((t) => `${String(num(t.params, 'stage'))}:${str(t.params, 'p')}`)));
    const want = WHOLE_P.flatMap((ps, stage) => ps.map((p) => `${String(stage)}:${p}`));
    expect([...seen].sort()).toEqual([...want].sort());
  });

  it('p_what: every p of every stage', () => {
    const seen = new Set(WHAT_D.flatMap((target) => tasksAt('p_what', target).map((t) => `${String(num(t.params, 'stage'))}:${showAnswer(t.answer)}`)));
    const percent = (p: string): string => `${p}${NBSP}%`;
    const want = [
      ...WHAT_EASY.map((p) => `0:${percent(String(p))}`),
      ...WHAT_REST.map((p) => `1:${percent(String(p))}`),
      ...['12,5', '37,5', '62,5', ...WHAT_LARGE.map(String)].map((p) => `2:${percent(p)}`),
    ];
    expect([...seen].sort()).toEqual([...want].sort());
  });

  it('p_change: every p up and down at stage 0, every pair both ways at stage 1', () => {
    const seen = new Set(
      CHANGE_D.flatMap((target) =>
        tasksAt('p_change', target).map((t) => {
          const p = t.params;
          const way = p['kind'] === 'price' ? (num(p, 'Y') > num(p, 'X') ? 'up' : 'down') : str(p, 'kind');
          return `${way}:${showAnswer(t.answer)}`;
        }),
      ),
    );
    const percent = (f: Frac): string => `${f.d === 1n ? String(f.n) : f.d === 2n ? `${String(f.n / 2n)},5` : `${String(f.n / f.d)} ${String(f.n % f.d)}/${String(f.d)}`}${NBSP}%`;
    const want = [
      ...CHANGE_P.flatMap((p) => [`up:${String(p)}${NBSP}%`, `down:${String(p)}${NBSP}%`]),
      ...PAIRS.flatMap(([p, q]) => [`more:${percent(p)}`, `less:${percent(q)}`]),
    ];
    expect([...seen].sort()).toEqual([...want].sort());
  });
});

describe('p_whole at stage 2: about half of the tasks in one of the three wordings', () => {
  it('a wording in 40–60 % of 400 tasks, each of the three in 10–24 %', () => {
    const wraps = tasksAt('p_whole', 1300).map((t) => num(t.params, 'wrap'));
    const shareOf = (w: (x: number) => boolean): number => wraps.filter(w).length / wraps.length;
    expect(shareOf((w) => w > 0)).toBeGreaterThan(0.4);
    expect(shareOf((w) => w > 0)).toBeLessThan(0.6);
    for (const wrap of [1, 2, 3]) {
      expect(shareOf((w) => w === wrap), `wrap ${String(wrap)}`).toBeGreaterThan(0.1);
      expect(shareOf((w) => w === wrap), `wrap ${String(wrap)}`).toBeLessThan(0.24);
    }
  });
});
