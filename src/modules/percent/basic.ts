/**
 * «Проценты и дроби» (spec §2.9), the first four patterns: a percent of a number, the number by its percent, what
 * percent one number is of another, and the change in percent. Every task is a sentence in `text` (Р20); a percent is
 * shown by fmt («15», «12,5», «33 1/3») and kept in params as that string, so that every number of the text is a param.
 * The solution follows the templates of §2.9, every «=» chain a true equality (L-R34).
 */
import type { Rng } from '../../engine/rng';
import { plural } from '../../engine/text';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratAdd, ratDiv, ratMul, ratSub } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';
import { count, type Noun } from '../tasks/words';

const SECOND = 1000;
const HUNDRED = rat(100);

/** A row of a pattern's table: its number, nominal D (Р3) and base time in seconds. */
interface Row {
  stage: number;
  d: number;
  t: number;
}

/** A percent of a row and the number it is taken of: base = unit · m, m in lo…hi. */
interface Choice {
  p: Rational;
  unit: number;
  m: readonly [number, number];
}

/** What a pattern's stage builds: everything of the draft but the D and the time, which the row gives. */
interface Built {
  text: string;
  answer: AnswerSpec;
  /** The solution lines before the answer line. */
  steps: readonly string[];
  params: Readonly<Record<string, number | string>>;
}

function draftOf(row: Row, b: Built): TaskDraft {
  return {
    difficulty: row.d,
    prompt: textPrompt(b.text),
    answer: b.answer,
    solution: [...b.steps, answerLine(b.answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...b.params, stage: row.stage },
  };
}

/** A number in Russian notation by fmt's default form: «2,5», «12 500», «33 1/3». */
const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);
/** A share as a common fraction: «1/8», «3/2», «2» for a whole number. */
const fraction = (r: Rational): string => fmt(r, 'fraction');

const choice = (p: Rational, unit: number, lo: number, hi: number): Choice => ({ p, unit, m: [lo, hi] });
const choices = (ps: readonly number[], unit: number, lo: number, hi: number): Choice[] => ps.map((p) => choice(rat(p), unit, lo, hi));

/** The percent and its base: a choice of the row, then m. */
function draw(rng: Rng, row: { choices: readonly Choice[] }): { p: Rational; base: number } {
  const c = rng.pick(row.choices);
  return { p: c.p, base: c.unit * rng.int(...c.m) };
}

/** p % of x. */
const percentOf = (p: Rational, x: Rational): Rational => ratMul(ratDiv(p, HUNDRED), x);

/** A value the table makes a whole number (a part A, a new price Y), as a JS number; RangeError when it is not. */
export function wholeOf(r: Rational): number {
  if (r.d !== 1) throw new RangeError(`wholeOf: ${String(r.n)}/${String(r.d)} is not a whole number`);
  return r.n;
}

function definition(
  id: PatternDef['id'],
  names: Pick<PatternDef, 'title' | 'tipName' | 'advice' | 'lesson' | 'dMin' | 'dMax'>,
  build: (rng: Rng, targetD: number) => TaskDraft | null,
): PatternDef {
  return { id, exercise: 'percent', ...names, source: 'generator', build };
}

/**
 * The «through the share» rows of p_of stage 3 and p_whole stage 2 (§2.9): 12,5 % and 37,5 % of 8m, 2,5 % of 40m,
 * 33 1/3 % and 66 2/3 % of 3m; each percent equally likely.
 */
function sharesOf(eighths: readonly [number, number]): Choice[] {
  return [
    choice(rat(25, 2), 8, ...eighths),
    choice(rat(75, 2), 8, ...eighths),
    choice(rat(5, 2), 40, 1, 50),
    choice(rat(100, 3), 3, 8, 300),
    choice(rat(200, 3), 3, 8, 300),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// p_of — «Найди {p} % от {N}.»

interface ChoiceRow extends Row {
  choices: readonly Choice[];
}

const OF_ROWS: readonly ChoiceRow[] = [
  { stage: 0, d: 850, t: 20, choices: choices([10, 50, 25], 20, 2, 100) },
  { stage: 1, d: 900, t: 20, choices: [choice(rat(1), 100, 1, 50), ...choices([5, 20], 20, 2, 100)] },
  { stage: 2, d: 1000, t: 30, choices: choices([15, 30, 40, 60, 75], 20, 2, 40) },
  { stage: 3, d: 1100, t: 30, choices: sharesOf([3, 150]) },
  { stage: 4, d: 1150, t: 40, choices: choices([3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19], 50, 1, 20) },
  { stage: 5, d: 1100, t: 30, choices: choices([120, 125, 150, 250], 20, 2, 40) },
];
const STAGE_SHARE = 3;
const STAGE_ONES = 4;

/** A part of a decomposition: its text («34 × 2»), its value and whether it is taken away. */
interface Part {
  text: string;
  value: Rational;
  minus: boolean;
}

/** k times a part shown as v: «v», or «v × k». */
function times(v: Rational, k: number, minus = false): Part {
  return { text: k === 1 ? show(v) : `${show(v)} × ${String(k)}`, value: ratMul(v, rat(k)), minus };
}

/**
 * The parts of a whole p on 100 %, 10 % = x, 5 % = x/2 and 1 % = x/10 (§2.9). Stage 4 takes 3 % … 8 % as so many
 * times 1 %; 9 % and 11 % … 19 % it rounds to the nearest ten and adds or takes away ones (17 % = 2 · 10 % − 3 · 1 %).
 * The other stages add up hundreds, tens and a five: there every p left (5 % and 1 % alone are shown apart) has tens.
 */
function partsOf(p: number, N: Rational, stage: number): Part[] {
  const x = ratDiv(N, rat(10));
  const parts: Part[] = [];
  if (stage === STAGE_ONES) {
    const tens = p < 9 ? 0 : Math.round(p / 10);
    const ones = p - 10 * tens;
    if (tens > 0) parts.push(times(x, tens));
    parts.push(times(ratDiv(x, rat(10)), Math.abs(ones), ones < 0));
    return parts;
  }
  const hundreds = Math.floor(p / 100);
  if (hundreds > 0) parts.push(times(N, hundreds));
  parts.push(times(x, Math.floor((p % 100) / 10)));
  if (p % 10 === 5) parts.push(times(ratDiv(x, rat(2)), 1));
  return parts;
}

const joined = (parts: readonly Part[], text: (part: Part) => string): string =>
  parts.map((part, i) => (i === 0 ? text(part) : `${part.minus ? '−' : '+'} ${text(part)}`)).join(' ');

/** A half, a quarter and three quarters are found as a share, not from 10 % (L-R42), also beyond the whole. */
const SHARE_PERCENTS: readonly string[] = ['25', '50', '75'];

/** Stage 3, and 25 %, 50 %, 75 % (L-R42): «50 % — это 1/2 числа: 40 : 2 = 20.», «37,5 % — это 3/8 числа: 240 : 8 × 3 = 90.» */
function throughShare(p: Rational, N: number, answer: Rational): string {
  const f = ratDiv(p, HUNDRED);
  const by = f.n === 1 ? '' : ` × ${String(f.n)}`;
  return `${show(p)} % — это ${fraction(f)} числа: ${show(N)} : ${String(f.d)}${by} = ${show(answer)}.`;
}

/** «{p} % от {N} = {разложение} = {ответ}.»: a single product or a sum of bare parts needs no line of values. */
function chain(head: string, parts: readonly Part[], answer: Rational): string {
  const expression = joined(parts, (part) => part.text);
  const values = joined(parts, (part) => show(part.value));
  const middle = parts.length === 1 || values === expression ? '' : ` = ${values}`;
  return `${head}${expression}${middle} = ${show(answer)}.`;
}

/**
 * «10 % — десятая часть: 340 : 10 = 34.», then «{p} % от {N} = {разложение} = {ответ}.» (L-R34: the chain starts
 * with «p % от N», so that it is an equality). L-R42: every part the chain uses is named above it — 10 % on the first
 * line, 5 % or 1 % on a line of its own (stage 4 uses 1 %, a p ending in 5 uses 5 %; never both); a lone 5 % or 1 %
 * shows how it comes from 10 % in the chain itself («34 : 2»); 10 % needs no second line. Above 100 % a rest of 25, 50
 * or 75 % goes through the share instead: «50 % — это 1/2 числа: 220 : 2 = 110.», «150 % от 220 = 220 + 110 = 330.»
 */
function decomposition(p: number, N: number, answer: Rational, stage: number): string[] {
  const head = `${String(p)} % от ${show(N)} = `;
  const rest = p % 100;
  if (p > 100 && SHARE_PERCENTS.includes(String(rest))) {
    const part = percentOf(rat(rest), rat(N));
    const parts = [times(rat(N), Math.floor(p / 100)), times(part, 1)];
    return [throughShare(rat(rest), N, part), chain(head, parts, answer)];
  }
  const x = ratDiv(rat(N), rat(10));
  const first = `10 % — десятая часть: ${show(N)} : 10 = ${show(x)}.`;
  if (p === 10) return [first];
  if (p === 5 || p === 1) return [first, `${head}${show(x)} : ${p === 5 ? '2' : '10'} = ${show(answer)}.`];
  const part =
    stage === STAGE_ONES
      ? [`1 % — десятая часть от 10 %: ${show(x)} : 10 = ${show(ratDiv(x, rat(10)))}.`]
      : p % 10 === 5
        ? [`5 % — половина от 10 %: ${show(x)} : 2 = ${show(ratDiv(x, rat(2)))}.`]
        : [];
  return [first, ...part, chain(head, partsOf(p, rat(N), stage), answer)];
}

function ofBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(OF_ROWS, targetD, rng);
  const { p, base: N } = draw(rng, row);
  const value = percentOf(p, rat(N));
  const share = row.stage === STAGE_SHARE || SHARE_PERCENTS.includes(show(p));
  const steps = share ? [throughShare(p, N, value)] : decomposition(p.n, N, value, row.stage);
  return draftOf(row, {
    text: `Найди ${show(p)} % от ${show(N)}.`,
    answer: numberAnswer(value),
    steps,
    params: { kind: 'of', p: show(p), N },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_whole — the number by its percent

const WHOLE_ROWS: readonly ChoiceRow[] = [
  { stage: 0, d: 1100, t: 30, choices: choices([10, 20, 25, 50], 20, 2, 100) },
  { stage: 1, d: 1200, t: 40, choices: choices([5, 15, 30, 40, 60, 75], 20, 2, 50) },
  { stage: 2, d: 1300, t: 45, choices: sharesOf([3, 90]) },
];
const STAGE_WORDED = 2;
const PAGE: Noun = { one: 'страница', few: 'страницы', many: 'страниц' };

/** A book of the page wording has at most this many pages (L-R42); a larger whole is a rejected candidate. */
const MAX_PAGES = 1000;

/** A wording of p_whole: the text, the unit, the thing the share is of, and the whole with its counted unit. */
interface Wording {
  text: (p: string, a: number) => string;
  unit: string | null;
  /** «числа», «пути», «объёма», «книги»: «40 % — это 2/5 пути.» */
  of: string;
  /** «то всё число», «то весь путь» … */
  whole: string;
  /** A count of the thing: «72» (a number), «72 км», «72 страницы». */
  amount: (n: number) => string;
}

/**
 * The bare question and the three wordings of §2.9 with their units. L-R17: the spec's «{p} % числа равны {A}. Найди
 * число.» and «{p} % пути — это {A} км. …» start with a number, so the question comes first; «Прочитано» agrees with
 * one page («Прочитана 21 страница»). L-R42: the solution names the thing of the wording.
 */
const WHOLE_TEXTS: readonly Wording[] = [
  { text: (p, a) => `Найди число, ${p} % которого равны ${show(a)}.`, unit: null, of: 'числа', whole: 'всё число', amount: show },
  {
    text: (p, a) => `Какова длина всего пути, если ${p} % пути — это ${show(a)} км?`,
    unit: 'км',
    of: 'пути',
    whole: 'весь путь',
    amount: (n) => `${show(n)} км`,
  },
  {
    text: (p, a) => `В бак залили ${show(a)} л — это ${p} % его объёма. Сколько литров вмещает бак?`,
    unit: 'л',
    of: 'объёма',
    whole: 'весь объём',
    amount: (n) => `${show(n)} л`,
  },
  {
    text: (p, a) => `${plural(a, 'Прочитана', 'Прочитано', 'Прочитано')} ${count(a, PAGE)} — это ${p} % книги. Сколько страниц в книге?`,
    unit: null,
    of: 'книги',
    whole: 'вся книга',
    amount: (n) => count(n, PAGE),
  },
];
const BOOK = 3;

function wholeBuild(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(WHOLE_ROWS, targetD, rng);
  const { p, base: W } = draw(rng, row);
  // §2.9: at stage 2 half of the tasks take one of the three wordings.
  const wrap = row.stage === STAGE_WORDED && rng.int(0, 1) === 1 ? rng.int(1, WHOLE_TEXTS.length - 1) : 0;
  if (wrap === BOOK && W > MAX_PAGES) return null;
  const w = WHOLE_TEXTS[wrap] as Wording;
  const f = ratDiv(p, HUNDRED);
  const A = wholeOf(percentOf(p, rat(W)));
  const by = f.n === 1 ? '' : ` : ${String(f.n)}`;
  const share = `${fraction(f)} ${w.of}`;
  return draftOf(row, {
    text: w.text(show(p), A),
    answer: numberAnswer(rat(W), { unitLabel: w.unit }),
    steps: [`${show(p)} % — это ${share}.`, `Если ${share} — ${w.amount(A)}, то ${w.whole} — ${show(A)} × ${String(f.d)}${by} = ${w.amount(W)}.`],
    params: { kind: 'whole', p: show(p), A, wrap },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_what — «Сколько процентов составляет {A} от {B}?»

const WHAT_ROWS: readonly ChoiceRow[] = [
  { stage: 0, d: 1050, t: 30, choices: choices([10, 20, 25, 50, 75], 20, 1, 40) },
  { stage: 1, d: 1120, t: 40, choices: choices([5, 15, 30, 35, 40, 45, 55, 60, 65, 70, 80, 85, 90, 95], 20, 1, 40) },
  // B = 8m for the eighths; the table names no range of m there, so it is the pattern's 1…40.
  { stage: 2, d: 1200, t: 40, choices: [...[25, 75, 125].map((n) => choice(rat(n, 2), 8, 1, 40)), ...choices([125, 150, 200], 20, 1, 40)] },
];

function whatBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(WHAT_ROWS, targetD, rng);
  const { p, base: B } = draw(rng, row);
  const A = wholeOf(percentOf(p, rat(B)));
  return draftOf(row, {
    text: `Сколько процентов составляет ${show(A)} от ${show(B)}?`,
    answer: numberAnswer(p, { unitLabel: '%' }),
    steps: [`${show(A)} : ${show(B)} = ${fraction(rat(A, B))} = ${show(p)} %.`],
    params: { kind: 'what', A, B },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// p_change — the change in percent

const CHANGE_ROWS: readonly Row[] = [
  { stage: 0, d: 1150, t: 40 },
  { stage: 1, d: 1250, t: 45 },
];
const PRICE_PERCENTS: readonly number[] = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75];
/** Stage 1: A is p % more than B; then B is q % less than A, q = p / (100 + p) · 100. */
const MORE_PERCENTS: readonly number[] = [25, 100, 150, 300, 400, 60, 50, 20];

/** «Цена была {X} руб., стала {Y} руб. На сколько процентов она {выросла｜снизилась}?» */
function price(rng: Rng): Built {
  const X = 20 * rng.int(2, 100);
  const p = rng.pick(PRICE_PERCENTS);
  const up = rng.int(0, 1) === 1;
  const Y = wholeOf(percentOf(rat(100 + (up ? p : -p)), rat(X)));
  const diff = Math.abs(Y - X);
  const answer = numberAnswer(rat(p), { unitLabel: '%' });
  return {
    text: `Цена была ${show(X)} руб., стала ${show(Y)} руб. На сколько процентов она ${up ? 'выросла' : 'снизилась'}?`,
    answer,
    steps: [`Разница: ${show(diff)}.`, `Сравниваем с тем, что было: ${show(diff)} : ${show(X)} = ${show(p)} %.`],
    params: { kind: 'price', X, Y },
  };
}

/** «На сколько процентов {A} больше, чем {B}?» → p, or «На сколько процентов {B} меньше, чем {A}?» → q. */
function compare(rng: Rng): Built {
  const p = rat(rng.pick(MORE_PERCENTS));
  const B = 20 * rng.int(1, 40);
  const A = wholeOf(percentOf(ratAdd(HUNDRED, p), rat(B)));
  const more = rng.int(0, 1) === 0;
  const base = more ? B : A;
  const value = ratMul(ratDiv(ratSub(rat(A), rat(B)), rat(base)), HUNDRED);
  return {
    text: more ? `На сколько процентов ${show(A)} больше, чем ${show(B)}?` : `На сколько процентов ${show(B)} меньше, чем ${show(A)}?`,
    answer: numberAnswer(value, { unitLabel: '%' }),
    steps: [`Разница: ${show(A - B)}.`, `Сравниваем с числом после слова „чем“: ${show(A - B)} : ${show(base)} = ${show(value)} %.`],
    params: { kind: more ? 'more' : 'less', A, B },
  };
}

function changeBuild(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(CHANGE_ROWS, targetD, rng);
  return draftOf(row, row.stage === 0 ? price(rng) : compare(rng));
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  p_of: definition(
    'p_of',
    { title: 'процент от числа', tipName: 'на процент от числа', advice: 'Найди 10 % и 1 %, а из них собери нужный процент.', lesson: null, dMin: 850, dMax: 1150 },
    ofBuild,
  ),
  p_whole: definition(
    'p_whole',
    {
      title: 'число по его проценту',
      tipName: 'на число по его проценту',
      // L-R42: the tip names the method of the solution lines (through the share).
      advice: 'Переведи процент в долю: если 2/5 числа — 72, то всё число — 72 : 2 × 5.',
      lesson: 'reverse_percent',
      dMin: 1100,
      dMax: 1300,
    },
    wholeBuild,
  ),
  p_what: definition(
    'p_what',
    {
      title: 'какой процент одно число от другого',
      tipName: 'на то, сколько процентов одно число от другого',
      advice: 'Раздели часть на целое и переведи дробь в проценты.',
      lesson: 'percent_change',
      dMin: 1050,
      dMax: 1200,
    },
    whatBuild,
  ),
  p_change: definition(
    'p_change',
    {
      title: 'изменение в процентах',
      tipName: 'на изменение в процентах',
      advice: 'Разницу дели на то, с чем сравнивают: на старую цену или на число после слова «чем».',
      lesson: 'percent_change',
      dMin: 1150,
      dMax: 1250,
    },
    changeBuild,
  ),
} satisfies Record<'p_of' | 'p_whole' | 'p_what' | 'p_change', PatternDef>;
