/** Direct and inverse proportion, work rate (spec §2.9). Stub (spec §13.2): task L6b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  p_direct: stubPattern('p_direct', 'generator'),
  p_inverse: stubPattern('p_inverse', 'generator'),
  p_rate: stubPattern('p_rate', 'generator'),
} satisfies Record<'p_direct' | 'p_inverse' | 'p_rate', PatternDef>;
