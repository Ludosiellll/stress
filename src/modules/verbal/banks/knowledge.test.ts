import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { KNOWLEDGE } from './knowledge';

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

describe('the general-knowledge bank (spec §3.2)', () => {
  it('holds the minimum: 60 records, 15 of them «да / нет»', () => {
    expect(minimumProblems({ ...EMPTY, knowledge: KNOWLEDGE }, ['knowledge'])).toEqual([]);
  });

  it('every record has either «да» and «нет» or four different options', () => {
    for (const r of KNOWLEDGE) {
      const yesNo = r.options.length === 2 && r.options[0] === 'да' && r.options[1] === 'нет';
      const four = r.options.length === 4 && new Set(r.options).size === 4;
      expect(yesNo || four, `№ ${String(r.id)}`).toBe(true);
    }
  });
});
