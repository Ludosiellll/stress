/** Units (spec §2.10). Stub (spec §13.2): task L8b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  t_units: stubPattern('t_units', 'generator'),
} satisfies Record<'t_units', PatternDef>;
