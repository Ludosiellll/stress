/** Price, profit per item, margin with losses, profit percent (spec §2.10). Stub (spec §13.2): task L7a replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  t_price: stubPattern('t_price', 'generator'),
  t_profitcount: stubPattern('t_profitcount', 'generator'),
  t_margin: stubPattern('t_margin', 'generator'),
  t_profitpct: stubPattern('t_profitpct', 'generator'),
} satisfies Record<'t_price' | 't_profitcount' | 't_margin' | 't_profitpct', PatternDef>;
