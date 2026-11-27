import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { PROVERB_PAIRS } from './proverbPairs';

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

describe('PROVERB_PAIRS: the proverb-pairs bank (spec §3.2, §3.4)', () => {
  it('holds at least 100 records, the three answers in the shares 40, 30 and 30 % within 3 points', () => {
    expect(minimumProblems({ ...EMPTY, proverbPairs: PROVERB_PAIRS }, ['proverbPairs'])).toEqual([]);
  });
});
