/** The word-order bank (spec §3.2, §3.4). Empty until its bank task fills it; the records follow the bank protocol. */
import type { WordOrderItem } from '../bankTypes';

export const WORD_ORDER: readonly WordOrderItem[] = [];
