import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { createRng, deriveSeed } from '../../engine/rng';
import type { PatternId } from '../../engine/types';
import { checkAnswer, encodeAnswer } from '../tasks/answer';
import { PATTERNS } from '../tasks/registry';
import { isStub } from '../tasks/stub';
import type { TaskItem } from '../tasks/types';
import type { BankBase } from './bankTypes';
import { bankTask, bankTaskFrom } from './build';
import { DEFS } from './patterns';
import { setActiveBanks, type BankPatternId, type BankSet } from './source';

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterEach(() => {
  setActiveBanks(null);
});

const SEEDS = [0, 1, 7, 12345, 4294967295];

/** Spec §3.1, written out again: the base D (the D of label 1), the time in seconds and the exercise of each bank pattern. */
const TABLE: Readonly<Record<BankPatternId, { base: number; seconds: number; exercise: string }>> = {
  v_antonym: { base: 900, seconds: 20, exercise: 'words' },
  v_pair: { base: 900, seconds: 15, exercise: 'words' },
  v_odd: { base: 950, seconds: 20, exercise: 'words' },
  v_analogy: { base: 1000, seconds: 25, exercise: 'words' },
  pr_pair: { base: 1000, seconds: 25, exercise: 'proverbs' },
  pr_two: { base: 1100, seconds: 40, exercise: 'proverbs' },
  l_curated: { base: 1000, seconds: 30, exercise: 'inference' },
  l_wordorder: { base: 950, seconds: 30, exercise: 'inference' },
  k_fact: { base: 850, seconds: 15, exercise: 'mock' },
};

const SENSES = ['близки по смыслу', 'противоположны', 'ни то ни другое'];
const VERDICTS = ['верно', 'неверно', 'неопределённо'];
const YES_NO = ['да', 'нет'];

/** The shown order of n shuffled options (spec §3.3), computed here on its own. */
const shuffledOrder = (shuffleSeed: number, n: number): number[] =>
  createRng(deriveSeed(shuffleSeed, 'options')).shuffle(Array.from({ length: n }, (_, i) => i));

/** What every bank task shares: id, seed, D by the label, time, one line of solution, no column, the label and shuffle seed in params, an accepted answer. */
function expectCommon(task: TaskItem, pattern: BankPatternId, record: BankBase, shuffleSeed: number): void {
  const row = TABLE[pattern];
  const difficulty = row.base + 150 * (record.d - 1);
  expect(task.id).toBe(`${pattern}:${String(record.id)}`);
  expect(task.pattern).toBe(pattern);
  expect(task.exercise).toBe(row.exercise);
  expect(task.seed).toBe(record.id);
  expect(task.difficulty).toBe(difficulty);
  expect(task.targetD).toBe(difficulty);
  expect(task.baseLimitMs).toBe(row.seconds * 1000);
  expect(task.solution).toEqual([record.why]);
  expect(task.column).toBeNull();
  expect(task.params).toEqual({ d: record.d, shuffleSeed });
  expect(checkAnswer(task.answer, encodeAnswer(task.answer), 'training')).toEqual({ result: 'correct' });
}

describe('bankTask: shuffled options', () => {
  it('v_antonym: the question of §3.1, five words in the shuffled order, the key is the original number', () => {
    for (const r of FIXTURE_BANKS.antonyms) {
      for (const seed of SEEDS) {
        const task = bankTask('v_antonym', r.id, seed);
        const order = shuffledOrder(seed, 5);
        expect(task.prompt).toEqual({
          kind: 'choice',
          stem: `Какое слово противоположно по смыслу слову „${r.word}“?`,
          context: [],
          options: order.map((i) => r.options[i]),
          order,
        });
        expect(task.answer).toEqual({ kind: 'choice', key: r.key, options: 5 });
        expectCommon(task, 'v_antonym', r, seed);
      }
    }
  });

  it('v_odd: «Какое слово лишнее?» over five shuffled words', () => {
    for (const r of FIXTURE_BANKS.oddWords) {
      for (const seed of SEEDS) {
        const task = bankTask('v_odd', r.id, seed);
        const order = shuffledOrder(seed, 5);
        expect(task.prompt).toEqual({ kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: order.map((i) => r.options[i]), order });
        expect(task.answer).toEqual({ kind: 'choice', key: r.key, options: 5 });
        expectCommon(task, 'v_odd', r, seed);
      }
    }
  });

  it('v_analogy: «{a} — {b}. Так же {c} — …?» with a capital first letter (L-R10) over five shuffled words', () => {
    for (const r of FIXTURE_BANKS.analogies) {
      for (const seed of SEEDS) {
        const task = bankTask('v_analogy', r.id, seed);
        const order = shuffledOrder(seed, 5);
        expect(task.prompt).toEqual({
          kind: 'choice',
          stem: `${r.a.charAt(0).toUpperCase()}${r.a.slice(1)} — ${r.b}. Так же ${r.c} — …?`,
          context: [],
          options: order.map((i) => r.options[i]),
          order,
        });
        expect(task.answer).toEqual({ kind: 'choice', key: r.key, options: 5 });
        expectCommon(task, 'v_analogy', r, seed);
      }
    }
  });

  it('v_analogy: the first letter of the question is capital, the bank words stay as written', () => {
    const prompt = bankTask('v_analogy', 1, 1).prompt;
    expect(prompt.kind === 'choice' && prompt.stem).toBe('Спица — колесо. Так же страница — …?');
    expect(FIXTURE_BANKS.analogies[0]?.a).toBe('спица');
  });

  it('pr_two: a pick2 prompt over five shuffled phrases; the key is the pair in ascending order', () => {
    for (const r of FIXTURE_BANKS.proverbTwos) {
      for (const seed of SEEDS) {
        const task = bankTask('pr_two', r.id, seed);
        const order = shuffledOrder(seed, 5);
        expect(task.prompt).toEqual({
          kind: 'pick2',
          stem: 'Найди две фразы, которые говорят об одном и том же.',
          options: order.map((i) => r.options[i]),
          order,
        });
        expect(task.answer).toEqual({ kind: 'pick2', key: r.key });
        expectCommon(task, 'pr_two', r, seed);
      }
    }
  });

  it('pr_two: a pair written in descending order still becomes an ascending key', () => {
    const [first] = FIXTURE_BANKS.proverbTwos;
    if (first === undefined) throw new Error('no fixture');
    const set: BankSet = { ...FIXTURE_BANKS, proverbTwos: [{ ...first, key: [first.key[1], first.key[0]] }] };
    expect(bankTaskFrom(set, 'pr_two', first.id, 3).answer).toEqual({ kind: 'pick2', key: [first.key[0], first.key[1]] });
  });

  it('k_fact with four options: the stem of the record over four shuffled options', () => {
    const four = FIXTURE_BANKS.knowledge.filter((r) => r.options.length === 4);
    expect(four.length).toBeGreaterThan(0);
    for (const r of four) {
      for (const seed of SEEDS) {
        const task = bankTask('k_fact', r.id, seed);
        const order = shuffledOrder(seed, 4);
        expect(task.prompt).toEqual({ kind: 'choice', stem: r.stem, context: [], options: order.map((i) => r.options[i]), order });
        expect(task.answer).toEqual({ kind: 'choice', key: r.key, options: 4 });
        expectCommon(task, 'k_fact', r, seed);
      }
    }
  });

  it('the order really moves: some seed shows the options in another order than the record', () => {
    const orders = SEEDS.map((seed) => bankTask('v_antonym', 1, seed).prompt);
    expect(orders.some((p) => p.kind === 'choice' && p.order.join() !== '0,1,2,3,4')).toBe(true);
  });
});

describe('bankTask: fixed options', () => {
  it('v_pair: «Как связаны по смыслу слова „{a}“ и „{b}“?», three fixed options, same → 0, opposite → 1, neither → 2', () => {
    const keyOf = { same: 0, opposite: 1, neither: 2 } as const;
    expect(new Set(FIXTURE_BANKS.wordPairs.map((r) => r.key))).toEqual(new Set(['same', 'opposite', 'neither']));
    for (const r of FIXTURE_BANKS.wordPairs) {
      for (const seed of SEEDS) {
        const task = bankTask('v_pair', r.id, seed);
        expect(task.prompt).toEqual({ kind: 'choice', stem: `Как связаны по смыслу слова „${r.a}“ и „${r.b}“?`, context: [], options: SENSES, order: [0, 1, 2] });
        expect(task.answer).toEqual({ kind: 'choice', key: keyOf[r.key], options: 3 });
        expectCommon(task, 'v_pair', r, seed);
      }
    }
  });

  it('pr_pair: the two phrases above «Как связаны по смыслу эти две фразы?», three fixed options', () => {
    const keyOf = { same: 0, opposite: 1, neither: 2 } as const;
    for (const r of FIXTURE_BANKS.proverbPairs) {
      for (const seed of SEEDS) {
        const task = bankTask('pr_pair', r.id, seed);
        expect(task.prompt).toEqual({ kind: 'choice', stem: 'Как связаны по смыслу эти две фразы?', context: [r.a, r.b], options: SENSES, order: [0, 1, 2] });
        expect(task.answer).toEqual({ kind: 'choice', key: keyOf[r.key], options: 3 });
        expectCommon(task, 'pr_pair', r, seed);
      }
    }
  });

  it('l_curated: numbered premises and conclusion; the question counts the premises; true → 0, false → 1, unknown → 2', () => {
    const keyOf = { true: 0, false: 1, unknown: 2 } as const;
    const stems = new Set<string>();
    for (const r of FIXTURE_BANKS.syllogisms) {
      const lines = [...r.premises, r.conclusion].map((line, i) => `${String(i + 1)}. ${line}`);
      const stem = r.premises.length === 2 ? 'Первые два утверждения верны. Верно ли третье?' : 'Первые три утверждения верны. Верно ли четвёртое?';
      stems.add(stem);
      for (const seed of SEEDS) {
        const task = bankTask('l_curated', r.id, seed);
        expect(task.prompt).toEqual({ kind: 'choice', stem, context: lines, options: VERDICTS, order: [0, 1, 2] });
        expect(task.answer).toEqual({ kind: 'choice', key: keyOf[r.key], options: 3 });
        expectCommon(task, 'l_curated', r, seed);
      }
    }
    expect(stems.size).toBe(2);
  });

  it('l_curated: a record with other than two or three premises is a RangeError', () => {
    const [first] = FIXTURE_BANKS.syllogisms;
    if (first === undefined) throw new Error('no fixture');
    for (const premises of [[], ['Все А — Б.'], ['1.', '2.', '3.', '4.']]) {
      const set: BankSet = { ...FIXTURE_BANKS, syllogisms: [{ ...first, premises }] };
      expect(() => bankTaskFrom(set, 'l_curated', first.id, 1)).toThrow(RangeError);
    }
  });

  it('l_wordorder: one line of the words in record order joined by « · », yes → 0, no → 1', () => {
    for (const r of FIXTURE_BANKS.wordOrder) {
      for (const seed of SEEDS) {
        const task = bankTask('l_wordorder', r.id, seed);
        expect(task.prompt).toEqual({
          kind: 'choice',
          stem: 'Можно ли из всех этих слов, не меняя их, составить осмысленное предложение?',
          context: [r.words.join(' · ')],
          options: YES_NO,
          order: [0, 1],
        });
        expect(task.answer).toEqual({ kind: 'choice', key: r.key ? 0 : 1, options: 2 });
        expectCommon(task, 'l_wordorder', r, seed);
      }
    }
  });

  it('l_wordorder: the words are shown in lower case without punctuation', () => {
    const [first] = FIXTURE_BANKS.wordOrder;
    if (first === undefined) throw new Error('no fixture');
    const set: BankSet = { ...FIXTURE_BANKS, wordOrder: [{ ...first, words: ['Кот,', '«спит»', 'на', 'подоконнике.', 'кто-то!'] }] };
    const prompt = bankTaskFrom(set, 'l_wordorder', first.id, 1).prompt;
    expect(prompt.kind === 'choice' && prompt.context).toEqual(['кот · спит · на · подоконнике · кто-то']);
  });

  it('k_fact with two options is not shuffled: «да», «нет» in place, the key as written', () => {
    const two = FIXTURE_BANKS.knowledge.filter((r) => r.options.length === 2);
    expect(new Set(two.map((r) => r.key))).toEqual(new Set([0, 1]));
    for (const r of two) {
      for (const seed of SEEDS) {
        const task = bankTask('k_fact', r.id, seed);
        expect(task.prompt).toEqual({ kind: 'choice', stem: r.stem, context: [], options: YES_NO, order: [0, 1] });
        expect(task.answer).toEqual({ kind: 'choice', key: r.key, options: 2 });
        expectCommon(task, 'k_fact', r, seed);
      }
    }
  });
});

describe('bankTask: errors and the active banks', () => {
  it('an unknown record number is a RangeError', () => {
    expect(() => bankTask('v_antonym', 999, 1)).toThrow(RangeError);
    expect(() => bankTask('k_fact', 0, 1)).toThrow(RangeError);
  });

  it('a pattern that is not a bank pattern is a RangeError', () => {
    for (const p of ['m_mul', 'l_cat', 'geom'] as PatternId[]) expect(() => bankTask(p, 1, 1)).toThrow(RangeError);
  });

  it('reads the active banks: with the antonyms emptied, record 1 is gone', () => {
    expect(bankTask('v_antonym', 1, 1).seed).toBe(1);
    const set = { ...FIXTURE_BANKS, antonyms: [] };
    setActiveBanks(set);
    expect(() => bankTask('v_antonym', 1, 1)).toThrow(RangeError);
  });

  it('bankTask is bankTaskFrom over the active banks', () => {
    for (const seed of SEEDS) expect(bankTask('pr_two', 4, seed)).toEqual(bankTaskFrom(FIXTURE_BANKS, 'pr_two', 4, seed));
  });
});

describe('DEFS: the nine bank patterns (spec §2.13, §3.1)', () => {
  /** title, tipName, advice of §2.13, written out again. */
  const NAMES: Readonly<Record<BankPatternId, readonly [string, string, string]>> = {
    v_antonym: ['противоположные слова', 'на противоположные слова', 'Сначала сам подбери противоположное слово, потом ищи его среди вариантов.'],
    v_pair: ['пары слов', 'на пары слов', 'Спроси себя, можно ли одно слово заменить другим; если нет — не наоборот ли они.'],
    v_odd: ['лишнее слово', 'на лишнее слово', 'Найди, что общего у четырёх слов, — пятое под это не подходит.'],
    v_analogy: ['аналогии', 'на аналогии', 'Назови связь первой пары одной фразой и примени её ко второй.'],
    pr_pair: ['пары пословиц', 'на пары пословиц', 'Перескажи каждую пословицу своими словами и сравни пересказы.'],
    pr_two: ['две фразы с одним смыслом', 'на поиск двух пословиц с одним смыслом', 'Сравнивай смысл, а не слова: одинаковые предметы ещё не значат одно и то же.'],
    l_curated: ['выводы из утверждений', 'с выводом из утверждений', 'Опирайся только на сказанное, даже если в жизни бывает иначе.'],
    l_wordorder: ['слова вразброс', 'на слова вразброс', 'Найди глагол и того, кто действует, остальные слова пристраивай к ним.'],
    k_fact: ['общие вопросы', '', ''],
  };

  it('each definition has the names of §2.13, D from the first to the third value of §3.1, no lesson and no build', () => {
    for (const [id, [title, tipName, advice]] of Object.entries(NAMES) as [BankPatternId, readonly [string, string, string]][]) {
      const def = DEFS[id];
      const { base, exercise } = TABLE[id];
      expect(def).toEqual({ id, exercise, title, tipName, advice, lesson: null, dMin: base, dMax: base + 300, source: 'bank', build: null });
      expect(PATTERNS[id]).toBe(def);
      expect(isStub(def)).toBe(false);
    }
    expect(Object.keys(DEFS).sort()).toEqual(Object.keys(NAMES).sort());
  });
});
