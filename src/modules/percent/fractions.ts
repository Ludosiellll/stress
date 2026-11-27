/** Comparison, fraction arithmetic and conversion (spec §2.9). Stub (spec §13.2): task L6a replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  p_smallest: stubPattern('p_smallest', 'generator'),
  p_fracadd: stubPattern('p_fracadd', 'generator'),
  p_fracmul: stubPattern('p_fracmul', 'generator'),
  p_convert: stubPattern('p_convert', 'generator'),
} satisfies Record<'p_smallest' | 'p_fracadd' | 'p_fracmul' | 'p_convert', PatternDef>;
