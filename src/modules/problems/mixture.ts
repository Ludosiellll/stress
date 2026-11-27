/** Mixtures (spec §2.10). Stub (spec §13.2): task L8b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  t_mixture: stubPattern('t_mixture', 'generator'),
} satisfies Record<'t_mixture', PatternDef>;
