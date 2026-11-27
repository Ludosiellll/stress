/** Motion: speed, towards, chase, river (spec §2.10). Stub (spec §13.2): task L8a replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  t_motion: stubPattern('t_motion', 'generator'),
  t_towards: stubPattern('t_towards', 'generator'),
  t_chase: stubPattern('t_chase', 'generator'),
  t_river: stubPattern('t_river', 'generator'),
} satisfies Record<'t_motion' | 't_towards' | 't_chase' | 't_river', PatternDef>;
