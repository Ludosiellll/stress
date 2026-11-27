/** The nine bank patterns (spec §3.1). Stub (spec §13.2): task L12 replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  v_antonym: stubPattern('v_antonym', 'bank'),
  v_pair: stubPattern('v_pair', 'bank'),
  v_odd: stubPattern('v_odd', 'bank'),
  v_analogy: stubPattern('v_analogy', 'bank'),
  pr_pair: stubPattern('pr_pair', 'bank'),
  pr_two: stubPattern('pr_two', 'bank'),
  l_curated: stubPattern('l_curated', 'bank'),
  l_wordorder: stubPattern('l_wordorder', 'bank'),
  k_fact: stubPattern('k_fact', 'bank'),
} satisfies Record<'v_antonym' | 'v_pair' | 'v_odd' | 'v_analogy' | 'pr_pair' | 'pr_two' | 'l_curated' | 'l_wordorder' | 'k_fact', PatternDef>;
