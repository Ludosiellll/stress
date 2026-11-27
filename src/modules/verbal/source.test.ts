import { afterEach, describe, expect, it } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { ANALOGIES } from './banks/analogies';
import { ANTONYMS } from './banks/antonyms';
import { KNOWLEDGE } from './banks/knowledge';
import { ODD_WORDS } from './banks/oddWords';
import { PROVERB_PAIRS } from './banks/proverbPairs';
import { PROVERB_TWOS } from './banks/proverbTwos';
import { SYLLOGISMS } from './banks/syllogisms';
import { WORD_ORDER } from './banks/wordOrder';
import { WORD_PAIRS } from './banks/wordPairs';
import { BANK_OF, FULL_BANKS, activeBanks, bankPatternOf, setActiveBanks } from './source';

afterEach(() => {
  setActiveBanks(null);
});

describe('FULL_BANKS', () => {
  it('holds the nine bank files under their keys', () => {
    expect(FULL_BANKS).toEqual({
      antonyms: ANTONYMS,
      wordPairs: WORD_PAIRS,
      oddWords: ODD_WORDS,
      analogies: ANALOGIES,
      proverbPairs: PROVERB_PAIRS,
      proverbTwos: PROVERB_TWOS,
      wordOrder: WORD_ORDER,
      knowledge: KNOWLEDGE,
      syllogisms: SYLLOGISMS,
    });
    expect(FULL_BANKS.antonyms).toBe(ANTONYMS);
  });
});

describe('activeBanks', () => {
  it('is FULL_BANKS by default', () => {
    expect(activeBanks()).toBe(FULL_BANKS);
  });

  it('is the small banks after setActiveBanks(FIXTURE_BANKS), and FULL_BANKS again after setActiveBanks(null)', () => {
    setActiveBanks(FIXTURE_BANKS);
    expect(activeBanks()).toBe(FIXTURE_BANKS);
    setActiveBanks(null);
    expect(activeBanks()).toBe(FULL_BANKS);
  });
});

describe('BANK_OF and bankPatternOf', () => {
  it('maps each of the nine bank patterns to its bank (spec §3.1, §3.2)', () => {
    expect(BANK_OF).toEqual({
      v_antonym: 'antonyms',
      v_pair: 'wordPairs',
      v_odd: 'oddWords',
      v_analogy: 'analogies',
      pr_pair: 'proverbPairs',
      pr_two: 'proverbTwos',
      l_curated: 'syllogisms',
      l_wordorder: 'wordOrder',
      k_fact: 'knowledge',
    });
  });

  it('accepts a bank pattern and rejects any other with a RangeError', () => {
    expect(bankPatternOf('pr_two')).toBe('pr_two');
    expect(() => bankPatternOf('m_mul')).toThrow(RangeError);
    expect(() => bankPatternOf('l_cat')).toThrow(RangeError);
    expect(() => bankPatternOf('arith')).toThrow(RangeError);
  });
});
