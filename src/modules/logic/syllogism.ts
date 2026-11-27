/** Syllogisms from forms (spec §3.6). Stub (spec §13.2): task L11 replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  l_cat: stubPattern('l_cat', 'generator'),
  l_order: stubPattern('l_order', 'generator'),
  l_rel: stubPattern('l_rel', 'generator'),
} satisfies Record<'l_cat' | 'l_order' | 'l_rel', PatternDef>;
