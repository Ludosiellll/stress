/** Discount, reverse percent, two changes, the rest (spec §2.9). Stub (spec §13.2): task L5b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  p_discount: stubPattern('p_discount', 'generator'),
  p_reverse: stubPattern('p_reverse', 'generator'),
  p_twice: stubPattern('p_twice', 'generator'),
  p_rest: stubPattern('p_rest', 'generator'),
} satisfies Record<'p_discount' | 'p_reverse' | 'p_twice' | 'p_rest', PatternDef>;
