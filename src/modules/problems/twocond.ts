/** Two conditions, equal pieces (spec §2.10). Stub (spec §13.2): task L7b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  t_twocond: stubPattern('t_twocond', 'generator'),
  t_peritem: stubPattern('t_peritem', 'generator'),
} satisfies Record<'t_twocond' | 't_peritem', PatternDef>;
