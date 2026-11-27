/** Error in a series (spec §2.11); it never imports generate.ts or tasks.ts (Р9). Stub (spec §13.2): task L9a replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  s_replace: stubPattern('s_replace', 'generator'),
} satisfies Record<'s_replace', PatternDef>;
