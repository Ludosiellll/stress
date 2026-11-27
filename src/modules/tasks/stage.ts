/** Choosing the stage of a pattern (spec §2.2, Р3). */
import type { Rng } from '../../engine/rng';

/**
 * The stage for `targetD`: first the nominal D nearest to the target (the lower one at equal distance), then one of the
 * stages and table variants with that nominal D, equally likely. Draws from `rng` exactly once, so variants and stages of
 * the same D all come up. RangeError for an empty table or a target that is not finite.
 */
export function pickStage<T extends { d: number }>(stages: readonly T[], targetD: number, rng: Rng): T {
  if (stages.length === 0) throw new RangeError('pickStage: no stages');
  if (!Number.isFinite(targetD)) throw new RangeError(`pickStage: targetD must be finite, got ${String(targetD)}`);
  let nominal = Infinity;
  let bestGap = Infinity;
  for (const { d } of stages) {
    const gap = Math.abs(d - targetD);
    if (gap < bestGap || (gap === bestGap && d < nominal)) {
      nominal = d;
      bestGap = gap;
    }
  }
  return rng.pick(stages.filter((s) => s.d === nominal));
}
