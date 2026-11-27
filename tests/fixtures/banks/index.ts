/**
 * The small banks (task L12): about nine records a bank, every difficulty label in each, enough for a full «Как на
 * тесте» and a set of any exercise. Tests of track L switch to them with setActiveBanks(FIXTURE_BANKS); an e2e build can
 * alias src/modules/verbal/banks/*.ts to these files instead, since each exports the same name as its full bank.
 */
import type { BankSet } from '../../../src/modules/verbal/source';
import { ANALOGIES } from './analogies';
import { ANTONYMS } from './antonyms';
import { KNOWLEDGE } from './knowledge';
import { ODD_WORDS } from './oddWords';
import { PROVERB_PAIRS } from './proverbPairs';
import { PROVERB_TWOS } from './proverbTwos';
import { SYLLOGISMS } from './syllogisms';
import { WORD_ORDER } from './wordOrder';
import { WORD_PAIRS } from './wordPairs';

export const FIXTURE_BANKS: BankSet = {
  antonyms: ANTONYMS,
  wordPairs: WORD_PAIRS,
  oddWords: ODD_WORDS,
  analogies: ANALOGIES,
  proverbPairs: PROVERB_PAIRS,
  proverbTwos: PROVERB_TWOS,
  wordOrder: WORD_ORDER,
  knowledge: KNOWLEDGE,
  syllogisms: SYLLOGISMS,
};
