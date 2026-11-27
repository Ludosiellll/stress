/** Parts and proportional split (spec §2.10). Stub (spec §13.2): task L7b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  t_parts: stubPattern('t_parts', 'generator'),
  t_split: stubPattern('t_split', 'generator'),
} satisfies Record<'t_parts' | 't_split', PatternDef>;
