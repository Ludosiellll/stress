/** Percent of a number, whole by percent, share and change (spec §2.9). Stub (spec §13.2): task L5a replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  p_of: stubPattern('p_of', 'generator'),
  p_whole: stubPattern('p_whole', 'generator'),
  p_what: stubPattern('p_what', 'generator'),
  p_change: stubPattern('p_change', 'generator'),
} satisfies Record<'p_of' | 'p_whole' | 'p_what' | 'p_change', PatternDef>;
