import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { ODD_WORDS } from './oddWords';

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

describe('ODD_WORDS: the odd-word bank (spec §3.2, §3.4)', () => {
  it('holds at least 100 records, at least 25 of every difficulty label', () => {
    expect(minimumProblems({ ...EMPTY, oddWords: ODD_WORDS }, ['oddWords'])).toEqual([]);
  });
});
