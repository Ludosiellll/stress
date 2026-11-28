/**
 * «Задачи» (spec §2.10): parts and shares (t_parts) and the proportional split (t_split) on the generator test kit
 * (G1–G10): the references, conditions, D and times written anew from the spec's tables, every wording read back from
 * the params, a pinned example per stage and wording, and what the kit does not see by itself (every value of a finite
 * table comes up, both questions come up).
 */
import { describe, expect, it } from 'vitest';
import { fAdd, fDiv, fMul, fSub, frac, type Frac } from '../../../tests/kit/bigFrac';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import { NBSP } from '../../engine/text';
import { showAnswer } from '../tasks/answer';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import type { Noun } from '../tasks/words';
import { DEFS } from './parts';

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
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** A whole number in Russian notation, written here apart from fmt: NBSP groups from 10 000. */
const ru = (x: number): string => (String(x).length >= 5 ? String(x).replace(/\B(?=(\d{3})+$)/g, NBSP) : String(x));

/** The noun after n by the rule of the count, written here apart from plural. */
function form(n: number, noun: Noun): string {
  const [d, dd] = [n % 10, n % 100];
  if (d === 1 && dd !== 11) return noun.one;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? noun.few : noun.many;
}

const cnt = (n: number, noun: Noun): string => `${ru(n)} ${form(n, noun)}`;

/** The answer as a whole number: every answer of these patterns is one. */
function intAnswer(item: TaskItem): number {
  const a = item.answer;
  need(a.kind === 'number' && a.value.d === 1, () => 'the answer is not a whole number');
  return a.value.n;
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

function row<T>(table: readonly T[], stage: number): T {
  const v = table[stage];
  if (v === undefined) throw new Error(`no stage ${String(stage)}`);
  return v;
}

const SECOND = 1000;
const PART: Noun = { one: 'часть', few: 'части', many: 'частей' };
const HOUR: Noun = { one: 'час', few: 'часа', many: 'часов' };

// ---------------------------------------------------------------------------------------------------------------
// t_parts — parts and shares

const PARTS_D = [1050, 1100, 1150, 1280, 1300];
const PARTS_T = [45, 45, 50, 60, 60];
const PARTS_KIND = ['times', 'diff', 'two', 'share', 'three'];
/** Stage 3: the share of the first, k/n. */
const SHARES: readonly (readonly [number, number])[] = [[1, 2], [1, 3], [1, 4], [3, 4], [2, 5], [3, 5]];
const BOOK: Noun = { one: 'книга', few: 'книги', many: 'книг' };
const TIMES: Noun = { one: 'раз', few: 'раза', many: 'раз' };
const TREE: Noun = { one: 'дерево', few: 'дерева', many: 'деревьев' };
const TICKET: Noun = { one: 'билет', few: 'билета', many: 'билетов' };
const STAMP: Noun = { one: 'марка', few: 'марки', many: 'марок' };
const NUT: Noun = { one: 'орех', few: 'ореха', many: 'орехов' };

/**
 * The three wordings of each stage (§2.10 and Р21; L-R17: stage 4 «{M} кг яблок разложили …» starts with a number;
 * L-R43: every object fits the numbers of its stage).
 */
function partsText(p: Params): { text: string; unit: string | null } {
  const [stage, wrap] = [num(p, 'stage'), num(p, 'wrap')];
  const big = p['ask'] === 'big';
  switch (`${String(stage)}:${String(wrap)}`) {
    case '0:0':
      return {
        text: `В двух шкафах ${cnt(num(p, 'N'), BOOK)}, причём в маленьком их в ${cnt(num(p, 'k'), TIMES)} меньше, чем в большом. Сколько книг в ${big ? 'большом' : 'маленьком'} шкафу?`,
        unit: null,
      };
    case '0:1':
      return {
        text: `Конверт и открытка стоят вместе ${ru(num(p, 'N'))} руб.; конверт дешевле открытки в ${cnt(num(p, 'k'), TIMES)}. Сколько стоит ${big ? 'открытка' : 'конверт'}?`,
        unit: 'руб.',
      };
    case '0:2':
      return {
        text: `В саду ${cnt(num(p, 'N'), TREE)}: яблони и груши, причём яблонь в ${cnt(num(p, 'k'), TIMES)} больше, чем груш. Сколько в саду ${big ? 'яблонь' : 'груш'}?`,
        unit: null,
      };
    case '1:0':
      return {
        text: `За два дня продали ${cnt(num(p, 'N'), TICKET)}, во второй день — на ${ru(num(p, 'd'))} больше, чем в первый. Сколько билетов продали ${big ? 'во второй' : 'в первый'} день?`,
        unit: null,
      };
    case '1:1':
      return {
        text: `Две бригады посадили вместе ${cnt(num(p, 'N'), TREE)}, вторая — на ${ru(num(p, 'd'))} больше, чем первая. Сколько деревьев посадила ${big ? 'вторая' : 'первая'} бригада?`,
        unit: null,
      };
    case '1:2':
      return {
        text: `У брата и сестры вместе ${cnt(num(p, 'N'), STAMP)}, у брата на ${ru(num(p, 'd'))} больше, чем у сестры. Сколько марок у ${big ? 'брата' : 'сестры'}?`,
        unit: null,
      };
    case '2:0':
      return {
        text: `В смеси на ${cnt(num(p, 'a'), PART)} песка приходится ${cnt(num(p, 'b'), PART)} цемента. Сколько килограммов цемента в ${ru(num(p, 'M'))} кг смеси?`,
        unit: 'кг',
      };
    case '2:1':
      return {
        text: `Корм для кур готовят так: на ${cnt(num(p, 'a'), PART)} зерна — ${cnt(num(p, 'b'), PART)} отрубей. Сколько килограммов отрубей в ${ru(num(p, 'M'))} кг такого корма?`,
        unit: 'кг',
      };
    case '2:2':
      return {
        text: `Для сплава берут ${cnt(num(p, 'a'), PART)} меди на ${cnt(num(p, 'b'), PART)} олова. Сколько килограммов олова в ${ru(num(p, 'M'))} кг сплава?`,
        unit: 'кг',
      };
    case '3:0':
      return {
        text: `Двое выкопали вместе ${ru(num(p, 'L'))} кг картофеля; первый выкопал ${String(num(p, 'k'))}/${String(num(p, 'n'))} того, что второй. Сколько килограммов выкопал второй?`,
        unit: 'кг',
      };
    case '3:1':
      return {
        text: `Два маляра покрасили вместе ${ru(num(p, 'L'))} м забора; первый покрасил ${String(num(p, 'k'))}/${String(num(p, 'n'))} того, что второй. Сколько метров покрасил второй?`,
        unit: 'м',
      };
    case '3:2':
      return {
        text: `В двух баках ${ru(num(p, 'L'))} л воды; в первом ${String(num(p, 'k'))}/${String(num(p, 'n'))} того, что во втором. Сколько литров во втором баке?`,
        unit: 'л',
      };
    case '4:0':
    case '4:1':
    case '4:2': {
      const ratio = `${String(num(p, 'a'))} : ${String(num(p, 'b'))} : ${String(num(p, 'c'))}`;
      const M = ru(num(p, 'M'));
      if (wrap === 0) return { text: `В три бочки разлили ${M} кг мёда в отношении ${ratio}. Сколько килограммов мёда в самой ${big ? 'тяжёлой' : 'лёгкой'} бочке?`, unit: 'кг' };
      if (wrap === 1) return { text: `Проволоку длиной ${M} м разрезали на три куска в отношении ${ratio}. Сколько метров в самом ${big ? 'длинном' : 'коротком'} куске?`, unit: 'м' };
      return { text: `Трое разделили ${cnt(num(p, 'M'), NUT)} в отношении ${ratio}. Сколько орехов получил тот, кому досталось ${big ? 'больше' : 'меньше'} всех?`, unit: null };
    }
    default:
      throw new Error(`stage ${String(stage)}, wrap ${String(wrap)}`);
  }
}

/** The labels of the last step: stage 2 by wording; stage 4 by wording, the biggest part first. */
const PART_LABELS = [
  'Цемента',
  'Отрубей',
  'Олова',
  'В самой тяжёлой бочке',
  'В самой лёгкой бочке',
  'В самом длинном куске',
  'В самом коротком куске',
  'Больше всех',
  'Меньше всех',
];

/** The asked part of stages 0, 1 and 4: the bigger or the smaller one. */
const bigOf = (p: Params): boolean => {
  const ask = str(p, 'ask');
  need(ask === 'big' || ask === 'small', () => `ask «${ask}»`);
  return ask === 'big';
};

const PARTS: PatternChecks = {
  stages: PARTS_D.map((target, stage) => ({ stage, target })),
  reference: {
    // N = 1 part + k parts; the bigger is k parts.
    times: (p) => fMul(fDiv(frac(num(p, 'N')), frac(num(p, 'k') + 1)), frac(bigOf(p) ? num(p, 'k') : 1)),
    // The smaller is half of what is left without the difference; the bigger has the difference on top.
    diff: (p) => fAdd(fDiv(fSub(frac(num(p, 'N')), frac(num(p, 'd'))), frac(2)), frac(bigOf(p) ? num(p, 'd') : 0)),
    two: (p) => fMul(fDiv(frac(num(p, 'M')), frac(num(p, 'a') + num(p, 'b'))), frac(num(p, 'b'))),
    // The first has k/n of the second: L = second · (1 + k/n).
    share: (p) => fDiv(frac(num(p, 'L')), fAdd(frac(1), frac(num(p, 'k'), num(p, 'n')))),
    three: (p) => fMul(fDiv(frac(num(p, 'M')), frac(num(p, 'a') + num(p, 'b') + num(p, 'c'))), frac(bigOf(p) ? num(p, 'c') : num(p, 'a'))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap')];
    need(kind === row(PARTS_KIND, stage), () => `stage ${String(stage)}: kind ${kind}`);
    need(inRange(wrap, 0, 2), () => `wrap ${String(wrap)}`);
    switch (stage) {
      case 0: {
        const [N, k] = [num(p, 'N'), num(p, 'k')];
        need(inRange(k, 2, 7) && N % (k + 1) === 0 && inRange(N / (k + 1), 3, 40), () => `stage 0: k ${String(k)}, N ${String(N)}`);
        bigOf(p);
        break;
      }
      case 1: {
        const [N, d] = [num(p, 'N'), num(p, 'd')];
        need(inRange(d, 2, 30) && d % 2 === 0, () => `stage 1: d ${String(d)} is not an even number of [2..30]`);
        need((N - d) % 2 === 0 && inRange((N - d) / 2, 5, 60), () => `stage 1: N ${String(N)}, d ${String(d)}`);
        bigOf(p);
        break;
      }
      case 2: {
        const [a, b, M] = [num(p, 'a'), num(p, 'b'), num(p, 'M')];
        need(inRange(a, 1, 7) && inRange(b, 1, 7) && a !== b && gcd(a, b) === 1, () => `stage 2: ${String(a)} and ${String(b)} are not different coprime numbers of [1..7]`);
        need(M % (a + b) === 0 && inRange(M / (a + b), 4, 40), () => `stage 2: M ${String(M)}`);
        need(p['ask'] === undefined, () => 'stage 2 always asks for the second part');
        break;
      }
      case 3: {
        const [k, n, L] = [num(p, 'k'), num(p, 'n'), num(p, 'L')];
        need(SHARES.some(([x, y]) => x === k && y === n), () => `stage 3: ${String(k)}/${String(n)} is not a share of the table`);
        need(L % (k + n) === 0 && inRange(L / (k + n), 2, 30), () => `stage 3: L ${String(L)}`);
        need(p['ask'] === undefined, () => 'stage 3 always asks for the second');
        break;
      }
      case 4: {
        const [a, b, c, M] = [num(p, 'a'), num(p, 'b'), num(p, 'c'), num(p, 'M')];
        need(inRange(a, 1, 6) && inRange(b, 1, 6) && inRange(c, 1, 6) && a < b && b < c, () => `stage 4: ${String(a)} : ${String(b)} : ${String(c)}`);
        // L-R49: the ratio of the text is in lowest terms (no 2 : 4 : 6); the lightest barrel of honey holds 5 kg or more.
        need(gcd(gcd(a, b), c) === 1, () => `stage 4: ${String(a)} : ${String(b)} : ${String(c)} is not in lowest terms`);
        need(M % (a + b + c) === 0 && inRange(M / (a + b + c), wrap === 0 ? 5 : 2, 30), () => `stage 4, wrap ${String(wrap)}: M ${String(M)}`);
        bigOf(p);
        break;
      }
      default:
        throw new Error(`no stage ${String(stage)}`);
    }
    need(intAnswer(item) > 0, () => 'the answer is not positive');
    // Stages 2 and 4 (L-R49): the last step carries its label, unless one part is asked and the line before answers.
    if (stage === 2 || stage === 4) {
      const label = row(PART_LABELS, stage === 2 ? wrap : 3 + 2 * wrap + (bigOf(p) ? 0 : 1));
      const steps = item.solution.length - 1;
      const last = item.solution[steps - 1] ?? '';
      need(steps === 1 ? last.startsWith('Всего частей: ') : last.startsWith(`${label}: `), () => `stage ${String(stage)}: the last step «${last}» has no label «${label}»`);
    }
    const want = partsText(p);
    answerIn(item, want.unit);
    text(item, want.text);
  },
  difficulty: (p) => row(PARTS_D, num(p, 'stage')),
  limitMs: (p) => row(PARTS_T, num(p, 'stage')) * SECOND,
  // Three wordings of every stage (Р21).
  wraps: 3,
  // «21 книга», «в 3 раза», «21 дерево», «21 билет», «21 марка», «21 орех»; «части» is a noun of UNITS.
  nouns: [BOOK, TIMES, TREE, TICKET, STAMP, NUT],
  mustSee: {
    'stage 0, the bigger part': (item) => item.params['stage'] === 0 && item.params['ask'] === 'big',
    'stage 0, the smaller part': (item) => item.params['stage'] === 0 && item.params['ask'] === 'small',
    'stage 0, k = 7 («в 7 раз»)': (item) => item.params['stage'] === 0 && item.params['k'] === 7,
    'stage 0, the largest N, 320': (item) => item.params['stage'] === 0 && item.params['N'] === 320,
    'a count ending in 1 («21 книга», «31 марка»)': (item) => {
      const n = item.params['stage'] === 4 && item.params['wrap'] === 2 ? item.params['M'] : item.params['N'];
      return typeof n === 'number' && n % 10 === 1 && n % 100 !== 11;
    },
    'stage 4, the lightest barrel of honey at 5 kg': (item) => item.params['stage'] === 4 && item.params['wrap'] === 0 && num(item.params, 'M') / (num(item.params, 'a') + num(item.params, 'b') + num(item.params, 'c')) === 5 && item.params['a'] === 1,
    'stage 1, the bigger part': (item) => item.params['stage'] === 1 && item.params['ask'] === 'big',
    'stage 1, the smaller part': (item) => item.params['stage'] === 1 && item.params['ask'] === 'small',
    'stage 2, the asked part is the smaller one': (item) => item.params['stage'] === 2 && num(item.params, 'b') < num(item.params, 'a'),
    'stage 2, the asked share is one part (no «× 1» line)': (item) => item.params['stage'] === 2 && item.params['b'] === 1 && item.solution.length === 2,
    'stage 3, the first has one part («1 такая же»)': (item) => item.params['stage'] === 3 && item.params['k'] === 1,
    'stage 4, the biggest part': (item) => item.params['stage'] === 4 && item.params['ask'] === 'big',
    'stage 4, the smallest part': (item) => item.params['stage'] === 4 && item.params['ask'] === 'small',
    'stage 4, the smallest share is one part (no «× 1» line)': (item) =>
      item.params['stage'] === 4 && item.params['ask'] === 'small' && item.params['a'] === 1 && item.solution.length === 2,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// t_split — the proportional split

const SPLIT_D = [1250, 1450];
const SPLIT_T = [75, 90];
const SPLIT_KIND = ['byShare', 'gap'];
const RATES = [20, 25, 30, 40, 50, 60];
const TONNE: Noun = { one: 'тонна', few: 'тонны', many: 'тонн' };

/** The three wordings (§2.10): brigades and hours, farmers and tonnes of grain (a bonus, L-R43), drivers and kilometres. */
function splitText(p: Params): string {
  const [stage, wrap] = [num(p, 'stage'), num(p, 'wrap')];
  const [A, B, C, P] = [ru(num(p, 'A')), ru(num(p, 'B')), num(p, 'C'), ru(num(p, 'P'))];
  switch (`${String(stage)}:${String(wrap)}`) {
    case '0:0':
      return `Три бригады отработали ${A}, ${B} и ${cnt(C, HOUR)} и получили вместе премию ${P} руб. Премию делят по отработанным часам. Сколько получит первая бригада?`;
    case '1:0':
      return `Три бригады получили вместе премию ${P} руб. и отработали ${A}, ${B} и ${cnt(C, HOUR)}. На сколько рублей меньше получит первая бригада, если разделить премию поровну, а не по часам?`;
    case '0:1':
      return `Три фермера сдали ${A}, ${B} и ${cnt(C, TONNE)} зерна и получили вместе премию ${P} руб. Премию делят по сданному зерну. Сколько получит первый фермер?`;
    case '1:1':
      return `Три фермера сдали ${A}, ${B} и ${cnt(C, TONNE)} зерна и получили вместе премию ${P} руб. На сколько рублей меньше получит первый фермер, если разделить премию поровну, а не по тоннам?`;
    case '0:2':
      return `Три водителя проехали ${A}, ${B} и ${ru(C)} км и получили вместе ${P} руб. Деньги делят по числу километров. Сколько получит первый водитель?`;
    case '1:2':
      return `Три водителя проехали ${A}, ${B} и ${ru(C)} км и заработали вместе ${P} руб. На сколько рублей меньше получит первый водитель, если разделить деньги поровну, а не по километрам?`;
    default:
      throw new Error(`stage ${String(stage)}, wrap ${String(wrap)}`);
  }
}

/** The first gets its share of P by its amount: P · A / (A + B + C). */
const byShare = (p: Params): Frac => fMul(fDiv(frac(num(p, 'P')), frac(num(p, 'A') + num(p, 'B') + num(p, 'C'))), frac(num(p, 'A')));

const SPLIT: PatternChecks = {
  stages: SPLIT_D.map((target, stage) => ({ stage, target })),
  reference: {
    byShare,
    // By the amounts minus an equal third.
    gap: (p) => fSub(byShare(p), fDiv(frac(num(p, 'P')), frac(3))),
  },
  conditions: (item) => {
    const p = item.params;
    const [kind, stage, wrap] = [str(p, 'kind'), num(p, 'stage'), num(p, 'wrap')];
    const [A, B, C, P] = [num(p, 'A'), num(p, 'B'), num(p, 'C'), num(p, 'P')];
    need(kind === row(SPLIT_KIND, stage), () => `stage ${String(stage)}: kind ${kind}`);
    need(inRange(wrap, 0, 2), () => `wrap ${String(wrap)}`);
    need([A, B, C].every((x) => inRange(x, 10, 80) && x % 5 === 0), () => `${String(A)}, ${String(B)}, ${String(C)}: not multiples of 5 from [10..80]`);
    need(A > B && B > C, () => `${String(A)}, ${String(B)}, ${String(C)}: not A > B > C`);
    const S = A + B + C;
    need(P % S === 0 && RATES.includes(P / S), () => `P ${String(P)} is not a rate of the table times ${String(S)}`);
    need(P % 3 === 0, () => `P ${String(P)} is not a multiple of 3`);
    need(intAnswer(item) > 0, () => 'the answer is not above zero');
    answerIn(item, 'руб.');
    text(item, splitText(p));
  },
  difficulty: (p) => row(SPLIT_D, num(p, 'stage')),
  limitMs: (p) => row(SPLIT_T, num(p, 'stage')) * SECOND,
  // Brigades and hours, farmers and tonnes, drivers and kilometres (§2.10).
  wraps: 3,
  // «20 тонн»; «часов» is a noun of UNITS.
  nouns: [TONNE],
  mustSee: {
    'P from 10 000 (groups of three)': (item) => num(item.params, 'P') >= 10_000,
    'the rate 25': (item) => num(item.params, 'P') === 25 * (num(item.params, 'A') + num(item.params, 'B') + num(item.params, 'C')),
  },
};

// ---------------------------------------------------------------------------------------------------------------

describePattern('t_parts', PARTS);
describePattern('t_split', SPLIT);

describe('the definitions (§2.10, §2.13)', () => {
  it('carry the names, ranges and lessons of the spec', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax, d.source]);
    expect(names).toEqual([
      ['t_parts', 'problems', 'части и доли', 'на части и доли', 'Посчитай, сколько всего частей, и найди одну часть.', 'parts', 1050, 1300, 'generator'],
      [
        't_split',
        'problems',
        'пропорциональное деление',
        'на пропорциональное деление',
        'Найди, сколько приходится на одну единицу — час, тонну, километр, — и умножь.',
        'parts',
        1250,
        1450,
        'generator',
      ],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pinned examples: one task per stage and wording, both questions, every shown string verbatim.

/** A no-break space shown as «⍽», so that the expected strings say where it stands. */
const visible = (s: string): string => s.replaceAll(NBSP, '⍽');

interface Pinned {
  stage: number;
  wrap: number;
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
    wrap: num(t.params, 'wrap'),
    d: t.difficulty,
    seconds: t.baseLimitMs / SECOND,
    text: visible(t.prompt.text),
    answer: visible(showAnswer(t.answer)),
    solution: t.solution.map(visible),
  };
}

type Pin = [TaskPatternId, number, number, Pinned];
const pin = (id: TaskPatternId, seed: number, target: number, stage: number, wrap: number, d: number, seconds: number, text: string, answer: string, solution: readonly string[]): Pin => [
  id,
  seed,
  target,
  { stage, wrap, d, seconds, text, answer, solution },
];

const PINS: readonly Pin[] = [
  pin('t_parts', 4, 1050, 0, 0, 1050, 45, 'В двух шкафах 174 книги, причём в маленьком их в 5 раз меньше, чем в большом. Сколько книг в большом шкафу?', '145', ['В маленьком — 1 часть, в большом — 5 таких частей, всего 6.', '174 : 6 = 29.', 'В большом: 29 × 5 = 145.', 'Ответ: 145.']),
  pin('t_parts', 6, 1050, 0, 0, 1050, 45, 'В двух шкафах 36 книг, причём в маленьком их в 3 раза меньше, чем в большом. Сколько книг в маленьком шкафу?', '9', ['В маленьком — 1 часть, в большом — 3 таких части, всего 4.', '36 : 4 = 9.', 'Ответ: 9.']),
  pin('t_parts', 3, 1050, 0, 1, 1050, 45, 'Конверт и открытка стоят вместе 66 руб.; конверт дешевле открытки в 5 раз. Сколько стоит конверт?', '11⍽руб.', ['Конверт — 1 часть, открытка — 5 таких частей, всего 6.', '66 : 6 = 11 руб.', 'Ответ: 11⍽руб.']),
  pin('t_parts', 5, 1050, 0, 2, 1050, 45, 'В саду 111 деревьев: яблони и груши, причём яблонь в 2 раза больше, чем груш. Сколько в саду яблонь?', '74', ['Груши — 1 часть, яблони — 2 таких части, всего 3.', '111 : 3 = 37.', 'Яблонь: 37 × 2 = 74.', 'Ответ: 74.']),
  pin('t_parts', 4, 1100, 1, 0, 1100, 45, 'За два дня продали 96 билетов, во второй день — на 22 больше, чем в первый. Сколько билетов продали во второй день?', '59', ['Без лишних 22 было бы поровну: (96 − 22) : 2 = 37.', 'Во второй день: 37 + 22 = 59.', 'Ответ: 59.']),
  pin('t_parts', 6, 1100, 1, 0, 1100, 45, 'За два дня продали 34 билета, во второй день — на 6 больше, чем в первый. Сколько билетов продали в первый день?', '14', ['Без лишних 6 было бы поровну: (34 − 6) : 2 = 14.', 'Ответ: 14.']),
  pin('t_parts', 3, 1100, 1, 1, 1100, 45, 'Две бригады посадили вместе 84 дерева, вторая — на 8 больше, чем первая. Сколько деревьев посадила первая бригада?', '38', ['Без лишних 8 было бы поровну: (84 − 8) : 2 = 38.', 'Ответ: 38.']),
  pin('t_parts', 5, 1100, 1, 2, 1100, 45, 'У брата и сестры вместе 46 марок, у брата на 28 больше, чем у сестры. Сколько марок у брата?', '37', ['Без лишних 28 было бы поровну: (46 − 28) : 2 = 9.', 'У брата: 9 + 28 = 37.', 'Ответ: 37.']),
  pin('t_parts', 1, 1150, 2, 0, 1150, 50, 'В смеси на 3 части песка приходится 5 частей цемента. Сколько килограммов цемента в 32 кг смеси?', '20⍽кг', ['Всего частей: 8. Одна часть — 32 : 8 = 4 кг.', 'Цемента: 4 × 5 = 20 кг.', 'Ответ: 20⍽кг.']),
  pin('t_parts', 2, 1150, 2, 1, 1150, 50, 'Корм для кур готовят так: на 7 частей зерна — 2 части отрубей. Сколько килограммов отрубей в 162 кг такого корма?', '36⍽кг', ['Всего частей: 9. Одна часть — 162 : 9 = 18 кг.', 'Отрубей: 18 × 2 = 36 кг.', 'Ответ: 36⍽кг.']),
  pin('t_parts', 5, 1150, 2, 2, 1150, 50, 'Для сплава берут 1 часть меди на 4 части олова. Сколько килограммов олова в 185 кг сплава?', '148⍽кг', ['Всего частей: 5. Одна часть — 185 : 5 = 37 кг.', 'Олова: 37 × 4 = 148 кг.', 'Ответ: 148⍽кг.']),
  pin('t_parts', 1, 1280, 3, 0, 1280, 60, 'Двое выкопали вместе 10 кг картофеля; первый выкопал 1/4 того, что второй. Сколько килограммов выкопал второй?', '8⍽кг', ['У второго 4 части, у первого 1 такая же, всего 5.', '10 : 5 = 2; у второго 2 × 4 = 8 кг.', 'Ответ: 8⍽кг.']),
  pin('t_parts', 2, 1280, 3, 1, 1280, 60, 'Два маляра покрасили вместе 104 м забора; первый покрасил 3/5 того, что второй. Сколько метров покрасил второй?', '65⍽м', ['У второго 5 частей, у первого 3 таких же, всего 8.', '104 : 8 = 13; у второго 13 × 5 = 65 м.', 'Ответ: 65⍽м.']),
  pin('t_parts', 4, 1280, 3, 2, 1280, 60, 'В двух баках 147 л воды; в первом 3/4 того, что во втором. Сколько литров во втором баке?', '84⍽л', ['Во втором 4 части, в первом 3 таких же, всего 7.', '147 : 7 = 21; во втором 21 × 4 = 84 л.', 'Ответ: 84⍽л.']),
  pin('t_parts', 1, 1300, 4, 0, 1300, 60, 'В три бочки разлили 110 кг мёда в отношении 1 : 4 : 5. Сколько килограммов мёда в самой тяжёлой бочке?', '55⍽кг', ['Всего частей: 10. Одна часть — 110 : 10 = 11 кг.', 'В самой тяжёлой бочке: 11 × 5 = 55 кг.', 'Ответ: 55⍽кг.']),
  pin('t_parts', 3, 1300, 4, 0, 1300, 60, 'В три бочки разлили 50 кг мёда в отношении 2 : 3 : 5. Сколько килограммов мёда в самой лёгкой бочке?', '10⍽кг', ['Всего частей: 10. Одна часть — 50 : 10 = 5 кг.', 'В самой лёгкой бочке: 5 × 2 = 10 кг.', 'Ответ: 10⍽кг.']),
  pin('t_parts', 8, 1300, 4, 1, 1300, 60, 'Проволоку длиной 378 м разрезали на три куска в отношении 3 : 5 : 6. Сколько метров в самом коротком куске?', '81⍽м', ['Всего частей: 14. Одна часть — 378 : 14 = 27 м.', 'В самом коротком куске: 27 × 3 = 81 м.', 'Ответ: 81⍽м.']),
  pin('t_parts', 5, 1300, 4, 2, 1300, 60, 'Трое разделили 154 ореха в отношении 1 : 2 : 4. Сколько орехов получил тот, кому досталось больше всех?', '88', ['Всего частей: 7. Одна часть — 154 : 7 = 22.', 'Больше всех: 22 × 4 = 88.', 'Ответ: 88.']),
  pin('t_split', 1, 1250, 0, 0, 1250, 75, 'Три бригады отработали 65, 45 и 20 часов и получили вместе премию 3900 руб. Премию делят по отработанным часам. Сколько получит первая бригада?', '1950⍽руб.', ['Всего часов: 130. На час приходится 3900 : 130 = 30 руб.', 'Первой бригаде: 30 × 65 = 1950 руб.', 'Ответ: 1950⍽руб.']),
  pin('t_split', 3, 1250, 0, 1, 1250, 75, 'Три фермера сдали 70, 35 и 15 тонн зерна и получили вместе премию 4800 руб. Премию делят по сданному зерну. Сколько получит первый фермер?', '2800⍽руб.', ['Всего тонн: 120. На тонну приходится 4800 : 120 = 40 руб.', 'Первому фермеру: 40 × 70 = 2800 руб.', 'Ответ: 2800⍽руб.']),
  pin('t_split', 9, 1250, 0, 2, 1250, 75, 'Три водителя проехали 30, 20 и 10 км и получили вместе 3000 руб. Деньги делят по числу километров. Сколько получит первый водитель?', '1500⍽руб.', ['Всего километров: 60. Километр стоит 3000 : 60 = 50 руб.', 'Первому водителю: 50 × 30 = 1500 руб.', 'Ответ: 1500⍽руб.']),
  pin('t_split', 1, 1450, 1, 0, 1450, 90, 'Три бригады получили вместе премию 3900 руб. и отработали 65, 45 и 20 часов. На сколько рублей меньше получит первая бригада, если разделить премию поровну, а не по часам?', '650⍽руб.', ['На час приходится 3900 : 130 = 30 руб.; по часам первой — 30 × 65 = 1950 руб.', 'Поровну: 3900 : 3 = 1300 руб.', 'Разница: 1950 − 1300 = 650 руб.', 'Ответ: 650⍽руб.']),
  pin('t_split', 3, 1450, 1, 1, 1450, 90, 'Три фермера сдали 70, 35 и 15 тонн зерна и получили вместе премию 4800 руб. На сколько рублей меньше получит первый фермер, если разделить премию поровну, а не по тоннам?', '1200⍽руб.', ['На тонну приходится 4800 : 120 = 40 руб.; по тоннам первому — 40 × 70 = 2800 руб.', 'Поровну: 4800 : 3 = 1600 руб.', 'Разница: 2800 − 1600 = 1200 руб.', 'Ответ: 1200⍽руб.']),
  pin('t_split', 9, 1450, 1, 2, 1450, 90, 'Три водителя проехали 30, 20 и 10 км и заработали вместе 3000 руб. На сколько рублей меньше получит первый водитель, если разделить деньги поровну, а не по километрам?', '500⍽руб.', ['Километр стоит 3000 : 60 = 50 руб.; по километрам первому — 50 × 30 = 1500 руб.', 'Поровну: 3000 : 3 = 1000 руб.', 'Разница: 1500 − 1000 = 500 руб.', 'Ответ: 500⍽руб.']),
];

describe('pinned examples: the prompt, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i', (id, seed, target, want) => {
    expect(pinned(id, seed, target)).toEqual(want);
  });

  it('pins every wording of every stage of both patterns', () => {
    const all = { t_parts: PARTS, t_split: SPLIT };
    const want = Object.entries(all).flatMap(([id, checks]) => checks.stages.flatMap(({ stage }) => [0, 1, 2].map((wrap) => `${id}:${String(stage)}:${String(wrap)}`)));
    const got = PINS.map(([id, , , p]) => `${id}:${String(p.stage)}:${String(p.wrap)}`);
    expect([...new Set(got)].sort()).toEqual([...want].sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What the samples of the kit do not show by themselves

const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
const tasksAt = (id: TaskPatternId, target: number): TaskItem[] => SEEDS.map((seed) => generateTask(id, seed, target));

describe('every value of a finite table comes up (Р10)', () => {
  it('t_parts: every share of stage 3, every ratio of stage 4, every pair of stage 2', () => {
    const shares = new Set(tasksAt('t_parts', 1280).map((t) => `${String(num(t.params, 'k'))}/${String(num(t.params, 'n'))}`));
    expect([...shares].sort()).toEqual(SHARES.map(([k, n]) => `${String(k)}/${String(n)}`).sort());
    const ratios = new Set(tasksAt('t_parts', 1300).map((t) => [num(t.params, 'a'), num(t.params, 'b'), num(t.params, 'c')].join(':')));
    // The 20 triples a < b < c of 1…6 without 2 : 4 : 6 (L-R49).
    expect(ratios.size).toBe(19);
    expect(ratios.has('2:4:6')).toBe(false);
    const pairs = new Set(tasksAt('t_parts', 1150).map((t) => `${String(num(t.params, 'a'))}:${String(num(t.params, 'b'))}`));
    // Ordered pairs of different numbers of 1…7 without (2; 4), (2; 6), (4; 6), (3; 6) either way: 42 − 8.
    expect(pairs.size).toBe(34);
  });

  it('t_split: every rate at both stages', () => {
    for (const target of SPLIT_D) {
      const rates = new Set(tasksAt('t_split', target).map((t) => num(t.params, 'P') / (num(t.params, 'A') + num(t.params, 'B') + num(t.params, 'C'))));
      expect([...rates].sort((a, b) => a - b), `targetD ${String(target)}`).toEqual(RATES);
    }
  });
});

describe('t_parts: both questions of stages 0, 1 and 4 in comparable shares', () => {
  it.each([1050, 1100, 1300])('the bigger part asked in 35–65 %% of 400 tasks at targetD %i', (target) => {
    const big = tasksAt('t_parts', target).filter((t) => t.params['ask'] === 'big').length / SEEDS.length;
    expect(big).toBeGreaterThan(0.35);
    expect(big).toBeLessThan(0.65);
  });
});
