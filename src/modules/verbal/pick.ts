/** Choosing a bank record (spec §3.3, §3.9). */
import type { Rng } from '../../engine/rng';
import type { PatternId } from '../../engine/types';
import type { BankBase } from './bankTypes';
import { bankDifficulty } from './build';
import { BANK_OF, activeBanks, bankPatternOf } from './source';

/** Chronological order of two ISO times; the order of the text if either does not parse. */
function compareTimes(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a < b ? -1 : a > b ? 1 : 0;
  return ta - tb;
}

/**
 * The number of the record of the bank of `pattern` (active banks) to show next. Among the records not in `excluded`
 * the smallest key wins: |D of the record − targetD|, then the time it was last shown (never shown — before all), and
 * among equal records the rng picks. So the bank goes round without repeats while records of the needed difficulty
 * remain unshown. Draws from `rng` exactly once. RangeError for a pattern without a bank, for a targetD that is not
 * finite, and when every record is excluded or the bank is empty: the caller owns the fallback.
 */
export function pickBankItem(
  pattern: PatternId,
  targetD: number,
  o: {
    /** Когда запись показывалась в последний раз (любая сессия); нет ключа — ни разу. */
    lastShown: ReadonlyMap<number, string>;
    /** Отмеченные «Задание с ошибкой?» (§3.9) и уже взятые в этот набор. */
    excluded: ReadonlySet<number>;
    rng: Rng;
  },
): number {
  const p = bankPatternOf(pattern);
  if (!Number.isFinite(targetD)) throw new RangeError(`pickBankItem: targetD must be finite, got ${String(targetD)}`);
  const records: readonly BankBase[] = activeBanks()[BANK_OF[p]];
  /** Negative when record a comes before record b. */
  const compare = (a: BankBase, b: BankBase): number => {
    const gap = Math.abs(bankDifficulty(p, a.d) - targetD) - Math.abs(bankDifficulty(p, b.d) - targetD);
    if (gap !== 0) return gap;
    const ta = o.lastShown.get(a.id);
    const tb = o.lastShown.get(b.id);
    if (ta === undefined || tb === undefined) return (ta === undefined ? 0 : 1) - (tb === undefined ? 0 : 1);
    return compareTimes(ta, tb);
  };
  let best: BankBase[] = [];
  for (const r of records) {
    if (o.excluded.has(r.id)) continue;
    const first = best[0];
    const order = first === undefined ? -1 : compare(r, first);
    if (order < 0) best = [r];
    else if (order === 0) best.push(r);
  }
  if (best.length === 0) throw new RangeError(`${p}: no record left to pick`);
  return o.rng.pick(best).id;
}
