/** «Устный счёт» (spec §2.7). Stub (spec §13.2): task L3 replaces it with the definitions. */
import { stubPattern } from '../tasks/stub';
import type { PatternDef } from '../tasks/types';

export const DEFS = {
  m_addsub: stubPattern('m_addsub', 'generator'),
  m_mul: stubPattern('m_mul', 'generator'),
  m_div: stubPattern('m_div', 'generator'),
  m_chain: stubPattern('m_chain', 'generator'),
  m_fact: stubPattern('m_fact', 'generator'),
  m_fracof: stubPattern('m_fracof', 'generator'),
} satisfies Record<'m_addsub' | 'm_mul' | 'm_div' | 'm_chain' | 'm_fact' | 'm_fracof', PatternDef>;
