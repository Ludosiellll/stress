/** «Внимание к деталям»: matching pairs of numbers and names (spec §2.12). Stub (spec §13.2): task L10 replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  d_numbers: stubPattern('d_numbers', 'generator'),
  d_names: stubPattern('d_names', 'generator'),
} satisfies Record<'d_numbers' | 'd_names', PatternDef>;
