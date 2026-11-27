import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../engine/rng';
import { pickStage } from './stage';

const RUNS = { numRuns: 1000 };

const STAGES = [
  { stage: 0, d: 700 },
  { stage: 1, d: 760 },
  { stage: 2, d: 850 },
];

const stageAt = (stages: readonly { stage: number; d: number }[], targetD: number, seed = 1): number =>
  pickStage(stages, targetD, createRng(seed)).stage;

describe('pickStage', () => {
  it('takes the stage with the nominal D nearest to the target, the lower one at equal distance (Р3)', () => {
    expect(stageAt(STAGES, 730)).toBe(0);
    expect(stageAt(STAGES, 731)).toBe(1);
    expect(stageAt(STAGES, 805)).toBe(1);
    expect(stageAt(STAGES, 806)).toBe(2);
    expect(stageAt(STAGES, 0)).toBe(0);
    expect(stageAt(STAGES, 5000)).toBe(2);
    expect(stageAt([...STAGES].reverse(), 730)).toBe(0);
  });

  it('picks among the stages of the nominal D by the rng: two stages of D 1350 both come up over 200 seeds', () => {
    const twins = [
      { stage: 0, d: 1200 },
      { stage: 1, d: 1350 },
      { stage: 2, d: 1350 },
    ];
    const seen = new Set(Array.from({ length: 200 }, (_, seed) => stageAt(twins, 1400, seed)));
    expect(seen).toEqual(new Set([1, 2]));
  });

  it('draws from the rng exactly once, a single stage of the nominal D too', () => {
    for (const stages of [STAGES, [{ stage: 0, d: 900 }, { stage: 1, d: 900 }]]) {
      const rng = createRng(5);
      pickStage(stages, 900, rng);
      const once = createRng(5);
      once.next();
      expect(rng.next()).toBe(once.next());
    }
  });

  it('rejects an empty table and a target that is not finite', () => {
    expect(() => pickStage([], 1000, createRng(1))).toThrow(RangeError);
    expect(() => pickStage(STAGES, Number.NaN, createRng(1))).toThrow(RangeError);
    expect(() => pickStage(STAGES, Infinity, createRng(1))).toThrow(RangeError);
  });

  it('always lands on the nearest nominal D, the lower one on ties, and is deterministic in the rng (property)', () => {
    const table = fc.array(fc.integer({ min: 60, max: 190 }).map((x) => x * 10), { minLength: 1, maxLength: 8 });
    fc.assert(
      fc.property(table, fc.integer({ min: 0, max: 2500 }), fc.integer(), (ds, targetD, seed) => {
        const stages = ds.map((d, stage) => ({ stage, d }));
        const picked = pickStage(stages, targetD, createRng(seed));
        const gap = Math.min(...ds.map((d) => Math.abs(d - targetD)));
        const nominal = Math.min(...ds.filter((d) => Math.abs(d - targetD) === gap));
        expect(picked.d).toBe(nominal);
        expect(stages).toContain(picked);
        expect(pickStage(stages, targetD, createRng(seed))).toBe(picked);
      }),
      RUNS,
    );
  });
});
