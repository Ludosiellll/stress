/**
 * «Внимание к деталям» (spec §2.12): pairs of long numbers (d_numbers) or of made-up surnames with initials (d_names) in
 * two columns; the answer is how many pairs are equal character for character. An unequal pair differs in exactly one
 * place, by a change its stage names; the left string is the one drawn, the right one is it again or it with the change.
 */
import { hashString, type Rng } from '../../engine/rng';
import { answerLine, numberAnswer } from '../tasks/draft';
import { rat } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, TaskDraft } from '../tasks/types';
import { count, type Noun } from '../tasks/words';

const PAIR: Noun = { one: 'пара', few: 'пары', many: 'пар' };

/** One pair: the left string, the right one (the left again, or it with one change) and the words for the change. */
interface Pair {
  left: string;
  right: string;
  /** null for an equal pair. */
  words: string | null;
}

interface Stage<C extends string> {
  d: number;
  pairs: number;
  limitMs: number;
  /** The changes the table names for an unequal pair; each unequal pair draws one, equally likely. */
  changes: readonly C[];
}

// ---------------------------------------------------------------------------------------------------------------
// Shared by both patterns: how many pairs are equal, the pairs, the solution

/** The number of equal pairs (§2.12): 0 and N with 5 % each, otherwise equally likely from 1 to N − 1. */
function equalCount(rng: Rng, n: number): number {
  const roll = rng.int(1, 20);
  if (roll === 1) return 0;
  if (roll === 2) return n;
  return rng.int(1, n - 1);
}

/** N pairs, k of them equal, at places drawn by the rng; `pair` makes one pair for its change (null: an equal pair). */
function drawPairs<C extends string>(rng: Rng, stage: Stage<C>, pair: (change: C | null, rng: Rng) => Pair): Pair[] {
  const k = equalCount(rng, stage.pairs);
  const equal = new Set(rng.shuffle(Array.from({ length: stage.pairs }, (_, i) => i)).slice(0, k));
  return Array.from({ length: stage.pairs }, (_, i) => pair(equal.has(i) ? null : rng.pick(stage.changes), rng));
}

/** One string never stands in two pairs (§2.12): no key of a pair (its strings; for names, its surnames too) in another. */
function apart(pairs: readonly Pair[], keys: (cell: string) => readonly string[]): boolean {
  const owner = new Map<string, number>();
  return pairs.every((p, i) =>
    [p.left, p.right].flatMap(keys).every((key) => {
      const was = owner.get(key);
      owner.set(key, i);
      return was === undefined || was === i;
    }),
  );
}

/**
 * The solution (§2.12): «Пара {i}: {левая} и {правая} — {отличие}.» for the first two unequal pairs at most, with «…и ещё
 * {m} {пары}.» after the second when more differ; «Все пары одинаковы.» when none does; the answer line last.
 */
function solutionLines(pairs: readonly Pair[], answer: AnswerSpec): string[] {
  const differ = pairs.flatMap((p, i) => (p.words === null ? [] : [`Пара ${String(i + 1)}: ${p.left} и ${p.right} — ${p.words}`]));
  const [first, second] = differ;
  if (first === undefined) return ['Все пары одинаковы.', answerLine(answer)];
  if (second === undefined) return [`${first}.`, answerLine(answer)];
  const more = differ.length - 2;
  return [`${first}.`, more === 0 ? `${second}.` : `${second}… и ещё ${count(more, PAIR)}.`, answerLine(answer)];
}

function draft(kind: 'numbers' | 'names', stage: number, row: Stage<string>, stem: string, pairs: readonly Pair[]): TaskDraft {
  const answer = numberAnswer(rat(pairs.filter((p) => p.words === null).length));
  const params: Record<string, number | string> = { kind, stage };
  pairs.forEach((p, i) => {
    params[`left${String(i)}`] = p.left;
    params[`right${String(i)}`] = p.right;
  });
  return {
    difficulty: row.d,
    prompt: { kind: 'pairs', stem, rows: pairs.map((p) => [p.left, p.right] as const) },
    answer,
    solution: solutionLines(pairs, answer),
    column: null,
    baseLimitMs: row.limitMs,
    params,
  };
}

const at = (s: string, i: number): string => s.charAt(i);
const replaced = (s: string, i: number, c: string): string => s.slice(0, i) + c + s.slice(i + 1);
const swapped = (s: string, i: number): string => s.slice(0, i) + at(s, i + 1) + at(s, i) + s.slice(i + 2);

// ---------------------------------------------------------------------------------------------------------------
// d_numbers

type NumberChange = 'any' | 'swap' | 'similar';

interface NumberStage extends Stage<NumberChange> {
  digits: readonly [number, number];
}

const NUMBER_STAGES: readonly NumberStage[] = [
  { d: 850, pairs: 4, digits: [4, 5], changes: ['any'], limitMs: 20_000 },
  { d: 950, pairs: 5, digits: [5, 7], changes: ['any'], limitMs: 25_000 },
  { d: 1050, pairs: 6, digits: [7, 9], changes: ['any'], limitMs: 25_000 },
  { d: 1150, pairs: 6, digits: [7, 9], changes: ['swap', 'similar'], limitMs: 25_000 },
  { d: 1250, pairs: 8, digits: [8, 10], changes: ['swap', 'similar'], limitMs: 30_000 },
];

const DIGITS: readonly string[] = '0123456789'.split('');
/** Look-alike digits (§2.12): 3↔8, 1↔7, 6↔9, 5↔6, 0↔8; 2 and 4 have none. */
const SIMILAR_DIGITS: Readonly<Record<string, readonly string[]>> = { '0': ['8'], '1': ['7'], '3': ['8'], '5': ['6'], '6': ['9', '5'], '7': ['1'], '8': ['3', '0'], '9': ['6'] };
const LOOK_ALIKE: readonly string[] = Object.keys(SIMILAR_DIGITS);

/** The digits that may stand at place i other than `from`: never a zero in front. */
const digitsFor = (options: readonly string[], i: number, from: string): string[] => options.filter((c) => c !== from && (i > 0 || c !== '0'));

/**
 * A pair of numbers for a change. The left number is drawn digit by digit, the first one not a zero; the digits the
 * change needs are drawn to fit it: a swap gets two different neighbours (never a zero brought to the front), a
 * similar replacement a digit that has a look-alike.
 */
function numberPair(stage: NumberStage, change: NumberChange | null, rng: Rng): Pair {
  const length = rng.int(stage.digits[0], stage.digits[1]);
  const digits = Array.from({ length }, (_, i) => String(rng.int(i === 0 ? 1 : 0, 9)));
  if (change === null) return { left: digits.join(''), right: digits.join(''), words: null };
  if (change === 'swap') {
    const i = rng.int(0, length - 2);
    digits[i + 1] = rng.pick(digitsFor(DIGITS, i, digits[i] as string));
    const left = digits.join('');
    return { left, right: swapped(left, i), words: 'переставлены соседние цифры' };
  }
  const i = rng.int(0, length - 1);
  if (change === 'similar') digits[i] = rng.pick(LOOK_ALIKE.filter((c) => i > 0 || c !== '0'));
  const from = digits[i] as string;
  const to = rng.pick(digitsFor(change === 'any' ? DIGITS : (SIMILAR_DIGITS[from] as readonly string[]), i, from));
  const left = digits.join('');
  return { left, right: replaced(left, i, to), words: `цифра ${from} заменена на ${to}` };
}

function numbersBuild(rng: Rng, targetD: number): TaskDraft | null {
  const stage = pickStage(NUMBER_STAGES, targetD, rng);
  const pairs = drawPairs(rng, stage, (change, r) => numberPair(stage, change, r));
  if (!apart(pairs, (cell) => [cell])) return null;
  return draft('numbers', NUMBER_STAGES.indexOf(stage), stage, 'В скольких парах числа совпадают полностью?', pairs);
}

// ---------------------------------------------------------------------------------------------------------------
// d_names

/**
 * The syllables of the made-up surnames (§2.12): «consonant + vowel». Left out on purpose: «пи», «су», «му», «ду», «по»,
 * «жо», «ху», «хе», «си», «би» — the syllables that start rude words or insults in two or three letters. «ха», «хо» and
 * «ща» are in so that the look-alikes «х» and «щ» stand in the left column too: otherwise a «х» or a «щ» in the right
 * column alone would give a difference away.
 */
export const SYLLABLES: readonly string[] = [
  'ба', 'бо', 'бу', 'ва', 'ве', 'ви', 'во', 'га', 'го', 'да', 'де', 'до', 'за', 'зо', 'ка', 'ки', 'ко', 'ку', 'ла', 'ле',
  'ли', 'ло', 'лу', 'ма', 'ме', 'ми', 'мо', 'на', 'не', 'ни', 'но', 'па', 'пе', 'ра', 'ре', 'ри', 'ро', 'ру', 'са', 'се',
  'со', 'та', 'те', 'ти', 'то', 'ту', 'фа', 'ха', 'хо', 'ша', 'ше', 'шу', 'ща',
];

const ENDINGS: readonly string[] = ['ов', 'ин', 'ский', 'енко', 'ич', 'ук'];

/**
 * Whether an ending may follow the last syllable's vowel. Never the same vowel twice («-оов», «-иин», «-еенко» read as a
 * doubled letter); «-енко», «-ич» and «-ин» only after «о» and «у», «-ский» never after «е»: after the other vowels
 * they spell real surnames («-аенко», «-иенко»), patronymics («Николаич», «Киреич»), names («Хусаин») and words
 * («кокаин», «кодеин», «монашеский»).
 */
function endingFits(vowel: string, ending: string): boolean {
  if (vowel === at(ending, 0)) return false;
  if (ending === 'енко' || ending === 'ич' || ending === 'ин') return vowel === 'о' || vowel === 'у';
  return vowel !== 'е' || ending !== 'ский';
}

/**
 * Rude and insulting roots, and real words and names, that no cell may hold on either side (a change can make one): a
 * task with one is rejected. The syllables above keep most rude roots out; the words are what a dictionary check of
 * every surname the syllables and endings make, and of a million unequal pairs, still found.
 */
const STOP: readonly string[] = [
  'хуй', 'хуе', 'хуи', 'хуя', 'хую', 'пизд', 'пезд', 'ебан', 'ебат', 'ебал', 'ебу', 'бля', 'муд', 'жоп', 'сук', 'суч',
  'срак', 'срат', 'говн', 'дерьм', 'залуп', 'манд', 'пидо', 'пидр', 'педер', 'педо', 'шлюх', 'шалав', 'гандон', 'дроч',
  'перд', 'ссат', 'хер', 'лох', 'лошар', 'чмо', 'дура', 'дуре', 'урод', 'дебил', 'идиот', 'козел', 'козл', 'тупо',
  'тупиц', 'гомо', 'гомик', 'фаш', 'кака', 'попа', 'сосу', 'соси', 'сосал', 'лизал', 'пенис', 'минет', 'лобок', 'пук',
  'сатан', 'маниак', 'хохол', 'хохл', 'хам', 'хабал', 'хахал', 'хапуг', 'холоп', 'хулиг', 'щенок', 'нигер', 'педик', 'фак',
  'калек', 'нахал', 'гад', 'осел', 'сосок', 'елд', 'могил', 'петух', 'петуш', 'нига', 'хули', 'ебл', 'ебн', 'срал', 'сран',
  'понос', 'серун', 'шиз', 'даун', 'сра', 'сру', 'заср', 'засер', 'обоср', 'ссан', 'ссал', 'анал', 'вагин', 'лесб', 'секс',
  'потаск', 'нарик', 'олух', 'вши', 'свин', 'скот', 'сопл', 'харк', 'негр', 'нищеб', 'дуро', 'дури', 'дурн', 'падл',
  // Mild real words a reader would smile at, and words that stand whole at the start of a surname («Деревоский»).
  'коров', 'собак', 'баран', 'пузо', 'дерев', 'домик', 'латун', 'ленив',
  // Spelled by the joins: «Героин», «Воин», «Бедуин», «Бабуин», «Паук», «вируский», word forms «забоин», «замоин», «водомоин».
  'героин', 'воин', 'бедуин', 'бабуин', 'паук', 'вируск', 'забоин', 'моин',
  // Spelled by one change; «затаить», «надоить», «некоим» are one change away from «Затаин», «Надоин», «Некоин».
  'метеор', 'кириак', 'затаи', 'надои', 'неко', 'велиор', 'мовиол', 'маниок', 'мохаук', 'багауд', 'кубоид',
  'сагуин', 'седоус', 'галиот', 'голоух', 'нотариус', 'мозаик', 'канаус', 'волоок', 'заруи', 'галиул', 'закиул',
  'линоид', 'неломк', 'параскей',
];
const STOP_RE = new RegExp(STOP.join('|'));

/**
 * Корни фамилий реальных людей, одно имя и названия двух городов — в виде хешей: имён людей и мест в репозитории нет.
 * Three roots the joins spell are the surnames of real persons, and one change spells a first name and two place names
 * (L-R45, U-R52); the stop check hashes every substring of a cell of their lengths with hashString (FNV-1a, 32 bits, the
 * engine's hash of every seed) and compares it with these values.
 */
const PERSON_HASHES: ReadonlyMap<number, ReadonlySet<number>> = new Map([
  [5, new Set([0x5a1d3b0f, 0x42dba818])],
  [6, new Set([0xe8c39d0b, 0x1fab5ef0, 0x58815324, 0xfc18ba1f])],
]);

/** Whether a cell holds a root of the stop list or a hashed root of a real person's surname: a task with it is rejected. */
export function blocked(cell: string): boolean {
  const lower = cell.toLowerCase();
  if (STOP_RE.test(lower)) return true;
  return [...PERSON_HASHES].some(([length, hashes]) =>
    Array.from({ length: Math.max(0, lower.length - length + 1) }, (_, i) => lower.slice(i, i + length)).some((part) => hashes.has(hashString(part))),
  );
}

/** A vowel of a surname is replaced by another vowel, a consonant by another consonant (stages 0–2). */
const VOWELS: readonly string[] = 'аоуие'.split('');
const CONSONANTS: readonly string[] = 'бвгдзклмнпрстфш'.split('');
/** The consonant letters of the initials. */
const INITIALS: readonly string[] = 'БВГДЖЗКЛМНПРСТФХЧШ'.split('');
/** Look-alike letters (§2.12): о↔а, и↔н, ш↔щ, л↔п, т↔г, с↔е, к↔х. */
const SIMILAR_LETTERS: Readonly<Record<string, readonly string[]>> = {
  о: ['а'], а: ['о'], и: ['н'], н: ['и'], ш: ['щ'], щ: ['ш'], л: ['п'], п: ['л'], т: ['г'], г: ['т'], с: ['е'], е: ['с'], к: ['х'], х: ['к'],
};

type NameChange = 'any' | 'similar' | 'swap' | 'initial';

const NAME_STAGES: readonly Stage<NameChange>[] = [
  { d: 900, pairs: 4, changes: ['any'], limitMs: 20_000 },
  { d: 1000, pairs: 5, changes: ['any'], limitMs: 25_000 },
  { d: 1100, pairs: 6, changes: ['any', 'initial'], limitMs: 25_000 },
  { d: 1200, pairs: 6, changes: ['similar', 'swap', 'initial'], limitMs: 30_000 },
  { d: 1300, pairs: 8, changes: ['similar', 'swap', 'initial'], limitMs: 30_000 },
];

interface Name {
  surname: string;
  /** The letters of the syllables: the ending starts here. */
  stem: number;
  initials: string;
}

/** «Фамилия И. О.»: two or three different syllables, an ending that fits the last vowel, two consonant initials. */
function drawName(rng: Rng): Name {
  const syllables = rng.shuffle(SYLLABLES).slice(0, rng.int(2, 3));
  const vowel = at(syllables.at(-1) as string, 1);
  const lower = syllables.join('') + rng.pick(ENDINGS.filter((e) => endingFits(vowel, e)));
  return { surname: at(lower, 0).toUpperCase() + lower.slice(1), stem: 2 * syllables.length, initials: ` ${rng.pick(INITIALS)}. ${rng.pick(INITIALS)}.` };
}

/**
 * Ends that a change would give a surname and that real surnames, names and words have: «-ев», «-ек», «-ской», «-скай»,
 * «-скуй», «-сший», «-нн», «-ион» (common surnames in «-аев», «-уев», «-ской», «-анн»; «копеек», «заласкай», «затоскуй»,
 * «зависший», «легион»).
 */
const REAL_END = /(?:е[вк]|ск[аоу]й|сший|нн|ион)$/;

/**
 * The letters that may replace the letter at place i of a surname, in its case: a look-alike (stages 3–4), else a
 * letter of its kind («й» of «-ский» has none). Like the endings, a change never spells a real surname or word: the
 * letter before the ending stays a vowel that fits the ending («-иов» → «-ннов» spells common surnames, «Кироич» →
 * «Киреич» a patronymic), and no surname takes one of the ends of REAL_END.
 */
function lettersFor(similar: boolean, { surname, stem }: Name, i: number): string[] {
  const from = at(surname, i).toLowerCase();
  const pool = similar ? (SIMILAR_LETTERS[from] ?? []) : VOWELS.includes(from) ? VOWELS : from === 'й' ? [] : CONSONANTS;
  const seam = (c: string): boolean => i !== stem - 1 || (VOWELS.includes(c) && endingFits(c, surname.slice(stem)));
  return pool.filter((c) => c !== from && seam(c) && !REAL_END.test(replaced(surname, i, c))).map((c) => (i === 0 ? c.toUpperCase() : c));
}

/**
 * A pair of records for a change. Every surname has a place for each change: a letter with a look-alike in each ending,
 * two neighbours for a swap. A swap never takes the capital letter, the last syllable's vowel or the ending: there it
 * spells real words («Калоин» → «Каолин», «Легоин» → «Легион», «Дереов» → «Дерево»). Letters alternate consonant and
 * vowel before the ending, so the two neighbours always differ.
 */
function namePair(change: NameChange | null, rng: Rng): Pair {
  const name = drawName(rng);
  const { surname, stem, initials } = name;
  const left = surname + initials;
  if (change === null) return { left, right: left, words: null };
  if (change === 'initial') {
    // « Т. Р.»: the initials stand at places 1 and 4.
    const i = rng.pick([1, 4]);
    return { left, right: surname + replaced(initials, i, rng.pick(INITIALS.filter((c) => c !== at(initials, i)))), words: 'другой инициал' };
  }
  if (change === 'swap') return { left, right: swapped(surname, rng.int(1, stem - 3)) + initials, words: 'переставлены соседние буквы' };
  const similar = change === 'similar';
  const places = Array.from({ length: surname.length }, (_, i) => i).filter((i) => lettersFor(similar, name, i).length > 0);
  const i = rng.pick(places);
  const to = rng.pick(lettersFor(similar, name, i));
  return { left, right: replaced(surname, i, to) + initials, words: `буква «${at(surname, i)}» заменена на «${to}»` };
}

const surnameOf = (cell: string): string => cell.slice(0, cell.indexOf(' '));

function namesBuild(rng: Rng, targetD: number): TaskDraft | null {
  const stage = pickStage(NAME_STAGES, targetD, rng);
  const pairs = drawPairs(rng, stage, namePair);
  if (!apart(pairs, (cell) => [cell, surnameOf(cell)])) return null;
  if (pairs.some((p) => blocked(p.left) || blocked(p.right))) return null;
  return draft('names', NAME_STAGES.indexOf(stage), stage, 'В скольких парах записи совпадают полностью?', pairs);
}

// ---------------------------------------------------------------------------------------------------------------

export const DEFS = {
  d_numbers: {
    id: 'd_numbers',
    exercise: 'details',
    title: 'сверка чисел',
    tipName: 'на сверку чисел',
    advice: 'Сверяй по три-четыре цифры, а не число целиком.',
    lesson: null,
    dMin: 850,
    dMax: 1250,
    source: 'generator',
    build: numbersBuild,
  },
  d_names: {
    id: 'd_names',
    exercise: 'details',
    title: 'сверка фамилий',
    tipName: 'на сверку фамилий',
    advice: 'Сверяй по слогам и отдельно проверь инициалы.',
    lesson: null,
    dMin: 900,
    dMax: 1300,
    source: 'generator',
    build: namesBuild,
  },
} satisfies Record<'d_numbers' | 'd_names', PatternDef>;
