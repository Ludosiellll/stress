/**
 * «Внимание к деталям» (spec §2.12): d_numbers and d_names on the generator test kit (G1–G10), with the reference, the
 * conditions, D and times written anew from the spec's tables; G5 (exactly `answer` pairs are equal, every other pair
 * differs in one place by the rule of its stage), the solution template, the share of 0 and N, the syllable list, the
 * rules that keep the made-up surnames off real ones, the rejections, and a pinned example per stage.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { frac } from '../../../tests/kit/bigFrac';
import type { Rng } from '../../engine/rng';
import { describePattern, type Params, type PatternChecks } from '../../../tests/kit/patternKit';
import type { TaskPatternId } from '../tasks/registry';
import { generateTask } from '../tasks/select';
import type { TaskItem } from '../tasks/types';
import type { Noun } from '../tasks/words';
import { DEFS, SYLLABLES, blocked } from './pairs';

// ---------------------------------------------------------------------------------------------------------------
// The tables of §2.12, written anew

type Change = 'any' | 'similar' | 'swap' | 'initial';

interface Row {
  pairs: number;
  d: number;
  t: number;
  /** The differences the table names for the stage. */
  changes: readonly Change[];
  /** d_numbers: the digits of a number. */
  digits?: readonly [number, number];
}

const NUMBER_ROWS: readonly Row[] = [
  { pairs: 4, digits: [4, 5], changes: ['any'], d: 850, t: 20_000 },
  { pairs: 5, digits: [5, 7], changes: ['any'], d: 950, t: 25_000 },
  { pairs: 6, digits: [7, 9], changes: ['any'], d: 1050, t: 25_000 },
  { pairs: 6, digits: [7, 9], changes: ['swap', 'similar'], d: 1150, t: 25_000 },
  { pairs: 8, digits: [8, 10], changes: ['swap', 'similar'], d: 1250, t: 30_000 },
];

const NAME_ROWS: readonly Row[] = [
  { pairs: 4, changes: ['any'], d: 900, t: 20_000 },
  { pairs: 5, changes: ['any'], d: 1000, t: 25_000 },
  { pairs: 6, changes: ['any', 'initial'], d: 1100, t: 25_000 },
  { pairs: 6, changes: ['similar', 'swap', 'initial'], d: 1200, t: 30_000 },
  { pairs: 8, changes: ['similar', 'swap', 'initial'], d: 1300, t: 30_000 },
];

const ROWS: Readonly<Record<'d_numbers' | 'd_names', readonly Row[]>> = { d_numbers: NUMBER_ROWS, d_names: NAME_ROWS };
const STEMS = { d_numbers: 'В скольких парах числа совпадают полностью?', d_names: 'В скольких парах записи совпадают полностью?' } as const;

/** «3↔8, 1↔7, 6↔9, 5↔6, 0↔8» and «о↔а, и↔н, ш↔щ, л↔п, т↔г, с↔е, к↔х». */
const SIMILAR_DIGITS = ['38', '17', '69', '56', '08'];
const SIMILAR_LETTERS = ['оа', 'ин', 'шщ', 'лп', 'тг', 'се', 'кх'];
const similar = (list: readonly string[], a: string, b: string): boolean => list.includes(a + b) || list.includes(b + a);

const ENDINGS = ['ов', 'ин', 'ский', 'енко', 'ич', 'ук'];
const CONSONANT = /^[бвгджзйклмнпрстфхцчшщ]$/;
const VOWEL = /^[аеёиоуыэюя]$/;
const CELL_NAME = /^([А-ЯЁ][а-яё]+) ([БВГДЖЗКЛМНПРСТФХЦЧШЩ])\. ([БВГДЖЗКЛМНПРСТФХЦЧШЩ])\.$/;
const CELL_NUMBER = /^[1-9]\d*$/;

/**
 * Rude and insulting roots that no cell may hold, on either side of a pair (a change can make one): written here apart
 * from the generator's own stop list.
 */
const RUDE = [
  'хуй', 'хуе', 'хуи', 'хуя', 'хую', 'пизд', 'пезд', 'ебан', 'ебат', 'ебал', 'ебу', 'бля', 'муд', 'жоп', 'сук', 'суч',
  'срак', 'срат', 'говн', 'дерьм', 'залуп', 'манд', 'пидо', 'пидр', 'педер', 'педо', 'шлюх', 'шалав', 'гандон', 'дроч',
  'перд', 'ссат', 'хер', 'лох', 'лошар', 'чмо', 'дура', 'дуре', 'урод', 'дебил', 'идиот', 'козел', 'козл', 'тупо',
  'тупиц', 'гомо', 'гомик', 'фаш', 'кака', 'попа', 'сосу', 'соси', 'сосал', 'лизал', 'пенис', 'минет', 'лобок', 'пук',
  'сатан', 'маниак', 'хохол', 'хохл', 'хам', 'хабал', 'хахал', 'хапуг', 'холоп', 'хулиг', 'щенок', 'нигер', 'педик', 'фак',
  'калек', 'нахал', 'гад', 'осел', 'сосок', 'елд', 'могил', 'петух', 'петуш', 'нига', 'хули', 'ебл', 'ебн', 'срал', 'сран',
  'понос', 'серун', 'шиз', 'даун', 'сра', 'сру', 'заср', 'засер', 'обоср', 'ссан', 'ссал', 'анал', 'вагин', 'лесб', 'секс',
  'потаск', 'нарик', 'олух', 'вши', 'свин', 'скот', 'сопл', 'харк', 'негр', 'нищеб', 'дуро', 'дури', 'дурн', 'падл',
  // Mild real words a reader would smile at.
  'коров', 'собак', 'баран', 'пузо',
];

/** Real names and words that a careless build of these strings spells (found by a dictionary check). */
const REAL = [
  'николаич', 'киреич', 'кокаин', 'героин', 'кодеин', 'хусаин', 'бедуин', 'бабуин', 'монашеский', 'дерево', 'лениво',
  'домику', 'латуни', 'каолин', 'легион', 'метеор', 'копеек', 'маниок',
];
/** Ends of a changed surname that real surnames and words have: «-ев», «-ек», «-ской», «-скай», «-скуй», «-сший», «-нн», «-ион». */
const REAL_END = ['ев', 'ек', 'ской', 'скай', 'скуй', 'сший', 'нн', 'ион'];

const PAIR_WORDS: Readonly<Record<number, string>> = { 1: 'пара', 2: 'пары', 3: 'пары', 4: 'пары', 5: 'пар', 6: 'пар' };
const PAIR: Noun = { one: 'пара', few: 'пары', many: 'пар' };

// ---------------------------------------------------------------------------------------------------------------
// Reading a task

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

/** A cheap check for `conditions` (they run some 5000 times a pattern). */
function need(ok: boolean, what: () => string): asserts ok {
  if (!ok) throw new Error(what());
}

/** The pairs as params hold them: left0, right0, left1, … while they last. */
function pairsOf(p: Params): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; `left${String(i)}` in p; i++) out.push([str(p, `left${String(i)}`), str(p, `right${String(i)}`)]);
  return out;
}

/** The reference (G2): how many pairs are equal character for character. */
const sameCount = (p: Params): number => pairsOf(p).filter(([l, r]) => l === r).length;

type Found = { change: 'replace'; from: string; to: string; at: number } | { change: 'swap'; at: number } | { change: 'initial'; which: 0 | 1 };

/** Where two strings of one length differ: one place, or two neighbours swapped; anything else is an error. */
function onePlace(l: string, r: string, what: string): Found {
  need(l.length === r.length, () => `${what}: «${l}» and «${r}» differ in length`);
  const at = Array.from({ length: l.length }, (_, i) => i).filter((i) => l.charAt(i) !== r.charAt(i));
  const [i, j] = at as [number, number | undefined];
  if (at.length === 1) return { change: 'replace', from: l.charAt(i), to: r.charAt(i), at: i };
  const swapped = at.length === 2 && j === i + 1 && l.charAt(i) === r.charAt(j) && l.charAt(j) === r.charAt(i);
  need(swapped, () => `${what}: «${l}» and «${r}» differ in more than one place`);
  return { change: 'swap', at: i };
}

interface Name {
  surname: string;
  initials: readonly [string, string];
}

function nameOf(cell: string): Name {
  const m = CELL_NAME.exec(cell);
  need(m !== null, () => `«${cell}» is not «Фамилия И. О.» with two consonant initials, in Cyrillic letters`);
  return { surname: m[1] as string, initials: [m[2] as string, m[3] as string] };
}

/** The difference of an unequal pair of d_names: in the surname or in one initial, never both. */
function nameDifference(l: string, r: string): Found {
  const [a, b] = [nameOf(l), nameOf(r)];
  if (a.surname !== b.surname) {
    need(a.initials.join() === b.initials.join(), () => `«${l}» and «${r}» differ in the surname and in the initials`);
    return onePlace(a.surname, b.surname, 'the surnames');
  }
  const [x, y] = [a.initials[0] !== b.initials[0], a.initials[1] !== b.initials[1]];
  need(x !== y, () => `«${l}» and «${r}» differ in both initials`);
  return { change: 'initial', which: x ? 0 : 1 };
}

const differenceOf = (id: TaskPatternId, l: string, r: string): Found => (id === 'd_numbers' ? onePlace(l, r, 'the numbers') : nameDifference(l, r));

/** Which change of the table a found difference is (a similar replacement is also «any other»). */
function changesOf(id: TaskPatternId, f: Found): Change[] {
  if (f.change !== 'replace') return [f.change];
  const list = id === 'd_numbers' ? SIMILAR_DIGITS : SIMILAR_LETTERS;
  return similar(list, f.from.toLowerCase(), f.to.toLowerCase()) ? ['any', 'similar'] : ['any'];
}

/** The words of the solution for a difference (spec §2.12, Step 3 of the brief). */
function wordsOf(id: TaskPatternId, f: Found): string {
  if (f.change === 'initial') return 'другой инициал';
  if (f.change === 'swap') return id === 'd_numbers' ? 'переставлены соседние цифры' : 'переставлены соседние буквы';
  return id === 'd_numbers' ? `цифра ${f.from} заменена на ${f.to}` : `буква «${f.from}» заменена на «${f.to}»`;
}

/** The solution by the template of §2.12: at most two lines on unequal pairs, «…и ещё {m} {пары}», the answer line. */
function solutionOf(id: TaskPatternId, pairs: readonly [string, string][]): string[] {
  const differ = pairs.flatMap(([l, r], i) => (l === r ? [] : [`Пара ${String(i + 1)}: ${l} и ${r} — ${wordsOf(id, differenceOf(id, l, r))}`]));
  const k = pairs.length - differ.length;
  const answer = `Ответ: ${String(k)}.`;
  const [first, second] = differ;
  if (first === undefined) return ['Все пары одинаковы.', answer];
  if (second === undefined) return [`${first}.`, answer];
  const m = differ.length - 2;
  return [`${first}.`, m === 0 ? `${second}.` : `${second}… и ещё ${String(m)} ${PAIR_WORDS[m] as string}.`, answer];
}

/** The surname as syllables of SYLLABLES and an ending; null when it is not one. */
function partsOf(surname: string): { syllables: string[]; ending: string } | null {
  const lower = surname.toLowerCase();
  for (const ending of ENDINGS) {
    if (!lower.endsWith(ending)) continue;
    const stem = lower.slice(0, lower.length - ending.length);
    const syllables = stem.match(/../g) ?? [];
    if (stem.length % 2 === 0 && syllables.length >= 2 && syllables.length <= 3 && syllables.every((s) => SYLLABLES.includes(s))) return { syllables, ending };
  }
  return null;
}

/**
 * A change of a surname keeps clear of real surnames and words: a swap never takes the capital letter, the last
 * syllable's vowel or the ending; the letter before the ending stays a vowel that may stand there; no end of REAL_END
 * appears.
 */
function seamKept(l: string, r: string, f: Found): void {
  if (f.change === 'initial') return;
  const parts = partsOf(nameOf(l).surname);
  need(parts !== null, () => `«${l}»: not made of syllables and an ending`);
  const stem = 2 * parts.syllables.length;
  const right = nameOf(r).surname.toLowerCase();
  if (f.change === 'swap') need(f.at >= 1 && f.at <= stem - 3, () => `«${l}» → «${r}»: a swap at ${String(f.at)}: the capital letter, the last syllable's vowel or the ending`);
  const vowel = right.charAt(stem - 1);
  const ending = parts.ending;
  const fits = VOWEL.test(vowel) && vowel !== ending.charAt(0) && (!['енко', 'ич', 'ин'].includes(ending) || 'оу'.includes(vowel)) && (ending !== 'ский' || vowel !== 'е');
  need(fits, () => `«${l}» → «${r}»: «${vowel}» before «-${ending}»`);
  const end = REAL_END.find((e) => right.endsWith(e));
  need(end === undefined, () => `«${r}» ends in «-${String(end)}»`);
}

// ---------------------------------------------------------------------------------------------------------------
// The conditions (G3, G5)

function conditions(id: 'd_numbers' | 'd_names') {
  return (item: TaskItem): void => {
    const { prompt, answer, params: p } = item;
    const stage = num(p, 'stage');
    const row = ROWS[id][stage];
    need(row !== undefined, () => `no stage ${String(stage)}`);
    need(prompt.kind === 'pairs', () => `a ${prompt.kind} prompt`);
    need(prompt.stem === STEMS[id], () => `the stem «${prompt.stem}»`);
    const pairs = pairsOf(p);
    need(pairs.length === row.pairs, () => `${String(pairs.length)} pairs, the table says ${String(row.pairs)}`);
    need(JSON.stringify(prompt.rows) === JSON.stringify(pairs), () => 'the rows are not the pairs of params');
    need(Object.keys(p).length === 2 + 2 * row.pairs, () => `params beyond kind, stage and the pairs: ${Object.keys(p).join(', ')}`);
    need(answer.kind === 'number' && answer.unitLabel === null && answer.value.d === 1, () => 'not a whole number without a unit');
    // G5: one string never stands in two pairs; in d_names not even one surname.
    const seen = new Map<string, number>();
    pairs.forEach((pair, i) => {
      const keys = id === 'd_names' ? pair.flatMap((c) => [c, nameOf(c).surname]) : pair;
      for (const key of new Set(keys)) {
        need(!seen.has(key) || seen.get(key) === i, () => `«${key}» stands in pairs ${String((seen.get(key) ?? 0) + 1)} and ${String(i + 1)}`);
        seen.set(key, i);
      }
    });
    for (const [l, r] of pairs) {
      for (const cell of [l, r]) {
        if (id === 'd_numbers') {
          need(CELL_NUMBER.test(cell), () => `«${cell}» is not a number without a leading zero`);
          const [lo, hi] = row.digits as readonly [number, number];
          need(cell.length >= lo && cell.length <= hi, () => `«${cell}» has ${String(cell.length)} digits, not ${String(lo)}–${String(hi)}`);
        } else {
          nameOf(cell);
        }
        const lower = cell.toLowerCase();
        const rude = [...RUDE, ...REAL].find((root) => lower.includes(root));
        need(rude === undefined, () => `«${cell}» holds «${String(rude)}»`);
      }
      if (l === r) continue;
      const found = differenceOf(id, l, r);
      const allowed = changesOf(id, found).filter((c) => row.changes.includes(c));
      need(allowed.length > 0, () => `«${l}» and «${r}»: a ${changesOf(id, found).join(' or ')} change at stage ${String(stage)} (${row.changes.join(', ')})`);
      if (id === 'd_names') seamKept(l, r, found);
    }
    // The left string is the one made from the table; the right one is it again or it with one change.
    if (id === 'd_names') for (const [l] of pairs) need(partsOf(nameOf(l).surname) !== null, () => `«${l}»: the surname is not 2–3 syllables of SYLLABLES and an ending of §2.12`);
    const k = sameCount(p);
    need(answer.value.n === k, () => `${String(k)} equal pairs, the answer is ${String(answer.value.n)}`);
    const want = solutionOf(id, pairs);
    need(JSON.stringify(item.solution) === JSON.stringify(want), () => `the solution ${JSON.stringify(item.solution)} is not ${JSON.stringify(want)}`);
  };
}

/** The difference kinds of the unequal pairs of a task, with the stage. */
function kindsIn(id: TaskPatternId, item: TaskItem): Found[] {
  return pairsOf(item.params).flatMap(([l, r]) => (l === r ? [] : [differenceOf(id, l, r)]));
}

const atStage = (item: TaskItem, stage: number): boolean => item.params['stage'] === stage;
const someChange = (id: TaskPatternId, stage: number, test: (f: Found) => boolean) => (item: TaskItem): boolean => atStage(item, stage) && kindsIn(id, item).some(test);
const isReplace = (f: Found): boolean => f.change === 'replace';
const isSimilar = (list: readonly string[]) => (f: Found): boolean => f.change === 'replace' && similar(list, f.from.toLowerCase(), f.to.toLowerCase());
const answerIs = (n: (item: TaskItem) => number) => (item: TaskItem): boolean => item.answer.kind === 'number' && item.answer.value.n === n(item);
const cellsOf = (item: TaskItem): string[] => pairsOf(item.params).flat();

// ---------------------------------------------------------------------------------------------------------------

const COMMON = {
  solutionLines: [2, 3] as const,
  // «…и ещё 2 пары», «…и ещё 5 пар».
  nouns: [PAIR],
  // Every pair may differ: the answer 0 (§2.12, 5 % of the tasks).
  answerRule: { min: 'zero' as const },
};

const NUMBERS: PatternChecks = {
  ...COMMON,
  reference: { numbers: (p) => frac(sameCount(p)) },
  stages: NUMBER_ROWS.map((r, stage) => ({ stage, target: r.d })),
  conditions: conditions('d_numbers'),
  difficulty: (p) => (NUMBER_ROWS[num(p, 'stage')] as Row).d,
  limitMs: (p) => (NUMBER_ROWS[num(p, 'stage')] as Row).t,
  mustSee: {
    'stage 0: four digits': (it) => atStage(it, 0) && cellsOf(it).some((c) => c.length === 4),
    'stage 0: five digits': (it) => atStage(it, 0) && cellsOf(it).some((c) => c.length === 5),
    'stage 1: five digits': (it) => atStage(it, 1) && cellsOf(it).some((c) => c.length === 5),
    'stage 1: seven digits': (it) => atStage(it, 1) && cellsOf(it).some((c) => c.length === 7),
    'stage 2: seven digits': (it) => atStage(it, 2) && cellsOf(it).some((c) => c.length === 7),
    'stage 2: nine digits': (it) => atStage(it, 2) && cellsOf(it).some((c) => c.length === 9),
    'stage 3: seven digits': (it) => atStage(it, 3) && cellsOf(it).some((c) => c.length === 7),
    'stage 3: nine digits': (it) => atStage(it, 3) && cellsOf(it).some((c) => c.length === 9),
    'stage 4: eight digits': (it) => atStage(it, 4) && cellsOf(it).some((c) => c.length === 8),
    'stage 4: ten digits': (it) => atStage(it, 4) && cellsOf(it).some((c) => c.length === 10),
    'stage 0: the first digit replaced': someChange('d_numbers', 0, (f) => f.change === 'replace' && f.at === 0),
    'stage 2: the last digit replaced': (it) => atStage(it, 2) && pairsOf(it.params).some(([l, r]) => l !== r && l.slice(0, -1) === r.slice(0, -1)),
    'stage 3: a swap': someChange('d_numbers', 3, (f) => f.change === 'swap'),
    'stage 3: a similar digit': someChange('d_numbers', 3, isSimilar(SIMILAR_DIGITS)),
    'stage 4: a swap of the first two digits': someChange('d_numbers', 4, (f) => f.change === 'swap' && f.at === 0),
    'stage 4: 8 replaced by 0': someChange('d_numbers', 4, (f) => f.change === 'replace' && f.from === '8' && f.to === '0'),
    'stage 4: 6 replaced by 5': someChange('d_numbers', 4, (f) => f.change === 'replace' && f.from === '6' && f.to === '5'),
    'all pairs equal': answerIs((it) => pairsOf(it.params).length),
    'no pair equal': answerIs(() => 0),
  },
};

const NAMES: PatternChecks = {
  ...COMMON,
  reference: { names: (p) => frac(sameCount(p)) },
  stages: NAME_ROWS.map((r, stage) => ({ stage, target: r.d })),
  conditions: conditions('d_names'),
  difficulty: (p) => (NAME_ROWS[num(p, 'stage')] as Row).d,
  limitMs: (p) => (NAME_ROWS[num(p, 'stage')] as Row).t,
  mustSee: {
    ...Object.fromEntries(ENDINGS.map((e) => [`the ending -${e}`, (it: TaskItem) => cellsOf(it).some((c) => nameOf(c).surname.endsWith(e))])),
    'a surname of two syllables': (it) => cellsOf(it).some((c) => partsOf(nameOf(c).surname)?.syllables.length === 2),
    'a surname of three syllables': (it) => cellsOf(it).some((c) => partsOf(nameOf(c).surname)?.syllables.length === 3),
    'stage 0: the first letter replaced': someChange('d_names', 0, (f) => f.change === 'replace' && f.at === 0),
    'stage 1: a letter of the ending replaced': (it) =>
      atStage(it, 1) &&
      pairsOf(it.params).some(([l, r]) => {
        if (l === r) return false;
        const f = nameDifference(l, r);
        const surname = nameOf(l).surname;
        return f.change === 'replace' && f.at >= surname.length - (partsOf(surname)?.ending.length ?? 0);
      }),
    'stage 2: a letter replaced': someChange('d_names', 2, isReplace),
    'stage 2: an initial changed': someChange('d_names', 2, (f) => f.change === 'initial'),
    'stage 3: a similar letter': someChange('d_names', 3, isSimilar(SIMILAR_LETTERS)),
    // The look-alikes «х» and «щ» stand in the left column too, not only where a change put them.
    'stage 3: «х» in a left surname': (it) => atStage(it, 3) && pairsOf(it.params).some(([l]) => nameOf(l).surname.toLowerCase().includes('х')),
    'stage 4: «щ» in a left surname': (it) => atStage(it, 4) && pairsOf(it.params).some(([l]) => nameOf(l).surname.toLowerCase().includes('щ')),
    'stage 3: a swap': someChange('d_names', 3, (f) => f.change === 'swap'),
    'stage 3: an initial changed': someChange('d_names', 3, (f) => f.change === 'initial'),
    'stage 4: the second initial changed': someChange('d_names', 4, (f) => f.change === 'initial' && f.which === 1),
    'stage 4: a similar capital letter': someChange('d_names', 4, (f) => f.change === 'replace' && f.at === 0 && isSimilar(SIMILAR_LETTERS)(f)),
    'all pairs equal': answerIs((it) => pairsOf(it.params).length),
    'no pair equal': answerIs(() => 0),
  },
};

describePattern('d_numbers', NUMBERS);
describePattern('d_names', NAMES);

// ---------------------------------------------------------------------------------------------------------------

describe('the definitions (§2.12, §2.13)', () => {
  it('carry the names and ranges of the spec, no lesson', () => {
    const names = Object.values(DEFS).map((d) => [d.id, d.exercise, d.title, d.tipName, d.advice, d.lesson, d.dMin, d.dMax, d.source]);
    expect(names).toEqual([
      ['d_numbers', 'details', 'сверка чисел', 'на сверку чисел', 'Сверяй по три-четыре цифры, а не число целиком.', null, 850, 1250, 'generator'],
      ['d_names', 'details', 'сверка фамилий', 'на сверку фамилий', 'Сверяй по слогам и отдельно проверь инициалы.', null, 900, 1300, 'generator'],
    ]);
  });
});

describe('SYLLABLES', () => {
  it('holds at least 30 different syllables «consonant + vowel» in lower case', () => {
    expect(SYLLABLES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(SYLLABLES).size).toBe(SYLLABLES.length);
    for (const s of SYLLABLES) {
      expect(s, s).toHaveLength(2);
      expect(CONSONANT.test(s.charAt(0)) && VOWEL.test(s.charAt(1)), s).toBe(true);
    }
  });
});

const SEEDS = Array.from({ length: 1000 }, (_, i) => i + 1);
const made = new Map<string, TaskItem[]>();
/** 1000 tasks at a target, made once for all the tests below. */
function tasksAt(id: TaskPatternId, target: number): TaskItem[] {
  const key = `${id}@${String(target)}`;
  const known = made.get(key);
  if (known !== undefined) return known;
  const tasks = SEEDS.map((seed) => generateTask(id, seed, target));
  made.set(key, tasks);
  return tasks;
}

describe('the surnames of d_names', () => {
  /** The left surnames of 1000 tasks per stage: the ones made from the table. */
  const lefts = (): string[] => NAME_ROWS.flatMap((r) => tasksAt('d_names', r.d)).flatMap((t) => pairsOf(t.params).map(([l]) => nameOf(l).surname));

  it('never double a vowel where the ending starts («-оов», «-иин», «-еенко»)', () => {
    const doubled = lefts().filter((s) => {
      const parts = partsOf(s);
      return parts !== null && (parts.syllables.at(-1) as string).charAt(1) === parts.ending.charAt(0);
    });
    expect(doubled).toEqual([]);
  });

  it('put «-енко», «-ич» and «-ин» only after «о» or «у», «-ский» never after «е» (real names and words: «Николаич», «Хусаин», «кокаин», «монашеский»)', () => {
    const all = lefts();
    const before = (ending: string): string[] => [...new Set(all.filter((s) => partsOf(s)?.ending === ending).map((s) => s.charAt(s.length - ending.length - 1)))].sort();
    expect(before('енко')).toEqual(['о', 'у']);
    expect(before('ич')).toEqual(['о', 'у']);
    expect(before('ин')).toEqual(['о', 'у']);
    expect(before('ский')).toEqual(['а', 'и', 'о', 'у']);
    expect(before('ов')).toEqual(['а', 'е', 'и', 'у']);
    expect(before('ук')).toEqual(['а', 'е', 'и', 'о']);
  });

  it('use every syllable, have no syllable twice in one surname', () => {
    const parts = lefts().map((s) => partsOf(s)?.syllables ?? []);
    expect(new Set(parts.flat()).size).toBe(SYLLABLES.length);
    expect(parts.filter((p) => new Set(p).size !== p.length)).toEqual([]);
  });
});

describe('the stop list on every left surname (exhaustive)', () => {
  /** Which ending may follow the last vowel (§2.12 as narrowed): written here apart from the generator. */
  const fits = (vowel: string, ending: string): boolean =>
    vowel !== ending.charAt(0) && (!['енко', 'ич', 'ин'].includes(ending) || vowel === 'о' || vowel === 'у') && (ending !== 'ский' || vowel !== 'е');
  const ROOTS = new RegExp([...RUDE, ...REAL].join('|'));

  it('blocks every surname the rules can make (2–3 different syllables and a fitting ending) that holds a rude root or a known real word', () => {
    let total = 0;
    let rude = 0;
    const missed: string[] = [];
    const endings = (stem: string): void => {
      const vowel = stem.charAt(stem.length - 1);
      for (const ending of ENDINGS) {
        if (!fits(vowel, ending)) continue;
        total += 1;
        const surname = stem + ending;
        if (!ROOTS.test(surname)) continue;
        rude += 1;
        if (!blocked(`${surname.charAt(0).toUpperCase()}${surname.slice(1)} Б. В.`)) missed.push(surname);
      }
    };
    for (const a of SYLLABLES) {
      for (const b of SYLLABLES) {
        if (b === a) continue;
        endings(a + b);
        for (const c of SYLLABLES) if (c !== a && c !== b) endings(a + b + c);
      }
    }
    expect(missed.join(" ")).toBe("");
    // 53 syllables: 53 · 52 two-syllable and 53 · 52 · 51 three-syllable stems, each with the endings its vowel takes.
    expect(total).toBe(505_648);
    expect(rude / total).toBeLessThan(0.05);
  });

  it('blocks the hashed roots of the surnames of real persons: the test strings are built from pieces', () => {
    // The roots stand nowhere in the repository as words; their pieces are joined only here, at run time.
    const roots = [['ле', 'н', 'ин'], ['пу', 'т', 'ин'], ['ба', 'то', 'ин']].map((pieces) => pieces.join(''));
    for (const root of roots) {
      const cap = root.charAt(0).toUpperCase() + root.slice(1);
      expect(blocked(`${cap}ук Т. Р.`), `a root of ${String(root.length)} letters`).toBe(true);
      expect(blocked(`Ма${root}ов Т. Р.`), `a root of ${String(root.length)} letters`).toBe(true);
      expect(blocked(`Ло${root.slice(0, -1)}ов Т. Р.`), `a root of ${String(root.length)} letters`).toBe(false);
    }
    expect(blocked('Калоин Т. Р.')).toBe(false);
    expect(blocked('Шутуенко Т. З.')).toBe(false);
  });

  it('blocks the hashed two place names and the first name the joins spell, as before; the source holds none of them (L-R45, U-R52)', () => {
    // The same pieces-at-run-time rule as the surnames: the words stand nowhere in the repository.
    const words = [['те', 'ту', 'ан'], ['ма', 'на', 'ус'], ['та', 'де', 'уш']].map((pieces) => pieces.join(''));
    const source = readFileSync(new URL('./pairs.ts', import.meta.url), 'utf8');
    for (const word of words) {
      const cap = word.charAt(0).toUpperCase() + word.slice(1);
      expect(blocked(`${cap} Т. Р.`), `a word of ${String(word.length)} letters`).toBe(true);
      expect(blocked(`Ло${word}ий Т. Р.`), `a word of ${String(word.length)} letters`).toBe(true);
      expect(blocked(`Ло${word.slice(0, -1)}ов Т. Р.`), `a word of ${String(word.length)} letters`).toBe(false);
      expect(source.includes(word), `a word of ${String(word.length)} letters in pairs.ts`).toBe(false);
    }
  });
});

describe('the answers (§2.12: k from 1 to N − 1, 0 and N with 5 % each)', () => {
  for (const id of ['d_numbers', 'd_names'] as const) {
    ROWS[id].forEach((row, stage) => {
      it(`${id}, stage ${String(stage)}: every k from 0 to ${String(row.pairs)}; 0 and ${String(row.pairs)} each in 2–9 % of 1000 tasks`, () => {
        const answers = tasksAt(id, row.d).map((t) => (t.answer.kind === 'number' ? t.answer.value.n : -1));
        expect(new Set(answers)).toEqual(new Set(Array.from({ length: row.pairs + 1 }, (_, k) => k)));
        for (const k of [0, row.pairs]) {
          const share = answers.filter((a) => a === k).length / answers.length;
          expect(share, `k = ${String(k)}`).toBeGreaterThanOrEqual(0.02);
          expect(share, `k = ${String(k)}`).toBeLessThanOrEqual(0.09);
        }
      });

      if (row.changes.length > 1) {
        it(`${id}, stage ${String(stage)}: each change of the table (${row.changes.join(', ')}) in at least a fifth of the unequal pairs`, () => {
          // A replacement is the stage's «similar» change where the table has one, its «any other» change otherwise.
          const replace: Change = row.changes.includes('similar') ? 'similar' : 'any';
          const found = tasksAt(id, row.d).flatMap((t) => kindsIn(id, t).map((f) => (f.change === 'replace' ? replace : f.change)));
          for (const change of row.changes) {
            const share = found.filter((c) => c === change).length / found.length;
            expect(share, change).toBeGreaterThanOrEqual(0.2);
          }
        });
      }
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------

describe('rejected, never repaired', () => {
  /** An rng that always takes the lowest number, the first element and the order as it is. */
  const lowest: Rng = { next: () => 0, int: (min) => min, pick: <T>(xs: readonly T[]): T => xs[0] as T, shuffle: <T>(xs: readonly T[]): T[] => [...xs] };
  const build = (id: 'd_numbers' | 'd_names', targetD: number) => DEFS[id].build(lowest, targetD);

  it('d_numbers: the same number in every pair («1000» and «2000» four times) is a rejected candidate', () => {
    expect(build('d_numbers', 850)).toBeNull();
  });

  it('d_names: the same record in every pair («Бабоин Б. Б.» four times) is a rejected candidate', () => {
    expect(build('d_names', 900)).toBeNull();
  });
});

type Pin = readonly [id: 'd_numbers' | 'd_names', seed: number, target: number, stage: number, rows: readonly (readonly [string, string])[], answer: number, solution: readonly string[]];

/** One task a stage with seed 1, and the other shapes of the solution: every line worked by hand. */
const PINS: readonly Pin[] = [
  [
    'd_numbers', 1, 850, 0,
    [['82561', '82541'], ['8549', '8540'], ['3984', '3904'], ['7128', '7128']],
    1,
    ['Пара 1: 82561 и 82541 — цифра 6 заменена на 4.', 'Пара 2: 8549 и 8540 — цифра 9 заменена на 0… и ещё 1 пара.', 'Ответ: 1.'],
  ],
  [
    'd_numbers', 1, 950, 1,
    [['3561753', '3581753'], ['990532', '990538'], ['147128', '117128'], ['445319', '445317'], ['74399', '74399']],
    1,
    ['Пара 1: 3561753 и 3581753 — цифра 6 заменена на 8.', 'Пара 2: 990532 и 990538 — цифра 2 заменена на 8… и ещё 2 пары.', 'Ответ: 1.'],
  ],
  [
    'd_numbers', 1, 1050, 2,
    [['6617533', '6617553'], ['905329846', '405329846'], ['3821063', '3825063'], ['9881743', '9881749'], ['90772557', '90772557'], ['320435398', '320435358']],
    1,
    ['Пара 1: 6617533 и 6617553 — цифра 3 заменена на 5.', 'Пара 2: 905329846 и 405329846 — цифра 9 заменена на 4… и ещё 3 пары.', 'Ответ: 1.'],
  ],
  [
    'd_numbers', 1, 1150, 3,
    [['6617563', '6617593'], ['153898460', '153398460'], ['210634538', '210634583'], ['8439959', '3439959'], ['5579822', '5579822'], ['45398758', '45398785']],
    1,
    ['Пара 1: 6617563 и 6617593 — цифра 6 заменена на 9.', 'Пара 2: 153898460 и 153398460 — цифра 8 заменена на 3… и ещё 3 пары.', 'Ответ: 1.'],
  ],
  [
    'd_numbers', 1, 1250, 4,
    [
      ['275338540', '275338548'], ['98760471', '97860471'], ['16345318', '16345381'], ['4399540772', '4399450772'],
      ['8220435698', '8220435998'], ['2677678233', '2677670233'], ['24550328', '24550328'], ['8349792876', '8849792876'],
    ],
    1,
    ['Пара 1: 275338540 и 275338548 — цифра 0 заменена на 8.', 'Пара 2: 98760471 и 97860471 — переставлены соседние цифры… и ещё 5 пар.', 'Ответ: 1.'],
  ],
  ['d_numbers', 5, 850, 0, [['19507', '19507'], ['6208', '6208'], ['74909', '74909'], ['6129', '6129']], 4, ['Все пары одинаковы.', 'Ответ: 4.']],
  ['d_numbers', 4, 850, 0, [['85387', '85387'], ['1645', '1645'], ['60346', '60346'], ['5450', '5454']], 3, ['Пара 4: 5450 и 5454 — цифра 0 заменена на 4.', 'Ответ: 3.']],
  [
    'd_numbers', 2, 850, 0,
    [['4855', '4855'], ['1140', '1146'], ['3441', '3141'], ['74965', '74965']],
    2,
    ['Пара 2: 1140 и 1146 — цифра 0 заменена на 6.', 'Пара 3: 3441 и 3141 — цифра 4 заменена на 1.', 'Ответ: 2.'],
  ],
  [
    'd_names', 1, 900, 0,
    [['Манеук Н. Т.', 'Манеуф Н. Т.'], ['Тукухоский Т. Х.', 'Тукухоскей Т. Х.'], ['Тидомиов К. Д.', 'Тидомиоф К. Д.'], ['Ротиук Г. Г.', 'Ротиук Г. Г.']],
    1,
    ['Пара 1: Манеук Н. Т. и Манеуф Н. Т. — буква «к» заменена на «ф».', 'Пара 2: Тукухоский Т. Х. и Тукухоскей Т. Х. — буква «и» заменена на «е»… и ещё 1 пара.', 'Ответ: 1.'],
  ],
  [
    'd_names', 1, 1000, 1,
    [['Шехомаский Т. Ч.', 'Шехомасдий Т. Ч.'], ['Сетаук Х. Ч.', 'Зетаук Х. Ч.'], ['Рикаский Д. Ш.', 'Рикаскей Д. Ш.'], ['Мовеов Ч. Ч.', 'Мовуов Ч. Ч.'], ['Тикаский Т. Ф.', 'Тикаский Т. Ф.']],
    1,
    ['Пара 1: Шехомаский Т. Ч. и Шехомасдий Т. Ч. — буква «к» заменена на «д».', 'Пара 2: Сетаук Х. Ч. и Зетаук Х. Ч. — буква «С» заменена на «З»… и ещё 2 пары.', 'Ответ: 1.'],
  ],
  [
    'd_names', 1, 1100, 2,
    [['Бунихаук Ч. Х.', 'Бунихаук Ж. Х.'], ['Салекуич Ч. Г.', 'Сасекуич Ч. Г.'], ['Рофаов Ш. Х.', 'Рофаив Ш. Х.'], ['Фатоук Ч. П.', 'Фапоук Ч. П.'], ['Бушесеук Ф. В.', 'Бушесеук Ф. В.'], ['Ношуов Г. З.', 'Сошуов Г. З.']],
    1,
    ['Пара 1: Бунихаук Ч. Х. и Бунихаук Ж. Х. — другой инициал.', 'Пара 2: Салекуич Ч. Г. и Сасекуич Ч. Г. — буква «л» заменена на «с»… и ещё 3 пары.', 'Ответ: 1.'],
  ],
  [
    'd_names', 1, 1200, 3,
    [['Бунихаук Ч. Х.', 'Бунихаук Ж. Х.'], ['Салекуич Ч. Г.', 'Солекуич Ч. Г.'], ['Рофаов Ш. Х.', 'Рофаав Ш. Х.'], ['Фатоук Ч. П.', 'Фагоук Ч. П.'], ['Бушесеук Ф. В.', 'Бушесеук Ф. В.'], ['Ношуов Г. З.', 'Ншоуов Г. З.']],
    1,
    ['Пара 1: Бунихаук Ч. Х. и Бунихаук Ж. Х. — другой инициал.', 'Пара 2: Салекуич Ч. Г. и Солекуич Ч. Г. — буква «а» заменена на «о»… и ещё 3 пары.', 'Ответ: 1.'],
  ],
  [
    'd_names', 1, 1300, 4,
    [
      ['Пазоич Г. М.', 'Пазонч Г. М.'], ['Мамениский В. З.', 'Момениский В. З.'], ['Шатиов Г. Ч.', 'Шатиов Г. Ч.'], ['Ротеук Л. З.', 'Ротеук Л. З.'],
      ['Сахаук М. Л.', 'Сохаук М. Л.'], ['Рутутиский М. К.', 'Руттуиский М. К.'], ['Марафаук Н. К.', 'Морафаук Н. К.'], ['Рукоич З. Ж.', 'Руконч З. Ж.'],
    ],
    2,
    ['Пара 1: Пазоич Г. М. и Пазонч Г. М. — буква «и» заменена на «н».', 'Пара 2: Мамениский В. З. и Момениский В. З. — буква «а» заменена на «о»… и ещё 4 пары.', 'Ответ: 2.'],
  ],
  ['d_names', 5, 900, 0, [['Ралоенко Т. З.', 'Ралоенко Т. З.'], ['Вадолуский Р. Ж.', 'Вадолуский Р. Ж.'], ['Сенедаук М. Л.', 'Сенедаук М. Л.'], ['Хонелоский З. Л.', 'Хонелоский З. Л.']], 4, ['Все пары одинаковы.', 'Ответ: 4.']],
  [
    'd_names', 4, 900, 0,
    [['Заговеук Д. Ш.', 'Заговеук Д. Ш.'], ['Банеук Ж. Д.', 'Банеук Ж. Д.'], ['Литолуенко Х. Т.', 'Литолуенко Х. Т.'], ['Вевовиов З. Л.', 'Вешовиов З. Л.']],
    3,
    ['Пара 4: Вевовиов З. Л. и Вешовиов З. Л. — буква «в» заменена на «ш».', 'Ответ: 3.'],
  ],
  [
    'd_names', 2, 900, 0,
    [['Недаов З. Х.', 'Недаов З. Х.'], ['Шалуов Ф. З.', 'Шалеов Ф. З.'], ['Лопеук Ж. З.', 'Лопеут Ж. З.'], ['Бошеов П. Ф.', 'Бошеов П. Ф.']],
    2,
    ['Пара 2: Шалуов Ф. З. и Шалеов Ф. З. — буква «у» заменена на «е».', 'Пара 3: Лопеук Ж. З. и Лопеут Ж. З. — буква «к» заменена на «т».', 'Ответ: 2.'],
  ],
];

describe('pinned examples: the pairs, the answer and every solution line', () => {
  it.each(PINS)('%s, seed %i at targetD %i (stage %i)', (id, seed, target, stage, rows, answer, solution) => {
    const task = generateTask(id, seed, target);
    expect(task.params['stage']).toBe(stage);
    expect(task.prompt).toEqual({ kind: 'pairs', stem: STEMS[id], rows });
    expect(task.answer).toMatchObject({ kind: 'number', value: { n: answer, d: 1 }, unitLabel: null });
    expect(task.solution).toEqual(solution);
  });

  it('pins every stage of both patterns', () => {
    const got = new Set(PINS.map(([id, , , stage]) => `${id}:${String(stage)}`));
    expect(got).toEqual(new Set([...NUMBER_ROWS.map((_, s) => `d_numbers:${String(s)}`), ...NAME_ROWS.map((_, s) => `d_names:${String(s)}`)]));
  });
});
