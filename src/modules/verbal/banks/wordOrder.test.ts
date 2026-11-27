import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { WORD_ORDER } from './wordOrder';

const EMPTY: BankSet = { antonyms: [], wordPairs: [], oddWords: [], analogies: [], proverbPairs: [], proverbTwos: [], wordOrder: [], knowledge: [], syllogisms: [] };

describe('the word-order bank (spec §3.2)', () => {
  it('holds at least 80 records, at least 35 with each key', () => {
    expect(minimumProblems({ ...EMPTY, wordOrder: WORD_ORDER }, ['wordOrder'])).toEqual([]);
  });
});
