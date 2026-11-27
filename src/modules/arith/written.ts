/** «Счёт на бумаге» (spec §2.8). Stub (spec §13.2): task L4b replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  w_mul: stubPattern('w_mul', 'generator'),
  w_muldec: stubPattern('w_muldec', 'generator'),
  w_div: stubPattern('w_div', 'generator'),
  w_divdec: stubPattern('w_divdec', 'generator'),
  w_mixed: stubPattern('w_mixed', 'generator'),
} satisfies Record<'w_mul' | 'w_muldec' | 'w_div' | 'w_divdec' | 'w_mixed', PatternDef>;
