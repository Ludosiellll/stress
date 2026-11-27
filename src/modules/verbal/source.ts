/**
 * Where the bank records come from (spec §3.2, Р15): the nine full banks and the set the tasks read now. Tests and the
 * e2e build switch to the small banks with setActiveBanks; the full and the small banks are independent.
 */
import type { PatternId } from '../../engine/types';
import type {
  AnalogyItem,
  AntonymItem,
  CuratedSyllogism,
  KnowledgeItem,
  OddWordItem,
  ProverbPairItem,
  ProverbTwoItem,
  WordOrderItem,
  WordPairItem,
} from './bankTypes';
import { ANALOGIES } from './banks/analogies';
import { ANTONYMS } from './banks/antonyms';
import { KNOWLEDGE } from './banks/knowledge';
import { ODD_WORDS } from './banks/oddWords';
import { PROVERB_PAIRS } from './banks/proverbPairs';
import { PROVERB_TWOS } from './banks/proverbTwos';
import { SYLLOGISMS } from './banks/syllogisms';
import { WORD_ORDER } from './banks/wordOrder';
import { WORD_PAIRS } from './banks/wordPairs';

export type BankPatternId = 'v_antonym' | 'v_pair' | 'v_odd' | 'v_analogy' | 'pr_pair' | 'pr_two' | 'l_curated' | 'l_wordorder' | 'k_fact';

export interface BankSet {
  antonyms: readonly AntonymItem[];
  wordPairs: readonly WordPairItem[];
  oddWords: readonly OddWordItem[];
  analogies: readonly AnalogyItem[];
  proverbPairs: readonly ProverbPairItem[];
  proverbTwos: readonly ProverbTwoItem[];
  wordOrder: readonly WordOrderItem[];
  knowledge: readonly KnowledgeItem[];
  syllogisms: readonly CuratedSyllogism[];
}

/** The bank each bank pattern takes its records from. */
export const BANK_OF = {
  v_antonym: 'antonyms',
  v_pair: 'wordPairs',
  v_odd: 'oddWords',
  v_analogy: 'analogies',
  pr_pair: 'proverbPairs',
  pr_two: 'proverbTwos',
  l_curated: 'syllogisms',
  l_wordorder: 'wordOrder',
  k_fact: 'knowledge',
} as const satisfies Record<BankPatternId, keyof BankSet>;

/** The names of the banks in the table of §3.2, for messages and sheets. */
export const BANK_NAMES: Readonly<Record<keyof BankSet, string>> = {
  antonyms: 'антонимы',
  wordPairs: 'пары слов',
  oddWords: 'лишнее слово',
  analogies: 'аналогии',
  proverbPairs: 'пары пословиц',
  proverbTwos: 'выбери две',
  wordOrder: 'порядок слов',
  knowledge: 'общие вопросы',
  syllogisms: 'авторские силлогизмы',
};

/** The bank pattern `pattern` is; RangeError for a generator pattern or a number-series family. */
export function bankPatternOf(pattern: PatternId): BankPatternId {
  if (!Object.hasOwn(BANK_OF, pattern)) throw new RangeError(`${pattern}: not a bank pattern`);
  return pattern as BankPatternId;
}

export const FULL_BANKS: BankSet = {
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

let active: BankSet = FULL_BANKS;

/** The tests of track L put the small banks here; null brings the full banks back. */
export function setActiveBanks(set: BankSet | null): void {
  active = set ?? FULL_BANKS;
}

/** The banks bankTask and pickBankItem read: FULL_BANKS unless setActiveBanks said otherwise. */
export function activeBanks(): BankSet {
  return active;
}
