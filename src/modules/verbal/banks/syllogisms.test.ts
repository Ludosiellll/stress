import { describe, expect, it } from 'vitest';
import { minimumProblems } from '../lint';
import type { BankSet } from '../source';
import { SYLLOGISMS } from './syllogisms';

const EMPTY: BankSet = { antonyms: [], wordPairs: [], oddWords: [], analogies: [], proverbPairs: [], proverbTwos: [], wordOrder: [], knowledge: [], syllogisms: [] };

describe('the curated-syllogisms bank (spec §3.2)', () => {
  it('holds at least 40 records, at least 10 with each verdict', () => {
    expect(minimumProblems({ ...EMPTY, syllogisms: SYLLOGISMS }, ['syllogisms'])).toEqual([]);
  });

  it('every record has two or three statements', () => {
    expect(SYLLOGISMS.length).toBeGreaterThan(0);
    for (const r of SYLLOGISMS) expect([2, 3]).toContain(r.premises.length);
  });
});
