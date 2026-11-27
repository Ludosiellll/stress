import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { ANTONYMS } from './antonyms';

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

describe('ANTONYMS: the antonyms bank (spec §3.2, §3.4)', () => {
  it('holds at least 120 records, at least 30 of every difficulty label', () => {
    expect(minimumProblems({ ...EMPTY, antonyms: ANTONYMS }, ['antonyms'])).toEqual([]);
  });

  it('never offers the word itself among the options', () => {
    for (const r of ANTONYMS) expect(r.options, `№${String(r.id)}`).not.toContain(r.word);
  });
});
