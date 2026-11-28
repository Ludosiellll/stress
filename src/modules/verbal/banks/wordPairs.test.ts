import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { WORD_PAIRS } from './wordPairs';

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

describe('WORD_PAIRS: the word-pairs bank (spec §3.2, §3.4)', () => {
  it('holds at least 240 records, at least 80 of every key, at least 40 sound-alike pairs among «neither»', () => {
    expect(minimumProblems({ ...EMPTY, wordPairs: WORD_PAIRS }, ['wordPairs'])).toEqual([]);
  });

  it('uses no word in two records', () => {
    const words = WORD_PAIRS.flatMap((r) => [r.a, r.b]).map((w) => w.replaceAll('ё', 'е'));
    expect(words.filter((w, i) => words.indexOf(w) !== i)).toEqual([]);
  });
});
