import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { ANALOGIES } from './analogies';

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

describe('ANALOGIES: the analogies bank (spec §3.2, §3.4)', () => {
  it('holds at least 100 records, at least 8 of every relation', () => {
    expect(minimumProblems({ ...EMPTY, analogies: ANALOGIES }, ['analogies'])).toEqual([]);
  });
});
