import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { itemTimeLimit } from './itemLimit';
import {
  EXERCISE_D_RANGE,
  MIN_TASK_LIMIT_MS,
  PACE_D_PER_STEP,
  PACE_FROM_D,
  PACE_MAX,
  PACE_MAX_SERIES,
  PACE_MIN,
  PACE_MIN_ITEMS,
  PACE_STEP_D,
  PACE_WINDOW,
  desiredPace,
  paceAfterSet,
  seriesLimitMs,
  structTargetFor,
  taskEffectiveDifficulty,
  taskLimitMs,
  type PaceState,
} from './logicPace';

const RUNS = { numRuns: 1000 };
const MENTAL = { min: 700, max: 1260 };
const PACES = [0, 1, 2, 3, 4, 5, 6];

/** n successes followed by m failures. */
const outcomes = (n: number, m = 0): boolean[] => [...Array<boolean>(n).fill(true), ...Array<boolean>(m).fill(false)];

describe('pace constants (spec §4.2, §4.3)', () => {
  it('keeps the values of the spec', () => {
    expect(PACE_STEP_D).toBe(50);
    expect(PACE_MAX).toBe(6);
    expect(PACE_FROM_D).toBe(900);
    expect(PACE_D_PER_STEP).toBe(100);
    expect(MIN_TASK_LIMIT_MS).toBe(4000);
    expect(PACE_WINDOW).toBe(20);
    expect(PACE_MIN_ITEMS).toBe(10);
    expect(PACE_MAX_SERIES).toBe(8);
    // 0.5.1 (G1): the pace goes down to −4, twice the base time.
    expect(PACE_MIN).toBe(-4);
  });

  it('has the eight difficulty ranges of §4.2', () => {
    expect(EXERCISE_D_RANGE).toEqual({
      mental: { min: 700, max: 1260 },
      written: { min: 850, max: 1450 },
      percent: { min: 850, max: 1400 },
      problems: { min: 850, max: 1500 },
      words: { min: 900, max: 1300 },
      proverbs: { min: 1000, max: 1400 },
      inference: { min: 850, max: 1350 },
      details: { min: 850, max: 1300 },
    });
  });
});

describe('taskLimitMs', () => {
  it('shortens the limit by 2^(−1/4) a step, rounded to 100 ms, never below 4 s', () => {
    expect(PACES.map((p) => taskLimitMs(8000, p))).toEqual([8000, 6700, 5700, 4800, 4000, 4000, 4000]);
    expect(PACES.map((p) => taskLimitMs(60000, p))).toEqual([60000, 50500, 42400, 35700, 30000, 25200, 21200]);
    expect(taskLimitMs(6000, 3)).toBe(4000);
  });

  it('a pace below zero lengthens the limit by the same formula, with no cap: twice the base at PACE_MIN (0.5.1, G1)', () => {
    // −4 → ×2, −3 → ×1.68, −2 → ×1.41, −1 → ×1.19.
    expect([-4, -3, -2, -1].map((p) => taskLimitMs(8000, p))).toEqual([16000, 13500, 11300, 9500]);
    expect(taskLimitMs(60000, PACE_MIN)).toBe(120000);
    expect(taskLimitMs(3000, PACE_MIN)).toBe(6000);
  });

  it('rejects a base limit that is not a finite positive number and a pace that is not finite', () => {
    for (const base of [0, -8000, Number.NaN, Infinity]) expect(() => taskLimitMs(base, 0), String(base)).toThrow(RangeError);
    expect(() => taskLimitMs(8000, Number.NaN)).toThrow(RangeError);
  });
});

describe('taskEffectiveDifficulty', () => {
  it('adds 200 per halving of the limit against the base', () => {
    expect(taskEffectiveDifficulty(1000, 8000, 4000)).toBe(1200);
    expect(taskEffectiveDifficulty(1000, 8000, 8000)).toBe(1000);
  });

  it('one pace step adds 50 (PACE_STEP_D) before the rounding of the limit', () => {
    expect(taskEffectiveDifficulty(1000, 8000, 8000 * 2 ** (-1 / 4))).toBeCloseTo(1000 + PACE_STEP_D, 9);
  });

  it('rejects limits that are not finite positive numbers', () => {
    for (const bad of [0, -1, Number.NaN, Infinity]) {
      expect(() => taskEffectiveDifficulty(1000, bad, 4000), `base ${String(bad)}`).toThrow(RangeError);
      expect(() => taskEffectiveDifficulty(1000, 8000, bad), `limit ${String(bad)}`).toThrow(RangeError);
    }
  });
});

describe('desiredPace', () => {
  it('gives half of the rise of the target above 900 to the time', () => {
    const ratings = [1000, 1190, 1300, 1400, 1500, 1600, 1700, 1800];
    expect(ratings.map((r) => desiredPace(r, MENTAL))).toEqual([0, 0, 2, 3, 4, 5, 6, 6]);
  });

  it('the second term takes over once the structure of the exercise is used up', () => {
    // targetD ≈ 1209: the first term gives 3, the second ⌈(1209 − 1000)/50⌉ = 5.
    expect(desiredPace(1400, { min: 900, max: 1000 })).toBe(5);
  });

  it('is a whole number in [0; 6] for any rating', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 4000, noNaN: true }), fc.integer({ min: 0, max: 2000 }), (rating, max) => {
        const p = desiredPace(rating, { min: 0, max });
        expect(Number.isInteger(p)).toBe(true);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(PACE_MAX);
      }),
      RUNS,
    );
  });
});

describe('structTargetFor', () => {
  it('is the target minus 50 a pace step, clamped to the range of the exercise', () => {
    expect(structTargetFor(1000, 0, MENTAL)).toBeCloseTo(809.15, 2);
    expect(structTargetFor(1500, 2, MENTAL)).toBeCloseTo(1209.15, 2);
    expect(structTargetFor(1700, 0, MENTAL)).toBe(1260);
    expect(structTargetFor(900, 0, { min: 850, max: 1450 })).toBe(850);
  });

  it('a pace below zero gives time only: the target stays that of pace 0 (0.5.1, G1–G2: the first set is at the lowest D)', () => {
    // The start rating of «Устный счёт» is 700 + TARGET_GAP: its first set at pace −4 is asked at 700, not 900.
    for (const pace of [-4, -3, -2, -1]) {
      expect(structTargetFor(1000, pace, MENTAL), `pace ${String(pace)}`).toBe(structTargetFor(1000, 0, MENTAL));
      expect(structTargetFor(890.85, pace, MENTAL), `pace ${String(pace)}`).toBeCloseTo(700, 1);
    }
    expect(structTargetFor(1000, PACE_MIN, { min: 850, max: 1450 })).toBe(850);
  });
});

describe('seriesLimitMs (§4.3 «Числовые ряды»)', () => {
  /** round100(30 000 · 2^(−pace/4)) for pace 0…8, written out (min(30 000, …) of 0.4.0 changes none of them). */
  const FLOOR = [30000, 25200, 21200, 17800, 15000, 12600, 10600, 8900, 7500];
  const SERIES_PACES = FLOOR.map((_, p) => p);
  /** round100(30 000 · 2^(−pace/4)) for pace −4…−1, not cut to 30 s (0.5.1, G1). */
  const FLOOR_BELOW_ZERO: Readonly<Record<number, number>> = { [-4]: 60000, [-3]: 50500, [-2]: 42400, [-1]: 35700 };
  const floorOf = (pace: number): number => (pace < 0 ? FLOOR_BELOW_ZERO[pace] : FLOOR[pace]) ?? Number.NaN;

  it('the pace sets a floor under the old limit', () => {
    // targetD 1800 and D 600: the old limit is at its 8 s minimum, so the floor shows; at pace 8 the 7500 of the floor is
    // below that minimum and the old limit alone remains.
    expect(itemTimeLimit(1800, 600)).toBe(8000);
    expect(SERIES_PACES.map((p) => seriesLimitMs(1800, 600, p))).toEqual([30000, 25200, 21200, 17800, 15000, 12600, 10600, 8900, 8000]);
  });

  it('is 30 s at any pace from 0 while the target is below 1000', () => {
    for (const p of SERIES_PACES) expect(seriesLimitMs(999, 700, p), `pace ${String(p)}`).toBe(30000);
  });

  it('below pace 0 the floor passes 30 s: 60 s at PACE_MIN, whatever the target (0.5.1, G1)', () => {
    expect([-4, -3, -2, -1].map((p) => seriesLimitMs(999, 700, p))).toEqual([60000, 50500, 42400, 35700]);
    expect(seriesLimitMs(1800, 600, PACE_MIN)).toBe(60000);
    expect(seriesLimitMs(1200, 1300, -1)).toBe(35700);
  });

  it('is the larger of the old limit and the floor of the pace', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 600, max: 1800 }),
        fc.integer({ min: 300, max: 1500 }),
        fc.integer({ min: PACE_MIN, max: PACE_MAX_SERIES }),
        (targetD, dStruct, pace) => {
          expect(seriesLimitMs(targetD, dStruct, pace)).toBe(Math.max(itemTimeLimit(targetD, dStruct), floorOf(pace)));
        },
      ),
      RUNS,
    );
  });

  it('rejects a pace that is not finite', () => {
    expect(() => seriesLimitMs(1200, 900, Number.NaN)).toThrow(RangeError);
  });
});

describe('paceAfterSet: the seven rules of §4.3', () => {
  it('1: adds the successes of the set to the window and keeps its last 20', () => {
    expect(paceAfterSet({ pace: 0, window: [true] }, [false, true], 6)).toEqual({ pace: 0, window: [true, false, true] });
    const long = paceAfterSet({ pace: 6, window: outcomes(18) }, outcomes(0, 5), 6);
    expect(long.window).toEqual([...outcomes(15), ...outcomes(0, 5)]);
  });

  it('2: below 10 items in the window the pace stays', () => {
    expect(paceAfterSet({ pace: 0, window: [] }, outcomes(9), 6)).toEqual({ pace: 0, window: outcomes(9) });
    expect(paceAfterSet({ pace: 5, window: outcomes(0, 4) }, outcomes(0, 5), 2)).toEqual({ pace: 5, window: outcomes(0, 9) });
  });

  it('3, 4: accuracy of 0.85 and above with the pace below the desired one steps the pace up and empties the window', () => {
    expect(paceAfterSet({ pace: 2, window: outcomes(8) }, outcomes(2), 6)).toEqual({ pace: 3, window: [] });
    // 17 of 20 is exactly 0.85.
    expect(paceAfterSet({ pace: 0, window: outcomes(10) }, outcomes(7, 3), 1)).toEqual({ pace: 1, window: [] });
  });

  it('5: accuracy below 0.70 steps the pace down and empties the window', () => {
    expect(paceAfterSet({ pace: 3, window: outcomes(4) }, outcomes(2, 4), 6)).toEqual({ pace: 2, window: [] });
    // 7 of 10 is exactly 0.70: no step down.
    expect(paceAfterSet({ pace: 3, window: [] }, outcomes(7, 3), 3)).toEqual({ pace: 3, window: outcomes(7, 3) });
  });

  it('5 below zero: a pace above PACE_MIN steps down past 0; at PACE_MIN there is nowhere to go (0.5.1, G1)', () => {
    expect(paceAfterSet({ pace: 0, window: [] }, outcomes(1, 9), 0)).toEqual({ pace: -1, window: [] });
    expect(paceAfterSet({ pace: -3, window: outcomes(4) }, outcomes(2, 4), 6)).toEqual({ pace: -4, window: [] });
    expect(paceAfterSet({ pace: PACE_MIN, window: [] }, outcomes(1, 9), 0)).toEqual({ pace: PACE_MIN, window: outcomes(1, 9) });
  });

  it('4 below zero: at accuracy 0.85 a pace below zero rises by one towards the desired pace, never above it', () => {
    expect(paceAfterSet({ pace: PACE_MIN, window: [] }, outcomes(10), 0)).toEqual({ pace: -3, window: [] });
    expect(paceAfterSet({ pace: -1, window: outcomes(10) }, outcomes(7, 3), 3)).toEqual({ pace: 0, window: [] });
    // 0.70 ≤ A < 0.85 below zero: the pace stays (rule 6 needs a pace above the desired one, which is never below 0).
    expect(paceAfterSet({ pace: -2, window: [] }, outcomes(8, 2), 0)).toEqual({ pace: -2, window: outcomes(8, 2) });
  });

  it('6: a pace above the desired one steps down and keeps the window', () => {
    expect(paceAfterSet({ pace: 4, window: outcomes(4, 1) }, outcomes(4, 1), 2)).toEqual({ pace: 3, window: [...outcomes(4, 1), ...outcomes(4, 1)] });
    // Even at full accuracy.
    expect(paceAfterSet({ pace: 4, window: [] }, outcomes(10), 2)).toEqual({ pace: 3, window: outcomes(10) });
  });

  it('7: otherwise nothing changes', () => {
    expect(paceAfterSet({ pace: 2, window: outcomes(4, 1) }, outcomes(4, 1), 6)).toEqual({ pace: 2, window: [...outcomes(4, 1), ...outcomes(4, 1)] });
    expect(paceAfterSet({ pace: 2, window: [] }, outcomes(10), 2)).toEqual({ pace: 2, window: outcomes(10) });
  });

  it('the pace never passes the maximum: 6 by default, 8 for number series', () => {
    expect(paceAfterSet({ pace: 6, window: [] }, outcomes(10), PACE_MAX_SERIES)).toEqual({ pace: 6, window: outcomes(10) });
    expect(paceAfterSet({ pace: 7, window: [] }, outcomes(10), PACE_MAX_SERIES, PACE_MAX_SERIES)).toEqual({ pace: 8, window: [] });
    expect(paceAfterSet({ pace: 8, window: [] }, outcomes(10), PACE_MAX_SERIES, PACE_MAX_SERIES)).toEqual({ pace: 8, window: outcomes(10) });
  });
});

describe('paceAfterSet: properties', () => {
  const input = fc.integer({ min: 1, max: 10 }).chain((max) =>
    fc.record({
      max: fc.constant(max),
      pace: fc.integer({ min: PACE_MIN, max }),
      desired: fc.integer({ min: 0, max }),
      window: fc.array(fc.boolean(), { maxLength: PACE_WINDOW }),
      successes: fc.array(fc.boolean(), { maxLength: 25 }),
    }),
  );

  /** The window after rule 1, and its accuracy. */
  const appended = (s: PaceState, successes: readonly boolean[]): { window: boolean[]; accuracy: number } => {
    const window = [...s.window, ...successes].slice(-20);
    return { window, accuracy: window.filter(Boolean).length / window.length };
  };

  it('the pace rises only at window accuracy ≥ 0.85, window size ≥ 10 and pace < desired, by one', () => {
    fc.assert(
      fc.property(input, ({ max, pace, desired, window, successes }) => {
        const before = { pace, window };
        const after = paceAfterSet(before, successes, desired, max);
        if (after.pace > pace) {
          const w = appended(before, successes);
          expect(w.window.length).toBeGreaterThanOrEqual(10);
          expect(w.accuracy).toBeGreaterThanOrEqual(0.85);
          expect(pace).toBeLessThan(desired);
          expect(after.pace).toBe(pace + 1);
        }
      }),
      RUNS,
    );
  });

  it('the pace falls only at accuracy < 0.70 or above the desired pace, by one', () => {
    fc.assert(
      fc.property(input, ({ max, pace, desired, window, successes }) => {
        const before = { pace, window };
        const after = paceAfterSet(before, successes, desired, max);
        if (after.pace < pace) {
          const w = appended(before, successes);
          expect(w.window.length).toBeGreaterThanOrEqual(10);
          expect(w.accuracy < 0.7 || pace > desired).toBe(true);
          expect(after.pace).toBe(pace - 1);
        }
      }),
      RUNS,
    );
  });

  it('the window is at most 20; empty after steps 4 and 5, kept after step 6 and when the pace stays', () => {
    fc.assert(
      fc.property(input, ({ max, pace, desired, window, successes }) => {
        const before = { pace, window };
        const after = paceAfterSet(before, successes, desired, max);
        const w = appended(before, successes);
        expect(after.window.length).toBeLessThanOrEqual(20);
        if (after.pace === pace) {
          expect(after.window).toEqual(w.window);
        } else if (after.pace > pace || w.accuracy < 0.7) {
          // Step 4, or step 5 (accuracy below 0.70 comes before rule 6).
          expect(after.window).toEqual([]);
        } else {
          // Step 6: down at accuracy ≥ 0.70 because the pace is above the desired one.
          expect(pace).toBeGreaterThan(desired);
          expect(after.window).toEqual(w.window);
        }
      }),
      RUNS,
    );
  });

  it('the pace stays a whole number in [PACE_MIN; max]', () => {
    fc.assert(
      fc.property(input, ({ max, pace, desired, window, successes }) => {
        const after = paceAfterSet({ pace, window }, successes, desired, max);
        expect(Number.isInteger(after.pace)).toBe(true);
        expect(after.pace).toBeGreaterThanOrEqual(PACE_MIN);
        expect(after.pace).toBeLessThanOrEqual(max);
      }),
      RUNS,
    );
  });

  it('a desired pace outside [0; max] is taken at its nearest bound', () => {
    fc.assert(
      fc.property(input, fc.integer({ min: 1, max: 5 }), ({ max, pace, window, successes }, excess) => {
        const before = { pace, window };
        expect(paceAfterSet(before, successes, max + excess, max)).toEqual(paceAfterSet(before, successes, max, max));
        expect(paceAfterSet(before, successes, -excess, max)).toEqual(paceAfterSet(before, successes, 0, max));
      }),
      RUNS,
    );
  });
});
