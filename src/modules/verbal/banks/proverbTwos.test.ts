import { describe, expect, it } from 'vitest';
import { lintBanks, minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { PROVERB_TWOS } from './proverbTwos';

const EMPTY: BankSet = { antonyms: [], wordPairs: [], oddWords: [], analogies: [], proverbPairs: [], proverbTwos: [], wordOrder: [], knowledge: [], syllogisms: [] };

describe('the «find two» bank', () => {
  it('has the minimum number of records', () => {
    expect(minimumProblems({ ...EMPTY, proverbTwos: PROVERB_TWOS }, ['proverbTwos'])).toEqual([]);
  });

  it('passes the lints on its own', () => {
    expect(lintBanks({ ...EMPTY, proverbTwos: PROVERB_TWOS })).toEqual([]);
  });

  it('keys every record with two different option numbers in ascending order', () => {
    for (const r of PROVERB_TWOS) {
      const [x, y] = r.key;
      expect(Number.isInteger(x) && Number.isInteger(y), `№${String(r.id)}`).toBe(true);
      expect(x, `№${String(r.id)}`).toBeGreaterThanOrEqual(0);
      expect(y, `№${String(r.id)}`).toBeLessThan(r.options.length);
      expect(x, `№${String(r.id)}`).toBeLessThan(y);
    }
  });

  it('numbers the records in ascending order without repeats', () => {
    const ids = PROVERB_TWOS.map((r) => r.id);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
  });
});
