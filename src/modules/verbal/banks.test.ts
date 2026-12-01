import { describe, expect, it } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { EXERCISE_D_RANGE } from '../../engine/logicPace';
import { composeSet } from '../../engine/logicSet';
import { createRng, deriveSeed } from '../../engine/rng';
import { SET_SIZE, type PatternId } from '../../engine/types';
import { buildMock } from '../mock/compose';
import { assembleSet } from '../tasks/assemble';
import { definitionOf, patternsOf } from '../tasks/registry';
import type { TaskItem } from '../tasks/types';
import type { AnalogyItem, AntonymItem, CuratedSyllogism, KnowledgeItem, OddWordItem, ProverbPairItem, ProverbTwoItem, WordOrderItem, WordPairItem } from './bankTypes';
import { lintBanks, minimumProblems, soundAlike } from './lint';
import { FULL_BANKS, activeBanks, type BankSet } from './source';

/** The small banks with one more record in one bank (or the bank replaced), linted; messages sorted. */
function lintAdded<K extends keyof BankSet>(bank: K, ...records: BankSet[K]): string[] {
  return lintBanks({ ...FIXTURE_BANKS, [bank]: [...FIXTURE_BANKS[bank], ...records] }).sort();
}
const sorted = (xs: readonly string[]): string[] => [...xs].sort();

const ANTONYM: AntonymItem = { id: 100, d: 1, word: 'громкий', options: ['шумный', 'тихий', 'яркий', 'мокрый', 'ровный'], key: 1, why: 'Громкий звук слышно издалека, тихий — едва.' };
const PAIR: WordPairItem = { id: 100, d: 1, a: 'путь', b: 'дорога', key: 'same', why: 'Оба слова о том, по чему идут или едут.' };
const ODD: OddWordItem = { id: 100, d: 1, options: ['апрель', 'май', 'июнь', 'июль', 'вторник'], key: 4, why: 'Четыре слова — месяцы, вторник — день недели.' };
const ANALOGY: AnalogyItem = { id: 100, d: 1, a: 'нос', b: 'лицо', c: 'палец', options: ['рука', 'ноготь', 'кольцо', 'перчатка', 'локоть'], key: 0, rel: 'part', why: 'Нос — часть лица, палец — часть руки.' };
const PROVERBS: ProverbPairItem = { id: 100, d: 1, a: 'Терпение и труд всё перетрут.', b: 'Кто много работает, тот многого добьётся.', key: 'same', why: 'Обе фразы хвалят упорный труд.' };
const TWO: ProverbTwoItem = {
  id: 100,
  d: 1,
  options: ['Береги нос в большой мороз.', 'Зимой без шапки замёрзнешь.', 'Рыба ищет где глубже.', 'Каков мастер, такова и работа.', 'Ум хорошо, а два лучше.'],
  key: [0, 1],
  why: 'Обе фразы советуют беречься от холода.',
};
const ORDER: WordOrderItem = { id: 100, d: 1, words: ['идёт', 'дождь', 'весь', 'день'], key: true, sentence: 'Дождь идёт весь день.', why: 'Получается: дождь идёт весь день.' };
const FACT: KnowledgeItem = { id: 100, d: 1, stem: 'Сколько часов в сутках?', options: ['12', '24', '36', '48'], key: 1, why: 'Сутки — это день и ночь, вместе 24 часа.' };
const SYLLOGISM: CuratedSyllogism = {
  id: 100,
  d: 1,
  premises: ['Башня А выше башни Б.', 'Башня Б выше башни В.'],
  conclusion: 'Башня А выше башни В.',
  key: 'true',
  why: 'По порядку выходит: А, Б, В.',
};

describe('lintBanks: the banks pass', () => {
  it('the full banks pass every lint', () => {
    expect(lintBanks(FULL_BANKS)).toEqual([]);
  });

  it('the small banks pass every lint', () => {
    expect(lintBanks(FIXTURE_BANKS)).toEqual([]);
  });

  it('the clean records the bad ones are made from pass too', () => {
    const set: BankSet = {
      antonyms: [ANTONYM],
      wordPairs: [PAIR],
      oddWords: [ODD],
      analogies: [ANALOGY],
      proverbPairs: [PROVERBS],
      proverbTwos: [TWO],
      wordOrder: [ORDER],
      knowledge: [FACT],
      syllogisms: [SYLLOGISM],
    };
    expect(lintBanks(set)).toEqual([]);
    for (const [bank, records] of Object.entries(set) as [keyof BankSet, BankSet[keyof BankSet]][]) {
      expect(lintBanks({ ...FIXTURE_BANKS, [bank]: [...FIXTURE_BANKS[bank], ...records] })).toEqual([]);
    }
  });
});

describe('FULL_BANKS: the banks of the release', () => {
  const NEVER = (): ReadonlyMap<number, string> => new Map();
  /** The ids of the bank records among the tasks (TaskItem.id is «kind:record»), in their order. */
  const recordsOf = (tasks: readonly TaskItem[]): string[] => tasks.filter((t) => definitionOf(t.pattern)?.source === 'bank').map((t) => t.id);

  it('are the banks the tasks read: nothing put the small banks in their place', () => {
    expect(activeBanks()).toBe(FULL_BANKS);
  });

  it('meet every minimum of §3.2', () => {
    expect(minimumProblems(FULL_BANKS)).toEqual([]);
  });

  it('give 200 tests of «Как на тесте» without a repeated record (§5.1)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const records = recordsOf(buildMock(seed, { lastShown: NEVER, flagged: [] }));
      expect(records.length).toBeGreaterThan(0);
      expect(new Set(records).size, `test ${String(seed)}`).toBe(records.length);
    }
  });

  it.each(['words', 'proverbs', 'inference'] as const)('give 100 sets of %s without a repeated record, targets over the whole range', (exercise) => {
    const patterns = patternsOf(exercise).map((d) => ({ id: d.id, dMin: d.dMin, dMax: d.dMax, lesson: d.lesson }));
    const stats = new Map<PatternId, { n: number; correct: number; sinceLast: number }>(patterns.map((m, k) => [m.id, { n: 6, correct: 3, sinceLast: k }]));
    const { min, max } = EXERCISE_D_RANGE[exercise];
    let withRecords = 0;
    for (let k = 0; k < 100; k++) {
      const rng = createRng(deriveSeed(k, 'full-banks:' + exercise));
      const structTarget = min + Math.round(((max - min) * k) / 99);
      const slots = composeSet({ size: SET_SIZE[exercise], structTarget, rng, patterns, stats, due: [], lessonsSeen: new Set() });
      const records = recordsOf(assembleSet(slots, { blockSeed: k, lastShown: NEVER, flagged: [] }));
      // A set has bank records once a bank kind is within reach, dMin ≤ structTarget + 50 (0.5.1, G3): the first ten
      // targets of «Логические выводы» (850–895) bring its generated kinds only (l_order, l_rel).
      const bankWithin = patterns.some((m) => definitionOf(m.id)?.source === 'bank' && m.dMin <= structTarget + 50);
      if (bankWithin) expect(records.length, `${exercise}, set ${String(k)}`).toBeGreaterThan(0);
      if (records.length > 0) withRecords++;
      expect(new Set(records).size, `${exercise}, set ${String(k)}`).toBe(records.length);
    }
    // The check is not empty: 90 sets and more of each exercise take bank records.
    expect(withRecords).toBeGreaterThanOrEqual(90);
  });
});

describe('FIXTURE_BANKS: the small banks', () => {
  const count = <T>(xs: readonly T[], ok: (x: T) => boolean): number => xs.filter(ok).length;

  it('hold 75 records: 8 or 9 a bank, every label in each bank', () => {
    const sizes = Object.fromEntries((Object.keys(FIXTURE_BANKS) as (keyof BankSet)[]).map((bank) => [bank, FIXTURE_BANKS[bank].length]));
    expect(sizes).toEqual({ antonyms: 8, wordPairs: 9, oddWords: 8, analogies: 8, proverbPairs: 9, proverbTwos: 8, wordOrder: 8, knowledge: 8, syllogisms: 9 });
    for (const records of Object.values(FIXTURE_BANKS) as (readonly { d: number }[])[]) expect(new Set(records.map((r) => r.d))).toEqual(new Set([1, 2, 3]));
  });

  it('spread the keys: three of each meaning and verdict, four «yes» and four «no», five questions of four options and three «yes / no»', () => {
    for (const k of ['same', 'opposite', 'neither'] as const) {
      expect(count(FIXTURE_BANKS.wordPairs, (r) => r.key === k)).toBe(3);
      expect(count(FIXTURE_BANKS.proverbPairs, (r) => r.key === k)).toBe(3);
    }
    for (const k of ['true', 'false', 'unknown'] as const) expect(count(FIXTURE_BANKS.syllogisms, (r) => r.key === k)).toBe(3);
    expect(count(FIXTURE_BANKS.wordOrder, (r) => r.key)).toBe(4);
    expect(count(FIXTURE_BANKS.knowledge, (r) => r.options.length === 4)).toBe(5);
    expect(count(FIXTURE_BANKS.knowledge, (r) => r.options.length === 2)).toBe(3);
  });

  it('cover a full «Как на тесте» without repeats (§5.1) and a set of words or proverbs (at most six of one pattern)', () => {
    // Mock places per bank: v_antonym 4, v_pair 6, v_odd 2, v_analogy 1, pr_pair 4, pr_two 2, l_wordorder 2,
    // k_fact 2 of four options and 1 «yes / no»; a set of 16 words or 12 proverbs takes a pattern at most 6 times.
    const atLeast = { antonyms: 6, wordPairs: 6, oddWords: 6, analogies: 6, proverbPairs: 6, proverbTwos: 6, wordOrder: 4, syllogisms: 4 } as const;
    for (const [bank, n] of Object.entries(atLeast) as [keyof typeof atLeast, number][]) expect(FIXTURE_BANKS[bank].length).toBeGreaterThanOrEqual(n);
    expect(count(FIXTURE_BANKS.knowledge, (r) => r.options.length === 4)).toBeGreaterThanOrEqual(2);
    expect(count(FIXTURE_BANKS.knowledge, (r) => r.options.length === 2)).toBeGreaterThanOrEqual(1);
  });
});

describe('lint 1: record numbers', () => {
  it('catches a repeated id', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, id: 1 })).toEqual(['антонимы №1 (линт 1): номер записи повторяется']);
  });

  it('catches an id that is not a positive integer', () => {
    expect(lintAdded('wordPairs', { ...PAIR, id: 0 }, { ...PAIR, id: 1.5, a: 'шум', b: 'гам' })).toEqual([
      'пары слов №0 (линт 1): номер записи — не положительное целое',
      'пары слов №1.5 (линт 1): номер записи — не положительное целое',
    ]);
  });
});

describe('lint 2: no repeats after lower case and «ё» → «е»', () => {
  it('a task word', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, word: 'мимолетный' })).toEqual(['антонимы №100 (линт 2): повтор слова «мимолетный»: см. запись №8']);
  });

  it('a pair in reverse order', () => {
    expect(lintAdded('wordPairs', { ...PAIR, a: 'доктор', b: 'Врач' })).toEqual(
      sorted(['пары слов №100 (линт 2): повтор пары «доктор — Врач»: см. запись №1', 'пары слов №100 (линт 4): слово «Врач»: только строчная кириллица и дефис']),
    );
    expect(lintAdded('wordPairs', { ...PAIR, a: 'доктор', b: 'врач' })).toEqual(['пары слов №100 (линт 2): повтор пары «доктор — врач»: см. запись №1']);
  });

  it('a set of options in another order', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, word: 'знойный', options: ['быстрый', 'сухой', 'тяжёлый', 'холодный', 'жаркий'], key: 3 })).toEqual([
      'антонимы №100 (линт 2): повтор набора вариантов: см. запись №1',
    ]);
    expect(lintAdded('oddWords', { ...ODD, options: ['капуста', 'картофель', 'яблоко', 'свекла', 'морковь'], key: 2 })).toEqual([
      'лишнее слово №100 (линт 2): повтор набора вариантов: см. запись №1',
    ]);
    expect(lintAdded('analogies', { ...ANALOGY, options: ['обложка', 'читатель', 'полка', 'книга', 'буква'], key: 3 })).toEqual([
      'аналогии №100 (линт 2): повтор набора вариантов: см. запись №1',
    ]);
  });

  it('an analogy task', () => {
    expect(lintAdded('analogies', { ...ANALOGY, a: 'спица', b: 'колесо', c: 'страница', options: ['абзац', 'книга', 'шкаф', 'автор', 'обложка'], key: 1 })).toEqual([
      'аналогии №100 (линт 2): повтор задания «спица — колесо, страница»: см. запись №1',
    ]);
  });

  it('a phrase: each phrase is used once in its bank (Р15)', () => {
    expect(lintAdded('proverbPairs', { ...PROVERBS, b: 'Тише едешь — дальше будешь.' })).toEqual([
      'пары пословиц №100 (линт 2): повтор фразы «Тише едешь — дальше будешь.»: см. запись №4',
    ]);
    expect(lintAdded('proverbTwos', { ...TWO, options: ['Береги нос в большой мороз.', 'Зимой без шапки замёрзнешь.', 'Рыба ищет где глубже.', 'Хлеб всему голова.', 'Ум хорошо, а два лучше.'] })).toEqual([
      'выбери две №100 (линт 2): повтор фразы «Хлеб всему голова.»: см. запись №3',
    ]);
  });

  it('a set of words, a question, the premises with the conclusion', () => {
    expect(lintAdded('wordOrder', { ...ORDER, words: ['кот', 'на', 'тёплом', 'подоконнике', 'спит'], sentence: 'Кот спит на тёплом подоконнике.' })).toEqual([
      'порядок слов №100 (линт 2): повтор набора слов: см. запись №1',
    ]);
    expect(lintAdded('knowledge', { ...FACT, stem: 'Сколько месяцев в году?' })).toEqual(['общие вопросы №100 (линт 2): повтор вопроса «Сколько месяцев в году?»: см. запись №1']);
    const [first] = FIXTURE_BANKS.syllogisms;
    if (first === undefined) throw new Error('no fixture');
    expect(lintAdded('syllogisms', { ...SYLLOGISM, premises: first.premises, conclusion: first.conclusion })).toEqual([
      'авторские силлогизмы №100 (линт 2): повтор утверждений и вывода: см. запись №1',
    ]);
  });
});

describe('lint 3: options, keys and the shape of a record', () => {
  it('an option equal to the task word', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, options: ['шумный', 'тихий', 'громкий', 'мокрый', 'ровный'] })).toEqual([
      'антонимы №100 (линт 3): вариант «громкий» равен слову-заданию',
    ]);
  });

  it('repeated options', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, options: ['шумный', 'тихий', 'Шумный', 'мокрый', 'ровный'] })).toEqual(
      sorted(['антонимы №100 (линт 3): варианты повторяются', 'антонимы №100 (линт 4): слово «Шумный»: только строчная кириллица и дефис']),
    );
    expect(lintAdded('knowledge', { ...FACT, options: ['12', '24', '24', '48'] })).toEqual(['общие вопросы №100 (линт 3): варианты повторяются']);
  });

  it('a key out of range', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, key: 5 as AntonymItem['key'] })).toEqual(['антонимы №100 (линт 3): ключ вне диапазона']);
    expect(lintAdded('oddWords', { ...ODD, key: -1 as OddWordItem['key'] })).toEqual(['лишнее слово №100 (линт 3): ключ вне диапазона']);
    expect(lintAdded('analogies', { ...ANALOGY, key: 1.5 as AnalogyItem['key'] })).toEqual(['аналогии №100 (линт 3): ключ вне диапазона']);
    expect(lintAdded('knowledge', { ...FACT, key: 4 })).toEqual(['общие вопросы №100 (линт 3): ключ вне диапазона']);
  });

  it('a «find two» key that is not two different numbers in ascending order', () => {
    for (const key of [[1, 0], [2, 2], [0, 5], [-1, 3], [0.5, 2], [0, 1.5]] as const) {
      expect(lintAdded('proverbTwos', { ...TWO, key })).toEqual(['выбери две №100 (линт 3): ключ — не два разных номера по возрастанию']);
    }
  });

  it('a pair of the same word or the same phrase', () => {
    expect(lintAdded('wordPairs', { ...PAIR, b: 'путь' })).toEqual(
      sorted(['пары слов №100 (линт 3): слова пары совпадают', 'пары слов №100 (линт 6): слова пары одного корня — совпадают первые четыре буквы и после приставок не-, без-, бес-, анти-']),
    );
    expect(lintAdded('proverbPairs', { ...PROVERBS, b: PROVERBS.a })).toEqual(
      sorted(['пары пословиц №100 (линт 3): фразы пары совпадают', 'пары пословиц №100 (линт 2): повтор фразы «Терпение и труд всё перетрут.»: см. запись №100']),
    );
  });

  it('two or three premises, four to eight words, four options or «да» and «нет»', () => {
    expect(lintAdded('syllogisms', { ...SYLLOGISM, premises: ['Башня А выше башни Б.'] })).toEqual(['авторские силлогизмы №100 (линт 3): нужно 2 или 3 утверждения']);
    expect(lintAdded('syllogisms', { ...SYLLOGISM, premises: ['Башня А выше башни Б.', 'Башня Б выше башни В.', 'Башня В выше башни Г.', 'Башня Г ниже башни А.'] })).toEqual([
      'авторские силлогизмы №100 (линт 3): нужно 2 или 3 утверждения',
    ]);
    expect(lintAdded('wordOrder', { ...ORDER, words: ['идёт', 'дождь', 'днём'], sentence: 'Дождь идёт днём.' })).toEqual(['порядок слов №100 (линт 3): нужно от 4 до 8 слов']);
    expect(lintAdded('wordOrder', { ...ORDER, key: false, sentence: null, words: ['а', 'б', 'в', 'г', 'д', 'е', 'ж', 'з', 'и'] })).toEqual(['порядок слов №100 (линт 3): нужно от 4 до 8 слов']);
    expect(lintAdded('knowledge', { ...FACT, options: ['12', '24', '36'] })).toEqual(['общие вопросы №100 (линт 3): нужно 4 варианта или «да» и «нет»']);
    expect(lintAdded('knowledge', { ...FACT, options: ['верно', 'неверно'], key: 0 })).toEqual(['общие вопросы №100 (линт 3): нужно 4 варианта или «да» и «нет»']);
    expect(lintAdded('knowledge', { ...FACT, options: ['да', 'неправда'], key: 0 })).toEqual(['общие вопросы №100 (линт 3): нужно 4 варианта или «да» и «нет»']);
    expect(lintAdded('knowledge', { ...FACT, options: ['да', 'нет'], key: 0 })).toEqual([]);
  });
});

describe('lint 4: alphabet and length', () => {
  it('a word with Latin letters or a capital letter', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, word: 'grom' })).toEqual(['антонимы №100 (линт 4): слово «grom»: только строчная кириллица и дефис']);
    expect(lintAdded('analogies', { ...ANALOGY, c: 'пaлец' })).toEqual(['аналогии №100 (линт 4): слово «пaлец»: только строчная кириллица и дефис']);
    expect(lintAdded('wordOrder', { ...ORDER, words: ['идёт', 'дождь', 'весь', 'день,'] })).toEqual(
      sorted(['порядок слов №100 (линт 4): слово «день,»: только строчная кириллица и дефис', 'порядок слов №100 (линт 8): слова предложения не совпадают со словами записи']),
    );
  });

  it('a hyphen inside a word is fine, at its ends it is not', () => {
    expect(lintAdded('oddWords', { ...ODD, options: ['апрель', 'май', 'июнь', 'июль', 'кто-то'] })).toEqual([]);
    expect(lintAdded('oddWords', { ...ODD, options: ['апрель', 'май', 'июнь', 'июль', '-то'] })).toEqual(['лишнее слово №100 (линт 4): слово «-то»: только строчная кириллица и дефис']);
  });

  it('a word longer than 16 characters', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, word: 'высокопревосходительство' })).toEqual(['антонимы №100 (линт 4): слово «высокопревосходительство» длиннее 16 знаков']);
    expect(lintAdded('antonyms', { ...ANTONYM, word: 'достопримечатель' })).toEqual([]);
  });

  it('a phrase longer than 80 characters, an empty phrase, a phrase with Latin letters', () => {
    const long = 'Кто рано встаёт, тому и день кажется длинным, и работа спорится, и отдых приятнее.';
    expect(long.length).toBeGreaterThan(80);
    expect(lintAdded('proverbPairs', { ...PROVERBS, a: long })).toEqual([`пары пословиц №100 (линт 4): фраза длиннее 80 знаков: «${long}»`]);
    expect(lintAdded('proverbTwos', { ...TWO, options: ['Береги нос в большой мороз.', 'Зимой без шапки замёрзнешь.', ' ', 'Каков мастер, такова и работа.', 'Ум хорошо, а два лучше.'] })).toEqual([
      'выбери две №100 (линт 4): пустая фраза',
    ]);
    expect(lintAdded('knowledge', { ...FACT, options: ['12', '24 h', '36', '48'] })).toEqual(['общие вопросы №100 (линт 4): латиница: «24 h»']);
  });

  it('an explanation of more than one sentence (L-R13)', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'Громкий звук слышно издалека. Тихий — едва.' })).toEqual(['антонимы №100 (линт 4): пояснение — больше одного предложения']);
    expect(lintAdded('knowledge', { ...FACT, why: 'Сутки — день и ночь! Это 24 часа.' })).toEqual(['общие вопросы №100 (линт 4): пояснение — больше одного предложения']);
    expect(lintAdded('wordPairs', { ...PAIR, why: 'Это синонимы? Да, по смыслу.' })).toEqual(['пары слов №100 (линт 4): пояснение — больше одного предложения']);
    const second = ['Громкий слышно издалека… Тихий — едва.', 'Громкий слышно издалека. «Тихий» — едва.', 'Громкий слышно издалека. — Тихий едва.', 'Громкий слышно издалека.Тихий — едва.'];
    for (const why of second) expect(lintAdded('antonyms', { ...ANTONYM, why })).toEqual(['антонимы №100 (линт 4): пояснение — больше одного предложения']);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'Громкий звук слышно издалека, тихий — едва. ' })).toEqual([]);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'Слово «тихий» — противоположность громкому.' })).toEqual([]);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'Тихий звук едва слышен, т. е. он противоположен громкому.' })).toEqual([]);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'Громкий звук слышно издалека, а тихий… едва.' })).toEqual([]);
  });

  it('an empty and a too long explanation; Latin letters in it', () => {
    expect(lintAdded('antonyms', { ...ANTONYM, why: '' })).toEqual(['антонимы №100 (линт 4): пустое пояснение']);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'а'.repeat(121) })).toEqual(['антонимы №100 (линт 4): пояснение длиннее 120 знаков']);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'а'.repeat(120) })).toEqual([]);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'Громкий звук — это много db.' })).toEqual(['антонимы №100 (линт 4): латиница: «Громкий звук — это много db.»']);
  });
});

describe('lint 5: capital letters only at the start and after a full stop', () => {
  it('catches a capital letter in the middle of a phrase or an explanation', () => {
    expect(lintAdded('proverbPairs', { ...PROVERBS, b: 'Кто много работает, тот Многого добьётся.' })).toEqual([
      'пары пословиц №100 (линт 5): заглавная буква в середине фразы: «Кто много работает, тот Многого добьётся.»',
    ]);
    expect(lintAdded('antonyms', { ...ANTONYM, why: 'Так сказал Мастер.' })).toEqual(['антонимы №100 (линт 5): заглавная буква в середине фразы: «Так сказал Мастер.»']);
  });

  it('lets a capital letter stand after a full stop, a question or an opening quote', () => {
    expect(lintAdded('proverbPairs', { ...PROVERBS, b: 'Кто работает, тот добьётся. Это правда! Разве нет? «Да».' })).toEqual([]);
  });

  it('lets a curated syllogism name its participants by the single letters А, Б, В, Г, nothing else (L-R11)', () => {
    expect(lintAdded('syllogisms', { ...SYLLOGISM, why: 'Выходит: А выше Б, а Б выше В, В выше Г.' })).toEqual([]);
    expect(lintAdded('syllogisms', { ...SYLLOGISM, conclusion: 'Башня А выше башни Д.' })).toEqual([
      'авторские силлогизмы №100 (линт 5): заглавная буква в середине фразы: «Башня А выше башни Д.»',
    ]);
    expect(lintAdded('syllogisms', { ...SYLLOGISM, why: 'Выходит: А выше Б, а Б выше Ж.' })).toEqual([
      'авторские силлогизмы №100 (линт 5): заглавная буква в середине фразы: «Выходит: А выше Б, а Б выше Ж.»',
    ]);
    expect(lintAdded('syllogisms', { ...SYLLOGISM, conclusion: 'Башня Ив выше башни В.' })).toEqual([
      'авторские силлогизмы №100 (линт 5): заглавная буква в середине фразы: «Башня Ив выше башни В.»',
    ]);
    expect(lintAdded('proverbPairs', { ...PROVERBS, b: 'Башня А выше башни Б.' })).toEqual([
      'пары пословиц №100 (линт 5): заглавная буква в середине фразы: «Башня А выше башни Б.»',
    ]);
  });
});

describe('lint 6: forbidden patterns', () => {
  it('an antonym with the prefix «не» or of the same root', () => {
    const prefixed: AntonymItem = { ...ANTONYM, word: 'умный', options: ['толковый', 'неумный', 'быстрый', 'ловкий', 'смешной'], key: 1 };
    expect(lintAdded('antonyms', prefixed)).toEqual(['антонимы №100 (линт 6): антоним «неумный» однокоренной или с приставкой не-, без-, бес-, анти-']);
    const twice: AntonymItem = { ...ANTONYM, word: 'безопасный', options: ['надёжный', 'небезопасный', 'быстрый', 'ловкий', 'смешной'], key: 1 };
    expect(lintAdded('antonyms', twice)).toEqual(['антонимы №100 (линт 6): антоним «небезопасный» однокоренной или с приставкой не-, без-, бес-, анти-']);
    const root: AntonymItem = { ...ANTONYM, word: 'вход', options: ['проход', 'входа', 'дверь', 'ворота', 'порог'], key: 1 };
    expect(lintAdded('antonyms', root)).toEqual(['антонимы №100 (линт 6): антоним «входа» однокоренной или с приставкой не-, без-, бес-, анти-']);
  });

  it('a pair «same» or «opposite» of the same root; a shared prefix alone is allowed; «neither» may share a root', () => {
    expect(lintAdded('wordPairs', { ...PAIR, a: 'смелость', b: 'смелый' })).toEqual(['пары слов №100 (линт 6): слова пары одного корня — совпадают первые четыре буквы и после приставок не-, без-, бес-, анти-']);
    expect(lintAdded('wordPairs', { ...PAIR, a: 'грустный', b: 'грусть', key: 'opposite' })).toEqual(['пары слов №100 (линт 6): слова пары одного корня — совпадают первые четыре буквы и после приставок не-, без-, бес-, анти-']);
    expect(lintAdded('wordPairs', { ...PAIR, a: 'смелость', b: 'смелый', key: 'neither' })).toEqual([]);
    expect(lintAdded('wordPairs', { ...PAIR, a: 'несмелый', b: 'несмелость', key: 'opposite' })).toEqual(['пары слов №100 (линт 6): слова пары одного корня — совпадают первые четыре буквы и после приставок не-, без-, бес-, анти-']);
    // A shared prefix with different roots passes (L-R36): the first four letters agree, the roots do not.
    expect(lintAdded('wordPairs', { ...PAIR, a: 'беспрерывный', b: 'бесперебойный' })).toEqual([]);
  });

  it('«odd word»: an option repeats the root of another (two options of one root give a second 4 + 1)', () => {
    expect(lintAdded('oddWords', { ...ODD, options: ['учитель', 'ученик', 'школа', 'ученица', 'класс'], key: 2 })).toEqual([
      'лишнее слово №100 (линт 6): варианты «ученик» и «ученица» начинаются с одних и тех же четырёх букв',
    ]);
  });

  it('an analogy with a task word among the options', () => {
    expect(lintAdded('analogies', { ...ANALOGY, options: ['рука', 'ноготь', 'палец', 'перчатка', 'локоть'] })).toEqual([
      'аналогии №100 (линт 6): среди вариантов слово-задание «палец»',
    ]);
    expect(lintAdded('analogies', { ...ANALOGY, options: ['рука', 'лицо', 'кольцо', 'перчатка', 'локоть'] })).toEqual([
      'аналогии №100 (линт 6): среди вариантов слово-задание «лицо»',
    ]);
  });
});

describe('lint 7: word pairs agree with antonyms', () => {
  // The small antonyms bank: record 1 is «горячий» with options «жаркий» and «холодный», the key «холодный».
  it('an «opposite» pair whose word is an option but not the key of the antonym record, in either order', () => {
    const expected = ['пары слов №100 (линт 7): пара противоположна, а у антонимов №1 ключ — не «жаркий»'];
    expect(lintAdded('wordPairs', { ...PAIR, a: 'горячий', b: 'жаркий', key: 'opposite' })).toEqual(expected);
    expect(lintAdded('wordPairs', { ...PAIR, a: 'жаркий', b: 'горячий', key: 'opposite' })).toEqual(expected);
  });

  it('a «same» pair whose word is the key of the antonym record', () => {
    expect(lintAdded('wordPairs', { ...PAIR, a: 'холодный', b: 'горячий', key: 'same' })).toEqual([
      'пары слов №100 (линт 7): пара близка по смыслу, а у антонимов №1 «холодный» — ключ',
    ]);
  });

  it('agreeing pairs and pairs the antonyms do not hold pass', () => {
    expect(lintAdded('wordPairs', { ...PAIR, a: 'холодный', b: 'горячий', key: 'opposite' })).toEqual([]);
    expect(lintAdded('wordPairs', { ...PAIR, a: 'горячий', b: 'жаркий', key: 'same' })).toEqual([]);
    expect(lintAdded('wordPairs', { ...PAIR, a: 'горячий', b: 'ледяной', key: 'opposite' })).toEqual([]);
    expect(lintAdded('wordPairs', { ...PAIR, a: 'горячий', b: 'жаркий', key: 'neither' })).toEqual([]);
  });
});

describe('lint 8: word order', () => {
  it('the words of the sentence are not the words of the record', () => {
    expect(lintAdded('wordOrder', { ...ORDER, sentence: 'Дождь шёл весь день.' })).toEqual(['порядок слов №100 (линт 8): слова предложения не совпадают со словами записи']);
    expect(lintAdded('wordOrder', { ...ORDER, sentence: 'Дождь идёт весь день и ночь.' })).toEqual(['порядок слов №100 (линт 8): слова предложения не совпадают со словами записи']);
  });

  it('the words stand in the order of the sentence', () => {
    expect(lintAdded('wordOrder', { ...ORDER, words: ['дождь', 'идёт', 'весь', 'день'] })).toEqual(['порядок слов №100 (линт 8): слова записи стоят в том же порядке, что в предложении']);
  });

  it('a sentence with the key «no», no sentence with the key «yes»', () => {
    expect(lintAdded('wordOrder', { ...ORDER, key: false })).toEqual(['порядок слов №100 (линт 8): при ключе «нет» предложения быть не должно']);
    expect(lintAdded('wordOrder', { ...ORDER, sentence: null })).toEqual(['порядок слов №100 (линт 8): при ключе «да» нужно предложение']);
  });

  it('punctuation and dashes of the sentence do not count as words', () => {
    expect(lintAdded('wordOrder', { ...ORDER, words: ['весь', 'день', '—', 'дождь', 'идёт'], sentence: 'Весь день — дождь, идёт!' })).toEqual([
      'порядок слов №100 (линт 4): слово «—»: только строчная кириллица и дефис',
      'порядок слов №100 (линт 8): слова предложения не совпадают со словами записи',
    ]);
    expect(lintAdded('wordOrder', { ...ORDER, words: ['дождь', 'весь', 'день', 'идёт'], sentence: '«Дождь идёт — весь день!»' })).toEqual([]);
  });
});

describe('minimumProblems (spec §3.2)', () => {
  const EMPTY: BankSet = {
    antonyms: [],
    wordPairs: [],
    oddWords: [],
    analogies: [],
    proverbPairs: [],
    proverbTwos: [],
    wordOrder: [],
    knowledge: [],
    syllogisms: [],
  };
  /** n copies of a record with ids 1…n and fields from `vary(i)`; the content does not matter for the counts. */
  function many<T extends { id: number }>(n: number, base: T, vary: (i: number) => Partial<T> = () => ({})): T[] {
    return Array.from({ length: n }, (_, i) => ({ ...base, ...vary(i), id: i + 1 }));
  }
  const label = (counts: readonly [number, number, number]) => (i: number): { d: 1 | 2 | 3 } => ({ d: i < counts[0] ? 1 : i < counts[0] + counts[1] ? 2 : 3 });
  const check = <K extends keyof BankSet>(bank: K, records: BankSet[K]): string[] => minimumProblems({ ...EMPTY, [bank]: records }, [bank]);

  it('without a list it checks all nine banks', () => {
    expect(minimumProblems(EMPTY)).toEqual([
      'антонимы: 0 записей, нужно 120',
      'антонимы: с меткой 1 — 0 записей, нужно 30',
      'антонимы: с меткой 2 — 0 записей, нужно 30',
      'антонимы: с меткой 3 — 0 записей, нужно 30',
      'пары слов: 0 записей, нужно 240',
      'пары слов: с ключом same — 0 записей, нужно 80',
      'пары слов: с ключом opposite — 0 записей, нужно 80',
      'пары слов: с ключом neither — 0 записей, нужно 80',
      'пары слов: neither, похожих по звучанию — 0 записей, нужно 40',
      'лишнее слово: 0 записей, нужно 100',
      'лишнее слово: с меткой 1 — 0 записей, нужно 25',
      'лишнее слово: с меткой 2 — 0 записей, нужно 25',
      'лишнее слово: с меткой 3 — 0 записей, нужно 25',
      'аналогии: 0 записей, нужно 100',
      'аналогии: с отношением part — 0 записей, нужно 8',
      'аналогии: с отношением tool — 0 записей, нужно 8',
      'аналогии: с отношением kind — 0 записей, нужно 8',
      'аналогии: с отношением cause — 0 записей, нужно 8',
      'аналогии: с отношением opposite — 0 записей, нужно 8',
      'аналогии: с отношением measure — 0 записей, нужно 8',
      'аналогии: с отношением place — 0 записей, нужно 8',
      'аналогии: с отношением doer — 0 записей, нужно 8',
      'пары пословиц: 0 записей, нужно 100',
      'выбери две: 0 записей, нужно 50',
      'порядок слов: 0 записей, нужно 80',
      'порядок слов: с ключом «да» — 0 записей, нужно 35',
      'порядок слов: с ключом «нет» — 0 записей, нужно 35',
      'общие вопросы: 0 записей, нужно 60',
      'общие вопросы: «да / нет» — 0 записей, нужно 15',
      'авторские силлогизмы: 0 записей, нужно 40',
      'авторские силлогизмы: с ключом true — 0 записей, нужно 10',
      'авторские силлогизмы: с ключом false — 0 записей, нужно 10',
      'авторские силлогизмы: с ключом unknown — 0 записей, нужно 10',
    ]);
  });

  it('antonyms: 120 records, each label at least 30', () => {
    expect(check('antonyms', many(120, ANTONYM, label([40, 40, 40])))).toEqual([]);
    expect(check('antonyms', many(119, ANTONYM, label([40, 40, 39])))).toEqual(['антонимы: 119 записей, нужно 120']);
    expect(check('antonyms', many(121, ANTONYM, label([61, 31, 29])))).toEqual(['антонимы: с меткой 3 — 29 записей, нужно 30']);
  });

  it('word pairs: 240 records, 80 of each key, among «neither» at least 40 sound-alike pairs', () => {
    const SOUND = { a: 'поезд', b: 'подъезд' };
    const APART = { a: 'дом', b: 'река' };
    const pairs = (same: number, opposite: number, neitherAlike: number, neitherApart: number): WordPairItem[] =>
      many(same + opposite + neitherAlike + neitherApart, PAIR, (i) =>
        i < same ? { key: 'same' } : i < same + opposite ? { key: 'opposite' } : i < same + opposite + neitherAlike ? { key: 'neither', ...SOUND } : { key: 'neither', ...APART },
      );
    expect(check('wordPairs', pairs(80, 80, 40, 40))).toEqual([]);
    expect(check('wordPairs', pairs(81, 79, 40, 40))).toEqual(['пары слов: с ключом opposite — 79 записей, нужно 80']);
    expect(check('wordPairs', pairs(80, 81, 39, 41))).toEqual(['пары слов: neither, похожих по звучанию — 39 записей, нужно 40']);
    expect(check('wordPairs', pairs(79, 80, 40, 40))).toEqual(['пары слов: 239 записей, нужно 240', 'пары слов: с ключом same — 79 записей, нужно 80']);
  });

  it('odd word: 100 records, each label at least 25', () => {
    expect(check('oddWords', many(100, ODD, label([25, 50, 25])))).toEqual([]);
    expect(check('oddWords', many(100, ODD, label([24, 51, 25])))).toEqual(['лишнее слово: с меткой 1 — 24 записи, нужно 25']);
    expect(check('oddWords', many(99, ODD, label([33, 33, 33])))).toEqual(['лишнее слово: 99 записей, нужно 100']);
  });

  it('analogies: 100 records, each relation at least 8', () => {
    const RELS = ['part', 'tool', 'kind', 'cause', 'opposite', 'measure', 'place', 'doer'] as const;
    const cycle = (i: number): Partial<AnalogyItem> => ({ rel: RELS[i % 8] ?? 'part' });
    expect(check('analogies', many(100, ANALOGY, cycle))).toEqual([]);
    expect(check('analogies', many(100, ANALOGY, (i) => ({ rel: i < 7 ? 'doer' : (RELS[i % 7] ?? 'part') })))).toEqual(['аналогии: с отношением doer — 7 записей, нужно 8']);
    expect(check('analogies', many(99, ANALOGY, cycle))).toEqual(['аналогии: 99 записей, нужно 100']);
  });

  it('proverb pairs: 100 records, same / opposite / neither as 40 / 30 / 30 % within 3 points (Р15)', () => {
    const shares = (same: number, opposite: number, neither: number): ProverbPairItem[] =>
      many(same + opposite + neither, PROVERBS, (i) => ({ key: i < same ? 'same' : i < same + opposite ? 'opposite' : 'neither' }));
    expect(check('proverbPairs', shares(40, 30, 30))).toEqual([]);
    expect(check('proverbPairs', shares(43, 27, 30))).toEqual([]);
    expect(check('proverbPairs', shares(37, 33, 30))).toEqual([]);
    expect(check('proverbPairs', shares(44, 26, 30))).toEqual(['пары пословиц: доля same — 44,0 %, нужно 40 ± 3 %', 'пары пословиц: доля opposite — 26,0 %, нужно 30 ± 3 %']);
    expect(check('proverbPairs', shares(80, 60, 61))).toEqual([]);
    expect(check('proverbPairs', shares(40, 30, 29))).toEqual(['пары пословиц: 99 записей, нужно 100']);
    expect(check('proverbPairs', shares(0, 50, 50))).toEqual(['пары пословиц: доля same — 0,0 %, нужно 40 ± 3 %', 'пары пословиц: доля opposite — 50,0 %, нужно 30 ± 3 %', 'пары пословиц: доля neither — 50,0 %, нужно 30 ± 3 %']);
  });

  it('find two: 50 records', () => {
    expect(check('proverbTwos', many(50, TWO))).toEqual([]);
    expect(check('proverbTwos', many(49, TWO))).toEqual(['выбери две: 49 записей, нужно 50']);
  });

  it('word order: 80 records, «yes» and «no» at least 35 each', () => {
    const order = (yes: number, no: number): WordOrderItem[] => many(yes + no, ORDER, (i) => (i < yes ? {} : { key: false, sentence: null }));
    expect(check('wordOrder', order(45, 35))).toEqual([]);
    expect(check('wordOrder', order(46, 34))).toEqual(['порядок слов: с ключом «нет» — 34 записи, нужно 35']);
    expect(check('wordOrder', order(34, 46))).toEqual(['порядок слов: с ключом «да» — 34 записи, нужно 35']);
    expect(check('wordOrder', order(40, 39))).toEqual(['порядок слов: 79 записей, нужно 80']);
  });

  it('general questions: 60 records, at least 15 «yes / no»', () => {
    const facts = (four: number, yesNo: number): KnowledgeItem[] => many(four + yesNo, FACT, (i) => (i < four ? {} : { options: ['да', 'нет'], key: 0 }));
    expect(check('knowledge', facts(45, 15))).toEqual([]);
    expect(check('knowledge', facts(46, 14))).toEqual(['общие вопросы: «да / нет» — 14 записей, нужно 15']);
    expect(check('knowledge', facts(44, 15))).toEqual(['общие вопросы: 59 записей, нужно 60']);
  });

  it('curated syllogisms: 40 records, each verdict at least 10', () => {
    const verdicts = (t: number, f: number, u: number): CuratedSyllogism[] => many(t + f + u, SYLLOGISM, (i) => ({ key: i < t ? 'true' : i < t + f ? 'false' : 'unknown' }));
    expect(check('syllogisms', verdicts(10, 10, 20))).toEqual([]);
    expect(check('syllogisms', verdicts(20, 9, 11))).toEqual(['авторские силлогизмы: с ключом false — 9 записей, нужно 10']);
    expect(check('syllogisms', verdicts(13, 13, 13))).toEqual(['авторские силлогизмы: 39 записей, нужно 40']);
  });

  it('checks only the banks it is given', () => {
    expect(minimumProblems(EMPTY, [])).toEqual([]);
    expect(minimumProblems(EMPTY, ['proverbTwos'])).toEqual(['выбери две: 0 записей, нужно 50']);
  });

  it('the small banks are far below the minimums: they are not full banks', () => {
    expect(minimumProblems(FIXTURE_BANKS).length).toBeGreaterThan(0);
  });
});

describe('soundAlike (Р15)', () => {
  it('a common start of three letters or more', () => {
    expect(soundAlike('абонент', 'абонемент')).toBe(true);
    expect(soundAlike('искусный', 'искусственный')).toBe(true);
    expect(soundAlike('Ёлочка', 'елочный')).toBe(true);
    expect(soundAlike('кот', 'котёнок')).toBe(true);
  });

  it('or at most two edits apart', () => {
    expect(soundAlike('стол', 'стул')).toBe(true);
    expect(soundAlike('поезд', 'подъезд')).toBe(true);
    expect(soundAlike('мёд', 'лед')).toBe(true);
  });

  it('otherwise not', () => {
    expect(soundAlike('дом', 'река')).toBe(false);
    expect(soundAlike('кошка', 'собака')).toBe(false);
    expect(soundAlike('рука', 'нога')).toBe(false);
  });
});
