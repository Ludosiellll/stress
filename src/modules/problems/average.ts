/** Average (spec §2.10). Stub (spec §13.2): task L8b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  t_average: stubPattern('t_average', 'generator'),
} satisfies Record<'t_average', PatternDef>;
